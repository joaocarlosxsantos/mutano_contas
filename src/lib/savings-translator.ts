import { monthsToTarget } from "@/lib/finance";
import { simulatePayoff, type DebtInput } from "@/lib/debts";

export type TranslatableCategory = {
  categoryId: string;
  name: string;
  color: string;
  spentCents: number;
  suggestedLimitCents: number | null;
  nature: "FIXED" | "VARIABLE";
};

export type TranslatableGoal = {
  id: string;
  name: string;
  savedCents: number;
  targetCents: number;
  kind: string;
};

export type TranslatableDebt = {
  id: string;
  name: string;
  balanceCents: number;
  monthlyRateBps: number;
  minimumPaymentCents: number;
};

export type CutPreset = "10" | "20" | "median";

export type CutCalculationResult = {
  cutCents: number;
  usedSuggestedMedian: boolean;
};

export type GoalImpact = {
  goalId: string;
  goalName: string;
  kind: string;
  monthsBefore: number | null;
  monthsAfter: number | null;
  monthsSaved: number | null;
};

export type DebtImpact = {
  topDebtName: string;
  interestSavedCents: number;
  monthsBefore: number | null;
  monthsAfter: number | null;
  monthsSaved: number | null;
  enablesPayoff?: boolean;
  afterImpossible?: boolean;
};

export type SavingsImpactResult = {
  monthlyCutCents: number;
  annualSavedCents: number;
  goalImpact: GoalImpact | null;
  debtImpact: DebtImpact | null;
};

const MIN_CATEGORY_SPENT_CENTS = 5000;
const MAX_TRANSLATABLE_CATEGORIES = 6;

function sanitizeNonNegativeInt(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.max(0, Math.trunc(value));
}

/**
 * Filtra categorias variáveis relevantes (>= R$ 50, com fallback > 0),
 * ordenadas da maior despesa para a menor, limitadas às top 6.
 */
export function getTranslatableCategories(
  categories: TranslatableCategory[],
): TranslatableCategory[] {
  const variablePositive = categories
    .filter((c) => c.nature === "VARIABLE" && sanitizeNonNegativeInt(c.spentCents) > 0)
    .map((c) => ({ ...c, spentCents: sanitizeNonNegativeInt(c.spentCents) }));

  if (!variablePositive.length) return [];

  const aboveThreshold = variablePositive.filter((c) => c.spentCents >= MIN_CATEGORY_SPENT_CENTS);
  const pool = aboveThreshold.length > 0 ? aboveThreshold : variablePositive;

  return [...pool]
    .sort((a, b) => b.spentCents - a.spentCents)
    .slice(0, MAX_TRANSLATABLE_CATEGORIES);
}

/**
 * Calcula o corte mensal sugerido em centavos para a categoria e preset escolhidos.
 */
export function computeMonthlyCutCents(
  category: TranslatableCategory,
  preset: CutPreset,
): CutCalculationResult {
  const safeSpent = sanitizeNonNegativeInt(category.spentCents);
  if (safeSpent === 0) {
    return { cutCents: 0, usedSuggestedMedian: false };
  }

  if (preset === "10") {
    return { cutCents: Math.round(safeSpent * 0.1), usedSuggestedMedian: false };
  }

  if (preset === "20") {
    return { cutCents: Math.round(safeSpent * 0.2), usedSuggestedMedian: false };
  }

  const suggested =
    category.suggestedLimitCents !== null && Number.isFinite(category.suggestedLimitCents)
      ? Math.trunc(category.suggestedLimitCents)
      : null;

  if (suggested !== null && suggested > 0 && safeSpent > suggested) {
    return { cutCents: safeSpent - suggested, usedSuggestedMedian: true };
  }

  return { cutCents: Math.round(safeSpent * 0.15), usedSuggestedMedian: false };
}

function selectTargetGoal(goals: TranslatableGoal[]): TranslatableGoal | null {
  const openGoals = goals.filter((g) => {
    const saved = sanitizeNonNegativeInt(g.savedCents);
    const target = sanitizeNonNegativeInt(g.targetCents);
    return target > 0 && saved < target;
  });

  if (!openGoals.length) return null;

  return openGoals.find((g) => g.kind !== "EMERGENCY_FUND") ?? openGoals[0];
}

/**
 * Traduz um corte mensal em impacto anual, antecipação de meta e economia de juros em dívidas.
 */
export function translateSavingsImpact({
  monthlyCutCents,
  baselineMonthlyCapacityCents,
  goals,
  debts,
}: {
  monthlyCutCents: number;
  baselineMonthlyCapacityCents: number;
  goals: TranslatableGoal[];
  debts: TranslatableDebt[];
}): SavingsImpactResult {
  const safeCut = sanitizeNonNegativeInt(monthlyCutCents);
  const safeBaseline = sanitizeNonNegativeInt(baselineMonthlyCapacityCents);
  const annualSavedCents = safeCut * 12;

  const targetGoal = selectTargetGoal(goals);
  let goalImpact: GoalImpact | null = null;
  if (targetGoal) {
    const saved = sanitizeNonNegativeInt(targetGoal.savedCents);
    const target = sanitizeNonNegativeInt(targetGoal.targetCents);
    const monthsBefore = monthsToTarget(saved, safeBaseline, 0, target);
    const monthsAfter = monthsToTarget(saved, safeBaseline + safeCut, 0, target);
    const monthsSaved =
      monthsBefore !== null && monthsAfter !== null
        ? Math.max(0, monthsBefore - monthsAfter)
        : null;

    goalImpact = {
      goalId: targetGoal.id,
      goalName: targetGoal.name,
      kind: targetGoal.kind,
      monthsBefore,
      monthsAfter,
      monthsSaved,
    };
  }

  const activeDebts: DebtInput[] = debts
    .map((d) => ({
      id: d.id,
      name: d.name,
      balanceCents: sanitizeNonNegativeInt(d.balanceCents),
      monthlyRateBps: sanitizeNonNegativeInt(d.monthlyRateBps),
      minimumPaymentCents: sanitizeNonNegativeInt(d.minimumPaymentCents),
    }))
    .filter((d) => d.balanceCents > 0);

  let debtImpact: DebtImpact | null = null;
  if (activeDebts.length > 0) {
    const topDebt = [...activeDebts].sort((a, b) => b.monthlyRateBps - a.monthlyRateBps)[0];
    const before = simulatePayoff(activeDebts, 0, "avalanche");
    const after = simulatePayoff(activeDebts, safeCut, "avalanche");

    const bothPossible =
      !before.impossible &&
      !after.impossible &&
      before.months !== null &&
      after.months !== null;

    const enablesPayoff =
      Boolean(before.impossible) && !after.impossible && after.months !== null;

    const interestSavedCents = bothPossible
      ? Math.max(0, before.totalInterestCents - after.totalInterestCents)
      : 0;
    const monthsSaved = bothPossible
      ? Math.max(0, before.months! - after.months!)
      : null;

    debtImpact = {
      topDebtName: topDebt.name,
      interestSavedCents,
      monthsBefore: before.months,
      monthsAfter: after.months,
      monthsSaved,
      ...(enablesPayoff ? { enablesPayoff: true } : {}),
      ...(after.impossible ? { afterImpossible: true } : {}),
    };
  }

  return {
    monthlyCutCents: safeCut,
    annualSavedCents,
    goalImpact,
    debtImpact,
  };
}
