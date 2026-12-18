import { createHash, createHmac, timingSafeEqual } from "node:crypto";
import { and, asc, eq, gt } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/db";
import { openFinanceConnections } from "@/db/schema";
import { todayRef } from "@/lib/dates";
import { decryptSecret, secretFingerprint } from "./crypto";
import { syncOpenFinanceForUser } from "./sync";
import { notificationDispatcher } from "@/server/notifications/dispatcher";
import { checkSharedRateLimit } from "@/server/rate-limit";

export const MAX_PLUGGY_WEBHOOK_BODY_BYTES = 16_384;
/** Mesmo eventId pode ser entregue a várias URLs; evita sync repetido na mesma instância. */
const DEDUPE_TTL_MS = 10 * 60_000;
const DEDUPE_LIMIT = 500;
/** Eventos que indicam dado novo no banco; os demais são ignorados (200), exceto item/error. */
const SYNC_EVENTS = new Set(["item/updated", "transactions/created"]);
const ERROR_EVENT = "item/error";
const FALLBACK_BATCH_SIZE = 100;

const payloadSchema = z.object({
  event: z.string().min(1).max(80),
  eventId: z.string().min(1).max(200).optional(),
  itemId: z.string().min(1).max(100).optional(),
  clientUserId: z.string().min(1).max(200).nullable().optional(),
  error: z.object({
    code: z.string().min(1).max(80).optional(),
  }).nullable().optional(),
});

export type PluggyWebhookConnection = { id: string; userId: string };

export type PluggyWebhookAuthConfig = {
  webhookSecret?: string;
  signingSecrets?: Array<string | undefined>;
  allowCallbackVerify?: boolean;
};

export type PluggyWebhookDependencies = {
  findConnection(itemId: string, clientUserId: string | null, options?: { allowEnvelopeScan?: boolean }): Promise<PluggyWebhookConnection | null>;
  markConnectionError(connectionId: string, userId: string, status: string, lastErrorCode: string): Promise<void>;
  checkRateLimit?: (key: string, limit: number, windowMs: number) => Promise<{ allowed: boolean; retryAfterSeconds?: number }>;
  schedule(task: () => Promise<void>): void;
  wait(ms: number): Promise<void>;
  now(): number;
};

const SIGNATURE_TOLERANCE_SECONDS = 300;

export function validPluggyWebhookSecret(actual: string | null, expected: string | undefined) {
  if (!actual || !expected) return false;
  const left = Buffer.from(actual);
  const right = Buffer.from(expected);
  return left.length === right.length && timingSafeEqual(left, right);
}

/**
 * Valida o header `X-Pluggy-Signature: t=<unix>,v1=<hex>` usando HMAC-SHA256 de `<t>.<rawBody>`,
 * tolerância anti-replay de 5 minutos (300s) e comparação em tempo constante.
 */
export function validPluggyWebhookSignature(
  header: string | null,
  rawBody: string,
  signingSecrets: string[],
  nowMs: number = Date.now(),
): boolean {
  if (!header || signingSecrets.length === 0) return false;
  let timestampRaw: string | null = null;
  const signatures: string[] = [];
  for (const part of header.split(",")) {
    const trimmed = part.trim();
    const eqIdx = trimmed.indexOf("=");
    if (eqIdx <= 0) continue;
    const key = trimmed.slice(0, eqIdx).trim();
    const val = trimmed.slice(eqIdx + 1).trim();
    if (key === "t" && !timestampRaw) timestampRaw = val;
    else if (key === "v1" && val) signatures.push(val);
  }
  if (!timestampRaw || !/^\d+$/.test(timestampRaw) || signatures.length === 0) return false;
  const timestamp = Number(timestampRaw);
  const nowSeconds = Math.floor(nowMs / 1000);
  if (!Number.isSafeInteger(timestamp) || Math.abs(nowSeconds - timestamp) > SIGNATURE_TOLERANCE_SECONDS) {
    return false;
  }
  const signedPayload = `${timestampRaw}.${rawBody}`;
  for (const secret of signingSecrets) {
    const expected = createHmac("sha256", secret).update(signedPayload).digest();
    for (const sig of signatures) {
      if (!/^[0-9a-f]{64}$/i.test(sig)) continue;
      const actual = Buffer.from(sig, "hex");
      if (actual.length === expected.length && timingSafeEqual(actual, expected)) return true;
    }
  }
  return false;
}

/** Lê o segredo apenas do header `x-webhook-secret` (nunca da query string). */
export function presentedPluggyWebhookSecret(request: Request): string | null {
  return request.headers.get("x-webhook-secret");
}

