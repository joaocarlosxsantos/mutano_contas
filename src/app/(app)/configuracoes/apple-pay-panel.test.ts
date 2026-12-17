import { readFileSync } from "node:fs";
import { join } from "node:path";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { ApplePayPanel, resolveAppleShortcutUrl } from "./apple-pay-panel";

describe("resolveAppleShortcutUrl", () => {
  it("aceita apenas URLs https:// válidas", () => {
    expect(resolveAppleShortcutUrl("https://www.icloud.com/shortcuts/abc123")).toBe(
      "https://www.icloud.com/shortcuts/abc123",
    );
    expect(resolveAppleShortcutUrl("  https://www.icloud.com/shortcuts/xyz  ")).toBe(
      "https://www.icloud.com/shortcuts/xyz",
    );
    expect(resolveAppleShortcutUrl("http://www.icloud.com/shortcuts/abc123")).toBeNull();
    expect(resolveAppleShortcutUrl("javascript:alert(1)")).toBeNull();
    expect(resolveAppleShortcutUrl("não-é-url")).toBeNull();
    expect(resolveAppleShortcutUrl("")).toBeNull();
    expect(resolveAppleShortcutUrl(undefined)).toBeNull();
  });
});

describe("ApplePayPanel", () => {
  it("renderiza explicação multicartão, vídeo e link ativo quando shortcutUrl https:// é fornecida", () => {
    const html = renderToStaticMarkup(
      createElement(ApplePayPanel, {
        shortcutUrl: "https://www.icloud.com/shortcuts/mutano-apple-pay",
      }),
    );

    expect(html).toContain("O que faz");
    expect(html).toContain("Por que usar");
    expect(html).toContain("Como configurar");
    expect(html).toContain("Adicionar Atalho no iPhone");
    expect(html).toContain('href="https://www.icloud.com/shortcuts/mutano-apple-pay"');
    expect(html).toContain("um ou vários cartões");
    expect(html).toContain("últimos 4 dígitos");
    expect(html).toContain("Contas &amp; Categorias");
    expect(html).toContain("Itaú 4321");
    expect(html).toContain('src="/onboarding/v-apple-pay.mp4?v=2"');
    expect(html).not.toContain("NEXT_PUBLIC_APPLE_SHORTCUT_URL");
  });

  it("renderiza botão desabilitado e instrução amigável sem jargão técnico quando não há URL configurada", () => {
    const html = renderToStaticMarkup(
      createElement(ApplePayPanel, {
        shortcutUrl: "",
      }),
    );

    expect(html).toContain("Adicionar Atalho no iPhone");
    expect(html).toContain("disabled");
    expect(html).toContain("app Atalhos");
    expect(html).not.toContain("NEXT_PUBLIC_APPLE_SHORTCUT_URL");
    expect(html).not.toContain("docs/iphone-apple-pay-atalho.md");
    expect(html).not.toContain("/api/external/ingest");
  });

  it("usa o link iCloud oficial como padrão quando shortcutUrl não é informado", () => {
    const html = renderToStaticMarkup(createElement(ApplePayPanel));

    expect(html).toContain("Adicionar Atalho no iPhone");
    expect(html).toContain(
      'href="https://www.icloud.com/shortcuts/de5242516fbc4511b8c360c9aecd9472"',
    );
    expect(html).not.toContain("disabled");
  });

  it("está integrado na seção conexoes de configuracoes/page.tsx", () => {
    const pageSource = readFileSync(
      join(process.cwd(), "src/app/(app)/configuracoes/page.tsx"),
      "utf8",
    );
    expect(pageSource).toContain('import { ApplePayPanel } from "./apple-pay-panel"');
    expect(pageSource).toContain("<ApplePayPanel />");
  });
});
