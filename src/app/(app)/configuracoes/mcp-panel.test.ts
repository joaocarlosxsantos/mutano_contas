import { describe, expect, it } from "vitest";
import {
  buildMcpClientConfigJson,
  buildMcpEndpointUrl,
  buildMcpTokenPayload,
  DEFAULT_MCP_ORIGIN,
  MCP_TOKEN_PLACEHOLDER,
  parseMcpTokenResponse,
} from "./mcp-config";

describe("mcp-config helpers", () => {
  it("monta URL do endpoint MCP com origem informada ou fallback", () => {
    expect(buildMcpEndpointUrl("https://meu-app.vercel.app/")).toBe("https://meu-app.vercel.app/api/mcp");
    expect(buildMcpEndpointUrl("http://localhost:3000")).toBe("http://localhost:3000/api/mcp");
    expect(buildMcpEndpointUrl(null)).toBe(`${DEFAULT_MCP_ORIGIN}/api/mcp`);
    expect(buildMcpEndpointUrl("  ")).toBe(`${DEFAULT_MCP_ORIGIN}/api/mcp`);
    expect(buildMcpEndpointUrl("javascript:alert(1)")).toBe(`${DEFAULT_MCP_ORIGIN}/api/mcp`);
  });

  it("gera payload de expiração compatível com POST /api/external/token", () => {
    expect(buildMcpTokenPayload("30")).toEqual({ expiresInDays: 30 });
    expect(buildMcpTokenPayload("90")).toEqual({ expiresInDays: 90 });
    expect(buildMcpTokenPayload("180")).toEqual({ expiresInDays: 180 });
    expect(buildMcpTokenPayload("365")).toEqual({ expiresInDays: 365 });
    expect(buildMcpTokenPayload("never")).toEqual({});
  });

  it("gera snippet JSON mcpServers com placeholder ou token real", () => {
    const url = "https://mutanocontas.vercel.app/api/mcp";
    const withoutToken = JSON.parse(buildMcpClientConfigJson(url));
    expect(withoutToken).toEqual({
      mcpServers: {
        "mutano-contas": {
          transport: "streamable-http",
          url,
          headers: {
            Authorization: `Bearer ${MCP_TOKEN_PLACEHOLDER}`,
          },
        },
      },
    });

    const withToken = JSON.parse(buildMcpClientConfigJson(url, "mutano_v1.abc.def"));
    expect(withToken.mcpServers["mutano-contas"].headers.Authorization).toBe("Bearer mutano_v1.abc.def");
  });

  it("interpreta respostas de sucesso e erro de /api/external/token", () => {
    expect(
      parseMcpTokenResponse(true, {
        token: "mutano_v1.payload.sig",
        tokenType: "Bearer",
        expiresAt: "2027-01-01T00:00:00.000Z",
      }),
    ).toEqual({
      ok: true,
      token: "mutano_v1.payload.sig",
      expiresAt: "2027-01-01T00:00:00.000Z",
    });

    expect(parseMcpTokenResponse(true, { token: "mutano_v1.x.y", expiresAt: null })).toEqual({
      ok: true,
      token: "mutano_v1.x.y",
      expiresAt: null,
    });

    expect(parseMcpTokenResponse(false, { error: "external_api_secret_not_configured" })).toEqual({
      ok: false,
      errorKey: "Chave externa não configurada no servidor.",
    });

    expect(parseMcpTokenResponse(false, { error: "unauthorized" })).toEqual({
      ok: false,
      errorKey: "Sessão expirada. Entre no app novamente para gerar o token.",
    });

    expect(parseMcpTokenResponse(true, {})).toEqual({
      ok: false,
      errorKey: "Resposta inválida do servidor ao gerar o token.",
    });
  });
});
