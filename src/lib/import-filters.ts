/**
 * Regras puras para reconhecer e parear pagamentos de fatura de cartão de crédito
 * nos dois lados (crédito na fatura do cartão e débito na conta bancária), sem
 * confundir com estornos ou cashback.
 *
 * Sem acesso a banco de dados — reutilizado por sync Pluggy, importação CSV/OFX,
 * categorização automática, cálculos de fatura em aberto, previsões e UI.
 */
import { normalize } from "./categorize";

const REFUND_OR_CASHBACK_RE =
  /\b(estorno|cashback|reembolso|devolucao|chargeback|bonificacao|desconto)\b/;

/** Retorna true para descrições explícitas de estorno, reembolso ou cashback. */
export function isRefundOrCashbackDescription(description: string): boolean {
  const n = normalize(description);
  return Boolean(n) && REFUND_OR_CASHBACK_RE.test(n);
}

const PAYMENT_LINE_PREFIXES = [
  "pagamento on line",
  "pagamento online",
  "pagamento efetuado",
  "pagamento recebido",
  "pagamento com saldo",
  "pagamento em saldo",
  "pagamento saldo",
  "pagamento parcial",
  "pagamento minimo",
  "pagamento total",
  "pagamento em conta",
  "pagamento debito aut",
  "pagamento deb aut",
  "pagamento fatura",
  "pagamento de fatura",
  "pagamento da fatura",
  "pagamento cartao",
  "pagamento de cartao",
  "pagamento do cartao",
  "pagamento boleto fatura",
  "pagamento via pix",
  "pagamento pix",
  "pgto on line",
  "pgto online",
  "pgto efetuado",
  "pgto recebido",
  "pgto com saldo",
  "pgto em saldo",
  "pgto parcial",
  "pgto minimo",
  "pgto total",
  "pgto fatura",
  "pgto de fatura",
  "pgto da fatura",
  "pgto cartao",
  "pgto de cartao",
  "pgto do cartao",
  "pagto on line",
  "pagto online",
  "pagto efetuado",
  "pagto recebido",
  "pagto com saldo",
  "pagto em saldo",
  "pagto parcial",
  "pagto minimo",
  "pagto total",
  "pagto fatura",
  "pagto de fatura",
  "pagto da fatura",
  "pagto cartao",
  "pagto de cartao",
  "pagto do cartao",
];

const CARD_INVOICE_PAYMENT_RE =
  /\b(pagamento|pgto|pagto)\s+(com\s+saldo|(de\s+|da\s+|do\s+)?(fatura|cartao|cart))\b|\bfatura\s+(paga|(do\s+)?cartao)\b|\bdeb(ito)?\s+aut(omatico)?\s+(de\s+|da\s+)?fatura\b|\b(credito|recebimento|baixa|quitacao|liquidacao)\s+(de\s+|da\s+|do\s+)?(pagamento|pgto|pagto|fatura)\b/;

/**
 * Linhas que aparecem na fatura de cartão mas não são gasto nem receita —
 * são o próprio banco confirmando que você pagou (parcial ou totalmente) a fatura.
 *
 * Só faz sentido aplicar em conta de cartão: numa conta corrente, uma
 * descrição começando com "pagamento" pode ser um boleto ou salário de verdade.
 */
export function isInvoicePaymentLine(description: string): boolean {
  if (isRefundOrCashbackDescription(description)) return false;
  const n = normalize(description);
  if (!n) return false;
  return (
    PAYMENT_LINE_PREFIXES.some((prefix) => n === prefix || n.startsWith(`${prefix} `))
    || CARD_INVOICE_PAYMENT_RE.test(n)
  );
}

const BANK_INVOICE_PAYMENT_RE =
  /\b(pagamento|pgto|pagto)\s+(de\s+|da\s+|do\s+)?(fatura|cartao|cart)\b|\bfatura\s+(paga|(do\s+)?cartao)\b/;

/** Descrição de débito bancário que diz claramente "pagamento de fatura/cartão" ou débito automático de fatura. */
export function isBankInvoicePaymentDescription(description: string, operationType?: string | null): boolean {
  if (operationType === "PAGAMENTO_FATURA") return true;
  if (isRefundOrCashbackDescription(description)) return false;
  const n = normalize(description);
  return (
    isInvoicePaymentLine(description)
    || BANK_INVOICE_PAYMENT_RE.test(n)
    || /\bdeb(ito)?\s+aut(omatico)?\s+(de\s+|da\s+)?fatura\b/.test(n)
  );
}

