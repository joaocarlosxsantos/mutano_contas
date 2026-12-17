import crypto from "node:crypto";
import { eq } from "drizzle-orm";
import { db } from "@/db";
import { users } from "@/db/schema";

export const EXTERNAL_API_HEADERS: Record<string, string> = {
  "Cache-Control": "private, no-store, max-age=0",
  Pragma: "no-cache",
  "X-Content-Type-Options": "nosniff",
};

const TOKEN_PREFIX = "mutano_v1";
const BASE64URL_RE = /^[A-Za-z0-9_-]+$/;

export interface ExternalTokenPayload {
  uid: string;
  ver: number;
  iat: number;
  exp: number;
}

const DEFAULT_TOKEN_TTL_SECONDS = 30 * 86_400;
const MAX_TOKEN_TTL_SECONDS = 365 * 86_400;
function validSecret(secret: string): boolean {
  const normalized = secret.trim();
  return normalized.length >= 32 && !/^(change-me|replace-with|your[-_]|troque-por|exemplo|example|placeholder)/i.test(normalized);
}

export function jsonExternal(data: unknown, status = 200, extraHeaders?: Record<string, string>): Response {
  return Response.json(data, {
    status,
    headers: { ...EXTERNAL_API_HEADERS, ...extraHeaders },
  });
}

export function unauthorizedResponse(): Response {
  return jsonExternal({ error: "unauthorized" }, 401);
}

export function internalErrorResponse(): Response {
  return jsonExternal({ error: "internal_error" }, 500);
}

function deriveExternalSigningSecret(authSecret: string): string {
  return crypto
    .createHmac("sha256", authSecret)
    .update("mutano:external-api:token:v1")
    .digest("hex");
}

export function getExternalSigningSecret(): string | null {
  const externalSecret = process.env.EXTERNAL_API_SECRET?.trim();
  if (externalSecret && validSecret(externalSecret)) {
    return externalSecret;
  }

  const authSecret = process.env.AUTH_SECRET?.trim();
  if (authSecret && validSecret(authSecret)) {
    return deriveExternalSigningSecret(authSecret);
  }

  return null;
}

