import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ limit: vi.fn(), header: vi.fn() }));
vi.mock("@/lib/rate-limit", () => ({ checkRateLimit: mocks.limit, isRateLimited: vi.fn(), recordFailure: vi.fn() }));
vi.mock("next/headers", () => ({ headers: async () => ({ get: mocks.header }) }));
vi.mock("next-auth", () => ({ AuthError: class AuthError extends Error {} }));
vi.mock("@/lib/i18n/server", () => ({ getLocale: async () => "pt-BR" }));
vi.mock("@/lib/auth", () => ({ signIn: vi.fn(), signOut: vi.fn() }));
vi.mock("@/db", () => ({ db: {} }));
vi.mock("next/navigation", () => ({ redirect: vi.fn() }));

import { registerAction } from "./auth";

describe("registerAction IP rate limit", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    mocks.header.mockReturnValue("203.0.113.8");
    mocks.limit.mockReturnValue({ allowed: false });
  });

  it("rejects after the per-IP limit before password hashing or DB access", async () => {
    const form = new FormData();
    form.set("name", "Test User");
    form.set("email", "test@example.com");
    form.set("password", "password-123");
    form.set("confirm", "password-123");

    const result = await registerAction({}, form);
    expect(result).toHaveProperty("error");
    expect(mocks.limit).toHaveBeenCalledWith("register:ip:203.0.113.8", 10);
    expect(mocks.limit).toHaveBeenCalledTimes(1);
  });
});
