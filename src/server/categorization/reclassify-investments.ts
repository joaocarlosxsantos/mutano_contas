import { and, eq, inArray } from "drizzle-orm";
import { db } from "@/db";
import { accounts, transactions } from "@/db/schema";
import { isInvestmentTransferDescription } from "./investment-rules";

export { isInvestmentTransferDescription };

const CHUNK_SIZE = 500;

export type ReclassifyConnection = Pick<typeof db, "select" | "update">;

export interface ReclassifyInvestmentTransfersResult {
  scanned: number;
  updated: number;
  updatedIds: string[];
}

/**
 * Reclassifica de forma idempotente lançamentos já gravados que representam
 * aplicações/resgates em investimentos (isTransfer = true, categoryId = null).
 */
export async function reclassifyInvestmentTransfers(
  userId?: string,
  connection: ReclassifyConnection = db,
): Promise<ReclassifyInvestmentTransfersResult> {
  const basePredicates = [eq(transactions.isTransfer, false), eq(transactions.isCardPayment, false)];
  if (userId) basePredicates.push(eq(transactions.userId, userId));

  const rows = await connection
    .select({
      id: transactions.id,
      description: transactions.description,
      accountType: accounts.type,
      kind: transactions.kind,
    })
    .from(transactions)
    .innerJoin(accounts, and(eq(accounts.id, transactions.accountId), eq(accounts.userId, transactions.userId)))
    .where(and(...basePredicates));

  const updatedIds: string[] = [];
  for (const row of rows) {
    const operationType = row.accountType === "INVESTMENT" ? "INVESTMENT" : null;
    if (
      isInvestmentTransferDescription(row.description, operationType, {
        accountType: row.accountType,
        kind: row.kind,
      })
    ) {
      updatedIds.push(row.id);
    }
  }

  for (let i = 0; i < updatedIds.length; i += CHUNK_SIZE) {
    const chunk = updatedIds.slice(i, i + CHUNK_SIZE);
    const updatePredicates = [inArray(transactions.id, chunk), eq(transactions.isTransfer, false)];
    if (userId) updatePredicates.push(eq(transactions.userId, userId));

    await connection
      .update(transactions)
      .set({ isTransfer: true, categoryId: null, updatedAt: new Date() })
      .where(and(...updatePredicates));
  }

  return {
    scanned: rows.length,
    updated: updatedIds.length,
    updatedIds,
  };
}
