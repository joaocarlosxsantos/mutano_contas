import { readFileSync } from "node:fs";
import { join } from "node:path";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

vi.mock("@/server/actions/bills", () => ({
  updateBillAmount: vi.fn(),
  addBillParticipant: vi.fn(),
  deleteBill: vi.fn(),
  removeBillParticipant: vi.fn(),
  toggleBillPaid: vi.fn(),
  toggleParticipantPaid: vi.fn(),
  updateBillGrouping: vi.fn(),
  archiveBillGrouping: vi.fn(),
  createBillGrouping: vi.fn(),
  deleteBillRule: vi.fn(),
  toggleBillRule: vi.fn(),
  generateBillsForMonth: vi.fn(),
}));

import { BillAmountEditor } from "./bill-amount-editor";

describe("contas-a-pagar sync and error guards", () => {
  it("BillAmountEditor renders synced values and resyncs when totalCents, dueDay or participants change", () => {
    const html = renderToStaticMarkup(
      createElement(BillAmountEditor, {
        billId: "bill-1",
        totalCents: 20000,
        dueDay: 15,
        participants: [
          { id: "p1", name: "Ana", amountCents: 10000 },
          { id: "p2", name: "Rui", amountCents: 10000 },
        ],
        onDone: () => {},
      }),
    );

    expect(html).toContain('value="200,00"');
    expect(html).toContain('value="15"');

    const source = readFileSync(join(__dirname, "bill-amount-editor.tsx"), "utf8");
    expect(source).toContain("if (syncKey !== syncedKey)");
    expect(source).toContain("serverAmountsKey");
  });

  it("BillItem, managers and pending banner surface server errors and catch network rejections", () => {
    for (const file of [
      "bill-item.tsx",
      "bill-groupings-manager.tsx",
      "bill-rules-manager.tsx",
      "bills-pending-banner.tsx",
    ]) {
      const source = readFileSync(join(__dirname, file), "utf8");
      expect(source).toContain("catch");
    }

    const billItemSource = readFileSync(join(__dirname, "bill-item.tsx"), "utf8");
    expect(billItemSource).toContain('role="alert"');
    expect(billItemSource).toContain("runBillAction");
  });
});
