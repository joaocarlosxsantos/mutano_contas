"use client";

import { CalendarDays } from "lucide-react";
import { translatePlanning } from "@/lib/i18n/dictionaries/planning";
import { useLocale } from "@/lib/i18n/context";
import Link from "next/link";

export type BillsTabType = "contas" | "compartilhadas" | "calendario";

export function BillsTabs({
  activeTab,
  monthParam,
  individualCount,
  sharedCount,
}: {
  activeTab: BillsTabType;
  monthParam?: string;
  individualCount: number;
  sharedCount: number;
}) {
  const locale = useLocale();
  function getTabHref(tab: BillsTabType) {
    const params = new URLSearchParams();
    if (monthParam) params.set("m", monthParam);
    params.set("aba", tab);
    return `/contas-a-pagar?${params.toString()}`;
  }

  return (
    <div
      role="tablist"
      aria-label={translatePlanning(locale, "Visualização de contas a pagar")}
      className="grid w-full min-w-0 grid-cols-3 gap-1 rounded-[var(--radius-card)] border border-[var(--border)] bg-[var(--surface-2)] p-1"
    >
      <Link
        id="tab-contas"
        aria-controls="tabpanel-contas"
        href={getTabHref("contas")}
        role="tab"
        aria-selected={activeTab === "contas"}
        className={`flex min-h-[44px] min-w-0 cursor-pointer items-center justify-center gap-1 rounded-[var(--radius-button)] px-1.5 text-xs transition-colors motion-reduce:transition-none focus-visible:ring-2 focus-visible:ring-[var(--acento)] sm:gap-1.5 sm:px-3 sm:text-sm ${
          activeTab === "contas"
            ? "bg-[var(--surface-3)] font-semibold text-[var(--text)]"
            : "font-medium text-[var(--text-muted)] hover:text-[var(--text)]"
        }`}
      >
        <span className="truncate">{translatePlanning(locale, "Contas")}</span>
        <span
          className={`shrink-0 rounded-full px-1.5 py-0.5 text-[11px] sm:text-xs ${
            activeTab === "contas"
              ? "bg-[var(--surface-2)] font-semibold text-[var(--text)]"
              : "bg-[var(--border)] text-[var(--text-muted)]"
          }`}
        >
          {individualCount}
        </span>
      </Link>

      <Link
        id="tab-compartilhadas"
        aria-controls="tabpanel-compartilhadas"
        href={getTabHref("compartilhadas")}
        role="tab"
        aria-selected={activeTab === "compartilhadas"}
        className={`flex min-h-[44px] min-w-0 cursor-pointer items-center justify-center gap-1 rounded-[var(--radius-button)] px-1.5 text-xs transition-colors motion-reduce:transition-none focus-visible:ring-2 focus-visible:ring-[var(--acento)] sm:gap-1.5 sm:px-3 sm:text-sm ${
          activeTab === "compartilhadas"
            ? "bg-[var(--surface-3)] font-semibold text-[var(--text)]"
            : "font-medium text-[var(--text-muted)] hover:text-[var(--text)]"
        }`}
      >
        <span className="truncate">{translatePlanning(locale, "Compartilhadas")}</span>
        <span
          className={`shrink-0 rounded-full px-1.5 py-0.5 text-[11px] sm:text-xs ${
            activeTab === "compartilhadas"
              ? "bg-[var(--surface-2)] font-semibold text-[var(--text)]"
              : "bg-[var(--border)] text-[var(--text-muted)]"
          }`}
        >
          {sharedCount}
        </span>
      </Link>

      <Link
        id="tab-calendario"
        aria-controls="tabpanel-calendario"
        href={getTabHref("calendario")}
        role="tab"
        aria-selected={activeTab === "calendario"}
        className={`flex min-h-[44px] min-w-0 cursor-pointer items-center justify-center gap-1 rounded-[var(--radius-button)] px-1.5 text-xs transition-colors motion-reduce:transition-none focus-visible:ring-2 focus-visible:ring-[var(--acento)] sm:gap-1.5 sm:px-3 sm:text-sm ${
          activeTab === "calendario"
            ? "bg-[var(--surface-3)] font-semibold text-[var(--text)]"
            : "font-medium text-[var(--text-muted)] hover:text-[var(--text)]"
        }`}
      >
        <CalendarDays className="size-3.5 shrink-0" aria-hidden="true" />
        <span className="truncate">{translatePlanning(locale, "Calendário")}</span>
      </Link>
    </div>
  );
}
