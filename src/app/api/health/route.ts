import { sql } from "drizzle-orm";
import { db } from "@/db";

export const dynamic = "force-dynamic";

const HEALTH_TIMEOUT_MS = 3_000;

export async function GET() {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    await Promise.race([
      db.transaction(async (tx) => {
        await tx.execute(sql`SET LOCAL statement_timeout = 3000`);
        await tx.execute(sql`SELECT 1`);
      }),
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error("health_timeout")), HEALTH_TIMEOUT_MS);
      }),
    ]);
    return Response.json(
      { ok: true, status: "healthy" },
      { status: 200, headers: { "Cache-Control": "no-store" } },
    );
  } catch {
    return Response.json(
      { ok: false, status: "unhealthy" },
      { status: 503, headers: { "Cache-Control": "no-store" } },
    );
  } finally {
    if (timer) clearTimeout(timer);
  }
}
