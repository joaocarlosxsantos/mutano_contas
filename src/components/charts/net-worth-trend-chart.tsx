"use client";

import { useSyncExternalStore } from "react";
import {
  Area,
  AreaChart,
  CartesianGrid,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import type { Locale } from "@/lib/i18n/config";
import { useLocale } from "@/lib/i18n/context";
import { getComponentsTranslator } from "@/lib/i18n/dictionaries/components";
import { formatAxisCents, formatCents } from "@/lib/money";
import { monthShortLabel, type MonthRef } from "@/lib/dates";
import type { NetWorthTrendPoint } from "@/lib/net-worth-trend";
import { useHideValues } from "@/components/privacy-values";
import { getMoneyScale } from "./chart-utils";
import { VIZ } from "./palette";
import { MoneyTooltip } from "./tooltip";

export type NetWorthTrendMode = "net" | "split";

/**
 * Linha do gráfico. Chaves só com dados: nunca usar "ref" (React 19 trata como prop
 * especial e quebra o recharts). Ver net-worth-trend-chart.test.ts.
 */
export type NetWorthTrendChartRow = {
  monthKey: string;
  label: string;
  netWorth: number;
  assets: number;
  debts: number;
};

export function toNetWorthChartRows(points: NetWorthTrendPoint[], locale: Locale): NetWorthTrendChartRow[] {
  return points.map((point) => {
    const [year, month] = point.monthKey.split("-").map(Number);
    const ref: MonthRef = { year, month };
    return {
      monthKey: point.monthKey,
      label: monthShortLabel(ref, locale),
      netWorth: point.netWorthCents,
      assets: point.accountsCents + point.externalGoalsCents,
      debts: point.debtCents,
    };
  });
}

/** Eixo Y e ticks: valores somem quando a privacidade está ativa. */
export function formatTrendTick(value: number, hidden: boolean, locale: Locale): string {
  if (hidden) return "••••";
  return formatAxisCents(value, locale).replace("-", "−");
}

/** Texto para o aria-label: nunca expõe o valor quando oculto. */
export function formatTrendMoney(cents: number, hidden: boolean, locale: Locale): string {
  return hidden ? "••••" : formatCents(cents, locale);
}

const subscribe = () => () => {};

const axisTick = {
  fontSize: 11,
  fill: VIZ.axis,
  fontFamily: "var(--font-mono)",
  fontVariantNumeric: "tabular-nums",
};

/** Área temporal do patrimônio líquido mês a mês (modo "net") ou ativos × dívidas ("split"). */
export function NetWorthTrendChart({
  points,
  mode = "net",
  loading = false,
}: {
  points: NetWorthTrendPoint[];
  mode?: NetWorthTrendMode;
  loading?: boolean;
}) {
  const locale = useLocale();
  const t = getComponentsTranslator(locale);
  const { hidden } = useHideValues();
  const hydrated = useSyncExternalStore(subscribe, () => true, () => false);

  const rows = toNetWorthChartRows(points, locale);
  const busy = loading || !hydrated;
  const empty = rows.length === 0 || rows.every((row) => row.netWorth === 0 && row.assets === 0 && row.debts === 0);

  if (busy || empty) {
    return (
      <p
        role="status"
        aria-busy={busy}
        className="flex h-52 md:h-64 items-center justify-center rounded-xl border border-[var(--line)] bg-[var(--surface)] px-4 text-center text-sm text-[var(--text-muted)]"
      >
        {busy ? t("Carregando gráfico…") : t("Sem dados no período")}
      </p>
    );
  }

  const values = mode === "net"
    ? rows.map((row) => row.netWorth)
    : rows.flatMap((row) => [row.assets, row.debts]);
  const scale = getMoneyScale(values);
  const first = points[0];
  const last = points[points.length - 1];

  return (
    <figure
      className="min-w-0 w-full max-w-full"
      aria-label={t("Evolução do patrimônio líquido: de {start} para {end}.", {
        start: formatTrendMoney(first.netWorthCents, hidden, locale),
        end: formatTrendMoney(last.netWorthCents, hidden, locale),
      })}
    >
      <div
        role="img"
        aria-label={t("Gráfico de evolução do patrimônio líquido mês a mês")}
        className="h-52 md:h-64 min-w-0 w-full max-w-full overflow-hidden"
      >
        <ResponsiveContainer width="100%" height="100%" minWidth={0}>
          <AreaChart data={rows} margin={{ top: 8, right: 12, bottom: 4, left: 4 }} accessibilityLayer>
            <CartesianGrid stroke={VIZ.grid} strokeWidth={1} strokeDasharray="3 3" vertical={false} />
            <XAxis
              dataKey="label"
              tickLine={false}
              axisLine={false}
              tick={{ fontSize: 11, fill: "var(--text-muted)" }}
              interval="preserveStartEnd"
            />
            <YAxis
              domain={scale.domain}
              ticks={scale.ticks}
              tickFormatter={(value) => formatTrendTick(Number(value), hidden, locale)}
              tickLine={false}
              axisLine={false}
              width={hidden ? 48 : 96}
              tick={axisTick}
            />
            <ReferenceLine y={0} stroke={VIZ.grid} />
            <Tooltip
              isAnimationActive={false}
              wrapperStyle={{ maxWidth: "100%", zIndex: 20 }}
              content={<MoneyTooltip />}
            />
            {mode === "net" ? (
              <Area
                type="monotone"
                dataKey="netWorth"
                name={t("Patrimônio líquido")}
                stroke={VIZ.balance}
                fill={VIZ.balance}
                fillOpacity={0.12}
                strokeWidth={2}
                isAnimationActive={false}
              />
            ) : (
              <>
                <Area
                  type="monotone"
                  dataKey="assets"
                  name={t("Ativos")}
                  stroke={VIZ.in}
                  fill={VIZ.in}
                  fillOpacity={0.12}
                  strokeWidth={2}
                  isAnimationActive={false}
                />
                <Area
                  type="monotone"
                  dataKey="debts"
                  name={t("Dívidas")}
                  stroke={VIZ.out}
                  fill={VIZ.out}
                  fillOpacity={0.12}
                  strokeWidth={2}
                  isAnimationActive={false}
                />
              </>
            )}
          </AreaChart>
        </ResponsiveContainer>
      </div>
    </figure>
  );
}
