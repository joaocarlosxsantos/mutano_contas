export type PerceivedValueInput = {
  /** Gastos do mês atual em centavos (>= 0). */
  currentMonthExpenseCents: number;
  /** Gastos do mês anterior em centavos, ou null quando não há histórico comparável. */
  previousMonthExpenseCents: number | null;
  /** Quantidade de categorias com orçamento dentro do limite (gasto <= limite). */
  budgetsWithinLimit: number;
  /** Quantidade total de categorias com orçamento definido no mês. */
  budgetsTotal: number;
  /** Quantidade de reajustes de assinatura detectados (opcional). */
  detectedPriceHikesCount?: number;
  /** Quantidade de assinaturas/recorrentes ativas monitoradas (opcional). */
  recurringCount?: number;
  /** Valor acumulado na reserva de emergência em centavos. */
  emergencySavedCents: number;
  /** Meta da reserva de emergência em centavos. */
  emergencyTargetCents: number;
};

export type PerceivedValueHighlightKind =
  | "expense-saved"
  | "expense-on-track"
  | "expense-above"
  | "budgets-on-track"
  | "price-hikes"
  | "recurring-monitored"
  | "emergency-reserve";

export type PerceivedValueHighlightTone = "positive" | "neutral" | "attention";

export type PerceivedValueHighlight = {
  id: PerceivedValueHighlightKind;
  kind: PerceivedValueHighlightKind;
  tone: PerceivedValueHighlightTone;
  /** Valor monetário em centavos quando aplicável (economia ou saldo da reserva). */
  amountCents?: number;
  /** Meta monetária em centavos quando aplicável (meta da reserva). */
  targetCents?: number;
  /** Percentual inteiro arredondado quando aplicável. */
  percent?: number;
  /** Contagem principal (orçamentos dentro do limite, recorrentes ou reajustes). */
  count?: number;
  /** Total de referência (total de orçamentos). */
  total?: number;
};

export type PerceivedValueSummary = {
  hasHighlights: boolean;
  /** Economia em centavos vs. mês anterior (> 0 quando gastou menos; 0 quando empatou; null se sem histórico ou acima). */
  savedVsPreviousCents: number | null;
  /** Variação percentual inteira vs. mês anterior (negativo = gastou menos, positivo = gastou mais, null = sem histórico). */
  expenseDeltaPct: number | null;
  /** Percentual atingido da reserva de emergência (0..100, null se meta <= 0). */
  emergencyProgressPct: number | null;
  /** Tom geral sempre construtivo. */
  tone: "positive" | "constructive";
  /** Lista de ganhos/indicadores objetivos ordenados com conquistas positivas primeiro. */
  highlights: PerceivedValueHighlight[];
};

function sanitizeNonNegativeInt(value: number | null | undefined): number {
  if (typeof value !== "number" || !Number.isFinite(value)) return 0;
  return Math.max(0, Math.round(value));
}

/**
 * Calcula indicadores objetivos de valor percebido no período atual usando apenas dados reais.
 * Nunca inventa números e mantém tom construtivo mesmo quando os gastos superam o mês anterior.
 */
export function computePerceivedValue(input: PerceivedValueInput): PerceivedValueSummary {
  const currentExpense = sanitizeNonNegativeInt(input.currentMonthExpenseCents);
  const prevExpense =
    typeof input.previousMonthExpenseCents === "number" &&
    Number.isFinite(input.previousMonthExpenseCents) &&
    input.previousMonthExpenseCents > 0
      ? Math.round(input.previousMonthExpenseCents)
      : null;

  const budgetsTotal = sanitizeNonNegativeInt(input.budgetsTotal);
  const budgetsWithinLimit = Math.min(budgetsTotal, sanitizeNonNegativeInt(input.budgetsWithinLimit));
  const detectedPriceHikesCount = sanitizeNonNegativeInt(input.detectedPriceHikesCount);
  const recurringCount = sanitizeNonNegativeInt(input.recurringCount);
  const emergencySaved = sanitizeNonNegativeInt(input.emergencySavedCents);
  const emergencyTarget = sanitizeNonNegativeInt(input.emergencyTargetCents);

  const highlights: PerceivedValueHighlight[] = [];

  let savedVsPreviousCents: number | null = null;
  let expenseDeltaPct: number | null = null;

  if (prevExpense !== null) {
    const diff = prevExpense - currentExpense;
    expenseDeltaPct = Math.round(((currentExpense - prevExpense) / prevExpense) * 100);

    if (diff > 0) {
      savedVsPreviousCents = diff;
      highlights.push({
        id: "expense-saved",
        kind: "expense-saved",
        tone: "positive",
        amountCents: diff,
        percent: Math.abs(expenseDeltaPct),
      });
    } else if (diff === 0) {
      savedVsPreviousCents = 0;
      highlights.push({
        id: "expense-on-track",
        kind: "expense-on-track",
        tone: "neutral",
        amountCents: 0,
        percent: 0,
      });
    } else {
      highlights.push({
        id: "expense-above",
        kind: "expense-above",
        tone: "neutral",
        amountCents: Math.abs(diff),
        percent: Math.abs(expenseDeltaPct),
      });
    }
  }

  if (budgetsTotal > 0) {
    highlights.push({
      id: "budgets-on-track",
      kind: "budgets-on-track",
      tone: budgetsWithinLimit > 0 ? "positive" : "neutral",
      count: budgetsWithinLimit,
      total: budgetsTotal,
    });
  }

  if (detectedPriceHikesCount > 0) {
    highlights.push({
      id: "price-hikes",
      kind: "price-hikes",
      tone: "attention",
      count: detectedPriceHikesCount,
    });
  } else if (recurringCount > 0) {
    highlights.push({
      id: "recurring-monitored",
      kind: "recurring-monitored",
      tone: "positive",
      count: recurringCount,
    });
  }

  const emergencyProgressPct =
    emergencyTarget > 0 ? Math.min(100, Math.round((emergencySaved / emergencyTarget) * 100)) : null;

  if (emergencySaved > 0) {
    highlights.push({
      id: "emergency-reserve",
      kind: "emergency-reserve",
      tone: "positive",
      amountCents: emergencySaved,
      targetCents: emergencyTarget > 0 ? emergencyTarget : undefined,
      percent: emergencyProgressPct ?? undefined,
    });
  }

  const toneOrder: Record<PerceivedValueHighlightTone, number> = {
    positive: 0,
    attention: 1,
    neutral: 2,
  };
  highlights.sort((a, b) => toneOrder[a.tone] - toneOrder[b.tone]);

  const hasPositive = highlights.some((h) => h.tone === "positive");

  return {
    hasHighlights: highlights.length > 0,
    savedVsPreviousCents,
    expenseDeltaPct,
    emergencyProgressPct,
    tone: hasPositive ? "positive" : "constructive",
    highlights,
  };
}