/** Chave estável por entrega: eventId quando existe, senão hash do corpo (retentativas idênticas). */
export function webhookEventKey(event: string, itemId: string, eventId: string | undefined, rawBody: string): string {
  const id = eventId ?? `body:${createHash("sha256").update(rawBody).digest("hex")}`;
  return `${event}|${itemId}|${id}`;
}

const seenEvents = new Map<string, number>();

function alreadyProcessed(key: string, now: number): boolean {
  for (const [known, at] of seenEvents) if (now - at > DEDUPE_TTL_MS) seenEvents.delete(known);
  return seenEvents.has(key);
}

function markProcessed(key: string, now: number) {
  if (seenEvents.size >= DEDUPE_LIMIT) seenEvents.delete(seenEvents.keys().next().value!);
  seenEvents.set(key, now);
}

/** Limite real sobre o stream: Content-Length pode estar ausente ou mentir. */
async function boundedBody(request: Request) {
  if (Number(request.headers.get("content-length")) > MAX_PLUGGY_WEBHOOK_BODY_BYTES) throw new RangeError();
  const reader = request.body?.getReader();
  if (!reader) return "";
  const chunks: Uint8Array[] = [];
  let size = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > MAX_PLUGGY_WEBHOOK_BODY_BYTES) {
        await reader.cancel();
        throw new RangeError();
      }
      chunks.push(value);
    }
    return Buffer.concat(chunks).toString("utf8");
  } finally {
    reader.releaseLock();
  }
}

/**
 * Escolhe a conexão do evento. clientUserId ausente ou de outro usuário não bloqueia:
 * só desempata quando ele aponta uma conexão. Sem desempate e com mais de um dono → null.
 */
export function pickOpenFinanceConnection<T extends { userId: string }>(rows: T[], clientUserId: string | null): T | null {
  const byClient = clientUserId ? rows.filter((row) => row.userId === clientUserId) : [];
  if (byClient.length === 1) return byClient[0] ?? null;
  if (rows.length === 1) return rows[0] ?? null;
  return null;
}

const dependencies: PluggyWebhookDependencies = {
  async findConnection(itemId, clientUserId, options) {
    const itemIdHash = secretFingerprint(itemId);
    const rows = await db
      .select({ id: openFinanceConnections.id, userId: openFinanceConnections.userId })
      .from(openFinanceConnections)
      .where(eq(openFinanceConnections.itemIdHash, itemIdHash))
      .limit(10);
    if (rows.length > 0) return pickOpenFinanceConnection(rows, clientUserId);
    if (options?.allowEnvelopeScan === false) return null;
    const expected = Buffer.from(itemId);
    const matches: Array<{ id: string; userId: string }> = [];
    let lastId: string | null = null;
    for (;;) {
      const candidates = await db
        .select({ id: openFinanceConnections.id, userId: openFinanceConnections.userId, itemIdEnvelope: openFinanceConnections.itemIdEnvelope })
        .from(openFinanceConnections)
        .where(lastId ? gt(openFinanceConnections.id, lastId) : undefined)
        .orderBy(asc(openFinanceConnections.id))
        .limit(FALLBACK_BATCH_SIZE);
      if (candidates.length === 0) break;
      for (const candidate of candidates) {
        let actual: Buffer;
        try {
          actual = Buffer.from(decryptSecret(candidate.itemIdEnvelope, candidate.userId, "itemId"));
        } catch {
          continue;
        }
        if (actual.length !== expected.length || !timingSafeEqual(actual, expected)) continue;
        matches.push({ id: candidate.id, userId: candidate.userId });
      }
      if (candidates.length < FALLBACK_BATCH_SIZE) break;
      lastId = candidates[candidates.length - 1]!.id;
    }
    const picked = pickOpenFinanceConnection(matches, clientUserId);
    if (!picked) return null;
    try {
      await db.update(openFinanceConnections).set({ itemIdHash }).where(and(
        eq(openFinanceConnections.id, picked.id), eq(openFinanceConnections.userId, picked.userId),
      ));
    } catch {
      console.warn("[pluggy-webhook]", { status: "item_hash_repair_failed" });
    }
    console.info("[pluggy-webhook]", { status: "item_matched_by_envelope" });
    return picked;
  },
  async markConnectionError(connectionId, userId, status, lastErrorCode) {
    await db
      .update(openFinanceConnections)
      .set({ status, lastErrorCode })
      .where(and(eq(openFinanceConnections.id, connectionId), eq(openFinanceConnections.userId, userId)));
  },
  wait: (ms) => new Promise(resolve => setTimeout(resolve, ms)),
  now: () => Date.now(),
  checkRateLimit: checkSharedRateLimit,
  schedule(task) {
    void task;
    throw new Error("PLUGGY_WEBHOOK_SCHEDULER_MISSING");
  },
};

