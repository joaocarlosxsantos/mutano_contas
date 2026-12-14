import { createElement } from "react";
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
vi.mock("@/server/actions/edit-transaction", () => ({ editTransaction: vi.fn() }));

import { SplitDialog } from "./split-dialog";
import { TransactionList } from "./transaction-list";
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
});
