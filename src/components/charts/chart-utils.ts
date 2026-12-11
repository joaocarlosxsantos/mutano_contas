/**
 * Utilitários para tratamento de dados zerados ou vazios em gráficos Recharts.
 * Evita o bug de eixos Y renderizarem frações de centavos (ex: R$ 0,01..0,04)
 * quando todos os valores da série são 0.
 */

import { DEFAULT_LOCALE, type Locale } from "@/lib/i18n/config";
import { formatCents, pct } from "@/lib/money";
import { CHART_CATEGORY_PALETTE, VIZ } from "./palette";

export const chartMoney = (value: number, locale: Locale = DEFAULT_LOCALE) => formatCents(value, locale).replace("-", "−");

export type FlowPointLike = {
  entrou?: number;
  saiu?: number;
  sobrou?: number;
  fixo?: number;
  variavel?: number;
};

/**
 * Retorna true se todos os pontos de dados de fluxo financeiro forem zero ou se a lista estiver vazia.
 */
export function isSeriesDataEmpty(data?: FlowPointLike[] | null): boolean {
  if (!data || data.length === 0) return true;
  return data.every((d) => {
    const entrou = Number(d.entrou ?? 0);
    const saiu = Number(d.saiu ?? 0);
    const sobrou = Number(d.sobrou ?? 0);
    const fixo = Number(d.fixo ?? 0);
    const variavel = Number(d.variavel ?? 0);
    return entrou === 0 && saiu === 0 && sobrou === 0 && fixo === 0 && variavel === 0;
  });
}

/**
 * Retorna true se todas as séries de projeção forem zero ou se a lista estiver vazia.
 */
export function isProjectionDataEmpty(
  data?: Array<Record<string, unknown>> | null,
  seriesKeys?: string[] | null,
): boolean {
  if (!data || data.length === 0) return true;
  if (!seriesKeys || seriesKeys.length === 0) return true;

  return data.every((row) =>
    seriesKeys.every((key) => {
      const val = Number(row[key] ?? 0);
      return val === 0;
    }),
  );
}

/**
 * Retorna domínio seguro para Recharts:
 * Quando todos os valores forem zero, usa [0, 1000] centavos (R$ 0 a R$ 10,00)
 * para evitar divisão fracionária de centavos pelo algoritmo automático do Recharts.
 */
export function getZeroSafeDomain(allZero: boolean): [number, number] | ["auto", "auto"] {
  return allZero ? [0, 1000] : ["auto", "auto"];
}

/**
 * Retorna ticks discretos quando os dados forem todos zero, garantindo que não apareçam frações.
 */
export function getZeroSafeTicks(allZero: boolean): number[] | undefined {
  return allZero ? [0, 1000] : undefined;
}

/** Integer-cent scale with a zero baseline and at most four horizontal ticks. */
export function getMoneyScale(values: number[]): { domain: [number, number]; ticks: number[] } {
  const finite = values.filter(Number.isFinite);
  const min = Math.min(0, ...finite);
  const max = Math.max(0, ...finite);
  if (min === max) return { domain: [0, 1000], ticks: [0, 1000] };
  const raw = (max - min) / 3;
  const power = 10 ** Math.floor(Math.log10(raw));
  let step = Math.max(1, ([1, 2, 5, 10].find((factor) => factor * power >= raw) ?? 10) * power);
  let low = Math.floor(min / step) * step;
  let high = Math.ceil(max / step) * step;
  while (Math.round((high - low) / step) > 3) {
    step *= 2;
    low = Math.floor(min / step) * step;
    high = Math.ceil(max / step) * step;
  }
  const ticks = Array.from({ length: Math.round((high - low) / step) + 1 }, (_, i) => low + i * step);
  return { domain: [low || 0, high], ticks };
}

export type CategoryDonutInput = {
  id: string;
  name: string;
  totalCents: number;
};

export type CategoryDonutSlice = {
  id: string;
  name: string;
  totalCents: number;
  pct: number;
  color: string;
};

/** Agrupa as top N categorias de despesa e consolida o restante em "Outras". */
export function buildCategoryDonutSlices(
  slices: CategoryDonutInput[],
  limit = 5,
  othersLabel = "Outras",
): { rows: CategoryDonutSlice[]; totalCents: number } {
  const sorted = slices
    .filter((row) => row.totalCents > 0)
    .toSorted((a, b) => b.totalCents - a.totalCents);

  const totalCents = sorted.reduce((sum, row) => sum + row.totalCents, 0);
  if (totalCents === 0) return { rows: [], totalCents: 0 };

  const count = Math.max(1, Math.floor(limit) || 5);
  const top = sorted.slice(0, count);
  const rest = sorted.slice(count);

  const combined: CategoryDonutInput[] = [...top];
  if (rest.length > 0) {
    combined.push({
      id: "chart-others",
      name: othersLabel,
      totalCents: rest.reduce((sum, row) => sum + row.totalCents, 0),
    });
  }

  const rows: CategoryDonutSlice[] = combined.map((row, index) => ({
    id: row.id,
    name: row.name,
    totalCents: row.totalCents,
    pct: pct(row.totalCents, totalCents),
    color: CHART_CATEGORY_PALETTE[index % CHART_CATEGORY_PALETTE.length],
  }));

  return { rows, totalCents };
}

export type PatrimonyBarRow = {
  key: "available" | "invested" | "liabilities" | "netWorth";
  label: string;
  amountCents: number;
  fill: string;
};

/** Monta a série comparativa de composição patrimonial e compromissos. */
export function buildPatrimonyData(
  input: {
    availableCents: number;
    investedCents: number;
    invoicesAndDebtsCents: number;
    netWorthCents: number;
  },
  labels: {
    available: string;
    invested: string;
    liabilities: string;
    netWorth: string;
  },
): PatrimonyBarRow[] {
  return [
    { key: "available", label: labels.available, amountCents: input.availableCents, fill: VIZ.in },
    { key: "invested", label: labels.invested, amountCents: input.investedCents, fill: "var(--text-info)" },
    { key: "liabilities", label: labels.liabilities, amountCents: Math.max(0, input.invoicesAndDebtsCents), fill: VIZ.out },
    {
      key: "netWorth",
      label: labels.netWorth,
      amountCents: input.netWorthCents,
      fill: input.netWorthCents < 0 ? VIZ.out : VIZ.balance,
    },
  ];
}
