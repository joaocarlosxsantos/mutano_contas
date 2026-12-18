import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { PrivacyValuesContext } from "@/components/privacy-values";
import { SavingsTranslatorCard } from "@/components/savings-translator-card";
import { translateSavingsImpact } from "@/lib/savings-translator";
import type {
  TranslatableCategory,
  TranslatableDebt,
  TranslatableGoal,
} from "@/lib/savings-translator";

let mockLocale: "pt-BR" | "en" = "pt-BR";
vi.mock("@/lib/i18n/context", () => ({ useLocale: () => mockLocale }));

const sampleCategories: TranslatableCategory[] = [
  {
    categoryId: "cat-delivery",
    name: "Delivery",
    color: "var(--color-variable)",
    spentCents: 120000,
    suggestedLimitCents: 90000,
    nature: "VARIABLE",
  },
];

const sampleGoals: TranslatableGoal[] = [
  {
    id: "goal-1",
    name: "Viagem",
    savedCents: 100000,
    targetCents: 500000,
    kind: "TRAVEL",
  },
];

const sampleDebts: TranslatableDebt[] = [
  {
    id: "debt-1",
    name: "Cartão Rotativo",
    balanceCents: 250000,
    monthlyRateBps: 1100,
    minimumPaymentCents: 35000,
  },
];

