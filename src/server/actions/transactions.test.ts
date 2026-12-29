import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  requireUserId: vi.fn(),
  revalidatePath: vi.fn(),
  learnCategoryRule: vi.fn(),
  revertLearnedCategoryRule: vi.fn(),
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

vi.mock("@/server/usage-profile", () => ({
  getProfileRestriction: vi.fn().mockResolvedValue(null),
}));

vi.mock("@/server/categorization/learning", () => ({
  learnCategoryRule: (...args: unknown[]) => mocks.learnCategoryRule(...args),
  revertLearnedCategoryRule: (...args: unknown[]) => mocks.revertLearnedCategoryRule(...args),
  loadUserRulesMap: vi.fn(),
}));

vi.mock("@/db", () => ({
  db: {
    select: () => {
      const chain = {
        from: () => chain,
        innerJoin: () => chain,
        where: () => ({
          limit: async () => mocks.selectQueue.shift() ?? [],
        }),
      };
      return chain;
    },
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

import { setTransactionCategory, updateTransaction } from "./transactions";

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
      [{ description: "Pagamento de fatura Latam Pass", kind: "EXPENSE", isCardPayment: true, accountType: "CHECKING" }],
      [{ id: "cat-fatura", nature: "VARIABLE" }],
    ];

    const result = await setTransactionCategory("tx-bill", "cat-fatura");
    expect(result).toEqual({ ok: true });
    expect(mocks.updateSetCalls[0]).toMatchObject({ categoryId: "cat-fatura" });
    expect(mocks.learnCategoryRule).not.toHaveBeenCalled();
  });

  it("Achado #7: aprende regra para receita real em CHECKING (PAGAMENTO RECEBIDO) mas pula crédito de fatura no cartão", async () => {
    mocks.selectQueue = [
      [{ description: "PAGAMENTO RECEBIDO EMPRESA XYZ", kind: "INCOME", isCardPayment: false, accountType: "CHECKING" }],
      [{ id: "cat-salary", nature: "FIXED" }],
    ];

    const checkingResult = await setTransactionCategory("tx-salary", "cat-salary");
    expect(checkingResult).toEqual({ ok: true });
    expect(mocks.learnCategoryRule).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ description: "PAGAMENTO RECEBIDO EMPRESA XYZ", categoryId: "cat-salary" }),
    );

    mocks.learnCategoryRule.mockClear();
    mocks.selectQueue = [
      [{ description: "PAGAMENTO COM SALDO", kind: "INCOME", isCardPayment: false, accountType: "CREDIT_CARD" }],
      [{ id: "cat-salary", nature: "FIXED" }],
    ];

    const cardResult = await setTransactionCategory("tx-card-pay", "cat-salary");
    expect(cardResult).toEqual({ ok: true });
    expect(mocks.learnCategoryRule).not.toHaveBeenCalled();
  });

  it("Achado #7: updateTransaction não aprende regra global para Pluggy isCardPayment=true", async () => {
    mocks.selectQueue = [
      [{ id: "acc-1", type: "CHECKING", financeMode: "manual", closingDay: null, dueDay: null }],
      [{ id: "cat-fatura" }],
      [{
        accountId: "acc-1",
        accountType: "CHECKING",
        date: new Date("2026-12-28T12:00:00Z"),
        description: "Pagamento de fatura Latam Pass",
        kind: "EXPENSE",
        isCardPayment: true,
        installmentGroupId: null,
        importBatchId: null,
        transferGroupId: null,
        origin: "PLUGGY",
      }],
    ];

    const formData = new FormData();
    formData.set("date", "2026-12-28");
    formData.set("description", "Pagamento de fatura Latam Pass");
    formData.set("amount", "4000,00");
    formData.set("kind", "EXPENSE");
    formData.set("nature", "VARIABLE");
    formData.set("accountId", "acc-1");
    formData.set("categoryId", "cat-fatura");

    const result = await updateTransaction("tx-pluggy-bill", formData);
    expect(result).toEqual({ ok: true });
    expect(mocks.learnCategoryRule).not.toHaveBeenCalled();
  });

  it("recusa desfazer quando expectedCategoryId ou expectedIsTransfer diverge no servidor", async () => {
    mocks.selectQueue = [
      [{ description: "Supermercado" }],
      [{ id: "cat-old", nature: "FIXED" }],
    ];
    mocks.updateReturning = [];

    const result = await setTransactionCategory("tx-1", "cat-old", {
      expectedCategoryId: "cat-new",
      expectedIsTransfer: false,
      restoreNature: "FIXED",
      skipLearning: true,
    });

    expect(result).toEqual({ error: "Este lançamento foi alterado depois. Não foi possível desfazer." });
    expect(mocks.learnCategoryRule).not.toHaveBeenCalled();
    expect(mocks.revertLearnedCategoryRule).not.toHaveBeenCalled();
    expect(mocks.revalidatePath).not.toHaveBeenCalled();
  });

  it("ao desfazer para null restaura nature e reverte regra aprendida sem chamar learnCategoryRule", async () => {
    mocks.selectQueue = [[{ description: "Aluguel" }]];
    mocks.revertLearnedCategoryRule.mockResolvedValue({ reverted: true });

    const result = await setTransactionCategory("tx-1", null, {
      expectedCategoryId: "cat-food",
      expectedIsTransfer: false,
      restoreNature: "FIXED",
      skipLearning: true,
    });

    expect(result).toEqual({ ok: true });
    expect(mocks.updateSetCalls[0]).toMatchObject({
      categoryId: null,
      nature: "FIXED",
    });
    expect(mocks.learnCategoryRule).not.toHaveBeenCalled();
    expect(mocks.revertLearnedCategoryRule).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({
        userId: "user-1",
        description: "Aluguel",
        expectedCategoryId: "cat-food",
      }),
    );
    expect(mocks.revalidatePath).toHaveBeenCalledWith("/configuracoes");
    expect(mocks.revalidatePath).toHaveBeenCalledWith("/lancamentos");
  });

  it("rejeita opcoes invalidas em setTransactionCategory", async () => {
    const result = await setTransactionCategory("tx-1", null, {
      restoreNature: "INVALID" as "FIXED",
    });

    expect(result).toEqual({ error: "Dados inválidos." });
    expect(mocks.updateSetCalls).toHaveLength(0);
  });
});
