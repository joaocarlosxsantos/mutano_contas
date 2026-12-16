import bcrypt from "bcryptjs";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  cookieGet: vi.fn(),
  cookieSet: vi.fn(),
  redirect: vi.fn((url: string) => {
    throw new Error(`redirect:${url}`);
  }),
  adminRows: [] as Array<{
    id: string;
    username: string;
    passwordHash: string;
    mustChangePassword: boolean;
    sessionVersion: number;
    active: boolean;
  }>,
  updatedValues: [] as Array<Record<string, unknown>>,
  isRateLimited: vi.fn<
    (key: string, max: number) => Promise<{ allowed: boolean; retryAfterSeconds?: number }>
  >(async () => ({ allowed: true })),
  recordFailure: vi.fn(async () => {}),
  clearFailures: vi.fn(async () => {}),
}));

vi.mock("next/headers", () => ({
  cookies: async () => ({
    get: mocks.cookieGet,
    set: mocks.cookieSet,
  }),
  headers: async () => new Headers({ "x-real-ip": "198.51.100.10" }),
}));

vi.mock("next/navigation", () => ({
  redirect: mocks.redirect,
}));

vi.mock("@/server/rate-limit", () => ({
  isSharedRateLimited: mocks.isRateLimited,
  recordSharedFailure: mocks.recordFailure,
  clearSharedFailures: mocks.clearFailures,
}));

vi.mock("@/db", () => ({
  db: {
    select: () => ({
      from: () => ({
        where: () => ({
          limit: async () => mocks.adminRows,
        }),
      }),
    }),
    update: () => ({
      set: (values: Record<string, unknown>) => {
        mocks.updatedValues.push(values);
        return {
          where: async () => [],
        };
      },
    }),
  },
}));

import {
  createAdminSessionToken,
  getAdminSession,
  getAdminSigningSecret,
  requireAdminSession,
  timingSafeEqualStrings,
  verifyAdminSessionToken,
} from "./auth";
import {
  adminChangePasswordAction,
  adminLoginAction,
  adminLogoutAction,
} from "@/server/actions/admin-auth";

const TEST_SECRET = "a1b2c3d4e5f6g7h8i9j0k1l2m3n4o5p6q7r8";

