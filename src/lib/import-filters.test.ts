import { test } from "vitest";
import assert from "node:assert/strict";
import {
  computeCardInvoicePaidCents,
  effectiveRemainingInvoiceCents,
  isBankInvoicePaymentDescription,
  isCardInvoicePaymentTransaction,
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

test("reconhece débito automático de fatura e isInvoicePaymentLine na descrição bancária", () => {
  assert.equal(isBankInvoicePaymentDescription("DEBITO AUTOMATICO FATURA"), true);
  assert.equal(isBankInvoicePaymentDescription("DEB AUT FATURA"), true);
  assert.equal(isBankInvoicePaymentDescription("PAGAMENTO ON LINE"), true);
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
