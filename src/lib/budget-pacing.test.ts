import { describe, expect, it } from "vitest";
import {
  computeBudgetPacing,
  daysInMonthForRef,
  isBudgetPacingAlertEligible,
} from "./budget-pacing";

describe("daysInMonthForRef", () => {
  it("retorna a quantidade exata de dias considerando anos bissextos", () => {
    expect(daysInMonthForRef(2026, 2)).toBe(28);
    expect(daysInMonthForRef(2024, 2)).toBe(29);
    expect(daysInMonthForRef(2026, 4)).toBe(30);
    expect(daysInMonthForRef(2026, 1)).toBe(31);
  });
});

describe("computeBudgetPacing", () => {
  it("calcula teto diário restante e ritmo acelerado no mês corrente", () => {
    // Novembro tem 30 dias. monthProgress = 10/30 -> dayOfMonth = 10, daysRemaining = 21.
    const result = computeBudgetPacing({
      year: 2026,
      month: 11,
      monthProgress: 10 / 30,
      limitCents: 100000,
      spentCents: 60000,
      nature: "VARIABLE",
    });

    expect(result.isCurrentMonth).toBe(true);
    expect(result.daysInMonth).toBe(30);
    expect(result.dayOfMonth).toBe(10);
    expect(result.daysRemaining).toBe(21);
    expect(result.expectedPct).toBe(33);
    expect(result.dailyCapCents).toBe(Math.floor(40000 / 21));
    expect(result.isAheadOfPace).toBe(true);
  });

  it("não marca isAheadOfPace em categorias FIXED ou indefinidas", () => {
    const fixed = computeBudgetPacing({
      year: 2026,
      month: 11,
      monthProgress: 10 / 30,
      limitCents: 100000,
      spentCents: 60000,
      nature: "FIXED",
    });
    expect(fixed.isAheadOfPace).toBe(false);

    const undef = computeBudgetPacing({
      year: 2026,
      month: 11,
      monthProgress: 10 / 30,
      limitCents: 100000,
      spentCents: 60000,
    });
    expect(undef.isAheadOfPace).toBe(false);
  });

  it("zera dailyCapCents e isAheadOfPace em mês passado (monthProgress = 1) ou futuro (monthProgress = 0)", () => {
    const past = computeBudgetPacing({
      year: 2026,
      month: 10,
      monthProgress: 1,
      limitCents: 100000,
      spentCents: 60000,
      nature: "VARIABLE",
    });
    expect(past.isCurrentMonth).toBe(false);
    expect(past.dailyCapCents).toBe(0);
    expect(past.isAheadOfPace).toBe(false);
    expect(past.expectedPct).toBe(100);

    const future = computeBudgetPacing({
      year: 2026,
      month: 12,
      monthProgress: 0,
      limitCents: 100000,
      spentCents: 0,
      nature: "VARIABLE",
    });
    expect(future.isCurrentMonth).toBe(false);
    expect(future.dailyCapCents).toBe(0);
    expect(future.isAheadOfPace).toBe(false);
    expect(future.expectedPct).toBe(0);
  });

  it("zera dailyCapCents quando limite é null ou já foi atingido", () => {
    const noLimit = computeBudgetPacing({
      year: 2026,
      month: 11,
      monthProgress: 0.5,
      limitCents: null,
      spentCents: 20000,
      nature: "VARIABLE",
    });
    expect(noLimit.dailyCapCents).toBe(0);
    expect(noLimit.isAheadOfPace).toBe(false);

    const exceeded = computeBudgetPacing({
      year: 2026,
      month: 11,
      monthProgress: 0.5,
      limitCents: 50000,
      spentCents: 50000,
      nature: "VARIABLE",
    });
    expect(exceeded.dailyCapCents).toBe(0);
    expect(exceeded.isAheadOfPace).toBe(false);
  });

  it("respeita janela de dias (dia 4 vs 5 e daysInMonth-5 vs daysInMonth-4) e piso de 40%", () => {
    // Dia 4 de 30 -> fora
    expect(
      computeBudgetPacing({
        year: 2026,
        month: 11,
        monthProgress: 4 / 30,
        limitCents: 100000,
        spentCents: 50000,
        nature: "VARIABLE",
      }).isAheadOfPace,
    ).toBe(false);

    // Dia 5 de 30 (expectedPct = 17%), gasto 42% (diff = 25) -> dentro
    expect(
      computeBudgetPacing({
        year: 2026,
        month: 11,
        monthProgress: 5 / 30,
        limitCents: 100000,
        spentCents: 42000,
        nature: "VARIABLE",
      }).isAheadOfPace,
    ).toBe(true);

    // Dia 25 de 30 (expectedPct = 83%) -> mesmo com 99% a diferença é 16 < 25
    expect(
      computeBudgetPacing({
        year: 2026,
        month: 11,
        monthProgress: 25 / 30,
        limitCents: 100000,
        spentCents: 99000,
        nature: "VARIABLE",
      }).isAheadOfPace,
    ).toBe(false);

    // < 40% mesmo com +25pp no dia 5 (17% esperado, 39% gasto -> < 40%)
    expect(
      computeBudgetPacing({
        year: 2026,
        month: 11,
        monthProgress: 5 / 30,
        limitCents: 100000,
        spentCents: 39000,
        nature: "VARIABLE",
      }).isAheadOfPace,
    ).toBe(false);
  });
});

