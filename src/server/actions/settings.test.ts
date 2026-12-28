import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  deleteAccount,
  deleteAccountPermanently,
  deleteCategory,
  restoreAccount,
} from "./settings";

const updateWhereMock = vi.fn();
const deleteWhereMock = vi.fn();
const revalidatePathMock = vi.fn();

vi.mock("next/cache", () => ({
  revalidatePath: (...args: unknown[]) => revalidatePathMock(...args),
}));

vi.mock("next/navigation", () => ({
  redirect: vi.fn(),
}));

vi.mock("@/lib/auth", () => ({
  requireUserId: async () => "user-settings-test",
}));

vi.mock("@/lib/i18n/server", () => ({
  getLocale: async () => "pt-BR",
}));

vi.mock("@/db", () => ({
  db: {
    update: () => ({
      set: () => ({
        where: (...args: unknown[]) => updateWhereMock(...args),
      }),
    }),
    delete: () => ({
      where: (...args: unknown[]) => deleteWhereMock(...args),
    }),
  },
}));

describe("settings account/category mutation actions", () => {
  beforeEach(() => {
    updateWhereMock.mockReset();
    deleteWhereMock.mockReset();
    revalidatePathMock.mockReset();
  });

  it("valida id não vazio em deleteCategory, deleteAccount, restoreAccount e deleteAccountPermanently", async () => {
    expect(await deleteCategory("")).toEqual({ error: "Categoria não encontrada." });
    expect(await deleteCategory("   ")).toEqual({ error: "Categoria não encontrada." });
    expect(await deleteAccount("")).toEqual({ error: "Conta não encontrada." });
    expect(await restoreAccount("  ")).toEqual({ error: "Conta não encontrada." });
    expect(await deleteAccountPermanently("")).toEqual({ error: "Conta não encontrada." });
    expect(updateWhereMock).not.toHaveBeenCalled();
    expect(deleteWhereMock).not.toHaveBeenCalled();
  });

  it("retorna { ok: true } quando as mutações concluem com sucesso", async () => {
    updateWhereMock.mockResolvedValue(undefined);
    deleteWhereMock.mockResolvedValue(undefined);

    expect(await deleteCategory("cat-1")).toEqual({ ok: true });
    expect(revalidatePathMock).toHaveBeenCalledWith("/", "layout");
    expect(revalidatePathMock).toHaveBeenCalledWith("/lancamentos");
    expect(revalidatePathMock).toHaveBeenCalledWith("/orcamento");
    revalidatePathMock.mockReset();

    expect(await deleteAccount("acc-1")).toEqual({ ok: true });
    expect(revalidatePathMock).toHaveBeenCalledWith("/", "layout");
    expect(revalidatePathMock).toHaveBeenCalledWith("/painel");
    expect(revalidatePathMock).toHaveBeenCalledWith("/metas");
    revalidatePathMock.mockReset();

    expect(await restoreAccount("acc-1")).toEqual({ ok: true });
    expect(revalidatePathMock).toHaveBeenCalledWith("/", "layout");
    expect(revalidatePathMock).toHaveBeenCalledWith("/lancamentos");
    revalidatePathMock.mockReset();

    expect(await deleteAccountPermanently("acc-1")).toEqual({ ok: true });
    expect(revalidatePathMock).toHaveBeenCalledWith("/", "layout");
    expect(revalidatePathMock).toHaveBeenCalledWith("/orcamento");
    expect(revalidatePathMock).toHaveBeenCalledWith("/insights");
  });

  it("captura falhas de banco e retorna { error } amigável em todas as actions", async () => {
    updateWhereMock.mockRejectedValue(new Error("db failure"));
    deleteWhereMock.mockRejectedValue(new Error("fk constraint"));

    expect(await deleteCategory("cat-1")).toEqual({
      error: "Não foi possível arquivar a categoria. Tente novamente.",
    });
    expect(await deleteAccount("acc-1")).toEqual({
      error: "Não foi possível arquivar a conta. Tente novamente.",
    });
    expect(await restoreAccount("acc-1")).toEqual({
      error: "Não foi possível reativar a conta. Tente novamente.",
    });
    expect(await deleteAccountPermanently("acc-1")).toEqual({
      error: "Não foi possível excluir a conta. Tente novamente.",
    });
  });
});
