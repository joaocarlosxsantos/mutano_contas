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

import {
  BillCalendar,
  buildCalendarMonthData,
  formatCalendarMonthTitle,
  formatCompactCalendarCents,
  getCalendarMonthBounds,
  resolveEffectiveDueDay,
} from "./bill-calendar";
import { BillsTabs } from "./bills-tabs";

function makeBill(overrides: Partial<PlainBillRow> = {}): PlainBillRow {
  return {
    id: "bill-1",
    ruleId: null,
    name: "Aluguel",
    type: "INDIVIDUAL",
    totalCents: 150000,
    paid: false,
    dueDay: 10,
    note: null,
    year: 2026,
    month: 12,
    groupingId: null,
    groupingName: null,
    participants: [],
    ...overrides,
  };
}

beforeEach(() => {
  mocks.locale = "pt-BR";
  mocks.hidden = false;
});

describe("BillCalendar — datas puras e casos de borda sem erro de fuso", () => {
  it("posiciona corretamente o dia 1 e o último dia em meses de 28, 29, 30 e 31 dias", () => {
    // Dezembro 2026: dia 1 é terça-feira (2), 31 dias, termina quinta (trailing = 2)
    expect(getCalendarMonthBounds(2026, 12)).toEqual({
      daysInMonth: 31,
      leadingEmptyDays: 2,
      trailingEmptyDays: 2,
    });

    // Abril 2026: dia 1 é quarta-feira (3), 30 dias
    expect(getCalendarMonthBounds(2026, 4)).toEqual({
      daysInMonth: 30,
      leadingEmptyDays: 3,
      trailingEmptyDays: 2,
    });

    // Fevereiro 2026 (não bissexto): 28 dias, dia 1 é domingo (0)
    expect(getCalendarMonthBounds(2026, 2)).toEqual({
      daysInMonth: 28,
      leadingEmptyDays: 0,
      trailingEmptyDays: 0,
    });

    // Fevereiro 2024 (bissexto): 29 dias, dia 1 é quinta-feira (4)
    expect(getCalendarMonthBounds(2024, 2)).toEqual({
      daysInMonth: 29,
      leadingEmptyDays: 4,
      trailingEmptyDays: 2,
    });
  });

  it("aloca vencimento no dia 1 e no último dia do mês sem deslocamento de fuso", () => {
    // 2026-12-01T01:30:00Z é 30/11 às 22h30 em America/Sao_Paulo (UTC-3)
    const beforeSpMidnight = new Date("2026-12-01T01:30:00Z");
    const bills = [
      makeBill({ id: "b-first", name: "Dia 1", dueDay: 1, totalCents: 10000 }),
      makeBill({ id: "b-last", name: "Dia 31", dueDay: 31, totalCents: 25000 }),
    ];

    const decData = buildCalendarMonthData({
      year: 2026,
      month: 12,
      bills,
      now: beforeSpMidnight,
    });

    expect(decData.todayDay).toBeNull();
    expect(decData.days[0].day).toBe(1);
    expect(decData.days[0].bills.map((b) => b.id)).toEqual(["b-first"]);
    expect(decData.days[30].day).toBe(31);
    expect(decData.days[30].bills.map((b) => b.id)).toEqual(["b-last"]);

    // 2026-12-01T03:00:00Z já é 01/12 00:00 em America/Sao_Paulo
    const atSpMidnight = new Date("2026-12-01T03:00:00Z");
    const decAtMidnight = buildCalendarMonthData({
      year: 2026,
      month: 12,
      bills,
      now: atSpMidnight,
    });
    expect(decAtMidnight.todayDay).toBe(1);

    // Vencimento dia 31 em fevereiro (28 dias) cai no dia 28; em bissexto cai no dia 29
    expect(resolveEffectiveDueDay(31, 28)).toBe(28);
    expect(resolveEffectiveDueDay(31, 29)).toBe(29);
    expect(resolveEffectiveDueDay(31, 30)).toBe(30);

    const febData = buildCalendarMonthData({
      year: 2026,
      month: 2,
      bills: [makeBill({ id: "b-feb", year: 2026, month: 2, dueDay: 31 })],
      now: new Date("2026-02-10T15:00:00Z"),
    });
    expect(febData.days[27].day).toBe(28);
    expect(febData.days[27].bills.map((b) => b.id)).toEqual(["b-feb"]);
  });
});

