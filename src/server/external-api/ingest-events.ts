import { and, desc, eq, inArray } from "drizzle-orm";
import { db } from "@/db";
import { externalIngestEvents } from "@/db/schema";
import { MAX_CENTS } from "@/lib/money";
import { sanitizeText } from "./ingest";

export type ExternalIngestEventOutcome =
  | "created"
  | "duplicate"
  | "ignored"
  | "invalid_payload";

export interface ExternalIngestEventItem {
  id: string;
  outcome: ExternalIngestEventOutcome;
  reason: string | null;
  matchedBy: string | null;
  merchant: string | null;
  cardName: string | null;
  amountCents: number | null;
  accountId: string | null;
  accountName: string | null;
  transactionId: string | null;
  createdAt: string;
}

export interface RecordExternalIngestEventInput {
  userId: string;
  outcome: ExternalIngestEventOutcome;
  reason?: string | null;
  matchedBy?: string | null;
  merchant?: string | null;
  cardName?: string | null;
  amountCents?: number | null;
  accountId?: string | null;
  accountName?: string | null;
  transactionId?: string | null;
}

export const MAX_STORED_INGEST_EVENTS_PER_USER = 30;

function sanitizeOptionalLabel(value: string | null | undefined, maxLength: number): string | null {
  if (typeof value !== "string") return null;
  const cleaned = sanitizeText(value);
  if (!cleaned) return null;
  return cleaned.length > maxLength ? cleaned.slice(0, maxLength) : cleaned;
}

function normalizeSafeAmountCents(value: number | null | undefined): number | null {
  if (typeof value !== "number") return null;
  if (!Number.isSafeInteger(value) || value < 1 || value > MAX_CENTS) return null;
  return value;
}

function normalizeOutcome(value: string): ExternalIngestEventOutcome {
  if (
    value === "created" ||
    value === "duplicate" ||
    value === "ignored" ||
    value === "invalid_payload"
  ) {
    return value;
  }
  return "invalid_payload";
}

/**
 * Persiste um evento sanitizado de ingestão externa (sem tokens, headers, IP ou corpo bruto)
 * e mantém apenas os 30 registros mais recentes do usuário.
 * Best-effort: falhas de persistência nunca devem derrubar `/api/external/ingest`.
 */
export async function recordExternalIngestEvent(
  input: RecordExternalIngestEventInput,
): Promise<void> {
  try {
    await db.insert(externalIngestEvents).values({
      userId: input.userId,
      outcome: input.outcome,
      reason: sanitizeOptionalLabel(input.reason, 40),
      matchedBy: sanitizeOptionalLabel(input.matchedBy, 24),
      merchant: sanitizeOptionalLabel(input.merchant, 120),
      cardName: sanitizeOptionalLabel(input.cardName, 120),
      amountCents: normalizeSafeAmountCents(input.amountCents),
      accountId: input.accountId ?? null,
      accountName: sanitizeOptionalLabel(input.accountName, 120),
      transactionId: input.transactionId ?? null,
    });

    const rows = await db
      .select({ id: externalIngestEvents.id })
      .from(externalIngestEvents)
      .where(eq(externalIngestEvents.userId, input.userId))
      .orderBy(desc(externalIngestEvents.createdAt), desc(externalIngestEvents.id));

    if (rows.length > MAX_STORED_INGEST_EVENTS_PER_USER) {
      const staleIds = rows
        .slice(MAX_STORED_INGEST_EVENTS_PER_USER)
        .map((row) => row.id);
      if (staleIds.length > 0) {
        await db
          .delete(externalIngestEvents)
          .where(
            and(
              eq(externalIngestEvents.userId, input.userId),
              inArray(externalIngestEvents.id, staleIds),
            ),
          );
      }
    }
  } catch {
    // Best-effort: falha de histórico nunca deve impedir resposta da ingestão.
  }
}

export async function getRecentExternalIngestEvents(
  userId: string,
  limit = 15,
): Promise<{ events: ExternalIngestEventItem[]; loadError: boolean }> {
  try {
    const safeLimit = Math.max(1, Math.min(limit, MAX_STORED_INGEST_EVENTS_PER_USER));
    const rows = await db
      .select({
        id: externalIngestEvents.id,
        outcome: externalIngestEvents.outcome,
        reason: externalIngestEvents.reason,
        matchedBy: externalIngestEvents.matchedBy,
        merchant: externalIngestEvents.merchant,
        cardName: externalIngestEvents.cardName,
        amountCents: externalIngestEvents.amountCents,
        accountId: externalIngestEvents.accountId,
        accountName: externalIngestEvents.accountName,
        transactionId: externalIngestEvents.transactionId,
        createdAt: externalIngestEvents.createdAt,
      })
      .from(externalIngestEvents)
      .where(eq(externalIngestEvents.userId, userId))
      .orderBy(desc(externalIngestEvents.createdAt), desc(externalIngestEvents.id))
      .limit(safeLimit);

    const events: ExternalIngestEventItem[] = rows.map((row) => ({
      id: row.id,
      outcome: normalizeOutcome(row.outcome),
      reason: row.reason ?? null,
      matchedBy: row.matchedBy ?? null,
      merchant: row.merchant ?? null,
      cardName: row.cardName ?? null,
      amountCents: row.amountCents ?? null,
      accountId: row.accountId ?? null,
      accountName: row.accountName ?? null,
      transactionId: row.transactionId ?? null,
      createdAt:
        row.createdAt instanceof Date
          ? row.createdAt.toISOString()
          : new Date(row.createdAt).toISOString(),
    }));

    return { events, loadError: false };
  } catch {
    return { events: [], loadError: true };
  }
}
