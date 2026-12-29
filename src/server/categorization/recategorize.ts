import { and, eq, inArray, isNull } from "drizzle-orm";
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
    dbClient.select({ id: accounts.id, name: accounts.name, type: accounts.type }).from(accounts).where(and(eq(accounts.userId, userId), eq(accounts.archived, false))),
    dbClient.select({ id: transactions.id, accountId: transactions.accountId, description: transactions.description, kind: transactions.kind }).from(transactions).where(and(eq(transactions.userId, userId), isNull(transactions.categoryId), eq(transactions.isTransfer, false), eq(transactions.isCardPayment, false))),
  ]);
  const categoryOptions: CategorizationCategory[] = categoryRows;
  const accountTypeById = new Map(ownAccounts.map((row) => [row.id, row.type]));
  const userRules = new Map(ruleRows.filter((row) => row.source === "USER").map((row) => [row.normalizedPattern, row.categoryId]));
  const providerCache = new Map(ruleRows.filter((row) => row.source === "AI").flatMap((row) => {
    const category = categoryRows.find((candidate) => candidate.id === row.categoryId);
    return category ? [[row.normalizedPattern, { categoryKey: category.name, confidence: 1 }] as const] : [];
  }));
  const result = await categorizeBatch(pending.map((row) => ({ description: row.description, kind: row.kind, accountType: accountTypeById.get(row.accountId) })), {
    categories: categoryOptions, userRules, providerCache, ownAccountNames: ownAccounts.map((row) => row.name), provider: createEnvironmentCategorizerProvider(),
  });
  if (!options.dryRun && result.aiCacheUpdates.length > 0) {
    const nowDate = new Date();
    for (let offset = 0; offset < result.aiCacheUpdates.length; offset += CHUNK_SIZE) {
      const chunk = result.aiCacheUpdates.slice(offset, offset + CHUNK_SIZE);
      await dbClient.insert(categoryRules)
        .values(chunk.map((cacheUpdate) => ({
          userId,
          normalizedPattern: cacheUpdate.normalizedKey,
          categoryId: cacheUpdate.categoryId,
          source: "AI" as const,
          updatedAt: nowDate,
        })))
        .onConflictDoNothing({ target: [categoryRules.userId, categoryRules.normalizedPattern] });
    }
  }
  let updated = 0;
  if (!options.dryRun) {
    const nowDate = new Date();
    const groups = new Map<string, { categoryId: string | null; isTransfer: boolean; nature: typeof transactions.$inferInsert.nature; ids: string[] }>();
    for (let index = 0; index < pending.length; index++) {
      const row = pending[index]!;
      const categorized = result.results[index]!;
      if (!categorized.categoryId && !categorized.isTransfer) continue;
      const groupKey = `${categorized.categoryId ?? ""}\u0000${categorized.isTransfer ? "1" : "0"}\u0000${categorized.nature ?? ""}`;
      let group = groups.get(groupKey);
      if (!group) {
        group = {
          categoryId: categorized.categoryId,
          isTransfer: categorized.isTransfer,
          nature: categorized.nature ?? undefined,
          ids: [],
        };
        groups.set(groupKey, group);
      }
      group.ids.push(row.id);
    }
    for (const group of groups.values()) {
      for (let offset = 0; offset < group.ids.length; offset += CHUNK_SIZE) {
        const idsChunk = group.ids.slice(offset, offset + CHUNK_SIZE);
        const saved = await dbClient.update(transactions)
          .set({ categoryId: group.categoryId, isTransfer: group.isTransfer, ...(group.nature ? { nature: group.nature } : {}), updatedAt: nowDate })
          .where(and(inArray(transactions.id, idsChunk), eq(transactions.userId, userId), isNull(transactions.categoryId), eq(transactions.isTransfer, false), eq(transactions.isCardPayment, false)))
          .returning({ id: transactions.id });
        updated += saved.length;
      }
    }
  }
  return { scanned: pending.length, rulesBootstrapped, updated, byLayer: result.counts };
}
