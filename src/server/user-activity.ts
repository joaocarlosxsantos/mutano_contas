import { and, eq, isNull, lt, or } from "drizzle-orm";
import { db } from "@/db";
import { users } from "@/db/schema";

export const LAST_ACCESS_THROTTLE_MS = 15 * 60_000;
export const LAST_ACCESS_ERROR_COOLDOWN_MS = 60_000;
export const MAX_CACHE_ENTRIES = 5_000;

/** Mapa `userId -> timestamp (ms) até o qual novas atualizações ficam bloqueadas`. */
const lastAccessCache = new Map<string, number>();

export interface TouchUserAccessOptions {
  lastKnownAt?: Date | null;
  nowMs?: number;
}

/**
 * Indica se vale a pena atualizar `users.last_login_at` para o usuário,
 * considerando o último timestamp conhecido e o throttle em memória de 15 min.
 */
export function shouldTouchUserAccess(
  userId: string,
  options?: TouchUserAccessOptions,
): boolean {
  if (!userId) return false;
  const nowMs = options?.nowMs ?? Date.now();

  const lastKnownAt = options?.lastKnownAt;
  if (lastKnownAt && nowMs - lastKnownAt.getTime() < LAST_ACCESS_THROTTLE_MS) {
    return false;
  }

  const blockedUntil = lastAccessCache.get(userId);
  if (blockedUntil !== undefined && nowMs < blockedUntil) {
    return false;
  }

  return true;
}

/**
 * Registra o último acesso do usuário em `users.last_login_at` com throttle
 * de 15 minutos em memória + guarda SQL atômica. Best-effort: nunca lança erro.
 */
export async function touchUserLastAccess(
  userId: string,
  options?: TouchUserAccessOptions,
): Promise<boolean> {
  const nowMs = options?.nowMs ?? Date.now();
  if (!userId || !process.env.DATABASE_URL) return false;
  if (!shouldTouchUserAccess(userId, { lastKnownAt: options?.lastKnownAt, nowMs })) {
    return false;
  }

  const throttleUntil = nowMs + LAST_ACCESS_THROTTLE_MS;
  if (lastAccessCache.has(userId)) {
    lastAccessCache.delete(userId);
  } else if (lastAccessCache.size >= MAX_CACHE_ENTRIES) {
    const oldestKey = lastAccessCache.keys().next().value;
    if (oldestKey !== undefined) lastAccessCache.delete(oldestKey);
  }
  lastAccessCache.set(userId, throttleUntil);

  try {
    const cutoff = new Date(nowMs - LAST_ACCESS_THROTTLE_MS);
    await db
      .update(users)
      .set({ lastLoginAt: new Date(nowMs) })
      .where(
        and(
          eq(users.id, userId),
          or(isNull(users.lastLoginAt), lt(users.lastLoginAt, cutoff)),
        ),
      );
    return true;
  } catch {
    if (lastAccessCache.get(userId) === throttleUntil) {
      lastAccessCache.set(userId, nowMs + LAST_ACCESS_ERROR_COOLDOWN_MS);
    }
    return false;
  }
}

export function resetLastAccessCacheForTests(): void {
  lastAccessCache.clear();
}
