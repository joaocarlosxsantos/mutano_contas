"use client";

import { useState } from "react";
import type { CashFlowTimelineResult } from "@/lib/cash-flow-timeline";
import { cn } from "@/lib/cn";
import type { Locale } from "@/lib/i18n/config";
import { useLocale } from "@/lib/i18n/context";
import { getComponentsTranslator } from "@/lib/i18n/dictionaries/components";
import { CashFlowTimelineChart } from "@/components/charts/cash-flow-timeline-chart";
import { Card, CardHeader } from "@/components/ui/card";
import { SensitiveMoney } from "@/components/ui/money";

function formatShortDayMonth(ymd: string, locale: Locale): string {
  const parts = ymd.split("-");
  if (parts.length !== 3) return ymd;
  const [, month, day] = parts;
  return locale === "en" ? `${month}/${day}` : `${day}/${month}`;
}

export function CashFlowTimelineCard({
  timeline,
  locale: localeProp,
  compact = false,
  className,
}: {
  timeline: CashFlowTimelineResult | null;
  locale?: Locale;
  compact?: boolean;
  className?: string;
}) {
  const contextLocale = useLocale();
  const locale = localeProp ?? contextLocale;
  const t = getComponentsTranslator(locale);
  const [horizon, setHorizon] = useState<30 | 60>(30);

  if (!timeline) return null;

  const summary = horizon === 30 ? timeline.summary30 : timeline.summary60;
  const lowestDateLabel = summary.lowestPoint.date
    ? formatShortDayMonth(summary.lowestPoint.date, locale)
    : "—";

  return (
    <Card className={cn("min-w-0", className)}>
      <CardHeader
        title={t("Linha do tempo do caixa")}
        subtitle={
          compact
            ? t("Projeção dos próximos {days} dias", { days: horizon })
            : t("Projeção diária de saldo para os próximos {days} dias.", { days: horizon })
        }
        action={
          <div
            role="group"
            aria-label={t("Horizonte de dias")}
            className="inline-flex rounded-xl border border-[var(--line)] bg-[var(--surface-2)] p-1"
          >
            <button
              type="button"
              aria-pressed={horizon === 30}
              onClick={() => setHorizon(30)}
              className={cn(
                "inline-flex min-h-11 md:min-h-9 cursor-pointer items-center justify-center rounded-lg px-3 text-xs font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--acento)]",
                horizon === 30
                  ? "bg-[var(--acento)] text-[var(--on-acento)]"
                  : "text-[var(--text-muted)] hover:text-[var(--text)]",
              )}
            >
              {t("30 dias")}
            </button>
            <button
              type="button"
              aria-pressed={horizon === 60}
              onClick={() => setHorizon(60)}
              className={cn(
                "inline-flex min-h-11 md:min-h-9 cursor-pointer items-center justify-center rounded-lg px-3 text-xs font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--acento)]",
                horizon === 60
                  ? "bg-[var(--acento)] text-[var(--on-acento)]"
                  : "text-[var(--text-muted)] hover:text-[var(--text)]",
              )}
            >
              {t("60 dias")}
            </button>
          </div>
        }
      />

      {summary.hasNegativeDip && (
        <p
          role="status"
          className="mb-3 rounded-[var(--radius-sm)] border border-[var(--line)] bg-[var(--surface-2)] px-3 py-2 text-xs font-medium text-[var(--text-out)]"
        >
          {t("Atenção: saldo projetado fica negativo por {days} dia(s) neste horizonte.", {
            days: summary.daysBelowZero,
          })}
        </p>
      )}

      <div
        className={cn(
          "grid gap-3 rounded-[var(--radius-sm)] bg-[var(--surface-2)]/60 p-3",
          compact ? "grid-cols-1" : "grid-cols-1 sm:grid-cols-2",
        )}
      >
        <div className="min-w-0">
          <p className="text-xs font-medium text-[var(--text-muted)]">
            {t("Menor saldo projetado")}
          </p>
          <div className="mt-1 flex flex-wrap items-baseline gap-2">
            <SensitiveMoney
              cents={summary.lowestPoint.balanceCents}
              locale={locale}
              className={cn(
                "tnum text-base font-semibold",
                summary.lowestPoint.balanceCents < 0
                  ? "text-[var(--text-out)]"
                  : "text-[var(--text)]",
              )}
            />
            <span className="tnum text-xs text-[var(--text-muted)]">
              {t("em {date}", { date: lowestDateLabel })}
            </span>
          </div>
        </div>

        <div className="min-w-0">
          <p className="text-xs font-medium text-[var(--text-muted)]">
            {t("Saldo ao fim do período")}
          </p>
          <div className="mt-1">
            <SensitiveMoney
              cents={summary.endingBalanceCents}
              locale={locale}
              className={cn(
                "tnum text-base font-semibold",
                summary.endingBalanceCents < 0
                  ? "text-[var(--text-out)]"
                  : "text-[var(--text)]",
              )}
            />
          </div>
        </div>
      </div>

      {!compact && (
        <div className="mt-4">
          {summary.eventCount === 0 ? (
            <p className="text-xs text-[var(--text-muted)]">
              {t("Sem eventos futuros projetados.")}
            </p>
          ) : null}
          <CashFlowTimelineChart
            points={summary.points}
            hasNegativeDip={summary.hasNegativeDip}
          />
        </div>
      )}
    </Card>
  );
}
