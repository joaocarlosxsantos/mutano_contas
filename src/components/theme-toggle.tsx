"use client";

import { useTranslation } from "@/lib/i18n/use-translation";


import { Moon, Sun } from "lucide-react";
import { useEffect, useState } from "react";

export function ThemeToggle() {
  const t = useTranslation();

  const [dark, setDark] = useState(false);

  useEffect(() => {
// eslint-disable-next-line react-hooks/set-state-in-effect -- Read the theme class applied to the document before displaying the toggle state.
    setDark(document.documentElement.classList.contains("dark"));
  }, []);

  function toggle() {
    const next = !dark;
    setDark(next);
    document.documentElement.classList.toggle("dark", next);
    try {
      localStorage.setItem("fin-theme", next ? "dark" : "light");
    } catch {}
  }

  return (
    <button
      type="button"
      onClick={toggle}
      aria-label={dark ? t("Usar tema claro") : t("Usar tema escuro")}
      className="inline-flex size-11 shrink-0 cursor-pointer items-center justify-center rounded-xl border border-[var(--line-strong)] bg-[var(--surface)] text-[var(--text)] transition-colors hover:bg-[var(--surface-2)] active:scale-[0.98] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--acento)]"
    >
      {dark ? <Sun className="t-icon-swap size-4" /> : <Moon className="t-icon-swap size-4" />}
    </button>
  );
}
