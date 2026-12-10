import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  applyAllBudgetSuggestions,
  applyBudgetSuggestion,
  copyPreviousMonth,
  removeBudget,
  setBudget,
  suggestFromHistory,
} from "./budgets";

const selectLimitMock = vi.fn();

vi.mock("next/cache", () => ({
  revalidatePath: vi.fn(),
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
        where: () => ({
          limit: () => selectLimitMock(),
        }),
      }),
    }),
    insert: () => ({
      values: () => ({
        onConflictDoUpdate: vi.fn(),
        onConflictDoNothing: () => ({ returning: async () => [] }),
      }),
    }),
    delete: () => ({
      where: vi.fn(),
    }),
  },
}));

describe("budgets server actions validation", () => {
  beforeEach(() => {
    selectLimitMock.mockReset();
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
    expect(await applyAllBudgetSuggestions({ year: 2026, month: 11 }, [])).toEqual({ applied: 0 });
    expect(
      await applyAllBudgetSuggestions({ year: 2026, month: 11 }, [{ categoryId: "", limitCents: 1000 }]),
    ).toEqual({ applied: 0 });
  });
});
