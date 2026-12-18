import { and, eq, gte, isNull, ne, or, sql } from "drizzle-orm";
import { db } from "@/db";
import {
  accounts,
  debtPayments,
  debts,
  goalContributions,
  goals,
  transactions,
} from "@/db/schema";
import {
  buildNetWorthTrend,
  lastMonthKeys,
  sliceNetWorthWindow,
  type NetWorthTrendMonthFlow,
  type NetWorthTrendPoint,
} from "@/lib/net-worth-trend";
import { currentMonthRef, monthRange } from "@/lib/dates";
import { getBalances } from "@/server/queries";

export const NET_WORTH_TREND_MONTHS = 12;

export type NetWorthTrendData = {
  /** Últimos 12 meses, em ordem crescente. O último é o mês corrente. */
  points: NetWorthTrendPoint[];
  currentNetWorthCents: number;
};

// Mês em America/Sao_Paulo, o mesmo fuso de `currentMonthRef`. Literal, não parâmetro,
// para que o SELECT e o GROUP BY usem exatamente a mesma expressão.
const monthExpr = sql<string>`to_char(${transactions.date} at time zone 'America/Sao_Paulo', 'YYYY-MM')`;
const goalMonthExpr = sql<string>`to_char(${goalContributions.date} at time zone 'America/Sao_Paulo', 'YYYY-MM')`;
const debtMonthExpr = sql<string>`to_char(${debtPayments.date} at time zone 'America/Sao_Paulo', 'YYYY-MM')`;

/**
 * Patrimônio líquido dos últimos 12 meses, reconstruído a partir do patrimônio atual.
 * Escopo: todas as queries filtram por `userId`. Devolve `null` sem contas, dívidas nem metas.
 */
export async function getNetWorthTrend(
  userId: string,
  now: Date = new Date(),
  connection: Pick<typeof db, "select"> = db,
): Promise<NetWorthTrendData | null> {
  const balances = await getBalances(userId, connection);
  const hasAnything =
    balances.accounts.length > 0 || balances.debtBalanceCents !== 0 || balances.savedInGoalsCents !== 0;
  if (!hasAnything) return null;

  const monthKeys = lastMonthKeys(NET_WORTH_TREND_MONTHS, currentMonthRef(now));
  const [firstYear, firstMonth] = monthKeys[0].split("-").map(Number);
  const windowStart = monthRange({ year: firstYear, month: firstMonth }).start;
  const activeAccountIds = new Set(balances.accounts.map((a) => a.id));

  const [accountFlowRows, goalRows, goalFlowRows, debtFlowRows] = await Promise.all([
    connection
      .select({
        month: monthExpr,
        kind: transactions.kind,
        total: sql<number>`coalesce(sum(${transactions.amountCents}), 0)::int`,
      })
      .from(transactions)
      .innerJoin(
        accounts,
        and(eq(accounts.id, transactions.accountId), eq(accounts.userId, userId)),
      )
      .where(
        and(
          eq(transactions.userId, userId),
          eq(accounts.archived, false),
          ne(accounts.type, "CREDIT_CARD"),
          // Contas integradas usam o saldo do banco; sem histórico confiável, ficam constantes.
          ne(accounts.financeMode, "integracao"),
          or(isNull(transactions.externalStatus), eq(transactions.externalStatus, "POSTED")),
          sql`(${accounts.openingBalanceDate} is null or ${transactions.date} >= ${accounts.openingBalanceDate})`,
          gte(transactions.date, windowStart),
        ),
      )
      .groupBy(monthExpr, transactions.kind),

    connection
      .select({ id: goals.id, accountId: goals.accountId })
      .from(goals)
      .where(and(eq(goals.userId, userId), eq(goals.archived, false))),

    connection
      .select({
        goalId: goalContributions.goalId,
        month: goalMonthExpr,
        total: sql<number>`coalesce(sum(${goalContributions.deltaCents}), 0)::int`,
      })
      .from(goalContributions)
      .innerJoin(goals, and(eq(goals.id, goalContributions.goalId), eq(goals.userId, userId)))
      .where(
        and(
          eq(goals.archived, false),
          gte(goalContributions.date, windowStart),
        ),
      )
      .groupBy(goalContributions.goalId, goalMonthExpr),

    connection
      .select({
        month: debtMonthExpr,
        total: sql<number>`coalesce(sum(${debtPayments.amountCents}), 0)::int`,
      })
      .from(debtPayments)
      .innerJoin(debts, and(eq(debts.id, debtPayments.debtId), eq(debts.userId, userId)))
      .where(
        and(
          eq(debts.archived, false),
          gte(debtPayments.date, windowStart),
        ),
      )
      .groupBy(debtMonthExpr),
  ]);

  const flows: Record<string, NetWorthTrendMonthFlow> = {};
  const flowOf = (key: string): NetWorthTrendMonthFlow => {
    flows[key] ??= { accountsFlowCents: 0, externalGoalsDeltaCents: 0, debtPaymentCents: 0 };
    return flows[key];
  };

  for (const row of accountFlowRows) {
    const signed = row.kind === "INCOME" ? Number(row.total) : -Number(row.total);
    flowOf(row.month).accountsFlowCents += signed;
  }

  // Metas externas: sem conta vinculada, ou com conta que não entra no patrimônio.
  const externalGoalIds = new Set(
    goalRows.filter((g) => !g.accountId || !activeAccountIds.has(g.accountId)).map((g) => g.id),
  );
  for (const row of goalFlowRows) {
    if (!externalGoalIds.has(row.goalId)) continue;
    flowOf(row.month).externalGoalsDeltaCents += Number(row.total);
  }

  for (const row of debtFlowRows) {
    flowOf(row.month).debtPaymentCents += Number(row.total);
  }

  const points = buildNetWorthTrend({
    monthKeys,
    current: {
      accountsCents: balances.availableCents + balances.investedCents,
      externalGoalsCents: balances.savedInGoalsCents,
      debtCents: balances.debtBalanceCents,
    },
    flows,
  });

  return {
    points: sliceNetWorthWindow(points, NET_WORTH_TREND_MONTHS),
    currentNetWorthCents: balances.netWorthCents,
  };
}
