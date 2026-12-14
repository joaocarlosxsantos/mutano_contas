import { createElement } from "react";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { computePerceivedValue } from "@/lib/perceived-value";
import { ValueGainedCard } from "./value-gained-card";

describe("ValueGainedCard", () => {
  it("retorna vazio quando não há destaques", () => {
    const empty = computePerceivedValue({
      currentMonthExpenseCents: 0,
      previousMonthExpenseCents: null,
      budgetsWithinLimit: 0,
      budgetsTotal: 0,
      emergencySavedCents: 0,
      emergencyTargetCents: 0,
    });
    expect(renderToStaticMarkup(createElement(ValueGainedCard, { summary: empty }))).toBe("");
  });

  it("renderiza CardHeader, grid responsivo e tiles clicáveis em PT-BR", () => {
    const summary = computePerceivedValue({
      currentMonthExpenseCents: 180000,
      previousMonthExpenseCents: 200000,
      budgetsWithinLimit: 3,
      budgetsTotal: 4,
      detectedPriceHikesCount: 1,
      emergencySavedCents: 500000,
      emergencyTargetCents: 1000000,
    });

    const html = renderToStaticMarkup(createElement(ValueGainedCard, { summary, locale: "pt-BR" }));

    expect(html).toContain("Valor ganho com o Mutano Contas");
    expect(html).toContain("Ganhos reais calculados com seus dados do mês.");
    expect(html).toContain("border-[var(--acento)]/20");
    expect(html).toContain("text-[var(--acento)]");
    expect(html).toContain("grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4");
    expect(html).toContain("t-card-hover");
    expect(html).toContain("size-8");
    expect(html).toContain("rounded-lg");
    expect(html).toContain("group-hover:translate-x-0.5");
    expect(html).toContain("tnum");

    expect(html).toContain("Você economizou");
    expect(html).toContain("200,00");
    expect(html).toContain("10% vs. mês passado");
    expect(html).toContain("3 de 4");
    expect(html).toContain("Categorias dentro do orçamento");
    expect(html).toContain("1 reajuste detectado");
    expect(html).toContain("Assinatura com variação de preço");
    expect(html).toContain("5.000,00");
    expect(html).toContain("50% da meta");
    expect(html).toContain('href="/lancamentos"');
    expect(html).toContain('href="/orcamento"');
    expect(html).toContain('href="/recorrentes"');
    expect(html).toContain('href="/metas"');
  });

  it("renderiza traduções em EN e estados neutros/recorrentes", () => {
    const summary = computePerceivedValue({
      currentMonthExpenseCents: 220000,
      previousMonthExpenseCents: 200000,
      budgetsWithinLimit: 0,
      budgetsTotal: 2,
      recurringCount: 4,
      emergencySavedCents: 0,
      emergencyTargetCents: 0,
    });

    const html = renderToStaticMarkup(createElement(ValueGainedCard, { summary, locale: "en" }));

    expect(html).toContain("Value gained with Mutano Contas");
    expect(html).toContain("Real gains calculated from your monthly data.");
    expect(html).toContain("Spending 10% above last month");
    expect(html).toContain("0 of 2");
    expect(html).toContain("Review limits to adjust the month");
    expect(html).toContain("Subscriptions tracked this month");
  });

  it("está posicionado logo abaixo de OverviewKpis e antes dos gráficos principais em painel/page.tsx", () => {
    const pageSource = readFileSync(
      join(process.cwd(), "src/app/(app)/painel/page.tsx"),
      "utf8",
    );
    const kpisIndex = pageSource.indexOf("<OverviewKpis");
    const valueGainedIndex = pageSource.indexOf("<ValueGainedCard");
    const chartsIndex = pageSource.indexOf("<MonthlyFlowChart");

    expect(kpisIndex).toBeGreaterThan(-1);
    expect(valueGainedIndex).toBeGreaterThan(kpisIndex);
    expect(chartsIndex).toBeGreaterThan(valueGainedIndex);
  });
});
