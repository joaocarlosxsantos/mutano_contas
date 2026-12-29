import { describe, expect, it, vi } from "vitest";
import { PgDialect } from "drizzle-orm/pg-core";
import type { SQL } from "drizzle-orm";
import {
  isBankInvoicePaymentDescription,
  isInvoicePaymentLine,
  isRefundOrCashbackDescription,
  matchBankDebitToCardPaymentCredit,
} from "@/lib/import-filters";
import {
  BANK_INVOICE_PAYMENT_PG_RE,
  CARD_PAYMENT_DESC_PG_RE,
  loadCardPaymentCreditSignals,
  PG_ACCENTED_CHARS,
  PG_UNACCENTED_CHARS,
  REFUND_OR_CASHBACK_PG_RE,
} from "./card-payments";

/**
 * Simula exatamente a expressão SQL `normalizeDescriptionSql` em PostgreSQL:
 * `btrim(regexp_replace(translate(lower(x), PG_ACCENTED_CHARS, PG_UNACCENTED_CHARS), '[^a-z0-9]+', ' ', 'g'))`
 */
function simulatePgNormalize(input: string): string {
  const lower = input.toLowerCase();
  const map = new Map<string, string>();
  for (let i = 0; i < PG_ACCENTED_CHARS.length; i++) {
    map.set(PG_ACCENTED_CHARS[i]!, PG_UNACCENTED_CHARS[i]!);
  }
  let translated = "";
  for (const ch of lower) {
    translated += map.get(ch) ?? ch;
  }
  return translated.replace(/[^a-z0-9]+/g, " ").trim();
}

/** Converte `\m` / `\M` (limites de palavra POSIX do PostgreSQL) para `\b` em JS. */
function compilePgPosixAsJs(pgPattern: string): RegExp {
  return new RegExp(pgPattern.replaceAll("\\m", "\\b").replaceAll("\\M", "\\b"));
}

const pgRefundRe = compilePgPosixAsJs(REFUND_OR_CASHBACK_PG_RE);
const pgCardPaymentRe = compilePgPosixAsJs(CARD_PAYMENT_DESC_PG_RE);
const pgBankPaymentRe = compilePgPosixAsJs(BANK_INVOICE_PAYMENT_PG_RE);

function simulatePgIsRefund(description: string): boolean {
  const n = simulatePgNormalize(description);
  return Boolean(n) && pgRefundRe.test(n);
}

function simulatePgIsCardPaymentLine(description: string): boolean {
  const n = simulatePgNormalize(description);
  if (!n || pgRefundRe.test(n)) return false;
  return pgCardPaymentRe.test(n);
}

function simulatePgIsBankInvoicePayment(description: string): boolean {
  const n = simulatePgNormalize(description);
  if (!n || pgRefundRe.test(n)) return false;
  return pgBankPaymentRe.test(n);
}

