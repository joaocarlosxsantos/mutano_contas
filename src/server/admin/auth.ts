import crypto from "node:crypto";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { eq } from "drizzle-orm";
import { db } from "@/db";
import { adminUsers } from "@/db/schema";

export const ADMIN_COOKIE_NAME = "dashadmin_session";
export const ADMIN_SESSION_TTL_SECONDS = 8 * 60 * 60;
const TOKEN_PREFIX = "dashadmin_v1";
const BASE64URL_RE = /^[A-Za-z0-9_-]+$/;

export interface AdminTokenPayload {
  aid: string;
  ver: number;
  iat: number;
  exp: number;
}

export interface AdminSession {
  id: string;
  username: string;
  mustChangePassword: boolean;
  sessionVersion: number;
}

function validSecret(secret: string): boolean {
  const normalized = secret.trim();
  return (
    normalized.length >= 32 &&
    !/^(change-me|replace-with|your[-_]|troque-por|exemplo|example|placeholder)/i.test(normalized)
  );
}

export function getAdminSigningSecret(): string | null {
  const adminSecret = process.env.ADMIN_AUTH_SECRET?.trim();
  if (adminSecret && validSecret(adminSecret)) {
    return adminSecret;
  }

  const authSecret = process.env.AUTH_SECRET?.trim();
  if (authSecret && validSecret(authSecret)) {
    // Deriva chave criptograficamente isolada para nunca reutilizar AUTH_SECRET cru.
    return crypto
      .createHmac("sha256", authSecret)
      .update("mutano:dashadmin:session-key:v1")
      .digest("hex");
  }

  return null;
}

export function timingSafeEqualStrings(a: string, b: string): boolean {
  const bufA = Buffer.from(a, "utf8");
  const bufB = Buffer.from(b, "utf8");
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

function signData(data: string, secret: string): string {
  return crypto.createHmac("sha256", secret).update(data, "utf8").digest("base64url");
}

/**
 * Gera token HMAC-SHA256 para sessão admin no formato `dashadmin_v1.<payload>.<sig>`.
 */
export function createAdminSessionToken(
  adminId: string,
  options?: {
    expiresInSeconds?: number;
    secret?: string;
    nowSeconds?: number;
    sessionVersion?: number;
  },
): string {
  const trimmedId = adminId.trim();
  if (!trimmedId) {
    throw new Error("adminId obrigatório para gerar token.");
  }

  const secret = options?.secret?.trim() || getAdminSigningSecret();
  if (!secret || !validSecret(secret)) {
    throw new Error("Defina ADMIN_AUTH_SECRET ou AUTH_SECRET com pelo menos 32 caracteres.");
  }

  const iat = options?.nowSeconds ?? Math.floor(Date.now() / 1000);
  const ttl = Math.max(1, Math.floor(options?.expiresInSeconds ?? ADMIN_SESSION_TTL_SECONDS));
  const payload: AdminTokenPayload = {
    aid: trimmedId,
    ver: options?.sessionVersion ?? 1,
    iat,
    exp: iat + ttl,
  };

  const payloadB64 = Buffer.from(JSON.stringify(payload), "utf8").toString("base64url");
  const signingInput = `${TOKEN_PREFIX}.${payloadB64}`;
  const sigB64 = signData(signingInput, secret);
  return `${signingInput}.${sigB64}`;
}

/**
 * Valida assinatura HMAC-SHA256, formato e expiração de um token `dashadmin_v1`.
 */
export function verifyAdminSessionToken(
  token: string,
  secret: string,
  nowSeconds = Math.floor(Date.now() / 1000),
): AdminTokenPayload | null {
  if (!validSecret(secret)) return null;
  const parts = token.split(".");
  if (parts.length !== 3) return null;

  const [prefix, payloadB64, sigB64] = parts;
  if (prefix !== TOKEN_PREFIX || !payloadB64 || !sigB64) return null;
  if (!BASE64URL_RE.test(payloadB64) || !BASE64URL_RE.test(sigB64)) return null;

  const expectedSig = signData(`${prefix}.${payloadB64}`, secret);
  if (!timingSafeEqualStrings(sigB64, expectedSig)) return null;

  let parsed: unknown;
  try {
    parsed = JSON.parse(Buffer.from(payloadB64, "base64url").toString("utf8"));
  } catch {
    return null;
  }

  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return null;
  const record = parsed as Record<string, unknown>;
  if (typeof record.aid !== "string" || !record.aid.trim() || record.aid.length > 64) return null;
  if (typeof record.exp !== "number" || !Number.isFinite(record.exp) || record.exp <= nowSeconds) {
    return null;
  }
  if (typeof record.ver !== "number" || !Number.isSafeInteger(record.ver) || record.ver < 1) {
    return null;
  }

  return {
    aid: record.aid,
    ver: record.ver,
    iat: typeof record.iat === "number" ? record.iat : 0,
    exp: record.exp,
  };
}

export async function setAdminSessionCookie(adminId: string, sessionVersion: number): Promise<void> {
  const token = createAdminSessionToken(adminId, { sessionVersion });
  const cookieStore = await cookies();
  cookieStore.set(ADMIN_COOKIE_NAME, token, {
    path: "/dashadmin",
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    maxAge: ADMIN_SESSION_TTL_SECONDS,
  });
}

export async function clearAdminSessionCookie(): Promise<void> {
  const cookieStore = await cookies();
  cookieStore.set(ADMIN_COOKIE_NAME, "", {
    path: "/dashadmin",
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    maxAge: 0,
  });
}

/**
 * Lê e valida o cookie de sessão admin contra o banco (`active` e `sessionVersion`).
 */
export async function getAdminSession(): Promise<AdminSession | null> {
  const secret = getAdminSigningSecret();
  if (!secret) return null;

  const cookieStore = await cookies();
  const token = cookieStore.get(ADMIN_COOKIE_NAME)?.value;
  if (!token) return null;

  const payload = verifyAdminSessionToken(token, secret);
  if (!payload) return null;

  const [admin] = await db
    .select({
      id: adminUsers.id,
      username: adminUsers.username,
      mustChangePassword: adminUsers.mustChangePassword,
      sessionVersion: adminUsers.sessionVersion,
      active: adminUsers.active,
    })
    .from(adminUsers)
    .where(eq(adminUsers.id, payload.aid))
    .limit(1);

  if (!admin || !admin.active || admin.sessionVersion !== payload.ver) {
    return null;
  }

  return {
    id: admin.id,
    username: admin.username,
    mustChangePassword: admin.mustChangePassword,
    sessionVersion: admin.sessionVersion,
  };
}

/**
 * Garante sessão admin válida em Server Components e Server Actions.
 * Bloqueia acesso a `/dashadmin` enquanto `mustChangePassword === true`.
 */
export async function requireAdminSession(options?: {
  allowPasswordChangeOnly?: boolean;
}): Promise<AdminSession> {
  const session = await getAdminSession();
  if (!session) {
    redirect("/dashadmin/login");
  }
  if (session.mustChangePassword && !options?.allowPasswordChangeOnly) {
    redirect("/dashadmin/trocar-senha");
  }
  return session;
}
