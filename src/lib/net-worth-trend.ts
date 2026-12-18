/**
 * Evolução histórica do patrimônio líquido — funções puras (PESQ-04).
 *
 * Ponto de partida: o patrimônio atual (mesmo número do `getBalances`).
 * Voltando mês a mês, desfazemos os fluxos de cada mês:
 *   - contas: subtrai receitas e soma despesas do mês seguinte em diante;
 *   - metas externas (sem conta vinculada): subtrai os aportes posteriores;
 *   - dívidas: soma os pagamentos posteriores (o saldo devedor era maior).
 * Nenhum valor é gravado: tudo sai dos lançamentos que já existem.
 */

export type NetWorthTrendCurrent = {
  /** Disponível + investido (mesma base de `getBalances`). */
  accountsCents: number;
  /** Metas sem conta vinculada (ou de conta arquivada). */
  externalGoalsCents: number;
  /** Saldo devedor, positivo. */
  debtCents: number;
};

export type NetWorthTrendMonthFlow = {
  /** Variação das contas no mês (receitas − despesas). */
  accountsFlowCents: number;
  /** Variação das metas externas no mês (aportes com sinal). */
  externalGoalsDeltaCents: number;
  /** Pagamentos de dívida no mês (positivo). */
  debtPaymentCents: number;
};

export type NetWorthTrendInput = {
  /** Meses em ordem crescente; o último é o mês corrente. */
  monthKeys: string[];
  current: NetWorthTrendCurrent;
  /** Fluxos por `monthKey`. Meses ausentes contam como zero. */
  flows: Record<string, NetWorthTrendMonthFlow | undefined>;
};

export type NetWorthTrendPoint = {
  monthKey: string;
  netWorthCents: number;
  accountsCents: number;
  externalGoalsCents: number;
  /** Sempre >= 0. */
  debtCents: number;
};

export type NetWorthTrendSummary = {
  startNetWorthCents: number;
  endNetWorthCents: number;
  deltaCents: number;
  /** null quando o patrimônio inicial é zero (variação percentual indefinida). */
  deltaPct: number | null;
};

const EMPTY_FLOW: NetWorthTrendMonthFlow = { accountsFlowCents: 0, externalGoalsDeltaCents: 0, debtPaymentCents: 0 };

/**
 * Reconstrói o patrimônio de cada mês. O último ponto é exatamente o atual.
 * Um mês anterior é o mês seguinte menos os fluxos do mês seguinte.
 */
export function buildNetWorthTrend(input: NetWorthTrendInput): NetWorthTrendPoint[] {
  const { monthKeys, current, flows } = input;
  if (monthKeys.length === 0) return [];

  const points: NetWorthTrendPoint[] = new Array(monthKeys.length);
  let accounts = current.accountsCents;
  let goals = current.externalGoalsCents;
  let debt = current.debtCents;

  for (let i = monthKeys.length - 1; i >= 0; i--) {
    const key = monthKeys[i];
    const debtClamped = Math.max(0, debt);
    points[i] = {
      monthKey: key,
      netWorthCents: accounts + goals - debtClamped,
      accountsCents: accounts,
      externalGoalsCents: goals,
      debtCents: debtClamped,
    };

    // Desfaz o fluxo deste mês para chegar ao fim do mês anterior.
    const flow = flows[key] ?? EMPTY_FLOW;
    accounts -= flow.accountsFlowCents;
    goals -= flow.externalGoalsDeltaCents;
    debt += flow.debtPaymentCents;
  }

  return points;
}

/** Últimos `months` pontos (a janela visível no painel). */
export function sliceNetWorthWindow(points: NetWorthTrendPoint[], months: number): NetWorthTrendPoint[] {
  if (months <= 0) return [];
  return points.slice(Math.max(0, points.length - months));
}

/** Resumo da janela: variação do primeiro ao último ponto. */
export function summarizeNetWorthWindow(points: NetWorthTrendPoint[]): NetWorthTrendSummary | null {
  if (points.length === 0) return null;
  const start = points[0].netWorthCents;
  const end = points[points.length - 1].netWorthCents;
  const delta = end - start;
  return {
    startNetWorthCents: start,
    endNetWorthCents: end,
    deltaCents: delta,
    deltaPct: start === 0 ? null : Math.round((delta / Math.abs(start)) * 1000) / 10,
  };
}

/** Chave `YYYY-MM` de um mês (year, month 1-12). */
export function toMonthKey(year: number, month: number): string {
  return `${year}-${String(month).padStart(2, "0")}`;
}

/** `count` chaves de mês em ordem crescente, terminando em `current`. */
export function lastMonthKeys(count: number, current: { year: number; month: number }): string[] {
  const keys: string[] = [];
  let y = current.year;
  let m = current.month;
  for (let i = 0; i < count; i++) {
    keys.unshift(toMonthKey(y, m));
    m -= 1;
    if (m === 0) {
      m = 12;
      y -= 1;
    }
  }
  return keys;
}
