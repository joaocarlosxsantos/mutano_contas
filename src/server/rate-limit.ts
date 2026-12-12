import { sql } from "drizzle-orm";
import { checkRateLimit, clearFailures, isRateLimited, recordFailure } from "@/lib/rate-limit";

async function query<T extends Record<string, unknown>>(statement: ReturnType<typeof sql>) {
  const { db } = await import("@/db");
  return await db.execute(statement) as unknown as T[];
}

async function increment(key: string, windowMs: number) {
  const rows = await query<{ count: number; reset_at: Date }>(sql`
    INSERT INTO rate_limits (key, count, reset_at)
    VALUES (${key}, 1, NOW() + (${windowMs} * INTERVAL '1 millisecond'))
    ON CONFLICT (key) DO UPDATE SET
      count = CASE WHEN rate_limits.reset_at <= NOW() THEN 1 ELSE rate_limits.count + 1 END,
      reset_at = CASE WHEN rate_limits.reset_at <= NOW()
        THEN NOW() + (${windowMs} * INTERVAL '1 millisecond') ELSE rate_limits.reset_at END
    RETURNING count, reset_at
  `);
  return rows[0]!;
}

export async function checkSharedRateLimit(key: string, max: number, windowMs: number) {
  if (!process.env.DATABASE_URL) return checkRateLimit(key, max, Date.now(), windowMs);
  const row = await increment(key, windowMs);
  return row.count > max
    ? { allowed: false, retryAfterSeconds: Math.max(1, Math.ceil((new Date(row.reset_at).getTime() - Date.now()) / 1000)) }
    : { allowed: true };
}

export async function isSharedRateLimited(key: string, max: number) {
  if (!process.env.DATABASE_URL) return isRateLimited(key, max);
  const rows = await query<{ count: number; retry_after: number }>(sql`
    SELECT count, GREATEST(1, CEIL(EXTRACT(EPOCH FROM (reset_at - NOW())))) AS retry_after
    FROM rate_limits WHERE key = ${key} AND reset_at > NOW() LIMIT 1
  `);
  const row = rows[0];
  return row && row.count >= max
    ? { allowed: false, retryAfterSeconds: Number(row.retry_after) }
    : { allowed: true };
}

export async function recordSharedFailure(key: string, windowMs: number) {
  if (!process.env.DATABASE_URL) return recordFailure(key, Date.now(), windowMs);
  await increment(key, windowMs);
}

export async function clearSharedFailures(key: string) {
  if (!process.env.DATABASE_URL) return clearFailures(key);
  await query(sql`DELETE FROM rate_limits WHERE key = ${key}`);
}
