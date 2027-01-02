import { describe, expect, it, vi } from "vitest";
import { PgDialect } from "drizzle-orm/pg-core";
import type { SQL } from "drizzle-orm";

const { limitMock, selectCalls, selectFields, ilikeCalls, whereCalls } = vi.hoisted(() => ({
  limitMock: vi.fn(),
  selectCalls: [] as unknown[],
  selectFields: [] as Array<Record<string, unknown> | undefined>,
  ilikeCalls: [] as Array<{ pattern: string }>,
  whereCalls: [] as SQL[],
}));

vi.mock("drizzle-orm", async (importOriginal) => {
  const actual = await importOriginal<typeof import("drizzle-orm")>();
  return {
    ...actual,
    ilike: (col: unknown, pattern: string) => {
      ilikeCalls.push({ pattern });
      return actual.ilike(col as never, pattern);
    },
  };
});

vi.mock("@/db", () => ({
  db: {
    select: (fields?: Record<string, unknown>) => {
      selectCalls.push(1);
      selectFields.push(fields);
      const chain = {
        from: () => chain,
        leftJoin: () => chain,
        innerJoin: () => chain,
        where: (cond: SQL) => {
          whereCalls.push(cond);
          return chain;
        },
        groupBy: async () => [],
        orderBy: () => ({
          limit: (n: number) => {
            limitMock(n);
            return Promise.resolve([]);
          },
        }),
      };
      return chain;
    },
  },
}));

import { accounts as accountsTable } from "@/db/schema";
import { getCreditCardsOverview, getTransactions } from "./queries";

