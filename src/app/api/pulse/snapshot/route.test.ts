import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { getPulseProductSnapshotMock } = vi.hoisted(() => ({
  getPulseProductSnapshotMock: vi.fn(),
}));

vi.mock("@/server/pulse/snapshot", () => ({
  getPulseProductSnapshot: getPulseProductSnapshotMock,
}));

import { GET } from "./route";

const VALID_SECRET = "pulse-report-secret-32-chars-minimum-ok";

describe("GET /api/pulse/snapshot", () => {
  const originalSecret = process.env.PULSE_REPORT_SECRET;

  beforeEach(() => {
    getPulseProductSnapshotMock.mockReset();
    process.env.PULSE_REPORT_SECRET = VALID_SECRET;
  });

  afterEach(() => {
    if (originalSecret === undefined) {
      delete process.env.PULSE_REPORT_SECRET;
    } else {
      process.env.PULSE_REPORT_SECRET = originalSecret;
    }
  });

  it("retorna 401 quando PULSE_REPORT_SECRET esta ausente ou curto (< 32)", async () => {
    process.env.PULSE_REPORT_SECRET = "short-secret";

    const res = await GET(
      new Request("https://mutanocontas.vercel.app/api/pulse/snapshot", {
        headers: { authorization: "Bearer short-secret" },
      }),
    );

    expect(res.status).toBe(401);
    expect(res.headers.get("cache-control")).toBe("no-store");
    expect(await res.json()).toEqual({ error: "unauthorized" });
    expect(getPulseProductSnapshotMock).not.toHaveBeenCalled();
  });

  it("retorna 401 quando token falta ou nao confere", async () => {
    const missingRes = await GET(
      new Request("https://mutanocontas.vercel.app/api/pulse/snapshot"),
    );
    expect(missingRes.status).toBe(401);
    expect(missingRes.headers.get("cache-control")).toBe("no-store");

    const wrongRes = await GET(
      new Request("https://mutanocontas.vercel.app/api/pulse/snapshot", {
        headers: { authorization: "Bearer wrong-token-with-different-length" },
      }),
    );
    expect(wrongRes.status).toBe(401);
    expect(wrongRes.headers.get("cache-control")).toBe("no-store");

    const sameLenWrongRes = await GET(
      new Request("https://mutanocontas.vercel.app/api/pulse/snapshot", {
        headers: {
          authorization: `Bearer ${"x".repeat(VALID_SECRET.length)}`,
        },
      }),
    );
    expect(sameLenWrongRes.status).toBe(401);
    expect(getPulseProductSnapshotMock).not.toHaveBeenCalled();
  });

  it("retorna 200 com snapshot e Cache-Control: no-store quando Bearer e valido", async () => {
    const mockPayload = {
      schemaVersion: 1 as const,
      generatedAt: "2026-12-21T15:00:00.000Z",
      health: { dbOk: true, latencyMs: 12 },
      kpis: [],
      adoption: [],
    };
    getPulseProductSnapshotMock.mockResolvedValue(mockPayload);

    const res = await GET(
      new Request("https://mutanocontas.vercel.app/api/pulse/snapshot", {
        headers: { authorization: `Bearer ${VALID_SECRET}` },
      }),
    );

    expect(res.status).toBe(200);
    expect(res.headers.get("cache-control")).toBe("no-store");
    expect(await res.json()).toEqual(mockPayload);
    expect(getPulseProductSnapshotMock).toHaveBeenCalledTimes(1);
  });

  it("retorna 503 sem vazar erro interno se o banco falhar", async () => {
    getPulseProductSnapshotMock.mockRejectedValue(new Error("password=secret connection failed"));

    const res = await GET(
      new Request("https://mutanocontas.vercel.app/api/pulse/snapshot", {
        headers: { authorization: `Bearer ${VALID_SECRET}` },
      }),
    );

    expect(res.status).toBe(503);
    expect(res.headers.get("cache-control")).toBe("no-store");
    expect(await res.json()).toEqual({ error: "database_unavailable" });
  });
});
