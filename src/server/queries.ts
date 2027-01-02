import { cache } from "react";
import { redirect } from "next/navigation";
import { and, asc, desc, eq, gte, ilike, inArray, isNull, lt, lte, ne, or, sql } from "drizzle-orm";
import { db } from "@/db";
import {
  accounts as accountsTable,
  billGroupings as billGroupingsTable,
  billParticipants as billParticipantsTable,
  billRuleParticipants as billRuleParticipantsTable,
  billRules as billRulesTable,
  bills as billsTable,
  budgets as budgetsTable,
  categories as categoriesTable,
  debtPayments,
  debts as debtsTable,
  goalContributions,
  goalRecurringRules as goalRecurringRulesTable,
  openFinanceInvoices,
  recurringRules as recurringRulesTable,
  goals as goalsTable,
  transactions as txTable,
  users as usersTable,
  telegramLinks,
} from "@/db/schema";
import { monthRange, monthRefToParam, monthShortLabel, lastNMonths, shiftMonth, type MonthRef } from "@/lib/dates";
import type { MonthSummary } from "@/lib/finance";
import { monthlyInterestCents } from "@/lib/debts";
import { accountBalance, netWorth } from "@/lib/balances";
import { detectSubscriptions } from "@/lib/subscriptions";
import { calculateCategorySuggestion, getCategoryHistoryWindow } from "@/lib/budget-suggestions";
import { computeBudgetRollover } from "@/lib/budget-rollover";
import { transactionDateOrder, transactionsInInvoice } from "./transaction-dates";
import { getCivilToday, resolveCardCycles, type InvoiceCycle } from "@/lib/invoices";
import { endOfCutoffDay, isAtypicalCategorySpending } from "@/lib/insight-metrics";
import { todayRef } from "@/lib/dates";
import {
  computeCardInvoicePaidCents,
  effectiveRemainingInvoiceCents,
  invoiceCycleBoundsFromDueDate,
  isCardInvoicePaymentTransaction,
  isDateInInvoicePaymentWindow,
} from "@/lib/import-filters";
import { invoiceDueDateForRef, netCategorySlices, summarizeLedgerRows } from "@/lib/card-refunds";
import {
  isCardInvoicePaymentSql,
  isCardPaymentCreditOnCardSql,
  loadCardInvoicePaymentCandidates,
  notCardInvoicePaymentSql,
} from "./card-payments";
import { effectiveAmountCents, splitShareJoin, withSplitShare } from "./split-share";

/**
 * O usuário da sessão.
 *
 * Se o id da sessão não existe mais no banco, a sessão está órfã â€” conta
 * apagada, banco trocado, cookie antigo. Isso não é erro do sistema: é alguém
 * deslogado segurando um cookie velho. Mandamos limpar a sessão em vez de
 * estourar um 500 (e mandar direto para /login criaria um laço, porque de lá
 * a sessão ainda parece válida).
 */
export const getUser = cache(async (userId: string) => {
  const [user] = await db.select().from(usersTable).where(eq(usersTable.id, userId)).limit(1);
  if (!user) redirect("/sessao-invalida");
  return user;
});

export const getAccounts = cache(async (userId: string) => {
  return db
    .select()
    .from(accountsTable)
    .where(and(eq(accountsTable.userId, userId), eq(accountsTable.archived, false)))
    .orderBy(asc(accountsTable.createdAt));
});

export type OnboardingChecklist = {
  hasAccount: boolean;
  hasTransaction: boolean;
  journey?: import("@/lib/onboarding").OnboardingJourney;
};

/**
 * Base do onboarding guiado do Painel: a calibragem de renda/metas em
 * /onboarding já existe e roda uma vez só; isso aqui cobre o que falta
 * depois dela â€” criar conta e lançar os primeiros dados â€” e alguém pode
 * revisitar quantas vezes precisar até fazer os dois.
 */
export async function getOnboardingChecklist(userId: string): Promise<OnboardingChecklist> {
  const { loadOnboardingFacts } = await import("./onboarding");
  const { deriveOnboardingJourney } = await import("@/lib/onboarding");
  const facts = await loadOnboardingFacts(userId);
  return { hasAccount: facts.hasAccount, hasTransaction: facts.profile === "manual" ? facts.hasManualTransaction : facts.integration.status === "complete",
    journey: deriveOnboardingJourney(facts) };
}

/**
 * Todas as contas do usuário â€” ativas e arquivadas â€” com quantos lançamentos
 * e recorrências cada uma tem. Usado na tela de configurações, que precisa
 * mostrar as arquivadas separadas e avisar o tanto de coisa que some junto
 * se a conta for excluída de vez (a exclusão em cascata leva lançamentos,
 * recorrências e lotes de importação daquela conta).
 */
export async function getAccountsWithStats(userId: string) {
  const rows = await db
    .select()
    .from(accountsTable)
    .where(eq(accountsTable.userId, userId))
    .orderBy(asc(accountsTable.archived), asc(accountsTable.createdAt));

  if (!rows.length) return [];

  const [txCounts, recurringCounts] = await Promise.all([
    db
      .select({ accountId: txTable.accountId, count: sql<number>`count(*)::int` })
      .from(txTable)
      .where(eq(txTable.userId, userId))
      .groupBy(txTable.accountId),
    db
      .select({ accountId: recurringRulesTable.accountId, count: sql<number>`count(*)::int` })
      .from(recurringRulesTable)
      .where(eq(recurringRulesTable.userId, userId))
      .groupBy(recurringRulesTable.accountId),
  ]);

  const txMap = new Map(txCounts.map((c) => [c.accountId, Number(c.count)]));
  const recurringMap = new Map(recurringCounts.map((c) => [c.accountId, Number(c.count)]));

  return rows.map((a) => ({
    ...a,
    transactionCount: txMap.get(a.id) ?? 0,
    recurringCount: recurringMap.get(a.id) ?? 0,
  }));
}

export const getCategories = cache(async (userId: string) => {
  return db
    .select()
    .from(categoriesTable)
    .where(and(eq(categoriesTable.userId, userId), eq(categoriesTable.archived, false)))
    .orderBy(asc(categoriesTable.kind), asc(categoriesTable.name));
});

export type CardMode = "accrual" | "cash";

/**
 * Inclui lançamentos manuais (`externalStatus IS NULL`), liquidados (`POSTED`) e
 * compras/estornos `PENDING` de cartão de crédito (no Open Finance/Itaú, 100% da
 * fatura aberta chega como `PENDING` até o fechamento). Contas bancárias seguem
 * `POSTED`-only e lançamentos cancelados/rejeitados ficam sempre de fora.
 */
function validLedgerStatusSql() {
  return or(
    isNull(txTable.externalStatus),
    eq(txTable.externalStatus, "POSTED"),
    and(eq(accountsTable.type, "CREDIT_CARD"), eq(txTable.externalStatus, "PENDING")),
  )!;
}

/**
 * accrual (padrão): compra no cartão conta no mês da compra â€” é o custo real,
 * mesmo que a fatura só vença depois. Usado em orçamento, projeções e reserva
 * de emergência, onde subestimar o cartão distorceria o número.
 *
 * cash: pensado só para o resumo principal do painel. A compra no cartão vira
 * só demonstrativo (não soma aqui â€” tem um gráfico próprio para isso); em vez
 * dela, conta o pagamento da fatura no mês em que ele sai de fato da conta.
 */
export async function getMonthSummary(
  userId: string,
  ref: MonthRef,
  opts?: { cardMode?: CardMode; connection?: Pick<typeof db, "select">; endExclusive?: Date },
): Promise<MonthSummary> {
  const { start, end } = monthRange(ref);
  const cash = opts?.cardMode === "cash";

  const rows = await withSplitShare(userId, (share) => (opts?.connection ?? db)
    .select({
      kind: sql<string>`case when ${accountsTable.type} = 'CREDIT_CARD' and ${txTable.kind} = 'INCOME' then 'CARD_REFUND' else ${txTable.kind}::text end`,
      nature: txTable.nature,
      total: sql<number>`coalesce(sum(${effectiveAmountCents(share)}), 0)::int`,
    })
    .from(txTable)
    .innerJoin(accountsTable, and(eq(accountsTable.id, txTable.accountId), eq(accountsTable.userId, userId)))
    .leftJoin(share, splitShareJoin(share))
    .where(
      and(
        eq(txTable.userId, userId),
        eq(txTable.isTransfer, false),
        validLedgerStatusSql(),
        gte(txTable.date, start),
        lt(txTable.date, opts?.endExclusive && opts.endExclusive < end ? opts.endExclusive : end),
        cash ? sql`${accountsTable.type} <> 'CREDIT_CARD'` : sql`true`,
        cash ? sql`true` : eq(txTable.isCardPayment, false),
        cash ? sql`true` : notCardInvoicePaymentSql(txTable, accountsTable),
      ),
    )
    .groupBy(sql`1`, txTable.nature));

  return summarizeLedgerRows(rows);
}

export type SeriesPoint = {
  key: string;
  label: string;
  entrou: number;
  saiu: number;
  sobrou: number;
  fixo: number;
  variavel: number;
};

/** Same ledger filters as the monthly summary, with an inclusive civil cutoff. */
export function getMonthSummaryThroughDay(userId: string, ref: MonthRef, day: number,
  opts?: { cardMode?: CardMode; connection?: Pick<typeof db, "select"> }) {
  return getMonthSummary(userId, ref, { ...opts, endExclusive: endOfCutoffDay(ref, day) });
}

