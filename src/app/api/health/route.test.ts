import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ execute: vi.fn() }));
vi.mock("@/db", () => ({
  db: {
    transaction: async (cb: (tx: { execute: typeof mocks.execute }) => Promise<unknown>) =>
      cb({ execute: mocks.execute }),
  },
}));

import { GET } from "./route";

describe("GET /api/health", () => {
  beforeEach(() => {
    vi.resetAllMocks();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("returns 200 healthy when database responds", async () => {
    mocks.execute.mockResolvedValue([{ "?column?": 1 }]);
    const response = await GET();
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(await response.json()).toEqual({ ok: true, status: "healthy" });
    expect(mocks.execute).toHaveBeenCalledTimes(2);
  });

  it("returns 503 unhealthy without leaking error or credentials on database failure", async () => {
    mocks.execute.mockRejectedValueOnce(new Error("postgres://admin:secret@db.internal:5432/prod"));
    const response = await GET();
    const raw = await response.text();
    expect(response.status).toBe(503);
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(JSON.parse(raw)).toEqual({ ok: false, status: "unhealthy" });
    expect(raw).not.toContain("secret");
    expect(raw).not.toContain("db.internal");
  });

  it("returns 503 unhealthy when database check times out", async () => {
    vi.useFakeTimers();
    mocks.execute.mockImplementationOnce(() => new Promise(() => {}));
    const pending = GET();
    await vi.advanceTimersByTimeAsync(3_000);
    const response = await pending;
    expect(response.status).toBe(503);
    expect(await response.json()).toEqual({ ok: false, status: "unhealthy" });
  });
});
