import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { PgDialect } from "drizzle-orm/pg-core";
import type { SQL } from "drizzle-orm";
import { z } from "zod";
const mocks = vi.hoisted(() => ({ restriction: vi.fn(), select: vi.fn(), update: vi.fn(), transaction: vi.fn(), auth: vi.fn(), item: vi.fn(), itemStatus: vi.fn(), remote: vi.fn(), remoteTx: vi.fn(), dispatch: vi.fn() }));
vi.mock("@/db", () => ({ db: { select: mocks.select, update: mocks.update, transaction: mocks.transaction } }));
vi.mock("@/server/usage-profile", () => ({ getProfileRestriction: mocks.restriction }));
vi.mock("./crypto", () => ({ decryptSecret: () => "test-value" }));
vi.mock("./client", async importOriginal => ({ ...await importOriginal<typeof import("./client")>(), authenticatePluggy: mocks.auth, getPluggyItem: mocks.item, getPluggyItemStatus: mocks.itemStatus, getPluggyAccounts: mocks.remote, getPluggyTransactions: mocks.remoteTx }));
vi.mock("@/server/notifications/dispatcher", () => ({ notificationDispatcher: { dispatch: mocks.dispatch } }));
import { accounts, openFinanceConnections, openFinanceCredentials, transactions } from "@/db/schema";
import { SYNC_STALE_LOCK_MS, SYNC_COOLDOWN_MS, syncOpenFinanceForUser } from "./sync";
import { PluggyHttpError } from "./client";

const id = "c0000000000000000000000001";
let connection: { id: string; userId: string; lastAttemptAt: Date | null; lastSyncedAt: Date | null; importFromDate: Date; itemIdEnvelope: string };
let claimed: boolean;
let existingTransaction: boolean;
let predicates: SQL[];
beforeEach(() => {
  vi.resetAllMocks(); vi.useFakeTimers(); vi.setSystemTime(new Date("2026-11-12T11:00Z"));
  vi.spyOn(console, "error").mockImplementation(() => {});
  vi.spyOn(console, "info").mockImplementation(() => {});
  connection = { id, userId: "owner", lastAttemptAt: null, lastSyncedAt: null, importFromDate: new Date("2026-11-01"), itemIdEnvelope: "test" };
  claimed = false; existingTransaction = false; predicates = [];
  mocks.restriction.mockResolvedValue(null); mocks.auth.mockResolvedValue("test-key");
  mocks.item.mockResolvedValue({ status: "UPDATED", executionStatus: "SUCCESS" });
  mocks.itemStatus.mockResolvedValue({ status: "UPDATED", executionStatus: "SUCCESS" }); mocks.remote.mockResolvedValue([]);
  mocks.transaction.mockImplementation(async callback => callback({}));
  mocks.select.mockImplementation(() => {
    let table: unknown, predicate: SQL;
    const rows = () => {
      if (table === openFinanceConnections) {
        const params = new PgDialect().sqlToQuery(predicate).params;
        return params.includes("owner") ? [{ ...connection }] : [];
      }
      if (table === accounts) return [{ id: "local", name: "Test", type: "CHECKING", externalAccountId: "remote" }];
      if (table === openFinanceCredentials) return [{ clientIdEnvelope: "test", clientSecretEnvelope: "test" }];
      if (table === transactions && existingTransaction) return [{ externalId: "new" }];
      return [];
    };
    const query = { from: (value: unknown) => { table = value; return query; }, where: (value: SQL) => { predicate = value; return query; }, for: () => query, limit: async () => rows(), then: (resolve: (value: unknown[]) => unknown) => Promise.resolve(rows()).then(resolve) };
    return query;
  });
  mocks.update.mockImplementation(() => {
    let values: { lastAttemptAt?: Date };
    const query = {
      set: (value: typeof values) => { values = value; return query; },
      where: (predicate: SQL) => { predicates.push(predicate); return query; },
      returning: async () => {
        if (claimed) return [];
        claimed = true; connection.lastAttemptAt = values.lastAttemptAt!;
        return [{ id }];
      },
      then: (resolve: (value: unknown[]) => unknown) => Promise.resolve([]).then(resolve),
    };
    return query;
  });
});
afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks(); });

