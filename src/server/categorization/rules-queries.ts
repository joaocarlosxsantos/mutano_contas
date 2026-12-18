import { and, desc, eq, ilike, or, sql } from "drizzle-orm";
import { db } from "@/db";
import { categories, categoryRules } from "@/db/schema";

export const DEFAULT_RULES_LIMIT = 100;
export const MAX_RULES_LIMIT = 200;
const MAX_SEARCH_LENGTH = 80;

export type CategoryRuleSource = "USER" | "AI";

export type CategoryRuleRow = {
  id: string;
  normalizedPattern: string;
  categoryId: string;
  categoryName: string | null;
  categoryKind: "INCOME" | "EXPENSE" | null;
  categoryColor: string | null;
  source: CategoryRuleSource;
  matchCount: number;
  updatedAt: Date;
};

export type CategoryRulesOptions = { search?: string; limit?: number; offset?: number };

export type CategoryRulesPage = { rules: CategoryRuleRow[]; total: number };

/** Escapa curingas do LIKE para que a busca do usuário seja sempre texto literal. */
export function escapeLikePattern(value: string): string {
  return value.replace(/[\\%_]/g, (char) => `\\${char}`);
}

function clampLimit(limit: number | undefined): number {
  if (!Number.isFinite(limit)) return DEFAULT_RULES_LIMIT;
  return Math.min(MAX_RULES_LIMIT, Math.max(1, Math.floor(limit as number)));
}

function clampOffset(offset: number | undefined): number {
  if (!Number.isFinite(offset)) return 0;
  return Math.max(0, Math.floor(offset as number));
}

/**
 * Regras aprendidas do usuário, com a categoria atual (quando ainda existe).
 * Todo acesso é escopado por `userId`, inclusive o join com `categories`.
 */
export async function getCategoryRulesForUser(
  userId: string,
  opts: CategoryRulesOptions = {},
): Promise<CategoryRulesPage> {
  const limit = clampLimit(opts.limit);
  const offset = clampOffset(opts.offset);
  const search = opts.search?.trim().slice(0, MAX_SEARCH_LENGTH) ?? "";
  const pattern = search ? `%${escapeLikePattern(search)}%` : null;

  const categoryJoin = and(eq(categories.id, categoryRules.categoryId), eq(categories.userId, userId));
  const where = and(
    eq(categoryRules.userId, userId),
    pattern ? or(ilike(categoryRules.normalizedPattern, pattern), ilike(categories.name, pattern)) : undefined,
  );

  const [rows, countRows] = await Promise.all([
    db
      .select({
        id: categoryRules.id,
        normalizedPattern: categoryRules.normalizedPattern,
        categoryId: categoryRules.categoryId,
        categoryName: categories.name,
        categoryKind: categories.kind,
        categoryColor: categories.color,
        source: categoryRules.source,
        matchCount: categoryRules.matchCount,
        updatedAt: categoryRules.updatedAt,
      })
      .from(categoryRules)
      .leftJoin(categories, categoryJoin)
      .where(where)
      .orderBy(desc(categoryRules.updatedAt), desc(categoryRules.id))
      .limit(limit)
      .offset(offset),
    db
      .select({ total: sql<number>`count(*)::int` })
      .from(categoryRules)
      .leftJoin(categories, categoryJoin)
      .where(where),
  ]);

  return {
    rules: rows.map((row) => ({ ...row, source: row.source === "AI" ? "AI" : "USER" })),
    total: Number(countRows[0]?.total ?? 0),
  };
}
