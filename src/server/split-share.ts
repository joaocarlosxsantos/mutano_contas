import { eq, sql } from "drizzle-orm";
import { QueryBuilder } from "drizzle-orm/pg-core";
import { transactionSplits as transactionSplitsTable, transactions as txTable } from "@/db/schema";
import { isTableMissingError } from "./split-queries";

/** Só monta SQL (sem executar), então não precisa da conexão de quem roda a consulta. */
const qb = new QueryBuilder();

/**
 * Soma das divisões por transação, só do dono (userId).
 * legacy: ambiente sem a tabela transaction_splits (migration 0011 pendente) — fonte vazia, sem tocar na tabela.
 */
export function splitShareSource(userId: string, legacy = false) {
  if (legacy) {
    return qb
      .select({ transactionId: txTable.id, splitCents: sql<number>`0`.as("split_cents") })
      .from(txTable)
      .where(sql`false`)
      .as("split_share");
  }
  return qb
    .select({
      transactionId: transactionSplitsTable.transactionId,
      splitCents: sql<number>`sum(${transactionSplitsTable.amountCents})`.as("split_cents"),
    })
    .from(transactionSplitsTable)
    .where(eq(transactionSplitsTable.userId, userId))
    .groupBy(transactionSplitsTable.transactionId)
    .as("split_share");
}

export type SplitShareSource = ReturnType<typeof splitShareSource>;

/** Use com `.leftJoin(share, eq(share.transactionId, txTable.id))`. */
export function splitShareJoin(share: SplitShareSource) {
  return eq(share.transactionId, txTable.id);
}

/** Valor que conta para o dono: despesa menos as divisões, nunca negativo. Demais linhas: valor cheio. */
export function effectiveAmountCents(share: SplitShareSource) {
  return sql<number>`CASE WHEN ${txTable.kind} = 'EXPENSE' AND ${txTable.isTransfer} = false AND ${txTable.isCardPayment} = false THEN GREATEST(0, ${txTable.amountCents} - COALESCE(${share.splitCents}, 0)) ELSE ${txTable.amountCents} END`;
}

/**
 * Roda a consulta com a parte do dono; se transaction_splits não existir (42P01), roda de novo sem divisões.
 * shortcut: dentro de transação aberta (connection), o fallback falha com 25P02 — só afeta ambiente sem migration 0011.
 */
export async function withSplitShare<T>(userId: string, run: (share: SplitShareSource) => Promise<T>): Promise<T> {
  try {
    return await run(splitShareSource(userId));
  } catch (err) {
    if (!isTableMissingError(err)) throw err;
    return run(splitShareSource(userId, true));
  }
}
