import { EXTERNAL_API_HEADERS, authenticateExternalRequest } from "@/server/external-api/auth";
import { boundedJson } from "@/server/notifications/http";
import { checkSharedRateLimit } from "@/server/rate-limit";
import { getMcpServerMetadata, handleMcpJsonRpcRequest, jsonRpcError } from "@/server/mcp/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

const MCP_HEADERS: Record<string, string> = {
  ...EXTERNAL_API_HEADERS,
  "Content-Type": "application/json",
};

function mcpJson(data: unknown, status = 200, extraHeaders?: Record<string, string>): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: { ...MCP_HEADERS, ...extraHeaders },
  });
}

function mcpUnauthorized(): Response {
  return mcpJson(jsonRpcError(null, -32001, "Unauthorized"), 401);
}

function mcpInternalError(): Response {
  return mcpJson(jsonRpcError(null, -32603, "Internal error"), 500);
}

async function mcpRateLimited(userId: string): Promise<boolean> {
  return !(await checkSharedRateLimit(`mcp:${userId}`, 60, 60_000)).allowed;
}

export async function POST(request: Request) {
  try {
    const identity = await authenticateExternalRequest(request);
    if (!identity) return mcpUnauthorized();
    if (await mcpRateLimited(identity.userId)) return mcpJson(jsonRpcError(null, -32005, "Rate limit exceeded"), 429);

    let rawBody: unknown;
    try {
      rawBody = await boundedJson(request);
    } catch {
      return mcpJson(jsonRpcError(null, -32700, "Parse error"), 400);
    }

    const result = await handleMcpJsonRpcRequest(rawBody, identity.userId);
    if (result.kind === "notification") {
      return new Response(null, { status: 202, headers: MCP_HEADERS });
    }

    return mcpJson(result.body, result.status);
  } catch {
    return mcpInternalError();
  }
}

export async function GET(request: Request) {
  try {
    const identity = await authenticateExternalRequest(request);
    if (!identity) return mcpUnauthorized();
    if (await mcpRateLimited(identity.userId)) return mcpJson(jsonRpcError(null, -32005, "Rate limit exceeded"), 429);

    const accept = request.headers.get("accept")?.toLowerCase() ?? "";
    if (accept.includes("text/event-stream")) {
      return mcpJson(
        jsonRpcError(null, -32000, "Method Not Allowed"),
        405,
        { Allow: "POST, DELETE" },
      );
    }

    return mcpJson(getMcpServerMetadata(), 200);
  } catch {
    return mcpInternalError();
  }
}

export async function DELETE(request: Request) {
  try {
    const identity = await authenticateExternalRequest(request);
    if (!identity) return mcpUnauthorized();
    if (await mcpRateLimited(identity.userId)) return mcpJson(jsonRpcError(null, -32005, "Rate limit exceeded"), 429);

    return mcpJson({ ok: true }, 200);
  } catch {
    return mcpInternalError();
  }
}
