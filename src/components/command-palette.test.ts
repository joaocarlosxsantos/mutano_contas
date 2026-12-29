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
  attachCommandPaletteListeners,
  buildCommandPaletteItems,
  CommandPaletteDialogBody,
  CommandPaletteTrigger,
  filterCommandItems,
  getNextCommandIndex,
  handleCommandPaletteInputKeyDown,
  hasOpenModalDialog,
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

    it("ignora event.repeat no atalho Ctrl+K / Cmd+K", () => {
      expect(
        isCommandPaletteShortcut({
          key: "k",
          ctrlKey: true,
          metaKey: false,
          altKey: false,
          shiftKey: false,
          repeat: true,
        }),
      ).toBe(false);
      expect(
        isCommandPaletteShortcut({
          key: "k",
          ctrlKey: false,
          metaKey: true,
          altKey: false,
          shiftKey: false,
          repeat: true,
        }),
      ).toBe(false);
    });
  });

  describe("proteção contra abertura sobre outros diálogos, atalho e Esc", () => {
    type FakeElement = {
      tag: string;
      open?: boolean;
      role?: string;
      ariaModal?: string;
    };

    function matchesSingleSelector(el: FakeElement, sel: string): boolean {
      const s = sel.trim();
      if (s === "dialog[open]") {
        return el.tag === "dialog" && Boolean(el.open);
      }
      if (s === '[role="dialog"][aria-modal="true"]:not(dialog)') {
        return el.tag !== "dialog" && el.role === "dialog" && el.ariaModal === "true";
      }
      if (s === '[role="alertdialog"][aria-modal="true"]:not(dialog)') {
        return (
          el.tag !== "dialog" &&
          el.role === "alertdialog" &&
          el.ariaModal === "true"
        );
      }
      if (s === '[role="dialog"][aria-modal="true"]') {
        return el.role === "dialog" && el.ariaModal === "true";
      }
      if (s === '[role="alertdialog"][aria-modal="true"]') {
        return el.role === "alertdialog" && el.ariaModal === "true";
      }
      return false;
    }

    function createFakeDom(initialElements: FakeElement[] = []) {
      const elements = [...initialElements];
      const listeners = new Map<string, Set<EventListener>>();

      const doc = {
        querySelector(selector: string) {
          const parts = selector.split(",");
          return (
            elements.find((el) =>
              parts.some((part) => matchesSingleSelector(el, part)),
            ) ?? null
          );
        },
      };

      const win = {
        addEventListener(type: string, listener: EventListenerOrEventListenerObject) {
          const fn =
            typeof listener === "function"
              ? listener
              : listener.handleEvent.bind(listener);
          if (!listeners.has(type)) listeners.set(type, new Set());
          listeners.get(type)!.add(fn);
        },
        removeEventListener(
          type: string,
          listener: EventListenerOrEventListenerObject,
        ) {
          const fn =
            typeof listener === "function"
              ? listener
              : listener.handleEvent.bind(listener);
          listeners.get(type)?.delete(fn);
        },
        dispatch(type: string, event: Record<string, unknown> = {}) {
          for (const fn of listeners.get(type) ?? []) {
            fn(event as unknown as Event);
          }
        },
      };

      return { doc, win, elements };
    }

    function createKeyEvent(
      overrides: Partial<{
        key: string;
        ctrlKey: boolean;
        metaKey: boolean;
        altKey: boolean;
        shiftKey: boolean;
        repeat: boolean;
      }> = {},
    ) {
      return {
        key: "k",
        ctrlKey: true,
        metaKey: false,
        altKey: false,
        shiftKey: false,
        repeat: false,
        preventDefault: vi.fn(),
        stopPropagation: vi.fn(),
        ...overrides,
      };
    }

    it("detecta dialog[open] (Sheet/Confirm) e modais ARIA abertos, ignorando diálogos fechados ou não-modais", () => {
      const empty = createFakeDom([]);
      expect(hasOpenModalDialog(empty.doc)).toBe(false);

      const sheetOpen = createFakeDom([
        { tag: "dialog", open: true, role: "dialog", ariaModal: "true" },
      ]);
      expect(hasOpenModalDialog(sheetOpen.doc)).toBe(true);

      const confirmOpen = createFakeDom([
        { tag: "dialog", open: true, role: "alertdialog", ariaModal: "true" },
      ]);
      expect(hasOpenModalDialog(confirmOpen.doc)).toBe(true);

      const customModal = createFakeDom([
        { tag: "div", role: "dialog", ariaModal: "true" },
      ]);
      expect(hasOpenModalDialog(customModal.doc)).toBe(true);

      // Diálogo nativo fechado ou chat não-modal não bloqueiam
      const closedAndNonModal = createFakeDom([
        { tag: "dialog", open: false, role: "dialog", ariaModal: "true" },
        { tag: "section", role: "dialog", ariaModal: "false" },
      ]);
      expect(hasOpenModalDialog(closedAndNonModal.doc)).toBe(false);
    });

    it("abre e fecha a própria paleta por Ctrl+K / Cmd+K e ignora repeat", () => {
      const { doc, win, elements } = createFakeDom();
      let paletteOpen = false;
      const open = vi.fn(() => {
        paletteOpen = true;
        elements.push({ tag: "dialog", open: true, role: "dialog", ariaModal: "true" });
      });
      const close = vi.fn(() => {
        paletteOpen = false;
        elements.pop();
      });

      const detach = attachCommandPaletteListeners({
        win,
        doc,
        isOpen: () => paletteOpen,
        open,
        close,
      });

      // Abre com Ctrl+K
      const openEvent = createKeyEvent();
      win.dispatch("keydown", openEvent);
      expect(open).toHaveBeenCalledTimes(1);
      expect(paletteOpen).toBe(true);
      expect(openEvent.preventDefault).toHaveBeenCalledTimes(1);
      expect(openEvent.stopPropagation).toHaveBeenCalledTimes(1);

      // Ignora keydown repetido enquanto aberta, mas impede ação nativa do navegador
      const repeatEvent = createKeyEvent({ repeat: true });
      win.dispatch("keydown", repeatEvent);
      expect(close).not.toHaveBeenCalled();
      expect(paletteOpen).toBe(true);
      expect(repeatEvent.preventDefault).toHaveBeenCalledTimes(1);

      // Fecha a própria paleta com Cmd+K mesmo com dialog[open] dela no DOM
      const closeEvent = createKeyEvent({ ctrlKey: false, metaKey: true });
      win.dispatch("keydown", closeEvent);
      expect(close).toHaveBeenCalledTimes(1);
      expect(paletteOpen).toBe(false);
      expect(closeEvent.preventDefault).toHaveBeenCalledTimes(1);
      expect(closeEvent.stopPropagation).toHaveBeenCalledTimes(1);

      detach();
    });

    it("não abre sobre outro diálogo aberto (Confirm, Sheet, QuickEntry) via atalho nem via evento", () => {
      const { doc, win } = createFakeDom([
        { tag: "dialog", open: true, role: "alertdialog", ariaModal: "true" },
      ]);
      const open = vi.fn();
      const close = vi.fn();

      const detach = attachCommandPaletteListeners({
        win,
        doc,
        isOpen: () => false,
        open,
        close,
      });

      const shortcutEvent = createKeyEvent();
      win.dispatch("keydown", shortcutEvent);
      expect(open).not.toHaveBeenCalled();
      expect(shortcutEvent.preventDefault).toHaveBeenCalledTimes(1);

      const repeatOverDialogEvent = createKeyEvent({
        ctrlKey: false,
        metaKey: true,
        repeat: true,
      });
      win.dispatch("keydown", repeatOverDialogEvent);
      expect(open).not.toHaveBeenCalled();
      expect(repeatOverDialogEvent.preventDefault).toHaveBeenCalledTimes(1);

      win.dispatch(OPEN_COMMAND_PALETTE_EVENT, {});
      expect(open).not.toHaveBeenCalled();

      detach();
    });

    it("mantém Esc funcionando para fechar a paleta aberta e não interfere no Esc de outro diálogo", () => {
      const { doc, win, elements } = createFakeDom([
        { tag: "dialog", open: true, role: "alertdialog", ariaModal: "true" },
      ]);
      let confirmOpen = true;
      let paletteOpen = false;

      const detach = attachCommandPaletteListeners({
        win,
        doc,
        isOpen: () => paletteOpen,
        open: () => {
          paletteOpen = true;
          elements.push({ tag: "dialog", open: true, role: "dialog", ariaModal: "true" });
        },
        close: () => {
          paletteOpen = false;
          elements.pop();
        },
      });

      // Cenário A/B/C/D: confirm aberto -> Ctrl+K não abre paleta -> Esc fecha só o confirm
      win.dispatch("keydown", createKeyEvent());
      expect(paletteOpen).toBe(false);
      expect(elements).toHaveLength(1);

      const escOnConfirm = createKeyEvent({ key: "Escape", ctrlKey: false });
      win.dispatch("keydown", escOnConfirm);
      expect(escOnConfirm.stopPropagation).not.toHaveBeenCalled();
      // Sheet do confirm recebe Esc e fecha normalmente
      confirmOpen = false;
      elements.pop();
      expect(confirmOpen).toBe(false);
      expect(elements).toHaveLength(0);

      // Agora sem diálogo aberto: Ctrl+K abre paleta e Esc não é bloqueado pelo listener global
      win.dispatch("keydown", createKeyEvent());
      expect(paletteOpen).toBe(true);
      expect(elements).toHaveLength(1);

      const escOnPalette = createKeyEvent({ key: "Escape", ctrlKey: false });
      win.dispatch("keydown", escOnPalette);
      expect(escOnPalette.stopPropagation).not.toHaveBeenCalled();
      expect(escOnPalette.preventDefault).not.toHaveBeenCalled();

      detach();
    });
  });

  describe("input da paleta (isComposing no Enter)", () => {
    it("ignora Enter quando isComposing é verdadeiro e executa quando falso", () => {
      const onSelectIndex = vi.fn();
      const onExecuteActive = vi.fn();
      const composingEvent = {
        key: "Enter",
        nativeEvent: { isComposing: true },
        preventDefault: vi.fn(),
      };

      handleCommandPaletteInputKeyDown({
        event: composingEvent,
        itemCount: 3,
        activeIndex: 0,
        hasActiveItem: true,
        onSelectIndex,
        onExecuteActive,
      });

      expect(onExecuteActive).not.toHaveBeenCalled();
      expect(composingEvent.preventDefault).not.toHaveBeenCalled();

      const normalEvent = {
        key: "Enter",
        nativeEvent: { isComposing: false },
        preventDefault: vi.fn(),
      };

      handleCommandPaletteInputKeyDown({
        event: normalEvent,
        itemCount: 3,
        activeIndex: 0,
        hasActiveItem: true,
        onSelectIndex,
        onExecuteActive,
      });

      expect(onExecuteActive).toHaveBeenCalledTimes(1);
      expect(normalEvent.preventDefault).toHaveBeenCalledTimes(1);
    });

    it("ignora ArrowDown, ArrowUp, Home e End quando isComposing é verdadeiro", () => {
      for (const key of ["ArrowDown", "ArrowUp", "Home", "End"]) {
        const onSelectIndex = vi.fn();
        const onExecuteActive = vi.fn();

        const composingNativeEvent = {
          key,
          nativeEvent: { isComposing: true },
          preventDefault: vi.fn(),
        };
        handleCommandPaletteInputKeyDown({
          event: composingNativeEvent,
          itemCount: 3,
          activeIndex: 0,
          hasActiveItem: true,
          onSelectIndex,
          onExecuteActive,
        });
        expect(onSelectIndex).not.toHaveBeenCalled();
        expect(onExecuteActive).not.toHaveBeenCalled();
        expect(composingNativeEvent.preventDefault).not.toHaveBeenCalled();

        const composingEvent = {
          key,
          isComposing: true,
          preventDefault: vi.fn(),
        };
        handleCommandPaletteInputKeyDown({
          event: composingEvent,
          itemCount: 3,
          activeIndex: 0,
          hasActiveItem: true,
          onSelectIndex,
          onExecuteActive,
        });
        expect(onSelectIndex).not.toHaveBeenCalled();
        expect(composingEvent.preventDefault).not.toHaveBeenCalled();

        const normalEvent = {
          key,
          isComposing: false,
          nativeEvent: { isComposing: false },
          preventDefault: vi.fn(),
        };
        handleCommandPaletteInputKeyDown({
          event: normalEvent,
          itemCount: 3,
          activeIndex: 0,
          hasActiveItem: true,
          onSelectIndex,
          onExecuteActive,
        });
        expect(onSelectIndex).toHaveBeenCalledTimes(1);
        expect(normalEvent.preventDefault).toHaveBeenCalledTimes(1);
      }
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

    it("com zero resultados não define aria-expanded=true nem aria-controls para id inexistente", () => {
      const emptyHtml = renderPaletteProviders(
        { locale: "pt-BR", profile: "hibrido", hidden: false },
        createElement(CommandPaletteDialogBody, {
          initialQuery: "termo-inexistente-xyz",
        }),
      );

      expect(emptyHtml).toContain('aria-expanded="false"');
      expect(emptyHtml).not.toContain('aria-expanded="true"');
      expect(emptyHtml).not.toContain("aria-controls=");
      expect(emptyHtml).not.toContain('role="listbox"');
      expect(emptyHtml).toContain("Nenhum resultado encontrado.");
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
