import { createElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

const state = vi.hoisted(() => ({ locale: "pt-BR" as "pt-BR" | "en" }));

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }),
  usePathname: () => "/lancamentos",
}));
vi.mock("@/lib/i18n/context", () => ({ useLocale: () => state.locale }));
vi.mock("@/components/usage-profile", () => ({ useUsageProfile: () => "MANUAL" }));
vi.mock("@/components/ui/confirm-dialog", () => ({ useConfirm: () => async () => false }));
vi.mock("@/server/actions/transactions", () => ({
  deleteTransaction: vi.fn(),
  setTransactionCategory: vi.fn(),
  setTransactionCardPayment: vi.fn(),
  setTransactionTransfer: vi.fn(),
}));
vi.mock("@/server/actions/open-finance", () => ({ deletePluggyTransaction: vi.fn() }));
vi.mock("@/server/actions/categorization", () => ({ recategorizeUncategorizedTransactions: vi.fn() }));
vi.mock("@/server/actions/splits", () => ({ clearTransactionSplit: vi.fn(), setTransactionSplit: vi.fn() }));
vi.mock("@/server/actions/edit-transaction", () => ({ editManualTransaction: vi.fn() }));

import { SplitDialog } from "./split-dialog";
import { TransactionList, canEditTransaction, formatUndoMessage } from "./transaction-list";
import { PrivacyValuesContext } from "@/components/privacy-values";
import { getActivityDict } from "@/lib/i18n/dictionaries/activity";
import type { PlainTransaction } from "./types";

const EXPENSE: PlainTransaction = {
  id: "tx-1",
  description: "Jantar",
  amountCents: 12000,
  kind: "EXPENSE",
  nature: "VARIABLE",
  date: "2026-12-01",
  accountId: "acc-1",
  accountName: "Nubank",
  accountFinanceMode: "manual",
  accountType: "CHECKING",
  isCard: false,
  categoryId: null,
  categoryName: null,
  categoryColor: null,
  isTransfer: false,
  transferGroupId: null,
  transferRoute: null,
  isCardPayment: false,
  possibleCardPayment: false,
  installmentNumber: null,
  installmentTotal: null,
  installmentGroupId: null,
  notes: null,
  recurringRuleId: null,
  origin: "MANUAL",
  externalStatus: null,
  splits: [],
  myShareCents: 12000,
};

