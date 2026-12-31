import { test } from "vitest";
import assert from "node:assert/strict";
import {
  computeCardInvoicePaidCents,
  effectiveRemainingInvoiceCents,
  isBankInvoicePaymentDescription,
  isCardInvoicePaymentTransaction,
  isCardStatementPaymentConfirmationRow,
  isDateInInvoicePaymentWindow,
  isInvoicePaymentLine,
  isRefundOrCashbackDescription,
  matchBankDebitToCardPaymentCredit,
  matchCardPaymentDebit,
} from "./import-filters";

test("reconhece variações comuns de confirmação de pagamento da fatura", () => {
  assert.equal(isInvoicePaymentLine("PAGAMENTO ON LINE"), true);
  assert.equal(isInvoicePaymentLine("Pagamento On-line"), true);
  assert.equal(isInvoicePaymentLine("PAGAMENTO ONLINE"), true);
  assert.equal(isInvoicePaymentLine("Pagamento Efetuado"), true);
  assert.equal(isInvoicePaymentLine("PGTO ONLINE  DEBITO EM CC"), true);
});

test("não reconhece compra comum, mesmo com valor parecido", () => {
  assert.equal(isInvoicePaymentLine("LOJAS RENNER FL 153"), false);
  assert.equal(isInvoicePaymentLine("IFOOD LANCHONETE"), false);
});

test("não reconhece 'pagamento' como parte do meio da descrição", () => {
  assert.equal(isInvoicePaymentLine("LOJA PAGAMENTO DIGITAL LTDA"), false);
});

const INVOICE = { dueDate: "2026-11-10", totalAmountCents: 150_000 };

test("reconhece descrição forte de pagamento de fatura no débito bancário", () => {
  assert.equal(isBankInvoicePaymentDescription("PAGAMENTO FATURA CARTAO"), true);
  assert.equal(isBankInvoicePaymentDescription("Pgto cartao de credito"), true);
  assert.equal(isBankInvoicePaymentDescription("PIX JOAO"), false);
  assert.equal(isBankInvoicePaymentDescription("LOJA PAGAMENTO DIGITAL LTDA"), false);
});

test("débito com valor exato, descrição forte e vencimento na janela é exact", () => {
  assert.equal(matchCardPaymentDebit({ date: "2026-11-10", amountCents: 150_000, description: "PAGAMENTO FATURA" }, [INVOICE]), "exact");
});

test("débito dentro de ±1% com descrição forte (±5d) é só suggested", () => {
  assert.equal(matchCardPaymentDebit({ date: "2026-11-11", amountCents: 151_000, description: "PGTO CARTAO" }, [INVOICE]), "suggested");
});

test("débito exato com descrição forte a 5 dias do vencimento é exact", () => {
  assert.equal(matchCardPaymentDebit({ date: "2026-11-15", amountCents: 150_000, description: "PAGAMENTO FATURA" }, [INVOICE]), "exact");
});

test("data inválida não casa", () => {
  assert.equal(matchCardPaymentDebit({ date: "2026-13-45", amountCents: 150_000, description: "PAGAMENTO FATURA" }, [INVOICE]), "none");
});

test("reconhece débito automático de fatura no banco e rejeita prefixos genéricos sem fatura/cartão (Achado #1)", () => {
  assert.equal(isBankInvoicePaymentDescription("DEBITO AUTOMATICO FATURA"), true);
  assert.equal(isBankInvoicePaymentDescription("DEB AUT FATURA"), true);
  assert.equal(isBankInvoicePaymentDescription("Pagamento de fatura Fatura Paga Latam Pass I"), true);
  assert.equal(isBankInvoicePaymentDescription("QUALQUER COISA", "PAGAMENTO_FATURA"), true);
  // Prefixos genéricos NÃO valem no lado bancário
  assert.equal(isBankInvoicePaymentDescription("PAGAMENTO ON LINE"), false);
  assert.equal(isBankInvoicePaymentDescription("PAGAMENTO PIX ALUGUEL"), false);
  assert.equal(isBankInvoicePaymentDescription("PAGAMENTO EFETUADO BOLETO"), false);
  assert.equal(isBankInvoicePaymentDescription("PAGAMENTO ONLINE NETFLIX"), false);
  assert.equal(isBankInvoicePaymentDescription("PAGAMENTO DEBITO AUT ENEL"), false);
  assert.equal(isBankInvoicePaymentDescription("PAGAMENTO RECEBIDO EMPRESA XYZ"), false);
  assert.equal(isBankInvoicePaymentDescription("PAGAMENTO VIA PIX DENTISTA"), false);
  assert.equal(isBankInvoicePaymentDescription("PIX JOAO"), false);
  assert.equal(isBankInvoicePaymentDescription("TED MARIA"), false);
  assert.equal(isBankInvoicePaymentDescription("BOLETO CONDOMINIO"), false);
});

