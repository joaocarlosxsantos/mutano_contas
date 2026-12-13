import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  select: vi.fn(),
  insert: vi.fn(),
}));

vi.mock("@/db", () => ({
  db: {
    select: mocks.select,
    insert: mocks.insert,
  },
}));

import { accounts, categories, categoryRules } from "@/db/schema";
import {
  ingestExternalTransaction,
  IngestValidationError,
  parseIngestAmountToCents,
} from "./ingest";

describe("parseIngestAmountToCents", () => {
  it("converte strings monetárias e números sem erro de ponto flutuante", () => {
    expect(parseIngestAmountToCents("45,90")).toBe(4590);
    expect(parseIngestAmountToCents("R$ 45,90")).toBe(4590);
    expect(parseIngestAmountToCents("45.90")).toBe(4590);
    expect(parseIngestAmountToCents("1.234,56")).toBe(123456);
    expect(parseIngestAmountToCents("19.99")).toBe(1999);
    expect(parseIngestAmountToCents(45.9)).toBe(4590);
    expect(parseIngestAmountToCents(19.99)).toBe(1999);
  });

  it("rejeita valores inválidos, negativos ou zero", () => {
    expect(parseIngestAmountToCents(0)).toBeNull();
    expect(parseIngestAmountToCents(-10)).toBeNull();
    expect(parseIngestAmountToCents(Number.NaN)).toBeNull();
    expect(parseIngestAmountToCents("0,00")).toBeNull();
    expect(parseIngestAmountToCents("-45,90")).toBeNull();
    expect(parseIngestAmountToCents("abc")).toBeNull();
  });
});

describe("ingestExternalTransaction", () => {
  const userAccounts = [
    {
      id: "acc_itau",
      name: "Itaú Black",
      type: "CREDIT_CARD",
      institution: "Itaú",
      closingDay: 10,
      dueDay: 17,
    },
    {
      id: "acc_nubank",
      name: "Nubank",
      type: "CREDIT_CARD",
      institution: "Nubank",
      closingDay: 5,
      dueDay: 12,
    },
  ];

  const userCategories = [
    {
      id: "cat_transporte",
      name: "Transporte",
      kind: "EXPENSE",
      nature: "VARIABLE",
      keywords: ["uber", "99"],
    },
  ];

  let insertedValues: Record<string, unknown> | null = null;
  let insertResult: Array<{ id: string }> = [{ id: "tx_1" }];

  beforeEach(() => {
    vi.resetAllMocks();
    insertedValues = null;
    insertResult = [{ id: "tx_1" }];

    mocks.select.mockImplementation(() => {
      let table: unknown;
      const query = {
        from: (t: unknown) => {
          table = t;
          return query;
        },
        where: () => query,
        then: (resolve: (rows: unknown[]) => unknown) => {
          if (table === accounts) return Promise.resolve(userAccounts).then(resolve);
          if (table === categories) return Promise.resolve(userCategories).then(resolve);
          if (table === categoryRules) return Promise.resolve([]).then(resolve);
          return Promise.resolve([]).then(resolve);
        },
      };
      return query;
    });

    mocks.insert.mockImplementation(() => ({
      values: (vals: Record<string, unknown>) => {
        insertedValues = vals;
        return {
          onConflictDoNothing: () => ({
            returning: async () => insertResult,
          }),
        };
      },
    }));
  });

  it("grava transação no cartão cadastrado Itaú com centavos inteiros e categoria", async () => {
    const res = await ingestExternalTransaction("user_1", {
      amount: "R$ 45,90",
      merchant: "Uber *Trip",
      cardName: "Itau",
      date: "2026-12-08",
    });

    expect(res).toEqual({
      ok: true,
      ignored: false,
      duplicate: false,
      transactionId: "tx_1",
      accountId: "acc_itau",
      accountName: "Itaú Black",
      amountCents: 4590,
      categoryId: "cat_transporte",
      isTransfer: false,
    });
    expect(insertedValues).toMatchObject({
      userId: "user_1",
      accountId: "acc_itau",
      amountCents: 4590,
      origin: "MANUAL",
      externalStatus: null,
      invoiceRef: "2026-12",
    });
    expect(String(insertedValues?.externalId)).toMatch(/^ingest:[a-f0-9]{24}$/);
  });

  it("ignora cartão não cadastrado como Vale Alimentação sem gravar nada", async () => {
    const res = await ingestExternalTransaction("user_1", {
      amount: "32,50",
      merchant: "Padaria Central",
      cardName: "Vale Alimentação",
      date: "2026-12-08",
    });

    expect(res).toEqual({
      ok: true,
      ignored: true,
      reason: "unmatched_card",
    });
    expect(mocks.insert).not.toHaveBeenCalled();
  });

  it("retorna ignored account_not_found quando accountId não pertence ao usuário", async () => {
    const res = await ingestExternalTransaction("user_1", {
      amountCents: 1500,
      description: "Café",
      accountId: "acc_outro",
    });

    expect(res).toEqual({
      ok: true,
      ignored: true,
      reason: "account_not_found",
    });
    expect(mocks.insert).not.toHaveBeenCalled();
  });

  it("retorna ignored ambiguous_card quando há mais de 1 cartão e cardName não é enviado", async () => {
    const res = await ingestExternalTransaction("user_1", {
      amountCents: 1500,
      merchant: "Café",
    });

    expect(res).toEqual({
      ok: true,
      ignored: true,
      reason: "ambiguous_card",
    });
    expect(mocks.insert).not.toHaveBeenCalled();
  });

  it("sinaliza duplicate=true quando reenvio colide no externalId idempotente", async () => {
    insertResult = [];
    const res = await ingestExternalTransaction("user_1", {
      amount: "45,90",
      merchant: "Uber",
      cardName: "Itaú",
      date: "2026-12-08",
    });

    expect(res).toEqual({
      ok: true,
      ignored: false,
      duplicate: true,
      accountId: "acc_itau",
      accountName: "Itaú Black",
      amountCents: 4590,
      categoryId: "cat_transporte",
      isTransfer: false,
    });
  });

  it("rejeita campos extras (.strict) e data inválida de calendário", async () => {
    await expect(
      ingestExternalTransaction("user_1", {
        amount: "10,00",
        merchant: "Padaria",
        extraField: true,
      }),
    ).rejects.toBeInstanceOf(IngestValidationError);

    await expect(
      ingestExternalTransaction("user_1", {
        amount: "10,00",
        merchant: "Padaria",
        date: "2026-02-30",
      }),
    ).rejects.toBeInstanceOf(IngestValidationError);
  });
});
