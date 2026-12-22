"use client";

import { useState } from "react";
import { cn } from "@/lib/cn";
import type { Locale } from "@/lib/i18n/config";
import { useLocale } from "@/lib/i18n/context";
import { getComponentsTranslator } from "@/lib/i18n/dictionaries/components";
import {
  sliceNetWorthWindow,
  summarizeNetWorthWindow,
  type NetWorthTrendPoint,
} from "@/lib/net-worth-trend";
import { useHideValues } from "@/components/privacy-values";
import { NetWorthTrendChart, type NetWorthTrendMode } from "@/components/charts/net-worth-trend-chart";
import { Card, CardHeader } from "@/components/ui/card";
import { SensitiveMoney } from "@/components/ui/money";

export type NetWorthTrendWindow = 6 | 12;

/** Variação em %: oculta junto com os valores quando a privacidade está ativa. */
export function formatTrendPercent(deltaPct: number | null, hidden: boolean, locale: Locale): string {
  if (hidden) return "••••";
  if (deltaPct === null) return "—";
  const intl = locale === "en" ? "en-US" : "pt-BR";
  const sign = deltaPct > 0 ? "+" : "";
  return `${sign}${deltaPct.toLocaleString(intl, { minimumFractionDigits: 1, maximumFractionDigits: 1 })}%`;
}

/** Cartão com a evolução retroativa do patrimônio líquido (6 ou 12 meses). */
export function NetWorthTrendCard({
  trend,
  className,
}: {
  trend: { points: NetWorthTrendPoint[]; currentNetWorthCents: number };
  className?: string;
}) {
  const locale = useLocale();
  const t = getComponentsTranslator(locale);
  const { hidden } = useHideValues();
  const [windowMonths, setWindowMonths] = useState<NetWorthTrendWindow>(12);
  const [mode, setMode] = useState<NetWorthTrendMode>("net");

  const points = sliceNetWorthWindow(trend.points, windowMonths);
  const summary = summarizeNetWorthWindow(points);

  return (
    <Card className={cn("@container min-w-0 overflow-hidden", className)}>
      <CardHeader
        title={t("Evolução do patrimônio")}
        subtitle={t("Patrimônio líquido mês a mês, reconstruído a partir de lançamentos, metas e pagamentos de dívidas.")}
        action={
          <div className="flex min-w-0 max-w-full flex-wrap gap-2">
            <div
              role="group"
              aria-label={t("Período")}
              className="inline-flex min-w-0 max-w-full flex-wrap rounded-xl border border-[var(--line)] bg-[var(--surface-2)] p-1"
            >
              {([6, 12] as const).map((months) => (
                <button
                  key={months}
                  type="button"
                  aria-pressed={windowMonths === months}
                  onClick={() => setWindowMonths(months)}
                  className={cn(
                    "inline-flex min-h-11 md:min-h-9 cursor-pointer items-center justify-center rounded-lg px-3 text-xs font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--acento)]",
                    windowMonths === months
                      ? "bg-[var(--acento)] text-[var(--on-acento)]"
                      : "text-[var(--text-muted)] hover:text-[var(--text)]",
                  )}
                >
                  {months === 6 ? t("6 meses") : t("12 meses")}
                </button>
              ))}
            </div>
            <div
              role="group"
              aria-label={t("Visualização")}
              className="inline-flex min-w-0 max-w-full flex-wrap rounded-xl border border-[var(--line)] bg-[var(--surface-2)] p-1"
            >
              {([
                ["net", t("Líquido")],
                ["split", t("Ativos e dívidas")],
              ] as const).map(([value, label]) => (
                <button
                  key={value}
                  type="button"
                  aria-pressed={mode === value}
                  onClick={() => setMode(value)}
                  className={cn(
                    "inline-flex min-h-11 md:min-h-9 cursor-pointer items-center justify-center rounded-lg px-3 text-xs font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--acento)]",
                    mode === value
                      ? "bg-[var(--acento)] text-[var(--on-acento)]"
                      : "text-[var(--text-muted)] hover:text-[var(--text)]",
                  )}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>
        }
      />

      {summary && (
        <dl className="mb-4 grid min-w-0 grid-cols-1 gap-3 @md:grid-cols-3">
          <div className="min-w-0">
            <dt className="text-xs text-[var(--text-muted)]">{t("Início do período")}</dt>
            <dd className="tnum min-w-0 max-w-full break-words text-base font-medium">
              <SensitiveMoney cents={summary.startNetWorthCents} locale={locale} />
            </dd>
          </div>
          <div className="min-w-0">
            <dt className="text-xs text-[var(--text-muted)]">{t("Agora")}</dt>
            <dd className="tnum min-w-0 max-w-full break-words text-base font-medium">
              <SensitiveMoney cents={summary.endNetWorthCents} locale={locale} />
            </dd>
          </div>
          <div className="min-w-0">
            <dt className="text-xs text-[var(--text-muted)]">{t("Variação no período")}</dt>
            <dd className="tnum flex min-w-0 max-w-full flex-wrap items-baseline gap-x-2 gap-y-0.5 break-words text-base font-medium">
              <SensitiveMoney cents={summary.deltaCents} locale={locale} />
              <span className="text-xs text-[var(--text-muted)]">
                {formatTrendPercent(summary.deltaPct, hidden, locale)}
              </span>
            </dd>
          </div>
        </dl>
      )}

      <NetWorthTrendChart points={points} mode={mode} />
    </Card>
  );
}