test("valor exato com descrição fraca (PIX JOAO) é só suggested", () => {
  assert.equal(matchCardPaymentDebit({ date: "2026-11-10", amountCents: 150_000, description: "PIX JOAO" }, [INVOICE]), "suggested");
});

test("pagamento parcial com descrição forte é suggested", () => {
  assert.equal(matchCardPaymentDebit({ date: "2026-11-10", amountCents: 50_000, description: "PAGAMENTO FATURA CARTAO" }, [INVOICE]), "suggested");
});

test("vencimento a 6 dias de distância não casa", () => {
  assert.equal(matchCardPaymentDebit({ date: "2026-11-16", amountCents: 150_000, description: "PAGAMENTO FATURA" }, [INVOICE]), "none");
});

test("descrição comum com valor diferente não casa", () => {
  assert.equal(matchCardPaymentDebit({ date: "2026-11-10", amountCents: 50_000, description: "SUPERMERCADO" }, [INVOICE]), "none");
});

test("reconhece PAGAMENTO COM SALDO e variações de pagamento parcial sem confundir com estorno/cashback", () => {
  assert.equal(isInvoicePaymentLine("PAGAMENTO COM SALDO"), true);
  assert.equal(isInvoicePaymentLine("Pagamento Parcial Fatura"), true);
  assert.equal(isInvoicePaymentLine("PGTO COM SALDO"), true);
  assert.equal(isBankInvoicePaymentDescription("Pagamento de fatura Fatura Paga Latam Pass I"), true);

  assert.equal(isRefundOrCashbackDescription("ESTORNO UBER"), true);
  assert.equal(isRefundOrCashbackDescription("CASHBACK ITAU"), true);
  assert.equal(isInvoicePaymentLine("ESTORNO UBER"), false);
  assert.equal(isInvoicePaymentLine("ESTORNO PAGAMENTO"), false);
  assert.equal(isInvoicePaymentLine("CASHBACK ITAU"), false);
  assert.equal(isInvoicePaymentLine("CASHBACK FATURA"), false);
  assert.equal(isInvoicePaymentLine("REEMBOLSO AMAZON"), false);

  assert.equal(isCardInvoicePaymentTransaction({ accountType: "CREDIT_CARD", kind: "INCOME", description: "PAGAMENTO COM SALDO" }), true);
  assert.equal(isCardInvoicePaymentTransaction({ accountType: "CREDIT_CARD", kind: "INCOME", description: "ESTORNO UBER" }), false);
  assert.equal(isCardInvoicePaymentTransaction({ accountType: "CREDIT_CARD", kind: "INCOME", description: "CASHBACK ITAU" }), false);
  assert.equal(isCardInvoicePaymentTransaction({ accountType: "CHECKING", kind: "INCOME", description: "PAGAMENTO COM SALDO" }), false);
});

