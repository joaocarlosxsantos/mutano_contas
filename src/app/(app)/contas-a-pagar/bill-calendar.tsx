"use client";

import { useMemo, useOptimistic, useState } from "react";
import { AlertTriangle, CalendarDays, CheckCircle2, Clock } from "lucide-react";
import type { Locale } from "@/lib/i18n/config";
import { useLocale } from "@/lib/i18n/context";
import { translatePlanning } from "@/lib/i18n/dictionaries/planning";
import { getBillStatus, sortBills, type BillStatus } from "@/lib/bills";
import { getNowInSaoPaulo } from "@/lib/dates";
import { formatCents } from "@/lib/money";
import { useHideValues } from "@/components/privacy-values";
import { toggleBillPaid } from "@/server/actions/bills";
import { BillItem, type PlainBillRow, type PlainGroupingOption } from "./bill-item";

export type CalendarDaySummary = {
  day: number;
  bills: PlainBillRow[];
  totalCents: number;
  overdueCount: number;
  pendingCount: number;
  paidCount: number;
  /** Prioridade visual: vencida > pendente > paga > null */
  primaryStatus: BillStatus | null;
};

export type CalendarMonthData = {
  year: number;
  month: number;
  daysInMonth: number;
  leadingEmptyDays: number;
  trailingEmptyDays: number;
  todayDay: number | null;
  days: CalendarDaySummary[];
  unscheduledBills: PlainBillRow[];
};

const WEEKDAY_KEYS = [
  { short: "Dom", full: "Domingo" },
  { short: "Seg", full: "Segunda-feira" },
  { short: "Ter", full: "Terça-feira" },
  { short: "Qua", full: "Quarta-feira" },
  { short: "Qui", full: "Quinta-feira" },
  { short: "Sex", full: "Sexta-feira" },
  { short: "Sáb", full: "Sábado" },
] as const;

/**
 * Calcula a estrutura de um mês usando Date.UTC puro — imune a deslocamento de
 * fuso horário e horário de verão (o dia 1 e o último dia caem sempre na data certa).
 */
export function getCalendarMonthBounds(year: number, month: number): {
  daysInMonth: number;
  leadingEmptyDays: number;
  trailingEmptyDays: number;
} {
  const firstDayUtc = new Date(Date.UTC(year, month - 1, 1));
  const lastDayUtc = new Date(Date.UTC(year, month, 0));
  const leadingEmptyDays = firstDayUtc.getUTCDay();
  const daysInMonth = lastDayUtc.getUTCDate();
  const totalUsed = leadingEmptyDays + daysInMonth;
  const trailingEmptyDays = (7 - (totalUsed % 7)) % 7;

  return { daysInMonth, leadingEmptyDays, trailingEmptyDays };
}

/**
 * Ajusta o dia de vencimento para os limites do mês (ex.: vencimento dia 31 em
 * fevereiro de 28 dias cai no dia 28, alinhado com getBillStatus).
 */
export function resolveEffectiveDueDay(dueDay: number, daysInMonth: number): number {
  const normalized = Math.trunc(dueDay);
  if (normalized < 1) return 1;
  return Math.min(normalized, daysInMonth);
}

/**
 * Constrói os dados agregados do calendário mensal sem consultas extras,
 * aplicando a mesma regra de status (`getBillStatus`) usada pela lista.
 */
