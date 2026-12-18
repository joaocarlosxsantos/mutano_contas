"use client";

import Link from "next/link";
import { useState } from "react";
import { ChevronDown } from "lucide-react";
import {
  HIGH_COMMITMENT_INCOME_PCT,
  type FutureCardCommitments,
} from "@/lib/card-installments";
import { cn } from "@/lib/cn";
import { monthShortLabel } from "@/lib/dates";
import type { Locale } from "@/lib/i18n/config";
import { useLocale } from "@/lib/i18n/context";
import { getComponentsTranslator } from "@/lib/i18n/dictionaries/components";
import { FutureInstallmentsChart } from "@/components/charts/future-installments-chart";
import { Card, CardHeader } from "@/components/ui/card";
import { Hint } from "@/components/ui/hint";
import { SensitiveMoney } from "@/components/ui/money";

function formatMonthRef(ref: string | null, locale: Locale): string {
  if (!ref) return "—";
  const match = /^(\d{4})-(\d{2})$/.exec(ref);
  if (!match) return ref;
  return monthShortLabel({ year: Number(match[1]), month: Number(match[2]) }, locale);
}

export function CardInstallmentsCommitment({
  data,
  compact = false,
  defaultPlansOpen = false,
  className,
}: {
  data: FutureCardCommitments;
  compact?: boolean;
  defaultPlansOpen?: boolean;
  className?: string;
}) {
  const locale = useLocale();
  const t = getComponentsTranslator(locale);
  const [horizon, setHorizon] = useState<6 | 12>(6);
  const [plansOpen, setPlansOpen] = useState(defaultPlansOpen);

  const hasAnyCommitment = data.months.some((m) => m.totalCents > 0);
  if (!hasAnyCommitment && data.activePlanCount === 0) {
    return null;
  }

  const visibleMonths = horizon === 6 ? data.months.slice(0, 6) : data.months.slice(0, 12);

  const peakHighMonth = data.highCommitmentMonths.reduce<(typeof data.highCommitmentMonths)[number] | null>(
    (best, month) => {
      if (!best) return month;
      const bestPct = best.incomeSharePct ?? 0;
      const currPct = month.incomeSharePct ?? 0;
      return currPct > bestPct ? month : best;
    },
    null,
  );

  return (
    <Card className={cn("min-w-0", className)}>
      <CardHeader
        title={t("Parcelas futuras no cartão")}
        subtitle={t("Comprometimento dos próximos {count} meses com parcelamentos e assinaturas.", {
          count: visibleMonths.length,
        })}
        action={
          <div
            role="group"
            aria-label={t("Horizonte de meses")}
            className="inline-flex rounded-xl border border-[var(--line)] bg-[var(--surface-2)] p-1"
          >
            <button
              type="button"
              aria-pressed={horizon === 6}
              onClick={() => setHorizon(6)}
              className={cn(
                "inline-flex min-h-11 md:min-h-9 cursor-pointer items-center justify-center rounded-lg px-3 text-xs font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--acento)]",
                horizon === 6
                  ? "bg-[var(--acento)] text-[var(--on-acento)]"
                  : "text-[var(--text-muted)] hover:text-[var(--text)]",
              )}
            >
              {t("6 meses")}
            </button>
            <button
              type="button"
              aria-pressed={horizon === 12}
              onClick={() => setHorizon(12)}
              className={cn(
                "inline-flex min-h-11 md:min-h-9 cursor-pointer items-center justify-center rounded-lg px-3 text-xs font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--acento)]",
                horizon === 12
                  ? "bg-[var(--acento)] text-[var(--on-acento)]"
                  : "text-[var(--text-muted)] hover:text-[var(--text)]",
              )}
            >
              {t("12 meses")}
            </button>
          </div>
        }
      />

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        <div className="rounded-xl border border-[var(--line)] bg-[var(--surface-2)] p-3">
          <p className="text-xs text-[var(--text-muted)]">{t("Próximos 6 meses")}</p>
          <p className="tnum mt-1 text-lg font-semibold text-[var(--text)]">
            <SensitiveMoney cents={data.totalNext6MonthsCents} locale={locale} />
          </p>
        </div>

        <div className="rounded-xl border border-[var(--line)] bg-[var(--surface-2)] p-3">
          <p className="text-xs text-[var(--text-muted)]">{t("Pico mensal")}</p>
          <p className="tnum mt-1 text-lg font-semibold text-[var(--text)]">
            <SensitiveMoney cents={data.peakMonthCents} locale={locale} />
          </p>
          {data.peakMonthRef ? (
            <p className="mt-0.5 text-xs text-[var(--text-muted)]">
              {formatMonthRef(data.peakMonthRef, locale)}
            </p>
          ) : null}
        </div>

        <div className="rounded-xl border border-[var(--line)] bg-[var(--surface-2)] p-3">
          <p className="text-xs text-[var(--text-muted)]">{t("Última parcela")}</p>
          <p className="tnum mt-1 text-lg font-semibold text-[var(--text)]">
            {formatMonthRef(data.lastInstallmentRef, locale)}
          </p>
          <p className="mt-0.5 text-xs text-[var(--text-muted)]">
            {t("{count} parcelamento(s) ativo(s)", { count: data.activePlanCount })}
          </p>
        </div>
      </div>

      {data.highCommitmentMonths.length > 0 && peakHighMonth ? (
        <Hint tone="warn" className="mt-4">
          {t(
            "{count} mês(es) futuro(s) atingem {threshold}% ou mais da sua renda cadastrada (pico de {peakPct}% em {month}).",
            {
              count: data.highCommitmentMonths.length,
              threshold: HIGH_COMMITMENT_INCOME_PCT,
              peakPct: peakHighMonth.incomeSharePct ?? HIGH_COMMITMENT_INCOME_PCT,
              month: formatMonthRef(peakHighMonth.ref, locale),
            },
          )}
        </Hint>
      ) : null}

      <div className="mt-4">
        <FutureInstallmentsChart months={visibleMonths} />
      </div>

      {data.activePlans.length > 0 ? (
        <div className="mt-4">
          <button
            type="button"
            aria-expanded={plansOpen}
            onClick={() => setPlansOpen((open) => !open)}
            className="flex min-h-11 w-full cursor-pointer items-center justify-between gap-2 rounded-xl border border-[var(--line)] bg-[var(--surface-2)] px-3.5 py-2.5 text-left text-sm font-medium text-[var(--text)] transition-colors hover:bg-[var(--surface-3)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--acento)]"
          >
            <span>{t("Ver parcelamentos ativos ({count})", { count: data.activePlans.length })}</span>
            <ChevronDown
              className={cn(
                "size-4 shrink-0 text-[var(--text-muted)] transition-transform",
                plansOpen && "rotate-180",
              )}
              aria-hidden="true"
            />
          </button>

          {plansOpen ? (
            <div className="mt-3 rounded-xl border border-[var(--line)] bg-[var(--surface-2)] px-3.5 py-1">
              <ul className="divide-y divide-[var(--line)]">
                {data.activePlans.map((plan) => (
                  <li
                    key={plan.key}
                    className={cn(
                      "flex flex-col gap-2 py-3 sm:flex-row sm:items-center sm:justify-between",
                      compact && "py-2.5",
                    )}
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <p className="break-words text-sm font-medium text-[var(--text)]">
                          {plan.description}
                        </p>
                        {plan.projected ? (
                          <span
                            title={t("Estimado a partir da última parcela identificada no Open Finance.")}
                            className="inline-flex items-center rounded-md border border-[var(--line)] bg-[var(--surface)] px-1.5 py-0.5 text-[11px] font-medium text-[var(--text-muted)]"
                          >
                            {t("Projetado")}
                          </span>
                        ) : null}
                      </div>
                      <p className="mt-0.5 text-xs text-[var(--text-muted)]">
                        {plan.accountName} · {plan.currentInstallment}/{plan.totalInstallments} ·{" "}
                        {t("Até")} {formatMonthRef(plan.lastInvoiceRef, locale)}
                      </p>
                    </div>

                    <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 text-xs sm:justify-end sm:text-right">
                      <div>
                        <span className="text-[var(--text-muted)]">{t("Parcela")}: </span>
                        <span className="tnum font-medium text-[var(--text)]">
                          <SensitiveMoney cents={plan.installmentAmountCents} locale={locale} />
                        </span>
                      </div>
                      <div>
                        <span className="text-[var(--text-muted)]">{t("Restante")}: </span>
                        <span className="tnum font-semibold text-[var(--text)]">
                          <SensitiveMoney cents={plan.remainingTotalCents} locale={locale} />
                        </span>
                      </div>
                    </div>
                  </li>
                ))}
              </ul>
              {data.activePlanCount > data.activePlans.length ? (
                <p className="border-t border-[var(--line)] py-2.5 text-xs text-[var(--text-muted)]">
                  {t("Mostrando os {shown} parcelamentos de maior valor restante (de {total}).", {
                    shown: data.activePlans.length,
                    total: data.activePlanCount,
                  })}
                </p>
              ) : null}
            </div>
          ) : null}
        </div>
      ) : null}

      <div className="mt-3 flex justify-end">
        <Link
          href="/lancamentos?acc=CARD"
          className="inline-flex min-h-11 items-center text-[0.8125rem] font-medium text-[var(--text-info)] hover:underline"
        >
          {t("Ver lançamentos do cartão")}
        </Link>
      </div>
    </Card>
  );
}
