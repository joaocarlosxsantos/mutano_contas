import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

const { getAccountsMock, getTransactionsMock, loadCardPaymentCreditSignalsMock } = vi.hoisted(() => ({
  getAccountsMock: vi.fn(),
  getTransactionsMock: vi.fn(),
  loadCardPaymentCreditSignalsMock: vi.fn(),
}));

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), refresh: vi.fn(), replace: vi.fn() }),
  usePathname: () => "/lancamentos",
  useSearchParams: () => new URLSearchParams(),
}));
vi.mock("@/lib/auth", () => ({ requireUserId: async () => "user-1" }));
vi.mock("@/server/usage-profile", () => ({ getUsageProfile: async () => "MANUAL" }));
vi.mock("@/lib/i18n/server", () => ({ getLocale: async () => "pt-BR" }));
vi.mock("@/lib/i18n/context", () => ({ useLocale: () => "pt-BR" }));
vi.mock("@/components/usage-profile", () => ({ useUsageProfile: () => "MANUAL" }));
vi.mock("@/components/ui/confirm-dialog", () => ({ useConfirm: () => async () => false }));
vi.mock("@/server/open-finance/card-invoices", () => ({
  getCardInvoicesForMatching: async () => [],
}));
vi.mock("@/server/card-payments", () => ({
  loadCardPaymentCreditSignals: loadCardPaymentCreditSignalsMock,
}));
vi.mock("@/server/queries", () => ({
  getAccounts: getAccountsMock,
  getCategories: async () => [],
  getReceivablesByPerson: async () => [],
  getRecurringStatus: async () => ({ pending: [], pendingIncomeCents: 0, pendingExpenseCents: 0 }),
  getTransactionSplits: async () => new Map(),
  getTransactions: getTransactionsMock,
  getTransferCounterparts: async () => new Map(),
}));
vi.mock("@/db", () => ({ db: {} }));
vi.mock("@/server/actions/recurring", () => ({ generateRecurringTransactions: vi.fn() }));
vi.mock("@/server/actions/transactions", () => ({
  createTransaction: vi.fn(),
  createTransfer: vi.fn(),
  deleteTransaction: vi.fn(),
  setTransactionCategory: vi.fn(),
  setTransactionCardPayment: vi.fn(),
  setTransactionTransfer: vi.fn(),
}));
vi.mock("@/server/actions/open-finance", () => ({ deletePluggyTransaction: vi.fn() }));
vi.mock("@/server/actions/categorization", () => ({ recategorizeUncategorizedTransactions: vi.fn() }));
vi.mock("@/server/actions/splits", () => ({ clearTransactionSplit: vi.fn(), setTransactionSplit: vi.fn() }));
vi.mock("@/server/actions/edit-transaction", () => ({ editManualTransaction: vi.fn() }));

import TransactionsPage from "./page";

