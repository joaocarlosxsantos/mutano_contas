import { auth } from "@/lib/auth";
import { siteChatOwnerExists } from "@/server/telegram/site-chat";
import { checkSharedRateLimit } from "@/server/rate-limit";
import { db } from "@/db";
import { users } from "@/db/schema";
import { eq, sql } from "drizzle-orm";
import {
  createExternalApiToken,
  EXTERNAL_API_HEADERS,
  getExternalSigningSecret,
  internalErrorResponse,
  jsonExternal,
  unauthorizedResponse,
} from "@/server/external-api/auth";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  try {
    const session = await auth();
    const userId = (session?.user as { id?: string } | undefined)?.id;
    if (!userId || !(await siteChatOwnerExists(userId))) {
      return unauthorizedResponse();
    }

    const origin = request.headers.get("origin");
    const requestOrigin = new URL(request.url).origin;
    if (origin !== requestOrigin || request.headers.get("sec-fetch-site") === "cross-site") {
      return jsonExternal({ error: "invalid_origin" }, 403);
    }

    if (!(await checkSharedRateLimit(`ext-token:${userId}`, 10, 15 * 60_000)).allowed) return jsonExternal({ error: "rate_limited" }, 429);

    if (!getExternalSigningSecret()) {
      return jsonExternal({ error: "external_api_secret_not_configured" }, 503);
    }

    let expiresInSeconds = 30 * 86_400;
    const contentType = request.headers.get("content-type")?.split(";")[0]?.trim().toLowerCase();
    if (contentType === "application/json") {
      try {
        const body = (await request.json()) as { expiresInDays?: unknown };
        if (body?.expiresInDays !== undefined) {
          if (typeof body.expiresInDays !== "number" || !Number.isInteger(body.expiresInDays) || body.expiresInDays < 1 || body.expiresInDays > 365) return jsonExternal({ error: "invalid_expiration" }, 400);
          expiresInSeconds = body.expiresInDays * 86_400;
        }
      } catch {
        return jsonExternal({ error: "invalid_json" }, 400);
      }
    }

    const [user] = await db.select({ version: users.externalTokenVersion }).from(users).where(eq(users.id, userId)).limit(1);
    if (!user) return unauthorizedResponse();
    const token = createExternalApiToken(userId, { expiresInSeconds, tokenVersion: user.version });
    const expiresAt = new Date(Date.now() + expiresInSeconds * 1000).toISOString();

    return Response.json(
      { token, tokenType: "Bearer", expiresAt },
      { status: 200, headers: { ...EXTERNAL_API_HEADERS, Vary: "Cookie" } },
    );
  } catch {
    return internalErrorResponse();
  }
}

export async function DELETE(request: Request) {
  try {
    const session = await auth();
    const userId = (session?.user as { id?: string } | undefined)?.id;
    if (!userId || !(await siteChatOwnerExists(userId))) return unauthorizedResponse();
    const origin = request.headers.get("origin");
    const requestOrigin = new URL(request.url).origin;
    if (origin !== requestOrigin || request.headers.get("sec-fetch-site") === "cross-site") {
      return jsonExternal({ error: "invalid_origin" }, 403);
    }
    if (!(await checkSharedRateLimit(`ext-token:${userId}`, 10, 15 * 60_000)).allowed) return jsonExternal({ error: "rate_limited" }, 429);
    const [user] = await db.update(users).set({ externalTokenVersion: sql`${users.externalTokenVersion} + 1` }).where(eq(users.id, userId)).returning({ version: users.externalTokenVersion });
    if (!user) return unauthorizedResponse();
    return jsonExternal({ ok: true, revokedAt: new Date().toISOString() });
  } catch {
    return internalErrorResponse();
  }
}
