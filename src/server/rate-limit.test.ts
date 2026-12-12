import { afterEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ execute: vi.fn() }));
vi.mock("@/db", () => ({ db: { execute: mocks.execute } }));

import { checkSharedRateLimit, clearSharedFailures, isSharedRateLimited, recordSharedFailure } from "./rate-limit";

describe("shared rate limit", () => {
  const initialDatabaseUrl = process.env.DATABASE_URL;
  afterEach(() => {
    if (initialDatabaseUrl === undefined) delete process.env.DATABASE_URL;
    else process.env.DATABASE_URL = initialDatabaseUrl;
    vi.resetAllMocks();
  });

  it("uses the in-memory limiter when no database is configured", async () => {
    delete process.env.DATABASE_URL;
    const key = `fallback:${crypto.randomUUID()}`;
    expect(await checkSharedRateLimit(key, 1, 60_000)).toEqual({ allowed: true });
    expect(await checkSharedRateLimit(key, 1, 60_000)).toMatchObject({ allowed: false });
    await clearSharedFailures(key);
    expect(await isSharedRateLimited(key, 1)).toEqual({ allowed: true });
  });

  it("uses atomic Postgres upsert and supports shared failure operations", async () => {
    process.env.DATABASE_URL = "postgres://unit-test";
    mocks.execute.mockResolvedValueOnce([{ count: 1, reset_at: new Date(Date.now() + 60_000) }]);
    expect(await checkSharedRateLimit("db:key", 3, 60_000)).toEqual({ allowed: true });
    expect(mocks.execute).toHaveBeenCalledTimes(1);

    mocks.execute.mockResolvedValueOnce([{ count: 1, reset_at: new Date(Date.now() + 60_000) }]);
    await recordSharedFailure("db:key", 60_000);
    mocks.execute.mockResolvedValueOnce([]);
    expect(await isSharedRateLimited("db:key", 3)).toEqual({ allowed: true });
    await clearSharedFailures("db:key");
    expect(mocks.execute).toHaveBeenCalledTimes(4);
  });
});
