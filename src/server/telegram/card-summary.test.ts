import { describe, expect, it, vi } from "vitest";

vi.mock("@/db", () => ({
  db: {
    select: () => {
      throw new Error("Must provide connection in tests");
    },
  },
}));

import {
  formatCardSummary,
  loadCardSummariesData,
  loadCardSummary,
  sanitizeCardName,
  sanitizePurchaseDescription,
  type CardSummaryData,
} from "./card-summary";

describe("card-summary (TDD para /cartao)", () => {
  it("sem cartão cadastrado retorna mensagem amigável", () => {
    const text = formatCardSummary([]);
    expect(text).toContain("Você ainda não tem um cartão cadastrado");
    expect(text).toContain("Contas");
  });

  it("formata bloco de cartão com fatura atual, limite disponível e últimas 5 compras", () => {
    const cards: CardSummaryData[] = [
      {
        id: "card-1",
        name: "Nubank Roxinho",
        invoiceCents: 45050, // R$ 450,50
        invoiceRef: "2026-11",
        dueDay: 10,
        availableLimitCents: 250000, // R$ 2.500,00
        totalLimitCents: 500000,
        recentPurchases: [
          { description: "Supermercado Extra", amountCents: 15000, date: new Date("2026-11-08T12:00Z") },
          { description: "Farmácia Droga Raia", amountCents: 4590, date: new Date("2026-11-07T12:00Z") },
          { description: "Posto Shell Combustível", amountCents: 20000, date: new Date("2026-11-05T12:00Z") },
          { description: "iFood Restaurante", amountCents: 3500, date: new Date("2026-11-04T12:00Z") },
          { description: "Cafeteria Grão", amountCents: 1960, date: new Date("2026-11-02T12:00Z") },
        ],
      },
    ];

    const reply = formatCardSummary(cards);
    expect(reply).toContain("Nubank Roxinho");
    expect(reply).toContain("Fatura atual: R$ 450,50");
    expect(reply).toContain("Limite disponível: R$ 2.500,00");
    expect(reply).toContain("Últimas compras:");
    expect(reply).toContain("Supermercado Extra");
    expect(reply).toContain("R$ 150,00");
    expect(reply).toContain("Cafeteria Grão");
  });

  it("limita a 5 cartões na resposta e exibe blocos separados", () => {
    const cards: CardSummaryData[] = Array.from({ length: 7 }, (_, i) => ({
      id: `card-${i}`,
      name: `Cartão Banco ${i + 1}`,
      invoiceCents: (i + 1) * 10000,
      recentPurchases: [],
    }));

    const reply = formatCardSummary(cards);
    expect(reply).toContain("Cartão Banco 1");
    expect(reply).toContain("Cartão Banco 5");
    expect(reply).not.toContain("Cartão Banco 6"); // limite de 5 cartões
  });

  it("sanitiza nome do cartão e máscara números longos além de 4 dígitos", () => {
    expect(sanitizeCardName("Cartão 1234 5678 9876 5432")).toBe("Cartão Final 5432");
    expect(sanitizeCardName("Nubank Final 4321")).toBe("Nubank Final 4321");
    expect(sanitizeCardName("Itaú Click\n\tMalicioso")).toBe("Itaú Click Malicioso");
  });

  it("escapa caracteres de controle e quebras de linha em descrições de compras", () => {
    const clean = sanitizePurchaseDescription("Mercado Livre\n\r/start token=xyz\tTentativa");
    expect(clean).not.toContain("\n");
    expect(clean).not.toContain("\r");
    expect(clean).not.toContain("\t");
    expect(clean).toContain("Mercado Livre");
  });

  it("trata cartão sem compras recentes e sem limite configurado de forma amigável", () => {
    const cards: CardSummaryData[] = [
      {
        id: "card-empty",
        name: "Cartão Inter",
        invoiceCents: 0,
        recentPurchases: [],
      },
    ];

    const reply = formatCardSummary(cards);
    expect(reply).toContain("Cartão Inter");
    expect(reply).toContain("Fatura atual: R$ 0,00");
    expect(reply).toContain("Limite disponível: não informado");
    expect(reply).toContain("Nenhuma compra recente registrada");
  });

  describe("loadCardSummary (queries com mock de conexão e escopo)", () => {
    it("sem cartões retorna mensagem amigável", async () => {
      const mockConn = {
        select: vi.fn().mockReturnValue({
          from: vi.fn().mockReturnValue({
            where: vi.fn().mockReturnValue({
              limit: vi.fn().mockResolvedValue([]),
            }),
          }),
        }),
      };

      const result = await loadCardSummary(
        "user-test-1",
        mockConn as unknown as Parameters<typeof loadCardSummary>[1],
      );
      expect(result).toContain("Você ainda não tem um cartão cadastrado");
      expect(mockConn.select).toHaveBeenCalledTimes(1);
    });

    it("carrega dados do cartão, fatura, limite disponível e últimas 5 compras com escopo do usuário", async () => {
      const capturedWheres: unknown[] = [];
      let selectCallCount = 0;

      const mockConn = {
        select: vi.fn().mockImplementation(() => {
          selectCallCount++;
          const currentCall = selectCallCount;

          const chain = {
            from: vi.fn().mockImplementation(() => chain),
            innerJoin: vi.fn().mockImplementation(() => chain),
            where: vi.fn().mockImplementation((whereClause) => {
              capturedWheres.push(whereClause);

              return {
                limit: vi.fn().mockImplementation(() => {
                  if (currentCall === 1) {
                    // Busca cartões
                    return Promise.resolve([
                      {
                        id: "card-99",
                        name: "Mastercard Platinum 1234 5678 9012 3456",
                        institution: "Banco X",
                        closingDay: 20,
                        dueDay: 28,
                        creditLimitCents: 500000,
                        availableCreditCents: null,
                      },
                    ]);
                  }
                  if (currentCall === 3) {
                    // Busca fatura Open Finance (não encontra)
                    return Promise.resolve([]);
                  }
                  return Promise.resolve([]);
                }),
                orderBy: vi.fn().mockReturnValue({
                  limit: vi.fn().mockImplementation(() => {
                    // Call 5: últimas compras
                    return Promise.resolve([
                      { description: "Posto Ipiranga", amountCents: 12000, date: new Date("2026-11-09T10:00Z") },
                      { description: "Padaria Pão Quente\n", amountCents: 2500, date: new Date("2026-11-08T09:00Z") },
                    ]);
                  }),
                }),
                then: vi.fn().mockImplementation((resolve) => {
                  if (currentCall === 2) {
                    // Call 2: candidatos a pagamento de fatura
                    return Promise.resolve([]).then(resolve);
                  }
                  // Call 4: soma das transações da fatura
                  return Promise.resolve([{ total: 14500 }]).then(resolve);
                }),
              };
            }),
          };
          return chain;
        }),
      };

      const result = await loadCardSummary(
        "user-owner-123",
        mockConn as unknown as Parameters<typeof loadCardSummary>[1],
        new Date("2026-11-10T12:00Z"),
      );

      expect(result).toContain("Mastercard Platinum Final 3456");
      expect(result).toContain("Fatura atual: R$ 145,00");
      // Limite total 500000 - 14500 = 485500 (R$ 4.855,00)
      expect(result).toContain("Limite disponível: R$ 4.855,00");
      expect(result).toContain("Posto Ipiranga");
      expect(result).toContain("Padaria Pão Quente");
      expect(result).not.toContain("\nPadaria");

      expect(capturedWheres.length).toBeGreaterThanOrEqual(1);
    });

    it("C1: closingDay=1, dueDay=10 em 2027-01-02 retorna fatura fechada 2027-01 (R$ 3.269,05) e preserva aberta 2027-02 (R$ 603,68)", async () => {
      let selectCallCount = 0;
      const mockConn = {
        select: vi.fn().mockImplementation(() => {
          selectCallCount++;
          const currentCall = selectCallCount;
          const chain = {
            from: vi.fn().mockImplementation(() => chain),
            innerJoin: vi.fn().mockImplementation(() => chain),
            where: vi.fn().mockImplementation(() => ({
              limit: vi.fn().mockImplementation(() => {
                if (currentCall === 1) {
                  return Promise.resolve([
                    {
                      id: "card-itau",
                      name: "Cartão Itaú",
                      institution: "Itaú",
                      closingDay: 1,
                      dueDay: 10,
                      creditLimitCents: 1_050_000,
                      availableCreditCents: 620_237,
                    },
                  ]);
                }
                // Calls 3 (OF 2027-01) e 5 (OF 2027-02): sem registros em open_finance_invoices
                return Promise.resolve([]);
              }),
              orderBy: vi.fn().mockReturnValue({
                limit: vi.fn().mockResolvedValue([
                  { description: "Restaurante", amountCents: 8_500, date: new Date("2026-12-31T12:00:00Z") },
                ]),
              }),
              then: vi.fn().mockImplementation((resolve) => {
                if (currentCall === 2) {
                  // Candidatos a pagamento: 28/12 (R$ 4.000 da 2027-01) e 03/12 (R$ 1.417,17 da 2026-12)
                  return Promise.resolve([
                    {
                      accountId: "card-itau",
                      accountType: "CREDIT_CARD",
                      kind: "INCOME",
                      amountCents: 141_717,
                      date: new Date("2026-12-03T12:00:00Z"),
                      description: "PAGAMENTO COM SALDO",
                      isCardPayment: true,
                      isTransfer: false,
                      invoiceRef: null,
                      externalStatus: "PENDING",
                    },
                    {
                      accountId: "card-itau",
                      accountType: "CREDIT_CARD",
                      kind: "INCOME",
                      amountCents: 400_000,
                      date: new Date("2026-12-28T12:00:00Z"),
                      description: "PAGAMENTO COM SALDO",
                      isCardPayment: true,
                      isTransfer: false,
                      invoiceRef: null,
                      externalStatus: "PENDING",
                    },
                  ]).then(resolve);
                }
                if (currentCall === 4) {
                  // Bruto líquido de estornos do ciclo fechado 2027-01
                  return Promise.resolve([{ total: 726_905 }]).then(resolve);
                }
                if (currentCall === 6) {
                  // Bruto do ciclo aberto 2027-02
                  return Promise.resolve([{ total: 60_368 }]).then(resolve);
                }
                return Promise.resolve([]).then(resolve);
              }),
            })),
          };
          return chain;
        }),
      };

      const cards = await loadCardSummariesData(
        "user-itau",
        mockConn as unknown as Parameters<typeof loadCardSummariesData>[1],
        new Date("2027-01-02T15:00:00Z"),
      );

      expect(cards).toHaveLength(1);
      expect(cards[0]).toMatchObject({
        id: "card-itau",
        invoiceRef: "2027-01",
        invoiceCents: 326_905,
        invoiceStatus: "closed",
        nextInvoiceRef: "2027-02",
        nextInvoiceCents: 60_368,
        nextInvoiceDueDate: "2027-02-10",
      });

      const formatted = formatCardSummary(cards);
      expect(formatted).toContain("3.269,05");
      expect(formatted).toContain("Próxima fatura (2027-02)");
      expect(formatted).toContain("603,68");
    });

    it("Ressalva Pacote 1 (#5): sem availableCreditCents do banco, desconta fatura fechada + aberta do limite disponível", async () => {
      let selectCallCount = 0;
      const mockConn = {
        select: vi.fn().mockImplementation(() => {
          selectCallCount++;
          const currentCall = selectCallCount;
          const chain = {
            from: vi.fn().mockImplementation(() => chain),
            innerJoin: vi.fn().mockImplementation(() => chain),
            where: vi.fn().mockImplementation(() => ({
              limit: vi.fn().mockImplementation(() => {
                if (currentCall === 1) {
                  return Promise.resolve([
                    {
                      id: "card-itau",
                      name: "Cartão Itaú",
                      institution: "Itaú",
                      closingDay: 1,
                      dueDay: 10,
                      creditLimitCents: 1_050_000,
                      availableCreditCents: null,
                    },
                  ]);
                }
                return Promise.resolve([]);
              }),
              orderBy: vi.fn().mockReturnValue({
                limit: vi.fn().mockResolvedValue([]),
              }),
              then: vi.fn().mockImplementation((resolve) => {
                if (currentCall === 2) {
                  return Promise.resolve([
                    {
                      accountId: "card-itau",
                      accountType: "CREDIT_CARD",
                      kind: "INCOME",
                      amountCents: 400_000,
                      date: new Date("2026-12-28T12:00:00Z"),
                      description: "PAGAMENTO COM SALDO",
                      isCardPayment: true,
                      isTransfer: false,
                      invoiceRef: null,
                      externalStatus: "PENDING",
                    },
                  ]).then(resolve);
                }
                if (currentCall === 4) return Promise.resolve([{ total: 726_905 }]).then(resolve);
                if (currentCall === 6) return Promise.resolve([{ total: 60_368 }]).then(resolve);
                return Promise.resolve([]).then(resolve);
              }),
            })),
          };
          return chain;
        }),
      };

      const cards = await loadCardSummariesData(
        "user-itau",
        mockConn as unknown as Parameters<typeof loadCardSummariesData>[1],
        new Date("2027-01-02T15:00:00Z"),
      );

      expect(cards[0]).toMatchObject({
        invoiceCents: 326_905,
        nextInvoiceCents: 60_368,
        availableLimitCents: 1_050_000 - (326_905 + 60_368),
      });
    });
  });
});
