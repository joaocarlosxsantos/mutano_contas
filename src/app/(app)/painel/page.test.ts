import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  requireUserId: vi.fn(),
  getUser: vi.fn(),
  getMonthSummary: vi.fn(),
  getMonthlySeries: vi.fn(),
  getCategoryBreakdown: vi.fn(),
  getCardCategoryBreakdown: vi.fn(),
  getAvgMonthlyCostCents: vi.fn(),
  getTotalSavedCents: vi.fn(),
  getEmergencyFundSavedCents: vi.fn(),
  getBudgetOverview: vi.fn(),
  getRecurringStatus: vi.fn(),
  getDebtOverview: vi.fn(),
  getGoals: vi.fn(),
  getOnboardingChecklist: vi.fn(),
  getBalances: vi.fn(),
  getBillsForMonth: vi.fn(),
  getCreditCardsOverview: vi.fn(),
  getAtypicalSpendingToday: vi.fn(),
  getDashboardForecast: vi.fn(),
  getFutureCardCommitments: vi.fn(),
  getCashFlowTimeline: vi.fn(),
  getNetWorthTrend: vi.fn(),
  loadSpendingForecast: vi.fn(),
  getMonthlyReviewSummary: vi.fn(),
  isMonthlyReviewDue: vi.fn(),
}));

vi.mock("@/db", () => ({
  db: {},
}));

vi.mock("@/lib/auth", () => ({
  requireUserId: mocks.requireUserId,
}));

vi.mock("@/lib/i18n/server", () => ({
  getLocale: vi.fn(async () => "pt-BR"),
}));

vi.mock("@/server/queries", () => ({
  getUser: mocks.getUser,
  getMonthSummary: mocks.getMonthSummary,
  getMonthlySeries: mocks.getMonthlySeries,
  getCategoryBreakdown: mocks.getCategoryBreakdown,
  getCardCategoryBreakdown: mocks.getCardCategoryBreakdown,
  getAvgMonthlyCostCents: mocks.getAvgMonthlyCostCents,
  getTotalSavedCents: mocks.getTotalSavedCents,
  getEmergencyFundSavedCents: mocks.getEmergencyFundSavedCents,
  getBudgetOverview: mocks.getBudgetOverview,
  getRecurringStatus: mocks.getRecurringStatus,
  getDebtOverview: mocks.getDebtOverview,
  getGoals: mocks.getGoals,
  getOnboardingChecklist: mocks.getOnboardingChecklist,
  getBalances: mocks.getBalances,
  getBillsForMonth: mocks.getBillsForMonth,
  getCreditCardsOverview: mocks.getCreditCardsOverview,
  getAtypicalSpendingToday: mocks.getAtypicalSpendingToday,
}));

vi.mock("@/server/dashboard-forecast", () => ({
  getDashboardForecast: mocks.getDashboardForecast,
}));

vi.mock("@/server/card-installments", () => ({
  getFutureCardCommitments: mocks.getFutureCardCommitments,
}));

vi.mock("@/server/cash-flow-timeline", () => ({
  getCashFlowTimeline: mocks.getCashFlowTimeline,
}));

vi.mock("@/server/net-worth-trend", () => ({
  getNetWorthTrend: mocks.getNetWorthTrend,
}));

vi.mock("@/server/telegram/spending-forecast", () => ({
  loadSpendingForecast: mocks.loadSpendingForecast,
}));

vi.mock("@/server/monthly-review", () => ({
  getMonthlyReviewSummary: mocks.getMonthlyReviewSummary,
  isMonthlyReviewDue: mocks.isMonthlyReviewDue,
}));

import DashboardPage from "./page";

