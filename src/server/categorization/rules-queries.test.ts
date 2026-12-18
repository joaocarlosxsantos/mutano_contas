import { beforeEach, describe, expect, it, vi } from "vitest";
import { PgDialect } from "drizzle-orm/pg-core";

const state = vi.hoisted(() => ({
  results: [] as unknown[][],
  wheres: [] as unknown[],
  limits: [] as number[],
  offsets: [] as number[],
}));

vi.mock("@/db", () => ({
  db: {
    select: () => {
      const rows = state.results.shift() ?? [];
      const builder: Record<string, unknown> = {
        from: () => builder,
        leftJoin: () => builder,
        where: (condition: unknown) => {
          state.wheres.push(condition);
          return builder;
        },
        orderBy: () => builder,
        limit: (value: number) => {
          state.limits.push(value);
          return builder;
        },
        offset: (value: number) => {
          state.offsets.push(value);
          return builder;
        },
        then: (resolve: (value: unknown[]) => unknown, reject: (reason: unknown) => unknown) =>
          Promise.resolve(rows).then(resolve, reject),
      };
      return builder;
    },
  },
}));

import { escapeLikePattern, getCategoryRulesForUser } from "./rules-queries";

const dialect = new PgDialect();

describe("getCategoryRulesForUser", () => {
  beforeEach(() => {
    state.results = [];
    state.wheres = [];
    state.limits = [];
    state.offsets = [];
  });

  it("scopes rules and the category join to the user and returns the total", async () => {
    state.results = [[{ id: "r1", source: "USER", matchCount: 2 }], [{ total: 7 }]];

    const page = await getCategoryRulesForUser("owner", { limit: 10, offset: 20 });

    expect(page.total).toBe(7);
    expect(page.rules).toEqual([{ id: "r1", source: "USER", matchCount: 2 }]);
    expect(state.limits).toEqual([10]);
    expect(state.offsets).toEqual([20]);
    for (const condition of state.wheres) {
      const query = dialect.sqlToQuery(condition as never);
      expect(query.params).toContain("owner");
    }
    const joinQuery = dialect.sqlToQuery(state.wheres[0] as never);
    expect(joinQuery.sql).toContain('"category_rules"."user_id"');
  });

  it("uses default limit 100 and caps limit at 200", async () => {
    state.results = [[], [{ total: 0 }], [], [{ total: 0 }]];

    await getCategoryRulesForUser("owner");
    await getCategoryRulesForUser("owner", { limit: 999, offset: -5 });

    expect(state.limits).toEqual([100, 200]);
    expect(state.offsets).toEqual([0, 0]);
  });

  it("returns an empty page with total 0 when the user has no rules", async () => {
    state.results = [[], [{ total: 0 }]];

    await expect(getCategoryRulesForUser("owner")).resolves.toEqual({ rules: [], total: 0 });
  });

  it("builds a search filter with escaped wildcards and a parametrized pattern", async () => {
    state.results = [[], [{ total: 0 }]];

    await getCategoryRulesForUser("owner", { search: "100%_ok" });

    const query = dialect.sqlToQuery(state.wheres[0] as never);
    expect(query.params).toContain("%100\\%\\_ok%");
    expect(query.sql).not.toContain("100%_ok");
  });
});

describe("escapeLikePattern", () => {
  it("escapes LIKE wildcards and backslashes", () => {
    expect(escapeLikePattern("a%b_c\\d")).toBe("a\\%b\\_c\\\\d");
  });
});
