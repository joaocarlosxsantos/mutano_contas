/**
 * Linhas que aparecem na fatura de cartão mas não são gasto — são o próprio
 * banco confirmando que você pagou a fatura anterior. Regra pura, sem banco,
 * pra poder ser testada isolada e reaproveitada pela ação de importação em
 * src/server/actions/import.ts.
 *
 * Só faz sentido aplicar em conta de cartão: numa conta corrente, uma
 * descrição começando com "pagamento" pode ser um boleto de verdade que o
 * usuário quer ver na lista — quem decide isso ali é o usuário, marcando a
 * linha na prévia, do mesmo jeito que já faz com transferência.
 */
import { normalize } from "./categorize";

const PAYMENT_LINE_PREFIXES = [
  "pagamento on line",
  "pagamento online",
  "pagamento efetuado",
  "pagamento recebido",
  "pgto on line",
  "pgto online",
];

export function isInvoicePaymentLine(description: string): boolean {
  const n = normalize(description);
  return PAYMENT_LINE_PREFIXES.some((prefix) => n.startsWith(prefix));
}

const BANK_INVOICE_PAYMENT_RE = /\b(pagamento|pgto|pagto)\s+(de\s+|da\s+|do\s+)?(fatura|cartao|cart)\b|\bfatura\s+(do\s+)?cartao\b/;

/** Descrição de débito bancário que diz claramente "pagamento de fatura/cartão". */
export function isBankInvoicePaymentDescription(description: string): boolean {
  return BANK_INVOICE_PAYMENT_RE.test(normalize(description));
}

export type CardPaymentMatch = "exact" | "suggested" | "none";

const MATCH_WINDOW_DAYS = 5;
const DAY_MS = 86_400_000;

/** Diferença em dias civis (UTC) entre duas datas YYYY-MM-DD. */
function civilDayDiff(a: string, b: string): number {
  return Math.abs(Date.parse(`${a}T00:00:00Z`) - Date.parse(`${b}T00:00:00Z`)) / DAY_MS;
}

/**
 * Casa um débito do banco com faturas de cartão.
 * - exact: valor igual (ou até 1%) à fatura, vencimento até ±5 dias, e descrição forte.
 * - suggested: mesma janela de data e valor até o total, com descrição forte; ou valor exato sem descrição forte.
 * - none: qualquer outro caso (descrição comum com valor diferente, fora da janela, etc.).
 */
export function matchCardPaymentDebit(
  debit: { date: string; amountCents: number; description: string },
  invoices: Array<{ dueDate: string; totalAmountCents: number }>,
): CardPaymentMatch {
  const strong = isBankInvoicePaymentDescription(debit.description);
  let best: CardPaymentMatch = "none";
  for (const invoice of invoices) {
    if (invoice.totalAmountCents <= 0 || debit.amountCents <= 0) continue;
    if (civilDayDiff(debit.date, invoice.dueDate) > MATCH_WINDOW_DAYS) continue;
    const diff = Math.abs(debit.amountCents - invoice.totalAmountCents);
    const tolerance = Math.round(invoice.totalAmountCents * 0.01);
    if (diff <= tolerance && strong) return "exact";
    if (diff === 0) best = "suggested";
    else if (strong && debit.amountCents <= invoice.totalAmountCents) best = "suggested";
  }
  return best;
}