export async function getAtypicalSpendingToday(userId: string, now = new Date(), connection: Pick<typeof db, "select"> = db) {
  const day = todayRef(now);
  const start = new Date(`${day}T00:00:00Z`);
  const tomorrow = new Date(start.getTime() + 86_400_000);
  const history = new Date(start.getTime() - 30 * 86_400_000);
  const rows = await connection.select({
    id: txTable.categoryId, name: categoriesTable.name,
    todayCents: sql<number>`coalesce(sum(${txTable.amountCents}) filter (where ${txTable.date} >= ${start.toISOString()}::timestamptz), 0)`,
    historyCents: sql<number>`coalesce(sum(${txTable.amountCents}) filter (where ${txTable.date} < ${start.toISOString()}::timestamptz), 0)`,
    historyCount: sql<number>`count(*) filter (where ${txTable.date} < ${start.toISOString()}::timestamptz)`,
    historyDays: sql<number>`count(distinct (${txTable.date} at time zone 'UTC')::date) filter (where ${txTable.date} < ${start.toISOString()}::timestamptz)`,
    transactionId: sql<string | null>`(array_agg(${txTable.id} order by ${txTable.amountCents} desc, ${txTable.id}) filter (where ${txTable.date} >= ${start.toISOString()}::timestamptz))[1]`,
  }).from(txTable)
    .leftJoin(categoriesTable, and(eq(categoriesTable.id, txTable.categoryId), eq(categoriesTable.userId, userId)))
    .where(and(eq(txTable.userId, userId), eq(txTable.kind, "EXPENSE"), eq(txTable.isTransfer, false),
      eq(txTable.isCardPayment, false), or(isNull(txTable.externalStatus), eq(txTable.externalStatus, "POSTED")),
      gte(txTable.date, history), lt(txTable.date, tomorrow)))
    .groupBy(txTable.categoryId, categoriesTable.name);
  return rows.map(row => ({ ...row, name: row.name ?? "Sem categoria", day,
    todayCents: Number(row.todayCents), historyCents: Number(row.historyCents),
    historyCount: Number(row.historyCount), historyDays: Number(row.historyDays),
  })).filter(row => row.transactionId && isAtypicalCategorySpending(row))
    .sort((a, b) => b.todayCents - a.todayCents).slice(0, 3);
}

export async function getMonthlySeries(
  userId: string,
  months: number,
  from?: MonthRef,
  opts?: { cardMode?: CardMode },
): Promise<SeriesPoint[]> {
  const refs = lastNMonths(months, from);
  const first = monthRange(refs[0]).start;
  const last = monthRange(refs[refs.length - 1]).end;
  const cash = opts?.cardMode === "cash";

  const rows = await db
    .select({
      bucket: sql<string>`to_char(${txTable.date} at time zone 'UTC', 'YYYY-MM')`,
      kind: sql<string>`case when ${accountsTable.type} = 'CREDIT_CARD' and ${txTable.kind} = 'INCOME' then 'CARD_REFUND' else ${txTable.kind}::text end`,
      nature: txTable.nature,
      total: sql<number>`coalesce(sum(${txTable.amountCents}), 0)::int`,
    })
    .from(txTable)
    .innerJoin(accountsTable, and(eq(accountsTable.id, txTable.accountId), eq(accountsTable.userId, userId)))
    .where(
      and(
        eq(txTable.userId, userId),
        eq(txTable.isTransfer, false),
        validLedgerStatusSql(),
        gte(txTable.date, first),
        lt(txTable.date, last),
        cash ? sql`${accountsTable.type} <> 'CREDIT_CARD'` : sql`true`,
        cash ? sql`true` : eq(txTable.isCardPayment, false),
        cash ? sql`true` : notCardInvoicePaymentSql(txTable, accountsTable),
      ),
    )
    .groupBy(sql`1`, sql`2`, txTable.nature);

  const rowsByBucket = new Map<string, Array<{ kind: string; nature: string; total: number }>>();
  for (const r of rows) {
    const list = rowsByBucket.get(r.bucket) ?? [];
    list.push({ kind: r.kind, nature: r.nature, total: Number(r.total) });
    rowsByBucket.set(r.bucket, list);
  }

  return refs.map((ref) => {
    const key = `${ref.year}-${String(ref.month).padStart(2, "0")}`;
    const summary = summarizeLedgerRows(rowsByBucket.get(key) ?? []);
    return {
      key,
      label: monthShortLabel(ref),
      entrou: summary.incomeCents,
      saiu: summary.expenseCents,
      sobrou: summary.incomeCents - summary.expenseCents,
      fixo: summary.fixedCents,
      variavel: summary.variableCents,
    };
  });
}

export type CategorySlice = {
  id: string;
  name: string;
  color: string;
  nature: "FIXED" | "VARIABLE";
  totalCents: number;
};

export async function getCategoryBreakdown(
  userId: string,
  ref: MonthRef,
  opts?: { cardMode?: CardMode; connection?: Pick<typeof db, "select">; endExclusive?: Date },
): Promise<CategorySlice[]> {
  const { start, end } = monthRange(ref);
  const cash = opts?.cardMode === "cash";

  const rows = await withSplitShare(userId, (share) => (opts?.connection ?? db)
    .select({
      id: txTable.categoryId,
      name: categoriesTable.name,
      color: categoriesTable.color,
      nature: categoriesTable.nature,
      total: sql<number>`coalesce(sum(case when ${txTable.kind} = 'EXPENSE' then ${effectiveAmountCents(share)} else -${effectiveAmountCents(share)} end), 0)::int`,
    })
    .from(txTable)
    .leftJoin(categoriesTable, and(eq(categoriesTable.id, txTable.categoryId), eq(categoriesTable.userId, userId)))
    .innerJoin(accountsTable, and(eq(accountsTable.id, txTable.accountId), eq(accountsTable.userId, userId)))
    .leftJoin(share, splitShareJoin(share))
    .where(
      and(
        eq(txTable.userId, userId),
        cash
          ? eq(txTable.kind, "EXPENSE")
          : or(
              eq(txTable.kind, "EXPENSE"),
              and(eq(accountsTable.type, "CREDIT_CARD"), eq(txTable.kind, "INCOME")),
            )!,
        eq(txTable.isTransfer, false),
        validLedgerStatusSql(),
        gte(txTable.date, start),
        lt(txTable.date, opts?.endExclusive && opts.endExclusive < end ? opts.endExclusive : end),
        cash ? sql`${accountsTable.type} <> 'CREDIT_CARD'` : sql`true`,
        cash ? sql`true` : eq(txTable.isCardPayment, false),
        cash ? sql`true` : notCardInvoicePaymentSql(txTable, accountsTable),
      ),
    )
    .groupBy(txTable.categoryId, categoriesTable.name, categoriesTable.color, categoriesTable.nature));

  return netCategorySlices(rows);
}

export async function getCategoryBreakdownRange(
  userId: string,
  startRef: MonthRef,
  endRef: MonthRef,
  opts?: { cardMode?: CardMode; connection?: Pick<typeof db, "select"> },
): Promise<Map<string, CategorySlice[]>> {
  const { start } = monthRange(startRef);
  const { end } = monthRange(endRef);
  const cash = opts?.cardMode === "cash";
  const monthExpr = sql<string>`to_char(${txTable.date} AT TIME ZONE 'UTC', 'YYYY-MM')`;

  const rows = await withSplitShare(userId, (share) => (opts?.connection ?? db)
    .select({
      month: monthExpr,
      id: txTable.categoryId,
      name: categoriesTable.name,
      color: categoriesTable.color,
      nature: categoriesTable.nature,
      total: sql<number>`coalesce(sum(case when ${txTable.kind} = 'EXPENSE' then ${effectiveAmountCents(share)} else -${effectiveAmountCents(share)} end), 0)::int`,
    })
    .from(txTable)
    .leftJoin(categoriesTable, and(eq(categoriesTable.id, txTable.categoryId), eq(categoriesTable.userId, userId)))
    .innerJoin(accountsTable, and(eq(accountsTable.id, txTable.accountId), eq(accountsTable.userId, userId)))
    .leftJoin(share, splitShareJoin(share))
    .where(
      and(
        eq(txTable.userId, userId),
        cash
          ? eq(txTable.kind, "EXPENSE")
          : or(
              eq(txTable.kind, "EXPENSE"),
              and(eq(accountsTable.type, "CREDIT_CARD"), eq(txTable.kind, "INCOME")),
            )!,
        eq(txTable.isTransfer, false),
        validLedgerStatusSql(),
        gte(txTable.date, start),
        lt(txTable.date, end),
        cash ? sql`${accountsTable.type} <> 'CREDIT_CARD'` : sql`true`,
        cash ? sql`true` : eq(txTable.isCardPayment, false),
        cash ? sql`true` : notCardInvoicePaymentSql(txTable, accountsTable),
      ),
    )
    .groupBy(monthExpr, txTable.categoryId, categoriesTable.name, categoriesTable.color, categoriesTable.nature));

  const rawByMonth = new Map<string, typeof rows>();
  for (const r of rows) {
    const list = rawByMonth.get(r.month) ?? [];
    list.push(r);
    rawByMonth.set(r.month, list);
  }

  const byMonth = new Map<string, CategorySlice[]>();
  for (const [month, monthRows] of rawByMonth) {
    const slices = netCategorySlices(monthRows);
    if (slices.length > 0) {
      byMonth.set(month, slices);
    }
  }

  return byMonth;
}

/**
 * O mesmo ranking por categoria, só que olhando só para o cartão â€” pra você
 * ver onde o dinheiro do cartão está indo. �‰ demonstrativo: essas compras já
 * não entram no resumo principal do painel (ficaram de fora pra não contar
 * a mesma compra duas vezes â€” uma como compra, outra quando a fatura é paga).
 */
export async function getCardCategoryBreakdown(userId: string, ref: MonthRef): Promise<CategorySlice[]> {
  const { start, end } = monthRange(ref);

  const rows = await db
    .select({
      id: txTable.categoryId,
      name: categoriesTable.name,
      color: categoriesTable.color,
      nature: categoriesTable.nature,
      total: sql<number>`coalesce(sum(case when ${txTable.kind} = 'EXPENSE' then ${txTable.amountCents} else -${txTable.amountCents} end), 0)::int`,
    })
    .from(txTable)
    .leftJoin(categoriesTable, and(eq(categoriesTable.id, txTable.categoryId), eq(categoriesTable.userId, userId)))
    .innerJoin(accountsTable, and(eq(accountsTable.id, txTable.accountId), eq(accountsTable.userId, userId)))
    .where(
      and(
        eq(txTable.userId, userId),
        eq(txTable.isTransfer, false),
        eq(txTable.isCardPayment, false),
        sql`not ${isCardPaymentCreditOnCardSql(txTable)}`,
        or(isNull(txTable.externalStatus), eq(txTable.externalStatus, "POSTED"), eq(txTable.externalStatus, "PENDING")),
        eq(accountsTable.type, "CREDIT_CARD"),
        transactionsInInvoice(monthRefToParam(ref), and(gte(txTable.date, start), lt(txTable.date, end))),
      ),
    )
    .groupBy(txTable.categoryId, categoriesTable.name, categoriesTable.color, categoriesTable.nature);

  return netCategorySlices(rows);
}

