export type BudgetPacingInput = {
  year: number;
  month: number;
  monthProgress: number;
  limitCents: number | null;
  spentCents: number;
  nature?: "FIXED" | "VARIABLE";
};

export type BudgetPacingResult = {
  isCurrentMonth: boolean;
  expectedPct: number;
  dayOfMonth: number;
  daysInMonth: number;
  daysRemaining: number;
  dailyCapCents: number;
  isAheadOfPace: boolean;
};

export type BudgetPacingAlertInput = {
  dayOfMonth: number;
  daysInMonth: number;
  spentCents: number;
  limitCents: number;
  nature?: "FIXED" | "VARIABLE";
};

/** Retorna o número de dias do mês de referência (month 1..12). */
export function daysInMonthForRef(year: number, month: number): number {
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

/**
 * Calcula métricas de ritmo de consumo do orçamento no mês:
 * avanço esperado do mês, teto diário restante e flag de ritmo acelerado.
 */
export function computeBudgetPacing({
  year,
  month,
  monthProgress,
  limitCents,
  spentCents,
  nature,
}: BudgetPacingInput): BudgetPacingResult {
  const isCurrentMonth = monthProgress > 0 && monthProgress < 1;
  const daysInMonth = daysInMonthForRef(year, month);
  const expectedPct = Math.max(0, Math.min(100, Math.round(monthProgress * 100)));
  const dayOfMonth = Math.max(1, Math.min(daysInMonth, Math.round(monthProgress * daysInMonth)));
  const daysRemaining = Math.max(1, daysInMonth - dayOfMonth + 1);
  const usedPct = limitCents && limitCents > 0 ? Math.round((spentCents / limitCents) * 1000) / 10 : 0;

  const dailyCapCents =
    isCurrentMonth && limitCents !== null && limitCents > spentCents
      ? Math.floor((limitCents - spentCents) / daysRemaining)
      : 0;

  const isAheadOfPace =
    isCurrentMonth &&
    nature === "VARIABLE" &&
    dayOfMonth >= 5 &&
    dayOfMonth <= daysInMonth - 5 &&
    usedPct >= 40 &&
    usedPct < 100 &&
    usedPct - expectedPct >= 25;

  return {
    isCurrentMonth,
    expectedPct,
    dayOfMonth,
    daysInMonth,
    daysRemaining,
    dailyCapCents,
    isAheadOfPace,
  };
}

/**
 * Determina se uma categoria elegível deve disparar alerta proativo BUDGET_PACING
 * antes de atingir o patamar de 80% do limite.
 */
export function isBudgetPacingAlertEligible({
  dayOfMonth,
  daysInMonth,
  spentCents,
  limitCents,
  nature,
}: BudgetPacingAlertInput): boolean {
  if (nature !== "VARIABLE") return false;
  if (limitCents <= 0) return false;
  if (dayOfMonth < 5 || dayOfMonth > daysInMonth - 5) return false;
  if (spentCents >= Math.round(limitCents * 0.8)) return false;

  const monthPct = (dayOfMonth / daysInMonth) * 100;
  const spentPct = (spentCents / limitCents) * 100;

  return spentPct >= 40 && spentPct - monthPct >= 25;
}
