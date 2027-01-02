import { describe, expect, it, vi } from "vitest";
import { PgDialect } from "drizzle-orm/pg-core";
import type { SQL } from "drizzle-orm";
vi.mock("@/db", () => ({ db: { select: vi.fn() } }));
import { loadSpendingForecast } from "./spending-forecast";
import { manualDailyBudget, manualForecast } from "./insight-store";
import { loadForecastAlert } from "./alerts";

const now = new Date("2026-11-14T12:00:00Z");
const tx = (extra = {}) => ({ date: new Date("2026-11-20T12:00:00Z"), amountCents: 50000,
  kind: "EXPENSE", nature: "FIXED", description: "Internet", category: "Casa", accountType: "CHECKING",
  isTransfer: false, isCardPayment: false, externalStatus: "POSTED", recurringRuleId: "generated",
  installmentGroupId: null, ...extra });
const rule = (id: string, extra = {}) => ({ accountType: "CHECKING", rule: { id, description: "Aluguel",
  amountCents: 100000, kind: "EXPENSE", dayOfMonth: 20, startYear: 2026, startMonth: 1,
  endYear: null, endMonth: null, ...extra } });
function connection(results: unknown[][]) {
  const predicates: SQL[] = [];
  let next = 0;
  const select = vi.fn(() => {
    const rows = results[next++] ?? [];
    const chain = { from: () => chain, innerJoin: () => chain, leftJoin: () => chain,
      where: (s: SQL) => { predicates.push(s); return chain; }, limit: () => Promise.resolve(rows),
      groupBy: () => Promise.resolve(rows),
      then: (resolve: (r: unknown[]) => unknown) => Promise.resolve(rows).then(resolve) };
    return chain;
  });
  return { db: { select } as unknown as Parameters<typeof loadSpendingForecast>[1], predicates };
}

