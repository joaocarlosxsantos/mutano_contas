import { and, eq, gte, inArray, isNull, lte, or } from "drizzle-orm";
import { db } from "@/db";
import {
  accounts,
  bills,
  openFinanceInvoices,
  recurringRules,
  transactions,
} from "@/db/schema";
import {
  buildCashFlowTimeline,
  type CashFlowTimelineResult,
} from "@/lib/cash-flow-timeline";
import { todayRef } from "@/lib/dates";
import { getBalances } from "@/server/queries";

const LIQUID_ACCOUNT_TYPES = ["CHECKING", "SAVINGS", "CASH"] as const;
const HORIZON_DAYS = 60;

function toUtcYmd(date: Date | string): string {
  const d = date instanceof Date ? date : new Date(date);
  return d.toISOString().slice(0, 10);
}

function listMonthsBetween(startYmd: string, endDate: Date): Array<{ year: number; month: number }> {
  const [startYear, startMonth] = startYmd.split("-").map(Number);
  const endYear = endDate.getUTCFullYear();
  const endMonth = endDate.getUTCMonth() + 1;
  const result: Array<{ year: number; month: number }> = [];
  let y = startYear;
  let m = startMonth;
  while (y * 12 + m <= endYear * 12 + endMonth) {
    result.push({ year: y, month: m });
    m += 1;
    if (m > 12) {
      m = 1;
      y += 1;
    }
  }
  return result;
}

export async function getCashFlowTimeline(
  userId: string,
  now: Date = new Date(),
  connection: Pick<typeof db, "select"> = db,
): Promise<CashFlowTimelineResult | null> {
  const today = todayRef(now);
  const [year, month, day] = today.split("-").map(Number);

  const monthStart = new Date(Date.UTC(year, month - 1, 1, 0, 0, 0));
  const todayStart = new Date(Date.UTC(year, month - 1, day, 0, 0, 0));
  const horizonEnd = new Date(Date.UTC(year, month - 1, day + HORIZON_DAYS, 23, 59, 59, 999));
  const monthsInWindow = listMonthsBetween(today, horizonEnd);

  const [balances, txRows, ruleRows, billRows, invoiceRows] = await Promise.all([
    getBalances(userId, connection),

    connection
      .select({
        date: transactions.date,
        description: transactions.description,
        amountCents: transactions.amountCents,
        kind: transactions.kind,
        isCardPayment: transactions.isCardPayment,
        recurringRuleId: transactions.recurringRuleId,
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
          inArray(accounts.type, [...LIQUID_ACCOUNT_TYPES]),
          eq(transactions.isTransfer, false),
          or(
            isNull(transactions.externalStatus),
            eq(transactions.externalStatus, "POSTED"),
            eq(transactions.externalStatus, "PENDING"),
          ),
          gte(transactions.date, monthStart),
          lte(transactions.date, horizonEnd),
        ),
      ),

    connection
      .select({
        id: recurringRules.id,
        description: recurringRules.description,
        amountCents: recurringRules.amountCents,
        kind: recurringRules.kind,
        dayOfMonth: recurringRules.dayOfMonth,
        startYear: recurringRules.startYear,
        startMonth: recurringRules.startMonth,
        endYear: recurringRules.endYear,
        endMonth: recurringRules.endMonth,
      })
      .from(recurringRules)
      .innerJoin(
        accounts,
        and(eq(accounts.id, recurringRules.accountId), eq(accounts.userId, userId)),
      )
      .where(
        and(
          eq(recurringRules.userId, userId),
          eq(recurringRules.active, true),
          eq(accounts.archived, false),
          inArray(accounts.type, [...LIQUID_ACCOUNT_TYPES]),
        ),
      ),

    connection
      .select({
        name: bills.name,
        totalCents: bills.totalCents,
        dueDay: bills.dueDay,
        year: bills.year,
        month: bills.month,
        paid: bills.paid,
      })
      .from(bills)
      .where(
        and(
          eq(bills.userId, userId),
          eq(bills.paid, false),
          or(...monthsInWindow.map((m) => and(eq(bills.year, m.year), eq(bills.month, m.month)))),
        ),
      ),

    connection
      .select({
        cardName: accounts.name,
        dueDate: openFinanceInvoices.dueDate,
        totalAmountCents: openFinanceInvoices.totalAmountCents,
      })
      .from(openFinanceInvoices)
      .innerJoin(
        accounts,
        and(eq(accounts.id, openFinanceInvoices.accountId), eq(accounts.userId, userId)),
      )
      .where(
        and(
          eq(openFinanceInvoices.userId, userId),
          eq(accounts.archived, false),
          gte(openFinanceInvoices.dueDate, todayStart),
          lte(openFinanceInvoices.dueDate, horizonEnd),
        ),
      ),
  ]);

  const liquidAccounts = balances.accounts.filter(
    (a) => a.type === "CHECKING" || a.type === "SAVINGS" || a.type === "CASH",
  );

  const timeline = buildCashFlowTimeline({
    today,
    startingBalanceCents: balances.availableCents,
    horizonDays: HORIZON_DAYS,
    scheduledTransactions: txRows.map((row) => ({
      date: toUtcYmd(row.date),
      description: row.description,
      amountCents: row.amountCents,
      kind: row.kind,
      isCardPayment: row.isCardPayment,
      recurringRuleId: row.recurringRuleId,
    })),
    recurringRules: ruleRows,
    bills: billRows,
    cardInvoices: invoiceRows
      .filter((row) => (row.totalAmountCents ?? 0) > 0)
      .map((row) => ({
        cardName: row.cardName,
        dueDate: toUtcYmd(row.dueDate),
        remainingCents: row.totalAmountCents ?? 0,
      })),
  });

  if (liquidAccounts.length === 0 && timeline.eventCount === 0) {
    return null;
  }

  return timeline;
}
