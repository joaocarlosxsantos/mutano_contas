import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/db", () => ({ db: {} }));

const mocks = vi.hoisted(() => ({
  authenticateExternalRequest: vi.fn(),
  getExternalSummaryData: vi.fn(),
}));

vi.mock("@/server/external-api/auth", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/server/external-api/auth")>();
  return {
    ...actual,
    authenticateExternalRequest: mocks.authenticateExternalRequest,
  };
});

vi.mock("@/server/external-api/data", () => ({
  getExternalSummaryData: mocks.getExternalSummaryData,
}));

import { GET } from "./route";

describe("GET /api/external/summary", () => {
  beforeEach(() => {
    vi.resetAllMocks();
  });

  it("returns 401 with no-store headers when unauthenticated", async () => {
    mocks.authenticateExternalRequest.mockResolvedValueOnce(null);

    const res = await GET(new Request("https://app.test/api/external/summary"));
    expect(res.status).toBe(401);
    expect(res.headers.get("cache-control")).toBe("private, no-store, max-age=0");
    expect(res.headers.get("pragma")).toBe("no-cache");
    expect(await res.json()).toEqual({ error: "unauthorized" });
    expect(mocks.getExternalSummaryData).not.toHaveBeenCalled();
  });

  it("returns summary without sync when ?sync is omitted", async () => {
    mocks.authenticateExternalRequest.mockResolvedValueOnce({ userId: "user_a" });
    mocks.getExternalSummaryData.mockResolvedValueOnce({
      generatedAt: "2026-12-09T12:00:00.000Z",
      referenceMonth: "2026-12",
      currency: "BRL",
      sync: { attempted: false, synced: false },
      accounts: { availableCents: 150000 },
    });

    const res = await GET(new Request("https://app.test/api/external/summary"));
    expect(res.status).toBe(200);
    expect(res.headers.get("cache-control")).toBe("private, no-store, max-age=0");
    expect(mocks.getExternalSummaryData).toHaveBeenCalledWith("user_a", { sync: false });
    const body = await res.json();
    expect(body.sync).toEqual({ attempted: false, synced: false });
  });

  it("triggers sync when ?sync=1 or ?sync=true and still returns data if sync had error", async () => {
    mocks.authenticateExternalRequest.mockResolvedValueOnce({ userId: "user_b" });
    mocks.getExternalSummaryData.mockResolvedValueOnce({
      generatedAt: "2026-12-09T12:00:00.000Z",
      referenceMonth: "2026-12",
      currency: "BRL",
      sync: { attempted: true, synced: false, errorCount: 1, error: "Cooldown" },
      accounts: { availableCents: 50000 },
    });

    const res = await GET(new Request("https://app.test/api/external/summary?sync=1"));
    expect(res.status).toBe(200);
    expect(mocks.getExternalSummaryData).toHaveBeenCalledWith("user_b", { sync: true });
    const body = await res.json();
    expect(body.sync.attempted).toBe(true);
    expect(body.accounts.availableCents).toBe(50000);
  });

  it("returns 500 without leaking internal error details", async () => {
    mocks.authenticateExternalRequest.mockResolvedValueOnce({ userId: "user_a" });
    mocks.getExternalSummaryData.mockRejectedValueOnce(new Error("APP_ENCRYPTION_KEY=leaked"));

    const res = await GET(new Request("https://app.test/api/external/summary"));
    const raw = await res.text();
    expect(res.status).toBe(500);
    expect(JSON.parse(raw)).toEqual({ error: "internal_error" });
    expect(raw).not.toContain("leaked");
  });
});