describe("Fontes da previsão Telegram", () => {
  it("reserva lançamentos futuros, regras não geradas e contas, sem duplicar regras ou fatura", async () => {
    const { db, predicates } = connection([
      [tx(), tx({ isCardPayment: true, amountCents: 900000 })],
      [rule("generated"), rule("new"), rule("ended", { endYear: 2026, endMonth: 10 }),
        rule("not-started", { startYear: 2027 }), { ...rule("investment"), accountType: "INVESTMENT" }],
      [{ name: " Internet ", totalCents: 50000, dueDay: 20, paid: false }, { name: "IPTU", totalCents: 15000, dueDay: 30, paid: false }, { name: "Já paga", totalCents: 20000, dueDay: 10, paid: true }],
      [{ monthlyIncomeCents: 600000 }], [], [], [],
    ]);
    const result = await loadSpendingForecast("owner-test", db, now);
    expect(result.committedCents).toBe(165000);
    expect(result.forecast.projectedBalanceCents).toBe(435000);
    const dialect = new PgDialect();
    for (const predicate of predicates) expect(dialect.sqlToQuery(predicate).params).toContain("owner-test");
    expect(predicates).toHaveLength(7);
  });

  it("usa o dia de São Paulo mesmo antes da virada UTC e inclui regras no último dia de fevereiro", async () => {
    const { db } = connection([[], [rule("leap", { dayOfMonth: 31 })], [], [], []]);
    const result = await loadSpendingForecast("owner", db, new Date("2028-03-01T01:00:00Z"));
    expect(result.forecast.daysRemaining).toBe(0);
    expect(result.committedCents).toBe(100000);
    expect(result.insights.join("\n")).toContain("29/02");
  });

  it("comandos e alerta compartilham a fonte e respeitam a conexão fornecida", async () => {
    const data = () => connection([[tx()], [], [], [{ monthlyIncomeCents: 10000 }], []]).db;
    expect(await manualForecast("owner", data(), now)).toContain("falta mensal");
    expect(await manualDailyBudget("owner", data(), now)).toContain("não há margem");
    expect(await loadForecastAlert("owner", now, data())).toMatchObject({ balanceCents: -40000, recommendedDailyCents: 0 });
  });

  it("considera saldo líquido, salário recorrente e fatura aberta do cartão sem dupla contagem", async () => {
    const { db } = connection([
      [
        tx({ accountId: "card-1", accountType: "CREDIT_CARD", description: "Mercado cartão", amountCents: 40000, invoiceRef: "2026-11", recurringRuleId: null }),
        tx({ accountId: "card-1", accountType: "CREDIT_CARD", description: "Compra pós-fechamento", amountCents: 25000, invoiceRef: "2026-12", recurringRuleId: null }),
        tx({ accountId: "chk-1", accountType: "CHECKING", description: "Pagto fatura", amountCents: 10000, isCardPayment: true, recurringRuleId: null }),
      ],
      [rule("salary", { kind: "INCOME", dayOfMonth: 20, amountCents: 200000, description: "Salário" })],
      [{ name: "Energia", totalCents: 15000, dueDay: 18, paid: false }, { name: "Água", totalCents: 9000, dueDay: 10, paid: true }],
      [{ monthlyIncomeCents: 200000 }],
      [],
      [
        { id: "chk-1", type: "CHECKING", financeMode: "integracao", openingBalanceCents: 0, bankBalanceCents: 100000, closingDay: null, dueDay: null },
        { id: "inv-1", type: "INVESTMENT", financeMode: "integracao", openingBalanceCents: 0, bankBalanceCents: 500000, closingDay: null, dueDay: null },
        { id: "card-1", type: "CREDIT_CARD", financeMode: "integracao", openingBalanceCents: 0, bankBalanceCents: null, closingDay: 10, dueDay: 17 },
      ],
      [{ accountId: "card-1", invoiceRef: "2026-11", dueDate: new Date("2026-11-17T12:00:00Z"), totalAmountCents: 40000 }],
    ]);

    const result = await loadSpendingForecast("owner-test", db, now);
    // Saldo 100000 - fatura restante (40000 - 10000 = 30000) - Energia (15000) = 55000
    // Janela até dia 20 (6 dias: 14,15,16,17,18,19). Compra de 2026-12 e investimento são ignorados.
    expect(result.daily.availableForRestOfMonthCents).toBe(55000);
    expect(result.daily.daysRemainingWithToday).toBe(6);
  });

  it("Achado #6: após o vencimento da fatura do mês, usa o ciclo aberto (invoiceCycle) em vez de abater pagamento antecipado na fatura vencida", async () => {
    const dec10 = new Date("2026-12-10T12:00:00Z");
    const { db } = connection([
      [
        tx({ date: new Date("2026-12-08T12:00:00Z"), accountId: "card-1", accountType: "CREDIT_CARD", description: "Compra dez", amountCents: 700_000, invoiceRef: "2027-01", recurringRuleId: null }),
        tx({ date: new Date("2026-12-10T12:00:00Z"), accountId: "card-1", accountType: "CREDIT_CARD", kind: "INCOME", description: "PAGAMENTO COM SALDO", amountCents: 400_000, isCardPayment: true, invoiceRef: "2027-01", recurringRuleId: null }),
      ],
      [],
      [],
      [{ monthlyIncomeCents: 1_000_000 }],
      [],
      [
        { id: "chk-1", name: "Itaú", institution: "Itaú", type: "CHECKING", financeMode: "integracao", openingBalanceCents: 0, bankBalanceCents: 600_000, closingDay: null, dueDay: null },
        { id: "card-1", name: "Cartão Itaú", institution: "Itaú", type: "CREDIT_CARD", financeMode: "integracao", openingBalanceCents: 0, bankBalanceCents: null, closingDay: 25, dueDay: 5 },
      ],
      [
        { accountId: "card-1", invoiceRef: "2026-12", dueDate: new Date("2026-12-05T12:00:00Z"), totalAmountCents: 500_000 },
        { accountId: "card-1", invoiceRef: "2027-01", dueDate: new Date("2027-01-05T12:00:00Z"), totalAmountCents: 700_000 },
      ],
    ]);

    const result = await loadSpendingForecast("owner-test", db, dec10);
    // A fatura selecionada é a aberta (2027-01, vence 05/01 fora de dezembro), não a vencida 2026-12
    expect(result.reservedCommitmentsCents).toBe(0);
    expect(result.daily.availableForRestOfMonthCents).toBe(600_000);
    // Achado #1 (Cenário A): gastos do cartão no mês permanecem na previsão mensal
    expect(result.forecast.projectedExpenseCents).toBe(700_000);
    expect(result.forecast.projectedBalanceCents).toBe(300_000);
    expect(result.forecast.savingsRatePct).toBe(30);
  });

  it("Achado #1 (Cenário B): preserva gasto bruto na previsão mensal quando Pluggy devolve totalAmountCents === 0 após pagamento antecipado integral", async () => {
    const { db } = connection([
      [
        tx({ date: new Date("2026-11-04T12:00:00Z"), accountId: "card-1", accountType: "CREDIT_CARD", description: "Compra nov", amountCents: 700_000, invoiceRef: "2026-11", recurringRuleId: null }),
        tx({ date: new Date("2026-11-12T12:00:00Z"), accountId: "card-1", accountType: "CREDIT_CARD", kind: "INCOME", description: "PAGAMENTO COM SALDO", amountCents: 700_000, isCardPayment: true, invoiceRef: "2026-11", recurringRuleId: null }),
      ],
      [],
      [],
      [{ monthlyIncomeCents: 1_000_000 }],
      [],
      [
        { id: "chk-1", name: "Itaú", institution: "Itaú", type: "CHECKING", financeMode: "integracao", openingBalanceCents: 0, bankBalanceCents: 300_000, closingDay: null, dueDay: null },
        { id: "card-1", name: "Cartão Itaú", institution: "Itaú", type: "CREDIT_CARD", financeMode: "integracao", openingBalanceCents: 0, bankBalanceCents: null, closingDay: 10, dueDay: 20 },
      ],
      [
        { accountId: "card-1", invoiceRef: "2026-11", dueDate: new Date("2026-11-20T12:00:00Z"), totalAmountCents: 0 },
      ],
    ]);

    const result = await loadSpendingForecast("owner-test", db, now);
    expect(result.forecast.projectedExpenseCents).toBe(700_000);
    expect(result.forecast.projectedBalanceCents).toBe(300_000);
    expect(result.forecast.savingsRatePct).toBe(30);
    expect(result.reservedCommitmentsCents).toBe(0);
    expect(result.daily.availableForRestOfMonthCents).toBe(300_000);
  });

  it("Bug #1: em 31/12 sem fatura futura publicada, não cai de volta na fatura vencida 2026-12 (10/12)", async () => {
    const dec31 = new Date("2026-12-31T12:00:00Z");
    const { db } = connection([
      [
        tx({ date: new Date("2026-11-15T12:00:00Z"), accountId: "card-1", accountType: "CREDIT_CARD", description: "Compras novembro", amountCents: 698_955, invoiceRef: "2026-12", recurringRuleId: null }),
        tx({ date: new Date("2026-12-10T12:00:00Z"), accountId: "chk-1", accountType: "CHECKING", kind: "INCOME", description: "Salário", amountCents: 1_242_185, recurringRuleId: null }),
        tx({ date: new Date("2026-12-15T12:00:00Z"), accountId: "chk-1", accountType: "CHECKING", description: "Despesas conta", amountCents: 899_497, recurringRuleId: null }),
        tx({ date: new Date("2026-12-20T12:00:00Z"), accountId: "card-1", accountType: "CREDIT_CARD", description: "Compras dezembro", amountCents: 560_372, invoiceRef: "2027-01", externalStatus: "PENDING", recurringRuleId: null }),
      ],
      [],
      [],
      [{ monthlyIncomeCents: 520_000 }],
      [],
      [
        { id: "chk-1", name: "Itaú", institution: "Itaú", type: "CHECKING", financeMode: "integracao", openingBalanceCents: 0, bankBalanceCents: 300_000, closingDay: null, dueDay: null },
        { id: "card-1", name: "Cartão Itaú", institution: "Itaú", type: "CREDIT_CARD", financeMode: "integracao", openingBalanceCents: 0, bankBalanceCents: null, closingDay: 30, dueDay: 7 },
      ],
      [
        { accountId: "card-1", invoiceRef: "2026-12", dueDate: new Date("2026-12-10T12:00:00Z"), totalAmountCents: 141_717 },
      ],
    ]);

    const result = await loadSpendingForecast("owner-test", db, dec31);
    expect(result.forecast.projectedExpenseCents).toBe(1_459_869);
    expect(result.forecast.projectedBalanceCents).toBe(-217_684);
    expect(result.reservedCommitmentsCents).toBe(0);
    expect(result.daily.availableForRestOfMonthCents).toBe(300_000);
  });

  it("Bug #1: em 31/12 com fatura fechada 2027-01 (venc. 07/01) publicada e salário dia 10, prioriza 2027-01 em vez de openCycle 2027-02 ou 2026-12 vencida", async () => {
    const dec31 = new Date("2026-12-31T12:00:00Z");
    const { db } = connection([
      [
        tx({ date: new Date("2026-12-10T12:00:00Z"), accountId: "chk-1", accountType: "CHECKING", kind: "INCOME", description: "Salário", amountCents: 1_000_000, recurringRuleId: "salary" }),
        tx({ date: new Date("2026-12-20T12:00:00Z"), accountId: "card-1", accountType: "CREDIT_CARD", description: "Compras dezembro", amountCents: 560_372, invoiceRef: "2027-01", externalStatus: "POSTED", recurringRuleId: null }),
      ],
      [rule("salary", { kind: "INCOME", dayOfMonth: 10, amountCents: 1_000_000, description: "Salário" })],
      [],
      [{ monthlyIncomeCents: 1_000_000 }],
      [],
      [
        { id: "chk-1", name: "Itaú", institution: "Itaú", type: "CHECKING", financeMode: "integracao", openingBalanceCents: 0, bankBalanceCents: 700_000, closingDay: null, dueDay: null },
        { id: "card-1", name: "Cartão Itaú", institution: "Itaú", type: "CREDIT_CARD", financeMode: "integracao", openingBalanceCents: 0, bankBalanceCents: null, closingDay: 30, dueDay: 7 },
      ],
      [
        { accountId: "card-1", invoiceRef: "2026-12", dueDate: new Date("2026-12-10T12:00:00Z"), totalAmountCents: 141_717 },
        { accountId: "card-1", invoiceRef: "2027-01", dueDate: new Date("2027-01-07T12:00:00Z"), totalAmountCents: 560_372 },
      ],
    ]);

    const result = await loadSpendingForecast("owner-test", db, dec31);
    expect(result.reservedCommitmentsCents).toBe(560_372);
    expect(result.daily.availableForRestOfMonthCents).toBe(700_000 - 560_372);
    expect(result.forecast.projectedExpenseCents).toBe(560_372);
  });

  it("C3: em 2027-01-02 (closingDay=1, dueDay=10) sem open_finance_invoices inclui fatura fechada 2027-01 (R$ 3.269,05), exclui 2027-02 (R$ 603,68) e considera renda esperada", async () => {
    const jan02 = new Date("2027-01-02T15:00:00Z");
    const { db } = connection([
      [
        tx({ date: new Date("2026-12-04T12:00:00Z"), accountId: "chk-1", accountType: "CHECKING", kind: "INCOME", description: "Salário", amountCents: 510_239, recurringRuleId: null }),
        tx({ date: new Date("2026-12-18T12:00:00Z"), accountId: "card-itau", accountType: "CREDIT_CARD", description: "Compras dez", amountCents: 731_655, invoiceRef: "2027-01", externalStatus: "PENDING", recurringRuleId: null }),
        tx({ date: new Date("2026-12-07T12:00:00Z"), accountId: "card-itau", accountType: "CREDIT_CARD", kind: "INCOME", description: "Redução Mensalidade", amountCents: 4_750, invoiceRef: "2027-01", externalStatus: "PENDING", recurringRuleId: null }),
        tx({ date: new Date("2026-12-03T12:00:00Z"), accountId: "card-itau", accountType: "CREDIT_CARD", kind: "INCOME", description: "PAGAMENTO COM SALDO", amountCents: 141_717, isCardPayment: true, invoiceRef: null, externalStatus: "PENDING", recurringRuleId: null }),
        tx({ date: new Date("2026-12-28T12:00:00Z"), accountId: "card-itau", accountType: "CREDIT_CARD", kind: "INCOME", description: "PAGAMENTO COM SALDO", amountCents: 400_000, isCardPayment: true, invoiceRef: null, externalStatus: "PENDING", recurringRuleId: null }),
        tx({ date: new Date("2027-01-02T12:00:00Z"), accountId: "card-itau", accountType: "CREDIT_CARD", description: "SHOPEE 02/02", amountCents: 60_368, invoiceRef: "2027-02", externalStatus: "PENDING", recurringRuleId: null, installmentGroupId: "inst-1" }),
      ],
      [],
      [{ name: "Aluguel", totalCents: 100_000, dueDay: null, paid: false }],
      [{ monthlyIncomeCents: 520_000 }],
      [],
      [
        { id: "chk-1", name: "Itaú", institution: "Itaú", type: "CHECKING", financeMode: "integracao", openingBalanceCents: 0, bankBalanceCents: 103_558, closingDay: null, dueDay: null },
        { id: "card-itau", name: "Cartão Itaú", institution: "Itaú", type: "CREDIT_CARD", financeMode: "integracao", openingBalanceCents: 0, bankBalanceCents: null, closingDay: 1, dueDay: 10 },
      ],
      [],
    ]);

    const result = await loadSpendingForecast("user-itau", db, jan02);
    // Reserva exatamente 2027-01 (326.905) + Aluguel (100.000) = 426.905, sem parcelas 2027-02 (60.368)
    expect(result.reservedCommitmentsCents).toBe(426_905);
    expect(result.forecast.projectedExpenseCents).toBe(426_905);
    expect(result.insights.join("\n")).not.toContain("SHOPEE 02/02");
    // Saldo disponível (103.558) + renda esperada (520.000) - compromissos (426.905) = 196.653 (positivo!)
    expect(result.daily.availableForRestOfMonthCents).toBe(196_653);
    expect(result.daily.dailyAllowanceCents).toBeGreaterThan(0);
    expect(result.daily.remainingTodayCents).toBeGreaterThan(0);
  });
});
