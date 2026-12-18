import { and, eq, gte, isNull, lt, or } from "drizzle-orm";
import { db } from "@/db";
import { transactions } from "@/db/schema";
import { monthRange, shiftMonth, type MonthRef } from "@/lib/dates";
import {
  buildMerchantInsights,
  type MerchantInsightsSummary,
  type MerchantInsightTx,
} from "@/lib/merchant-insights";

export async function getMerchantInsights(
  userId: string,
  ref: MonthRef,
  options?: {
    endExclusive?: Date;
    previousEndExclusive?: Date;
    totalVariableExpenseCents?: number;
    connection?: Pick<typeof db, "select">;
  },
): Promise<MerchantInsightsSummary> {
  const conn = options?.connection ?? db;
  const prevRef = shiftMonth(ref, -1);
  const { start: prevStart, end: prevMonthEnd } = monthRange(prevRef);
  const { start: currentStart, end: currentMonthEnd } = monthRange(ref);

  const prevEnd = options?.previousEndExclusive ?? prevMonthEnd;
  const currentEnd = options?.endExclusive ?? currentMonthEnd;

  const rows = await conn
    .select({
      id: transactions.id,
      date: transactions.date,
      description: transactions.description,
      amountCents: transactions.amountCents,
      nature: transactions.nature,
      recurringRuleId: transactions.recurringRuleId,
    })
    .from(transactions)
    .where(
      and(
        eq(transactions.userId, userId),
        eq(transactions.kind, "EXPENSE"),
        eq(transactions.isTransfer, false),
        eq(transactions.isCardPayment, false),
        or(isNull(transactions.externalStatus), eq(transactions.externalStatus, "POSTED")),
        gte(transactions.date, prevStart),
        lt(transactions.date, currentEnd),
      ),
    );

  const current: MerchantInsightTx[] = [];
  const previous: MerchantInsightTx[] = [];
  let computedVariableCents = 0;

  const prevStartMs = prevStart.getTime();
  const prevEndMs = prevEnd.getTime();
  const currentStartMs = currentStart.getTime();
  const currentEndMs = currentEnd.getTime();

  for (const row of rows) {
    const txDate = row.date instanceof Date ? row.date : new Date(row.date);
    const ms = txDate.getTime();
    const item: MerchantInsightTx = {
      id: row.id,
      date: txDate,
      description: row.description,
      amountCents: row.amountCents,
      recurringRuleId: row.recurringRuleId,
    };

    if (ms >= prevStartMs && ms < prevEndMs) {
      previous.push(item);
    } else if (ms >= currentStartMs && ms < currentEndMs) {
      current.push(item);
      if (options?.totalVariableExpenseCents === undefined && row.nature === "VARIABLE" && row.amountCents > 0) {
        computedVariableCents += row.amountCents;
      }
    }
  }

  return buildMerchantInsights({
    current,
    previous,
    totalVariableExpenseCents: options?.totalVariableExpenseCents ?? computedVariableCents,
  });
}
