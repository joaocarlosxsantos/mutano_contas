import { readFileSync } from "node:fs";
import { join } from "node:path";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { resolveSettingsSection, SETTINGS_SECTION_IDS } from "./settings-sections-model";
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
});