test("pareia débito bancário parcial com crédito correspondente no cartão e deduz sem duplicar", () => {
  const signal = matchBankDebitToCardPaymentCredit(
    { date: "2026-12-28", amountCents: 400_000, description: "Pagamento de fatura Fatura Paga Latam Pass I" },
    [{ accountId: "card-itau", date: "2026-12-29", amountCents: 400_000, invoiceRef: "2027-01" }],
  );
  assert.deepEqual(signal, { accountId: "card-itau", date: "2026-12-29", amountCents: 400_000, invoiceRef: "2027-01" });

  // Estorno no cartão ou PIX sem descrição forte não pareiam
  assert.equal(
    matchBankDebitToCardPaymentCredit(
      { date: "2026-12-28", amountCents: 400_000, description: "PIX JOAO" },
      [{ accountId: "card-itau", date: "2026-12-29", amountCents: 400_000, invoiceRef: "2027-01" }],
    ),
    null,
  );

  // Pagamento parcial: dois lados do mesmo pagamento de R$ 4.000 em fatura de R$ 7.000 -> R$ 3.000 em aberto
  const target = { cardId: "card-itau", cardName: "Cartão Itaú", institution: "Itaú", invoiceRef: "2027-01", dueDate: "2027-01-05" };
  const partialPaid = computeCardInvoicePaidCents(
    target,
    [
      { accountId: "card-itau", accountType: "CREDIT_CARD", kind: "INCOME", amountCents: 400_000, date: "2026-12-29", description: "PAGAMENTO COM SALDO", isCardPayment: false, isTransfer: false, invoiceRef: "2027-01", externalStatus: "PENDING" },
      { accountId: "chk-itau", accountType: "CHECKING", kind: "EXPENSE", amountCents: 400_000, date: "2026-12-28", description: "Pagamento de fatura Fatura Paga Latam Pass I", isCardPayment: false, isTransfer: false, invoiceRef: null, externalStatus: "POSTED" },
      { accountId: "card-itau", accountType: "CREDIT_CARD", kind: "INCOME", amountCents: 15_000, date: "2026-12-27", description: "ESTORNO UBER", isCardPayment: false, isTransfer: false, invoiceRef: "2027-01", externalStatus: "POSTED" },
      { accountId: "card-itau", accountType: "CREDIT_CARD", kind: "INCOME", amountCents: 5_000, date: "2026-12-27", description: "CASHBACK ITAU", isCardPayment: false, isTransfer: false, invoiceRef: "2027-01", externalStatus: "POSTED" },
    ],
    { cardCount: 1 },
  );
  assert.equal(partialPaid, 400_000);
  assert.equal(effectiveRemainingInvoiceCents(700_000, partialPaid), 300_000);

  // Pagamento total (R$ 4.000 + R$ 3.000) zera a fatura em aberto
  const fullPaid = computeCardInvoicePaidCents(
    target,
    [
      { accountId: "chk-itau", accountType: "CHECKING", kind: "EXPENSE", amountCents: 400_000, date: "2026-12-28", description: "Pagamento de fatura Latam Pass", isCardPayment: true, isTransfer: false },
      { accountId: "chk-itau", accountType: "CHECKING", kind: "EXPENSE", amountCents: 300_000, date: "2027-01-04", description: "Pagamento de fatura Latam Pass", isCardPayment: true, isTransfer: false },
    ],
    { cardCount: 1 },
  );
  assert.equal(fullPaid, 700_000);
  assert.equal(effectiveRemainingInvoiceCents(700_000, fullPaid), 0);
});

test("Achado #1 cenário 3 e #3: fonte primária é o crédito no cartão (sem abatimento duplo e funciona com 2+ cartões / co-branded)", () => {
  const itau = { cardId: "card-itau", cardName: "Cartão Itaú", institution: "Itaú", invoiceRef: "2027-01", dueDate: "2027-01-05" };
  const nubank = { cardId: "card-nu", cardName: "Nubank", institution: "Nubank", invoiceRef: "2027-01", dueDate: "2027-01-10" };
  const allCards = [itau, nubank];

  // Fatura R$ 7.000, pagamento parcial R$ 1.000 (crédito no cartão + débito real) + débito comum "PAGAMENTO PIX ALUGUEL" R$ 1.000
  const candidates = [
    { accountId: "chk-itau", accountType: "CHECKING", kind: "EXPENSE", amountCents: 100_000, date: "2026-12-28", description: "PAGAMENTO PIX ALUGUEL", isCardPayment: false, isTransfer: false },
    { accountId: "chk-itau", accountType: "CHECKING", kind: "EXPENSE", amountCents: 100_000, date: "2026-12-28", description: "Pagamento de fatura Fatura Paga Latam Pass I", isCardPayment: true, isTransfer: false },
    { accountId: "card-itau", accountType: "CREDIT_CARD", kind: "INCOME", amountCents: 100_000, date: "2026-12-28", description: "PAGAMENTO COM SALDO", isCardPayment: true, isTransfer: false, invoiceRef: "2027-01" },
  ];

  // Nunca soma os dois lados nem o Pix de aluguel -> exatamente R$ 1.000 no Itaú e R$ 0 no Nubank
  assert.equal(computeCardInvoicePaidCents(itau, candidates, { cardCount: 2, allCards }), 100_000);
  assert.equal(computeCardInvoicePaidCents(nubank, candidates, { cardCount: 2, allCards }), 0);

  // Dois cartões do mesmo banco (Itaú): vínculo exato por accountId do crédito no cartão
  const itau2 = { cardId: "card-itau-2", cardName: "Cartão Itaú Personalité", institution: "Itaú", invoiceRef: "2027-01", dueDate: "2027-01-05" };
  assert.equal(computeCardInvoicePaidCents(itau, candidates, { cardCount: 2, allCards: [itau, itau2] }), 100_000);
  assert.equal(computeCardInvoicePaidCents(itau2, candidates, { cardCount: 2, allCards: [itau, itau2] }), 0);

  // Fallback bancário quando não há crédito no cartão suporta bancos de 2 letras (C6, XP, BB) por palavra inteira
  const c6 = { cardId: "card-c6", cardName: "Cartão C6", institution: "C6", invoiceRef: "2027-01", dueDate: "2027-01-05" };
  const xp = { cardId: "card-xp", cardName: "Cartão XP", institution: "XP", invoiceRef: "2027-01", dueDate: "2027-01-05" };
  const bankOnly = [
    { accountId: "chk", accountType: "CHECKING", kind: "EXPENSE", amountCents: 250_000, date: "2027-01-03", description: "Pagamento fatura C6", isCardPayment: true, isTransfer: false },
  ];
  assert.equal(computeCardInvoicePaidCents(c6, bankOnly, { cardCount: 2, allCards: [c6, xp] }), 250_000);
  assert.equal(computeCardInvoicePaidCents(xp, bankOnly, { cardCount: 2, allCards: [c6, xp] }), 0);
});

