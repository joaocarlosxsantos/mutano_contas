import { describe, expect, it } from "vitest";
import {
  buildFutureCardCommitments,
  emptyFutureCardCommitments,
  HIGH_COMMITMENT_INCOME_PCT,
  MAX_HORIZON_MONTHS,
  MAX_INSTALLMENT_TOTAL,
  normalizeInstallmentDescription,
  type CardInstallmentTxInput,
  type CardRecurringRuleInput,
} from "./card-installments";

function makeTx(overrides: Partial<CardInstallmentTxInput> = {}): CardInstallmentTxInput {
  return {
    id: "tx-1",
    accountId: "card-1",
    accountName: "Nubank",
    description: "Compra teste",
    amountCents: 10000,
    date: new Date("2026-11-10T12:00:00Z"),
    invoiceRef: "2026-12",
    installmentGroupId: null,
    installmentNumber: 1,
    installmentTotal: 3,
    origin: "MANUAL",
    closingDay: null,
    dueDay: null,
    ...overrides,
  };
}

function makeRule(overrides: Partial<CardRecurringRuleInput> = {}): CardRecurringRuleInput {
  return {
    id: "rule-1",
    accountId: "card-1",
    accountName: "Nubank",
    description: "Streaming",
    amountCents: 5000,
    dayOfMonth: 10,
    startYear: 2026,
    startMonth: 1,
    endYear: null,
    endMonth: null,
    closingDay: null,
    dueDay: null,
    ...overrides,
  };
}

