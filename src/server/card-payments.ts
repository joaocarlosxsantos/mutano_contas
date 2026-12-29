import { and, eq, gte, isNull, lte, or, sql, type SQL } from "drizzle-orm";
import type { db } from "@/db";
import { accounts, transactions } from "@/db/schema";
import {
  BANK_INVOICE_PAYMENT_NORMALIZED_PATTERN,
  CARD_INVOICE_PAYMENT_NORMALIZED_PATTERN,
  compileNormalizedPattern,
  REFUND_OR_CASHBACK_NORMALIZED_PATTERN,
  type CardInvoicePaymentCandidate,
} from "@/lib/import-filters";

/**
 * Mapa de acentos para normalização ASCII no PostgreSQL sem depender da extensão
 * `unaccent` (compatível com Neon e instâncias padrão). Espelha `normalize()` em
 * `src/lib/categorize.ts` (minúsculas, sem acentos, pontuação/underscore -> espaço).
 */
export const PG_ACCENTED_CHARS = "ÁÀÂÃÄÉÈÊËÍÌÎÏÓÒÔÕÖÚÙÛÜÇÑÝáàâãäéèêëíìîïóòôõöúùûüçñýÿ";
export const PG_UNACCENTED_CHARS = "aaaaaeeeeiiiiooooouuuucnyaaaaaeeeeiiiiooooouuuucnyy";

/** Padrões PostgreSQL POSIX ERE derivados diretamente da fonte única em `import-filters.ts`. */
export const REFUND_OR_CASHBACK_PG_RE = compileNormalizedPattern(REFUND_OR_CASHBACK_NORMALIZED_PATTERN, "pg");
export const CARD_PAYMENT_DESC_PG_RE = compileNormalizedPattern(CARD_INVOICE_PAYMENT_NORMALIZED_PATTERN, "pg");
export const BANK_INVOICE_PAYMENT_PG_RE = compileNormalizedPattern(BANK_INVOICE_PAYMENT_NORMALIZED_PATTERN, "pg");

/** Expressão SQL que normaliza uma coluna de descrição da mesma forma que `normalize()` em TS. */
export function normalizeDescriptionSql(column: SQL | typeof transactions.description): SQL {
  return sql`btrim(regexp_replace(translate(lower(${column}), ${PG_ACCENTED_CHARS}, ${PG_UNACCENTED_CHARS}), '[^a-z0-9]+', ' ', 'g'))`;
}

/**
 * Expressão SQL verdadeira para créditos de pagamento de fatura quando já sabemos
 * que a tabela filtrada contém apenas contas `CREDIT_CARD`.
 */
export function isCardPaymentCreditOnCardSql(txTable: typeof transactions = transactions): SQL {
  const norm = normalizeDescriptionSql(txTable.description);
  return sql`(${txTable.kind} = 'INCOME' and (${txTable.isCardPayment} = true or (${norm} !~ ${REFUND_OR_CASHBACK_PG_RE} and ${norm} ~ ${CARD_PAYMENT_DESC_PG_RE})))`;
}

/** Expressão SQL verdadeira para linhas de pagamento de fatura no lado do cartão (CREDIT_CARD + INCOME). */
export function isCardInvoicePaymentSql(
  txTable: typeof transactions = transactions,
  accountsTable: typeof accounts = accounts,
): SQL {
  return sql`(${accountsTable.type} = 'CREDIT_CARD' and ${isCardPaymentCreditOnCardSql(txTable)})`;
}

/** Exclui créditos de pagamento de fatura no cartão sem afetar estornos ou cashback. */
export function notCardInvoicePaymentSql(
  txTable: typeof transactions = transactions,
  accountsTable: typeof accounts = accounts,
): SQL {
  return sql`not ${isCardInvoicePaymentSql(txTable, accountsTable)}`;
}

/**
 * Carrega em uma única query escopada por `userId` os lançamentos candidatos a
 * pagamento de fatura (créditos de pagamento no cartão e débitos bancários marcados
 * como `isCardPayment = true`) dentro da janela informada, sem N+1.
 */
export async function loadCardInvoicePaymentCandidates(
  userId: string,
  windowStart: Date,
  windowEnd: Date,
  connection: Pick<typeof db, "select">,
): Promise<CardInvoicePaymentCandidate[]> {
  const rows = await connection
    .select({
      accountId: transactions.accountId,
      accountType: accounts.type,
      kind: transactions.kind,
      amountCents: transactions.amountCents,
      date: transactions.date,
      description: transactions.description,
      isCardPayment: transactions.isCardPayment,
      isTransfer: transactions.isTransfer,
      invoiceRef: transactions.invoiceRef,
      externalStatus: transactions.externalStatus,
    })
    .from(transactions)
    .innerJoin(
      accounts,
      and(eq(accounts.id, transactions.accountId), eq(accounts.userId, userId)),
    )
    .where(
      and(
        eq(transactions.userId, userId),
        eq(transactions.isTransfer, false),
        or(
          isNull(transactions.externalStatus),
          eq(transactions.externalStatus, "POSTED"),
          eq(transactions.externalStatus, "PENDING"),
        ),
        gte(transactions.date, windowStart),
        lte(transactions.date, windowEnd),
        or(
          eq(transactions.isCardPayment, true),
          and(eq(accounts.type, "CREDIT_CARD"), eq(transactions.kind, "INCOME")),
        ),
      ),
    );

  return rows.map((row) => ({
    accountId: row.accountId,
    accountType: row.accountType,
    kind: row.kind,
    amountCents: Number(row.amountCents),
    date: (row.date instanceof Date ? row.date : new Date(row.date)).toISOString().slice(0, 10),
    description: row.description,
    isCardPayment: row.isCardPayment,
    isTransfer: row.isTransfer,
    invoiceRef: row.invoiceRef,
    externalStatus: row.externalStatus,
  }));
}
