"use client";

import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { Bookmark, Search, X } from "lucide-react";
import { useCallback, useState, useSyncExternalStore } from "react";
import { cn } from "@/lib/cn";
import { useLocale } from "@/lib/i18n/context";
import { getActivityDict } from "@/lib/i18n/dictionaries/activity";
import type { PlainCategory } from "./types";

export const SAVED_FILTERS_STORAGE_KEY_PREFIX = "fin-lancamentos-saved-filters";
const SAVED_FILTERS_CHANGE_EVENT = "fin-lancamentos-saved-filters-change";
export const KNOWN_FILTER_KEYS = ["q", "kind", "nature", "cat", "acc", "accountId"] as const;
const PRESERVED_PERIOD_KEYS = ["m", "from", "to"] as const;
const MAX_SAVED_FILTERS = 20;
const MAX_FILTER_NAME_LENGTH = 40;
const MAX_QUERY_VALUE_LENGTH = 200;
const MAX_ID_VALUE_LENGTH = 120;
const UNSAFE_URL_PREFIX_RE = /^(?:[a-z][a-z0-9+.-]*:|\/\/|\/)/i;
const SAFE_TOKEN_RE = /^[^\s\x00-\x1f]+$/;

export interface SavedFilter {
  id: string;
  name: string;
  query: string;
}

const EMPTY_SAVED_FILTERS: readonly SavedFilter[] = [];

let cachedStorageKey: string | null = null;
let cachedRawValue: string | null = null;
let cachedSnapshot: readonly SavedFilter[] = EMPTY_SAVED_FILTERS;

export function savedFiltersStorageKey(userId?: string): string {
  const trimmed = userId?.trim();
  return trimmed
    ? `${SAVED_FILTERS_STORAGE_KEY_PREFIX}:${trimmed}`
    : SAVED_FILTERS_STORAGE_KEY_PREFIX;
}

export function sanitizeFilterQuery(raw: unknown): string {
  if (typeof raw !== "string") return "";
  const trimmed = raw.trim();
  if (!trimmed) return "";
  if (
    UNSAFE_URL_PREFIX_RE.test(trimmed) ||
    trimmed.includes("\r") ||
    trimmed.includes("\n")
  ) {
    return "";
  }

  const candidate = trimmed.startsWith("?") ? trimmed.slice(1) : trimmed;
  if (!candidate || UNSAFE_URL_PREFIX_RE.test(candidate)) return "";

  const parsed = new URLSearchParams(candidate);
  const clean = new URLSearchParams();

  for (const key of KNOWN_FILTER_KEYS) {
    const rawValue = parsed.get(key);
    if (rawValue === null) continue;
    const value = rawValue.trim();
    if (!value) continue;

    if (key === "kind") {
      if (value === "INCOME" || value === "EXPENSE") clean.set(key, value);
      continue;
    }
    if (key === "nature") {
      if (value === "FIXED" || value === "VARIABLE") clean.set(key, value);
      continue;
    }
    if (key === "q") {
      clean.set(key, value.slice(0, MAX_QUERY_VALUE_LENGTH));
      continue;
    }
    if (
      value.length <= MAX_ID_VALUE_LENGTH &&
      SAFE_TOKEN_RE.test(value) &&
      !value.includes("://")
    ) {
      clean.set(key, value);
    }
  }

  return clean.toString();
}

export function parseSavedFilters(raw: string | null): SavedFilter[] {
  if (!raw) return [];
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return [];
  }
  if (!Array.isArray(parsed)) return [];

  const result: SavedFilter[] = [];
  const seenIds = new Set<string>();

  for (const entry of parsed) {
    if (result.length >= MAX_SAVED_FILTERS) break;
    if (!entry || typeof entry !== "object") continue;

    const record = entry as Record<string, unknown>;
    const name =
      typeof record.name === "string"
        ? record.name.trim().slice(0, MAX_FILTER_NAME_LENGTH)
        : "";
    const query = sanitizeFilterQuery(record.query);
    if (!name || !query) continue;

    const rawId = typeof record.id === "string" ? record.id.trim().slice(0, 80) : "";
    const id = rawId || `${name.toLowerCase()}::${query}`;
    if (seenIds.has(id)) continue;

    seenIds.add(id);
    result.push({ id, name, query });
  }

  return result;
}

