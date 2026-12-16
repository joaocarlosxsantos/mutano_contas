"use client";

import { useState, useSyncExternalStore } from "react";
import {
  Area,
  Bar,
  CartesianGrid,
  ComposedChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { Card, CardHeader } from "@/components/ui/card";
import type { UserGrowthPoint } from "@/server/admin/metrics";

const subscribe = () => () => {};

type PeriodKey = "7d" | "30d" | "90d" | "all";

const PERIOD_OPTIONS: Array<{ key: PeriodKey; label: string; days: number | null }> = [
  { key: "7d", label: "7d", days: 7 },
  { key: "30d", label: "30d", days: 30 },
  { key: "90d", label: "90d", days: 90 },
  { key: "all", label: "Tudo", days: null },
];

function formatShortDay(isoDay: string): string {
  const parts = isoDay.split("-");
  if (parts.length !== 3) return isoDay;
  return `${parts[2]}/${parts[1]}`;
}

function formatFullDay(isoDay: string): string {
  const parts = isoDay.split("-");
  if (parts.length !== 3) return isoDay;
  return `${parts[2]}/${parts[1]}/${parts[0]}`;
}

function GrowthTooltipBox({
  active,
  payload,
}: {
  active?: boolean;
  payload?: Array<{
    name?: string;
    value?: number;
    color?: string;
    payload?: { day?: string };
  }>;
}) {
  if (!active || !payload?.length) return null;
  const isoDay = payload[0]?.payload?.day ?? "";
  return (
    <div className="rounded-xl border border-[var(--line-strong)] bg-[var(--surface)] px-3 py-2 text-xs shadow-[var(--shadow-card)]">
      <p className="mb-1 font-medium text-[var(--text)]">{formatFullDay(isoDay)}</p>
      <ul className="space-y-0.5">
        {payload.map((entry, idx) => (
          <li key={idx} className="flex items-center justify-between gap-4 text-[var(--text-muted)]">
            <span className="inline-flex items-center gap-1.5">
              <span
                aria-hidden="true"
                className="size-2 rounded-full"
                style={{ backgroundColor: entry.color ?? "var(--acento)" }}
              />
              {entry.name}
            </span>
            <span className="tnum font-semibold text-[var(--text)]">
              {Number(entry.value ?? 0).toLocaleString("pt-BR")}
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}

export function UserGrowthTimeline({ timeline }: { timeline: UserGrowthPoint[] }) {
  const hydrated = useSyncExternalStore(
    subscribe,
    () => true,
    () => false,
  );
  const [period, setPeriod] = useState<PeriodKey>(timeline.length === 0 ? "30d" : "all");

  const selectedOption = PERIOD_OPTIONS.find((opt) => opt.key === period) ?? PERIOD_OPTIONS[3];
  const visiblePoints =
    selectedOption.days === null ? timeline : timeline.slice(-selectedOption.days);

  const chartData = visiblePoints.map((point) => ({
    day: point.day,
    label: formatShortDay(point.day),
    totalUsers: point.totalUsers,
    newUsers: point.newUsers,
  }));

  const currentTotal =
    visiblePoints.length > 0 ? visiblePoints[visiblePoints.length - 1].totalUsers : 0;
  const periodNewUsers = visiblePoints.reduce((acc, p) => acc + p.newUsers, 0);
  const baseBeforeWindow =
    visiblePoints.length > 0 ? visiblePoints[0].totalUsers - visiblePoints[0].newUsers : 0;
  const growthPct =
    baseBeforeWindow > 0 ? (periodNewUsers / baseBeforeWindow) * 100 : null;
  const isCappedTo365d = period === "all" && timeline.length >= 365;

  return (
    <Card>
      <CardHeader
        title="Linha do tempo de crescimento de usuários"
        subtitle={
          isCappedTo365d
            ? "Evolução acumulada da base e cadastros diários (janela máxima dos últimos 365 dias)"
            : "Evolução acumulada da base e cadastros diários"
        }
        action={
          <div
            role="group"
            aria-label="Período da linha do tempo"
            className="inline-flex flex-wrap items-center gap-1 rounded-xl border border-[var(--line)] bg-[var(--surface-2)] p-1"
          >
            {PERIOD_OPTIONS.map((opt) => {
              const active = opt.key === period;
              return (
                <button
                  key={opt.key}
                  type="button"
                  aria-pressed={active}
                  onClick={() => setPeriod(opt.key)}
                  className={`inline-flex min-h-11 cursor-pointer items-center justify-center rounded-lg px-3 text-xs font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--acento)] md:min-h-8 ${
                    active
                      ? "bg-[var(--acento)] text-[var(--on-acento)]"
                      : "text-[var(--text-muted)] hover:bg-[var(--surface-3)] hover:text-[var(--text)]"
                  }`}
                >
                  {opt.label}
                </button>
              );
            })}
          </div>
        }
      />

      <div className="mb-4 flex min-w-0 flex-wrap items-center gap-3 sm:gap-6">
        <div className="min-w-0">
          <p className="text-xs text-[var(--text-muted)]">Total acumulado</p>
          <p className="tnum text-xl font-semibold text-[var(--text)]">
            {currentTotal.toLocaleString("pt-BR")}
          </p>
        </div>

        <div className="min-w-0">
          <p className="text-xs text-[var(--text-muted)]">
            Novos ({isCappedTo365d ? "últimos 365 dias" : selectedOption.label})
          </p>
          <p className="tnum text-xl font-semibold text-[var(--text-info)]">
            +{periodNewUsers.toLocaleString("pt-BR")}
          </p>
        </div>

        {growthPct !== null ? (
          <div className="min-w-0">
            <p className="text-xs text-[var(--text-muted)]">Crescimento no período</p>
            <p className="tnum text-xl font-semibold text-[var(--text-in)]">
              +{growthPct.toLocaleString("pt-BR", { maximumFractionDigits: 1 })}%
            </p>
          </div>
        ) : null}
      </div>

      <div className="h-64 min-w-0 w-full sm:h-72">
        {!hydrated ? (
          <div className="flex h-full items-center justify-center rounded-xl border border-[var(--line)] bg-[var(--surface-2)] text-sm text-[var(--text-muted)]">
            Carregando gráfico…
          </div>
        ) : chartData.length === 0 ? (
          <p className="flex h-full items-center justify-center rounded-xl border border-[var(--line)] bg-[var(--surface-2)] px-4 text-center text-sm text-[var(--text-muted)]">
            Nenhum usuário cadastrado até o momento.
          </p>
        ) : (
          <ResponsiveContainer width="100%" height="100%">
            <ComposedChart data={chartData} margin={{ top: 8, right: 8, left: -14, bottom: 0 }}>
              <defs>
                <linearGradient id="dashadminGrowthAreaGrad" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="5%" stopColor="var(--acento)" stopOpacity={0.28} />
                  <stop offset="95%" stopColor="var(--acento)" stopOpacity={0.02} />
                </linearGradient>
              </defs>
              <CartesianGrid strokeDasharray="3 3" stroke="var(--line)" vertical={false} />
              <XAxis
                dataKey="label"
                tick={{ fontSize: 11, fill: "var(--text-muted)" }}
                tickLine={false}
                axisLine={false}
                minTickGap={20}
              />
              <YAxis
                yAxisId="left"
                allowDecimals={false}
                tick={{ fontSize: 11, fill: "var(--text-muted)" }}
                tickLine={false}
                axisLine={false}
              />
              <YAxis
                yAxisId="right"
                orientation="right"
                allowDecimals={false}
                tick={{ fontSize: 11, fill: "var(--text-muted)" }}
                tickLine={false}
                axisLine={false}
                width={32}
              />
              <Tooltip content={<GrowthTooltipBox />} />
              <Bar
                yAxisId="right"
                dataKey="newUsers"
                name="Novos no dia"
                fill="var(--text-info)"
                opacity={0.55}
                radius={[4, 4, 0, 0]}
                maxBarSize={18}
              />
              <Area
                yAxisId="left"
                type="monotone"
                dataKey="totalUsers"
                name="Total acumulado"
                stroke="var(--acento)"
                strokeWidth={2}
                fill="url(#dashadminGrowthAreaGrad)"
              />
            </ComposedChart>
          </ResponsiveContainer>
        )}
      </div>
    </Card>
  );
}
