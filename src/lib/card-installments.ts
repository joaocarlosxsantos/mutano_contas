import { monthRefToParam, shiftMonth, type MonthRef } from "./dates";
import { resolveTransactionInvoiceRef } from "./invoices";

export const HIGH_COMMITMENT_INCOME_PCT = 30;
export const MAX_INSTALLMENT_TOTAL = 60;
export const MAX_HORIZON_MONTHS = 12;

const MAX_ACTIVE_PLANS = 15;
const INVOICE_REF_RE = /^\d{4}-\d{2}$/;

export type CardInstallmentTxInput = {
  id: string;
  accountId: string;
  accountName: string;
  description: string;
  amountCents: number;
  date: Date;
  invoiceRef: string | null;
  installmentGroupId: string | null;
  installmentNumber: number | null;
  installmentTotal: number | null;
  origin: string;
  closingDay: number | null;
  dueDay: number | null;
};

export type CardRecurringRuleInput = {
  id: string;
  accountId: string;
  accountName: string;
  description: string;
  amountCents: number;
  dayOfMonth: number;
  startYear: number;
  startMonth: number;
  endYear: number | null;
  endMonth: number | null;
  closingDay: number | null;
  dueDay: number | null;
};

export type FutureInstallmentMonth = {
  ref: string;
  installmentsCents: number;
  recurringCents: number;
  totalCents: number;
  installmentCount: number;
  incomeSharePct: number | null;
};

export type ActiveInstallmentPlan = {
  key: string;
  description: string;
  accountName: string;
  currentInstallment: number;
  totalInstallments: number;
  remainingInstallments: number;
  installmentAmountCents: number;
  remainingTotalCents: number;
  lastInvoiceRef: string;
  projected: boolean;
};

export type FutureCardCommitments = {
  months: FutureInstallmentMonth[];
  activePlans: ActiveInstallmentPlan[];
  totalRemainingInstallmentsCents: number;
  totalNext6MonthsCents: number;
  peakMonthRef: string | null;
  peakMonthCents: number;
  lastInstallmentRef: string | null;
  activePlanCount: number;
  highCommitmentMonths: FutureInstallmentMonth[];
  monthlyIncomeCents: number;
};

export function emptyFutureCardCommitments(monthlyIncomeCents = 0): FutureCardCommitments {
  return {
    months: [],
    activePlans: [],
    totalRemainingInstallmentsCents: 0,
    totalNext6MonthsCents: 0,
    peakMonthRef: null,
    peakMonthCents: 0,
    lastInstallmentRef: null,
    activePlanCount: 0,
    highCommitmentMonths: [],
    monthlyIncomeCents,
  };
}

function isValidDayOfMonth(day: number | null): day is number {
  return day !== null && Number.isInteger(day) && day >= 1 && day <= 31;
}

function parseRef(ref: string): MonthRef {
  const [year, month] = ref.split("-").map(Number);
  return { year, month };
}

function resolveTxInvoiceRef(tx: CardInstallmentTxInput): string {
  if (tx.invoiceRef && INVOICE_REF_RE.test(tx.invoiceRef)) {
    return tx.invoiceRef;
  }
  if (isValidDayOfMonth(tx.closingDay) && isValidDayOfMonth(tx.dueDay)) {
    const resolved = resolveTransactionInvoiceRef({
      accountType: "CREDIT_CARD",
      closingDay: tx.closingDay,
      dueDay: tx.dueDay,
      date: tx.date,
    });
    if (resolved) return resolved;
  }
  return tx.date.toISOString().slice(0, 7);
}

/**
 * Normaliza descrição para deduplicar parcelas Open Finance/Pluggy sem
 * `installmentGroupId`, removendo acentos, sufixos de parcela (inclusive sufixos
 * colados do Itaú como `Anual01/12` ou `11601/02`) e espaços extras.
 */
