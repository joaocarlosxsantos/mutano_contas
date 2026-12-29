import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ESTIMATED_BILL_NOTE } from "@/lib/bills";
import type { Locale } from "@/lib/i18n/config";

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

import { BillItem, type PlainBillRow } from "./bill-item";

function makeBill(overrides: Partial<PlainBillRow> = {}): PlainBillRow {
  return {
    id: "bill-1",
    ruleId: "rule-1",
    name: "Conta de Luz",
    type: "INDIVIDUAL",
    totalCents: 18500,
    paid: false,
    dueDay: 10,
    note: ESTIMATED_BILL_NOTE,
    year: 2026,
    month: 12,
    groupingId: null,
    groupingName: null,
    participants: [],
    ...overrides,
  };
}

function renderItem(bill: PlainBillRow) {
  return renderToStaticMarkup(
    createElement(BillItem, {
      bill,
      monthLabel: "dezembro de 2026",
      allBills: [bill],
      groupings: [],
    }),
  );
}

beforeEach(() => {
  mocks.locale = "pt-BR";
  mocks.hidden = false;
});

describe("BillItem badge de estimativa", () => {
  it("renderiza badge 'Estimado' em PT-BR quando note === ESTIMATED_BILL_NOTE, !paid e totalCents > 0", () => {
    const html = renderItem(makeBill());
    expect(html).toContain("Estimado");
    expect(html).toContain("Valor estimado com base no mês anterior");
  });

  it("renderiza badge 'Estimated' em EN quando locale é en", () => {
    mocks.locale = "en";
    const html = renderItem(makeBill());
    expect(html).toContain("Estimated");
    expect(html).toContain("Estimated amount based on previous month");
  });

  it("não renderiza badge quando paid === true", () => {
    const html = renderItem(makeBill({ paid: true }));
    expect(html).not.toContain("Estimado");
  });

  it("não renderiza badge quando totalCents === 0", () => {
    const html = renderItem(makeBill({ totalCents: 0 }));
    expect(html).not.toContain("Estimado");
  });

  it("não renderiza badge quando note é null ou nota manual", () => {
    expect(renderItem(makeBill({ note: null }))).not.toContain("Estimado");
    expect(renderItem(makeBill({ note: "Nota manual" }))).not.toContain("Estimado");
  });
});

describe("BillItem ocultar valores", () => {
  it("oculta o valor principal quando hidden=true", () => {
    const visibleHtml = renderItem(makeBill({ totalCents: 18500 }));
    expect(visibleHtml).toContain("185,00");

    mocks.hidden = true;
    const hiddenHtml = renderItem(makeBill({ totalCents: 18500 }));
    expect(hiddenHtml).toContain('data-sensitive-value="true"');
    expect(hiddenHtml).toContain('data-masked="true"');
    expect(hiddenHtml).toContain("Valor oculto");
    expect(hiddenHtml).toContain("••••");
    expect(hiddenHtml).not.toContain("185,00");
  });

  it("oculta parte do participante e total da conta quando hidden=true", () => {
    mocks.hidden = true;
    const bill = makeBill({ totalCents: 30000, type: "GROUP" });
    const html = renderToStaticMarkup(
      createElement(BillItem, {
        bill,
        monthLabel: "dezembro de 2026",
        allBills: [bill],
        groupings: [],
        participantShareCents: 12345,
        participantId: "p-1",
        participantPaid: false,
      }),
    );

    expect(html).toContain('data-masked="true"');
    expect(html).toContain("••••");
    expect(html).not.toContain("123,45");
    expect(html).not.toContain("300,00");
  });

  it("tradução de Valor oculto funciona em inglês quando hidden=true", () => {
    mocks.locale = "en";
    mocks.hidden = true;
    const html = renderItem(makeBill({ totalCents: 18500 }));
    expect(html).toContain("Hidden value");
    expect(html).not.toContain("185.00");
  });
});