describe("admin auth", () => {
  beforeEach(() => {
    process.env.ADMIN_AUTH_SECRET = TEST_SECRET;
    mocks.cookieGet.mockReset();
    mocks.cookieSet.mockReset();
    mocks.redirect.mockClear();
    mocks.adminRows = [];
    mocks.updatedValues = [];
    mocks.isRateLimited.mockResolvedValue({ allowed: true });
    mocks.recordFailure.mockClear();
    mocks.clearFailures.mockClear();
  });

  it("gera e valida token HMAC-SHA256 com expiração e timing-safe", () => {
    const token = createAdminSessionToken("adm_1", {
      secret: TEST_SECRET,
      nowSeconds: 1000,
      expiresInSeconds: 3600,
      sessionVersion: 2,
    });

    expect(token.startsWith("dashadmin_v1.")).toBe(true);
    expect(verifyAdminSessionToken(token, TEST_SECRET, 2000)).toEqual({
      aid: "adm_1",
      ver: 2,
      iat: 1000,
      exp: 4600,
    });

    // Expirado
    expect(verifyAdminSessionToken(token, TEST_SECRET, 4600)).toBeNull();
    // Assinatura adulterada
    expect(verifyAdminSessionToken(`${token}x`, TEST_SECRET, 2000)).toBeNull();
    // Segredo curto / placeholder
    expect(verifyAdminSessionToken(token, "change-me-short", 2000)).toBeNull();
    expect(timingSafeEqualStrings("abc", "abc")).toBe(true);
    expect(timingSafeEqualStrings("abc", "abd")).toBe(false);
    expect(timingSafeEqualStrings("abc", "ab")).toBe(false);
  });

  it("invalida sessão quando sessionVersion diverge ou admin está inativo", async () => {
    const token = createAdminSessionToken("adm_1", {
      secret: TEST_SECRET,
      sessionVersion: 1,
    });
    mocks.cookieGet.mockReturnValue({ value: token });

    mocks.adminRows = [
      {
        id: "adm_1",
        username: "admin",
        passwordHash: "hash",
        mustChangePassword: false,
        sessionVersion: 2,
        active: true,
      },
    ];
    expect(await getAdminSession()).toBeNull();

    mocks.adminRows = [
      {
        id: "adm_1",
        username: "admin",
        passwordHash: "hash",
        mustChangePassword: false,
        sessionVersion: 1,
        active: false,
      },
    ];
    expect(await getAdminSession()).toBeNull();
  });

  it("bloqueia acesso a /dashadmin enquanto mustChangePassword === true", async () => {
    const token = createAdminSessionToken("adm_1", {
      secret: TEST_SECRET,
      sessionVersion: 1,
    });
    mocks.cookieGet.mockReturnValue({ value: token });
    mocks.adminRows = [
      {
        id: "adm_1",
        username: "admin",
        passwordHash: "hash",
        mustChangePassword: true,
        sessionVersion: 1,
        active: true,
      },
    ];

    await expect(requireAdminSession()).rejects.toThrow("redirect:/dashadmin/trocar-senha");
    await expect(requireAdminSession({ allowPasswordChangeOnly: true })).resolves.toMatchObject({
      id: "adm_1",
      mustChangePassword: true,
    });
  });

  it("redireciona para /dashadmin/login quando não há sessão", async () => {
    mocks.cookieGet.mockReturnValue(undefined);
    await expect(requireAdminSession()).rejects.toThrow("redirect:/dashadmin/login");
  });

  it("aplica rate-limit e redireciona primeiro acesso para /dashadmin/trocar-senha", async () => {
    mocks.isRateLimited.mockResolvedValueOnce({ allowed: false, retryAfterSeconds: 120 } as never);
    const fd = new FormData();
    fd.set("username", "admin");
    fd.set("password", "admin");
    const limited = await adminLoginAction({}, fd);
    expect(limited.error).toContain("Muitas tentativas");

    mocks.isRateLimited.mockResolvedValue({ allowed: true });
    const hash = await bcrypt.hash("admin", 10);
    mocks.adminRows = [
      {
        id: "adm_1",
        username: "admin",
        passwordHash: hash,
        mustChangePassword: true,
        sessionVersion: 1,
        active: true,
      },
    ];

    await expect(adminLoginAction({}, fd)).rejects.toThrow("redirect:/dashadmin/trocar-senha");
    expect(mocks.cookieSet).toHaveBeenCalledWith(
      "dashadmin_session",
      expect.stringMatching(/^dashadmin_v1\./),
      expect.objectContaining({
        path: "/dashadmin",
        httpOnly: true,
        sameSite: "lax",
      }),
    );
  });

  it("exige troca de senha segura e incrementa sessionVersion no update e no logout", async () => {
    const hash = await bcrypt.hash("admin", 10);
    const token = createAdminSessionToken("adm_1", {
      secret: TEST_SECRET,
      sessionVersion: 1,
    });
    mocks.cookieGet.mockReturnValue({ value: token });
    mocks.adminRows = [
      {
        id: "adm_1",
        username: "admin",
        passwordHash: hash,
        mustChangePassword: true,
        sessionVersion: 1,
        active: true,
      },
    ];

    const weakFd = new FormData();
    weakFd.set("currentPassword", "admin");
    weakFd.set("newPassword", "admin");
    weakFd.set("confirmPassword", "admin");
    const weakRes = await adminChangePasswordAction({}, weakFd);
    expect(weakRes.error).toBeDefined();

    const validFd = new FormData();
    validFd.set("currentPassword", "admin");
    validFd.set("newPassword", "NovaSenhaForte#2026");
    validFd.set("confirmPassword", "NovaSenhaForte#2026");
    await expect(adminChangePasswordAction({}, validFd)).rejects.toThrow("redirect:/dashadmin");
    expect(mocks.updatedValues[0]).toMatchObject({
      mustChangePassword: false,
      sessionVersion: 2,
    });

    await expect(adminLogoutAction()).rejects.toThrow("redirect:/dashadmin/login");
    expect(mocks.cookieSet).toHaveBeenLastCalledWith(
      "dashadmin_session",
      "",
      expect.objectContaining({ path: "/dashadmin", maxAge: 0 }),
    );
  });

  it("isola criptograficamente a chave derivada de AUTH_SECRET e rejeita token assinado com AUTH_SECRET cru", async () => {
    const rawAuthSecret = "z9y8x7w6v5u4t3s2r1q0p9o8n7m6l5k4j3i2";
    delete process.env.ADMIN_AUTH_SECRET;
    process.env.AUTH_SECRET = rawAuthSecret;

    const derived = getAdminSigningSecret();
    expect(derived).not.toBeNull();
    expect(derived).not.toBe(rawAuthSecret);

    const tokenSignedWithRawAuthSecret = createAdminSessionToken("adm_1", {
      secret: rawAuthSecret,
      sessionVersion: 1,
    });
    expect(verifyAdminSessionToken(tokenSignedWithRawAuthSecret, derived!)).toBeNull();

    mocks.cookieGet.mockReturnValue({ value: tokenSignedWithRawAuthSecret });
    mocks.adminRows = [
      {
        id: "adm_1",
        username: "admin",
        passwordHash: "hash",
        mustChangePassword: false,
        sessionVersion: 1,
        active: true,
      },
    ];
    expect(await getAdminSession()).toBeNull();
  });

  it("usa hash SHA-256 curto do IP na chave de rate-limit de login", async () => {
    const fd = new FormData();
    fd.set("username", "admin");
    fd.set("password", "errada");
    await adminLoginAction({}, fd);

    const calls = mocks.isRateLimited.mock.calls.map((c) => String(c[0]));
    const ipKey = calls.find((k) => k.startsWith("dashadmin:login:ip:"));
    expect(ipKey).toMatch(/^dashadmin:login:ip:[0-9a-f]{16}$/);
    expect(ipKey).not.toContain("198.51.100.10");
  });
});
