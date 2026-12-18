import { isValidElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const data = vi.hoisted(() => ({
  income: 0, expense: 0, previousExpense: 0, comparisonExpense: 0, expectedIncome: 0, hasCard: false,
  lastReviewedMonth: null as string | null,
}));
vi.mock("@/lib/auth", () => ({ requireUserId: async () => "owner" }));
vi.mock("@/server/queries", () => ({
  getUser: async () => ({ name: "Teste", monthlyIncomeCents: data.expectedIncome, emergencyMonths: 6, usageProfile: "manual", lastReviewedMonth: data.lastReviewedMonth }),
  getMonthSummary: async (_id: string, ref: { month: number }) => ({ incomeCents: ref.month === 3 ? data.income : 0, expenseCents: ref.month === 3 ? data.expense : data.previousExpense, fixedCents: 0, variableCents: 0 }),
  getMonthSummaryThroughDay: async (_id: string, ref: { month: number }) => ({ incomeCents: 0, expenseCents: ref.month === 3 ? data.comparisonExpense : data.previousExpense, fixedCents: 0, variableCents: 0 }),
  getMonthlySeries: async () => [], getCategoryBreakdown: async () => [], getCardCategoryBreakdown: async () => [],
  getTopExpenses: async () => [], getAvgMonthlyCostCents: async () => 0, getTotalSavedCents: async () => 0,
  getEmergencyFundSavedCents: async () => 0, getBudgetOverview: async () => ({ rows: [] }),
  getRecurringStatus: async () => ({ pending: [], pendingIncomeCents: 0, pendingExpenseCents: 0 }),
  getDebtOverview: async () => ({ debts: [] }), getGoals: async () => [], getOnboardingChecklist: async () => ({ journey: { profile: "manual", steps: [] } }),
  getBalances: async () => ({ accounts: [], availableCents: 0, debtBalanceCents: 0, netWorthCents: 0, investedCents: 0 }),
  getBillsForMonth: async () => [],
  getCreditCardsOverview: async () => (data.hasCard ? [{ id: "c1", name: "Nubank", invoiceCents: 10000 }] : []),
  getAtypicalSpendingToday: spyAtypical, getDetectedSubscriptions: async () => [],
}));
import { emptyFutureCardCommitments } from "@/lib/card-installments";
import { emptyMerchantInsights } from "@/lib/merchant-insights";
const spyForecast = vi.hoisted(() => vi.fn(async () => ({})));
const spyDaily = vi.hoisted(() => vi.fn(async () => ({
  daily: { dailyAllowanceCents: 0, remainingTodayCents: 0, availableForRestOfMonthCents: 0, pendingCommitmentsCents: 0, daysRemainingWithToday: 1, status: "exceeded" },
  spentTodayCents: 0, historyDays: 0,
})));
const spyAtypical = vi.hoisted(() => vi.fn(async () => []));
const spyCardCommitments = vi.hoisted(() => vi.fn(async () => emptyFutureCardCommitments()));
const spyMerchantInsights = vi.hoisted(() => vi.fn(async () => emptyMerchantInsights()));
const spyCashFlowTimeline = vi.hoisted(() => vi.fn(async () => null));
const spyNetWorthTrend = vi.hoisted(() => vi.fn(async () => null));
const spyMonthlyReview = vi.hoisted(() => vi.fn(async () => null));
vi.mock("@/server/monthly-review", () => ({
  getMonthlyReviewSummary: spyMonthlyReview,
  isMonthlyReviewDue: (now: Date, lastReviewedMonth: string | null | undefined) => {
    const day = now.getUTCDate();
    const y = now.getUTCFullYear();
    const m = now.getUTCMonth() + 1;
    const prev = m === 1 ? { year: y - 1, month: 12 } : { year: y, month: m - 1 };
    const key = `${prev.year}-${String(prev.month).padStart(2, "0")}`;
    return { due: day >= 1 && day <= 5 && lastReviewedMonth !== key, targetMonthRef: prev, targetMonthKey: key };
  },
}));
vi.mock("@/server/net-worth-trend", () => ({ getNetWorthTrend: spyNetWorthTrend }));
vi.mock("@/server/dashboard-forecast", () => ({ getDashboardForecast: spyForecast }));
vi.mock("@/server/card-installments", () => ({ getFutureCardCommitments: spyCardCommitments }));
vi.mock("@/server/merchant-insights", () => ({ getMerchantInsights: spyMerchantInsights }));
vi.mock("@/server/cash-flow-timeline", () => ({ getCashFlowTimeline: spyCashFlowTimeline }));
vi.mock("@/server/telegram/spending-forecast", () => ({ loadSpendingForecast: spyDaily }));
vi.mock("@/components/month-switcher", () => ({ MonthSwitcher: () => null }));
vi.mock("@/components/recurring-banner", () => ({ RecurringBanner: () => null }));
vi.mock("@/components/monthly-review-banner", () => ({ MonthlyReviewBanner: () => null }));
vi.mock("@/app/(app)/painel/onboarding-card", () => ({ OnboardingCard: () => null }));

import DashboardPage from "@/app/(app)/painel/page";
import InsightsPage from "@/app/(app)/insights/page";
import { DailyBudgetCard } from "@/app/(app)/painel/daily-budget-card";
import { MonthlyFlowChart, FixedVariableChart } from "@/components/charts/monthly-flow";
import { PatrimonyChart } from "@/components/charts/patrimony-chart";
import { OnboardingCard } from "@/app/(app)/painel/onboarding-card";

function containsType(node: ReactNode, target: unknown): boolean {
  if (Array.isArray(node)) return node.some((item) => containsType(item, target));
  if (!isValidElement<{ children?: ReactNode; tabs?: Array<{ content?: ReactNode }> }>(node)) return false;
  if (node.type === target) return true;
  if (containsType(node.props.children, target)) return true;
  if (Array.isArray(node.props.tabs)) {
    return node.props.tabs.some((tab) => containsType(tab?.content, target));
  }
  return false;
}

function containsDailyBudget(node: ReactNode): boolean {
  return containsType(node, DailyBudgetCard);
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date("2026-03-31T12:00:00Z"));
  Object.assign(data, { income: 0, expense: 0, previousExpense: 0, comparisonExpense: 0, expectedIncome: 0, hasCard: false, lastReviewedMonth: null });
  spyForecast.mockClear();
  spyDaily.mockClear();
  spyAtypical.mockClear();
  spyCardCommitments.mockClear();
  spyMerchantInsights.mockClear();
  spyCashFlowTimeline.mockClear();
  spyNetWorthTrend.mockClear();
  spyMonthlyReview.mockClear();
});
afterEach(() => vi.useRealTimers());
const params = () => ({ searchParams: Promise.resolve({ m: "2026-03" }) });

