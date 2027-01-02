import { and, asc, desc, eq, exists, isNotNull, or, sql } from "drizzle-orm";
import { db } from "@/db";
import { accounts, openFinanceConnections, users } from "@/db/schema";
import { invoiceCycle } from "@/lib/invoices";
import { MAX_SYNC_PROBLEM_CONNECTIONS, sanitizeSyncProblemConnection, type SyncProblemConnection } from "@/server/notifications/policy";
import type { InsightData } from "./insights";

/** Existing safe account/connection fields only. Never selects itemIdEnvelope, hashes, tokens or secrets. */
export async function loadProactiveContext(userId: string, day: string, connection: Pick<typeof db, "select"> = db) {
  const [cards, problems] = await Promise.all([
    connection.select({ id: accounts.id, name: accounts.name, closingDay: accounts.closingDay })
      .from(accounts).where(and(eq(accounts.userId, userId), eq(accounts.type, "CREDIT_CARD"), eq(accounts.archived, false))),
    connection.select({
      id: openFinanceConnections.id,
      label: openFinanceConnections.label,
      status: openFinanceConnections.status,
      lastErrorCode: openFinanceConnections.lastErrorCode,
      lastAttemptAt: openFinanceConnections.lastAttemptAt,
      lastSyncedAt: openFinanceConnections.lastSyncedAt,
    }).from(openFinanceConnections)
      .innerJoin(users, eq(users.id, openFinanceConnections.userId))
      .where(and(eq(openFinanceConnections.userId, userId), sql`${users.usageProfile} <> 'manual'`,
        or(eq(openFinanceConnections.status, "ERROR"), eq(openFinanceConnections.status, "LOGIN_ERROR"),
          eq(openFinanceConnections.status, "OUTDATED"), eq(openFinanceConnections.status, "WAITING_USER_INPUT"), isNotNull(openFinanceConnections.lastErrorCode)),
        exists(connection.select({ id: accounts.id }).from(accounts).where(and(
          eq(accounts.userId, userId), eq(accounts.externalConnectionId, openFinanceConnections.id),
          eq(accounts.archived, false), eq(accounts.financeMode, "integracao"))))))
      .orderBy(desc(openFinanceConnections.lastAttemptAt), asc(openFinanceConnections.id))
      .limit(MAX_SYNC_PROBLEM_CONNECTIONS),
  ]);
  // day is an already-resolved São Paulo civil date; noon UTC preserves that day.
  const today = new Date(`${day}T12:00:00.000Z`);
  const cardClosings: NonNullable<InsightData["cardClosings"]> = [];
  for (const card of cards) {
    if (!card.closingDay) continue;
    try {
      const closing = invoiceCycle(today, card.closingDay, 1).closesOn;
      const diffDays = Math.round((closing.getTime() - today.getTime()) / 86_400_000);
      if (diffDays === 0 || diffDays === 1) cardClosings.push({ id: card.id, cardName: card.name, closingDate: closing.toISOString().slice(0, 10), diffDays });
    } catch { /* Invalid legacy closing days do not block other cards. */ }
  }
  const syncProblemConnections: SyncProblemConnection[] = problems
    .map((row) => sanitizeSyncProblemConnection({
      connectionId: row.id,
      label: row.label,
      status: row.status,
      lastErrorCode: row.lastErrorCode,
      lastAttemptAt: row.lastAttemptAt,
      lastSyncedAt: row.lastSyncedAt,
    }))
    .filter((item): item is SyncProblemConnection => item !== null);
  return { cardClosings, syncProblem: problems.length > 0, syncProblemConnections };
}
