import { and, eq, gte, isNull, lte, or, sql, type SQL } from "drizzle-orm";
import type { db } from "@/db";
import { accounts, transactions } from "@/db/schema";
import {
  BANK_INVOICE_PAYMENT_NORMALIZED_PATTERN,
  CARD_INVOICE_PAYMENT_NORMALIZED_PATTERN,
  compileNormalizedPattern,
  REFUND_OR_CASHBACK_NORMALIZED_PATTERN,
  type CardInvoicePaymentCandidate,
  type CardPaymentCreditSignal,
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

export type StoredCardPaymentCredit = CardPaymentCreditSignal & {
  externalId: string | null;
};

/**
 * Carrega créditos de pagamento de fatura já gravados em contas de cartão do
 * mesmo usuário (`CREDIT_CARD` + `INCOME`, `isCardPayment = true` ou padrão
 * `isCardInvoicePaymentSql`) na janela informada, escopado por `userId` em
 * `transactions` e `accounts`.
 */
export async function loadCardPaymentCreditSignals(
  userId: string,
  windowStart: Date,
  windowEnd: Date,
  connection: Pick<typeof db, "select">,
): Promise<StoredCardPaymentCredit[]> {
  const rows = await connection
    .select({
      accountId: transactions.accountId,
      date: transactions.date,
      amountCents: transactions.amountCents,
      invoiceRef: transactions.invoiceRef,
      externalId: transactions.externalId,
    })
    .from(transactions)
    .innerJoin(
      accounts,
      and(eq(accounts.id, transactions.accountId), eq(accounts.userId, userId)),
    )
    .where(
      and(
        eq(transactions.userId, userId),
        eq(accounts.type, "CREDIT_CARD"),
        eq(transactions.kind, "INCOME"),
        eq(transactions.isTransfer, false),
        or(
          isNull(transactions.externalStatus),
          eq(transactions.externalStatus, "POSTED"),
          eq(transactions.externalStatus, "PENDING"),
        ),
        gte(transactions.date, windowStart),
        lte(transactions.date, windowEnd),
        isCardInvoicePaymentSql(transactions, accounts),
      ),
    );

  return rows.flatMap((row) => {
    if (!row.accountId || !row.date) return [];
    const amountCents = Number(row.amountCents);
    if (!Number.isFinite(amountCents) || amountCents <= 0) return [];
    const dateObj = row.date instanceof Date ? row.date : new Date(row.date);
    if (Number.isNaN(dateObj.getTime())) return [];
    return [{
      accountId: row.accountId,
      date: dateObj.toISOString().slice(0, 10),
      amountCents,
      invoiceRef: row.invoiceRef ?? null,
      externalId: row.externalId ?? null,
    }];
  });
}
