import {
  authenticateExternalRequest,
  internalErrorResponse,
  jsonExternal,
  unauthorizedResponse,
} from "@/server/external-api/auth";
import {
  ingestExternalTransaction,
  IngestValidationError,
  parseIngestAmountToCents,
} from "@/server/external-api/ingest";
import { recordExternalIngestEvent } from "@/server/external-api/ingest-events";
import { MAX_CENTS } from "@/lib/money";
import { boundedJson } from "@/server/notifications/http";
import { checkSharedRateLimit } from "@/server/rate-limit";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function normalizeDiagnosticLabel(value: string): string {
  return value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/\s+/g, " ")
    .trim()
    .toLowerCase();
}

function extractSafeIngestDiagnosticFlags(payload: unknown): {
  hasCardName: boolean;
  hasLast4: boolean;
  cardEqualsMerchant: boolean;
} {
  if (typeof payload !== "object" || payload === null || Array.isArray(payload)) {
    return { hasCardName: false, hasLast4: false, cardEqualsMerchant: false };
  }

  const record = payload as Record<string, unknown>;
  const rawCard =
    typeof record.cardName === "string"
      ? record.cardName
      : typeof record.accountName === "string"
        ? record.accountName
        : undefined;
  const rawLast4 =
    typeof record.last4 === "string"
      ? record.last4
      : typeof record.cardLast4 === "string"
        ? record.cardLast4
        : undefined;
  const rawMerchant =
    typeof record.merchant === "string"
      ? record.merchant
      : typeof record.description === "string"
        ? record.description
        : undefined;

  const cardNorm = rawCard ? normalizeDiagnosticLabel(rawCard) : "";
  const merchantNorm = rawMerchant ? normalizeDiagnosticLabel(rawMerchant) : "";
  const hasCardName = cardNorm.length > 0;
  const hasLast4 = Boolean(rawLast4 && rawLast4.trim().length > 0);
  const cardEqualsMerchant = hasCardName && merchantNorm.length > 0 && cardNorm === merchantNorm;

  return { hasCardName, hasLast4, cardEqualsMerchant };
}

function extractSafeEventFields(payload: unknown): {
  merchant: string | null;
  cardName: string | null;
  amountCents: number | null;
} {
  if (typeof payload !== "object" || payload === null || Array.isArray(payload)) {
    return { merchant: null, cardName: null, amountCents: null };
  }

  const record = payload as Record<string, unknown>;
  const merchant =
    typeof record.merchant === "string"
      ? record.merchant
      : typeof record.description === "string"
        ? record.description
        : null;
  const cardName =
    typeof record.cardName === "string"
      ? record.cardName
      : typeof record.accountName === "string"
        ? record.accountName
        : null;

  let amountCents: number | null = null;
  if (
    typeof record.amountCents === "number" &&
    Number.isSafeInteger(record.amountCents) &&
    record.amountCents >= 1 &&
    record.amountCents <= MAX_CENTS
  ) {
    amountCents = record.amountCents;
  } else if (typeof record.amount === "number" || typeof record.amount === "string") {
    try {
      amountCents = parseIngestAmountToCents(record.amount);
    } catch {
      amountCents = null;
    }
  }

  return { merchant, cardName, amountCents };
}

export async function POST(request: Request) {
  try {
    const auth = await authenticateExternalRequest(request);
    if (!auth) {
      return unauthorizedResponse();
    }

    const rate = await checkSharedRateLimit(`ingest:${auth.userId}`, 60, 60_000);
    if (!rate.allowed) {
      return jsonExternal(
        { error: "rate_limited" },
        429,
        rate.retryAfterSeconds ? { "Retry-After": String(rate.retryAfterSeconds) } : undefined,
      );
    }

    let payload: unknown;
    try {
      payload = await boundedJson(request);
    } catch (error) {
      if (error instanceof Error && error.message === "body_too_large") {
        return jsonExternal({ error: "payload_too_large" }, 413);
      }
      await recordExternalIngestEvent({
        userId: auth.userId,
        outcome: "invalid_payload",
        reason: "invalid_json",
      });
      return jsonExternal({ error: "invalid_json" }, 400);
    }

    try {
      const result = await ingestExternalTransaction(auth.userId, payload);
      const safeFields = extractSafeEventFields(payload);
      if (result.ignored) {
        const flags = extractSafeIngestDiagnosticFlags(payload);
        console.warn(
          "[external/ingest]",
          JSON.stringify({
            outcome: "ignored",
            reason: result.reason,
            ...flags,
          }),
        );
        await recordExternalIngestEvent({
          userId: auth.userId,
          outcome: "ignored",
          reason: result.reason,
          merchant: safeFields.merchant,
          cardName: safeFields.cardName,
          amountCents: safeFields.amountCents,
        });
      } else {
        await recordExternalIngestEvent({
          userId: auth.userId,
          outcome: result.duplicate ? "duplicate" : "created",
          matchedBy: result.matchedBy,
          merchant: safeFields.merchant,
          cardName: safeFields.cardName,
          amountCents: result.amountCents,
          accountId: result.accountId,
          accountName: result.accountName,
          transactionId: result.transactionId ?? null,
        });
      }
      return jsonExternal(result, 200);
    } catch (error) {
      if (error instanceof IngestValidationError) {
        const safeFields = extractSafeEventFields(payload);
        console.warn("[external/ingest]", JSON.stringify({ outcome: "invalid_payload" }));
        await recordExternalIngestEvent({
          userId: auth.userId,
          outcome: "invalid_payload",
          reason: "invalid_payload",
          merchant: safeFields.merchant,
          cardName: safeFields.cardName,
          amountCents: safeFields.amountCents,
        });
        return jsonExternal({ error: "invalid_payload", message: error.message }, 400);
      }
      throw error;
    }
  } catch {
    return internalErrorResponse();
  }
}
