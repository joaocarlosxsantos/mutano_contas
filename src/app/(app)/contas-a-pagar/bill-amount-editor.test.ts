import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Locale } from "@/lib/i18n/config";
import type { ActionState } from "@/server/actions/bills";

const mocks = vi.hoisted(() => ({
  locale: "pt-BR" as Locale,
  hidden: false,
  actionState: {} as ActionState,
  forceManualMode: false,
}));

vi.mock("react", async () => {
  const actual = await vi.importActual<typeof import("react")>("react");
  return {
    ...actual,
    useActionState: (
      _action: (prev: ActionState, formData: FormData) => Promise<ActionState>,
      initial: ActionState,
    ) => [Object.keys(mocks.actionState).length ? mocks.actionState : initial, vi.fn(), false],
    useState: <T,>(initial: T | (() => T)) => {
      const value =
        mocks.forceManualMode && initial === "EQUAL"
          ? ("MANUAL" as T)
          : typeof initial === "function"
            ? (initial as () => T)()
            : initial;
      return [value, vi.fn()] as const;
    },
  };
});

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

vi.mock("@/server/actions/bills", () => ({
  updateBillAmount: vi.fn(),
}));

import {
  applyHiddenBillEditorValues,
  BillAmountEditor,
  maskBillEditorServerError,
} from "./bill-amount-editor";

const defaultParticipants = [
  { id: "p1", name: "Ana", amountCents: 10000 },
  { id: "p2", name: "Rui", amountCents: 10000 },
];

function renderEditor(opts?: { totalCents?: number; participants?: typeof defaultParticipants }) {
  return renderToStaticMarkup(
    createElement(BillAmountEditor, {
      billId: "bill-1",
      totalCents: opts?.totalCents ?? 55765,
      dueDay: 15,
      participants: opts?.participants ?? defaultParticipants,
      onDone: () => {},
    }),
  );
}

beforeEach(() => {
  mocks.locale = "pt-BR";
  mocks.hidden = false;
  mocks.actionState = {};
  mocks.forceManualMode = false;
});

describe("BillAmountEditor ocultar valores", () => {
  it("exibe valor real e permite envio quando hidden=false", () => {
    const html = renderEditor();
    expect(html).toContain('name="total"');
    expect(html).toContain('value="557,65"');
    expect(html).toContain('data-sensitive-value="true"');
    expect(html).not.toContain('data-masked="true"');
  });

  it("oculta o input de valor total quando hidden=true sem vazar no HTML", () => {
    mocks.hidden = true;
    const html = renderEditor();
    expect(html).toContain('data-sensitive-value="true"');
    expect(html).toContain('data-masked="true"');
    expect(html).toContain('value="••••"');
    expect(html).toContain("readOnly");
    expect(html).not.toContain('name="total"');
    expect(html).not.toContain("557,65");
    // Dia de vencimento não é valor monetário e continua editável
    expect(html).toContain('name="dueDay"');
    expect(html).toContain('value="15"');
  });

  it("oculta inputs dos participantes e aviso de divisão manual quando hidden=true", () => {
    mocks.hidden = true;
    mocks.forceManualMode = true;
    const html = renderEditor({
      totalCents: 55765,
      participants: [
        { id: "p1", name: "Ana", amountCents: 10000 },
        { id: "p2", name: "Rui", amountCents: 10000 },
      ],
    });

    expect(html).not.toContain('name="amount_p1"');
    expect(html).not.toContain('name="amount_p2"');
    expect(html).not.toContain("557,65");
    expect(html).not.toContain("100,00");
    expect(html).not.toContain("357,65");
    expect(html).toContain("Falta dividir Valor oculto.");
    expect(html).toContain('data-masked="true"');
  });

  it("oculta valor no aviso de excesso da divisão manual e traduz em inglês", () => {
    mocks.hidden = true;
    mocks.locale = "en";
    mocks.forceManualMode = true;
    const html = renderEditor({
      totalCents: 15000,
      participants: [
        { id: "p1", name: "Ana", amountCents: 10000 },
        { id: "p2", name: "Rui", amountCents: 10000 },
      ],
    });

    expect(html).not.toContain("150.00");
    expect(html).not.toContain("100.00");
    expect(html).not.toContain("50.00");
    expect(html).toContain("Exceeds the total by Hidden value.");
  });

  it("mascara valores monetários no erro do servidor quando hidden=true", () => {
    mocks.hidden = true;
    mocks.actionState = { error: "Falta dividir R$\u00a0357,65 ainda." };
    const html = renderEditor();

    expect(html).toContain("Falta dividir Valor oculto ainda.");
    expect(html).not.toContain("357,65");
    expect(html).toContain('data-sensitive-value="true"');
    expect(html).toContain('data-masked="true"');

    expect(maskBillEditorServerError("A divisão passou o total em R$ 12,34.", "pt-BR")).toBe(
      "A divisão passou o total em Valor oculto.",
    );
    expect(maskBillEditorServerError("The split exceeds the total by $12.34.", "en")).toBe(
      "The split exceeds the total by Hidden value.",
    );
    expect(maskBillEditorServerError("Conta inválida.", "pt-BR")).toBe("Conta inválida.");
  });

  it("preserva valores reais no FormData ao salvar com hidden=true sem gravar máscara nem zerar", () => {
    const formData = new FormData();
    formData.set("billId", "bill-1");
    formData.set("mode", "MANUAL");
    formData.set("dueDay", "20");

    applyHiddenBillEditorValues(formData, true, "557,65", defaultParticipants, {
      p1: "250,00",
      p2: "307,65",
    });

    expect(formData.get("total")).toBe("557,65");
    expect(formData.get("amount_p1")).toBe("250,00");
    expect(formData.get("amount_p2")).toBe("307,65");

    const visibleFormData = new FormData();
    visibleFormData.set("total", "999,00");
    applyHiddenBillEditorValues(visibleFormData, false, "557,65", defaultParticipants, {
      p1: "250,00",
      p2: "307,65",
    });
    expect(visibleFormData.get("total")).toBe("999,00");
  });
});
