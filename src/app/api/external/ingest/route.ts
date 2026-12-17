import {
  authenticateExternalRequest,
  internalErrorResponse,
  jsonExternal,
  unauthorizedResponse,
} from "@/server/external-api/auth";
import { ingestExternalTransaction, IngestValidationError } from "@/server/external-api/ingest";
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
      return jsonExternal({ error: "invalid_json" }, 400);
    }

    try {
      const result = await ingestExternalTransaction(auth.userId, payload);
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
      }
      return jsonExternal(result, 200);
    } catch (error) {
      if (error instanceof IngestValidationError) {
        console.warn("[external/ingest]", JSON.stringify({ outcome: "invalid_payload" }));
        return jsonExternal({ error: "invalid_payload", message: error.message }, 400);
      }
      throw error;
    }
  } catch {
    return internalErrorResponse();
  }
}
