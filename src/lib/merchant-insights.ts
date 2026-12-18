import { normalizeDescription } from "@/server/categorization/normalize";

export const SMALL_EXPENSE_THRESHOLD_CENTS = 5000;
export const MIN_MERCHANT_VISITS = 2;
export const MAX_TOP_MERCHANTS = 8;
export const MAX_MERCHANT_SAMPLES = 5;

export type MerchantInsightTx = {
  id: string;
  date: Date;
  description: string;
  amountCents: number;
  recurringRuleId?: string | null;
};

export type MerchantSampleTx = {
  id: string;
  date: string;
  description: string;
  amountCents: number;
};

export type MerchantCluster = {
  key: string;
  displayName: string;
  searchQuery: string;
  count: number;
  totalCents: number;
  avgTicketCents: number;
  previousTotalCents: number;
  deltaPct: number | null;
  shareOfExpensePct: number | null;
  sampleTransactions: MerchantSampleTx[];
};

export type MerchantInsightsSummary = {
  smallExpensesTotalCents: number;
  smallExpensesCount: number;
  smallExpensesVariableSharePct: number | null;
  previousSmallExpensesTotalCents: number;
  smallExpensesDeltaPct: number | null;
  topMerchants: MerchantCluster[];
};

export function emptyMerchantInsights(): MerchantInsightsSummary {
  return {
    smallExpensesTotalCents: 0,
    smallExpensesCount: 0,
    smallExpensesVariableSharePct: null,
    previousSmallExpensesTotalCents: 0,
    smallExpensesDeltaPct: null,
    topMerchants: [],
  };
}

function roundOneDecimal(value: number): number {
  return Math.round(value * 10) / 10;
}

function computeDeltaPct(current: number, previous: number): number | null {
  if (previous <= 0) return null;
  return roundOneDecimal(((current - previous) / previous) * 100);
}

function resolveMerchantKey(description: string): { key: string; searchQuery: string } {
  const normalized = normalizeDescription(description).key.trim();
  if (normalized) {
    return { key: normalized, searchQuery: normalized };
  }
  const fallback = description.trim().toLowerCase();
  return { key: fallback, searchQuery: description.trim() };
}

function pickDisplayName(descriptions: string[]): string {
  const counts = new Map<string, number>();
  let best = "";
  let bestCount = 0;

  for (const raw of descriptions) {
    const cleaned = raw.trim().replace(/\s+/g, " ");
    if (!cleaned) continue;
    const next = (counts.get(cleaned) ?? 0) + 1;
    counts.set(cleaned, next);
    if (next > bestCount) {
      best = cleaned;
      bestCount = next;
    }
  }

  if (best.length <= 40) return best;
  return `${best.slice(0, 39).trimEnd()}…`;
}

export function buildMerchantInsights(input: {
  current: MerchantInsightTx[];
  previous: MerchantInsightTx[];
  totalVariableExpenseCents: number;
  thresholdCents?: number;
}): MerchantInsightsSummary {
  const threshold = input.thresholdCents ?? SMALL_EXPENSE_THRESHOLD_CENTS;

  let smallExpensesTotalCents = 0;
  let smallExpensesCount = 0;
  for (const tx of input.current) {
    if (tx.amountCents > 0 && tx.amountCents <= threshold) {
      smallExpensesTotalCents += tx.amountCents;
      smallExpensesCount += 1;
    }
  }

  let previousSmallExpensesTotalCents = 0;
  for (const tx of input.previous) {
    if (tx.amountCents > 0 && tx.amountCents <= threshold) {
      previousSmallExpensesTotalCents += tx.amountCents;
    }
  }

  const smallExpensesDeltaPct = computeDeltaPct(
    smallExpensesTotalCents,
    previousSmallExpensesTotalCents,
  );
  const smallExpensesVariableSharePct =
    input.totalVariableExpenseCents > 0
      ? roundOneDecimal((smallExpensesTotalCents / input.totalVariableExpenseCents) * 100)
      : null;

  const previousByMerchant = new Map<string, number>();
  for (const tx of input.previous) {
    if (tx.recurringRuleId || tx.amountCents <= 0) continue;
    const { key } = resolveMerchantKey(tx.description);
    if (!key) continue;
    previousByMerchant.set(key, (previousByMerchant.get(key) ?? 0) + tx.amountCents);
  }

  const groups = new Map<
    string,
    {
      searchQuery: string;
      txs: MerchantInsightTx[];
      totalCents: number;
    }
  >();

  for (const tx of input.current) {
    if (tx.recurringRuleId || tx.amountCents <= 0) continue;
    const { key, searchQuery } = resolveMerchantKey(tx.description);
    if (!key) continue;

    const existing = groups.get(key);
    if (existing) {
      existing.txs.push(tx);
      existing.totalCents += tx.amountCents;
    } else {
      groups.set(key, {
        searchQuery,
        txs: [tx],
        totalCents: tx.amountCents,
      });
    }
  }

  const topMerchants: MerchantCluster[] = [];
  for (const [key, group] of groups.entries()) {
    const count = group.txs.length;
    if (count < MIN_MERCHANT_VISITS) continue;

    const previousTotalCents = previousByMerchant.get(key) ?? 0;
    const sortedTxs = [...group.txs].sort((a, b) => {
      const diff = b.date.getTime() - a.date.getTime();
      return diff !== 0 ? diff : a.id.localeCompare(b.id);
    });

    topMerchants.push({
      key,
      displayName: pickDisplayName(group.txs.map((tx) => tx.description)),
      searchQuery: group.searchQuery,
      count,
      totalCents: group.totalCents,
      avgTicketCents: Math.round(group.totalCents / count),
      previousTotalCents,
      deltaPct: computeDeltaPct(group.totalCents, previousTotalCents),
      shareOfExpensePct:
        input.totalVariableExpenseCents > 0
          ? roundOneDecimal((group.totalCents / input.totalVariableExpenseCents) * 100)
          : null,
      sampleTransactions: sortedTxs.slice(0, MAX_MERCHANT_SAMPLES).map((tx) => ({
        id: tx.id,
        date: tx.date.toISOString().slice(0, 10),
        description: tx.description,
        amountCents: tx.amountCents,
      })),
    });
  }

  topMerchants.sort((a, b) => {
    if (b.totalCents !== a.totalCents) return b.totalCents - a.totalCents;
    if (b.count !== a.count) return b.count - a.count;
    return a.key.localeCompare(b.key);
  });

  return {
    smallExpensesTotalCents,
    smallExpensesCount,
    smallExpensesVariableSharePct,
    previousSmallExpensesTotalCents,
    smallExpensesDeltaPct,
    topMerchants: topMerchants.slice(0, MAX_TOP_MERCHANTS),
  };
}
