import { describe, expect, it, vi } from "vitest";
import { categorizeBatch, categorizeDeterministic, type CategorizationCategory } from "./index";
import { normalizeDescription } from "./normalize";

const categories: CategorizationCategory[] = [
  { id: "salary", name: "Salário", kind: "INCOME", nature: "FIXED", keywords: ["salario", "folha"] },
  { id: "extra", name: "Renda extra", kind: "INCOME", nature: "VARIABLE", keywords: ["pix recebido", "estorno"] },
  { id: "earnings", name: "Rendimentos", kind: "INCOME", nature: "VARIABLE", keywords: ["rendimento", "dividendo"] },
  { id: "home", name: "Contas de casa", kind: "EXPENSE", nature: "FIXED", keywords: ["enel", "debito automatico"] },
  { id: "debt", name: "Dívidas e juros", kind: "EXPENSE", nature: "FIXED", keywords: ["iof", "juros"] },
  { id: "health", name: "Saúde", kind: "EXPENSE", nature: "FIXED", keywords: ["drogasil", "farmacia"] },
  { id: "subscriptions", name: "Assinaturas", kind: "EXPENSE", nature: "FIXED", keywords: ["netflix", "spotify"] },
  { id: "market", name: "Mercado", kind: "EXPENSE", nature: "VARIABLE", keywords: ["carrefour", "atacadao"] },
  { id: "dining", name: "Alimentação fora", kind: "EXPENSE", nature: "VARIABLE", keywords: ["ifood", "restaurante"] },
  { id: "transport", name: "Transporte", kind: "EXPENSE", nature: "VARIABLE", keywords: ["uber", "posto"] },
  { id: "shopping", name: "Compras", kind: "EXPENSE", nature: "VARIABLE", keywords: ["amazon", "shopee"] },
  { id: "leisure", name: "Lazer", kind: "EXPENSE", nature: "VARIABLE", keywords: [] },
  { id: "other", name: "Outros", kind: "EXPENSE", nature: "VARIABLE", keywords: [] },
];

