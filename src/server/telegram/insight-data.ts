import { and, eq, gte, isNull, lt, ne, or, sql } from "drizzle-orm";
import { db } from "@/db";
import { accounts, bills, budgets, categories, transactions } from "@/db/schema";
import { notCardInvoicePaymentSql } from "@/server/card-payments";
import { effectiveAmountCents, splitShareJoin, withSplitShare } from "@/server/split-share";
import { dayDate, type InsightData, type InsightWindow } from "./insights";
import { getDetectedSubscriptions } from "@/server/queries";

/** Todas as leituras exigem o dono determinado no servidor; datas civis do app em UTC. */
export async function loadInsightData(userId: string, window: InsightWindow, connection: Pick<typeof db, "select"> = db, options: { subscriptions?: boolean } = {}): Promise<InsightData> {
  const today = dayDate(window.day);
  const tomorrow = dayDate(window.day, 1);
  const summaryStart = dayDate(window.day, window.hour === 8 ? -1 : 0);
  const summaryEnd = new Date(summaryStart.getTime() + 86_400_000);
  const monthStart = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), 1));
  const todayIso = today.toISOString();
  const monthStartIso = monthStart.toISOString();
  const historyStart = dayDate(window.day, -30);
  const common = and(eq(transactions.userId, userId), eq(transactions.isTransfer, false),
    eq(transactions.isCardPayment, false), or(isNull(transactions.externalStatus), eq(transactions.externalStatus, "POSTED")));
  const [[totals, spending], limits, upcoming, subscriptions] = await Promise.all([
    withSplitShare(userId, (share) => Promise.all([
      connection.select({ kind: transactions.kind, total: sql<number>`coalesce(sum(${effectiveAmountCents(share)}),0)` })
        .from(transactions)
        .leftJoin(accounts, and(eq(accounts.id, transactions.accountId), eq(accounts.userId, userId)))
        .leftJoin(share, splitShareJoin(share))
        .where(and(common, ne(accounts.type, "INVESTMENT"), notCardInvoicePaymentSql(transactions, accounts), gte(transactions.date, summaryStart), lt(transactions.date, summaryEnd)))
        .groupBy(transactions.kind),
      connection.select({
        id: transactions.categoryId, name: categories.name,
        todayCents: sql<number>`coalesce(sum(${effectiveAmountCents(share)}) filter (where ${transactions.date} >= ${todayIso}::timestamptz),0)`,
        historyCents: sql<number>`coalesce(sum(${effectiveAmountCents(share)}) filter (where ${transactions.date} < ${todayIso}::timestamptz),0)`,
        historyCount: sql<number>`count(*) filter (where ${transactions.date} < ${todayIso}::timestamptz)`,
        historyDays: sql<number>`count(distinct (${transactions.date} at time zone 'UTC')::date) filter (where ${transactions.date} < ${todayIso}::timestamptz)`,
        monthCents: sql<number>`coalesce(sum(${effectiveAmountCents(share)}) filter (where ${transactions.date} >= ${monthStartIso}::timestamptz),0)`,
      }).from(transactions)
        .leftJoin(accounts, and(eq(accounts.id, transactions.accountId), eq(accounts.userId, userId)))
        .leftJoin(categories, and(eq(categories.id, transactions.categoryId), eq(categories.userId, userId)))
        .leftJoin(share, splitShareJoin(share))
        .where(and(common, ne(accounts.type, "INVESTMENT"), eq(transactions.kind, "EXPENSE"), gte(transactions.date, historyStart < monthStart ? historyStart : monthStart), lt(transactions.date, tomorrow)))
        .groupBy(transactions.categoryId, categories.name),
    ])),
    connection.select({ categoryId: budgets.categoryId, categoryName: categories.name, limitCents: budgets.limitCents }).from(budgets)
      .leftJoin(categories, and(eq(categories.id, budgets.categoryId), eq(categories.userId, userId)))
      .where(and(eq(budgets.userId, userId), eq(budgets.periodYear, today.getUTCFullYear()), eq(budgets.periodMonth, today.getUTCMonth() + 1))),
    connection.select({ name: bills.name, year: bills.year, month: bills.month, dueDay: bills.dueDay, totalCents: bills.totalCents }).from(bills)
      .where(and(eq(bills.userId, userId), eq(bills.paid, false), sql`(${bills.year} * 12 + ${bills.month}) between ${today.getUTCFullYear() * 12 + today.getUTCMonth() + 1} and ${today.getUTCFullYear() * 12 + today.getUTCMonth() + 2}`)),
    options.subscriptions ? getDetectedSubscriptions(userId, connection).catch(() => []) : [],
  ]);
  const byCategory = new Map(spending.map((c) => [c.id, c]));
  const dueEnd = dayDate(window.day, 4).getTime();
  return {
    summaryDay: summaryStart.toISOString().slice(0, 10),
    incomeCents: Number(totals.find((t) => t.kind === "INCOME")?.total ?? 0),
    expenseCents: Number(totals.find((t) => t.kind === "EXPENSE")?.total ?? 0),
    categories: spending.map((c) => ({ id: c.id ?? undefined, name: c.name ?? "Sem categoria", todayCents: Number(c.todayCents), historyCents: Number(c.historyCents), historyCount: Number(c.historyCount), historyDays: Number(c.historyDays) })),
    subscriptions: subscriptions.map(s => ({ name: s.name, currentCents: s.currentAmountCents, previousCents: s.previousAmountCents,
      hasPriceIncrease: s.hasPriceIncrease, priceIncreasePct: s.priceIncreasePct, isRegistered: s.isRegistered,
      lastChargeId: s.lastChargeId, lastChargedOn: s.lastChargedOn,
    })),
    budgets: limits.map((b) => ({ name: b.categoryName ?? byCategory.get(b.categoryId)?.name ?? "Sem categoria", limitCents: b.limitCents, spentCents: Number(byCategory.get(b.categoryId)?.monthCents ?? 0) })),
    due: upcoming.flatMap((bill) => {
      if (!bill.dueDay) return [];
      const day = Math.min(bill.dueDay, new Date(Date.UTC(bill.year, bill.month, 0)).getUTCDate());
      const date = new Date(Date.UTC(bill.year, bill.month - 1, day));
      const diffDays = Math.round((date.getTime() - today.getTime()) / 86_400_000);
      return date.getTime() >= today.getTime() && date.getTime() < dueEnd
        ? [{ name: bill.name, totalCents: bill.totalCents, date: date.toISOString().slice(0, 10), diffDays }]
        : [];
    }).sort((a, b) => a.date.localeCompare(b.date)),
  };
}
