import { describe, expect, it } from "vitest";
import {
  computeMonthlyCutCents,
  getTranslatableCategories,
  translateSavingsImpact,
  type TranslatableCategory,
  type TranslatableDebt,
  type TranslatableGoal,
} from "@/lib/savings-translator";

function makeCategory(overrides: Partial<TranslatableCategory> = {}): TranslatableCategory {
  return {
    categoryId: "cat-1",
    name: "Delivery",
    color: "#ef4444",
    spentCents: 100000,
    suggestedLimitCents: null,
    nature: "VARIABLE",
    ...overrides,
  };
}

describe("getTranslatableCategories", () => {
  it("filtra natureza VARIABLE com gasto >= 5000, ordena DESC e limita a 6", () => {
    const categories: TranslatableCategory[] = [
      makeCategory({ categoryId: "fixed", name: "Aluguel", nature: "FIXED", spentCents: 300000 }),
      makeCategory({ categoryId: "small", name: "Café", nature: "VARIABLE", spentCents: 3000 }),
      makeCategory({ categoryId: "c1", name: "A", spentCents: 10000 }),
      makeCategory({ categoryId: "c2", name: "B", spentCents: 80000 }),
      makeCategory({ categoryId: "c3", name: "C", spentCents: 50000 }),
      makeCategory({ categoryId: "c4", name: "D", spentCents: 90000 }),
      makeCategory({ categoryId: "c5", name: "E", spentCents: 20000 }),
      makeCategory({ categoryId: "c6", name: "F", spentCents: 60000 }),
      makeCategory({ categoryId: "c7", name: "G", spentCents: 70000 }),
    ];

    const result = getTranslatableCategories(categories);
    expect(result).toHaveLength(6);
    expect(result.map((c) => c.categoryId)).toEqual(["c4", "c2", "c7", "c6", "c3", "c5"]);
  });

  it("usa fallback > 0 quando nenhuma categoria variável tem >= 5000", () => {
    const categories: TranslatableCategory[] = [
      makeCategory({ categoryId: "zero", spentCents: 0 }),
      makeCategory({ categoryId: "low1", spentCents: 1500 }),
      makeCategory({ categoryId: "low2", spentCents: 4200 }),
    ];

    const result = getTranslatableCategories(categories);
    expect(result.map((c) => c.categoryId)).toEqual(["low2", "low1"]);
  });
});

describe("computeMonthlyCutCents", () => {
  it("calcula presets -10% e -20%", () => {
    const cat = makeCategory({ spentCents: 80000 });
    expect(computeMonthlyCutCents(cat, "10")).toEqual({
      cutCents: 8000,
      usedSuggestedMedian: false,
    });
    expect(computeMonthlyCutCents(cat, "20")).toEqual({
      cutCents: 16000,
      usedSuggestedMedian: false,
    });
  });

  it("usa excesso sobre suggestedLimitCents no preset median quando aplicável", () => {
    const cat = makeCategory({ spentCents: 80000, suggestedLimitCents: 55000 });
    expect(computeMonthlyCutCents(cat, "median")).toEqual({
      cutCents: 25000,
      usedSuggestedMedian: true,
    });
  });

  it("faz fallback para 15% no preset median quando suggestedLimitCents é null ou maior que o gasto", () => {
    expect(computeMonthlyCutCents(makeCategory({ spentCents: 100000, suggestedLimitCents: null }), "median")).toEqual({
      cutCents: 15000,
      usedSuggestedMedian: false,
    });
    expect(computeMonthlyCutCents(makeCategory({ spentCents: 40000, suggestedLimitCents: 50000 }), "median")).toEqual({
      cutCents: 6000,
      usedSuggestedMedian: false,
    });
  });

  it("sanitiza valores zero, negativos ou NaN sem lançar erro", () => {
    expect(computeMonthlyCutCents(makeCategory({ spentCents: -5000 }), "10")).toEqual({
      cutCents: 0,
      usedSuggestedMedian: false,
    });
    expect(computeMonthlyCutCents(makeCategory({ spentCents: Number.NaN }), "median")).toEqual({
      cutCents: 0,
      usedSuggestedMedian: false,
    });
  });
});

