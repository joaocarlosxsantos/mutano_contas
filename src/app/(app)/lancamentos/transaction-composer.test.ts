import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Locale } from "@/lib/i18n/config";

const language = vi.hoisted(() => ({ value: "pt-BR" as Locale }));
vi.mock("@/lib/i18n/context", () => ({ useLocale: () => language.value }));
vi.mock("@/server/actions/transactions", () => ({ createTransaction: vi.fn() }));

import { TransactionComposer } from "./transaction-composer";

const categories = [
  { id: "c1", name: "Mercado", kind: "EXPENSE" as const, nature: "VARIABLE" as const, color: "#10b981", keywords: ["mercado"] },
  { id: "c2", name: "Salário", kind: "INCOME" as const, nature: "FIXED" as const, color: "#2563eb", keywords: ["salario"] },
];

const accounts = [{ id: "a1", name: "Conta Principal" }];

beforeEach(() => {
  language.value = "pt-BR";
});

describe("TransactionComposer (Lançamento Rápido)", () => {
  it("exibe apenas os 3 campos essenciais por padrão e recolhe detalhes em Mais opções (PT-BR)", () => {
    const html = renderToStaticMarkup(createElement(TransactionComposer, { categories, accounts }));
    expect(html).toContain('name="amount"');
    expect(html).toContain('name="description"');
    expect(html).toContain('name="accountId"');
    expect(html).toContain("Mais opções");
    expect(html).toContain('aria-expanded="false"');
    expect(html).toContain('data-quick-details="closed"');
    expect(html).toContain('class="hidden" data-quick-details="closed"');
    expect(html).toContain('name="notes"');
  });

  it("localiza o formulário rápido em inglês", () => {
    language.value = "en";
    const html = renderToStaticMarkup(createElement(TransactionComposer, { categories, accounts }));
    expect(html).toContain("More options");
    expect(html).toContain("Add transaction");
    expect(html).toContain("Notes");
  });
});