export function buildSavedFilterHref(
  pathname: string,
  currentParams: URLSearchParams | string,
  savedQuery: string,
): string {
  const safePath =
    typeof pathname === "string" &&
    pathname.startsWith("/") &&
    !pathname.startsWith("//") &&
    !pathname.includes("://")
      ? pathname
      : "/lancamentos";

  const existing =
    typeof currentParams === "string"
      ? new URLSearchParams(currentParams)
      : new URLSearchParams(currentParams.toString());

  const next = new URLSearchParams();
  for (const key of PRESERVED_PERIOD_KEYS) {
    const value = existing.get(key)?.trim();
    if (value) next.set(key, value);
  }

  const sanitized = sanitizeFilterQuery(savedQuery);
  if (sanitized) {
    const filterParams = new URLSearchParams(sanitized);
    for (const [key, value] of filterParams.entries()) {
      next.set(key, value);
    }
  }

  const qs = next.toString();
  return qs ? `${safePath}?${qs}` : safePath;
}

function readSavedFiltersServerSnapshot(): readonly SavedFilter[] {
  return EMPTY_SAVED_FILTERS;
}

function readSavedFiltersSnapshot(storageKey: string): readonly SavedFilter[] {
  if (typeof window === "undefined") return EMPTY_SAVED_FILTERS;
  let raw: string | null = null;
  try {
    raw = window.localStorage.getItem(storageKey);
  } catch {
    return EMPTY_SAVED_FILTERS;
  }

  if (storageKey === cachedStorageKey && raw === cachedRawValue) {
    return cachedSnapshot;
  }

  cachedStorageKey = storageKey;
  cachedRawValue = raw;
  cachedSnapshot = parseSavedFilters(raw);
  return cachedSnapshot;
}

function subscribeSavedFilters(storageKey: string, listener: () => void) {
  if (typeof window === "undefined") return () => {};
  const onStorage = (event: StorageEvent) => {
    if (event.key === null || event.key === storageKey) {
      listener();
    }
  };
  window.addEventListener("storage", onStorage);
  window.addEventListener(SAVED_FILTERS_CHANGE_EVENT, listener);
  return () => {
    window.removeEventListener("storage", onStorage);
    window.removeEventListener(SAVED_FILTERS_CHANGE_EVENT, listener);
  };
}

function writeSavedFilters(storageKey: string, next: SavedFilter[]): boolean {
  if (typeof window === "undefined") return false;
  let saved = false;
  try {
    window.localStorage.setItem(storageKey, JSON.stringify(next));
    saved = true;
  } catch {
    saved = false;
  }
  cachedStorageKey = null;
  cachedRawValue = null;
  if (saved) {
    window.dispatchEvent(new Event(SAVED_FILTERS_CHANGE_EVENT));
  }
  return saved;
}

export function trySaveSavedFilter(
  storageKey: string,
  name: string,
  rawQuery: string,
): { filters: SavedFilter[]; saved: boolean } {
  const cleanName = name.trim().slice(0, MAX_FILTER_NAME_LENGTH);
  const cleanQuery = sanitizeFilterQuery(rawQuery);
  const current = [...readSavedFiltersSnapshot(storageKey)];
  if (!cleanName || !cleanQuery) return { filters: current, saved: false };

  const normalizedName = cleanName.toLocaleLowerCase();
  const existingIndex = current.findIndex(
    (item) => item.name.toLocaleLowerCase() === normalizedName,
  );

  let next: SavedFilter[];
  if (existingIndex >= 0) {
    next = current.map((item, idx) =>
      idx === existingIndex ? { ...item, name: cleanName, query: cleanQuery } : item,
    );
  } else {
    const id = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
    next = [...current, { id, name: cleanName, query: cleanQuery }].slice(-MAX_SAVED_FILTERS);
  }

  const saved = writeSavedFilters(storageKey, next);
  return { filters: saved ? next : current, saved };
}

