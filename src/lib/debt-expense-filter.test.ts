import { describe, expect, it } from "vitest";
import { filterDebtExpenses, type FilterableDebtExpense } from "./debt-expense-filter";

type TestExpense = FilterableDebtExpense & { id: string };

const EXPENSES: TestExpense[] = [
  {
    id: "1",
    description: "Café da Manhã",
    amountCents: 1500,
    accountName: "Nubank",
    categoryName: "Alimentação",
  },
  {
    id: "2",
    description: "Parcela Empréstimo",
    amountCents: 15000,
    accountName: "Itaú",
    categoryName: "Dívidas",
  },
  {
    id: "3",
    description: "Supermercado Central",
    amountCents: 15050,
    accountName: "Cartão Inter",
    categoryName: "Mercado",
  },
  {
    id: "4",
    description: "Aluguel Apartamento",
    amountCents: 125000,
    accountName: null,
    categoryName: null,
  },
];

describe("filterDebtExpenses", () => {
  it("returns all expenses when query is empty, whitespace, or bare currency prefix", () => {
    expect(filterDebtExpenses(EXPENSES, "")).toEqual(EXPENSES);
    expect(filterDebtExpenses(EXPENSES, "   ")).toEqual(EXPENSES);
    expect(filterDebtExpenses(EXPENSES, "R$")).toEqual(EXPENSES);
    expect(filterDebtExpenses(EXPENSES, "r$ ")).toEqual(EXPENSES);
  });

  it("filters by description, account, or category ignoring case and accents", () => {
    expect(filterDebtExpenses(EXPENSES, "cafe").map((e) => e.id)).toEqual(["1"]);
    expect(filterDebtExpenses(EXPENSES, "MANHA").map((e) => e.id)).toEqual(["1"]);
    expect(filterDebtExpenses(EXPENSES, "itau").map((e) => e.id)).toEqual(["2"]);
    expect(filterDebtExpenses(EXPENSES, "alimentacao").map((e) => e.id)).toEqual(["1"]);
    expect(filterDebtExpenses(EXPENSES, "cartao inter").map((e) => e.id)).toEqual(["3"]);
  });

  it("handles null accountName and categoryName safely", () => {
    expect(filterDebtExpenses(EXPENSES, "aluguel").map((e) => e.id)).toEqual(["4"]);
    expect(filterDebtExpenses(EXPENSES, "inexistente")).toEqual([]);
  });

  it("filters by monetary value in integer, comma, dot, and R$ formats", () => {
    expect(filterDebtExpenses(EXPENSES, "150").map((e) => e.id)).toEqual(["2", "3"]);
    expect(filterDebtExpenses(EXPENSES, "150,00").map((e) => e.id)).toEqual(["2"]);
    expect(filterDebtExpenses(EXPENSES, "150.00").map((e) => e.id)).toEqual(["2"]);
    expect(filterDebtExpenses(EXPENSES, "R$ 150").map((e) => e.id)).toEqual(["2", "3"]);
    expect(filterDebtExpenses(EXPENSES, "R$150,00").map((e) => e.id)).toEqual(["2"]);
    expect(filterDebtExpenses(EXPENSES, "150,5").map((e) => e.id)).toEqual(["3"]);
    expect(filterDebtExpenses(EXPENSES, "1.250,00").map((e) => e.id)).toEqual(["4"]);
    expect(filterDebtExpenses(EXPENSES, "1250").map((e) => e.id)).toEqual(["4"]);
  });

  it("matches either text or value when a number appears in description", () => {
    const withNumberInDesc: TestExpense[] = [
      ...EXPENSES,
      {
        id: "5",
        description: "Parcela 150",
        amountCents: 4990,
        accountName: "Caixa",
        categoryName: "Outros",
      },
    ];
    expect(filterDebtExpenses(withNumberInDesc, "150").map((e) => e.id)).toEqual(["2", "3", "5"]);
  });
});
