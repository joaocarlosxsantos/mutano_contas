import { beforeEach, describe, expect, it, vi } from "vitest";
import { getCashFlowTimeline } from "./cash-flow-timeline";

const { query, mockGetBalances } = vi.hoisted(() => ({
  query: vi.fn(),
  mockGetBalances: vi.fn(),
}));

vi.mock("@/db", async () => {
  const { drizzle } = await import("drizzle-orm/pg-proxy");
  return { db: drizzle((...args) => query(...args)) };
});

vi.mock("@/server/queries", () => ({
  getBalances: (...args: unknown[]) => mockGetBalances(...args),
}));

beforeEach(() => {
  query.mockReset();
  mockGetBalances.mockReset();
});

describe("getCashFlowTimeline", () => {
  it("retorna null quando não há nenhuma conta líquida ativa nem evento futuro", async () => {
    mockGetBalances.mockResolvedValue({
      accounts: [
        { id: "inv-1", name: "Corretora", type: "INVESTMENT", balanceCents: 500_000 },
      ],
      availableCents: 0,
    });
    query.mockResolvedValue({ rows: [] });

    const result = await getCashFlowTimeline("user-1", new Date("2026-04-10T12:00:00Z"));
    expect(result).toBeNull();
    expect(mockGetBalances).toHaveBeenCalledWith("user-1", expect.anything());
  });

  it("escopa todas as queries por userId e exclui INVESTMENT e transferências", async () => {
    mockGetBalances.mockResolvedValue({
      accounts: [
        { id: "chk-1", name: "Conta Corrente", type: "CHECKING", balanceCents: 150_000 },
        { id: "inv-1", name: "Investimentos", type: "INVESTMENT", balanceCents: 900_000 },
      ],
      availableCents: 150_000,
    });

    query.mockImplementation(async (statement: string, params: unknown[]) => {
      // Toda query SQL deve filtrar pelo userId
      expect(params).toContain("user-42");

      if (statement.includes('from "transactions"')) {
        expect(statement).toContain('"transactions"."is_transfer" =');
        expect(statement).toContain('"accounts"."type" in');
        expect(params).toContain("CHECKING");
        expect(params).toContain("SAVINGS");
        expect(params).toContain("CASH");
        expect(params).not.toContain("INVESTMENT");
        return {
          rows: [
            ["2026-04-15T12:00:00.000Z", "Freela", 40_000, "INCOME", false, null],
          ],
        };
      }

      if (statement.includes('from "recurring_rules"')) {
        expect(statement).toContain('"accounts"."type" in');
        expect(params).not.toContain("INVESTMENT");
        return {
          rows: [
            ["r-1", "Aluguel", 100_000, "EXPENSE", 20, 2026, 1, null, null],
          ],
        };
      }

      if (statement.includes('from "bills"')) {
        expect(statement).toContain('"bills"."paid" =');
        return {
          rows: [
            ["Luz", 15_000, 18, 2026, 4, false],
          ],
        };
      }

      if (statement.includes('from "open_finance_invoices"')) {
        return {
          rows: [
            ["Nubank", "2026-04-25T12:00:00.000Z", 35_000],
          ],
        };
      }

      return { rows: [] };
    });

    const result = await getCashFlowTimeline("user-42", new Date("2026-04-10T12:00:00Z"));
    expect(result).not.toBeNull();
    expect(result?.startingBalanceCents).toBe(150_000);
    expect(result?.eventCount).toBe(5);
    expect(result?.summary30.eventCount).toBe(4);
    expect(result?.summary30.totalInflowsCents).toBe(40_000);
    expect(result?.summary30.totalOutflowsCents).toBe(150_000);
    expect(result?.summary30.endingBalanceCents).toBe(40_000);
  });
});
