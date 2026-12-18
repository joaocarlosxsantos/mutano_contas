"use client";

import { useId } from "react";
import { Bar, BarChart, CartesianGrid, Cell, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import type { FutureInstallmentMonth } from "@/lib/card-installments";
import { monthShortLabel } from "@/lib/dates";
import type { Locale } from "@/lib/i18n/config";
import { useLocale } from "@/lib/i18n/context";
import { getComponentsTranslator } from "@/lib/i18n/dictionaries/components";
import { formatAxisCents } from "@/lib/money";
import { useHideValues } from "@/components/privacy-values";
import { ChartFrame, useChartTouch } from "./chart-frame";
import { getMoneyScale } from "./chart-utils";
import { VIZ } from "./palette";
import { MoneyTooltip } from "./tooltip";

const axisTick = {
  fontSize: 12,
  fill: VIZ.axis,
  fontFamily: "var(--font-mono)",
  fontVariantNumeric: "tabular-nums",
};

const commitmentSeries = [
  { key: "installmentsCents", name: "Parcelas (listrado)", color: VIZ.out, dash: "2 2" },
  { key: "recurringCents", name: "Assinaturas no cartão", color: VIZ.variable },
];

export function toFutureInstallmentsChartRows(
  months: FutureInstallmentMonth[],
  locale: Locale,
) {
  return months.map((row) => {
    const match = /^(\d{4})-(\d{2})$/.exec(row.ref);
    const label = match
      ? monthShortLabel({ year: Number(match[1]), month: Number(match[2]) }, locale)
      : row.ref;
    return {
      monthRef: row.ref,
      label,
      installmentsCents: row.installmentsCents,
      recurringCents: row.recurringCents,
      totalCents: row.totalCents,
    };
  });
}

export function FutureInstallmentsChart({
  months,
  loading = false,
}: {
  months: FutureInstallmentMonth[];
  loading?: boolean;
}) {
  const locale = useLocale();
  const t = getComponentsTranslator(locale);
  const { hidden } = useHideValues();
  const patternId = `installments-${useId()}`;

  const data = toFutureInstallmentsChartRows(months, locale);

  const touch = useChartTouch(data.length, true);
  const scale = getMoneyScale(data.map((row) => row.installmentsCents + row.recurringCents));
  const empty = !data.some((row) => row.installmentsCents > 0 || row.recurringCents > 0);

  return (
    <ChartFrame
      title={t("Comprometimento futuro no cartão")}
      data={data}
      series={commitmentSeries.map((item) => ({ ...item, name: t(item.name) }))}
      empty={empty}
      loading={loading}
      interaction={touch}
    >
      <ResponsiveContainer width="100%" height="100%" minWidth={0}>
        <BarChart data={data} margin={{ top: 8, right: 8, bottom: 0, left: 0 }} accessibilityLayer>
          <defs>
            <pattern id={patternId} width="6" height="6" patternTransform="rotate(45)" patternUnits="userSpaceOnUse">
              <rect width="6" height="6" fill={VIZ.out} />
              <line x1="0" y1="0" x2="0" y2="6" stroke="var(--surface)" strokeWidth={1.5} />
            </pattern>
          </defs>
          <CartesianGrid stroke={VIZ.grid} strokeWidth={1} strokeDasharray="3 3" vertical={false} />
          <XAxis dataKey="label" tickLine={false} axisLine={false} minTickGap={12} tick={axisTick} />
          <YAxis
            domain={scale.domain}
            ticks={scale.ticks}
            tickFormatter={(value) => (hidden ? "••••" : formatAxisCents(Number(value), locale))}
            tickLine={false}
            axisLine={false}
            width={76}
            tick={axisTick}
          />
          <Tooltip
            active={touch.active === undefined ? undefined : false}
            position={{ x: 0, y: 0 }}
            isAnimationActive={false}
            wrapperStyle={{ maxWidth: "100%" }}
            content={<MoneyTooltip />}
            cursor={{ stroke: VIZ.axis, strokeWidth: 1 }}
          />
          <Bar
            dataKey="installmentsCents"
            stackId="commitments"
            name={t("Parcelas")}
            fill={`url(#${patternId})`}
            maxBarSize={14}
            isAnimationActive={false}
          >
            {data.map((row) => (
              <Cell key={row.monthRef} />
            ))}
          </Bar>
          <Bar
            dataKey="recurringCents"
            stackId="commitments"
            name={t("Assinaturas no cartão")}
            fill={VIZ.variable}
            maxBarSize={14}
            radius={[4, 4, 0, 0]}
            isAnimationActive={false}
          >
            {data.map((row) => (
              <Cell key={row.monthRef} />
            ))}
          </Bar>
        </BarChart>
      </ResponsiveContainer>
    </ChartFrame>
  );
}
