import {
  computeCardInvoicePaidCents,
  effectiveRemainingInvoiceCents,
  type CardInvoicePaymentCandidate,
} from "./import-filters";

export type CashFlowEventKind = "INCOME" | "EXPENSE";

export type CashFlowEvent = {
  label: string;
  amountCents: number;
  kind: CashFlowEventKind;
};

export type CashFlowTimelinePoint = {
  date: string;
  inflowsCents: number;
  outflowsCents: number;
  netCents: number;
  balanceCents: number;
  events: CashFlowEvent[];
};

export type CashFlowHorizonSummary = {
  points: CashFlowTimelinePoint[];
  lowestPoint: { date: string; balanceCents: number };
  endingBalanceCents: number;
  totalInflowsCents: number;
  totalOutflowsCents: number;
  hasNegativeDip: boolean;
  daysBelowZero: number;
  eventCount: number;
};

export type CashFlowScheduledTransactionInput = {
  date: string;
  description: string;
  amountCents: number;
  kind: CashFlowEventKind;
  isCardPayment?: boolean;
  recurringRuleId?: string | null;
};

export type CashFlowRecurringRuleInput = {
  id: string;
  description: string;
  amountCents: number;
  kind: CashFlowEventKind;
  dayOfMonth: number;
  startYear: number;
  startMonth: number;
  endYear?: number | null;
  endMonth?: number | null;
};

export type CashFlowBillInput = {
  name: string;
  totalCents: number;
  dueDay: number | null;
  year: number;
  month: number;
  paid: boolean;
};

export type CashFlowCardInvoiceInput = {
  cardName: string;
  dueDate: string;
  remainingCents: number;
  cardId?: string;
  institution?: string | null;
  invoiceRef?: string;
  periodStart?: string | null;
  closesOn?: string | null;
  /** Quando true, `remainingCents` já vem líquido dos pagamentos daquele cartão (calculado no servidor). */
  paidAlreadyDeducted?: boolean;
};

export type BuildCashFlowTimelineInput = {
  today: string;
  startingBalanceCents: number;
  horizonDays?: number;
  scheduledTransactions: CashFlowScheduledTransactionInput[];
  recurringRules: CashFlowRecurringRuleInput[];
  bills: CashFlowBillInput[];
  cardInvoices: CashFlowCardInvoiceInput[];
  generatedRuleIds?: Iterable<string>;
  /** Renda mensal esperada do perfil (fallback quando não há regra recorrente de receita). */
  expectedMonthlyIncomeCents?: number;
  /** Dia do mês esperado para a renda (padrão: dia 5). */
  expectedIncomeDayOfMonth?: number;
};

export type CashFlowTimelineResult = {
  today: string;
  startingBalanceCents: number;
  points: CashFlowTimelinePoint[];
  summary30: CashFlowHorizonSummary;
  summary60: CashFlowHorizonSummary;
  eventCount: number;
};

const MS_PER_DAY = 86_400_000;
const MAX_DAILY_EVENTS = 5;
/** Tolerância em dias corridos após o dia esperado da renda (cobre 5º dia útil / atrasos curtos). */
const LATE_INCOME_GRACE_DAYS = 3;

function parseYmdUtc(ymd: string): { year: number; month: number; day: number; ms: number } {
  const [y, m, d] = ymd.split("-").map(Number);
  return {
    year: y,
    month: m,
    day: d,
    ms: Date.UTC(y, m - 1, d),
  };
}

