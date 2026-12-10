import {
  authenticateExternalRequest,
  internalErrorResponse,
  jsonExternal,
  unauthorizedResponse,
} from "@/server/external-api/auth";
import { getExternalSummaryData } from "@/server/external-api/data";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

function parseSyncFlag(request: Request): boolean {
  const value = new URL(request.url).searchParams.get("sync")?.trim().toLowerCase();
  return value === "1" || value === "true";
}

export async function GET(request: Request) {
  try {
    const identity = await authenticateExternalRequest(request);
    if (!identity) return unauthorizedResponse();

    const summary = await getExternalSummaryData(identity.userId, {
      sync: parseSyncFlag(request),
    });
    return jsonExternal(summary);
  } catch {
    return internalErrorResponse();
  }
}
