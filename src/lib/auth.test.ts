import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  select: vi.fn(),
  from: vi.fn(),
  where: vi.fn(),
  limit: vi.fn(),
  update: vi.fn(),
  set: vi.fn(),
  updateWhere: vi.fn(),
}));

vi.mock("next-auth", () => ({
  default: vi.fn(() => ({
    handlers: {},
    auth: vi.fn(),
    signIn: vi.fn(),
    signOut: vi.fn(),
  })),
}));

vi.mock("next-auth/providers/credentials", () => ({
  default: vi.fn((config) => config),
}));

vi.mock("@/server/user-activity", () => ({
  touchUserLastAccess: vi.fn(),
}));

vi.mock("@/db", () => ({
  db: {
    select: mocks.select,
    update: mocks.update,
  },
}));

import { isSessionVersionValid, resolveJwtToken, revokeUserSessions } from "./auth";

describe("auth sessionVersion", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.select.mockReturnValue({ from: mocks.from });
    mocks.from.mockReturnValue({ where: mocks.where });
    mocks.where.mockReturnValue({ limit: mocks.limit });
    mocks.update.mockReturnValue({ set: mocks.set });
    mocks.set.mockReturnValue({ where: mocks.updateWhere });
    mocks.updateWhere.mockResolvedValue(undefined);
  });

  it("valida sessionVersion compatível e rejeita divergente ou inválida", () => {
    expect(isSessionVersionValid(2, 2)).toBe(true);
    expect(isSessionVersionValid(undefined, 1)).toBe(true);
    expect(isSessionVersionValid(1, 2)).toBe(false);
    expect(isSessionVersionValid(2, 1)).toBe(false);
    expect(isSessionVersionValid(1, undefined)).toBe(false);
  });

  it("grava uid e sv no token durante o login", async () => {
    const token = await resolveJwtToken({
      token: {},
      user: { id: "usr_1", sessionVersion: 3 },
    });

    expect(token).toEqual({ uid: "usr_1", sv: 3 });
    expect(mocks.select).not.toHaveBeenCalled();
  });

  it("mantém token válido quando sessionVersion no banco é compatível", async () => {
    mocks.limit.mockResolvedValueOnce([{ sessionVersion: 3 }]);

    const token = await resolveJwtToken({
      token: { uid: "usr_1", sv: 3 },
    });

    expect(token).toEqual({ uid: "usr_1", sv: 3 });
    expect(mocks.select).toHaveBeenCalledTimes(1);
  });

  it("retorna null quando sessionVersion no banco diverge", async () => {
    mocks.limit.mockResolvedValueOnce([{ sessionVersion: 4 }]);

    const token = await resolveJwtToken({
      token: { uid: "usr_1", sv: 3 },
    });

    expect(token).toBeNull();
  });

  it("retorna null quando usuário não existe mais no banco", async () => {
    mocks.limit.mockResolvedValueOnce([]);

    const token = await resolveJwtToken({
      token: { uid: "usr_deleted", sv: 1 },
    });

    expect(token).toBeNull();
  });

  it("retorna null em erro de banco fora de ambiente de teste (fail-closed)", async () => {
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("DATABASE_URL", "postgres://user:pass@localhost:5432/db");
    mocks.limit.mockRejectedValueOnce(new Error("connection lost"));

    try {
      const token = await resolveJwtToken({
        token: { uid: "usr_1", sv: 1 },
      });
      expect(token).toBeNull();
    } finally {
      vi.unstubAllEnvs();
    }
  });

  it("incrementa sessionVersion ao revogar sessões do usuário", async () => {
    await revokeUserSessions("usr_1");

    expect(mocks.update).toHaveBeenCalledTimes(1);
    expect(mocks.set).toHaveBeenCalledTimes(1);
    expect(mocks.updateWhere).toHaveBeenCalledTimes(1);
  });
});
