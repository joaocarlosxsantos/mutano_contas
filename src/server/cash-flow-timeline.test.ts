import { beforeEach, describe, expect, it, vi } from "vitest";
import { getCashFlowTimeline } from "./cash-flow-timeline";

const { query, mockGetBalances } = vi.hoisted(() => ({
  query: vi.fn(),
  mockGetBalances: vi.fn(),
}));

vi.mock("@/db", async () => {
  const { drizzle } = await import("drizzle-orm/pg-proxy");
  return { db: drizzle((...args) => query(...args)) };
});

vi.mock("@/server/queries", () => ({
  getBalances: (...args: unknown[]) => mockGetBalances(...args),
}));

beforeEach(() => {
  query.mockReset();
  mockGetBalances.mockReset();
});

describe("getCashFlowTimeline", () => {
  it("retorna null quando não há nenhuma conta líquida ativa nem evento futuro", async () => {
    mockGetBalances.mockResolvedValue({
      accounts: [
        { id: "inv-1", name: "Corretora", type: "INVESTMENT", balanceCents: 500_000 },
      ],
      availableCents: 0,
    });
    query.mockResolvedValue({ rows: [] });

    const result = await getCashFlowTimeline("user-1", new Date("2026-04-10T12:00:00Z"));
    expect(result).toBeNull();
    expect(mockGetBalances).toHaveBeenCalledWith("user-1", expect.anything());
  });

  it("escopa todas as queries por userId e exclui INVESTMENT e transferências", async () => {
    mockGetBalances.mockResolvedValue({
      accounts: [
        { id: "chk-1", name: "Conta Corrente", type: "CHECKING", balanceCents: 150_000 },
        { id: "inv-1", name: "Investimentos", type: "INVESTMENT", balanceCents: 900_000 },
      ],
      availableCents: 150_000,
    });

    query.mockImplementation(async (statement: string, params: unknown[]) => {
      // Toda query SQL deve filtrar pelo userId
      expect(params).toContain("user-42");

      if (statement.includes('from "transactions"') && statement.includes('"accounts"."type" in')) {
        expect(statement).toContain('"transactions"."is_transfer" =');
        expect(params).toContain("CHECKING");
        expect(params).toContain("SAVINGS");
        expect(params).toContain("CASH");
        expect(params).not.toContain("INVESTMENT");
        return {
          rows: [
            ["2026-04-15T12:00:00.000Z", "Freela", 40_000, "INCOME", false, null],
          ],
        };
      }

      if (statement.includes('from "transactions"')) {
        // Query de candidatos a pagamento de fatura (loadCardInvoicePaymentCandidates)
        return { rows: [] };
      }

      if (statement.includes('from "recurring_rules"')) {
        expect(statement).toContain('"accounts"."type" in');
        expect(params).not.toContain("INVESTMENT");
        return {
          rows: [
            ["r-1", "Aluguel", 100_000, "EXPENSE", 20, 2026, 1, null, null],
          ],
        };
      }

      if (statement.includes('from "bills"')) {
        expect(statement).toContain('"bills"."paid" =');
        return {
          rows: [
            ["Luz", 15_000, 18, 2026, 4, false],
          ],
        };
      }

      if (statement.includes('from "open_finance_invoices"')) {
        return {
          rows: [
            ["card-nu", "2026-04", "Nubank", "Nubank", 15, 25, "2026-04-25T12:00:00.000Z", 35_000],
          ],
        };
      }

      return { rows: [] };
    });

    const result = await getCashFlowTimeline("user-42", new Date("2026-04-10T12:00:00Z"));
    expect(result).not.toBeNull();
    expect(result?.startingBalanceCents).toBe(150_000);
    expect(result?.eventCount).toBe(5);
    expect(result?.summary30.eventCount).toBe(4);
    expect(result?.summary30.totalInflowsCents).toBe(40_000);
    expect(result?.summary30.totalOutflowsCents).toBe(150_000);
    expect(result?.summary30.endingBalanceCents).toBe(40_000);
  });

  it("Achado #2: em 02/01 enxerga pagamento parcial de 28/12 no cartão correto sem afetar outro cartão", async () => {
    mockGetBalances.mockResolvedValue({
      accounts: [{ id: "chk-1", name: "Itaú", type: "CHECKING", balanceCents: 1_000_000 }],
      availableCents: 1_000_000,
    });

    query.mockImplementation(async (statement: string) => {
      if (statement.includes('from "open_finance_invoices"')) {
        return {
          rows: [
            ["card-nu", "2027-01", "Nubank", "Nubank", 1, 10, "2027-01-10T12:00:00.000Z", 300_000],
            ["card-itau", "2027-01", "Cartão Itaú", "Itaú", 25, 5, "2027-01-05T12:00:00.000Z", 700_000],
          ],
        };
      }
      if (statement.includes('from "transactions"') && statement.includes('"accounts"."type" in')) {
        return { rows: [] };
      }
      if (statement.includes('from "transactions"') && !statement.includes('join "accounts"')) {
        // Bruto de compras do ciclo (R$ 7.000 no Itaú -> confirma que totalAmountCents é bruto)
        return { rows: [["card-itau", "2027-01", "2026-12-10T12:00:00.000Z", "EXPENSE", 700_000]] };
      }
      if (statement.includes('from "transactions"')) {
        // Crédito de pagamento parcial feito em 28/12 (fim do mês anterior!) no Cartão Itaú
        return {
          rows: [
            ["card-itau", "CREDIT_CARD", "INCOME", 400_000, "2026-12-28T12:00:00.000Z", "PAGAMENTO COM SALDO", true, false, "2027-01", "POSTED"],
          ],
        };
      }
      return { rows: [] };
    });

    const result = await getCashFlowTimeline("user-42", new Date("2027-01-02T12:00:00Z"));
    expect(result).not.toBeNull();
    // Fatura Itaú (05/01): R$ 7.000 - R$ 4.000 = R$ 3.000
    expect(result?.points.find((p) => p.date === "2027-01-05")?.outflowsCents).toBe(300_000);
    // Fatura Nubank (10/01): preservada integral em R$ 3.000
    expect(result?.points.find((p) => p.date === "2027-01-10")?.outflowsCents).toBe(300_000);
  });

  it("Achado #5: mapeia grossCycleCents sem descartar lançamentos legados com invoiceRef NULL cobertos pelo bounds", async () => {
    mockGetBalances.mockResolvedValue({
      accounts: [{ id: "chk-1", name: "Itaú", type: "CHECKING", balanceCents: 1_000_000 }],
      availableCents: 1_000_000,
    });

    query.mockImplementation(async (statement: string) => {
      if (statement.includes('from "open_finance_invoices"')) {
        return {
          rows: [
            // Pluggy já devolveu líquido R$ 3.000 após pagamento antecipado de R$ 4.000 sobre R$ 7.000 de compras legadas
            ["card-itau", "2027-01", "Cartão Itaú", "Itaú", 25, 5, "2027-01-05T12:00:00.000Z", 300_000],
          ],
        };
      }
      if (statement.includes('from "transactions"') && statement.includes('"accounts"."type" in')) {
        return { rows: [] };
      }
      if (statement.includes('from "transactions"') && !statement.includes('join "accounts"')) {
        // Lançamentos legados sem invoiceRef (null) dentro de [2026-11-26, 2026-12-25] somam R$ 7.000;
        // lançamento fora do ciclo (2026-11-20) não deve entrar no bruto da fatura 2027-01.
        return {
          rows: [
            ["card-itau", null, "2026-12-01T12:00:00.000Z", "EXPENSE", 400_000],
            ["card-itau", null, "2026-12-25T20:00:00.000Z", "EXPENSE", 300_000],
            ["card-itau", null, "2026-11-20T12:00:00.000Z", "EXPENSE", 500_000],
          ],
        };
      }
      if (statement.includes('from "transactions"')) {
        return {
          rows: [
            ["card-itau", "CREDIT_CARD", "INCOME", 400_000, "2026-12-28T12:00:00.000Z", "PAGAMENTO COM SALDO", true, false, "2027-01", "POSTED"],
          ],
        };
      }
      return { rows: [] };
    });

    const result = await getCashFlowTimeline("user-42", new Date("2027-01-02T12:00:00Z"));
    expect(result).not.toBeNull();
    // Guarda contra abatimento duplo usa os R$ 7.000 legados e preserva R$ 3.000 em aberto (não zera)
    expect(result?.points.find((p) => p.date === "2027-01-05")?.outflowsCents).toBe(300_000);
  });

  it("C2: em 2027-01-02 sem open_finance_invoices calcula fallback 2027-01 (R$ 3.269,05) e 2027-02 (R$ 603,68), inclui bills com dueDay null e renda esperada", async () => {
    mockGetBalances.mockResolvedValue({
      accounts: [{ id: "chk-1", name: "Itaú", type: "CHECKING", balanceCents: 103_558 }],
      availableCents: 103_558,
    });

    query.mockImplementation(async (statement: string, params: unknown[]) => {
      expect(params).toContain("user-itau");

      if (statement.includes('from "open_finance_invoices"')) {
        return { rows: [] };
      }
      if (statement.includes('from "accounts"')) {
        return {
          rows: [["card-itau", "Cartão Itaú", "Itaú", 1, 10]],
        };
      }
      if (statement.includes('from "users"')) {
        return {
          rows: [[520_000]],
        };
      }
      if (statement.includes('from "bills"')) {
        return {
          rows: [
            ["Aluguel", 202_208, null, 2027, 1, false],
            ["Outras contas", 128_405, null, 2027, 1, false],
          ],
        };
      }
      if (statement.includes('from "transactions"') && statement.includes('"accounts"."type" in')) {
        return { rows: [] };
      }
      if (statement.includes('from "transactions"') && !statement.includes('join "accounts"')) {
        // Compras + estornos dos ciclos 2027-01 e 2027-02
        return {
          rows: [
            ["card-itau", "2027-01", "2026-12-15T12:00:00.000Z", "EXPENSE", 731_655],
            ["card-itau", "2027-01", "2026-12-07T12:00:00.000Z", "INCOME", 4_750],
            ["card-itau", "2027-02", "2027-01-02T12:00:00.000Z", "EXPENSE", 60_368],
          ],
        };
      }
      if (statement.includes('from "transactions"')) {
        // Candidatos de pagamento: 03/12 (fatura anterior) e 28/12 (parcial de 2027-01)
        return {
          rows: [
            ["card-itau", "CREDIT_CARD", "INCOME", 141_717, "2026-12-03T12:00:00.000Z", "PAGAMENTO COM SALDO", true, false, null, "PENDING"],
            ["card-itau", "CREDIT_CARD", "INCOME", 400_000, "2026-12-28T12:00:00.000Z", "PAGAMENTO COM SALDO", true, false, null, "PENDING"],
          ],
        };
      }
      return { rows: [] };
    });

    const result = await getCashFlowTimeline("user-itau", new Date("2027-01-02T15:00:00Z"));
    expect(result).not.toBeNull();
    expect(result?.eventCount).toBeGreaterThan(0);
    expect(result?.points.find((p) => p.date === "2027-01-05")?.inflowsCents).toBe(520_000);
    expect(result?.points.find((p) => p.date === "2027-01-10")?.outflowsCents).toBe(326_905);
    expect(result?.points.find((p) => p.date === "2027-01-31")?.outflowsCents).toBe(330_613);
    expect(result?.points.find((p) => p.date === "2027-02-05")?.inflowsCents).toBe(520_000);
    expect(result?.points.find((p) => p.date === "2027-02-10")?.outflowsCents).toBe(60_368);
    expect(result?.summary30.totalOutflowsCents).toBe(326_905 + 330_613);
    expect(result?.summary60.totalOutflowsCents).toBe(326_905 + 330_613 + 60_368);
  });

  it("Ressalva Pacote 1 (#3): fatura Open Finance com total nulo ou zero não bloqueia o fallback quando há compras no ciclo", async () => {
    mockGetBalances.mockResolvedValue({
      accounts: [{ id: "chk-1", name: "Itaú", type: "CHECKING", balanceCents: 500_000 }],
      availableCents: 500_000,
    });

    query.mockImplementation(async (statement: string) => {
      if (statement.includes('from "open_finance_invoices"')) {
        // Linha com total nulo e linha com total zero não devem bloquear o fallback
        return {
          rows: [
            ["card-itau", "2027-01", "Cartão Itaú", "Itaú", 1, 10, "2027-01-10T00:00:00.000Z", null],
            ["card-itau", "2027-02", "Cartão Itaú", "Itaú", 1, 10, "2027-02-10T00:00:00.000Z", 0],
          ],
        };
      }
      if (statement.includes('from "accounts"')) {
        return { rows: [["card-itau", "Cartão Itaú", "Itaú", 1, 10]] };
      }
      if (statement.includes('from "users"')) {
        return { rows: [[0]] };
      }
      if (statement.includes('from "transactions"') && !statement.includes('join "accounts"')) {
        return {
          rows: [
            ["card-itau", "2027-01", "2026-12-15T12:00:00.000Z", "EXPENSE", 150_000],
            ["card-itau", "2027-02", "2027-01-02T12:00:00.000Z", "EXPENSE", 45_000],
          ],
        };
      }
      return { rows: [] };
    });

    const result = await getCashFlowTimeline("user-itau", new Date("2027-01-02T15:00:00Z"));
    expect(result?.points.find((p) => p.date === "2027-01-10")?.outflowsCents).toBe(150_000);
    expect(result?.points.find((p) => p.date === "2027-02-10")?.outflowsCents).toBe(45_000);
  });
});
