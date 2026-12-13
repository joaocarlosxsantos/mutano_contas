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
      return jsonExternal(result, 200);
    } catch (error) {
      if (error instanceof IngestValidationError) {
        return jsonExternal({ error: "invalid_payload", message: error.message }, 400);
      }
      throw error;
    }
  } catch {
    return internalErrorResponse();
  }
}
