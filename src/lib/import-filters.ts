/**
 * Regras puras para reconhecer e parear pagamentos de fatura de cartão de crédito
 * nos dois lados (crédito na fatura do cartão e débito na conta bancária), sem
 * confundir com estornos, cashback ou despesas/receitas reais de conta corrente.
 *
 * Fonte única de padrões (TS e SQL derivam destas constantes).
 * Sem acesso a banco de dados — reutilizado por sync Pluggy, importação CSV/OFX,
 * categorização automática, cálculos de fatura em aberto, previsões e UI.
 */
import { normalize } from "./categorize";

/**
 * Termos canônicos (ASCII minúsculo, sem acento) que identificam estorno,
 * reembolso ou cashback — nunca devem ser tratados como pagamento de fatura.
 */
export const REFUND_OR_CASHBACK_TERMS = [
  "estorno",
  "cashback",
  "reembolso",
  "devolucao",
  "chargeback",
  "bonificacao",
  "desconto",
] as const;

/** Verbos canônicos de pagamento (simétricos entre TS e SQL). */
export const CARD_PAYMENT_VERBS = ["pagamento", "pgto", "pagto"] as const;

/**
 * Sufixos de linha de pagamento válidos SOMENTE no lado do cartão
 * (`CREDIT_CARD` + `INCOME`), onde o banco registra a baixa da fatura.
 * Nunca aplicar como filtro de débito bancário ou despesa no cartão.
 */
export const CARD_PAYMENT_PREFIX_SUFFIXES = [
  "on line",
  "online",
  "efetuado",
  "recebido",
  "com saldo",
  "em saldo",
  "saldo",
  "parcial",
  "minimo",
  "total",
  "em conta",
  "debito aut",
  "deb aut",
  "boleto fatura",
  "via pix",
  "pix",
  "fatura",
  "de fatura",
  "da fatura",
  "cartao",
  "de cartao",
  "do cartao",
] as const;

/**
 * Padrões normalizados usando `<W>` (início de palavra) e `</W>` (fim de palavra),
 * aplicados sempre sobre texto já normalizado (`[a-z0-9 ]`, espaços simples).
 *
 * - JS traduz `<W>`/`</W>` para `\b`.
 * - PostgreSQL traduz `<W>` para `\m` e `</W>` para `\M` sobre texto normalizado
 *   com `translate` + `regexp_replace(..., '[^a-z0-9]+', ' ', 'g')` + `btrim`.
 */
export const REFUND_OR_CASHBACK_NORMALIZED_PATTERN =
  `<W>(${REFUND_OR_CASHBACK_TERMS.join("|")})</W>`;

/**
 * Padrão explícito de pagamento de fatura/cartão no lado bancário (débito em conta).
 * Exige menção explícita a fatura ou cartão — nunca captura "pagamento pix/efetuado/online".
 */
export const BANK_INVOICE_PAYMENT_NORMALIZED_PATTERN = [
  `<W>(${CARD_PAYMENT_VERBS.join("|")}) (de |da |do )?(fatura|cartao|cart)</W>`,
  `<W>fatura (paga|(do )?cartao)</W>`,
  `<W>deb(ito)? aut(omatico)? (de |da )?fatura</W>`,
  `<W>(baixa|quitacao|liquidacao) (de |da |do )?fatura</W>`,
].join("|");

/**
 * Padrão de linha de pagamento no lado do cartão (`CREDIT_CARD` + `INCOME`).
 * Inclui prefixos de pagamento no início da descrição + padrões explícitos no corpo.
 * Não inclui "credito (de) fatura" genérico (pode ser isenção de anuidade ou campanha).
 */
export const CARD_INVOICE_PAYMENT_NORMALIZED_PATTERN = [
  `^(${CARD_PAYMENT_VERBS.join("|")}) (${CARD_PAYMENT_PREFIX_SUFFIXES.join("|")})</W>`,
  `<W>(${CARD_PAYMENT_VERBS.join("|")}) (com saldo|em saldo|(de |da |do )?(fatura|cartao|cart))</W>`,
  `<W>fatura (paga|(do )?cartao)</W>`,
  `<W>deb(ito)? aut(omatico)? (de |da )?fatura</W>`,
  `<W>(credito|recebimento) (de |da |do )?(${CARD_PAYMENT_VERBS.join("|")})</W>`,
  `<W>(baixa|quitacao|liquidacao) (de |da |do )?(${CARD_PAYMENT_VERBS.join("|")}|fatura)</W>`,
].join("|");