describe("núcleo de sync comum ao botão, painel e Telegram", () => {
  it("cooldown manual existente bloqueia chamadas durante 60s, inclusive após falha", async () => {
    connection.lastAttemptAt = new Date(Date.now() - SYNC_COOLDOWN_MS + 1);
    expect(await syncOpenFinanceForUser("owner", id)).toMatchObject({ skipped: true });
    expect(mocks.auth).not.toHaveBeenCalled();
    connection.lastAttemptAt = new Date(Date.now() - SYNC_COOLDOWN_MS);
    await syncOpenFinanceForUser("owner", id);
    expect(mocks.auth).toHaveBeenCalledTimes(1);
    expect(await syncOpenFinanceForUser("owner", id)).toMatchObject({ skipped: true });
    expect(mocks.auth).toHaveBeenCalledTimes(1);
    const query = new PgDialect().sqlToQuery(predicates[0]);
    expect(query.sql).toContain("<=");
    expect(query.params).toContain("owner");
    expect(query.params).toContain("SYNCING");
  });
  it("duas consultas concorrentes têm apenas um vencedor do claim e uma chamada Pluggy", async () => {
    const results = await Promise.all([syncOpenFinanceForUser("owner", id), syncOpenFinanceForUser("owner", id)]);
    expect(results.filter(result => "skipped" in result && result.skipped)).toHaveLength(1);
    expect(mocks.auth).toHaveBeenCalledTimes(1);
  });
  it("painel mantém 5min e compartilha lastAttemptAt com o modo manual de 60s", async () => {
    connection.lastAttemptAt = new Date(Date.now() - 61_000);
    expect(await syncOpenFinanceForUser("owner", id, "auto")).toMatchObject({ skipped: true });
    expect(mocks.auth).not.toHaveBeenCalled();
    await syncOpenFinanceForUser("owner", id, "manual");
    expect(mocks.auth).toHaveBeenCalledTimes(1);
  });
  it("não sincroniza sem integração nem acessa conexão de outro usuário", async () => {
    mocks.restriction.mockResolvedValueOnce("Perfil manual");
    expect(await syncOpenFinanceForUser("owner", id)).toMatchObject({ error: "Perfil manual" });
    expect(await syncOpenFinanceForUser("other-owner", id)).toMatchObject({ error: "Conexão não encontrada." });
    expect(mocks.update).not.toHaveBeenCalled();
    expect(mocks.auth).not.toHaveBeenCalled();
  });
  it("lê o status do item e sincroniza o cache", async () => {
    mocks.remote.mockResolvedValue([{ id: "remote", type: "BANK", currencyCode: "BRL", balance: 10 }]);
    mocks.remoteTx.mockResolvedValue({ transactions: [], invalid: 0 });
    mocks.transaction.mockImplementation(async callback => callback({ select: mocks.select, update: () => ({ set: () => ({ where: async () => {} }) }), insert: vi.fn() }));
    const result = await syncOpenFinanceForUser("owner", id);
    expect(mocks.itemStatus).toHaveBeenCalled();
    expect(result).toMatchObject({ ok: true, status: "UPDATED" });
  });
  it("abortar por timeout não marca ERROR", async () => {
    const controller = new AbortController();
    mocks.auth.mockImplementation(async (_client, _secret, signal: AbortSignal) => { controller.abort(); signal.throwIfAborted(); });
    const result = await syncOpenFinanceForUser("owner", id, "manual", { signal: controller.signal });
    expect(result).toMatchObject({ error: expect.any(String) });
  });
});

 describe("notificacoes do nucleo e lock", () => {
  function prepare(inserted: boolean) {
    mocks.remote.mockResolvedValue([{ id: "remote", type: "BANK", currencyCode: "BRL", balance: 10 }]);
    mocks.remoteTx.mockResolvedValue({ transactions: inserted ? [{ id: "new", accountId: "remote", date: "2026-11-10", amount: 10, type: "DEBIT", description: "Teste", currencyCode: "BRL" }] : [], invalid: 0 });
    mocks.transaction.mockImplementation(async callback => callback({ select: mocks.select, update: () => ({ set: () => ({ where: async () => {} }) }), insert: () => ({ values: () => ({ onConflictDoUpdate: async () => {} }) }) }));
  }
  it.each(["manual", "auto"] as const)("notifica insercoes no modo %s sem quebrar sync por falha de dispatch", async mode => {
    prepare(true); mocks.dispatch.mockRejectedValue(new Error("offline"));
    expect(await syncOpenFinanceForUser("owner", id, mode)).toMatchObject({ ok: true, status: "UPDATED", imported: 1 });
    expect(mocks.dispatch).toHaveBeenCalledWith(expect.objectContaining({ body: expect.stringContaining("1 nova"), dedupeKey: `pluggy_sync_${id}_2026-11-12` }));
  });
  it.each(["auto", "manual", "webhook"] as const)("nao notifica sem insercoes em %s", async mode => {
    prepare(false);
    expect(await syncOpenFinanceForUser("owner", id, mode)).toMatchObject({ ok: true });
    expect(mocks.dispatch).not.toHaveBeenCalled();
  });
  it.each(["auto", "manual"] as const)("atualizacoes existentes nao notificam em %s", async mode => {
    prepare(true); existingTransaction = true;
    const result = await syncOpenFinanceForUser("owner", id, mode);
    expect(result).toMatchObject({ ok: true, imported: 1, accounts: [{ inserted: 0, updated: 1 }] });
    expect(mocks.dispatch).not.toHaveBeenCalled();
  });
  it("webhook com insercoes deixa notificacao ao chamador", async () => {
    prepare(true); await syncOpenFinanceForUser("owner", id, "webhook");
    expect(mocks.dispatch).not.toHaveBeenCalled();
  });
  it("dedupe diario permanece estavel entre syncs e muda no dia seguinte", async () => {
    prepare(true);
    await syncOpenFinanceForUser("owner", id, "manual");
    vi.advanceTimersByTime(6 * 60_000); claimed = false;
    await syncOpenFinanceForUser("owner", id, "auto");
    vi.advanceTimersByTime(24 * 60 * 60_000); claimed = false;
    await syncOpenFinanceForUser("owner", id, "manual");
    expect(mocks.dispatch.mock.calls.map(([event]) => event.dedupeKey)).toEqual([
      `pluggy_sync_${id}_2026-11-12`, `pluggy_sync_${id}_2026-11-12`, `pluggy_sync_${id}_2026-11-13`,
    ]);
  });
  it("claim considera lock stale apos vinte minutos", async () => {
    await syncOpenFinanceForUser("owner", id, "webhook");
    const query = new PgDialect().sqlToQuery(predicates[0]);
    expect(SYNC_STALE_LOCK_MS).toBe(1_200_000);
    expect(query.params).toContain(new Date(Date.now() - SYNC_STALE_LOCK_MS).toISOString());
  });
  it("diagnostica falha ao adquirir a trava sem iniciar chamadas externas", async () => {
    const failure = new Error("db private failure");
    mocks.update.mockImplementationOnce(() => ({ set: () => ({ where: () => ({ returning: async () => { throw failure; } }) }) }));
    expect(await syncOpenFinanceForUser("owner", id)).toMatchObject({ status: "ERROR", error: expect.any(String) });
    expect(vi.mocked(console.error).mock.calls).toContainEqual(["Open Finance sync failed", expect.objectContaining({ stage: "lock", code: "UNEXPECTED" })]);
    expect(mocks.auth).not.toHaveBeenCalled();
    expect(JSON.stringify(vi.mocked(console.error).mock.calls)).not.toContain("db private failure");
  });
});