export function saveSavedFilter(
  storageKey: string,
  name: string,
  rawQuery: string,
): SavedFilter[] {
  return trySaveSavedFilter(storageKey, name, rawQuery).filters;
}

export function removeSavedFilter(storageKey: string, id: string): SavedFilter[] {
  const current = [...readSavedFiltersSnapshot(storageKey)];
  const next = current.filter((item) => item.id !== id);
  writeSavedFilters(storageKey, next);
  return next;
}

export function Filters({
  categories,
  accounts,
  userId,
}: {
  categories: PlainCategory[];
  accounts: Array<{ id: string; name: string; type: string }>;
  userId?: string;
}) {
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const locale = useLocale();
  const dict = getActivityDict(locale);
  const paramQ = params.get("q") ?? "";
  const [q, setQ] = useState(paramQ);
  const [syncedQ, setSyncedQ] = useState(paramQ);
  const [isSavingFilter, setIsSavingFilter] = useState(false);
  const [filterName, setFilterName] = useState("");
  const [saveError, setSaveError] = useState(false);

  if (paramQ !== syncedQ) {
    setSyncedQ(paramQ);
    setQ(paramQ);
  }

  const storageKey = savedFiltersStorageKey(userId);
  const subscribe = useCallback(
    (listener: () => void) => subscribeSavedFilters(storageKey, listener),
    [storageKey],
  );
  const getSnapshot = useCallback(
    () => readSavedFiltersSnapshot(storageKey),
    [storageKey],
  );
  const savedFilters = useSyncExternalStore(
    subscribe,
    getSnapshot,
    readSavedFiltersServerSnapshot,
  );

  function update(key: string, value: string) {
    const sp = new URLSearchParams(params.toString());
    if (key === "acc") sp.delete("accountId");
    if (value) sp.set(key, value);
    else sp.delete(key);
    router.push(`${pathname}?${sp.toString()}`);
  }

  const kind = params.get("kind") ?? "";
  const nature = params.get("nature") ?? "";
  const cat = params.get("cat") ?? "";
  const acc = params.get("acc") ?? "";
  const selectedAccount = params.get("accountId") || (acc !== "CARD" && acc !== "OTHER" ? acc : "");
  const activeFilterQuery = sanitizeFilterQuery(params.toString());
  const hasFilters = Boolean(kind || nature || cat || acc || selectedAccount || params.get("q"));
  const canSaveFilter = Boolean(activeFilterQuery);

  function handleSaveSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!canSaveFilter) return;
    const trimmed = filterName.trim();
    if (!trimmed) return;
    const result = trySaveSavedFilter(storageKey, trimmed, activeFilterQuery);
    if (!result.saved) {
      setSaveError(true);
      return;
    }
    setSaveError(false);
    setFilterName("");
    setIsSavingFilter(false);
  }

  function handleApplySavedFilter(query: string) {
    const href = buildSavedFilterHref(pathname, params, query);
    router.push(href);
  }

  return (
    <div className="card flex flex-wrap items-center gap-2 p-2.5">
      <form
        onSubmit={(e) => {
          e.preventDefault();
          update("q", q.trim());
        }}
        className="relative min-w-0 basis-full sm:basis-44 sm:flex-1"
      >
        <Search className="muted pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2" />
        <input aria-label={dict["Buscar descrição..."]}
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder={dict["Buscar descrição..."]}
          className="min-h-12 min-w-0 max-w-full text-base! input-base h-12 py-0 pl-8 text-base md:h-8 md:min-h-8 md:text-xs"
        />
      </form>

      <Chip active={kind === "EXPENSE"} onClick={() => update("kind", kind === "EXPENSE" ? "" : "EXPENSE")}>
        {dict["Só saídas"]}
      </Chip>
      <Chip active={kind === "INCOME"} onClick={() => update("kind", kind === "INCOME" ? "" : "INCOME")}>
        {dict["Só entradas"]}
      </Chip>
      <Chip active={nature === "FIXED"} onClick={() => update("nature", nature === "FIXED" ? "" : "FIXED")}>
        {dict["Fixos"]}
      </Chip>
      <Chip
        active={nature === "VARIABLE"}
        onClick={() => update("nature", nature === "VARIABLE" ? "" : "VARIABLE")}
      >
        {dict["Variáveis"]}
      </Chip>

      <span className="mx-0.5 hidden h-4 w-px bg-[var(--border)] sm:inline-block" aria-hidden />

      <Chip active={acc === "OTHER"} onClick={() => update("acc", acc === "OTHER" ? "" : "OTHER")}>
        {dict["Sem cartão"]}
      </Chip>
      <Chip active={acc === "CARD"} onClick={() => update("acc", acc === "CARD" ? "" : "CARD")}>
        {dict["Cartão"]}
      </Chip>

      <select aria-label={dict["Filtrar por conta"]} value={selectedAccount} onChange={(e) => update("acc", e.target.value)} className="input-base min-h-12 max-w-full cursor-pointer text-base md:min-h-8 md:text-xs">
        <option value="">{dict["Todas as contas"]}</option>
        {accounts.map((account) => <option key={account.id} value={account.id}>{account.name}{account.type === "INVESTMENT" ? dict[" · Investimento"] : ""}</option>)}
      </select>

      <select
        value={cat}
        onChange={(e) => update("cat", e.target.value)}
        aria-label={dict["Filtrar por categoria"]}
        className="min-h-12 min-w-0 max-w-full text-base! input-base h-12 w-auto max-w-full cursor-pointer py-0 text-base md:h-8 md:min-h-8 md:text-xs"
      >
        <option value="">{dict["Todas as categorias"]}</option>
        <option value="NONE">{dict["Sem categoria"]}</option>
        {categories.map((c) => (
          <option key={c.id} value={c.id}>
            {c.name}
          </option>
        ))}
      </select>

      {canSaveFilter ? (
        isSavingFilter ? (
          <form onSubmit={handleSaveSubmit} className="flex flex-wrap items-center gap-1.5">
            <input
              type="text"
              value={filterName}
              onChange={(e) => {
                setFilterName(e.target.value);
                if (saveError) setSaveError(false);
              }}
              onKeyDown={(e) => {
                if (e.key === "Escape") {
                  setIsSavingFilter(false);
                  setFilterName("");
                  setSaveError(false);
                }
              }}
              maxLength={MAX_FILTER_NAME_LENGTH}
              aria-label={dict["Nome do filtro"]}
              placeholder={dict["Ex.: Mercado no cartão"]}
              autoFocus
              className="input-base min-h-11 h-11 w-44 py-0 text-base md:h-8 md:min-h-8 md:text-xs"
            />
            <button
              type="submit"
              disabled={!filterName.trim()}
              className="min-h-11 min-w-11 inline-flex h-11 cursor-pointer items-center rounded-[var(--radius-button)] border border-[var(--text-brand)] bg-[var(--color-save-soft)] px-3 text-sm font-medium text-[var(--text-brand)] disabled:cursor-not-allowed disabled:opacity-50 md:h-8 md:px-2.5 md:text-xs"
            >
              {dict["Salvar"]}
            </button>
            <button
              type="button"
              onClick={() => {
                setIsSavingFilter(false);
                setFilterName("");
                setSaveError(false);
              }}
              className="min-h-11 min-w-11 muted inline-flex h-11 cursor-pointer items-center rounded-[var(--radius-button)] px-2.5 text-sm hover:bg-[var(--surface-2)] md:h-8 md:px-2 md:text-xs"
            >
              {dict["Cancelar"]}
            </button>
            {saveError ? (
              <p role="alert" className="w-full text-xs text-[var(--text-out)]">
                {dict["Não foi possível salvar o filtro neste navegador."]}
              </p>
            ) : null}
          </form>
        ) : (
          <button
            type="button"
            onClick={() => {
              setSaveError(false);
              setIsSavingFilter(true);
            }}
            className="min-h-11 min-w-11 inline-flex h-11 cursor-pointer items-center gap-1 rounded-[var(--radius-button)] border border-[var(--border)] px-3 text-sm font-medium text-[var(--text-muted)] transition-colors hover:bg-[var(--surface-2)] md:h-8 md:px-2.5 md:text-xs"
          >
            <Bookmark className="size-3.5" aria-hidden="true" />
            {dict["Salvar filtro"]}
          </button>
        )
      ) : null}

      {hasFilters ? (
        <button
          type="button"
          onClick={() => {
            setQ("");
            setIsSavingFilter(false);
            setFilterName("");
            setSaveError(false);
            router.push(pathname);
          }}
          className="min-h-11 min-w-11 muted inline-flex h-11 cursor-pointer items-center gap-1 rounded-[var(--radius-button)] px-3 text-sm hover:bg-[var(--surface-2)] md:h-8 md:px-2 md:text-xs"
        >
          <X className="size-3" />
          {dict["Limpar"]}
        </button>
      ) : null}

      {savedFilters.length > 0 ? (
        <div
          role="group"
          aria-label={dict["Filtros salvos"]}
          className="mt-0.5 flex w-full flex-wrap items-center gap-1.5 border-t border-[var(--border)] pt-2"
        >
          <span className="muted text-xs font-medium">{dict["Filtros salvos"]}:</span>
          {savedFilters.map((filter) => (
            <SavedFilterChip
              key={filter.id}
              filter={filter}
              active={activeFilterQuery === filter.query}
              removeLabel={`${dict["Remover filtro salvo "]}${filter.name}`}
              onApply={() => handleApplySavedFilter(filter.query)}
              onRemove={() => removeSavedFilter(storageKey, filter.id)}
            />
          ))}
        </div>
      ) : null}
    </div>
  );
}

