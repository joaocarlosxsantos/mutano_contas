import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/db", () => ({ db: {} }));

const mocks = vi.hoisted(() => ({
  authenticateExternalRequest: vi.fn(),
  getExternalCardsData: vi.fn(),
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
  getExternalCardsData: mocks.getExternalCardsData,
  getExternalDataAge: mocks.getExternalDataAge,
}));

import { GET } from "./route";

describe("GET /api/external/cards", () => {
  beforeEach(() => {
    vi.resetAllMocks();
  });

  it("returns 401 when unauthenticated", async () => {
    mocks.authenticateExternalRequest.mockResolvedValueOnce(null);
    const res = await GET(new Request("https://app.test/api/external/cards"));
    expect(res.status).toBe(401);
  });

  it("returns cards data for authenticated user", async () => {
    mocks.authenticateExternalRequest.mockResolvedValueOnce({ userId: "user_1" });
    mocks.getExternalCardsData.mockResolvedValueOnce({
      items: [{ id: "card_1", name: "Nubank", currentInvoiceCents: 120000 }],
      totalInvoiceCents: 120000,
    });
    mocks.getExternalDataAge.mockResolvedValueOnce({ present: true, snapshotAt: "2026-12-09T10:00:00.000Z", ageSeconds: 120, label: "..." });

    const res = await GET(new Request("https://app.test/api/external/cards"));
    expect(res.status).toBe(200);
    expect(res.headers.get("cache-control")).toBe("private, no-store, max-age=0");
    expect(mocks.getExternalCardsData).toHaveBeenCalledWith("user_1", expect.any(Date));
    const body = await res.json();
    expect(body.cards.totalInvoiceCents).toBe(120000);
  });
});
