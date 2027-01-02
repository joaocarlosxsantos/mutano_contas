import { describe, expect, it } from "vitest";
import { spendingForecast, type SpendingEntry } from "./spending-forecast";

const entry = (date: string, amountCents: number, extra: Partial<SpendingEntry> = {}): SpendingEntry => ({
  date, amountCents, kind: "EXPENSE", nature: "VARIABLE", description: "Mercado", category: "Alimentação",
  accountType: "CHECKING", isTransfer: false, isCardPayment: false, externalStatus: "POSTED",
  recurringRuleId: null, installmentGroupId: null, ...extra,
});
function history(today = "2026-11-14") {
  const time = new Date(`${today}T00:00:00Z`).getTime();
  return Array.from({ length: 56 }, (_, i) => {
    const date = new Date(time - (56 - i) * 86_400_000);
    return entry(date.toISOString().slice(0, 10), date.getUTCDay() === 6 ? 10000 : 3000);
  });
}
const analyze = (entries: SpendingEntry[], extra = {}) => spendingForecast({ today: "2026-11-14", entries,
  commitments: [], expectedIncomeCents: 600000, ...extra });

describe("Previsão robusta do Telegram", () => {
  it("não extrapola aluguel, fatura, investimento, transferência e parcelas futuras como > R$1000/dia", () => {
    const entries = [...history(),
      entry("2026-11-01", 250000, { nature: "FIXED", recurringRuleId: "rent" }),
      entry("2026-11-02", 900000, { isCardPayment: true }),
      entry("2026-11-03", 2000000, { isTransfer: true }),
      entry("2026-11-04", 3000000, { accountType: "INVESTMENT" }),
      entry("2026-11-05", 700000), // One real exceptional purchase: keep its cost, don't repeat it.
      entry("2026-11-20", 50000, { installmentGroupId: "sofa" }),
    ];
    const result = analyze(entries);
    expect(result.weekdayCents).toEqual([3000, 3000, 3000, 3000, 3000, 3000, 10000]);
    expect(result.forecast.dailyAvgCents).toBe(4000);
    expect(result.committedCents).toBe(50000);
    const expense = 13 * 3000 + 10000 - 3000 + 250000 + 700000;
    // Nov 1-13 has one Saturday (Nov 7); 15-30 has two (21,28).
    expect(result.forecast.projectedExpenseCents).toBe(expense + 50000 + 14 * 3000 + 2 * 10000);
    expect(result.daily.remainingTodayCents).toBe(0);
  });

  it("pesa sábados e desconta compromissos antes do teto diário, sem subtrair hoje duas vezes", () => {
    const commitments = [{ date: "2026-11-20", kind: "EXPENSE", amountCents: 100000, name: "Aluguel" }];
    const result = analyze([...history(), entry("2026-11-14", 2000)], { commitments });
    const beforeToday = 12 * 3000 + 10000;
    const pool = 600000 - beforeToday - 100000;
    const weights = 14 * 3000 + 3 * 10000;
    expect(result.daily.dailyAllowanceCents).toBe(Math.floor(pool * 10000 / weights));
    expect(result.daily.remainingTodayCents).toBe(result.daily.dailyAllowanceCents - 2000);
    expect(result.daily.availableForRestOfMonthCents).toBe(pool - 2000);
  });

  it("mantém dias sem gasto no histórico e elimina pico isolado", () => {
    const entries = history().map(r => ({ ...r, amountCents: 0 }));
    entries[10].amountCents = 1000000;
    expect(analyze(entries).weekdayCents).toEqual([0, 0, 0, 0, 0, 0, 0]);
    expect(analyze(entries).forecast.projectedExpenseCents).toBe(0); // Outlier happened in September.
  });

  it("não soma renda cadastrada à recebida/agendada e não conta pendente como realizado", () => {
    const result = analyze([entry("2026-11-01", 400000, { kind: "INCOME" }),
      entry("2026-11-20", 200000, { kind: "INCOME" }),
      entry("2026-11-10", 50000, { externalStatus: "PENDING", nature: "FIXED" }),
      entry("2026-11-12", 999999, { externalStatus: "CANCELLED" })]);
    expect(result.committedCents).toBe(50000);
    expect(result.forecast.projectedBalanceCents).toBe(550000);
  });

  it("substitui o padrão variável somente no dia de uma compra já agendada", () => {
    const baseline = analyze(history());
    const planned = analyze([...history(), entry("2026-11-16", 10000)]);
    expect(planned.forecast.projectedExpenseCents - baseline.forecast.projectedExpenseCents).toBe(7000);
  });

  it("gera comparações, categorias, atípico, ritmo, recorrentes e sobra/falta com texto curto", () => {
    const result = analyze([...history(), entry("2026-11-13", 50000, { description: "Dentista", category: "Saúde" })], {
      commitments: [{ date: "2026-11-18", kind: "EXPENSE", name: "Internet", amountCents: 12000 }],
    });
    const text = result.insights.join("\n");
    for (const term of ["semana passada", "padrão de sexta", "Mês vs anterior", "Saúde", "Dentista", "Ritmo", "Dia mais caro", "Internet", "sobra"]) expect(text).toContain(term);
    expect(result.insights.every(s => s.length < 250)).toBe(true);
  });

  it("suporta histórico vazio, ano novo, último dia e fevereiro bissexto", () => {
    expect(analyze([]).historyDays).toBe(0);
    const result = analyze([], { today: "2028-02-29", commitments: [] });
    expect(result.forecast.daysRemaining).toBe(0);
    expect(result.daily.remainingTodayCents).toBe(600000);
    expect(analyze(history("2027-01-01"), { today: "2027-01-01" }).forecast.daysRemaining).toBe(30);
  });
  it("não transforma uma primeira compra isolada em padrão diário com histórico curto", () => {
    expect(analyze([entry("2026-11-13", 1000000)]).forecast.dailyAvgCents).toBe(0);
  });
  it("remove dois picos isolados no mesmo dia da semana em oito semanas", () => {
    const entries = history();
    entries[10].amountCents = 1000000;
    entries[17].amountCents = 2000000;
    expect(analyze(entries).weekdayCents).toEqual([3000, 3000, 3000, 3000, 3000, 3000, 10000]);
  });
  it("compara ritmo ao orçamento da categoria antes de atingir 80%", () => {
    const result = analyze(history(), { budgets: [{ category: "Alimentação", limitCents: 50000 }] });
    expect(result.insights.join("\n")).toContain("Ritmo acima do orçamento em Alimentação");
  });

  it("ignora compras no cartão após o closingDay (fatura do próximo mês)", () => {
    const entries = [
      entry("2026-11-12", 50000, {
        accountId: "card-1",
        accountType: "CREDIT_CARD",
        closingDay: 10,
        dueDay: 17,
      }),
      entry("2026-11-05", 20000, {
        accountId: "card-1",
        accountType: "CREDIT_CARD",
        closingDay: 10,
        dueDay: 17,
      }),
    ];
    const result = spendingForecast({
      today: "2026-11-14",
      entries,
      commitments: [],
      expectedIncomeCents: 0,
      availableBalanceCents: 100000,
      creditCardCycles: [{ accountId: "card-1", closingDay: 10, dueDay: 17 }],
    });
    // Apenas a compra de 20000 (antes do fechamento dia 10) entra na fatura atual; 50000 vai para 2026-12.
    expect(result.daily.availableForRestOfMonthCents).toBe(80000);
    expect(result.availableBalanceCents).toBe(100000);
    expect(result.reservedCommitmentsCents).toBe(20000);
  });

  it("usa fatura aberta de openFinanceInvoices deduzindo pagamento já realizado (isCardPayment)", () => {
    const entries = [
      entry("2026-11-04", 35000, { accountId: "card-1", accountType: "CREDIT_CARD", invoiceRef: "2026-11" }),
      entry("2026-11-12", 15000, { accountId: "chk-1", accountType: "CHECKING", isCardPayment: true }),
    ];
    const openUnpaid = spendingForecast({
      today: "2026-11-14",
      entries,
      commitments: [],
      expectedIncomeCents: 0,
      availableBalanceCents: 100000,
      creditCardCycles: [{
        accountId: "card-1",
        closingDay: 10,
        dueDay: 20,
        invoiceTotalCents: 35000,
        invoiceRef: "2026-11",
        invoiceDueDate: "2026-11-20",
        paidCents: 15000,
      }],
    });
    expect(openUnpaid.daily.availableForRestOfMonthCents).toBe(80000);

    const fullyPaid = spendingForecast({
      today: "2026-11-14",
      entries,
      commitments: [],
      expectedIncomeCents: 0,
      availableBalanceCents: 100000,
      creditCardCycles: [{
        accountId: "card-1",
        closingDay: 10,
        dueDay: 20,
        invoiceTotalCents: 35000,
        invoiceRef: "2026-11",
        invoiceDueDate: "2026-11-20",
        paidCents: 35000,
      }],
    });
    expect(fullyPaid.daily.availableForRestOfMonthCents).toBe(100000);
  });

  it("Achado #6: mantém gasto bruto da fatura na previsão mensal e usa restante apenas no fluxo de caixa/pendente", () => {
    const entries = [
      entry("2026-11-04", 700_000, { accountId: "card-1", accountType: "CREDIT_CARD", invoiceRef: "2026-11" }),
      entry("2026-11-12", 400_000, { accountId: "chk-1", accountType: "CHECKING", isCardPayment: true }),
    ];

    const partial = spendingForecast({
      today: "2026-11-14",
      entries,
      commitments: [],
      expectedIncomeCents: 1_000_000,
      availableBalanceCents: 600_000,
      creditCardCycles: [{
        accountId: "card-1",
        closingDay: 10,
        dueDay: 20,
        invoiceTotalCents: 700_000,
        invoiceRef: "2026-11",
        invoiceDueDate: "2026-11-20",
        paidCents: 400_000,
        grossCycleCents: 700_000,
      }],
    });

    // Previsão de gasto mensal usa o valor BRUTO (R$ 7.000), não apaga os R$ 4.000 já pagos
    expect(partial.forecast.projectedExpenseCents).toBe(700_000);
    expect(partial.forecast.projectedBalanceCents).toBe(300_000);
    expect(partial.forecast.savingsRatePct).toBe(30);
    // Fluxo de caixa (pendente) reserva apenas o restante em aberto (R$ 3.000)
    expect(partial.reservedCommitmentsCents).toBe(300_000);
    expect(partial.daily.availableForRestOfMonthCents).toBe(300_000);

    // Mesmo se a Pluggy já devolver total líquido (R$ 3.000) com bruto local R$ 7.000 (Achado #4 + #6)
    const alreadyNet = spendingForecast({
      today: "2026-11-14",
      entries,
      commitments: [],
      expectedIncomeCents: 1_000_000,
      availableBalanceCents: 600_000,
      creditCardCycles: [{
        accountId: "card-1",
        closingDay: 10,
        dueDay: 20,
        invoiceTotalCents: 300_000,
        invoiceRef: "2026-11",
        invoiceDueDate: "2026-11-20",
        paidCents: 400_000,
        grossCycleCents: 700_000,
      }],
    });
    expect(alreadyNet.forecast.projectedExpenseCents).toBe(700_000);
    expect(alreadyNet.reservedCommitmentsCents).toBe(300_000);
    expect(alreadyNet.daily.availableForRestOfMonthCents).toBe(300_000);
  });

  it("Achado #1 (re-revisão) Cenário A: pós-vencimento mantém gastos do cartão na previsão mensal quando o ciclo aberto vence fora da janela", () => {
    const entries = [
      entry("2026-12-08", 700_000, { accountId: "card-1", accountType: "CREDIT_CARD", invoiceRef: "2027-01" }),
      entry("2026-12-10", 400_000, {
        accountId: "card-1",
        accountType: "CREDIT_CARD",
        kind: "INCOME",
        description: "PAGAMENTO COM SALDO",
        isCardPayment: true,
        invoiceRef: "2027-01",
      }),
    ];

    const result = spendingForecast({
      today: "2026-12-10",
      entries,
      commitments: [],
      expectedIncomeCents: 1_000_000,
      availableBalanceCents: 600_000,
      creditCardCycles: [{
        accountId: "card-1",
        closingDay: 25,
        dueDay: 5,
        invoiceTotalCents: 700_000,
        invoiceRef: "2027-01",
        invoiceDueDate: "2027-01-05",
        paidCents: 400_000,
        grossCycleCents: 700_000,
      }],
    });

    // Fatura 2027-01 vence fora de dezembro: não reserva caixa em dezembro, mas mantém R$ 7.000 na previsão mensal
    expect(result.forecast.projectedExpenseCents).toBe(700_000);
    expect(result.forecast.projectedBalanceCents).toBe(300_000);
    expect(result.forecast.savingsRatePct).toBe(30);
    expect(result.reservedCommitmentsCents).toBe(0);
    expect(result.daily.availableForRestOfMonthCents).toBe(600_000);
  });

  it("Achado #1 (re-revisão) Cenário B: mantém gasto bruto na previsão quando Pluggy devolve totalAmountCents === 0 após pagamento antecipado integral", () => {
    const entries = [
      entry("2026-11-04", 700_000, { accountId: "card-1", accountType: "CREDIT_CARD", invoiceRef: "2026-11" }),
      entry("2026-11-12", 700_000, { accountId: "chk-1", accountType: "CHECKING", isCardPayment: true }),
    ];

    const result = spendingForecast({
      today: "2026-11-14",
      entries,
      commitments: [],
      expectedIncomeCents: 1_000_000,
      availableBalanceCents: 300_000,
      creditCardCycles: [{
        accountId: "card-1",
        closingDay: 10,
        dueDay: 20,
        invoiceTotalCents: 0,
        invoiceRef: "2026-11",
        invoiceDueDate: "2026-11-20",
        paidCents: 700_000,
        grossCycleCents: 700_000,
      }],
    });

    expect(result.forecast.projectedExpenseCents).toBe(700_000);
    expect(result.forecast.projectedBalanceCents).toBe(300_000);
    expect(result.forecast.savingsRatePct).toBe(30);
    expect(result.reservedCommitmentsCents).toBe(0);
    expect(result.daily.availableForRestOfMonthCents).toBe(300_000);
  });

  it("ignora PAGAMENTO COM SALDO (INCOME no cartão) como receita no spendingForecast mesmo se isCardPayment ainda for false", () => {
    const entries = [
      entry("2026-11-10", 400_000, {
        accountId: "card-1",
        accountType: "CREDIT_CARD",
        kind: "INCOME",
        description: "PAGAMENTO COM SALDO",
        isCardPayment: false,
      }),
      entry("2026-11-10", 100_000, {
        accountId: "chk-1",
        accountType: "CHECKING",
        kind: "INCOME",
        description: "Salário",
        isCardPayment: false,
      }),
    ];
    const result = spendingForecast({
      today: "2026-11-14",
      entries,
      commitments: [],
      expectedIncomeCents: 0,
    });
    // Renda recebida é só R$ 1.000 (Salário), nunca R$ 5.000
    expect(result.forecast.projectedBalanceCents).toBe(100_000);
  });

  it("ajusta a janela até o próximo salário (dia 15 vs dia 5 do próximo mês)", () => {
    // Hoje dia 10, salário dia 15 -> janela de 5 dias (10, 11, 12, 13, 14)
    const until15 = spendingForecast({
      today: "2026-11-10",
      entries: [],
      commitments: [],
      expectedIncomeCents: 0,
      availableBalanceCents: 50000,
      incomeDays: [15],
    });
    expect(until15.daily.daysRemainingWithToday).toBe(5);
    expect(until15.daily.dailyAllowanceCents).toBe(10000);

    // Hoje dia 10, salário dia 5 -> próximo salário em 05/12 -> 25 dias (10..30 nov = 21 + 1..4 dez = 4)
    const untilNext5 = spendingForecast({
      today: "2026-11-10",
      entries: [],
      commitments: [],
      expectedIncomeCents: 0,
      availableBalanceCents: 50000,
      incomeDays: [5],
    });
    expect(untilNext5.daily.daysRemainingWithToday).toBe(25);
    expect(untilNext5.daily.dailyAllowanceCents).toBe(2000);
  });

  it("ignora contas a pagar já pagas e respeita dueDay dentro ou fora da janela", () => {
    const result = spendingForecast({
      today: "2026-11-10",
      entries: [],
      commitments: [],
      expectedIncomeCents: 0,
      availableBalanceCents: 100000,
      incomeDays: [15],
      bills: [
        { name: "Internet", amountCents: 12000, dueDay: 12, paid: false }, // dentro da janela (< 15)
        { name: "Aluguel", amountCents: 50000, dueDay: 12, paid: true },   // já pago
        { name: "IPTU", amountCents: 30000, dueDay: 25, paid: false },     // fora da janela (>= 15)
      ],
    });
    expect(result.daily.availableForRestOfMonthCents).toBe(88000);
  });

  it("Bug #1: ignora fatura já vencida (dueDate < today) em openInvoiceExtraCommitments e preserva compras do mês corrente", () => {
    const entries = [
      entry("2026-12-10", 1_242_185, { kind: "INCOME", description: "Salário", accountId: "chk-1" }),
      entry("2026-12-15", 899_497, { description: "Despesas conta corrente", accountId: "chk-1" }),
      entry("2026-12-20", 560_372, {
        accountId: "card-1",
        accountType: "CREDIT_CARD",
        invoiceRef: "2027-01",
        externalStatus: "PENDING",
        description: "Compras dezembro cartão",
      }),
    ];

    const result = spendingForecast({
      today: "2026-12-31",
      entries,
      commitments: [],
      expectedIncomeCents: 520_000,
      availableBalanceCents: 300_000,
      creditCardCycles: [{
        accountId: "card-1",
        closingDay: 30,
        dueDay: 7,
        invoiceTotalCents: 141_717,
        invoiceRef: "2026-12",
        invoiceDueDate: "2026-12-10",
        paidCents: 141_717,
        grossCycleCents: 698_955,
      }],
    });

    expect(result.forecast.projectedExpenseCents).toBe(1_459_869);
    expect(result.forecast.projectedBalanceCents).toBe(-217_684);
    expect(result.reservedCommitmentsCents).toBe(0);
    expect(result.daily.availableForRestOfMonthCents).toBe(300_000);
  });

  it("Bug #2 (guardrail): isConsumption mantém faturas de consumo (Vivo/Claro/Enel) quando isCardPayment é false", () => {
    const entries = [
      entry("2026-12-05", 12_000, { description: "PAGAMENTO DE FATURA VIVO", isCardPayment: false }),
      entry("2026-12-06", 15_000, { description: "DEBITO AUTOMATICO FATURA CLARO", isCardPayment: false }),
      entry("2026-12-07", 21_000, { description: "PGTO FATURA ENEL", isCardPayment: false }),
    ];

    const result = spendingForecast({
      today: "2026-12-31",
      entries,
      commitments: [],
      expectedIncomeCents: 100_000,
    });

    expect(result.forecast.projectedExpenseCents).toBe(48_000);
    expect(result.forecast.projectedBalanceCents).toBe(52_000);
  });

  it("C3: em 2027-01-02 (closingDay=1, dueDay=10) reserva fatura fechada 2027-01 (R$ 3.269,05), exclui parcelas 2027-02 (R$ 603,68), abate estorno e considera renda esperada antes do salário cair", () => {
    const entries = [
      entry("2026-12-04", 510_239, { kind: "INCOME", description: "Salário dez", accountId: "chk-1" }),
      entry("2026-12-20", 731_655, {
        accountId: "card-itau",
        accountType: "CREDIT_CARD",
        invoiceRef: "2027-01",
        externalStatus: "PENDING",
        description: "Compras fatura jan",
      }),
      entry("2026-12-07", 4_750, {
        accountId: "card-itau",
        accountType: "CREDIT_CARD",
        kind: "INCOME",
        invoiceRef: "2027-01",
        externalStatus: "PENDING",
        description: "Redução Mensalidade",
      }),
      entry("2027-01-02", 60_368, {
        accountId: "card-itau",
        accountType: "CREDIT_CARD",
        invoiceRef: "2027-02",
        externalStatus: "PENDING",
        description: "Parcelas fatura fev",
        installmentGroupId: "grp-1",
      }),
    ];

    const result = spendingForecast({
      today: "2027-01-02",
      entries,
      commitments: [],
      expectedIncomeCents: 520_000,
      availableBalanceCents: 103_558,
      creditCardCycles: [{
        accountId: "card-itau",
        closingDay: 1,
        dueDay: 10,
        invoiceTotalCents: null,
        invoiceRef: "2027-01",
        invoiceDueDate: "2027-01-10",
        paidCents: 400_000,
        paidBeforeMonthCents: 400_000,
        grossCycleCents: 726_905,
      }],
      bills: [
        { name: "Conta fixa", amountCents: 100_000, dueDay: null, paid: false },
      ],
    });

    // Fatura 2027-01 (326.905) + bill (100.000) = 426.905 reservados; parcelas 2027-02 (60.368) fora de janeiro
    expect(result.reservedCommitmentsCents).toBe(426_905);
    expect(result.forecast.projectedExpenseCents).toBe(426_905);
    // Renda esperada de R$ 5.200,00 (dia 4 inferido de 2026-12-04) soma ao saldo R$ 1.035,58 -> free positivo!
    expect(result.daily.availableForRestOfMonthCents).toBe(103_558 + 520_000 - 426_905);
    expect(result.daily.dailyAllowanceCents).toBeGreaterThan(0);
    expect(result.daily.remainingTodayCents).toBeGreaterThan(0);
  });

  it("M1/Alto 5: estorno PENDING no cartão (99Food + R$ 2,50) abate despesa sem inflar receita nem windowIncome", () => {
    const entries = [
      entry("2026-12-05", 500_000, { kind: "INCOME", description: "Salário", accountId: "chk-1" }),
      entry("2026-12-10", 10_000, {
        accountId: "card-itau",
        accountType: "CREDIT_CARD",
        invoiceRef: "2026-12",
        externalStatus: "PENDING",
        description: "99Food compra",
        category: "Alimentação fora",
      }),
      entry("2026-12-11", 250, {
        accountId: "card-itau",
        accountType: "CREDIT_CARD",
        kind: "INCOME",
        invoiceRef: "2026-12",
        externalStatus: "PENDING",
        description: "99Food *Juicy Burger Shop",
        category: "Estornos",
      }),
    ];

    const result = spendingForecast({
      today: "2026-12-15",
      entries,
      commitments: [],
      expectedIncomeCents: 400_000,
      availableBalanceCents: 200_000,
    });

    // Despesa líquida no cartão = 10.000 - 250 = 9.750; receita fica em 500.000 (não 500.250!)
    expect(result.committedCents).toBe(9_750);
    expect(result.forecast.projectedExpenseCents).toBe(9_750);
    expect(result.forecast.projectedBalanceCents).toBe(500_000 - 9_750);
    // windowIncome não é inflado pelo estorno PENDING de +R$ 2,50
    expect(result.daily.availableForRestOfMonthCents).toBe(200_000);
  });

  it("Ressalvas Pacote 1 (#1 e #4): salário atrasado em 06/01 entra na janela e fatura publicada no Open Finance mantém desconto do pago no mês anterior", () => {
    const entries = [
      entry("2026-12-04", 510_239, { kind: "INCOME", description: "Salário dez", accountId: "chk-1" }),
      entry("2026-12-20", 726_905, {
        accountId: "card-itau",
        accountType: "CREDIT_CARD",
        invoiceRef: "2027-01",
        externalStatus: "POSTED",
        description: "Compras fatura jan",
      }),
    ];

    // Em 06/01 (salário esperado dia 4 atrasou 2 dias) com fatura publicada (total bruto 726.905, 400.000 pagos em dez)
    const publishedGross = spendingForecast({
      today: "2027-01-06",
      entries,
      commitments: [],
      expectedIncomeCents: 520_000,
      availableBalanceCents: 103_558,
      creditCardCycles: [{
        accountId: "card-itau",
        closingDay: 1,
        dueDay: 10,
        invoiceTotalCents: 726_905,
        invoiceRef: "2027-01",
        invoiceDueDate: "2027-01-10",
        paidCents: 400_000,
        paidBeforeMonthCents: 400_000,
        grossCycleCents: 726_905,
      }],
    });

    // Gasto projetado no mês permanece 326.905 (não salta para 726.905 ao publicar a fatura)
    expect(publishedGross.forecast.projectedExpenseCents).toBe(326_905);
    expect(publishedGross.reservedCommitmentsCents).toBe(326_905);
    // Renda esperada de 520.000 ainda entra no disponível em 06/01 -> 103.558 + 520.000 - 326.905 = 296.653
    expect(publishedGross.daily.availableForRestOfMonthCents).toBe(103_558 + 520_000 - 326_905);

    // Se a Pluggy devolver total líquido (326.905), também mantém 326.905 sem abater duas vezes
    const publishedNet = spendingForecast({
      today: "2027-01-06",
      entries,
      commitments: [],
      expectedIncomeCents: 520_000,
      availableBalanceCents: 103_558,
      creditCardCycles: [{
        accountId: "card-itau",
        closingDay: 1,
        dueDay: 10,
        invoiceTotalCents: 326_905,
        invoiceRef: "2027-01",
        invoiceDueDate: "2027-01-10",
        paidCents: 400_000,
        paidBeforeMonthCents: 400_000,
        grossCycleCents: 726_905,
      }],
    });
    expect(publishedNet.forecast.projectedExpenseCents).toBe(326_905);
    expect(publishedNet.reservedCommitmentsCents).toBe(326_905);
  });
});
