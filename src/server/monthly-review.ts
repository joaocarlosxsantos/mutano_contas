import { and, eq, gte, isNull, lt, or, sql } from "drizzle-orm";
import { db } from "@/db";
import { accounts, transactions } from "@/db/schema";
import { currentMonthRef, monthRange, monthRefToParam, shiftMonth, type MonthRef } from "@/lib/dates";
import { notCardInvoicePaymentSql } from "@/server/card-payments";
import { getBudgetOverview, getDebtOverview, getGoals, getMonthSummary } from "@/server/queries";

export type MonthlyReviewDueResult = {
  due: boolean;
  targetMonthRef: MonthRef;
  targetMonthKey: string;
};

export type MonthlyReviewSummary = {
  monthKey: string;
  monthRef: MonthRef;
  incomeCents: number;
  expenseCents: number;
  surplusCents: number;
  uncategorizedCount: number;
  budgetsTotal: number;
  budgetsWithinLimit: number;
  exceededCount: number;
  topGoal: { id: string; name: string } | null;
  topDebt: { id: string; name: string } | null;
};

export function isMonthlyReviewDue(
  now: Date,
  lastReviewedMonth: string | null | undefined,
): MonthlyReviewDueResult {
  const day = now.getUTCDate();
  const targetMonthRef = shiftMonth(currentMonthRef(now), -1);
  const targetMonthKey = monthRefToParam(targetMonthRef);
  const due = day >= 1 && day <= 5 && lastReviewedMonth !== targetMonthKey;

  return {
    due,
    targetMonthRef,
    targetMonthKey,
  };
}

export async function getMonthlyReviewSummary(
  userId: string,
  targetMonthRef: MonthRef,
): Promise<MonthlyReviewSummary | null> {
  const { start, end } = monthRange(targetMonthRef);

  const [summary, budgetOverview, uncategorizedRows, goals, debtOverview] = await Promise.all([
    getMonthSummary(userId, targetMonthRef),
    getBudgetOverview(userId, targetMonthRef),
    db
      .select({ count: sql<number>`count(*)::int` })
      .from(transactions)
      .innerJoin(accounts, and(eq(accounts.id, transactions.accountId), eq(accounts.userId, userId)))
      .where(
        and(
          eq(transactions.userId, userId),
          gte(transactions.date, start),
          lt(transactions.date, end),
          isNull(transactions.categoryId),
          eq(transactions.isTransfer, false),
          eq(transactions.isCardPayment, false),
          notCardInvoicePaymentSql(transactions, accounts),
          or(
            isNull(transactions.externalStatus),
            eq(transactions.externalStatus, "POSTED"),
            and(eq(accounts.type, "CREDIT_CARD"), eq(transactions.externalStatus, "PENDING")),
          ),
          eq(transactions.kind, "EXPENSE"),
        ),
      ),
    getGoals(userId),
    getDebtOverview(userId),
  ]);

  const uncategorizedCount = Number(uncategorizedRows[0]?.count ?? 0);
  const budgetedRows = (budgetOverview.rows ?? []).filter((r) => r.limitCents !== null);
  const budgetsTotal = budgetedRows.length;
  const budgetsWithinLimit = budgetedRows.filter((r) => r.status !== "estourou").length;
  const exceededCount = budgetedRows.filter((r) => r.status === "estourou").length;

  const hasPreviousActivity =
    summary.incomeCents > 0 ||
    summary.expenseCents > 0 ||
    budgetsTotal > 0 ||
    uncategorizedCount > 0;

  if (!hasPreviousActivity) {
    return null;
  }

  const activeGoal = goals.find((g) => g.savedCents < g.targetCents) ?? null;
  const activeDebt = debtOverview.debts.find((d) => d.balanceCents > 0) ?? null;

  return {
    monthKey: monthRefToParam(targetMonthRef),
    monthRef: targetMonthRef,
    incomeCents: summary.incomeCents,
    expenseCents: summary.expenseCents,
    surplusCents: summary.incomeCents - summary.expenseCents,
    uncategorizedCount,
    budgetsTotal,
    budgetsWithinLimit,
    exceededCount,
    topGoal: activeGoal ? { id: activeGoal.id, name: activeGoal.name } : null,
    topDebt: activeDebt ? { id: activeDebt.id, name: activeDebt.name } : null,
  };
}
