import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { emptyMerchantInsights, type MerchantInsightsSummary } from "@/lib/merchant-insights";
import { PrivacyValuesContext } from "@/components/privacy-values";
import { SmallExpensesCard } from "@/components/small-expenses-card";

vi.mock("@/lib/i18n/context", () => ({ useLocale: () => "pt-BR" as const }));

function sampleData(): MerchantInsightsSummary {
  return {
    smallExpensesTotalCents: 39200,
    smallExpensesCount: 14,
    smallExpensesVariableSharePct: 24.5,
    previousSmallExpensesTotalCents: 30000,
    smallExpensesDeltaPct: 30.7,
    topMerchants: [
      {
        key: "IFOOD",
        displayName: "iFood Restaurante",
        searchQuery: "IFOOD",
        count: 6,
        totalCents: 84000,
        avgTicketCents: 14000,
        previousTotalCents: 70000,
        deltaPct: 20,
        shareOfExpensePct: 52.5,
        sampleTransactions: [
          {
            id: "tx-1",
            date: "2026-03-14",
            description: "IFD*iFood Restaurante",
            amountCents: 14500,
          },
          {
            id: "tx-2",
            date: "2026-03-10",
            description: "IFD*iFood Restaurante",
            amountCents: 13500,
          },
        ],
      },
    ],
  };
}

describe("SmallExpensesCard", () => {
  it("retorna vazio quando não há pequenos gastos nem comerciantes frequentes", () => {
    const html = renderToStaticMarkup(
      createElement(SmallExpensesCard, { data: emptyMerchantInsights() }),
    );
    expect(html).toBe("");
  });

  it("renderiza destaque de pequenos gastos, ranking de comerciantes, amostras e link para extrato", () => {
    const html = renderToStaticMarkup(
      createElement(SmallExpensesCard, {
        data: sampleData(),
        defaultExpandedKey: "IFOOD",
      }),
    );

    expect(html).toContain("Pequenos gastos e hábitos frequentes");
    expect(html).toContain("Compras até R$ 50");
    expect(html).toContain("392,00");
    expect(html).toContain("14 compra(s)");
    expect(html).toContain("24.5% do gasto variável");
    expect(html).toContain("+30.7%");
    expect(html).toContain("iFood Restaurante");
    expect(html).toContain("6x");
    expect(html).toContain("140,00");
    expect(html).toContain("840,00");
    expect(html).toContain("145,00");
    expect(html).toContain("/lancamentos?q=IFOOD");
  });

  it("mascara todos os valores monetários quando o modo privacidade está ativo", () => {
    const html = renderToStaticMarkup(
      createElement(
        PrivacyValuesContext.Provider,
        { value: { hidden: true, hydrated: true, toggle: () => {}, setHidden: () => {} } },
        createElement(SmallExpensesCard, {
          data: sampleData(),
          defaultExpandedKey: "IFOOD",
        }),
      ),
    );

    expect(html).toContain('data-sensitive-value="true"');
    expect(html).toContain('data-masked="true"');
    expect(html).toContain("Valor oculto");
    expect(html).not.toContain("392");
    expect(html).not.toContain("840");
    expect(html).not.toContain("140");
    expect(html).not.toContain("145");
    expect(html).not.toContain("135");
  });
});
