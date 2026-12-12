import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/db", () => ({ db: {} }));

const mocks = vi.hoisted(() => ({
  authenticateExternalRequest: vi.fn(),
  getExternalSummaryData: vi.fn(),
  getExternalAccountsData: vi.fn(),
  limit: vi.fn(),
}));

vi.mock("@/server/rate-limit", () => ({ checkSharedRateLimit: mocks.limit }));
vi.mock("@/server/notifications/http", () => ({ boundedJson: async (request: Request) => {
  const body = await request.text();
  if (body.length > 8192) throw new Error("body_too_large");
  return JSON.parse(body);
} }));

vi.mock("@/server/external-api/auth", () => ({
  EXTERNAL_API_HEADERS: { "Cache-Control": "private, no-store, max-age=0", Pragma: "no-cache" },
  authenticateExternalRequest: mocks.authenticateExternalRequest,
}));

vi.mock("@/server/external-api/data", () => ({
  getExternalSummaryData: mocks.getExternalSummaryData,
  getExternalAccountsData: mocks.getExternalAccountsData,
  getExternalCardsData: vi.fn(),
  getExternalEstimatesData: vi.fn(),
  getExternalRecentTransactionsData: vi.fn(),
}));

vi.mock("@/server/external-api/sync", () => ({
  syncUserOpenFinance: vi.fn(),
}));

import { DELETE, GET, POST } from "./route";

function expectMcpSecurityHeaders(res: Response) {
  expect(res.headers.get("cache-control")).toBe("private, no-store, max-age=0");
  expect(res.headers.get("pragma")).toBe("no-cache");
  expect(res.headers.get("content-type")).toBe("application/json");
}

describe("/api/mcp route", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    mocks.limit.mockReturnValue({ allowed: true });
  });

  it("returns 401 JSON-RPC error on POST, GET and DELETE when unauthenticated", async () => {
    mocks.authenticateExternalRequest.mockResolvedValue(null);

    const postRes = await POST(
      new Request("https://app.test/api/mcp", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "ping" }),
      }),
    );
    expect(postRes.status).toBe(401);
    expectMcpSecurityHeaders(postRes);
    expect(await postRes.json()).toEqual({
      jsonrpc: "2.0",
      error: { code: -32001, message: "Unauthorized" },
      id: null,
    });

    const getRes = await GET(new Request("https://app.test/api/mcp"));
    expect(getRes.status).toBe(401);
    expectMcpSecurityHeaders(getRes);

    const delRes = await DELETE(new Request("https://app.test/api/mcp", { method: "DELETE" }));
    expect(delRes.status).toBe(401);
    expectMcpSecurityHeaders(delRes);
  });

  it("handles POST initialize, notifications/initialized (202), ping and tools/call", async () => {
    mocks.authenticateExternalRequest.mockResolvedValue({ userId: "user_1" });

    const initRes = await POST(
      new Request("https://app.test/api/mcp", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "initialize" }),
      }),
    );
    expect(initRes.status).toBe(200);
    expectMcpSecurityHeaders(initRes);
    const initJson = await initRes.json();
    expect(initJson.result.protocolVersion).toBe("2025-03-26");

    const notifRes = await POST(
      new Request("https://app.test/api/mcp", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ jsonrpc: "2.0", method: "notifications/initialized" }),
      }),
    );
    expect(notifRes.status).toBe(202);
    expectMcpSecurityHeaders(notifRes);
    expect(await notifRes.text()).toBe("");

    mocks.getExternalAccountsData.mockResolvedValueOnce({ accounts: { availableCents: 25000 } });
    const callRes = await POST(
      new Request("https://app.test/api/mcp", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          jsonrpc: "2.0",
          id: 2,
          method: "tools/call",
          params: { name: "get_accounts", arguments: {} },
        }),
      }),
    );
    expect(callRes.status).toBe(200);
    const callJson = await callRes.json();
    expect(callJson.result.isError).toBe(false);
    expect(callJson.result.structuredContent).toEqual({ accounts: { availableCents: 25000 } });
  });

  it("returns 400 Parse error on invalid JSON body", async () => {
    mocks.authenticateExternalRequest.mockResolvedValueOnce({ userId: "user_1" });

    const res = await POST(
      new Request("https://app.test/api/mcp", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: "{broken-json",
      }),
    );
    expect(res.status).toBe(400);
    expectMcpSecurityHeaders(res);
    expect(await res.json()).toEqual({
      jsonrpc: "2.0",
      error: { code: -32700, message: "Parse error" },
      id: null,
    });
  });

  it("returns JSON-RPC 429 when rate limited", async () => {
    mocks.authenticateExternalRequest.mockResolvedValue({ userId: "user-limited" });
    mocks.limit.mockReturnValueOnce({ allowed: false });
    const res = await POST(new Request("https://app.test/api/mcp", { method: "POST", body: "{}" }));
    expect(res.status).toBe(429);
    expect(await res.json()).toMatchObject({ jsonrpc: "2.0", error: { code: -32005 }, id: null });
    expect(mocks.limit).toHaveBeenCalledWith("mcp:user-limited", 60, 60_000);
  });

  it("rejects oversized JSON payloads through boundedJson", async () => {
    mocks.authenticateExternalRequest.mockResolvedValue({ userId: "user-large" });
    const res = await POST(new Request("https://app.test/api/mcp", { method: "POST", body: JSON.stringify({ data: "x".repeat(9000) }) }));
    expect(res.status).toBe(400);
    expect(await res.json()).toMatchObject({ error: { code: -32700 } });
  });

  it("handles GET metadata and 405 for SSE Accept, plus DELETE session close", async () => {
    mocks.authenticateExternalRequest.mockResolvedValue({ userId: "user_1" });

    const metaRes = await GET(new Request("https://app.test/api/mcp"));
    expect(metaRes.status).toBe(200);
    expectMcpSecurityHeaders(metaRes);
    const meta = await metaRes.json();
    expect(meta).toMatchObject({
      name: "mutano-contas-mcp",
      version: "1.0.0",
      protocolVersion: "2025-03-26",
      transport: "streamable-http",
    });

    const sseRes = await GET(
      new Request("https://app.test/api/mcp", {
        headers: { accept: "text/event-stream" },
      }),
    );
    expect(sseRes.status).toBe(405);
    expect(sseRes.headers.get("allow")).toBe("POST, DELETE");

    const delRes = await DELETE(new Request("https://app.test/api/mcp", { method: "DELETE" }));
    expect(delRes.status).toBe(200);
    expectMcpSecurityHeaders(delRes);
    expect(await delRes.json()).toEqual({ ok: true });
  });
});
