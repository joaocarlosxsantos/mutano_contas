import { beforeEach, describe, expect, it, vi } from "vitest";
import { PgDialect } from "drizzle-orm/pg-core";
import type { SQL } from "drizzle-orm";
import { getMonthlyReviewSummary, isMonthlyReviewDue } from "./monthly-review";

const getMonthSummaryMock = vi.fn();
const getBudgetOverviewMock = vi.fn();
const getGoalsMock = vi.fn();
const getDebtOverviewMock = vi.fn();
const selectCountMock = vi.fn();
const lastJoinPredicate: { value: SQL | null } = { value: null };
const lastWherePredicate: { value: SQL | null } = { value: null };

vi.mock("@/server/queries", () => ({
  getMonthSummary: (...args: unknown[]) => getMonthSummaryMock(...args),
  getBudgetOverview: (...args: unknown[]) => getBudgetOverviewMock(...args),
  getGoals: (...args: unknown[]) => getGoalsMock(...args),
  getDebtOverview: (...args: unknown[]) => getDebtOverviewMock(...args),
}));

vi.mock("@/db", () => ({
  db: {
    select: () => ({
      from: () => ({
        innerJoin: (_table: unknown, on: SQL) => {
          lastJoinPredicate.value = on;
          return {
            where: (cond: SQL) => {
              lastWherePredicate.value = cond;
              return selectCountMock();
            },
          };
        },
      }),
    }),
  },
}));

describe("isMonthlyReviewDue", () => {
  it("retorna due=true apenas nos dias 1 a 5 UTC quando ainda não revisado", () => {
    expect(isMonthlyReviewDue(new Date("2026-04-01T12:00:00Z"), null)).toEqual({
      due: true,
      targetMonthRef: { year: 2026, month: 3 },
      targetMonthKey: "2026-03",
    });

    expect(isMonthlyReviewDue(new Date("2026-04-05T23:59:59Z"), "2026-02")).toEqual({
      due: true,
      targetMonthRef: { year: 2026, month: 3 },
      targetMonthKey: "2026-03",
    });
  });

  it("retorna due=false fora dos dias 1 a 5 UTC ou quando já revisado", () => {
    expect(isMonthlyReviewDue(new Date("2026-04-06T00:00:00Z"), null).due).toBe(false);
    expect(isMonthlyReviewDue(new Date("2026-04-15T12:00:00Z"), null).due).toBe(false);
    expect(isMonthlyReviewDue(new Date("2026-04-03T12:00:00Z"), "2026-03").due).toBe(false);
  });
});

describe("getMonthlyReviewSummary", () => {
  beforeEach(() => {
    getMonthSummaryMock.mockReset();
    getBudgetOverviewMock.mockReset();
    getGoalsMock.mockReset();
    getDebtOverviewMock.mockReset();
    selectCountMock.mockReset();
  });

  it("retorna null quando não há atividade no mês anterior", async () => {
    getMonthSummaryMock.mockResolvedValueOnce({ incomeCents: 0, expenseCents: 0 });
    getBudgetOverviewMock.mockResolvedValueOnce({ rows: [{ limitCents: null, status: "sem-limite" }] });
    selectCountMock.mockResolvedValueOnce([{ count: 0 }]);
    getGoalsMock.mockResolvedValueOnce([]);
    getDebtOverviewMock.mockResolvedValueOnce({ debts: [] });

    const res = await getMonthlyReviewSummary("user-1", { year: 2026, month: 3 });
    expect(res).toBeNull();
  });

  it("consolida sobra, pendentes, orçamentos e primeira meta/dívida ativa", async () => {
    getMonthSummaryMock.mockResolvedValueOnce({ incomeCents: 500_000, expenseCents: 320_000 });
    getBudgetOverviewMock.mockResolvedValueOnce({
      rows: [
        { limitCents: 100_000, status: "ok" },
        { limitCents: 50_000, status: "atencao" },
        { limitCents: 80_000, status: "estourou" },
        { limitCents: null, status: "sem-limite" },
      ],
    });
    selectCountMock.mockResolvedValueOnce([{ count: 4 }]);
    getGoalsMock.mockResolvedValueOnce([
      { id: "g-done", name: "Concluída", savedCents: 100_000, targetCents: 100_000 },
      { id: "g-active", name: "Reserva", savedCents: 20_000, targetCents: 100_000 },
    ]);
    getDebtOverviewMock.mockResolvedValueOnce({
      debts: [
        { id: "d-zero", name: "Quitada", balanceCents: 0 },
        { id: "d-active", name: "Cartão", balanceCents: 45_000 },
      ],
    });

    const res = await getMonthlyReviewSummary("user-1", { year: 2026, month: 3 });
    expect(res).toEqual({
      monthKey: "2026-03",
      monthRef: { year: 2026, month: 3 },
      incomeCents: 500_000,
      expenseCents: 320_000,
      surplusCents: 180_000,
      uncategorizedCount: 4,
      budgetsTotal: 3,
      budgetsWithinLimit: 2,
      exceededCount: 1,
      topGoal: { id: "g-active", name: "Reserva" },
      topDebt: { id: "d-active", name: "Cartão" },
    });

    const dialect = new PgDialect();
    const joinQuery = dialect.sqlToQuery(lastJoinPredicate.value!);
    const whereQuery = dialect.sqlToQuery(lastWherePredicate.value!);
    expect(joinQuery.params).toContain("user-1");
    expect(whereQuery.params).toContain("CREDIT_CARD");
    expect(whereQuery.params).toContain("PENDING");
    expect(whereQuery.sql).toContain('"is_card_payment" =');
  });
});
