import {
  authenticateExternalRequest,
  internalErrorResponse,
  jsonExternal,
  unauthorizedResponse,
} from "@/server/external-api/auth";
import { syncUserOpenFinance } from "@/server/external-api/sync";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

export async function POST(request: Request) {
  try {
    const identity = await authenticateExternalRequest(request);
    if (!identity) return unauthorizedResponse();

    const result = await syncUserOpenFinance(identity.userId);
    return jsonExternal(result);
  } catch {
    return internalErrorResponse();
  }
}
