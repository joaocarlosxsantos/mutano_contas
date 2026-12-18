import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { PrivacyValuesContext } from "@/components/privacy-values";
import { SavingsTranslatorCard } from "@/components/savings-translator-card";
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
});
