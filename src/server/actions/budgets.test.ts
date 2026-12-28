import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  applyAllBudgetSuggestions,
  applyBudgetSuggestion,
  copyPreviousMonth,
  removeBudget,
  setBudget,
  suggestFromHistory,
  toggleBudgetRollover,
} from "./budgets";

const selectLimitMock = vi.fn();
const deleteWhereMock = vi.fn();
const insertOnConflictUpdateMock = vi.fn();
const selectWhereMock = vi.fn();
const updateSetMock = vi.fn();
const updateWhereMock = vi.fn();
const updateReturningMock = vi.fn();

const revalidatePathMock = vi.fn();

vi.mock("next/cache", () => ({
  revalidatePath: (...args: unknown[]) => revalidatePathMock(...args),
}));

vi.mock("@/lib/auth", () => ({
  requireUserId: async () => "user-budgets-test",
}));

vi.mock("@/lib/i18n/server", () => ({
  getLocale: async () => "pt-BR",
}));

vi.mock("@/db", () => ({
  db: {
    select: () => ({
      from: () => ({
        where: (...args: unknown[]) => {
          selectWhereMock(...args);
          return {
            limit: () => selectLimitMock(),
            then: (resolve: (rows: unknown[]) => unknown) => Promise.resolve([{ id: "c1" }, { id: "c2" }]).then(resolve),
          };
        },
      }),
    }),
    insert: () => ({
      values: () => ({
        onConflictDoUpdate: insertOnConflictUpdateMock,
        onConflictDoNothing: () => ({ returning: async () => [] }),
      }),
    }),
    delete: () => ({
      where: deleteWhereMock,
    }),
    update: () => ({
      set: (values: unknown) => {
        updateSetMock(values);
        return {
          where: (...args: unknown[]) => {
            updateWhereMock(...args);
            return {
              returning: () => updateReturningMock(),
            };
          },
        };
      },
    }),
  },
}));

