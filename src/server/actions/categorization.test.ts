import { beforeEach, describe, expect, it, vi } from "vitest";
import { PgDialect } from "drizzle-orm/pg-core";

const state = vi.hoisted(() => ({
  selects: [] as unknown[][],
  updates: [] as { set: Record<string, unknown>; where: unknown }[],
  updateReturning: [] as unknown[][],
  deletes: [] as unknown[],
  deleteReturning: [] as unknown[][],
  revalidated: [] as string[],
}));

vi.mock("@/lib/auth", () => ({ requireUserId: async () => "owner" }));
vi.mock("next/cache", () => ({
  revalidatePath: (path: string) => {
    state.revalidated.push(path);
  },
}));
vi.mock("@/db", () => ({
  db: {
    select: () => {
      const rows = state.selects.shift() ?? [];
      const builder: Record<string, unknown> = {
        from: () => builder,
        innerJoin: () => builder,
        where: () => builder,
        orderBy: () => builder,
        limit: () => builder,
        then: (resolve: (value: unknown[]) => unknown, reject: (reason: unknown) => unknown) =>
          Promise.resolve(rows).then(resolve, reject),
      };
      return builder;
    },
    update: () => ({
      set: (values: Record<string, unknown>) => ({
        where: (condition: unknown) => {
          state.updates.push({ set: values, where: condition });
          return { returning: async () => state.updateReturning.shift() ?? [] };
        },
      }),
    }),
    delete: () => ({
      where: (condition: unknown) => {
        state.deletes.push(condition);
        return { returning: async () => state.deleteReturning.shift() ?? [] };
      },
    }),
  },
}));

import { normalizeDescription } from "@/server/categorization/normalize";
import { applyCategoryRuleToExisting, deleteCategoryRule, updateCategoryRule } from "./categorization";

const dialect = new PgDialect();
const PATTERN = normalizeDescription("UBER *TRIP HELP.UBER.COM 9921").merchantKey;

function sqlOf(condition: unknown) {
  return dialect.sqlToQuery(condition as never);
}

describe("updateCategoryRule", () => {
  beforeEach(() => {
    state.selects = [];
    state.updates = [];
    state.updateReturning = [];
    state.revalidated = [];
  });

  it("rejects invalid input before touching the database", async () => {
    await expect(updateCategoryRule("", "cat")).resolves.toEqual({ ok: false, error: "invalid" });
    expect(state.updates).toHaveLength(0);
  });

  it("returns rule_not_found when the rule does not belong to the user", async () => {
    state.selects = [[]];
    await expect(updateCategoryRule("rule-1", "cat-1")).resolves.toEqual({ ok: false, error: "rule_not_found" });
    expect(state.updates).toHaveLength(0);
  });

  it("returns category_not_found when the target category is missing or archived", async () => {
    state.selects = [[{ id: "rule-1", kind: "EXPENSE" }], []];
    await expect(updateCategoryRule("rule-1", "cat-x")).resolves.toEqual({ ok: false, error: "category_not_found" });
    expect(state.updates).toHaveLength(0);
  });

  it("refuses to move a rule to a category of a different kind", async () => {
    state.selects = [[{ id: "rule-1", kind: "EXPENSE" }], [{ kind: "INCOME" }]];
    await expect(updateCategoryRule("rule-1", "cat-income")).resolves.toEqual({ ok: false, error: "kind_mismatch" });
    expect(state.updates).toHaveLength(0);
  });

  it("updates the rule as a user correction, scoped to the owner", async () => {
    state.selects = [[{ id: "rule-1", kind: "EXPENSE" }], [{ kind: "EXPENSE" }]];
    state.updateReturning = [[{ id: "rule-1" }]];

    await expect(updateCategoryRule("rule-1", "cat-2")).resolves.toEqual({ ok: true });

    expect(state.updates).toHaveLength(1);
    expect(state.updates[0].set).toMatchObject({ categoryId: "cat-2", source: "USER", matchCount: 1 });
    expect(sqlOf(state.updates[0].where).params).toEqual(expect.arrayContaining(["rule-1", "owner"]));
    expect(state.revalidated).toEqual(expect.arrayContaining(["/configuracoes", "/lancamentos", "/orcamento", "/painel"]));
  });
});

