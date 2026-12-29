import { and, eq, gte, isNull, lte, or, sql, type SQL } from "drizzle-orm";
import type { db } from "@/db";
import { accounts, transactions } from "@/db/schema";
import type { CardInvoicePaymentCandidate } from "@/lib/import-filters";

/**
 * Padrões PostgreSQL POSIX (`~*`, usando `\m` e `\M` como limites de palavra)
 * espelhando `isInvoicePaymentLine` / `isRefundOrCashbackDescription` em
 * `src/lib/import-filters.ts`.
 *
 * Permite excluir de consultas agregadas de receita (totais e relatórios)
 * créditos de pagamento de fatura no cartão mesmo para registros antigos já
 * existentes no banco com `is_card_payment = false`.
 */
const REFUND_OR_CASHBACK_PG_RE =
  "\\m(estorno|cashback|reembolso|devolu[cç][aã]o|chargeback|bonifica[cç][aã]o|desconto)\\M";

const CARD_PAYMENT_DESC_PG_RE =
  "(^\\s*(pagamento|pgto|pagto)\\s+(on[\\s-]*line|online|efetuado|recebido|com\\s+saldo|em\\s+saldo|saldo|parcial|m[ií]nimo|total|em\\s+conta|d[eé]bito\\s+aut|deb\\s+aut|via\\s+pix|pix|boleto\\s+fatura|(de\\s+|da\\s+|do\\s+)?(fatura|cart[aã]o|cart))\\M|\\m(pagamento|pgto|pagto)\\s+(com\\s+saldo|(de\\s+|da\\s+|do\\s+)?(fatura|cart[aã]o|cart))\\M|\\mfatura\\s+(paga|(do\\s+)?cart[aã]o)\\M|\\mdeb([ií]to)?\\s+aut(om[aá]tico)?\\s+(de\\s+|da\\s+)?fatura\\M|\\m(cr[eé]dito|recebimento|baixa|quita[cç][aã]o|liquida[cç][aã]o)\\s+(de\\s+|da\\s+|do\\s+)?(pagamento|pgto|pagto|fatura)\\M)";

/** Expressão SQL verdadeira para linhas de pagamento de fatura no lado do cartão (CREDIT_CARD + INCOME). */
export function isCardInvoicePaymentSql(
  txTable: typeof transactions = transactions,
  accountsTable: typeof accounts = accounts,
): SQL {
  return sql`(${accountsTable.type} = 'CREDIT_CARD' and ${txTable.kind} = 'INCOME' and (${txTable.isCardPayment} = true or (${txTable.description} !~* ${REFUND_OR_CASHBACK_PG_RE} and ${txTable.description} ~* ${CARD_PAYMENT_DESC_PG_RE})))`;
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
 * pagamento de fatura (débitos bancários e créditos de pagamento no cartão)
 * dentro da janela informada, para abater pagamentos parciais/totais sem N+1.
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
          and(
            sql`${accounts.type} <> 'CREDIT_CARD'`,
            eq(transactions.kind, "EXPENSE"),
            sql`${transactions.description} ~* ${CARD_PAYMENT_DESC_PG_RE}`,
          ),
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