export type TopExpense = {
  id: string;
  date: Date;
  description: string;
  amountCents: number;
  categoryName: string | null;
  categoryColor: string | null;
  accountName: string;
};

/**
 * Os maiores gastos individuais do mês (cartão incluso â€” aqui o interesse é
 * "qual foi a compra mais pesada", não bater com o resumo em dinheiro do
 * Painel, que separa cartão pra não contar a fatura duas vezes).
 */
export async function getTopExpenses(userId: string, ref: MonthRef, limit = 6): Promise<TopExpense[]> {
  const { start, end } = monthRange(ref);

  const rows = await db
    .select({
      id: txTable.id,
      date: txTable.date,
      description: txTable.description,
      amountCents: txTable.amountCents,
      categoryName: categoriesTable.name,
      categoryColor: categoriesTable.color,
      accountName: accountsTable.name,
    })
    .from(txTable)
    .leftJoin(categoriesTable, and(eq(categoriesTable.id, txTable.categoryId), eq(categoriesTable.userId, userId)))
    .innerJoin(accountsTable, and(eq(accountsTable.id, txTable.accountId), eq(accountsTable.userId, userId)))
    .where(
      and(
        eq(txTable.userId, userId),
        eq(txTable.kind, "EXPENSE"),
        eq(txTable.isTransfer, false),
        validLedgerStatusSql(),
        gte(txTable.date, start),
        lt(txTable.date, end),
        eq(txTable.isCardPayment, false),
      ),
    )
    .orderBy(desc(txTable.amountCents))
    .limit(limit);

  return rows;
}

/** Custo de vida médio dos últimos N meses que já tiveram gasto lançado. */
export async function getAvgMonthlyCostCents(userId: string, months = 3): Promise<number> {
  const series = await getMonthlySeries(userId, months);
  const active = series.filter((s) => s.saiu > 0);
  if (!active.length) return 0;
  return Math.round(active.reduce((acc, s) => acc + s.saiu, 0) / active.length);
}

export async function getGoals(userId: string) {
  const list = await db
    .select()
    .from(goalsTable)
    .where(and(eq(goalsTable.userId, userId), eq(goalsTable.archived, false)))
    .orderBy(asc(goalsTable.kind), asc(goalsTable.createdAt));

  if (!list.length) return [];

  const contributions = await db
    .select()
    .from(goalContributions)
    .where(
      inArray(
        goalContributions.goalId,
        list.map((g) => g.id),
      ),
    )
    .orderBy(desc(goalContributions.date))
    .limit(Math.max(50, list.length * 10));

  return list.map((goal) => ({
    ...goal,
    contributions: contributions.filter((c) => c.goalId === goal.id).slice(0, 5),
  }));
}

export type GoalRecurringRuleRow = {
  id: string;
  goalId: string;
  goalName: string;
  goalColor: string;
  amountCents: number;
  dayOfMonth: number;
  active: boolean;
  note: string | null;
  startYear: number;
  startMonth: number;
  endYear: number | null;
  endMonth: number | null;
  /** Já caiu um aporte desta regra no mês de referência? */
  generated: boolean;
  /** A regra está ativa e dentro da janela de início/fim deste mês? */
  dueThisMonth: boolean;
};

export type GoalRecurringStatus = {
  rules: GoalRecurringRuleRow[];
  pending: GoalRecurringRuleRow[];
  pendingAmountCents: number;
};

/**
 * Mesmo espírito de `getRecurringStatus`, mas para aportes automáticos em
 * metas: "guarde R$ 200 todo dia 5 na meta X" em vez de lançamento. Uma
 * regra está "pendente" no mês quando está ativa, dentro da janela de
 * início/fim, e ainda não gerou um `goalContributions` com o seu id neste
 * mês â€” do jeito que uma recorrência de lançamento pendente é detectada.
 */
export async function getGoalRecurringStatus(
  userId: string,
  ref: MonthRef,
): Promise<GoalRecurringStatus> {
  const { start, end } = monthRange(ref);

  const [rules, generated] = await Promise.all([
    db
      .select({
        id: goalRecurringRulesTable.id,
        goalId: goalRecurringRulesTable.goalId,
        goalName: goalsTable.name,
        goalColor: goalsTable.color,
        amountCents: goalRecurringRulesTable.amountCents,
        dayOfMonth: goalRecurringRulesTable.dayOfMonth,
        active: goalRecurringRulesTable.active,
        note: goalRecurringRulesTable.note,
        startYear: goalRecurringRulesTable.startYear,
        startMonth: goalRecurringRulesTable.startMonth,
        endYear: goalRecurringRulesTable.endYear,
        endMonth: goalRecurringRulesTable.endMonth,
      })
      .from(goalRecurringRulesTable)
      .innerJoin(goalsTable, eq(goalsTable.id, goalRecurringRulesTable.goalId))
      .where(and(eq(goalRecurringRulesTable.userId, userId), eq(goalsTable.archived, false)))
      .orderBy(asc(goalRecurringRulesTable.dayOfMonth)),

    db
      .selectDistinct({ ruleId: goalContributions.recurringRuleId })
      .from(goalContributions)
      .innerJoin(goalsTable, eq(goalsTable.id, goalContributions.goalId))
      .where(
        and(
          eq(goalsTable.userId, userId),
          gte(goalContributions.date, start),
          lt(goalContributions.date, end),
        ),
      ),
  ]);

  const generatedIds = new Set(generated.map((g) => g.ruleId).filter(Boolean) as string[]);
  const current = periodValue(ref.year, ref.month);

  const rows: GoalRecurringRuleRow[] = rules.map((r) => {
    const startsBy = periodValue(r.startYear, r.startMonth) <= current;
    const endsAfter =
      r.endYear === null || r.endMonth === null || periodValue(r.endYear, r.endMonth) >= current;

    return {
      ...r,
      generated: generatedIds.has(r.id),
      dueThisMonth: r.active && startsBy && endsAfter,
    };
  });

  const pending = rows.filter((r) => r.dueThisMonth && !r.generated);

  return {
    rules: rows,
    pending,
    pendingAmountCents: pending.reduce((acc, r) => acc + r.amountCents, 0),
  };
}

export type TransactionFilters = {
  ref?: MonthRef;
  /**
   * Período customizado ("AAAA-MM-DD", inclusivo dos dois lados). Quando os
   * dois vêm preenchidos, manda mais que `ref` â€” é o que permite ver ou
   * buscar lançamentos além de um único mês.
   */
  dateFrom?: string;
  dateTo?: string;
  categoryId?: string;
  accountId?: string;
  /** Filtro rápido: CARD = só cartão de crédito, OTHER = tudo, menos cartão. */
  accountKind?: "CARD" | "OTHER";
  kind?: "INCOME" | "EXPENSE";
  nature?: "FIXED" | "VARIABLE";
  search?: string;
  /** Só lançamentos sem categoria definida. Ignora categoryId quando ativo. */
  uncategorized?: boolean;
};

function escapeLikePattern(value: string): string {
  return value.replace(/[\\%_]/g, "\\$&");
}

