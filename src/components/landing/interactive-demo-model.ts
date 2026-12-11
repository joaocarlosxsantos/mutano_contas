import {
  emergencyTargetCents,
  fiftyThirtyTwenty,
  financialHealth,
  monthsToTarget,
  savingsRate,
  type HealthResult,
  type Recommendation,
} from "@/lib/finance";

export const DEMO_MIN_INCOME_CENTS = 150_000; // R$ 1.500
export const DEMO_MAX_INCOME_CENTS = 2_000_000; // R$ 20.000
export const DEMO_INCOME_STEP_CENTS = 10_000; // R$ 100
export const DEMO_DEFAULT_INCOME_CENTS = 550_000; // R$ 5.500

export const DEMO_INCOME_PRESETS_CENTS = [300_000, 550_000, 1_000_000] as const;

export type ControllableExpenseKey = "delivery" | "subscriptions" | "shopping";

export type DemoCuts = Record<ControllableExpenseKey, number>;

export const DEFAULT_DEMO_CUTS: DemoCuts = {
  delivery: 0,
  subscriptions: 0,
  shopping: 0,
};

export type ControllableExpenseResult = {
  key: ControllableExpenseKey;
  baseCents: number;
  cutPct: number;
  afterCutCents: number;
  savedCents: number;
};

export type LandingDemoSimulation = {
  incomeCents: number;
  essentialsCents: number;
  controllable: ControllableExpenseResult[];
  controllableBaseTotalCents: number;
  controllableAfterTotalCents: number;
  totalSavedByCutsCents: number;
  totalExpensesCents: number;
  monthlySurplusCents: number;
  savingsRatePct: number;
  dailyBudgetCents: number;
  dailyCurrentSpendCents: number;
  split503020: Recommendation;
  emergencyMonthsTarget: number;
  emergencyTargetCents: number;
  monthsToEmergency: number | null;
  health: HealthResult;
};

const CONTROLLABLE_SHARES: Record<ControllableExpenseKey, number> = {
  delivery: 0.15,
  subscriptions: 0.05,
  shopping: 0.15,
};

const EMERGENCY_MONTHS = 6;
const DAYS_IN_MONTH = 30;

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

export function simulateLandingDemo(
  rawIncomeCents: number,
  rawCuts: Partial<DemoCuts> = {},
): LandingDemoSimulation {
  const incomeCents = clamp(
    Math.round(rawIncomeCents),
    DEMO_MIN_INCOME_CENTS,
    DEMO_MAX_INCOME_CENTS,
  );

  const split503020 = fiftyThirtyTwenty(incomeCents);
  const essentialsCents = split503020.necessitiesCents;

  const keys: ControllableExpenseKey[] = ["delivery", "subscriptions", "shopping"];
  const controllable: ControllableExpenseResult[] = keys.map((key) => {
    const baseCents = Math.round(incomeCents * CONTROLLABLE_SHARES[key]);
    const cutPct = clamp(Math.round(rawCuts[key] ?? 0), 0, 80);
    const savedCents = Math.round((baseCents * cutPct) / 100);
    const afterCutCents = Math.max(0, baseCents - savedCents);
    return { key, baseCents, cutPct, afterCutCents, savedCents };
  });

  const controllableBaseTotalCents = controllable.reduce((sum, item) => sum + item.baseCents, 0);
  const controllableAfterTotalCents = controllable.reduce((sum, item) => sum + item.afterCutCents, 0);
  const totalSavedByCutsCents = controllableBaseTotalCents - controllableAfterTotalCents;

  const totalExpensesCents = essentialsCents + controllableAfterTotalCents;
  const monthlySurplusCents = incomeCents - totalExpensesCents;

  const savingsRatePct = savingsRate({
    incomeCents,
    expenseCents: totalExpensesCents,
    fixedCents: essentialsCents,
    variableCents: controllableAfterTotalCents,
  });

  // Orçamento diário livre dentro dos 30% recomendados para estilo de vida.
  const dailyBudgetCents = Math.max(0, Math.round(split503020.wantsCents / DAYS_IN_MONTH));
  const dailyCurrentSpendCents = Math.max(
    0,
    Math.round(controllableAfterTotalCents / DAYS_IN_MONTH),
  );

  const emergencyTarget = emergencyTargetCents(totalExpensesCents, EMERGENCY_MONTHS);
  const monthsToEmergency = monthsToTarget(0, monthlySurplusCents, 0, emergencyTarget, 120);

  const fixedShareOfIncomePct =
    incomeCents > 0 ? Math.round((essentialsCents / incomeCents) * 1000) / 10 : 50;

  const health = financialHealth({
    savingsRatePct,
    runwayMonths: 0,
    emergencyMonthsTarget: EMERGENCY_MONTHS,
    fixedShareOfIncomePct,
  });

  return {
    incomeCents,
    essentialsCents,
    controllable,
    controllableBaseTotalCents,
    controllableAfterTotalCents,
    totalSavedByCutsCents,
    totalExpensesCents,
    monthlySurplusCents,
    savingsRatePct,
    dailyBudgetCents,
    dailyCurrentSpendCents,
    split503020,
    emergencyMonthsTarget: EMERGENCY_MONTHS,
    emergencyTargetCents: emergencyTarget,
    monthsToEmergency,
    health,
  };
}
