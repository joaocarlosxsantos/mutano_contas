import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => {
  const where = vi.fn().mockResolvedValue(undefined);
  const set = vi.fn(() => ({ where }));
  const update = vi.fn(() => ({ set }));
  return { update, set, where };
});

vi.mock("@/db", () => ({
  db: {
    update: mocks.update,
  },
}));

import {
  LAST_ACCESS_ERROR_COOLDOWN_MS,
  LAST_ACCESS_THROTTLE_MS,
  MAX_CACHE_ENTRIES,
  resetLastAccessCacheForTests,
  shouldTouchUserAccess,
  touchUserLastAccess,
} from "./user-activity";

describe("user-activity (last_login_at throttle)", () => {
  const initialDatabaseUrl = process.env.DATABASE_URL;

  beforeEach(() => {
    process.env.DATABASE_URL = "postgres://unit-test";
    resetLastAccessCacheForTests();
    mocks.where.mockResolvedValue(undefined);
  });

  afterEach(() => {
    if (initialDatabaseUrl === undefined) delete process.env.DATABASE_URL;
    else process.env.DATABASE_URL = initialDatabaseUrl;
    vi.clearAllMocks();
  });

  it("atualiza na 1ª chamada, pula dentro de 15 min e volta a atualizar após 15 min", async () => {
    const t0 = 1_700_000_000_000;

    expect(await touchUserLastAccess("u-1", { nowMs: t0 })).toBe(true);
    expect(mocks.update).toHaveBeenCalledTimes(1);

    // 10 minutos depois: dentro da janela de 15 min -> pula
    expect(await touchUserLastAccess("u-1", { nowMs: t0 + 10 * 60_000 })).toBe(false);
    expect(mocks.update).toHaveBeenCalledTimes(1);

    // Exatamente 15 minutos depois: fora da janela -> atualiza novamente
    expect(
      await touchUserLastAccess("u-1", { nowMs: t0 + LAST_ACCESS_THROTTLE_MS }),
    ).toBe(true);
    expect(mocks.update).toHaveBeenCalledTimes(2);
  });

  it("faz curto-circuito via lastKnownAt recente sem consultar o banco", async () => {
    const t0 = 1_700_000_000_000;
    const fiveMinAgo = new Date(t0 - 5 * 60_000);

    expect(shouldTouchUserAccess("u-2", { lastKnownAt: fiveMinAgo, nowMs: t0 })).toBe(false);
    expect(
      await touchUserLastAccess("u-2", { lastKnownAt: fiveMinAgo, nowMs: t0 }),
    ).toBe(false);
    expect(mocks.update).not.toHaveBeenCalled();

    // Com lastKnownAt mais antigo que 15 min, deve atualizar
    const twentyMinAgo = new Date(t0 - 20 * 60_000);
    expect(
      await touchUserLastAccess("u-2", { lastKnownAt: twentyMinAgo, nowMs: t0 }),
    ).toBe(true);
    expect(mocks.update).toHaveBeenCalledTimes(1);
  });

  it("faz eviction da entrada mais antiga quando ultrapassa MAX_CACHE_ENTRIES", async () => {
    const t0 = 1_700_000_000_000;

    for (let i = 0; i < MAX_CACHE_ENTRIES; i++) {
      await touchUserLastAccess(`user-${i}`, { nowMs: t0 });
    }
    expect(mocks.update).toHaveBeenCalledTimes(MAX_CACHE_ENTRIES);

    // user-0 ainda está em cache antes da eviction
    expect(shouldTouchUserAccess("user-0", { nowMs: t0 + 1_000 })).toBe(false);

    // Inserir mais um usuário deve evictar user-0 (o mais antigo)
    await touchUserLastAccess("user-extra", { nowMs: t0 + 1_000 });
    expect(shouldTouchUserAccess("user-0", { nowMs: t0 + 2_000 })).toBe(true);
    expect(shouldTouchUserAccess("user-1", { nowMs: t0 + 2_000 })).toBe(false);
  });

  it("nunca propaga erro quando o banco falha e aplica cooldown de 60s antes de tentar novamente", async () => {
    const t0 = 1_700_000_000_000;
    mocks.where.mockRejectedValueOnce(new Error("connection lost"));

    await expect(touchUserLastAccess("u-err", { nowMs: t0 })).resolves.toBe(false);
    expect(mocks.update).toHaveBeenCalledTimes(1);

    // Dentro de 60s após o erro: cooldown negativo pula novas tentativas
    await expect(
      touchUserLastAccess("u-err", { nowMs: t0 + LAST_ACCESS_ERROR_COOLDOWN_MS - 1 }),
    ).resolves.toBe(false);
    expect(mocks.update).toHaveBeenCalledTimes(1);

    // Após 60s: volta a tentar
    mocks.where.mockResolvedValueOnce(undefined);
    await expect(
      touchUserLastAccess("u-err", { nowMs: t0 + LAST_ACCESS_ERROR_COOLDOWN_MS }),
    ).resolves.toBe(true);
    expect(mocks.update).toHaveBeenCalledTimes(2);
  });

  it("retorna false sem chamar db.update quando DATABASE_URL não está configurada", async () => {
    delete process.env.DATABASE_URL;

    expect(await touchUserLastAccess("u-no-db")).toBe(false);
    expect(mocks.update).not.toHaveBeenCalled();
  });
});
