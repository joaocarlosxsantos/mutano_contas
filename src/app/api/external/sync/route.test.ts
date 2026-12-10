import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/db", () => ({ db: {} }));

const mocks = vi.hoisted(() => ({
  authenticateExternalRequest: vi.fn(),
  syncUserOpenFinance: vi.fn(),
}));

vi.mock("@/server/external-api/auth", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/server/external-api/auth")>();
  return {
    ...actual,
    authenticateExternalRequest: mocks.authenticateExternalRequest,
  };
});

vi.mock("@/server/external-api/sync", () => ({
  syncUserOpenFinance: mocks.syncUserOpenFinance,
}));

import { POST } from "./route";

describe("POST /api/external/sync", () => {
  beforeEach(() => {
    vi.resetAllMocks();
  });

  it("returns 401 when unauthenticated", async () => {
    mocks.authenticateExternalRequest.mockResolvedValueOnce(null);

    const res = await POST(new Request("https://app.test/api/external/sync", { method: "POST" }));
    expect(res.status).toBe(401);
    expect(res.headers.get("cache-control")).toBe("private, no-store, max-age=0");
    expect(res.headers.get("pragma")).toBe("no-cache");
    expect(await res.json()).toEqual({ error: "unauthorized" });
  });

  it("syncs connections for authenticated user", async () => {
    mocks.authenticateExternalRequest.mockResolvedValueOnce({ userId: "user_1" });
    mocks.syncUserOpenFinance.mockResolvedValueOnce({
      ok: true,
      synced: true,
      connections: [{ connectionId: "c1", label: "Nubank", status: "SYNCED", skipped: false, imported: 3 }],
      skippedCount: 0,
      errorCount: 0,
      syncedAt: "2026-12-09T12:00:00.000Z",
    });

    const res = await POST(new Request("https://app.test/api/external/sync", { method: "POST" }));
    expect(res.status).toBe(200);
    expect(mocks.syncUserOpenFinance).toHaveBeenCalledWith("user_1");
    const body = await res.json();
    expect(body.ok).toBe(true);
    expect(body.synced).toBe(true);
  });
});
