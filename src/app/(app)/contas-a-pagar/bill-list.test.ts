import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Locale } from "@/lib/i18n/config";
import type { PlainBillRow } from "./bill-item";

const mocks = vi.hoisted(() => ({
  locale: "pt-BR" as Locale,
  hidden: false,
}));

vi.mock("@/lib/i18n/context", () => ({
  useLocale: () => mocks.locale,
}));

vi.mock("@/components/privacy-values", () => ({
  useHideValues: () => ({
    hidden: mocks.hidden,
    hydrated: true,
    toggle: vi.fn(),
    setHidden: vi.fn(),
  }),
}));

vi.mock("@/components/ui/confirm-dialog", () => ({
  useConfirm: () => async () => false,
}));

vi.mock("@/server/actions/bills", () => ({
  addBillParticipant: vi.fn(),
  deleteBill: vi.fn(),
  removeBillParticipant: vi.fn(),
  toggleBillPaid: vi.fn(),
  toggleParticipantPaid: vi.fn(),
  updateBillGrouping: vi.fn(),
  updateBillAmount: vi.fn(),
}));

import { BillList } from "./bill-list";

function makeBill(overrides: Partial<PlainBillRow> = {}): PlainBillRow {
  return {
    id: "bill-1",
    ruleId: null,
    name: "Internet",
    type: "INDIVIDUAL",
    totalCents: 14990,
    paid: false,
    dueDay: 12,
    note: null,
    year: 2026,
    month: 12,
    groupingId: "g-1",
    groupingName: "Casa",
    participants: [],
    ...overrides,
  };
}

beforeEach(() => {
  mocks.locale = "pt-BR";
  mocks.hidden = false;
});

describe("BillList ocultar valores", () => {
  it("oculta totais de grupo e itens na aba Contas quando hidden=true", () => {
    const bills = [makeBill({ id: "b-1", totalCents: 14990 })];

    const visibleHtml = renderToStaticMarkup(
      createElement(BillList, {
        bills,
        monthLabel: "dezembro de 2026",
        groupings: [{ id: "g-1", name: "Casa", color: "#3b82f6" }],
        activeTab: "contas",
      }),
    );
    expect(visibleHtml).toContain("149,90");

    mocks.hidden = true;
    const hiddenHtml = renderToStaticMarkup(
      createElement(BillList, {
        bills,
        monthLabel: "dezembro de 2026",
        groupings: [{ id: "g-1", name: "Casa", color: "#3b82f6" }],
        activeTab: "contas",
      }),
    );
    expect(hiddenHtml).toContain('data-masked="true"');
    expect(hiddenHtml).toContain("••••");
    expect(hiddenHtml).toContain("Valor oculto");
    expect(hiddenHtml).not.toContain("149,90");
  });

  it("oculta resumo, subtotais por pessoa, itens e title do WhatsApp na aba Compartilhadas quando hidden=true", () => {
    const bills = [
      makeBill({
        id: "b-shared",
        name: "Streaming",
        type: "GROUP",
        totalCents: 10000,
        participants: [
          { id: "p-1", name: "Ana", phone: "11999999999", amountCents: 6000, paid: false },
          { id: "p-2", name: "Bia", phone: "11888888888", amountCents: 4000, paid: true },
        ],
      }),
    ];

    mocks.hidden = true;
    const hiddenHtml = renderToStaticMarkup(
      createElement(BillList, {
        bills,
        monthLabel: "dezembro de 2026",
        groupings: [{ id: "g-1", name: "Casa", color: "#3b82f6" }],
        activeTab: "compartilhadas",
      }),
    );

    expect(hiddenHtml).toContain('data-masked="true"');
    expect(hiddenHtml).toContain("••••");
    expect(hiddenHtml).toContain("Valor oculto");
    expect(hiddenHtml).not.toContain("100,00");
    expect(hiddenHtml).not.toContain("60,00");
    expect(hiddenHtml).not.toContain("40,00");
    expect(hiddenHtml).toContain('title="Cobrar Valor oculto pendente de Ana no WhatsApp"');
  });
});