/**
 * Recebe webhooks Pluggy (item/updated, transactions/created) autenticados por assinatura HMAC
 * (`X-Pluggy-Signature`, quando configurada) ou segredo legado (`x-webhook-secret`).
 * Responde rápido e sincroniza depois.
 */
export async function handlePluggyWebhook(
  request: Request,
  secretOrConfig: string | undefined | PluggyWebhookAuthConfig,
  overrides: Partial<PluggyWebhookDependencies> = {},
) {
  const deps: PluggyWebhookDependencies = { ...dependencies, ...overrides };
  const headers = { "Cache-Control": "no-store" };
  const authConfig: PluggyWebhookAuthConfig = typeof secretOrConfig === "string" || secretOrConfig === undefined
    ? { webhookSecret: secretOrConfig }
    : secretOrConfig;
  const signingSecrets = (authConfig.signingSecrets ?? [])
    .map((value) => value?.trim())
    .filter((value): value is string => Boolean(value));
  const webhookSecret = authConfig.webhookSecret?.trim() || undefined;
  const allowCallbackVerify = authConfig.allowCallbackVerify === true;
  const checkRateLimit = deps.checkRateLimit ?? checkSharedRateLimit;

  if (signingSecrets.length === 0 && !webhookSecret && !allowCallbackVerify) {
    console.warn("[pluggy-webhook]", { status: "unavailable", httpStatus: 503 });
    return Response.json({ error: "unavailable" }, { status: 503, headers });
  }

  let rawBody: string;
  let verifiedByCallback = false;
  if (signingSecrets.length > 0) {
    try {
      rawBody = await boundedBody(request);
    } catch {
      console.warn("[pluggy-webhook]", { status: "invalid_request", httpStatus: 413 });
      return Response.json({ error: "invalid_request" }, { status: 413, headers });
    }
    const signatureHeader = request.headers.get("x-pluggy-signature");
    if (!validPluggyWebhookSignature(signatureHeader, rawBody, signingSecrets, deps.now())) {
      console.warn("[pluggy-webhook]", {
        status: "unauthorized",
        signaturePresent: Boolean(signatureHeader),
      });
      return Response.json({ error: "unauthorized" }, { status: 401, headers });
    }
  } else if (request.headers.has("x-webhook-secret")) {
    if (!validPluggyWebhookSecret(presentedPluggyWebhookSecret(request), webhookSecret)) {
      console.warn("[pluggy-webhook]", {
        status: "unauthorized",
        headerSecretPresent: true,
      });
      return Response.json({ error: "unauthorized" }, { status: 401, headers });
    }
    try {
      rawBody = await boundedBody(request);
    } catch {
      console.warn("[pluggy-webhook]", { status: "invalid_request", httpStatus: 413 });
      return Response.json({ error: "invalid_request" }, { status: 413, headers });
    }
  } else if (allowCallbackVerify) {
    verifiedByCallback = true;
    const forwardedFor = request.headers.get("x-forwarded-for")?.split(",")[0]?.trim();
    const realIp = request.headers.get("x-real-ip")?.trim();
    const clientIp = forwardedFor || realIp || "unknown";
    const ipHash = createHash("sha256").update(clientIp).digest("hex").slice(0, 16);
    const ipRate = await checkRateLimit(`pluggy-webhook:ip:${ipHash}`, 30, 60_000);
    if (!ipRate.allowed) {
      console.warn("[pluggy-webhook]", { status: "rate_limited", scope: "ip", httpStatus: 429 });
      return Response.json(
        { error: "rate_limited" },
        {
          status: 429,
          headers: {
            ...headers,
            ...(ipRate.retryAfterSeconds !== undefined ? { "Retry-After": String(ipRate.retryAfterSeconds) } : {}),
          },
        },
      );
    }
    try {
      rawBody = await boundedBody(request);
    } catch {
      console.warn("[pluggy-webhook]", { status: "invalid_request", httpStatus: 413 });
      return Response.json({ error: "invalid_request" }, { status: 413, headers });
    }
  } else {
    console.warn("[pluggy-webhook]", {
      status: "unauthorized",
      headerSecretPresent: false,
    });
    return Response.json({ error: "unauthorized" }, { status: 401, headers });
  }

  let raw: unknown;
  try {
    raw = JSON.parse(rawBody);
  } catch {
    console.warn("[pluggy-webhook]", { status: "invalid_request", httpStatus: 400 });
    return Response.json({ error: "invalid_request" }, { status: 400, headers });
  }
  const parsed = payloadSchema.safeParse(raw);
  if (!parsed.success) {
    console.warn("[pluggy-webhook]", { status: "invalid_request", httpStatus: 400 });
    return Response.json({ error: "invalid_request" }, { status: 400, headers });
  }
  console.info("[pluggy-webhook]", { status: "received", event: parsed.data.event, eventId: parsed.data.eventId?.slice(0, 12) });

  const isSyncEvent = SYNC_EVENTS.has(parsed.data.event);
  const isErrorEvent = parsed.data.event === ERROR_EVENT;
  if (!isSyncEvent && !isErrorEvent) {
    console.info("[pluggy-webhook]", { status: "ignored", event: parsed.data.event });
    return verifiedByCallback
      ? Response.json({ ok: true }, { status: 202, headers })
      : Response.json({ ok: true, ignored: true }, { status: 200, headers });
  }
  if (!parsed.data.itemId) {
    console.warn("[pluggy-webhook]", { status: "invalid_request", httpStatus: 400 });
    return Response.json({ error: "invalid_request" }, { status: 400, headers });
  }

  const now = Date.now();
  const eventKey = webhookEventKey(parsed.data.event, parsed.data.itemId, parsed.data.eventId, rawBody);
  if (alreadyProcessed(eventKey, now)) {
    console.info("[pluggy-webhook]", { status: "duplicate", event: parsed.data.event });
    return verifiedByCallback
      ? Response.json({ ok: true }, { status: 202, headers })
      : Response.json({ ok: true, duplicate: true }, { status: 200, headers });
  }

  let connection: PluggyWebhookConnection | null;
  try {
    connection = verifiedByCallback
      ? await deps.findConnection(parsed.data.itemId, parsed.data.clientUserId ?? null, { allowEnvelopeScan: false })
      : await deps.findConnection(parsed.data.itemId, parsed.data.clientUserId ?? null);
  } catch {
    console.error("[pluggy-webhook]", { event: parsed.data.event, status: "lookup_failed" });
    return Response.json({ error: "unavailable" }, { status: 500, headers });
  }
  if (!connection) {
    if (verifiedByCallback) {
      console.info("[pluggy-webhook]", {
        event: parsed.data.event,
        status: "item_unknown",
        mode: "callback_verify",
      });
      return Response.json({ ok: true }, { status: 202, headers });
    }
    let owner: { userId: string } | undefined;
    try {
      [owner] = await db.select({ userId: openFinanceConnections.userId })
        .from(openFinanceConnections)
        .where(eq(openFinanceConnections.itemIdHash, secretFingerprint(parsed.data.itemId)))
        .limit(1);
    } catch {
      console.error("[pluggy-webhook]", { event: parsed.data.event, status: "lookup_failed" });
      return Response.json({ error: "unavailable" }, { status: 500, headers });
    }
    console.info("[pluggy-webhook]", {
      event: parsed.data.event, status: "item_unknown",
      fallbackTried: true,
      itemHashKnown: Boolean(owner),
      clientUserIdPresent: Boolean(parsed.data.clientUserId),
      ...(owner ? { clientUserIdMatchesOwner: parsed.data.clientUserId === owner.userId } : {}),
    });
    return Response.json({ ok: true, ignored: true }, { status: 200, headers });
  }

  const found = connection;
  if (verifiedByCallback) {
    const connRate = await checkRateLimit(`pluggy-webhook:conn:${found.id}`, 3, 60_000);
    if (!connRate.allowed) {
      console.info("[pluggy-webhook]", { event: parsed.data.event, status: "rate_limited", scope: "connection" });
      return Response.json({ ok: true }, { status: 202, headers });
    }
  }

  if (isErrorEvent) {
    if (verifiedByCallback) {
      deps.schedule(async () => {
        try {
          const result = await syncOpenFinanceForUser(found.userId, found.id, "webhook", { onlyIfNewer: true });
          if ("skipped" in result && result.skipped && "reason" in result && result.reason === "up_to_date") {
            markProcessed(eventKey, Date.now());
            console.info("[pluggy-webhook]", { event: parsed.data.event, status: "up_to_date", mode: "callback_verify" });
            return;
          }
          if (!("skipped" in result && result.skipped)) {
            markProcessed(eventKey, Date.now());
          }
          console.info("[pluggy-webhook]", { event: parsed.data.event, status: result.status ?? "checked", mode: "callback_verify" });
        } catch (error) {
          console.error("[pluggy-webhook]", { event: parsed.data.event, status: "sync_failed", code: error instanceof Error ? error.name : "UNKNOWN" });
        }
      });
      return Response.json({ ok: true }, { status: 202, headers });
    }
    const rawCode = parsed.data.error?.code;
    const safeCode = rawCode && /^[A-Z0-9_]{1,80}$/.test(rawCode) ? rawCode : null;
    const status = safeCode === "USER_AUTHORIZATION_EXPIRED" || safeCode === "LOGIN_ERROR" ? "LOGIN_ERROR" : "ERROR";
    const lastErrorCode = safeCode === "USER_AUTHORIZATION_EXPIRED"
      ? "webhook:PLUGGY_ITEM_LOGIN_ERROR_USER_AUTHORIZATION_EXPIRED"
      : safeCode === "LOGIN_ERROR"
        ? "webhook:PLUGGY_ITEM_LOGIN_ERROR"
        : safeCode
          ? `webhook:PLUGGY_ITEM_ERROR_${safeCode}`
          : "webhook:PLUGGY_ITEM_ERROR";
    try {
      await deps.markConnectionError(found.id, found.userId, status, lastErrorCode);
    } catch {
      console.error("[pluggy-webhook]", { event: parsed.data.event, status: "error_update_failed" });
      return Response.json({ error: "unavailable" }, { status: 500, headers });
    }
    markProcessed(eventKey, Date.now());
    console.info("[pluggy-webhook]", { event: parsed.data.event, status: "recorded", connectionStatus: status });
    return Response.json({ ok: true }, { status: 200, headers });
  }

  const notifyKey = createHash("sha256").update(`${found.id}|${eventKey}`).digest("hex").slice(0, 40);
  const syncOptions = verifiedByCallback ? { onlyIfNewer: parsed.data.event === "item/updated" } : undefined;
  deps.schedule(async () => {
    try {
      let result = syncOptions
        ? await syncOpenFinanceForUser(found.userId, found.id, "webhook", syncOptions)
        : await syncOpenFinanceForUser(found.userId, found.id, "webhook");
      if ("skipped" in result && result.skipped && "reason" in result && result.reason === "up_to_date") {
        markProcessed(eventKey, Date.now());
        console.info("[pluggy-webhook]", { event: parsed.data.event, status: "up_to_date" });
        return;
      }
      if ("skipped" in result && result.skipped) {
        await deps.wait(5_000);
        result = syncOptions
          ? await syncOpenFinanceForUser(found.userId, found.id, "webhook", syncOptions)
          : await syncOpenFinanceForUser(found.userId, found.id, "webhook");
        if ("skipped" in result && result.skipped && "reason" in result && result.reason === "up_to_date") {
          markProcessed(eventKey, Date.now());
          console.info("[pluggy-webhook]", { event: parsed.data.event, status: "up_to_date" });
          return;
        }
      }
      if ("skipped" in result && result.skipped) {
        console.info("[pluggy-webhook]", { event: parsed.data.event, status: "skipped" });
        return;
      }
      console.info("[pluggy-webhook]", { event: parsed.data.event, status: result.status });
      if ("ok" in result && result.ok && !result.error) {
        markProcessed(eventKey, Date.now());
        const inserted = result.accounts?.reduce((total, row) => total + row.inserted, 0) ?? 0;
        try {
          await notificationDispatcher.dispatch({
            userId: found.userId,
            category: "syncAlerts",
            type: "pluggy_sync_updated",
            body: inserted > 0
              ? `Dados atualizados: ${inserted} nova${inserted === 1 ? "" : "s"} transaç${inserted === 1 ? "ão" : "ões"}`
              : "Dados atualizados pelo banco. Sem transações novas.",
            actionUrl: "/configuracoes/integracao",
            dedupeKey: inserted > 0 ? `pluggy_sync_${notifyKey}` : `pluggy_sync_idle_${found.id}_${todayRef(new Date())}`,
          });
        } catch (error) {
          console.error("[pluggy-webhook]", { event: parsed.data.event, status: "notify_failed", code: error instanceof Error ? error.name : "UNKNOWN" });
        }
      }
    } catch (error) {
      console.error("[pluggy-webhook]", { event: parsed.data.event, status: "sync_failed", code: error instanceof Error ? error.name : "UNKNOWN" });
    }
  });
  return Response.json({ ok: true }, { status: 202, headers });
}
