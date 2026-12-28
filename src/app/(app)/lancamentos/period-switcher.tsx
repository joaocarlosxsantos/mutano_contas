"use client";

import { CalendarRange, ChevronLeft, ChevronRight, X } from "lucide-react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useEffect, useId, useRef, useState } from "react";
import { formatDate, monthLabel, monthRefToParam, shiftMonth, todayRef, type MonthRef } from "@/lib/dates";
import { Button } from "@/components/ui/button";
import { useLocale } from "@/lib/i18n/context";
import { getActivityDict } from "@/lib/i18n/dictionaries/activity";

/**
 * Substitui o MonthSwitcher só em Lançamentos: além de trocar de mês, deixa
 * escolher um período customizado (ou "todo o histórico" num clique) para
 * ver/buscar lançamentos além de um único mês.
 */
export function PeriodSwitcher({
  value: current,
  range,
}: {
  value: MonthRef;
  range: { from: string; to: string } | null;
}) {
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const locale = useLocale();
  const dict = getActivityDict(locale);
  const [open, setOpen] = useState(false);
  const [alignLeft, setAlignLeft] = useState(false);
  const rangeFrom = range?.from ?? "";
  const rangeTo = range?.to ?? "";
  const rangeKey = `${rangeFrom}|${rangeTo}`;
  const [syncedRangeKey, setSyncedRangeKey] = useState(rangeKey);
  const [from, setFrom] = useState(rangeFrom);
  const [to, setTo] = useState(rangeTo);

  if (rangeKey !== syncedRangeKey) {
    setSyncedRangeKey(rangeKey);
    setFrom(rangeFrom);
    setTo(rangeTo);
  }
  const boxRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const popoverId = useId();

  useEffect(() => {
    if (!open) return;
    function onClickOutside(e: MouseEvent) {
      if (boxRef.current && !boxRef.current.contains(e.target as Node)) setOpen(false);
    }
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        setOpen(false);
        triggerRef.current?.focus();
      }
    }
    document.addEventListener("mousedown", onClickOutside);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("mousedown", onClickOutside);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [open]);

  function togglePopover() {
    if (!open && boxRef.current) {
      const rect = boxRef.current.getBoundingClientRect();
      setAlignLeft(rect.right < 304 && window.innerWidth - rect.left >= 304);
    }
    setOpen((v) => !v);
  }

  function goMonth(delta: number) {
    const next = shiftMonth(current, delta);
    const sp = new URLSearchParams(params.toString());
    sp.set("m", monthRefToParam(next));
    sp.delete("from");
    sp.delete("to");
    router.push(`${pathname}?${sp.toString()}`);
  }

  function applyRange(nextFrom: string, nextTo: string) {
    if (!nextFrom || !nextTo) return;
    const sp = new URLSearchParams(params.toString());
    sp.set("from", nextFrom);
    sp.set("to", nextTo);
    sp.delete("m");
    router.push(`${pathname}?${sp.toString()}`);
    setOpen(false);
  }

  function allHistory() {
    const nextFrom = "2000-01-01";
    const nextTo = todayRef();
    setFrom(nextFrom);
    setTo(nextTo);
    applyRange(nextFrom, nextTo);
  }

  function clearRange() {
    const sp = new URLSearchParams(params.toString());
    sp.delete("from");
    sp.delete("to");
    router.push(`${pathname}?${sp.toString()}`);
  }

  if (range) {
    return (
      <div className="inline-flex max-w-full flex-wrap items-center gap-1.5 rounded-[var(--radius-button)] border border-[var(--border)] bg-[var(--surface)] px-2.5 py-1.5">
        <CalendarRange className="muted size-4 shrink-0" />
        <span className="text-[0.8125rem] font-medium font-mono tnum truncate">
          {formatDate(range.from, locale)} – {formatDate(range.to, locale)}
        </span>
        <button
          type="button"
          onClick={clearRange}
          aria-label={dict["Voltar para visão por mês"]}
          title={dict["Voltar para visão por mês"]}
          className="inline-flex items-center justify-center min-h-11 min-w-11 muted inline-flex size-11 cursor-pointer items-center justify-center rounded-[var(--radius-xs)] hover:bg-[var(--surface-2)] md:size-8"
        >
          <X className="size-4 md:size-3.5" />
        </button>
      </div>
    );
  }

  return (
    <div className="relative inline-flex max-w-full items-center gap-1.5" ref={boxRef}>
      <div className="inline-flex max-w-full items-center gap-1 rounded-[var(--radius-button)] border border-[var(--border)] bg-[var(--surface)] p-1">
        <button
          type="button"
          onClick={() => goMonth(-1)}
          aria-label={dict["Mês anterior"]}
          className="inline-flex items-center justify-center min-h-11 min-w-11 inline-flex size-11 cursor-pointer items-center justify-center rounded-[var(--radius-xs)] hover:bg-[var(--surface-2)] md:size-9"
        >
          <ChevronLeft className="size-4" />
        </button>
        <span className="min-w-28 sm:min-w-36 px-1.5 sm:px-2 text-center text-[0.8125rem] font-medium first-letter:uppercase truncate">
          {monthLabel(current, locale)}
        </span>
        <button
          type="button"
          onClick={() => goMonth(1)}
          aria-label={dict["Próximo mês"]}
          className="inline-flex items-center justify-center min-h-11 min-w-11 inline-flex size-11 cursor-pointer items-center justify-center rounded-[var(--radius-xs)] hover:bg-[var(--surface-2)] md:size-9"
        >
          <ChevronRight className="size-4" />
        </button>
      </div>

      <button
        ref={triggerRef}
        type="button"
        onClick={togglePopover}
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-controls={open ? popoverId : undefined}
        aria-label={dict["Período customizado"]}
        title={dict["Período customizado"]}
        className="inline-flex items-center justify-center min-h-11 min-w-11 inline-flex size-11 cursor-pointer items-center justify-center rounded-[var(--radius-button)] border border-[var(--border)] bg-[var(--surface)] hover:bg-[var(--surface-2)] md:size-9"
      >
        <CalendarRange className="size-4" aria-hidden="true" />
      </button>

      {open ? (
        <div
          id={popoverId}
          role="dialog"
          aria-label={dict["Período customizado"]}
          data-origin={alignLeft ? "top-left" : "top-right"}
          className={`t-dropdown absolute top-full z-30 mt-2 w-72 max-w-[calc(100vw-2rem)] rounded-[var(--radius-card)] border border-[var(--border)] bg-[var(--surface)] p-3 shadow-[var(--shadow-overlay)] ${alignLeft ? "left-0" : "right-0"}`}
        >
          <p className="mb-2 text-[0.8125rem] font-semibold">{dict["Período customizado"]}</p>
          <div className="grid min-w-0 grid-cols-1 items-start gap-2 min-[480px]:grid-cols-2">
            <label className="text-[0.75rem]">
              <span className="muted mb-1 block">{dict["De"]}</span>
              <input
                type="date"
                value={from}
                onChange={(e) => setFrom(e.target.value)}
                className="min-h-12 min-w-0 max-w-full text-base! input-base h-9 w-full py-0 text-[0.8125rem]"
              />
            </label>
            <label className="text-[0.75rem]">
              <span className="muted mb-1 block">{dict["Até"]}</span>
              <input
                type="date"
                value={to}
                onChange={(e) => setTo(e.target.value)}
                className="min-h-12 min-w-0 max-w-full text-base! input-base h-9 w-full py-0 text-[0.8125rem]"
              />
            </label>
          </div>
          <div className="mt-3 flex items-center justify-between gap-2">
            <button
              type="button"
              onClick={allHistory}
              className="min-h-11 min-w-11 cursor-pointer text-[0.75rem] font-medium text-[var(--text-brand)] hover:underline"
            >
              {dict["Ver todo o histórico"]}
            </button>
            <Button className="min-h-11 min-w-11"
              type="button"
              size="sm"
              disabled={!from || !to || from > to}
              onClick={() => applyRange(from, to)}
            >
              {dict["Aplicar"]}
            </Button>
          </div>
          {from && to && from > to ? (
            <p className="mt-2 text-[0.75rem] text-[var(--text-out)]">
              {dict["A data \"De\" precisa vir antes da \"Até\"."]}
            </p>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