describe("BillCalendar — status, atualização ao pagar e privacidade", () => {
  it("aplica a mesma regra de status (vencida/pendente/paga) da lista e atualiza ao marcar como paga", () => {
    const now = new Date("2026-12-15T15:00:00Z"); // 15/12/2026 em SP
    const overdue = makeBill({ id: "b-overdue", name: "Internet", dueDay: 5, paid: false, totalCents: 12000 });
    const pending = makeBill({ id: "b-pending", name: "Energia", dueDay: 20, paid: false, totalCents: 18500 });
    const paid = makeBill({ id: "b-paid", name: "Água", dueDay: 5, paid: true, totalCents: 8000 });

    const beforePay = buildCalendarMonthData({
      year: 2026,
      month: 12,
      bills: [overdue, pending, paid],
      now,
    });

    // Dia 5 tem 1 vencida e 1 paga -> primaryStatus VENCIDA, total R$ 200,00
    expect(beforePay.days[4]).toMatchObject({
      day: 5,
      overdueCount: 1,
      pendingCount: 0,
      paidCount: 1,
      primaryStatus: "VENCIDA",
      totalCents: 20000,
    });
    // Dia 20 tem 1 pendente -> primaryStatus PENDENTE
    expect(beforePay.days[19]).toMatchObject({
      day: 20,
      overdueCount: 0,
      pendingCount: 1,
      paidCount: 0,
      primaryStatus: "PENDENTE",
      totalCents: 18500,
    });

    // Ao marcar a conta vencida como paga, o dia 5 vira PAGA na hora
    const afterPay = buildCalendarMonthData({
      year: 2026,
      month: 12,
      bills: [{ ...overdue, paid: true }, pending, paid],
      now,
    });
    expect(afterPay.days[4]).toMatchObject({
      day: 5,
      overdueCount: 0,
      pendingCount: 0,
      paidCount: 2,
      primaryStatus: "PAGA",
    });
  });

  it("respeita useHideValues() ocultando totais no calendário e no painel do dia", () => {
    const now = new Date("2026-12-10T15:00:00Z");
    const bills = [makeBill({ id: "b1", name: "Aluguel", dueDay: 10, totalCents: 250000 })];

    const visibleHtml = renderToStaticMarkup(
      createElement(BillCalendar, {
        bills,
        year: 2026,
        month: 12,
        monthLabel: "dezembro de 2026",
        groupings: [],
        now,
      }),
    );
    expect(visibleHtml).toContain("grid-cols-7");
    expect(visibleHtml).toContain("2.500,00");
    expect(visibleHtml).toContain("2,5k");
    expect(visibleHtml).toContain('data-selected-day-panel="10"');

    mocks.hidden = true;
    const hiddenHtml = renderToStaticMarkup(
      createElement(BillCalendar, {
        bills,
        year: 2026,
        month: 12,
        monthLabel: "dezembro de 2026",
        groupings: [],
        now,
      }),
    );
    expect(hiddenHtml).toContain("••••");
    expect(hiddenHtml).toContain("Valor oculto");
    expect(hiddenHtml).toContain('data-masked="true"');
    // O total do dia no cabeçalho do painel, nas células e nos itens do BillItem não deve vazar o valor formatado
    expect(hiddenHtml).not.toContain("2,5k");
    expect(hiddenHtml).not.toContain("2.500,00");
  });

  it("traduz rótulos do calendário e abas em inglês quando locale é en", () => {
    mocks.locale = "en";
    mocks.hidden = true;
    const now = new Date("2026-12-10T15:00:00Z");
    const html = renderToStaticMarkup(
      createElement(BillCalendar, {
        bills: [makeBill({ dueDay: 10 })],
        year: 2026,
        month: 12,
        monthLabel: "December 2026",
        groupings: [],
        now,
      }),
    );
    expect(html).toContain("Overdue");
    expect(html).toContain("Pending");
    expect(html).toContain("Paid");
    expect(html).toContain("Hidden value");
    expect(html).toContain("Bills due on day 10");

    const tabsHtml = renderToStaticMarkup(
      createElement(BillsTabs, {
        activeTab: "calendario",
        monthParam: "2026-12",
        individualCount: 3,
        sharedCount: 1,
      }),
    );
    expect(tabsHtml).toContain("Calendar");
    expect(tabsHtml).toContain('id="tab-calendario"');
    expect(tabsHtml).toContain('aria-selected="true"');
    expect(tabsHtml).toContain("aba=calendario");
  });

  it("formata totais compactos para células estreitas sem overflow nem perda de centavos", () => {
    // Zero e centavos pequenos (nunca mostrar R$ 0,40 como "0")
    expect(formatCompactCalendarCents(0, "pt-BR")).toBe("0");
    expect(formatCompactCalendarCents(40, "pt-BR")).toBe("0,40");
    expect(formatCompactCalendarCents(40, "en")).toBe("0.40");
    expect(formatCompactCalendarCents(5, "pt-BR")).toBe("0,05");
    expect(formatCompactCalendarCents(1250, "pt-BR")).toBe("12,50");
    expect(formatCompactCalendarCents(-40, "pt-BR")).toBe("-0,40");

    // Centenas (preserva fração em 1 casa, promove antes de 1000)
    expect(formatCompactCalendarCents(18500, "pt-BR")).toBe("185");
    expect(formatCompactCalendarCents(18550, "pt-BR")).toBe("185,5");
    expect(formatCompactCalendarCents(18550, "en")).toBe("185.5");
    expect(formatCompactCalendarCents(99995, "pt-BR")).toBe("1k");

    // Milhares (<= 5 chars; >= 100k sem decimal; nunca "1000k")
    expect(formatCompactCalendarCents(125000, "pt-BR")).toBe("1,3k");
    expect(formatCompactCalendarCents(125000, "en")).toBe("1.3k");
    expect(formatCompactCalendarCents(12345678, "pt-BR")).toBe("123k");
    expect(formatCompactCalendarCents(99999900, "pt-BR")).toBe("1M");
    expect(formatCompactCalendarCents(99950000, "en")).toBe("1M");

    // Milhões e bilhões (<= 5 chars)
    expect(formatCompactCalendarCents(150000000, "pt-BR")).toBe("1,5M");
    expect(formatCompactCalendarCents(14002450525, "pt-BR")).toBe("140M");
    expect(formatCompactCalendarCents(99999999900, "pt-BR")).toBe("1B");
  });

  it("capitaliza apenas a primeira letra do título do mês sem alterar preposição", () => {
    expect(formatCalendarMonthTitle("dezembro de 2026", "pt-BR")).toBe("Dezembro de 2026");
    expect(formatCalendarMonthTitle("março de 2026", "pt-BR")).toBe("Março de 2026");
    expect(formatCalendarMonthTitle("December 2026", "en")).toBe("December 2026");
    expect(formatCalendarMonthTitle("", "pt-BR")).toBe("");

    const html = renderToStaticMarkup(
      createElement(BillCalendar, {
        bills: [makeBill({ dueDay: 10 })],
        year: 2026,
        month: 12,
        monthLabel: "dezembro de 2026",
        groupings: [],
        now: new Date("2026-12-10T15:00:00Z"),
      }),
    );
    expect(html).toContain(">Dezembro de 2026</h2>");
    expect(html).not.toContain("capitalize");
  });

  it("usa container query do calendário (@container/cal) em vez de sm: para padding, gap e fonte do total", () => {
    const html = renderToStaticMarkup(
      createElement(BillCalendar, {
        bills: [
          makeBill({ id: "b-small", dueDay: 1, totalCents: 40 }),
          makeBill({ id: "b-dec", dueDay: 2, totalCents: 1250 }),
          makeBill({ id: "b-k", dueDay: 3, totalCents: 120000 }),
          makeBill({ id: "b-100k", dueDay: 4, totalCents: 10000000 }),
        ],
        year: 2026,
        month: 12,
        monthLabel: "dezembro de 2026",
        groupings: [],
        now: new Date("2026-12-10T15:00:00Z"),
      }),
    );

    expect(html).toContain("@container/cal");
    expect(html).toContain("@[440px]/cal:p-3");
    expect(html).toContain("@[440px]/cal:gap-1.5");
    expect(html).toContain("@[440px]/cal:p-1.5");
    expect(html).toContain("@[440px]/cal:text-[11px]");
    expect(html).not.toContain("sm:p-1.5");
    expect(html).not.toContain("sm:text-[11px]");
    expect(html).not.toContain("sm:gap-1.5");
    expect(html).not.toContain("sm:p-3");
  });
});