describe("TransactionList & SplitDialog", () => {
  it("renders split action button in PT-BR and EN and SplitDialog opens as a dialog", () => {
    state.locale = "pt-BR";
    const listPt = renderToStaticMarkup(
      createElement(TransactionList, {
        transactions: [EXPENSE],
        categories: [],
        accounts: [],
      }),
    );
    expect(listPt).toContain('aria-label="Dividir Jantar"');

    const splitPt = renderToStaticMarkup(
      createElement(SplitDialog, {
        isOpen: true,
        onClose: () => {},
        transaction: EXPENSE,
      }),
    );
    expect(splitPt).toContain("<dialog");
    expect(splitPt).toContain("Dividir despesa");

    state.locale = "en";
    const listEn = renderToStaticMarkup(
      createElement(TransactionList, {
        transactions: [EXPENSE],
        categories: [],
        accounts: [],
      }),
    );
    expect(listEn).toContain('aria-label="Split Jantar"');

    const splitEn = renderToStaticMarkup(
      createElement(SplitDialog, {
        isOpen: true,
        onClose: () => {},
        transaction: EXPENSE,
      }),
    );
    expect(splitEn).toContain("<dialog");
    expect(splitEn).toContain("Split expense");
  });

  it("does not intercept rowActions clicks with onClickCapture inside the details sheet", () => {
    const source = readFileSync(
      resolve(process.cwd(), "src/app/(app)/lancamentos/transaction-list.tsx"),
      "utf8",
    );
    expect(source).not.toContain("onClickCapture");
  });

  it("renders recategorize button with cursor-pointer, handles zero updates and errors, and refreshes on update", () => {
    state.locale = "pt-BR";
    const listPt = renderToStaticMarkup(
      createElement(TransactionList, {
        transactions: [EXPENSE],
        categories: [],
        accounts: [],
      }),
    );
    expect(listPt).toContain("Categorizar não categorizados");
    expect(listPt).toContain("cursor-pointer");

    state.locale = "en";
    const listEn = renderToStaticMarkup(
      createElement(TransactionList, {
        transactions: [EXPENSE],
        categories: [],
        accounts: [],
      }),
    );
    expect(listEn).toContain("Categorize uncategorized");

    const ptDict = getActivityDict("pt-BR");
    const enDict = getActivityDict("en");
    const zeroKey = "Nenhum lançamento novo pôde ser categorizado automaticamente; escolha a categoria de 1 deles para o sistema aprender." as const;
    expect(ptDict[zeroKey]).toBe(zeroKey);
    expect(enDict[zeroKey]).toBe("No new transactions could be categorized automatically; choose a category for 1 of them so the system can learn.");

    const source = readFileSync(
      resolve(process.cwd(), "src/app/(app)/lancamentos/transaction-list.tsx"),
      "utf8",
    );
    expect(source).toContain("router.refresh()");
    expect(source).toContain("try {");
    expect(source).toContain("catch {");
  });

  it("hides card purchase, day total, split share and split tooltip values when privacy mode is enabled", () => {
    const withPrivacy = (hidden: boolean, child: ReactNode) =>
      createElement(
        PrivacyValuesContext.Provider,
        { value: { hidden, hydrated: true, toggle: () => {}, setHidden: () => {} } },
        child,
      );

    const cardSplitTx: PlainTransaction = {
      ...EXPENSE,
      id: "tx-card-split",
      description: "Restaurante",
      amountCents: 45678,
      accountName: "Cartão XP",
      accountType: "CREDIT_CARD",
      isCard: true,
      splits: [{ id: "sp-1", name: "Ana", phone: null, amountCents: 12345 }],
      myShareCents: 33333,
    };

    state.locale = "pt-BR";
    const visibleHtml = renderToStaticMarkup(
      withPrivacy(
        false,
        createElement(TransactionList, {
          transactions: [cardSplitTx],
          categories: [],
          accounts: [],
        }),
      ),
    );
    expect(visibleHtml).toContain("456,78");
    expect(visibleHtml).toContain("333,33");
    expect(visibleHtml).toContain('title="Ana: R$\u00a0123,45"');
    expect(visibleHtml).not.toContain('data-masked="true"');

    const hiddenHtml = renderToStaticMarkup(
      withPrivacy(
        true,
        createElement(TransactionList, {
          transactions: [cardSplitTx],
          categories: [],
          accounts: [],
        }),
      ),
    );
    expect(hiddenHtml).toContain('data-sensitive-value="true"');
    expect(hiddenHtml).toContain('data-masked="true"');
    expect(hiddenHtml).toContain("Valor oculto");
    expect(hiddenHtml).toContain('title="Dividido com 1 pessoa(s). Clique para editar"');
    expect(hiddenHtml).not.toContain("456,78");
    expect(hiddenHtml).not.toContain("333,33");
    expect(hiddenHtml).not.toContain("123,45");

    state.locale = "en";
    const hiddenEn = renderToStaticMarkup(
      withPrivacy(
        true,
        createElement(TransactionList, {
          transactions: [cardSplitTx],
          categories: [],
          accounts: [],
        }),
      ),
    );
    expect(hiddenEn).toContain("Hidden value");
    expect(hiddenEn).toContain('title="Split with 1 person(s). Click to edit"');
    expect(hiddenEn).not.toContain("456.78");
    expect(hiddenEn).not.toContain("333.33");
    expect(hiddenEn).not.toContain("123.45");
  });

  it("renders a labeled mobile edit button only for editable manual rows (not PLUGGY, imported, or paired transfers)", () => {
    const pluggyTx: PlainTransaction = {
      ...EXPENSE,
      id: "tx-pluggy",
      description: "Uber",
      origin: "PLUGGY",
    };
    const csvTx: PlainTransaction = {
      ...EXPENSE,
      id: "tx-csv",
      description: "Extrato CSV",
      origin: "CSV",
    };
    const pairedTransferTx: PlainTransaction = {
      ...EXPENSE,
      id: "tx-transfer",
      description: "Transferência",
      origin: "MANUAL",
      isTransfer: true,
      transferGroupId: "grp-1",
    };

    state.locale = "pt-BR";
    const ptHtml = renderToStaticMarkup(
      createElement(TransactionList, {
        transactions: [EXPENSE, pluggyTx, csvTx, pairedTransferTx],
        categories: [],
        accounts: [],
      }),
    );
    expect(ptHtml).toContain('aria-label="Editar Jantar"');
    expect(ptHtml).toContain(">Editar</span>");
    expect(ptHtml).not.toContain('aria-label="Editar Uber"');
    expect(ptHtml).not.toContain('aria-label="Editar Extrato CSV"');
    expect(ptHtml).not.toContain('aria-label="Editar Transferência"');

    state.locale = "en";
    const enHtml = renderToStaticMarkup(
      createElement(TransactionList, {
        transactions: [EXPENSE, pluggyTx, pairedTransferTx],
        categories: [],
        accounts: [],
      }),
    );
    expect(enHtml).toContain('aria-label="Edit Jantar"');
    expect(enHtml).toContain(">Edit</span>");
    expect(enHtml).not.toContain('aria-label="Edit Uber"');
    expect(enHtml).not.toContain('aria-label="Edit Transferência"');
  });

  it("hides the edit button when the account financeMode is integracao or missing, and shows it for manual", () => {
    const manualAccountTx: PlainTransaction = {
      ...EXPENSE,
      id: "tx-manual-acc",
      description: "Padaria manual",
      origin: "MANUAL",
      transferGroupId: null,
      accountFinanceMode: "manual",
    };
    const integratedAccountTx: PlainTransaction = {
      ...EXPENSE,
      id: "tx-integrated-acc",
      description: "Mercado integrado",
      origin: "MANUAL",
      transferGroupId: null,
      accountFinanceMode: "integracao",
    };
    const missingModeTx: PlainTransaction = {
      ...EXPENSE,
      id: "tx-missing-mode",
      description: "Farmácia sem modo",
      origin: "MANUAL",
      transferGroupId: null,
      accountFinanceMode: undefined,
    };

    state.locale = "pt-BR";
    const ptHtml = renderToStaticMarkup(
      createElement(TransactionList, {
        transactions: [manualAccountTx, integratedAccountTx, missingModeTx],
        categories: [],
        accounts: [],
      }),
    );
    expect(ptHtml).toContain('aria-label="Editar Padaria manual"');
    expect(ptHtml).not.toContain('aria-label="Editar Mercado integrado"');
    expect(ptHtml).not.toContain('aria-label="Editar Farmácia sem modo"');

    state.locale = "en";
    const enHtml = renderToStaticMarkup(
      createElement(TransactionList, {
        transactions: [manualAccountTx, integratedAccountTx, missingModeTx],
        categories: [],
        accounts: [],
      }),
    );
    expect(enHtml).toContain('aria-label="Edit Padaria manual"');
    expect(enHtml).not.toContain('aria-label="Edit Mercado integrado"');
    expect(enHtml).not.toContain('aria-label="Edit Farmácia sem modo"');
  });

  it("canEditTransaction enforces manualEntry, MANUAL origin, no paired transfer, and manual financeMode", () => {
    expect(canEditTransaction({ origin: "MANUAL", transferGroupId: null, accountFinanceMode: "manual" }, true)).toBe(true);
    expect(canEditTransaction({ origin: "MANUAL", transferGroupId: null, accountFinanceMode: "integracao" }, true)).toBe(false);
    expect(canEditTransaction({ origin: "MANUAL", transferGroupId: null, accountFinanceMode: undefined }, true)).toBe(false);
    expect(canEditTransaction({ origin: "MANUAL", transferGroupId: null, accountFinanceMode: "manual" }, false)).toBe(false);
    expect(canEditTransaction({ origin: "PLUGGY", transferGroupId: null, accountFinanceMode: "manual" }, true)).toBe(false);
    expect(canEditTransaction({ origin: "MANUAL", transferGroupId: "grp-1", accountFinanceMode: "manual" }, true)).toBe(false);
  });

  it("formats undo messages in PT-BR and EN for delete, transfer delete, and recategorization", () => {
    const pt = getActivityDict("pt-BR");
    const en = getActivityDict("en");

    expect(
      formatUndoMessage(
        {
          id: "1",
          kind: "delete",
          transactionId: "tx-1",
          hiddenIds: ["tx-1"],
          description: "Café",
          isPairedTransfer: false,
          isPluggy: false,
          commit: async () => ({ ok: true }),
          onCommitError: () => {},
          onCommitted: () => {},
          fallbackError: "",
        },
        pt,
      ),
    ).toBe('Lançamento excluído: "Café"');

    expect(
      formatUndoMessage(
        {
          id: "2",
          kind: "delete",
          transactionId: "tx-2",
          hiddenIds: ["tx-2", "tx-3"],
          description: "Reserva",
          isPairedTransfer: true,
          isPluggy: false,
          commit: async () => ({ ok: true }),
          onCommitError: () => {},
          onCommitted: () => {},
          fallbackError: "",
        },
        en,
      ),
    ).toBe('Transfer deleted: "Reserva"');

    expect(
      formatUndoMessage(
        {
          id: "3",
          kind: "recategorize",
          transactionId: "tx-1",
          description: "Café",
          previousCategoryId: null,
          nextCategoryName: "Alimentação",
          undo: async () => ({ ok: true }),
          onUndoError: () => {},
          onUndone: () => {},
          fallbackError: "",
        },
        pt,
      ),
    ).toBe('Categoria alterada para "Alimentação".');

    expect(
      formatUndoMessage(
        {
          id: "4",
          kind: "recategorize",
          transactionId: "tx-1",
          description: "Café",
          previousCategoryId: "cat-1",
          nextCategoryName: null,
          undo: async () => ({ ok: true }),
          onUndoError: () => {},
          onUndone: () => {},
          fallbackError: "",
        },
        en,
      ),
    ).toBe("Category removed.");
  });

  it("renders emptyState when transactions is empty so undo toast stays mounted after filtering out the last row", () => {
    state.locale = "pt-BR";
    const html = renderToStaticMarkup(
      createElement(TransactionList, {
        transactions: [],
        categories: [],
        accounts: [],
        emptyState: createElement("div", { "data-empty": "true" }, "Nada lançado"),
      }),
    );
    expect(html).toContain('data-empty="true"');
    expect(html).toContain("Nada lançado");
  });

  it("aligns Pluggy delete confirmation copy with the undo window in PT-BR and EN (Finding #7)", () => {
    const pt = getActivityDict("pt-BR");
    const en = getActivityDict("en");
    const key =
      "Você terá alguns segundos para desfazer. Depois disso, o lançamento será removido e ficará bloqueado contra reimportação na próxima sincronização." as const;

    expect(pt[key]).toContain("desfazer");
    expect(pt[key]).not.toContain("não pode ser desfeita");
    expect(en[key]).toContain("undo");
    expect(en[key]).not.toContain("cannot be undone");

    const source = readFileSync(
      resolve(process.cwd(), "src/app/(app)/lancamentos/transaction-list.tsx"),
      "utf8",
    );
    expect(source).toContain(key);
    expect(source).not.toContain("Esta ação não pode ser desfeita.");
  });
});