/**
 * Ponto comum para identificar se um lançamento de cartão (CREDIT_CARD + INCOME)
 * é confirmação de pagamento de fatura (e não receita, estorno ou cashback).
 * Funciona tanto para registros novos quanto para registros já salvos no banco.
 */
export function isCardInvoicePaymentTransaction(tx: {
  accountType?: string | null;
  kind: string;
  description: string;
  isCardPayment?: boolean | null;
  operationType?: string | null;
}): boolean {
  if (tx.accountType !== "CREDIT_CARD" || tx.kind !== "INCOME") return false;
  if (tx.isCardPayment) return true;
  if (tx.operationType === "PAGAMENTO_FATURA") return true;
  return isInvoicePaymentLine(tx.description);
}

export type CardPaymentMatch = "exact" | "suggested" | "none";

const MATCH_WINDOW_DAYS = 5;
const INVOICE_PAYMENT_LOOKBACK_DAYS = 22;
const INVOICE_PAYMENT_LOOKAHEAD_DAYS = 5;
const DAY_MS = 86_400_000;

/** Diferença em dias civis (UTC) entre duas datas YYYY-MM-DD; Infinity se alguma data for inválida. */
function civilDayDiff(a: string, b: string): number {
  const diff = Math.abs(Date.parse(`${a}T00:00:00Z`) - Date.parse(`${b}T00:00:00Z`)) / DAY_MS;
  return Number.isNaN(diff) ? Infinity : diff;
}