export function normalizeInstallmentDescription(
  description: string,
  installmentNumber?: number | null,
  installmentTotal?: number | null,
): string {
  let normalized = (description.length > 1000 ? description.slice(0, 1000) : description)
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase();

  const hasValidMeta =
    installmentNumber != null &&
    installmentTotal != null &&
    Number.isInteger(installmentNumber) &&
    Number.isInteger(installmentTotal) &&
    installmentNumber >= 1 &&
    installmentTotal >= 2 &&
    installmentTotal <= MAX_INSTALLMENT_TOTAL &&
    installmentNumber <= installmentTotal;

  if (hasValidMeta) {
    const numPadded = String(installmentNumber).padStart(2, "0");
    const totPadded = String(installmentTotal).padStart(2, "0");
    const numRaw = String(installmentNumber);
    const totRaw = String(installmentTotal);

    // 1) Sufixo fixo 2-dígitos/2-dígitos no fim da descrição (padrão Itaú colado, ex.: `11601/02`, `Anual01/12`)
    const paddedTrailingRe = new RegExp(
      `(?:\\(\\s*(?:parc(?:ela)?\\.?\\s*)?${numPadded}\\s*[/\\-]\\s*${totPadded}\\s*\\)|(?:parc(?:ela)?\\.?\\s*)?${numPadded}\\s*[/\\-]\\s*${totPadded})\\s*$`,
    );
    const withoutPadded = normalized.replace(paddedTrailingRe, " ");
    if (withoutPadded !== normalized) {
      normalized = withoutPadded;
    } else if (numRaw !== numPadded || totRaw !== totPadded) {
      // 2) Sufixo sem zero à esquerda no fim: exige caractere não-dígito antes (ou início) para não comer dígitos da loja
      const unpaddedTrailingRe = new RegExp(
        `(^|[^0-9])(?:\\(\\s*(?:parc(?:ela)?\\.?\\s*)?${numRaw}\\s*[/\\-]\\s*${totRaw}\\s*\\)|(?:parc(?:ela)?\\.?\\s*)?${numRaw}\\s*[/\\-]\\s*${totRaw})\\s*$`,
      );
      normalized = normalized.replace(unpaddedTrailingRe, "$1 ");
    }
  } else {
    // Fallback seguro sem metadados: remove `XX/YY` colado após letra no fim apenas quando 1 <= XX <= YY <= 60
    normalized = normalized.replace(/([a-z])(\d{2})\/(\d{2})\s*$/, (match, ch: string, a: string, b: string) => {
      const n = Number(a);
      const t = Number(b);
      return n >= 1 && t >= 2 && n <= t && t <= MAX_INSTALLMENT_TOTAL ? ch : match;
    });
  }

  return normalized
    .replace(/\(\s*(?:parc(?:ela)?\.?\s*)?\d{1,2}\s*[/\-]\s*\d{1,2}\s*\)/g, " ")
    .replace(/\b(?:parc(?:ela)?\.?\s*)?\d{1,2}\s*\/\s*\d{1,2}\b/g, " ")
    .replace(/\bparc(?:ela)?\.?\s*\d{1,2}\s+de\s+\d{1,2}\b/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

export type InstallmentCluster<T> = {
  key: string;
  minAmount: number;
  maxAmount: number;
  items: T[];
};

/**
 * Agrupa parcelas pertencentes ao mesmo plano tolerando diferença de arredondamento
 * de até `installmentTotal` centavos entre parcelas (ex.: 1ª parcela R$ 225,23 vs 2ª R$ 225,22).
 * Garante `maxAmount - minAmount <= installmentTotal` para evitar encadeamento indevido.
 */
export function clusterInstallmentItems<T>(
  items: readonly T[],
  descriptor: (item: T) => { bucketKey: string; amountAbs: number; installmentTotal: number },
): Array<InstallmentCluster<T>> {
  const buckets = new Map<string, Array<{ item: T; amountAbs: number; installmentTotal: number }>>();
  for (const item of items) {
    const info = descriptor(item);
    const list = buckets.get(info.bucketKey);
    if (list) {
      list.push({ item, amountAbs: info.amountAbs, installmentTotal: info.installmentTotal });
    } else {
      buckets.set(info.bucketKey, [{ item, amountAbs: info.amountAbs, installmentTotal: info.installmentTotal }]);
    }
  }

  const result: Array<InstallmentCluster<T>> = [];
  for (const [bucketKey, entries] of buckets) {
    const sorted = [...entries].sort((a, b) => a.amountAbs - b.amountAbs);
    const clusters: Array<{ minAmount: number; maxAmount: number; items: T[] }> = [];

    for (const entry of sorted) {
      const tolerance = Math.max(0, entry.installmentTotal);
      let chosen: { minAmount: number; maxAmount: number; items: T[] } | null = null;
      let bestSpread = Number.POSITIVE_INFINITY;

      for (const cluster of clusters) {
        const nextMin = Math.min(cluster.minAmount, entry.amountAbs);
        const nextMax = Math.max(cluster.maxAmount, entry.amountAbs);
        const spread = nextMax - nextMin;
        if (spread <= tolerance && spread < bestSpread) {
          bestSpread = spread;
          chosen = cluster;
        }
      }

      if (chosen) {
        chosen.minAmount = Math.min(chosen.minAmount, entry.amountAbs);
        chosen.maxAmount = Math.max(chosen.maxAmount, entry.amountAbs);
        chosen.items.push(entry.item);
      } else {
        clusters.push({
          minAmount: entry.amountAbs,
          maxAmount: entry.amountAbs,
          items: [entry.item],
        });
      }
    }

    for (const cluster of clusters) {
      result.push({
        key: `${bucketKey}|${cluster.minAmount}`,
        minAmount: cluster.minAmount,
        maxAmount: cluster.maxAmount,
        items: cluster.items,
      });
    }
  }

  return result;
}

function isRuleActiveInMonth(rule: CardRecurringRuleInput, year: number, month: number): boolean {
  const target = year * 12 + month;
  const start = rule.startYear * 12 + rule.startMonth;
  if (target < start) return false;
  if (rule.endYear !== null && rule.endMonth !== null) {
    const end = rule.endYear * 12 + rule.endMonth;
    if (target > end) return false;
  }
  return true;
}

function resolveRecurringMonthRef(rule: CardRecurringRuleInput, year: number, month: number): string {
  if (isValidDayOfMonth(rule.closingDay) && isValidDayOfMonth(rule.dueDay)) {
    const lastDay = new Date(Date.UTC(year, month, 0)).getUTCDate();
    const day = Math.min(Math.max(1, rule.dayOfMonth || 1), lastDay);
    const date = new Date(Date.UTC(year, month - 1, day, 12, 0, 0));
    const resolved = resolveTransactionInvoiceRef({
      accountType: "CREDIT_CARD",
      closingDay: rule.closingDay,
      dueDay: rule.dueDay,
      date,
    });
    if (resolved) return resolved;
  }
  return monthRefToParam({ year, month });
}

export function buildFutureCardCommitments(input: {
  transactions: CardInstallmentTxInput[];
  recurringRules: CardRecurringRuleInput[];
  monthlyIncomeCents: number;
  startRef: MonthRef;
  horizonMonths?: number;
}): FutureCardCommitments {
  const rawHorizon = input.horizonMonths ?? MAX_HORIZON_MONTHS;
  const horizonMonths = Math.min(
    MAX_HORIZON_MONTHS,
    Math.max(1, Math.trunc(Number.isFinite(rawHorizon) ? rawHorizon : MAX_HORIZON_MONTHS)),
  );

  const startRefStr = monthRefToParam(input.startRef);
  const prevMonthRefStr = monthRefToParam(shiftMonth(input.startRef, -1));

  const months: FutureInstallmentMonth[] = [];
  const monthMap = new Map<string, FutureInstallmentMonth>();
  for (let i = 1; i <= horizonMonths; i++) {
    const ref = monthRefToParam(shiftMonth(input.startRef, i));
    const entry: FutureInstallmentMonth = {
      ref,
      installmentsCents: 0,
      recurringCents: 0,
      totalCents: 0,
      installmentCount: 0,
      incomeSharePct: null,
    };
    months.push(entry);
    monthMap.set(ref, entry);
  }

  const groupedManual = new Map<string, Array<{ tx: CardInstallmentTxInput; ref: string }>>();
  const projectedCandidates: Array<{ tx: CardInstallmentTxInput; ref: string }> = [];

  for (const tx of input.transactions) {
    const ref = resolveTxInvoiceRef(tx);

    if (tx.installmentGroupId) {
      const list = groupedManual.get(tx.installmentGroupId);
      if (list) {
        list.push({ tx, ref });
      } else {
        groupedManual.set(tx.installmentGroupId, [{ tx, ref }]);
      }
      continue;
    }

    if (
      tx.installmentNumber !== null &&
      tx.installmentTotal !== null &&
      Number.isInteger(tx.installmentNumber) &&
      Number.isInteger(tx.installmentTotal) &&
      tx.installmentNumber >= 1 &&
      tx.installmentTotal >= 2 &&
      tx.installmentTotal <= MAX_INSTALLMENT_TOTAL &&
      tx.installmentNumber <= tx.installmentTotal
    ) {
      projectedCandidates.push({ tx, ref });
    }
  }

  const groupedProjected = clusterInstallmentItems(projectedCandidates, ({ tx }) => {
    const normalizedDesc = normalizeInstallmentDescription(
      tx.description,
      tx.installmentNumber,
      tx.installmentTotal,
    );
    return {
      bucketKey: `${tx.accountId}|${normalizedDesc}|${tx.installmentTotal}`,
      amountAbs: Math.abs(tx.amountCents),
      installmentTotal: tx.installmentTotal!,
    };
  });

  const allActivePlans: ActiveInstallmentPlan[] = [];

  for (const [groupId, items] of groupedManual) {
    const futureItems = items
      .filter((item) => item.ref > startRefStr)
      .sort((a, b) => {
        if (a.ref !== b.ref) return a.ref.localeCompare(b.ref);
        const numDiff = (a.tx.installmentNumber ?? 0) - (b.tx.installmentNumber ?? 0);
        if (numDiff !== 0) return numDiff;
        return a.tx.date.getTime() - b.tx.date.getTime();
      });

    if (futureItems.length === 0) continue;

    let remainingTotalCents = 0;
    for (const item of futureItems) {
      const amount = Math.abs(item.tx.amountCents);
      remainingTotalCents += amount;
      const monthEntry = monthMap.get(item.ref);
      if (monthEntry) {
        monthEntry.installmentsCents += amount;
        monthEntry.installmentCount += 1;
      }
    }

    const totalInstallments = items.reduce(
      (max, item) => Math.max(max, item.tx.installmentTotal ?? 0),
      items.length,
    );
    const remainingInstallments = futureItems.length;
    const nextItem = futureItems[0];
    const lastItem = futureItems[futureItems.length - 1];

    allActivePlans.push({
      key: `group:${groupId}`,
      description: nextItem.tx.description,
      accountName: nextItem.tx.accountName,
      currentInstallment: Math.max(1, totalInstallments - remainingInstallments),
      totalInstallments,
      remainingInstallments,
      installmentAmountCents: Math.abs(nextItem.tx.amountCents),
      remainingTotalCents,
      lastInvoiceRef: lastItem.ref,
      projected: false,
    });
  }

  for (const { key: groupKey, items } of groupedProjected) {
    // Deduplica linhas repetidas da mesma parcela (ex.: Pluggy reenviando 02/06 com formatações diferentes).
    const dedupedByNumber = new Map<number, { tx: CardInstallmentTxInput; ref: string }>();
    for (const item of items) {
      const num = item.tx.installmentNumber!;
      const existing = dedupedByNumber.get(num);
      if (
        !existing ||
        item.ref > existing.ref ||
        (item.ref === existing.ref && item.tx.date.getTime() > existing.tx.date.getTime())
      ) {
        dedupedByNumber.set(num, item);
      }
    }

    const deduped = [...dedupedByNumber.values()].sort(
      (a, b) => a.tx.installmentNumber! - b.tx.installmentNumber!,
    );
    const futureItems = deduped.filter((item) => item.ref > startRefStr);
    const currentOrPast = deduped.filter((item) => item.ref <= startRefStr);

    const totalInstallments = deduped[0]!.tx.installmentTotal!;
    const targetEntriesByK = new Map<number, { ref: string; amountCents: number }>();
    let usedProjection = false;
    let representative = deduped[0]!;
    const tailAmountCents = Math.abs(deduped[deduped.length - 1]!.tx.amountCents);

    if (futureItems.length > 0) {
      representative = futureItems[0]!;
      let anchorK = futureItems[0]!.tx.installmentNumber!;
      let anchorRef = parseRef(futureItems[0]!.ref);
      let prevEffectiveRef: string | null = null;
      let lastFutureNum = anchorK;
      let lastEffectiveRef = futureItems[0]!.ref;

      for (const item of futureItems) {
        const k = item.tx.installmentNumber!;
        let effectiveRef: string;
        if (prevEffectiveRef !== null && item.ref <= prevEffectiveRef) {
          // Parcelas futuras ainda empilhadas no mesmo invoiceRef (pré-resync): distribui mês a mês.
          effectiveRef = monthRefToParam(shiftMonth(anchorRef, k - anchorK));
          usedProjection = true;
        } else {
          effectiveRef = item.ref;
          anchorK = k;
          anchorRef = parseRef(item.ref);
        }
        targetEntriesByK.set(k, { ref: effectiveRef, amountCents: Math.abs(item.tx.amountCents) });
        prevEffectiveRef = effectiveRef;
        lastFutureNum = k;
        lastEffectiveRef = effectiveRef;
      }

      if (lastFutureNum < totalInstallments) {
        const lastMonthRef = parseRef(lastEffectiveRef);
        for (let k = lastFutureNum + 1; k <= totalInstallments; k++) {
          const targetRef = monthRefToParam(shiftMonth(lastMonthRef, k - lastFutureNum));
          if (targetRef <= startRefStr) continue;
          targetEntriesByK.set(k, { ref: targetRef, amountCents: tailAmountCents });
          usedProjection = true;
        }
      }
    } else {
      let anchor = currentOrPast[0]!;
      for (let i = 1; i < currentOrPast.length; i++) {
        const candidate = currentOrPast[i]!;
        if (
          candidate.ref > anchor.ref ||
          (candidate.ref === anchor.ref &&
            candidate.tx.installmentNumber! < anchor.tx.installmentNumber!)
        ) {
          anchor = candidate;
        }
      }

      if (anchor.ref < prevMonthRefStr) continue;

      representative = anchor;
      const anchorNumber = anchor.tx.installmentNumber!;
      const anchorMonthRef = parseRef(anchor.ref);

      for (let k = anchorNumber + 1; k <= totalInstallments; k++) {
        const targetRef = monthRefToParam(shiftMonth(anchorMonthRef, k - anchorNumber));
        if (targetRef <= startRefStr) continue;
        targetEntriesByK.set(k, { ref: targetRef, amountCents: tailAmountCents });
        usedProjection = true;
      }
    }

    const amountCents = Math.abs(representative.tx.amountCents);
    let remainingInstallments = 0;
    let remainingTotalCents = 0;
    let lastInvoiceRef: string | null = null;

    for (const entry of targetEntriesByK.values()) {
      if (entry.ref <= startRefStr) continue;
      remainingInstallments += 1;
      remainingTotalCents += entry.amountCents;
      if (!lastInvoiceRef || entry.ref > lastInvoiceRef) {
        lastInvoiceRef = entry.ref;
      }

      const monthEntry = monthMap.get(entry.ref);
      if (monthEntry) {
        monthEntry.installmentsCents += entry.amountCents;
        monthEntry.installmentCount += 1;
      }
    }

    if (remainingInstallments === 0 || !lastInvoiceRef) continue;

    allActivePlans.push({
      key: `projected:${groupKey}`,
      description: representative.tx.description,
      accountName: representative.tx.accountName,
      currentInstallment: Math.max(1, totalInstallments - remainingInstallments),
      totalInstallments,
      remainingInstallments,
      installmentAmountCents: amountCents,
      remainingTotalCents,
      lastInvoiceRef,
      projected: usedProjection,
    });
  }

  for (const rule of input.recurringRules) {
    const amount = Math.abs(rule.amountCents);
    if (amount <= 0) continue;

    const hasBillingCycle = isValidDayOfMonth(rule.closingDay) && isValidDayOfMonth(rule.dueDay);
    const minOffset = hasBillingCycle ? -1 : 1;
    const maxOffset = hasBillingCycle ? horizonMonths + 1 : horizonMonths;

    for (let offset = minOffset; offset <= maxOffset; offset++) {
      const candidate = shiftMonth(input.startRef, offset);
      if (!isRuleActiveInMonth(rule, candidate.year, candidate.month)) continue;
      const targetRef = resolveRecurringMonthRef(rule, candidate.year, candidate.month);
      const monthEntry = monthMap.get(targetRef);
      if (monthEntry) {
        monthEntry.recurringCents += amount;
      }
    }
  }

  const monthlyIncomeCents = input.monthlyIncomeCents;
  let peakMonthRef: string | null = null;
  let peakMonthCents = 0;

  for (const m of months) {
    m.totalCents = m.installmentsCents + m.recurringCents;
    m.incomeSharePct =
      monthlyIncomeCents > 0 ? Math.round((m.totalCents / monthlyIncomeCents) * 1000) / 10 : null;
    if (m.totalCents > peakMonthCents) {
      peakMonthCents = m.totalCents;
      peakMonthRef = m.ref;
    }
  }

  const totalNext6MonthsCents = months
    .slice(0, 6)
    .reduce((sum, m) => sum + m.totalCents, 0);

  let totalRemainingInstallmentsCents = 0;
  let lastInstallmentRef: string | null = null;
  for (const plan of allActivePlans) {
    totalRemainingInstallmentsCents += plan.remainingTotalCents;
    if (!lastInstallmentRef || plan.lastInvoiceRef > lastInstallmentRef) {
      lastInstallmentRef = plan.lastInvoiceRef;
    }
  }

  const highCommitmentMonths = months.filter(
    (m) => m.incomeSharePct !== null && m.incomeSharePct >= HIGH_COMMITMENT_INCOME_PCT,
  );

  const sortedPlans = [...allActivePlans].sort((a, b) => {
    if (b.remainingTotalCents !== a.remainingTotalCents) {
      return b.remainingTotalCents - a.remainingTotalCents;
    }
    return b.lastInvoiceRef.localeCompare(a.lastInvoiceRef);
  });

  return {
    months,
    activePlans: sortedPlans.slice(0, MAX_ACTIVE_PLANS),
    totalRemainingInstallmentsCents,
    totalNext6MonthsCents,
    peakMonthRef,
    peakMonthCents,
    lastInstallmentRef,
    activePlanCount: allActivePlans.length,
    highCommitmentMonths,
    monthlyIncomeCents,
  };
}
