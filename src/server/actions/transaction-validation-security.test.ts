import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ select: vi.fn(), selectCalls: 0 }));
vi.mock("@/lib/auth", () => ({ requireUserId: async () => "owner" }));
vi.mock("@/server/usage-profile", () => ({ getProfileRestriction: async () => null }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@/db", () => ({ db: { select: mocks.select, insert: vi.fn(), update: vi.fn() } }));

import { accounts } from "@/db/schema";
import { updateTransaction } from "./transactions";

function form(date: string): FormData {
  const data = new FormData();
  for (const [key, value] of Object.entries({ date, description: "Expense", amount: "10", kind: "EXPENSE", nature: "VARIABLE", accountId: "account-a" })) data.set(key, value);
  return data;
}

describe("updateTransaction strict account and date validation", () => {
  beforeEach(() => {
    mocks.selectCalls = 0;
    mocks.select.mockImplementation(() => {
      let table: unknown;
      const builder = { from(value: unknown) { table = value; return builder; }, where() { return builder; }, limit: async () => {
        mocks.selectCalls += 1;
        return table === accounts ? [{ id: "account-a", type: "CHECKING", closingDay: null, dueDay: null, financeMode: "integracao" }] : [];
      } };
      return builder;
    });
  });

  it("rejects an integrated destination account", async () => {
    const result = await updateTransaction("tx-1", form("2026-12-12"));
    expect(result).toHaveProperty("error");
    expect(mocks.selectCalls).toBe(1);
  });

  it("rejects impossible calendar dates before querying the database", async () => {
    const result = await updateTransaction("tx-1", form("2026-02-30"));
    expect(result).toHaveProperty("error");
    expect(mocks.selectCalls).toBe(0);
  });
});
