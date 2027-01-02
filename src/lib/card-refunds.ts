import type { MonthSummary } from "./finance";

export type SignedSummaryRow = {
  kind: string;
  nature: string;
  total: number | string;
};

export type SignedCategoryRow = {
  id: string | null;
  name: string | null;
  color: string | null;
  nature: string | null;
  total: number | string;
};

export type NetCategorySlice = {
  id: string;
  name: string;
  color: string;
  nature: "FIXED" | "VARIABLE";
  totalCents: number;
};

/**
 * Consolida linhas agregadas (`INCOME`, `EXPENSE`, `CARD_REFUND`) em um `MonthSummary`
 * garantindo que estornos/reembolsos no cartão (`CARD_REFUND`) abatam despesas
 * (piso >= 0) em vez de inflar receitas (`incomeCents`), e mantendo
 * `fixedCents + variableCents === expenseCents`.
 */
export function summarizeLedgerRows(rows: readonly SignedSummaryRow[]): MonthSummary {
  let incomeCents = 0;
  let fixedExpense = 0;
  let variableExpense = 0;
  let fixedRefund = 0;
  let variableRefund = 0;

  for (const r of rows) {
    const total = Number(r.total ?? 0);
    if (!Number.isFinite(total) || total === 0) continue;
    if (r.kind === "INCOME") {
      incomeCents += total;
    } else if (r.kind === "CARD_REFUND") {
      if (r.nature === "FIXED") fixedRefund += total;
      else variableRefund += total;
    } else if (r.kind === "EXPENSE") {
      if (r.nature === "FIXED") fixedExpense += total;
      else variableExpense += total;
    }
  }

  let fixedCents = fixedExpense - fixedRefund;
  let variableCents = variableExpense - variableRefund;

  if (fixedCents < 0) {
    variableCents += fixedCents;
    fixedCents = 0;
  }
  if (variableCents < 0) {
    fixedCents += variableCents;
    variableCents = 0;
  }

  fixedCents = Math.max(0, fixedCents);
  variableCents = Math.max(0, variableCents);
  const expenseCents = fixedCents + variableCents;

  return { incomeCents, expenseCents, fixedCents, variableCents };
}

/**
 * Converte totais líquidos por categoria (despesas positivas menos estornos de cartão
 * negativos na mesma categoria) em fatias `>= 0` cuja soma fecha exatamente com
 * `Math.max(0, totalDespesas - totalEstornosCartao)`.
 *
 * - Quando o estorno está na mesma categoria da compra, abate 100% daquela categoria.
 * - Quando sobra estorno excedente (ex.: estorno classificado em categoria de receita
 *   como "Estornos" ou maior que a despesa da categoria), o excedente é distribuído
 *   proporcionalmente em centavos inteiros (método do maior resto) entre as categorias
 *   positivas remanescentes para que a soma das categorias nunca divirja do resumo mensal.
 */
export function netCategorySlices(rows: readonly SignedCategoryRow[]): NetCategorySlice[] {
  const positive: NetCategorySlice[] = [];
  let excessRefundCents = 0;

  for (const r of rows) {
    const total = Number(r.total ?? 0);
    if (!Number.isFinite(total) || total === 0) continue;
    if (total < 0) {
      excessRefundCents += -total;
      continue;
    }
    positive.push({
      id: r.id ?? "sem-categoria",
      name: r.name ?? "Sem categoria",
      color: r.color ?? "#94a3b8",
      nature: (r.nature === "FIXED" ? "FIXED" : "VARIABLE") as "FIXED" | "VARIABLE",
      totalCents: total,
    });
  }

  if (positive.length === 0) return [];

  if (excessRefundCents === 0) {
    return positive.sort((a, b) => b.totalCents - a.totalCents || a.id.localeCompare(b.id));
  }

  const grossPositive = positive.reduce((acc, s) => acc + s.totalCents, 0);
  if (excessRefundCents >= grossPositive) return [];

  // Distribuição inteira proporcional via método do maior resto (Hamilton)
  const allocations = positive.map((slice, index) => {
    const exact = (excessRefundCents * slice.totalCents) / grossPositive;
    const base = Math.min(slice.totalCents, Math.floor(exact));
    return {
      index,
      base,
      fraction: exact - base,
      cap: slice.totalCents,
      id: slice.id,
    };
  });

  let remaining = excessRefundCents - allocations.reduce((acc, a) => acc + a.base, 0);
  const order = [...allocations].sort(
    (a, b) => b.fraction - a.fraction || b.cap - a.cap || a.id.localeCompare(b.id),
  );

  for (const entry of order) {
    if (remaining <= 0) break;
    if (entry.base < entry.cap) {
      entry.base += 1;
      remaining -= 1;
    }
  }

  const deductionByIndex = new Map(allocations.map((a) => [a.index, a.base]));

  return positive
    .map((slice, index) => ({
      ...slice,
      totalCents: Math.max(0, slice.totalCents - (deductionByIndex.get(index) ?? 0)),
    }))
    .filter((s) => s.totalCents > 0)
    .sort((a, b) => b.totalCents - a.totalCents || a.id.localeCompare(b.id));
}

/**
 * Calcula a data civil de vencimento ("YYYY-MM-DD") para uma fatura `ref` ("YYYY-MM")
 * e `dueDay` (1..31), limitando ao último dia do mês.
 */
export function invoiceDueDateForRef(ref: string, dueDay: number | null | undefined): string | null {
  if (!dueDay || !Number.isInteger(dueDay) || dueDay < 1 || dueDay > 31) return null;
  const match = /^(\d{4})-(\d{2})$/.exec(ref);
  if (!match) return null;
  const year = Number.parseInt(match[1]!, 10);
  const month = Number.parseInt(match[2]!, 10);
  if (month < 1 || month > 12) return null;
  const lastDay = new Date(Date.UTC(year, month, 0)).getUTCDate();
  const clampedDay = Math.min(dueDay, lastDay);
  return `${match[1]}-${match[2]}-${String(clampedDay).padStart(2, "0")}`;
}
