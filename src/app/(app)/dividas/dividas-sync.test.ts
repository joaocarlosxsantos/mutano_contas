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
    let typed = "1800,50";
    const okOnServerError = await saveEditableFieldValue({
      current: typed,
      value: "1500,00",
      onSave: async () => ({ error: "Valor inválido." }),
      onError,
      fallbackError: "Não foi possível concluir. Tente novamente.",
    });
    expect(okOnServerError).toBe(false);
    expect(onError).toHaveBeenLastCalledWith("Valor inválido.");
    expect(typed).toBe("1800,50");

    typed = "1900,00";
    const okOnRejection = await saveEditableFieldValue({
      current: typed,
      value: "1500,00",
      onSave: async () => {
        throw new Error("network");
      },
      onError,
      fallbackError: "Não foi possível concluir. Tente novamente.",
    });
    expect(okOnRejection).toBe(false);
    expect(onError).toHaveBeenLastCalledWith("Não foi possível concluir. Tente novamente.");
    expect(typed).toBe("1900,00");

    const source = readFileSync(join(__dirname, "debt-list.tsx"), "utf8");
    expect(source).toContain("saveEditableFieldValue");
    // Erro ao salvar não deve sobrescrever o texto digitado em onBlur
    expect(source).not.toMatch(/onBlur[\s\S]*setCurrent\(value\)/);
  });

  it("ImportPluggyLoans catches rejected promises in loadLoans and handleImport", () => {
    const source = readFileSync(join(__dirname, "import-pluggy-loans.tsx"), "utf8");
    expect(source).toMatch(/listPluggyLoansForImport[\s\S]*\}\s*catch\s*\{[\s\S]*setLoans\(\[\]\)/);
    expect(source).toMatch(/importPluggyLoans[\s\S]*\}\s*catch\s*\{[\s\S]*setError\(/);
  });
});
