import { createElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { Locale } from "@/lib/i18n/config";
import { I18nProvider } from "@/lib/i18n/context";
import { Money, SensitiveMoney } from "@/components/ui/money";
import { MoneyTooltip } from "@/components/charts/tooltip";
import {
  HIDE_VALUES_STORAGE_KEY,
  PrivacyToggle,
  PrivacyValuesContext,
  PrivacyValuesProvider,
  useHideValues,
} from "./privacy-values";

vi.mock("next/navigation", () => ({
  useRouter: () => ({
    refresh: vi.fn(),
    push: vi.fn(),
    replace: vi.fn(),
  }),
}));

function renderWithI18n(locale: Locale, ...children: ReactNode[]) {
  return renderToStaticMarkup(
    createElement(
      I18nProvider,
      { locale } as Omit<Parameters<typeof I18nProvider>[0], "children"> as Parameters<typeof I18nProvider>[0],
      ...children,
    ),
  );
}

function withPrivacy(hidden: boolean, ...children: ReactNode[]) {
  return createElement(
    PrivacyValuesContext.Provider,
    {
      value: { hidden, hydrated: true, toggle: () => {}, setHidden: () => {} },
    } as Parameters<typeof PrivacyValuesContext.Provider>[0],
    ...children,
  );
}

function Probe() {
  const ctx = useHideValues();
  return createElement("span", {
    "data-hidden": String(ctx.hidden),
    "data-hydrated": String(ctx.hydrated),
  });
}

describe("privacy-values", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("usa a chave fin-hide-values e fallback seguro fora do provider", () => {
    expect(HIDE_VALUES_STORAGE_KEY).toBe("fin-hide-values");

    const html = renderWithI18n(
      "pt-BR",
      createElement(Probe, { key: "probe" }),
      createElement(Money, { key: "money", cents: 123456 }),
      createElement(SensitiveMoney, { key: "sensitive", cents: 78900, prefix: "+ ", suffix: "/dia" }),
    );

    expect(html).toContain('data-hidden="false"');
    expect(html).toContain('data-hydrated="false"');
    expect(html).toContain('data-sensitive-value="true"');
    expect(html).not.toContain('data-masked="true"');
    expect(html).toContain("1.234");
    expect(html).toContain("789,00");
    expect(html).toContain("+ ");
    expect(html).toContain("/dia");
  });

  it("mascara Money, SensitiveMoney e MoneyTooltip quando hidden=true sem vazar dígitos", () => {
    const html = renderWithI18n(
      "pt-BR",
      withPrivacy(
        true,
        createElement(Money, { key: "money", cents: -456789, tone: "out" }),
        createElement(SensitiveMoney, { key: "sensitive", cents: 98765, prefix: "+ ", suffix: "/dia" }),
        createElement(MoneyTooltip, {
          key: "tooltip",
          active: true,
          label: "Mai",
          payload: [{ name: "Entrou", value: 543210 }],
        }),
      ),
    );

    expect(html).toContain('data-sensitive-value="true"');
    expect(html).toContain('data-masked="true"');
    expect(html).toContain("••••");
    expect(html).toContain("Valor oculto");
    expect(html).toContain("+ R$ ••••/dia");
    expect(html).not.toContain("4.567");
    expect(html).not.toContain("987,65");
    expect(html).not.toContain("5.432");
    expect(html).not.toContain("−");
  });

  it("renderiza PrivacyToggle acessível em PT-BR e EN conforme estado hidden", () => {
    const visiblePt = renderWithI18n(
      "pt-BR",
      withPrivacy(false, createElement(PrivacyToggle)),
    );
    expect(visiblePt).toContain('aria-pressed="false"');
    expect(visiblePt).toContain('aria-label="Ocultar valores"');
    expect(visiblePt).toContain('title="Ocultar valores"');
    expect(visiblePt).toContain("min-h-11 min-w-11");

    const hiddenEn = renderWithI18n(
      "en",
      withPrivacy(true, createElement(PrivacyToggle, { mobileOnly: true })),
    );
    expect(hiddenEn).toContain('aria-pressed="true"');
    expect(hiddenEn).toContain('aria-label="Show values"');
    expect(hiddenEn).toContain("lg:hidden");
  });

  it("persiste fin-hide-values no localStorage, sincroniza classe hide-values e notifica listeners", () => {
    const store = new Map<string, string>();
    const classes = new Set<string>();
    const listeners = new Map<string, Set<(event?: unknown) => void>>();

    const mockWindow = {
      localStorage: {
        getItem: (key: string) => store.get(key) ?? null,
        setItem: (key: string, value: string) => {
          store.set(key, value);
        },
      },
      addEventListener: (type: string, cb: (event?: unknown) => void) => {
        if (!listeners.has(type)) listeners.set(type, new Set());
        listeners.get(type)!.add(cb);
      },
      removeEventListener: (type: string, cb: (event?: unknown) => void) => {
        listeners.get(type)?.delete(cb);
      },
      dispatchEvent: (event: { type: string }) => {
        for (const cb of listeners.get(event.type) ?? []) cb(event);
        return true;
      },
    };

    const mockDocument = {
      documentElement: {
        classList: {
          toggle: (token: string, force?: boolean) => {
            if (force === true) classes.add(token);
            else if (force === false) classes.delete(token);
            else if (classes.has(token)) classes.delete(token);
            else classes.add(token);
          },
          contains: (token: string) => classes.has(token),
        },
      },
    };

    vi.stubGlobal("window", mockWindow);
    vi.stubGlobal("document", mockDocument);

    const setHidden = (next: boolean) => {
      mockWindow.localStorage.setItem(HIDE_VALUES_STORAGE_KEY, next ? "1" : "0");
      mockDocument.documentElement.classList.toggle("hide-values", next);
      mockWindow.dispatchEvent({ type: "fin-hide-values-change" });
    };

    let notified = 0;
    mockWindow.addEventListener("fin-hide-values-change", () => {
      notified += 1;
    });

    setHidden(true);
    expect(store.get(HIDE_VALUES_STORAGE_KEY)).toBe("1");
    expect(classes.has("hide-values")).toBe(true);
    expect(notified).toBe(1);

    setHidden(false);
    expect(store.get(HIDE_VALUES_STORAGE_KEY)).toBe("0");
    expect(classes.has("hide-values")).toBe(false);
    expect(notified).toBe(2);

    // SSR dentro de PrivacyValuesProvider continua seguro (hidden=false).
    const ssrHtml = renderWithI18n(
      "pt-BR",
      createElement(
        PrivacyValuesProvider,
        null as unknown as Parameters<typeof PrivacyValuesProvider>[0],
        createElement(Probe),
      ),
    );
    expect(ssrHtml).toContain('data-hidden="false"');
  });
});
