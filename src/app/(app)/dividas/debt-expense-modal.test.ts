import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn() }) }));
vi.mock("@/lib/i18n/context", () => ({ useLocale: () => "pt-BR" }));
vi.mock("@/server/actions/debts", () => ({ registerDebtPaymentFromTransaction: vi.fn() }));

import { DebtExpenseModal } from "./debt-expense-modal";

describe("DebtExpenseModal", () => {
  it("keeps 'Adicionar lançamento' title, shows expense-only microcopy, and marks settled debt", () => {
    const html = renderToStaticMarkup(
      createElement(DebtExpenseModal, {
        debtId: "debt-1",
        balanceCents: 0,
        linkedIds: [],
        onClose: () => {},
      }),
    );

    expect(html).toContain("Adicionar lançamento");
    expect(html).toContain("Apenas despesas são listadas (transferências não aparecem).");
    expect(html).toContain("Dívida quitada.");
  });
});