describe("falha de sync registra etapa e código sanitizado", () => {
  const secret = "segredo-que-nao-pode-vazar";
  function failureLog() {
    return vi.mocked(console.error).mock.calls.find(([label]) => label === "Open Finance sync failed")?.[1];
  }
  function savedCodes() {
    return mocks.update.mock.results.length ? savedValues.map(value => value.lastErrorCode).filter(Boolean) : [];
  }
  let savedValues: Array<{ lastErrorCode?: string | null }>;
  beforeEach(() => {
    savedValues = [];
    const base = mocks.update.getMockImplementation()!;
    mocks.update.mockImplementation(() => {
      const query = base();
      const set = query.set;
      query.set = (value: { lastErrorCode?: string | null }) => { savedValues.push(value); return set(value); };
      return query;
    });
  });
  const cases: Array<[string, () => void, Record<string, unknown>]> = [
    ["item ainda atualizando", () => mocks.itemStatus.mockResolvedValue({ status: "UPDATING", executionStatus: "CREATED" }), { stage: "item", code: "PLUGGY_ITEM_UPDATING_CREATED" }],
    ["sucesso parcial", () => mocks.itemStatus.mockResolvedValue({ status: "UPDATED", executionStatus: "PARTIAL_SUCCESS" }), { stage: "item", code: "PLUGGY_ITEM_UPDATED_PARTIAL_SUCCESS" }],
    ["status livre do provedor", () => mocks.itemStatus.mockResolvedValue({ status: "UPDATED", executionStatus: secret }), { stage: "item", code: "PLUGGY_ITEM_UPDATED_UNKNOWN" }],
    ["status desconhecido", () => mocks.itemStatus.mockResolvedValue({ status: "UPDATED", executionStatus: "FUTURE_STATUS" }), { stage: "item", code: "PLUGGY_ITEM_UPDATED_UNKNOWN" }],
    ["HTTP 401 com corpo do provedor", () => mocks.remote.mockRejectedValue(new PluggyHttpError(401, "AUTH_FAILED", secret, "/accounts")), { stage: "accounts", code: "PLUGGY_HTTP_401" }],
    ["timeout na autenticação", () => mocks.auth.mockRejectedValue(new DOMException(secret, "TimeoutError")), { stage: "auth", code: "TIMEOUT" }],
    ["rede nas contas", () => mocks.remote.mockRejectedValue(new TypeError("fetch failed")), { stage: "accounts", code: "NETWORK" }],
    ["resposta fora do contrato", () => mocks.remote.mockImplementation(async () => z.array(z.object({ name: z.string() })).parse([{ name: 1 }])), { stage: "accounts", code: "INVALID_RESPONSE", field: "0.name" }],
    ["erro do banco com consulta e parâmetros", () => { mocks.remote.mockResolvedValue([]); mocks.transaction.mockRejectedValue(Object.assign(new Error(`Failed query: ${secret}`), { cause: { code: "23505" } })); }, { stage: "persist", code: "DB_23505" }],
    ["erro desconhecido", () => mocks.remote.mockRejectedValue(new Error(secret)), { stage: "accounts", code: "UNEXPECTED" }],
  ];
  it.each(cases)("%s", async (_name, arrange, expected) => {
    arrange();
    await syncOpenFinanceForUser("owner", id, "auto");
    expect(failureLog()).toMatchObject(expected);
    expect(savedCodes()).toContain(`${expected.stage}:${expected.code}`);
    expect(JSON.stringify([vi.mocked(console.error).mock.calls, savedValues])).not.toContain(secret);
  });
});