describe("isBudgetPacingAlertEligible", () => {
  it("dispara apenas para VARIABLE entre dia 5 e daysInMonth-5, abaixo de 80%, >=40% e >=+25pp", () => {
    expect(
      isBudgetPacingAlertEligible({
        dayOfMonth: 10,
        daysInMonth: 30,
        spentCents: 60000,
        limitCents: 100000,
        nature: "VARIABLE",
      }),
    ).toBe(true);

    // Dia 4 vs dia 5
    expect(
      isBudgetPacingAlertEligible({
        dayOfMonth: 4,
        daysInMonth: 30,
        spentCents: 50000,
        limitCents: 100000,
        nature: "VARIABLE",
      }),
    ).toBe(false);
    expect(
      isBudgetPacingAlertEligible({
        dayOfMonth: 5,
        daysInMonth: 30,
        spentCents: 50000,
        limitCents: 100000,
        nature: "VARIABLE",
      }),
    ).toBe(true);

    // Dia daysInMonth - 5 vs daysInMonth - 4 (30 - 5 = 25, 30 - 4 = 26)
    // No dia 25 de 30 (83.3%) não é possível ter >=25pp abaixo de 80%, mas testamos a guarda explícita com daysInMonth=100 hipotético ou dia 26:
    expect(
      isBudgetPacingAlertEligible({
        dayOfMonth: 26,
        daysInMonth: 30,
        spentCents: 79000,
        limitCents: 100000,
        nature: "VARIABLE",
      }),
    ).toBe(false);

    // >= 80% não duplica BUDGET_WARNING_80
    expect(
      isBudgetPacingAlertEligible({
        dayOfMonth: 10,
        daysInMonth: 30,
        spentCents: 80000,
        limitCents: 100000,
        nature: "VARIABLE",
      }),
    ).toBe(false);

    // < 40% não dispara
    expect(
      isBudgetPacingAlertEligible({
        dayOfMonth: 5,
        daysInMonth: 30,
        spentCents: 39000,
        limitCents: 100000,
        nature: "VARIABLE",
      }),
    ).toBe(false);

    // FIXED e undefined nunca disparam
    expect(
      isBudgetPacingAlertEligible({
        dayOfMonth: 10,
        daysInMonth: 30,
        spentCents: 60000,
        limitCents: 100000,
        nature: "FIXED",
      }),
    ).toBe(false);
    expect(
      isBudgetPacingAlertEligible({
        dayOfMonth: 10,
        daysInMonth: 30,
        spentCents: 60000,
        limitCents: 100000,
      }),
    ).toBe(false);
  });
});
