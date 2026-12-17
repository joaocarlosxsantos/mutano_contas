"use client";

import { useSyncExternalStore } from "react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { useLocale } from "@/lib/i18n/context";
import { getComponentsTranslator } from "@/lib/i18n/dictionaries/components";
import { formatAxisCents, formatCents } from "@/lib/money";
import { useHideValues } from "@/components/privacy-values";
import { buildPatrimonyData, getMoneyScale } from "./chart-utils";
import { VIZ } from "./palette";
import { MoneyTooltip } from "./tooltip";

const subscribe = () => () => {};

const axisTick = {
  fontSize: 11,
  fill: VIZ.axis,
  fontFamily: "var(--font-mono)",
  fontVariantNumeric: "tabular-nums",
};

/**
 * Gráfico de barras horizontais comparando Disponível em Contas, Investido,
 * Faturas / Dívidas e Patrimônio Líquido.
 */
export function PatrimonyChart({
  availableCents,
  investedCents,
  invoicesAndDebtsCents,
  netWorthCents,
  loading = false,
}: {
  availableCents: number;
  investedCents: number;
  invoicesAndDebtsCents: number;
  netWorthCents: number;
  loading?: boolean;
}) {
  const locale = useLocale();
  const t = getComponentsTranslator(locale);
  const { hidden } = useHideValues();
  const hydrated = useSyncExternalStore(subscribe, () => true, () => false);

  const data = buildPatrimonyData(
    { availableCents, investedCents, invoicesAndDebtsCents, netWorthCents },
    {
      available: t("Disponível em contas"),
      invested: t("Investido"),
      liabilities: t("Faturas / Dívidas"),
      netWorth: t("Patrimônio líquido"),
    },
  );

  const busy = loading || !hydrated;
  const empty = data.every((row) => row.amountCents === 0);
  const scale = getMoneyScale(data.map((row) => row.amountCents));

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

  return (
    <figure
      className="min-w-0 w-full max-w-full"
      aria-label={t("Composição patrimonial: patrimônio líquido de {total}.", {
        total: hidden ? t("Valor oculto") : formatCents(netWorthCents, locale),
      })}
    >
      <div
        role="img"
        aria-label={t("Gráfico de composição patrimonial e compromissos")}
        className="h-52 md:h-64 min-w-0 w-full max-w-full overflow-hidden"
      >
        <ResponsiveContainer width="100%" height="100%" minWidth={0}>
          <BarChart
            data={data}
            layout="vertical"
            margin={{ top: 4, right: 12, bottom: 4, left: 4 }}
            barCategoryGap="24%"
            accessibilityLayer
          >
            <CartesianGrid stroke={VIZ.grid} strokeWidth={1} strokeDasharray="3 3" horizontal={false} />
            <XAxis
              type="number"
              domain={scale.domain}
              ticks={scale.ticks}
              tickFormatter={(value) => (hidden ? "••••" : formatAxisCents(Number(value), locale).replace("-", "−"))}
              tickLine={false}
              axisLine={false}
              tick={axisTick}
            />
            <YAxis
              type="category"
              dataKey="label"
              width={118}
              tickLine={false}
              axisLine={false}
              tick={{ fontSize: 12, fill: "var(--text-muted)" }}
            />
            <ReferenceLine x={0} stroke={VIZ.grid} />
            <Tooltip
              isAnimationActive={false}
              wrapperStyle={{ maxWidth: "100%", zIndex: 20 }}
              content={<MoneyTooltip />}
              cursor={{ fill: "var(--surface-2)", opacity: 0.45 }}
            />
            <Bar
              dataKey="amountCents"
              name={t("Valor")}
              maxBarSize={22}
              radius={[0, 4, 4, 0]}
              isAnimationActive={false}
            >
              {data.map((row) => (
                <Cell key={row.key} fill={row.fill} />
              ))}
            </Bar>
          </BarChart>
        </ResponsiveContainer>
      </div>
    </figure>
  );
}