export function SavedFilterChip({
  filter,
  active,
  removeLabel,
  onApply,
  onRemove,
}: {
  filter: SavedFilter;
  active: boolean;
  removeLabel: string;
  onApply: () => void;
  onRemove: () => void;
}) {
  return (
    <span
      className={cn(
        "inline-flex max-w-full min-w-0 items-center overflow-hidden rounded-[var(--radius-button)] border transition-colors",
        active
          ? "border-[var(--text-brand)] bg-[var(--color-save-soft)] text-[var(--text-brand)]"
          : "border-[var(--border)] text-[var(--text-muted)]",
      )}
    >
      <button
        type="button"
        aria-pressed={active}
        title={filter.name}
        onClick={onApply}
        className="min-h-11 min-w-0 cursor-pointer truncate px-3 text-sm font-medium hover:bg-[var(--surface-2)] md:h-7 md:min-h-7 md:px-2.5 md:text-xs"
      >
        {filter.name}
      </button>
      <button
        type="button"
        aria-label={removeLabel}
        onClick={onRemove}
        className="min-h-11 min-w-9 inline-flex shrink-0 cursor-pointer items-center justify-center border-l border-[var(--border)] px-2 hover:bg-[var(--surface-2)] md:h-7 md:min-h-7 md:min-w-7 md:px-1.5"
      >
        <X className="size-3" aria-hidden="true" />
      </button>
    </span>
  );
}

function Chip({
  active,
  onClick,
  children,
}: {
  active: boolean;
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={["min-h-11 min-w-11", cn(
        "h-11 cursor-pointer rounded-[var(--radius-button)] border px-3 text-sm font-medium transition-colors md:h-8 md:px-2.5 md:text-xs",
        active
          ? "border-[var(--text-brand)] bg-[var(--color-save-soft)] text-[var(--text-brand)]"
          : "border-[var(--border)] hover:bg-[var(--surface-2)] text-[var(--text-muted)]",
      )].filter(Boolean).join(" ")}
    >
      {children}
    </button>
  );
}
