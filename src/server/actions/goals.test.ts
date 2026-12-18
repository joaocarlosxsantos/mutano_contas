import { beforeEach, describe, expect, it, vi } from "vitest";
import { contributeToGoal, createGoal, updateGoalOrigin, upsertEmergencyGoal } from "./goals";

const { query, revalidatePathMock } = vi.hoisted(() => ({
  query: vi.fn(),
  revalidatePathMock: vi.fn(),
}));

vi.mock("next/cache", () => ({
  revalidatePath: (...args: unknown[]) => revalidatePathMock(...args),
}));

vi.mock("@/lib/auth", () => ({
  requireUserId: async () => "owner-1",
}));

vi.mock("@/lib/i18n/server", () => ({
  getLocale: async () => "pt-BR",
}));

vi.mock("@/db", async () => {
  const { drizzle } = await import("drizzle-orm/pg-proxy");
  const db = drizzle((...args) => query(...args));
  (db as unknown as { transaction: (fn: (tx: unknown) => Promise<unknown>) => Promise<unknown> }).transaction = async (fn) => fn(db);
  return { db };
});

function makeGoalForm(extra: Record<string, string> = {}) {
  const fd = new FormData();
  fd.set("name", "Viagem");
  fd.set("kind", "TRIP");
  fd.set("target", "5000");
  fd.set("saved", "1000");
  for (const [k, v] of Object.entries(extra)) fd.set(k, v);
  return fd;
}

describe("goals origin server actions", () => {
  beforeEach(() => {
    query.mockReset();
    revalidatePathMock.mockReset();
  });

  it("createGoal aceita conta própria ativa (CHECKING/INVESTMENT) e revalida /contas", async () => {
    query.mockImplementation(async (statement: string, params: unknown[]) => {
      if (statement.includes('from "accounts"')) {
        expect(params).toContain("acc-1");
        expect(params).toContain("owner-1");
        expect(params).toContain(false);
        return { rows: [["acc-1", "INVESTMENT"]] };
      }
      if (statement.includes('insert into "goals"')) {
        expect(params).toContain("acc-1");
        return { rows: [] };
      }
      return { rows: [] };
    });

    const result = await createGoal({}, makeGoalForm({ accountId: "acc-1" }));
    expect(result).toEqual({ ok: true });
    expect(revalidatePathMock).toHaveBeenCalledWith("/contas");
  });

  it("createGoal aceita origem externa vazia e grava null", async () => {
    query.mockImplementation(async (statement: string, params: unknown[]) => {
      if (statement.includes('from "accounts"')) {
        throw new Error("Should not query accounts for empty origin");
      }
      if (statement.includes('insert into "goals"')) {
        expect(params).toContain(null);
        return { rows: [] };
      }
      return { rows: [] };
    });

    const result = await createGoal({}, makeGoalForm({ accountId: "   " }));
    expect(result).toEqual({ ok: true });
    expect(revalidatePathMock).toHaveBeenCalledWith("/contas");
  });

  it("createGoal bloqueia IDOR, conta arquivada e CREDIT_CARD", async () => {
    // Caso 1: conta de outro usuário ou arquivada (query não retorna linha)
    query.mockResolvedValueOnce({ rows: [] });
    expect(await createGoal({}, makeGoalForm({ accountId: "other-user-acc" }))).toEqual({
      error: "Selecione uma conta válida para vincular a meta.",
    });

    // Caso 2: cartão de crédito
    query.mockResolvedValueOnce({ rows: [["card-1", "CREDIT_CARD"]] });
    expect(await createGoal({}, makeGoalForm({ accountId: "card-1" }))).toEqual({
      error: "Selecione uma conta válida para vincular a meta.",
    });
    expect(revalidatePathMock).not.toHaveBeenCalled();
  });

  it("updateGoalOrigin valida posse da meta, conta válida, origem externa e revalida /contas", async () => {
    // Conta válida
    query
      .mockResolvedValueOnce({ rows: [["acc-2", "CHECKING"]] })
      .mockResolvedValueOnce({ rows: [["goal-1"]] });
    expect(await updateGoalOrigin("goal-1", "acc-2")).toEqual({ ok: true });
    expect(revalidatePathMock).toHaveBeenCalledWith("/contas");

    // Origem externa (null)
    revalidatePathMock.mockReset();
    query.mockResolvedValueOnce({ rows: [["goal-1"]] });
    expect(await updateGoalOrigin("goal-1", null)).toEqual({ ok: true });
    expect(revalidatePathMock).toHaveBeenCalledWith("/contas");

    // Meta de outro usuário
    revalidatePathMock.mockReset();
    query.mockResolvedValueOnce({ rows: [] });
    expect(await updateGoalOrigin("foreign-goal", null)).toEqual({ error: "Meta não encontrada." });
    expect(revalidatePathMock).not.toHaveBeenCalled();

    // Conta inválida (CREDIT_CARD)
    query.mockResolvedValueOnce({ rows: [["card-1", "CREDIT_CARD"]] });
    expect(await updateGoalOrigin("goal-1", "card-1")).toEqual({
      error: "Selecione uma conta válida para vincular a meta.",
    });
  });

  it("upsertEmergencyGoal aceita accountId opcional, origem externa e bloqueia conta inválida", async () => {
    // Criação com conta válida
    query
      .mockResolvedValueOnce({ rows: [["acc-inv", "INVESTMENT"]] }) // resolveGoalAccountId
      .mockResolvedValueOnce({ rows: [] }) // select existing
      .mockResolvedValueOnce({ rows: [] }); // insert
    expect(await upsertEmergencyGoal(600000, "acc-inv")).toEqual({ ok: true });
    expect(revalidatePathMock).toHaveBeenCalledWith("/contas");

    // Atualização preservando comportamento quando accountId é undefined
    revalidatePathMock.mockReset();
    query
      .mockResolvedValueOnce({ rows: [["emg-1"]] }) // select existing
      .mockResolvedValueOnce({ rows: [] }); // update
    expect(await upsertEmergencyGoal(700000)).toEqual({ ok: true });
    expect(revalidatePathMock).toHaveBeenCalledWith("/contas");

    // Atualização explícita para origem externa (null)
    revalidatePathMock.mockReset();
    query
      .mockResolvedValueOnce({ rows: [["emg-1"]] })
      .mockResolvedValueOnce({ rows: [] });
    expect(await upsertEmergencyGoal(700000, null)).toEqual({ ok: true });

    // Conta inválida
    revalidatePathMock.mockReset();
    query.mockResolvedValueOnce({ rows: [] });
    expect(await upsertEmergencyGoal(600000, "missing-acc")).toEqual({
      error: "Selecione uma conta válida para vincular a meta.",
    });
    expect(revalidatePathMock).not.toHaveBeenCalled();
  });
});

