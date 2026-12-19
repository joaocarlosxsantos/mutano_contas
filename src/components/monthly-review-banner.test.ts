import { createElement, type ComponentType } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { PrivacyValuesContext } from "@/components/privacy-values";
import { I18nProvider } from "@/lib/i18n/context";
import type { MonthlyReviewSummary } from "@/server/monthly-review";
import { MonthlyReviewBanner, resolveFocusTrapTarget } from "./monthly-review-banner";

vi.mock("next/navigation", () => ({
  useRouter: () => ({ refresh: vi.fn() }),
}));

vi.mock("@/server/actions/monthly-review", () => ({
  completeMonthlyReview: vi.fn(async () => ({ ok: true })),
}));

const sampleSummary: MonthlyReviewSummary = {
  monthKey: "2026-03",
  monthRef: { year: 2026, month: 3 },
  incomeCents: 500_000,
  expenseCents: 320_000,
  surplusCents: 180_000,
  uncategorizedCount: 3,
  budgetsTotal: 4,
  budgetsWithinLimit: 3,
  exceededCount: 1,
  topGoal: { id: "g1", name: "Reserva" },
  topDebt: { id: "d1", name: "Cartão" },
};

const Provider = I18nProvider as unknown as ComponentType<{ locale: "pt-BR" | "en" }>;

describe("MonthlyReviewBanner", () => {
  it("renderiza banner em PT-BR e EN com links corretos e acessibilidade", () => {
    const ptHtml = renderToStaticMarkup(
      createElement(
        Provider,
        { locale: "pt-BR" },
        createElement(MonthlyReviewBanner, { summary: sampleSummary, initialOpen: true, initialStep: 1 }),
      ),
    );

    expect(ptHtml).toContain('role="dialog"');
    expect(ptHtml).toContain('aria-modal="true"');
    expect(ptHtml).toContain('tabindex="-1"');
    expect(ptHtml).toContain("min-h-11");
    expect(ptHtml).toContain("Revisar");
    expect(ptHtml).toContain("Dispensar");
    expect(ptHtml).toContain("1.800,00");
    expect(ptHtml).toContain("/lancamentos?m=2026-03&amp;cat=NONE");

    const enHtml = renderToStaticMarkup(
      createElement(
        Provider,
        { locale: "en" },
        createElement(MonthlyReviewBanner, { summary: sampleSummary, initialOpen: true, initialStep: 3 }),
      ),
    );

    expect(enHtml).toContain("Review");
    expect(enHtml).toContain("Dismiss");
    expect(enHtml).toContain("3 of 4 budgets closed within limit.");
    expect(enHtml).toContain("/orcamento?m=2026-03");
    expect(enHtml).toContain("Finish review");
  });

  it("oculta valores monetários no modo privacidade tanto no banner quanto no modal", () => {
    const html = renderToStaticMarkup(
      createElement(
        PrivacyValuesContext.Provider,
        { value: { hidden: true, hydrated: true, toggle: () => {}, setHidden: () => {} } },
        createElement(MonthlyReviewBanner, { summary: sampleSummary, initialOpen: true, initialStep: 2 }),
      ),
    );

    expect(html).toContain("••••");
    expect(html).not.toContain("1.800,00");
    expect(html).toContain("Aportar em Reserva");
    expect(html).toContain("Abater dívida: Cartão");
  });
});

describe("resolveFocusTrapTarget", () => {
  it("retorna null para lista vazia", () => {
    expect(resolveFocusTrapTarget([], null, false)).toBeNull();
    expect(resolveFocusTrapTarget([], "a", true)).toBeNull();
  });

  it("move foco para primeiro/último quando o foco ativo está fora do modal", () => {
    const items = ["first", "middle", "last"] as const;
    expect(resolveFocusTrapTarget(items, null, false)).toBe("first");
    expect(resolveFocusTrapTarget(items, null, true)).toBe("last");
    expect(resolveFocusTrapTarget(items, "outside" as unknown as (typeof items)[number], false)).toBe("first");
    expect(resolveFocusTrapTarget(items, "outside" as unknown as (typeof items)[number], true)).toBe("last");
  });

  it("faz wrap no último elemento com Tab e no primeiro com Shift+Tab", () => {
    const items = ["first", "middle", "last"] as const;
    expect(resolveFocusTrapTarget(items, "last", false)).toBe("first");
    expect(resolveFocusTrapTarget(items, "first", true)).toBe("last");
  });

  it("retorna null para elemento intermediário mantendo navegação nativa", () => {
    const items = ["first", "middle", "last"] as const;
    expect(resolveFocusTrapTarget(items, "middle", false)).toBeNull();
    expect(resolveFocusTrapTarget(items, "middle", true)).toBeNull();
  });
});
