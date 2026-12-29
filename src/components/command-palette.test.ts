import { readFileSync } from "node:fs";
import { createElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import type { Locale } from "@/lib/i18n/config";
import { I18nProvider } from "@/lib/i18n/context";
import { UsageProfileProvider } from "@/components/usage-profile";
import { PrivacyValuesContext } from "@/components/privacy-values";
import { getNavigationSections } from "@/components/navigation-model";
import { Sheet } from "@/components/sheet";
import {
  buildCommandPaletteItems,
  CommandPaletteDialogBody,
  CommandPaletteTrigger,
  filterCommandItems,
  getNextCommandIndex,
  isCommandPaletteShortcut,
  normalizeSearchText,
  OPEN_COMMAND_PALETTE_EVENT,
  OPEN_QUICK_ENTRY_EVENT,
} from "./command-palette";

vi.mock("next/navigation", () => ({
  useRouter: () => ({
    push: vi.fn(),
    replace: vi.fn(),
    refresh: vi.fn(),
  }),
  usePathname: () => "/painel",
}));

function renderPaletteProviders(
  options: {
    locale?: Locale;
    profile?: "hibrido" | "manual" | "integracao_total";
    hidden?: boolean;
  },
  ...children: ReactNode[]
) {
  const { locale = "pt-BR", profile = "hibrido", hidden = false } = options;
  return renderToStaticMarkup(
    createElement(
      I18nProvider,
      { locale } as Parameters<typeof I18nProvider>[0],
      createElement(
        UsageProfileProvider,
        { profile } as Parameters<typeof UsageProfileProvider>[0],
        createElement(
          PrivacyValuesContext.Provider,
          {
            value: {
              hidden,
              hydrated: true,
              toggle: () => {},
              setHidden: () => {},
            },
          } as Parameters<typeof PrivacyValuesContext.Provider>[0],
          ...children,
        ),
      ),
    ),
  );
}

describe("command-palette", () => {
  describe("atalho global Ctrl+K / Cmd+K", () => {
    it("reconhece Ctrl+K e Cmd+K em maiúsculas ou minúsculas e rejeita combinações inválidas", () => {
      expect(
        isCommandPaletteShortcut({
          key: "k",
          ctrlKey: true,
          metaKey: false,
          altKey: false,
          shiftKey: false,
        }),
      ).toBe(true);
      expect(
        isCommandPaletteShortcut({
          key: "K",
          ctrlKey: false,
          metaKey: true,
          altKey: false,
          shiftKey: false,
        }),
      ).toBe(true);

      // Rejeita sem modificador, com ambos, com Alt/Shift ou outra tecla
      expect(
        isCommandPaletteShortcut({
          key: "k",
          ctrlKey: false,
          metaKey: false,
          altKey: false,
          shiftKey: false,
        }),
      ).toBe(false);
      expect(
        isCommandPaletteShortcut({
          key: "k",
          ctrlKey: true,
          metaKey: true,
          altKey: false,
          shiftKey: false,
        }),
      ).toBe(false);
      expect(
        isCommandPaletteShortcut({
          key: "k",
          ctrlKey: true,
          metaKey: false,
          altKey: true,
          shiftKey: false,
        }),
      ).toBe(false);
      expect(
        isCommandPaletteShortcut({
          key: "k",
          ctrlKey: true,
          metaKey: false,
          altKey: false,
          shiftKey: true,
        }),
      ).toBe(false);
      expect(
        isCommandPaletteShortcut({
          key: "p",
          ctrlKey: true,
          metaKey: false,
          altKey: false,
          shiftKey: false,
        }),
      ).toBe(false);
    });
  });

  describe("catálogo e filtro ignorando maiúsculas e acentos", () => {
    it("reaproveita todas as rotas do menu lateral e respeita o perfil de uso", () => {
      const hybridItems = buildCommandPaletteItems({
        profile: "hibrido",
        locale: "pt-BR",
        valuesHidden: false,
      });
      const sidebarRoutes = getNavigationSections("hibrido", "desktop", "pt-BR")
        .flatMap((section) => section.items.map((item) => item.href));

      const paletteRoutes = hybridItems
        .filter((item) => item.kind === "route")
        .map((item) => item.href);

      for (const href of sidebarRoutes) {
        expect(paletteRoutes).toContain(href);
      }
      expect(hybridItems.some((item) => item.id === "action:new-transaction")).toBe(true);
      expect(hybridItems.some((item) => item.id === "action:toggle-privacy")).toBe(true);

      const autoOnlyItems = buildCommandPaletteItems({
        profile: "integracao_total",
        locale: "pt-BR",
        valuesHidden: true,
      });
      expect(autoOnlyItems.some((item) => item.id === "action:new-transaction")).toBe(false);
      expect(
        autoOnlyItems.some((item) => item.kind === "route" && item.href === "/importar"),
      ).toBe(false);
      expect(
        autoOnlyItems.find((item) => item.id === "action:toggle-privacy")?.label,
      ).toBe("Mostrar valores");
    });

    it("filtra rotas e ações rápidas ignorando maiúsculas e acentos em PT-BR e EN", () => {
      expect(normalizeSearchText("  Lançamentos / Orçamento  ")).toBe(
        "lancamentos / orcamento",
      );

      const ptItems = buildCommandPaletteItems({
        profile: "hibrido",
        locale: "pt-BR",
        valuesHidden: false,
      });

      const lancamentos = filterCommandItems(ptItems, "LANCAMENTOS");
      expect(lancamentos.some((item) => item.id === "route:/lancamentos")).toBe(true);

      const novoLancamento = filterCommandItems(ptItems, "novo lancamento");
      expect(novoLancamento.map((item) => item.id)).toContain("action:new-transaction");

      const ocultar = filterCommandItems(ptItems, "OCULTAR VALORES");
      expect(ocultar.map((item) => item.id)).toContain("action:toggle-privacy");

      const orcamento = filterCommandItems(ptItems, "orcamento");
      expect(orcamento.map((item) => item.id)).toContain("route:/orcamento");

      const projecoes = filterCommandItems(ptItems, "PROJECOES");
      expect(projecoes.map((item) => item.id)).toContain("route:/projecoes");

      expect(filterCommandItems(ptItems, "termo-inexistente-xyz")).toHaveLength(0);

      // Mesmo quando valores já estão ocultos, buscar "ocultar" continua encontrando a ação
      const hiddenItems = buildCommandPaletteItems({
        profile: "hibrido",
        locale: "pt-BR",
        valuesHidden: true,
      });
      expect(
        filterCommandItems(hiddenItems, "ocultar").map((item) => item.id),
      ).toContain("action:toggle-privacy");

      // Inglês
      const enItems = buildCommandPaletteItems({
        profile: "hibrido",
        locale: "en",
        valuesHidden: false,
      });
      expect(
        filterCommandItems(enItems, "new transaction").map((item) => item.id),
      ).toContain("action:new-transaction");
      expect(
        filterCommandItems(enItems, "hide values").map((item) => item.id),
      ).toContain("action:toggle-privacy");
      expect(
        filterCommandItems(enItems, "transactions").map((item) => item.id),
      ).toContain("route:/lancamentos");
    });
  });

  describe("navegação por setas", () => {
    it("faz wrap em ArrowDown/ArrowUp e suporta Home/End e lista vazia", () => {
      expect(getNextCommandIndex(0, 5, "ArrowDown")).toBe(1);
      expect(getNextCommandIndex(4, 5, "ArrowDown")).toBe(0);
      expect(getNextCommandIndex(0, 5, "ArrowUp")).toBe(4);
      expect(getNextCommandIndex(2, 5, "ArrowUp")).toBe(1);
      expect(getNextCommandIndex(3, 5, "Home")).toBe(0);
      expect(getNextCommandIndex(1, 5, "End")).toBe(4);
      expect(getNextCommandIndex(0, 0, "ArrowDown")).toBe(-1);
    });
  });

  describe("semântica acessível, triggers mobile/desktop e i18n", () => {
    it("renderiza dialog acessível com combobox, listbox, opções e autofocus em PT-BR e EN", () => {
      const htmlPt = renderPaletteProviders(
        { locale: "pt-BR", profile: "hibrido", hidden: false },
        createElement(
          Sheet,
          { title: "Paleta de comandos", onClose: () => {} },
          createElement(CommandPaletteDialogBody),
        ),
      );

      expect(htmlPt).toContain("<dialog");
      expect(htmlPt).toContain('role="dialog"');
      expect(htmlPt).toContain('aria-modal="true"');
      expect(htmlPt).toContain('role="combobox"');
      expect(htmlPt).toContain('data-autofocus="true"');
      expect(htmlPt).toContain('aria-label="Buscar telas e ações rápidas"');
      expect(htmlPt).toContain('role="listbox"');
      expect(htmlPt).toContain('role="option"');
      expect(htmlPt).toContain('aria-selected="true"');
      expect(htmlPt).toContain("Novo lançamento");
      expect(htmlPt).toContain("Ocultar valores");
      expect(htmlPt).toContain("Lançamentos");

      const htmlEn = renderPaletteProviders(
        { locale: "en", profile: "hibrido", hidden: true },
        createElement(
          Sheet,
          { title: "Command palette", onClose: () => {} },
          createElement(CommandPaletteDialogBody),
        ),
      );

      expect(htmlEn).toContain('aria-label="Search pages and quick actions"');
      expect(htmlEn).toContain("New transaction");
      expect(htmlEn).toContain("Show values");
      expect(htmlEn).toContain("Transactions");
    });

    it("renderiza gatilho acessível no mobile e no desktop", () => {
      const mobilePt = renderPaletteProviders(
        { locale: "pt-BR" },
        createElement(CommandPaletteTrigger, { mobileOnly: true }),
      );
      expect(mobilePt).toContain('aria-haspopup="dialog"');
      expect(mobilePt).toContain('aria-label="Abrir paleta de comandos"');
      expect(mobilePt).toContain("min-h-11 min-w-11");
      expect(mobilePt).toContain("lg:hidden");

      const desktopEn = renderPaletteProviders(
        { locale: "en" },
        createElement(CommandPaletteTrigger),
      );
      expect(desktopEn).toContain('aria-label="Open command palette"');
      expect(desktopEn).toContain("Command palette");
      expect(desktopEn).toContain("Ctrl K");
      expect(desktopEn).toContain("hidden");
      expect(desktopEn).toContain("lg:inline-flex");
    });

    it("integra CommandPalette e gatilhos no layout (app) e no sidebar", () => {
      const layoutSource = readFileSync("src/app/(app)/layout.tsx", "utf8");
      const sidebarSource = readFileSync("src/components/sidebar.tsx", "utf8");

      expect(layoutSource).toContain("<CommandPalette />");
      expect(layoutSource).toContain("<CommandPaletteTrigger />");
      expect(sidebarSource).toContain("<CommandPaletteTrigger mobileOnly />");
      expect(sidebarSource).toContain("OPEN_QUICK_ENTRY_EVENT");
      expect(OPEN_COMMAND_PALETTE_EVENT).toBe("fin-open-command-palette");
      expect(OPEN_QUICK_ENTRY_EVENT).toBe("fin-open-quick-entry");
    });
  });
});