describe("contributeToGoal with transfer", () => {
  beforeEach(() => {
    query.mockReset();
    revalidatePathMock.mockReset();
  });

  function makeContributeForm(extra: Record<string, string> = {}) {
    const fd = new FormData();
    fd.set("amount", "200");
    fd.set("mode", "add");
    for (const [k, v] of Object.entries(extra)) fd.set(k, v);
    return fd;
  }

  it("contributeToGoal com sourceAccountId em meta manual gera transferLegs no add e preserva netWorth", async () => {
    const insertedTransactions: unknown[][] = [];

    query.mockImplementation(async (statement: string, params: unknown[]) => {
      if (statement.includes('from "goals"')) {
        return { rows: [[10000, "acc-dest"]] };
      }
      if (statement.includes('from "accounts"') && params.includes("acc-dest")) {
        return { rows: [["acc-dest", "manual", "INVESTMENT", false]] };
      }
      if (statement.includes('from "accounts"') && params.includes("acc-source")) {
        return { rows: [["acc-source", "manual", "CHECKING", false]] };
      }
      if (statement.includes('insert into "transactions"')) {
        insertedTransactions.push(params);
      }
      return { rows: [] };
    });

    const res = await contributeToGoal("goal-1", makeContributeForm({ sourceAccountId: "acc-source", note: "Aporte" }));
    expect(res).toEqual({ ok: true });
    expect(insertedTransactions).toHaveLength(1);
    const params = insertedTransactions[0]!;
    expect(params).toContain("acc-source");
    expect(params).toContain("acc-dest");
    expect(params).toContain("EXPENSE");
    expect(params).toContain("INCOME");
    expect(params).toContain(20000);
    // Ambas as pernas têm mesmo valor (20000), EXPENSE na origem e INCOME no destino -> netWorth invariante
    expect(params.filter((p) => p === 20000)).toHaveLength(2);
    expect(revalidatePathMock).toHaveBeenCalledWith("/contas");
  });

  it("contributeToGoal com sourceAccountId no withdraw inverte origem/destino e respeita piso 0", async () => {
    const insertedTransactions: unknown[][] = [];

    query.mockImplementation(async (statement: string, params: unknown[]) => {
      if (statement.includes('from "goals"')) {
        return { rows: [[15000, "acc-dest"]] };
      }
      if (statement.includes('from "accounts"') && params.includes("acc-dest")) {
        return { rows: [["acc-dest", "manual", "INVESTMENT", false]] };
      }
      if (statement.includes('from "accounts"') && params.includes("acc-source")) {
        return { rows: [["acc-source", "manual", "CHECKING", false]] };
      }
      if (statement.includes('insert into "transactions"')) {
        insertedTransactions.push(params);
      }
      return { rows: [] };
    });

    const res = await contributeToGoal(
      "goal-1",
      makeContributeForm({ amount: "500", mode: "withdraw", sourceAccountId: "acc-source" }),
    );
    expect(res).toEqual({ ok: true });
    expect(insertedTransactions).toHaveLength(1);
    const params = insertedTransactions[0]!;
    // Piso em 0: só tinha 15000, então a transferência é de 15000 (não 50000)
    expect(params.filter((p) => p === 15000)).toHaveLength(2);
    expect(params).not.toContain(50000);
  });

  it("contributeToGoal rejeita sourceAccountId igual, integracao, CREDIT_CARD, de outro userId e meta externa", async () => {
    // 1. Mesmo accountId
    query.mockImplementation(async (statement: string) => {
      if (statement.includes('from "goals"')) return { rows: [[10000, "acc-1"]] };
      if (statement.includes('from "accounts"')) return { rows: [["acc-1", "manual", "CHECKING", false]] };
      return { rows: [] };
    });
    expect(await contributeToGoal("goal-1", makeContributeForm({ sourceAccountId: "acc-1" }))).toEqual({
      error: "A conta de origem deve ser diferente da conta vinculada à meta.",
    });

    // 2. Meta externa
    query.mockImplementation(async (statement: string) => {
      if (statement.includes('from "goals"')) return { rows: [[10000, null]] };
      return { rows: [] };
    });
    expect(await contributeToGoal("goal-1", makeContributeForm({ sourceAccountId: "acc-source" }))).toEqual({
      error: "Metas externas não aceitam transferência entre contas.",
    });

    // 3. Conta vinculada integracao
    query.mockImplementation(async (statement: string) => {
      if (statement.includes('from "goals"')) return { rows: [[10000, "acc-of"]] };
      if (statement.includes('from "accounts"')) return { rows: [["acc-of", "integracao", "CHECKING", false]] };
      return { rows: [] };
    });
    expect(await contributeToGoal("goal-1", makeContributeForm({ sourceAccountId: "acc-source" }))).toEqual({
      error: "A conta vinculada à meta não aceita transferências manuais.",
    });

    // 4. Conta de origem CREDIT_CARD
    query.mockImplementation(async (statement: string, params: unknown[]) => {
      if (statement.includes('from "goals"')) return { rows: [[10000, "acc-dest"]] };
      if (statement.includes('from "accounts"') && params.includes("acc-dest")) {
        return { rows: [["acc-dest", "manual", "INVESTMENT", false]] };
      }
      if (statement.includes('from "accounts"') && params.includes("card-1")) {
        return { rows: [["card-1", "manual", "CREDIT_CARD", false]] };
      }
      return { rows: [] };
    });
    expect(await contributeToGoal("goal-1", makeContributeForm({ sourceAccountId: "card-1" }))).toEqual({
      error: "Selecione uma conta manual válida como origem da transferência.",
    });

    // 5. Conta de origem de outro userId (não encontrada)
    query.mockImplementation(async (statement: string, params: unknown[]) => {
      if (statement.includes('from "goals"')) return { rows: [[10000, "acc-dest"]] };
      if (statement.includes('from "accounts"') && params.includes("acc-dest")) {
        return { rows: [["acc-dest", "manual", "INVESTMENT", false]] };
      }
      if (statement.includes('from "accounts"') && params.includes("foreign-acc")) {
        return { rows: [] };
      }
      return { rows: [] };
    });
    expect(await contributeToGoal("goal-1", makeContributeForm({ sourceAccountId: "foreign-acc" }))).toEqual({
      error: "Selecione uma conta manual válida como origem da transferência.",
    });
  });

  it("contributeToGoal mantém meta externa (accountId = null) sem regressão quando sourceAccountId é omitido", async () => {
    const insertedTransactions: unknown[][] = [];
    query.mockImplementation(async (statement: string) => {
      if (statement.includes('from "goals"')) return { rows: [[5000, null]] };
      if (statement.includes('insert into "transactions"')) insertedTransactions.push([]);
      return { rows: [] };
    });

    const res = await contributeToGoal("goal-ext", makeContributeForm({ amount: "100" }));
    expect(res).toEqual({ ok: true });
    expect(insertedTransactions).toHaveLength(0);
    expect(revalidatePathMock).toHaveBeenCalledWith("/metas");
  });
});
