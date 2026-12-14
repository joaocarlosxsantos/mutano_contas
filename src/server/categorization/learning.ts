import { and, eq, isNotNull, sql } from "drizzle-orm";
import { db as defaultDb } from "@/db";
import { categories, categoryRules, transactions, type CategoryKind, type ExpenseNature } from "@/db/schema";
import { normalizeDescription } from "./normalize";

type DbOrTx = typeof defaultDb | Parameters<Parameters<typeof defaultDb.transaction>[0]>[0];
export type LearnedRuleRecord = { normalizedPattern: string; categoryId: string; kind: CategoryKind; nature: ExpenseNature | null; matchCount?: number };
export type LearnedRuleValue = LearnedRuleRecord | string;
const STOP_WORDS = new Set(["PIX", "ENVIADO", "ENVIADA", "RECEBIDO", "RECEBIDA", "COMPRA", "CARTAO", "BOLETO", "PAGAMENTO", "PAGTO", "DEBITO", "AUTOMATICO", "TED", "DOC", "LTDA", "ME", "EPP", "EIRELI", "SA", "BR", "BRA"]);

export function buildRulesLookupMap(records: readonly LearnedRuleRecord[]): Map<string, LearnedRuleRecord> {
  return new Map(records.map((record) => [record.normalizedPattern, record]));
}

function meaningfulTokens(key: string): Set<string> {
  return new Set(key.split(/\s+/).filter((token) => token.length >= 2 && !/^\d+$/.test(token) && !STOP_WORDS.has(token)));
}

function recordValue(value: LearnedRuleValue, pattern: string): LearnedRuleRecord {
  return typeof value === "string" ? { normalizedPattern: pattern, categoryId: value, kind: "EXPENSE", nature: null } : value;
}

export function matchLearnedRuleWithSimilarity(
  description: string,
  kind: CategoryKind,
  userRulesIndex: ReadonlyMap<string, LearnedRuleValue>,
): LearnedRuleRecord | null {
  const normalized = normalizeDescription(description);
  const candidates = [normalized.merchantKey, normalized.key, normalized.legacyKey];
  for (const key of candidates) {
    const exact = userRulesIndex.get(key);
    if (exact) {
      const rule = recordValue(exact, key);
      if (rule.kind === kind) return rule;
    }
  }
  for (const [pattern, value] of userRulesIndex) {
    const storedMerchant = normalizeDescription(pattern).merchantKey.replace(/^(?:IFOOD|MERCADO PAGO|MERCADOPAGO|PAGSEGURO|PAGBANK|STONE|CIELO)\s+/, "");
    if (storedMerchant !== normalized.merchantKey) continue;
    const rule = recordValue(value, pattern);
    if (rule.kind === kind) return rule;
  }
  const withoutNumbers = normalized.merchantKey.replace(/\b\d+\b/g, " ").replace(/\s+/g, " ").trim();
  if (withoutNumbers && withoutNumbers !== normalized.merchantKey) {
    const fallback = userRulesIndex.get(withoutNumbers);
    if (fallback) {
      const rule = recordValue(fallback, withoutNumbers);
      if (rule.kind === kind) return rule;
    }
  }
  const tokens = meaningfulTokens(normalized.merchantKey);
  if (!tokens.size) return null;
  let best: { rule: LearnedRuleRecord; score: number; shared: number } | null = null;
  for (const [pattern, value] of userRulesIndex) {
    const rule = recordValue(value, pattern);
    if (rule.kind !== kind) continue;
    const ruleTokens = meaningfulTokens(normalizeDescription(pattern).merchantKey);
    if (!ruleTokens.size) continue;
    let shared = 0;
    for (const token of tokens) if (ruleTokens.has(token)) shared++;
    if (!shared) continue;
    const score = shared / new Set([...tokens, ...ruleTokens]).size;
    if (score >= 0.72 && (!best || score > best.score)) best = { rule, score, shared };
  }
  return best?.rule ?? null;
}

export function matchLearnedRule(description: string, kind: CategoryKind, rulesMap: ReadonlyMap<string, LearnedRuleRecord>): LearnedRuleRecord | null {
  return matchLearnedRuleWithSimilarity(description, kind, rulesMap);
}