export function buildCalendarMonthData({
  year,
  month,
  bills,
  now = new Date(),
}: {
  year: number;
  month: number;
  bills: PlainBillRow[];
  now?: Date;
}): CalendarMonthData {
  const { daysInMonth, leadingEmptyDays, trailingEmptyDays } = getCalendarMonthBounds(year, month);
  const spNow = getNowInSaoPaulo(now);
  const todayDay =
    spNow.getFullYear() === year && spNow.getMonth() + 1 === month ? spNow.getDate() : null;

  const byDay = new Map<number, PlainBillRow[]>();
  const unscheduledBills: PlainBillRow[] = [];

  for (const bill of bills) {
    if (bill.dueDay == null || !Number.isFinite(bill.dueDay)) {
      unscheduledBills.push(bill);
      continue;
    }
    const day = resolveEffectiveDueDay(bill.dueDay, daysInMonth);
    const list = byDay.get(day);
    if (list) {
      list.push(bill);
    } else {
      byDay.set(day, [bill]);
    }
  }

  const days: CalendarDaySummary[] = [];
  for (let day = 1; day <= daysInMonth; day++) {
    const rawBills = byDay.get(day) ?? [];
    const sorted = rawBills.length > 1 ? sortBills(rawBills, now) : rawBills;
    let totalCents = 0;
    let overdueCount = 0;
    let pendingCount = 0;
    let paidCount = 0;

    for (const bill of sorted) {
      totalCents += bill.totalCents;
      const status = getBillStatus(
        { paid: bill.paid, dueDay: bill.dueDay, year: bill.year, month: bill.month },
        now,
      );
      if (status === "VENCIDA") overdueCount += 1;
      else if (status === "PENDENTE") pendingCount += 1;
      else paidCount += 1;
    }

    const primaryStatus: BillStatus | null =
      overdueCount > 0 ? "VENCIDA" : pendingCount > 0 ? "PENDENTE" : paidCount > 0 ? "PAGA" : null;

    days.push({
      day,
      bills: sorted,
      totalCents,
      overdueCount,
      pendingCount,
      paidCount,
      primaryStatus,
    });
  }

  return {
    year,
    month,
    daysInMonth,
    leadingEmptyDays,
    trailingEmptyDays,
    todayDay,
    days,
    unscheduledBills: sortBills(unscheduledBills, now),
  };
}

/**
 * Capitaliza apenas a primeira letra do rótulo do mês para evitar "Dezembro De 2026"
 * causado por CSS `capitalize`.
 */
export function formatCalendarMonthTitle(monthLabel: string, locale: Locale): string {
  const trimmed = monthLabel.trim();
  if (!trimmed) return "";
  return trimmed[0].toLocaleUpperCase(locale) + trimmed.slice(1);
}

/**
 * Formatação curta do total diário para caber dentro de células estreitas (360px/390px)
 * sem truncamento, preservando centavos em valores pequenos e promovendo antes de 1000k.
 */
export function formatCompactCalendarCents(cents: number, locale: Locale): string {
  const safeCents = cents || 0;
  if (safeCents === 0) return "0";

  const sign = safeCents < 0 ? "-" : "";
  const absCents = Math.abs(safeCents);
  const abs = absCents / 100;
  const decimalSep = locale === "en" ? "." : ",";

  const formatDecimal = (value: number, digits: number, trimTrailingZero: boolean): string => {
    const fixed = value.toFixed(digits);
    const normalized = trimTrailingZero ? fixed.replace(/\.0+$/, "") : fixed;
    return normalized.replace(".", decimalSep);
  };

  if (abs < 100) {
    if (absCents % 100 === 0) return `${sign}${Math.trunc(abs)}`;
    return `${sign}${formatDecimal(abs, 2, false)}`;
  }

  if (abs < 1_000) {
    if (absCents % 100 === 0) return `${sign}${Math.trunc(abs)}`;
    const rounded1 = Math.round(abs * 10) / 10;
    if (rounded1 < 1_000) {
      return `${sign}${formatDecimal(rounded1, 1, true)}`;
    }
    return `${sign}1k`;
  }

  const units: ReadonlyArray<{ threshold: number; suffix: string }> = [
    { threshold: 1_000_000_000, suffix: "B" },
    { threshold: 1_000_000, suffix: "M" },
    { threshold: 1_000, suffix: "k" },
  ];

  for (let i = units.length - 1; i >= 0; i--) {
    const { threshold, suffix } = units[i];
    const scaled = abs / threshold;
    const hasNextUnit = i > 0;

    if (scaled < 100) {
      const rounded1 = Math.round(scaled * 10) / 10;
      if (rounded1 < 100) {
        return `${sign}${formatDecimal(rounded1, 1, true)}${suffix}`;
      }
      return `${sign}100${suffix}`;
    }

    const rounded0 = Math.round(scaled);
    if (rounded0 < 1_000 || !hasNextUnit) {
      return `${sign}${rounded0}${suffix}`;
    }
  }

  return `${sign}${Math.round(abs / 1_000_000_000)}B`;
}

