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
  updateError: null as Error | null,
  deleteError: null as Error | null,
  transactionError: null as Error | null,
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
        where: () => {
          const result = () => Promise.resolve(mocks.selectQueue.shift() ?? []);
          return {
            limit: result,
            then: (resolve: (rows: unknown[]) => unknown, reject?: (err: unknown) => unknown) =>
              result().then(resolve, reject),
          };
        },
      };
      return chain;
    },
    update: () => ({
      set: (values: Record<string, unknown>) => {
        mocks.updateSetCalls.push(values);
        return {
          where: () => {
            const run = async () => {
              if (mocks.updateError) throw mocks.updateError;
              if (mocks.shouldThrowOnUpdate) {
                throw new Error("DB failure");
              }
              return mocks.updateReturning;
            };
            return {
              returning: run,
              then: (resolve: (rows: unknown[]) => unknown, reject?: (err: unknown) => unknown) =>
                run().then(resolve, reject),
            };
          },
        };
      },
    }),
    delete: () => ({
      where: async () => {
        if (mocks.deleteError) throw mocks.deleteError;
        return [];
      },
    }),
    transaction: async (callback: (tx: unknown) => Promise<unknown>) => {
      if (mocks.transactionError) throw mocks.transactionError;
      return callback({});
    },
  },
}));

import {
  deleteTransaction,
  setTransactionCategory,
  updateTransaction,
  updateTransfer,
} from "./transactions";

