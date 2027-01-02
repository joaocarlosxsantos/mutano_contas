import type { Locale } from "@/lib/i18n/config";
import { translateServer } from "@/lib/i18n/dictionaries/server";
import { formatCents } from "./money";
import { formatDate } from "./dates";
import { effectiveRemainingInvoiceCents, isCardInvoicePaymentTransaction } from "./import-filters";
import { resolveTransactionInvoiceRef } from "./invoices";
import type { MonthForecastResult } from "./forecast";
import type { DailyBudgetResult } from "./daily-budget";

export type SpendingEntry = {
  date: string;
  amountCents: number;
  kind: string;
  nature: string;
  description: string;
  category: string;
  accountType: string;
  accountId?: string;
  invoiceRef?: string | null;
  closingDay?: number | null;
  dueDay?: number | null;
  isTransfer: boolean;
  isCardPayment: boolean;
  externalStatus: string | null;
  recurringRuleId: string | null;
  installmentGroupId: string | null;
};

export type Commitment = {
  date: string;
  amountCents: number;
  kind: string;
  name: string;
  paid?: boolean;
};

export type CreditCardCycle = {
  accountId: string;
  closingDay: number | null;
  dueDay: number | null;
  invoiceTotalCents?: number | null;
  invoiceRef?: string | null;
  invoiceDueDate?: string | null;
  paidCents?: number;
  paidBeforeMonthCents?: number;
  grossCycleCents?: number | null;
};

export type ForecastBill = {
  name: string;
  amountCents: number;
  dueDay: number | null;
  paid: boolean;
};

const DAY = 86_400_000;
/** Tolerância em dias corridos após o dia esperado da renda (cobre 5º dia útil / atrasos curtos). */
const LATE_INCOME_GRACE_DAYS = 3;
const stamp = (day: string) => new Date(`${day}T00:00:00Z`).getTime();
const iso = (time: number) => new Date(time).toISOString().slice(0, 10);
const sum = (rows: { amountCents: number }[]) => rows.reduce((n, r) => n + r.amountCents, 0);
const label = (s: string) => s.replace(/[\r\n\t\u0000-\u001f\u007f]/g, " ").slice(0, 45);
function localizedweekdays(locale: Locale) {
  return [
    translateServer(locale, "domingo"),
    translateServer(locale, "segunda"),
    translateServer(locale, "terça"),
    translateServer(locale, "quarta"),
    translateServer(locale, "quinta"),
    translateServer(locale, "sexta"),
    translateServer(locale, "sábado"),
  ];
}

export function isConsumption(row: SpendingEntry) {
  return !row.isTransfer && !row.isCardPayment && !isCardInvoicePaymentTransaction(row) && row.accountType !== "INVESTMENT"
    && (row.externalStatus === null || row.externalStatus === "POSTED" || row.externalStatus === "PENDING");
}

export function isVariableSpending(row: SpendingEntry) {
  return row.kind === "EXPENSE" && row.nature === "VARIABLE" && !row.recurringRuleId && !row.installmentGroupId;
}

// With eight weekly samples, removing the extremes keeps zero-spend days and
// ordinary variation while preventing one exceptional purchase from repeating.
function robustMean(values: number[]) {
  const sorted = [...values].sort((a, b) => a - b);
  const trim = sorted.length >= 3 ? Math.max(1, Math.floor(sorted.length * 0.25)) : 0;
  const kept = sorted.slice(trim, sorted.length - trim);
  return kept.length ? Math.round(kept.reduce((n, v) => n + v, 0) / kept.length) : 0;
}

function clampDueDate(year: number, monthIndex: number, dueDay: number): string {
  const daysInMonth = new Date(Date.UTC(year, monthIndex + 1, 0)).getUTCDate();
  const safeDay = Math.min(Math.max(1, Math.trunc(dueDay)), daysInMonth);
  return iso(Date.UTC(year, monthIndex, safeDay));
}

