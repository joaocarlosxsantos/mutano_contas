import { createHash } from "node:crypto";
import { todayRef } from "@/lib/dates";
import { formatCents } from "@/lib/money";
import { safeLabel } from "@/server/telegram/ai-policy";
import type { InsightData } from "@/server/telegram/insights";
import type { loadSpendingForecast } from "@/server/telegram/spending-forecast";
import { eventSchema, type NotificationEvent } from "./policy";

type Balance = { availableCents: number; totalIncomplete: boolean; investedCents?: number; netWorthCents?: number; accounts?: { type: string }[] };
type Analysis = Awaited<ReturnType<typeof loadSpendingForecast>>;
export type SummaryBudgetItem = { name?: string; spentCents: number; limitCents: number };
export type SummaryGainContext = {
  previousExpenseCents?: number;
  budgets?: SummaryBudgetItem[];
};
export type SummaryGainInput = SummaryGainContext & {
  weekly?: boolean;
  currentExpenseCents?: number;
  dailyAllowanceCents?: number;
  remainingTodayCents?: number;
  spentTodayCents?: number;
  projectedBalanceCents?: number;
};
export type SummaryGainHighlight = {
  text: string;
  actionUrl: "/painel" | "/orcamento";
};

const money = (cents: number) => formatCents(cents).replace(/\u00a0/g, " ");
const label = (value: string) => safeLabel(value).replace(/[\r\n\t]/g, " ").slice(0, 45);
const identity = (value: string) => createHash("sha256").update(value).digest("hex").slice(0, 24);

/** Builds a concrete, non-punitive gain highlight strictly from real available data. */
export function buildSummaryGainHighlight(input: SummaryGainInput): SummaryGainHighlight | null {
  if (
    input.weekly &&
    input.previousExpenseCents !== undefined &&
    input.previousExpenseCents > 0 &&
    input.currentExpenseCents !== undefined &&
    input.currentExpenseCents >= 0 &&
    input.currentExpenseCents < input.previousExpenseCents
  ) {
    const savedCents = input.previousExpenseCents - input.currentExpenseCents;
    const pct = Math.round((savedCents / input.previousExpenseCents) * 100);
    if (pct >= 1 && savedCents >= 100) {
      return {
        text: `Você gastou ${pct}% menos esta semana (-${money(savedCents)}) vs. semana anterior.`,
        actionUrl: "/painel",
      };
    }
  }

  const activeBudgets = (input.budgets ?? []).filter((b) => b.limitCents > 0);
  if (activeBudgets.length > 0) {
    const withinGoal = activeBudgets.filter((b) => b.spentCents <= b.limitCents);
    if (withinGoal.length > 0) {
      const text =
        withinGoal.length === activeBudgets.length
          ? activeBudgets.length === 1
            ? "Seu orçamento está dentro da meta neste mês."
            : `Todos os ${activeBudgets.length} orçamentos estão dentro da meta neste mês.`
          : `${withinGoal.length} de ${activeBudgets.length} orçamentos estão dentro da meta neste mês.`;
      return { text, actionUrl: "/orcamento" };
    }
    return {
      text: `${activeBudgets.length === 1 ? "1 orçamento passou" : `${activeBudgets.length} orçamentos passaram`} do limite previsto — ajuste os tetos no orçamento.`,
      actionUrl: "/orcamento",
    };
  }

  if (
    input.dailyAllowanceCents !== undefined &&
    input.dailyAllowanceCents > 0 &&
    input.remainingTodayCents !== undefined &&
    Number.isFinite(input.remainingTodayCents)
  ) {
    if (input.remainingTodayCents > 0) {
      const text =
        input.spentTodayCents === 0
          ? `Teto diário preservado: você ainda tem ${money(input.remainingTodayCents)} livres hoje.`
          : `Você segue dentro do teto diário: restam ${money(input.remainingTodayCents)} de ${money(input.dailyAllowanceCents)} hoje.`;
      return { text, actionUrl: "/painel" };
    }
    return {
      text: `Teto diário de ${money(input.dailyAllowanceCents)} atingido hoje — veja no painel como equilibrar os próximos dias.`,
      actionUrl: "/painel",
    };
  }

  if (input.projectedBalanceCents !== undefined && input.projectedBalanceCents > 0) {
    return {
      text: `Ritmo positivo no mês: projeção de sobra de ${money(input.projectedBalanceCents)}.`,
      actionUrl: "/painel",
    };
  }

  if (
    input.weekly &&
    input.previousExpenseCents !== undefined &&
    input.previousExpenseCents > 0 &&
    input.currentExpenseCents !== undefined &&
    input.currentExpenseCents > input.previousExpenseCents
  ) {
    const extraCents = input.currentExpenseCents - input.previousExpenseCents;
    return {
      text: `Gastos da semana ficaram ${money(extraCents)} acima da semana anterior — confira os detalhes no painel.`,
      actionUrl: "/painel",
    };
  }

  return null;
}

