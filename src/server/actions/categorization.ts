"use server";

import { revalidatePath } from "next/cache";
import { and, asc, eq, gt, inArray, isNull } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/db";
import { accounts, categories, categoryRules, transactions } from "@/db/schema";
import { requireUserId } from "@/lib/auth";
import { recategorizeUserTransactions } from "@/server/categorization/recategorize";
import { normalizeDescription } from "@/server/categorization/normalize";
import { isInvoicePaymentLine } from "@/lib/import-filters";

export async function recategorizeUncategorizedTransactions() {
  const userId = await requireUserId();
  try {
    const result = await recategorizeUserTransactions(db, userId, { bootstrapHistory: true });
    for (const path of ["/lancamentos", "/painel", "/orcamento", "/insights", "/configuracoes"]) {
      revalidatePath(path);
    }
    return { ok: true as const, updated: result.updated, counts: result.byLayer };
  } catch (error) {
    console.error("[recategorizeUncategorizedTransactions]", error);
    return { ok: false as const, error: "Falha ao categorizar." };
  }
}

export type CategoryRuleActionError =
  | "invalid"
  | "rule_not_found"
  | "category_not_found"
  | "kind_mismatch"
  | "failed";

/** Limite de lançamentos alterados por aplicação retroativa. */
const RETRO_MAX_UPDATES = 500;
const RETRO_BATCH_SIZE = 500;

const idSchema = z.string().trim().min(1).max(64);

function fail(error: CategoryRuleActionError) {
  return { ok: false as const, error };
}

/** Varre lançamentos sem categoria (paginado por id) e devolve os que batem com a regra. */
async function findRetroactiveMatchIds(
  userId: string,
  pattern: string,
  kind: "INCOME" | "EXPENSE",
): Promise<string[]> {
  const matched: string[] = [];
  let lastId = "";
  for (;;) {
    const batch = await db
      .select({ id: transactions.id, description: transactions.description, accountType: accounts.type })
      .from(transactions)
      .innerJoin(accounts, and(eq(accounts.id, transactions.accountId), eq(accounts.userId, userId)))
      .where(
        and(
          eq(transactions.userId, userId),
          isNull(transactions.categoryId),
          eq(transactions.isTransfer, false),
          eq(transactions.isCardPayment, false),
          eq(transactions.kind, kind),
          gt(transactions.id, lastId),
        ),
      )
      .orderBy(asc(transactions.id))
      .limit(RETRO_BATCH_SIZE);

    for (const row of batch) {
      if (row.accountType === "CREDIT_CARD" && kind === "INCOME" && isInvoicePaymentLine(row.description)) continue;
      if (normalizeDescription(row.description).merchantKey !== pattern) continue;
      matched.push(row.id);
      if (matched.length >= RETRO_MAX_UPDATES) return matched;
    }
    if (batch.length < RETRO_BATCH_SIZE) return matched;
    lastId = batch[batch.length - 1].id;
  }
}

/** Troca a categoria de uma regra aprendida. Mantém o mesmo tipo (receita/despesa). */
export async function updateCategoryRule(id: string, categoryId: string) {
  const parsed = z.object({ id: idSchema, categoryId: idSchema }).strict().safeParse({ id, categoryId });
  if (!parsed.success) return fail("invalid");
  const userId = await requireUserId();
  try {
    const [rule] = await db
      .select({ id: categoryRules.id, kind: categories.kind })
      .from(categoryRules)
      .innerJoin(categories, and(eq(categories.id, categoryRules.categoryId), eq(categories.userId, userId)))
      .where(and(eq(categoryRules.id, parsed.data.id), eq(categoryRules.userId, userId)))
      .limit(1);
    if (!rule) return fail("rule_not_found");

    const [target] = await db
      .select({ kind: categories.kind })
      .from(categories)
      .where(
        and(
          eq(categories.id, parsed.data.categoryId),
          eq(categories.userId, userId),
          eq(categories.archived, false),
        ),
      )
      .limit(1);
    if (!target) return fail("category_not_found");
    if (target.kind !== rule.kind) return fail("kind_mismatch");

    const [updated] = await db
      .update(categoryRules)
      .set({ categoryId: parsed.data.categoryId, source: "USER", matchCount: 1, updatedAt: new Date() })
      .where(and(eq(categoryRules.id, parsed.data.id), eq(categoryRules.userId, userId)))
      .returning({ id: categoryRules.id });
    if (!updated) return fail("rule_not_found");

    for (const path of ["/configuracoes", "/lancamentos", "/orcamento", "/painel"]) revalidatePath(path);
    return { ok: true as const };
  } catch (error) {
    console.error("[updateCategoryRule]", error);
    return fail("failed");
  }
}

/** Remove uma regra aprendida. Os lançamentos já categorizados não mudam. */
export async function deleteCategoryRule(id: string) {
  const parsed = idSchema.safeParse(id);
  if (!parsed.success) return fail("invalid");
  const userId = await requireUserId();
  try {
    const deleted = await db
      .delete(categoryRules)
      .where(and(eq(categoryRules.id, parsed.data), eq(categoryRules.userId, userId)))
      .returning({ id: categoryRules.id });
    if (deleted.length === 0) return fail("rule_not_found");

    for (const path of ["/configuracoes", "/lancamentos", "/painel"]) revalidatePath(path);
    return { ok: true as const };
  } catch (error) {
    console.error("[deleteCategoryRule]", error);
    return fail("failed");
  }
}

/** Aplica a regra a lançamentos sem categoria que batem com ela (até 500). */
export async function applyCategoryRuleToExisting(id: string) {
  const parsed = idSchema.safeParse(id);
  if (!parsed.success) return fail("invalid");
  const userId = await requireUserId();
  try {
    const [rule] = await db
      .select({
        normalizedPattern: categoryRules.normalizedPattern,
        categoryId: categories.id,
        kind: categories.kind,
        nature: categories.nature,
        archived: categories.archived,
      })
      .from(categoryRules)
      .innerJoin(categories, and(eq(categories.id, categoryRules.categoryId), eq(categories.userId, userId)))
      .where(and(eq(categoryRules.id, parsed.data), eq(categoryRules.userId, userId)))
      .limit(1);
    if (!rule) return fail("rule_not_found");
    if (rule.archived) return fail("category_not_found");

    const matchedIds = await findRetroactiveMatchIds(userId, rule.normalizedPattern, rule.kind);
    if (matchedIds.length === 0) return { ok: true as const, updated: 0 };

    const updated = await db
      .update(transactions)
      .set({ categoryId: rule.categoryId, nature: rule.nature, updatedAt: new Date() })
      .where(
        and(
          eq(transactions.userId, userId),
          isNull(transactions.categoryId),
          eq(transactions.isTransfer, false),
          eq(transactions.isCardPayment, false),
          eq(transactions.kind, rule.kind),
          inArray(transactions.id, matchedIds),
        ),
      )
      .returning({ id: transactions.id });

    for (const path of ["/lancamentos", "/orcamento", "/painel", "/insights"]) revalidatePath(path);
    return { ok: true as const, updated: updated.length };
  } catch (error) {
    console.error("[applyCategoryRuleToExisting]", error);
    return fail("failed");
  }
}
