import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { PrivacyValuesContext } from "@/components/privacy-values";
import type { BudgetRow } from "@/server/queries";
import { BudgetList } from "./budget-list";

vi.mock("@/server/actions/budgets", () => ({
  applyAllBudgetSuggestions: vi.fn(),
  applyBudgetSuggestion: vi.fn(),
  setBudget: vi.fn(),
  toggleBudgetRollover: vi.fn(),
}));

vi.mock("@/components/ui/confirm-dialog", () => ({
  useConfirm: () => async () => true,
}));

function makeRow(overrides: Partial<BudgetRow> = {}): BudgetRow {
  return {
    categoryId: "cat-1",
    name: "Delivery",
    color: "#2349C9",
    nature: "VARIABLE",
    limitCents: 100000,
    rollover: false,
    rolloverCarryCents: 0,
    effectiveLimitCents: 100000,
    spentCents: 60000,
    remainingCents: 40000,
    usedPct: 60,
    status: "ok",
    projectedCents: 120000,
    ...overrides,
  };
}

const monthRef = { year: 2026, month: 11 };

describe("BudgetList pacing e modo privacidade", () => {
  it("renderiza marcador de ritmo, teto diário e badge Ritmo acelerado no mês corrente para VARIABLE", () => {
    const html = renderToStaticMarkup(
      createElement(BudgetList, {
        rows: [makeRow()],
        monthRef,
        monthProgress: 10 / 30,
      }),
    );

    expect(html).toContain('title="Ritmo esperado do mês (33%)"');
    expect(html).toContain("left:33%");
    expect(html).toContain("/dia");
    expect(html).toContain("19,04");
    expect(html).toContain("Ritmo acelerado");
  });

  it("omite marcador, teto diário e badge quando monthProgress é 0 ou 1", () => {
    for (const progress of [0, 1]) {
      const html = renderToStaticMarkup(
        createElement(BudgetList, {
          rows: [makeRow()],
          monthRef,
          monthProgress: progress,
        }),
      );

      expect(html).not.toContain("Ritmo esperado do mês");
      expect(html).not.toContain("/dia");
      expect(html).not.toContain("Ritmo acelerado");
    }
  });

  it("não exibe badge Ritmo acelerado em categoria FIXED", () => {
    const html = renderToStaticMarkup(
      createElement(BudgetList, {
        rows: [makeRow({ nature: "FIXED" })],
        monthRef,
        monthProgress: 10 / 30,
      }),
    );

    expect(html).toContain('title="Ritmo esperado do mês (33%)"');
    expect(html).toContain("/dia");
    expect(html).not.toContain("Ritmo acelerado");
  });

  it("oculta todos os valores monetários textuais no modo privacidade mantendo o input editável", () => {
    const html = renderToStaticMarkup(
      createElement(
        PrivacyValuesContext.Provider,
        { value: { hidden: true, hydrated: true, toggle: () => {}, setHidden: () => {} } },
        createElement(BudgetList, {
          rows: [makeRow({ suggestedLimitCents: 95000, suggestionLabel: "média 3m" })],
          monthRef,
          monthProgress: 10 / 30,
        }),
      ),
    );

    expect(html).toContain("••••");
    expect(html).not.toContain("600,00");
    expect(html).not.toContain("400,00");
    expect(html).not.toContain("19,04");
    expect(html).not.toContain("1.200,00");
    expect(html).not.toContain("950,00");
    expect(html).toContain('value="1000,00"');
  });

  it("exibe toggle de rollover acessível e oculta rolloverCarryCents no modo privacidade", () => {
    const htmlVisible = renderToStaticMarkup(
      createElement(BudgetList, {
        rows: [
          makeRow({
            rollover: true,
            rolloverCarryCents: 25000,
            effectiveLimitCents: 125000,
          }),
        ],
        monthRef,
        monthProgress: 10 / 30,
      }),
    );

    expect(htmlVisible).toContain('aria-pressed="true"');
    expect(htmlVisible).toContain("min-h-11");
    expect(htmlVisible).toContain("Acumular sobra");
    expect(htmlVisible).toContain("250,00");
    expect(htmlVisible).toContain("do mês anterior");

    const htmlHidden = renderToStaticMarkup(
      createElement(
        PrivacyValuesContext.Provider,
        { value: { hidden: true, hydrated: true, toggle: () => {}, setHidden: () => {} } },
        createElement(BudgetList, {
          rows: [
            makeRow({
              rollover: true,
              rolloverCarryCents: 25000,
              effectiveLimitCents: 125000,
            }),
          ],
          monthRef,
          monthProgress: 10 / 30,
        }),
      ),
    );

    expect(htmlHidden).toContain("••••");
    expect(htmlHidden).not.toContain("250,00");
    expect(htmlHidden).toContain("Acumular sobra");
  });

  it("omite toggle de rollover quando categoria não tem limite definido", () => {
    const html = renderToStaticMarkup(
      createElement(BudgetList, {
        rows: [
          makeRow({
            limitCents: null,
            effectiveLimitCents: 0,
            status: "sem-limite",
            remainingCents: 0,
            usedPct: 0,
          }),
        ],
        monthRef,
        monthProgress: 10 / 30,
      }),
    );

    expect(html).not.toContain("Acumular sobra");
  });
});