describe("setTransactionCategory", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.requireUserId.mockResolvedValue("user-1");
    mocks.learnCategoryRule.mockResolvedValue({ ok: true });
    mocks.revertLearnedCategoryRule.mockResolvedValue({ reverted: false });
    mocks.selectQueue = [];
    mocks.updateSetCalls = [];
    mocks.updateReturning = [{ id: "tx-1" }];
    mocks.shouldThrowOnUpdate = false;
    mocks.updateError = null;
    mocks.deleteError = null;
    mocks.transactionError = null;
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

  it("captura erro inesperado de banco sem vazar Failed query nem IDs internos para o cliente", async () => {
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    mocks.selectQueue = [
      [{ description: "Supermercado" }],
      [{ id: "cat-1", nature: "VARIABLE" }],
    ];
    mocks.updateError = new Error(
      'Failed query: update "transactions" set "category_id" = $1 where "transactions"."user_id" = $2 params: cat_secret_123,user_secret_999',
    );

    const result = await setTransactionCategory("tx-1", "cat-1");

    expect(result).toEqual({ error: "Erro ao atualizar categoria." });
    expect(result.error).not.toContain("Failed query");
    expect(result.error).not.toContain("user_secret_999");
    expect(result.error).not.toContain("cat_secret_123");
    expect(mocks.revalidatePath).not.toHaveBeenCalled();
    expect(errorSpy).toHaveBeenCalledWith(
      "[transactions/setTransactionCategory]",
      expect.objectContaining({ message: "[redacted_sql_or_secret]" }),
    );
    errorSpy.mockRestore();
  });

  it("retorna ok mesmo quando learnCategoryRule falha após o UPDATE da categoria", async () => {
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    mocks.selectQueue = [
      [{ description: "99Food *Juicy Burger Shop", kind: "INCOME", isCardPayment: false, accountType: "CREDIT_CARD" }],
      [{ id: "cat-estornos", nature: "VARIABLE" }],
    ];
    mocks.learnCategoryRule.mockRejectedValueOnce(
      new Error(
        'Failed query: select "description" from "transactions" where ("transactions"."user_id" = $1 and "transactions"."category_id" = $2) params: user-secret,cat-estornos,false,Sun Oct 04 2026',
      ),
    );

    const result = await setTransactionCategory("tx-99food", "cat-estornos");

    expect(result).toEqual({ ok: true });
    expect(mocks.updateSetCalls[0]).toMatchObject({
      categoryId: "cat-estornos",
      isTransfer: false,
      nature: "VARIABLE",
    });
    expect(mocks.revalidatePath).toHaveBeenCalledWith("/lancamentos");
    expect(mocks.revalidatePath).toHaveBeenCalledWith("/painel");
    expect(mocks.revalidatePath).not.toHaveBeenCalledWith("/configuracoes");
    expect(errorSpy).toHaveBeenCalledWith(
      "[transactions/setTransactionCategory:learn]",
      expect.objectContaining({ message: "[redacted_sql_or_secret]" }),
    );
    errorSpy.mockRestore();
  });

  it("retorna ok ao desfazer mesmo quando revertLearnedCategoryRule falha após o UPDATE", async () => {
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    mocks.selectQueue = [[{ description: "Aluguel" }]];
    mocks.revertLearnedCategoryRule.mockRejectedValueOnce(
      new Error('Failed query: delete from "category_rules" params: user-secret,rule-1'),
    );

    const result = await setTransactionCategory("tx-1", null, {
      expectedCategoryId: "cat-food",
      expectedIsTransfer: false,
      restoreNature: "FIXED",
      skipLearning: true,
    });

    expect(result).toEqual({ ok: true });
    expect(mocks.revalidatePath).toHaveBeenCalledWith("/lancamentos");
    expect(mocks.revalidatePath).not.toHaveBeenCalledWith("/configuracoes");
    expect(errorSpy).toHaveBeenCalledWith(
      "[transactions/setTransactionCategory:revert]",
      expect.objectContaining({ message: "[redacted_sql_or_secret]" }),
    );
    errorSpy.mockRestore();
  });

  it("updateTransaction retorna ok mesmo quando learnCategoryRule falha após o UPDATE", async () => {
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    mocks.selectQueue = [
      [{ id: "acc-1", type: "CHECKING", financeMode: "manual", closingDay: null, dueDay: null }],
      [{ id: "cat-estornos" }],
      [{
        accountId: "acc-1",
        accountType: "CHECKING",
        date: new Date("2026-12-28T12:00:00Z"),
        description: "99Food *Juicy Burger Shop",
        kind: "INCOME",
        isCardPayment: false,
        installmentGroupId: null,
        importBatchId: null,
        transferGroupId: null,
        origin: "MANUAL",
      }],
    ];
    mocks.learnCategoryRule.mockRejectedValueOnce(
      new Error('Failed query: select "description" from "transactions" params: user-secret,cat-estornos'),
    );

    const formData = new FormData();
    formData.set("date", "2026-12-28");
    formData.set("description", "99Food *Juicy Burger Shop");
    formData.set("amount", "2,50");
    formData.set("kind", "INCOME");
    formData.set("nature", "VARIABLE");
    formData.set("accountId", "acc-1");
    formData.set("categoryId", "cat-estornos");

    const result = await updateTransaction("tx-1", formData);

    expect(result).toEqual({ ok: true });
    expect(mocks.revalidatePath).toHaveBeenCalledWith("/lancamentos");
    expect(errorSpy).toHaveBeenCalledWith(
      "[transactions/updateTransaction:learn]",
      expect.objectContaining({ message: "[redacted_sql_or_secret]" }),
    );
    errorSpy.mockRestore();
  });

  it("updateTransfer e deleteTransaction não vazam Failed query nem IDs em erro inesperado de banco", async () => {
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});

    mocks.selectQueue = [
      [
        { id: "leg-out", kind: "EXPENSE", accountId: "acc-1" },
        { id: "leg-in", kind: "INCOME", accountId: "acc-2" },
      ],
    ];
    mocks.transactionError = new Error(
      'Failed query: update "transactions" set "amount_cents" = $1 params: 5000,user_secret_999,grp_secret_777',
    );

    const transferResult = await updateTransfer("user-1", "grp-1", { amountCents: 5000 });
    expect(transferResult).toEqual({ error: "Erro ao atualizar transferência." });
    expect(transferResult.error).not.toContain("Failed query");
    expect(transferResult.error).not.toContain("user_secret_999");
    expect(transferResult.error).not.toContain("grp_secret_777");
    expect(errorSpy).toHaveBeenCalledWith(
      "[transactions/updateTransfer]",
      expect.objectContaining({ message: "[redacted_sql_or_secret]" }),
    );

    mocks.selectQueue = [[{ id: "tx-del", transferGroupId: null, origin: "MANUAL" }]];
    mocks.deleteError = new Error(
      'Failed query: delete from "transactions" where "id" = $1 params: tx_secret_555,user_secret_999',
    );

    const deleteResult = await deleteTransaction("tx-del");
    expect(deleteResult).toEqual({ error: "Não foi possível concluir. Tente novamente." });
    expect(deleteResult.error).not.toContain("Failed query");
    expect(deleteResult.error).not.toContain("tx_secret_555");
    expect(deleteResult.error).not.toContain("user_secret_999");
    expect(errorSpy).toHaveBeenCalledWith(
      "[transactions/deleteTransaction]",
      expect.objectContaining({ message: "[redacted_sql_or_secret]" }),
    );

    errorSpy.mockRestore();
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
