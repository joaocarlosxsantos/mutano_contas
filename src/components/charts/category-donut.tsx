"use client";

import { useSyncExternalStore } from "react";
import { Cell, Pie, PieChart, ResponsiveContainer, Tooltip } from "recharts";
import { useLocale } from "@/lib/i18n/context";
import { getIntlLocale } from "@/lib/i18n/config";
import { getComponentsTranslator } from "@/lib/i18n/dictionaries/components";
import { formatCents } from "@/lib/money";
import type { CategorySlice } from "@/server/queries";
import { useHideValues } from "@/components/privacy-values";
import { buildCategoryDonutSlices } from "./chart-utils";
import { MoneyTooltip } from "./tooltip";

const subscribe = () => () => {};

/**
 * Gráfico Donut de despesas por categoria (Top 5 + Outras) com total central
 * e legenda clara em porcentagem e valor.
 */
export function CategoryDonutChart({
  slices,
  limit = 5,
  loading = false,
}: {
  slices: CategorySlice[];
  limit?: number;
  loading?: boolean;
}) {
  const locale = useLocale();
  const t = getComponentsTranslator(locale);
  const { hidden } = useHideValues();
  const intlLocale = getIntlLocale(locale);
  const hydrated = useSyncExternalStore(subscribe, () => true, () => false);

  const { rows, totalCents } = buildCategoryDonutSlices(slices, limit, t("Outras"));
  const busy = loading || !hydrated;
  const empty = rows.length === 0 || totalCents <= 0;

  if (busy || empty) {
    return (
      <p
        role="status"
        aria-busy={busy}
        className="flex h-44 items-center justify-center rounded-xl border border-[var(--line)] bg-[var(--surface)] px-4 text-center text-sm text-[var(--text-muted)]"
      >
        {busy ? t("Carregando gráfico…") : t("Sem despesas no período")}
      </p>
    );
  }

  return (
    <figure
      className="min-w-0 w-full"
      aria-label={t("Despesas por categoria: {total} no total.", {
        total: hidden ? t("Valor oculto") : formatCents(totalCents, locale),
      })}
    >
      <div className="grid min-w-0 grid-cols-1 items-center gap-4 sm:grid-cols-[minmax(0,180px)_minmax(0,1fr)]">
        <div
          role="img"
          aria-label={t("Distribuição de despesas por categoria")}
          className="relative mx-auto h-44 w-44 max-w-full shrink-0"
        >
          <ResponsiveContainer width="100%" height="100%" minWidth={0}>
            <PieChart accessibilityLayer>
              <Pie
                data={rows}
                dataKey="totalCents"
                nameKey="name"
                innerRadius="62%"
                outerRadius="88%"
                paddingAngle={2}
                stroke="var(--surface)"
                strokeWidth={2}
                isAnimationActive={false}
              >
                {rows.map((row) => (
                  <Cell key={row.id} fill={row.color} />
                ))}
              </Pie>
              <Tooltip
                isAnimationActive={false}
                wrapperStyle={{ maxWidth: "100%", zIndex: 20 }}
                content={<MoneyTooltip />}
              />
            </PieChart>
          </ResponsiveContainer>

          <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center px-4 text-center">
            <span className="text-[0.6875rem] font-medium text-[var(--text-muted)]">
              {t("Total")}
            </span>
            <span className="tnum mt-0.5 max-w-full truncate text-xs font-semibold text-[var(--text)]">
              {hidden ? "••••" : formatCents(totalCents, locale)}
            </span>
          </div>
        </div>

        <ul className="min-w-0 space-y-2 text-xs" role="list">
          {rows.map((row) => (
            <li key={row.id} className="flex min-w-0 items-baseline justify-between gap-2">
              <span className="flex min-w-0 items-center gap-2 font-medium text-[var(--text)]">
                <span
                  aria-hidden="true"
                  className="size-2.5 shrink-0 rounded-[3px]"
                  style={{ background: row.color }}
                />
                <span className="truncate">{row.name}</span>
              </span>
              <span className="tnum flex shrink-0 items-baseline gap-2 whitespace-nowrap">
                <span className="font-medium text-[var(--text)]">
                  {hidden ? "••••" : formatCents(row.totalCents, locale)}
                </span>
                <span className="text-[var(--text-muted)]">
                  {row.pct.toLocaleString(intlLocale)}%
                </span>
              </span>
            </li>
          ))}
        </ul>
      </div>
    </figure>
  );
}