test("Achado #4: guarda conservadora nunca abate duas vezes de total já líquido da Pluggy", () => {
  // Pluggy retornou líquido R$ 3.000 após pagamento antecipado de R$ 4.000 sobre R$ 7.000 em compras
  assert.equal(effectiveRemainingInvoiceCents(300_000, 400_000, 700_000), 300_000);
  // Pluggy retornou bruto R$ 7.000 com R$ 7.000 em compras e R$ 4.000 pagos -> R$ 3.000
  assert.equal(effectiveRemainingInvoiceCents(700_000, 400_000, 700_000), 300_000);
  // Pluggy já refletiu 1º pagamento de R$ 4.000 (total R$ 3.000), mas 2º pagamento de R$ 1.000 ainda não refletiu
  assert.equal(effectiveRemainingInvoiceCents(300_000, 500_000, 700_000), 200_000);
  // Sem histórico local de compras do ciclo (grossCycleCents = 0 / null): aplica abatimento padrão
  assert.equal(effectiveRemainingInvoiceCents(700_000, 400_000, 0), 300_000);
  assert.equal(effectiveRemainingInvoiceCents(700_000, 400_000, null), 300_000);
});

test("Achado #5: janela do ciclo real não abate pagamento atrasado da fatura anterior na fatura seguinte", () => {
  // Cartão closingDay=25, dueDay=5. Fatura de fevereiro (2027-02-05) paga em atraso em 2027-02-11 (6 dias depois).
  const marchTarget = {
    cardId: "card-1",
    cardName: "Cartão Itaú",
    institution: "Itaú",
    invoiceRef: "2027-03",
    dueDate: "2027-03-05",
    periodStart: "2027-01-26",
    closesOn: "2027-02-25",
  };
  const febLatePayment = [
    { accountId: "chk-1", accountType: "CHECKING", kind: "EXPENSE", amountCents: 500_000, date: "2027-02-11", description: "Pagamento fatura Itau", isCardPayment: true, isTransfer: false },
  ];
  assert.equal(computeCardInvoicePaidCents(marchTarget, febLatePayment, { cardCount: 1 }), 0);

  // Mês de 31 dias: fatura de março (2027-03-05) paga 9 dias atrasada em 2027-03-14 não abate de abril (2027-04-05)
  const aprilTarget = {
    cardId: "card-1",
    invoiceRef: "2027-04",
    dueDate: "2027-04-05",
    periodStart: "2027-02-26",
    closesOn: "2027-03-25",
  };
  const marLatePayment = [
    { accountId: "chk-1", accountType: "CHECKING", kind: "EXPENSE", amountCents: 500_000, date: "2027-03-14", description: "Pagamento fatura Itau", isCardPayment: true, isTransfer: false },
  ];
  assert.equal(computeCardInvoicePaidCents(aprilTarget, marLatePayment, { cardCount: 1 }), 0);

  // Crédito no cartão com invoiceRef explícito da fatura anterior ("2027-02") nunca abate de "2027-03"
  const cardCreditPrevRef = [
    { accountId: "card-1", accountType: "CREDIT_CARD", kind: "INCOME", amountCents: 500_000, date: "2027-02-20", description: "PAGAMENTO COM SALDO", isCardPayment: true, isTransfer: false, invoiceRef: "2027-02" },
  ];
  assert.equal(computeCardInvoicePaidCents(marchTarget, cardCreditPrevRef, { cardCount: 1 }), 0);

  // Sem dueDate e sem periodStart/closesOn: não cai em date.startsWith("2027-03") pegando pagamento do dia 03
  assert.equal(
    computeCardInvoicePaidCents(
      { cardId: "card-1", invoiceRef: "2027-03", dueDate: null },
      [{ accountId: "chk-1", accountType: "CHECKING", kind: "EXPENSE", amountCents: 500_000, date: "2027-03-03", description: "Pagamento fatura", isCardPayment: true, isTransfer: false }],
      { cardCount: 1 },
    ),
    0,
  );
});

