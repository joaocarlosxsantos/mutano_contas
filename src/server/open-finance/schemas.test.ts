import { afterEach, describe, expect, it } from "vitest";
import { decryptSecret, encryptSecret, secretFingerprint } from "./crypto";
import { amountToCents, hasPossibleCardPaymentMatch, isCardPayment, isCompatiblePluggyAccount, isSettled, linkOpenFinanceAccountSchema, periodExpenseCents, pluggyAccountSchema, pluggyTransactionSchema, shouldImportPluggyTransaction, transactionKind } from "./schemas";

const priorKey = process.env.APP_ENCRYPTION_KEY;
afterEach(() => { if (priorKey === undefined) delete process.env.APP_ENCRYPTION_KEY; else process.env.APP_ENCRYPTION_KEY = priorKey; });
function setKey() { process.env.APP_ENCRYPTION_KEY = Buffer.alloc(32, 7).toString("base64"); }

describe("Open Finance", () => {
  it("matches both item account types to the corresponding local account type", () => {
    expect(isCompatiblePluggyAccount("CHECKING", "BANK")).toBe(true);
    expect(isCompatiblePluggyAccount("CREDIT_CARD", "CREDIT")).toBe(true);
    expect(isCompatiblePluggyAccount("CHECKING", "CREDIT")).toBe(false);
    expect(isCompatiblePluggyAccount("CREDIT_CARD", "BANK")).toBe(false);
  });

  it("valida os campos do vínculo de conta em runtime", () => {
    const valid = { accountId: "a".repeat(26), connectionId: "b".repeat(26), externalAccountId: "external-123", mode: "integracao" as const };
    expect(linkOpenFinanceAccountSchema.safeParse(valid).success).toBe(true);
    expect(linkOpenFinanceAccountSchema.safeParse({ ...valid, accountId: "bad-id" }).success).toBe(false);
    expect(linkOpenFinanceAccountSchema.safeParse({ ...valid, connectionId: "" }).success).toBe(false);
    expect(linkOpenFinanceAccountSchema.safeParse({ ...valid, externalAccountId: "x".repeat(201) }).success).toBe(false);
    expect(linkOpenFinanceAccountSchema.safeParse({ ...valid, externalAccountId: null }).success).toBe(false);
    expect(linkOpenFinanceAccountSchema.safeParse({ ...valid, mode: "other" }).success).toBe(false);
    expect(linkOpenFinanceAccountSchema.safeParse({ ...valid, mode: "manual", externalAccountId: null }).success).toBe(true);
  });

  it("converte centavos com sinal, limite e moeda ausente", () => {
    expect(amountToCents(0)).toBe(0); expect(amountToCents(45.9)).toBe(4590);
    expect(amountToCents(-45.9)).toBe(-4590); expect(amountToCents(1.005)).toBe(101);
    expect(amountToCents(-1.005)).toBe(-101); expect(amountToCents(undefined)).toBeNull();
    expect(() => amountToCents(Number.POSITIVE_INFINITY)).toThrow();
    expect(() => amountToCents(20_000_000.01)).toThrow();
  });

  it("mapeia sinais documentados para conta e cartão", () => {
    expect(transactionKind("BANK", "DEBIT")).toBe("EXPENSE");
    expect(transactionKind("BANK", "CREDIT")).toBe("INCOME");
    expect(transactionKind("CREDIT", "DEBIT")).toBe("EXPENSE");
    expect(transactionKind("CREDIT", "CREDIT")).toBe("INCOME");
    expect(isCardPayment("CREDIT", { type: "CREDIT", operationType: "PAGAMENTO_FATURA" })).toBe(true);
    expect(isCardPayment("CREDIT", { type: "CREDIT", description: "PAGAMENTO COM SALDO" })).toBe(true);
    expect(isCardPayment("CREDIT", { type: "CREDIT", description: "ESTORNO UBER" })).toBe(false);
    expect(isCardPayment("CREDIT", { type: "CREDIT", description: "CASHBACK ITAU" })).toBe(false);
    expect(isCardPayment("BANK", { type: "DEBIT", operationType: "PAGAMENTO_FATURA" })).toBe(false);
    expect(isCardPayment("BANK", { type: "CREDIT", description: "PAGAMENTO COM SALDO" })).toBe(false);
    // Opção C abandonada: créditos de pagamento no cartão são importados (marcados isCardPayment=true)
    expect(shouldImportPluggyTransaction("CREDIT", { type: "CREDIT", operationType: "PAGAMENTO_FATURA" })).toBe(true);
    expect(shouldImportPluggyTransaction("CREDIT", { type: "CREDIT", description: "PAGAMENTO COM SALDO" })).toBe(true);
    expect(shouldImportPluggyTransaction("CREDIT", { type: "CREDIT", description: "ESTORNO UBER" })).toBe(true);
    expect(shouldImportPluggyTransaction("CREDIT", { type: "CREDIT", description: "CASHBACK ITAU" })).toBe(true);
    expect(shouldImportPluggyTransaction("BANK", { type: "DEBIT" })).toBe(true);
  });

  it("mantém PENDING fora de liquidados", () => {
    expect(isSettled("POSTED")).toBe(true); expect(isSettled("PENDING")).toBe(false);
  });

  it("compra em um mês e pagamento em outro não duplica despesa nos regimes cash/accrual", () => {
    const rows = [
      { month: "2026-01", kind: "EXPENSE" as const, amountCents: 10000, isCard: true, isCardPayment: false },
      { month: "2026-02", kind: "EXPENSE" as const, amountCents: 10000, isCard: false, isCardPayment: true },
    ];
    expect(periodExpenseCents(rows, "2026-01", "accrual")).toBe(10000);
    expect(periodExpenseCents(rows, "2026-01", "cash")).toBe(0);
    expect(periodExpenseCents(rows, "2026-02", "cash")).toBe(10000);
    expect(periodExpenseCents(rows, "2026-02", "accrual")).toBe(0);
  });

  it("sugere só por valor exato no mesmo mês, sem tocar em qualquer linha", () => {
    const purchase = [{ invoiceRef: "2026-01", totalAmountCents: 10000 }];
    expect(hasPossibleCardPaymentMatch({ date: "2026-01-27", amountCents: 10000, origin: "PLUGGY", isCardPayment: false }, purchase)).toBe(true);
    expect(hasPossibleCardPaymentMatch({ date: "2026-01-27", amountCents: 10000, origin: "CSV", isCardPayment: false }, purchase)).toBe(true);
    expect(hasPossibleCardPaymentMatch({ date: "2026-02-27", amountCents: 10000, origin: "PLUGGY", isCardPayment: false }, purchase)).toBe(false);
    expect(hasPossibleCardPaymentMatch({ date: "2026-01-27", amountCents: 10001, origin: "PLUGGY", isCardPayment: false }, purchase)).toBe(false);
    expect(hasPossibleCardPaymentMatch({ date: "2026-01-27", amountCents: 10000, origin: "PLUGGY", isCardPayment: true }, purchase)).toBe(false);
    expect(hasPossibleCardPaymentMatch({ date: "2026-01-27", amountCents: 10000, origin: "MANUAL", isCardPayment: false }, purchase)).toBe(false);
  });

  it("cifra com AAD, random IV e falha para adulteração/chave errada", () => {
    setKey();
    const envelope = encryptSecret("sensitive", "user-a", "clientSecret");
    expect(decryptSecret(envelope, "user-a", "clientSecret")).toBe("sensitive");
    expect(() => decryptSecret(envelope, "user-b", "clientSecret")).toThrow();
    expect(() => decryptSecret(`${envelope.slice(0, -2)}xx`, "user-a", "clientSecret")).toThrow();
    expect(encryptSecret("sensitive", "user-a", "clientSecret")).not.toBe(envelope);
    expect(secretFingerprint("item")).toBe(secretFingerprint("item"));
    process.env.APP_ENCRYPTION_KEY = Buffer.alloc(32, 8).toString("base64");
    expect(() => decryptSecret(envelope, "user-a", "clientSecret")).toThrow();
    process.env.APP_ENCRYPTION_KEY = "invalida";
    expect(() => encryptSecret("x", "user-a", "clientSecret")).toThrow();
  });

  it("aceita datas ISO sem offset em optionalCardDate e descarta datas inválidas", () => {
    const baseTx = {
      id: "tx-1",
      accountId: "acc-1",
      description: "LITE   *Vivo Anual01/12",
      date: "2026-12-02T12:00:00Z",
      amount: 40,
      currencyCode: "BRL",
      type: "DEBIT" as const,
      status: "PENDING" as const,
    };

    const naive = pluggyTransactionSchema.parse({
      ...baseTx,
      creditCardMetadata: {
        installmentNumber: 1,
        totalInstallments: 12,
        purchaseDate: "2026-12-02T00:00:00",
        billPostDate: "2026-12-02 15:30:00",
        billForecastDate: "2027-01",
      },
    });
    expect(naive.creditCardMetadata?.purchaseDate).toBe("2026-12-02T00:00:00");
    expect(naive.creditCardMetadata?.billPostDate).toBe("2026-12-02 15:30:00");
    expect(naive.creditCardMetadata?.billForecastDate).toBe("2027-01");

    const dateOnly = pluggyTransactionSchema.parse({
      ...baseTx,
      creditCardMetadata: { purchaseDate: "2026-12-02" },
    });
    expect(dateOnly.creditCardMetadata?.purchaseDate).toBe("2026-12-02");

    const invalidDate = pluggyTransactionSchema.parse({
      ...baseTx,
      creditCardMetadata: { purchaseDate: "2026-02-31T00:00:00", billPostDate: "invalida" },
    });
    expect(invalidDate.creditCardMetadata?.purchaseDate).toBeNull();
    expect(invalidDate.creditCardMetadata?.billPostDate).toBeNull();
  });

  it("lê creditData.balanceCloseDate e balanceDueDate no pluggyAccountSchema", () => {
    const parsed = pluggyAccountSchema.parse({
      id: "acc-card-1",
      itemId: "item-1",
      type: "CREDIT",
      currencyCode: "BRL",
      balance: 4297.63,
      creditData: {
        creditLimit: 10500,
        availableCreditLimit: 6202.37,
        balanceCloseDate: "2027-01-01T00:00:00",
        balanceDueDate: "2027-01-10T00:00:00Z",
      },
    });
    expect(parsed.creditData?.balanceCloseDate).toBe("2027-01-01T00:00:00");
    expect(parsed.creditData?.balanceDueDate).toBe("2027-01-10T00:00:00Z");

    const withNullClose = pluggyAccountSchema.parse({
      id: "acc-card-2",
      itemId: "item-1",
      type: "CREDIT",
      currencyCode: "BRL",
      creditData: {
        creditLimit: 5000,
        availableCreditLimit: 4000,
        balanceCloseDate: null,
        balanceDueDate: "2027-01-10",
      },
    });
    expect(withNullClose.creditData?.balanceCloseDate).toBeNull();
    expect(withNullClose.creditData?.balanceDueDate).toBe("2027-01-10");
  });
});