function resolveCycleWindowEnd(today: string, monthEnd: number, incomeDays?: number[]): number {
  if (!incomeDays?.length) return monthEnd;
  const validDays = [...new Set(incomeDays.filter((d) => Number.isInteger(d) && d >= 1 && d <= 31))].sort((a, b) => a - b);
  if (!validDays.length) return monthEnd;

  const date = new Date(stamp(today));
  const year = date.getUTCFullYear();
  const monthIdx = date.getUTCMonth();
  const day = date.getUTCDate();
  const daysInMonth = new Date(Date.UTC(year, monthIdx + 1, 0)).getUTCDate();

  for (const d of validDays) {
    const clamped = Math.min(d, daysInMonth);
    if (clamped > day) {
      return Date.UTC(year, monthIdx, clamped);
    }
  }

  const nextMonthDays = new Date(Date.UTC(year, monthIdx + 2, 0)).getUTCDate();
  return Date.UTC(year, monthIdx + 1, Math.min(validDays[0]!, nextMonthDays));
}

function resolveEntryInvoiceRef(row: SpendingEntry, cycleMap: Map<string, CreditCardCycle>): string | null {
  if (row.accountType !== "CREDIT_CARD") return null;
  if (row.invoiceRef) return row.invoiceRef;
  const cycle = row.accountId ? cycleMap.get(row.accountId) : undefined;
  const closingDay = row.closingDay ?? cycle?.closingDay ?? null;
  const dueDay = row.dueDay ?? cycle?.dueDay ?? null;
  if (closingDay && dueDay) {
    return resolveTransactionInvoiceRef({
      accountType: "CREDIT_CARD",
      closingDay,
      dueDay,
      date: new Date(`${row.date}T00:00:00Z`),
    });
  }
  return null;
}

function inferExpectedIncomeDay(
  entries: SpendingEntry[],
  monthStartIso: string,
  expectedIncomeCents: number,
): number | null {
  if (expectedIncomeCents <= 0) return null;
  const minSalaryCents = Math.round(expectedIncomeCents * 0.5);
  let best: SpendingEntry | null = null;
  for (const row of entries) {
    if (
      row.kind !== "INCOME"
      || row.accountType === "CREDIT_CARD"
      || row.accountType === "INVESTMENT"
      || row.externalStatus === "PENDING"
      || row.date >= monthStartIso
      || row.amountCents < minSalaryCents
    ) {
      continue;
    }
    if (!best || row.amountCents > best.amountCents || (row.amountCents === best.amountCents && row.date > best.date)) {
      best = row;
    }
  }
  if (!best) return null;
  const parsedDay = Number.parseInt(best.date.slice(8, 10), 10);
  return Number.isInteger(parsedDay) && parsedDay >= 1 && parsedDay <= 31 ? parsedDay : null;
}