test("Achado #9: matchBankDebitToCardPaymentCredit consome crédito 1-para-1 quando usedIndexes é passado", () => {
  const credits = [{ accountId: "card-itau", date: "2026-12-28", amountCents: 50_000, invoiceRef: "2027-01" }];
  const used = new Set<number>();

  const first = matchBankDebitToCardPaymentCredit(
    { date: "2026-12-28", amountCents: 50_000, description: "Pagamento de fatura Itau" },
    credits,
    used,
  );
  const second = matchBankDebitToCardPaymentCredit(
    { date: "2026-12-28", amountCents: 50_000, description: "Pagamento de fatura Itau" },
    credits,
    used,
  );

  assert.notEqual(first, null);
  assert.equal(second, null);
});

test("Achado #1 (import CSV/OFX de cartão): descarta confirmação de pagamento (INCOME >= 0) mas preserva compra Pix no Crédito (EXPENSE < 0)", () => {
  assert.equal(
    isCardStatementPaymentConfirmationRow({ amountCents: -25_000, description: "Pagamento via Pix - Dentista" }),
    false,
  );
  assert.equal(
    isCardStatementPaymentConfirmationRow({ amountCents: 400_000, description: "PAGAMENTO COM SALDO" }),
    true,
  );
  assert.equal(
    isCardStatementPaymentConfirmationRow({ amountCents: 15_000, description: "ESTORNO UBER" }),
    false,
  );
});

test("Achado #10: não trata crédito promocional/isenção genérico ('CREDITO DE FATURA') como pagamento", () => {
  assert.equal(isInvoicePaymentLine("CREDITO DE FATURA - ANUIDADE"), false);
  assert.equal(isInvoicePaymentLine("CREDITO FATURA CAMPANHA"), false);
  assert.equal(isInvoicePaymentLine("CREDITO DE PAGAMENTO"), true);
  assert.equal(isInvoicePaymentLine("RECEBIMENTO DE PAGAMENTO"), true);
  assert.equal(isInvoicePaymentLine("BAIXA DE FATURA"), true);
  assert.equal(isInvoicePaymentLine("QUITACAO FATURA"), true);
});

