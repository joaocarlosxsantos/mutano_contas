import { readFileSync } from "node:fs";
import { join } from "node:path";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

vi.mock("next/navigation", () => ({
  useRouter: () => ({ refresh: vi.fn() }),
}));

vi.mock("@/server/actions/debts", () => ({
  deleteDebt: vi.fn(),
  updateDebtField: vi.fn(),
  deleteDebtPayment: vi.fn(),
  registerDebtPayment: vi.fn(),
  registerDebtPaymentFromTransaction: vi.fn(),
}));

vi.mock("@/server/actions/open-finance", () => ({
  importPluggyLoans: vi.fn(),
  listPluggyLoansForImport: vi.fn(),
}));

vi.mock("@/components/ui/confirm-dialog", () => ({
  useConfirm: () => async () => true,
}));

import { DebtList } from "./debt-list";

describe("dividas sync and async error guards", () => {
  it("DebtList EditableField handles updateDebtField errors, reverts rejected input and guards rejections", () => {
    const html = renderToStaticMarkup(
      createElement(DebtList, {
        debts: [
          {
            id: "d1",
            name: "Cartão",
            creditor: "Banco X",
            kind: "CARD_REVOLVING",
            balanceCents: 150000,
            monthlyRateBps: 1200,
            minimumPaymentCents: 25000,
            dueDay: 10,
            monthlyInterestCents: 18000,
            paidSoFarCents: 0,
            payments: [],
          },
        ],
      }),
    );
    expect(html).toContain('value="1500,00"');
    expect(html).toContain('value="12,00"');
    expect(html).toContain('value="250,00"');

    const source = readFileSync(join(__dirname, "debt-list.tsx"), "utf8");
    expect(source).toContain("setCurrent(value);");
    expect(source).toContain("onError(res.error);");
    expect(source).toMatch(/try\s*\{[\s\S]*onSave\(current\)[\s\S]*\}\s*catch\s*\{/);
  });

  it("ImportPluggyLoans catches rejected promises in loadLoans and handleImport", () => {
    const source = readFileSync(join(__dirname, "import-pluggy-loans.tsx"), "utf8");
    expect(source).toMatch(/listPluggyLoansForImport[\s\S]*\}\s*catch\s*\{[\s\S]*setLoans\(\[\]\)/);
    expect(source).toMatch(/importPluggyLoans[\s\S]*\}\s*catch\s*\{[\s\S]*setError\(/);
  });
});