export async function getTransactions(userId: string, filters: TransactionFilters, take = 300) {
  const safeTake = Number.isFinite(take) ? Math.min(Math.max(1, Math.trunc(take)), 5000) : 300;
  const conditions = [eq(txTable.userId, userId)];
  const sharedConditions = [eq(txTable.userId, userId)];
  let byInvoice = false;
  let invoicePaymentWindow: { start: Date; end: Date } | null = null;

  if (filters.dateFrom && filters.dateTo) {
    const start = new Date(`${filters.dateFrom}T00:00:00.000Z`);
    const end = new Date(`${filters.dateTo}T00:00:00.000Z`);
    end.setUTCDate(end.getUTCDate() + 1); // limite superior exclusivo â€” inclui o dia "até" inteiro
    conditions.push(gte(txTable.date, start), lt(txTable.date, end));
  } else if (filters.ref) {
    const { start, end } = monthRange(filters.ref);
    byInvoice = filters.accountKind === "CARD";
    if (!filters.accountKind && filters.accountId) {
      const [account] = await db.select({ type: accountsTable.type }).from(accountsTable)
        .where(and(eq(accountsTable.userId, userId), eq(accountsTable.id, filters.accountId)))
        .limit(1);
      byInvoice = account?.type === "CREDIT_CARD";
    }
    const dateFilter = and(gte(txTable.date, start), lt(txTable.date, end))!;
    if (byInvoice) {
      const refStr = monthRefToParam(filters.ref);
      invoicePaymentWindow = {
        start: new Date(start.getTime() - 31 * 86_400_000),
        end: new Date(end.getTime() + 6 * 86_400_000),
      };
      // Query principal traz apenas linhas da fatura (por invoiceRef ou compras/não-pagamentos do mês).
      // Pagamentos INCOME sem invoiceRef na janela -31d/+6d são buscados em consulta auxiliar separada
      // para não consumirem o `limit(safeTake)` da fatura nem vazarem linhas EXPENSE fora do mês.
      conditions.push(
        or(
          eq(txTable.invoiceRef, refStr),
          and(
            isNull(txTable.invoiceRef),
            or(
              ne(txTable.kind, "INCOME"),
              and(eq(txTable.isCardPayment, false), notCardInvoicePaymentSql(txTable, accountsTable)),
            ),
            dateFilter,
          ),
        )!,
      );
    } else {
      conditions.push(dateFilter);
    }
  }
  if (filters.uncategorized) {
    conditions.push(
      and(
        isNull(txTable.categoryId),
        eq(txTable.isTransfer, false),
        eq(txTable.isCardPayment, false),
        notCardInvoicePaymentSql(txTable, accountsTable),
      )!,
    );
  }
  else if (filters.categoryId) {
    conditions.push(
      and(
        eq(txTable.categoryId, filters.categoryId),
        eq(txTable.isCardPayment, false),
        notCardInvoicePaymentSql(txTable, accountsTable),
      )!,
    );
  }
  if (filters.accountId) {
    conditions.push(eq(txTable.accountId, filters.accountId));
    sharedConditions.push(eq(txTable.accountId, filters.accountId));
  }
  if (filters.accountKind === "CARD") {
    conditions.push(eq(accountsTable.type, "CREDIT_CARD"));
    sharedConditions.push(eq(accountsTable.type, "CREDIT_CARD"));
  } else if (filters.accountKind === "OTHER") {
    conditions.push(sql`${accountsTable.type} <> 'CREDIT_CARD'`);
    sharedConditions.push(sql`${accountsTable.type} <> 'CREDIT_CARD'`);
  }
  if (filters.kind) conditions.push(eq(txTable.kind, filters.kind));
  if (filters.nature) {
    conditions.push(eq(txTable.nature, filters.nature));
    sharedConditions.push(eq(txTable.nature, filters.nature));
  }
  if (filters.search) {
    const searchCond = ilike(txTable.description, `%${escapeLikePattern(filters.search)}%`);
    conditions.push(searchCond);
    sharedConditions.push(searchCond);
  }
  const validExternalStatus = or(isNull(txTable.externalStatus), eq(txTable.externalStatus, "POSTED"), eq(txTable.externalStatus, "PENDING"));
  if (validExternalStatus) {
    conditions.push(validExternalStatus);
    sharedConditions.push(validExternalStatus);
  }

  const selectFields = {
    id: txTable.id,
    date: txTable.date,
    description: txTable.description,
    amountCents: txTable.amountCents,
    kind: txTable.kind,
    nature: txTable.nature,
    notes: txTable.notes,
    categoryId: txTable.categoryId,
    categoryName: categoriesTable.name,
    categoryColor: categoriesTable.color,
    accountId: txTable.accountId,
    accountName: accountsTable.name,
    accountType: accountsTable.type,
    accountFinanceMode: accountsTable.financeMode,
    isTransfer: txTable.isTransfer,
    isCardPayment: txTable.isCardPayment,
    transferGroupId: txTable.transferGroupId,
    recurringRuleId: txTable.recurringRuleId,
    installmentGroupId: txTable.installmentGroupId,
    installmentNumber: txTable.installmentNumber,
    installmentTotal: txTable.installmentTotal,
    externalStatus: txTable.externalStatus,
    origin: txTable.origin,
    invoiceRef: txTable.invoiceRef,
    accountClosingDay: accountsTable.closingDay,
    accountDueDay: accountsTable.dueDay,
  };

  const rows = await db
    .select(selectFields)
    .from(txTable)
    .leftJoin(categoriesTable, and(eq(categoriesTable.id, txTable.categoryId), eq(categoriesTable.userId, userId)))
    .innerJoin(accountsTable, and(eq(accountsTable.id, txTable.accountId), eq(accountsTable.userId, userId)))
    .where(and(...conditions))
    .orderBy(...transactionDateOrder(byInvoice ? "asc" : "desc"))
    .limit(safeTake);

  if (byInvoice && filters.ref) {
    const refStr = monthRefToParam(filters.ref);
    const { start, end } = monthRange(filters.ref);
    let mergedRows = rows;

    if (
      invoicePaymentWindow
      && !filters.uncategorized
      && !filters.categoryId
      && filters.kind !== "EXPENSE"
    ) {
      const auxPaymentRows = await db
        .select(selectFields)
        .from(txTable)
        .leftJoin(categoriesTable, and(eq(categoriesTable.id, txTable.categoryId), eq(categoriesTable.userId, userId)))
        .innerJoin(accountsTable, and(eq(accountsTable.id, txTable.accountId), eq(accountsTable.userId, userId)))
        .where(
          and(
            ...sharedConditions,
            isNull(txTable.invoiceRef),
            eq(txTable.kind, "INCOME"),
            or(eq(txTable.isCardPayment, true), isCardInvoicePaymentSql(txTable, accountsTable)),
            gte(txTable.date, invoicePaymentWindow.start),
            lt(txTable.date, invoicePaymentWindow.end),
          ),
        )
        .orderBy(...transactionDateOrder("asc"))
        .limit(200);

      if (auxPaymentRows.length > 0) {
        const seenIds = new Set(rows.map((r) => r.id));
        const extra = auxPaymentRows.filter((r) => !seenIds.has(r.id));
        if (extra.length > 0) {
          mergedRows = [...rows, ...extra].sort((a, b) => {
            const ta = (a.date instanceof Date ? a.date : new Date(a.date)).getTime();
            const tb = (b.date instanceof Date ? b.date : new Date(b.date)).getTime();
            return ta - tb || a.id.localeCompare(b.id);
          });
        }
      }
    }

    return mergedRows.filter((row) => {
      if (row.invoiceRef) return true;
      const isCardPaymentLine = isCardInvoicePaymentTransaction({
        accountType: row.accountType,
        kind: row.kind,
        description: row.description,
        isCardPayment: row.isCardPayment,
      });
      if (!isCardPaymentLine) return true;
      const dueDate = invoiceDueDateForRef(refStr, row.accountDueDay);
      if (!dueDate) {
        return row.date >= start && row.date < end;
      }
      const bounds = invoiceCycleBoundsFromDueDate(dueDate, row.accountClosingDay, row.accountDueDay);
      const txDate = (row.date instanceof Date ? row.date : new Date(row.date)).toISOString().slice(0, 10);
      return isDateInInvoicePaymentWindow(
        txDate,
        {
          invoiceRef: refStr,
          dueDate,
          periodStart: bounds?.periodStart ?? null,
          closesOn: bounds?.closesOn ?? null,
        },
        null,
      );
    });
  }

  return rows;
}

export async function getOpenFinanceInvoices(userId: string) {
  return db.select({ invoiceRef: openFinanceInvoices.invoiceRef, totalAmountCents: openFinanceInvoices.totalAmountCents })
    .from(openFinanceInvoices).where(eq(openFinanceInvoices.userId, userId)).then((rows) => rows.filter((row): row is typeof row & { totalAmountCents: number } => row.totalAmountCents !== null));
}

/**
 * Busca a contraparte de cada grupo de transferência em UMA única query extra (sem N+1).
 * Retorna mapa: groupId -> { fromAccountName, toAccountName, fromAccountId, toAccountId }.
 */
export async function getTransferCounterparts(
  userId: string,
  groupIds: string[],
): Promise<
  Map<
    string,
    {
      fromAccountName: string;
      toAccountName: string;
      fromAccountId: string;
      toAccountId: string;
    }
  >
> {
  const cleanIds = Array.from(new Set(groupIds.filter(Boolean)));
  const map = new Map<
    string,
    {
      fromAccountName: string;
      toAccountName: string;
      fromAccountId: string;
      toAccountId: string;
    }
  >();
  if (cleanIds.length === 0) return map;

  const rows = await db
    .select({
      groupId: txTable.transferGroupId,
      kind: txTable.kind,
      accountId: txTable.accountId,
      accountName: accountsTable.name,
    })
    .from(txTable)
    .innerJoin(accountsTable, eq(accountsTable.id, txTable.accountId))
    .where(and(eq(txTable.userId, userId), inArray(txTable.transferGroupId, cleanIds)));

  for (const r of rows) {
    if (!r.groupId) continue;
    const current = map.get(r.groupId) ?? {
      fromAccountName: "",
      toAccountName: "",
      fromAccountId: "",
      toAccountId: "",
    };
    if (r.kind === "EXPENSE") {
      current.fromAccountName = r.accountName;
      current.fromAccountId = r.accountId;
    } else if (r.kind === "INCOME") {
      current.toAccountName = r.accountName;
      current.toAccountId = r.accountId;
    }
    map.set(r.groupId, current);
  }

  return map;
}

export async function getTotalSavedCents(userId: string, connection: Pick<typeof db, "select"> = db): Promise<number> {
  const [row] = await connection
    .select({ total: sql<number>`coalesce(sum(${goalsTable.savedCents}), 0)::int` })
    .from(goalsTable)
    .where(and(eq(goalsTable.userId, userId), eq(goalsTable.archived, false)));
  return Number(row?.total ?? 0);
}

/**
 * Só o saldo guardado na meta de reserva de emergência (kind = EMERGENCY_FUND) â€”
 * diferente de `getTotalSavedCents`, que soma TODAS as metas. Usado onde o
 * número precisa representar especificamente "quanto já tenho de colchão", não
 * o total guardado em tudo (reserva + viagem + o que for). Misturar os dois
 * infla a reserva com dinheiro que já tem outro destino.
 */
export async function getEmergencyFundSavedCents(userId: string): Promise<number> {
  const [row] = await db
    .select({ total: sql<number>`coalesce(sum(${goalsTable.savedCents}), 0)::int` })
    .from(goalsTable)
    .where(
      and(
        eq(goalsTable.userId, userId),
        eq(goalsTable.archived, false),
        eq(goalsTable.kind, "EMERGENCY_FUND"),
      ),
    );
  return Number(row?.total ?? 0);
}

// ---------------------------------------------------------------- orçamento

export type BudgetStatus = "sem-limite" | "ok" | "atencao" | "estourou";

export type BudgetRow = {
  categoryId: string;
  name: string;
  color: string;
  nature: "FIXED" | "VARIABLE";
  /** null = categoria ainda sem limite definido para o mês. */
  limitCents: number | null;
  rollover: boolean;
  rolloverCarryCents: number;
  effectiveLimitCents: number;
  spentCents: number;
  /** Quanto ainda cabe (negativo = estourou). */
  remainingCents: number;
  /** % do limite já consumido. 0 quando não há limite. */
  usedPct: number;
  status: BudgetStatus;
  /**
   * Estimativa de quanto a categoria vai fechar o mês mantendo o ritmo atual.
   * Só faz sentido no mês corrente â€” nos outros vem igual ao gasto real.
   */
  projectedCents: number;
  suggestedLimitCents?: number | null;
  suggestionLabel?: string | null;
};

