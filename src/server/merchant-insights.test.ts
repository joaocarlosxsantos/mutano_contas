import { drizzle } from "drizzle-orm/pg-proxy";
import { describe, expect, it, vi } from "vitest";
vi.mock("@/db", () => ({ db: {} }));
import { getMerchantInsights } from "./merchant-insights";

describe("getMerchantInsights", () => {
  it("filtra estritamente por userId, EXPENSE, sem transferência/pagamento de cartão e status POSTED/null", async () => {
    const queries: { query: string; params: unknown[] }[] = [];
    const connection = drizzle(async (query, params) => {
      queries.push({ query, params });
      return { rows: [] };
    });

    await getMerchantInsights("user-abc", { year: 2026, month: 3 }, { connection });

    expect(queries).toHaveLength(1);
    const q = queries[0];
    expect(q.query).toContain('"transactions"."user_id" =');
    expect(q.query).toContain('"transactions"."kind" =');
    expect(q.query).toContain('"transactions"."is_transfer" =');
    expect(q.query).toContain('"transactions"."is_card_payment" =');
    expect(q.query).toContain('"transactions"."external_status" is null');
    expect(q.query).toContain('"transactions"."external_status" =');
    expect(q.query).toContain('"transactions"."date" >=');
    expect(q.query).toContain('"transactions"."date" <');
    expect(q.params).toContain("user-abc");
    expect(q.params).toContain("EXPENSE");
    expect(q.params).toContain("POSTED");
  });

  it("particiona mês anterior e mês atual em uma única query e calcula gasto variável quando omitido", async () => {
    const connection = drizzle(async () => ({
      rows: [
        ["prev-1", "2026-02-10T12:00:00.000Z", "UBER *TRIP", 2000, "VARIABLE", null],
        ["prev-after-cutoff", "2026-02-25T12:00:00.000Z", "UBER *TRIP", 5000, "VARIABLE", null],
        ["curr-1", "2026-03-05T12:00:00.000Z", "UBER *TRIP", 3000, "VARIABLE", null],
        ["curr-2", "2026-03-10T12:00:00.000Z", "UBER *TRIP", 4000, "VARIABLE", null],
        ["curr-fixed", "2026-03-12T12:00:00.000Z", "Aluguel", 200000, "FIXED", "rule-rent"],
      ],
    }));

    const result = await getMerchantInsights(
      "user-abc",
      { year: 2026, month: 3 },
      {
        previousEndExclusive: new Date("2026-02-16T00:00:00.000Z"),
        endExclusive: new Date("2026-03-16T00:00:00.000Z"),
        connection,
      },
    );

    expect(result.smallExpensesCount).toBe(2);
    expect(result.smallExpensesTotalCents).toBe(7000);
    expect(result.previousSmallExpensesTotalCents).toBe(2000);
    expect(result.smallExpensesVariableSharePct).toBe(100);
    expect(result.topMerchants).toHaveLength(1);
    expect(result.topMerchants[0].previousTotalCents).toBe(2000);
    expect(result.topMerchants[0].totalCents).toBe(7000);
    expect(result.topMerchants[0].deltaPct).toBe(250);
  });
});
