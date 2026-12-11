import { describe, expect, it } from "vitest";
import { buildSummaryGainHighlight, dailyFinancialEvent, financialInsightEvents } from "./financial-content";
import { DEFAULT_NOTIFICATION_PREFERENCES as prefs, pushPayload } from "./policy";
import { spendingForecast } from "@/lib/spending-forecast";
import type { InsightData } from "@/server/telegram/insights";
const day = "2026-11-14";
const empty: InsightData = { summaryDay: day, incomeCents: 0, expenseCents: 0, categories: [], budgets: [], due: [] };
const balance = { availableCents: 10000, totalIncomplete: false, accounts: [{ type: "CHECKING" }] };
describe("Conteúdo financeiro verificável", () => {
  it("nao produz alerta separado de previsao, mesmo quando o dado legado contem deficit", () => {
    const raw = { ...empty, syncProblem: true, forecast: { balanceCents: -1000 } };
    expect(financialInsightEvents("owner", day, raw, true)).toEqual([]);
    expect(financialInsightEvents("owner", day, raw, false)).toEqual([]);
  });
  it("assinatura exige cobrança postada nesta ocorrência e destaca impacto anualizado", () => {
    const sub = { name: "Netflix", currentCents: 4990, previousCents: 3990, hasPriceIncrease: true, isRegistered: true };
    expect(financialInsightEvents("owner", day, { ...empty, subscriptions: [sub] }, true)).toEqual([]);
    const data = { ...empty, subscriptions: [{ ...sub, lastChargeId: "charge1", lastChargedOn: day }] };
    const [event] = financialInsightEvents("owner", day, data, true);
    expect(event.actionUrl).toBe("/recorrentes");
    expect(event.body).toContain("aumento de +R$ 10,00/mês = R$ 120,00/ano");
    expect(event.dedupeKey).toBe("subscription:charge1");
    expect(financialInsightEvents("owner", day, data, false)).toEqual([]);
    expect(financialInsightEvents("owner", "2026-11-15", data, true)).toEqual([]);

    const stable = { ...empty, subscriptions: [{ name: "Spotify", currentCents: 2190, hasPriceIncrease: false, isRegistered: true, lastChargeId: "charge2", lastChargedOn: day }] };
    const [stableEvent] = financialInsightEvents("owner", day, stable, true);
    expect(stableEvent.body).toContain("(R$ 262,80/ano)");
  });
  it("gasto por categoria tem destino específico e identidade independente do texto", () => {
    const data = { ...empty, categories: [{ id: "cat", name: "Lazer", todayCents: 50000, historyCents: 30000, historyCount: 6, historyDays: 5 }] };
    const [event] = financialInsightEvents("owner", day, data, true);
    expect(event.actionUrl).toBe("/insights"); expect(event.dedupeKey).toBe(`spending:cat:${day}`);
    expect(pushPayload(event, prefs, "id").body).not.toContain("Lazer");
  });
  it("resumo distingue ontem, hoje e projeção; não deriva gasto de restante truncado", () => {
    const analysis = spendingForecast({ today: day, entries: [], commitments: [], expectedIncomeCents: 600000 });
    analysis.spentTodayCents = 12345; analysis.daily.dailyAllowanceCents = 10000; analysis.daily.remainingTodayCents = 0;
    const event = dailyFinancialEvent("owner", "daily", new Date(`${day}T11:00Z`), false, balance, { incomeCents: 50000, expenseCents: 10000 }, analysis);
    expect(event.body).toContain("Hoje: gasto variável R$ 123,45"); expect(event.body).toContain("Ontem (13/11)");
    expect(event.body).toContain("histórico curto"); expect(event.body).toContain("Projeção mensal");
    expect(event.body.indexOf("Teto diário")).toBeLessThan(event.body.indexOf("Projeção mensal"));
    const weekly = dailyFinancialEvent("owner", "week", new Date("2026-11-16T11:00Z"), true, balance, { incomeCents: 0, expenseCents: 1 }, undefined);
    expect(weekly.body).toContain("Últimos sete dias (09/11–15/11)");
  });
  it("abre resumo semanal com economia concreta vs semana anterior e micro-CTA para /painel", () => {
    const event = dailyFinancialEvent(
      "owner",
      "week-gain",
      new Date("2026-11-16T11:00Z"),
      true,
      balance,
      { incomeCents: 50000, expenseCents: 80000 },
      undefined,
      { previousExpenseCents: 100000 },
    );
    expect(event.type).toBe("WEEKLY_SUMMARY");
    expect(event.actionUrl).toBe("/painel");
    expect(event.body.startsWith("Você gastou 20% menos esta semana (-R$ 200,00) vs. semana anterior.")).toBe(true);
    expect(event.body.indexOf("Você gastou 20% menos")).toBeLessThan(event.body.indexOf("Disponível:"));
  });
  it("abre resumo diário com orçamentos dentro da meta e micro-CTA para /orcamento", () => {
    const event = dailyFinancialEvent(
      "owner",
      "daily-budgets",
      new Date(`${day}T11:00Z`),
      false,
      balance,
      { incomeCents: 0, expenseCents: 5000 },
      undefined,
      {
        budgets: [
          { name: "Alimentação", spentCents: 40000, limitCents: 80000 },
          { name: "Lazer", spentCents: 15000, limitCents: 30000 },
          { name: "Transporte", spentCents: 10000, limitCents: 20000 },
          { name: "Delivery", spentCents: 35000, limitCents: 30000 },
        ],
      },
    );
    expect(event.type).toBe("DAILY_SUMMARY");
    expect(event.actionUrl).toBe("/orcamento");
    expect(event.body.startsWith("3 de 4 orçamentos estão dentro da meta neste mês.")).toBe(true);
  });
  it("trata orçamento acima sem tom punitivo e sem inventar ganhos quando não há histórico", () => {
    const overEvent = dailyFinancialEvent(
      "owner",
      "daily-over",
      new Date(`${day}T11:00Z`),
      false,
      balance,
      { incomeCents: 0, expenseCents: 5000 },
      undefined,
      {
        budgets: [
          { name: "Alimentação", spentCents: 90000, limitCents: 80000 },
          { name: "Lazer", spentCents: 40000, limitCents: 30000 },
        ],
      },
    );
    expect(overEvent.actionUrl).toBe("/orcamento");
    expect(overEvent.body).toContain("2 orçamentos passaram do limite previsto — ajuste os tetos no orçamento.");
    expect(overEvent.body.toLowerCase()).not.toContain("estourado");

    expect(buildSummaryGainHighlight({ weekly: true, currentExpenseCents: 10000 })).toBeNull();
    const noHistory = dailyFinancialEvent("owner", "empty", new Date(`${day}T11:00Z`), false, balance, { incomeCents: 0, expenseCents: 0 }, undefined);
    expect(noHistory.body.startsWith("Projeção mensal e gasto possível de hoje indisponíveis")).toBe(true);
  });
});
