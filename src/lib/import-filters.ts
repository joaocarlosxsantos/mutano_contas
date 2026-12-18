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

/** Descrição de débito bancário que diz claramente "pagamento de fatura/cartão" ou débito automático de fatura. */
export function isBankInvoicePaymentDescription(description: string): boolean {
  const n = normalize(description);
  return isInvoicePaymentLine(description)
    || BANK_INVOICE_PAYMENT_RE.test(n)
    || /\bdeb(ito)?\s+aut(omatico)?\s+fatura\b/.test(n);
}

export type CardPaymentMatch = "exact" | "suggested" | "none";

const MATCH_WINDOW_DAYS = 5;
const DAY_MS = 86_400_000;

/** Diferença em dias civis (UTC) entre duas datas YYYY-MM-DD; Infinity se alguma data for inválida. */
function civilDayDiff(a: string, b: string): number {
  const diff = Math.abs(Date.parse(`${a}T00:00:00Z`) - Date.parse(`${b}T00:00:00Z`)) / DAY_MS;
  return Number.isNaN(diff) ? Infinity : diff;
}

/**
 * Casa um débito do banco com faturas de cartão.
 * - exact: valor igual à fatura, vencimento até ±5 dias, e descrição forte. Só este marca isCardPayment automaticamente.
 * - suggested: descrição forte com vencimento em ±5 dias e (valor até 1% acima/abaixo do total ou até o total, pagamento parcial);
 *   ou valor exato no mesmo dia sem descrição forte.
 * - none: qualquer outro caso (data inválida, fora da janela, descrição comum com valor diferente, etc.).
 */
export function matchCardPaymentDebit(
  debit: { date: string; amountCents: number; description: string },
  invoices: Array<{ dueDate: string; totalAmountCents: number }>,
): CardPaymentMatch {
  const strong = isBankInvoicePaymentDescription(debit.description);
  let best: CardPaymentMatch = "none";
  for (const invoice of invoices) {
    if (invoice.totalAmountCents <= 0 || debit.amountCents <= 0) continue;
    const days = civilDayDiff(debit.date, invoice.dueDate);
    if (days > MATCH_WINDOW_DAYS) continue;
    const diff = Math.abs(debit.amountCents - invoice.totalAmountCents);
    if (diff === 0 && strong) return "exact";
    if (
      (!strong && diff === 0)
      || (strong && (diff * 100 <= invoice.totalAmountCents || debit.amountCents <= invoice.totalAmountCents))
    ) best = "suggested";
  }
  return best;
}
