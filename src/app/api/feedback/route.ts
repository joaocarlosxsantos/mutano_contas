import { requireUserId } from "@/lib/auth";
import { isSharedRateLimited, recordSharedFailure } from "@/server/rate-limit";
import { feedbackSchema, submitFeedback } from "@/server/feedback";
import { boundedJson } from "@/server/notifications/http";

export const runtime = "nodejs";

const privateHeaders = {
  "Cache-Control": "private, no-store, max-age=0",
  Vary: "Cookie",
  "X-Content-Type-Options": "nosniff",
};

const FIFTEEN_MINUTES_MS = 15 * 60 * 1000;
const MAX_FEEDBACK_PER_WINDOW = 5;

function errorResponse(code: string, error: string, status: number, extraHeaders?: Record<string, string>) {
  return Response.json(
    { code, error },
    { status, headers: { ...privateHeaders, ...extraHeaders } },
  );
}

export async function POST(request: Request) {
  let userId: string;
  try {
    userId = await requireUserId();
  } catch {
    return errorResponse("unauthorized", "Não autorizado.", 401);
  }
  if (!userId) {
    return errorResponse("unauthorized", "Não autorizado.", 401);
  }

  const origin = request.headers.get("origin");
  const requestOrigin = new URL(request.url).origin;
  if (origin !== requestOrigin || request.headers.get("sec-fetch-site") === "cross-site") {
    return errorResponse("invalid_origin", "Origem inválida.", 403);
  }

  const rateKey = `feedback:${userId}`;
  const limit = await isSharedRateLimited(rateKey, MAX_FEEDBACK_PER_WINDOW);
  if (!limit.allowed) {
    return errorResponse(
      "rate_limited",
      "Muitas tentativas. Aguarde alguns minutos e tente novamente.",
      429,
      limit.retryAfterSeconds ? { "Retry-After": String(limit.retryAfterSeconds) } : undefined,
    );
  }
  await recordSharedFailure(rateKey, FIFTEEN_MINUTES_MS);

  let rawBody: unknown;
  try {
    rawBody = await boundedJson(request);
  } catch {
    return errorResponse("invalid_payload", "JSON inválido ou corpo acima do limite permitido.", 400);
  }

  const parsed = feedbackSchema.safeParse(rawBody);
  if (!parsed.success) {
    return errorResponse("invalid_payload", "Dados inválidos. Verifique tipo, título e descrição.", 400);
  }

  try {
    const result = await submitFeedback(parsed.data);
    return Response.json(result, {
      status: result.mode === "created" ? 201 : 200,
      headers: privateHeaders,
    });
  } catch {
    return errorResponse("upstream_error", "Não foi possível enviar o feedback agora. Tente novamente mais tarde.", 502);
  }
}
