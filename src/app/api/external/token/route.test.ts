import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/db", () => ({ db: {} }));

const mocks = vi.hoisted(() => ({
  auth: vi.fn(),
  owner: vi.fn(),
  limit: vi.fn(),
}));

vi.mock("@/lib/auth", () => ({ auth: mocks.auth }));
vi.mock("@/server/telegram/site-chat", () => ({ siteChatOwnerExists: mocks.owner }));
vi.mock("@/lib/rate-limit", () => ({ checkRateLimit: mocks.limit }));

import { POST } from "./route";

describe("POST /api/external/token", () => {
  const originalEnv = { ...process.env };

  beforeEach(() => {
    vi.resetAllMocks();
    process.env = { ...originalEnv };
    process.env.EXTERNAL_API_SECRET = "test-external-secret-with-32-chars-minimum";
    mocks.auth.mockResolvedValue({ user: { id: "user_1" } });
    mocks.owner.mockResolvedValue(true);
    mocks.limit.mockReturnValue({ allowed: true });
  });

  afterEach(() => {
    process.env = originalEnv;
  });

  it("returns 401 without valid session", async () => {
    mocks.auth.mockResolvedValueOnce(null);
    const res = await POST(new Request("https://app.test/api/external/token", { method: "POST" }));
    expect(res.status).toBe(401);
  });

  it("returns 403 for cross-site origin", async () => {
    const res = await POST(
      new Request("https://app.test/api/external/token", {
        method: "POST",
        headers: { origin: "https://evil.test" },
      }),
    );
    expect(res.status).toBe(403);
  });

  it("generates a mutano_v1 bearer token for logged-in owner", async () => {
    const res = await POST(
      new Request("https://app.test/api/external/token", {
        method: "POST",
        headers: { origin: "https://app.test", "content-type": "application/json" },
        body: JSON.stringify({ expiresInDays: 30 }),
      }),
    );
    expect(res.status).toBe(200);
    expect(res.headers.get("cache-control")).toBe("private, no-store, max-age=0");
    const body = await res.json();
    expect(body.tokenType).toBe("Bearer");
    expect(body.token).toMatch(/^mutano_v1\./);
    expect(body.expiresAt).toBeTruthy();
  });

  it("requires Origin even when absent fetch metadata does not say cross-site", async () => {
    const res = await POST(new Request("https://app.test/api/external/token", { method: "POST" }));
    expect(res.status).toBe(403);
  });

  it("rate limits token issuance", async () => {
    mocks.limit.mockReturnValueOnce({ allowed: false });
    const res = await POST(new Request("https://app.test/api/external/token", { method: "POST", headers: { origin: "https://app.test" } }));
    expect(res.status).toBe(429);
    expect(mocks.limit).toHaveBeenCalledWith("ext-token:user_1", 10);
  });
});
