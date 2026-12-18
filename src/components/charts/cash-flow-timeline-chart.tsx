"use client";

import { useId, useMemo } from "react";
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
import type { CashFlowEvent, CashFlowTimelinePoint } from "@/lib/cash-flow-timeline";
import { formatDayMonth } from "@/lib/dates";
import type { Locale } from "@/lib/i18n/config";
import { useLocale } from "@/lib/i18n/context";
import { getComponentsTranslator } from "@/lib/i18n/dictionaries/components";
import { formatAxisCents } from "@/lib/money";
import { useHideValues } from "@/components/privacy-values";
import { ChartFrame, useChartTouch } from "./chart-frame";
import { chartMoney, getMoneyScale } from "./chart-utils";
import { VIZ } from "./palette";

const axisTick = {
  fontSize: 12,
  fill: VIZ.axis,
  fontFamily: "var(--font-mono)",
  fontVariantNumeric: "tabular-nums",
};

export type CashFlowChartRow = {
  dayKey: string;
  date: string;
  label: string;
  balanceCents: number;
  inflowsCents: number;
  outflowsCents: number;
};

export function toCashFlowChartRows(
  points: CashFlowTimelinePoint[],
  locale: Locale,
): CashFlowChartRow[] {
  return points.map((pt) => ({
    dayKey: pt.date,
    date: pt.date,
    label: formatDayMonth(`${pt.date}T12:00:00Z`, locale),
    balanceCents: pt.balanceCents,
    inflowsCents: pt.inflowsCents,
    outflowsCents: pt.outflowsCents,
  }));
}

type TooltipPayloadItem = {
  value?: number;
  payload?: CashFlowChartRow;
};

function CashFlowTooltip({
  active,
  payload,
  eventsByDate,
}: {
  active?: boolean;
  payload?: TooltipPayloadItem[];
  eventsByDate: Map<string, CashFlowEvent[]>;
}) {
  const locale = useLocale();
  const t = getComponentsTranslator(locale);
  const { hidden } = useHideValues();

  const row = payload?.[0]?.payload;
  if (!active || !row) return null;

  const events = eventsByDate.get(row.date) ?? [];

  return (
    <div className="max-w-xs rounded-xl border border-[var(--line-strong)] bg-[var(--surface-2)] p-3 text-xs text-[var(--text)]">
      <p className="mb-1.5 font-medium">{row.label}</p>
      <div className="flex items-baseline justify-between gap-3">
        <span className="text-[var(--text-muted)]">{t("Saldo projetado")}</span>
        <span className="tnum font-semibold">
          {hidden ? "••••" : chartMoney(row.balanceCents, locale)}
        </span>
      </div>
      {events.length > 0 && (
        <div className="mt-2 border-t border-[var(--line)] pt-2">
          <p className="mb-1 text-[11px] font-medium text-[var(--text-muted)]">
            {t("Movimentações do dia")}
          </p>
          <ul className="space-y-1">
            {events.map((ev, idx) => (
              <li
                key={`${ev.label}-${idx}`}
                className="flex items-baseline justify-between gap-3"
              >
                <span className="truncate">{ev.label}</span>
                <span
                  className="tnum shrink-0 font-medium"
                  style={{ color: ev.kind === "INCOME" ? VIZ.in : VIZ.out }}
                >
                  {hidden
                    ? "••••"
                    : `${ev.kind === "INCOME" ? "+" : "−"} ${chartMoney(ev.amountCents, locale)}`}
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}

export function CashFlowTimelineChart({
  points,
  hasNegativeDip,
  title,
  loading = false,
}: {
  points: CashFlowTimelinePoint[];
  hasNegativeDip: boolean;
  title?: string;
  loading?: boolean;
}) {
  const locale = useLocale();
  const t = getComponentsTranslator(locale);
  const { hidden } = useHideValues();
  const gradientId = `cashflow-${useId()}`;

  const data = useMemo(() => toCashFlowChartRows(points, locale), [points, locale]);
  const eventsByDate = useMemo(
    () => new Map(points.map((pt) => [pt.date, pt.events])),
    [points],
  );

  const touch = useChartTouch(data.length);
  const scale = getMoneyScale(data.map((row) => row.balanceCents));
  const empty = data.length === 0;
  const seriesColor = hasNegativeDip ? VIZ.out : VIZ.in;
  const series = [{ key: "balanceCents", name: t("Saldo projetado"), color: seriesColor }];

  const tickLabels = useMemo(() => {
    if (data.length === 0) return [];
    const count = Math.min(5, data.length);
    return [
      ...new Set(
        Array.from({ length: count }, (_, index) =>
          data[Math.round((index * (data.length - 1)) / Math.max(1, count - 1))].label,
        ),
      ),
    ];
  }, [data]);

  return (
    <ChartFrame
      title={title ?? t("Linha do tempo do caixa")}
      data={data}
      series={series}
      empty={empty}
      loading={loading}
      interaction={touch}
    >
      <ResponsiveContainer width="100%" height="100%" minWidth={0}>
        <AreaChart data={data} margin={{ top: 8, right: 8, bottom: 0, left: 0 }} accessibilityLayer>
          <defs>
            <linearGradient id={gradientId} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor={seriesColor} stopOpacity={0.18} />
              <stop offset="100%" stopColor={seriesColor} stopOpacity={0} />
            </linearGradient>
          </defs>
          <CartesianGrid stroke={VIZ.grid} strokeWidth={1} strokeDasharray="3 3" vertical={false} />
          <XAxis
            dataKey="label"
            tickLine={false}
            axisLine={false}
            ticks={tickLabels}
            interval="preserveStartEnd"
            minTickGap={12}
            tick={axisTick}
          />
          <YAxis
            domain={scale.domain}
            ticks={scale.ticks}
            tickFormatter={(value) =>
              hidden ? "••••" : formatAxisCents(Number(value), locale).replace("-", "−")
            }
            tickLine={false}
            axisLine={false}
            width={76}
            tick={axisTick}
          />
          <ReferenceLine
            y={0}
            stroke={hasNegativeDip ? VIZ.out : VIZ.grid}
            strokeDasharray={hasNegativeDip ? "3 3" : undefined}
          />
          <Tooltip
            active={touch.active === undefined ? undefined : false}
            position={{ x: 0, y: 0 }}
            isAnimationActive={false}
            wrapperStyle={{ maxWidth: "100%" }}
            content={<CashFlowTooltip eventsByDate={eventsByDate} />}
            cursor={{ stroke: VIZ.axis, strokeWidth: 1 }}
          />
          <Area
            type="monotone"
            dataKey="balanceCents"
            name={t("Saldo projetado")}
            stroke={seriesColor}
            strokeWidth={1.75}
            strokeLinecap="round"
            fill={`url(#${gradientId})`}
            dot={false}
            activeDot={{ r: 4 }}
            isAnimationActive={false}
          />
        </AreaChart>
      </ResponsiveContainer>
    </ChartFrame>
  );
}