export type BudgetOverview = {
  rows: BudgetRow[];
  totalLimitCents: number;
  /** Gasto total do mês, incluindo o que está fora do orçamento. */
  totalSpentCents: number;
  /** Gasto apenas nas categorias que têm limite â€” é o que o orçamento acompanha. */
  budgetedSpentCents: number;
  /** Gasto em categorias que ainda não têm limite. */
  unbudgetedSpentCents: number;
  /** Gasto em lançamentos sem categoria nenhuma. */
  uncategorizedSpentCents: number;
  incomeCents: number;
  /** Há orçamento no mês anterior para copiar? */
  previousMonthHasBudgets: boolean;
  /** Fração do mês já decorrida (0 a 1). 1 para meses passados. */
  monthProgress: number;
};

/** Quanto do mês já passou â€” usado para projetar o fechamento. */
function monthProgressFor(ref: MonthRef): number {
  const now = new Date();
  const current = now.getFullYear() === ref.year && now.getMonth() + 1 === ref.month;
  if (!current) {
    const isFuture =
      ref.year > now.getFullYear() ||
      (ref.year === now.getFullYear() && ref.month > now.getMonth() + 1);
    return isFuture ? 0 : 1;
  }
  const daysInMonth = new Date(ref.year, ref.month, 0).getDate();
  return Math.min(1, now.getDate() / daysInMonth);
}

function statusFor(limitCents: number | null, usedPct: number): BudgetStatus {
  if (limitCents === null) return "sem-limite";
  if (usedPct > 100) return "estourou";
  if (usedPct >= 80) return "atencao";
  return "ok";
}

/**
 * Limite x gasto real por categoria no mês.
 * Traz também as categorias que gastaram sem ter limite definido â€” são
 * exatamente as que o usuário precisa enxergar para fechar o orçamento.
 */
export async function getBudgetOverview(userId: string, ref: MonthRef): Promise<BudgetOverview> {
  const previous = shiftMonth(ref, -1);
  const m2 = shiftMonth(ref, -2);
  const m3 = shiftMonth(ref, -3);

  const [
    budgetRows,
    breakdownByMonth,
    summary,
    previousBudgets,
    allCategories,
  ] = await Promise.all([
    db
      .select({
        categoryId: budgetsTable.categoryId,
        limitCents: budgetsTable.limitCents,
        rollover: budgetsTable.rollover,
      })
      .from(budgetsTable)
      .where(
        and(
          eq(budgetsTable.userId, userId),
          eq(budgetsTable.periodYear, ref.year),
          eq(budgetsTable.periodMonth, ref.month),
        ),
      ),
    getCategoryBreakdownRange(userId, m3, ref),
    getMonthSummary(userId, ref),
    db
      .select({
        categoryId: budgetsTable.categoryId,
        limitCents: budgetsTable.limitCents,
      })
      .from(budgetsTable)
      .where(
        and(
          eq(budgetsTable.userId, userId),
          eq(budgetsTable.periodYear, previous.year),
          eq(budgetsTable.periodMonth, previous.month),
        ),
      ),
    db
      .select({
        id: categoriesTable.id,
        name: categoriesTable.name,
        color: categoriesTable.color,
        nature: categoriesTable.nature,
      })
      .from(categoriesTable)
      .where(
        and(
          eq(categoriesTable.userId, userId),
          eq(categoriesTable.archived, false),
          eq(categoriesTable.kind, "EXPENSE"),
        ),
      ),
  ]);

  const spending = breakdownByMonth.get(monthRefToParam(ref)) ?? [];
  const breakdownM1 = breakdownByMonth.get(monthRefToParam(previous)) ?? [];
  const breakdownM2 = breakdownByMonth.get(monthRefToParam(m2)) ?? [];
  const breakdownM3 = breakdownByMonth.get(monthRefToParam(m3)) ?? [];

  const budgetById = new Map(budgetRows.map((b) => [b.categoryId, b]));
  const prevLimitById = new Map(previousBudgets.map((b) => [b.categoryId, b.limitCents]));
  const prevSpentById = new Map(breakdownM1.map((s) => [s.id, s.totalCents]));
  const spentById = new Map(spending.map((s) => [s.id, s.totalCents]));
  const progress = monthProgressFor(ref);

  // Todas as categorias de gasto aparecem — é aqui que o usuário define o teto,
  // inclusive das que ainda não tiveram movimento no mês.
  const rows: BudgetRow[] = allCategories.map((c) => {
    const budget = budgetById.get(c.id);
    const limitCents = budget?.limitCents ?? null;
    const rollover = budget?.rollover ?? false;
    const spentCents = spentById.get(c.id) ?? 0;

    const { rolloverCarryCents, effectiveLimitCents } =
      limitCents === null
        ? { rolloverCarryCents: 0, effectiveLimitCents: 0 }
        : computeBudgetRollover({
            limitCents,
            rollover,
            previousLimitCents: prevLimitById.get(c.id) ?? null,
            previousSpentCents: prevSpentById.get(c.id) ?? 0,
          });

    const usedPct =
      limitCents !== null && effectiveLimitCents > 0
        ? Math.round((spentCents / effectiveLimitCents) * 1000) / 10
        : 0;

    const historyM1 = breakdownM1.find((s) => s.id === c.id)?.totalCents ?? 0;
    const historyM2 = breakdownM2.find((s) => s.id === c.id)?.totalCents ?? 0;
    const historyM3 = breakdownM3.find((s) => s.id === c.id)?.totalCents ?? 0;
    const window = getCategoryHistoryWindow([historyM1, historyM2, historyM3]);
    const suggestion = calculateCategorySuggestion(window);

    return {
      categoryId: c.id,
      name: c.name,
      color: c.color,
      nature: c.nature as "FIXED" | "VARIABLE",
      limitCents,
      rollover,
      rolloverCarryCents,
      effectiveLimitCents,
      spentCents,
      remainingCents: limitCents === null ? 0 : effectiveLimitCents - spentCents,
      usedPct,
      status: statusFor(limitCents, usedPct),
      projectedCents: progress > 0 ? Math.round(spentCents / progress) : spentCents,
      suggestedLimitCents: suggestion.suggestedCents > 0 ? suggestion.suggestedCents : null,
      suggestionLabel: suggestion.suggestedCents > 0 ? suggestion.label : null,
    };
  });

  // Estourados primeiro, depois em atenção, depois por gasto. As categorias sem
  // limite ficam no fim, com as que já gastaram na frente das paradas.
  const order: Record<BudgetStatus, number> = { estourou: 0, atencao: 1, ok: 2, "sem-limite": 3 };
  rows.sort(
    (a, b) =>
      order[a.status] - order[b.status] ||
      b.spentCents - a.spentCents ||
      a.name.localeCompare(b.name, "pt-BR"),
  );

  return {
    rows,
    totalLimitCents: rows
      .filter((r) => r.limitCents !== null)
      .reduce((acc, r) => acc + r.effectiveLimitCents, 0),
    totalSpentCents: summary.expenseCents,
    budgetedSpentCents: rows
      .filter((r) => r.limitCents !== null)
      .reduce((acc, r) => acc + r.spentCents, 0),
    unbudgetedSpentCents: rows
      .filter((r) => r.limitCents === null)
      .reduce((acc, r) => acc + r.spentCents, 0),
    uncategorizedSpentCents: spending.find((s) => s.id === "sem-categoria")?.totalCents ?? 0,
    incomeCents: summary.incomeCents,
    previousMonthHasBudgets: previousBudgets.length > 0,
    monthProgress: progress,
  };
}

// ------------------------------------------------------- lançamentos recorrentes

export type RecurringRuleRow = {
  id: string;
  description: string;
  amountCents: number;
  kind: "INCOME" | "EXPENSE";
  nature: "FIXED" | "VARIABLE";
  dayOfMonth: number;
  active: boolean;
  notes: string | null;
  categoryId: string | null;
  categoryName: string | null;
  categoryColor: string | null;
  accountId: string;
  accountName: string;
  startYear: number;
  startMonth: number;
  endYear: number | null;
  endMonth: number | null;
  /** A regra já virou lançamento no mês consultado? */
  generated: boolean;
  /** A regra está vigente no mês consultado (dentro de início/fim e ativa)? */
  dueThisMonth: boolean;
};

export type RecurringStatus = {
  rules: RecurringRuleRow[];
  pending: RecurringRuleRow[];
  pendingIncomeCents: number;
  pendingExpenseCents: number;
  /** Soma de tudo que é gasto recorrente vigente no mês. */
  monthlyExpenseCents: number;
  monthlyIncomeCents: number;
};

function periodValue(year: number, month: number): number {
  return year * 12 + month;
}

export async function getRecurringStatus(userId: string, ref: MonthRef): Promise<RecurringStatus> {
  const { start, end } = monthRange(ref);

  const [rules, generated] = await Promise.all([
    db
      .select({
        id: recurringRulesTable.id,
        description: recurringRulesTable.description,
        amountCents: recurringRulesTable.amountCents,
        kind: recurringRulesTable.kind,
        nature: recurringRulesTable.nature,
        dayOfMonth: recurringRulesTable.dayOfMonth,
        active: recurringRulesTable.active,
        notes: recurringRulesTable.notes,
        categoryId: recurringRulesTable.categoryId,
        categoryName: categoriesTable.name,
        categoryColor: categoriesTable.color,
        accountId: recurringRulesTable.accountId,
        accountName: accountsTable.name,
        startYear: recurringRulesTable.startYear,
        startMonth: recurringRulesTable.startMonth,
        endYear: recurringRulesTable.endYear,
        endMonth: recurringRulesTable.endMonth,
      })
      .from(recurringRulesTable)
      .leftJoin(categoriesTable, eq(categoriesTable.id, recurringRulesTable.categoryId))
      .innerJoin(accountsTable, eq(accountsTable.id, recurringRulesTable.accountId))
      .where(eq(recurringRulesTable.userId, userId))
      .orderBy(asc(recurringRulesTable.dayOfMonth), asc(recurringRulesTable.description)),

    db
      .selectDistinct({ ruleId: txTable.recurringRuleId })
      .from(txTable)
      .where(and(eq(txTable.userId, userId), gte(txTable.date, start), lt(txTable.date, end))),
  ]);

  const generatedIds = new Set(generated.map((g) => g.ruleId).filter(Boolean) as string[]);
  const current = periodValue(ref.year, ref.month);

  const rows: RecurringRuleRow[] = rules.map((r) => {
    const startsBy = periodValue(r.startYear, r.startMonth) <= current;
    const endsAfter =
      r.endYear === null || r.endMonth === null || periodValue(r.endYear, r.endMonth) >= current;

    return {
      ...r,
      kind: r.kind as "INCOME" | "EXPENSE",
      nature: r.nature as "FIXED" | "VARIABLE",
      generated: generatedIds.has(r.id),
      dueThisMonth: r.active && startsBy && endsAfter,
    };
  });

  const pending = rows.filter((r) => r.dueThisMonth && !r.generated);
  const due = rows.filter((r) => r.dueThisMonth);

  return {
    rules: rows,
    pending,
    pendingIncomeCents: pending
      .filter((r) => r.kind === "INCOME")
      .reduce((acc, r) => acc + r.amountCents, 0),
    pendingExpenseCents: pending
      .filter((r) => r.kind === "EXPENSE")
      .reduce((acc, r) => acc + r.amountCents, 0),
    monthlyIncomeCents: due
      .filter((r) => r.kind === "INCOME")
      .reduce((acc, r) => acc + r.amountCents, 0),
    monthlyExpenseCents: due
      .filter((r) => r.kind === "EXPENSE")
      .reduce((acc, r) => acc + r.amountCents, 0),
  };
}

