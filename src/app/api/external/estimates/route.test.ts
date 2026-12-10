import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/db", () => ({ db: {} }));

const mocks = vi.hoisted(() => ({
  authenticateExternalRequest: vi.fn(),
  getExternalEstimatesData: vi.fn(),
}));

vi.mock("@/server/external-api/auth", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/server/external-api/auth")>();
  return {
    ...actual,
    authenticateExternalRequest: mocks.authenticateExternalRequest,
  };
});

vi.mock("@/server/external-api/data", () => ({
  getExternalEstimatesData: mocks.getExternalEstimatesData,
}));

import { GET } from "./route";

describe("GET /api/external/estimates", () => {
  beforeEach(() => {
    vi.resetAllMocks();
  });

  it("returns 401 when unauthenticated", async () => {
    mocks.authenticateExternalRequest.mockResolvedValueOnce(null);
    const res = await GET(new Request("https://app.test/api/external/estimates"));
    expect(res.status).toBe(401);
  });

  it("returns estimates data for authenticated user", async () => {
    mocks.authenticateExternalRequest.mockResolvedValueOnce({ userId: "user_1" });
    mocks.getExternalEstimatesData.mockResolvedValueOnce({
      projectedClosingBalanceCents: 250000,
      dailySafeToSpendCents: 8500,
    });

    const res = await GET(new Request("https://app.test/api/external/estimates"));
    expect(res.status).toBe(200);
    expect(res.headers.get("cache-control")).toBe("private, no-store, max-age=0");
    expect(mocks.getExternalEstimatesData).toHaveBeenCalledWith("user_1", expect.any(Date));
    const body = await res.json();
    expect(body.estimates.dailySafeToSpendCents).toBe(8500);
  });
});
