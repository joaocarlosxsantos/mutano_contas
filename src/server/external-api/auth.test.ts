import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import crypto from "node:crypto";

const mocks = vi.hoisted(() => ({
  select: vi.fn(),
}));

vi.mock("@/db", () => ({
  db: {
    select: mocks.select,
  },
}));

import {
  authenticateExternalRequest,
  createExternalApiToken,
  timingSafeEqualStrings,
  verifySignedExternalToken,
} from "./auth";

function mockDbSelectRows(rows: unknown[]) {
  const limit = vi.fn().mockResolvedValue(rows);
  const where = vi.fn().mockReturnValue({ limit });
  const from = vi.fn().mockReturnValue({ where, limit });
  mocks.select.mockReturnValueOnce({ from });
}

describe("external-api auth", () => {
  const originalEnv = { ...process.env };

  beforeEach(() => {
    vi.resetAllMocks();
    process.env = { ...originalEnv };
    process.env.EXTERNAL_API_SECRET = "test-external-secret-32-chars-minimum";
    delete process.env.AUTH_SECRET;
    delete process.env.EXTERNAL_API_TOKEN;
    delete process.env.EXTERNAL_API_USER_ID;
  });

  afterEach(() => {
    process.env = originalEnv;
  });

  it("timingSafeEqualStrings compares equal and unequal strings safely", () => {
    expect(timingSafeEqualStrings("abc123", "abc123")).toBe(true);
    expect(timingSafeEqualStrings("abc123", "abc124")).toBe(false);
    expect(timingSafeEqualStrings("abc", "abcd")).toBe(false);
  });

  it("creates and verifies signed mutano_v1 token", () => {
    const token = createExternalApiToken("user_123", { nowSeconds: 1_700_000_000, expiresInSeconds: 3600 });
    expect(token.startsWith("mutano_v1.")).toBe(true);
    expect(verifySignedExternalToken(token, "test-external-secret-32-chars-minimum", 1_700_000_100)).toBe("user_123");
  });

  it("defaults expiration to 30 days and rejects signed tokens without exp", () => {
    const now = 1_700_000_000;
    const token = createExternalApiToken("user_123", { nowSeconds: now });
    const payloadB64 = token.split(".")[1]!;
    const payload = JSON.parse(Buffer.from(payloadB64, "base64url").toString("utf8"));
    expect(payload.exp - now).toBe(30 * 86_400);

    const noExpB64 = Buffer.from(JSON.stringify({ uid: "user_123", iat: now })).toString("base64url");
    const signature = crypto.createHmac("sha256", "test-external-secret-32-chars-minimum").update(`mutano_v1.${noExpB64}`).digest("base64url");
    expect(verifySignedExternalToken(`mutano_v1.${noExpB64}.${signature}`, "test-external-secret-32-chars-minimum", now)).toBeNull();
  });

  it("rejects weak and placeholder signing secrets", () => {
    expect(() => createExternalApiToken("user_123", { secret: "change-me" })).toThrow();
    expect(() => createExternalApiToken("user_123", { secret: "replace-with-secret-long-enough-to-pass" })).toThrow();
    expect(() => createExternalApiToken("user_123", { secret: "troque-por-uma-chave-aleatoria-de-32-bytes" })).toThrow();
    expect(() => createExternalApiToken("user_123", { secret: "short-secret" })).toThrow();
  });

  it("rejects tampered, malformed, or expired signed tokens", () => {
    const token = createExternalApiToken("user_123", { nowSeconds: 1_700_000_000, expiresInSeconds: 60 });
    const parts = token.split(".");
    const tampered = `${parts[0]}.${parts[1]}.${parts[2]!.slice(0, -1)}X`;

    expect(verifySignedExternalToken(tampered, "test-external-secret-32-chars-minimum", 1_700_000_010)).toBeNull();
    expect(verifySignedExternalToken("mutano_v1.onlytwo", "test-external-secret-32-chars-minimum")).toBeNull();
    expect(verifySignedExternalToken(token, "test-external-secret-32-chars-minimum", 1_700_000_060)).toBeNull();
    expect(verifySignedExternalToken(token, "wrong-secret", 1_700_000_010)).toBeNull();
  });

  it("returns null when Authorization header is missing or not Bearer", async () => {
    expect(await authenticateExternalRequest(new Request("https://app.test/api/external/summary"))).toBeNull();
    expect(
      await authenticateExternalRequest(
        new Request("https://app.test/api/external/summary", { headers: { authorization: "Basic abc" } }),
      ),
    ).toBeNull();
  });

  it("authenticates signed token only if user exists in DB", async () => {
    const token = createExternalApiToken("user_123");
    mockDbSelectRows([{ id: "user_123", externalTokenVersion: 1 }]);

    const auth = await authenticateExternalRequest(
      new Request("https://app.test/api/external/summary", {
        headers: { authorization: `Bearer ${token}` },
      }),
    );
    expect(auth).toEqual({ userId: "user_123" });

    mockDbSelectRows([]);
    const missingUser = await authenticateExternalRequest(
      new Request("https://app.test/api/external/summary", {
        headers: { authorization: `Bearer ${token}` },
      }),
    );
    expect(missingUser).toBeNull();
  });

  it("rejects signed tokens with a revoked or missing version", async () => {
    const token = createExternalApiToken("user_revoked", { tokenVersion: 1 });
    mockDbSelectRows([{ id: "user_revoked", externalTokenVersion: 2 }]);
    expect(await authenticateExternalRequest(new Request("https://app.test", { headers: { authorization: `Bearer ${token}` } }))).toBeNull();

    const now = Math.floor(Date.now() / 1000);
    const payload = Buffer.from(JSON.stringify({ uid: "user_revoked", iat: now, exp: now + 60 })).toString("base64url");
    const signature = crypto.createHmac("sha256", "test-external-secret-32-chars-minimum").update(`mutano_v1.${payload}`).digest("base64url");
    expect(await authenticateExternalRequest(new Request("https://app.test", { headers: { authorization: `Bearer mutano_v1.${payload}.${signature}` } }))).toBeNull();
  });

  it("falls back to AUTH_SECRET when EXTERNAL_API_SECRET is not set (deriving signing key and accepting legacy raw tokens)", async () => {
    delete process.env.EXTERNAL_API_SECRET;
    const authSecret = "fallback-auth-secret-with-minimum-32-characters";
    process.env.AUTH_SECRET = authSecret;
    const token = createExternalApiToken("user_fallback");
    // Novo token não deve validar diretamente com AUTH_SECRET cru (separação de domínio)
    expect(verifySignedExternalToken(token, authSecret)).toBeNull();

    mockDbSelectRows([{ id: "user_fallback", externalTokenVersion: 1 }]);
    const auth = await authenticateExternalRequest(
      new Request("https://app.test/api/external/summary", {
        headers: { authorization: `Bearer ${token}` },
      }),
    );
    expect(auth).toEqual({ userId: "user_fallback" });

    // Token legado assinado com AUTH_SECRET cru continua aceito quando EXTERNAL_API_SECRET não está definida
    const legacyToken = createExternalApiToken("user_legacy", { secret: authSecret });
    mockDbSelectRows([{ id: "user_legacy", externalTokenVersion: 1 }]);
    const legacyAuth = await authenticateExternalRequest(
      new Request("https://app.test/api/external/summary", {
        headers: { authorization: `Bearer ${legacyToken}` },
      }),
    );
    expect(legacyAuth).toEqual({ userId: "user_legacy" });
  });

  it("does not fall back to AUTH_SECRET when EXTERNAL_API_SECRET is set", async () => {
    process.env.EXTERNAL_API_SECRET = "test-external-secret-32-chars-minimum";
    process.env.AUTH_SECRET = "fallback-auth-secret-with-minimum-32-characters";
    const legacyAuthToken = createExternalApiToken("user_legacy", { secret: process.env.AUTH_SECRET });

    const auth = await authenticateExternalRequest(
      new Request("https://app.test/api/external/summary", {
        headers: { authorization: `Bearer ${legacyAuthToken}` },
      }),
    );
    expect(auth).toBeNull();
  });

  it("authenticates static EXTERNAL_API_TOKEN with EXTERNAL_API_USER_ID", async () => {
    process.env.EXTERNAL_API_TOKEN = "static-secret-token";
    process.env.EXTERNAL_API_USER_ID = "user_env";
    mockDbSelectRows([{ id: "user_env", externalTokenVersion: 1 }]);

    const auth = await authenticateExternalRequest(
      new Request("https://app.test/api/external/summary", {
        headers: { authorization: "Bearer static-secret-token" },
      }),
    );
    expect(auth).toEqual({ userId: "user_env" });
  });

  it("authenticates static EXTERNAL_API_TOKEN with sole user in DB and rejects if >1 user", async () => {
    process.env.EXTERNAL_API_TOKEN = "static-secret-token";
    mockDbSelectRows([{ id: "sole_user" }]);

    const ok = await authenticateExternalRequest(
      new Request("https://app.test/api/external/summary", {
        headers: { authorization: "Bearer static-secret-token" },
      }),
    );
    expect(ok).toEqual({ userId: "sole_user" });

    mockDbSelectRows([{ id: "u1" }, { id: "u2" }]);
    const ambiguous = await authenticateExternalRequest(
      new Request("https://app.test/api/external/summary", {
        headers: { authorization: "Bearer static-secret-token" },
      }),
    );
    expect(ambiguous).toBeNull();
  });
});
