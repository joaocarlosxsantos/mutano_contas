import { z } from "zod";
import { checkRateLimit } from "@/lib/rate-limit";

const MAX_BODY_BYTES = 512;
const FORWARD_TIMEOUT_MS = 2_000;
const BLOCKED_PREFIXES = ["/api", "/_next"];
const STATIC_EXT_RE = /\.[a-z0-9]{1,8}$/i;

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

function resolveCurrentOrigin(request: Request): string {
  const origin = request.headers.get("origin");
  if (origin) {
    try {
      return new URL(origin).origin;
    } catch {
      // Fallback para host abaixo.
    }
  }

  const host = request.headers.get("x-forwarded-host") || request.headers.get("host");
  if (host) {
    const proto = request.headers.get("x-forwarded-proto") || "https";
    return `${proto}://${host}`;
  }

  return process.env.NEXT_PUBLIC_APP_URL ?? "https://mutanocontas.vercel.app";
}

function normalizeHitPath(rawPath: string): string | null {
  const trimmed = rawPath.trim();
  if (!trimmed.startsWith("/")) return null;
  if (/[\x00-\x1f\x7f\\]/.test(trimmed)) return null;

  const withoutHash = trimmed.split("#")[0] ?? "";
  const withoutQuery = withoutHash.split("?")[0] ?? "";
  const collapsed = withoutQuery.replace(/\/{2,}/g, "/");
  const normalized = collapsed.length > 1 ? collapsed.replace(/\/+$/, "") : collapsed;

  if (!normalized.startsWith("/")) return null;
  if (/(^|\/)\.\.?(\/|$)/.test(normalized) || /%2e/i.test(normalized)) return null;

  for (const prefix of BLOCKED_PREFIXES) {
    if (normalized === prefix || normalized.startsWith(`${prefix}/`)) {
      return null;
    }
  }

  const lastSegment = normalized.split("/").pop() ?? "";
  if (STATIC_EXT_RE.test(lastSegment)) return null;

  return normalized;
}

async function readLimitedBody(request: Request): Promise<string | null> {
  const contentLengthHeader = request.headers.get("content-length");
  if (contentLengthHeader) {
    const len = Number(contentLengthHeader);
    if (Number.isFinite(len) && len > MAX_BODY_BYTES) return null;
  }

  if (!request.body) return null;

  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    if (!value) continue;
    total += value.byteLength;
    if (total > MAX_BODY_BYTES) {
      await reader.cancel().catch(() => {});
      return null;
    }
    chunks.push(value);
  }

  if (total === 0) return null;
  return Buffer.concat(chunks, total).toString("utf8");
}

export async function POST(request: Request): Promise<Response> {
  try {
    if (!isSameOriginRequest(request)) {
      return new Response(null, { status: 204 });
    }

    const rawBody = await readLimitedBody(request);
    if (!rawBody) {
      return new Response(null, { status: 204 });
    }

    const json: unknown = JSON.parse(rawBody);
    const parsed = hitSchema.safeParse(json);
    if (!parsed.success) {
      return new Response(null, { status: 204 });
    }

    const path = normalizeHitPath(parsed.data.path);
    if (!path) {
      return new Response(null, { status: 204 });
    }

    const ip = extractIp(request);
    const limit = checkRateLimit(`pulse:hit:${ip}`, 120, Date.now(), 60_000);
    if (!limit.allowed) {
      return new Response(null, { status: 204 });
    }

    const ingestUrl = process.env.PULSE_INGEST_URL?.trim();
    const siteKey = process.env.PULSE_SITE_KEY?.trim();
    if (!ingestUrl || !siteKey) {
      return new Response(null, { status: 204 });
    }

    const currentOrigin = resolveCurrentOrigin(request);
    await fetch(ingestUrl, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Origin: currentOrigin,
      },
      body: JSON.stringify({ siteKey, path }),
      signal: AbortSignal.timeout(FORWARD_TIMEOUT_MS),
    });
  } catch {
    // Telemetria nunca deve falhar de forma ruidosa.
  }

  return new Response(null, { status: 204 });
}
