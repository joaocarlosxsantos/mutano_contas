export const DEFAULT_MCP_ORIGIN = "https://mutanocontas.vercel.app";
export const MCP_TOKEN_PLACEHOLDER = "<SEU_TOKEN>";

export type McpTokenExpiry = "30" | "90" | "180" | "365" | "never";

export const MCP_EXPIRY_OPTIONS: ReadonlyArray<{ value: McpTokenExpiry; labelKey: string }> = [
  { value: "30", labelKey: "30 dias" },
  { value: "90", labelKey: "90 dias" },
  { value: "180", labelKey: "180 dias" },
  { value: "365", labelKey: "365 dias" },
  { value: "never", labelKey: "Sem expiração" },
];

export function buildMcpEndpointUrl(origin?: string | null): string {
  const trimmed = origin?.trim().replace(/\/+$/, "");
  const base = trimmed && /^https?:\/\//i.test(trimmed) ? trimmed : DEFAULT_MCP_ORIGIN;
  return `${base}/api/mcp`;
}

export function buildMcpTokenPayload(expiry: McpTokenExpiry): { expiresInDays?: number } {
  if (expiry === "never") return {};
  const days = Number(expiry);
  if (!Number.isFinite(days) || days <= 0) return {};
  return { expiresInDays: Math.min(365, Math.floor(days)) };
}

export function buildMcpClientConfigJson(endpointUrl: string, token?: string | null): string {
  const bearer = token?.trim() || MCP_TOKEN_PLACEHOLDER;
  return JSON.stringify(
    {
      mcpServers: {
        "mutano-contas": {
          transport: "streamable-http",
          url: endpointUrl,
          headers: {
            Authorization: `Bearer ${bearer}`,
          },
        },
      },
    },
    null,
    2,
  );
}

export type ParsedMcpTokenResult =
  | { ok: true; token: string; expiresAt: string | null }
  | { ok: false; errorKey: string };

export function parseMcpTokenResponse(ok: boolean, data: unknown): ParsedMcpTokenResult {
  const record = data && typeof data === "object" ? (data as Record<string, unknown>) : null;
  if (!ok) {
    const code = typeof record?.error === "string" ? record.error : "";
    if (code === "external_api_secret_not_configured") {
      return { ok: false, errorKey: "Chave externa não configurada no servidor." };
    }
    if (code === "unauthorized") {
      return { ok: false, errorKey: "Sessão expirada. Entre no app novamente para gerar o token." };
    }
    if (code === "invalid_origin") {
      return { ok: false, errorKey: "Origem inválida para gerar o token." };
    }
    return { ok: false, errorKey: "Não foi possível gerar o token MCP. Tente novamente." };
  }

  const token = typeof record?.token === "string" ? record.token : "";
  if (!token) {
    return { ok: false, errorKey: "Resposta inválida do servidor ao gerar o token." };
  }

  const expiresAt = typeof record?.expiresAt === "string" ? record.expiresAt : null;
  return { ok: true, token, expiresAt };
}
