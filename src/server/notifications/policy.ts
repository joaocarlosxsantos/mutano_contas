import { z } from "zod";
import { redactChatSecrets } from "@/lib/chat-secrets";
import { safeLabel } from "@/server/telegram/ai-policy";

export const SYNC_ERROR_MAX_LENGTH = 160;
const SYNC_ERROR_INPUT_CAP = 2048;
export const MAX_SYNC_PROBLEM_CONNECTIONS = 10;

export const syncProblemConnectionSchema = z.object({
  connectionId: z.string().min(1).max(32),
  label: z.string().min(1).max(60).nullable(),
  status: z.string().min(1).max(40),
  lastErrorCode: z.string().min(1).max(SYNC_ERROR_MAX_LENGTH).nullable(),
  lastAttemptAt: z.string().datetime({ offset: true }).nullable().optional(),
  lastSyncedAt: z.string().datetime({ offset: true }).nullable().optional(),
}).strict();
export type SyncProblemConnection = z.infer<typeof syncProblemConnectionSchema>;

export const syncProblemMetadataSchema = z.object({
  connections: z.array(syncProblemConnectionSchema).min(1).max(MAX_SYNC_PROBLEM_CONNECTIONS),
}).strict();
export type SyncProblemMetadata = z.infer<typeof syncProblemMetadataSchema>;

export interface SyncProblemConnectionInput {
  connectionId: string;
  label?: string | null;
  status: string;
  lastErrorCode?: string | null;
  lastAttemptAt?: Date | string | null;
  lastSyncedAt?: Date | string | null;
}

export function sanitizeSyncErrorCode(value: string | null | undefined): string | null {
  if (typeof value !== "string") return null;
  const bounded = value.slice(0, SYNC_ERROR_INPUT_CAP);
  const cleaned = redactChatSecrets(bounded)
    .replace(/\b[a-z][a-z0-9+.-]{0,15}:\/\/\S+/gi, "[url removida]")
    .replace(/\beyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\b/g, "[segredo removido]")
    .replace(/\b(?:Basic|Bearer)[ \t]+[^\s,;}"']+/gi, "[segredo removido]")
    .replace(
      /(\b(?:access[-_]?token|refresh[-_]?token|id[-_]?token|api[-_]?key|client[-_]?secret|secret|password|passwd|authorization|cookie|token)\b"?\s*[:=]\s*"?)(?!\[segredo removido\])([^\s,;}"']+)/gi,
      "$1[segredo removido]",
    )
    .replace(/[\u0000-\u001f\u007f]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  if (!cleaned) return null;
  return cleaned.slice(0, SYNC_ERROR_MAX_LENGTH);
}

function toIsoTimestamp(value: Date | string | null | undefined): string | null {
  if (!value) return null;
  const date = value instanceof Date ? value : new Date(value);
  return Number.isFinite(date.getTime()) ? date.toISOString() : null;
}

export function sanitizeSyncProblemConnection(input: SyncProblemConnectionInput): SyncProblemConnection | null {
  const connectionId = input.connectionId.replace(/[\u0000-\u001f\u007f]+/g, "").trim().slice(0, 32);
  if (!connectionId) return null;
  const rawLabel = typeof input.label === "string"
    ? safeLabel(input.label).replace(/\s+/g, " ").trim().slice(0, 60)
    : "";
  const status = input.status.replace(/[\u0000-\u001f\u007f]+/g, " ").replace(/\s+/g, " ").trim().slice(0, 40) || "UNKNOWN";
  return syncProblemConnectionSchema.parse({
    connectionId,
    label: rawLabel || null,
    status,
    lastErrorCode: sanitizeSyncErrorCode(input.lastErrorCode),
    lastAttemptAt: toIsoTimestamp(input.lastAttemptAt),
    lastSyncedAt: toIsoTimestamp(input.lastSyncedAt),
  });
}

export const categories = ["dueBills", "cardInvoice", "budget", "negativeForecast", "spending", "summary", "syncAlerts", "goals"] as const;
export const actionUrls = ["/notificacoes", "/painel", "/contas", "/contas-a-pagar", "/orcamento", "/metas", "/recorrentes", "/insights", "/configuracoes/integracao"] as const;
const flag = () => z.boolean().default(true);
export const preferencesSchema = z.object({
  channelInApp: flag(), channelPush: flag(), channelTelegram: flag(),
  dueBills: flag(), cardInvoice: flag(), budget: flag(), negativeForecast: flag(), spending: flag(), summary: flag(), syncAlerts: flag(), goals: flag(),
  quietHoursEnabled: flag(), quietStartHour: z.number().int().min(0).max(23).default(22), quietEndHour: z.number().int().min(0).max(23).default(8),
  discretePushMode: flag(),
}).strict();
export type NotificationPreferences = z.infer<typeof preferencesSchema>;
export const DEFAULT_NOTIFICATION_PREFERENCES = preferencesSchema.parse({});
export const eventSchema = z.object({
  userId: z.string().min(1).max(32), category: z.enum(categories), type: z.string().min(1).max(64).regex(/^[A-Za-z0-9_-]+$/),
  body: z.string().min(1).max(3800), actionUrl: z.enum(actionUrls).default("/notificacoes"),
  dedupeKey: z.string().min(1).max(200), critical: z.boolean().default(false),
  metadata: syncProblemMetadataSchema.optional(),
}).strict();
export type NotificationEvent = z.infer<typeof eventSchema>;
export function isQuiet(prefs: NotificationPreferences, now = new Date()) {
  if (!prefs.quietHoursEnabled || prefs.quietStartHour === prefs.quietEndHour) return false;
  const hour = Number(new Intl.DateTimeFormat("en", { timeZone: "America/Sao_Paulo", hour: "2-digit", hourCycle: "h23" }).format(now));
  return prefs.quietStartHour > prefs.quietEndHour ? hour >= prefs.quietStartHour || hour < prefs.quietEndHour
    : hour >= prefs.quietStartHour && hour < prefs.quietEndHour;
}
export function validPushEndpoint(value: string) {
  try {
    const u = new URL(value);
    return u.protocol === "https:" && !u.username && !u.password && !u.hash && (!u.port || u.port === "443") &&
      (["fcm.googleapis.com", "web.push.apple.com", "updates.push.services.mozilla.com"].includes(u.hostname) || /^[a-z0-9-]+\.notify\.windows\.com$/.test(u.hostname));
  } catch { return false; }
}
const key = (length: number) => z.string().max(256).regex(/^[A-Za-z0-9_-]+$/).refine(value => Buffer.from(value, "base64url").length === length);
export const subscriptionSchema = z.object({ endpoint: z.string().max(2048).refine(validPushEndpoint), expirationTime: z.number().nullable().optional(),
  keys: z.object({ p256dh: key(65), auth: key(16) }).strict() }).strict();
export function pushPayload(event: NotificationEvent, prefs: NotificationPreferences, id: string) {
  return { title: "Mutano Contas", body: prefs.discretePushMode ? "Você tem uma nova notificação. Abra o app para conferir." : event.body.slice(0, 180),
    url: event.actionUrl, noticeId: id, tag: `mutano-${id}`, icon: "/icon-192.png", badge: "/icon-192.png" };
}