/** Diferença assinada em dias civis (a - b); NaN se alguma data for inválida. */
function signedCivilDayDiff(a: string, b: string): number {
  return (Date.parse(`${a}T00:00:00Z`) - Date.parse(`${b}T00:00:00Z`)) / DAY_MS;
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

export type CardPaymentCreditSignal = {
  accountId: string;
  date: string;
  amountCents: number;
  invoiceRef?: string | null;
};

/**
 * Pareia um débito bancário de pagamento de fatura com o crédito correspondente
 * no cartão (mesmo valor, janela de ±5 dias). Cobre pagamento parcial e total,
 * mesmo quando pago antes da janela de vencimento da fatura.
 */
export function matchBankDebitToCardPaymentCredit(
  debit: { date: string; amountCents: number; description: string; operationType?: string | null },
  cardCredits: readonly CardPaymentCreditSignal[],
): CardPaymentCreditSignal | null {
  if (debit.amountCents <= 0) return null;
  if (!isBankInvoicePaymentDescription(debit.description, debit.operationType)) return null;
  let best: { credit: CardPaymentCreditSignal; days: number } | null = null;
  for (const credit of cardCredits) {
    if (credit.amountCents !== debit.amountCents) continue;
    const days = civilDayDiff(debit.date, credit.date);
    if (days > MATCH_WINDOW_DAYS) continue;
    if (!best || days < best.days) best = { credit, days };
  }
  return best?.credit ?? null;
}

export type CardInvoicePaymentCandidate = {
  accountId: string;
  accountType: string;
  kind: string;
  amountCents: number;
  date: string;
  description: string;
  isCardPayment?: boolean | null;
  isTransfer?: boolean | null;
  invoiceRef?: string | null;
  externalStatus?: string | null;
};

export type CardInvoiceTarget = {
  cardId: string;
  cardName?: string | null;
  institution?: string | null;
  invoiceRef: string;
  dueDate?: string | null;
};

const GENERIC_CARD_TOKENS = new Set([
  "cartao",
  "credito",
  "credit",
  "card",
  "banco",
  "bank",
  "conta",
  "fatura",
  "pagamento",
  "pgto",
  "pagto",
  "paga",
  "pago",
  "black",
  "platinum",
  "gold",
  "infinite",
  "visa",
  "mastercard",
  "elo",
  "de",
  "do",
  "da",
  "dos",
  "das",
]);

function distinctiveCardTokens(target: Pick<CardInvoiceTarget, "cardName" | "institution">): string[] {
  const combined = normalize(`${target.cardName ?? ""} ${target.institution ?? ""}`);
  if (!combined) return [];
  return [...new Set(combined.split(" ").filter((t) => t.length >= 3 && !GENERIC_CARD_TOKENS.has(t)))];
}

function isDateInInvoicePaymentWindow(date: string, target: Pick<CardInvoiceTarget, "invoiceRef" | "dueDate">, txInvoiceRef?: string | null): boolean {
  if (target.dueDate) {
    const delta = signedCivilDayDiff(date, target.dueDate);
    if (!Number.isNaN(delta) && delta >= -INVOICE_PAYMENT_LOOKBACK_DAYS && delta <= INVOICE_PAYMENT_LOOKAHEAD_DAYS) {
      return true;
    }
    // Se a transação de cartão traz invoiceRef explícito da fatura, respeita também.
    if (txInvoiceRef && txInvoiceRef === target.invoiceRef) return true;
    return false;
  }
  if (txInvoiceRef) return txInvoiceRef === target.invoiceRef;
  return date.startsWith(target.invoiceRef);
}

/**
 * Calcula o total já pago de uma fatura de cartão, tratando o crédito no cartão
 * e o débito bancário correspondente como o MESMO pagamento (sem duplicar).
 */
export function computeCardInvoicePaidCents(
  target: CardInvoiceTarget,
  candidates: readonly CardInvoicePaymentCandidate[],
  options: { cardCount: number; allCards?: ReadonlyArray<Pick<CardInvoiceTarget, "cardId" | "cardName" | "institution">> },
): number {
  const cardSide = candidates.filter(
    (tx) =>
      tx.accountId === target.cardId
      && !tx.isTransfer
      && tx.amountCents > 0
      && isCardInvoicePaymentTransaction(tx)
      && isDateInInvoicePaymentWindow(tx.date, target, tx.invoiceRef),
  );

  const bankDebits = candidates.filter(
    (tx) =>
      tx.accountType !== "CREDIT_CARD"
      && tx.kind === "EXPENSE"
      && !tx.isTransfer
      && tx.amountCents > 0
      && isDateInInvoicePaymentWindow(tx.date, target),
  );

  const matchedCardIndexes = new Set<number>();
  let totalPaidCents = 0;

  const targetTokens = distinctiveCardTokens(target);
  const otherCards = (options.allCards ?? []).filter((c) => c.cardId !== target.cardId);

  const bankMatchesThisCardByName = (description: string): boolean => {
    if (targetTokens.length === 0) return false;
    const normDesc = normalize(description);
    const matchesTarget = targetTokens.some((token) => normDesc.includes(token));
    if (!matchesTarget) return false;
    const matchesOther = otherCards.some((other) =>
      distinctiveCardTokens(other).some((token) => normDesc.includes(token)),
    );
    return !matchesOther;
  };

  for (const debit of bankDebits) {
    // 1. Tenta parear com crédito de pagamento no cartão (mesmo valor, ±5 dias)
    let pairedIdx = -1;
    let bestDays = Infinity;
    if (debit.isCardPayment || isBankInvoicePaymentDescription(debit.description)) {
      for (let i = 0; i < cardSide.length; i++) {
        if (matchedCardIndexes.has(i)) continue;
        const credit = cardSide[i]!;
        if (credit.amountCents !== debit.amountCents) continue;
        const days = civilDayDiff(debit.date, credit.date);
        if (days <= MATCH_WINDOW_DAYS && days < bestDays) {
          bestDays = days;
          pairedIdx = i;
        }
      }
    }

    if (pairedIdx !== -1) {
      matchedCardIndexes.add(pairedIdx);
      totalPaidCents += debit.amountCents;
      continue;
    }

    // 2. Débito bancário marcado explicitamente como pagamento de fatura (sem crédito no cartão)
    if (!debit.isCardPayment) continue;
    if (options.cardCount === 1 || bankMatchesThisCardByName(debit.description)) {
      totalPaidCents += debit.amountCents;
    }
  }

  // 3. Créditos de pagamento no cartão ainda sem débito bancário pareado (ex.: pago por outro banco ou pendente)
  for (let i = 0; i < cardSide.length; i++) {
    if (matchedCardIndexes.has(i)) continue;
    totalPaidCents += cardSide[i]!.amountCents;
  }

  return totalPaidCents;
}

/** Saldo restante em aberto da fatura após abater pagamentos parciais/totais. */
export function effectiveRemainingInvoiceCents(totalAmountCents: number, paidCents: number): number {
  return Math.max(0, totalAmountCents - Math.max(0, paidCents));
}
