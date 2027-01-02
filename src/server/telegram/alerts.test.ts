import { describe, expect, it, vi } from "vitest";
import { PgDialect } from "drizzle-orm/pg-core";
import type { SQL } from "drizzle-orm";

vi.mock("@/db", () => ({ db: { insert: vi.fn(), select: vi.fn() } }));

import { alertDedupeKey, claimAlertDedupe, filterProactiveAlerts, loadCardInvoicesAlerts } from "./alerts";
import type { InsightData, InsightWindow } from "./insights";

describe("Alertas proativos e deduplicação (F15)", () => {
  it("alertDedupeKey gera chave <= 13 caracteres determinista", () => {
    const k1 = alertDedupeKey("inv:card-1:3:2026-11-14");
    const k2 = alertDedupeKey("inv:card-1:3:2026-11-14");
    const k3 = alertDedupeKey("inv:card-2:3:2026-11-14");

    expect(k1).toHaveLength(13);
    expect(k1.startsWith("a")).toBe(true);
    expect(k1).toBe(k2);
    expect(k1).not.toBe(k3);
  });

  it("claimAlertDedupe registra primeira tentativa e ignora duplicatas", async () => {
    const registered = new Set<string>();
    const fakeInsert = vi.fn().mockImplementation(() => ({
      values: vi.fn().mockImplementation((val: { userId: string; windowKey: string }) => ({
        onConflictDoNothing: vi.fn().mockImplementation(() => ({
          returning: vi.fn().mockImplementation(() => {
            const composite = `${val.userId}:${val.windowKey}`;
            if (registered.has(composite)) return [];
            registered.add(composite);
            return [{ id: "delivery-id" }];
          }),
        })),
      })),
    }));

    const mockDb = { insert: fakeInsert } as unknown as Parameters<typeof claimAlertDedupe>[2];

    const first = await claimAlertDedupe("user-1", "bill:aluguel:1:2026-11-12", mockDb);
    expect(first).toBe(true);

    // Segunda tentativa na mesma chave para o mesmo usuário deve retornar false (idempotência)
    const second = await claimAlertDedupe("user-1", "bill:aluguel:1:2026-11-12", mockDb);
    expect(second).toBe(false);

    // Outro usuário com a mesma chave deve ser permitido (isolamento)
    const otherUser = await claimAlertDedupe("user-2", "bill:aluguel:1:2026-11-12", mockDb);
    expect(otherUser).toBe(true);
  });

  it("filterProactiveAlerts remove itens já enviados anteriormente", async () => {
    const sentKeys = new Set<string>();
    const fakeInsert = vi.fn().mockImplementation(() => ({
      values: vi.fn().mockImplementation((val: { userId: string; windowKey: string }) => ({
        onConflictDoNothing: vi.fn().mockImplementation(() => ({
          returning: vi.fn().mockImplementation(() => {
            if (sentKeys.has(val.windowKey)) return [];
            sentKeys.add(val.windowKey);
            return [{ id: "del-id" }];
          }),
        })),
      })),
    }));
    const mockDb = { insert: fakeInsert } as unknown as Parameters<typeof claimAlertDedupe>[2];

    const window: InsightWindow = { key: "2026-11-10:08", day: "2026-11-10", hour: 8 };
    const rawData: InsightData = {
      summaryDay: "2026-11-10",
      incomeCents: 100000,
      expenseCents: 50000,
      categories: [],
      due: [
        { name: "Internet", date: "2026-11-10", totalCents: 12000, diffDays: 0 },
        { name: "Aluguel", date: "2026-11-11", totalCents: 150000, diffDays: 1 },
      ],
      budgets: [
        { id: "cat-1", name: "Alimentação", limitCents: 100000, spentCents: 85000, pct: 85 },
        { id: "cat-2", name: "Lazer", limitCents: 50000, spentCents: 55000, pct: 110 },
      ],
      cardInvoices: [
        { id: "card-1", cardName: "Nubank", invoiceCents: 120000, dueDate: "13/11", diffDays: 3 },
      ],
      forecast: {
        balanceCents: -35000,
        projectedExpenseCents: 135000,
        recommendedDailyCents: 0,
        status: "DEFICIT",
      },
    };

    // 1ª execução: todos os alertas são novos e passam
    const pass1 = await filterProactiveAlerts("user-1", rawData, window, mockDb);
    expect(pass1.due).toHaveLength(2);
    expect(pass1.budgets).toHaveLength(2);
    expect(pass1.cardInvoices).toHaveLength(1);
    expect(pass1.forecast).toBeDefined();

    // 2ª execução com os mesmos dados na mesma janela ou janela seguinte do mesmo dia:
    // os alertas deduplicados devem ser filtrados!
    const pass2 = await filterProactiveAlerts("user-1", rawData, window, mockDb);
    expect(pass2.due).toHaveLength(0);
    expect(pass2.budgets).toHaveLength(0);
    expect(pass2.cardInvoices).toHaveLength(0);
    expect(pass2.forecast).toBeUndefined();
  });

  it("Achado #3: loadCardInvoicesAlerts usa transactionsInInvoice com limites de dia civil inteiro e preserva alerta com Pluggy líquido", async () => {
    const capturedWheres: SQL[] = [];
    let callIdx = 0;

    const fakeConn = {
      select: vi.fn().mockImplementation(() => {
        const idx = ++callIdx;
        const chain = {
          from: () => chain,
          innerJoin: () => chain,
          where: (predicate: SQL) => {
            capturedWheres.push(predicate);
            if (idx === 1) {
              // Cartões de crédito ativos (fechamento dia 15, vencimento dia 17)
              return Promise.resolve([
                { id: "card-1", name: "Cartão Itaú", institution: "Itaú", closingDay: 15, dueDay: 17 },
              ]);
            }
            if (idx === 2) {
              // Pluggy devolve total já líquido de R$ 3.000 após pagamento parcial de R$ 4.000
              return Promise.resolve([
                { accountId: "card-1", invoiceRef: "2026-12", dueDate: new Date("2026-12-17T12:00:00Z"), totalAmountCents: 300_000 },
              ]);
            }
            if (idx === 3) {
              // Pagamento parcial no cartão
              return Promise.resolve([
                {
                  accountId: "card-1",
                  accountType: "CREDIT_CARD",
                  kind: "INCOME",
                  amountCents: 400_000,
                  date: new Date("2026-12-11T12:00:00Z"),
                  description: "PAGAMENTO COM SALDO",
                  isCardPayment: true,
                  isTransfer: false,
                  invoiceRef: "2026-12",
                  externalStatus: "POSTED",
                },
              ]);
            }
            // Query 4: loadGrossCycleCents (parcelas 2..N + compras no dia de fechamento = R$ 7.000)
            return Promise.resolve([{ total: 700_000 }]);
          },
        };
        return chain;
      }),
    };

    // 3 dias antes do vencimento 17/12/2026 (ciclo 2026-12: periodStart=2026-11-16, closesOn=2026-12-15)
    const alerts = await loadCardInvoicesAlerts(
      "user-1",
      new Date("2026-12-14T12:00:00Z"),
      fakeConn as unknown as Parameters<typeof loadCardInvoicesAlerts>[2],
    );

    expect(alerts).toHaveLength(1);
    expect(alerts[0]).toMatchObject({
      id: "card-1",
      cardName: "Cartão Itaú",
      invoiceCents: 300_000,
      dueDate: "17/12",
      diffDays: 3,
    });

    // Verifica SQL da query de loadGrossCycleCents: transactionsInInvoice + limites de dia civil inteiro [00:00:00.000Z, 23:59:59.999Z]
    const dialect = new PgDialect();
    const grossQuery = dialect.sqlToQuery(capturedWheres[3]!);
    expect(grossQuery.sql).toContain('"transactions"."invoice_ref" =');
    expect(grossQuery.sql).toContain('"transactions"."invoice_ref" is null');
    expect(grossQuery.sql).toContain('"transactions"."date" >=');
    expect(grossQuery.sql).toContain('"transactions"."date" <=');
    expect(grossQuery.params).toContain("user-1");
    expect(grossQuery.params).toContain("2026-12");
    expect(grossQuery.params).toContain("2026-11-16T00:00:00.000Z");
    expect(grossQuery.params).toContain("2026-12-15T23:59:59.999Z");
  });

  it("C1: closingDay=1, dueDay=10 dispara alertas da fatura fechada 2027-01 (R$ 3.269,05) em -3d (07/01), -1d (09/01) e 0d (10/01), e para em 11/01", async () => {
    const runForDay = async (isoDay: string) => {
      let callIdx = 0;
      const fakeConn = {
        select: vi.fn().mockImplementation(() => {
          const idx = ++callIdx;
          const chain = {
            from: () => chain,
            innerJoin: () => chain,
            where: () => {
              if (idx === 1) {
                return Promise.resolve([
                  { id: "card-itau", name: "Cartão Itaú", institution: "Itaú", closingDay: 1, dueDay: 10 },
                ]);
              }
              if (idx === 2) {
                // 2027-01 ainda não publicada em open_finance_invoices
                return Promise.resolve([]);
              }
              if (idx === 3) {
                return Promise.resolve([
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
              return Promise.resolve([{ total: 726_905 }]);
            },
          };
          return chain;
        }),
      };

      return loadCardInvoicesAlerts(
        "user-itau",
        new Date(`${isoDay}T12:00:00Z`),
        fakeConn as unknown as Parameters<typeof loadCardInvoicesAlerts>[2],
      );
    };

    const d3 = await runForDay("2027-01-07");
    expect(d3).toHaveLength(1);
    expect(d3[0]).toMatchObject({
      id: "card-itau",
      invoiceCents: 326_905,
      dueDate: "10/01",
      diffDays: 3,
    });

    const d1 = await runForDay("2027-01-09");
    expect(d1).toHaveLength(1);
    expect(d1[0]).toMatchObject({ invoiceCents: 326_905, dueDate: "10/01", diffDays: 1 });

    const d0 = await runForDay("2027-01-10");
    expect(d0).toHaveLength(1);
    expect(d0[0]).toMatchObject({ invoiceCents: 326_905, dueDate: "10/01", diffDays: 0 });

    const afterDue = await runForDay("2027-01-11");
    expect(afterDue).toHaveLength(0);
  });
});