/** Converte um padrão normalizado (`<W>`/`</W>`) para regex JS ou PostgreSQL POSIX ERE. */
export function compileNormalizedPattern(pattern: string, dialect: "js" | "pg"): string {
  if (dialect === "pg") {
    return pattern.replaceAll("<W>", "\\m").replaceAll("</W>", "\\M");
  }
  return pattern.replaceAll("<W>", "\\b").replaceAll("</W>", "\\b");
}

const REFUND_OR_CASHBACK_RE = new RegExp(compileNormalizedPattern(REFUND_OR_CASHBACK_NORMALIZED_PATTERN, "js"));
const BANK_INVOICE_PAYMENT_RE = new RegExp(compileNormalizedPattern(BANK_INVOICE_PAYMENT_NORMALIZED_PATTERN, "js"));
const CARD_INVOICE_PAYMENT_RE = new RegExp(compileNormalizedPattern(CARD_INVOICE_PAYMENT_NORMALIZED_PATTERN, "js"));

/** Retorna true para descrições explícitas de estorno, reembolso ou cashback. */
export function isRefundOrCashbackDescription(description: string): boolean {
  const n = normalize(description);
  return Boolean(n) && REFUND_OR_CASHBACK_RE.test(n);
}

/**
 * Linhas que aparecem na fatura de cartão (`CREDIT_CARD` + `INCOME`) mas não são
 * gasto nem receita — são o próprio banco confirmando que você pagou (parcial ou
 * totalmente) a fatura.
 *
 * Só deve ser aplicado em conta de cartão e em entrada (`INCOME`).
 */
export function isInvoicePaymentLine(description: string): boolean {
  const n = normalize(description);
  if (!n || REFUND_OR_CASHBACK_RE.test(n)) return false;
  return CARD_INVOICE_PAYMENT_RE.test(n);
}

/**
 * Em importação CSV/OFX de fatura de cartão, identifica somente linhas de ENTRADA
 * (`amountCents >= 0`, crédito na fatura) que confirmam pagamento da fatura anterior.
 * Compras "Pagamento via Pix - ..." vêm com `amountCents < 0` (EXPENSE) e continuam
 * sendo importadas normalmente.
 */
export function isCardStatementPaymentConfirmationRow(row: {
  amountCents: number;
  description: string;
}): boolean {
  return row.amountCents >= 0 && isInvoicePaymentLine(row.description);
}

/**
 * Descrição de débito bancário que diz explicitamente "pagamento de fatura/cartão",
 * débito automático de fatura ou `operationType === "PAGAMENTO_FATURA"`.
 * Nunca delega para `isInvoicePaymentLine` (prefixos genéricos de cartão).
 */
export function isBankInvoicePaymentDescription(description: string, operationType?: string | null): boolean {
  if (operationType === "PAGAMENTO_FATURA") return true;
  const n = normalize(description);
  if (!n || REFUND_OR_CASHBACK_RE.test(n)) return false;
  return BANK_INVOICE_PAYMENT_RE.test(n);
}

/**
 * Ponto comum para identificar se um lançamento de cartão (`CREDIT_CARD` + `INCOME`)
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
const INVOICE_PAYMENT_LOOKAHEAD_DAYS = 5;
/**
 * Margem após o vencimento da fatura anterior em que um pagamento ainda é considerado
 * liquidação (em atraso) da fatura anterior, evitando abatê-lo da fatura seguinte.
 */
const PREV_INVOICE_LATE_GRACE_DAYS = 10;
const DAY_MS = 86_400_000;

/** Diferença em dias civis (UTC) entre duas datas YYYY-MM-DD; Infinity se alguma data for inválida. */
function civilDayDiff(a: string, b: string): number {
  const diff = Math.abs(Date.parse(`${a}T00:00:00Z`) - Date.parse(`${b}T00:00:00Z`)) / DAY_MS;
  return Number.isNaN(diff) ? Infinity : diff;
}