function formatYmdUtc(year: number, month: number, day: number): string {
  return `${String(year).padStart(4, "0")}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

function addDaysYmd(ymd: string, deltaDays: number): string {
  const { ms } = parseYmdUtc(ymd);
  const d = new Date(ms + deltaDays * MS_PER_DAY);
  return formatYmdUtc(d.getUTCFullYear(), d.getUTCMonth() + 1, d.getUTCDate());
}

function daysInMonthUtc(year: number, month: number): number {
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

function normalizeLabel(value: string): string {
  return value
    .trim()
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/\s+/g, " ");
}

function monthKey(year: number, month: number): string {
  return `${String(year).padStart(4, "0")}-${String(month).padStart(2, "0")}`;
}

function isRuleActiveInMonth(
  rule: CashFlowRecurringRuleInput,
  year: number,
  month: number,
): boolean {
  const ym = year * 12 + month;
  const startYm = rule.startYear * 12 + rule.startMonth;
  if (ym < startYm) return false;
  if (rule.endYear != null && rule.endMonth != null) {
    const endYm = rule.endYear * 12 + rule.endMonth;
    if (ym > endYm) return false;
  }
  return true;
}

function listMonthsInWindow(startYmd: string, endYmd: string): Array<{ year: number; month: number }> {
  const start = parseYmdUtc(startYmd);
  const end = parseYmdUtc(endYmd);
  const months: Array<{ year: number; month: number }> = [];
  let y = start.year;
  let m = start.month;
  while (y * 12 + m <= end.year * 12 + end.month) {
    months.push({ year: y, month: m });
    m += 1;
    if (m > 12) {
      m = 1;
      y += 1;
    }
  }
  return months;
}

export function buildCashFlowTimeline(input: BuildCashFlowTimelineInput): CashFlowTimelineResult {
  const horizonDays = Math.max(1, Math.min(60, Math.trunc(input.horizonDays ?? 60)));
  const today = input.today;
  const endDate = addDaysYmd(today, horizonDays);
  const currentMonthKey = today.slice(0, 7);

  const dayEvents = new Map<string, CashFlowEvent[]>();
  const generatedRulesByMonth = new Map<string, Set<string>>();
  const dedupByMonth = new Map<string, Set<string>>();

  if (input.generatedRuleIds) {
    const set = new Set<string>();
    for (const id of input.generatedRuleIds) set.add(id);
    generatedRulesByMonth.set(currentMonthKey, set);
  }

  const addEvent = (date: string, event: CashFlowEvent) => {
    if (event.amountCents <= 0) return;
    const list = dayEvents.get(date);
    if (list) list.push(event);
    else dayEvents.set(date, [event]);
  };

  const markDedup = (ym: string, label: string, amountCents: number) => {
    const key = `${normalizeLabel(label)}:${amountCents}`;
    const set = dedupByMonth.get(ym);
    if (set) set.add(key);
    else dedupByMonth.set(ym, new Set([key]));
  };

  const hasDedup = (ym: string, label: string, amountCents: number): boolean => {
    return dedupByMonth.get(ym)?.has(`${normalizeLabel(label)}:${amountCents}`) ?? false;
  };

  // 1. Scheduled / existing transactions
  const bankCardPaymentCandidates: CardInvoicePaymentCandidate[] = [];
  const incomeByMonth = new Map<string, number>();
  for (const tx of input.scheduledTransactions) {
    const ym = tx.date.slice(0, 7);
    if (tx.kind === "INCOME" && tx.amountCents > 0) {
      incomeByMonth.set(ym, (incomeByMonth.get(ym) ?? 0) + tx.amountCents);
    }
    if (tx.recurringRuleId) {
      const set = generatedRulesByMonth.get(ym);
      if (set) set.add(tx.recurringRuleId);
      else generatedRulesByMonth.set(ym, new Set([tx.recurringRuleId]));
    }
    if (tx.isCardPayment && tx.kind === "EXPENSE" && tx.amountCents > 0) {
      bankCardPaymentCandidates.push({
        accountId: "bank",
        accountType: "CHECKING",
        kind: "EXPENSE",
        amountCents: tx.amountCents,
        date: tx.date,
        description: tx.description,
        isCardPayment: true,
        isTransfer: false,
      });
    }
    if (tx.date >= today && tx.date <= endDate) {
      addEvent(tx.date, {
        label: tx.description,
        amountCents: tx.amountCents,
        kind: tx.kind,
      });
      markDedup(ym, tx.description, tx.amountCents);
    }
  }

  // 2. Recurring rules across months in [today, endDate]
  const windowMonths = listMonthsInWindow(today, endDate);
  for (const { year, month } of windowMonths) {
    const ym = monthKey(year, month);
    const maxDay = daysInMonthUtc(year, month);
    const generatedInMonth = generatedRulesByMonth.get(ym);

    for (const rule of input.recurringRules) {
      if (rule.amountCents <= 0) continue;
      if (!isRuleActiveInMonth(rule, year, month)) continue;
      if (generatedInMonth?.has(rule.id)) continue;

      const day = Math.min(Math.max(1, Math.trunc(rule.dayOfMonth)), maxDay);
      const date = formatYmdUtc(year, month, day);
      if (date < today || date > endDate) continue;

      addEvent(date, {
        label: rule.description,
        amountCents: rule.amountCents,
        kind: rule.kind,
      });
      markDedup(ym, rule.description, rule.amountCents);
    }
  }

  // 2b. Expected monthly income per month when user has no active INCOME recurring rule in that month
  const expectedMonthlyIncomeCents =
    (input.expectedMonthlyIncomeCents ?? 0) > 0
      ? Math.trunc(input.expectedMonthlyIncomeCents!)
      : 0;
  if (expectedMonthlyIncomeCents > 0) {
    const defaultIncomeDay = input.expectedIncomeDayOfMonth ?? 5;
    for (const { year, month } of windowMonths) {
      const hasActiveIncomeRuleInMonth = input.recurringRules.some(
        (rule) =>
          rule.kind === "INCOME"
          && rule.amountCents > 0
          && isRuleActiveInMonth(rule, year, month),
      );
      if (hasActiveIncomeRuleInMonth) continue;

      const ym = monthKey(year, month);
      const alreadyInMonth = incomeByMonth.get(ym) ?? 0;
      const remainingExpected = Math.max(0, expectedMonthlyIncomeCents - alreadyInMonth);
      if (remainingExpected <= 0) continue;

      const maxDay = daysInMonthUtc(year, month);
      const day = Math.min(Math.max(1, Math.trunc(defaultIncomeDay)), maxDay);
      const nominalDate = formatYmdUtc(year, month, day);
      let effectiveDate = nominalDate;
      if (
        ym === currentMonthKey
        && nominalDate < today
        && today <= addDaysYmd(nominalDate, LATE_INCOME_GRACE_DAYS)
      ) {
        effectiveDate = today;
      }
      if (effectiveDate < today || effectiveDate > endDate) continue;

      addEvent(effectiveDate, {
        label: "Renda esperada",
        amountCents: remainingExpected,
        kind: "INCOME",
      });
    }
  }

  // 3. Unpaid bills (when dueDay is null, project on last day of bill's month),
  // deduplicated by normalized name + amount in same month
  for (const bill of input.bills) {
    if (bill.paid || bill.totalCents <= 0) continue;
    const maxDay = daysInMonthUtc(bill.year, bill.month);
    const day = bill.dueDay != null
      ? Math.min(Math.max(1, Math.trunc(bill.dueDay)), maxDay)
      : maxDay;
    const date = formatYmdUtc(bill.year, bill.month, day);
    if (date < today || date > endDate) continue;

    const ym = monthKey(bill.year, bill.month);
    if (hasDedup(ym, bill.name, bill.totalCents)) continue;

    addEvent(date, {
      label: bill.name,
      amountCents: bill.totalCents,
      kind: "EXPENSE",
    });
    markDedup(ym, bill.name, bill.totalCents);
  }

  // 4. Card invoices in [today, endDate]: usa valor já calculado por cartão (servidor)
  // ou delega ao mesmo motor `computeCardInvoicePaidCents` com janela real do ciclo.
  const cardIdentityKey = (inv: CashFlowCardInvoiceInput) =>
    inv.cardId ?? normalizeLabel(inv.cardName);
  const uniqueCardsMap = new Map<string, { cardId: string; cardName: string; institution: string | null }>();
  for (const inv of input.cardInvoices) {
    const key = cardIdentityKey(inv);
    if (!uniqueCardsMap.has(key)) {
      uniqueCardsMap.set(key, {
        cardId: key,
        cardName: inv.cardName,
        institution: inv.institution ?? null,
      });
    }
  }
  const allCards = [...uniqueCardsMap.values()];
  const uniqueCardCount = allCards.length;

  for (const inv of input.cardInvoices) {
    if (inv.remainingCents <= 0) continue;
    if (inv.dueDate < today || inv.dueDate > endDate) continue;

    let remaining = inv.remainingCents;
    if (!inv.paidAlreadyDeducted && bankCardPaymentCandidates.length > 0) {
      const paidCents = computeCardInvoicePaidCents(
        {
          cardId: cardIdentityKey(inv),
          cardName: inv.cardName,
          institution: inv.institution ?? null,
          invoiceRef: inv.invoiceRef ?? inv.dueDate.slice(0, 7),
          dueDate: inv.dueDate,
          periodStart: inv.periodStart ?? null,
          closesOn: inv.closesOn ?? null,
        },
        bankCardPaymentCandidates,
        { cardCount: uniqueCardCount, allCards },
      );
      remaining = effectiveRemainingInvoiceCents(inv.remainingCents, paidCents);
    }
    if (remaining <= 0) continue;

    addEvent(inv.dueDate, {
      label: inv.cardName,
      amountCents: remaining,
      kind: "EXPENSE",
    });
  }

  // 5. Build daily points 0..horizonDays
  const points: CashFlowTimelinePoint[] = [];
  let runningBalanceCents = input.startingBalanceCents;
  let totalEventCount = 0;

  for (let i = 0; i <= horizonDays; i++) {
    const date = addDaysYmd(today, i);
    const rawEvents = dayEvents.get(date) ?? [];
    let inflowsCents = 0;
    let outflowsCents = 0;

    for (const ev of rawEvents) {
      if (ev.kind === "INCOME") inflowsCents += ev.amountCents;
      else outflowsCents += ev.amountCents;
    }

    const netCents = inflowsCents - outflowsCents;
    runningBalanceCents += netCents;
    totalEventCount += rawEvents.length;

    const topEvents =
      rawEvents.length > 0
        ? [...rawEvents]
            .sort((a, b) => b.amountCents - a.amountCents || a.label.localeCompare(b.label))
            .slice(0, MAX_DAILY_EVENTS)
        : [];

    points.push({
      date,
      inflowsCents,
      outflowsCents,
      netCents,
      balanceCents: runningBalanceCents,
      events: topEvents,
    });
  }

  const summary30 = summarizeCashFlowHorizon(points, 30);
  const summary60 = summarizeCashFlowHorizon(points, 60);

  return {
    today,
    startingBalanceCents: input.startingBalanceCents,
    points,
    summary30,
    summary60,
    eventCount: totalEventCount,
  };
}

export function summarizeCashFlowHorizon(
  points: CashFlowTimelinePoint[],
  horizonDays: 30 | 60,
): CashFlowHorizonSummary {
  const sliced = points.slice(0, horizonDays + 1);
  if (sliced.length === 0) {
    return {
      points: [],
      lowestPoint: { date: "", balanceCents: 0 },
      endingBalanceCents: 0,
      totalInflowsCents: 0,
      totalOutflowsCents: 0,
      hasNegativeDip: false,
      daysBelowZero: 0,
      eventCount: 0,
    };
  }

  let lowestPoint = { date: sliced[0].date, balanceCents: sliced[0].balanceCents };
  let totalInflowsCents = 0;
  let totalOutflowsCents = 0;
  let daysBelowZero = 0;
  let eventCount = 0;

  for (const pt of sliced) {
    if (pt.balanceCents < lowestPoint.balanceCents) {
      lowestPoint = { date: pt.date, balanceCents: pt.balanceCents };
    }
    totalInflowsCents += pt.inflowsCents;
    totalOutflowsCents += pt.outflowsCents;
    if (pt.balanceCents < 0) daysBelowZero += 1;
    eventCount += pt.events.length;
  }

  const endingBalanceCents = sliced[sliced.length - 1].balanceCents;

  return {
    points: sliced,
    lowestPoint,
    endingBalanceCents,
    totalInflowsCents,
    totalOutflowsCents,
    hasNegativeDip: lowestPoint.balanceCents < 0,
    daysBelowZero,
    eventCount,
  };
}
