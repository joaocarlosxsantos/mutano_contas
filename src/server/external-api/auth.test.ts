import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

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
    mockDbSelectRows([{ id: "user_123" }]);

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

  it("falls back to AUTH_SECRET when EXTERNAL_API_SECRET is not set", async () => {
    delete process.env.EXTERNAL_API_SECRET;
    process.env.AUTH_SECRET = "fallback-auth-secret";
    const token = createExternalApiToken("user_fallback");
    mockDbSelectRows([{ id: "user_fallback" }]);

    const auth = await authenticateExternalRequest(
      new Request("https://app.test/api/external/summary", {
        headers: { authorization: `Bearer ${token}` },
      }),
    );
    expect(auth).toEqual({ userId: "user_fallback" });
  });

  it("authenticates static EXTERNAL_API_TOKEN with EXTERNAL_API_USER_ID", async () => {
    process.env.EXTERNAL_API_TOKEN = "static-secret-token";
    process.env.EXTERNAL_API_USER_ID = "user_env";
    mockDbSelectRows([{ id: "user_env" }]);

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
