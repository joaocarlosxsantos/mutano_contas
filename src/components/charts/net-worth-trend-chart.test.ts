import { readFileSync } from "node:fs";
import { join } from "node:path";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Locale } from "@/lib/i18n/config";
import type { NetWorthTrendPoint } from "@/lib/net-worth-trend";
import { PrivacyValuesContext, type HideValuesContextValue } from "@/components/privacy-values";
import {
  NetWorthTrendChart,
  formatTrendMoney,
  formatTrendTick,
  toNetWorthChartRows,
} from "@/components/charts/net-worth-trend-chart";

const language = vi.hoisted(() => ({ value: "pt-BR" as Locale }));
vi.mock("@/lib/i18n/context", () => ({ useLocale: () => language.value }));

// Valores monetários: "R$ 1.234,56", "1.234,56", "$1". Rótulos de mês ("jan/26") não casam.
const MONEY_RE = /R\$\s?\d|\d[\d.]*,\d{2}|\$\d/;

function privacy(hidden: boolean): HideValuesContextValue {
  return { hidden, hydrated: true, toggle: () => {}, setHidden: () => {} };
}

const points: NetWorthTrendPoint[] = [
  { monthKey: "2026-01", netWorthCents: 100_000, accountsCents: 150_000, externalGoalsCents: 20_000, debtCents: 70_000 },
  { monthKey: "2026-02", netWorthCents: 125_050, accountsCents: 180_000, externalGoalsCents: 20_000, debtCents: 74_950 },
  { monthKey: "2026-03", netWorthCents: 90_000, accountsCents: 120_000, externalGoalsCents: 0, debtCents: 30_000 },
];

beforeEach(() => {
  language.value = "pt-BR";
});

describe("toNetWorthChartRows", () => {
  it("builds rows with monthKey/label and never a ref key (React 19 trap #284)", () => {
    const rows = toNetWorthChartRows(points, "pt-BR");

    expect(rows).toHaveLength(3);
    for (const row of rows) {
      expect("ref" in row).toBe(false);
      expect(Object.hasOwn(row, "ref")).toBe(false);
    }
    expect(rows[0]).toMatchObject({ monthKey: "2026-01", netWorth: 100_000, assets: 170_000, debts: 70_000 });
    expect(rows[0].label).not.toBe("");
  });
});

describe("formatTrendTick / formatTrendMoney privacy", () => {
  it("masks axis ticks and aria money when hidden", () => {
    expect(formatTrendTick(125_050, true, "pt-BR")).toBe("••••");
    expect(formatTrendTick(-90_000, true, "en")).toBe("••••");
    expect(formatTrendMoney(125_050, true, "pt-BR")).toBe("••••");
  });

  it("shows money when visible", () => {
    expect(formatTrendTick(125_050, false, "pt-BR")).toMatch(MONEY_RE);
    expect(formatTrendMoney(125_050, false, "pt-BR")).toMatch(MONEY_RE);
  });
});

describe("NetWorthTrendChart markup", () => {
  it("renders the loading placeholder on server (hydrated=false) without leaking money when hidden", () => {
    const markup = renderToStaticMarkup(
      createElement(PrivacyValuesContext.Provider, { value: privacy(true) },
        createElement(NetWorthTrendChart, { points })),
    );

    expect(markup).toContain("Carregando gráfico…");
    expect(markup).not.toMatch(MONEY_RE);
  });

  it("uses only VIZ tokens and no hardcoded hex colors", () => {
    const source = readFileSync(join(process.cwd(), "src/components/charts/net-worth-trend-chart.tsx"), "utf8");

    expect(source).not.toMatch(/#[0-9a-fA-F]{3,8}\b/);
    expect(source).toContain("accessibilityLayer");
    expect(source).toContain("minWidth={0}");
  });
});
