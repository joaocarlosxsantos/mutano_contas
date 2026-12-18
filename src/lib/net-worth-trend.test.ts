import { describe, expect, it } from "vitest";
import {
  buildNetWorthTrend,
  lastMonthKeys,
  sliceNetWorthWindow,
  summarizeNetWorthWindow,
  type NetWorthTrendInput,
} from "./net-worth-trend";

const keys = ["2026-01", "2026-02", "2026-03", "2026-04"];

function input(overrides: Partial<NetWorthTrendInput> = {}): NetWorthTrendInput {
  return {
    monthKeys: keys,
    current: { accountsCents: 100_000, externalGoalsCents: 20_000, debtCents: 30_000 },
    flows: {},
    ...overrides,
  };
}

describe("buildNetWorthTrend", () => {
  it("o último ponto é exatamente o patrimônio atual", () => {
    const points = buildNetWorthTrend(
      input({
        flows: {
          "2026-04": { accountsFlowCents: 5_000, externalGoalsDeltaCents: 1_000, debtPaymentCents: 2_000 },
        },
      }),
    );
    const last = points[points.length - 1];
    expect(last.netWorthCents).toBe(100_000 + 20_000 - 30_000);
    expect(last.monthKey).toBe("2026-04");
  });

  it("desfaz o fluxo do mês corrente (mês parcial) para chegar ao fim do mês anterior", () => {
    const points = buildNetWorthTrend(
      input({
        flows: {
          // abril: entrou 5.000 nas contas (já está no atual)
          "2026-04": { accountsFlowCents: 5_000, externalGoalsDeltaCents: 0, debtPaymentCents: 0 },
        },
      }),
    );
    // fim de março = atual - fluxo de abril
    expect(points[2].accountsCents).toBe(95_000);
    expect(points[2].netWorthCents).toBe(95_000 + 20_000 - 30_000);
  });

  it("reverte metas externas e dívidas com o sinal correto", () => {
    const points = buildNetWorthTrend(
      input({
        flows: {
          "2026-04": { accountsFlowCents: 0, externalGoalsDeltaCents: 4_000, debtPaymentCents: 0 },
          "2026-03": { accountsFlowCents: 0, externalGoalsDeltaCents: 0, debtPaymentCents: 10_000 },
        },
      }),
    );
    // março: metas = 20.000 - 4.000 = 16.000; dívida = 30.000 (abril sem pagamento)
    expect(points[2].externalGoalsCents).toBe(16_000);
    expect(points[2].debtCents).toBe(30_000);
    // fevereiro: metas iguais a março (março sem delta), dívida = 30.000 + 10.000
    expect(points[1].debtCents).toBe(40_000);
    expect(points[1].netWorthCents).toBe(100_000 + 16_000 - 40_000);
  });

  it("dívida nunca fica negativa, mesmo com dados inconsistentes", () => {
    const points = buildNetWorthTrend(
      input({
        current: { accountsCents: 0, externalGoalsCents: 0, debtCents: 0 },
        flows: { "2026-04": { accountsFlowCents: 0, externalGoalsDeltaCents: 0, debtPaymentCents: -5_000 } },
      }),
    );
    expect(points.every((p) => p.debtCents >= 0)).toBe(true);
  });

  it("meses sem fluxo mantêm o patrimônio constante", () => {
    const points = buildNetWorthTrend(input());
    expect(new Set(points.map((p) => p.netWorthCents)).size).toBe(1);
  });

  it("lista vazia devolve lista vazia", () => {
    expect(buildNetWorthTrend(input({ monthKeys: [] }))).toEqual([]);
  });
});

describe("sliceNetWorthWindow e summarizeNetWorthWindow", () => {
  it("pega os últimos N meses", () => {
    const points = buildNetWorthTrend(input({ monthKeys: lastMonthKeys(4, { year: 2026, month: 4 }) }));
    expect(sliceNetWorthWindow(points, 2).map((p) => p.monthKey)).toEqual(["2026-03", "2026-04"]);
    expect(sliceNetWorthWindow(points, 12)).toHaveLength(4);
  });

  it("deltaPct é null quando o início é zero", () => {
    const points = buildNetWorthTrend(
      input({ current: { accountsCents: 0, externalGoalsCents: 0, debtCents: 0 }, flows: { "2026-04": { accountsFlowCents: 1_000, externalGoalsDeltaCents: 0, debtPaymentCents: 0 } } }),
    );
    const summary = summarizeNetWorthWindow(points);
    expect(summary?.startNetWorthCents).toBe(-1_000);
    expect(summary?.deltaPct).not.toBeNull();

    const zeroStart = summarizeNetWorthWindow([
      { monthKey: "2026-03", netWorthCents: 0, accountsCents: 0, externalGoalsCents: 0, debtCents: 0 },
      { monthKey: "2026-04", netWorthCents: 500, accountsCents: 500, externalGoalsCents: 0, debtCents: 0 },
    ]);
    expect(zeroStart).toEqual({ startNetWorthCents: 0, endNetWorthCents: 500, deltaCents: 500, deltaPct: null });
  });

  it("calcula variação percentual relativa ao início", () => {
    const summary = summarizeNetWorthWindow([
      { monthKey: "2026-03", netWorthCents: 100_000, accountsCents: 100_000, externalGoalsCents: 0, debtCents: 0 },
      { monthKey: "2026-04", netWorthCents: 125_000, accountsCents: 125_000, externalGoalsCents: 0, debtCents: 0 },
    ]);
    expect(summary).toEqual({ startNetWorthCents: 100_000, endNetWorthCents: 125_000, deltaCents: 25_000, deltaPct: 25 });
  });

  it("sem pontos não há resumo", () => {
    expect(summarizeNetWorthWindow([])).toBeNull();
  });
});

describe("lastMonthKeys", () => {
  it("atravessa a virada de ano", () => {
    expect(lastMonthKeys(3, { year: 2026, month: 2 })).toEqual(["2025-12", "2026-01", "2026-02"]);
  });
});