function getExternalVerificationSecrets(): string[] {
  const externalSecret = process.env.EXTERNAL_API_SECRET?.trim();
  if (externalSecret && validSecret(externalSecret)) {
    return [externalSecret];
  }

  const authSecret = process.env.AUTH_SECRET?.trim();
  if (authSecret && validSecret(authSecret)) {
    // Aceita chave derivada (novos tokens) e AUTH_SECRET cru legado (tokens já emitidos, ex.: Apple Pay).
    return [deriveExternalSigningSecret(authSecret), authSecret];
  }

  return [];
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
 * Gera um Bearer token assinado com HMAC-SHA256 no formato `mutano_v1.<payload>.<sig>`.
 */
export function createExternalApiToken(
  userId: string,
  options?: { expiresInSeconds?: number; secret?: string; nowSeconds?: number; tokenVersion?: number },
): string {
  const trimmedUserId = userId.trim();
  if (!trimmedUserId) {
    throw new Error("userId obrigatório para gerar token.");
  }

  const secret = options?.secret?.trim() || getExternalSigningSecret();
  if (!secret || !validSecret(secret)) {
    throw new Error("Defina EXTERNAL_API_SECRET ou AUTH_SECRET para assinar tokens.");
  }

  const iat = options?.nowSeconds ?? Math.floor(Date.now() / 1000);
  const payload: ExternalTokenPayload = {
    uid: trimmedUserId,
    ver: options?.tokenVersion ?? 1,
    iat,
    exp: iat + Math.min(MAX_TOKEN_TTL_SECONDS, Math.max(1, Math.floor(options?.expiresInSeconds ?? DEFAULT_TOKEN_TTL_SECONDS))),
  };

  const payloadB64 = Buffer.from(JSON.stringify(payload), "utf8").toString("base64url");
  const signingInput = `${TOKEN_PREFIX}.${payloadB64}`;
  const sigB64 = signData(signingInput, secret);
  return `${signingInput}.${sigB64}`;
}

/**
 * Valida assinatura HMAC-SHA256, formato e expiração (se `exp` presente) de um token `mutano_v1`.
 * Retorna o `userId` ou `null` sem consultar o banco.
 */
export function verifySignedExternalToken(
  token: string,
  secret: string,
  nowSeconds = Math.floor(Date.now() / 1000),
): string | null {
  const payload = verifyExternalPayload(token, secret, nowSeconds);
  return payload?.uid ?? null;
}

function verifyExternalPayload(
  token: string,
  secretOrSecrets: string | string[],
  nowSeconds = Math.floor(Date.now() / 1000),
): ExternalTokenPayload | null {
  const parts = token.split(".");
  if (parts.length !== 3) return null;

  const [prefix, payloadB64, sigB64] = parts;
  if (prefix !== TOKEN_PREFIX || !payloadB64 || !sigB64) return null;
  if (!BASE64URL_RE.test(payloadB64) || !BASE64URL_RE.test(sigB64)) return null;

  const secrets = Array.isArray(secretOrSecrets) ? secretOrSecrets : [secretOrSecrets];
  const signingInput = `${prefix}.${payloadB64}`;
  const validSig = secrets.some((secret) => {
    const expectedSig = signData(signingInput, secret);
    return timingSafeEqualStrings(sigB64, expectedSig);
  });
  if (!validSig) return null;

  let parsed: unknown;
  try {
    parsed = JSON.parse(Buffer.from(payloadB64, "base64url").toString("utf8"));
  } catch {
    return null;
  }

  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return null;
  const record = parsed as Record<string, unknown>;
  if (typeof record.uid !== "string" || !record.uid.trim() || record.uid.length > 64) return null;
  if (typeof record.exp !== "number" || !Number.isFinite(record.exp) || record.exp <= nowSeconds) {
    return null;
  }
  if (typeof record.ver !== "number" || !Number.isSafeInteger(record.ver) || record.ver < 1) return null;
  return { uid: record.uid, ver: record.ver, iat: typeof record.iat === "number" ? record.iat : 0, exp: record.exp };
}

function extractBearerToken(request: Request): string | null {
  const authHeader = request.headers.get("authorization");
  if (!authHeader) return null;
  const match = /^Bearer\s+(.+)$/i.exec(authHeader.trim());
  if (!match) return null;
  const token = match[1]?.trim();
  return token ? token : null;
}

async function getExternalTokenVersion(userId: string): Promise<number | null> {
  const [row] = await db
    .select({ id: users.id, externalTokenVersion: users.externalTokenVersion })
    .from(users)
    .where(eq(users.id, userId))
    .limit(1);
  return row?.externalTokenVersion ?? null;
}

async function userExists(userId: string): Promise<boolean> {
  const [row] = await db.select({ id: users.id }).from(users).where(eq(users.id, userId)).limit(1);
  return Boolean(row);
}

/**
 * Autentica uma requisição externa via `Authorization: Bearer <token>`.
 * Suporta tokens assinados `mutano_v1.*` e token estático `EXTERNAL_API_TOKEN`.
 */
export async function authenticateExternalRequest(
  request: Request,
): Promise<{ userId: string } | null> {
  const token = extractBearerToken(request);
  if (!token) return null;

  if (token.startsWith(`${TOKEN_PREFIX}.`)) {
    const secrets = getExternalVerificationSecrets();
    if (secrets.length === 0) return null;
    const payload = verifyExternalPayload(token, secrets);
    if (!payload) return null;
    const version = await getExternalTokenVersion(payload.uid);
    if (version === null || payload.ver !== version) return null;
    return { userId: payload.uid };
  }

  const staticToken = process.env.EXTERNAL_API_TOKEN?.trim();
  if (!staticToken || !timingSafeEqualStrings(token, staticToken)) {
    return null;
  }

  const configuredUserId = process.env.EXTERNAL_API_USER_ID?.trim();
  if (configuredUserId) {
    return (await userExists(configuredUserId)) ? { userId: configuredUserId } : null;
  }

  const rows = await db.select({ id: users.id }).from(users).limit(2);
  if (rows.length !== 1) return null;
  return { userId: rows[0]!.id };
}
