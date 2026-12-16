import { sql } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/db";
import { siteAccessDaily } from "@/db/schema";
import { normalizeAccessRoute } from "@/lib/access-route";
import { checkSharedRateLimit } from "@/server/rate-limit";

const hitSchema = z.object({
  path: z.string().min(1).max(256),
});

function extractIp(request: Request): string {
  const vercelIp = request.headers.get("x-vercel-forwarded-for")?.split(",")[0]?.trim();
  if (vercelIp) return vercelIp;

  const realIp = request.headers.get("x-real-ip")?.trim();
  if (realIp) return realIp;

  const forwarded = request.headers.get("x-forwarded-for");
  if (forwarded) {
    const parts = forwarded
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean);
    const last = parts[parts.length - 1];
    if (last) return last;
  }
  return "127.0.0.1";
}

function isSameOriginRequest(request: Request): boolean {
  const fetchSite = request.headers.get("sec-fetch-site");
  if (fetchSite && fetchSite !== "same-origin" && fetchSite !== "same-site") {
    return false;
  }

  const origin = request.headers.get("origin");
  if (!origin) return true;

  const host = request.headers.get("x-forwarded-host") || request.headers.get("host");
  if (!host) return false;

  try {
    return new URL(origin).host === host;
  } catch {
    return false;
  }
}

export async function POST(request: Request): Promise<Response> {
  try {
    if (!isSameOriginRequest(request)) {
      return new Response(null, { status: 204 });
    }

    const rawBody = await request.text();
    if (!rawBody || rawBody.length > 512) {
      return new Response(null, { status: 204 });
    }

    const json: unknown = JSON.parse(rawBody);
    const parsed = hitSchema.safeParse(json);
    if (!parsed.success) {
      return new Response(null, { status: 204 });
    }

    const route = normalizeAccessRoute(parsed.data.path);
    if (!route) {
      return new Response(null, { status: 204 });
    }

    const ip = extractIp(request);
    const limit = await checkSharedRateLimit(`metrics:hit:${ip}`, 120, 60_000);
    if (!limit.allowed) {
      return new Response(null, { status: 204 });
    }

    const day = new Date().toISOString().slice(0, 10);
    await db
      .insert(siteAccessDaily)
      .values({ day, route, views: 1 })
      .onConflictDoUpdate({
        target: [siteAccessDaily.day, siteAccessDaily.route],
        set: {
          views: sql`${siteAccessDaily.views} + 1`,
          updatedAt: new Date(),
        },
      });
  } catch {
    // Telemetria nunca deve falhar de forma ruidosa.
  }

  return new Response(null, { status: 204 });
}
