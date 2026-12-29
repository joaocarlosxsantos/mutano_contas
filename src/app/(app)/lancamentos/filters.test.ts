import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import { I18nProvider } from "@/lib/i18n/context";
import { getActivityDict } from "@/lib/i18n/dictionaries/activity";

const state = vi.hoisted(() => ({ params: "" }));
vi.mock("next/navigation", () => ({
  usePathname: () => "/lancamentos",
  useRouter: () => ({ push: vi.fn() }),
  useSearchParams: () => new URLSearchParams(state.params),
}));

import {
  Filters,
  SavedFilterChip,
  buildSavedFilterHref,
  parseSavedFilters,
  removeSavedFilter,
  sanitizeFilterQuery,
  saveSavedFilter,
  savedFiltersStorageKey,
  trySaveSavedFilter,
} from "./filters";

function createMockWindow(initial: Record<string, string> = {}) {
  const store = new Map<string, string>(Object.entries(initial));
  const listeners = new Map<string, Set<(event?: unknown) => void>>();
  return {
    store,
    mockWindow: {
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
    },
  };
}

afterEach(() => {
  state.params = "";
  vi.unstubAllGlobals();
});

it("oferece contas integradas de investimento e reconhece o filtro accountId", () => {
  state.params = "accountId=investment";
  const html = renderToStaticMarkup(
    createElement(Filters, {
      categories: [],
      accounts: [{ id: "investment", name: "Carteira", type: "INVESTMENT" }],
      userId: "user-1",
    }),
  );
  expect(html).toContain('aria-label="Filtrar por conta"');
  expect(html).toContain('<option value="investment" selected="">Carteira · Investimento</option>');
  expect(html).toContain("Limpar");
  expect(html).toContain("Salvar filtro");
  expect(html).toContain("basis-full");
  expect(html).toContain("sm:inline-block");
});

