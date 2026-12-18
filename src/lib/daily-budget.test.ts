import { describe, expect, it } from "vitest";
import { calculateDailyBudget, formatDailyBudgetSummary } from "./daily-budget";

describe("calculateDailyBudget", () => {
  it("calcula quanto pode gastar por dia para fechar o mês no azul", () => {
    // Receita de R$ 3.000 (300.000 centavos).
    // Gasto acumulado no mês: R$ 1.500 (150.000 centavos).
    // Dia 16 de um mês de 30 dias -> restam 15 dias (dias 16 a 30, ou seja, 30 - 16 + 1 = 15).
    // Sobram R$ 1.500 para 15 dias -> R$ 100/dia (10.000 centavos).
    const result = calculateDailyBudget({
      incomeCents: 300000,
      expenseSoFarCents: 150000,
      spentTodayCents: 2000, // já gastou R$ 20 hoje
      dayOfMonth: 16,
      daysInMonth: 30,
    });

    expect(result.daysRemainingWithToday).toBe(15);
    expect(result.availableForRestOfMonthCents).toBe(150000);
    expect(result.dailyAllowanceCents).toBe(10000); // R$ 100,00
    expect(result.remainingTodayCents).toBe(8000); // R$ 80,00 restantes hoje
    expect(result.status).toBe("ok");
  });

  it("retorna 0 e status exceeded se os gastos já ultrapassaram a renda", () => {
    const result = calculateDailyBudget({
      incomeCents: 200000,
      expenseSoFarCents: 250000,
      dayOfMonth: 20,
      daysInMonth: 30,
    });

    expect(result.availableForRestOfMonthCents).toBe(-50000);
    expect(result.dailyAllowanceCents).toBe(0);
    expect(result.remainingTodayCents).toBe(0);
    expect(result.status).toBe("exceeded");
  });

  it("formata mensagem amigável para o bot do Telegram", () => {
    const budget = calculateDailyBudget({
      incomeCents: 300000,
      expenseSoFarCents: 150000,
      spentTodayCents: 0,
      dayOfMonth: 16,
      daysInMonth: 30,
    });

    const text = formatDailyBudgetSummary(budget);
    expect(text).toContain("Hoje você pode gastar até");
    expect(text).toContain("R$");
    expect(text).toContain("15 dias restantes");
    expect(text).not.toContain("reservando");
  });

  it("desconta compromissos pendentes da margem diária e muda status para tight ou exceeded", () => {
    const tight = calculateDailyBudget({
      incomeCents: 300000,
      expenseSoFarCents: 150000,
      pendingCommitmentsCents: 135000,
      dayOfMonth: 16,
      daysInMonth: 30,
    });
    expect(tight.pendingCommitmentsCents).toBe(135000);
    expect(tight.availableForRestOfMonthCents).toBe(15000);
    expect(tight.dailyAllowanceCents).toBe(1000);
    expect(tight.status).toBe("tight");

    const exceeded = calculateDailyBudget({
      incomeCents: 300000,
      expenseSoFarCents: 150000,
      pendingCommitmentsCents: 160000,
      dayOfMonth: 16,
      daysInMonth: 30,
    });
    expect(exceeded.pendingCommitmentsCents).toBe(160000);
    expect(exceeded.availableForRestOfMonthCents).toBe(-10000);
    expect(exceeded.dailyAllowanceCents).toBe(0);
    expect(exceeded.remainingTodayCents).toBe(0);
    expect(exceeded.status).toBe("exceeded");
    expect(formatDailyBudgetSummary(exceeded)).not.toContain("reservando");
  });

  it("clampa valores negativos ou não finitos de pendingCommitmentsCents em 0", () => {
    const neg = calculateDailyBudget({
      incomeCents: 300000,
      expenseSoFarCents: 150000,
      pendingCommitmentsCents: -5000,
      dayOfMonth: 16,
      daysInMonth: 30,
    });
    expect(neg.pendingCommitmentsCents).toBe(0);
    expect(neg.availableForRestOfMonthCents).toBe(150000);

    const nan = calculateDailyBudget({
      incomeCents: 300000,
      expenseSoFarCents: 150000,
      pendingCommitmentsCents: Number.NaN,
      dayOfMonth: 16,
      daysInMonth: 30,
    });
    expect(nan.pendingCommitmentsCents).toBe(0);
    expect(nan.availableForRestOfMonthCents).toBe(150000);
  });

  it("inclui nota de reserva no resumo do Telegram quando há compromissos pendentes", () => {
    const budget = calculateDailyBudget({
      incomeCents: 300000,
      expenseSoFarCents: 100000,
      pendingCommitmentsCents: 50000,
      dayOfMonth: 16,
      daysInMonth: 30,
    });

    const text = formatDailyBudgetSummary(budget);
    expect(text).toContain("Já reservando");
    expect(text).toContain("500,00");
    expect(text).toContain("para contas pendentes");
  });
});
