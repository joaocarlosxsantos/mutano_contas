import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

const { getAccountsMock, getTransactionsMock } = vi.hoisted(() => ({
  getAccountsMock: vi.fn(),
  getTransactionsMock: vi.fn(),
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
});