describe("Paridade SQL (PostgreSQL) x TS para padrões de pagamento de fatura (Achado #8)", () => {
  const samples = [
    // Pontuação, separadores e prefixos com hífen/barra/underscore
    "- PAGAMENTO COM SALDO",
    "PAGAMENTO-EFETUADO",
    "PAGAMENTO/FATURA",
    "PAGAMENTO ON_LINE",
    "Pagamento On-line",
    "PAGAMENTO ONLINE",
    "PAGAMENTO COM SALDO",
    // Simetria pagamento / pgto / pagto
    "PGTO SALDO",
    "PAGTO EM CONTA",
    "PGTO PIX",
    "PAGTO VIA PIX",
    "PGTO DEBITO AUT",
    "PAGTO DEB AUT",
    "PGTO BOLETO FATURA",
    "PGTO COM SALDO",
    "PAGAMENTO RECEBIDO",
    // Acentos maiúsculos e minúsculos
    "QUITAÇÃO DA FATURA",
    "Liquidação de fatura",
    "CRÉDITO DE PAGAMENTO",
    "DÉBITO AUTOMÁTICO FATURA",
    "DEB AUT DA FATURA",
    "Pagamento de fatura Fatura Paga Latam Pass I",
    // Estornos / cashback com underscore e pontuação (não podem virar pagamento)
    "ESTORNO_LOJA PAGAMENTO FATURA",
    "ESTORNO UBER",
    "CASHBACK ITAU",
    "CASHBACK_FATURA",
    "DEVOLUÇÃO PAGAMENTO",
    "BONIFICAÇÃO FATURA",
    "DESCONTO PAGAMENTO FATURA",
    // Crédito promocional de fatura (Achado #10)
    "CREDITO DE FATURA - ANUIDADE",
    "CREDITO FATURA CAMPANHA",
    "CRÉDITO DE FATURA PROMOÇÃO",
    // Despesas/receitas bancárias genéricas (Achado #1 e #7)
    "PAGAMENTO PIX ALUGUEL",
    "PAGAMENTO EFETUADO BOLETO",
    "PAGAMENTO ONLINE NETFLIX",
    "PAGAMENTO DEBITO AUT ENEL",
    "PAGAMENTO RECEBIDO EMPRESA XYZ",
    "PAGAMENTO VIA PIX DENTISTA",
    // Compras comuns
    "LOJAS RENNER FL 153",
    "IFOOD LANCHONETE",
    "LOJA PAGAMENTO DIGITAL LTDA",
    "",
    "   ---   ",
  ];

  it("mantém 100% de paridade entre SQL normalizado e TS em isRefundOrCashbackDescription", () => {
    for (const sample of samples) {
      expect(simulatePgIsRefund(sample), `refund parity for "${sample}"`).toBe(
        isRefundOrCashbackDescription(sample),
      );
    }
  });

  it("mantém 100% de paridade entre SQL normalizado e TS em isInvoicePaymentLine (lado cartão)", () => {
    for (const sample of samples) {
      expect(simulatePgIsCardPaymentLine(sample), `card payment parity for "${sample}"`).toBe(
        isInvoicePaymentLine(sample),
      );
    }
  });

  it("mantém 100% de paridade entre SQL normalizado e TS em isBankInvoicePaymentDescription (lado banco)", () => {
    for (const sample of samples) {
      expect(simulatePgIsBankInvoicePayment(sample), `bank payment parity for "${sample}"`).toBe(
        isBankInvoicePaymentDescription(sample),
      );
    }
  });

  it("casos críticos de pontuação, simetria pgto/pagto, underscore em estorno e crédito promocional", () => {
    expect(simulatePgIsCardPaymentLine("- PAGAMENTO COM SALDO")).toBe(true);
    expect(simulatePgIsCardPaymentLine("PAGAMENTO-EFETUADO")).toBe(true);
    expect(simulatePgIsCardPaymentLine("PAGAMENTO/FATURA")).toBe(true);
    expect(simulatePgIsCardPaymentLine("PAGAMENTO ON_LINE")).toBe(true);
    expect(simulatePgIsCardPaymentLine("PGTO SALDO")).toBe(true);
    expect(simulatePgIsCardPaymentLine("PAGTO EM CONTA")).toBe(true);
    expect(simulatePgIsCardPaymentLine("PGTO PIX")).toBe(true);
    expect(simulatePgIsCardPaymentLine("ESTORNO_LOJA PAGAMENTO FATURA")).toBe(false);
    expect(simulatePgIsCardPaymentLine("CREDITO DE FATURA - ANUIDADE")).toBe(false);
    expect(simulatePgIsCardPaymentLine("CREDITO FATURA CAMPANHA")).toBe(false);
    expect(simulatePgIsCardPaymentLine("CREDITO DE PAGAMENTO")).toBe(true);
    expect(simulatePgIsBankInvoicePayment("PAGAMENTO PIX ALUGUEL")).toBe(false);
    expect(simulatePgIsBankInvoicePayment("PAGAMENTO EFETUADO BOLETO")).toBe(false);
    expect(simulatePgIsBankInvoicePayment("PAGAMENTO ONLINE NETFLIX")).toBe(false);
    expect(simulatePgIsBankInvoicePayment("Pagamento de fatura Fatura Paga Latam Pass I")).toBe(true);
  });

  it("Achado #4: loadCardPaymentCreditSignals escopa por userId em accounts/transactions e suporta pareamento na virada do mês (±5 dias)", async () => {
    const capturedJoin: SQL[] = [];
    const capturedWhere: SQL[] = [];
    const fakeConn = {
      select: vi.fn().mockImplementation(() => {
        const chain = {
          from: () => chain,
          innerJoin: (_t: unknown, onCond: SQL) => {
            capturedJoin.push(onCond);
            return chain;
          },
          where: (cond: SQL) => {
            capturedWhere.push(cond);
            return Promise.resolve([
              {
                accountId: "card-itau",
                date: new Date("2027-01-02T12:00:00Z"),
                amountCents: 400_000,
                invoiceRef: "2027-01",
                externalId: "pluggy-card-credit-1",
              },
            ]);
          },
        };
        return chain;
      }),
    };

    // Janela expandida de dezembro/2026 com ±5 dias nas bordas (26/11 .. 05/01)
    const signals = await loadCardPaymentCreditSignals(
      "user-42",
      new Date("2026-11-26T00:00:00.000Z"),
      new Date("2027-01-05T23:59:59.999Z"),
      fakeConn as unknown as Parameters<typeof loadCardPaymentCreditSignals>[3],
    );

    expect(signals).toEqual([
      {
        accountId: "card-itau",
        date: "2027-01-02",
        amountCents: 400_000,
        invoiceRef: "2027-01",
        externalId: "pluggy-card-credit-1",
      },
    ]);

    const dialect = new PgDialect();
    expect(dialect.sqlToQuery(capturedJoin[0]!).params).toContain("user-42");
    const compiledWhere = dialect.sqlToQuery(capturedWhere[0]!);
    expect(compiledWhere.params).toContain("user-42");
    expect(compiledWhere.params).toContain("CREDIT_CARD");
    expect(compiledWhere.params).toContain("INCOME");
    expect(compiledWhere.sql).toContain('"transactions"."is_card_payment" = true');

    // Débito bancário em 31/12/2026 casa com crédito no cartão em 02/01/2027
    const matched = matchBankDebitToCardPaymentCredit(
      { date: "2026-12-31", amountCents: 400_000, description: "Pagamento de fatura Fatura Paga Latam Pass I" },
      signals,
    );
    expect(matched).not.toBeNull();
    expect(matched?.accountId).toBe("card-itau");
  });
});