describe("saved filters in /lancamentos", () => {
  it("exibe Salvar filtro apenas com filtros ativos e respeita i18n em pt-BR e en", () => {
    state.params = "";
    const emptyHtml = renderToStaticMarkup(
      createElement(Filters, { categories: [], accounts: [], userId: "user-1" }),
    );
    expect(emptyHtml).not.toContain("Salvar filtro");

    state.params = "kind=EXPENSE&acc=CARD";
    const enHtml = renderToStaticMarkup(
      createElement(
        I18nProvider,
        { locale: "en" } as Omit<Parameters<typeof I18nProvider>[0], "children"> as Parameters<typeof I18nProvider>[0],
        createElement(Filters, { categories: [], accounts: [], userId: "user-1" }),
      ),
    );
    expect(enHtml).toContain("Save filter");
  });

  it("isola a chave de localStorage por userId", () => {
    expect(savedFiltersStorageKey("user-a")).toBe("fin-lancamentos-saved-filters:user-a");
    expect(savedFiltersStorageKey("user-b")).toBe("fin-lancamentos-saved-filters:user-b");
    expect(savedFiltersStorageKey("user-a")).not.toBe(savedFiltersStorageKey("user-b"));
    expect(savedFiltersStorageKey(undefined)).toBe("fin-lancamentos-saved-filters");
  });

  it("salva apenas parâmetros conhecidos e bloqueia URLs externas ou inválidas", () => {
    expect(sanitizeFilterQuery("kind=EXPENSE&nature=FIXED&acc=CARD&q=mercado&cat=cat-1&evil=1&redirect=https://evil.com")).toBe(
      "q=mercado&kind=EXPENSE&nature=FIXED&cat=cat-1&acc=CARD",
    );
    expect(sanitizeFilterQuery("kind=INVALID&nature=UNKNOWN&foo=bar")).toBe("");
    expect(sanitizeFilterQuery("https://evil.com/?kind=EXPENSE")).toBe("");
    expect(sanitizeFilterQuery("//evil.com/phish?kind=EXPENSE")).toBe("");
    expect(sanitizeFilterQuery("javascript:alert(1)")).toBe("");
    expect(sanitizeFilterQuery("/admin?kind=EXPENSE")).toBe("");
  });

  it("constrói href relativo preservando período atual e ignorando URL externa do storage", () => {
    expect(
      buildSavedFilterHref("/lancamentos", "m=2026-12&kind=INCOME", "kind=EXPENSE&acc=CARD&evil=1"),
    ).toBe("/lancamentos?m=2026-12&kind=EXPENSE&acc=CARD");

    expect(
      buildSavedFilterHref("/lancamentos", "from=2026-12-01&to=2026-12-15", "https://evil.com/?kind=EXPENSE"),
    ).toBe("/lancamentos?from=2026-12-01&to=2026-12-15");

    expect(
      buildSavedFilterHref("https://evil.com", "", "kind=EXPENSE"),
    ).toBe("/lancamentos?kind=EXPENSE");
  });

  it("não quebra com JSON inválido ou localStorage indisponível", () => {
    expect(parseSavedFilters("{invalid-json")).toEqual([]);
    expect(parseSavedFilters("null")).toEqual([]);
    expect(parseSavedFilters(JSON.stringify([{ name: "Ok", query: "https://evil.com" }, { name: "", query: "kind=EXPENSE" }]))).toEqual([]);

    vi.stubGlobal("window", {
      localStorage: {
        getItem: () => {
          throw new Error("SecurityError");
        },
        setItem: () => {
          throw new Error("QuotaExceededError");
        },
      },
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      dispatchEvent: vi.fn(),
    });

    expect(() => saveSavedFilter(savedFiltersStorageKey("user-1"), "Cartão", "acc=CARD")).not.toThrow();
    expect(() => removeSavedFilter(savedFiltersStorageKey("user-1"), "id-1")).not.toThrow();
  });

  it("persiste, atualiza e remove filtros salvos no localStorage sem erro de hidratação no SSR", () => {
    const key = savedFiltersStorageKey("user-1");
    const { store, mockWindow } = createMockWindow();
    vi.stubGlobal("window", mockWindow);

    const saved = saveSavedFilter(key, "Cartão", "acc=CARD&kind=EXPENSE&extra=drop");
    expect(saved).toHaveLength(1);
    expect(saved[0].name).toBe("Cartão");
    expect(saved[0].query).toBe("kind=EXPENSE&acc=CARD");
    expect(parseSavedFilters(store.get(key) ?? null)).toEqual(saved);

    // SSR sempre usa snapshot vazio do servidor para evitar mismatch de hidratação.
    state.params = "acc=CARD";
    const ssrHtml = renderToStaticMarkup(
      createElement(Filters, { categories: [], accounts: [], userId: "user-1" }),
    );
    expect(ssrHtml).not.toContain("Remover filtro salvo Cartão");

    const afterRemove = removeSavedFilter(key, saved[0].id);
    expect(afterRemove).toEqual([]);
    expect(parseSavedFilters(store.get(key) ?? null)).toEqual([]);
  });

  it("sinaliza falha ao gravar no localStorage sem descartar filtros existentes nem disparar evento", () => {
    const key = savedFiltersStorageKey("user-quota");
    const initial = JSON.stringify([{ id: "existing-1", name: "Fixos", query: "nature=FIXED" }]);
    const dispatchEvent = vi.fn();

    vi.stubGlobal("window", {
      localStorage: {
        getItem: (k: string) => (k === key ? initial : null),
        setItem: () => {
          throw new Error("QuotaExceededError");
        },
      },
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      dispatchEvent,
    });

    const result = trySaveSavedFilter(key, "Cartão", "acc=CARD");
    expect(result.saved).toBe(false);
    expect(result.filters).toEqual([{ id: "existing-1", name: "Fixos", query: "nature=FIXED" }]);
    expect(dispatchEvent).not.toHaveBeenCalled();

    expect(getActivityDict("pt-BR")["Não foi possível salvar o filtro neste navegador."]).toBe(
      "Não foi possível salvar o filtro neste navegador.",
    );
    expect(getActivityDict("en")["Não foi possível salvar o filtro neste navegador."]).toBe(
      "Could not save the filter in this browser.",
    );
  });

  it("trunca nome longo sem espaços preservando title completo e botão X com shrink-0", () => {
    const longName = "W".repeat(40);
    const html = renderToStaticMarkup(
      createElement(SavedFilterChip, {
        filter: { id: "long-1", name: longName, query: "acc=CARD" },
        active: false,
        removeLabel: `Remover filtro salvo ${longName}`,
        onApply: () => {},
        onRemove: () => {},
      }),
    );

    expect(html).toContain("max-w-full");
    expect(html).toContain("min-w-0");
    expect(html).toContain("truncate");
    expect(html).toContain(`title="${longName}"`);
    expect(html).toContain("shrink-0");
  });
});
