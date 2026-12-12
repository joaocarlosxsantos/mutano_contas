import { and, eq, isNull } from "drizzle-orm";
import { db as defaultDb } from "@/db";
import { accounts, categories, categoryRules, transactions } from "@/db/schema";
import { bootstrapUserRulesFromHistory } from "./learning";
import { categorizeBatch, type CategorizationCategory } from "./index";
import { createEnvironmentCategorizerProvider } from "./provider";

const CHUNK_SIZE = 250;
type RecategorizeDb = typeof defaultDb;

export async function recategorizeUserTransactions(
  dbClient: RecategorizeDb,
  userId: string,
  options: { dryRun?: boolean; bootstrapHistory?: boolean } = {},
) {
  if (!userId) throw new Error("userId is required");
  const rulesBootstrapped = options.bootstrapHistory !== false && !options.dryRun ? await bootstrapUserRulesFromHistory(dbClient, userId) : 0;
  const [categoryRows, ruleRows, ownAccounts, pending] = await Promise.all([
    dbClient.select({ id: categories.id, name: categories.name, kind: categories.kind, nature: categories.nature, keywords: categories.keywords }).from(categories).where(and(eq(categories.userId, userId), eq(categories.archived, false))),
    dbClient.select({ normalizedPattern: categoryRules.normalizedPattern, categoryId: categoryRules.categoryId, source: categoryRules.source }).from(categoryRules).where(eq(categoryRules.userId, userId)),
    dbClient.select({ name: accounts.name }).from(accounts).where(and(eq(accounts.userId, userId), eq(accounts.archived, false))),
    dbClient.select({ id: transactions.id, description: transactions.description, kind: transactions.kind }).from(transactions).where(and(eq(transactions.userId, userId), isNull(transactions.categoryId), eq(transactions.isTransfer, false))),
  ]);
  const categoryOptions: CategorizationCategory[] = categoryRows;
  const userRules = new Map(ruleRows.filter((row) => row.source === "USER").map((row) => [row.normalizedPattern, row.categoryId]));
  const providerCache = new Map(ruleRows.filter((row) => row.source === "AI").flatMap((row) => {
    const category = categoryRows.find((candidate) => candidate.id === row.categoryId);
    return category ? [[row.normalizedPattern, { categoryKey: category.name, confidence: 1 }] as const] : [];
  }));
  const result = await categorizeBatch(pending.map((row) => ({ description: row.description, kind: row.kind })), {
    categories: categoryOptions, userRules, providerCache, ownAccountNames: ownAccounts.map((row) => row.name), provider: createEnvironmentCategorizerProvider(),
  });
  if (!options.dryRun) {
    for (const cacheUpdate of result.aiCacheUpdates) {
      await dbClient.insert(categoryRules).values({ userId, normalizedPattern: cacheUpdate.normalizedKey, categoryId: cacheUpdate.categoryId, source: "AI", updatedAt: new Date() })
        .onConflictDoNothing({ target: [categoryRules.userId, categoryRules.normalizedPattern] });
    }
  }
  let updated = 0;
  if (!options.dryRun) {
    for (let offset = 0; offset < pending.length; offset += CHUNK_SIZE) {
      const chunk = pending.slice(offset, offset + CHUNK_SIZE);
      for (const [index, row] of chunk.entries()) {
        const categorized = result.results[offset + index]!;
        if (!categorized.categoryId && !categorized.isTransfer) continue;
        const saved = await dbClient.update(transactions).set({ categoryId: categorized.categoryId, isTransfer: categorized.isTransfer, ...(categorized.nature ? { nature: categorized.nature } : {}), updatedAt: new Date() })
          .where(and(eq(transactions.id, row.id), eq(transactions.userId, userId), isNull(transactions.categoryId), eq(transactions.isTransfer, false)))
          .returning({ id: transactions.id });
        updated += saved.length;
      }
    }
  }
  return { scanned: pending.length, rulesBootstrapped, updated, byLayer: result.counts };
}