export async function learnCategoryRule(
  dbClient: DbOrTx,
  params: { userId: string; description: string; categoryId: string; source?: "USER" | "AI" },
): Promise<{ ok: boolean; pattern?: string }> {
  const { userId, description, categoryId, source = "USER" } = params;
  if (!userId || !description || !categoryId) return { ok: false };
  const normalized = normalizeDescription(description);
  if (!normalized.merchantKey) return { ok: false };
  const [cat] = await dbClient.select({ id: categories.id }).from(categories).where(and(eq(categories.id, categoryId), eq(categories.userId, userId))).limit(1);
  if (!cat) return { ok: false };
  const [existing] = await dbClient.select({ categoryId: categoryRules.categoryId, matchCount: categoryRules.matchCount })
    .from(categoryRules).where(and(eq(categoryRules.userId, userId), eq(categoryRules.normalizedPattern, normalized.merchantKey))).limit(1);
  let divergenceConfirmed = false;
  let confirmedCount = 0;
  if (existing && existing.categoryId !== categoryId && existing.matchCount >= 3) {
    const cutoff = new Date(Date.now() - 90 * 86400000);
    const recentCorrections = await dbClient.select({ description: transactions.description })
      .from(transactions).where(and(
        eq(transactions.userId, userId), eq(transactions.categoryId, categoryId), eq(transactions.isTransfer, false),
        sql`${transactions.date} >= ${cutoff}`,
      ));
    const normalizedKeys = new Set([normalized.merchantKey, normalized.key]);
    confirmedCount = recentCorrections.filter((row) => {
      const keys = normalizeDescription(row.description);
      return normalizedKeys.has(keys.merchantKey) || normalizedKeys.has(keys.key);
    }).length;
    divergenceConfirmed = confirmedCount >= 2;
    if (!divergenceConfirmed) return { ok: true, pattern: normalized.merchantKey };
  }
  await dbClient.insert(categoryRules).values({ userId, normalizedPattern: normalized.merchantKey, categoryId, source, matchCount: 1, updatedAt: new Date() })
    .onConflictDoUpdate({
      target: [categoryRules.userId, categoryRules.normalizedPattern],
      set: {
        categoryId,
        source,
        updatedAt: new Date(),
        matchCount: divergenceConfirmed ? confirmedCount : sql`${categoryRules.matchCount} + 1`,
      },
    });
  return { ok: true, pattern: normalized.merchantKey };
}

export async function bootstrapUserRulesFromHistory(dbClient: DbOrTx, userId: string): Promise<number> {
  const rows = await dbClient.select({ description: transactions.description, categoryId: transactions.categoryId, kind: categories.kind, nature: categories.nature, date: transactions.date, origin: transactions.origin })
    .from(transactions).innerJoin(categories, eq(categories.id, transactions.categoryId))
    .where(and(eq(transactions.userId, userId), eq(transactions.isTransfer, false), isNotNull(transactions.categoryId), eq(categories.userId, userId), eq(categories.archived, false)));
  const now = Date.now();
  const aggregates = new Map<string, { categoryId: string; kind: CategoryKind; count: number; weight: number; nature: ExpenseNature }[]>();
  for (const row of rows) {
    if (!row.categoryId) continue;
    const pattern = normalizeDescription(row.description).merchantKey;
    if (!pattern) continue;
    const key = `${pattern}\u0000${row.kind}`;
    const list = aggregates.get(key) ?? [];
    const existing = list.find((vote) => vote.categoryId === row.categoryId);
    const recency = now - row.date.getTime() <= 90 * 86400000 ? 1.5 : 1;
    const originWeight = row.origin === "MANUAL" ? 1.25 : 1;
    if (existing) { existing.count++; existing.weight += recency * originWeight; }
    else list.push({ categoryId: row.categoryId, kind: row.kind, count: 1, weight: recency * originWeight, nature: row.nature });
    aggregates.set(key, list);
  }
  const nowDate = new Date();
  const valuesToInsert: Array<typeof categoryRules.$inferInsert> = [];
  for (const [compound, votes] of aggregates) {
    const total = votes.reduce((sum, vote) => sum + vote.weight, 0);
    const winner = [...votes].sort((a, b) => b.weight - a.weight)[0]!;
    if (winner.weight / total < 0.6) continue;
    const pattern = compound.slice(0, compound.lastIndexOf("\u0000"));
    valuesToInsert.push({
      userId,
      normalizedPattern: pattern,
      categoryId: winner.categoryId,
      source: "USER",
      matchCount: winner.count,
      updatedAt: nowDate,
    });
  }
  let bootstrapped = 0;
  const BATCH_SIZE = 250;
  for (let offset = 0; offset < valuesToInsert.length; offset += BATCH_SIZE) {
    const chunk = valuesToInsert.slice(offset, offset + BATCH_SIZE);
    const inserted = await dbClient.insert(categoryRules).values(chunk)
      .onConflictDoNothing({ target: [categoryRules.userId, categoryRules.normalizedPattern] })
      .returning({ id: categoryRules.id });
    bootstrapped += inserted.length;
  }
  return bootstrapped;
}

export async function findLearnedCategory(dbClient: typeof defaultDb, params: { userId: string; description: string; kind: CategoryKind }): Promise<{ categoryId: string; nature: ExpenseNature | null } | null> {
  const rules = await dbClient.select({ normalizedPattern: categoryRules.normalizedPattern, categoryId: categoryRules.categoryId, kind: categories.kind, nature: categories.nature, matchCount: categoryRules.matchCount })
    .from(categoryRules).innerJoin(categories, eq(categoryRules.categoryId, categories.id))
    .where(and(eq(categoryRules.userId, params.userId), eq(categories.archived, false)));
  const match = matchLearnedRuleWithSimilarity(params.description, params.kind, buildRulesLookupMap(rules));
  return match ? { categoryId: match.categoryId, nature: match.nature } : null;
}

export async function loadUserRulesMap(dbClient: typeof defaultDb, userId: string): Promise<Map<string, LearnedRuleRecord>> {
  const rows = await dbClient.select({ normalizedPattern: categoryRules.normalizedPattern, categoryId: categoryRules.categoryId, kind: categories.kind, nature: categories.nature, matchCount: categoryRules.matchCount })
    .from(categoryRules).innerJoin(categories, eq(categoryRules.categoryId, categories.id))
    .where(and(eq(categoryRules.userId, userId), eq(categories.archived, false)));
  return buildRulesLookupMap(rows);
}
