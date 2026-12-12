"use client";

import { useLocale, useSetLocale } from "@/lib/i18n/context";
import { getCommonDict } from "@/lib/i18n/dictionaries/common";

export function LanguageToggle() {
  const locale = useLocale();
  const setLocale = useSetLocale();
  const dict = getCommonDict(locale);
  return <div role="group" aria-label={dict["Idioma"]} className="inline-flex shrink-0 rounded-xl border border-[var(--line-strong)] bg-[var(--surface)] p-0.5 text-xs text-[var(--text)]">
    {([['pt-BR', 'PT', 'Português'], ['en', 'EN', 'English']] as const).map(([value, label, name]) =>
      <button key={value} type="button" lang={value} aria-label={name} aria-pressed={locale === value} onClick={() => setLocale(value)}
        className="min-h-11 min-w-11 cursor-pointer rounded-lg px-2.5 text-[var(--text-muted)] hover:bg-[var(--surface-2)] hover:text-[var(--text)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--acento)] aria-pressed:bg-[var(--surface-3)] aria-pressed:font-semibold aria-pressed:text-[var(--text)]">{label}</button>)}
  </div>;
}
