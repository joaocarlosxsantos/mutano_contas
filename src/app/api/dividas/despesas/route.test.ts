import { beforeEach, describe, expect, it, vi } from "vitest";
import { PgDialect } from "drizzle-orm/pg-core";
const mocks = vi.hoisted(() => ({ auth: vi.fn(), select: vi.fn(), where: vi.fn(), join: vi.fn(), order: vi.fn(), limit: vi.fn() }));
vi.mock("@/lib/auth", () => ({ auth: mocks.auth }));
vi.mock("@/lib/i18n/server", () => ({ getLocale: async () => "en" }));
vi.mock("@/db", () => ({ db: { select: mocks.select } }));
import { GET } from "./route";
const request = (month = "2026-12") => new Request(`https://app.test/api/dividas/despesas?m=${month}`);
beforeEach(() => {
  vi.resetAllMocks();
  mocks.auth.mockResolvedValue({ user: { id: "owner" } });
  const query = { from: () => query, leftJoin: mocks.join, where: mocks.where, orderBy: mocks.order, limit: mocks.limit };
  mocks.select.mockReturnValue(query); mocks.join.mockReturnValue(query); mocks.where.mockReturnValue(query); mocks.order.mockReturnValue(query); mocks.limit.mockResolvedValue([]);
});
describe("debt expenses endpoint", () => {
  it("returns JSON 401 before database access without a session", async () => {
    mocks.auth.mockResolvedValue(null);
    const response = await GET(request());
    expect(response.status).toBe(401); expect(await response.json()).toEqual({ error: "Not authenticated." });
    expect(mocks.select).not.toHaveBeenCalled();
  });
  it.each(["2026-13", "2026-00", "bad", "2026-1", "0000-01"]) ("rejects malformed month %s", async month => {
    expect((await GET(request(month))).status).toBe(400); expect(mocks.select).not.toHaveBeenCalled();
  });
  it("filters owner, expense kind, transfers and exclusive UTC month bounds", async () => {
    const response = await GET(request());
    const body = await response.json();
    expect(body).toEqual({ month: "2026-12", label: "December 2026", expenses: [] });
    expect(response.headers.get("cache-control")).toBe("private, no-store");
    expect(response.headers.get("vary")).toBe("Cookie"); expect(response.headers.get("x-content-type-options")).toBe("nosniff");
    expect(mocks.limit).toHaveBeenCalledWith(500);
    const filter = new PgDialect().sqlToQuery(mocks.where.mock.calls[0][0]);
    expect(filter.params).toEqual(["owner", "EXPENSE", false, "2026-12-01T00:00:00.000Z", "2027-01-01T00:00:00.000Z"]);
    expect(filter.sql).toContain('"transactions"."user_id"'); expect(filter.sql).toContain('"transactions"."date" <');
    for (const join of mocks.join.mock.calls) expect(new PgDialect().sqlToQuery(join[1]).params).toContain("owner");
  });
  it("returns expense details without leaking additional transaction fields", async () => {
    const expense = { id: "tx", description: "Parcela", amountCents: 1000, date: "2026-12-02T12:00:00.000Z", accountName: "Conta", categoryName: "Casa" };
    mocks.limit.mockResolvedValue([expense]);
    expect((await (await GET(request())).json()).expenses).toEqual([expense]);
    expect(Object.keys(mocks.select.mock.calls[0][0]).sort()).toEqual(Object.keys(expense).sort());
  });
});
