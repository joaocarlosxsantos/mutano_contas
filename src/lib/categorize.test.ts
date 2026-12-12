import { describe, expect, it } from "vitest";
import { suggestCategoryForInput, type SuggestableCategory } from "./categorize";

const categories: SuggestableCategory[] = [
  { id: "cat-salary", name: "Salário", kind: "INCOME", nature: "FIXED", keywords: ["salario", "folha"] },
  { id: "cat-food", name: "Alimentação fora", kind: "EXPENSE", nature: "VARIABLE", keywords: ["ifood", "restaurante", "cafe"] },
  { id: "cat-market", name: "Mercado", kind: "EXPENSE", nature: "VARIABLE", keywords: [] },
  { id: "cat-leisure", name: "Lazer", kind: "EXPENSE", nature: "VARIABLE", keywords: [] },
  { id: "cat-health", name: "Saúde", kind: "EXPENSE", nature: "FIXED", keywords: ["farmacia", "drogaria"] },
];

describe("suggestCategoryForInput", () => {
  it("sugere categoria a partir de palavras-chave configuradas", () => {
    expect(suggestCategoryForInput("iFood pizzaria", categories, "EXPENSE")).toEqual({
      id: "cat-food",
      name: "Alimentação fora",
      nature: "VARIABLE",
    });
    expect(suggestCategoryForInput("Farmácia São Paulo", categories, "EXPENSE")?.id).toBe("cat-health");
    expect(suggestCategoryForInput("Salário mensal", categories, "INCOME")?.id).toBe("cat-salary");
  });

  it("usa dicionário padrão e nome da categoria quando keywords está vazio", () => {
    expect(suggestCategoryForInput("Compra no Carrefour", categories, "EXPENSE")?.id).toBe("cat-market");
    expect(suggestCategoryForInput("Lazer fim de semana", categories, "EXPENSE")?.id).toBe("cat-leisure");
  });

  it("respeita o tipo (INCOME/EXPENSE) e retorna null sem correspondência", () => {
    expect(suggestCategoryForInput("Salário", categories, "EXPENSE")).toBeNull();
    expect(suggestCategoryForInput("a", categories, "EXPENSE")).toBeNull();
    expect(suggestCategoryForInput("Transferência genérica xyz", categories, "EXPENSE")).toBeNull();
  });
});
