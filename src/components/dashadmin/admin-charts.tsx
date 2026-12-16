"use client";

import { useSyncExternalStore } from "react";
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  ComposedChart,
  Line,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { Card, CardHeader } from "@/components/ui/card";
import type { DailyAccessPoint, DailyCountPoint } from "@/server/admin/metrics";

const subscribe = () => () => {};

function formatShortDay(isoDay: string): string {
  const parts = isoDay.split("-");
  if (parts.length !== 3) return isoDay;
  return `${parts[2]}/${parts[1]}`;
}

function ChartTooltipBox({
  active,
  label,
  payload,
}: {
  active?: boolean;
  label?: string;
  payload?: Array<{ name?: string; value?: number; color?: string }>;
}) {
  if (!active || !payload?.length) return null;
  return (
    <div className="rounded-xl border border-[var(--line-strong)] bg-[var(--surface)] px-3 py-2 text-xs shadow-[var(--shadow-card)]">
      <p className="mb-1 font-medium text-[var(--text)]">{label}</p>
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

function ChartPlaceholder() {
  return (
    <div className="flex h-60 items-center justify-center rounded-xl border border-[var(--line)] bg-[var(--surface-2)] text-sm text-[var(--text-muted)]">
      Carregando gráfico…
    </div>
  );
}

export function AdminCharts({
  accessDaily30d,
  usersDaily30d,
  txDaily30d,
  txByOrigin,
  usersByProfile,
}: {
  accessDaily30d: DailyAccessPoint[];
  usersDaily30d: DailyCountPoint[];
  txDaily30d: DailyCountPoint[];
  txByOrigin: Array<{ origin: string; count: number }>;
  usersByProfile: Array<{ profile: string; count: number }>;
}) {
  const hydrated = useSyncExternalStore(
    subscribe,
    () => true,
    () => false,
  );

  const accessData = accessDaily30d.map((d) => ({
    label: formatShortDay(d.day),
    views: d.views,
  }));

  const txMap = new Map(txDaily30d.map((d) => [d.day, d.count]));
  const growthData = usersDaily30d.map((d) => ({
    label: formatShortDay(d.day),
    novosUsuarios: d.count,
    transacoes: txMap.get(d.day) ?? 0,
  }));

  const profileLabels: Record<string, string> = {
    integracao_total: "Integração total",
    hibrido: "Híbrido",
    manual: "Manual",
  };

  const originData = txByOrigin.map((item) => ({
    name: item.origin,
    count: item.count,
  }));

  const profileData = usersByProfile.map((item) => ({
    name: profileLabels[item.profile] ?? item.profile,
    count: item.count,
  }));

  return (
    <div className="grid min-w-0 grid-cols-1 gap-4 lg:grid-cols-2">
      <Card>
        <CardHeader
          title="Acessos diários (30d)"
          subtitle="Visualizações agregadas por dia sem identificação de usuário"
        />
        <div className="h-60 min-w-0 w-full">
          {!hydrated ? (
            <ChartPlaceholder />
          ) : (
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={accessData} margin={{ top: 8, right: 8, left: -18, bottom: 0 }}>
                <defs>
                  <linearGradient id="dashadminAccessGrad" x1="0" y1="0" x2="0" y2="1">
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
                  minTickGap={18}
                />
                <YAxis
                  allowDecimals={false}
                  tick={{ fontSize: 11, fill: "var(--text-muted)" }}
                  tickLine={false}
                  axisLine={false}
                />
                <Tooltip content={<ChartTooltipBox />} />
                <Area
                  type="monotone"
                  dataKey="views"
                  name="Acessos"
                  stroke="var(--acento)"
                  strokeWidth={2}
                  fill="url(#dashadminAccessGrad)"
                />
              </AreaChart>
            </ResponsiveContainer>
          )}
        </div>
      </Card>

      <Card>
        <CardHeader
          title="Novos usuários e transações (30d)"
          subtitle="Cadastros diários vs volume de lançamentos criados"
        />
        <div className="h-60 min-w-0 w-full">
          {!hydrated ? (
            <ChartPlaceholder />
          ) : (
            <ResponsiveContainer width="100%" height="100%">
              <ComposedChart data={growthData} margin={{ top: 8, right: 8, left: -18, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="var(--line)" vertical={false} />
                <XAxis
                  dataKey="label"
                  tick={{ fontSize: 11, fill: "var(--text-muted)" }}
                  tickLine={false}
                  axisLine={false}
                  minTickGap={18}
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
                  width={34}
                />
                <Tooltip content={<ChartTooltipBox />} />
                <Bar
                  yAxisId="right"
                  dataKey="transacoes"
                  name="Transações"
                  fill="var(--text-info)"
                  opacity={0.75}
                  radius={[4, 4, 0, 0]}
                />
                <Line
                  yAxisId="left"
                  type="monotone"
                  dataKey="novosUsuarios"
                  name="Novos usuários"
                  stroke="var(--acento)"
                  strokeWidth={2}
                  dot={false}
                />
              </ComposedChart>
            </ResponsiveContainer>
          )}
        </div>
      </Card>

      <Card>
        <CardHeader
          title="Origem das transações"
          subtitle="Distribuição acumulada por canal de entrada"
        />
        <div className="h-56 min-w-0 w-full">
          {!hydrated ? (
            <ChartPlaceholder />
          ) : originData.length === 0 ? (
            <p className="flex h-full items-center justify-center rounded-xl border border-[var(--line)] text-sm text-[var(--text-muted)]">
              Sem transações registradas.
            </p>
          ) : (
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={originData} margin={{ top: 8, right: 8, left: -12, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="var(--line)" vertical={false} />
                <XAxis
                  dataKey="name"
                  tick={{ fontSize: 11, fill: "var(--text-muted)" }}
                  tickLine={false}
                  axisLine={false}
                />
                <YAxis
                  allowDecimals={false}
                  tick={{ fontSize: 11, fill: "var(--text-muted)" }}
                  tickLine={false}
                  axisLine={false}
                />
                <Tooltip content={<ChartTooltipBox />} />
                <Bar
                  dataKey="count"
                  name="Transações"
                  fill="var(--acento)"
                  radius={[6, 6, 0, 0]}
                />
              </BarChart>
            </ResponsiveContainer>
          )}
        </div>
      </Card>

      <Card>
        <CardHeader
          title="Perfil de uso dos usuários"
          subtitle="Preferência de fluxo financeiro configurada"
        />
        <div className="h-56 min-w-0 w-full">
          {!hydrated ? (
            <ChartPlaceholder />
          ) : profileData.length === 0 ? (
            <p className="flex h-full items-center justify-center rounded-xl border border-[var(--line)] text-sm text-[var(--text-muted)]">
              Sem usuários cadastrados.
            </p>
          ) : (
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={profileData} margin={{ top: 8, right: 8, left: -12, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="var(--line)" vertical={false} />
                <XAxis
                  dataKey="name"
                  tick={{ fontSize: 11, fill: "var(--text-muted)" }}
                  tickLine={false}
                  axisLine={false}
                />
                <YAxis
                  allowDecimals={false}
                  tick={{ fontSize: 11, fill: "var(--text-muted)" }}
                  tickLine={false}
                  axisLine={false}
                />
                <Tooltip content={<ChartTooltipBox />} />
                <Bar
                  dataKey="count"
                  name="Usuários"
                  fill="var(--text-info)"
                  radius={[6, 6, 0, 0]}
                />
              </BarChart>
            </ResponsiveContainer>
          )}
        </div>
      </Card>
    </div>
  );
}
