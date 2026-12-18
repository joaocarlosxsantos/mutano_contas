import { MAX_CENTS } from "@/lib/money";

export type BudgetRolloverInput = {
  limitCents: number;
  rollover: boolean;
  previousLimitCents: number | null;
  previousSpentCents: number;
};

export type BudgetRolloverResult = {
  rolloverCarryCents: number;
  effectiveLimitCents: number;
};

function safeIntCents(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.max(0, Math.round(value));
}

export function computeBudgetRollover({
  limitCents,
  rollover,
  previousLimitCents,
  previousSpentCents,
}: BudgetRolloverInput): BudgetRolloverResult {
  const safeLimit = Math.min(MAX_CENTS, safeIntCents(limitCents));

  if (!rollover || previousLimitCents === null || !Number.isFinite(previousLimitCents) || previousLimitCents <= 0) {
    return {
      rolloverCarryCents: 0,
      effectiveLimitCents: safeLimit,
    };
  }

  const safePrevLimit = Math.round(previousLimitCents);
  const safePrevSpent = safeIntCents(previousSpentCents);
  const rolloverCarryCents = Math.max(0, safePrevLimit - safePrevSpent);
  const effectiveLimitCents = Math.min(MAX_CENTS, safeLimit + rolloverCarryCents);

  return {
    rolloverCarryCents,
    effectiveLimitCents,
  };
}
