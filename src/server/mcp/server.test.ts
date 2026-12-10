import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/db", () => ({ db: {} }));

const mocks = vi.hoisted(() => ({
  syncUserOpenFinance: vi.fn(),
  getExternalSummaryData: vi.fn(),
  getExternalAccountsData: vi.fn(),
  getExternalCardsData: vi.fn(),
  getExternalEstimatesData: vi.fn(),
  getExternalRecentTransactionsData: vi.fn(),
}));

vi.mock("@/server/external-api/sync", () => ({
  syncUserOpenFinance: mocks.syncUserOpenFinance,
}));

vi.mock("@/server/external-api/data", () => ({
  getExternalSummaryData: mocks.getExternalSummaryData,
  getExternalAccountsData: mocks.getExternalAccountsData,
  getExternalCardsData: mocks.getExternalCardsData,
  getExternalEstimatesData: mocks.getExternalEstimatesData,
  getExternalRecentTransactionsData: mocks.getExternalRecentTransactionsData,
}));

import { handleMcpJsonRpcRequest } from "./server";

describe("MCP Server (handleMcpJsonRpcRequest)", () => {
  beforeEach(() => {
    vi.resetAllMocks();
  });

  it("handles initialize with protocolVersion 2025-03-26 and capabilities", async () => {
    const res = await handleMcpJsonRpcRequest(
      { jsonrpc: "2.0", id: 1, method: "initialize", params: {} },
      "user_1",
    );

    expect(res).toEqual({
      kind: "response",
      status: 200,
      body: {
        jsonrpc: "2.0",
        id: 1,
        result: {
          protocolVersion: "2025-03-26",
          capabilities: {
            tools: { listChanged: false },
            resources: { subscribe: false, listChanged: false },
            prompts: { listChanged: false },
          },
          serverInfo: {
            name: "mutano-contas-mcp",
            version: "1.0.0",
          },
        },
      },
    });
  });

  it("handles notifications/initialized without id as notification", async () => {
    const res = await handleMcpJsonRpcRequest(
      { jsonrpc: "2.0", method: "notifications/initialized" },
      "user_1",
    );
    expect(res).toEqual({ kind: "notification" });
  });

  it("handles ping", async () => {
    const res = await handleMcpJsonRpcRequest(
      { jsonrpc: "2.0", id: "p1", method: "ping" },
      "user_1",
    );
    expect(res).toEqual({
      kind: "response",
      status: 200,
      body: { jsonrpc: "2.0", id: "p1", result: {} },
    });
  });

  it("lists all 6 required tools with valid inputSchema", async () => {
    const res = await handleMcpJsonRpcRequest(
      { jsonrpc: "2.0", id: 2, method: "tools/list" },
      "user_1",
    );

    expect(res.kind).toBe("response");
    if (res.kind !== "response" || !("result" in res.body)) return;

    const tools = (res.body.result as { tools: Array<{ name: string; inputSchema: { type: string } }> }).tools;
    expect(tools.map((t) => t.name)).toEqual([
      "sync_open_finance",
      "get_financial_summary",
      "get_accounts",
      "get_credit_cards",
      "get_estimates",
      "get_recent_transactions",
    ]);
    for (const tool of tools) {
      expect(tool.inputSchema.type).toBe("object");
    }
  });

  it("executes sync_open_finance scoped to userId", async () => {
    const payload = { ok: true, synced: true, connections: [], skippedCount: 0, errorCount: 0, syncedAt: "2026-12-09T12:00:00Z" };
    mocks.syncUserOpenFinance.mockResolvedValueOnce(payload);

    const res = await handleMcpJsonRpcRequest(
      { jsonrpc: "2.0", id: 3, method: "tools/call", params: { name: "sync_open_finance", arguments: {} } },
      "user_abc",
    );

    expect(mocks.syncUserOpenFinance).toHaveBeenCalledWith("user_abc");
    expect(res).toEqual({
      kind: "response",
      status: 200,
      body: {
        jsonrpc: "2.0",
        id: 3,
        result: {
          content: [{ type: "text", text: JSON.stringify(payload) }],
          structuredContent: payload,
          isError: false,
        },
      },
    });
  });

  it("executes get_financial_summary with sync=true and safe fallback result", async () => {
    const summaryPayload = {
      currency: "BRL",
      sync: { attempted: true, synced: false, errorCount: 1, error: "Cooldown" },
      accounts: { availableCents: 120000 },
    };
    mocks.getExternalSummaryData.mockResolvedValueOnce(summaryPayload);

    const res = await handleMcpJsonRpcRequest(
      { jsonrpc: "2.0", id: 4, method: "tools/call", params: { name: "get_financial_summary", arguments: { sync: true } } },
      "user_xyz",
    );

    expect(mocks.getExternalSummaryData).toHaveBeenCalledWith("user_xyz", { sync: true });
    expect(res.kind).toBe("response");
    if (res.kind !== "response" || !("result" in res.body)) return;
    expect((res.body.result as { isError: boolean }).isError).toBe(false);
    expect((res.body.result as { structuredContent: unknown }).structuredContent).toEqual(summaryPayload);
  });

  it("executes get_accounts, get_credit_cards, get_estimates, and get_recent_transactions", async () => {
    mocks.getExternalAccountsData.mockResolvedValueOnce({ accounts: { availableCents: 50000 } });
    mocks.getExternalCardsData.mockResolvedValueOnce({ items: [], totalInvoiceCents: 0 });
    mocks.getExternalEstimatesData.mockResolvedValueOnce({ dailySafeToSpendCents: 10000 });
    mocks.getExternalRecentTransactionsData.mockResolvedValueOnce({ items: [], count: 0, limit: 10, filterType: "EXPENSE" });

    const rAccounts = await handleMcpJsonRpcRequest(
      { jsonrpc: "2.0", id: 5, method: "tools/call", params: { name: "get_accounts" } },
      "user_1",
    );
    const rCards = await handleMcpJsonRpcRequest(
      { jsonrpc: "2.0", id: 6, method: "tools/call", params: { name: "get_credit_cards" } },
      "user_1",
    );
    const rEstimates = await handleMcpJsonRpcRequest(
      { jsonrpc: "2.0", id: 7, method: "tools/call", params: { name: "get_estimates" } },
      "user_1",
    );
    const rTx = await handleMcpJsonRpcRequest(
      {
        jsonrpc: "2.0",
        id: 8,
        method: "tools/call",
        params: { name: "get_recent_transactions", arguments: { limit: 10, type: "EXPENSE" } },
      },
      "user_1",
    );

    expect(mocks.getExternalAccountsData).toHaveBeenCalledWith("user_1");
    expect(mocks.getExternalCardsData).toHaveBeenCalledWith("user_1");
    expect(mocks.getExternalEstimatesData).toHaveBeenCalledWith("user_1");
    expect(mocks.getExternalRecentTransactionsData).toHaveBeenCalledWith("user_1", {
      limit: 10,
      type: "EXPENSE",
    });

    for (const r of [rAccounts, rCards, rEstimates, rTx]) {
      expect(r.kind).toBe("response");
      if (r.kind === "response" && "result" in r.body) {
        expect((r.body.result as { isError: boolean }).isError).toBe(false);
      }
    }
  });

  it("rejects invalid Zod arguments with -32602", async () => {
    const res = await handleMcpJsonRpcRequest(
      {
        jsonrpc: "2.0",
        id: 9,
        method: "tools/call",
        params: { name: "get_recent_transactions", arguments: { limit: 999, type: "UNKNOWN" } },
      },
      "user_1",
    );

    expect(res.kind).toBe("response");
    if (res.kind !== "response" || !("error" in res.body)) return;
    expect(res.body.error.code).toBe(-32602);
    expect(mocks.getExternalRecentTransactionsData).not.toHaveBeenCalled();
  });

  it("returns safe isError=true when tool execution throws without leaking secrets", async () => {
    mocks.getExternalAccountsData.mockRejectedValueOnce(new Error("APP_ENCRYPTION_KEY=super_secret"));

    const res = await handleMcpJsonRpcRequest(
      { jsonrpc: "2.0", id: 10, method: "tools/call", params: { name: "get_accounts" } },
      "user_1",
    );

    expect(res.kind).toBe("response");
    if (res.kind !== "response" || !("result" in res.body)) return;
    const raw = JSON.stringify(res.body);
    expect(raw).not.toContain("super_secret");
    expect((res.body.result as { isError: boolean }).isError).toBe(true);
  });

  it("lists and reads resources, returning -32002 for unknown URI", async () => {
    const listRes = await handleMcpJsonRpcRequest(
      { jsonrpc: "2.0", id: 11, method: "resources/list" },
      "user_1",
    );
    expect(listRes.kind).toBe("response");
    if (listRes.kind === "response" && "result" in listRes.body) {
      const uris = (listRes.body.result as { resources: Array<{ uri: string }> }).resources.map((r) => r.uri);
      expect(uris).toEqual([
        "mutano://financial/summary",
        "mutano://financial/accounts",
        "mutano://financial/cards",
        "mutano://financial/estimates",
      ]);
    }

    mocks.getExternalSummaryData.mockResolvedValueOnce({ currency: "BRL" });
    const readRes = await handleMcpJsonRpcRequest(
      { jsonrpc: "2.0", id: 12, method: "resources/read", params: { uri: "mutano://financial/summary" } },
      "user_r",
    );
    expect(mocks.getExternalSummaryData).toHaveBeenCalledWith("user_r", { sync: false });
    expect(readRes).toEqual({
      kind: "response",
      status: 200,
      body: {
        jsonrpc: "2.0",
        id: 12,
        result: {
          contents: [
            {
              uri: "mutano://financial/summary",
              mimeType: "application/json",
              text: JSON.stringify({ currency: "BRL" }),
            },
          ],
        },
      },
    });

    const notFoundRes = await handleMcpJsonRpcRequest(
      { jsonrpc: "2.0", id: 13, method: "resources/read", params: { uri: "mutano://financial/missing" } },
      "user_r",
    );
    expect(notFoundRes.kind).toBe("response");
    if (notFoundRes.kind === "response" && "error" in notFoundRes.body) {
      expect(notFoundRes.body.error.code).toBe(-32002);
    }
  });

  it("lists and gets daily_financial_briefing prompt", async () => {
    const listRes = await handleMcpJsonRpcRequest(
      { jsonrpc: "2.0", id: 14, method: "prompts/list" },
      "user_1",
    );
    expect(listRes.kind).toBe("response");
    if (listRes.kind === "response" && "result" in listRes.body) {
      const names = (listRes.body.result as { prompts: Array<{ name: string }> }).prompts.map((p) => p.name);
      expect(names).toEqual(["daily_financial_briefing"]);
    }

    const getRes = await handleMcpJsonRpcRequest(
      { jsonrpc: "2.0", id: 15, method: "prompts/get", params: { name: "daily_financial_briefing" } },
      "user_1",
    );
    expect(getRes.kind).toBe("response");
    if (getRes.kind === "response" && "result" in getRes.body) {
      const messages = (getRes.body.result as { messages: Array<{ role: string; content: { text: string } }> }).messages;
      expect(messages[0]?.role).toBe("user");
      expect(messages[0]?.content.text).toContain("Pluggy");
    }

    const unknownPrompt = await handleMcpJsonRpcRequest(
      { jsonrpc: "2.0", id: 16, method: "prompts/get", params: { name: "unknown_prompt" } },
      "user_1",
    );
    expect(unknownPrompt.kind).toBe("response");
    if (unknownPrompt.kind === "response" && "error" in unknownPrompt.body) {
      expect(unknownPrompt.body.error.code).toBe(-32602);
    }
  });
});
