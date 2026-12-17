import { createElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

vi.mock("next/navigation", () => ({
  useRouter: () => ({ refresh: vi.fn(), push: vi.fn(), replace: vi.fn() }),
}));
import { I18nProvider } from "@/lib/i18n/context";
import { PrivacyValuesContext } from "@/components/privacy-values";
import type { Locale } from "@/lib/i18n/config";
import { ReceivablesSection } from "./receivables-section";

function renderSection(locale: Locale, hidden: boolean) {
  const child: ReactNode = createElement(ReceivablesSection, {
    locale,
    monthName: locale === "en" ? "December 2026" : "dezembro de 2026",
    receivables: [
      {
        name: "Ana",
        phone: "11999998888",
        totalCents: 35000,
        splitCents: 20000,
        billCents: 15000,
        count: 2,
      },
    ],
  });

  return renderToStaticMarkup(
    createElement(
      I18nProvider,
      { locale } as Omit<Parameters<typeof I18nProvider>[0], "children"> as Parameters<typeof I18nProvider>[0],
      createElement(
        PrivacyValuesContext.Provider,
        { value: { hidden, hydrated: true, toggle: () => {}, setHidden: () => {} } },
        child,
      ),
    ),
  );
}

describe("ReceivablesSection privacy mode", () => {
  it("shows values when hidden=false and masks breakdown, totals and WhatsApp title when hidden=true", () => {
    const visiblePt = renderSection("pt-BR", false);
    expect(visiblePt).toContain("350,00");
    expect(visiblePt).toContain("200,00");
    expect(visiblePt).toContain("150,00");
    expect(visiblePt).toContain('title="Cobrar Ana no WhatsApp"');
    expect(visiblePt).not.toContain('data-masked="true"');

    const hiddenPt = renderSection("pt-BR", true);
    expect(hiddenPt).toContain('data-sensitive-value="true"');
    expect(hiddenPt).toContain('data-masked="true"');
    expect(hiddenPt).toContain("Valor oculto");
    expect(hiddenPt).toContain('title="Cobrar Ana no WhatsApp"');
    expect(hiddenPt).not.toContain("200,00");
    expect(hiddenPt).not.toContain("150,00");
    // Total/breakdown não devem vazar no texto visível; wa.me href mantém a mensagem real URL-encoded.
    const withoutHref = hiddenPt.replace(/href="[^"]*"/g, "");
    expect(withoutHref).not.toContain("350,00");
    expect(hiddenPt).toContain("https://wa.me/5511999998888");

    const hiddenEn = renderSection("en", true);
    expect(hiddenEn).toContain("Hidden value");
    expect(hiddenEn).toContain('title="Request payment from Ana on WhatsApp"');
    expect(hiddenEn.replace(/href="[^"]*"/g, "")).not.toContain("350.00");
    expect(hiddenEn).not.toContain("200.00");
    expect(hiddenEn).not.toContain("150.00");
  });
});
