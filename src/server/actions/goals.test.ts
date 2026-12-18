import { beforeEach, describe, expect, it, vi } from "vitest";
import { createGoal, updateGoalOrigin, upsertEmergencyGoal } from "./goals";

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
  return { db: drizzle((...args) => query(...args)) };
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