/** Soma `deltaDays` a uma data civil YYYY-MM-DD; retorna null se inválida. */
function addCivilDays(ymd: string, deltaDays: number): string | null {
  const ms = Date.parse(`${ymd}T00:00:00Z`);
  if (Number.isNaN(ms)) return null;
  return new Date(ms + deltaDays * DAY_MS).toISOString().slice(0, 10);
}

/** Desloca uma data civil YYYY-MM-DD em `deltaMonths`, limitando ao último dia do mês destino. */
function shiftMonthsClamped(ymd: string, deltaMonths: number): string | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(ymd);
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]) - 1;
  const day = Number(match[3]);
  const targetBase = new Date(Date.UTC(year, month + deltaMonths, 1));
  const targetYear = targetBase.getUTCFullYear();
  const targetMonth = targetBase.getUTCMonth();
  const lastDay = new Date(Date.UTC(targetYear, targetMonth + 1, 0)).getUTCDate();
  const clampedDay = Math.min(day, lastDay);
  return `${String(targetYear).padStart(4, "0")}-${String(targetMonth + 1).padStart(2, "0")}-${String(clampedDay).padStart(2, "0")}`;
}

/**
 * Deriva `periodStart` e `closesOn` (YYYY-MM-DD) de uma fatura a partir da sua
 * data de vencimento (`dueDate`) e dos dias de fechamento/vencimento do cartão.
 */
export function invoiceCycleBoundsFromDueDate(
  dueDate: string,
  closingDay: number | null | undefined,
  dueDay: number | null | undefined,
): { periodStart: string; closesOn: string } | null {
  if (!closingDay || !dueDay || closingDay < 1 || closingDay > 31 || dueDay < 1 || dueDay > 31) return null;
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dueDate);
  if (!match) return null;
  const dueYear = Number(match[1]);
  const dueMonth = Number(match[2]) - 1;
  const closeMonthOffset = dueDay > closingDay ? 0 : -1;
  const closeBase = new Date(Date.UTC(dueYear, dueMonth + closeMonthOffset, 1));
  const closeYear = closeBase.getUTCFullYear();
  const closeMonth = closeBase.getUTCMonth();
  const lastDayClose = new Date(Date.UTC(closeYear, closeMonth + 1, 0)).getUTCDate();
  const actualCloseDay = Math.min(closingDay, lastDayClose);
  const closesOn = `${String(closeYear).padStart(4, "0")}-${String(closeMonth + 1).padStart(2, "0")}-${String(actualCloseDay).padStart(2, "0")}`;

  const prevCloseBase = new Date(Date.UTC(closeYear, closeMonth - 1, 1));
  const prevYear = prevCloseBase.getUTCFullYear();
  const prevMonth = prevCloseBase.getUTCMonth();
  const lastDayPrev = new Date(Date.UTC(prevYear, prevMonth + 1, 0)).getUTCDate();
  const prevCloseDay = Math.min(closingDay, lastDayPrev);
  const periodStartDate = new Date(Date.UTC(prevYear, prevMonth, prevCloseDay + 1));
  const periodStart = periodStartDate.toISOString().slice(0, 10);
  return { periodStart, closesOn };
}

/**
 * Casa um débito do banco com faturas de cartão.
 * - exact: valor igual à fatura, vencimento até ±5 dias, e descrição forte. Só este marca isCardPayment automaticamente.
 * - suggested: descrição forte com vencimento em ±5 dias e (valor até 1% acima/abaixo do total ou até o total, pagamento parcial);
 *   ou valor exato no mesmo dia sem descrição forte.
 * - none: qualquer outro caso (data inválida, fora da janela, descrição comum com valor diferente, etc.).
 */
