import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Locale } from "@/lib/i18n/config";

const mocks = vi.hoisted(() => ({
  locale: "pt-BR" as Locale,
  hidden: false,
  forceOpen: false,
  group: null as unknown,
}));

vi.mock("react", async () => {
  const actual = await vi.importActual<typeof import("react")>("react");
  return {
    ...actual,
    useState: <T,>(initial: T | (() => T)) => {
      const value =
        mocks.forceOpen && initial === false
          ? (true as T)
          : typeof initial === "function"
            ? (initial as () => T)()
            : initial;
      return [value, vi.fn()] as const;
    },
  };
});

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn() }),
  notFound: () => {
    throw new Error("NOT_FOUND");
  },
}));

vi.mock("@/lib/i18n/context", () => ({
  useLocale: () => mocks.locale,
}));

vi.mock("@/lib/i18n/server", () => ({
  getLocale: async () => mocks.locale,
}));

vi.mock("@/lib/auth", () => ({
  requireUserId: async () => "user-1",
}));

vi.mock("@/server/shared-groups", () => ({
  SHARED_GROUP_PATH: "/contas-a-pagar/grupos",
  isSharedSchemaMissing: () => false,
  getSharedGroup: async () => mocks.group,
}));

vi.mock("@/server/actions/shared-groups", () => ({
  addSharedExpense: vi.fn(),
  createSharedGroup: vi.fn(),
  recordSharedSettlement: vi.fn(),
}));

vi.mock("@/components/privacy-values", () => ({
  useHideValues: () => ({
    hidden: mocks.hidden,
    hydrated: true,
    toggle: vi.fn(),
    setHidden: vi.fn(),
  }),
}));

vi.mock("@/components/sheet", () => ({
  Sheet: ({ children, title }: { children: unknown; title: string }) =>
    createElement("div", { role: "dialog", "aria-label": title }, children as never),
  useSheetClose: () => vi.fn(),
}));

import {
  applyHiddenSettlementAmount,
  maskGroupServerError,
  RecordSettlement,
} from "./group-forms";
import SharedGroupPage from "./[groupId]/page";

const sampleGroup = {
  id: "group-1",
  name: "Casa",
  members: [
    { id: "m1", name: "Ana" },
    { id: "m2", name: "Rui" },
  ],
  debts: [{ fromId: "m1", toId: "m2", amountCents: 35765 }],
  balances: [
    { memberId: "m1", balanceCents: -35765 },
    { memberId: "m2", balanceCents: 35765 },
  ],
  expenses: [
    {
      id: "e1",
      description: "Mercado",
      amountCents: 71530,
      payerId: "m2",
      shares: [
        { memberId: "m1", amountCents: 35765 },
        { memberId: "m2", amountCents: 35765 },
      ],
    },
  ],
  settlements: [
    {
      id: "s1",
      fromId: "m1",
      toId: "m2",
      amountCents: 12345,
    },
  ],
};

beforeEach(() => {
  mocks.locale = "pt-BR";
  mocks.hidden = false;
  mocks.forceOpen = false;
  mocks.group = sampleGroup;
});

describe("grupos ocultar valores", () => {
  it("oculta valores na página do grupo quando hidden=true (saldos, dívidas, despesas, partes e acertos)", async () => {
    const visibleElement = await SharedGroupPage({ params: Promise.resolve({ groupId: "group-1" }) });
    const visibleHtml = renderToStaticMarkup(visibleElement);
    expect(visibleHtml).toContain("357,65");
    expect(visibleHtml).toContain("715,30");
    expect(visibleHtml).toContain("123,45");

    mocks.hidden = true;
    const hiddenElement = await SharedGroupPage({ params: Promise.resolve({ groupId: "group-1" }) });
    const hiddenHtml = renderToStaticMarkup(hiddenElement);
    expect(hiddenHtml).toContain('data-sensitive-value="true"');
    expect(hiddenHtml).toContain('data-masked="true"');
    expect(hiddenHtml).toContain("Valor oculto");
    expect(hiddenHtml).toContain("••••");
    expect(hiddenHtml).not.toContain("357,65");
    expect(hiddenHtml).not.toContain("715,30");
    expect(hiddenHtml).not.toContain("123,45");
  });

  it("oculta saldo e input no diálogo Registrar acerto quando hidden=true", () => {
    mocks.forceOpen = true;
    const visibleHtml = renderToStaticMarkup(
      createElement(RecordSettlement, {
        groupId: "group-1",
        debt: { fromId: "m1", toId: "m2", amountCents: 35765 },
        from: "Ana",
        to: "Rui",
      }),
    );
    expect(visibleHtml).toContain("357,65");
    expect(visibleHtml).toContain('name="amount"');

    mocks.hidden = true;
    const hiddenHtml = renderToStaticMarkup(
      createElement(RecordSettlement, {
        groupId: "group-1",
        debt: { fromId: "m1", toId: "m2", amountCents: 35765 },
        from: "Ana",
        to: "Rui",
      }),
    );
    expect(hiddenHtml).toContain('data-sensitive-value="true"');
    expect(hiddenHtml).toContain('data-masked="true"');
    expect(hiddenHtml).toContain('value="••••"');
    expect(hiddenHtml).toContain("readOnly");
    expect(hiddenHtml).not.toContain('name="amount"');
    expect(hiddenHtml).not.toContain("357,65");
  });

  it("preserva o valor real no FormData ao salvar acerto com hidden=true", () => {
    const hiddenForm = new FormData();
    applyHiddenSettlementAmount(hiddenForm, true, "357,65");
    expect(hiddenForm.get("amount")).toBe("357,65");

    const visibleForm = new FormData();
    visibleForm.set("amount", "100,00");
    applyHiddenSettlementAmount(visibleForm, false, "357,65");
    expect(visibleForm.get("amount")).toBe("100,00");
  });

  it("mascara valores monetários em erros do servidor mantendo a pontuação", () => {
    expect(maskGroupServerError("Saldo restante de R$\u00a0357,65.", "pt-BR")).toBe(
      "Saldo restante de Valor oculto.",
    );
    expect(maskGroupServerError("Exceeds by $12.34.", "en")).toBe(
      "Exceeds by Hidden value.",
    );
    expect(maskGroupServerError("Grupo inválido.", "pt-BR")).toBe("Grupo inválido.");
  });
});
