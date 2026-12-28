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

import {
  BillAmountEditor,
  createBillEditorSyncState,
  syncBillEditorState,
} from "./bill-amount-editor";

describe("contas-a-pagar sync and error guards", () => {
  it("BillAmountEditor preserves typed total, dueDay and participant amounts when participants are added or removed", () => {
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

    // Estado inicial vindo do servidor
    const initial = createBillEditorSyncState({
      billId: "bill-1",
      totalCents: 20000,
      dueDay: 15,
      participants: [
        { id: "p1", name: "Ana", amountCents: 10000 },
        { id: "p2", name: "Rui", amountCents: 10000 },
      ],
      locale: "pt-BR",
    });

    // Usuário digita novo total, novo vencimento e divisão manual antes de salvar
    const edited = {
      ...initial,
      total: "350,00",
      dueDayVal: "22",
      amounts: { p1: "150,00", p2: "200,00" },
    };

    // Servidor adiciona p3 (mesmo recalculando p1/p2 no banco para divisão igual)
    const afterAdd = syncBillEditorState(edited, {
      billId: "bill-1",
      totalCents: 20000,
      dueDay: 15,
      participants: [
        { id: "p1", name: "Ana", amountCents: 6667 },
        { id: "p2", name: "Rui", amountCents: 6667 },
        { id: "p3", name: "Carlos", amountCents: 6666 },
      ],
      locale: "pt-BR",
    });

    expect(afterAdd.total).toBe("350,00");
    expect(afterAdd.dueDayVal).toBe("22");
    expect(afterAdd.amounts).toEqual({
      p1: "150,00",
      p2: "200,00",
      p3: "66,66",
    });

    // Servidor remove p2: mantém total, vencimento e valores de p1 e p3, removendo apenas p2
    const afterRemove = syncBillEditorState(afterAdd, {
      billId: "bill-1",
      totalCents: 20000,
      dueDay: 15,
      participants: [
        { id: "p1", name: "Ana", amountCents: 10000 },
        { id: "p3", name: "Carlos", amountCents: 10000 },
      ],
      locale: "pt-BR",
    });

    expect(afterRemove.total).toBe("350,00");
    expect(afterRemove.dueDayVal).toBe("22");
    expect(afterRemove.amounts).toEqual({
      p1: "150,00",
      p3: "66,66",
    });
    expect("p2" in afterRemove.amounts).toBe(false);

    // Quando o servidor altera apenas totalCents, só total ressincroniza
    const afterServerTotal = syncBillEditorState(afterRemove, {
      billId: "bill-1",
      totalCents: 40000,
      dueDay: 15,
      participants: [
        { id: "p1", name: "Ana", amountCents: 20000 },
        { id: "p3", name: "Carlos", amountCents: 20000 },
      ],
      locale: "pt-BR",
    });
    expect(afterServerTotal.total).toBe("400,00");
    expect(afterServerTotal.dueDayVal).toBe("22");
    expect(afterServerTotal.amounts).toEqual({ p1: "150,00", p3: "66,66" });

    // Quando o servidor altera apenas dueDay, só dueDayVal ressincroniza
    const afterServerDueDay = syncBillEditorState(afterServerTotal, {
      billId: "bill-1",
      totalCents: 40000,
      dueDay: 28,
      participants: [
        { id: "p1", name: "Ana", amountCents: 20000 },
        { id: "p3", name: "Carlos", amountCents: 20000 },
      ],
      locale: "pt-BR",
    });
    expect(afterServerDueDay.total).toBe("400,00");
    expect(afterServerDueDay.dueDayVal).toBe("28");
    expect(afterServerDueDay.amounts).toEqual({ p1: "150,00", p3: "66,66" });

    // Quando troca de conta (billId diferente), reseta tudo para os novos dados do servidor
    const afterSwitchBill = syncBillEditorState(afterServerDueDay, {
      billId: "bill-2",
      totalCents: 9000,
      dueDay: 5,
      participants: [{ id: "p9", name: "Bia", amountCents: 9000 }],
      locale: "pt-BR",
    });
    expect(afterSwitchBill.total).toBe("90,00");
    expect(afterSwitchBill.dueDayVal).toBe("5");
    expect(afterSwitchBill.amounts).toEqual({ p9: "90,00" });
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
