import { beforeEach, describe, expect, it, vi } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import type { Locale } from "@/lib/i18n/config";

const language = vi.hoisted(() => ({ value: "pt-BR" as Locale }));
vi.mock("@/lib/i18n/context", () => ({ useLocale: () => language.value }));
vi.mock("@/server/actions/settings", () => ({
  createAccount: vi.fn(),
  updateAccount: vi.fn(),
  deleteAccount: vi.fn(),
  deleteAccountPermanently: vi.fn(),
  restoreAccount: vi.fn(),
}));
vi.mock("@/components/ui/confirm-dialog", () => ({
  useConfirm: () => vi.fn(),
}));

import { CardDatesFields } from "./card-dates-guide";
import { AccountEditForm } from "@/app/(app)/configuracoes/accounts-panel";

beforeEach(() => {
  language.value = "pt-BR";
});

describe("CardDatesFields", () => {
  it("renders guide steps, inputs and live cycle preview in PT-BR", () => {
    const html = renderToStaticMarkup(
      createElement(CardDatesFields, {
        defaultClosingDay: 1,
        defaultDueDay: 10,
        today: new Date(Date.UTC(2027, 0, 2, 12, 0, 0)),
      }),
    );

    expect(html).toContain('name="closingDay"');
    expect(html).toContain('name="dueDay"');
    expect(html).toContain('value="1"');
    expect(html).toContain('value="10"');
    expect(html).toContain('role="status"');
    expect(html).toContain('aria-live="polite"');
    expect(html).toContain("Como encontrar no app do banco");
    expect(html).toContain("Dia de fechamento (corte):");
    expect(html).toContain("Dia de vencimento:");
    expect(html).toContain("Por que importa:");
    expect(html).toContain(
      "Compras até 01 fev entram na fatura de fevereiro de 2027 (vence em 10 fev); compras a partir de 02 fev vão para a próxima fatura (março de 2027).",
    );
  });

  it("renders incomplete state and full EN localization", () => {
    language.value = "en";
    const html = renderToStaticMarkup(
      createElement(CardDatesFields, {
        today: new Date(Date.UTC(2027, 0, 2, 12, 0, 0)),
      }),
    );

    expect(html).toContain("Closing day");
    expect(html).toContain("Due day");
    expect(html).toContain("How to find these in your bank app");
    expect(html).toContain("Closing day (cut-off):");
    expect(html).toContain("Why it matters:");
    expect(html).toContain("Enter both closing day and due day to preview how purchases land on your statement.");
  });

  it("keeps closingDay and dueDay editable on integrated CREDIT_CARD while locking account type", () => {
    const html = renderToStaticMarkup(
      createElement(AccountEditForm, {
        account: {
          id: "acc-card-int",
          name: "Cartão Itaú",
          type: "CREDIT_CARD",
          color: "#ff6600",
          institution: "Itaú",
          archived: false,
          transactionCount: 12,
          recurringCount: 0,
          closingDay: 1,
          dueDay: 10,
          financeMode: "integracao",
        },
        onDone: () => {},
      }),
    );

    expect(html).toContain('<input type="hidden" name="type" value="CREDIT_CARD"/>');
    expect(html).toContain("disabled");
    expect(html).toContain("Tipo travado em conta integrada. Você ainda pode ajustar fechamento e vencimento.");
    expect(html).toMatch(/<input[^>]*name="closingDay"[^>]*value="1"[^>]*\/>/);
    expect(html).not.toMatch(/<input[^>]*name="closingDay"[^>]*disabled/);
    expect(html).toMatch(/<input[^>]*name="dueDay"[^>]*value="10"[^>]*\/>/);
    expect(html).not.toMatch(/<input[^>]*name="dueDay"[^>]*disabled/);
    expect(html).toContain("Como encontrar no app do banco");
  });
});