function seedDefaults() {
  mocks.requireUserId.mockResolvedValue("user-1");
  mocks.getUser.mockResolvedValue({
    id: "user-1",
    name: "Ana Silva",
    monthlyIncomeCents: 500_000,
    emergencyMonths: 6,
    usageProfile: "manual",
    lastReviewedMonth: null,
  });
  mocks.getMonthSummary.mockResolvedValue({
    incomeCents: 0,
    expenseCents: 0,
    fixedCents: 0,
    variableCents: 0,
  });
  mocks.getMonthlySeries.mockResolvedValue([
    { label: "Fev", entrou: 400_000, saiu: 300_000, sobrou: 100_000, fixo: 180_000, variavel: 120_000 },
    { label: "Mar", entrou: 500_000, saiu: 250_000, sobrou: 250_000, fixo: 150_000, variavel: 100_000 },
  ]);
  mocks.getCategoryBreakdown.mockResolvedValue([
    { name: "Moradia", color: "#000000", cents: 150_000, pct: 60 },
  ]);
  mocks.getCardCategoryBreakdown.mockResolvedValue([]);
  mocks.getAvgMonthlyCostCents.mockResolvedValue(0);
  mocks.getTotalSavedCents.mockResolvedValue(0);
  mocks.getEmergencyFundSavedCents.mockResolvedValue(0);
  mocks.getBudgetOverview.mockResolvedValue({ rows: [], totalLimitCents: 0, totalSpentCents: 0 });
  mocks.getRecurringStatus.mockResolvedValue({
    rules: [],
    pending: [],
    pendingIncomeCents: 0,
    pendingExpenseCents: 0,
  });
  mocks.getDebtOverview.mockResolvedValue({
    debts: [],
    totalBalanceCents: 0,
    totalMonthlyPaymentCents: 0,
  });
  mocks.getGoals.mockResolvedValue([]);
  mocks.getOnboardingChecklist.mockResolvedValue({ journey: null });
  mocks.getBalances.mockResolvedValue({
    accounts: [],
    availableCents: 0,
    investedCents: 0,
    debtBalanceCents: 0,
    netWorthCents: 0,
    totalIncomplete: false,
  });
  mocks.getBillsForMonth.mockResolvedValue([]);
  mocks.getCreditCardsOverview.mockResolvedValue([]);
  mocks.getAtypicalSpendingToday.mockResolvedValue([]);
  mocks.getDashboardForecast.mockResolvedValue({
    period: "past",
    projectedBalanceCents: 250_000,
    expectedIncomeCents: 500_000,
    realizedIncomeCents: 500_000,
    realizedExpenseCents: 250_000,
    scheduledIncomeCents: 0,
    scheduledExpenseCents: 0,
    confidence: "high",
    notes: [],
  });
  mocks.getFutureCardCommitments.mockResolvedValue(null);
  mocks.getCashFlowTimeline.mockResolvedValue(null);
  mocks.getNetWorthTrend.mockResolvedValue(null);
  mocks.loadSpendingForecast.mockResolvedValue(null);
  mocks.getMonthlyReviewSummary.mockResolvedValue(null);
  mocks.isMonthlyReviewDue.mockReturnValue({ due: false, targetMonthRef: "2026-02" });
}

describe("DashboardPage empty-state query gating", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    seedDefaults();
  });

  it("skips getMonthlySeries and getCategoryBreakdown when the month has no data", async () => {
    const element = await DashboardPage({ searchParams: Promise.resolve({ m: "2026-03" }) });

    expect(element).toBeTruthy();
    expect(mocks.getMonthSummary).toHaveBeenCalledTimes(1);
    expect(mocks.getCardCategoryBreakdown).toHaveBeenCalledTimes(1);
    expect(mocks.getOnboardingChecklist).toHaveBeenCalledTimes(1);
    expect(mocks.getMonthlySeries).not.toHaveBeenCalled();
    expect(mocks.getCategoryBreakdown).not.toHaveBeenCalled();
    expect(mocks.getDashboardForecast).not.toHaveBeenCalled();
    expect(mocks.getNetWorthTrend).not.toHaveBeenCalled();
  });

  it("loads getMonthlySeries and getCategoryBreakdown when the month has data", async () => {
    mocks.getMonthSummary.mockResolvedValue({
      incomeCents: 500_000,
      expenseCents: 250_000,
      fixedCents: 150_000,
      variableCents: 100_000,
    });

    const element = await DashboardPage({ searchParams: Promise.resolve({ m: "2026-03" }) });

    expect(element).toBeTruthy();
    expect(mocks.getMonthlySeries).toHaveBeenCalledTimes(1);
    expect(mocks.getCategoryBreakdown).toHaveBeenCalledTimes(1);
    expect(mocks.getDashboardForecast).toHaveBeenCalledTimes(1);
    expect(mocks.getNetWorthTrend).toHaveBeenCalledTimes(1);
  });

  it("loads getMonthlySeries and getCategoryBreakdown when only cardBreakdown has data", async () => {
    mocks.getCardCategoryBreakdown.mockResolvedValue([
      { name: "Alimentação", color: "#ff0000", cents: 50_000, pct: 100 },
    ]);

    const element = await DashboardPage({ searchParams: Promise.resolve({ m: "2026-03" }) });

    expect(element).toBeTruthy();
    expect(mocks.getMonthlySeries).toHaveBeenCalledTimes(1);
    expect(mocks.getCategoryBreakdown).toHaveBeenCalledTimes(1);
  });

  it("A1: mantém hasData=true em jan/2027 quando há faturas abertas/fechadas ou contas a pagar no mês mesmo com resumo cash zerado", async () => {
    mocks.getBillsForMonth.mockResolvedValue([
      { id: "bill-1", name: "Aluguel", totalCents: 202_208, dueDay: null, paid: false },
    ]);
    mocks.getCreditCardsOverview.mockResolvedValue([
      {
        id: "card-itau",
        name: "Cartão Itaú",
        institution: "Itaú",
        closingDay: 1,
        dueDay: 10,
        creditLimitCents: 1_050_000,
        availableCreditCents: 620_237,
        invoiceCents: 326_905,
        usedLimitCents: 429_763,
        invoiceRef: "2027-01",
      },
    ]);

    const element = await DashboardPage({ searchParams: Promise.resolve({ m: "2027-01" }) });

    expect(element).toBeTruthy();
    expect(mocks.getMonthlySeries).toHaveBeenCalledTimes(1);
    expect(mocks.getCategoryBreakdown).toHaveBeenCalledTimes(1);
    expect(mocks.getDashboardForecast).toHaveBeenCalledTimes(1);
    expect(mocks.getNetWorthTrend).toHaveBeenCalledTimes(1);
  });
});