describe("buildFutureCardCommitments", () => {
  it("retorna estrutura vazia em emptyFutureCardCommitments", () => {
    const empty = emptyFutureCardCommitments(500000);
    expect(empty).toEqual({
      months: [],
      activePlans: [],
      totalRemainingInstallmentsCents: 0,
      totalNext6MonthsCents: 0,
      peakMonthRef: null,
      peakMonthCents: 0,
      lastInstallmentRef: null,
      activePlanCount: 0,
      highCommitmentMonths: [],
      monthlyIncomeCents: 500000,
    });
  });

  it("trata virada de ano 2026-12 -> 2027-01 na janela futura", () => {
    const result = buildFutureCardCommitments({
      transactions: [],
      recurringRules: [],
      monthlyIncomeCents: 0,
      startRef: { year: 2026, month: 12 },
      horizonMonths: 3,
    });

    expect(result.months.map((m) => m.ref)).toEqual(["2027-01", "2027-02", "2027-03"]);
    expect(result.peakMonthRef).toBeNull();
    expect(result.peakMonthCents).toBe(0);
    expect(result.lastInstallmentRef).toBeNull();
  });

  it("soma parcelas manuais com installmentGroupId mês a mês e inclui parcelas além de 12 meses em remainingTotalCents", () => {
    // 18 parcelas de R$ 100,00: 1..3 passadas/atuais (2026-09..2026-11), 4..18 futuras (2026-12..2028-02)
    const txs: CardInstallmentTxInput[] = Array.from({ length: 18 }, (_, idx) => {
      const n = idx + 1;
      const totalMonths = 2026 * 12 + (9 - 1) + idx;
      const y = Math.floor(totalMonths / 12);
      const m = (totalMonths % 12) + 1;
      const ref = `${y}-${String(m).padStart(2, "0")}`;
      return makeTx({
        id: `tx-${n}`,
        installmentGroupId: "grp-notebook",
        installmentNumber: n,
        installmentTotal: 18,
        amountCents: 10000,
        invoiceRef: ref,
        description: `Notebook (${n}/18)`,
      });
    });

    const result = buildFutureCardCommitments({
      transactions: txs,
      recurringRules: [],
      monthlyIncomeCents: 0,
      startRef: { year: 2026, month: 11 },
    });

    expect(result.months).toHaveLength(12);
    expect(result.months[0].ref).toBe("2026-12");
    expect(result.months[0].installmentsCents).toBe(10000);
    expect(result.months[0].installmentCount).toBe(1);
    expect(result.months[11].ref).toBe("2027-11");
    expect(result.months[11].installmentsCents).toBe(10000);

    expect(result.activePlanCount).toBe(1);
    expect(result.totalRemainingInstallmentsCents).toBe(150000); // 15 futuras * 10000
    expect(result.totalNext6MonthsCents).toBe(60000);
    expect(result.lastInstallmentRef).toBe("2028-02");
    expect(result.activePlans[0]).toMatchObject({
      key: "group:grp-notebook",
      totalInstallments: 18,
      remainingInstallments: 15,
      currentInstallment: 3,
      installmentAmountCents: 10000,
      remainingTotalCents: 150000,
      lastInvoiceRef: "2028-02",
      projected: false,
    });
  });

  it("projeta parcelas Open Finance/Pluggy sem linhas futuras e deduplica descrições com sufixos 1/6, (2/6), PARC 02/06", () => {
    const txs: CardInstallmentTxInput[] = [
      makeTx({
        id: "pluggy-1",
        origin: "PLUGGY",
        installmentGroupId: null,
        description: "Loja XYZ 1/6",
        amountCents: 25000,
        invoiceRef: "2026-10",
        date: new Date("2026-10-05T12:00:00Z"),
        installmentNumber: 1,
        installmentTotal: 6,
      }),
      makeTx({
        id: "pluggy-2",
        origin: "PLUGGY",
        installmentGroupId: null,
        description: "Lôja  XYZ (2/6)",
        amountCents: 25000,
        invoiceRef: "2026-11",
        date: new Date("2026-11-05T12:00:00Z"),
        installmentNumber: 2,
        installmentTotal: 6,
      }),
      makeTx({
        id: "pluggy-dup",
        origin: "PLUGGY",
        installmentGroupId: null,
        description: "LOJA XYZ PARC 02/06",
        amountCents: 25000,
        invoiceRef: "2026-11",
        date: new Date("2026-11-05T12:00:00Z"),
        installmentNumber: 2,
        installmentTotal: 6,
      }),
    ];

    const result = buildFutureCardCommitments({
      transactions: txs,
      recurringRules: [],
      monthlyIncomeCents: 0,
      startRef: { year: 2026, month: 11 },
    });

    // Apenas 1 plano consolidado, projetando parcelas 3..6 para 2026-12..2027-03
    expect(result.activePlanCount).toBe(1);
    expect(result.activePlans[0]).toMatchObject({
      projected: true,
      currentInstallment: 2,
      totalInstallments: 6,
      remainingInstallments: 4,
      installmentAmountCents: 25000,
      remainingTotalCents: 100000,
      lastInvoiceRef: "2027-03",
    });
    expect(result.months.slice(0, 5).map((m) => [m.ref, m.installmentsCents])).toEqual([
      ["2026-12", 25000],
      ["2027-01", 25000],
      ["2027-02", 25000],
      ["2027-03", 25000],
      ["2027-04", 0],
    ]);
  });

  it("descarta compra sem installmentGroupId cujo latestRef é anterior a shiftMonth(startRef, -1)", () => {
    const oldTx = makeTx({
      id: "old-pluggy",
      origin: "PLUGGY",
      installmentGroupId: null,
      description: "Compra antiga 1/10",
      invoiceRef: "2026-09", // startRef = 2026-11, prevMonth = 2026-10 -> 2026-09 < 2026-10
      date: new Date("2026-09-05T12:00:00Z"),
      installmentNumber: 1,
      installmentTotal: 10,
    });
    const prevMonthTx = makeTx({
      id: "prev-pluggy",
      origin: "PLUGGY",
      installmentGroupId: null,
      description: "Compra mes anterior 2/4",
      invoiceRef: "2026-10", // == shiftMonth(2026-11, -1) -> mantida!
      date: new Date("2026-10-05T12:00:00Z"),
      installmentNumber: 2,
      installmentTotal: 4,
      amountCents: 15000,
    });

    const result = buildFutureCardCommitments({
      transactions: [oldTx, prevMonthTx],
      recurringRules: [],
      monthlyIncomeCents: 0,
      startRef: { year: 2026, month: 11 },
    });

    expect(result.activePlanCount).toBe(1);
    expect(result.activePlans[0].description).toBe("Compra mes anterior 2/4");
    // 3/4 cai em 2026-11 (não > 2026-11), 4/4 cai em 2026-12 (futuro)
    expect(result.activePlans[0].remainingInstallments).toBe(1);
    expect(result.activePlans[0].lastInvoiceRef).toBe("2026-12");
    expect(result.months[0].installmentsCents).toBe(15000);
  });

  it("aplica recorrências no cartão respeitando startYear/startMonth e endYear/endMonth", () => {
    const ruleLimited = makeRule({
      id: "rule-limited",
      amountCents: 8000,
      startYear: 2027,
      startMonth: 1,
      endYear: 2027,
      endMonth: 2,
    });
    const ruleOngoing = makeRule({
      id: "rule-ongoing",
      amountCents: 3000,
      startYear: 2026,
      startMonth: 6,
      endYear: null,
      endMonth: null,
    });

    const result = buildFutureCardCommitments({
      transactions: [],
      recurringRules: [ruleLimited, ruleOngoing],
      monthlyIncomeCents: 0,
      startRef: { year: 2026, month: 11 },
      horizonMonths: 5,
    });

    expect(result.months.map((m) => [m.ref, m.recurringCents])).toEqual([
      ["2026-12", 3000],
      ["2027-01", 11000],
      ["2027-02", 11000],
      ["2027-03", 3000],
      ["2027-04", 3000],
    ]);
  });

  it("identifica highCommitmentMonths quando comprometimento >= 30% da renda mensal", () => {
    const txs: CardInstallmentTxInput[] = [
      makeTx({
        id: "tx-a",
        installmentGroupId: "grp-a",
        invoiceRef: "2026-12",
        amountCents: 300000, // 30% de 1.000.000
        installmentNumber: 1,
        installmentTotal: 2,
      }),
      makeTx({
        id: "tx-b",
        installmentGroupId: "grp-a",
        invoiceRef: "2027-01",
        amountCents: 299000, // 29.9%
        installmentNumber: 2,
        installmentTotal: 2,
      }),
    ];

    const result = buildFutureCardCommitments({
      transactions: txs,
      recurringRules: [],
      monthlyIncomeCents: 1000000,
      startRef: { year: 2026, month: 11 },
      horizonMonths: 3,
    });

    expect(HIGH_COMMITMENT_INCOME_PCT).toBe(30);
    expect(result.months[0].incomeSharePct).toBe(30);
    expect(result.months[1].incomeSharePct).toBe(29.9);
    expect(result.highCommitmentMonths.map((m) => m.ref)).toEqual(["2026-12"]);
    expect(result.peakMonthRef).toBe("2026-12");
    expect(result.peakMonthCents).toBe(300000);
  });

  it("faz clamping de horizonMonths, rejeita installmentTotal > 60 e limita activePlans em 15 mantendo activePlanCount total", () => {
    const rejectedTx = makeTx({
      id: "too-long",
      installmentGroupId: null,
      invoiceRef: "2026-11",
      installmentNumber: 1,
      installmentTotal: MAX_INSTALLMENT_TOTAL + 1,
      amountCents: 999999,
    });

    // 18 grupos distintos
    const manyTxs: CardInstallmentTxInput[] = Array.from({ length: 18 }, (_, i) =>
      makeTx({
        id: `grp-tx-${i}`,
        installmentGroupId: `grp-${i}`,
        description: `Compra ${i}`,
        amountCents: (i + 1) * 1000,
        invoiceRef: "2026-12",
        installmentNumber: 2,
        installmentTotal: 2,
      }),
    );

    const clampedLow = buildFutureCardCommitments({
      transactions: [rejectedTx, ...manyTxs],
      recurringRules: [],
      monthlyIncomeCents: 0,
      startRef: { year: 2026, month: 11 },
      horizonMonths: 0,
    });
    expect(clampedLow.months).toHaveLength(1);

    const clampedHigh = buildFutureCardCommitments({
      transactions: [rejectedTx, ...manyTxs],
      recurringRules: [],
      monthlyIncomeCents: 0,
      startRef: { year: 2026, month: 11 },
      horizonMonths: 99,
    });
    expect(clampedHigh.months).toHaveLength(MAX_HORIZON_MONTHS);
    expect(clampedHigh.activePlanCount).toBe(18);
    expect(clampedHigh.activePlans).toHaveLength(15);
    // Maior remainingTotalCents primeiro (grp-17 = 18000)
    expect(clampedHigh.activePlans[0].remainingTotalCents).toBe(18000);
    // totalRemainingInstallmentsCents soma todos os 18 planos: (1+..+18)*1000 = 171000
    expect(clampedHigh.totalRemainingInstallmentsCents).toBe(171000);
  });

  it("Bug #3: contabiliza todas as 12 parcelas futuras Pluggy já persistidas (01/12..12/12 sem installmentGroupId) sem perder parcelas intermediárias nem 12/12", () => {
    const txs: CardInstallmentTxInput[] = Array.from({ length: 12 }, (_, idx) => {
      const k = idx + 1;
      const ref = `2027-${String(k).padStart(2, "0")}`;
      return makeTx({
        id: `pluggy-plan-${k}`,
        origin: "PLUGGY",
        installmentGroupId: null,
        description: `Plano Anual ${String(k).padStart(2, "0")}/12`,
        amountCents: 4000,
        invoiceRef: ref,
        date: new Date(`2026-12-02T12:00:00Z`),
        installmentNumber: k,
        installmentTotal: 12,
      });
    });

    const result = buildFutureCardCommitments({
      transactions: txs,
      recurringRules: [],
      monthlyIncomeCents: 0,
      startRef: { year: 2026, month: 12 },
    });

    expect(result.activePlanCount).toBe(1);
    expect(result.totalRemainingInstallmentsCents).toBe(48000);
    expect(result.lastInstallmentRef).toBe("2027-12");
    expect(result.activePlans[0]).toMatchObject({
      totalInstallments: 12,
      remainingInstallments: 12,
      installmentAmountCents: 4000,
      remainingTotalCents: 48000,
      lastInvoiceRef: "2027-12",
      projected: false,
    });
    expect(result.months.map((m) => [m.ref, m.installmentsCents, m.installmentCount])).toEqual(
      Array.from({ length: 12 }, (_, idx) => [`2027-${String(idx + 1).padStart(2, "0")}`, 4000, 1]),
    );
  });

  it("Bug #3: combina parcelas futuras Pluggy parcialmente persistidas (2/6..3/6) com projeção da cauda (4/6..6/6)", () => {
    const txs: CardInstallmentTxInput[] = [
      makeTx({
        id: "p-1",
        origin: "PLUGGY",
        installmentGroupId: null,
        description: "Notebook 1/6",
        amountCents: 30000,
        invoiceRef: "2026-12",
        date: new Date("2026-11-15T12:00:00Z"),
        installmentNumber: 1,
        installmentTotal: 6,
      }),
      makeTx({
        id: "p-2",
        origin: "PLUGGY",
        installmentGroupId: null,
        description: "Notebook 2/6",
        amountCents: 30000,
        invoiceRef: "2027-01",
        date: new Date("2026-12-15T12:00:00Z"),
        installmentNumber: 2,
        installmentTotal: 6,
      }),
      makeTx({
        id: "p-3",
        origin: "PLUGGY",
        installmentGroupId: null,
        description: "Notebook 3/6",
        amountCents: 30000,
        invoiceRef: "2027-02",
        date: new Date("2027-01-15T12:00:00Z"),
        installmentNumber: 3,
        installmentTotal: 6,
      }),
    ];

    const result = buildFutureCardCommitments({
      transactions: txs,
      recurringRules: [],
      monthlyIncomeCents: 0,
      startRef: { year: 2026, month: 12 },
      horizonMonths: 6,
    });

    expect(result.activePlanCount).toBe(1);
    expect(result.activePlans[0]).toMatchObject({
      currentInstallment: 1,
      totalInstallments: 6,
      remainingInstallments: 5,
      remainingTotalCents: 150000,
      lastInvoiceRef: "2027-05",
      projected: true,
    });
    expect(result.months.map((m) => [m.ref, m.installmentsCents])).toEqual([
      ["2027-01", 30000],
      ["2027-02", 30000],
      ["2027-03", 30000],
      ["2027-04", 30000],
      ["2027-05", 30000],
      ["2027-06", 0],
    ]);
  });

  it("Bug #3 (legado pré-resync): distribui parcelas futuras Pluggy empilhadas no mesmo invoiceRef sem subcontar nem acumular no mesmo mês", () => {
    const txs: CardInstallmentTxInput[] = Array.from({ length: 12 }, (_, idx) => {
      const k = idx + 1;
      return makeTx({
        id: `stacked-${k}`,
        origin: "PLUGGY",
        installmentGroupId: null,
        description: `Plano Empilhado ${String(k).padStart(2, "0")}/12`,
        amountCents: 4000,
        invoiceRef: "2027-01",
        date: new Date("2026-12-02T12:00:00Z"),
        installmentNumber: k,
        installmentTotal: 12,
      });
    });

    const result = buildFutureCardCommitments({
      transactions: txs,
      recurringRules: [],
      monthlyIncomeCents: 0,
      startRef: { year: 2026, month: 12 },
    });

    expect(result.activePlanCount).toBe(1);
    expect(result.totalRemainingInstallmentsCents).toBe(48000);
    expect(result.months.map((m) => [m.ref, m.installmentsCents])).toEqual(
      Array.from({ length: 12 }, (_, idx) => [`2027-${String(idx + 1).padStart(2, "0")}`, 4000]),
    );
  });

  it("normalizeInstallmentDescription remove sufixos colados do Itaú (Anual01/12, 11601/02) sem falsos positivos", () => {
    expect(normalizeInstallmentDescription("LITE   *Vivo Anual01/12", 1, 12)).toBe("lite *vivo anual");
    expect(normalizeInstallmentDescription("LITE   *Vivo Anual12/12", 12, 12)).toBe("lite *vivo anual");
    expect(normalizeInstallmentDescription("BELO HORIZONTE 11601/02", 1, 2)).toBe("belo horizonte 116");
    expect(normalizeInstallmentDescription("BELO HORIZONTE 11602/02", 2, 2)).toBe("belo horizonte 116");
    expect(normalizeInstallmentDescription("AIRBNB * HMNCJDFSA01/03", 1, 3)).toBe("airbnb * hmncjdfsa");
    expect(normalizeInstallmentDescription("MERCADOLIVRE*MERCA03/03", 3, 3)).toBe("mercadolivre*merca");
    expect(normalizeInstallmentDescription("LITE   *Vivo Anual01/12")).toBe("lite *vivo anual");
    // Sem metadados: não remove data (12/05) nem dígitos colados em número da loja
    expect(normalizeInstallmentDescription("LOJA 2026/2027")).toBe("loja 2026/2027");
    expect(normalizeInstallmentDescription("EVENTO12/05")).toBe("evento12/05");
    expect(normalizeInstallmentDescription("BELO HORIZONTE 11601/02")).toBe("belo horizonte 11601/02");
  });

  it("consolida Vivo 12x com sufixo colado Itaú (Anual01/12..12/12) em 1 único plano sem inflar comprometimento", () => {
    const txs: CardInstallmentTxInput[] = Array.from({ length: 12 }, (_, idx) => {
      const k = idx + 1;
      return makeTx({
        id: `vivo-${k}`,
        origin: "PLUGGY",
        installmentGroupId: null,
        description: `LITE   *Vivo Anual${String(k).padStart(2, "0")}/12`,
        amountCents: 4000,
        invoiceRef: `2027-${String(k).padStart(2, "0")}`,
        date: new Date("2026-12-02T12:00:00Z"),
        installmentNumber: k,
        installmentTotal: 12,
      });
    });

    const result = buildFutureCardCommitments({
      transactions: txs,
      recurringRules: [],
      monthlyIncomeCents: 0,
      startRef: { year: 2027, month: 1 },
    });

    expect(result.activePlanCount).toBe(1);
    expect(result.totalRemainingInstallmentsCents).toBe(44000);
    expect(result.activePlans[0]).toMatchObject({
      totalInstallments: 12,
      remainingInstallments: 11,
      remainingTotalCents: 44000,
      lastInvoiceRef: "2027-12",
      projected: false,
    });
  });

  it("agrupa parcelas com diferença de 1–2 centavos por arredondamento e mantém compras distintas separadas", () => {
    const txs: CardInstallmentTxInput[] = [
      // Airbnb 3x com 1 centavo a mais na 1ª parcela
      makeTx({
        id: "airbnb-1",
        origin: "PLUGGY",
        description: "AIRBNB * HMNCJDFSA01/03",
        amountCents: 22523,
        invoiceRef: "2026-12",
        date: new Date("2026-11-04T12:00:00Z"),
        installmentNumber: 1,
        installmentTotal: 3,
      }),
      makeTx({
        id: "airbnb-2",
        origin: "PLUGGY",
        description: "AIRBNB * HMNCJDFSA02/03",
        amountCents: 22522,
        invoiceRef: "2027-01",
        date: new Date("2026-12-04T12:00:00Z"),
        installmentNumber: 2,
        installmentTotal: 3,
      }),
      makeTx({
        id: "airbnb-3",
        origin: "PLUGGY",
        description: "AIRBNB * HMNCJDFSA03/03",
        amountCents: 22522,
        invoiceRef: "2027-02",
        date: new Date("2027-01-04T12:00:00Z"),
        installmentNumber: 3,
        installmentTotal: 3,
      }),
      // Outra compra no mesmo estabelecimento com mesmo total (3x) mas valor distinto -> plano separado
      makeTx({
        id: "airbnb-other-1",
        origin: "PLUGGY",
        description: "AIRBNB * HMNCJDFSA01/03",
        amountCents: 5000,
        invoiceRef: "2027-01",
        date: new Date("2026-12-10T12:00:00Z"),
        installmentNumber: 1,
        installmentTotal: 3,
      }),
    ];

    const result = buildFutureCardCommitments({
      transactions: txs,
      recurringRules: [],
      monthlyIncomeCents: 0,
      startRef: { year: 2027, month: 1 },
    });

    expect(result.activePlanCount).toBe(2);
    expect(result.totalRemainingInstallmentsCents).toBe(22522 + 10000);
    expect(result.months.slice(0, 3).map((m) => [m.ref, m.installmentsCents])).toEqual([
      ["2027-02", 22522 + 5000],
      ["2027-03", 5000],
      ["2027-04", 0],
    ]);
  });
});
