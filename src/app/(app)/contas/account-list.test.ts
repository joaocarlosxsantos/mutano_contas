import { describe, expect, it, vi } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";

vi.mock("@/lib/i18n/context", () => ({
  useLocale: () => "pt-BR",
}));

vi.mock("@/components/ui/money", () => ({
  Money: ({ cents }: { cents: number }) => createElement("span", { "data-testid": "money" }, String(cents)),
  SensitiveMoney: ({ cents, prefix }: { cents: number; prefix?: string }) =>
    createElement("span", { "data-testid": "sensitive-money" }, `${prefix ?? ""}${cents}`),
}));

vi.mock("@/server/actions/settings", () => ({
  saveOpeningBalance: vi.fn(),
}));

import { AccountList } from "./account-list";

describe("AccountList", () => {
  it("exibe saldo bancário em conta integrada CHECKING/SAVINGS sem botão Atualizar saldo e sem bloco manual", () => {
    const html = renderToStaticMarkup(
      createElement(AccountList, {
        allowManual: true,
        showIntegration: true,
        accounts: [
          {
            id: "acc-checking",
            name: "Conta Corrente",
            type: "CHECKING",
            institution: "Banco A",
            color: "#111111",
            financeMode: "integracao",
            openingBalanceCents: 0,
            openingBalanceDate: null,
            balanceCents: 150000,
            bankBalanceCents: 150000,
            bankBalanceAt: "2026-12-16T12:00:00.000Z",
            incomeCents: 0,
            expenseCents: 0,
            transactionCount: 3,
          },
          {
            id: "acc-savings",
            name: "Poupança",
            type: "SAVINGS",
            institution: "Banco B",
            color: "#222222",
            financeMode: "integracao",
            openingBalanceCents: 0,
            openingBalanceDate: null,
            balanceCents: 250000,
            bankBalanceCents: 250000,
            bankBalanceAt: "2026-12-16T12:00:00.000Z",
            incomeCents: 0,
            expenseCents: 0,
            transactionCount: 1,
          },
        ],
      }),
    );

    expect(html).toContain("Saldo bancário");
    expect(html).toContain("150000");
    expect(html).toContain("250000");
    expect(html).not.toContain("Atualizar saldo");
    expect(html).not.toContain("Refresh balance");
    expect(html).not.toContain("Ajustar saldo inicial");
  });

  it("exibe Ajustar saldo inicial em conta manual quando allowManual é true", () => {
    const html = renderToStaticMarkup(
      createElement(AccountList, {
        allowManual: true,
        showIntegration: false,
        accounts: [
          {
            id: "acc-manual",
            name: "Carteira",
            type: "CASH",
            institution: null,
            color: "#333333",
            financeMode: "manual",
            openingBalanceCents: 5000,
            openingBalanceDate: "2026-01-01",
            balanceCents: 12000,
            bankBalanceCents: null,
            bankBalanceAt: null,
            incomeCents: 10000,
            expenseCents: 3000,
            transactionCount: 2,
          },
        ],
      }),
    );

    expect(html).toContain("Ajustar saldo inicial");
    expect(html).toContain("saldo atual");
  });
});
