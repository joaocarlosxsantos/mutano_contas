import { beforeEach, describe, expect, it, vi } from "vitest";
import { PgDialect } from "drizzle-orm/pg-core";

const mocks = vi.hoisted(() => ({ filters: [] as unknown[], insert: vi.fn() }));
vi.mock("@/lib/auth", () => ({ requireUserId: async () => "owner" }));
vi.mock("@/server/usage-profile", () => ({ getProfileRestriction: async () => null }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@/db", () => ({ db: {
  select: () => {
    let table: unknown;
    const builder = { from(value: unknown) { table = value; return builder; }, where(condition: unknown) { mocks.filters.push(condition); return builder; }, limit: async () => table === accounts ? [{ id: "account-a", financeMode: "manual" }] : [] };
    return builder;
  },
  insert: (...args: unknown[]) => { mocks.insert(...args); return { values: vi.fn() }; },
} }));

import { accounts, recurringRules } from "@/db/schema";
import { createRecurringRule } from "./recurring";

function form(): FormData {
  const data = new FormData();
  for (const [key, value] of Object.entries({ description: "Rent", amount: "100", kind: "EXPENSE", nature: "FIXED", dayOfMonth: "10", accountId: "account-a", categoryId: "victim-category", startMonth: "2026-12" })) data.set(key, value);
  return data;
}

describe("createRecurringRule category ownership", () => {
  beforeEach(() => { mocks.filters = []; mocks.insert.mockReset(); });
  it("rejects another user's category before insert", async () => {
    const result = await createRecurringRule({}, form());
    expect(result).toHaveProperty("error");
    expect(mocks.insert).not.toHaveBeenCalled();
    const categoryFilter = new PgDialect().sqlToQuery(mocks.filters[1] as never);
    expect(categoryFilter.sql).toContain('"categories"."user_id"');
    expect(categoryFilter.params).toEqual(["victim-category", "owner"]);
    expect(recurringRules).toBeDefined();
  });
});
