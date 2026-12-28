import { beforeEach, describe, expect, it, vi } from "vitest";
import { clearTransactionSplit, setTransactionSplit } from "./splits";

const selectLimitMock = vi.fn();
const transactionMock = vi.fn();
const deleteWhereMock = vi.fn();
const revalidatePathMock = vi.fn();

vi.mock("next/cache", () => ({
  revalidatePath: (...args: unknown[]) => revalidatePathMock(...args),
}));

vi.mock("@/lib/auth", () => ({
  requireUserId: async () => "user-splits-test",
}));

vi.mock("@/lib/i18n/server", () => ({
  getLocale: async () => "pt-BR",
}));

vi.mock("@/db", () => ({
  db: {
    select: () => ({
      from: () => ({
        where: () => ({
          limit: () => selectLimitMock(),
        }),
      }),
    }),
    transaction: (fn: (trx: unknown) => Promise<void>) => transactionMock(fn),
    delete: () => ({
      where: (...args: unknown[]) => deleteWhereMock(...args),
    }),
  },
}));

describe("splits server actions error handling", () => {
  beforeEach(() => {
    selectLimitMock.mockReset();
    transactionMock.mockReset();
    deleteWhereMock.mockReset();
    revalidatePathMock.mockReset();
  });

  const validInput = {
    mode: "EQUAL" as const,
    myIncluded: true,
    others: [{ name: "Mariana" }],
  };

  it("rejeita transactionId vazio sem consultar o banco", async () => {
    expect(await setTransactionSplit("   ", validInput)).toEqual({ error: "Lançamento inválido." });
    expect(await clearTransactionSplit("")).toEqual({ error: "Lançamento inválido." });
    expect(selectLimitMock).not.toHaveBeenCalled();
  });

  it("retorna { error } sem relançar quando db.select falha em setTransactionSplit", async () => {
    selectLimitMock.mockRejectedValueOnce(new Error("connection lost"));
    await expect(setTransactionSplit("tx-1", validInput)).resolves.toEqual({
      error: "Não foi possível salvar a divisão. Tente novamente.",
    });
  });

  it("retorna fallback de migration pendente quando transaction falha com 42P01", async () => {
    selectLimitMock.mockResolvedValueOnce([
      { id: "tx-1", userId: "user-splits-test", amountCents: 1000, kind: "EXPENSE", isTransfer: false },
    ]);
    transactionMock.mockRejectedValueOnce({ code: "42P01" });

    await expect(setTransactionSplit("tx-1", validInput)).resolves.toEqual({
      error: "Divisao indisponivel: migration pendente",
    });
  });

  it("retorna { error } sem relançar quando db.transaction falha com erro genérico", async () => {
    selectLimitMock.mockResolvedValueOnce([
      { id: "tx-1", userId: "user-splits-test", amountCents: 1000, kind: "EXPENSE", isTransfer: false },
    ]);
    transactionMock.mockRejectedValueOnce(new Error("deadlock"));

    await expect(setTransactionSplit("tx-1", validInput)).resolves.toEqual({
      error: "Não foi possível salvar a divisão. Tente novamente.",
    });
  });

  it("retorna { ok: true } quando setTransactionSplit conclui com sucesso", async () => {
    selectLimitMock.mockResolvedValueOnce([
      { id: "tx-1", userId: "user-splits-test", amountCents: 1000, kind: "EXPENSE", isTransfer: false },
    ]);
    transactionMock.mockResolvedValueOnce(undefined);

    await expect(setTransactionSplit("tx-1", validInput)).resolves.toEqual({ ok: true });
    expect(revalidatePathMock).toHaveBeenCalledWith("/lancamentos");
    expect(revalidatePathMock).toHaveBeenCalledWith("/painel");
    expect(revalidatePathMock).toHaveBeenCalledWith("/orcamento");
    expect(revalidatePathMock).toHaveBeenCalledWith("/insights");
    expect(revalidatePathMock).toHaveBeenCalledWith("/metas");
    expect(revalidatePathMock).toHaveBeenCalledWith("/projecoes");
    expect(revalidatePathMock).toHaveBeenCalledWith("/dividas");
  });

  it("retorna { error } sem relançar quando db.select falha em clearTransactionSplit", async () => {
    selectLimitMock.mockRejectedValueOnce(new Error("timeout"));
    await expect(clearTransactionSplit("tx-1")).resolves.toEqual({
      error: "Não foi possível remover a divisão. Tente novamente.",
    });
  });

  it("retorna fallback de migration pendente quando clearTransactionSplit falha com 42P01", async () => {
    selectLimitMock.mockResolvedValueOnce([{ id: "tx-1" }]);
    deleteWhereMock.mockRejectedValueOnce({ cause: { code: "42P01" } });

    await expect(clearTransactionSplit("tx-1")).resolves.toEqual({
      error: "Divisao indisponivel: migration pendente",
    });
  });

  it("retorna { error } sem relançar quando db.delete falha com erro genérico", async () => {
    selectLimitMock.mockResolvedValueOnce([{ id: "tx-1" }]);
    deleteWhereMock.mockRejectedValueOnce(new Error("db error"));

    await expect(clearTransactionSplit("tx-1")).resolves.toEqual({
      error: "Não foi possível remover a divisão. Tente novamente.",
    });
  });

  it("retorna { ok: true } quando clearTransactionSplit conclui com sucesso", async () => {
    selectLimitMock.mockResolvedValueOnce([{ id: "tx-1" }]);
    deleteWhereMock.mockResolvedValueOnce(undefined);

    await expect(clearTransactionSplit("tx-1")).resolves.toEqual({ ok: true });
    expect(revalidatePathMock).toHaveBeenCalledWith("/orcamento");
    expect(revalidatePathMock).toHaveBeenCalledWith("/insights");
    expect(revalidatePathMock).toHaveBeenCalledWith("/metas");
    expect(revalidatePathMock).toHaveBeenCalledWith("/projecoes");
    expect(revalidatePathMock).toHaveBeenCalledWith("/dividas");
  });
});
