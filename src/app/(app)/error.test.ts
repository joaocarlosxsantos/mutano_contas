import { createElement, type ReactElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({ locale: "pt-BR" as "pt-BR" | "en" }));

vi.mock("@/lib/i18n/context", () => ({ useLocale: () => state.locale }));
vi.mock("@/lib/i18n/use-translation", () => ({
  useTranslation: () => (key: string) => {
    if (state.locale === "en") {
      const map: Record<string, string> = {
        "Não foi possível carregar os dados": "Unable to load the data",
        "Tente novamente para recuperar esta tela.": "Try again to recover this screen.",
        "Tentar novamente": "Try again",
      };
      return map[key] ?? key;
    }
    return key;
  },
}));

import ErrorPage from "./error";

describe("App ErrorPage", () => {
  it("renders alert role and calls reset() when retry button is clicked", () => {
    const reset = vi.fn();
    state.locale = "pt-BR";

    const tree = ErrorPage({ error: new Error("boom"), reset }) as ReactElement<{
      children: ReactElement<{ onClick?: () => void }>[];
    }>;
    const html = renderToStaticMarkup(tree);

    expect(html).toContain('role="alert"');
    expect(html).toContain("Não foi possível carregar os dados");
    expect(html).toContain("Tentar novamente");

    const button = tree.props.children.find((child) => typeof child.props?.onClick === "function");
    expect(button).toBeDefined();
    button?.props.onClick?.();
    expect(reset).toHaveBeenCalledTimes(1);
  });

  it("renders translated copy in EN", () => {
    const reset = vi.fn();
    state.locale = "en";
    const html = renderToStaticMarkup(createElement(ErrorPage, { error: new Error("boom"), reset }));
    expect(html).toContain("Unable to load the data");
    expect(html).toContain("Try again");
  });

  it("does not expose error digest, code label, or internal message in rendered HTML", () => {
    const reset = vi.fn();
    state.locale = "pt-BR";
    const err = Object.assign(new Error("secret internal details"), {
      digest: "NEXT_1234",
    });

    const html = renderToStaticMarkup(createElement(ErrorPage, { error: err, reset }));
    expect(html).not.toContain("Código do erro:");
    expect(html).not.toContain("Error code:");
    expect(html).not.toContain("digest:");
    expect(html).not.toContain("NEXT_1234");
    expect(html).not.toContain("secret internal details");
  });
});
