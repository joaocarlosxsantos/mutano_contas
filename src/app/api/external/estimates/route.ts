import { currentMonthRef, monthRefToParam } from "@/lib/dates";
import {
  authenticateExternalRequest,
  internalErrorResponse,
  jsonExternal,
  unauthorizedResponse,
} from "@/server/external-api/auth";
import { getExternalEstimatesData } from "@/server/external-api/data";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  try {
    const identity = await authenticateExternalRequest(request);
    if (!identity) return unauthorizedResponse();

    const now = new Date();
    const estimates = await getExternalEstimatesData(identity.userId, now);

    return jsonExternal({
      generatedAt: now.toISOString(),
      referenceMonth: monthRefToParam(currentMonthRef(now)),
      currency: "BRL",
      estimates,
    });
  } catch {
    return internalErrorResponse();
  }
}
