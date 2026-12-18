import { beforeEach, describe, expect, it, vi } from "vitest";

const { query, revalidatePathMock, pendingRules } = vi.hoisted(() => ({
  query: vi.fn(),
  revalidatePathMock: vi.fn(),
  pendingRules: { current: [] as Array<{ id: string; goalId: string; amountCents: number; dayOfMonth: number; note?: string | null }> },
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

vi.mock("@/server/queries", () => ({
  getGoalRecurringStatus: async () => ({ pending: pendingRules.current }),
}));

vi.mock("@/db", async () => {
  const { drizzle } = await import("drizzle-orm/pg-proxy");
  const db = drizzle((...args) => query(...args));
  (db as unknown as { transaction: (fn: (tx: unknown) => Promise<unknown>) => Promise<unknown> }).transaction = async (fn) => fn(db);
  return { db };
});

import { createGoalRecurringRule, generateGoalRecurring } from "./goal-recurring";

function makeRuleForm(extra: Record<string, string> = {}) {
  const fd = new FormData();
  fd.set("goalId", "goal-1");
  fd.set("amount", "200");
  fd.set("dayOfMonth", "5");
  fd.set("startMonth", "2026-12");
  for (const [k, v] of Object.entries(extra)) fd.set(k, v);
  return fd;
}

describe("goal-recurring server actions", () => {
  beforeEach(() => {
    query.mockReset();
    revalidatePathMock.mockReset();
    pendingRules.current = [];
  });

  it("createGoalRecurringRule bloqueia meta vinculada a conta Open Finance (integracao)", async () => {
    query.mockImplementation(async (statement: string) => {
      if (statement.includes('from "goals"')) {
        return { rows: [["goal-1", "acc-of"]] };
      }
      if (statement.includes('from "accounts"')) {
        return { rows: [["acc-of", "integracao"]] };
      }
      throw new Error(`Unexpected query: ${statement}`);
    });

    const result = await createGoalRecurringRule({}, makeRuleForm());
    expect(result).toEqual({
      error:
        "Esta meta está vinculada a uma conta Open Finance. O saldo é atualizado automaticamente — desvincule a conta para usar aporte recorrente manual.",
    });
    expect(revalidatePathMock).not.toHaveBeenCalled();
  });

  it("createGoalRecurringRule permite meta vinculada a conta manual", async () => {
    query.mockImplementation(async (statement: string) => {
      if (statement.includes('from "goals"')) {
        return { rows: [["goal-1", "acc-man"]] };
      }
      if (statement.includes('from "accounts"')) {
        return { rows: [["acc-man", "manual"]] };
      }
      if (statement.includes('insert into "goal_recurring_rules"')) {
        return { rows: [] };
      }
      return { rows: [] };
    });

    const result = await createGoalRecurringRule({}, makeRuleForm());
    expect(result).toEqual({ ok: true });
    expect(revalidatePathMock).toHaveBeenCalledWith("/metas");
  });

  it("generateGoalRecurring ignora metas integradas e retorna erro quando todas são integracao", async () => {
    pendingRules.current = [{ id: "rule-of", goalId: "goal-of", amountCents: 15000, dayOfMonth: 5 }];

    query.mockImplementation(async (statement: string) => {
      if (statement.includes('from "goals"')) {
        return { rows: [["goal-of", "acc-of"]] };
      }
      if (statement.includes('from "accounts"')) {
        return { rows: [["acc-of", "integracao", "CHECKING", false]] };
      }
      throw new Error(`Unexpected query: ${statement}`);
    });

    const result = await generateGoalRecurring({ year: 2026, month: 12 });
    expect(result).toEqual({
      created: 0,
      skippedIntegrated: 1,
      error: "As metas selecionadas estão vinculadas a contas Open Finance e são atualizadas automaticamente.",
    });
    expect(revalidatePathMock).not.toHaveBeenCalled();
  });

  it("generateGoalRecurring gera transferência entre contas manuais quando sourceAccountId é informado", async () => {
    pendingRules.current = [
      { id: "rule-man", goalId: "goal-man", amountCents: 25000, dayOfMonth: 10, note: "Reserva" },
      { id: "rule-of", goalId: "goal-of", amountCents: 10000, dayOfMonth: 10 },
    ];

    const insertedTransactions: unknown[][] = [];

    query.mockImplementation(async (statement: string, params: unknown[]) => {
      if (statement.includes('from "goals"')) {
        return {
          rows: [
            ["goal-man", "acc-dest"],
            ["goal-of", "acc-of"],
          ],
        };
      }
      if (statement.includes('from "accounts"') && params.includes("acc-source")) {
        return { rows: [["acc-source", "manual", "CHECKING", false]] };
      }
      if (statement.includes('from "accounts"')) {
        return {
          rows: [
            ["acc-dest", "manual", "INVESTMENT", false],
            ["acc-of", "integracao", "CHECKING", false],
          ],
        };
      }
      if (statement.includes('insert into "goal_contributions"')) {
        return { rows: [["goal-man", 25000, "rule-man"]] };
      }
      if (statement.includes('update "goals"')) {
        return { rows: [] };
      }
      if (statement.includes('insert into "transactions"')) {
        insertedTransactions.push(params);
        return { rows: [] };
      }
      return { rows: [] };
    });

    const result = await generateGoalRecurring({ year: 2026, month: 12 }, undefined, "acc-source");
    expect(result).toEqual({ created: 1, skippedIntegrated: 1 });
    expect(insertedTransactions).toHaveLength(1);
    const txParams = insertedTransactions[0]!;
    expect(txParams).toContain("acc-source");
    expect(txParams).toContain("acc-dest");
    expect(txParams).toContain("EXPENSE");
    expect(txParams).toContain("INCOME");
    expect(txParams).toContain(25000);
    expect(revalidatePathMock).toHaveBeenCalledWith("/contas");
  });
});
