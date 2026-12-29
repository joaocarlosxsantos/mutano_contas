import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  requireUserId: vi.fn(),
  revalidatePath: vi.fn(),
  learnCategoryRule: vi.fn(),
  selectQueue: [] as unknown[][],
  updateSetCalls: [] as Record<string, unknown>[],
  updateReturning: [] as Array<{ id: string }>,
  shouldThrowOnUpdate: false,
}));

vi.mock("@/lib/auth", () => ({
  requireUserId: () => mocks.requireUserId(),
}));

vi.mock("next/cache", () => ({
  revalidatePath: (path: string) => mocks.revalidatePath(path),
}));

vi.mock("@/server/categorization/learning", () => ({
  learnCategoryRule: (...args: unknown[]) => mocks.learnCategoryRule(...args),
  loadUserRulesMap: vi.fn(),
}));

vi.mock("@/db", () => ({
  db: {
    select: () => ({
      from: () => ({
        where: () => ({
          limit: async () => mocks.selectQueue.shift() ?? [],
        }),
      }),
    }),
    update: () => ({
      set: (values: Record<string, unknown>) => {
        mocks.updateSetCalls.push(values);
        return {
          where: () => ({
            returning: async () => {
              if (mocks.shouldThrowOnUpdate) {
                throw new Error("DB failure");
              }
              return mocks.updateReturning;
            },
          }),
        };
      },
    }),
  },
}));

import { setTransactionCategory } from "./transactions";

describe("setTransactionCategory", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.requireUserId.mockResolvedValue("user-1");
    mocks.selectQueue = [];
    mocks.updateSetCalls = [];
    mocks.updateReturning = [{ id: "tx-1" }];
    mocks.shouldThrowOnUpdate = false;
  });

  it("define categoryId, limpa isTransfer para false, aprende regra e chama revalidatePath", async () => {
    mocks.selectQueue = [
      [{ description: "Supermercado" }],
      [{ id: "cat-1", nature: "VARIABLE" }],
    ];

    const result = await setTransactionCategory("tx-1", "cat-1");

    expect(result).toEqual({ ok: true });
    expect(mocks.updateSetCalls[0]).toMatchObject({
      categoryId: "cat-1",
      isTransfer: false,
      nature: "VARIABLE",
    });
    expect(mocks.learnCategoryRule).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({
        userId: "user-1",
        description: "Supermercado",
        categoryId: "cat-1",
        source: "USER",
      }),
    );
    expect(mocks.revalidatePath).toHaveBeenCalledWith("/lancamentos");
    expect(mocks.revalidatePath).toHaveBeenCalledWith("/painel");
  });

  it("ao limpar categoryId (null), nao altera isTransfer e chama revalidatePath", async () => {
    mocks.selectQueue = [[{ description: "Supermercado" }]];

    const result = await setTransactionCategory("tx-1", null);

    expect(result).toEqual({ ok: true });
    expect(mocks.updateSetCalls[0]).toMatchObject({ categoryId: null });
    expect(mocks.updateSetCalls[0]).not.toHaveProperty("isTransfer");
    expect(mocks.learnCategoryRule).not.toHaveBeenCalled();
    expect(mocks.revalidatePath).toHaveBeenCalledWith("/lancamentos");
    expect(mocks.revalidatePath).toHaveBeenCalledWith("/painel");
  });

  it("captura erro inesperado no try/catch e retorna ActionState com error", async () => {
    mocks.selectQueue = [
      [{ description: "Supermercado" }],
      [{ id: "cat-1", nature: "VARIABLE" }],
    ];
    mocks.shouldThrowOnUpdate = true;

    const result = await setTransactionCategory("tx-1", "cat-1");

    expect(result).toEqual({ error: "DB failure" });
    expect(mocks.revalidatePath).not.toHaveBeenCalled();
  });

  it("preserva escolha manual de categoria mas não aprende regra global para pagamento de fatura", async () => {
    mocks.selectQueue = [
      [{ description: "Pagamento de fatura Latam Pass", kind: "EXPENSE", isCardPayment: true }],
      [{ id: "cat-fatura", nature: "VARIABLE" }],
    ];

    const result = await setTransactionCategory("tx-bill", "cat-fatura");
    expect(result).toEqual({ ok: true });
    expect(mocks.updateSetCalls[0]).toMatchObject({ categoryId: "cat-fatura" });
    expect(mocks.learnCategoryRule).not.toHaveBeenCalled();
  });
});