export function matchCardPaymentDebit(
  debit: { date: string; amountCents: number; description: string; operationType?: string | null },
  invoices: Array<{ dueDate: string; totalAmountCents: number }>,
): CardPaymentMatch {
  const strong = isBankInvoicePaymentDescription(debit.description, debit.operationType);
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
 * no cartão (mesmo valor, janela de ±5 dias), respeitando 1-para-1 quando
 * `usedIndexes` é fornecido.
 */
export function matchBankDebitToCardPaymentCredit(
  debit: { date: string; amountCents: number; description: string; operationType?: string | null },
  cardCredits: readonly CardPaymentCreditSignal[],
  usedIndexes?: Set<number>,
): CardPaymentCreditSignal | null {
  if (debit.amountCents <= 0) return null;
  if (!isBankInvoicePaymentDescription(debit.description, debit.operationType)) return null;
  let best: { credit: CardPaymentCreditSignal; index: number; days: number } | null = null;
  for (let i = 0; i < cardCredits.length; i++) {
    if (usedIndexes?.has(i)) continue;
    const credit = cardCredits[i]!;
    if (credit.amountCents !== debit.amountCents) continue;
    const days = civilDayDiff(debit.date, credit.date);
    if (days > MATCH_WINDOW_DAYS) continue;
    if (!best || days < best.days) best = { credit, index: i, days };
  }
  if (!best) return null;
  usedIndexes?.add(best.index);
  return best.credit;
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
  periodStart?: string | null;
  closesOn?: string | null;
  previousDueDate?: string | null;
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
  "em",
  "no",
  "na",
  "os",
  "as",
  "cc",
  "br",
]);

function distinctiveCardTokens(target: Pick<CardInvoiceTarget, "cardName" | "institution">): string[] {
  const combined = normalize(`${target.cardName ?? ""} ${target.institution ?? ""}`);
  if (!combined) return [];
  return [...new Set(combined.split(" ").filter((t) => t.length >= 2 && !GENERIC_CARD_TOKENS.has(t)))];
}

/**
 * Determina se um pagamento (data civil YYYY-MM-DD) pertence ao ciclo da fatura alvo,
 * excluindo pagamentos da fatura anterior (mesmo quando liquidados com atraso).
 */
export function isDateInInvoicePaymentWindow(
  date: string,
  target: Pick<CardInvoiceTarget, "invoiceRef" | "dueDate" | "periodStart" | "closesOn" | "previousDueDate">,
  txInvoiceRef?: string | null,
): boolean {
  // Se a transação de cartão carrega invoiceRef explícito, rejeita se for de outra fatura;
  // quando coincide, ainda valida contra a janela da fatura anterior (<= prevDue) para evitar
  // que o pagamento da fatura N postado no billId da fatura N+1 infle o paidCents de N+1.
  if (txInvoiceRef) {
    if (txInvoiceRef !== target.invoiceRef) return false;
    if (target.dueDate) {
      const maxDate = addCivilDays(target.dueDate, INVOICE_PAYMENT_LOOKAHEAD_DAYS);
      if (maxDate && date > maxDate) return false;
      const prevDue = target.previousDueDate ?? shiftMonthsClamped(target.dueDate, -1);
      if (prevDue && date <= prevDue) return false;
    }
    return true;
  }

  if (target.dueDate) {
    const maxDate = addCivilDays(target.dueDate, INVOICE_PAYMENT_LOOKAHEAD_DAYS);
    if (!maxDate || date > maxDate) return false;

    const prevDue = target.previousDueDate ?? shiftMonthsClamped(target.dueDate, -1);
    const prevDueGraceEnd = prevDue ? addCivilDays(prevDue, PREV_INVOICE_LATE_GRACE_DAYS) : null;

    // A janela começa após o fim da carência da fatura anterior; porém, se a fatura
    // atual já fechou antes desse ponto (ex.: fechamento dia 25, vencimento dia 20),
    // pagamentos a partir de closesOn já pertencem à fatura atual, mas nunca antes
    // do fim do lookahead da fatura anterior (para evitar sobreposição entre janelas).
    let minDate: string | null = null;
    if (prevDue && prevDueGraceEnd) {
      if (target.closesOn && target.closesOn <= prevDueGraceEnd) {
        const afterPrevLookahead = addCivilDays(prevDue, INVOICE_PAYMENT_LOOKAHEAD_DAYS + 1);
        minDate = afterPrevLookahead && afterPrevLookahead > target.closesOn
          ? afterPrevLookahead
          : target.closesOn;
      } else {
        minDate = addCivilDays(prevDueGraceEnd, 1);
      }
    }
    if (target.periodStart && (!minDate || target.periodStart > minDate)) {
      minDate = target.periodStart;
    }

    if (minDate) return date >= minDate;
    return true;
  }

  if (target.periodStart && target.closesOn) {
    return date >= target.periodStart && date <= target.closesOn;
  }

  return false;
}