describe("pure categorization pipeline", () => {
  it("normalizes Itaú/acquirer prefixes, dates, installments and city suffixes", () => {
    expect(normalizeDescription("IFD*PIZZARIA DO ZE SAO PAULO BRA 01/03").key).toBe("PIZZARIA DO ZE");
    expect(normalizeDescription("COMPRA CARTAO 14/10/2026 DROGASIL BARUERI BR PARC 02/12").key).toBe("DROGASIL");
    expect(normalizeDescription("DEB AUT ENEL").key).toBe("ENEL");
    expect(normalizeDescription("PAGAMENTO BOLETO SABESP").key).toBe("SABESP");
    const card = normalizeDescription("COMPRA CARTAO PAG*PADARIA XYZ 042 SAO PAULO SP");
    const pix = normalizeDescription("PIX ENVIADO PADARIA XYZ LTDA");
    expect(card.merchantKey).toBe("PADARIA XYZ");
    expect(pix.merchantKey).toBe(card.merchantKey);
    expect(normalizeDescription("PIX ENVIADO MERCADO BOM PRECO CPF 123.456.789-00").providerDescription).toBe("PIX ENVIADO MERCADO BOM PRECO");
    expect(normalizeDescription("UBER *TRIP HELP.UBER.COM 9921").merchantKey).toBe("UBER");
  });

  it("applies exact income, own-account transfer and card-payment suggestion rules", () => {
    expect(categorizeDeterministic({ description: "SALARIO EMPRESA", kind: "INCOME" }, categories).categoryId).toBe("salary");
    expect(categorizeDeterministic({ description: "REND PAGO APLICACAO CDB", kind: "INCOME" }, categories).categoryId).toBe("earnings");
    expect(categorizeDeterministic({ description: "PIX RECEBIDO - TERCEIRO", kind: "INCOME" }, categories).categoryId).toBe("extra");
    expect(categorizeDeterministic({ description: "PIX TRANSF JOAO SILVA", kind: "EXPENSE" }, categories, new Map(), ["Joao Silva"]))
      .toMatchObject({ categoryId: null, isTransfer: true, layer: "rule" });
    expect(categorizeDeterministic({ description: "PAGTO CARTAO ITAU", kind: "EXPENSE" }, categories))
      .toMatchObject({ categoryId: null, isTransfer: false, suggestIsCardPayment: true });
  });

  it("uses MCC and the Brazilian merchant dictionary for known merchants", () => {
    expect(categorizeDeterministic({ description: "IFD*PIZZARIA", kind: "EXPENSE" }, categories).categoryId).toBe("dining");
    expect(categorizeDeterministic({ description: "LOJA SEM NOME", kind: "EXPENSE", payeeMCC: 5411 }, categories).categoryId).toBe("market");
    expect(categorizeDeterministic({ description: "MP*DROGASIL", kind: "EXPENSE" }, categories).categoryId).toBe("health");
    expect(categorizeDeterministic({ description: "DROGARIA SAO PAULO", kind: "EXPENSE" }, categories).categoryId).toBe("health");
    expect(categorizeDeterministic({ description: "IMPOSTO PREDIAL", kind: "EXPENSE" }, categories).categoryId).toBeNull();
    expect(categorizeDeterministic({ description: "DEBITO AUTOMATICO ACADEMIA", kind: "EXPENSE" }, categories).categoryId).toBeNull();
    for (const [mcc, categoryId] of [[5499, "market"], [5813, "dining"], [5977, "health"], [5995, "shopping"], [4900, "home"], [4814, "home"], [7011, "leisure"], [8011, "health"]] as const) {
      expect(categorizeDeterministic({ description: "ESTABELECIMENTO", kind: "EXPENSE", payeeMCC: mcc }, categories).categoryId).toBe(categoryId);
    }
  });

  it("prioritizes a user's correction over exact rules, dictionary, and AI", async () => {
    const description = "IOF NETFLIX";
    const key = normalizeDescription(description).key;
    const userRules = new Map([[key, "market"]]);
    const provider = { categorize: vi.fn(async () => [{ categoryKey: "subscriptions", confidence: 0.99 }]) };
    const result = await categorizeBatch([{ description, kind: "EXPENSE" }], { categories, userRules, provider });
    expect(result.results[0]).toMatchObject({ categoryId: "market", layer: "user" });
    expect(provider.categorize).not.toHaveBeenCalled();
  });

  it("prioritizes exact rules over the dictionary and dictionary over AI", async () => {
    const rule = await categorizeBatch([{ description: "IOF NETFLIX", kind: "EXPENSE" }], {
      categories,
      provider: { categorize: vi.fn(async () => [{ categoryKey: "subscriptions", confidence: 0.99 }]) },
    });
    expect(rule.results[0]).toMatchObject({ categoryId: "debt", layer: "rule" });
    const dictionary = await categorizeBatch([{ description: "NETFLIX.COM", kind: "EXPENSE" }], {
      categories,
      provider: { categorize: vi.fn(async () => [{ categoryKey: "shopping", confidence: 0.99 }]) },
    });
    expect(dictionary.results[0]).toMatchObject({ categoryId: "subscriptions", layer: "dictionary" });
  });

  it("sends only sanitized normalized descriptions to the injectable provider", async () => {
    let providerInput: readonly string[] = [];
    const provider = { categorize: vi.fn(async (descriptions: readonly string[]) => { providerInput = descriptions; return [{ categoryKey: "other", confidence: 0.95 }]; }) };
    const result = await categorizeBatch([{
      description: "PIX ENVIADO Mercado Bom Preco CPF 123.456.789-00 CHAVE PIX maria.souza@example.com AG 1234 CONTA 987654321",
      kind: "EXPENSE",
    }], { categories, provider });
    const serialized = JSON.stringify(providerInput);
    expect(provider.categorize).toHaveBeenCalledTimes(1);
    expect(serialized).toBe('["PIX ENVIADO MERCADO BOM PRECO"]');
    expect(serialized).not.toMatch(/123|987654321|example|CONTA|AG/);
    expect(result.results[0]).toMatchObject({ categoryId: "other", layer: "provider" });
  });

  it("ignores low-confidence suggestions and reports per-layer counts", async () => {
    const result = await categorizeBatch([
      { description: "SPOTIFY", kind: "EXPENSE" },
      { description: "LOJA DESCONHECIDA", kind: "EXPENSE" },
    ], { categories, provider: { categorize: vi.fn(async () => [null, { categoryKey: "shopping", confidence: 0.2 }]) } });
    expect(result.results.map((row) => row.categoryId)).toEqual(["subscriptions", null]);
    expect(result.counts).toMatchObject({ dictionary: 1, none: 1, provider: 0 });
  });

  it("classifies investment applications and redemptions as transfers while keeping taxes and earnings separate", () => {
    for (const description of [
      "APLICACAO EM CDB",
      "Aporte em fundo DI",
      "RESGATE TESOURO DIRETO",
      "Guardar dinheiro caixinha",
      "COMPRA DE TITULO PUBLICO",
    ]) {
      expect(categorizeDeterministic({ description, kind: "EXPENSE" }, categories))
        .toMatchObject({ isTransfer: true, categoryId: null, nature: null, suggestIsCardPayment: false, layer: "rule" });
    }

    expect(categorizeDeterministic({ description: "MOVIMENTACAO", kind: "EXPENSE", operationType: "INVESTMENT_TRANSFER" }, categories))
      .toMatchObject({ isTransfer: true, categoryId: null, layer: "rule" });
    expect(categorizeDeterministic({ description: "RESGATE RDB", kind: "INCOME" }, categories))
      .toMatchObject({ isTransfer: true, categoryId: null, layer: "rule" });

    expect(categorizeDeterministic({ description: "IOF SOBRE APLICACAO CDB", kind: "EXPENSE", operationType: "INVESTMENT_TRANSFER" }, categories))
      .toMatchObject({ isTransfer: false, categoryId: "debt", layer: "rule" });
    expect(categorizeDeterministic({ description: "IRRF RESGATE FUNDO", kind: "EXPENSE" }, categories))
      .toMatchObject({ isTransfer: false });
    expect(categorizeDeterministic({ description: "TAXA DE ADMINISTRACAO FUNDO", kind: "EXPENSE" }, categories))
      .toMatchObject({ isTransfer: false });
    expect(categorizeDeterministic({ description: "RENDIMENTO CDB", kind: "INCOME" }, categories))
      .toMatchObject({ isTransfer: false, categoryId: "earnings", layer: "rule" });
  });

  it("never classifies PAGAMENTO COM SALDO on credit card as Salário even with legacy 'pagamento' keyword or polluted learned rule, while keeping refund/cashback", () => {
    const legacyCategories: CategorizationCategory[] = [
      { id: "salary", name: "Salário", kind: "INCOME", nature: "FIXED", keywords: ["salario", "salário", "pagamento", "folha"] },
      ...categories.filter((c) => c.id !== "salary"),
    ];
    const pollutedUserRules = new Map([[normalizeDescription("PAGAMENTO COM SALDO").merchantKey, "salary"]]);

    expect(
      categorizeDeterministic(
        { description: "PAGAMENTO COM SALDO", kind: "INCOME", accountType: "CREDIT_CARD" },
        legacyCategories,
        pollutedUserRules,
      ),
    ).toMatchObject({ categoryId: null, isTransfer: false, suggestIsCardPayment: true, layer: "rule" });

    expect(
      categorizeDeterministic(
        { description: "Pagamento de fatura Fatura Paga Latam Pass I", kind: "EXPENSE", accountType: "CHECKING" },
        legacyCategories,
      ),
    ).toMatchObject({ categoryId: null, isTransfer: false, suggestIsCardPayment: true, layer: "rule" });

    // Estorno e cashback no cartão continuam funcionando normalmente
    expect(
      categorizeDeterministic(
        { description: "ESTORNO UBER", kind: "INCOME", accountType: "CREDIT_CARD" },
        legacyCategories,
      ),
    ).toMatchObject({ categoryId: "extra", isTransfer: false, suggestIsCardPayment: false });

    expect(
      categorizeDeterministic(
        { description: "CASHBACK ITAU", kind: "INCOME", accountType: "CREDIT_CARD" },
        legacyCategories,
      ),
    ).toMatchObject({ isTransfer: false, suggestIsCardPayment: false });
    expect(
      categorizeDeterministic(
        { description: "CASHBACK ITAU", kind: "INCOME", accountType: "CREDIT_CARD" },
        legacyCategories,
      ).categoryId,
    ).not.toBe("salary");
  });

  it("Achado #1 e #7: não sequestra despesas comuns, Pix no Crédito no cartão nem receitas em conta corrente", () => {
    const userRules = new Map([[normalizeDescription("PAGAMENTO VIA PIX DENTISTA").merchantKey, "health"]]);

    // Despesas bancárias comuns com prefixos genéricos continuam categorizadas normalmente
    expect(
      categorizeDeterministic({ description: "PAGAMENTO PIX UBER", kind: "EXPENSE", accountType: "CHECKING" }, categories),
    ).toMatchObject({ categoryId: "transport", suggestIsCardPayment: false });
    expect(
      categorizeDeterministic({ description: "PAGAMENTO EFETUADO ENEL", kind: "EXPENSE", accountType: "CHECKING" }, categories),
    ).toMatchObject({ categoryId: "home", suggestIsCardPayment: false });
    expect(
      categorizeDeterministic({ description: "PAGAMENTO ONLINE NETFLIX", kind: "EXPENSE", accountType: "CHECKING" }, categories),
    ).toMatchObject({ categoryId: "subscriptions", suggestIsCardPayment: false });

    // Pix no Crédito (EXPENSE em CREDIT_CARD) continua sendo compra e respeita regra aprendida do dono
    expect(
      categorizeDeterministic(
        { description: "PAGAMENTO VIA PIX DENTISTA", kind: "EXPENSE", accountType: "CREDIT_CARD" },
        categories,
        userRules,
      ),
    ).toMatchObject({ categoryId: "health", suggestIsCardPayment: false, layer: "user" });

    // Receitas em conta corrente (ou sem accountType) não viram pagamento de fatura
    expect(
      categorizeDeterministic({ description: "PAGAMENTO RECEBIDO EMPRESA XYZ", kind: "INCOME", accountType: "CHECKING" }, categories),
    ).toMatchObject({ suggestIsCardPayment: false });
    expect(
      categorizeDeterministic({ description: "PAGAMENTO RECEBIDO EMPRESA XYZ", kind: "INCOME" }, categories),
    ).toMatchObject({ suggestIsCardPayment: false });
    expect(
      categorizeDeterministic({ description: "PAGAMENTO PIX CLIENTE", kind: "INCOME", accountType: "CHECKING" }, categories),
    ).toMatchObject({ suggestIsCardPayment: false });
  });
});
