import { beforeEach, describe, expect, it, vi } from "vitest";
import { PgDialect } from "drizzle-orm/pg-core";
import type { SQL } from "drizzle-orm";
import { accounts, transactions } from "@/db/schema";
import {
  deleteAccount,
  deleteAccountPermanently,
  deleteCategory,
  restoreAccount,
  updateAccount,
} from "./settings";

const updateWhereMock = vi.fn();
const deleteWhereMock = vi.fn();
const selectMock = vi.fn();
const transactionMock = vi.fn();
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
    select: (...args: unknown[]) => selectMock(...args),
    transaction: (...args: unknown[]) => transactionMock(...args),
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
    selectMock.mockReset();
    transactionMock.mockReset();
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

describe("updateAccount em contas integradas e recálculo de invoiceRef", () => {
  function makeFormData(fields: Record<string, string>) {
    const fd = new FormData();
    for (const [k, v] of Object.entries(fields)) fd.set(k, v);
    return fd;
  }

  beforeEach(() => {
    selectMock.mockReset();
    transactionMock.mockReset();
    revalidatePathMock.mockReset();
  });

  it("bloqueia troca de type em conta integrada", async () => {
    selectMock.mockReturnValue({
      from: () => ({
        where: () => ({
          limit: async () => [
            { id: "acc-itau", type: "CREDIT_CARD", financeMode: "integracao", closingDay: 30, dueDay: 7 },
          ],
        }),
      }),
    });

    const result = await updateAccount(
      {},
      makeFormData({
        id: "acc-itau",
        name: "Cartão Itaú",
        type: "CHECKING",
        institution: "Itaú",
        color: "#294f59",
      }),
    );

    expect(result).toEqual({
      error: "Desvincule a conta em Configurações → Integração antes de alterar o tipo.",
    });
    expect(transactionMock).not.toHaveBeenCalled();
  });

  it("permite editar closingDay/dueDay em cartão integrado e recalcula invoiceRef de transações PENDING/manuais escopado por userId e accountId", async () => {
    selectMock.mockReturnValue({
      from: () => ({
        where: () => ({
          limit: async () => [
            { id: "acc-itau", type: "CREDIT_CARD", financeMode: "integracao", closingDay: 30, dueDay: 7 },
          ],
        }),
      }),
    });

    const txSelectPredicates: SQL[] = [];
    const txUpdates: Array<{ table: unknown; values: Record<string, unknown>; where: SQL }> = [];

    transactionMock.mockImplementation(async (callback: (tx: unknown) => Promise<void>) =>
      callback({
        update: (table: unknown) => ({
          set: (values: Record<string, unknown>) => ({
            where: async (whereSql: SQL) => {
              txUpdates.push({ table, values, where: whereSql });
            },
          }),
        }),
        select: () => ({
          from: () => ({
            where: async (whereSql: SQL) => {
              txSelectPredicates.push(whereSql);
              return [
                // Compra PENDING de 31/12/2026: com closing=30/due=7 estava em 2027-02; com closing=1/due=10 vai para 2027-01
                {
                  id: "tx-dec31-pending",
                  date: new Date("2026-12-31T12:00:00Z"),
                  description: "MERCADO 31/12",
                  amountCents: 5000,
                  invoiceRef: "2027-02",
                  installmentGroupId: null,
                  installmentNumber: null,
                  installmentTotal: null,
                },
                // Compra PENDING de 15/12/2026: continua em 2027-01 (não deve disparar update)
                {
                  id: "tx-dec15-same",
                  date: new Date("2026-12-15T12:00:00Z"),
                  description: "PADARIA",
                  amountCents: 2000,
                  invoiceRef: "2027-01",
                  installmentGroupId: null,
                  installmentNumber: null,
                  installmentTotal: null,
                },
                // Parcelamento manual 2x começando em 31/12/2026: 1/2 -> 2027-01, 2/2 -> 2027-02
                {
                  id: "tx-manual-inst-1",
                  date: new Date("2026-12-31T12:00:00Z"),
                  description: "Loja Manual 1/2",
                  amountCents: 10000,
                  invoiceRef: "2027-02",
                  installmentGroupId: "grp-1",
                  installmentNumber: 1,
                  installmentTotal: 2,
                },
                {
                  id: "tx-manual-inst-2",
                  date: new Date("2027-01-31T12:00:00Z"),
                  description: "Loja Manual 2/2",
                  amountCents: 10000,
                  invoiceRef: "2027-03",
                  installmentGroupId: "grp-1",
                  installmentNumber: 2,
                  installmentTotal: 2,
                },
              ];
            },
          }),
        }),
      }),
    );

    const result = await updateAccount(
      {},
      makeFormData({
        id: "acc-itau",
        name: "Cartão Itaú",
        type: "CREDIT_CARD",
        institution: "Itaú",
        color: "#112233",
        closingDay: "1",
        dueDay: "10",
      }),
    );

    expect(result).toEqual({ ok: true });

    const dialect = new PgDialect();
    // Account update escopado por userId e accountId
    const accUpdate = txUpdates.find((u) => u.table === accounts);
    expect(accUpdate?.values).toMatchObject({
      name: "Cartão Itaú",
      type: "CREDIT_CARD",
      closingDay: 1,
      dueDay: 10,
    });
    const accWhere = dialect.sqlToQuery(accUpdate!.where);
    expect(accWhere.params).toContain("acc-itau");
    expect(accWhere.params).toContain("user-settings-test");

    // Select de candidatos filtra userId, accountId, isCardPayment=false e (MANUAL ou PENDING)
    expect(txSelectPredicates).toHaveLength(1);
    const selectQuery = dialect.sqlToQuery(txSelectPredicates[0]!);
    expect(selectQuery.params).toContain("user-settings-test");
    expect(selectQuery.params).toContain("acc-itau");
    expect(selectQuery.params).toContain(false);
    expect(selectQuery.params).toContain("MANUAL");
    expect(selectQuery.params).toContain("PENDING");

    // Updates de transações agrupados por invoiceRef
    const transactionUpdates = txUpdates.filter((u) => u.table === transactions);
    expect(transactionUpdates).toHaveLength(2);

    const to202701 = transactionUpdates.find((u) => u.values.invoiceRef === "2027-01");
    const where202701 = dialect.sqlToQuery(to202701!.where);
    expect(where202701.params).toContain("user-settings-test");
    expect(where202701.params).toContain("acc-itau");
    expect(where202701.params).toContain("tx-dec31-pending");
    expect(where202701.params).toContain("tx-manual-inst-1");
    expect(where202701.params).not.toContain("tx-dec15-same");

    const to202702 = transactionUpdates.find((u) => u.values.invoiceRef === "2027-02");
    const where202702 = dialect.sqlToQuery(to202702!.where);
    expect(where202702.params).toContain("user-settings-test");
    expect(where202702.params).toContain("acc-itau");
    expect(where202702.params).toContain("tx-manual-inst-2");
  });

  it("não recalcula transações quando apenas nome/cor são alterados sem mudar closingDay/dueDay", async () => {
    selectMock.mockReturnValue({
      from: () => ({
        where: () => ({
          limit: async () => [
            { id: "acc-itau", type: "CREDIT_CARD", financeMode: "integracao", closingDay: 1, dueDay: 10 },
          ],
        }),
      }),
    });

    const txSelectMock = vi.fn();
    const txUpdates: Array<{ table: unknown }> = [];
    transactionMock.mockImplementation(async (callback: (tx: unknown) => Promise<void>) =>
      callback({
        update: (table: unknown) => ({
          set: () => ({
            where: async () => {
              txUpdates.push({ table });
            },
          }),
        }),
        select: txSelectMock,
      }),
    );

    const result = await updateAccount(
      {},
      makeFormData({
        id: "acc-itau",
        name: "Cartão Itaú Black",
        type: "CREDIT_CARD",
        closingDay: "1",
        dueDay: "10",
      }),
    );

    expect(result).toEqual({ ok: true });
    expect(txSelectMock).not.toHaveBeenCalled();
    expect(txUpdates).toHaveLength(1);
    expect(txUpdates[0]!.table).toBe(accounts);
  });
});
