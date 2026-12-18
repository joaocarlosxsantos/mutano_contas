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

import { accounts, categories, categoryRules, transactions } from "@/db/schema";
import {
  ingestExternalTransaction,
  IngestValidationError,
  parseIngestAmountToCents,
  selectIngestAccount,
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
  let pluggyRows: Array<{
    id: string;
    description: string;
    date: Date;
    categoryId: string | null;
    isTransfer: boolean;
  }> = [];

  beforeEach(() => {
    vi.resetAllMocks();
    insertedValues = null;
    insertResult = [{ id: "tx_1" }];
    pluggyRows = [];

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
          if (table === transactions) return Promise.resolve(pluggyRows).then(resolve);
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
      matchedBy: "exact",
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
      matchedBy: "exact",
      amountCents: 4590,
      categoryId: "cat_transporte",
      isTransfer: false,
    });
  });

  it("sinaliza duplicate=true sem inserir quando compra já foi conciliada/sincronizada pelo Pluggy", async () => {
    pluggyRows = [
      {
        id: "tx_pluggy_1",
        description: "UBER *TRIP SAO PAULO",
        date: new Date("2026-12-09T15:00:00.000Z"),
        categoryId: "cat_transporte",
        isTransfer: false,
      },
    ];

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
      transactionId: "tx_pluggy_1",
      accountId: "acc_itau",
      accountName: "Itaú Black",
      matchedBy: "exact",
      amountCents: 4590,
      categoryId: "cat_transporte",
      isTransfer: false,
    });
    expect(mocks.insert).not.toHaveBeenCalled();
  });

  it("não trata como duplicata Pluggy quando a descrição recente é incompatível", async () => {
    pluggyRows = [
      {
        id: "tx_pluggy_2",
        description: "PADARIA CENTRAL",
        date: new Date("2026-12-08T15:00:00.000Z"),
        categoryId: null,
        isTransfer: false,
      },
    ];

    const res = await ingestExternalTransaction("user_1", {
      amount: "45,90",
      merchant: "Uber",
      cardName: "Itaú",
      date: "2026-12-08",
    });

    expect(res).toMatchObject({
      ok: true,
      ignored: false,
      duplicate: false,
      transactionId: "tx_1",
    });
    expect(mocks.insert).toHaveBeenCalledTimes(1);
  });

  it("aceita last4 e cardLast4 (4 dígitos) e rejeita valores fora do padrão", async () => {
    const resLast4 = await ingestExternalTransaction("user_1", {
      amount: "20,00",
      merchant: "Uber",
      cardName: "Itau",
      last4: "1234",
      date: "2026-12-08",
    });
    expect(resLast4).toMatchObject({
      ok: true,
      ignored: false,
      accountId: "acc_itau",
      matchedBy: "exact",
    });

    const resCardLast4 = await ingestExternalTransaction("user_1", {
      amount: "20,00",
      merchant: "Uber",
      cardName: "Nubank",
      cardLast4: "5678",
      date: "2026-12-08",
    });
    expect(resCardLast4).toMatchObject({
      ok: true,
      ignored: false,
      accountId: "acc_nubank",
      matchedBy: "exact",
    });

    await expect(
      ingestExternalTransaction("user_1", {
        amount: "10,00",
        merchant: "Padaria",
        last4: "12a4",
      }),
    ).rejects.toBeInstanceOf(IngestValidationError);

    await expect(
      ingestExternalTransaction("user_1", {
        amount: "10,00",
        merchant: "Padaria",
        cardLast4: "123",
      }),
    ).rejects.toBeInstanceOf(IngestValidationError);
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

  it("ingere compra de produção Latam Pass Visa Gold no Cartão Itaú e bloqueia cardName === merchant", async () => {
    const prodAccounts = [
      {
        id: "acc_itau_checking",
        name: "Itaú",
        type: "CHECKING",
        institution: "Itaú",
        closingDay: null,
        dueDay: null,
      },
      {
        id: "acc_itau_card",
        name: "Cartão Itaú",
        type: "CREDIT_CARD",
        institution: "Itaú",
        closingDay: 10,
        dueDay: 17,
      },
    ];

    mocks.select.mockImplementation(() => {
      let table: unknown;
      const query = {
        from: (t: unknown) => {
          table = t;
          return query;
        },
        where: () => query,
        then: (resolve: (rows: unknown[]) => unknown) => {
          if (table === accounts) return Promise.resolve(prodAccounts).then(resolve);
          if (table === categories) return Promise.resolve(userCategories).then(resolve);
          if (table === categoryRules) return Promise.resolve([]).then(resolve);
          if (table === transactions) return Promise.resolve([]).then(resolve);
          return Promise.resolve([]).then(resolve);
        },
      };
      return query;
    });

    const prodRes = await ingestExternalTransaction("user_1", {
      amount: "171,20",
      merchant: "ZIG* Layback Bar Do L",
      cardName: "Latam Pass Visa Gold",
      date: "2026-12-17",
    });

    expect(prodRes).toEqual({
      ok: true,
      ignored: false,
      duplicate: false,
      transactionId: "tx_1",
      accountId: "acc_itau_card",
      accountName: "Cartão Itaú",
      matchedBy: "tokens",
      amountCents: 17120,
      categoryId: null,
      isTransfer: false,
    });

    const storeBugRes = await ingestExternalTransaction("user_1", {
      amount: "50,00",
      merchant: "Visa Store",
      cardName: "Visa Store",
      date: "2026-12-17",
    });

    expect(storeBugRes).toEqual({
      ok: true,
      ignored: true,
      reason: "unmatched_card",
    });
  });
});

