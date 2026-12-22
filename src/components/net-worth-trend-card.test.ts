import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Locale } from "@/lib/i18n/config";
import type { NetWorthTrendPoint } from "@/lib/net-worth-trend";
import { PrivacyValuesContext, type HideValuesContextValue } from "@/components/privacy-values";
import { NetWorthTrendCard, formatTrendPercent } from "@/components/net-worth-trend-card";

const language = vi.hoisted(() => ({ value: "pt-BR" as Locale }));
vi.mock("@/lib/i18n/context", () => ({ useLocale: () => language.value }));

// Valores monetários: "R$ 1.234,56", "1.234,56", "$1". Rótulos de mês ("jan/26") não casam.
const MONEY_RE = /R\$\s?\d|\d[\d.]*,\d{2}|\$\d/;

function privacy(hidden: boolean): HideValuesContextValue {
  return { hidden, hydrated: true, toggle: () => {}, setHidden: () => {} };
}

function trend(): { points: NetWorthTrendPoint[]; currentNetWorthCents: number } {
  const points: NetWorthTrendPoint[] = [];
  for (let i = 0; i < 12; i += 1) {
    const month = String(i + 1).padStart(2, "0");
    const net = 100_000 + i * 5_000;
    points.push({
      monthKey: `2026-${month}`,
      netWorthCents: net,
      accountsCents: net + 30_000,
      externalGoalsCents: 0,
      debtCents: 30_000,
    });
  }
  return { points, currentNetWorthCents: points[11].netWorthCents };
}

function render(hidden: boolean) {
  return renderToStaticMarkup(
    createElement(PrivacyValuesContext.Provider, { value: privacy(hidden) },
      createElement(NetWorthTrendCard, { trend: trend() })),
  );
}

beforeEach(() => {
  language.value = "pt-BR";
});

describe("formatTrendPercent", () => {
  it("formats signed percent and dash for null", () => {
    expect(formatTrendPercent(12.34, false, "pt-BR")).toBe("+12,3%");
    expect(formatTrendPercent(-4, false, "en")).toBe("-4.0%");
    expect(formatTrendPercent(null, false, "pt-BR")).toBe("—");
  });

  it("masks the percent when hidden", () => {
    expect(formatTrendPercent(12.34, true, "pt-BR")).toBe("••••");
    expect(formatTrendPercent(null, true, "pt-BR")).toBe("••••");
  });
});

describe("NetWorthTrendCard privacy", () => {
  it("leaks no monetary digits when values are hidden", () => {
    const markup = render(true);

    expect(markup).toContain("Evolução do patrimônio");
    expect(markup).not.toMatch(MONEY_RE);
    expect(markup).not.toMatch(/\+\d|\d%/);
  });

  it("shows monetary values when visible (proves the leak test is meaningful)", () => {
    expect(render(false)).toMatch(/\d[\d.]*,\d{2}/);
  });

  it("exposes accessible period and view toggles with aria-pressed", () => {
    const markup = render(false);

    expect(markup).toContain('aria-pressed="true"');
    expect(markup).toContain("12 meses");
    expect(markup).toContain("6 meses");
    expect(markup).toContain("Ativos e dívidas");
  });

  it("uses container queries and overflow guards instead of viewport sm:grid-cols-3", () => {
    const markup = render(false);

    expect(markup).toContain("@container");
    expect(markup).toContain("overflow-hidden");
    expect(markup).toContain("@md:grid-cols-3");
    expect(markup).not.toContain("sm:grid-cols-3");
  });
});
