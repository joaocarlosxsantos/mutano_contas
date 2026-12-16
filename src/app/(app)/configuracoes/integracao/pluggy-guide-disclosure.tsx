"use client";

import { ChevronDown } from "lucide-react";
import { useLocale } from "@/lib/i18n/context";
import { translatePlanning } from "@/lib/i18n/dictionaries/planning";
import { PluggyCredentialsGuide } from "./pluggy-guide";

export function PluggyGuideDisclosure({ defaultOpen }: { defaultOpen: boolean }) {
  const locale = useLocale();
  return (
    <details open={defaultOpen} className="group">
      <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-3 rounded-lg border border-[var(--line)] bg-[var(--surface)] px-3 text-base font-semibold text-[var(--text)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--acento)] [&::-webkit-details-marker]:hidden">
        {translatePlanning(locale, "Guia de configuração Pluggy")}
        <ChevronDown aria-hidden="true" className="size-4 shrink-0 transition-transform group-open:rotate-180 motion-reduce:transition-none" />
      </summary>
      <div className="mt-3">
        <PluggyCredentialsGuide />
      </div>
    </details>
  );
}
