import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/db", () => ({ db: {} }));

const mocks = vi.hoisted(() => ({
  authenticateExternalRequest: vi.fn(),
  getExternalAccountsData: vi.fn(),
  getExternalDataAge: vi.fn(),
}));

vi.mock("@/server/external-api/auth", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/server/external-api/auth")>();
  return {
    ...actual,
    authenticateExternalRequest: mocks.authenticateExternalRequest,
  };
});

vi.mock("@/server/external-api/data", () => ({
  getExternalAccountsData: mocks.getExternalAccountsData,
  getExternalDataAge: mocks.getExternalDataAge,
}));

import { GET } from "./route";

describe("GET /api/external/accounts", () => {
  beforeEach(() => {
    vi.resetAllMocks();
  });

  it("returns 401 when unauthenticated", async () => {
    mocks.authenticateExternalRequest.mockResolvedValueOnce(null);
    const res = await GET(new Request("https://app.test/api/external/accounts"));
    expect(res.status).toBe(401);
    expect(await res.json()).toEqual({ error: "unauthorized" });
  });

  it("returns accounts, investments and dataAge for authenticated user", async () => {
    mocks.authenticateExternalRequest.mockResolvedValueOnce({ userId: "user_1" });
    mocks.getExternalAccountsData.mockResolvedValueOnce({
      accounts: { items: [], availableCents: 10000, investmentsCents: 20000, totalNetWorthCents: 30000 },
      investments: { items: [], totalInvestmentsCents: 20000 },
    });
    mocks.getExternalDataAge.mockResolvedValueOnce({ present: false, snapshotAt: null, ageSeconds: null, label: null });

    const res = await GET(new Request("https://app.test/api/external/accounts"));
    expect(res.status).toBe(200);
    expect(res.headers.get("cache-control")).toBe("private, no-store, max-age=0");
    expect(mocks.getExternalAccountsData).toHaveBeenCalledWith("user_1");
    const body = await res.json();
    expect(body.currency).toBe("BRL");
    expect(body.accounts.totalNetWorthCents).toBe(30000);
  });
});
