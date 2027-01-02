import { describe, expect, it } from "vitest";
import {
  buildCashFlowTimeline,
  summarizeCashFlowHorizon,
} from "./cash-flow-timeline";

describe("buildCashFlowTimeline", () => {
  it("acumula saldo diário com entradas e saídas agendadas", () => {
    const result = buildCashFlowTimeline({
      today: "2026-04-01",
      startingBalanceCents: 100_000,
      scheduledTransactions: [
        { date: "2026-04-01", description: "Café", amountCents: 5_000, kind: "EXPENSE" },
        { date: "2026-04-05", description: "Freela", amountCents: 50_000, kind: "INCOME" },
        { date: "2026-04-10", description: "Aluguel", amountCents: 80_000, kind: "EXPENSE" },
      ],
      recurringRules: [],
      bills: [],
      cardInvoices: [],
    });

    expect(result.points).toHaveLength(61);
    expect(result.points[0].date).toBe("2026-04-01");
    expect(result.points[0].balanceCents).toBe(95_000);
    expect(result.points[4].date).toBe("2026-04-05");
    expect(result.points[4].balanceCents).toBe(145_000);
    expect(result.points[9].date).toBe("2026-04-10");
    expect(result.points[9].balanceCents).toBe(65_000);
    expect(result.summary30.endingBalanceCents).toBe(65_000);
    expect(result.summary30.totalInflowsCents).toBe(50_000);
    expect(result.summary30.totalOutflowsCents).toBe(85_000);
    expect(result.summary30.hasNegativeDip).toBe(false);
    expect(result.eventCount).toBe(3);
  });

  it("detecta vale negativo no meio do mês antes do salário mesmo fechando positivo", () => {
    const result = buildCashFlowTimeline({
      today: "2026-04-01",
      startingBalanceCents: 50_000,
      scheduledTransactions: [],
      recurringRules: [
        {
          id: "r-rent",
          description: "Aluguel",
          amountCents: 120_000,
          kind: "EXPENSE",
          dayOfMonth: 5,
          startYear: 2026,
          startMonth: 1,
        },
        {
          id: "r-salary",
          description: "Salário",
          amountCents: 300_000,
          kind: "INCOME",
          dayOfMonth: 10,
          startYear: 2026,
          startMonth: 1,
        },
      ],
      bills: [],
      cardInvoices: [],
    });

    // 05/04: 50_000 - 120_000 = -70_000 (5 dias negativos: 05..09)
    expect(result.summary30.hasNegativeDip).toBe(true);
    expect(result.summary30.lowestPoint).toEqual({
      date: "2026-04-05",
      balanceCents: -70_000,
    });
    expect(result.summary30.daysBelowZero).toBe(5);
    // 10/04: -70_000 + 300_000 = 230_000
    expect(result.summary30.endingBalanceCents).toBe(230_000);
  });

  it("faz clamping de dia 31 em fevereiro (28 dias em ano não bissexto)", () => {
    const result = buildCashFlowTimeline({
      today: "2026-02-01",
      startingBalanceCents: 100_000,
      scheduledTransactions: [],
      recurringRules: [
        {
          id: "r-31",
          description: "Fechamento mensal",
          amountCents: 20_000,
          kind: "EXPENSE",
          dayOfMonth: 31,
          startYear: 2026,
          startMonth: 1,
        },
      ],
      bills: [],
      cardInvoices: [],
    });

    const feb28 = result.points.find((p) => p.date === "2026-02-28");
    const mar31 = result.points.find((p) => p.date === "2026-03-31");
    expect(feb28?.outflowsCents).toBe(20_000);
    expect(mar31?.outflowsCents).toBe(20_000);
  });

  it("deduplica recorrência já gerada no mês, conta já lançada e fatura com pagamento agendado próximo", () => {
    const result = buildCashFlowTimeline({
      today: "2026-04-05",
      startingBalanceCents: 200_000,
      scheduledTransactions: [
        // Recorrência já gerada no mês atual (antes de today)
        {
          date: "2026-04-02",
          description: "Salário",
          amountCents: 500_000,
          kind: "INCOME",
          recurringRuleId: "r-sal",
        },
        // Recorrência futura já gerada no mês atual
        {
          date: "2026-04-10",
          description: "Internet Fibra",
          amountCents: 12_000,
          kind: "EXPENSE",
          recurringRuleId: "r-net",
        },
        // Pagamento de cartão agendado próximo da fatura
        {
          date: "2026-04-14",
          description: "Pagamento Fatura Nubank",
          amountCents: 45_000,
          kind: "EXPENSE",
          isCardPayment: true,
        },
      ],
      recurringRules: [
        {
          id: "r-sal",
          description: "Salário",
          amountCents: 500_000,
          kind: "INCOME",
          dayOfMonth: 5,
          startYear: 2026,
          startMonth: 1,
        },
        {
          id: "r-net",
          description: "Internet Fibra",
          amountCents: 12_000,
          kind: "EXPENSE",
          dayOfMonth: 10,
          startYear: 2026,
          startMonth: 1,
        },
      ],
      bills: [
        // Mesmo nome normalizado e valor da recorrência no mês -> deve deduplicar
        { name: "  internet   fibra ", totalCents: 12_000, dueDay: 10, year: 2026, month: 4, paid: false },
        // Conta paga -> ignorar
        { name: "Água", totalCents: 8_000, dueDay: 12, year: 2026, month: 4, paid: true },
        // Conta não paga distinta -> incluir
        { name: "Energia", totalCents: 15_000, dueDay: 15, year: 2026, month: 4, paid: false },
      ],
      cardInvoices: [
        // Mesmo valor e dentro de ±5 dias do pagamento agendado (14 vs 16) -> ignorar
        { cardName: "Nubank", dueDate: "2026-04-16", remainingCents: 45_000 },
        // Fatura distinta sem pagamento agendado -> incluir
        { cardName: "Itaú", dueDate: "2026-04-20", remainingCents: 30_000 },
      ],
    });

    // Em abril: Internet (12k) + Pagamento Nubank (45k) + Energia (15k) + Itaú (30k) = 102k saídas
    // Salário de abril já foi gerado em 02/04 (antes de today=05/04), mas entra em 05/05!
    const apr10 = result.points.find((p) => p.date === "2026-04-10");
    expect(apr10?.outflowsCents).toBe(12_000);
    const apr16 = result.points.find((p) => p.date === "2026-04-16");
    expect(apr16?.outflowsCents).toBe(0);
    const apr20 = result.points.find((p) => p.date === "2026-04-20");
    expect(apr20?.outflowsCents).toBe(30_000);
    const may05 = result.points.find((p) => p.date === "2026-05-05");
    expect(may05?.inflowsCents).toBe(500_000);
  });

  it("corta corretamente entre 30 e 60 dias e limita até 5 eventos ordenados por maior valor", () => {
    const result = buildCashFlowTimeline({
      today: "2026-04-01",
      startingBalanceCents: 100_000,
      scheduledTransactions: [
        { date: "2026-04-02", description: "E1", amountCents: 1_000, kind: "EXPENSE" },
        { date: "2026-04-02", description: "E2", amountCents: 2_000, kind: "EXPENSE" },
        { date: "2026-04-02", description: "E3", amountCents: 3_000, kind: "EXPENSE" },
        { date: "2026-04-02", description: "E4", amountCents: 4_000, kind: "EXPENSE" },
        { date: "2026-04-02", description: "E5", amountCents: 5_000, kind: "EXPENSE" },
        { date: "2026-04-02", description: "E6", amountCents: 6_000, kind: "EXPENSE" },
        { date: "2026-05-20", description: "Bônus 60d", amountCents: 40_000, kind: "INCOME" },
      ],
      recurringRules: [],
      bills: [],
      cardInvoices: [],
    });

    const apr02 = result.points[1];
    expect(apr02.outflowsCents).toBe(21_000);
    expect(apr02.events).toHaveLength(5);
    expect(apr02.events.map((e) => e.label)).toEqual(["E6", "E5", "E4", "E3", "E2"]);

    expect(result.summary30.points).toHaveLength(31);
    expect(result.summary30.totalInflowsCents).toBe(0);
    expect(result.summary30.endingBalanceCents).toBe(79_000);

    expect(result.summary60.points).toHaveLength(61);
    expect(result.summary60.totalInflowsCents).toBe(40_000);
    expect(result.summary60.endingBalanceCents).toBe(119_000);

    const custom30 = summarizeCashFlowHorizon(result.points, 30);
    expect(custom30.endingBalanceCents).toBe(79_000);
  });

  it("abate pagamento parcial de fatura já realizado antes de hoje e agenda apenas o restante em aberto", () => {
    const result = buildCashFlowTimeline({
      today: "2026-04-10",
      startingBalanceCents: 500_000,
      scheduledTransactions: [
        {
          date: "2026-04-08",
          description: "Pagamento de fatura Latam Pass",
          amountCents: 400_000,
          kind: "EXPENSE",
          isCardPayment: true,
        },
      ],
      recurringRules: [],
      bills: [],
      cardInvoices: [
        { cardName: "Cartão Itaú", dueDate: "2026-04-20", remainingCents: 700_000 },
      ],
    });

    const dueDay = result.points.find((p) => p.date === "2026-04-20");
    // Fatura de R$ 7.000 com R$ 4.000 já pagos -> apenas R$ 3.000 restantes agendados no vencimento
    expect(dueDay?.outflowsCents).toBe(300_000);
    expect(result.summary30.endingBalanceCents).toBe(200_000);
  });

  it("Achado #2: não abate pagamento do Cartão B no Cartão A nem abate pagamento da fatura do mês anterior", () => {
    const result = buildCashFlowTimeline({
      today: "2027-01-03",
      startingBalanceCents: 1_000_000,
      scheduledTransactions: [
        // Pagamento do Cartão B (Itaú) em 02/01 não pode zerar o Cartão A (Nubank) nem descartar sobra
        {
          date: "2027-01-02",
          description: "Pagamento Fatura Itaú",
          amountCents: 500_000,
          kind: "EXPENSE",
          isCardPayment: true,
        },
        // Pagamento da fatura de dezembro em 15/12 não pode abater fatura de janeiro (05/01)
        {
          date: "2026-12-15",
          description: "Pagamento Fatura C6",
          amountCents: 400_000,
          kind: "EXPENSE",
          isCardPayment: true,
        },
      ],
      recurringRules: [],
      bills: [],
      cardInvoices: [
        { cardName: "Nubank", dueDate: "2027-01-10", remainingCents: 300_000 },
        { cardName: "Itaú", dueDate: "2027-01-15", remainingCents: 500_000 },
        { cardName: "C6", dueDate: "2027-01-05", remainingCents: 400_000 },
      ],
    });

    // Cartão A (Nubank) preservado integral em R$ 3.000
    expect(result.points.find((p) => p.date === "2027-01-10")?.outflowsCents).toBe(300_000);
    // Cartão B (Itaú) abatido integralmente para R$ 0
    expect(result.points.find((p) => p.date === "2027-01-15")?.outflowsCents).toBe(0);
    // Fatura C6 de 05/01 não sofre abatimento do pagamento de 15/12 -> continua R$ 4.000
    expect(result.points.find((p) => p.date === "2027-01-05")?.outflowsCents).toBe(400_000);
  });

  it("Achado #5: duas faturas consecutivas do mesmo cartão sem cardId compartilham identidade e abatem pagamento do próprio cartão", () => {
    const result = buildCashFlowTimeline({
      today: "2027-01-05",
      startingBalanceCents: 1_000_000,
      scheduledTransactions: [
        {
          date: "2027-01-08",
          description: "Pagamento Fatura Nubank",
          amountCents: 20_000,
          kind: "EXPENSE",
          isCardPayment: true,
        },
      ],
      recurringRules: [],
      bills: [],
      cardInvoices: [
        // Duas faturas consecutivas do Nubank sem cardId + uma do Itaú
        { cardName: "Nubank", dueDate: "2027-01-10", remainingCents: 50_000 },
        { cardName: "Nubank", dueDate: "2027-02-10", remainingCents: 40_000 },
        { cardName: "Itaú", dueDate: "2027-01-15", remainingCents: 30_000 },
      ],
    });

    // Fatura de janeiro do Nubank (50k - 20k = 30k); fevereiro do Nubank (40k) e Itaú (30k) intactas
    expect(result.points.find((p) => p.date === "2027-01-10")?.outflowsCents).toBe(30_000);
    expect(result.points.find((p) => p.date === "2027-02-10")?.outflowsCents).toBe(40_000);
    expect(result.points.find((p) => p.date === "2027-01-15")?.outflowsCents).toBe(30_000);
  });

  it("C2: projeta bills sem dueDay no fim do mês e inclui renda mensal esperada em 30d/60d sem duplicar receita já recebida ou regra recorrente", () => {
    const result = buildCashFlowTimeline({
      today: "2027-01-02",
      startingBalanceCents: 103_558,
      scheduledTransactions: [],
      recurringRules: [],
      bills: [
        { name: "Aluguel", totalCents: 202_208, dueDay: null, year: 2027, month: 1, paid: false },
        { name: "Condomínio", totalCents: 128_405, dueDay: null, year: 2027, month: 1, paid: false },
      ],
      cardInvoices: [
        { cardId: "card-itau", cardName: "Cartão Itaú", dueDate: "2027-01-10", remainingCents: 326_905, paidAlreadyDeducted: true },
        { cardId: "card-itau", cardName: "Cartão Itaú", dueDate: "2027-02-10", remainingCents: 60_368, paidAlreadyDeducted: true },
      ],
      expectedMonthlyIncomeCents: 520_000,
    });

    // Renda esperada cai em 05/01 e 05/02
    expect(result.points.find((p) => p.date === "2027-01-05")?.inflowsCents).toBe(520_000);
    expect(result.points.find((p) => p.date === "2027-02-05")?.inflowsCents).toBe(520_000);
    // Faturas 2027-01 e 2027-02
    expect(result.points.find((p) => p.date === "2027-01-10")?.outflowsCents).toBe(326_905);
    expect(result.points.find((p) => p.date === "2027-02-10")?.outflowsCents).toBe(60_368);
    // Contas sem dueDay projetadas no último dia do mês (31/01)
    expect(result.points.find((p) => p.date === "2027-01-31")?.outflowsCents).toBe(330_613);
    expect(result.summary30.totalInflowsCents).toBe(520_000);
    expect(result.summary30.totalOutflowsCents).toBe(326_905 + 330_613);
    expect(result.summary30.endingBalanceCents).toBe(103_558 + 520_000 - 326_905 - 330_613);
    expect(result.summary60.totalInflowsCents).toBe(1_040_000);
    expect(result.summary60.totalOutflowsCents).toBe(326_905 + 330_613 + 60_368);

    // Se o salário de janeiro já caiu em 01/01, não duplica em 05/01 (mas mantém 05/02)
    const afterSalary = buildCashFlowTimeline({
      today: "2027-01-02",
      startingBalanceCents: 623_558,
      scheduledTransactions: [
        { date: "2027-01-01", description: "Salário", amountCents: 520_000, kind: "INCOME" },
      ],
      recurringRules: [],
      bills: [],
      cardInvoices: [],
      expectedMonthlyIncomeCents: 520_000,
    });
    expect(afterSalary.points.find((p) => p.date === "2027-01-05")?.inflowsCents).toBe(0);
    expect(afterSalary.points.find((p) => p.date === "2027-02-05")?.inflowsCents).toBe(520_000);
  });

  it("Ressalvas Pacote 1 (#1 e #2): salário atrasado em 06/01 e regra de receita encerrada preservam renda esperada", () => {
    // Salário atrasado em 06/01 (esperado dia 5) ainda projeta em 06/01 e em 05/02
    const lateSalary = buildCashFlowTimeline({
      today: "2027-01-06",
      startingBalanceCents: 103_558,
      scheduledTransactions: [],
      recurringRules: [
        // Regra de receita encerrada em 06/2026 não deve anular a renda esperada de 2027
        {
          id: "rule-old-income",
          description: "Freela antigo",
          amountCents: 10_000,
          kind: "INCOME",
          dayOfMonth: 10,
          startYear: 2026,
          startMonth: 1,
          endYear: 2026,
          endMonth: 6,
        },
      ],
      bills: [],
      cardInvoices: [],
      expectedMonthlyIncomeCents: 520_000,
    });

    expect(lateSalary.points.find((p) => p.date === "2027-01-06")?.inflowsCents).toBe(520_000);
    expect(lateSalary.points.find((p) => p.date === "2027-02-05")?.inflowsCents).toBe(520_000);
    expect(lateSalary.summary30.totalInflowsCents).toBe(1_040_000);
    expect(lateSalary.summary60.totalInflowsCents).toBe(1_560_000);

    // Se o salário já caiu em 05/01, não duplica em 06/01 (mantém apenas 05/02 e 05/03 em 60d)
    const paidOnTime = buildCashFlowTimeline({
      today: "2027-01-06",
      startingBalanceCents: 623_558,
      scheduledTransactions: [
        { date: "2027-01-05", description: "Salário", amountCents: 520_000, kind: "INCOME" },
      ],
      recurringRules: [],
      bills: [],
      cardInvoices: [],
      expectedMonthlyIncomeCents: 520_000,
    });
    expect(paidOnTime.points.find((p) => p.date === "2027-01-06")?.inflowsCents).toBe(0);
    expect(paidOnTime.summary30.totalInflowsCents).toBe(520_000);
    expect(paidOnTime.summary60.totalInflowsCents).toBe(1_040_000);
  });
});