// ---------------------------------------------------------------- dívidas

export type DebtRow = {
  payments: import("@/lib/debt-payment-note").DebtPayment[];
  id: string;
  name: string;
  creditor: string | null;
  kind: string;
  balanceCents: number;
  monthlyRateBps: number;
  minimumPaymentCents: number;
  dueDay: number;
  note: string | null;
  /** Quanto esta dívida cobra de juros por mês no saldo atual. */
  monthlyInterestCents: number;
  paidSoFarCents: number;
};

export type DebtOverview = {
  debts: DebtRow[];
  totalBalanceCents: number;
  totalMonthlyInterestCents: number;
  totalMinimumCents: number;
};

export async function getDebtOverview(userId: string): Promise<DebtOverview> {
  const rows = await db
    .select()
    .from(debtsTable)
    .where(and(eq(debtsTable.userId, userId), eq(debtsTable.archived, false)))
    .orderBy(desc(debtsTable.monthlyRateBps), asc(debtsTable.name));

  if (!rows.length) {
    return { debts: [], totalBalanceCents: 0, totalMonthlyInterestCents: 0, totalMinimumCents: 0 };
  }

  const paid = await db
    .select({
      debtId: debtPayments.debtId,
      total: sql<number>`coalesce(sum(${debtPayments.amountCents}), 0)::int`,
    })
    .from(debtPayments)
    .where(
      inArray(
        debtPayments.debtId,
        rows.map((d) => d.id),
      ),
    )
    .groupBy(debtPayments.debtId);

  const paidById = new Map(paid.map((p) => [p.debtId, Number(p.total)]));
  const paymentRows = await db.select().from(debtPayments)
    .where(inArray(debtPayments.debtId, rows.map(d => d.id)))
    .orderBy(desc(debtPayments.date), desc(debtPayments.id));
  const { parseDebtPaymentNote } = await import("@/lib/debt-payment-note");

  const debts: DebtRow[] = rows.map((d) => ({
    payments: paymentRows.filter(p => p.debtId === d.id).map(p => ({ id: p.id, amountCents: p.amountCents, date: p.date, ...parseDebtPaymentNote(p.note) })),
    id: d.id,
    name: d.name,
    creditor: d.creditor,
    kind: d.kind,
    balanceCents: d.balanceCents,
    monthlyRateBps: d.monthlyRateBps,
    minimumPaymentCents: d.minimumPaymentCents,
    dueDay: d.dueDay,
    note: d.note,
    monthlyInterestCents: monthlyInterestCents(d.balanceCents, d.monthlyRateBps),
    paidSoFarCents: paidById.get(d.id) ?? 0,
  }));

  return {
    debts,
    totalBalanceCents: debts.reduce((acc, d) => acc + d.balanceCents, 0),
    totalMonthlyInterestCents: debts.reduce((acc, d) => acc + d.monthlyInterestCents, 0),
    totalMinimumCents: debts.reduce((acc, d) => acc + d.minimumPaymentCents, 0),
  };
}

// ---------------------------------------------------------------- saldo das contas

export type AccountBalance = {
  id: string;
  name: string;
  type: string;
  institution: string | null;
  color: string;
  openingBalanceCents: number;
  openingBalanceDate: Date | null;
  incomeCents: number;
  expenseCents: number;
  balanceCents: number;
  transactionCount: number;
  financeMode: string;
  bankBalanceCents: number | null;
  bankBalanceAt: Date | null;
};

export type BalancesOverview = {
  /** Só contas comuns â€” cartão de crédito é só demonstrativo, sem saldo aqui. */
  accounts: AccountBalance[];
  availableCents: number;
  /** Soma das contas de investimento (fora de availableCents, dentro do patrimônio). */
  investedCents: number;
  savedInGoalsCents: number;
  allocatedInAccountsCents: number;
  debtBalanceCents: number;
  netWorthCents: number;
  /** Alguma conta ainda está sem saldo inicial informado? */
  needsOpeningBalance: boolean;
  totalIncomplete: boolean;
};

export async function getBalances(userId: string, connection: Pick<typeof db, "select"> = db): Promise<BalancesOverview> {
  const accountRows = (
    await connection
      .select()
      .from(accountsTable)
      .where(and(eq(accountsTable.userId, userId), eq(accountsTable.archived, false)))
      .orderBy(asc(accountsTable.type), asc(accountsTable.createdAt))
  ).filter((a) => a.type !== "CREDIT_CARD");

  if (!accountRows.length) {
    return {
      accounts: [],
      availableCents: 0,
      investedCents: 0,
      savedInGoalsCents: 0,
      allocatedInAccountsCents: 0,
      debtBalanceCents: 0,
      netWorthCents: 0,
      needsOpeningBalance: false,
      totalIncomplete: false,
    };
  }

  const [movements, goalRows, debtRows] = await Promise.all([
    // Só contam os lançamentos a partir da data do saldo inicial de cada conta.
    connection
      .select({
        accountId: txTable.accountId,
        kind: txTable.kind,
        total: sql<number>`coalesce(sum(${txTable.amountCents}), 0)::int`,
        count: sql<number>`count(*)::int`,
      })
      .from(txTable)
      .innerJoin(accountsTable, and(eq(accountsTable.id, txTable.accountId), eq(accountsTable.userId, userId)))
      .where(
        and(
          eq(txTable.userId, userId),
          or(isNull(txTable.externalStatus), eq(txTable.externalStatus, "POSTED")),
          sql`(${accountsTable.openingBalanceDate} is null or ${txTable.date} >= ${accountsTable.openingBalanceDate})`,
        ),
      )
      .groupBy(txTable.accountId, txTable.kind),

    connection
      .select({
        savedCents: goalsTable.savedCents,
        accountId: goalsTable.accountId,
      })
      .from(goalsTable)
      .where(and(eq(goalsTable.userId, userId), eq(goalsTable.archived, false))),

    connection
      .select({ total: sql<number>`coalesce(sum(${debtsTable.balanceCents}), 0)::int` })
      .from(debtsTable)
      .where(and(eq(debtsTable.userId, userId), eq(debtsTable.archived, false))),
  ]);

  const income = new Map<string, number>();
  const expense = new Map<string, number>();
  const counts = new Map<string, number>();

  for (const m of movements) {
    const target = m.kind === "INCOME" ? income : expense;
    target.set(m.accountId, (target.get(m.accountId) ?? 0) + Number(m.total));
    counts.set(m.accountId, (counts.get(m.accountId) ?? 0) + Number(m.count));
  }

  const accounts: AccountBalance[] = accountRows.map((a) => {
    const incomeCents = income.get(a.id) ?? 0;
    const expenseCents = expense.get(a.id) ?? 0;

    return {
      id: a.id,
      name: a.name,
      type: a.type,
      institution: a.institution,
      color: a.color,
      openingBalanceCents: a.openingBalanceCents,
      openingBalanceDate: a.openingBalanceDate ? new Date(a.openingBalanceDate) : null,
      incomeCents,
      expenseCents,
      balanceCents: a.financeMode === "integracao" ? (a.bankBalanceCents ?? 0) : accountBalance({ openingCents: a.openingBalanceCents, incomeCents, expenseCents }),
      transactionCount: counts.get(a.id) ?? 0,
      financeMode: a.financeMode,
      bankBalanceCents: a.bankBalanceCents,
      bankBalanceAt: a.bankBalanceAt,
    };
  });

  const totalIncomplete = accounts.some((a) => a.financeMode === "integracao" && a.bankBalanceCents === null);
  const sumOf = (rows: AccountBalance[]) => rows.reduce((acc, a) => acc + (a.financeMode === "integracao" ? (a.bankBalanceCents ?? 0) : a.balanceCents), 0);
  const availableCents = sumOf(accounts.filter((a) => a.type !== "INVESTMENT"));
  const investedCents = sumOf(accounts.filter((a) => a.type === "INVESTMENT"));
  const debtBalanceCents = Number(debtRows[0]?.total ?? 0);

  const activeAccountIds = new Set(accountRows.map((a) => a.id));
  let allocatedInAccountsCents = 0;
  let savedInGoals = 0;
  for (const g of goalRows) {
    const saved = Number(g.savedCents ?? 0);
    if (g.accountId && activeAccountIds.has(g.accountId)) {
      allocatedInAccountsCents += saved;
    } else {
      savedInGoals += saved;
    }
  }

  return {
    accounts,
    availableCents,
    investedCents,
    savedInGoalsCents: savedInGoals,
    allocatedInAccountsCents,
    debtBalanceCents,
    netWorthCents: netWorth({
      availableCents: availableCents + investedCents,
      savedInGoalsCents: savedInGoals,
      debtBalanceCents,
    }),
    needsOpeningBalance: accounts.some(
      (a) => a.financeMode === "manual" && a.openingBalanceCents === 0 && a.openingBalanceDate === null,
    ),
    totalIncomplete,
  };
}

