import { test } from "vitest";
import assert from "node:assert/strict";
import { isBankInvoicePaymentDescription, isInvoicePaymentLine, matchCardPaymentDebit } from "./import-filters";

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
