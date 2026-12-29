import { readFileSync } from "node:fs";
import { join } from "node:path";
import { createElement, type ComponentType, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { I18nProvider } from "@/lib/i18n/context";
import { translatePlanning } from "@/lib/i18n/dictionaries/planning";
import { resolveSettingsSection, SETTINGS_SECTION_IDS } from "./settings-sections-model";

vi.mock("next/navigation", () => ({
  useRouter: () => ({ replace: vi.fn() }),
}));

import { SettingsSections } from "./settings-sections";

describe("settings sections", () => {
  it("resolves valid section ids and falls back to geral", () => {
    for (const id of SETTINGS_SECTION_IDS) {
      expect(resolveSettingsSection(id)).toBe(id);
    }
    expect(resolveSettingsSection(undefined)).toBe("geral");
    expect(resolveSettingsSection(null)).toBe("geral");
    expect(resolveSettingsSection("")).toBe("geral");
    expect(resolveSettingsSection("desconhecida")).toBe("geral");
  });

  it("renders accessible tablist, selects initialSection and applies t-panel-reveal", () => {
    const html = renderToStaticMarkup(
      createElement(SettingsSections, {
        ariaLabel: "Seções de configurações",
        initialSection: "conexoes",
        sections: [
          { id: "geral", label: "Geral", content: createElement("div", null, "Conteúdo Geral") },
          { id: "conexoes", label: "Conexões", content: createElement("div", null, "Conteúdo Conexões") },
          { id: "contas", label: "Contas & Categorias", content: createElement("div", null, "Conteúdo Contas") },
          { id: "dados", label: "Notificações & Dados", content: createElement("div", null, "Conteúdo Dados") },
        ],
      }),
    );

    expect(html).toContain('role="tablist"');
    expect(html).toContain('aria-label="Seções de configurações"');
    expect(html).toContain('role="tab"');
    expect(html).toContain("min-h-11");
    expect(html).toContain("cursor-pointer");
    expect(html).toContain("focus-visible:ring-2");
    expect(html).toContain('id="settings-tab-conexoes"');
    expect(html).toContain('aria-selected="true"');
    expect(html).toContain("t-panel-reveal");
    expect(html).toContain("Conteúdo Conexões");
    expect(html).not.toContain("Conteúdo Geral");
    expect(html).not.toContain("Conteúdo Contas");
    expect(html).not.toContain("Conteúdo Dados");
  });

  it("keeps settings-sections-model server-safe and imported directly by page.tsx", () => {
    const modelSource = readFileSync(join(__dirname, "settings-sections-model.ts"), "utf8");
    const pageSource = readFileSync(join(__dirname, "page.tsx"), "utf8");

    expect(modelSource).not.toMatch(/["']use client["']/);
    expect(pageSource).toMatch(/import\s+\{[^}]*\bresolveSettingsSection\b[^}]*\}\s+from\s+["']\.\/settings-sections-model["']/);
    expect(pageSource).not.toMatch(/import\s+\{[^}]*\bresolveSettingsSection\b[^}]*\}\s+from\s+["']\.\/settings-sections["']/);
  });

  it("includes compact Idioma e tema card with LanguageToggle, ThemeToggle and i18n keys", () => {
    const pageSource = readFileSync(join(__dirname, "page.tsx"), "utf8");

    expect(pageSource).toContain("<LanguageToggle />");
    expect(pageSource).toContain("<ThemeToggle />");
    expect(pageSource).toContain('translatePlanning(locale, "Idioma e tema")');
    expect(pageSource).not.toContain("Idioma / Language");

    for (const key of [
      "Idioma e tema",
      "Escolha o idioma e a aparência do aplicativo.",
      "Idioma",
      "Tema",
      "Alterne entre claro e escuro.",
    ]) {
      expect(translatePlanning("pt-BR", key)).toBe(key);
      expect(translatePlanning("en", key)).not.toBe(key);
    }
  });

  it("includes anchor ids with scroll-mt-20 on Conexões cards", () => {
    const pageSource = readFileSync(join(__dirname, "page.tsx"), "utf8");
    for (const id of ["open-finance", "telegram", "mcp", "apple-pay"]) {
      expect(pageSource).toMatch(new RegExp(`<Card[^>]*id="${id}"[^>]*scroll-mt-20`));
    }
  });

  it("renders accessible loading state when active section content is deferred", () => {
    const html = renderToStaticMarkup(
      createElement(SettingsSections, {
        ariaLabel: "Seções de configurações",
        initialSection: "conexoes",
        sections: [
          { id: "geral", label: "Geral", content: null },
          { id: "conexoes", label: "Conexões", content: null },
          { id: "contas", label: "Contas & Categorias", content: null },
          { id: "dados", label: "Notificações & Dados", content: null },
        ],
      }),
    );

    expect(html).toContain('role="status"');
    expect(html).toContain('aria-busy="true"');
    expect(html).toContain("Carregando seção…");

    const enHtml = renderToStaticMarkup(
      createElement(
        I18nProvider as ComponentType<{ locale: "pt-BR" | "en"; children?: ReactNode }>,
        { locale: "en" },
        createElement(SettingsSections, {
          ariaLabel: "Settings sections",
          initialSection: "conexoes",
          sections: [
            { id: "geral", label: "General", content: null },
            { id: "conexoes", label: "Connections", content: null },
            { id: "contas", label: "Accounts & Categories", content: null },
            { id: "dados", label: "Notifications & Data", content: null },
          ],
        }),
      ),
    );

    expect(enHtml).toContain('role="status"');
    expect(enHtml).toContain("Loading section…");
    expect(enHtml).not.toContain("Carregando seção…");
  });
});