// ---------------------------------------------------------------- contas a pagar

export type BillGroupingRow = {
  id: string;
  name: string;
  color: string;
};

export async function getBillGroupings(userId: string): Promise<BillGroupingRow[]> {
  return db
    .select({ id: billGroupingsTable.id, name: billGroupingsTable.name, color: billGroupingsTable.color })
    .from(billGroupingsTable)
    .where(and(eq(billGroupingsTable.userId, userId), eq(billGroupingsTable.archived, false)))
    .orderBy(asc(billGroupingsTable.name));
}

export type BillRuleParticipantRow = { id: string; name: string; phone: string | null };

export type BillRuleRow = {
  id: string;
  name: string;
  type: "INDIVIDUAL" | "GROUP";
  active: boolean;
  dueDay: number | null;
  groupingId: string | null;
  groupingName: string | null;
  participants: BillRuleParticipantRow[];
  /** Já existe uma conta gerada desta regra no mês consultado? */
  generated: boolean;
};

export type BillRulesStatus = {
  rules: BillRuleRow[];
  pending: BillRuleRow[];
};

/**
 * Regras de conta recorrente ("Conta de luz", "Assinatura X") e se já geraram
 * a conta deste mês â€” mesmo espírito de `getRecurringStatus`/
 * `getGoalRecurringStatus`, mas sem valor fixo (o valor de uma conta varia
 * todo mês, então não tem "amountCents" pendente pra somar) e sem janela de
 * início/fim (só ativa/pausada â€” ver `src/lib/bills.ts` pra divisão de valor).
 */
export async function getBillRulesStatus(userId: string, ref: MonthRef): Promise<BillRulesStatus> {
  const [rules, participants, generated] = await Promise.all([
    db
      .select({
        id: billRulesTable.id,
        name: billRulesTable.name,
        type: billRulesTable.type,
        active: billRulesTable.active,
        dueDay: billRulesTable.dueDay,
        groupingId: billRulesTable.groupingId,
        groupingName: billGroupingsTable.name,
      })
      .from(billRulesTable)
      .leftJoin(billGroupingsTable, eq(billGroupingsTable.id, billRulesTable.groupingId))
      .where(eq(billRulesTable.userId, userId))
      .orderBy(asc(billRulesTable.name)),

    db
      .select({
        id: billRuleParticipantsTable.id,
        ruleId: billRuleParticipantsTable.ruleId,
        name: billRuleParticipantsTable.name,
        phone: billRuleParticipantsTable.phone,
      })
      .from(billRuleParticipantsTable)
      .innerJoin(billRulesTable, eq(billRulesTable.id, billRuleParticipantsTable.ruleId))
      .where(eq(billRulesTable.userId, userId)),

    db
      .selectDistinct({ ruleId: billsTable.ruleId })
      .from(billsTable)
      .where(
        and(
          eq(billsTable.userId, userId),
          eq(billsTable.year, ref.year),
          eq(billsTable.month, ref.month),
        ),
      ),
  ]);

  const participantsByRule = new Map<string, BillRuleParticipantRow[]>();
  for (const p of participants) {
    const list = participantsByRule.get(p.ruleId) ?? [];
    list.push({ id: p.id, name: p.name, phone: p.phone });
    participantsByRule.set(p.ruleId, list);
  }

  const generatedIds = new Set(generated.map((g) => g.ruleId).filter(Boolean) as string[]);

  const rows: BillRuleRow[] = rules.map((r) => ({
    ...r,
    type: r.type as "INDIVIDUAL" | "GROUP",
    participants: participantsByRule.get(r.id) ?? [],
    generated: generatedIds.has(r.id),
  }));

  return {
    rules: rows,
    pending: rows.filter((r) => r.active && !r.generated),
  };
}

export type BillParticipantRow = {
  id: string;
  name: string;
  phone: string | null;
  amountCents: number;
  paid: boolean;
};

export type BillRow = {
  id: string;
  ruleId: string | null;
  name: string;
  type: "INDIVIDUAL" | "GROUP";
  year: number;
  month: number;
  totalCents: number;
  paid: boolean;
  dueDay: number | null;
  note: string | null;
  groupingId: string | null;
  groupingName: string | null;
  participants: BillParticipantRow[];
};

/** Todas as contas (recorrentes já geradas + avulsas) de um mês. */
export async function getBillsForMonth(userId: string, ref: MonthRef): Promise<BillRow[]> {
  const [rows, participants] = await Promise.all([
    db
      .select({
        id: billsTable.id,
        ruleId: billsTable.ruleId,
        name: billsTable.name,
        type: billsTable.type,
        year: billsTable.year,
        month: billsTable.month,
        totalCents: billsTable.totalCents,
        paid: billsTable.paid,
        dueDay: billsTable.dueDay,
        note: billsTable.note,
        groupingId: billsTable.groupingId,
        groupingName: billGroupingsTable.name,
      })
      .from(billsTable)
      .leftJoin(billGroupingsTable, eq(billGroupingsTable.id, billsTable.groupingId))
      .where(
        and(eq(billsTable.userId, userId), eq(billsTable.year, ref.year), eq(billsTable.month, ref.month)),
      )
      .orderBy(asc(billsTable.name)),

    db
      .select({
        id: billParticipantsTable.id,
        billId: billParticipantsTable.billId,
        name: billParticipantsTable.name,
        phone: billParticipantsTable.phone,
        amountCents: billParticipantsTable.amountCents,
        paid: billParticipantsTable.paid,
      })
      .from(billParticipantsTable)
      .innerJoin(billsTable, eq(billsTable.id, billParticipantsTable.billId))
      .where(
        and(eq(billsTable.userId, userId), eq(billsTable.year, ref.year), eq(billsTable.month, ref.month)),
      ),
  ]);

  const participantsByBill = new Map<string, BillParticipantRow[]>();
  for (const p of participants) {
    const list = participantsByBill.get(p.billId) ?? [];
    list.push({ id: p.id, name: p.name, phone: p.phone, amountCents: p.amountCents, paid: p.paid });
    participantsByBill.set(p.billId, list);
  }

  return rows.map((r) => ({
    ...r,
    type: r.type as "INDIVIDUAL" | "GROUP",
    participants: participantsByBill.get(r.id) ?? [],
  }));
}

/**
 * Detecta assinaturas mensais/anuais nos últimos 400 dias,
 * apontando as que ainda não foram cadastradas e variações de aumento de preço.
 */
export async function getDetectedSubscriptions(userId: string, connection: Pick<typeof db, "select"> = db) {
  const now = new Date();
  const historyStart = new Date(now.getTime() - 400 * 24 * 60 * 60 * 1000);
  const [txs, rules] = await Promise.all([
    connection
      .select({
        id: txTable.id,
        description: txTable.description,
        amountCents: txTable.amountCents,
        date: txTable.date,
        categoryName: categoriesTable.name,
        isTransfer: txTable.isTransfer,
        isCardPayment: txTable.isCardPayment,
        installmentGroupId: txTable.installmentGroupId,
        accountType: accountsTable.type,
      })
      .from(txTable)
      .leftJoin(categoriesTable, and(eq(categoriesTable.id, txTable.categoryId), eq(categoriesTable.userId, userId)))
      .innerJoin(accountsTable, and(eq(accountsTable.id, txTable.accountId), eq(accountsTable.userId, userId)))
      .where(
        and(
          eq(txTable.userId, userId),
          eq(txTable.kind, "EXPENSE"),
          eq(txTable.isTransfer, false),
          eq(txTable.isCardPayment, false),
          or(isNull(txTable.externalStatus), eq(txTable.externalStatus, "POSTED")),
          isNull(txTable.installmentGroupId),
          sql`${accountsTable.type} <> 'INVESTMENT'`,
          gte(txTable.date, historyStart),
          lt(txTable.date, now),
        ),
      )
      .orderBy(desc(txTable.date)),
    connection
      .select({
        description: recurringRulesTable.description,
      })
      .from(recurringRulesTable)
      .where(and(eq(recurringRulesTable.userId, userId), eq(recurringRulesTable.active, true))),
  ]);

  return detectSubscriptions(
    txs,
    rules.map((r) => r.description),
    now,
  );
}

export type CreditCardOverviewRow = {
  id: string;
  name: string;
  institution: string | null;
  closingDay: number | null;
  dueDay: number | null;
  creditLimitCents: number | null;
  availableCreditCents: number | null;
  invoiceCents: number;
  usedLimitCents: number | null;
  invoiceRef: string | null;
  invoiceStatus?: "closed" | "open";
  nextInvoiceCents?: number | null;
  nextInvoiceRef?: string | null;
};

