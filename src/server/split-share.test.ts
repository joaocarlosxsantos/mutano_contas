import { beforeEach, expect, it, vi } from "vitest";
import { getCategoryBreakdown, getCategoryBreakdownRange, getMonthSummary } from "./queries";

const { query } = vi.hoisted(() => ({ query: vi.fn() }));
vi.mock("@/db", async () => {
  const { drizzle } = await import("drizzle-orm/pg-proxy");
  return { db: drizzle((...args) => query(...args)) };
});

const ref = { year: 2026, month: 11 };
const undefinedTable = Object.assign(new Error('relation "transaction_splits" does not exist'), { code: "42P01" });

beforeEach(() => { query.mockReset(); });

it("subtracts the owner's split share from expenses in the month summary", async () => {
  query.mockResolvedValue({ rows: [["EXPENSE", "VARIABLE", 20000]] });
  await getMonthSummary("owner", ref);
  const [statement, params] = query.mock.calls[0];
  expect(statement).toContain("GREATEST(0");
  expect(statement).toContain('left join');
  expect(statement).toContain('"transaction_splits"');
  expect(params).toContain("owner");
});

it("applies the same owner share to category breakdowns", async () => {
  query.mockResolvedValue({ rows: [] });
  await getCategoryBreakdown("owner", ref);
  await getCategoryBreakdownRange("owner", ref, ref);
  for (const [statement] of query.mock.calls) {
    expect(statement).toContain("GREATEST(0");
    expect(statement).toContain('"transaction_splits"');
  }
});

it("falls back without touching transaction_splits when the table is missing (42P01)", async () => {
  query.mockRejectedValueOnce(undefinedTable).mockResolvedValueOnce({ rows: [["EXPENSE", "VARIABLE", 40000]] });
  expect(await getMonthSummary("owner", ref)).toEqual({ incomeCents: 0, expenseCents: 40000, fixedCents: 0, variableCents: 40000 });
  expect(query).toHaveBeenCalledTimes(2);
  const [fallbackStatement] = query.mock.calls[1];
  expect(fallbackStatement).not.toContain('"transaction_splits"');
  expect(fallbackStatement).toContain("GREATEST(0"); // a expressão continua, com divisão zero
});

it("rethrows errors other than a missing split table", async () => {
  query.mockRejectedValueOnce(new Error("connection lost"));
  // drizzle envolve o erro original em `cause`
  await expect(getMonthSummary("owner", ref)).rejects.toMatchObject({ cause: { message: "connection lost" } });
  expect(query).toHaveBeenCalledTimes(1);
});
