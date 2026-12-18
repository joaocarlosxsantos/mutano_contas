import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { buildCashFlowTimeline } from "@/lib/cash-flow-timeline";
import type { Locale } from "@/lib/i18n/config";
import { PrivacyValuesContext } from "@/components/privacy-values";
import { CashFlowTimelineCard } from "@/components/cash-flow-timeline-card";

const language = vi.hoisted(() => ({ value: "pt-BR" as Locale }));
vi.mock("@/lib/i18n/context", () => ({ useLocale: () => language.value }));

beforeEach(() => {
  language.value = "pt-BR";
});

function positiveTimeline() {
  return buildCashFlowTimeline({
    today: "2026-04-01",
    startingBalanceCents: 150_000,
    scheduledTransactions: [
      { date: "2026-04-05", description: "Freela", amountCents: 50_000, kind: "INCOME" },
      { date: "2026-04-10", description: "Mercado", amountCents: 30_000, kind: "EXPENSE" },
    ],
    recurringRules: [],
    bills: [],
    cardInvoices: [],
  });
}

function negativeDipTimeline() {
  return buildCashFlowTimeline({
    today: "2026-04-01",
    startingBalanceCents: 50_000,
    scheduledTransactions: [
      { date: "2026-04-05", description: "Aluguel", amountCents: 120_000, kind: "EXPENSE" },
      { date: "2026-04-12", description: "Salário", amountCents: 300_000, kind: "INCOME" },
    ],
    recurringRules: [],
    bills: [],
    cardInvoices: [],
  });
}

describe("CashFlowTimelineCard", () => {
  it("renderiza estado positivo com KPIs, toggle 30/60 dias e sem alerta negativo", () => {
    const html = renderToStaticMarkup(
      createElement(CashFlowTimelineCard, { timeline: positiveTimeline(), locale: "pt-BR" }),
    );
    expect(html).toContain("Linha do tempo do caixa");
    expect(html).toContain("30 dias");
    expect(html).toContain("60 dias");
    expect(html).toContain('aria-pressed="true"');
    expect(html).toContain('aria-pressed="false"');
    expect(html).toContain("min-h-11");
    expect(html).toContain("Menor saldo projetado");
    expect(html).toContain("Saldo ao fim do período");
    expect(html).toContain("1.500,00");
    expect(html).toContain("1.700,00");
    expect(html).not.toContain("fica negativo");
  });

  it("renderiza alerta de vale negativo quando hasNegativeDip é true", () => {
    const html = renderToStaticMarkup(
      createElement(CashFlowTimelineCard, { timeline: negativeDipTimeline(), locale: "pt-BR" }),
    );
    expect(html).toContain("Atenção: saldo projetado fica negativo por 7 dia(s) neste horizonte.");
    expect(html).toContain("text-[var(--text-out)]");
    expect(html).toContain("700,00");
    expect(html).toContain("em 05/04");
    expect(html).toContain("2.300,00");
  });

  it("suporta modo compact e idioma EN", () => {
    language.value = "en";
    const html = renderToStaticMarkup(
      createElement(CashFlowTimelineCard, {
        timeline: negativeDipTimeline(),
        locale: "en",
        compact: true,
      }),
    );
    expect(html).toContain("Cash flow timeline");
    expect(html).toContain("Next 30 days projection");
    expect(html).toContain("Lowest projected balance");
    expect(html).toContain("End-of-period balance");
    expect(html).toContain("on 04/05");
  });

  it("oculta todos os dígitos monetários no Modo Privacidade (hidden = true)", () => {
    const html = renderToStaticMarkup(
      createElement(
        PrivacyValuesContext.Provider,
        { value: { hidden: true, hydrated: true, toggle: () => {}, setHidden: () => {} } },
        createElement(CashFlowTimelineCard, { timeline: negativeDipTimeline(), locale: "pt-BR" }),
      ),
    );
    expect(html).toContain("••••");
    expect(html).toContain("Valor oculto");
    expect(html).not.toContain("700,00");
    expect(html).not.toContain("2.300,00");
    expect(html).not.toContain("120.000");
    expect(html).not.toContain("300.000");
    expect(html).not.toMatch(/R\$\s*[-−]?\d/);
  });
});
