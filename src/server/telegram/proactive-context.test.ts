import { describe, expect, it, vi } from "vitest";
import { PgDialect } from "drizzle-orm/pg-core";
import type { SQL } from "drizzle-orm";

vi.mock("@/db", () => ({ db: { select: vi.fn() } }));

import { loadProactiveContext } from "./proactive-context";

describe("loadProactiveContext", () => {
  it("coleta apenas campos seguros escopados por userId e sanitiza lastErrorCode/label", async () => {
    const selectedFields: Record<string, unknown>[] = [];
    const capturedWheres: SQL[] = [];
    const capturedOrderBy: unknown[][] = [];
    const callOrder: string[] = [];
    let callIdx = 0;

    const fakeConn = {
      select: vi.fn().mockImplementation((fields: Record<string, unknown>) => {
        selectedFields.push(fields);
        const idx = ++callIdx;
        const chain = {
          from: () => chain,
          innerJoin: () => chain,
          where: (predicate: SQL) => {
            capturedWheres.push(predicate);
            if (idx === 1) return Promise.resolve([]);
            if (idx === 2) return chain;
            return chain;
          },
          orderBy: (...clauses: unknown[]) => {
            callOrder.push("orderBy");
            capturedOrderBy.push(clauses);
            return chain;
          },
          limit: async () => {
            callOrder.push("limit");
            return [
              {
                id: "conn-1",
                label: "Nubank\nhttps://evil.test/x",
                status: "LOGIN_ERROR",
                lastErrorCode: "item:PLUGGY_ITEM_LOGIN_ERROR Bearer secret_token_1234567890abcdef",
                lastAttemptAt: new Date("2026-11-12T11:00:00.000Z"),
                lastSyncedAt: new Date("2026-11-10T08:00:00.000Z"),
              },
              {
                id: "conn-2",
                label: null,
                status: "OUTDATED",
                lastErrorCode: null,
                lastAttemptAt: null,
                lastSyncedAt: null,
              },
            ];
          },
        };
        return chain;
      }),
    } as unknown as Parameters<typeof loadProactiveContext>[2];

    const result = await loadProactiveContext("user-owner", "2026-11-12", fakeConn);

    expect(result.syncProblem).toBe(true);
    expect(result.syncProblemConnections).toEqual([
      {
        connectionId: "conn-1",
        label: "Nubank [link removido]",
        status: "LOGIN_ERROR",
        lastErrorCode: "item:PLUGGY_ITEM_LOGIN_ERROR [segredo removido]",
        lastAttemptAt: "2026-11-12T11:00:00.000Z",
        lastSyncedAt: "2026-11-10T08:00:00.000Z",
      },
      {
        connectionId: "conn-2",
        label: null,
        status: "OUTDATED",
        lastErrorCode: null,
        lastAttemptAt: null,
        lastSyncedAt: null,
      },
    ]);

    // Garante que campos sensíveis nunca são selecionados na query de conexões
    const connectionSelect = selectedFields[1];
    expect(Object.keys(connectionSelect).sort()).toEqual([
      "id",
      "label",
      "lastAttemptAt",
      "lastErrorCode",
      "lastSyncedAt",
      "status",
    ]);
    expect("itemIdEnvelope" in connectionSelect).toBe(false);
    expect("itemIdHash" in connectionSelect).toBe(false);

    // Garante escopo por userId na query de conexões e na subquery de contas
    const dialect = new PgDialect();
    expect(dialect.sqlToQuery(capturedWheres[1]).params).toContain("user-owner");
    expect(dialect.sqlToQuery(capturedWheres[2]).params).toContain("user-owner");

    // Garante ordenação determinística antes de .limit(...)
    expect(callOrder).toEqual(["orderBy", "limit"]);
    expect(capturedOrderBy).toHaveLength(1);
    expect(capturedOrderBy[0]).toHaveLength(2);
    expect(dialect.sqlToQuery(capturedOrderBy[0][0] as SQL).sql).toMatch(/last_attempt_at.*desc/i);
    expect(dialect.sqlToQuery(capturedOrderBy[0][1] as SQL).sql).toMatch(/id.*asc/i);
  });

  it("retorna syncProblem false e lista vazia quando não há conexões com falha", async () => {
    let callIdx = 0;
    const fakeConn = {
      select: vi.fn().mockImplementation(() => {
        const idx = ++callIdx;
        const chain = {
          from: () => chain,
          innerJoin: () => chain,
          where: () => (idx === 1 ? Promise.resolve([]) : chain),
          orderBy: () => chain,
          limit: async () => [],
        };
        return chain;
      }),
    } as unknown as Parameters<typeof loadProactiveContext>[2];

    const result = await loadProactiveContext("user-owner", "2026-11-12", fakeConn);
    expect(result.syncProblem).toBe(false);
    expect(result.syncProblemConnections).toEqual([]);
  });
});
