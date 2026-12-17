"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useSyncExternalStore,
  type ReactNode,
} from "react";
import { Eye, EyeOff } from "lucide-react";
import { useLocale } from "@/lib/i18n/context";
import { getComponentsTranslator } from "@/lib/i18n/dictionaries/components";

export const HIDE_VALUES_STORAGE_KEY = "fin-hide-values";
const HIDE_VALUES_CHANGE_EVENT = "fin-hide-values-change";

export interface HideValuesContextValue {
  hidden: boolean;
  hydrated: boolean;
  toggle: () => void;
  setHidden: (next: boolean) => void;
}

const DEFAULT_CONTEXT: HideValuesContextValue = {
  hidden: false,
  hydrated: false,
  toggle: () => {},
  setHidden: () => {},
};

export const PrivacyValuesContext = createContext<HideValuesContextValue>(DEFAULT_CONTEXT);

const noopSubscribe = () => () => {};

function subscribeHideValues(listener: () => void) {
  if (typeof window === "undefined") return () => {};
  const onStorage = (event: StorageEvent) => {
    if (event.key === null || event.key === HIDE_VALUES_STORAGE_KEY) {
      listener();
    }
  };
  window.addEventListener("storage", onStorage);
  window.addEventListener(HIDE_VALUES_CHANGE_EVENT, listener);
  return () => {
    window.removeEventListener("storage", onStorage);
    window.removeEventListener(HIDE_VALUES_CHANGE_EVENT, listener);
  };
}

function readHideValuesSnapshot(): boolean {
  if (typeof window === "undefined") return false;
  try {
    return window.localStorage.getItem(HIDE_VALUES_STORAGE_KEY) === "1";
  } catch {
    return false;
  }
}

function readServerSnapshot(): boolean {
  return false;
}

export function PrivacyValuesProvider({ children }: { children: ReactNode }) {
  const hidden = useSyncExternalStore(
    subscribeHideValues,
    readHideValuesSnapshot,
    readServerSnapshot,
  );
  const hydrated = useSyncExternalStore(
    noopSubscribe,
    () => true,
    () => false,
  );

  useEffect(() => {
    if (typeof document === "undefined") return;
    document.documentElement.classList.toggle("hide-values", hidden);
  }, [hidden]);

  const setHidden = useCallback((next: boolean) => {
    if (typeof window !== "undefined") {
      try {
        window.localStorage.setItem(HIDE_VALUES_STORAGE_KEY, next ? "1" : "0");
      } catch {
        /* Storage may be unavailable. */
      }
      if (typeof document !== "undefined") {
        document.documentElement.classList.toggle("hide-values", next);
      }
      window.dispatchEvent(new Event(HIDE_VALUES_CHANGE_EVENT));
    }
  }, []);

  const toggle = useCallback(() => {
    setHidden(!readHideValuesSnapshot());
  }, [setHidden]);

  const value = useMemo<HideValuesContextValue>(
    () => ({ hidden, hydrated, toggle, setHidden }),
    [hidden, hydrated, toggle, setHidden],
  );

  return (
    <PrivacyValuesContext.Provider value={value}>
      {children}
    </PrivacyValuesContext.Provider>
  );
}

export function useHideValues(): HideValuesContextValue {
  return useContext(PrivacyValuesContext);
}

export function PrivacyToggle({ mobileOnly = false }: { mobileOnly?: boolean }) {
  const locale = useLocale();
  const t = getComponentsTranslator(locale);
  const { hidden, toggle } = useHideValues();
  const label = hidden ? t("Mostrar valores") : t("Ocultar valores");

  return (
    <button
      type="button"
      onClick={toggle}
      aria-pressed={hidden}
      aria-label={label}
      title={label}
      className={`min-h-11 min-w-11 size-11 cursor-pointer items-center justify-center rounded-xl border border-[var(--border)] bg-[var(--surface)] transition-colors hover:bg-[var(--surface-2)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--acento)] ${mobileOnly ? "flex lg:hidden" : "hidden lg:inline-flex"}`}
    >
      {hidden ? (
        <EyeOff aria-hidden="true" className="size-5" />
      ) : (
        <Eye aria-hidden="true" className="size-5" />
      )}
    </button>
  );
}
