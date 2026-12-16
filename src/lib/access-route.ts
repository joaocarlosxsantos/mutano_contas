const MAX_ROUTE_LENGTH = 64;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const NUMERIC_RE = /^\d+$/;
const LONG_ID_RE = /^[A-Za-z0-9_-]{16,}$/;
const MIXED_ID_RE = /^(?=.*\d)(?=.*[a-zA-Z])[A-Za-z0-9_-]{10,}$/;
const STATIC_EXT_RE = /\.[a-z0-9]{1,8}$/i;

function isDynamicSegment(segment: string): boolean {
  return (
    UUID_RE.test(segment) ||
    NUMERIC_RE.test(segment) ||
    LONG_ID_RE.test(segment) ||
    MIXED_ID_RE.test(segment)
  );
}

/**
 * Normaliza e sanitiza um pathname para telemetria agregada sem PII.
 * Retorna `null` para rotas administrativas, APIs, internos do Next ou arquivos estáticos.
 */
export function normalizeAccessRoute(rawPathname: string): string | null {
  if (typeof rawPathname !== "string") return null;
  const trimmed = rawPathname.trim();
  if (!trimmed) return null;

  const withoutHash = trimmed.split("#")[0] ?? "";
  const withoutQuery = withoutHash.split("?")[0] ?? "";
  const clean = withoutQuery.replace(/\/{2,}/g, "/");
  if (!clean.startsWith("/")) return null;

  const stripped = clean.length > 1 && clean.endsWith("/") ? clean.slice(0, -1) : clean;

  if (
    stripped === "/dashadmin" ||
    stripped.startsWith("/dashadmin/") ||
    stripped === "/api" ||
    stripped.startsWith("/api/") ||
    stripped === "/_next" ||
    stripped.startsWith("/_next/")
  ) {
    return null;
  }

  const segments = stripped.split("/").filter(Boolean);
  const lastSegment = segments[segments.length - 1];
  if (lastSegment && STATIC_EXT_RE.test(lastSegment)) {
    return null;
  }

  if (segments.length === 0) return "/";

  const normalizedSegments = segments.map((seg) => (isDynamicSegment(seg) ? ":id" : seg.toLowerCase()));
  const result = `/${normalizedSegments.join("/")}`;

  if (result.length <= MAX_ROUTE_LENGTH) return result;
  return result.slice(0, MAX_ROUTE_LENGTH);
}