describe("translateSavingsImpact", () => {
  const goals: TranslatableGoal[] = [
    { id: "g-done", name: "Concluída", savedCents: 100000, targetCents: 100000, kind: "TRAVEL" },
    { id: "g-emg", name: "Reserva", savedCents: 100000, targetCents: 600000, kind: "EMERGENCY_FUND" },
    { id: "g-trip", name: "Viagem", savedCents: 100000, targetCents: 500000, kind: "TRAVEL" },
  ];

  const debts: TranslatableDebt[] = [
    { id: "d-low", name: "Financiamento", balanceCents: 500000, monthlyRateBps: 150, minimumPaymentCents: 20000 },
    { id: "d-high", name: "Rotativo", balanceCents: 200000, monthlyRateBps: 1200, minimumPaymentCents: 30000 },
  ];

  it("prioriza meta não-emergência, calcula meses economizados e economia em dívidas", () => {
    const impact = translateSavingsImpact({
      monthlyCutCents: 20000,
      baselineMonthlyCapacityCents: 20000,
      goals,
      debts,
    });

    expect(impact.monthlyCutCents).toBe(20000);
    expect(impact.annualSavedCents).toBe(240000);
    expect(impact.goalImpact).toEqual({
      goalId: "g-trip",
      goalName: "Viagem",
      kind: "TRAVEL",
      monthsBefore: 20,
      monthsAfter: 10,
      monthsSaved: 10,
    });
    expect(impact.debtImpact).not.toBeNull();
    expect(impact.debtImpact?.topDebtName).toBe("Rotativo");
    expect(impact.debtImpact?.interestSavedCents).toBeGreaterThan(0);
    expect(impact.debtImpact?.monthsSaved).toBeGreaterThan(0);
  });

  it("seleciona EMERGENCY_FUND quando é a única meta aberta", () => {
    const impact = translateSavingsImpact({
      monthlyCutCents: 50000,
      baselineMonthlyCapacityCents: 0,
      goals: [goals[0], goals[1]],
      debts: [],
    });

    expect(impact.goalImpact).toEqual({
      goalId: "g-emg",
      goalName: "Reserva",
      kind: "EMERGENCY_FUND",
      monthsBefore: null,
      monthsAfter: 10,
      monthsSaved: null,
    });
    expect(impact.debtImpact).toBeNull();
  });

  it("lida com ausência de metas e dívidas, e entradas NaN/negativas", () => {
    const impact = translateSavingsImpact({
      monthlyCutCents: Number.NaN,
      baselineMonthlyCapacityCents: -1000,
      goals: [],
      debts: [],
    });

    expect(impact).toEqual({
      monthlyCutCents: 0,
      annualSavedCents: 0,
      goalImpact: null,
      debtImpact: null,
    });
  });

  it("não inventa economia de juros quando before ou after é impossible, e sinaliza enablesPayoff", () => {
    const impossibleDebt: TranslatableDebt[] = [
      {
        id: "d-imp",
        name: "Cheque Especial",
        balanceCents: 1000000, // R$ 10.000
        monthlyRateBps: 1000, // 10% a.m. = R$ 1.000 de juros/mês
        minimumPaymentCents: 50000, // R$ 500 mínimo (< juros)
      },
    ];

    const stillImpossible = translateSavingsImpact({
      monthlyCutCents: 10000, // R$ 600 total < R$ 1.000 juros
      baselineMonthlyCapacityCents: 0,
      goals: [],
      debts: impossibleDebt,
    });

    expect(stillImpossible.debtImpact).toEqual({
      topDebtName: "Cheque Especial",
      interestSavedCents: 0,
      monthsBefore: null,
      monthsAfter: null,
      monthsSaved: null,
      afterImpossible: true,
    });

    const enablesPayoff = translateSavingsImpact({
      monthlyCutCents: 80000, // R$ 1.300 total > R$ 1.000 juros
      baselineMonthlyCapacityCents: 0,
      goals: [],
      debts: impossibleDebt,
    });

    expect(enablesPayoff.debtImpact?.interestSavedCents).toBe(0);
    expect(enablesPayoff.debtImpact?.monthsSaved).toBeNull();
    expect(enablesPayoff.debtImpact?.enablesPayoff).toBe(true);
    expect(enablesPayoff.debtImpact?.monthsAfter).toBeGreaterThan(0);
  });
});