describe("SavingsTranslatorCard", () => {
  it("retorna vazio quando não há categoria variável traduzível", () => {
    mockLocale = "pt-BR";
    const html = renderToStaticMarkup(
      createElement(SavingsTranslatorCard, {
        categories: [
          {
            categoryId: "fixed-1",
            name: "Aluguel",
            color: "var(--color-fixed)",
            spentCents: 250000,
            suggestedLimitCents: null,
            nature: "FIXED",
          },
        ],
        goals: sampleGoals,
        debts: sampleDebts,
        baselineMonthlyCapacityCents: 20000,
      }),
    );
    expect(html).toBe("");
  });

  it("retorna vazio quando não há meta aberta nem dívida ativa", () => {
    mockLocale = "pt-BR";
    const html = renderToStaticMarkup(
      createElement(SavingsTranslatorCard, {
        categories: sampleCategories,
        goals: [
          {
            id: "done",
            name: "Meta Concluída",
            savedCents: 100000,
            targetCents: 100000,
            kind: "TRAVEL",
          },
        ],
        debts: [],
        baselineMonthlyCapacityCents: 20000,
      }),
    );
    expect(html).toBe("");
  });

  it("renderiza em PT-BR e EN com categorias, metas e dívidas", () => {
    mockLocale = "pt-BR";
    const ptHtml = renderToStaticMarkup(
      createElement(SavingsTranslatorCard, {
        categories: sampleCategories,
        goals: sampleGoals,
        debts: sampleDebts,
        baselineMonthlyCapacityCents: 20000,
      }),
    );

    expect(ptHtml).toContain("E se eu cortar um pouco?");
    expect(ptHtml).toContain("Delivery");
    expect(ptHtml).toContain("120,00");
    expect(ptHtml).toContain("1.440,00");
    expect(ptHtml).toContain("Viagem");
    expect(ptHtml).toContain("Cartão Rotativo");
    expect(ptHtml).toContain("Antecipa em");
    expect(ptHtml).toContain("min-h-11");

    mockLocale = "en";
    const enHtml = renderToStaticMarkup(
      createElement(SavingsTranslatorCard, {
        categories: sampleCategories,
        goals: sampleGoals,
        debts: sampleDebts,
        baselineMonthlyCapacityCents: 20000,
      }),
    );

    expect(enHtml).toContain("What if I cut back?");
    expect(enHtml).toContain("Monthly cut");
    expect(enHtml).toContain("In 1 year");
    expect(enHtml).toContain("Interest saved");
  });

  it("mascara todos os valores monetários quando o modo privacidade está ativo", () => {
    mockLocale = "pt-BR";
    const html = renderToStaticMarkup(
      createElement(
        PrivacyValuesContext.Provider,
        { value: { hidden: true, hydrated: true, toggle: () => {}, setHidden: () => {} } },
        createElement(SavingsTranslatorCard, {
          categories: sampleCategories,
          goals: sampleGoals,
          debts: sampleDebts,
          baselineMonthlyCapacityCents: 20000,
        }),
      ),
    );

    expect(html).toContain('data-sensitive-value="true"');
    expect(html).toContain('data-masked="true"');
    expect(html).toContain("Valor oculto");
    expect(html).not.toContain("120,00");
    expect(html).not.toContain("1.440,00");
    expect(html).not.toMatch(/R\$\s*\d/);
  });

  it("não exibe 'Meta já atingida no mês' quando monthsSaved === 0 ou monthsBefore/monthsAfter são null", () => {
    mockLocale = "pt-BR";
    const keepTimelineHtml = renderToStaticMarkup(
      createElement(SavingsTranslatorCard, {
        categories: [
          {
            categoryId: "cat-1",
            name: "Lazer",
            color: "var(--color-variable)",
            spentCents: 5000,
            suggestedLimitCents: null,
            nature: "VARIABLE",
          },
        ],
        goals: [
          {
            id: "g-1",
            name: "Carro",
            savedCents: 0,
            targetCents: 1000000,
            kind: "OTHER",
          },
        ],
        debts: [],
        baselineMonthlyCapacityCents: 100000,
      }),
    );

    expect(keepTimelineHtml).toContain("Mantém o prazo de 10 meses");
    expect(keepTimelineHtml).not.toContain("Meta já atingida no mês");

    const nullTimelineHtml = renderToStaticMarkup(
      createElement(SavingsTranslatorCard, {
        categories: [
          {
            categoryId: "cat-2",
            name: "Lazer",
            color: "var(--color-variable)",
            spentCents: 5000,
            suggestedLimitCents: null,
            nature: "VARIABLE",
          },
        ],
        goals: [
          {
            id: "g-2",
            name: "Casa",
            savedCents: 0,
            targetCents: 50000000, // 500 mil: fora do cap de 600 meses com R$ 5/mês
            kind: "OTHER",
          },
        ],
        debts: [],
        baselineMonthlyCapacityCents: 0,
      }),
    );

    expect(nullTimelineHtml).toContain("Corte insuficiente para estimar o prazo");
    expect(nullTimelineHtml).not.toContain("Meta já atingida no mês");
  });

  it("usa forma singular quando a meta fica em 1 mês sem economia de prazo", () => {
    const goals: TranslatableGoal[] = [
      { id: "g-3", name: "Viagem", savedCents: 0, targetCents: 10000, kind: "OTHER" },
    ];
    // Corte pequeno (750) mantém monthsBefore = monthsAfter = 1 e monthsSaved = 0
    const impact = translateSavingsImpact({
      monthlyCutCents: 750,
      baselineMonthlyCapacityCents: 20000,
      goals,
      debts: [],
    });
    expect(impact.goalImpact).toMatchObject({ monthsBefore: 1, monthsAfter: 1, monthsSaved: 0 });

    const categories: TranslatableCategory[] = [
      {
        categoryId: "cat-3",
        name: "Lazer",
        color: "var(--color-variable)",
        spentCents: 5000,
        suggestedLimitCents: null,
        nature: "VARIABLE",
      },
    ];

    mockLocale = "pt-BR";
    const ptHtml = renderToStaticMarkup(
      createElement(SavingsTranslatorCard, {
        categories,
        goals,
        debts: [],
        baselineMonthlyCapacityCents: 20000,
      }),
    );
    expect(ptHtml).toContain("Mantém o prazo de 1 mês");
    expect(ptHtml).not.toContain("Meta já atingida no mês");

    mockLocale = "en";
    const enHtml = renderToStaticMarkup(
      createElement(SavingsTranslatorCard, {
        categories,
        goals,
        debts: [],
        baselineMonthlyCapacityCents: 20000,
      }),
    );
    expect(enHtml).toContain("Keeps 1-month timeline");
    expect(enHtml).not.toContain("Goal already reached this month");
    mockLocale = "pt-BR";
  });

  it("exibe mensagens neutras para dívidas impossible e nota de fallback no preset median", () => {
    mockLocale = "pt-BR";
    const impossibleHtml = renderToStaticMarkup(
      createElement(SavingsTranslatorCard, {
        categories: sampleCategories,
        goals: [],
        debts: [
          {
            id: "d-imp",
            name: "Cheque Especial",
            balanceCents: 1000000,
            monthlyRateBps: 1000,
            minimumPaymentCents: 20000,
          },
        ],
        baselineMonthlyCapacityCents: 0,
        defaultPreset: "median",
      }),
    );

    expect(impossibleHtml).toContain("Ajuste pela mediana sugerida");
    expect(impossibleHtml).toContain("Corte insuficiente para quitar os juros mensais");

    const fallbackMedianHtml = renderToStaticMarkup(
      createElement(SavingsTranslatorCard, {
        categories: [
          {
            categoryId: "cat-no-median",
            name: "Mercado",
            color: "var(--color-variable)",
            spentCents: 100000,
            suggestedLimitCents: null,
            nature: "VARIABLE",
          },
        ],
        goals: sampleGoals,
        debts: [],
        baselineMonthlyCapacityCents: 20000,
        defaultPreset: "median",
      }),
    );

    expect(fallbackMedianHtml).toContain("Sem mediana abaixo do gasto atual — simulando -15%");

    mockLocale = "en";
    const enFallbackHtml = renderToStaticMarkup(
      createElement(SavingsTranslatorCard, {
        categories: [
          {
            categoryId: "cat-no-median",
            name: "Groceries",
            color: "var(--color-variable)",
            spentCents: 100000,
            suggestedLimitCents: null,
            nature: "VARIABLE",
          },
        ],
        goals: sampleGoals,
        debts: [],
        baselineMonthlyCapacityCents: 20000,
        defaultPreset: "median",
      }),
    );

    expect(enFallbackHtml).toContain("No median below current spend — simulating -15%");
  });
});