describe("selectIngestAccount", () => {
  const candidates = [
    {
      id: "acc_itau",
      name: "Itaú Black",
      type: "CREDIT_CARD",
      institution: "Itaú",
      closingDay: 10,
      dueDay: 17,
    },
    {
      id: "acc_c6",
      name: "C6",
      type: "CREDIT_CARD",
      institution: "C6",
      closingDay: 5,
      dueDay: 12,
    },
  ];

  it("exige match exato ou palavra completa com >= 3 caracteres, rejeitando substrings curtas/ambíguas e vales", () => {
    expect(selectIngestAccount(candidates, { cardName: "It" })).toEqual({
      ignoredReason: "unmatched_card",
    });
    expect(selectIngestAccount(candidates, { cardName: "au" })).toEqual({
      ignoredReason: "unmatched_card",
    });
    expect(selectIngestAccount(candidates, { cardName: "C9 Vale" })).toEqual({
      ignoredReason: "unmatched_card",
    });
    expect(selectIngestAccount(candidates, { cardName: "Alelo" })).toEqual({
      ignoredReason: "unmatched_card",
    });
    expect(selectIngestAccount(candidates, { cardName: "Sodexo" })).toEqual({
      ignoredReason: "unmatched_card",
    });
    expect(selectIngestAccount(candidates, { cardName: "Ticket" })).toEqual({
      ignoredReason: "unmatched_card",
    });
    expect(selectIngestAccount(candidates, { cardName: "Vale Alimentação" })).toEqual({
      ignoredReason: "unmatched_card",
    });

    expect(selectIngestAccount(candidates, { cardName: "Itaucard" })).toEqual({
      account: candidates[0],
      matchedBy: "tokens",
    });
    expect(selectIngestAccount(candidates, { cardName: "Itaucard Click" })).toEqual({
      account: candidates[0],
      matchedBy: "tokens",
    });
    expect(selectIngestAccount(candidates, { cardName: "Itaucard Visa" })).toEqual({
      account: candidates[0],
      matchedBy: "tokens",
    });
    expect(selectIngestAccount(candidates, { cardName: "Uniclass" })).toEqual({
      account: candidates[0],
      matchedBy: "tokens",
    });
    expect(selectIngestAccount(candidates, { cardName: "Personnalité" })).toEqual({
      account: candidates[0],
      matchedBy: "tokens",
    });

    const bradescoAccount = {
      id: "acc_bradesco",
      name: "Bradesco Elo",
      type: "CREDIT_CARD",
      institution: "Bradesco",
      closingDay: 8,
      dueDay: 15,
    };
    expect(selectIngestAccount([...candidates, bradescoAccount], { cardName: "Bradescard" })).toEqual({
      account: bradescoAccount,
      matchedBy: "tokens",
    });

    expect(selectIngestAccount(candidates, { cardName: "C6" })).toEqual({
      account: candidates[1],
      matchedBy: "exact",
    });
    expect(selectIngestAccount(candidates, { cardName: "Cartão Itaú (1234)" })).toEqual({
      account: candidates[0],
      matchedBy: "tokens",
    });
  });

  it("aliases de cartão priorizam CREDIT_CARD sobre CHECKING e retornam ambiguous_card em empate real", () => {
    const itauCard = {
      id: "acc_itau_card",
      name: "Cartão Itaú",
      type: "CREDIT_CARD",
      institution: "Itaú",
      closingDay: 10,
      dueDay: 17,
    };
    const itauChecking = {
      id: "acc_itau_checking",
      name: "Conta Itaú",
      type: "CHECKING",
      institution: "Itaú",
      closingDay: null,
      dueDay: null,
    };
    const secondItauCard = {
      id: "acc_itau_plat",
      name: "Itaú Platinum",
      type: "CREDIT_CARD",
      institution: "Itaú",
      closingDay: 12,
      dueDay: 19,
    };

    expect(selectIngestAccount([itauChecking, itauCard], { cardName: "Itaucard Click" })).toEqual({
      account: itauCard,
      matchedBy: "tokens",
    });

    expect(selectIngestAccount([itauCard, secondItauCard], { cardName: "Itaucard" })).toEqual({
      ignoredReason: "ambiguous_card",
    });
  });

  it("não vaza aliases de cartão para contas CHECKING/SAVINGS quando não há CREDIT_CARD", () => {
    const nonCardAccounts = [
      {
        id: "acc_itau_checking",
        name: "Conta Itaú",
        type: "CHECKING",
        institution: "Itaú",
        closingDay: null,
        dueDay: null,
      },
      {
        id: "acc_itau_savings",
        name: "Poupança Itaú",
        type: "SAVINGS",
        institution: "Itaú",
        closingDay: null,
        dueDay: null,
      },
      {
        id: "acc_bradesco_checking",
        name: "Conta Bradesco",
        type: "CHECKING",
        institution: "Bradesco",
        closingDay: null,
        dueDay: null,
      },
    ];

    expect(selectIngestAccount(nonCardAccounts, { cardName: "Itaucard" })).toEqual({
      ignoredReason: "unmatched_card",
    });
    expect(selectIngestAccount(nonCardAccounts, { cardName: "Bradescard" })).toEqual({
      ignoredReason: "unmatched_card",
    });
    expect(selectIngestAccount(nonCardAccounts, { cardName: "Latam Pass Visa Gold" })).toEqual({
      ignoredReason: "unmatched_card",
    });
    expect(selectIngestAccount(nonCardAccounts, { cardName: "Azul Visa Infinite" })).toEqual({
      ignoredReason: "unmatched_card",
    });
    expect(selectIngestAccount(nonCardAccounts, { cardName: "Credicard" })).toEqual({
      ignoredReason: "unmatched_card",
    });
    expect(selectIngestAccount(nonCardAccounts, { cardName: "Aeternum" })).toEqual({
      ignoredReason: "unmatched_card",
    });
  });

  it("faz match preciso por last4/cardName e retorna matchedBy adequado", () => {
    const multiCards = [
      {
        id: "acc_itau_black",
        name: "Itaú Black 1234",
        type: "CREDIT_CARD",
        institution: "Itaú",
        closingDay: 10,
        dueDay: 17,
      },
      {
        id: "acc_itau_plat",
        name: "Itaú Platinum 5678",
        type: "CREDIT_CARD",
        institution: "Itaú",
        closingDay: 10,
        dueDay: 17,
      },
      {
        id: "acc_checking",
        name: "Conta Itaú 9999",
        type: "CHECKING",
        institution: "Itaú",
        closingDay: null,
        dueDay: null,
      },
    ];

    expect(selectIngestAccount(multiCards, { accountId: "acc_itau_plat" })).toEqual({
      account: multiCards[1],
      matchedBy: "accountId",
    });
    expect(selectIngestAccount(multiCards, { last4: "5678" })).toEqual({
      account: multiCards[1],
      matchedBy: "last4",
    });
    expect(selectIngestAccount(multiCards, { cardName: "Itaú •••• 1234" })).toEqual({
      account: multiCards[0],
      matchedBy: "last4",
    });
    expect(selectIngestAccount(multiCards, { cardName: "Itau Platinum" })).toEqual({
      account: multiCards[1],
      matchedBy: "tokens",
    });
    expect(selectIngestAccount([multiCards[0]!], {})).toEqual({
      account: multiCards[0],
      matchedBy: "single_card",
    });
  });

  it("pontua tokens pela quantidade casada + bônus CREDIT_CARD e retorna ambiguous_card em empate", () => {
    const cards = [
      {
        id: "acc_corrente",
        name: "Nubank Conta",
        type: "CHECKING",
        institution: "Nubank",
        closingDay: null,
        dueDay: null,
      },
      {
        id: "acc_nubank_uv",
        name: "Nubank Ultravioleta",
        type: "CREDIT_CARD",
        institution: "Nubank",
        closingDay: 5,
        dueDay: 12,
      },
      {
        id: "acc_nubank_gold",
        name: "Nubank Gold",
        type: "CREDIT_CARD",
        institution: "Nubank",
        closingDay: 5,
        dueDay: 12,
      },
    ];

    // Empate no mesmo score (exact na instituição Nubank + bônus CREDIT_CARD nos dois cartões)
    expect(selectIngestAccount(cards, { cardName: "Nubank" })).toEqual({
      ignoredReason: "ambiguous_card",
    });

    // Mais tokens casados desempata a favor do cartão correspondente
    expect(selectIngestAccount(cards, { cardName: "Cartão Nubank Ultravioleta" })).toEqual({
      account: cards[1],
      matchedBy: "tokens",
    });

    // Bônus CREDIT_CARD desempata quando há 1 cartão e 1 conta corrente com mesmo score base
    expect(selectIngestAccount([cards[0]!, cards[1]!], { cardName: "Nubank" })).toEqual({
      account: cards[1],
      matchedBy: "exact",
    });
  });

  it("aceita tokens curtos de bancos conhecidos (c6, xp) e prioriza CREDIT_CARD sobre CHECKING do mesmo banco", () => {
    const mixedAccounts = [
      {
        id: "acc_nubank_checking",
        name: "Nubank",
        type: "CHECKING",
        institution: "Nubank",
        closingDay: null,
        dueDay: null,
      },
      {
        id: "acc_nubank_uv",
        name: "Nubank Ultravioleta",
        type: "CREDIT_CARD",
        institution: null,
        closingDay: 5,
        dueDay: 12,
      },
      {
        id: "acc_c6_carbon",
        name: "C6 Carbon",
        type: "CREDIT_CARD",
        institution: null,
        closingDay: 10,
        dueDay: 17,
      },
      {
        id: "acc_xp",
        name: "XP Visa Infinite",
        type: "CREDIT_CARD",
        institution: null,
        closingDay: 15,
        dueDay: 22,
      },
      {
        id: "acc_inter_checking",
        name: "Banco Inter",
        type: "CHECKING",
        institution: "Inter",
        closingDay: null,
        dueDay: null,
      },
    ];

    // C6 e XP casam mesmo com apenas 2 caracteres
    expect(selectIngestAccount(mixedAccounts, { cardName: "C6" })).toEqual({
      account: mixedAccounts[2],
      matchedBy: "tokens",
    });
    expect(selectIngestAccount(mixedAccounts, { cardName: "C6 Bank" })).toEqual({
      account: mixedAccounts[2],
      matchedBy: "tokens",
    });
    expect(selectIngestAccount(mixedAccounts, { cardName: "XP" })).toEqual({
      account: mixedAccounts[3],
      matchedBy: "tokens",
    });

    // CREDIT_CARD 'Nubank Ultravioleta' vence CHECKING 'Nubank' mesmo quando CHECKING tem match exato
    expect(selectIngestAccount(mixedAccounts, { cardName: "Nubank" })).toEqual({
      account: mixedAccounts[1],
      matchedBy: "tokens",
    });

    // CHECKING continua funcionando como fallback quando nenhum cartão casa
    expect(selectIngestAccount(mixedAccounts, { cardName: "Inter" })).toEqual({
      account: mixedAccounts[4],
      matchedBy: "exact",
    });
  });

  it("reproduz e corrige o caso de produção Latam Pass Visa Gold (Itaú + CHECKING e multi-cartão)", async () => {
    const prodAccounts = [
      {
        id: "acc_itau_checking",
        name: "Itaú",
        type: "CHECKING",
        institution: "Itaú",
        closingDay: null,
        dueDay: null,
      },
      {
        id: "acc_itau_card",
        name: "Cartão Itaú",
        type: "CREDIT_CARD",
        institution: "Itaú",
        closingDay: 10,
        dueDay: 17,
      },
    ];

    expect(
      selectIngestAccount(prodAccounts, {
        cardName: "Latam Pass Visa Gold",
        merchant: "ZIG* Layback Bar Do L",
      }),
    ).toEqual({
      account: prodAccounts[1],
      matchedBy: "tokens",
    });

    const multiCardAccounts = [
      ...prodAccounts,
      {
        id: "acc_nubank_card",
        name: "Nubank",
        type: "CREDIT_CARD",
        institution: "Nubank",
        closingDay: 5,
        dueDay: 12,
      },
    ];

    expect(
      selectIngestAccount(multiCardAccounts, {
        cardName: "Latam Pass Visa Gold",
        merchant: "ZIG* Layback Bar Do L",
      }),
    ).toEqual({
      account: prodAccounts[1],
      matchedBy: "tokens",
    });
  });

  it("reconhece novos aliases co-branded exclusivamente para CREDIT_CARD", () => {
    const bankCards = [
      {
        id: "acc_itau",
        name: "Cartão Itaú",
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
      {
        id: "acc_bb",
        name: "Banco do Brasil",
        type: "CREDIT_CARD",
        institution: "Banco do Brasil",
        closingDay: 8,
        dueDay: 15,
      },
      {
        id: "acc_c6",
        name: "C6 Bank",
        type: "CREDIT_CARD",
        institution: "C6",
        closingDay: 10,
        dueDay: 17,
      },
      {
        id: "acc_btg",
        name: "BTG Pactual",
        type: "CREDIT_CARD",
        institution: "BTG",
        closingDay: 12,
        dueDay: 19,
      },
      {
        id: "acc_bradesco",
        name: "Bradesco",
        type: "CREDIT_CARD",
        institution: "Bradesco",
        closingDay: 7,
        dueDay: 14,
      },
    ];

    expect(selectIngestAccount(bankCards, { cardName: "Azul Visa Infinite" })).toEqual({
      account: bankCards[0],
      matchedBy: "tokens",
    });
    expect(selectIngestAccount(bankCards, { cardName: "Credicard" })).toEqual({
      account: bankCards[0],
      matchedBy: "tokens",
    });
    expect(selectIngestAccount(bankCards, { cardName: "Magalu" })).toEqual({
      account: bankCards[0],
      matchedBy: "tokens",
    });
    expect(selectIngestAccount(bankCards, { cardName: "Passaí" })).toEqual({
      account: bankCards[0],
      matchedBy: "tokens",
    });
    expect(selectIngestAccount(bankCards, { cardName: "Ultravioleta" })).toEqual({
      account: bankCards[1],
      matchedBy: "tokens",
    });
    expect(selectIngestAccount(bankCards, { cardName: "Ourocard Elo" })).toEqual({
      account: bankCards[2],
      matchedBy: "tokens",
    });
    expect(selectIngestAccount(bankCards, { cardName: "Carbon" })).toEqual({
      account: bankCards[3],
      matchedBy: "tokens",
    });
    expect(selectIngestAccount(bankCards, { cardName: "Ultrablue" })).toEqual({
      account: bankCards[4],
      matchedBy: "tokens",
    });
    expect(selectIngestAccount(bankCards, { cardName: "Aeternum" })).toEqual({
      account: bankCards[5],
      matchedBy: "tokens",
    });
  });

  it("aplica fallback estrito de rótulo genérico de bandeira e rejeita bancos/marcas, last4 e bandeiras conflitantes", () => {
    const singleItauAccounts = [
      {
        id: "acc_itau_checking",
        name: "Itaú",
        type: "CHECKING",
        institution: "Itaú",
        closingDay: null,
        dueDay: null,
      },
      {
        id: "acc_itau_card",
        name: "Cartão Itaú",
        type: "CREDIT_CARD",
        institution: "Itaú",
        closingDay: 10,
        dueDay: 17,
      },
    ];

    const singleItauMasterAccounts = [
      singleItauAccounts[0]!,
      {
        id: "acc_itau_master",
        name: "Itaú Mastercard",
        type: "CREDIT_CARD",
        institution: "Itaú",
        closingDay: 10,
        dueDay: 17,
      },
    ];

    // Rótulos genéricos de bandeira aceitos quando cartão não conflita
    expect(
      selectIngestAccount(singleItauAccounts, {
        cardName: "Visa Gold",
        merchant: "Padaria Central",
      }),
    ).toEqual({
      account: singleItauAccounts[1],
      matchedBy: "single_card",
    });
    expect(
      selectIngestAccount(singleItauAccounts, {
        cardName: "Mastercard Black",
        merchant: "Restaurante",
      }),
    ).toEqual({
      account: singleItauAccounts[1],
      matchedBy: "single_card",
    });
    expect(
      selectIngestAccount(singleItauAccounts, {
        cardName: "American Express Gold",
        merchant: "Restaurante",
      }),
    ).toEqual({
      account: singleItauAccounts[1],
      matchedBy: "single_card",
    });

    // Bandeira conflitante com o cartão cadastrado
    expect(
      selectIngestAccount(singleItauMasterAccounts, {
        cardName: "Visa Gold",
        merchant: "Padaria Central",
      }),
    ).toEqual({ ignoredReason: "unmatched_card" });

    // Bancos/marcas extras não listados ou conflitantes são rejeitados pela allowlist estrita
    for (const extraBrandCard of [
      "BMG Visa",
      "Smiles Visa Infinite",
      "American Airlines Visa",
      "Nubank Visa",
      "Bradesco Elo",
      "Mercado Pago Visa",
      "Banco do Brasil Visa",
    ]) {
      expect(
        selectIngestAccount(singleItauAccounts, { cardName: extraBrandCard, merchant: "Loja" }),
      ).toEqual({ ignoredReason: "unmatched_card" });
    }

    // Rejeita benefícios/vales mesmo com bandeira
    for (const benefitCard of [
      "Flash Mastercard",
      "Caju Visa",
      "Swile Mastercard",
      "VR Refeição",
      "Alelo Visa",
      "Pluxee",
      "Green Card",
    ]) {
      expect(
        selectIngestAccount(singleItauAccounts, { cardName: benefitCard, merchant: "Padaria" }),
      ).toEqual({ ignoredReason: "unmatched_card" });
    }

    // Rejeita last4 informado no fallback quando o cartão cadastrado não possui dígitos no nome
    expect(
      selectIngestAccount(singleItauAccounts, { cardName: "Visa Gold 1234", merchant: "Loja" }),
    ).toEqual({ ignoredReason: "unmatched_card" });
    expect(
      selectIngestAccount(singleItauAccounts, {
        cardName: "Visa Gold",
        last4: "1234",
        merchant: "Loja",
      }),
    ).toEqual({ ignoredReason: "unmatched_card" });

    // Alias co-branded com last4 continua casando na passada 1 via alias (latam -> itau)
    expect(
      selectIngestAccount(singleItauAccounts, {
        cardName: "Latam Pass Visa Gold 1234",
        merchant: "ZIG* Layback Bar Do L",
      }),
    ).toEqual({
      account: singleItauAccounts[1],
      matchedBy: "tokens",
    });

    // Rejeita nomes de loja sem bandeira real ou com tokens extras
    for (const storeName of ["ZIG* Layback Bar Do L", "Gold Fitness", "Black Burger"]) {
      expect(
        selectIngestAccount(singleItauAccounts, { cardName: storeName, merchant: "Outro" }),
      ).toEqual({ ignoredReason: "unmatched_card" });
    }

    // Rejeita cardName === merchant e rótulos de loja com bandeira ("Visa Store")
    expect(
      selectIngestAccount(singleItauAccounts, { cardName: "Visa Store", merchant: "Visa Store" }),
    ).toEqual({ ignoredReason: "unmatched_card" });
  });
});

describe("ingestExternalTransaction idempotência por timestamp e occurrence", () => {
  const userAccounts = [
    {
      id: "acc_itau",
      name: "Itaú Black",
      type: "CREDIT_CARD",
      institution: "Itaú",
      closingDay: 10,
      dueDay: 17,
    },
  ];

  let capturedExternalIds: string[] = [];

  beforeEach(() => {
    vi.resetAllMocks();
    capturedExternalIds = [];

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
          return Promise.resolve([]).then(resolve);
        },
      };
      return query;
    });

    mocks.insert.mockImplementation(() => ({
      values: (vals: Record<string, unknown>) => {
        capturedExternalIds.push(String(vals.externalId));
        return {
          onConflictDoNothing: () => ({
            returning: async () => [{ id: `tx_${capturedExternalIds.length}` }],
          }),
        };
      },
    }));
  });

  it("gera externalId distintos para duas compras no mesmo dia com timestamp > 60s", async () => {
    const first = await ingestExternalTransaction("user_1", {
      amount: "15,00",
      merchant: "Padaria Central",
      cardName: "Itaú",
      date: "2026-12-08",
      timestamp: "2026-12-08T10:00:00.000Z",
    });
    const second = await ingestExternalTransaction("user_1", {
      amount: "15,00",
      merchant: "Padaria Central",
      cardName: "Itaú",
      date: "2026-12-08",
      timestamp: "2026-12-08T10:02:00.000Z",
    });

    expect(first).toMatchObject({ ok: true, duplicate: false });
    expect(second).toMatchObject({ ok: true, duplicate: false });
    expect(capturedExternalIds).toHaveLength(2);
    expect(capturedExternalIds[0]).not.toBe(capturedExternalIds[1]);
  });

  it("gera o mesmo externalId para envios dentro da mesma janela de 60s", async () => {
    await ingestExternalTransaction("user_1", {
      amount: "15,00",
      merchant: "Padaria Central",
      cardName: "Itaú",
      date: "2026-12-08",
      timestamp: "2026-12-08T10:00:10.000Z",
    });
    await ingestExternalTransaction("user_1", {
      amount: "15,00",
      merchant: "Padaria Central",
      cardName: "Itaú",
      date: "2026-12-08",
      timestamp: 1796724050, // 2026-12-08T10:00:50Z em segundos
    });

    expect(capturedExternalIds).toHaveLength(2);
    expect(capturedExternalIds[0]).toBe(capturedExternalIds[1]);
  });

  it("usa occurrence para idempotência e gera chaves distintas para occurrences diferentes", async () => {
    await ingestExternalTransaction("user_1", {
      amount: "15,00",
      merchant: "Padaria Central",
      cardName: "Itaú",
      date: "2026-12-08",
      occurrence: "compra-1",
    });
    await ingestExternalTransaction("user_1", {
      amount: "15,00",
      merchant: "Padaria Central",
      cardName: "Itaú",
      date: "2026-12-08",
      occurrence: "compra-1",
    });
    await ingestExternalTransaction("user_1", {
      amount: "15,00",
      merchant: "Padaria Central",
      cardName: "Itaú",
      date: "2026-12-08",
      occurrence: "compra-2",
    });

    expect(capturedExternalIds).toHaveLength(3);
    expect(capturedExternalIds[0]).toBe(capturedExternalIds[1]);
    expect(capturedExternalIds[0]).not.toBe(capturedExternalIds[2]);
  });

  it("preserva a chave original quando occurrence e timestamp estão ausentes ou timestamp é inválido", async () => {
    await ingestExternalTransaction("user_1", {
      amount: "15,00",
      merchant: "Padaria Central",
      cardName: "Itaú",
      date: "2026-12-08",
    });
    await ingestExternalTransaction("user_1", {
      amount: "15,00",
      merchant: "Padaria Central",
      cardName: "Itaú",
      date: "2026-12-08",
      timestamp: "invalid-timestamp",
    });

    expect(capturedExternalIds).toHaveLength(2);
    expect(capturedExternalIds[0]).toBe(capturedExternalIds[1]);
  });
});