export function dailyFinancialEvent(userId: string, key: string, now: Date, weekly: boolean, balance: Balance,
  movement: { incomeCents: number; expenseCents: number }, analysis: Analysis | undefined, context?: SummaryGainContext) {
  const lines: string[] = [];
  const highlight = buildSummaryGainHighlight({
    weekly,
    currentExpenseCents: movement.expenseCents,
    previousExpenseCents: context?.previousExpenseCents,
    budgets: context?.budgets,
    dailyAllowanceCents: analysis?.daily?.dailyAllowanceCents,
    remainingTodayCents: analysis?.daily?.remainingTodayCents,
    spentTodayCents: analysis?.spentTodayCents,
    projectedBalanceCents: analysis?.forecast?.projectedBalanceCents,
  });
  if (highlight) {
    lines.push(highlight.text);
  }
  if (analysis?.forecast) {
    const projected = analysis.forecast.projectedBalanceCents;
    const limits = [analysis.historyDays < 14 ? "histórico curto" : "", balance.totalIncomplete ? "dados parciais" : ""].filter(Boolean);
    lines.push(`Projeção mensal: ${projected >= 0 ? "sobra" : "falta"} de ${money(Math.abs(projected))}${limits.length ? ` (${limits.join(", ")})` : ""}. Confira o mês no app.`);
  }
  if (!analysis) lines.push("Projeção mensal e gasto possível de hoje indisponíveis com os dados atuais.");
  if (analysis && Number.isFinite(analysis.spentTodayCents)) {
    lines.push(`Hoje: gasto variável ${money(analysis.spentTodayCents)} de teto estimado ${money(analysis.daily.dailyAllowanceCents)}; restante ${money(analysis.daily.remainingTodayCents)} (renda prevista).`);
  }
  const day = todayRef(now);
  const end = new Date(`${day}T00:00:00Z`).getTime() - 86_400_000;
  const start = end - (weekly ? 6 : 0) * 86_400_000;
  const short = (t: number) => { const iso = new Date(t).toISOString(); return `${iso.slice(8, 10)}/${iso.slice(5, 7)}`; };
  lines.push(`${weekly ? `Últimos sete dias (${short(start)}–${short(end)})` : `Ontem (${short(end)})`}: entrou ${money(movement.incomeCents)} · gastou ${money(movement.expenseCents)}.`);
  lines.push(`Disponível${balance.totalIncomplete ? " parcial" : ""}: ${money(balance.availableCents)}. Investido: ${money(balance.investedCents ?? 0)}.`);
  const ctaUrl = highlight?.actionUrl ?? "/painel";
  return eventSchema.parse({ userId, category: "summary", type: weekly ? "WEEKLY_SUMMARY" : "DAILY_SUMMARY", body: lines.join("\n").slice(0, 3800), actionUrl: ctaUrl, dedupeKey: key });
}

/** Financial fact + civil period, never a hash of a mutable amount/message. */
export function financialInsightEvents(userId: string, day: string, raw: InsightData, spendingEnabled: boolean): NotificationEvent[] {
  const events: NotificationEvent[] = [];
  if (!spendingEnabled) return events;
  for (const c of raw.categories) {
    const mean = c.historyCents / 30;
    if (c.historyCount < 5 || c.historyDays < 3 || mean <= 0 || c.todayCents <= mean * 1.5 || c.todayCents - mean < 1000) continue;
    events.push(eventSchema.parse({ userId, category: "spending", type: "CATEGORY_SPENDING", body: `Gasto registrado hoje acima do usual em ${label(c.name)}: ${money(c.todayCents)}. Reveja os lançamentos no app.`,
      actionUrl: "/insights", dedupeKey: `spending:${c.id ?? identity(c.name)}:${day}` }));
  }
  for (const sub of raw.subscriptions ?? []) {
    // A projected recurrence has no posted occurrence date and cannot trigger a charge alert.
    if (sub.lastChargedOn !== day || sub.currentCents <= 0) continue;
    const increased = sub.hasPriceIncrease && sub.previousCents !== undefined && sub.previousCents > 0 && sub.currentCents > sub.previousCents;
    const diffCents = increased ? sub.currentCents - sub.previousCents! : 0;
    const detail = increased
      ? `; antes ${money(sub.previousCents!)}, aumento de +${money(diffCents)}/mês = ${money(diffCents * 12)}/ano`
      : ` (${money(sub.currentCents * 12)}/ano)`;
    events.push(eventSchema.parse({ userId, category: "spending", type: "SUBSCRIPTION_CHARGE",
      body: `Assinatura cobrada: ${label(sub.name)}, ${money(sub.currentCents)}${detail}. Confira em Recorrentes.`, actionUrl: "/recorrentes",
      dedupeKey: `subscription:${sub.lastChargeId ?? identity(`${sub.name}:${sub.lastChargedOn}`)}` }));
  }
  return events;
}
