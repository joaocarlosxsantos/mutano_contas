import { describe, expect, it } from "vitest";
import {
  buildMerchantInsights,
  emptyMerchantInsights,
  MAX_MERCHANT_SAMPLES,
  MAX_TOP_MERCHANTS,
  SMALL_EXPENSE_THRESHOLD_CENTS,
} from "./merchant-insights";

describe("buildMerchantInsights", () => {
  it("retorna estrutura vazia em emptyMerchantInsights", () => {
    expect(emptyMerchantInsights()).toEqual({
      smallExpensesTotalCents: 0,
      smallExpensesCount: 0,
      smallExpensesVariableSharePct: null,
      previousSmallExpensesTotalCents: 0,
      smallExpensesDeltaPct: null,
      topMerchants: [],
    });
  });

  it("soma pequenos gastos <= R$ 50, calcula % do gasto variável e delta vs mês anterior", () => {
    const result = buildMerchantInsights({
      current: [
        { id: "1", date: new Date("2026-03-01T12:00:00Z"), description: "Padaria", amountCents: 1500 },
        { id: "2", date: new Date("2026-03-02T12:00:00Z"), description: "Café exato", amountCents: SMALL_EXPENSE_THRESHOLD_CENTS },
        { id: "3", date: new Date("2026-03-03T12:00:00Z"), description: "Mercado grande", amountCents: 5001 },
        { id: "4", date: new Date("2026-03-04T12:00:00Z"), description: "Estorno", amountCents: 0 },
      ],
      previous: [
        { id: "p1", date: new Date("2026-02-01T12:00:00Z"), description: "Padaria", amountCents: 5000 },
        { id: "p2", date: new Date("2026-02-02T12:00:00Z"), description: "Acima", amountCents: 9000 },
      ],
      totalVariableExpenseCents: 20000,
    });

    expect(result.smallExpensesTotalCents).toBe(6500);
    expect(result.smallExpensesCount).toBe(2);
    expect(result.previousSmallExpensesTotalCents).toBe(5000);
    expect(result.smallExpensesDeltaPct).toBe(30);
    expect(result.smallExpensesVariableSharePct).toBe(32.5);
  });

  it("exclui lançamentos com recurringRuleId de topMerchants mas mantém em pequenos gastos", () => {
    const result = buildMerchantInsights({
      current: [
        { id: "1", date: new Date("2026-03-01T12:00:00Z"), description: "Spotify", amountCents: 2190, recurringRuleId: "rule-1" },
        { id: "2", date: new Date("2026-03-15T12:00:00Z"), description: "Spotify", amountCents: 2190, recurringRuleId: "rule-1" },
        { id: "3", date: new Date("2026-03-05T12:00:00Z"), description: "IFD*Padaria Central", amountCents: 2500 },
        { id: "4", date: new Date("2026-03-10T12:00:00Z"), description: "IFOOD *Padaria Central 1/1", amountCents: 3500 },
      ],
      previous: [],
      totalVariableExpenseCents: 10380,
    });

    expect(result.smallExpensesCount).toBe(4);
    expect(result.topMerchants).toHaveLength(1);
    expect(result.topMerchants[0].key).toBe("PADARIA CENTRAL");
    expect(result.topMerchants[0].count).toBe(2);
    expect(result.topMerchants[0].totalCents).toBe(6000);
    expect(result.topMerchants[0].avgTicketCents).toBe(3000);
  });

  it("exige >= 2 visitas, limita amostras a 5 ordenadas por data desc e ordena top 8 por total", () => {
    const current = [];
    for (let m = 1; m <= 10; m++) {
      const visits = m === 1 ? 7 : 2;
      for (let v = 1; v <= visits; v++) {
        current.push({
          id: `m${m}-v${v}`,
          date: new Date(`2026-03-${String(v).padStart(2, "0")}T12:00:00Z`),
          description: `Comercio ${String.fromCharCode(64 + m)}`,
          amountCents: m * 1000,
        });
      }
    }
    current.push({
      id: "single-visit",
      date: new Date("2026-03-20T12:00:00Z"),
      description: "Visita Unica",
      amountCents: 99900,
    });

    const result = buildMerchantInsights({
      current,
      previous: [],
      totalVariableExpenseCents: 200000,
    });

    expect(result.topMerchants).toHaveLength(MAX_TOP_MERCHANTS);
    expect(result.topMerchants.some((m) => m.displayName.includes("Visita Unica"))).toBe(false);
    expect(result.topMerchants[0].totalCents).toBe(20000);
    const m1 = result.topMerchants.find((m) => m.count === 7);
    expect(m1).toBeDefined();
    expect(m1!.sampleTransactions).toHaveLength(MAX_MERCHANT_SAMPLES);
    expect(m1!.sampleTransactions[0].date).toBe("2026-03-07");
    expect(m1!.sampleTransactions[4].date).toBe("2026-03-03");
  });
});