/**
 * Calcula o total já pago de uma fatura de cartão.
 *
 * Fonte primária: créditos de pagamento no próprio cartão (`accountId === target.cardId`),
 * vínculo exato por conta — imune a nomes co-branded, múltiplos cartões ou sincronização
 * assíncrona entre contas.
 *
 * Fallback: quando ainda não existe crédito no cartão no ciclo (ex.: cartão manual ou
 * pagamento recém-lançado no banco), considera débitos bancários marcados explicitamente
 * com `isCardPayment: true` (em 1 cartão, todos; em 2+, apenas os que identificam o cartão
 * sem ambiguidade). Nunca soma os dois lados do mesmo pagamento.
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

  if (cardSide.length > 0) {
    return cardSide.reduce((sum, tx) => sum + tx.amountCents, 0);
  }

  const bankDebits = candidates.filter(
    (tx) =>
      tx.accountType !== "CREDIT_CARD"
      && tx.kind === "EXPENSE"
      && !tx.isTransfer
      && Boolean(tx.isCardPayment)
      && tx.amountCents > 0
      && isDateInInvoicePaymentWindow(tx.date, target),
  );

  if (bankDebits.length === 0) return 0;
  if (options.cardCount <= 1) {
    return bankDebits.reduce((sum, tx) => sum + tx.amountCents, 0);
  }

  const targetTokens = distinctiveCardTokens(target);
  if (targetTokens.length === 0) return 0;
  const otherCardTokens = (options.allCards ?? [])
    .filter((c) => c.cardId !== target.cardId)
    .map((c) => distinctiveCardTokens(c));

  const bankMatchesThisCardByName = (description: string): boolean => {
    const descWords = new Set(normalize(description).split(" ").filter(Boolean));
    const matchesTarget = targetTokens.some((token) => descWords.has(token));
    if (!matchesTarget) return false;
    const matchesOther = otherCardTokens.some((tokens) => tokens.some((token) => descWords.has(token)));
    return !matchesOther;
  };

  return bankDebits
    .filter((debit) => bankMatchesThisCardByName(debit.description))
    .reduce((sum, tx) => sum + tx.amountCents, 0);
}

/**
 * Saldo restante em aberto da fatura após abater pagamentos parciais/totais,
 * com guarda conservadora contra abatimento duplo caso `totalAmountCents` da
 * Pluggy (`GET /bills`) já chegue líquido de pagamentos antecipados.
 *
 * Suposição documentada: sem acesso direto ao payload real da Pluggy por banco,
 * comparamos `totalAmountCents` com o bruto líquido de compras/estornos do ciclo
 * (`grossCycleCents`). Se `grossCycleCents > totalAmountCents`, a diferença
 * `grossCycleCents - totalAmountCents` já foi abatida na origem e não é
 * descontada novamente. Quando `grossCycleCents` não é informado ou é 0
 * (ex.: histórico incompleto após data de corte), aplica `max(0, total - paid)`.
 */
export function effectiveRemainingInvoiceCents(
  totalAmountCents: number,
  paidCents: number,
  grossCycleCents?: number | null,
): number {
  const safeTotal = Math.max(0, totalAmountCents);
  const safePaid = Math.max(0, paidCents);
  if (grossCycleCents != null && grossCycleCents > 0) {
    const alreadyNettedCents = Math.max(0, grossCycleCents - safeTotal);
    const remainingToDeductCents = Math.max(0, safePaid - alreadyNettedCents);
    return Math.max(0, safeTotal - remainingToDeductCents);
  }
  return Math.max(0, safeTotal - safePaid);
}
