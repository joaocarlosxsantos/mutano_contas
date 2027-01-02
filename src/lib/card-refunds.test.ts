import { describe, expect, it } from "vitest";
import { invoiceDueDateForRef, netCategorySlices, summarizeLedgerRows } from "./card-refunds";

describe("summarizeLedgerRows", () => {
  it("abate estorno de cartão (CARD_REFUND) das despesas sem inflar receitas", () => {
    const summary = summarizeLedgerRows([
      { kind: "INCOME", nature: "FIXED", total: 614_025 },
      { kind: "EXPENSE", nature: "FIXED", total: 351_840 },
      { kind: "EXPENSE", nature: "VARIABLE", total: 115_975 },
      { kind: "CARD_REFUND", nature: "VARIABLE", total: 250 }, // 99Food + R$ 2,50
    ]);

    expect(summary).toEqual({
      incomeCents: 614_025,
      expenseCents: 467_565,
      fixedCents: 351_840,
      variableCents: 115_725,
    });
  });

  it("propaga estorno excedente de uma natureza para a outra e aplica piso >= 0", () => {
    const crossNature = summarizeLedgerRows([
      { kind: "EXPENSE", nature: "FIXED", total: 1_000 },
      { kind: "EXPENSE", nature: "VARIABLE", total: 5_000 },
      { kind: "CARD_REFUND", nature: "FIXED", total: 2_500 },
    ]);
    expect(crossNature).toEqual({
      incomeCents: 0,
      expenseCents: 3_500,
      fixedCents: 0,
      variableCents: 3_500,
    });

    const floored = summarizeLedgerRows([
      { kind: "EXPENSE", nature: "VARIABLE", total: 2_000 },
      { kind: "CARD_REFUND", nature: "VARIABLE", total: 3_500 },
    ]);
    expect(floored).toEqual({
      incomeCents: 0,
      expenseCents: 0,
      fixedCents: 0,
      variableCents: 0,
    });
  });
});

describe("netCategorySlices", () => {
  it("abate diretamente quando o estorno está na mesma categoria sem mexer nas demais", () => {
    const slices = netCategorySlices([
      { id: "cat-food", name: "Alimentação fora", color: "#ef4444", nature: "VARIABLE", total: 9_750 }, // 100,00 - 2,50
      { id: "cat-home", name: "Moradia", color: "#2563eb", nature: "FIXED", total: 200_000 },
    ]);

    expect(slices).toEqual([
      { id: "cat-home", name: "Moradia", color: "#2563eb", nature: "FIXED", totalCents: 200_000 },
      { id: "cat-food", name: "Alimentação fora", color: "#ef4444", nature: "VARIABLE", totalCents: 9_750 },
    ]);
  });

  it("distribui estorno excedente de categoria de receita (ex.: Estornos + R$ 2,50) fechando exatamente com o total líquido", () => {
    // Cenário real 2026-12: compras 616.816 - estornos 9.790 = 607.026
    const slices = netCategorySlices([
      { id: "cat-dining", name: "Alimentação fora", color: "#f97316", nature: "VARIABLE", total: 115_975 },
      { id: "cat-shop", name: "Compras", color: "#8b5cf6", nature: "VARIABLE", total: 500_841 },
      { id: "cat-refunds", name: "Estornos", color: "#10b981", nature: "VARIABLE", total: -3_141 }, // 99Food R$ 2,50 + Dakisao R$ 28,91
      { id: "cat-payments", name: "Pagamentos", color: "#10b981", nature: "FIXED", total: -5_250 },
      { id: null, name: null, color: null, nature: null, total: -1_399 },
    ]);

    const totalCents = slices.reduce((acc, s) => acc + s.totalCents, 0);
    expect(totalCents).toBe(607_026);
    expect(slices.every((s) => s.totalCents > 0)).toBe(true);
    expect(slices.some((s) => s.id === "cat-refunds" || s.id === "cat-payments")).toBe(false);
  });

  it("retorna lista vazia quando estornos superam ou igualam as despesas", () => {
    const slices = netCategorySlices([
      { id: "cat-food", name: "Alimentação", color: "#ef4444", nature: "VARIABLE", total: 2_000 },
      { id: "cat-refunds", name: "Estornos", color: "#10b981", nature: "VARIABLE", total: -3_000 },
    ]);
    expect(slices).toEqual([]);
  });
});

describe("invoiceDueDateForRef", () => {
  it("calcula vencimento com clamp no último dia do mês e rejeita entradas inválidas", () => {
    expect(invoiceDueDateForRef("2027-01", 10)).toBe("2027-01-10");
    expect(invoiceDueDateForRef("2027-02", 31)).toBe("2027-02-28");
    expect(invoiceDueDateForRef("2028-02", 31)).toBe("2028-02-29");
    expect(invoiceDueDateForRef("2027-01", null)).toBeNull();
    expect(invoiceDueDateForRef("2027-13", 10)).toBeNull();
  });
});
