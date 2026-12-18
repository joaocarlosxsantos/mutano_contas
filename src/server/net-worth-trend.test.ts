import { beforeEach, describe, expect, it, vi } from "vitest";
import { getNetWorthTrend } from "./net-worth-trend";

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

const NOW = new Date("2026-12-18T15:00:00Z"); // 12:00 em São Paulo

function balances(overrides: Record<string, unknown> = {}) {
  return {
    accounts: [{ id: "chk-1", name: "Conta", type: "CHECKING" }],
    availableCents: 100_000,
    investedCents: 0,
    savedInGoalsCents: 0,
    allocatedInAccountsCents: 0,
    debtBalanceCents: 20_000,
    netWorthCents: 80_000,
    needsOpeningBalance: false,
    totalIncomplete: false,
    ...overrides,
  };
}

/** Responde às queries por conteúdo do SQL, na ordem de tabela. */
function mockRows(data: {
  transactions?: unknown[][];
  goals?: unknown[][];
  goalFlows?: unknown[][];
  debtFlows?: unknown[][];
}) {
  query.mockImplementation(async (statement: string, params: unknown[]) => {
    // Toda query do patrimônio escopa pelo userId.
    expect(params).toContain("user-1");
    if (statement.includes('from "transactions"')) return { rows: data.transactions ?? [] };
    if (statement.includes('from "goal_contributions"')) return { rows: data.goalFlows ?? [] };
    if (statement.includes('from "debt_payments"')) return { rows: data.debtFlows ?? [] };
    if (statement.includes('from "goals"')) return { rows: data.goals ?? [] };
    throw new Error(`query inesperada: ${statement}`);
  });
}

beforeEach(() => {
  query.mockReset();
  mockGetBalances.mockReset();
});

describe("getNetWorthTrend", () => {
  it("retorna null sem contas, dívidas nem metas, sem consultar o histórico", async () => {
    mockGetBalances.mockResolvedValue(
      balances({ accounts: [], availableCents: 0, debtBalanceCents: 0, netWorthCents: 0 }),
    );

    const result = await getNetWorthTrend("user-1", NOW);

    expect(result).toBeNull();
    expect(query).not.toHaveBeenCalled();
  });

  it("devolve 12 meses em ordem crescente e ancora o último ponto no patrimônio atual", async () => {
    mockGetBalances.mockResolvedValue(balances());
    mockRows({});

    const result = await getNetWorthTrend("user-1", NOW);

    expect(result).not.toBeNull();
    expect(result!.points).toHaveLength(12);
    expect(result!.points[0].monthKey).toBe("2026-01");
    expect(result!.points[11].monthKey).toBe("2026-12");
    expect(result!.points[11].netWorthCents).toBe(result!.currentNetWorthCents);
    expect(result!.currentNetWorthCents).toBe(80_000);
  });

  it("desfaz receitas e despesas de cada mês sobre o saldo das contas", async () => {
    mockGetBalances.mockResolvedValue(balances());
    mockRows({
      transactions: [
        ["2026-12", "INCOME", 50_000],
        ["2026-11", "EXPENSE", 30_000],
      ],
    });

    const result = await getNetWorthTrend("user-1", NOW);
    const byKey = Object.fromEntries(result!.points.map((p) => [p.monthKey, p]));

    // Início de dezembro: 100k - 50k (receita de dez/26) = 50k
    expect(byKey["2026-12"].accountsCents).toBe(100_000);
    expect(byKey["2026-11"].accountsCents).toBe(50_000);
    // Início de novembro: 50k + 30k (despesa de nov/26) = 80k
    expect(byKey["2026-10"].accountsCents).toBe(80_000);
    expect(byKey["2026-10"].netWorthCents).toBe(60_000);
  });

  it("trata metas sem conta ativa como externas e ignora metas ligadas a conta ativa", async () => {
    mockGetBalances.mockResolvedValue(
      balances({ savedInGoalsCents: 10_000, netWorthCents: 90_000 }),
    );
    mockRows({
      goals: [
        ["goal-ext", null],
        ["goal-linked", "chk-1"],
      ],
      goalFlows: [
        ["goal-ext", "2026-12", 10_000],
        ["goal-linked", "2026-12", 99_000],
      ],
    });

    const result = await getNetWorthTrend("user-1", NOW);
    const last = result!.points[11];
    const prev = result!.points[10];

    expect(last.externalGoalsCents).toBe(10_000);
    // Só o aporte da meta externa é desfeito; a ligada à conta não entra no patrimônio externo.
    expect(prev.externalGoalsCents).toBe(0);
    expect(result!.points[11].netWorthCents).toBe(90_000);
  });

  it("soma pagamentos de dívida de volta à dívida nos meses anteriores", async () => {
    mockGetBalances.mockResolvedValue(balances());
    mockRows({ debtFlows: [["2026-12", 5_000]] });

    const result = await getNetWorthTrend("user-1", NOW);
    const byKey = Object.fromEntries(result!.points.map((p) => [p.monthKey, p]));

    expect(byKey["2026-12"].debtCents).toBe(20_000);
    expect(byKey["2026-11"].debtCents).toBe(25_000);
  });

  it("escopa as consultas de movimento por userId (join de metas e dívidas)", async () => {
    mockGetBalances.mockResolvedValue(balances());
    mockRows({});

    await getNetWorthTrend("user-1", NOW);

    expect(mockGetBalances).toHaveBeenCalledWith("user-1", expect.anything());
    expect(query).toHaveBeenCalledTimes(4);
    for (const [, params] of query.mock.calls) {
      expect(params).toContain("user-1");
    }
  });
});
