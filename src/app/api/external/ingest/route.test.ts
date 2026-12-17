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

  it("registra log diagnóstico sem PII nem segredo quando resultado é ignored=true", async () => {
    const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});
    mocks.ingest.mockResolvedValueOnce({
      ok: true,
      ignored: true,
      reason: "unmatched_card",
    });

    const bearerToken = "mutano_v1.segredo.supersecreto";
    const merchant = "Padaria Super Secreta";
    const cardName = "  padaria super secreta ";
    const amount = "98,76";

    const res = await POST(
      new Request("https://app.test/api/external/ingest", {
        method: "POST",
        headers: {
          authorization: `Bearer ${bearerToken}`,
          "content-type": "application/json",
        },
        body: JSON.stringify({ amount, merchant, cardName }),
      }),
    );

    expect(res.status).toBe(200);
    expect(warnSpy).toHaveBeenCalledTimes(1);
    expect(warnSpy).toHaveBeenCalledWith(
      "[external/ingest]",
      JSON.stringify({
        outcome: "ignored",
        reason: "unmatched_card",
        hasCardName: true,
        hasLast4: false,
        cardEqualsMerchant: true,
      }),
    );

    const logged = JSON.stringify(warnSpy.mock.calls);
    expect(logged).not.toContain(bearerToken);
    expect(logged).not.toContain("user_1");
    expect(logged).not.toContain("Padaria");
    expect(logged).not.toContain("padaria");
    expect(logged).not.toContain(amount);

    warnSpy.mockRestore();
  });

  it("registra log diagnóstico sem PII nem segredo quando ocorre IngestValidationError", async () => {
    const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});
    mocks.ingest.mockRejectedValueOnce(new IngestValidationError("Payload inválido."));

    const bearerToken = "mutano_v1.segredo.validation";
    const merchant = "Mercado Privado";
    const cardName = "Itaucard";
    const amount = "-42,10";
    const last4 = "4321";

    const res = await POST(
      new Request("https://app.test/api/external/ingest", {
        method: "POST",
        headers: {
          authorization: `Bearer ${bearerToken}`,
          "content-type": "application/json",
        },
        body: JSON.stringify({ amount, merchant, cardName, last4 }),
      }),
    );

    expect(res.status).toBe(400);
    expect(warnSpy).toHaveBeenCalledTimes(1);
    expect(warnSpy).toHaveBeenCalledWith(
      "[external/ingest]",
      JSON.stringify({ outcome: "invalid_payload" }),
    );

    const logged = JSON.stringify(warnSpy.mock.calls);
    expect(logged).not.toContain(bearerToken);
    expect(logged).not.toContain("user_1");
    expect(logged).not.toContain(merchant);
    expect(logged).not.toContain(cardName);
    expect(logged).not.toContain(amount);
    expect(logged).not.toContain(last4);

    warnSpy.mockRestore();
  });
});