/** Monthly income/expense result, not an account balance. Civil ledger days are UTC. */
export function spendingForecast(input: {
  today: string;
  entries: SpendingEntry[];
  commitments: Commitment[];
  expectedIncomeCents: number;
  budgets?: { category: string; limitCents: number }[];
  availableBalanceCents?: number;
  incomeDays?: number[];
  expectedIncomeDay?: number;
  creditCardCycles?: CreditCardCycle[];
  bills?: ForecastBill[];
}, locale: Locale = "pt-BR") {
  const { today } = input;
  const time = stamp(today);
  const date = new Date(time);
  const year = date.getUTCFullYear();
  const monthIdx = date.getUTCMonth();
  const month = today.slice(0, 7);
  const monthStart = stamp(`${month}-01`);
  const end = Date.UTC(year, monthIdx + 1, 1);
  const day = date.getUTCDate();
  const daysInMonth = new Date(end - DAY).getUTCDate();
  const hasBalanceContext = input.availableBalanceCents !== undefined;
  const windowEnd = hasBalanceContext ? resolveCycleWindowEnd(today, end, input.incomeDays) : end;
  const windowDays = Math.max(1, Math.round((windowEnd - time) / DAY));

  const cycleMap = new Map<string, CreditCardCycle>();
  for (const cycle of input.creditCardCycles ?? []) {
    cycleMap.set(cycle.accountId, cycle);
  }

  const eligibleAll = input.entries.filter(isConsumption);

  // Exclude credit card purchases that belong to next month's invoice (after closingDay).
  const isInCurrentCycle = (row: SpendingEntry): boolean => {
    if (row.accountType !== "CREDIT_CARD") return true;
    const cycle = row.accountId ? cycleMap.get(row.accountId) : undefined;
    if (cycle?.invoiceDueDate && cycle.invoiceDueDate < today) return true;
    const currentRef = cycle?.invoiceRef ?? cycle?.invoiceDueDate?.slice(0, 7) ?? month;
    const entryRef = resolveEntryInvoiceRef(row, cycleMap);
    if (entryRef && entryRef > currentRef) return false;
    return true;
  };

  const isCardRefund = (r: SpendingEntry): boolean => r.accountType === "CREDIT_CARD" && r.kind === "INCOME";

  const eligible = eligibleAll.filter(isInCurrentCycle);
  const posted = eligible.filter((r) => r.externalStatus !== "PENDING" && r.date <= today);
  const realized = posted.filter((r) => r.date.startsWith(month));
  const realizedCardRefunds = sum(realized.filter(isCardRefund));
  const expense = Math.max(0, sum(realized.filter((r) => r.kind === "EXPENSE")) - realizedCardRefunds);
  const received = sum(realized.filter((r) => r.kind === "INCOME" && r.accountType !== "CREDIT_CARD"));
  const scheduledRows = eligible.filter((r) => r.date.startsWith(month) && (r.date > today || r.externalStatus === "PENDING"));
  const scheduledCardRefunds = sum(scheduledRows.filter(isCardRefund));
  const scheduledNonRefundRows = scheduledRows.filter((r) => !isCardRefund(r));

  const baseCommitments: Commitment[] = [
    ...scheduledNonRefundRows.map((r) => ({ ...r, name: r.description })),
    ...input.commitments.filter((c) => c.paid !== true),
  ];

  // Add unpaid bills without duplicating entries or commitments already registered
  for (const bill of input.bills ?? []) {
    if (bill.paid) continue;
    const normalizedName = bill.name.trim().toLocaleLowerCase("pt-BR");
    const represented = eligibleAll.some((r) =>
      r.date.startsWith(month)
      && r.kind === "EXPENSE"
      && r.amountCents === bill.amountCents
      && r.description.trim().toLocaleLowerCase("pt-BR") === normalizedName,
    ) || baseCommitments.some((c) =>
      c.kind === "EXPENSE"
      && c.amountCents === bill.amountCents
      && c.name.trim().toLocaleLowerCase("pt-BR") === normalizedName,
    );
    if (!represented) {
      baseCommitments.push({
        date: clampDueDate(year, monthIdx, bill.dueDay ?? day),
        amountCents: bill.amountCents,
        kind: "EXPENSE",
        name: bill.name,
      });
    }
  }

  // Credit card invoice commitments (avoiding double counting with individual card purchases)
  let pendingCardInvoicesCents = 0;
  const openInvoiceExtraCommitments: Commitment[] = [];
  const coveredCycleAccountIds = new Set<string>();
  for (const cycle of input.creditCardCycles ?? []) {
    const dueDate = cycle.invoiceDueDate ?? (cycle.dueDay ? clampDueDate(year, monthIdx, cycle.dueDay) : today);
    const dueStamp = stamp(dueDate);
    if (dueStamp < time || dueStamp >= windowEnd) continue;

    if (cycle.invoiceTotalCents !== null && cycle.invoiceTotalCents !== undefined) {
      const remainingInvoice = effectiveRemainingInvoiceCents(
        cycle.invoiceTotalCents,
        cycle.paidCents ?? 0,
        cycle.grossCycleCents,
      );
      pendingCardInvoicesCents += remainingInvoice;
      // Previsão de gasto mensal usa o valor bruto do ciclo no mês (abatendo apenas pagamentos
      // realizados em meses anteriores para não inflar o mês atual com o que já saiu do caixa antes);
      // o fluxo de caixa / pendente (pendingCardInvoicesCents) usa o saldo restante em aberto.
      const paidBeforeMonth = Math.max(0, cycle.paidBeforeMonthCents ?? 0);
      const grossBase = Math.max(
        cycle.invoiceTotalCents,
        cycle.grossCycleCents != null && cycle.grossCycleCents > 0 ? cycle.grossCycleCents : 0,
      );
      const grossForForecast = Math.max(0, grossBase - paidBeforeMonth);
      if (grossForForecast > 0) {
        coveredCycleAccountIds.add(cycle.accountId);
        openInvoiceExtraCommitments.push({
          date: dueDate,
          amountCents: grossForForecast,
          kind: "EXPENSE",
          name: "Fatura cartão",
        });
      }
    } else {
      // Cartão manual ou fatura ainda não publicada em openFinanceInvoices:
      // soma compras líquidas de estornos do ciclo e abate pagamentos já realizados.
      const currentRef = cycle.invoiceRef ?? month;
      const cycleGross =
        cycle.grossCycleCents !== null && cycle.grossCycleCents !== undefined
          ? Math.max(0, cycle.grossCycleCents)
          : (() => {
              const cycleRows = eligible
                .filter((r) => r.accountType === "CREDIT_CARD" && r.accountId === cycle.accountId)
                .filter((r) => {
                  const ref = resolveEntryInvoiceRef(r, cycleMap);
                  return ref === currentRef || (ref === null && r.date.startsWith(month));
                });
              const grossExpenses = sum(cycleRows.filter((r) => r.kind === "EXPENSE"));
              const grossRefunds = sum(cycleRows.filter((r) => r.kind === "INCOME"));
              return Math.max(0, grossExpenses - grossRefunds);
            })();
      const remainingInvoice = effectiveRemainingInvoiceCents(cycleGross, cycle.paidCents ?? 0);
      if (hasBalanceContext) {
        pendingCardInvoicesCents += remainingInvoice;
      }
      const paidBeforeMonth = Math.max(0, cycle.paidBeforeMonthCents ?? 0);
      const forecastInvoiceCents = Math.max(0, cycleGross - paidBeforeMonth);
      if (forecastInvoiceCents > 0) {
        coveredCycleAccountIds.add(cycle.accountId);
        openInvoiceExtraCommitments.push({
          date: dueDate,
          amountCents: forecastInvoiceCents,
          kind: "EXPENSE",
          name: "Fatura cartão",
        });
      }
    }
  }

  const commitments = baseCommitments;
  const committed = Math.max(0, sum(commitments.filter((r) => r.kind === "EXPENSE")) - scheduledCardRefunds);
  const income = Math.max(input.expectedIncomeCents, received + sum(commitments.filter((r) => r.kind === "INCOME")));

  const historical = posted.filter((r) => isVariableSpending(r) && r.date < today && stamp(r.date) >= time - 56 * DAY);
  // Do not manufacture eight weeks of zeros for a newly connected account.
  const oldest = posted.filter((r) => stamp(r.date) >= time - 56 * DAY && r.date < today).map((r) => stamp(r.date));
  const historyStart = oldest.length ? Math.max(time - 56 * DAY, Math.min(...oldest)) : time;
  const totals = new Map<string, number>();
  for (const row of historical) totals.set(row.date, (totals.get(row.date) ?? 0) + row.amountCents);
  const samples: number[][] = Array.from({ length: 7 }, () => []);
  for (let t = historyStart; t < time; t += DAY) samples[new Date(t).getUTCDay()].push(totals.get(iso(t)) ?? 0);
  const fallback = robustMean(samples.flat());
  const weekdayCents = samples.map((v) => (time - historyStart < 7 * DAY ? 0 : v.length >= 3 ? robustMean(v) : fallback));

  let additionalExpenseCents = 0;
  let weightTotal = 0;
  const todayWeight = weekdayCents[date.getUTCDay()];
  for (let t = time; t < end; t += DAY) {
    const weight = weekdayCents[new Date(t).getUTCDay()];
    if (t < windowEnd) weightTotal += weight;
    if (t === time) continue;
    // Known variable purchases replace only that day's variable estimate.
    const known = sum(scheduledRows.filter((r) => r.date === iso(t) && isVariableSpending(r)));
    additionalExpenseCents += Math.max(0, weight - known);
  }
  if (windowEnd > end) {
    for (let t = end; t < windowEnd; t += DAY) {
      weightTotal += weekdayCents[new Date(t).getUTCDay()];
    }
  }

  const isCoveredByOpenInvoice = (row: SpendingEntry): boolean => {
    if (row.accountType !== "CREDIT_CARD" || !row.accountId) return false;
    if (!coveredCycleAccountIds.has(row.accountId)) return false;
    const cycle = cycleMap.get(row.accountId);
    if (!cycle) return false;
    const currentRef = cycle.invoiceRef ?? cycle.invoiceDueDate?.slice(0, 7) ?? month;
    const entryRef = resolveEntryInvoiceRef(row, cycleMap);
    return entryRef === null || entryRef === currentRef;
  };

  const nonCoveredCardRefunds = sum(
    realized.filter((r) => isCardRefund(r) && !isCoveredByOpenInvoice(r)),
  );
  const nonCoveredExpense = Math.max(
    0,
    sum(realized.filter((r) => r.kind === "EXPENSE" && !isCoveredByOpenInvoice(r))) - nonCoveredCardRefunds,
  );
  const nonCoveredScheduledCardRefunds = sum(
    scheduledRows.filter((r) => isCardRefund(r) && !isCoveredByOpenInvoice(r)),
  );
  const nonCoveredScheduledExpense = Math.max(
    0,
    sum(scheduledRows.filter((r) => r.kind === "EXPENSE" && !isCoveredByOpenInvoice(r))) - nonCoveredScheduledCardRefunds,
  );
  const externalCommitmentsExpense = sum(input.commitments.filter((c) => c.kind === "EXPENSE" && c.paid !== true))
    + sum(baseCommitments.slice(scheduledNonRefundRows.length + input.commitments.filter((c) => c.paid !== true).length))
    + sum(openInvoiceExtraCommitments);

  const hasCoveredOpenInvoice = coveredCycleAccountIds.size > 0;
  const effectiveRealizedExpense = hasCoveredOpenInvoice
    ? nonCoveredExpense
    : expense;
  const effectiveCommittedExpense = hasCoveredOpenInvoice
    ? nonCoveredScheduledExpense + externalCommitmentsExpense
    : committed;

  const projectedExpenseCents = effectiveRealizedExpense + effectiveCommittedExpense + additionalExpenseCents;
  const projectedBalanceCents = income - projectedExpenseCents;
  const forecast: MonthForecastResult = {
    dailyAvgCents: Math.round(weekdayCents.reduce((n, v) => n + v, 0) / 7),
    projectedExpenseCents,
    projectedBalanceCents,
    daysRemaining: daysInMonth - day,
    status: projectedBalanceCents < 0 ? "negative" : projectedBalanceCents < income * 0.1 ? "warning" : "positive",
    savingsRatePct: income > 0 ? Math.round((projectedBalanceCents / income) * 100) : 0,
  };

  const spentToday = sum(realized.filter((r) => r.date === today && isVariableSpending(r)));

  let free: number;
  let reservedCommitmentsCents: number;
  if (hasBalanceContext) {
    let windowIncome = sum(
      commitments.filter((r) => r.kind === "INCOME" && r.date >= today && stamp(r.date) < windowEnd),
    );
    // Sem regras recorrentes de receita (ex.: perfil integracao_total), considera a renda mensal
    // esperada quando o dia previsto de recebimento ainda vai ocorrer na janela atual (ex.: dia 02/01
    // antes do salário cair no dia 4–5), sem duplicar o que já caiu ou já está agendado.
    if (!input.incomeDays?.length && input.expectedIncomeCents > 0) {
      const expectedDay =
        input.expectedIncomeDay
        ?? inferExpectedIncomeDay(eligibleAll, `${month}-01`, input.expectedIncomeCents)
        ?? 5;
      const expectedIncomeDate = clampDueDate(year, monthIdx, expectedDay);
      const expectedIncomeStamp = stamp(expectedIncomeDate);
      if (expectedIncomeStamp + LATE_INCOME_GRACE_DAYS * DAY >= time && expectedIncomeStamp < windowEnd) {
        const remainingExpected = Math.max(0, input.expectedIncomeCents - received - windowIncome);
        windowIncome += remainingExpected;
      }
    }
    const nonCardCommitments: Commitment[] = [
      ...scheduledNonRefundRows.filter((r) => r.accountType !== "CREDIT_CARD").map((r) => ({ ...r, name: r.description })),
      ...commitments.slice(scheduledNonRefundRows.length),
    ];
    const windowNonCardCommitments = sum(
      nonCardCommitments.filter((r) => r.kind === "EXPENSE" && r.paid !== true && stamp(r.date) < windowEnd),
    );
    reservedCommitmentsCents = windowNonCardCommitments + pendingCardInvoicesCents;
    free = input.availableBalanceCents! + windowIncome - reservedCommitmentsCents;
  } else {
    reservedCommitmentsCents = effectiveCommittedExpense;
    free = income - effectiveRealizedExpense - effectiveCommittedExpense;
  }

  // Reconstruct today's envelope before subtracting today's consumption once.
  const denominatorDays = hasBalanceContext ? windowDays : daysInMonth - day + 1;
  const allowance = Math.max(
    0,
    Math.floor((free + spentToday) * (weightTotal > 0 ? todayWeight / weightTotal : 1 / denominatorDays)),
  );
  const remaining = Math.max(0, Math.min(free, allowance - spentToday));
  const daily: DailyBudgetResult = {
    dailyAllowanceCents: allowance,
    remainingTodayCents: remaining,
    availableForRestOfMonthCents: free,
    pendingCommitmentsCents: reservedCommitmentsCents,
    daysRemainingWithToday: denominatorDays,
    status: free <= 0 ? "exceeded" : remaining < 2000 ? "tight" : "ok",
  };

  const spending = posted.filter((r) => r.kind === "EXPENSE");
  const on = (d: string) => sum(spending.filter((r) => r.date === d));
  const yesterday = iso(time - DAY);
  const yesterdaySpent = on(yesterday);
  const comparison = (name: string, current: number, previous: number) =>
    previous > 0
      ? `📊 ${name}: ${Math.round((Math.abs(current - previous) / previous) * 100)}% ${current >= previous ? translateServer(locale, "mais") : translateServer(locale, "menos")} (${formatCents(current, locale)}).`
      : translateServer(locale, "📊 {0}: {1}; sem gasto na referência.", name, formatCents(current, locale));
  const insights: string[] = [];
  if (historyStart <= time - 8 * DAY) {
    insights.push(comparison(translateServer(locale, "Ontem vs mesmo dia da semana passada"), yesterdaySpent, on(iso(time - 8 * DAY))));
    insights.push(
      comparison(
        translateServer(locale, "Ontem vs padrão de {0}", localizedweekdays(locale)[new Date(time - DAY).getUTCDay()]),
        sum(spending.filter((r) => r.date === yesterday && isVariableSpending(r))),
        weekdayCents[new Date(time - DAY).getUTCDay()],
      ),
    );
  }
  const prevStart = Date.UTC(year, monthIdx - 1, 1);
  const prevDays = new Date(monthStart - DAY).getUTCDate();
  const elapsed = Math.min(day - 1, prevDays);
  if (elapsed > 0 && posted.some((r) => stamp(r.date) >= prevStart && stamp(r.date) < monthStart)) {
    insights.push(
      comparison(
        translateServer(locale, "Mês vs anterior até dia {0}", elapsed),
        sum(spending.filter((r) => stamp(r.date) >= monthStart && stamp(r.date) < monthStart + elapsed * DAY)),
        sum(spending.filter((r) => stamp(r.date) >= prevStart && stamp(r.date) < prevStart + elapsed * DAY)),
      ),
    );
  }
  const recent = spending.filter((r) => r.date >= iso(time - 7 * DAY) && r.date < today);
  const prior = spending.filter((r) => r.date >= iso(time - 14 * DAY) && r.date < iso(time - 7 * DAY));
  const rises = [...new Set(recent.map((r) => r.category))]
    .map((category) => ({
      category,
      delta: sum(recent.filter((r) => r.category === category)) - sum(prior.filter((r) => r.category === category)),
    }))
    .filter((r) => r.delta > 0)
    .sort((a, b) => b.delta - a.delta)
    .slice(0, 2);
  if (rises.length) {
    insights.push(
      translateServer(
        locale,
        "🏷️ Categorias que subiram na semana: {0}.",
        rises.map((r) => `${label(r.category)} +${formatCents(r.delta, locale)}`).join(", "),
      ),
    );
  }
  const atypical = recent
    .filter((r) => isVariableSpending(r) && r.amountCents > Math.max(10000, weekdayCents[new Date(stamp(r.date)).getUTCDay()] * 3))
    .sort((a, b) => b.amountCents - a.amountCents)[0];
  if (atypical) {
    insights.push(translateServer(locale, "🛍️ Maior gasto atípico: {0}, {1}.", label(atypical.description), formatCents(atypical.amountCents, locale)));
  }
  if (income > 0) {
    insights.push(
      translateServer(
        locale,
        "📥 Ritmo vs renda mensal: {0}% projetados; 🎯 teto restante hoje {1}.",
        Math.round((projectedExpenseCents / income) * 100),
        formatCents(remaining, locale),
      ),
    );
  }
  for (const budget of input.budgets ?? []) {
    if (budget.limitCents <= 0) continue;
    const budgetRefunds = sum(realized.filter((r) => isCardRefund(r) && r.category === budget.category));
    const spent = Math.max(0, sum(realized.filter((r) => r.kind === "EXPENSE" && r.category === budget.category)) - budgetRefunds);
    if (spent > (budget.limitCents * day) / daysInMonth) {
      insights.push(
        translateServer(
          locale,
          "⚠️ Ritmo acima do orçamento em {0}: {1} de {2} ({3}%).",
          label(budget.category),
          formatCents(spent, locale),
          formatCents(budget.limitCents, locale),
          Math.round((spent / budget.limitCents) * 100),
        ),
      );
    }
  }
  const maxWeekday = weekdayCents.indexOf(Math.max(...weekdayCents));
  if (weekdayCents[maxWeekday] > 0) {
    insights.push(
      translateServer(
        locale,
        "📅 Dia mais caro: {0}, padrão de {1}.",
        localizedweekdays(locale)[maxWeekday],
        formatCents(weekdayCents[maxWeekday], locale),
      ),
    );
  }
  const upcoming = commitments
    .filter((r) => r.kind === "EXPENSE" && r.paid !== true && stamp(r.date) >= time && stamp(r.date) <= time + 7 * DAY)
    .sort((a, b) => a.date.localeCompare(b.date))
    .slice(0, 2);
  if (upcoming.length) {
    insights.push(
      translateServer(
        locale,
        "🧾 Próximos compromissos: {0}.",
        upcoming
          .map((r) => `${label(r.name)} 📅 ${locale === "en" ? formatDate(r.date, locale).slice(0, 5) : `${r.date.slice(8)}/${r.date.slice(5, 7)}`}: ${formatCents(r.amountCents, locale)}`)
          .join(", "),
      ),
    );
  }
  insights.push(
    translateServer(
      locale,
      "📅 Fim do mês: {0} de {1} no resultado mensal.",
      translateServer(locale, projectedBalanceCents >= 0 ? "sobra" : "falta"),
      formatCents(Math.abs(projectedBalanceCents), locale),
    ),
  );
  return {
    forecast,
    daily,
    insights,
    weekdayCents,
    spentTodayCents: spentToday,
    committedCents: committed,
    reservedCommitmentsCents,
    availableBalanceCents: input.availableBalanceCents ?? null,
    historyDays: Math.round((time - historyStart) / DAY),
  };
}
