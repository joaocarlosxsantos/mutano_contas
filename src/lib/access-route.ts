const STATIC_EXT_RE = /\.[a-z0-9]{1,8}$/i;

export const ALLOWED_ACCESS_ROUTES = new Set<string>([
  "/",
  "/cadastro",
  "/login",
  "/onboarding",
  "/sessao-invalida",
  "/painel",
  "/lancamentos",
  "/contas",
  "/contas-a-pagar",
  "/contas-a-pagar/grupos",
  "/contas-a-pagar/grupos/:id",
  "/orcamento",
  "/metas",
  "/dividas",
  "/projecoes",
  "/recorrentes",
  "/importar",
  "/insights",
  "/notificacoes",
  "/configuracoes",
  "/configuracoes/integracao",
  "/usuario",
]);

/**
 * Normaliza e valida um pathname contra a allowlist estrita de rotas reais do app.
 * Retorna `null` para rotas administrativas, APIs, arquivos estáticos, 404s ou scanners.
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

  const lowerSegments = segments.map((seg) => seg.toLowerCase());
  // Rota dinâmica real: /contas-a-pagar/grupos/[groupId]
  if (
    lowerSegments.length === 3 &&
    lowerSegments[0] === "contas-a-pagar" &&
    lowerSegments[1] === "grupos" &&
    segments[2]
  ) {
    return "/contas-a-pagar/grupos/:id";
  }

  const candidate = `/${lowerSegments.join("/")}`;
  return ALLOWED_ACCESS_ROUTES.has(candidate) ? candidate : null;
}
