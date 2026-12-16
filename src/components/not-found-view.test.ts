import { createElement, type ReactElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";

const routerMock = vi.hoisted(() => ({
  back: vi.fn(),
  push: vi.fn(),
}));

const localeMock = vi.hoisted(() => ({
  value: "pt-BR" as "pt-BR" | "en",
}));

vi.mock("next/navigation", () => ({
  useRouter: () => routerMock,
}));

vi.mock("@/lib/i18n/context", () => ({
  useLocale: () => localeMock.value,
}));

vi.mock("@/lib/i18n/server", () => ({
  getLocale: async () => localeMock.value,
}));

import { NotFoundBackButton } from "./not-found-back-button";
import { NotFoundView } from "./not-found-view";
import GlobalNotFoundPage from "@/app/not-found";
import AppNotFoundPage from "@/app/(app)/not-found";
import { en as commonEn, ptBR as commonPt } from "@/lib/i18n/dictionaries/common";

afterEach(() => {
  routerMock.back.mockReset();
  routerMock.push.mockReset();
  localeMock.value = "pt-BR";
  vi.unstubAllGlobals();
});

describe("NotFoundView", () => {
  it("renders global variant in pt-BR with brand logo, semantic landmarks and public shortcuts", () => {
    const html = renderToStaticMarkup(
      createElement(NotFoundView, { variant: "global", locale: "pt-BR" }),
    );

    expect(html).toContain("min-h-dvh");
    expect(html).toContain("<header");
    expect(html).toContain("<main");
    expect(html).toContain("<section");
    expect(html).toContain("<h1");
    expect(html).toContain('aria-label="Mutano Contas"');
    expect(html).toContain("404");
    expect(html).toContain("tnum");
    expect(html).toContain("card t-panel-reveal");
    expect(html).toContain("Página não encontrada");
    expect(html).toContain(
      "O endereço pode ter mudado, sido removido ou digitado com algum erro.",
    );
    expect(html).toContain('href="/painel"');
    expect(html).toContain("Ir para o painel");
    expect(html).toContain('href="/"');
    expect(html).toContain("Voltar ao início");
    expect(html).toContain("Voltar à página anterior");
    expect(html).toContain('href="/lancamentos"');
    expect(html).toContain('href="/contas"');
    expect(html).toContain('href="/login"');
    expect(html).toContain("min-h-11");
  });

  it("renders app variant without outer min-h-dvh or duplicate header/main", () => {
    const html = renderToStaticMarkup(
      createElement(NotFoundView, { variant: "app", locale: "pt-BR" }),
    );

    expect(html).not.toContain("min-h-dvh");
    expect(html).not.toContain("<header");
    expect(html).not.toContain("<main");
    expect(html).toContain("<section");
    expect(html).toContain("<h1");
    expect(html).toContain('href="/painel"');
    expect(html).toContain('href="/lancamentos"');
    expect(html).toContain('href="/contas-a-pagar"');
    expect(html).not.toContain('href="/login"');
    expect(html).not.toContain("Voltar ao início");
  });

  it("renders translated English copy for both variants", () => {
    const globalEn = renderToStaticMarkup(
      createElement(NotFoundView, { variant: "global", locale: "en" }),
    );
    expect(globalEn).toContain("Error 404");
    expect(globalEn).toContain("Page not found");
    expect(globalEn).toContain("Go to dashboard");
    expect(globalEn).toContain("Back to home");
    expect(globalEn).toContain("Go back");
    expect(globalEn).toContain("Useful shortcuts");
    expect(globalEn).toContain("Transactions");
    expect(globalEn).toContain("Accounts");
    expect(globalEn).toContain("Sign in");

    const appEn = renderToStaticMarkup(
      createElement(NotFoundView, { variant: "app", locale: "en" }),
    );
    expect(appEn).toContain("Page not found");
    expect(appEn).toContain("Bills to pay");
  });

  it("includes all 404 keys in common pt-BR and en dictionaries", () => {
    const keys = [
      "Erro 404",
      "Página não encontrada",
      "O endereço pode ter mudado, sido removido ou digitado com algum erro.",
      "Ir para o painel",
      "Voltar ao início",
      "Voltar à página anterior",
      "Atalhos úteis",
      "Mutano Contas — voltar ao início",
    ] as const;

    for (const key of keys) {
      expect(commonPt[key]).toBeTruthy();
      expect(commonEn[key]).toBeTruthy();
    }
  });
});

describe("NotFoundBackButton", () => {
  it("calls router.back() when browser history has entries", () => {
    vi.stubGlobal("window", { history: { length: 2 } });

    const tree = NotFoundBackButton({
      label: "Voltar à página anterior",
      fallbackHref: "/",
    }) as ReactElement<{ onClick?: () => void }>;

    tree.props.onClick?.();
    expect(routerMock.back).toHaveBeenCalledTimes(1);
    expect(routerMock.push).not.toHaveBeenCalled();
  });

  it("falls back to router.push() when opened directly with no history", () => {
    vi.stubGlobal("window", { history: { length: 1 } });

    const tree = NotFoundBackButton({
      label: "Voltar à página anterior",
      fallbackHref: "/painel",
    }) as ReactElement<{ onClick?: () => void }>;

    tree.props.onClick?.();
    expect(routerMock.push).toHaveBeenCalledWith("/painel");
    expect(routerMock.back).not.toHaveBeenCalled();
  });
});

describe("Next.js not-found route pages", () => {
  it("renders global and app not-found pages using server locale", async () => {
    localeMock.value = "en";

    const globalTree = await GlobalNotFoundPage();
    const globalHtml = renderToStaticMarkup(globalTree);
    expect(globalHtml).toContain("min-h-dvh");
    expect(globalHtml).toContain("Page not found");

    const appTree = await AppNotFoundPage();
    const appHtml = renderToStaticMarkup(appTree);
    expect(appHtml).not.toContain("min-h-dvh");
    expect(appHtml).toContain("Bills to pay");
  });
});