/**
 * Seleciona container queries estáticas (Tailwind v4) para alternar entre formato
 * compacto e completo somente quando a área útil da célula comporta o valor inteiro.
 */
function getDayTotalContainerClasses(fullTextLength: number): {
  compact: string;
  full: string;
} {
  if (fullTextLength <= 8) {
    return { compact: "block @[60px]:hidden", full: "hidden @[60px]:block" };
  }
  if (fullTextLength <= 9) {
    return { compact: "block @[68px]:hidden", full: "hidden @[68px]:block" };
  }
  if (fullTextLength <= 10) {
    return { compact: "block @[74px]:hidden", full: "hidden @[74px]:block" };
  }
  if (fullTextLength <= 11) {
    return { compact: "block @[82px]:hidden", full: "hidden @[82px]:block" };
  }
  if (fullTextLength <= 12) {
    return { compact: "block @[88px]:hidden", full: "hidden @[88px]:block" };
  }
  if (fullTextLength <= 14) {
    return { compact: "block @[104px]:hidden", full: "hidden @[104px]:block" };
  }
  return { compact: "block @[140px]:hidden", full: "hidden @[140px]:block" };
}

export function BillCalendar({
  bills,
  year,
  month,
  monthLabel,
  groupings,
  now,
}: {
  bills: PlainBillRow[];
  year: number;
  month: number;
  monthLabel: string;
  groupings: PlainGroupingOption[];
  now?: Date;
}) {
  const locale = useLocale();
  const { hidden } = useHideValues();

  const [optimisticBills, applyOptimisticPaid] = useOptimistic(
    bills,
    (currentBills, update: { billId: string; paid: boolean }) =>
      currentBills.map((bill) =>
        bill.id === update.billId
          ? {
              ...bill,
              paid: update.paid,
              participants:
                bill.type === "GROUP"
                  ? bill.participants.map((p) => ({ ...p, paid: update.paid }))
                  : bill.participants,
            }
          : bill,
      ),
  );

  const calendar = useMemo(
    () => buildCalendarMonthData({ year, month, bills: optimisticBills, now }),
    [year, month, optimisticBills, now],
  );

  const defaultSelectedDay = useMemo(() => {
    if (calendar.todayDay !== null) return calendar.todayDay;
    const firstWithBills = calendar.days.find((d) => d.bills.length > 0);
    return firstWithBills ? firstWithBills.day : 1;
  }, [calendar.todayDay, calendar.days]);

  const [selectedDay, setSelectedDay] = useState<number>(defaultSelectedDay);

  const clampedSelectedDay =
    selectedDay >= 1 && selectedDay <= calendar.daysInMonth ? selectedDay : defaultSelectedDay;
  const activeDay = calendar.days[clampedSelectedDay - 1] ?? null;

  async function handleTogglePaid(bill: PlainBillRow, nextPaid: boolean) {
    applyOptimisticPaid({ billId: bill.id, paid: nextPaid });
    return toggleBillPaid(bill.id, nextPaid);
  }

  function buildDayAriaLabel(dayData: CalendarDaySummary): string {
    const parts: string[] = [translatePlanning(locale, "Dia {0}", dayData.day)];
    if (calendar.todayDay === dayData.day) {
      parts.push(translatePlanning(locale, "Hoje"));
    }
    if (dayData.bills.length === 0) {
      parts.push(translatePlanning(locale, "Nenhuma conta com vencimento neste dia."));
      return parts.join(", ");
    }
    parts.push(
      dayData.bills.length === 1
        ? translatePlanning(locale, "{0} conta", 1)
        : translatePlanning(locale, "{0} contas", dayData.bills.length),
    );
    if (dayData.overdueCount > 0) {
      parts.push(translatePlanning(locale, "{0} vencida(s)", dayData.overdueCount));
    }
    if (dayData.pendingCount > 0) {
      parts.push(translatePlanning(locale, "{0} pendente(s)", dayData.pendingCount));
    }
    if (dayData.paidCount > 0) {
      parts.push(translatePlanning(locale, "{0} paga(s)", dayData.paidCount));
    }
    parts.push(
      hidden
        ? translatePlanning(locale, "Valor oculto")
        : formatCents(dayData.totalCents, locale),
    );
    return parts.join(", ");
  }

  return (
    <div className="@container/cal min-w-0 w-full overflow-hidden">
      {/* Cabeçalho do calendário e legenda de status acessível (ícone + cor + texto) */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border)] bg-[var(--surface-2)] px-3 py-2.5 sm:px-4">
        <div className="flex min-w-0 items-center gap-2">
          <CalendarDays className="size-4 shrink-0 text-[var(--text-brand)]" aria-hidden="true" />
          <h2 className="truncate text-sm font-semibold text-[var(--text)]">
            {formatCalendarMonthTitle(monthLabel, locale)}
          </h2>
        </div>

        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-[var(--text-muted)]">
          <span className="inline-flex items-center gap-1 text-[var(--text-out)]">
            <AlertTriangle className="size-3.5 shrink-0" aria-hidden="true" />
            <span>{translatePlanning(locale, "Vencida")}</span>
          </span>
          <span className="inline-flex items-center gap-1 text-[var(--text-warn)]">
            <Clock className="size-3.5 shrink-0" aria-hidden="true" />
            <span>{translatePlanning(locale, "Pendente")}</span>
          </span>
          <span className="inline-flex items-center gap-1 text-[var(--text-in)]">
            <CheckCircle2 className="size-3.5 shrink-0" aria-hidden="true" />
            <span>{translatePlanning(locale, "Paga")}</span>
          </span>
        </div>
      </div>

      {/* Grade CSS de 7 colunas */}
      <div
        role="region"
        aria-label={translatePlanning(locale, "Calendário de vencimentos de {0}", monthLabel)}
        className="p-2 @[440px]/cal:p-3"
      >
        <div className="mb-1 grid grid-cols-7 gap-1 @[440px]/cal:gap-1.5">
          {WEEKDAY_KEYS.map((wd) => (
            <div
              key={wd.short}
              className="min-w-0 truncate py-1 text-center text-[11px] font-semibold text-[var(--text-muted)] sm:text-xs"
              aria-label={translatePlanning(locale, wd.full)}
            >
              {translatePlanning(locale, wd.short)}
            </div>
          ))}
        </div>

        <div className="grid grid-cols-7 gap-1 @[440px]/cal:gap-1.5">
          {Array.from({ length: calendar.leadingEmptyDays }, (_, idx) => (
            <div
              key={`empty-start-${idx}`}
              aria-hidden="true"
              className="min-h-[54px] rounded-lg bg-[var(--surface-2)]/40 @[440px]/cal:min-h-[76px]"
            />
          ))}

          {calendar.days.map((dayData) => {
            const isToday = calendar.todayDay === dayData.day;
            const isSelected = clampedSelectedDay === dayData.day;
            const hasBills = dayData.bills.length > 0;

            const statusSurface =
              dayData.primaryStatus === "VENCIDA"
                ? "border-[var(--text-out)]/40 bg-[var(--color-money-out-soft)]/45"
                : dayData.primaryStatus === "PENDENTE"
                  ? "border-[var(--border)] bg-[var(--surface-2)]/80"
                  : dayData.primaryStatus === "PAGA"
                    ? "border-[var(--text-in)]/35 bg-[var(--color-money-in-soft)]/40"
                    : "border-[var(--border)]/60 bg-[var(--surface)]";

            const fullTotalLabel = hasBills && !hidden ? formatCents(dayData.totalCents, locale) : "";
            const totalContainerClasses = hasBills && !hidden
              ? getDayTotalContainerClasses(fullTotalLabel.length)
              : null;

            return (
              <button
                key={dayData.day}
                type="button"
                data-calendar-day={dayData.day}
                data-status={dayData.primaryStatus ?? "EMPTY"}
                aria-pressed={isSelected}
                aria-label={buildDayAriaLabel(dayData)}
                onClick={() => setSelectedDay(dayData.day)}
                className={`@container flex min-h-[58px] w-full min-w-0 cursor-pointer flex-col items-start justify-between overflow-hidden rounded-lg border px-0.5 py-1 text-left transition-colors motion-reduce:transition-none focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[var(--acento)] @[440px]/cal:min-h-[76px] @[440px]/cal:p-1.5 ${statusSurface} ${
                  isSelected
                    ? "ring-2 ring-[var(--acento)] ring-inset"
                    : "hover:bg-[var(--surface-2)]"
                }`}
              >
                <div className="flex w-full min-w-0 flex-col items-start gap-0.5 @[64px]:flex-row @[64px]:items-center @[64px]:justify-between">
                  <span
                    className={`inline-flex size-4 shrink-0 items-center justify-center rounded-full text-[10px] font-semibold leading-none sm:size-5 sm:text-xs ${
                      isToday
                        ? "bg-[var(--acento)] text-white"
                        : hasBills
                          ? "text-[var(--text)]"
                          : "text-[var(--text-muted)]"
                    }`}
                  >
                    {dayData.day}
                  </span>

                  {hasBills ? (
                    <span className="flex shrink-0 items-center gap-0.5">
                      {dayData.overdueCount > 0 ? (
                        <AlertTriangle
                          className="size-2.5 shrink-0 text-[var(--text-out)] sm:size-3"
                          aria-hidden="true"
                        />
                      ) : null}
                      {dayData.pendingCount > 0 ? (
                        <Clock
                          className="size-2.5 shrink-0 text-[var(--text-warn)] sm:size-3"
                          aria-hidden="true"
                        />
                      ) : null}
                      {dayData.paidCount > 0 ? (
                        <CheckCircle2
                          className="size-2.5 shrink-0 text-[var(--text-in)] sm:size-3"
                          aria-hidden="true"
                        />
                      ) : null}
                    </span>
                  ) : null}
                </div>

                {hasBills ? (
                  <div
                    data-sensitive-value="true"
                    data-masked={hidden ? "true" : undefined}
                    title={hidden ? undefined : fullTotalLabel}
                    className="w-full min-w-0"
                  >
                    {hidden ? (
                      <span
                        aria-hidden="true"
                        className="block w-full truncate font-mono text-[10px] font-semibold tracking-wider text-[var(--text-muted)] sm:text-xs"
                      >
                        ••••
                      </span>
                    ) : (
                      <>
                        <span
                          className={`${totalContainerClasses?.compact ?? "block"} w-full truncate font-mono tnum text-[10px] font-semibold leading-tight text-[var(--text)] @[440px]/cal:text-[11px]`}
                        >
                          {formatCompactCalendarCents(dayData.totalCents, locale)}
                        </span>
                        <span
                          className={`${totalContainerClasses?.full ?? "hidden"} w-full truncate font-mono tnum text-[11px] font-semibold leading-tight text-[var(--text)]`}
                        >
                          {fullTotalLabel}
                        </span>
                      </>
                    )}
                  </div>
                ) : null}
              </button>
            );
          })}

          {Array.from({ length: calendar.trailingEmptyDays }, (_, idx) => (
            <div
              key={`empty-end-${idx}`}
              aria-hidden="true"
              className="min-h-[54px] rounded-lg bg-[var(--surface-2)]/40 @[440px]/cal:min-h-[76px]"
            />
          ))}
        </div>

        {optimisticBills.length === 0 ? (
          <p className="mt-3 text-center text-xs text-[var(--text-muted)]">
            {translatePlanning(locale, "Nenhuma conta com vencimento neste mês.")}
          </p>
        ) : null}
      </div>

      {/* Painel de detalhes do dia selecionado */}
      {activeDay ? (
        <div
          data-selected-day-panel={activeDay.day}
          className="border-t border-[var(--border)]"
        >
          <div className="flex flex-wrap items-center justify-between gap-2 bg-[var(--surface-2)] px-3 py-2.5 sm:px-4">
            <div className="flex min-w-0 items-center gap-2">
              <h3 className="truncate text-xs font-semibold text-[var(--text)] sm:text-sm">
                {translatePlanning(locale, "Vencimentos do dia {0}", activeDay.day)}
              </h3>
              <span className="shrink-0 text-xs text-[var(--text-muted)]">
                ({activeDay.bills.length === 1
                  ? translatePlanning(locale, "{0} conta", 1)
                  : translatePlanning(locale, "{0} contas", activeDay.bills.length)})
              </span>
            </div>

            {activeDay.bills.length > 0 ? (
              <div
                data-sensitive-value="true"
                data-masked={hidden ? "true" : undefined}
                className="flex shrink-0 items-center gap-1.5 text-xs"
              >
                <span className="text-[var(--text-muted)]">
                  {translatePlanning(locale, "Total do dia")}:
                </span>
                {hidden ? (
                  <>
                    <span className="sr-only">{translatePlanning(locale, "Valor oculto")}</span>
                    <span aria-hidden="true" className="font-mono font-semibold text-[var(--text)]">
                      ••••
                    </span>
                  </>
                ) : (
                  <span className="tnum font-mono font-semibold text-[var(--text)]">
                    {formatCents(activeDay.totalCents, locale)}
                  </span>
                )}
              </div>
            ) : null}
          </div>

          {activeDay.bills.length > 0 ? (
            <ul className="divide-y divide-[var(--border)]">
              {activeDay.bills.map((bill) => (
                <BillItem
                  key={bill.id}
                  bill={bill}
                  monthLabel={monthLabel}
                  allBills={optimisticBills}
                  groupings={groupings}
                  onTogglePaid={handleTogglePaid}
                />
              ))}
            </ul>
          ) : (
            <p className="px-4 py-5 text-center text-xs text-[var(--text-muted)]">
              {translatePlanning(locale, "Nenhuma conta com vencimento neste dia.")}
            </p>
          )}
        </div>
      ) : null}

      {/* Contas do mês sem dia de vencimento definido */}
      {calendar.unscheduledBills.length > 0 ? (
        <div className="border-t border-[var(--border)]">
          <div className="flex items-center justify-between gap-2 bg-[var(--surface-2)] px-3 py-2 sm:px-4">
            <h3 className="text-xs font-semibold text-[var(--text-muted)]">
              {translatePlanning(locale, "Sem dia de vencimento")} ({calendar.unscheduledBills.length})
            </h3>
          </div>
          <ul className="divide-y divide-[var(--border)]">
            {calendar.unscheduledBills.map((bill) => (
              <BillItem
                key={bill.id}
                bill={bill}
                monthLabel={monthLabel}
                allBills={optimisticBills}
                groupings={groupings}
                onTogglePaid={handleTogglePaid}
              />
            ))}
          </ul>
        </div>
      ) : null}
    </div>
  );
}