test("Achado #2 (re-revisão): janelas de pagamento nunca se sobrepõem quando closingDay >= dueDay", () => {
  // closingDay = 25, dueDay = 20: 2027-01 vence 20/01 (lookahead até 25/01), 2027-02 fecha 25/01 e vence 20/02
  const jan2520 = {
    cardId: "card-1",
    invoiceRef: "2027-01",
    dueDate: "2027-01-20",
    periodStart: "2026-11-26",
    closesOn: "2026-12-25",
  };
  const feb2520 = {
    cardId: "card-1",
    invoiceRef: "2027-02",
    dueDate: "2027-02-20",
    periodStart: "2026-12-26",
    closesOn: "2027-01-25",
  };
  assert.equal(isDateInInvoicePaymentWindow("2027-01-25", jan2520), true);
  assert.equal(isDateInInvoicePaymentWindow("2027-01-25", feb2520), false);
  assert.equal(isDateInInvoicePaymentWindow("2027-01-26", jan2520), false);
  assert.equal(isDateInInvoicePaymentWindow("2027-01-26", feb2520), true);

  const payJan25 = [
    { accountId: "chk-1", accountType: "CHECKING", kind: "EXPENSE", amountCents: 200_000, date: "2027-01-25", description: "Pagamento fatura", isCardPayment: true, isTransfer: false },
  ];
  assert.equal(computeCardInvoicePaidCents(jan2520, payJan25, { cardCount: 1 }), 200_000);
  assert.equal(computeCardInvoicePaidCents(feb2520, payJan25, { cardCount: 1 }), 0);

  // closingDay = 10, dueDay = 10: pagamento em dia em 2027-01-10 pertence só a 2027-01 e nunca abate 2027-02
  const jan1010 = {
    cardId: "card-1",
    invoiceRef: "2027-01",
    dueDate: "2027-01-10",
    periodStart: "2026-11-11",
    closesOn: "2026-12-10",
  };
  const feb1010 = {
    cardId: "card-1",
    invoiceRef: "2027-02",
    dueDate: "2027-02-10",
    periodStart: "2026-12-11",
    closesOn: "2027-01-10",
  };
  assert.equal(isDateInInvoicePaymentWindow("2027-01-10", jan1010), true);
  assert.equal(isDateInInvoicePaymentWindow("2027-01-10", feb1010), false);
  assert.equal(isDateInInvoicePaymentWindow("2027-01-15", jan1010), true);
  assert.equal(isDateInInvoicePaymentWindow("2027-01-15", feb1010), false);
  assert.equal(isDateInInvoicePaymentWindow("2027-01-16", jan1010), false);
  assert.equal(isDateInInvoicePaymentWindow("2027-01-16", feb1010), true);

  const payOnTime = [
    { accountId: "chk-1", accountType: "CHECKING", kind: "EXPENSE", amountCents: 300_000, date: "2027-01-10", description: "Pagamento fatura", isCardPayment: true, isTransfer: false },
  ];
  assert.equal(computeCardInvoicePaidCents(jan1010, payOnTime, { cardCount: 1 }), 300_000);
  assert.equal(computeCardInvoicePaidCents(feb1010, payOnTime, { cardCount: 1 }), 0);
});

test("Bug #2/#3: crédito com invoiceRef da fatura N+1 pago em <= prevDue (fatura anterior) não infla paidCents da fatura N+1", () => {
  const dec2026 = {
    cardId: "card-1",
    cardName: "Cartão Itaú",
    institution: "Itaú",
    invoiceRef: "2026-12",
    dueDate: "2026-12-10",
    periodStart: "2026-11-01",
    closesOn: "2026-11-30",
  };

  // Pagamento da fatura 2026-11 em 04/11 (antes do vencimento 10/11) gravado com invoiceRef 2026-12
  assert.equal(isDateInInvoicePaymentWindow("2026-11-04", dec2026, "2026-12"), false);
  assert.equal(isDateInInvoicePaymentWindow("2026-11-10", dec2026, "2026-12"), false);
  // Pagamentos antecipados / no ciclo da fatura 2026-12 (após 10/11) continuam válidos
  assert.equal(isDateInInvoicePaymentWindow("2026-11-25", dec2026, "2026-12"), true);
  assert.equal(isDateInInvoicePaymentWindow("2026-12-03", dec2026, "2026-12"), true);

  const paid = computeCardInvoicePaidCents(
    dec2026,
    [
      { accountId: "card-1", accountType: "CREDIT_CARD", kind: "INCOME", amountCents: 195_825, date: "2026-11-04", description: "PAGAMENTO COM SALDO", isCardPayment: true, isTransfer: false, invoiceRef: "2026-12" },
      { accountId: "card-1", accountType: "CREDIT_CARD", kind: "INCOME", amountCents: 465_309, date: "2026-11-25", description: "PAGAMENTO COM SALDO", isCardPayment: true, isTransfer: false, invoiceRef: "2026-12" },
      { accountId: "card-1", accountType: "CREDIT_CARD", kind: "INCOME", amountCents: 141_717, date: "2026-12-03", description: "PAGAMENTO COM SALDO", isCardPayment: true, isTransfer: false, invoiceRef: "2026-12" },
    ],
    { cardCount: 1 },
  );
  assert.equal(paid, 607_026);
});
