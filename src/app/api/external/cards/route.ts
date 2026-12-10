import {
  authenticateExternalRequest,
  internalErrorResponse,
  jsonExternal,
  unauthorizedResponse,
} from "@/server/external-api/auth";
import { getExternalCardsData, getExternalDataAge } from "@/server/external-api/data";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  try {
    const identity = await authenticateExternalRequest(request);
    if (!identity) return unauthorizedResponse();

    const now = new Date();
    const [cards, dataAge] = await Promise.all([
      getExternalCardsData(identity.userId, now),
      getExternalDataAge(identity.userId, now),
    ]);

    return jsonExternal({
      generatedAt: now.toISOString(),
      currency: "BRL",
      dataAge,
      cards,
    });
  } catch {
    return internalErrorResponse();
  }
}
