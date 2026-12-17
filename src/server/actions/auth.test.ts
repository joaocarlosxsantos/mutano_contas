import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("next-auth", () => ({
  AuthError: class AuthError extends Error {},
}));

import { AuthError } from "next-auth";

const mocks = vi.hoisted(() => ({
  auth: vi.fn(),
  revokeUserSessions: vi.fn(),
  signIn: vi.fn(),
  signOut: vi.fn(),
  redirect: vi.fn((url: string) => {
    const err = new Error(`NEXT_REDIRECT:${url}`) as Error & { digest?: string };
    err.digest = `NEXT_REDIRECT;replace;${url};307;`;
    throw err;
  }),
  isSharedRateLimited: vi.fn(),
  recordSharedFailure: vi.fn(),
  clearSharedFailures: vi.fn(),
  checkSharedRateLimit: vi.fn(),
}));

vi.mock("@/lib/auth", () => ({
  auth: mocks.auth,
  revokeUserSessions: mocks.revokeUserSessions,
  signIn: mocks.signIn,
  signOut: mocks.signOut,
}));

vi.mock("next/navigation", () => ({
  redirect: mocks.redirect,
}));

vi.mock("next/headers", () => ({
  headers: async () => new Headers({ "x-real-ip": "203.0.113.10" }),
}));

vi.mock("@/lib/i18n/server", () => ({
  getLocale: async () => "pt-BR" as const,
}));

vi.mock("@/server/rate-limit", () => ({
  isSharedRateLimited: mocks.isSharedRateLimited,
  recordSharedFailure: mocks.recordSharedFailure,
  clearSharedFailures: mocks.clearSharedFailures,
  checkSharedRateLimit: mocks.checkSharedRateLimit,
}));

vi.mock("@/db", () => ({
  db: { transaction: vi.fn() },
}));

import { loginAction, logoutAction } from "./auth";

function makeLoginForm(email: string, password: string) {
  const fd = new FormData();
  fd.set("email", email);
  fd.set("password", password);
  return fd;
}

describe("loginAction", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.isSharedRateLimited.mockResolvedValue({ allowed: true });
    mocks.recordSharedFailure.mockResolvedValue(undefined);
    mocks.clearSharedFailures.mockResolvedValue(undefined);
  });

  it("registra falha por e-mail e por IP quando signIn lança AuthError", async () => {
    mocks.signIn.mockRejectedValueOnce(new AuthError("CredentialsSignin"));

    const res = await loginAction({}, makeLoginForm("Usuario@Teste.com", "senha-errada"));

    expect(res.error).toBe("E-mail ou senha incorretos.");
    expect(mocks.recordSharedFailure).toHaveBeenCalledWith("login:usuario@teste.com", 15 * 60_000);
    expect(mocks.recordSharedFailure).toHaveBeenCalledWith("login:ip:203.0.113.10", 15 * 60_000);
    expect(mocks.clearSharedFailures).not.toHaveBeenCalled();
  });

  it("bloqueia login quando o limite por e-mail é excedido", async () => {
    mocks.isSharedRateLimited.mockResolvedValueOnce({ allowed: false, retryAfterSeconds: 120 });

    const res = await loginAction({}, makeLoginForm("bloqueado@teste.com", "qualquer"));

    expect(res.error).toContain("Muitas tentativas para esta conta.");
    expect(mocks.signIn).not.toHaveBeenCalled();
    expect(mocks.recordSharedFailure).not.toHaveBeenCalled();
  });

  it("limpa falhas por e-mail e redireciona para /painel no sucesso", async () => {
    mocks.signIn.mockResolvedValueOnce(undefined);

    await expect(loginAction({}, makeLoginForm("ok@teste.com", "senha-correta"))).rejects.toThrow("NEXT_REDIRECT:/painel");

    expect(mocks.signIn).toHaveBeenCalledWith("credentials", {
      email: "ok@teste.com",
      password: "senha-correta",
      redirect: false,
    });
    expect(mocks.clearSharedFailures).toHaveBeenCalledWith("login:ok@teste.com");
    expect(mocks.redirect).toHaveBeenCalledWith("/painel");
    expect(mocks.recordSharedFailure).not.toHaveBeenCalled();
  });
});

describe("logoutAction", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.signOut.mockResolvedValue(undefined);
    mocks.revokeUserSessions.mockResolvedValue(undefined);
  });

  it("incrementa sessionVersion do usuário logado antes de chamar signOut", async () => {
    mocks.auth.mockResolvedValueOnce({ user: { id: "usr_42" } });

    await logoutAction();

    expect(mocks.revokeUserSessions).toHaveBeenCalledWith("usr_42");
    expect(mocks.signOut).toHaveBeenCalledWith({ redirectTo: "/login" });
  });

  it("não trava logout se revogação falhar de forma transitória", async () => {
    mocks.auth.mockResolvedValueOnce({ user: { id: "usr_42" } });
    mocks.revokeUserSessions.mockRejectedValueOnce(new Error("db timeout"));

    await logoutAction();

    expect(mocks.signOut).toHaveBeenCalledWith({ redirectTo: "/login" });
  });
});