describe("TransactionsPage wiring of accountFinanceMode", () => {
  it("preserves edit button for archived manual accounts not returned by getAccounts and hides it for integrated accounts", async () => {
    // getAccounts only returns active accounts (archived manual account acc-archived is omitted).
    loadCardPaymentCreditSignalsMock.mockResolvedValue([]);
    getAccountsMock.mockResolvedValue([
      { id: "acc-integrated", name: "Banco Integrado", type: "CHECKING", financeMode: "integracao" },
    ]);

    getTransactionsMock.mockResolvedValue([
      {
        id: "tx-archived-manual",
        date: new Date("2026-12-10T12:00:00.000Z"),
        description: "Almoço arquivado",
        amountCents: 4500,
        kind: "EXPENSE",
        nature: "VARIABLE",
        notes: null,
        categoryId: null,
        categoryName: null,
        categoryColor: null,
        accountId: "acc-archived",
        accountName: "Carteira antiga",
        accountType: "CHECKING",
        accountFinanceMode: "manual",
        isTransfer: false,
        isCardPayment: false,
        transferGroupId: null,
        recurringRuleId: null,
        installmentGroupId: null,
        installmentNumber: null,
        installmentTotal: null,
        externalStatus: null,
        origin: "MANUAL",
      },
      {
        id: "tx-integrated",
        date: new Date("2026-12-10T12:00:00.000Z"),
        description: "Compra integrada",
        amountCents: 9900,
        kind: "EXPENSE",
        nature: "VARIABLE",
        notes: null,
        categoryId: null,
        categoryName: null,
        categoryColor: null,
        accountId: "acc-integrated",
        accountName: "Banco Integrado",
        accountType: "CHECKING",
        accountFinanceMode: "integracao",
        isTransfer: false,
        isCardPayment: false,
        transferGroupId: null,
        recurringRuleId: null,
        installmentGroupId: null,
        installmentNumber: null,
        installmentTotal: null,
        externalStatus: null,
        origin: "MANUAL",
      },
    ]);

    const element = await TransactionsPage({ searchParams: Promise.resolve({ m: "2026-12" }) });
    const html = renderToStaticMarkup(element);

    expect(html).toContain('aria-label="Editar Almoço arquivado"');
    expect(html).not.toContain('aria-label="Editar Compra integrada"');
  });

  it("exibe registro já existente PAGAMENTO COM SALDO como pagamento de fatura neutro (não Salário/receita) e sugere pagamento no débito bancário pareado", async () => {
    loadCardPaymentCreditSignalsMock.mockResolvedValue([
      {
        accountId: "acc-card",
        date: "2026-12-28",
        amountCents: 400_000,
        invoiceRef: "2027-01",
        externalId: "tx-card-legacy",
      },
    ]);
    getAccountsMock.mockResolvedValue([
      { id: "acc-bank", name: "Itaú", type: "CHECKING", financeMode: "integracao" },
      { id: "acc-card", name: "Cartão Itaú", type: "CREDIT_CARD", financeMode: "integracao" },
    ]);

    getTransactionsMock.mockResolvedValue([
      {
        id: "tx-card-legacy",
        date: new Date("2026-12-28T12:00:00.000Z"),
        description: "PAGAMENTO COM SALDO",
        amountCents: 400_000,
        kind: "INCOME",
        nature: "FIXED",
        notes: null,
        categoryId: "cat-salary",
        categoryName: "Salário",
        categoryColor: "#16a34a",
        accountId: "acc-card",
        accountName: "Cartão Itaú",
        accountType: "CREDIT_CARD",
        accountFinanceMode: "integracao",
        isTransfer: false,
        isCardPayment: false,
        transferGroupId: null,
        recurringRuleId: null,
        installmentGroupId: null,
        installmentNumber: null,
        installmentTotal: null,
        externalStatus: "PENDING",
        origin: "PLUGGY",
      },
      {
        id: "tx-bank-partial",
        date: new Date("2026-12-28T12:00:00.000Z"),
        description: "Pagamento de fatura Fatura Paga Latam Pass I",
        amountCents: 400_000,
        kind: "EXPENSE",
        nature: "VARIABLE",
        notes: null,
        categoryId: "cat-bill",
        categoryName: "Fatura Cartão",
        categoryColor: "#ef4444",
        accountId: "acc-bank",
        accountName: "Itaú",
        accountType: "CHECKING",
        accountFinanceMode: "integracao",
        isTransfer: false,
        isCardPayment: false,
        transferGroupId: null,
        recurringRuleId: null,
        installmentGroupId: null,
        installmentNumber: null,
        installmentTotal: null,
        externalStatus: "POSTED",
        origin: "PLUGGY",
      },
      {
        id: "tx-card-refund",
        date: new Date("2026-12-27T12:00:00.000Z"),
        description: "ESTORNO UBER",
        amountCents: 15_000,
        kind: "INCOME",
        nature: "VARIABLE",
        notes: null,
        categoryId: "cat-extra",
        categoryName: "Renda extra",
        categoryColor: "#2563eb",
        accountId: "acc-card",
        accountName: "Cartão Itaú",
        accountType: "CREDIT_CARD",
        accountFinanceMode: "integracao",
        isTransfer: false,
        isCardPayment: false,
        transferGroupId: null,
        recurringRuleId: null,
        installmentGroupId: null,
        installmentNumber: null,
        installmentTotal: null,
        externalStatus: "POSTED",
        origin: "PLUGGY",
      },
    ]);

    const element = await TransactionsPage({ searchParams: Promise.resolve({ m: "2026-12" }) });
    const html = renderToStaticMarkup(element);

    // PAGAMENTO COM SALDO aparece como pagamento de fatura (não como Salário/receita)
    expect(html).toContain("PAGAMENTO COM SALDO");
    expect(html).toContain("pagamento de fatura");
    expect(html).not.toContain(">Salário<");
    // Débito bancário pareado recebe sugestão mesmo fora da janela da fatura
    expect(html).toContain("possível pagamento de fatura");
    // Estorno no cartão continua como antes (não marcado como pagamento de fatura)
    expect(html).toContain("ESTORNO UBER");
    expect(html).toContain("Renda extra");
  });

  it("Achado #4 (re-revisão): expande busca de cardPaymentSignals em ±5 dias nas bordas do mês para parear virada de mês (31/12 ↔ 02/01)", async () => {
    loadCardPaymentCreditSignalsMock.mockClear();
    loadCardPaymentCreditSignalsMock.mockResolvedValue([
      {
        accountId: "acc-card",
        date: "2027-01-02",
        amountCents: 400_000,
        invoiceRef: "2027-01",
        externalId: "card-credit-jan2",
      },
    ]);
    getAccountsMock.mockResolvedValue([
      { id: "acc-bank", name: "Nubank", type: "CHECKING", financeMode: "integracao" },
    ]);
    getTransactionsMock.mockResolvedValue([
      {
        id: "tx-bank-dec31",
        date: new Date("2026-12-31T12:00:00.000Z"),
        description: "Pagamento de fatura Fatura Paga Latam Pass I",
        amountCents: 400_000,
        kind: "EXPENSE",
        nature: "VARIABLE",
        notes: null,
        categoryId: null,
        categoryName: null,
        categoryColor: null,
        accountId: "acc-bank",
        accountName: "Nubank",
        accountType: "CHECKING",
        accountFinanceMode: "integracao",
        isTransfer: false,
        isCardPayment: false,
        transferGroupId: null,
        recurringRuleId: null,
        installmentGroupId: null,
        installmentNumber: null,
        installmentTotal: null,
        externalStatus: "POSTED",
        origin: "PLUGGY",
      },
    ]);

    const element = await TransactionsPage({ searchParams: Promise.resolve({ m: "2026-12" }) });
    const html = renderToStaticMarkup(element);

    expect(loadCardPaymentCreditSignalsMock).toHaveBeenCalledWith(
      "user-1",
      new Date("2026-11-26T00:00:00.000Z"),
      new Date("2027-01-05T23:59:59.999Z"),
      expect.anything(),
    );
    expect(html).toContain("possível pagamento de fatura");
  });
});
