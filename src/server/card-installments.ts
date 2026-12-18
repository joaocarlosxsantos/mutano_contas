import { and, eq, gte, inArray, isNull, or } from "drizzle-orm";
import { db } from "@/db";
import { accounts, recurringRules, transactions, users } from "@/db/schema";
import {
  buildFutureCardCommitments,
  emptyFutureCardCommitments,
  type FutureCardCommitments,
} from "@/lib/card-installments";
import { currentMonthRef } from "@/lib/dates";

export async function getFutureCardCommitments(
  userId: string,
  options?: {
    now?: Date;
    horizonMonths?: number;
    monthlyIncomeCents?: number;
    connection?: Pick<typeof db, "select">;
  },
): Promise<FutureCardCommitments> {
  const conn = options?.connection ?? db;
  const now = options?.now ?? new Date();

  const cardAccounts = await conn
    .select({
      id: accounts.id,
      name: accounts.name,
      closingDay: accounts.closingDay,
      dueDay: accounts.dueDay,
    })
    .from(accounts)
    .where(
      and(
        eq(accounts.userId, userId),
        eq(accounts.type, "CREDIT_CARD"),
        eq(accounts.archived, false),
      ),
    );

  if (cardAccounts.length === 0) {
    return emptyFutureCardCommitments(options?.monthlyIncomeCents ?? 0);
  }

  const cardIds = cardAccounts.map((card) => card.id);
  const cardById = new Map(cardAccounts.map((card) => [card.id, card]));
  const cutoff18MonthsAgo = new Date(
    Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 18, 1, 0, 0, 0),
  );

  const [txRows, ruleRows, userRows] = await Promise.all([
    conn
      .select({
        id: transactions.id,
        accountId: transactions.accountId,
        description: transactions.description,
        amountCents: transactions.amountCents,
        date: transactions.date,
        invoiceRef: transactions.invoiceRef,
        installmentGroupId: transactions.installmentGroupId,
        installmentNumber: transactions.installmentNumber,
        installmentTotal: transactions.installmentTotal,
        origin: transactions.origin,
      })
      .from(transactions)
      .where(
        and(
          eq(transactions.userId, userId),
          inArray(transactions.accountId, cardIds),
          eq(transactions.kind, "EXPENSE"),
          eq(transactions.isTransfer, false),
          eq(transactions.isCardPayment, false),
          or(
            isNull(transactions.externalStatus),
            eq(transactions.externalStatus, "POSTED"),
            eq(transactions.externalStatus, "PENDING"),
          ),
          gte(transactions.installmentTotal, 2),
          gte(transactions.date, cutoff18MonthsAgo),
        ),
      ),
    conn
      .select({
        id: recurringRules.id,
        accountId: recurringRules.accountId,
        description: recurringRules.description,
        amountCents: recurringRules.amountCents,
        dayOfMonth: recurringRules.dayOfMonth,
        startYear: recurringRules.startYear,
        startMonth: recurringRules.startMonth,
        endYear: recurringRules.endYear,
        endMonth: recurringRules.endMonth,
      })
      .from(recurringRules)
      .where(
        and(
          eq(recurringRules.userId, userId),
          inArray(recurringRules.accountId, cardIds),
          eq(recurringRules.active, true),
          eq(recurringRules.kind, "EXPENSE"),
        ),
      ),
    options?.monthlyIncomeCents !== undefined
      ? Promise.resolve(null)
      : conn
          .select({ monthlyIncomeCents: users.monthlyIncomeCents })
          .from(users)
          .where(eq(users.id, userId))
          .limit(1),
  ]);

  const monthlyIncomeCents =
    options?.monthlyIncomeCents ?? userRows?.[0]?.monthlyIncomeCents ?? 0;

  return buildFutureCardCommitments({
    transactions: txRows.map((tx) => {
      const card = cardById.get(tx.accountId);
      return {
        ...tx,
        accountName: card?.name ?? "",
        closingDay: card?.closingDay ?? null,
        dueDay: card?.dueDay ?? null,
      };
    }),
    recurringRules: ruleRows.map((rule) => {
      const card = cardById.get(rule.accountId);
      return {
        ...rule,
        accountName: card?.name ?? "",
        closingDay: card?.closingDay ?? null,
        dueDay: card?.dueDay ?? null,
      };
    }),
    monthlyIncomeCents,
    startRef: currentMonthRef(now),
    horizonMonths: options?.horizonMonths,
  });
}