describe("deleteCategoryRule", () => {
  beforeEach(() => {
    state.deletes = [];
    state.deleteReturning = [];
    state.revalidated = [];
  });

  it("returns a friendly error when nothing was deleted", async () => {
    state.deleteReturning = [[]];
    await expect(deleteCategoryRule("rule-foreign")).resolves.toEqual({ ok: false, error: "rule_not_found" });
  });

  it("deletes with the owner scope and revalidates the settings page", async () => {
    state.deleteReturning = [[{ id: "rule-1" }]];

    await expect(deleteCategoryRule("rule-1")).resolves.toEqual({ ok: true });

    expect(sqlOf(state.deletes[0]).params).toEqual(expect.arrayContaining(["rule-1", "owner"]));
    expect(state.revalidated).toEqual(expect.arrayContaining(["/configuracoes", "/lancamentos", "/painel"]));
  });
});

describe("applyCategoryRuleToExisting", () => {
  beforeEach(() => {
    state.selects = [];
    state.updates = [];
    state.updateReturning = [];
    state.revalidated = [];
  });

  const rule = { normalizedPattern: PATTERN, categoryId: "cat-transport", kind: "EXPENSE", nature: "VARIABLE", archived: false };

  it("returns rule_not_found for a rule of another user", async () => {
    state.selects = [[]];
    await expect(applyCategoryRuleToExisting("rule-x")).resolves.toEqual({ ok: false, error: "rule_not_found" });
  });

  it("returns zero updates and writes nothing when no pending transaction matches", async () => {
    state.selects = [
      [rule],
      [{ id: "t1", description: "PADARIA XYZ 2020" }],
    ];

    await expect(applyCategoryRuleToExisting("rule-1")).resolves.toEqual({ ok: true, updated: 0 });
    expect(state.updates).toHaveLength(0);
  });

  it("updates only the matching transactions, with the category kind and nature", async () => {
    state.selects = [
      [rule],
      [
        { id: "t1", description: "UBER *TRIP HELP.UBER.COM 1111" },
        { id: "t2", description: "PADARIA XYZ 2020" },
        { id: "t3", description: "UBER *TRIP HELP.UBER.COM 3333" },
      ],
    ];
    state.updateReturning = [[{ id: "t1" }, { id: "t3" }]];

    await expect(applyCategoryRuleToExisting("rule-1")).resolves.toEqual({ ok: true, updated: 2 });

    const update = state.updates[0];
    expect(update.set).toMatchObject({ categoryId: "cat-transport", nature: "VARIABLE" });
    const query = sqlOf(update.where);
    expect(query.params).toEqual(expect.arrayContaining(["owner", "EXPENSE", false, "t1", "t3"]));
    expect(query.params).not.toContain("t2");
    expect(query.sql).toContain('"transactions"."is_transfer"');
    expect(query.sql).toContain('"transactions"."category_id" is null');
    expect(state.revalidated).toEqual(expect.arrayContaining(["/lancamentos", "/orcamento", "/painel", "/insights"]));
  });

  it("stops collecting at 500 matches", async () => {
    const matching = Array.from({ length: 500 }, (_, index) => ({
      id: `t${String(index).padStart(4, "0")}`,
      description: "UBER *TRIP HELP.UBER.COM 1111",
    }));
    state.selects = [[rule], matching, [{ id: "never-read", description: "UBER" }]];
    state.updateReturning = [matching.map((row) => ({ id: row.id }))];

    const result = await applyCategoryRuleToExisting("rule-1");

    expect(result).toEqual({ ok: true, updated: 500 });
    expect(state.selects).toHaveLength(1);
    // owner + isTransfer(false) + isCardPayment(false) + kind + 500 ids
    expect(sqlOf(state.updates[0].where).params).toHaveLength(504);
  });

  it("Achado #7: aplica regra de receita em conta corrente (PAGAMENTO RECEBIDO) mas pula pagamento de fatura no cartão", async () => {
    const incomePattern = normalizeDescription("PAGAMENTO RECEBIDO EMPRESA XYZ").merchantKey;
    const incomeRule = { normalizedPattern: incomePattern, categoryId: "cat-salary", kind: "INCOME", nature: "FIXED", archived: false };
    state.selects = [
      [incomeRule],
      [
        { id: "t-checking", description: "PAGAMENTO RECEBIDO EMPRESA XYZ", accountType: "CHECKING" },
        { id: "t-card", description: "PAGAMENTO RECEBIDO EMPRESA XYZ", accountType: "CREDIT_CARD" },
      ],
    ];
    state.updateReturning = [[{ id: "t-checking" }]];

    await expect(applyCategoryRuleToExisting("rule-inc")).resolves.toEqual({ ok: true, updated: 1 });
    const query = sqlOf(state.updates[0].where);
    expect(query.params).toContain("t-checking");
    expect(query.params).not.toContain("t-card");
  });
});
