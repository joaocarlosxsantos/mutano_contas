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
        "Código do erro:": "Error code:",
      };
      return map[key] ?? key;
    }
    return key;
  },
}));

import ErrorPage, { formatSafeErrorReference } from "./error";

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

  it("displays digest reference and hides error.message when error.digest is present", () => {
    const reset = vi.fn();
    state.locale = "pt-BR";
    const err = Object.assign(new Error("secret internal details"), {
      digest: "NEXT_1234-abc_XYZ",
    });

    expect(formatSafeErrorReference(err)).toBe("digest:NEXT_1234-abc_XYZ");

    const html = renderToStaticMarkup(createElement(ErrorPage, { error: err, reset }));
    expect(html).toContain("Código do erro:");
    expect(html).toContain("digest:NEXT_1234-abc_XYZ");
    expect(html).not.toContain("secret internal details");
  });

  it("sanitizes URLs, emails, and 4+ digit numbers on client-side errors without digest", () => {
    const reset = vi.fn();
    state.locale = "en";
    const err = new TypeError(
      "Failed fetch https://api.example.com/v1/user for alice@example.com id 987654"
    );

    const ref = formatSafeErrorReference(err);
    expect(ref).toBe("TypeError: Failed fetch [url] for [email] id [num]");

    const html = renderToStaticMarkup(createElement(ErrorPage, { error: err, reset }));
    expect(html).toContain("Error code:");
    expect(html).toContain("TypeError: Failed fetch [url] for [email] id [num]");
    expect(html).not.toContain("alice@example.com");
    expect(html).not.toContain("987654");
    expect(html).not.toContain("api.example.com");
  });

  it("returns only safeName when message contains sensitive keywords", () => {
    const cases = [
      "postgres://user:pass@localhost:5432/db",
      "SELECT * FROM users WHERE id = 1",
      "Authorization: Bearer abc123",
      "Invalid token provided",
      "Missing secret key",
    ];

    for (const msg of cases) {
      const err = new Error(msg);
      expect(formatSafeErrorReference(err)).toBe("Error");
    }
  });

  it("masks formatted CPF and phone numbers", () => {
    const err = new Error("Cliente 123.456.789-00 tel (11) 98765-4321 falhou");
    const ref = formatSafeErrorReference(err);
    expect(ref).toBe("Error: Cliente [num] tel [num] falhou");
    expect(ref).not.toContain("123.456.789-00");
    expect(ref).not.toContain("98765-4321");
  });
});