/** Resumo de cartões de crédito ativos com fatura atual e limite usado. */
export async function getCreditCardsOverview(
  userId: string,
  now = new Date(),
  connection: Pick<typeof db, "select"> = db,
): Promise<CreditCardOverviewRow[]> {
  const cardAccounts = await connection
    .select({
      id: accountsTable.id,
      name: accountsTable.name,
      institution: accountsTable.institution,
      closingDay: accountsTable.closingDay,
      dueDay: accountsTable.dueDay,
      creditLimitCents: accountsTable.creditLimitCents,
      availableCreditCents: accountsTable.availableCreditCents,
    })
    .from(accountsTable)
    .where(
      and(
        eq(accountsTable.userId, userId),
        eq(accountsTable.type, "CREDIT_CARD"),
        eq(accountsTable.archived, false),
      ),
    )
    .orderBy(asc(accountsTable.createdAt));

  if (!cardAccounts.length) return [];

  const civilToday = getCivilToday(now);
  const currentMonthRef = todayRef(now).slice(0, 7);

  type CardCycleCandidate = {
    ref: string;
    periodStart: Date | null;
    closesOn: Date | null;
    dueOn: Date | null;
  };

  const toCandidate = (cycle: InvoiceCycle): CardCycleCandidate => ({
    ref: cycle.ref,
    periodStart: cycle.periodStart,
    closesOn: cycle.closesOn,
    dueOn: cycle.dueOn,
  });

  const cardCycles = cardAccounts.map((card) => {
    let closedPending: CardCycleCandidate | null = null;
    let open: CardCycleCandidate = {
      ref: currentMonthRef,
      periodStart: null,
      closesOn: null,
      dueOn: null,
    };

    if (card.closingDay && card.dueDay) {
      try {
        const resolved = resolveCardCycles(civilToday, card.closingDay, card.dueDay);
        closedPending = resolved.closedPending ? toCandidate(resolved.closedPending) : null;
        open = toCandidate(resolved.open);
      } catch {
        // Valores fora de 1-31 usam o mês corrente como referência.
      }
    }

    return { card, closedPending, open };
  });

  const cardIds = cardAccounts.map((card) => card.id);
  const cycleRefs = [
    ...new Set(
      cardCycles
        .flatMap((c) => [c.closedPending?.ref, c.open.ref])
        .filter((r): r is string => Boolean(r)),
    ),
  ];

  const invoiceMap = new Map<string, { totalAmountCents: number; dueDate: string | null }>();
  if (cycleRefs.length > 0) {
    const invoiceRows = await connection
      .select({
        accountId: openFinanceInvoices.accountId,
        invoiceRef: openFinanceInvoices.invoiceRef,
        dueDate: openFinanceInvoices.dueDate,
        totalAmountCents: openFinanceInvoices.totalAmountCents,
      })
      .from(openFinanceInvoices)
      .where(
        and(
          eq(openFinanceInvoices.userId, userId),
          inArray(openFinanceInvoices.accountId, cardIds),
          inArray(openFinanceInvoices.invoiceRef, cycleRefs),
        ),
      );

    for (const row of invoiceRows) {
      if (row.totalAmountCents !== null && !invoiceMap.has(`${row.accountId}:${row.invoiceRef}`)) {
        const dueDate = row.dueDate instanceof Date
          ? row.dueDate.toISOString().slice(0, 10)
          : row.dueDate
            ? new Date(row.dueDate).toISOString().slice(0, 10)
            : null;
        invoiceMap.set(`${row.accountId}:${row.invoiceRef}`, {
          totalAmountCents: row.totalAmountCents,
          dueDate,
        });
      }
    }
  }

  // Soma o bruto líquido de compras/estornos do ciclo para todos os cartões em 1 única query:
  // serve tanto como fallback para cartões sem fatura Open Finance quanto como guarda conservadora
  // contra abatimento duplo caso totalAmountCents da Pluggy já venha líquido de pagamentos antecipados.
  const txSumMap = new Map<string, number>();
  const hasAnyClosedPending = cardCycles.some((c) => c.closedPending !== null);

  if (cardCycles.length > 0) {
    const buildSlotCondition = (cardId: string, candidate: CardCycleCandidate) => {
      const parts = [eq(txTable.accountId, cardId)];
      if (candidate.periodStart && candidate.closesOn) {
        const periodStart00Z = new Date(`${candidate.periodStart.toISOString().slice(0, 10)}T00:00:00.000Z`);
        const closesOn2359Z = new Date(`${candidate.closesOn.toISOString().slice(0, 10)}T23:59:59.999Z`);
        parts.push(
          transactionsInInvoice(
            candidate.ref,
            and(
              gte(txTable.date, periodStart00Z),
              lte(txTable.date, closesOn2359Z),
            ),
          ),
        );
      } else {
        parts.push(transactionsInInvoice(candidate.ref, undefined));
      }
      return and(...parts)!;
    };

    const baseTxWhere = [
      eq(txTable.userId, userId),
      inArray(txTable.accountId, cardIds),
      eq(txTable.isTransfer, false),
      eq(txTable.isCardPayment, false),
      sql`not ${isCardPaymentCreditOnCardSql(txTable)}`,
      or(
        isNull(txTable.externalStatus),
        eq(txTable.externalStatus, "POSTED"),
        eq(txTable.externalStatus, "PENDING"),
      ),
    ];

    if (!hasAnyClosedPending) {
      const perCardConditions = cardCycles.map(({ card, open }) => buildSlotCondition(card.id, open));
      const txSumRows = await connection
        .select({
          accountId: txTable.accountId,
          total: sql<number>`coalesce(sum(case when ${txTable.kind} = 'EXPENSE' then ${txTable.amountCents} else -${txTable.amountCents} end), 0)::int`,
        })
        .from(txTable)
        .where(and(...baseTxWhere, or(...perCardConditions)))
        .groupBy(txTable.accountId);

      const openRefByCard = new Map(cardCycles.map((c) => [c.card.id, c.open.ref]));
      for (const row of txSumRows) {
        const ref = openRefByCard.get(row.accountId);
        if (ref) {
          txSumMap.set(`${row.accountId}:${ref}`, Math.max(0, Number(row.total ?? 0)));
        }
      }
    } else {
      const slotEntries = cardCycles.flatMap(({ card, closedPending, open }) => {
        const slots = closedPending ? [closedPending, open] : [open];
        return slots.map((candidate) => ({
          ref: candidate.ref,
          condition: buildSlotCondition(card.id, candidate),
        }));
      });

      const cycleRefExpr = sql<string>`case ${sql.join(
        slotEntries.map((slot) => sql`when ${slot.condition} then ${slot.ref}`),
        sql` `,
      )} end`;

      const txSumRows = await connection
        .select({
          accountId: txTable.accountId,
          cycleRef: cycleRefExpr,
          total: sql<number>`coalesce(sum(case when ${txTable.kind} = 'EXPENSE' then ${txTable.amountCents} else -${txTable.amountCents} end), 0)::int`,
        })
        .from(txTable)
        .where(and(...baseTxWhere, or(...slotEntries.map((s) => s.condition))))
        .groupBy(txTable.accountId, sql`2`);

      for (const row of txSumRows) {
        if (row.cycleRef) {
          txSumMap.set(`${row.accountId}:${row.cycleRef}`, Math.max(0, Number(row.total ?? 0)));
        }
      }
    }
  }

  const dueDates = cardCycles
    .flatMap(({ card, closedPending, open }) => {
      const candidates = closedPending ? [closedPending, open] : [open];
      return candidates.map((candidate) => {
        const ofDue = invoiceMap.get(`${card.id}:${candidate.ref}`)?.dueDate;
        return ofDue ? new Date(`${ofDue}T12:00:00Z`) : candidate.dueOn ?? civilToday;
      });
    })
    .filter((d) => Number.isFinite(d.getTime()));
  const minDueMs = dueDates.length ? Math.min(...dueDates.map((d) => d.getTime())) : civilToday.getTime();
  const maxDueMs = dueDates.length ? Math.max(...dueDates.map((d) => d.getTime())) : civilToday.getTime();
  const paymentWindowStart = new Date(minDueMs - 35 * 86_400_000);
  const paymentWindowEnd = new Date(maxDueMs + 10 * 86_400_000);

  const paymentCandidates = await loadCardInvoicePaymentCandidates(
    userId,
    paymentWindowStart,
    paymentWindowEnd,
    connection,
  );
  const allCards = cardAccounts.map((c) => ({ cardId: c.id, cardName: c.name, institution: c.institution }));

  const evaluateCandidate = (
    card: (typeof cardAccounts)[number],
    candidate: CardCycleCandidate,
  ): number => {
    const ofInvoice = invoiceMap.get(`${card.id}:${candidate.ref}`);
    const grossCycleCents = txSumMap.get(`${card.id}:${candidate.ref}`) ?? 0;
    const rawInvoiceCents = ofInvoice?.totalAmountCents ?? grossCycleCents;
    const dueDate = ofInvoice?.dueDate ?? (candidate.dueOn ? candidate.dueOn.toISOString().slice(0, 10) : null);
    const paidCents = computeCardInvoicePaidCents(
      {
        cardId: card.id,
        cardName: card.name,
        institution: card.institution,
        invoiceRef: candidate.ref,
        dueDate,
        periodStart: candidate.periodStart ? candidate.periodStart.toISOString().slice(0, 10) : null,
        closesOn: candidate.closesOn ? candidate.closesOn.toISOString().slice(0, 10) : null,
      },
      paymentCandidates,
      { cardCount: cardAccounts.length, allCards },
    );
    return effectiveRemainingInvoiceCents(
      rawInvoiceCents,
      paidCents,
      ofInvoice ? grossCycleCents : null,
    );
  };

  return cardCycles.map(({ card, closedPending, open }) => {
    const openInvoiceCents = evaluateCandidate(card, open);
    let invoiceCents = openInvoiceCents;
    let invoiceRef: string | null = open.ref;
    let invoiceStatus: "closed" | "open" = "open";
    let nextInvoiceCents: number | null = null;
    let nextInvoiceRef: string | null = null;

    if (closedPending) {
      const closedInvoiceCents = evaluateCandidate(card, closedPending);
      if (closedInvoiceCents > 0) {
        invoiceCents = closedInvoiceCents;
        invoiceRef = closedPending.ref;
        invoiceStatus = "closed";
        nextInvoiceCents = openInvoiceCents;
        nextInvoiceRef = open.ref;
      }
    }

    const usedLimitCents =
      card.creditLimitCents !== null && card.creditLimitCents !== undefined
        ? card.availableCreditCents !== null && card.availableCreditCents !== undefined
          ? Math.max(0, card.creditLimitCents - card.availableCreditCents)
          : invoiceCents + (nextInvoiceCents ?? 0)
        : null;

    return {
      id: card.id,
      name: card.name,
      institution: card.institution,
      closingDay: card.closingDay,
      dueDay: card.dueDay,
      creditLimitCents: card.creditLimitCents,
      availableCreditCents: card.availableCreditCents,
      invoiceCents,
      usedLimitCents,
      invoiceRef,
      invoiceStatus,
      nextInvoiceCents,
      nextInvoiceRef,
    };
  });
}

export * from "./split-queries";

/** Só o booleano: chatId nunca sai do servidor. */
export async function isTelegramLinked(userId: string) {
  const rows = await db.select({ one: sql`1` }).from(telegramLinks).where(eq(telegramLinks.userId, userId)).limit(1);
  return rows.length > 0;
}