describe("cota diária nas páginas", () => {
  it.each([
    [0, 0, 0, false], [0, 0, 100000, false], [1000, 0, 0, true],
    [1000, 0, 100000, true], [0, 100000, 0, true],
  ])("painel com despesa %i, entrada %i e renda cadastrada %i", async (expense, income, expectedIncome, visible) => {
    Object.assign(data, { expense, income, expectedIncome });
    expect(containsDailyBudget(await DashboardPage(params()))).toBe(visible);
  });
  it("pula previsões e atípicos quando !hasData e executa quando hasData", async () => {
    await DashboardPage(params());
    expect(spyForecast).not.toHaveBeenCalled();
    expect(spyDaily).not.toHaveBeenCalled();
    expect(spyAtypical).not.toHaveBeenCalled();
    expect(spyCardCommitments).not.toHaveBeenCalled();
    expect(spyCashFlowTimeline).not.toHaveBeenCalled();
    expect(spyNetWorthTrend).not.toHaveBeenCalled();

    data.income = 500000;
    await DashboardPage(params());
    expect(spyForecast).toHaveBeenCalledTimes(1);
    expect(spyDaily).toHaveBeenCalledTimes(1);
    expect(spyAtypical).toHaveBeenCalledTimes(1);
    expect(spyCardCommitments).not.toHaveBeenCalled();
    expect(spyCashFlowTimeline).toHaveBeenCalledTimes(1);
    expect(spyNetWorthTrend).toHaveBeenCalledTimes(1);
    expect(spyMonthlyReview).not.toHaveBeenCalled();

    data.hasCard = true;
    await DashboardPage(params());
    expect(spyCardCommitments).toHaveBeenCalledTimes(1);
  });
  it("só consulta getMonthlyReviewSummary nos dias 1-5 quando hasData e ainda não revisado", async () => {
    vi.setSystemTime(new Date("2026-03-03T12:00:00Z"));
    await DashboardPage(params());
    expect(spyMonthlyReview).not.toHaveBeenCalled();

    data.income = 500000;
    data.lastReviewedMonth = "2026-02";
    await DashboardPage(params());
    expect(spyMonthlyReview).not.toHaveBeenCalled();

    data.lastReviewedMonth = null;
    await DashboardPage(params());
    expect(spyMonthlyReview).toHaveBeenCalledTimes(1);
  });
  it("insights não mostra a cota acima do estado vazio", async () => {
    expect(containsDailyBudget(await InsightsPage(params()))).toBe(false);
    expect(spyCardCommitments).not.toHaveBeenCalled();
    expect(spyMerchantInsights).not.toHaveBeenCalled();
    data.income = 100000;
    expect(containsDailyBudget(await InsightsPage(params()))).toBe(true);
    expect(spyCardCommitments).toHaveBeenCalledTimes(1);
    expect(spyMerchantInsights).toHaveBeenCalledTimes(1);
  });
  it("não mostra cota ao consultar mês encerrado", async () => {
    data.income = data.expectedIncome = 100000;
    const past = { searchParams: Promise.resolve({ m: "2026-02" }) };
    expect(containsDailyBudget(await DashboardPage(past))).toBe(false);
    expect(containsDailyBudget(await InsightsPage(past))).toBe(false);
  });
  it("oculta gráficos vazios quando !hasData e exibe quando há dados", async () => {
    const emptyTree = await DashboardPage(params());
    expect(containsType(emptyTree, MonthlyFlowChart)).toBe(false);
    expect(containsType(emptyTree, PatrimonyChart)).toBe(false);
    expect(containsType(emptyTree, FixedVariableChart)).toBe(false);
    expect(containsType(emptyTree, OnboardingCard)).toBe(true);

    data.income = 500000;
    const filledTree = await DashboardPage(params());
    expect(containsType(filledTree, MonthlyFlowChart)).toBe(true);
    expect(containsType(filledTree, PatrimonyChart)).toBe(true);
    expect(containsType(filledTree, FixedVariableChart)).toBe(true);
  });
});

it("distingue comparação até 28/03 da média e projeção até 31/03", async () => {
  Object.assign(data, { expense: 310000, comparisonExpense: 280000, previousExpense: 140000 });
  const html = renderToStaticMarkup(await InsightsPage(params()));
  expect(html).toContain("Gasto até o dia 28");
  expect(html).toContain("2.800,00");
  expect(html).toContain("Média do mês até o dia 31: R$");
  expect(html).toContain("100,00/dia");
  expect(html).toContain("Projeção de fechamento (gastos até o dia 31)");
  expect(html).toContain("3.100,00");
  expect(html).toContain("100% a mais");
});
