"use client";

import {
  useCallback,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { usePathname, useRouter } from "next/navigation";
import {
  CornerDownLeft,
  Eye,
  EyeOff,
  Plus,
  Search,
  UserRound,
  type LucideIcon,
} from "lucide-react";
import type { Locale } from "@/lib/i18n/config";
import { useLocale } from "@/lib/i18n/context";
import { getComponentsTranslator } from "@/lib/i18n/dictionaries/components";
import { cn } from "@/lib/cn";
import { canUseCapability, type UsageProfile } from "@/lib/usage-profile";
import { useUsageProfile } from "@/components/usage-profile";
import {
  getNavigationSections,
  isDestinationActive,
} from "@/components/navigation-model";
import { useHideValues } from "@/components/privacy-values";
import { Sheet, useSheetClose, type SheetCloseFn } from "@/components/sheet";
import { Input } from "@/components/ui/field";

export const OPEN_COMMAND_PALETTE_EVENT = "fin-open-command-palette";
export const OPEN_QUICK_ENTRY_EVENT = "fin-open-quick-entry";
export const OPEN_MODAL_DIALOG_SELECTOR =
  'dialog[open], [role="dialog"][aria-modal="true"]:not(dialog), [role="alertdialog"][aria-modal="true"]:not(dialog)';

export function hasOpenModalDialog(
  doc: Pick<Document, "querySelector"> | null = typeof document !== "undefined"
    ? document
    : null,
): boolean {
  if (!doc) return false;
  return doc.querySelector(OPEN_MODAL_DIALOG_SELECTOR) !== null;
}

export type CommandPaletteItem =
  | {
      id: string;
      kind: "route";
      href: string;
      label: string;
      groupId: string;
      groupLabel: string;
      icon: LucideIcon;
      keywords?: string[];
    }
  | {
      id: "action:new-transaction" | "action:toggle-privacy";
      kind: "action";
      label: string;
      groupId: "quick-actions";
      groupLabel: string;
      icon: LucideIcon;
      keywords?: string[];
    };

export function normalizeSearchText(value: string): string {
  return value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .trim();
}

export function isCommandPaletteShortcut(event: {
  key: string;
  ctrlKey: boolean;
  metaKey: boolean;
  altKey: boolean;
  shiftKey?: boolean;
  repeat?: boolean;
}): boolean {
  if (event.repeat) return false;
  if (event.altKey || event.shiftKey) return false;
  if (event.ctrlKey === event.metaKey) return false;
  return event.key.toLowerCase() === "k";
}

export function attachCommandPaletteListeners(params: {
  win: Pick<Window, "addEventListener" | "removeEventListener">;
  doc: Pick<Document, "querySelector"> | null;
  isOpen: () => boolean;
  open: () => void;
  close: () => void;
}): () => void {
  const { win, doc, isOpen, open, close } = params;

  function onKeyDown(event: KeyboardEvent) {
    if (
      event.repeat &&
      isCommandPaletteShortcut({
        key: event.key,
        ctrlKey: event.ctrlKey,
        metaKey: event.metaKey,
        altKey: event.altKey,
        shiftKey: event.shiftKey,
        repeat: false,
      })
    ) {
      event.preventDefault();
      return;
    }

    if (!isCommandPaletteShortcut(event)) return;

    if (isOpen()) {
      event.preventDefault();
      event.stopPropagation();
      close();
      return;
    }

    if (hasOpenModalDialog(doc)) {
      event.preventDefault();
      return;
    }

    event.preventDefault();
    event.stopPropagation();
    open();
  }

  function onOpenEvent() {
    if (isOpen() || hasOpenModalDialog(doc)) return;
    open();
  }

  win.addEventListener("keydown", onKeyDown as EventListener, true);
  win.addEventListener(OPEN_COMMAND_PALETTE_EVENT, onOpenEvent);
  return () => {
    win.removeEventListener("keydown", onKeyDown as EventListener, true);
    win.removeEventListener(OPEN_COMMAND_PALETTE_EVENT, onOpenEvent);
  };
}

export function handleCommandPaletteInputKeyDown(params: {
  event: {
    key: string;
    repeat?: boolean;
    isComposing?: boolean;
    nativeEvent?: { isComposing?: boolean };
    preventDefault: () => void;
  };
  itemCount: number;
  activeIndex: number;
  hasActiveItem: boolean;
  onSelectIndex: (nextIndex: number) => void;
  onExecuteActive: () => void;
}): void {
  const {
    event,
    itemCount,
    activeIndex,
    hasActiveItem,
    onSelectIndex,
    onExecuteActive,
  } = params;

  const isComposing = Boolean(
    event.isComposing || event.nativeEvent?.isComposing,
  );

  if (
    event.key === "ArrowDown" ||
    event.key === "ArrowUp" ||
    event.key === "Home" ||
    event.key === "End"
  ) {
    if (itemCount === 0 || isComposing) return;
    event.preventDefault();
    onSelectIndex(getNextCommandIndex(activeIndex, itemCount, event.key));
    return;
  }

  if (event.key === "Enter" && hasActiveItem) {
    if (event.repeat || isComposing) {
      return;
    }
    event.preventDefault();
    onExecuteActive();
  }
}

export function getNextCommandIndex(
  currentIndex: number,
  count: number,
  key: string,
): number {
  if (count <= 0) return -1;
  if (key === "ArrowDown") {
    return currentIndex < 0 ? 0 : (currentIndex + 1) % count;
  }
  if (key === "ArrowUp") {
    return currentIndex < 0 ? count - 1 : (currentIndex - 1 + count) % count;
  }
  if (key === "Home") return 0;
  if (key === "End") return count - 1;
  return currentIndex;
}

export function buildCommandPaletteItems(params: {
  profile: UsageProfile;
  locale: Locale;
  valuesHidden: boolean;
}): CommandPaletteItem[] {
  const { profile, locale, valuesHidden } = params;
  const t = getComponentsTranslator(locale);
  const quickActionsLabel = t("Ações rápidas");
  const items: CommandPaletteItem[] = [];

  if (canUseCapability(profile, "manual-entry")) {
    items.push({
      id: "action:new-transaction",
      kind: "action",
      label: t("Novo lançamento"),
      groupId: "quick-actions",
      groupLabel: quickActionsLabel,
      icon: Plus,
      keywords: [
        "novo lancamento",
        "lancar",
        "despesa",
        "receita",
        "transferencia",
        "new transaction",
        "add expense",
        "income",
      ],
    });
  }

  items.push({
    id: "action:toggle-privacy",
    kind: "action",
    label: valuesHidden ? t("Mostrar valores") : t("Ocultar valores"),
    groupId: "quick-actions",
    groupLabel: quickActionsLabel,
    icon: valuesHidden ? Eye : EyeOff,
    keywords: [
      "ocultar valores",
      "mostrar valores",
      "esconder",
      "privacidade",
      "discreto",
      "hide values",
      "show values",
      "privacy",
    ],
  });

  const sections = getNavigationSections(profile, "desktop", locale);
  for (const section of sections) {
    for (const navItem of section.items) {
      items.push({
        id: `route:${navItem.href}`,
        kind: "route",
        href: navItem.href,
        label: navItem.label,
        groupId: `nav:${section.id}`,
        groupLabel: section.label,
        icon: navItem.icon,
        keywords: [navItem.href.replace(/^\//, "").replace(/-/g, " ")],
      });
    }
  }

  items.push({
    id: "route:/usuario",
    kind: "route",
    href: "/usuario",
    label: t("Minha conta"),
    groupId: "nav:account",
    groupLabel: t("Navegação"),
    icon: UserRound,
    keywords: ["usuario", "perfil", "conta", "my account", "profile"],
  });

  return items;
}

export function filterCommandItems(
  items: CommandPaletteItem[],
  query: string,
): CommandPaletteItem[] {
  const normalizedQuery = normalizeSearchText(query);
  if (!normalizedQuery) return items;

  const tokens = normalizedQuery.split(/\s+/).filter(Boolean);
  return items.filter((item) => {
    const haystack = normalizeSearchText(
      [item.label, item.groupLabel, ...(item.keywords ?? [])].join(" "),
    );
    return tokens.every((token) => haystack.includes(token));
  });
}

const noopSubscribe = () => () => {};

function getIsMacSnapshot(): boolean {
  if (typeof navigator === "undefined") return false;
  return /mac|iphone|ipad|ipod/i.test(navigator.platform || navigator.userAgent);
}

function getIsMacServerSnapshot(): boolean {
  return false;
}

export function CommandPaletteTrigger({
  mobileOnly = false,
}: {
  mobileOnly?: boolean;
}) {
  const locale = useLocale();
  const t = getComponentsTranslator(locale);
  const isMac = useSyncExternalStore(
    noopSubscribe,
    getIsMacSnapshot,
    getIsMacServerSnapshot,
  );
  const label = t("Abrir paleta de comandos");

  const openPalette = () => {
    if (typeof window !== "undefined") {
      window.dispatchEvent(new Event(OPEN_COMMAND_PALETTE_EVENT));
    }
  };

  if (mobileOnly) {
    return (
      <button
        type="button"
        onClick={openPalette}
        aria-haspopup="dialog"
        aria-label={label}
        title={label}
        className="flex min-h-11 min-w-11 size-11 cursor-pointer items-center justify-center rounded-xl border border-[var(--border)] bg-[var(--surface)] transition-colors hover:bg-[var(--surface-2)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--acento)] lg:hidden"
      >
        <Search aria-hidden="true" className="size-5" />
      </button>
    );
  }

  return (
    <button
      type="button"
      onClick={openPalette}
      aria-haspopup="dialog"
      aria-label={label}
      title={label}
      className="hidden min-h-11 cursor-pointer items-center gap-2 rounded-xl border border-[var(--border)] bg-[var(--surface)] px-3 text-sm text-[var(--text-muted)] transition-colors hover:bg-[var(--surface-2)] hover:text-[var(--text)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--acento)] lg:inline-flex"
    >
      <Search aria-hidden="true" className="size-4 shrink-0" />
      <span>{t("Paleta de comandos")}</span>
      <kbd className="rounded-md border border-[var(--line-strong)] bg-[var(--surface-2)] px-1.5 py-0.5 font-mono text-[11px] text-[var(--text-muted)]">
        {isMac ? "⌘K" : "Ctrl K"}
      </kbd>
    </button>
  );
}

export function CommandPaletteDialogBody({
  onRegisterClose,
  initialQuery = "",
}: {
  onRegisterClose?: (close: SheetCloseFn | null) => void;
  initialQuery?: string;
}) {
  const locale = useLocale();
  const t = getComponentsTranslator(locale);
  const profile = useUsageProfile();
  const pathname = usePathname();
  const router = useRouter();
  const { hidden: valuesHidden, toggle: toggleValues } = useHideValues();
  const closeSheet = useSheetClose();

  const listboxId = useId();
  const optionIdPrefix = useId();
  const [query, setQuery] = useState(initialQuery);
  const [activeIndex, setActiveIndex] = useState(0);
  const optionRefs = useRef<Array<HTMLButtonElement | null>>([]);

  useEffect(() => {
    onRegisterClose?.(closeSheet);
    return () => {
      onRegisterClose?.(null);
    };
  }, [closeSheet, onRegisterClose]);

  const allItems = useMemo(
    () => buildCommandPaletteItems({ profile, locale, valuesHidden }),
    [profile, locale, valuesHidden],
  );

  const filteredItems = useMemo(
    () => filterCommandItems(allItems, query),
    [allItems, query],
  );

  const safeActiveIndex =
    filteredItems.length === 0
      ? -1
      : Math.min(Math.max(activeIndex, 0), filteredItems.length - 1);

  const activeItem =
    safeActiveIndex >= 0 ? filteredItems[safeActiveIndex] : null;

  useEffect(() => {
    if (safeActiveIndex < 0) return;
    optionRefs.current[safeActiveIndex]?.scrollIntoView?.({
      block: "nearest",
    });
  }, [safeActiveIndex]);

  const groupedItems = useMemo(() => {
    const groups: Array<{
      id: string;
      label: string;
      entries: Array<{ item: CommandPaletteItem; flatIndex: number }>;
    }> = [];
    const byId = new Map<string, (typeof groups)[number]>();

    filteredItems.forEach((item, flatIndex) => {
      let group = byId.get(item.groupId);
      if (!group) {
        group = { id: item.groupId, label: item.groupLabel, entries: [] };
        byId.set(item.groupId, group);
        groups.push(group);
      }
      group.entries.push({ item, flatIndex });
    });

    return groups;
  }, [filteredItems]);

  const executeItem = useCallback(
    (item: CommandPaletteItem) => {
      if (item.kind === "route") {
        const consumedHistory = closeSheet({ navigateBack: false });
        if (consumedHistory) {
          router.replace(item.href);
        } else {
          router.push(item.href);
        }
        return;
      }

      if (item.id === "action:toggle-privacy") {
        toggleValues();
        closeSheet();
        return;
      }

      if (item.id === "action:new-transaction") {
        closeSheet({ navigateBack: false });
        if (typeof window !== "undefined") {
          window.dispatchEvent(new Event(OPEN_QUICK_ENTRY_EVENT));
        }
      }
    },
    [closeSheet, router, toggleValues],
  );

  const hasResults = filteredItems.length > 0;

  function onInputKeyDown(event: React.KeyboardEvent<HTMLInputElement>) {
    handleCommandPaletteInputKeyDown({
      event,
      itemCount: filteredItems.length,
      activeIndex: safeActiveIndex,
      hasActiveItem: Boolean(activeItem),
      onSelectIndex: setActiveIndex,
      onExecuteActive: () => {
        if (activeItem) {
          executeItem(activeItem);
        }
      },
    });
  }

  return (
    <div className="space-y-3">
      <div className="relative">
        <Search
          aria-hidden="true"
          className="pointer-events-none absolute top-1/2 left-3.5 size-4 -translate-y-1/2 text-[var(--text-muted)]"
        />
        <Input
          type="search"
          data-autofocus
          role="combobox"
          aria-autocomplete="list"
          aria-expanded={hasResults}
          aria-controls={hasResults ? listboxId : undefined}
          aria-activedescendant={
            activeItem ? `${optionIdPrefix}-${activeItem.id}` : undefined
          }
          aria-label={t("Buscar telas e ações rápidas")}
          placeholder={t("Buscar tela ou ação…")}
          value={query}
          onChange={(event) => {
            setQuery(event.target.value);
            setActiveIndex(0);
          }}
          onKeyDown={onInputKeyDown}
          className="min-h-11 pl-10"
        />
      </div>

      {filteredItems.length === 0 ? (
        <p
          role="status"
          aria-live="polite"
          className="py-8 text-center text-sm text-[var(--text-muted)]"
        >
          {t("Nenhum resultado encontrado.")}
        </p>
      ) : (
        <div
          id={listboxId}
          role="listbox"
          aria-label={t("Resultados da paleta de comandos")}
          className="max-h-[52dvh] space-y-4 overflow-y-auto pr-1"
        >
          {groupedItems.map((group) => {
            const headingId = `${optionIdPrefix}-group-${group.id}`;
            return (
              <div
                key={group.id}
                role="group"
                aria-labelledby={headingId}
                className="space-y-1"
              >
                <p
                  id={headingId}
                  className="px-2.5 text-xs font-semibold text-[var(--text-muted)]"
                >
                  {group.label}
                </p>
                {group.entries.map(({ item, flatIndex }) => {
                  const Icon = item.icon;
                  const isActive = flatIndex === safeActiveIndex;
                  const isCurrentRoute =
                    item.kind === "route" &&
                    isDestinationActive(pathname, item.href);

                  return (
                    <button
                      key={item.id}
                      ref={(node) => {
                        optionRefs.current[flatIndex] = node;
                      }}
                      id={`${optionIdPrefix}-${item.id}`}
                      type="button"
                      role="option"
                      tabIndex={-1}
                      aria-selected={isActive}
                      onMouseEnter={() => setActiveIndex(flatIndex)}
                      onClick={() => executeItem(item)}
                      className={cn(
                        "flex min-h-11 w-full cursor-pointer items-center justify-between gap-3 rounded-xl px-3 py-2 text-left text-sm transition-colors motion-reduce:transition-none",
                        isActive
                          ? "bg-[var(--surface-2)] font-medium text-[var(--text)] ring-1 ring-[var(--acento)]/40"
                          : "text-[var(--text-muted)] hover:bg-[var(--surface-2)] hover:text-[var(--text)]",
                      )}
                    >
                      <span className="flex min-w-0 items-center gap-3">
                        <Icon
                          aria-hidden="true"
                          className="size-4 shrink-0"
                          strokeWidth={1.75}
                        />
                        <span className="truncate">{item.label}</span>
                      </span>
                      <span className="flex shrink-0 items-center gap-2 text-xs text-[var(--text-muted)]">
                        {isCurrentRoute ? (
                          <span className="rounded-md bg-[var(--surface-3)] px-1.5 py-0.5 text-[11px]">
                            {t("Atual")}
                          </span>
                        ) : null}
                        {isActive ? (
                          <CornerDownLeft
                            aria-hidden="true"
                            className="size-3.5 text-[var(--text-muted)]"
                          />
                        ) : null}
                      </span>
                    </button>
                  );
                })}
              </div>
            );
          })}
        </div>
      )}

      <div
        aria-hidden="true"
        className="hidden items-center justify-between border-t border-[var(--line)] pt-2.5 text-xs text-[var(--text-muted)] sm:flex"
      >
        <span className="flex items-center gap-3">
          <span>
            <kbd className="rounded border border-[var(--line-strong)] bg-[var(--surface-2)] px-1.5 py-0.5 font-mono text-[11px]">
              ↑↓
            </kbd>{" "}
            {t("Navegar")}
          </span>
          <span>
            <kbd className="rounded border border-[var(--line-strong)] bg-[var(--surface-2)] px-1.5 py-0.5 font-mono text-[11px]">
              Enter
            </kbd>{" "}
            {t("Executar")}
          </span>
        </span>
        <span>
          <kbd className="rounded border border-[var(--line-strong)] bg-[var(--surface-2)] px-1.5 py-0.5 font-mono text-[11px]">
            Esc
          </kbd>{" "}
          {t("Fechar")}
        </span>
      </div>
    </div>
  );
}

export function CommandPalette() {
  const locale = useLocale();
  const t = getComponentsTranslator(locale);
  const [open, setOpen] = useState(false);
  const openRef = useRef(open);
  const closeSheetRef = useRef<SheetCloseFn | null>(null);

  useEffect(() => {
    openRef.current = open;
  }, [open]);

  const registerClose = useCallback((close: SheetCloseFn | null) => {
    closeSheetRef.current = close;
  }, []);

  useEffect(() => {
    return attachCommandPaletteListeners({
      win: window,
      doc: document,
      isOpen: () => openRef.current,
      open: () => setOpen(true),
      close: () => {
        if (closeSheetRef.current) {
          closeSheetRef.current();
        } else {
          setOpen(false);
        }
      },
    });
  }, []);

  if (!open) return null;

  return (
    <Sheet
      title={t("Paleta de comandos")}
      maxWidth="lg"
      onClose={() => setOpen(false)}
    >
      <CommandPaletteDialogBody onRegisterClose={registerClose} />
    </Sheet>
  );
}