describe("queries optimizations and safety", () => {
  it("getTransactions escapa curingas \\, % e _ no ILIKE e limita take a 5000", async () => {
    ilikeCalls.length = 0;
    limitMock.mockClear();

    await getTransactions("user-1", { search: "100%_off\\vip" }, 999999);

    expect(ilikeCalls[0]?.pattern).toBe("%100\\%\\_off\\\\vip%");
    expect(limitMock).toHaveBeenCalledWith(5000);

    limitMock.mockClear();
    await getTransactions("user-1", {}, 0);
    expect(limitMock).toHaveBeenCalledWith(1);
  });

  it("getCreditCardsOverview evita N+1 usando queries agregadas e abate pagamento parcial sem duplicar os dois lados", async () => {
    let callIdx = 0;
    const cards = [
      { id: "card-1", name: "Cartão Itaú", institution: "Itaú", closingDay: 10, dueDay: 17, creditLimitCents: 1000000, availableCreditCents: 800000 },
      { id: "card-2", name: "Card 2", institution: "Bank B", closingDay: 5, dueDay: 12, creditLimitCents: 200000, availableCreditCents: null },
      { id: "card-3", name: "Card 3", institution: "Bank C", closingDay: 15, dueDay: 22, creditLimitCents: 300000, availableCreditCents: null },
    ];

    const fakeConnection = {
      select: () => {
        const idx = ++callIdx;
        const chain = {
          from: () => chain,
          innerJoin: () => chain,
          where: () => {
            if (idx === 2) {
              return Promise.resolve([
                { accountId: "card-1", invoiceRef: "2026-12", dueDate: new Date("2026-12-17T00:00:00Z"), totalAmountCents: 700_000 },
              ]);
            }
            if (idx === 4) {
              // Ambos os lados do mesmo pagamento parcial de R$ 4.000 (cartão + conta corrente)
              return Promise.resolve([
                {
                  accountId: "card-1",
                  accountType: "CREDIT_CARD",
                  kind: "INCOME",
                  amountCents: 400_000,
                  date: new Date("2026-12-10T12:00:00Z"),
                  description: "PAGAMENTO COM SALDO",
                  isCardPayment: false,
                  isTransfer: false,
                  invoiceRef: "2026-12",
                  externalStatus: "PENDING",
                },
                {
                  accountId: "checking-itau",
                  accountType: "CHECKING",
                  kind: "EXPENSE",
                  amountCents: 400_000,
                  date: new Date("2026-12-10T12:00:00Z"),
                  description: "Pagamento de fatura Fatura Paga Latam Pass I",
                  isCardPayment: false,
                  isTransfer: false,
                  invoiceRef: null,
                  externalStatus: "POSTED",
                },
              ]);
            }
            return chain;
          },
          orderBy: async () => cards,
          groupBy: async () => [
            { accountId: "card-2", total: 25000 },
            { accountId: "card-3", total: 35000 },
          ],
        };
        return chain;
      },
    };

    const result = await getCreditCardsOverview("user-1", new Date("2026-12-01T12:00:00Z"), fakeConnection as never);

    expect(callIdx).toBe(4);
    expect(result).toHaveLength(3);
    // Fatura de R$ 7.000 com R$ 4.000 pago (nos dois lados, sem duplicar) -> R$ 3.000 em aberto
    expect(result[0]?.invoiceCents).toBe(300_000);
    expect(result[1]?.invoiceCents).toBe(25000);
    expect(result[2]?.invoiceCents).toBe(35000);
  });

  it("Achado #4: getCreditCardsOverview não abate novamente quando totalAmountCents da Pluggy já veio líquido", async () => {
    let callIdx = 0;
    const cards = [
      { id: "card-1", name: "Cartão Itaú", institution: "Itaú", closingDay: 10, dueDay: 17, creditLimitCents: 1_000_000, availableCreditCents: 700_000 },
    ];

    const fakeConnection = {
      select: () => {
        const idx = ++callIdx;
        const chain = {
          from: () => chain,
          innerJoin: () => chain,
          where: () => {
            if (idx === 2) {
              // Pluggy já devolveu líquido R$ 3.000 (R$ 7.000 compras - R$ 4.000 pagamento antecipado)
              return Promise.resolve([
                { accountId: "card-1", invoiceRef: "2026-12", dueDate: new Date("2026-12-17T00:00:00Z"), totalAmountCents: 300_000 },
              ]);
            }
            if (idx === 4) {
              return Promise.resolve([
                {
                  accountId: "card-1",
                  accountType: "CREDIT_CARD",
                  kind: "INCOME",
                  amountCents: 400_000,
                  date: new Date("2026-12-10T12:00:00Z"),
                  description: "PAGAMENTO COM SALDO",
                  isCardPayment: true,
                  isTransfer: false,
                  invoiceRef: "2026-12",
                  externalStatus: "POSTED",
                },
              ]);
            }
            return chain;
          },
          orderBy: async () => cards,
          groupBy: async () => [{ accountId: "card-1", total: 700_000 }],
        };
        return chain;
      },
    };

    const result = await getCreditCardsOverview("user-1", new Date("2026-12-01T12:00:00Z"), fakeConnection as never);
    // Guarda conservadora preserva R$ 3.000 em aberto em vez de zerar
    expect(result[0]?.invoiceCents).toBe(300_000);
  });

  it("getTransactions com uncategorized=true filtra categoryId IS NULL e isTransfer = false", async () => {
    whereCalls.length = 0;

    await getTransactions("user-1", { uncategorized: true });

    expect(whereCalls.length).toBeGreaterThan(0);
    const query = new PgDialect().sqlToQuery(whereCalls[whereCalls.length - 1]!);
    expect(query.sql).toContain('"category_id" is null');
    expect(query.sql).toContain('"is_transfer" =');
    expect(query.params).toContain(false);
  });

  it("getTransactions inclui accountFinanceMode a partir de accounts.financeMode", async () => {
    selectFields.length = 0;

    await getTransactions("user-1", {});

    const lastSelect = selectFields[selectFields.length - 1];
    expect(lastSelect?.accountFinanceMode).toBe(accountsTable.financeMode);
  });

  it("C1: getCreditCardsOverview com closingDay=1, dueDay=10 em 2027-01-02 exibe fatura fechada 2027-01 (R$ 3.269,05) e preserva próxima aberta 2027-02 (R$ 603,68)", async () => {
    let callIdx = 0;
    const cards = [
      {
        id: "card-itau",
        name: "Cartão Itaú",
        institution: "Itaú",
        closingDay: 1,
        dueDay: 10,
        creditLimitCents: 1_050_000,
        availableCreditCents: 620_237,
      },
    ];

    const fakeConnection = {
      select: () => {
        const idx = ++callIdx;
        const chain = {
          from: () => chain,
          innerJoin: () => chain,
          where: () => {
            if (idx === 2) {
              // 2027-01 e 2027-02 ainda não constam em open_finance_invoices
              return Promise.resolve([]);
            }
            if (idx === 4) {
              return Promise.resolve([
                // Pagamento da fatura anterior 2026-12 (03/12) — não deve abater 2027-01
                {
                  accountId: "card-itau",
                  accountType: "CREDIT_CARD",
                  kind: "INCOME",
                  amountCents: 141_717,
                  date: new Date("2026-12-03T12:00:00Z"),
                  description: "PAGAMENTO COM SALDO",
                  isCardPayment: true,
                  isTransfer: false,
                  invoiceRef: null,
                  externalStatus: "PENDING",
                },
                // Pagamento parcial antecipado de 2027-01 (28/12)
                {
                  accountId: "card-itau",
                  accountType: "CREDIT_CARD",
                  kind: "INCOME",
                  amountCents: 400_000,
                  date: new Date("2026-12-28T12:00:00Z"),
                  description: "PAGAMENTO COM SALDO",
                  isCardPayment: true,
                  isTransfer: false,
                  invoiceRef: null,
                  externalStatus: "PENDING",
                },
              ]);
            }
            return chain;
          },
          orderBy: async () => cards,
          groupBy: async () => [
            { accountId: "card-itau", cycleRef: "2027-01", total: 726_905 },
            { accountId: "card-itau", cycleRef: "2027-02", total: 60_368 },
          ],
        };
        return chain;
      },
    };

    const result = await getCreditCardsOverview(
      "user-1",
      new Date("2027-01-02T15:00:00Z"),
      fakeConnection as never,
    );

    expect(callIdx).toBe(4);
    expect(result).toHaveLength(1);
    expect(result[0]).toMatchObject({
      id: "card-itau",
      invoiceRef: "2027-01",
      invoiceCents: 326_905,
      invoiceStatus: "closed",
      nextInvoiceRef: "2027-02",
      nextInvoiceCents: 60_368,
    });
  });

  it("C1: getCreditCardsOverview com closingDay=1, dueDay=10 em 2027-01-11 (após vencimento) vira normalmente para 2027-02 (R$ 603,68)", async () => {
    let callIdx = 0;
    const cards = [
      {
        id: "card-itau",
        name: "Cartão Itaú",
        institution: "Itaú",
        closingDay: 1,
        dueDay: 10,
        creditLimitCents: 1_050_000,
        availableCreditCents: 620_237,
      },
    ];

    const fakeConnection = {
      select: () => {
        const idx = ++callIdx;
        const chain = {
          from: () => chain,
          innerJoin: () => chain,
          where: () => {
            if (idx === 2 || idx === 4) return Promise.resolve([]);
            return chain;
          },
          orderBy: async () => cards,
          groupBy: async () => [{ accountId: "card-itau", total: 60_368 }],
        };
        return chain;
      },
    };

    const result = await getCreditCardsOverview(
      "user-1",
      new Date("2027-01-11T15:00:00Z"),
      fakeConnection as never,
    );

    expect(callIdx).toBe(4);
    expect(result[0]).toMatchObject({
      invoiceRef: "2027-02",
      invoiceCents: 60_368,
      invoiceStatus: "open",
      nextInvoiceRef: null,
      nextInvoiceCents: null,
    });
  });
});
