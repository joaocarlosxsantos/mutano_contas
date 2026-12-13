import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  auth: vi.fn(),
  limit: vi.fn(),
  ingest: vi.fn(),
}));

vi.mock("@/db", () => ({ db: {} }));
vi.mock("@/lib/auth", () => ({ auth: vi.fn() }));
vi.mock("@/server/external-api/auth", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/server/external-api/auth")>()),
  authenticateExternalRequest: mocks.auth,
}));
vi.mock("@/server/rate-limit", () => ({
  checkSharedRateLimit: mocks.limit,
}));
vi.mock("@/server/external-api/ingest", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/server/external-api/ingest")>()),
  ingestExternalTransaction: mocks.ingest,
}));

import { IngestValidationError } from "@/server/external-api/ingest";
import { POST } from "./route";

describe("POST /api/external/ingest", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    mocks.auth.mockResolvedValue({ userId: "user_1" });
    mocks.limit.mockResolvedValue({ allowed: true });
    mocks.ingest.mockResolvedValue({
      ok: true,
      ignored: false,
      duplicate: false,
      transactionId: "tx_1",
      accountId: "acc_itau",
      accountName: "Itaú",
      amountCents: 4590,
      categoryId: "cat_1",
      isTransfer: false,
    });
  });

  it("retorna 401 sem Bearer token válido e inclui headers de segurança", async () => {
    mocks.auth.mockResolvedValueOnce(null);
    const res = await POST(
      new Request("https://app.test/api/external/ingest", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ amount: "10,00", merchant: "Café" }),
      }),
    );

    expect(res.status).toBe(401);
    expect(res.headers.get("cache-control")).toBe("private, no-store, max-age=0");
    expect(res.headers.get("pragma")).toBe("no-cache");
    expect(res.headers.get("x-content-type-options")).toBe("nosniff");
  });

  it("retorna 429 quando rate limit é excedido", async () => {
    mocks.limit.mockResolvedValueOnce({ allowed: false, retryAfterSeconds: 30 });
    const res = await POST(
      new Request("https://app.test/api/external/ingest", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ amount: "10,00", merchant: "Café" }),
      }),
    );

    expect(res.status).toBe(429);
    expect(res.headers.get("retry-after")).toBe("30");
    expect(mocks.limit).toHaveBeenCalledWith("ingest:user_1", 60, 60_000);
  });

  it("retorna 400 para JSON inválido ou payload rejeitado pelo schema", async () => {
    const badJson = await POST(
      new Request("https://app.test/api/external/ingest", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: "{invalid",
      }),
    );
    expect(badJson.status).toBe(400);

    mocks.ingest.mockRejectedValueOnce(new IngestValidationError("Payload inválido."));
    const badPayload = await POST(
      new Request("https://app.test/api/external/ingest", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ amount: -10, merchant: "Café" }),
      }),
    );
    expect(badPayload.status).toBe(400);
  });

  it("retorna 200 com resultado da ingestão quando autenticado", async () => {
    const res = await POST(
      new Request("https://app.test/api/external/ingest", {
        method: "POST",
        headers: {
          authorization: "Bearer mutano_v1.abc.def",
          "content-type": "application/json",
        },
        body: JSON.stringify({ amount: "45,90", merchant: "Uber", cardName: "Itaú" }),
      }),
    );

    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({
      ok: true,
      ignored: false,
      amountCents: 4590,
      accountId: "acc_itau",
    });
  });
});
