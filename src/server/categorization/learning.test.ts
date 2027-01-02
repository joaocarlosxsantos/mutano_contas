import { describe, expect, it, vi } from "vitest";
import type { SQL } from "drizzle-orm";
import { PgDialect } from "drizzle-orm/pg-core";
import { normalizeDescription } from "./normalize";
import {
  matchLearnedRule,
  matchLearnedRuleWithSimilarity,
  buildRulesLookupMap,
  learnCategoryRule,
  learnCategoryRulesBatch,
  bootstrapUserRulesFromHistory,
  revertLearnedCategoryRule,
} from "./learning";

describe("Categorization learning logic", () => {
  it("normalizes descriptions consistently for rule learning", () => {
    const raw1 = "IFOOD *RESTAURANTE XPTO 12/05";
    const raw2 = "IFOOD *RESTAURANTE XPTO 15/06";
    expect(normalizeDescription(raw1).key).toBe(normalizeDescription(raw2).key);
  });

  it("matches a learned user rule by normalized pattern", () => {
    const rulesMap = buildRulesLookupMap([
      {
        normalizedPattern: "IFOOD RESTAURANTE XPTO",
        categoryId: "cat_dining",
        kind: "EXPENSE",
        nature: "VARIABLE",
      },
      {
        normalizedPattern: "POSTO SHELL",
        categoryId: "cat_transport",
        kind: "EXPENSE",
        nature: "VARIABLE",
      },
    ]);

    const match1 = matchLearnedRule("IFOOD *RESTAURANTE XPTO 999", "EXPENSE", rulesMap);
    expect(match1).not.toBeNull();
    expect(match1?.categoryId).toBe("cat_dining");
    expect(match1?.nature).toBe("VARIABLE");

    const match2 = matchLearnedRule("POSTO SHELL 44", "EXPENSE", rulesMap);
    expect(match2?.categoryId).toBe("cat_transport");
  });

  it("does not match when kind does not match (e.g. INCOME vs EXPENSE)", () => {
    const rulesMap = buildRulesLookupMap([
      {
        normalizedPattern: "PIX RECEBIDO JOAO",
        categoryId: "cat_extra_income",
        kind: "INCOME",
        nature: null,
      },
    ]);

    // Tentando aplicar para despesa
    const match = matchLearnedRule("PIX RECEBIDO JOAO", "EXPENSE", rulesMap);
    expect(match).toBeNull();

    // Com o tipo correto bate
    const matchIncome = matchLearnedRule("PIX RECEBIDO JOAO", "INCOME", rulesMap);
    expect(matchIncome?.categoryId).toBe("cat_extra_income");
  });

  it("handles descriptions without matching rules gracefully", () => {
    const rulesMap = buildRulesLookupMap([]);
    const match = matchLearnedRule("SUPERMERCADO DESCONHECIDO", "EXPENSE", rulesMap);
    expect(match).toBeNull();
  });

  it("matches cleaned cross-rail merchant keys and checks category kind", () => {
    const rules = buildRulesLookupMap([
      { normalizedPattern: "UBER", categoryId: "transport", kind: "EXPENSE", nature: "VARIABLE" },
      { normalizedPattern: "PADARIA CENTRAL", categoryId: "food", kind: "EXPENSE", nature: "VARIABLE" },
    ]);
    expect(matchLearnedRuleWithSimilarity("UBER *TRIP HELP.UBER.COM 9921", "EXPENSE", rules)?.categoryId).toBe("transport");
    expect(matchLearnedRuleWithSimilarity("PIX ENVIADO PADARIA CENTRAL FILIAL 2", "EXPENSE", rules)?.categoryId).toBe("food");
    expect(matchLearnedRuleWithSimilarity("UBER *TRIP", "INCOME", rules)).toBeNull();
  });

  it("preserva regra consolidada na primeira exceção e troca após a segunda confirmação", async () => {
    let history: Array<{ description: string }> = [{ description: "PIX PADARIA CENTRAL" }];
    const update = vi.fn();
    let selectCount = 0;
    const db = {
      select: () => {
        const currentSelect = ++selectCount;
        const query = {
          from() { return query; },
          where() { return query; },
          limit: async () => currentSelect === 1
            ? [{ id: "cat_new" }]
            : [{ categoryId: "cat_old", matchCount: 5 }],
          then(resolve: (rows: unknown[]) => unknown) {
            return Promise.resolve(history).then(resolve);
          },
        };
        return query;
      },
      insert: () => ({ values: () => ({ onConflictDoUpdate: update }) }),
    } as never;

    await learnCategoryRule(db, { userId: "user", description: "PIX PADARIA CENTRAL", categoryId: "cat_new" });
    expect(update).not.toHaveBeenCalled();

    history = [...history, { description: "PIX PADARIA CENTRAL" }];
    await learnCategoryRule(db, { userId: "user", description: "PIX PADARIA CENTRAL", categoryId: "cat_new" });
    expect(update).toHaveBeenCalledWith(expect.objectContaining({
      set: expect.objectContaining({ categoryId: "cat_new", source: "USER", matchCount: 2 }),
    }));
  });

  it("learnCategoryRulesBatch deduplica por merchantKey, valida categorias e faz upsert em lote", async () => {
    const insertedBatches: unknown[] = [];
    let selectCall = 0;
    const db = {
      select: () => {
        const current = ++selectCall;
        const query = {
          from() { return query; },
          where: async () => {
            if (current === 1) return [{ id: "cat_food" }, { id: "cat_transport" }];
            if (current === 2) return [];
            return [];
          },
        };
        return query;
      },
      insert: () => ({
        values: (rows: unknown) => {
          insertedBatches.push(rows);
          return { onConflictDoUpdate: vi.fn() };
        },
      }),
    } as never;

    const result = await learnCategoryRulesBatch(db, "user-1", [
      { description: "IFOOD *RESTAURANTE A 10/12", categoryId: "cat_food" },
      { description: "IFOOD *RESTAURANTE A 11/12", categoryId: "cat_food" },
      { description: "UBER *TRIP 123", categoryId: "cat_transport" },
      { description: "LOJA INEXISTENTE", categoryId: "cat_invalid" },
    ]);

    expect(result).toEqual({ upserted: 2 });
    expect(insertedBatches).toHaveLength(1);
    const batch = insertedBatches[0] as Array<{ normalizedPattern: string; categoryId: string; matchCount: number }>;
    expect(batch).toHaveLength(2);
    expect(batch.find((r) => r.categoryId === "cat_food")?.matchCount).toBe(2);
    expect(batch.find((r) => r.categoryId === "cat_transport")?.matchCount).toBe(1);
  });

  it("bootstrapUserRulesFromHistory ignora PAGAMENTO COM SALDO no cartão mas aprende receitas reais em CHECKING (Achado #7)", async () => {
    const insertedBatches: unknown[] = [];
    const rows = [
      { description: "PAGAMENTO COM SALDO", categoryId: "cat_salary", kind: "INCOME", nature: "FIXED", date: new Date(), origin: "PLUGGY", accountType: "CREDIT_CARD" },
      { description: "PAGAMENTO RECEBIDO EMPRESA XYZ", categoryId: "cat_salary", kind: "INCOME", nature: "FIXED", date: new Date(), origin: "PLUGGY", accountType: "CHECKING" },
      { description: "SALARIO EMPRESA", categoryId: "cat_salary", kind: "INCOME", nature: "FIXED", date: new Date(), origin: "PLUGGY", accountType: "CHECKING" },
    ];
    const queryChain = {
      from: () => queryChain,
      innerJoin: () => queryChain,
      where: async () => rows,
    };
    const db = {
      select: () => queryChain,
      insert: () => ({
        values: (batchRows: unknown) => {
          insertedBatches.push(batchRows);
          return {
            onConflictDoNothing: () => ({
              returning: async () => [{ id: "rule-1" }, { id: "rule-2" }],
            }),
          };
        },
      }),
    } as never;

    const count = await bootstrapUserRulesFromHistory(db, "user-1");
    expect(count).toBe(2);
    expect(insertedBatches).toHaveLength(1);
    const batch = insertedBatches[0] as Array<{ normalizedPattern: string }>;
    expect(batch.map((r) => r.normalizedPattern)).toEqual([
      normalizeDescription("PAGAMENTO RECEBIDO EMPRESA XYZ").merchantKey,
      "SALARIO EMPRESA",
    ]);
  });

  it("revertLearnedCategoryRule remove regra recem-criada (matchCount=1), decrementa quando > 1 e ignora divergente", async () => {
    const deleteWhere = vi.fn(async () => []);
    const updateSet = vi.fn(() => ({ where: vi.fn(async () => []) }));
    const queue: Array<Array<{ id: string; categoryId: string; source: string; matchCount: number }>> = [
      [{ id: "rule-1", categoryId: "cat_food", source: "USER", matchCount: 1 }],
      [{ id: "rule-2", categoryId: "cat_food", source: "USER", matchCount: 3 }],
      [{ id: "rule-3", categoryId: "cat_other", source: "USER", matchCount: 1 }],
      [{ id: "rule-4", categoryId: "cat_food", source: "AI", matchCount: 1 }],
    ];
    const db = {
      select: () => ({
        from: () => ({
          where: () => ({
            limit: async () => queue.shift() ?? [],
          }),
        }),
      }),
      delete: () => ({ where: deleteWhere }),
      update: () => ({ set: updateSet }),
    } as never;

    const r1 = await revertLearnedCategoryRule(db, { userId: "user-1", description: "PIX PADARIA", expectedCategoryId: "cat_food" });
    expect(r1.reverted).toBe(true);
    expect(deleteWhere).toHaveBeenCalledTimes(1);
    expect(updateSet).not.toHaveBeenCalled();

    const r2 = await revertLearnedCategoryRule(db, { userId: "user-1", description: "PIX PADARIA", expectedCategoryId: "cat_food" });
    expect(r2.reverted).toBe(true);
    expect(updateSet).toHaveBeenCalledTimes(1);

    const r3 = await revertLearnedCategoryRule(db, { userId: "user-1", description: "PIX PADARIA", expectedCategoryId: "cat_food" });
    expect(r3.reverted).toBe(false);

    const r4 = await revertLearnedCategoryRule(db, { userId: "user-1", description: "PIX PADARIA", expectedCategoryId: "cat_food" });
    expect(r4.reverted).toBe(false);
    expect(deleteWhere).toHaveBeenCalledTimes(1);
    expect(updateSet).toHaveBeenCalledTimes(1);
  });

  it("learnCategoryRule usa gte tipado (string ISO) no filtro de data da janela de divergencia, nunca Date cru", async () => {
    const capturedWheres: SQL[] = [];
    let selectCount = 0;
    const db = {
      select: () => {
        const currentSelect = ++selectCount;
        const query = {
          from() { return query; },
          where(condition: SQL) {
            capturedWheres.push(condition);
            return query;
          },
          limit: async () =>
            currentSelect === 1
              ? [{ id: "cat_estornos" }]
              : [{ categoryId: "cat_delivery", matchCount: 5 }],
          then(resolve: (rows: unknown[]) => unknown) {
            return Promise.resolve([{ description: "99Food *Juicy Burger Shop" }]).then(resolve);
          },
        };
        return query;
      },
      insert: () => ({ values: () => ({ onConflictDoUpdate: vi.fn() }) }),
    } as never;

    await learnCategoryRule(db, {
      userId: "user-1",
      description: "99Food *Juicy Burger Shop",
      categoryId: "cat_estornos",
    });

    expect(capturedWheres).toHaveLength(3);
    const compiled = new PgDialect().sqlToQuery(capturedWheres[2]!);
    expect(compiled.sql).toContain('"transactions"."date" >= $');
    expect(compiled.params.some((param) => param instanceof Date)).toBe(false);
    expect(compiled.params.some((param) => typeof param === "string" && /^\d{4}-\d{2}-\d{2}T/.test(param))).toBe(true);
  });

  it("learnCategoryRulesBatch usa gte tipado (string ISO) no filtro de data da janela de divergencia, nunca Date cru", async () => {
    const capturedWheres: SQL[] = [];
    let selectCount = 0;
    const db = {
      select: () => {
        const currentSelect = ++selectCount;
        const query = {
          from() { return query; },
          where: async (condition: SQL) => {
            capturedWheres.push(condition);
            if (currentSelect === 1) return [{ id: "cat_estornos" }];
            if (currentSelect === 2) {
              return [{
                normalizedPattern: normalizeDescription("99Food *Juicy Burger Shop").merchantKey,
                categoryId: "cat_delivery",
                matchCount: 5,
              }];
            }
            return [{ categoryId: "cat_estornos", description: "99Food *Juicy Burger Shop" }];
          },
        };
        return query;
      },
      insert: () => ({ values: () => ({ onConflictDoUpdate: vi.fn() }) }),
    } as never;

    await learnCategoryRulesBatch(db, "user-1", [
      { description: "99Food *Juicy Burger Shop", categoryId: "cat_estornos" },
    ]);

    expect(capturedWheres).toHaveLength(3);
    const compiled = new PgDialect().sqlToQuery(capturedWheres[2]!);
    expect(compiled.sql).toContain('"transactions"."date" >= $');
    expect(compiled.params.some((param) => param instanceof Date)).toBe(false);
    expect(compiled.params.some((param) => typeof param === "string" && /^\d{4}-\d{2}-\d{2}T/.test(param))).toBe(true);
  });
});
