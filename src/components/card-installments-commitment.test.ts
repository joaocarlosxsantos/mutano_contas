import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import {
  emptyFutureCardCommitments,
  type FutureCardCommitments,
} from "@/lib/card-installments";
import { PrivacyValuesContext } from "@/components/privacy-values";
import { CardInstallmentsCommitment } from "@/components/card-installments-commitment";

vi.mock("@/lib/i18n/context", () => ({ useLocale: () => "pt-BR" as const }));

function sampleData(): FutureCardCommitments {
  return {
    months: [
      {
        ref: "2026-04",
        installmentsCents: 118000,
        recurringCents: 12000,
        totalCents: 130000,
        installmentCount: 2,
        incomeSharePct: 32.5,
      },
      {
        ref: "2026-05",
        installmentsCents: 89000,
        recurringCents: 12000,
        totalCents: 101000,
        installmentCount: 2,
        incomeSharePct: 25.3,
      },
      {
        ref: "2026-06",
        installmentsCents: 54000,
        recurringCents: 12000,
        totalCents: 66000,
        installmentCount: 1,
        incomeSharePct: 16.5,
      },
    ],
    activePlans: [
      {
        key: "projected:1",
        description: "Notebook Pro",
        accountName: "Nubank",
        currentInstallment: 4,
        totalInstallments: 10,
        remainingInstallments: 6,
        installmentAmountCents: 54000,
        remainingTotalCents: 320000,
        lastInvoiceRef: "2026-10",
        projected: true,
      },
      {
        key: "group:2",
        description: "Geladeira",
        accountName: "Itaú",
        currentInstallment: 2,
        totalInstallments: 6,
        remainingInstallments: 4,
        installmentAmountCents: 35000,
        remainingTotalCents: 140000,
        lastInvoiceRef: "2026-08",
        projected: false,
      },
    ],
    totalRemainingInstallmentsCents: 460000,
    totalNext6MonthsCents: 297000,
    peakMonthRef: "2026-04",
    peakMonthCents: 130000,
    lastInstallmentRef: "2026-10",
    activePlanCount: 2,
    highCommitmentMonths: [
      {
        ref: "2026-04",
        installmentsCents: 118000,
        recurringCents: 12000,
        totalCents: 130000,
        installmentCount: 2,
        incomeSharePct: 32.5,
      },
    ],
    monthlyIncomeCents: 400000,
  };
}

describe("CardInstallmentsCommitment", () => {
  it("retorna vazio quando months está zerado e activePlanCount é 0", () => {
    const empty = emptyFutureCardCommitments();
    empty.months = [
      {
        ref: "2026-04",
        installmentsCents: 0,
        recurringCents: 0,
        totalCents: 0,
        installmentCount: 0,
        incomeSharePct: null,
      },
    ];
    const html = renderToStaticMarkup(
      createElement(CardInstallmentsCommitment, { data: empty }),
    );
    expect(html).toBe("");
  });

  it("renderiza KPIs, pico mensal, última parcela, alerta >= 30% e lista de parcelamentos com badge Projetado", () => {
    const html = renderToStaticMarkup(
      createElement(CardInstallmentsCommitment, {
        data: sampleData(),
        defaultPlansOpen: true,
      }),
    );

    expect(html).toContain("Parcelas futuras no cartão");
    expect(html).toContain("Próximos 6 meses");
    expect(html).toContain("2.970,00");
    expect(html).toContain("Pico mensal");
    expect(html).toContain("1.300,00");
    expect(html).toContain("abr/26");
    expect(html).toContain("Última parcela");
    expect(html).toContain("out/26");
    expect(html).toContain("2 parcelamento(s) ativo(s)");
    expect(html).toContain("30% ou mais da sua renda cadastrada");
    expect(html).toContain("32.5%");
    expect(html).toContain("Notebook Pro");
    expect(html).toContain("Projetado");
    expect(html).toContain("540,00");
    expect(html).toContain("3.200,00");
    expect(html).toContain("Geladeira");
    expect(html).toContain("/lancamentos?acc=CARD");
  });

  it("mascara todos os valores monetários quando o modo privacidade está ativo", () => {
    const html = renderToStaticMarkup(
      createElement(
        PrivacyValuesContext.Provider,
        { value: { hidden: true, hydrated: true, toggle: () => {}, setHidden: () => {} } },
        createElement(CardInstallmentsCommitment, {
          data: sampleData(),
          defaultPlansOpen: true,
        }),
      ),
    );

    expect(html).toContain('data-sensitive-value="true"');
    expect(html).toContain('data-masked="true"');
    expect(html).toContain("Valor oculto");
    expect(html).not.toContain("2.970");
    expect(html).not.toContain("1.300");
    expect(html).not.toContain("1.180");
    expect(html).not.toContain("890");
    expect(html).not.toContain("540");
    expect(html).not.toContain("3.200");
    expect(html).not.toContain("350");
    expect(html).not.toContain("1.400");
  });
});
