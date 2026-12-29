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

import { DebtList, saveEditableFieldValue } from "./debt-list";

describe("dividas sync and async error guards", () => {
  it("DebtList EditableField surfaces errors and keeps typed input on server error or rejection", async () => {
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

    const onError = vi.fn();
    const onServerError = await saveEditableFieldValue({
      current: "1800,50",
      value: "1500,00",
      onSave: async () => ({ error: "Valor inválido." }),
      onError,
      fallbackError: "Não foi possível concluir. Tente novamente.",
    });
    expect(onServerError).toEqual({ ok: false, nextValue: "1800,50" });
    expect(onError).toHaveBeenLastCalledWith("Valor inválido.");

    const onRejection = await saveEditableFieldValue({
      current: "1900,00",
      value: "1500,00",
      onSave: async () => {
        throw new Error("network");
      },
      onError,
      fallbackError: "Não foi possível concluir. Tente novamente.",
    });
    expect(onRejection).toEqual({ ok: false, nextValue: "1900,00" });
    expect(onError).toHaveBeenLastCalledWith("Não foi possível concluir. Tente novamente.");

    const source = readFileSync(join(__dirname, "debt-list.tsx"), "utf8");
    const editableIdx = source.indexOf("function EditableField(");
    expect(editableIdx).toBeGreaterThan(-1);
    const editableBody = source.slice(editableIdx);
    expect(editableBody).toContain("saveEditableFieldValue(");
    // Qualquer setCurrent após onBlur deve aplicar apenas result.nextValue
    const onBlurIdx = editableBody.indexOf("onBlur");
    expect(onBlurIdx).toBeGreaterThan(-1);
    const afterOnBlur = editableBody.slice(onBlurIdx);
    const setCurrentArgs = Array.from(
      afterOnBlur.matchAll(/setCurrent\(([^)]*)\)/g),
      (match) => match[1].trim(),
    );
    expect(setCurrentArgs).toEqual(["result.nextValue"]);
  });

  it("ImportPluggyLoans catches rejected promises in loadLoans and handleImport", () => {
    const source = readFileSync(join(__dirname, "import-pluggy-loans.tsx"), "utf8");
    expect(source).toMatch(/listPluggyLoansForImport[\s\S]*\}\s*catch\s*\{[\s\S]*setLoans\(\[\]\)/);
    expect(source).toMatch(/importPluggyLoans[\s\S]*\}\s*catch\s*\{[\s\S]*setError\(/);
  });
});