describe("budgets server actions validation", () => {
  beforeEach(() => {
    selectLimitMock.mockReset();
    deleteWhereMock.mockReset();
    insertOnConflictUpdateMock.mockReset();
    selectWhereMock.mockReset();
    updateSetMock.mockReset();
    updateWhereMock.mockReset();
    updateReturningMock.mockReset();
    revalidatePathMock.mockReset();
  });

  it("rejeita entradas inválidas em setBudget", async () => {
    expect(await setBudget({ categoryId: "", year: 2026, month: 11, amount: "100" })).toEqual({
      error: "Período inválido.",
    });
    expect(await setBudget({ categoryId: "cat-1", year: 1999, month: 11, amount: "100" })).toEqual({
      error: "Período inválido.",
    });
    expect(await setBudget({ categoryId: "cat-1", year: 2026, month: 13, amount: "100" })).toEqual({
      error: "Período inválido.",
    });
    expect(selectLimitMock).not.toHaveBeenCalled();
  });

  it("rejeita entradas inválidas em removeBudget", async () => {
    expect(await removeBudget("   ", 2026, 11)).toEqual({ error: "Período inválido." });
    expect(await removeBudget("cat-1", 2101, 11)).toEqual({ error: "Período inválido." });
    expect(await removeBudget("cat-1", 2026, 0)).toEqual({ error: "Período inválido." });
  });

  it("rejeita período inválido em copyPreviousMonth", async () => {
    expect(await copyPreviousMonth({ year: 1990, month: 5 })).toEqual({
      copied: 0,
      error: "Período inválido.",
    });
    expect(await copyPreviousMonth({ year: 2026, month: 15 })).toEqual({
      copied: 0,
      error: "Período inválido.",
    });
  });

  it("rejeita período ou janela de meses inválida em suggestFromHistory", async () => {
    expect(await suggestFromHistory({ year: 2026, month: 11 }, 0)).toEqual({
      applied: 0,
      error: "Período inválido.",
    });
    expect(await suggestFromHistory({ year: 2026, month: 11 }, 25)).toEqual({
      applied: 0,
      error: "Período inválido.",
    });
    expect(await suggestFromHistory({ year: 2026, month: 11 }, 2.5)).toEqual({
      applied: 0,
      error: "Período inválido.",
    });
    expect(await suggestFromHistory({ year: 2026, month: 0 }, 3)).toEqual({
      applied: 0,
      error: "Período inválido.",
    });
  });

  it("rejeita entradas inválidas em applyBudgetSuggestion", async () => {
    expect(
      await applyBudgetSuggestion({ categoryId: "", year: 2026, month: 11, limitCents: 1000 }),
    ).toEqual({ error: "Período inválido." });
    expect(
      await applyBudgetSuggestion({ categoryId: "cat-1", year: 2026, month: 11, limitCents: 0 }),
    ).toEqual({ error: "Valor sugerido inválido." });
    expect(
      await applyBudgetSuggestion({ categoryId: "cat-1", year: 2026, month: 11, limitCents: 10.5 }),
    ).toEqual({ error: "Valor sugerido inválido." });
    expect(selectLimitMock).not.toHaveBeenCalled();
  });

  it("rejeita período ou lista inválida em applyAllBudgetSuggestions", async () => {
    expect(
      await applyAllBudgetSuggestions({ year: 2026, month: 13 }, [{ categoryId: "c1", limitCents: 1000 }]),
    ).toEqual({ applied: 0, error: "Período inválido." });
    expect(await applyAllBudgetSuggestions({ year: 2026, month: 11 }, [])).toEqual({
      applied: 0,
      error: "Dados inválidos.",
    });
    expect(
      await applyAllBudgetSuggestions({ year: 2026, month: 11 }, [{ categoryId: "", limitCents: 1000 }]),
    ).toEqual({ applied: 0, error: "Dados inválidos." });
  });

  it("propaga erro de removeBudget em setBudget quando valor é zero e DB falha", async () => {
    selectLimitMock.mockResolvedValueOnce([{ id: "cat-1", kind: "EXPENSE" }]);
    deleteWhereMock.mockRejectedValueOnce(new Error("db down"));

    const res = await setBudget({ categoryId: "cat-1", year: 2026, month: 11, amount: "0" });
    expect(res).toEqual({ error: "Não foi possível concluir. Tente novamente." });
  });

  it("applyAllBudgetSuggestions faz batch upsert em uma única escrita e trata erro de DB", async () => {
    const res = await applyAllBudgetSuggestions({ year: 2026, month: 11 }, [
      { categoryId: "c1", limitCents: 1000 },
      { categoryId: "c2", limitCents: 2000 },
    ]);
    expect(res).toEqual({ applied: 2 });
    expect(insertOnConflictUpdateMock).toHaveBeenCalledTimes(1);

    insertOnConflictUpdateMock.mockRejectedValueOnce(new Error("timeout"));
    const errRes = await applyAllBudgetSuggestions({ year: 2026, month: 11 }, [
      { categoryId: "c1", limitCents: 1000 },
    ]);
    expect(errRes).toEqual({ applied: 0, error: "Não foi possível concluir. Tente novamente." });
  });

  it("toggleBudgetRollover valida entrada, exige limite existente e atualiza com sucesso", async () => {
    expect(
      await toggleBudgetRollover({ categoryId: "", year: 2026, month: 11, rollover: true }),
    ).toEqual({ error: "Período inválido." });
    expect(
      await toggleBudgetRollover({ categoryId: "c1", year: 2026, month: 13, rollover: true }),
    ).toEqual({ error: "Período inválido." });
    expect(updateSetMock).not.toHaveBeenCalled();

    updateReturningMock.mockResolvedValueOnce([]);
    expect(
      await toggleBudgetRollover({ categoryId: "c1", year: 2026, month: 11, rollover: true }),
    ).toEqual({ error: "Defina um limite antes de ativar o rollover." });
    expect(updateWhereMock).toHaveBeenCalledTimes(1);

    updateReturningMock.mockResolvedValueOnce([{ id: "budget-1" }]);
    expect(
      await toggleBudgetRollover({ categoryId: "c1", year: 2026, month: 11, rollover: true }),
    ).toEqual({ ok: true });
    expect(updateSetMock).toHaveBeenLastCalledWith(
      expect.objectContaining({ rollover: true, updatedAt: expect.any(Date) }),
    );
    expect(revalidatePathMock).toHaveBeenCalledWith("/orcamento");
    expect(revalidatePathMock).toHaveBeenCalledWith("/painel");
    expect(revalidatePathMock).toHaveBeenCalledWith("/metas");
  });
});
