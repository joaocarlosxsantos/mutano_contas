import {
  authenticateExternalRequest,
  internalErrorResponse,
  jsonExternal,
  unauthorizedResponse,
} from "@/server/external-api/auth";
import { getExternalAccountsData, getExternalDataAge } from "@/server/external-api/data";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  try {
    const identity = await authenticateExternalRequest(request);
    if (!identity) return unauthorizedResponse();

    const now = new Date();
    const [accountsData, dataAge] = await Promise.all([
      getExternalAccountsData(identity.userId),
      getExternalDataAge(identity.userId, now),
    ]);

    return jsonExternal({
      generatedAt: now.toISOString(),
      currency: "BRL",
      dataAge,
      ...accountsData,
    });
  } catch {
    return internalErrorResponse();
  }
}
