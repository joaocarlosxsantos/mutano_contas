import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { PgDialect } from "drizzle-orm/pg-core";
import type { SQL } from "drizzle-orm";
const mocks = vi.hoisted(() => ({ restriction: vi.fn(), select: vi.fn(), update: vi.fn(), transaction: vi.fn(), auth: vi.fn(), item: vi.fn(), itemStatus: vi.fn(), remote: vi.fn(), remoteTx: vi.fn(), bills: vi.fn(), dispatch: vi.fn() }));
vi.mock("@/db", () => ({ db: { select: mocks.select, update: mocks.update, transaction: mocks.transaction } }));
vi.mock("@/server/usage-profile", () => ({ getProfileRestriction: mocks.restriction }));
vi.mock("./crypto", () => ({ decryptSecret: () => "test-value" }));
vi.mock("./client", async importOriginal => ({ ...await importOriginal<typeof import("./client")>(), authenticatePluggy: mocks.auth, getPluggyItem: mocks.item, getPluggyItemStatus: mocks.itemStatus, getPluggyAccounts: mocks.remote, getPluggyTransactions: mocks.remoteTx, getPluggyBills: mocks.bills }));
vi.mock("@/server/notifications/dispatcher", () => ({ notificationDispatcher: { dispatch: mocks.dispatch } }));
import { accounts, openFinanceConnections, openFinanceCredentials, openFinanceInvoices, transactions } from "@/db/schema";
import { SYNC_STALE_LOCK_MS, SYNC_COOLDOWN_MS, syncOpenFinanceForUser } from "./sync";

const id = "c0000000000000000000000001";
let connection: { id: string; userId: string; lastAttemptAt: Date | null; lastSyncedAt: Date | null; importFromDate: Date; itemIdEnvelope: string };
let claimed: boolean;
let existingTransaction: boolean;
let predicates: SQL[];
let invoiceRows: Array<{ dueDate: Date; totalAmountCents: number }>;
let invoicePredicates: SQL[];
let localType: string;
beforeEach(() => {
  vi.resetAllMocks(); vi.useFakeTimers(); vi.setSystemTime(new Date("2026-11-12T11:00Z"));
  vi.spyOn(console, "error").mockImplementation(() => {});
  vi.spyOn(console, "info").mockImplementation(() => {});
  connection = { id, userId: "owner", lastAttemptAt: null, lastSyncedAt: null, importFromDate: new Date("2026-11-01"), itemIdEnvelope: "test" };
  claimed = false; existingTransaction = false; predicates = [];
  invoiceRows = []; invoicePredicates = []; localType = "CHECKING";
  mocks.restriction.mockResolvedValue(null); mocks.auth.mockResolvedValue("test-key");
  mocks.item.mockResolvedValue({ status: "UPDATED", executionStatus: "SUCCESS" });
  mocks.itemStatus.mockResolvedValue({ status: "UPDATED", executionStatus: "SUCCESS" }); mocks.remote.mockResolvedValue([]); mocks.bills.mockResolvedValue([]);
  mocks.transaction.mockImplementation(async callback => callback({}));
  mocks.select.mockImplementation(() => {
    let table: unknown, predicate: SQL;
    const rows = () => {
      if (table === openFinanceConnections) {
        const params = new PgDialect().sqlToQuery(predicate).params;
        return params.includes("owner") ? [{ ...connection }] : [];
      }
      if (table === accounts) return [{ id: "local", name: "Test", type: localType, externalAccountId: "remote" }];
      if (table === openFinanceCredentials) return [{ clientIdEnvelope: "test", clientSecretEnvelope: "test" }];
      if (table === transactions && existingTransaction) return [{ externalId: "new" }];
      if (table === openFinanceInvoices) { invoicePredicates.push(predicate); return invoiceRows; }
      return [];
    };
    const query = { from: (value: unknown) => { table = value; return query; }, innerJoin: () => query, where: (value: SQL) => { predicate = value; return query; }, for: () => query, limit: async () => rows(), then: (resolve: (value: unknown[]) => unknown) => Promise.resolve(rows()).then(resolve) };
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
  it("auto-sync pula item UPDATING sem marcar erro", async () => {
    mocks.itemStatus.mockResolvedValue({ status: "UPDATING", executionStatus: "PROCESSING" });
    const result = await syncOpenFinanceForUser("owner", id, "auto");
    expect(result).toMatchObject({ skipped: true, status: "UPDATING", imported: 0, accounts: [{ accountName: "Test" }] });
    expect(mocks.update.mock.calls).toHaveLength(2);
    expect(mocks.auth).toHaveBeenCalledOnce();
    expect(mocks.remote).not.toHaveBeenCalled();
    expect(vi.mocked(console.error)).not.toHaveBeenCalled();
  });

  it("concilia lançamento ingest:% dentro de ±3 dias atualizando-o sem inserir duplicata", async () => {
    mocks.remote.mockResolvedValue([{ id: "remote", type: "BANK", currencyCode: "BRL", balance: 10 }]);
    mocks.remoteTx.mockResolvedValue({
      transactions: [
        {
          id: "pluggy_tx_1",
          accountId: "remote",
          date: "2026-11-11",
          amount: 45.9,
          type: "DEBIT",
          description: "UBER *TRIP",
          status: "POSTED",
          currencyCode: "BRL",
        },
      ],
      invalid: 0,
    });

    const txUpdates: Array<{ table: unknown; values: Record<string, unknown> }> = [];
    const txInserts = vi.fn();
    let selectCall = 0;

    mocks.transaction.mockImplementation(async (callback) =>
      callback({
        select: () => {
          let table: unknown;
          const query = {
            from: (t: unknown) => {
              table = t;
              return query;
            },
            where: () => query,
            for: () => query,
            limit: async () => (table === accounts ? [{ id: "local" }] : []),
            then: (resolve: (rows: unknown[]) => unknown) => {
              if (table === transactions) {
                selectCall++;
                // Primeira consulta em transactions é existingRows (PLUGGY), segunda é ingestRows (ingest:%)
                const rows =
                  selectCall % 2 === 1
                    ? []
                    : [
                        {
                          id: "tx_ingest_local",
                          kind: "EXPENSE",
                          amountCents: 4590,
                          date: new Date("2026-11-10T12:00:00.000Z"),
                          description: "Uber",
                          categoryId: "cat_transporte",
                          nature: "VARIABLE",
                          isTransfer: false,
                          externalId: "ingest:abc123",
                        },
                      ];
                return Promise.resolve(rows).then(resolve);
              }
              return Promise.resolve([]).then(resolve);
            },
          };
          return query;
        },
        update: (table: unknown) => ({
          set: (values: Record<string, unknown>) => ({
            where: async () => {
              txUpdates.push({ table, values });
            },
          }),
        }),
        insert: txInserts,
      }),
    );

    const result = await syncOpenFinanceForUser("owner", id, "manual");
    expect(result).toMatchObject({
      ok: true,
      imported: 1,
      accounts: [{ inserted: 0, updated: 1 }],
    });
    expect(txInserts).not.toHaveBeenCalled();
    const txUpdate = txUpdates.find((u) => u.table === transactions);
    expect(txUpdate?.values).toMatchObject({
      externalId: "pluggy_tx_1",
      origin: "PLUGGY",
      externalStatus: "POSTED",
      categoryId: "cat_transporte",
    });
  });

  it("onConflictDoUpdate preserva categoryId e isTransfer existentes mesmo quando excluded.is_transfer for true", async () => {
    mocks.remote.mockResolvedValue([{ id: "remote", type: "BANK", currencyCode: "BRL", balance: 10 }]);
    mocks.remoteTx.mockResolvedValue({
      transactions: [{ id: "pluggy_tx_2", accountId: "remote", date: "2026-11-10", amount: 50, type: "DEBIT", description: "PIX", currencyCode: "BRL" }],
      invalid: 0,
    });

    const onConflictArgs: Array<{ set: Record<string, SQL> }> = [];
    mocks.transaction.mockImplementation(async (callback) =>
      callback({
        select: mocks.select,
        update: () => ({ set: () => ({ where: async () => {} }) }),
        insert: () => ({
          values: () => ({
            onConflictDoUpdate: async (arg: { set: Record<string, SQL> }) => {
              onConflictArgs.push(arg);
            },
          }),
        }),
      }),
    );

    await syncOpenFinanceForUser("owner", id, "manual");

    expect(onConflictArgs).toHaveLength(1);
    const dialect = new PgDialect();
    const categorySql = dialect.sqlToQuery(onConflictArgs[0]!.set.categoryId!).sql;
    const isTransferSql = dialect.sqlToQuery(onConflictArgs[0]!.set.isTransfer!).sql;
    const natureSql = dialect.sqlToQuery(onConflictArgs[0]!.set.nature!).sql;

    expect(categorySql).toBe(
      'CASE WHEN "transactions"."category_id" IS NOT NULL THEN "transactions"."category_id" WHEN excluded.is_transfer THEN NULL ELSE excluded.category_id END',
    );
    expect(isTransferSql).toBe(
      'CASE WHEN "transactions"."category_id" IS NOT NULL THEN "transactions"."is_transfer" WHEN excluded.is_transfer THEN true ELSE excluded.is_transfer END',
    );
    expect(natureSql).toBe(
      'CASE WHEN "transactions"."category_id" IS NULL THEN excluded.nature ELSE "transactions"."nature" END',
    );
  });

  it("onlyIfNewer: true pula sync quando item.lastUpdatedAt <= lastSyncedAt sem alterar lastSyncedAt", async () => {
    const syncedAt = new Date("2026-11-12T10:00:00.000Z");
    connection.lastSyncedAt = syncedAt;
    mocks.itemStatus.mockResolvedValue({
      status: "UPDATED",
      executionStatus: "SUCCESS",
      lastUpdatedAt: "2026-11-12T10:00:00.000Z",
    });
    const result = await syncOpenFinanceForUser("owner", id, "webhook", { onlyIfNewer: true });
    expect(result).toMatchObject({ skipped: true, status: "UPDATED", reason: "up_to_date", imported: 0 });
    expect(mocks.remote).not.toHaveBeenCalled();
    expect(connection.lastSyncedAt).toEqual(syncedAt);
    expect(mocks.update.mock.calls).toHaveLength(2);
  });

  it("onlyIfNewer: true sincroniza normalmente quando item.lastUpdatedAt > lastSyncedAt", async () => {
    connection.lastSyncedAt = new Date("2026-11-12T10:00:00.000Z");
    mocks.itemStatus.mockResolvedValue({
      status: "UPDATED",
      executionStatus: "SUCCESS",
      lastUpdatedAt: "2026-11-12T10:05:00.000Z",
    });
    mocks.remote.mockResolvedValue([{ id: "remote", type: "BANK", currencyCode: "BRL", balance: 10 }]);
    mocks.remoteTx.mockResolvedValue({ transactions: [], invalid: 0 });
    mocks.transaction.mockImplementation(async callback => callback({ select: mocks.select, update: () => ({ set: () => ({ where: async () => {} }) }), insert: vi.fn() }));
    const result = await syncOpenFinanceForUser("owner", id, "webhook", { onlyIfNewer: true });
    expect(result).toMatchObject({ ok: true, status: "UPDATED" });
    expect(mocks.remote).toHaveBeenCalledTimes(1);
  });

  it("concilia compra parcelada ingest:% (60000) com parcela Pluggy 1/6 (10000) atualizando amountCents para 10000", async () => {
    mocks.select.mockImplementation(() => {
      let table: unknown, predicate: SQL;
      const rows = () => {
        if (table === openFinanceConnections) {
          const params = new PgDialect().sqlToQuery(predicate).params;
          return params.includes("owner") ? [{ ...connection }] : [];
        }
        if (table === accounts) {
          return [{ id: "local", name: "Cartão", type: "CREDIT_CARD", closingDay: 10, dueDay: 17, externalAccountId: "remote" }];
        }
        if (table === openFinanceCredentials) {
          return [{ clientIdEnvelope: "test", clientSecretEnvelope: "test" }];
        }
        return [];
      };
      const query = {
        from: (value: unknown) => {
          table = value;
          return query;
        },
        where: (value: SQL) => {
          predicate = value;
          return query;
        },
        for: () => query,
        limit: async () => rows(),
        then: (resolve: (value: unknown[]) => unknown) => Promise.resolve(rows()).then(resolve),
      };
      return query;
    });

    mocks.remote.mockResolvedValue([{ id: "remote", type: "CREDIT", currencyCode: "BRL", balance: 100 }]);
    mocks.remoteTx.mockResolvedValue({
      transactions: [
        {
          id: "pluggy_inst_1",
          accountId: "remote",
          date: "2026-11-10",
          amount: 100,
          type: "DEBIT",
          description: "AMAZON.COM.BR",
          status: "POSTED",
          currencyCode: "BRL",
          creditCardMetadata: {
            installmentNumber: 1,
            totalInstallments: 6,
            purchaseDate: "2026-11-10",
          },
        },
      ],
      invalid: 0,
    });

    const txUpdates: Array<{ table: unknown; values: Record<string, unknown> }> = [];
    const txInserts = vi.fn();
    let selectCall = 0;

    mocks.transaction.mockImplementation(async (callback) =>
      callback({
        select: () => {
          let table: unknown;
          const query = {
            from: (t: unknown) => {
              table = t;
              return query;
            },
            where: () => query,
            for: () => query,
            limit: async () => (table === accounts ? [{ id: "local" }] : []),
            then: (resolve: (rows: unknown[]) => unknown) => {
              if (table === transactions) {
                selectCall++;
                const rows =
                  selectCall % 2 === 1
                    ? []
                    : [
                        {
                          id: "tx_ingest_parcelado",
                          kind: "EXPENSE",
                          amountCents: 60000,
                          date: new Date("2026-11-10T12:00:00.000Z"),
                          description: "Amazon",
                          categoryId: "cat_compras",
                          nature: "VARIABLE",
                          isTransfer: false,
                          externalId: "ingest:parcela123",
                        },
                      ];
                return Promise.resolve(rows).then(resolve);
              }
              return Promise.resolve([]).then(resolve);
            },
          };
          return query;
        },
        update: (table: unknown) => ({
          set: (values: Record<string, unknown>) => ({
            where: async () => {
              txUpdates.push({ table, values });
            },
          }),
        }),
        insert: txInserts,
      }),
    );

    const result = await syncOpenFinanceForUser("owner", id, "manual");
    expect(result).toMatchObject({
      ok: true,
      imported: 1,
      accounts: [{ inserted: 0, updated: 1 }],
    });
    expect(txInserts).not.toHaveBeenCalled();
    const txUpdate = txUpdates.find((u) => u.table === transactions);
    expect(txUpdate?.values).toMatchObject({
      externalId: "pluggy_inst_1",
      origin: "PLUGGY",
      amountCents: 10000,
      installmentNumber: 1,
      installmentTotal: 6,
      categoryId: "cat_compras",
    });
  });
});

describe("PMO-06: pagamento de fatura detectado no sync", () => {
  function prepareDebit(description: string, amount: number, type: "DEBIT" | "CREDIT" = "DEBIT") {
    const inserted: Array<Record<string, unknown>> = [];
    const conflicts: Array<{ set: Record<string, unknown> }> = [];
    mocks.remote.mockResolvedValue([{ id: "remote", type: "BANK", currencyCode: "BRL", balance: 10 }]);
    mocks.remoteTx.mockResolvedValue({
      transactions: [{ id: "pluggy_cp", accountId: "remote", date: "2026-11-10", amount, type, description, currencyCode: "BRL" }],
      invalid: 0,
    });
    mocks.transaction.mockImplementation(async callback => callback({
      select: mocks.select,
      update: () => ({ set: () => ({ where: async () => {} }) }),
      insert: () => ({
        values: (rows: Array<Record<string, unknown>>) => {
          inserted.push(...rows);
          return { onConflictDoUpdate: async (arg: { set: Record<string, unknown> }) => { conflicts.push(arg); } };
        },
      }),
    }));
    return { inserted, conflicts };
  }
  const invoiceDue = new Date("2026-11-10T00:00:00Z");

  it("marca isCardPayment na inserção quando há fatura exata em CHECKING", async () => {
    invoiceRows = [{ dueDate: invoiceDue, totalAmountCents: 15_000 }];
    const { inserted } = prepareDebit("PAGAMENTO FATURA CARTAO", 150);
    await syncOpenFinanceForUser("owner", id, "manual");
    expect(inserted).toHaveLength(1);
    expect(inserted[0]).toMatchObject({ externalId: "pluggy_cp", isCardPayment: true });
  });

  it("diferença de 1% do total vira suggested e não marca isCardPayment", async () => {
    invoiceRows = [{ dueDate: invoiceDue, totalAmountCents: 15_000 }];
    const { inserted } = prepareDebit("PGTO FATURA CARTAO", 148.5);
    await syncOpenFinanceForUser("owner", id, "manual");
    expect(inserted[0]).toMatchObject({ isCardPayment: false });
  });

  it("débito automático de fatura com valor exato marca isCardPayment na inserção", async () => {
    invoiceRows = [{ dueDate: invoiceDue, totalAmountCents: 15_000 }];
    const { inserted } = prepareDebit("DEBITO AUTOMATICO FATURA", 150);
    await syncOpenFinanceForUser("owner", id, "manual");
    expect(inserted[0]).toMatchObject({ isCardPayment: true });
  });

  it("não marca isCardPayment sem fatura correspondente", async () => {
    const { inserted } = prepareDebit("PAGAMENTO FATURA CARTAO", 150);
    await syncOpenFinanceForUser("owner", id, "manual");
    expect(inserted[0]).toMatchObject({ isCardPayment: false });
  });

  it("não marca isCardPayment quando a conta não é CHECKING/SAVINGS", async () => {
    localType = "CREDIT_CARD";
    invoiceRows = [{ dueDate: invoiceDue, totalAmountCents: 15_000 }];
    const { inserted } = prepareDebit("PAGAMENTO FATURA CARTAO", 150);
    await syncOpenFinanceForUser("owner", id, "manual");
    expect(inserted.some(row => row.isCardPayment === true)).toBe(false);
  });

  it("PIX com valor exato de fatura permanece sem marcação automática", async () => {
    invoiceRows = [{ dueDate: invoiceDue, totalAmountCents: 15_000 }];
    const { inserted } = prepareDebit("PIX JOAO", 150);
    await syncOpenFinanceForUser("owner", id, "manual");
    expect(inserted[0]).toMatchObject({ isCardPayment: false });
  });

  it("não marca isCardPayment quando a data está a mais de 5 dias do vencimento", async () => {
    invoiceRows = [{ dueDate: new Date("2026-11-16T00:00:00Z"), totalAmountCents: 15_000 }];
    const { inserted } = prepareDebit("PAGAMENTO FATURA CARTAO", 150);
    await syncOpenFinanceForUser("owner", id, "manual");
    expect(inserted[0]).toMatchObject({ isCardPayment: false });
  });

  it("onConflictDoUpdate não inclui isCardPayment (preserva decisão manual)", async () => {
    invoiceRows = [{ dueDate: invoiceDue, totalAmountCents: 15_000 }];
    const { conflicts } = prepareDebit("PAGAMENTO FATURA CARTAO", 150);
    await syncOpenFinanceForUser("owner", id, "manual");
    expect(conflicts).toHaveLength(1);
    expect(conflicts[0]!.set).not.toHaveProperty("isCardPayment");
  });

  it("consulta openFinanceInvoices filtrando por userId", async () => {
    invoiceRows = [{ dueDate: invoiceDue, totalAmountCents: 15_000 }];
    prepareDebit("PAGAMENTO FATURA CARTAO", 150);
    await syncOpenFinanceForUser("owner", id, "manual");
    expect(invoicePredicates).toHaveLength(1);
    const query = new PgDialect().sqlToQuery(invoicePredicates[0]!);
    expect(query.params).toContain("owner");
  });

  it("pagamento parcial nos dois lados: grava PAGAMENTO COM SALDO no cartão com isCardPayment=true e categoryId=null e marca o débito bancário 1-para-1", async () => {
    const inserted: Array<Record<string, unknown>> = [];
    mocks.select.mockImplementation(() => {
      let table: unknown, predicate: SQL;
      const rows = () => {
        if (table === openFinanceConnections) {
          const params = new PgDialect().sqlToQuery(predicate).params;
          return params.includes("owner") ? [{ ...connection }] : [];
        }
        if (table === accounts) {
          return [
            { id: "acc-bank", name: "Itaú", type: "CHECKING", externalAccountId: "remote-bank", closingDay: null, dueDay: null },
            { id: "acc-card", name: "Cartão Itaú", type: "CREDIT_CARD", externalAccountId: "remote-card", closingDay: 25, dueDay: 5 },
          ];
        }
        if (table === openFinanceCredentials) return [{ clientIdEnvelope: "test", clientSecretEnvelope: "test" }];
        if (table === openFinanceInvoices) return [{ dueDate: new Date("2026-12-05T00:00:00Z"), totalAmountCents: 700_000 }];
        return [];
      };
      const query = { from: (value: unknown) => { table = value; return query; }, innerJoin: () => query, where: (value: SQL) => { predicate = value; return query; }, for: () => query, limit: async () => rows(), then: (resolve: (value: unknown[]) => unknown) => Promise.resolve(rows()).then(resolve) };
      return query;
    });
    mocks.remote.mockResolvedValue([
      { id: "remote-bank", type: "BANK", currencyCode: "BRL", balance: 1000 },
      { id: "remote-card", type: "CREDIT", currencyCode: "BRL", balance: 3000 },
    ]);
    mocks.remoteTx.mockImplementation(async (_apiKey: string, remoteAccountId: string) => {
      if (remoteAccountId === "remote-bank") {
        return {
          transactions: [
            { id: "bank-partial", accountId: "remote-bank", date: "2026-11-28T12:00:00Z", amount: 4000, type: "DEBIT", status: "POSTED", description: "Pagamento de fatura Fatura Paga Latam Pass I", currencyCode: "BRL" },
            // Achado #9: segundo débito de mesmo valor não pode reusar o mesmo crédito já consumido
            { id: "bank-partial-dup", accountId: "remote-bank", date: "2026-11-28T12:00:00Z", amount: 4000, type: "DEBIT", status: "POSTED", description: "Pagamento de fatura Cartão B", currencyCode: "BRL" },
            // Achado #1: despesa comum PAGAMENTO PIX ALUGUEL nunca vira isCardPayment
            { id: "bank-pix-rent", accountId: "remote-bank", date: "2026-11-28T12:00:00Z", amount: 4000, type: "DEBIT", status: "POSTED", description: "PAGAMENTO PIX ALUGUEL", currencyCode: "BRL" },
          ],
          invalid: 0,
        };
      }
      return {
        transactions: [
          { id: "card-partial", accountId: "remote-card", date: "2026-11-28T12:00:00Z", amount: 4000, type: "CREDIT", status: "PENDING", description: "PAGAMENTO COM SALDO", currencyCode: "BRL" },
          { id: "card-refund", accountId: "remote-card", date: "2026-11-27T12:00:00Z", amount: 120, type: "CREDIT", status: "POSTED", description: "ESTORNO UBER", currencyCode: "BRL" },
          { id: "card-cashback", accountId: "remote-card", date: "2026-11-27T12:00:00Z", amount: 50, type: "CREDIT", status: "POSTED", description: "CASHBACK ITAU", currencyCode: "BRL" },
        ],
        invalid: 0,
      };
    });
    mocks.transaction.mockImplementation(async (callback) => callback({
      select: mocks.select,
      update: () => ({ set: () => ({ where: async () => {} }) }),
      insert: () => ({
        values: (rows: Array<Record<string, unknown>>) => {
          inserted.push(...rows);
          return { onConflictDoUpdate: async () => {} };
        },
      }),
    }));

    const result = await syncOpenFinanceForUser("owner", id, "manual");
    expect(result).toMatchObject({ ok: true, status: "UPDATED" });
    // Achado #3: PAGAMENTO COM SALDO é gravado no cartão com isCardPayment=true e sem categoria Salário
    expect(inserted.find((r) => r.externalId === "card-partial")).toMatchObject({
      accountId: "acc-card",
      kind: "INCOME",
      isCardPayment: true,
      categoryId: null,
      amountCents: 400_000,
    });
    // Débito bancário pareado 1-para-1 foi marcado isCardPayment = true
    expect(inserted.find((r) => r.externalId === "bank-partial")).toMatchObject({ isCardPayment: true, amountCents: 400_000 });
    // Achado #9: segundo débito do mesmo valor não consome o crédito novamente
    expect(inserted.find((r) => r.externalId === "bank-partial-dup")).toMatchObject({ isCardPayment: false, amountCents: 400_000 });
    // Achado #1: PAGAMENTO PIX ALUGUEL não é sequestrado como pagamento de fatura
    expect(inserted.find((r) => r.externalId === "bank-pix-rent")).toMatchObject({ isCardPayment: false, amountCents: 400_000 });
    // Estorno e cashback continuam importados normalmente como INCOME sem isCardPayment
    expect(inserted.find((r) => r.externalId === "card-refund")).toMatchObject({ kind: "INCOME", isCardPayment: false, amountCents: 12_000 });
    expect(inserted.find((r) => r.externalId === "card-cashback")).toMatchObject({ kind: "INCOME", isCardPayment: false, amountCents: 5_000 });
  });

  it("registro já existente PAGAMENTO COM SALDO (PENDING -> POSTED) atualiza status e isCardPayment=true sem sobrescrever categoryId", async () => {
    const updatedRows: Array<{ table: unknown; values: Record<string, unknown> }> = [];
    const inserted: Array<Record<string, unknown>> = [];
    mocks.select.mockImplementation(() => {
      let table: unknown, predicate: SQL;
      const rows = () => {
        if (table === openFinanceConnections) {
          const params = new PgDialect().sqlToQuery(predicate).params;
          return params.includes("owner") ? [{ ...connection }] : [];
        }
        if (table === accounts) {
          return [{ id: "acc-card", name: "Cartão Itaú", type: "CREDIT_CARD", externalAccountId: "remote-card", closingDay: 25, dueDay: 5 }];
        }
        if (table === openFinanceCredentials) return [{ clientIdEnvelope: "test", clientSecretEnvelope: "test" }];
        if (table === transactions) return [{ externalId: "card-existing-pending" }];
        return [];
      };
      const query = { from: (value: unknown) => { table = value; return query; }, innerJoin: () => query, where: (value: SQL) => { predicate = value; return query; }, for: () => query, limit: async () => rows(), then: (resolve: (value: unknown[]) => unknown) => Promise.resolve(rows()).then(resolve) };
      return query;
    });
    mocks.remote.mockResolvedValue([{ id: "remote-card", type: "CREDIT", currencyCode: "BRL", balance: 3000 }]);
    mocks.remoteTx.mockResolvedValue({
      transactions: [
        { id: "card-existing-pending", accountId: "remote-card", date: "2026-11-28T12:00:00Z", amount: 4000, type: "CREDIT", status: "POSTED", description: "PAGAMENTO COM SALDO", currencyCode: "BRL" },
      ],
      invalid: 0,
    });
    mocks.transaction.mockImplementation(async (callback) => callback({
      select: mocks.select,
      update: (table: unknown) => ({
        set: (values: Record<string, unknown>) => ({
          where: async () => {
            updatedRows.push({ table, values });
          },
        }),
      }),
      insert: () => ({
        values: (rows: Array<Record<string, unknown>>) => {
          inserted.push(...rows);
          return { onConflictDoUpdate: async () => {} };
        },
      }),
    }));

    const result = await syncOpenFinanceForUser("owner", id, "manual");
    expect(result).toMatchObject({ ok: true, imported: 1, accounts: [{ inserted: 0, updated: 1 }] });
    expect(inserted).toHaveLength(0);
    const txUpdate = updatedRows.find((u) => u.table === transactions);
    expect(txUpdate?.values).toMatchObject({
      externalStatus: "POSTED",
      isCardPayment: true,
      amountCents: 400_000,
    });
    // Nunca sobrescreve categoryId existente
    expect(txUpdate?.values).not.toHaveProperty("categoryId");
  });

  it("Achado #4 (re-revisão): pagamento parcial cross-connection/assíncrono casa débito bancário da Conexão B com crédito salvo no cartão da Conexão A", async () => {
    const inserted: Array<Record<string, unknown>> = [];
    const storedCreditWherePredicates: SQL[] = [];
    const storedCreditJoinPredicates: SQL[] = [];

    mocks.select.mockImplementation(() => {
      let table: unknown, predicate: SQL;
      let joinedAccounts = false;
      const rows = () => {
        if (table === openFinanceConnections) {
          const params = new PgDialect().sqlToQuery(predicate).params;
          return params.includes("owner") ? [{ ...connection }] : [];
        }
        if (table === accounts) {
          // Conexão B possui apenas conta bancária Nubank (sem o cartão Itaú da Conexão A)
          return [
            { id: "acc-bank-nu", name: "Nubank", type: "CHECKING", externalAccountId: "remote-bank-nu", closingDay: null, dueDay: null },
          ];
        }
        if (table === openFinanceCredentials) return [{ clientIdEnvelope: "test", clientSecretEnvelope: "test" }];
        if (table === openFinanceInvoices) return [{ dueDate: new Date("2027-01-05T00:00:00Z"), totalAmountCents: 700_000 }];
        if (table === transactions && joinedAccounts) {
          storedCreditWherePredicates.push(predicate);
          // Crédito de pagamento parcial já gravado pela Conexão A (Cartão Itaú) na virada do mês
          return [
            {
              accountId: "acc-card-itau",
              date: new Date("2027-01-02T12:00:00Z"),
              amountCents: 400_000,
              invoiceRef: "2027-01",
              externalId: "card-conn-a-partial",
            },
          ];
        }
        return [];
      };
      const query = {
        from: (value: unknown) => { table = value; return query; },
        innerJoin: (_joined: unknown, onCond: SQL) => {
          joinedAccounts = true;
          storedCreditJoinPredicates.push(onCond);
          return query;
        },
        where: (value: SQL) => { predicate = value; return query; },
        for: () => query,
        limit: async () => rows(),
        then: (resolve: (value: unknown[]) => unknown) => Promise.resolve(rows()).then(resolve),
      };
      return query;
    });

    mocks.remote.mockResolvedValue([
      { id: "remote-bank-nu", type: "BANK", currencyCode: "BRL", balance: 1500 },
    ]);
    mocks.remoteTx.mockResolvedValue({
      transactions: [
        // Pagamento parcial na virada do mês (31/12 no banco, 02/01 no cartão)
        { id: "bank-nu-partial", accountId: "remote-bank-nu", date: "2026-12-31T12:00:00Z", amount: 4000, type: "DEBIT", status: "POSTED", description: "Pagamento de fatura Fatura Paga Latam Pass I", currencyCode: "BRL" },
        // Segundo débito de mesmo valor não pode reusar o mesmo crédito (1-para-1 preservado)
        { id: "bank-nu-partial-2", accountId: "remote-bank-nu", date: "2026-12-31T12:00:00Z", amount: 4000, type: "DEBIT", status: "POSTED", description: "Pagamento de fatura Cartão B", currencyCode: "BRL" },
      ],
      invalid: 0,
    });
    mocks.transaction.mockImplementation(async (callback) => callback({
      select: mocks.select,
      update: () => ({ set: () => ({ where: async () => {} }) }),
      insert: () => ({
        values: (rows: Array<Record<string, unknown>>) => {
          inserted.push(...rows);
          return { onConflictDoUpdate: async () => {} };
        },
      }),
    }));

    const result = await syncOpenFinanceForUser("owner", id, "manual");
    expect(result).toMatchObject({ ok: true, status: "UPDATED" });
    expect(inserted.find((r) => r.externalId === "bank-nu-partial")).toMatchObject({
      accountId: "acc-bank-nu",
      isCardPayment: true,
      amountCents: 400_000,
    });
    expect(inserted.find((r) => r.externalId === "bank-nu-partial-2")).toMatchObject({
      accountId: "acc-bank-nu",
      isCardPayment: false,
      amountCents: 400_000,
    });

    // Garante escopo por userId tanto em accounts quanto em transactions
    const dialect = new PgDialect();
    expect(storedCreditJoinPredicates).toHaveLength(1);
    expect(dialect.sqlToQuery(storedCreditJoinPredicates[0]!).params).toContain("owner");
    expect(storedCreditWherePredicates).toHaveLength(1);
    const whereCompiled = dialect.sqlToQuery(storedCreditWherePredicates[0]!);
    expect(whereCompiled.params).toContain("owner");
    expect(whereCompiled.params).toContain("CREDIT_CARD");
    expect(whereCompiled.params).toContain("INCOME");
  });

  it("Bug #2: reconcilia débito bancário pendente (isCardPayment=false, categoryId=null) quando crédito novo chega no sync, preservando categorizados, Vivo/Claro/Enel e 1-para-1", async () => {
    const reconcileJoinPredicates: SQL[] = [];
    const reconcileWherePredicates: SQL[] = [];
    const updateCalls: Array<{ table: unknown; values: Record<string, unknown>; where?: SQL }> = [];

    mocks.select.mockImplementation(() => {
      let table: unknown, predicate: SQL;
      let joinedAccounts = false;
      const rows = () => {
        if (table === openFinanceConnections) {
          const params = new PgDialect().sqlToQuery(predicate).params;
          return params.includes("owner") ? [{ ...connection }] : [];
        }
        if (table === accounts) {
          return [
            { id: "acc-card-itau", name: "Cartão Itaú", type: "CREDIT_CARD", externalAccountId: "remote-card-itau", closingDay: 30, dueDay: 7 },
          ];
        }
        if (table === openFinanceCredentials) return [{ clientIdEnvelope: "test", clientSecretEnvelope: "test" }];
        if (table === transactions && joinedAccounts) {
          reconcileWherePredicates.push(predicate);
          return [
            {
              id: "tx-bank-pending",
              accountId: "acc-bank-itau",
              date: new Date("2026-11-28T12:00:00Z"),
              amountCents: 400_000,
              description: "Pagamento de fatura Fatura Paga Latam Pass I",
              isCardPayment: false,
              categoryId: null,
              externalId: "bank-debit-pending",
            },
            {
              id: "tx-bank-categorized",
              accountId: "acc-bank-itau",
              date: new Date("2026-11-28T12:00:00Z"),
              amountCents: 400_000,
              description: "Pagamento de fatura Cartão B",
              isCardPayment: false,
              categoryId: "cat-manual",
              externalId: "bank-debit-categorized",
            },
            {
              id: "tx-bank-vivo",
              accountId: "acc-bank-itau",
              date: new Date("2026-11-28T12:00:00Z"),
              amountCents: 15_000,
              description: "PAGAMENTO DE FATURA VIVO",
              isCardPayment: false,
              categoryId: null,
              externalId: "bank-debit-vivo",
            },
            {
              id: "tx-bank-dup",
              accountId: "acc-bank-itau",
              date: new Date("2026-11-28T12:00:00Z"),
              amountCents: 400_000,
              description: "Pagamento de fatura Cartão C",
              isCardPayment: false,
              categoryId: null,
              externalId: "bank-debit-dup",
            },
          ];
        }
        return [];
      };
      const query = {
        from: (value: unknown) => { table = value; return query; },
        innerJoin: (_joined: unknown, onCond: SQL) => {
          joinedAccounts = true;
          reconcileJoinPredicates.push(onCond);
          return query;
        },
        where: (value: SQL) => { predicate = value; return query; },
        for: () => query,
        limit: async () => rows(),
        then: (resolve: (value: unknown[]) => unknown) => Promise.resolve(rows()).then(resolve),
      };
      return query;
    });

    mocks.remote.mockResolvedValue([
      { id: "remote-card-itau", type: "CREDIT", currencyCode: "BRL", balance: 3000 },
    ]);
    mocks.remoteTx.mockResolvedValue({
      transactions: [
        { id: "card-credit-new", accountId: "remote-card-itau", date: "2026-11-29T12:00:00Z", amount: 4000, type: "CREDIT", status: "POSTED", description: "PAGAMENTO COM SALDO", currencyCode: "BRL" },
      ],
      invalid: 0,
    });
    mocks.transaction.mockImplementation(async (callback) => callback({
      select: mocks.select,
      update: (table: unknown) => ({
        set: (values: Record<string, unknown>) => ({
          where: async (whereSql: SQL) => {
            updateCalls.push({ table, values, where: whereSql });
          },
        }),
      }),
      insert: () => ({
        values: () => ({ onConflictDoUpdate: async () => {} }),
      }),
    }));

    const result = await syncOpenFinanceForUser("owner", id, "manual");
    expect(result).toMatchObject({ ok: true, status: "UPDATED" });

    const dialect = new PgDialect();
    expect(reconcileJoinPredicates).toHaveLength(1);
    expect(dialect.sqlToQuery(reconcileJoinPredicates[0]!).params).toContain("owner");
    expect(reconcileWherePredicates).toHaveLength(1);
    const whereQuery = dialect.sqlToQuery(reconcileWherePredicates[0]!);
    expect(whereQuery.params).toContain("owner");
    expect(whereQuery.params).toContain("PLUGGY");

    const txUpdates = updateCalls.filter((u) => u.table === transactions);
    expect(txUpdates).toHaveLength(1);
    expect(txUpdates[0]!.values).toMatchObject({ isCardPayment: true });
    const updateWhere = dialect.sqlToQuery(txUpdates[0]!.where!);
    expect(updateWhere.params).toContain("tx-bank-pending");
    expect(updateWhere.params).toContain("owner");
    expect(updateWhere.sql).toContain('"transactions"."category_id" is null');
    expect(updateWhere.sql).toContain('"transactions"."is_card_payment" =');
  });

  it("Bug #2: crédito já existente em sync posterior não remarca débito bancário revertido manualmente", async () => {
    const updateCalls: Array<{ table: unknown; values: Record<string, unknown>; where?: SQL }> = [];
    mocks.select.mockImplementation(() => {
      let table: unknown, predicate: SQL;
      let joinedAccounts = false;
      const rows = () => {
        if (table === openFinanceConnections) {
          const params = new PgDialect().sqlToQuery(predicate).params;
          return params.includes("owner") ? [{ ...connection }] : [];
        }
        if (table === accounts) {
          return [{ id: "acc-card-itau", name: "Cartão Itaú", type: "CREDIT_CARD", externalAccountId: "remote-card-itau", closingDay: 30, dueDay: 7 }];
        }
        if (table === openFinanceCredentials) return [{ clientIdEnvelope: "test", clientSecretEnvelope: "test" }];
        if (table === transactions && !joinedAccounts) return [{ externalId: "card-credit-existing" }];
        if (table === transactions && joinedAccounts) {
          return [{
            id: "tx-bank-reverted",
            accountId: "acc-bank-itau",
            date: new Date("2026-11-28T12:00:00Z"),
            amountCents: 400_000,
            description: "Pagamento de fatura Fatura Paga Latam Pass I",
            isCardPayment: false,
            categoryId: null,
            externalId: "bank-debit-reverted",
          }];
        }
        return [];
      };
      const query = {
        from: (value: unknown) => { table = value; return query; },
        innerJoin: () => { joinedAccounts = true; return query; },
        where: (value: SQL) => { predicate = value; return query; },
        for: () => query,
        limit: async () => rows(),
        then: (resolve: (value: unknown[]) => unknown) => Promise.resolve(rows()).then(resolve),
      };
      return query;
    });
    mocks.remote.mockResolvedValue([{ id: "remote-card-itau", type: "CREDIT", currencyCode: "BRL", balance: 3000 }]);
    mocks.remoteTx.mockResolvedValue({
      transactions: [
        { id: "card-credit-existing", accountId: "remote-card-itau", date: "2026-11-29T12:00:00Z", amount: 4000, type: "CREDIT", status: "POSTED", description: "PAGAMENTO COM SALDO", currencyCode: "BRL" },
      ],
      invalid: 0,
    });
    mocks.transaction.mockImplementation(async (callback) => callback({
      select: mocks.select,
      update: (table: unknown) => ({
        set: (values: Record<string, unknown>) => ({
          where: async (whereSql: SQL) => {
            updateCalls.push({ table, values, where: whereSql });
          },
        }),
      }),
      insert: () => ({ values: () => ({ onConflictDoUpdate: async () => {} }) }),
    }));

    await syncOpenFinanceForUser("owner", id, "manual");
    const dialect = new PgDialect();
    const reconciledBankUpdates = updateCalls.filter(
      (u) => u.table === transactions && u.where && dialect.sqlToQuery(u.where).params.includes("tx-bank-reverted"),
    );
    expect(reconciledBankUpdates).toHaveLength(0);
  });

  it("Bug #3: parcelas futuras k > 1 sem billId/billPostDate/billForecastDate avançam date e invoiceRef a partir de metadata.purchaseDate sem empilhar nem deslocar em dobro", async () => {
    const inserted: Array<Record<string, unknown>> = [];
    mocks.select.mockImplementation(() => {
      let table: unknown, predicate: SQL;
      const rows = () => {
        if (table === openFinanceConnections) {
          const params = new PgDialect().sqlToQuery(predicate).params;
          return params.includes("owner") ? [{ ...connection }] : [];
        }
        if (table === accounts) {
          return [{ id: "acc-card", name: "Cartão Itaú", type: "CREDIT_CARD", externalAccountId: "remote-card", closingDay: 30, dueDay: 7 }];
        }
        if (table === openFinanceCredentials) return [{ clientIdEnvelope: "test", clientSecretEnvelope: "test" }];
        return [];
      };
      const query = {
        from: (value: unknown) => { table = value; return query; },
        innerJoin: () => query,
        where: (value: SQL) => { predicate = value; return query; },
        for: () => query,
        limit: async () => rows(),
        then: (resolve: (value: unknown[]) => unknown) => Promise.resolve(rows()).then(resolve),
      };
      return query;
    });
    mocks.remote.mockResolvedValue([{ id: "remote-card", type: "CREDIT", currencyCode: "BRL", balance: 120 }]);
    mocks.remoteTx.mockResolvedValue({
      transactions: [
        {
          id: "inst-1",
          accountId: "remote-card",
          date: "2026-12-02T12:00:00Z",
          amount: 40,
          type: "DEBIT",
          status: "PENDING",
          description: "PLANO ANUAL 01/03",
          currencyCode: "BRL",
          creditCardMetadata: { installmentNumber: 1, totalInstallments: 3, purchaseDate: "2026-12-02" },
        },
        {
          // Empilhada na data da compra sem billId/billPostDate/billForecastDate
          id: "inst-2-stacked",
          accountId: "remote-card",
          date: "2026-12-02T12:00:00Z",
          amount: 40,
          type: "DEBIT",
          status: "PENDING",
          description: "PLANO ANUAL 02/03",
          currencyCode: "BRL",
          creditCardMetadata: { installmentNumber: 2, totalInstallments: 3, purchaseDate: "2026-12-02" },
        },
        {
          // Banco já enviou row.date deslocada, mas purchaseDate é 2026-12-02 -> não pode deslocar em dobro
          id: "inst-3-already-shifted",
          accountId: "remote-card",
          date: "2027-02-02T12:00:00Z",
          amount: 40,
          type: "DEBIT",
          status: "PENDING",
          description: "PLANO ANUAL 03/03",
          currencyCode: "BRL",
          creditCardMetadata: { installmentNumber: 3, totalInstallments: 3, purchaseDate: "2026-12-02" },
        },
        {
          // Com billPostDate explícito -> respeita billPostDate
          id: "inst-2-explicit-post",
          accountId: "remote-card",
          date: "2026-12-05T12:00:00Z",
          amount: 50,
          type: "DEBIT",
          status: "POSTED",
          description: "LOJA EXPLICITA 02/03",
          currencyCode: "BRL",
          creditCardMetadata: { installmentNumber: 2, totalInstallments: 3, purchaseDate: "2026-11-05", billPostDate: "2027-01-05" },
        },
        {
          // Sem purchaseDate -> mantém row.date sem deslocamento especulativo
          id: "inst-2-no-purchase-date",
          accountId: "remote-card",
          date: "2026-12-10T12:00:00Z",
          amount: 60,
          type: "DEBIT",
          status: "POSTED",
          description: "LOJA SEM PURCHASE 02/03",
          currencyCode: "BRL",
          creditCardMetadata: { installmentNumber: 2, totalInstallments: 3 },
        },
      ],
      invalid: 0,
    });
    mocks.transaction.mockImplementation(async (callback) => callback({
      select: mocks.select,
      update: () => ({ set: () => ({ where: async () => {} }) }),
      insert: () => ({
        values: (rows: Array<Record<string, unknown>>) => {
          inserted.push(...rows);
          return { onConflictDoUpdate: async () => {} };
        },
      }),
    }));

    const result = await syncOpenFinanceForUser("owner", id, "manual");
    expect(result).toMatchObject({ ok: true, status: "UPDATED" });

    const byExt = new Map(inserted.map((r) => [r.externalId as string, r]));
    expect((byExt.get("inst-1")?.date as Date).toISOString().slice(0, 10)).toBe("2026-12-02");
    expect(byExt.get("inst-1")?.invoiceRef).toBe("2027-01");

    expect((byExt.get("inst-2-stacked")?.date as Date).toISOString().slice(0, 10)).toBe("2027-01-02");
    expect(byExt.get("inst-2-stacked")?.invoiceRef).toBe("2027-02");

    expect((byExt.get("inst-3-already-shifted")?.date as Date).toISOString().slice(0, 10)).toBe("2027-02-02");
    expect(byExt.get("inst-3-already-shifted")?.invoiceRef).toBe("2027-03");

    expect((byExt.get("inst-2-explicit-post")?.date as Date).toISOString().slice(0, 10)).toBe("2027-01-05");
    expect(byExt.get("inst-2-explicit-post")?.invoiceRef).toBe("2027-02");

    expect((byExt.get("inst-2-no-purchase-date")?.date as Date).toISOString().slice(0, 10)).toBe("2026-12-10");
    expect(byExt.get("inst-2-no-purchase-date")?.invoiceRef).toBe("2027-01");
  });

  it("resolve em grupo 11 parcelas PENDING empilhadas (Vivo 12x sem purchaseDate e com billId/billForecastDate repetidos), com idempotência", async () => {
    const setupVivoMock = (
      txOverrides: (k: number) => Record<string, unknown> = () => ({}),
    ) => {
      const inserted: Array<Record<string, unknown>> = [];
      mocks.select.mockImplementation(() => {
        let table: unknown, predicate: SQL;
        const rows = () => {
          if (table === openFinanceConnections) {
            const params = new PgDialect().sqlToQuery(predicate).params;
            return params.includes("owner") ? [{ ...connection }] : [];
          }
          if (table === accounts) {
            return [{ id: "acc-card", name: "Cartão Itaú", type: "CREDIT_CARD", externalAccountId: "remote-card", closingDay: 30, dueDay: 7 }];
          }
          if (table === openFinanceCredentials) return [{ clientIdEnvelope: "test", clientSecretEnvelope: "test" }];
          return [];
        };
        const query = {
          from: (value: unknown) => { table = value; return query; },
          innerJoin: () => query,
          where: (value: SQL) => { predicate = value; return query; },
          for: () => query,
          limit: async () => rows(),
          then: (resolve: (value: unknown[]) => unknown) => Promise.resolve(rows()).then(resolve),
        };
        return query;
      });
      mocks.remote.mockResolvedValue([{ id: "remote-card", type: "CREDIT", currencyCode: "BRL", balance: 480 }]);
      mocks.remoteTx.mockResolvedValue({
        transactions: Array.from({ length: 12 }, (_, idx) => {
          const k = idx + 1;
          return {
            id: `vivo-${k}`,
            accountId: "remote-card",
            date: "2026-12-02T12:00:00Z",
            amount: 40,
            type: "DEBIT",
            status: "PENDING",
            description: `LITE   *Vivo Anual${String(k).padStart(2, "0")}/12`,
            currencyCode: "BRL",
            creditCardMetadata: { installmentNumber: k, totalInstallments: 12 },
            ...txOverrides(k),
          };
        }),
        invalid: 0,
      });
      mocks.transaction.mockImplementation(async (callback) => callback({
        select: mocks.select,
        update: () => ({ set: () => ({ where: async () => {} }) }),
        insert: () => ({
          values: (rows: Array<Record<string, unknown>>) => {
            inserted.push(...rows);
            return { onConflictDoUpdate: async () => {} };
          },
        }),
      }));
      return inserted;
    };

    const run1 = setupVivoMock();
    expect(await syncOpenFinanceForUser("owner", id, "manual")).toMatchObject({ ok: true, status: "UPDATED" });
    const byExt1 = new Map(run1.map((r) => [r.externalId as string, r]));
    for (let k = 1; k <= 12; k++) {
      const expectedYear = k === 1 ? 2026 : 2027;
      const expectedMonth = k === 1 ? 12 : k - 1;
      const expectedDate = `${expectedYear}-${String(expectedMonth).padStart(2, "0")}-02`;
      const expectedRef = `2027-${String(k).padStart(2, "0")}`;
      expect((byExt1.get(`vivo-${k}`)?.date as Date).toISOString().slice(0, 10)).toBe(expectedDate);
      expect(byExt1.get(`vivo-${k}`)?.invoiceRef).toBe(expectedRef);
    }

    // Re-execução com billId ausente de batch.bills e billForecastDate repetido: resultado idêntico (zero deslocamento duplo)
    vi.advanceTimersByTime(SYNC_COOLDOWN_MS + 1000);
    claimed = false;
    const run2 = setupVivoMock(() => ({ billId: "bill-unlisted-2027-01", billForecastDate: "2027-01" }));
    expect(await syncOpenFinanceForUser("owner", id, "manual")).toMatchObject({ ok: true, status: "UPDATED" });
    const byExt2 = new Map(run2.map((r) => [r.externalId as string, r]));
    for (let k = 1; k <= 12; k++) {
      expect((byExt2.get(`vivo-${k}`)?.date as Date).toISOString().slice(0, 10)).toBe(
        (byExt1.get(`vivo-${k}`)?.date as Date).toISOString().slice(0, 10),
      );
      expect(byExt2.get(`vivo-${k}`)?.invoiceRef).toBe(byExt1.get(`vivo-${k}`)?.invoiceRef);
    }
  });

  it("preserva parcelas POSTED com fatura oficial da Pluggy e resolve PENDING regressivo (Mercado Livre 3x) e diferença de 1 centavo (Airbnb 3x)", async () => {
    const inserted: Array<Record<string, unknown>> = [];
    connection.importFromDate = new Date("2026-10-01");
    mocks.select.mockImplementation(() => {
      let table: unknown, predicate: SQL;
      const rows = () => {
        if (table === openFinanceConnections) {
          const params = new PgDialect().sqlToQuery(predicate).params;
          return params.includes("owner") ? [{ ...connection }] : [];
        }
        if (table === accounts) {
          return [{ id: "acc-card", name: "Cartão Itaú", type: "CREDIT_CARD", externalAccountId: "remote-card", closingDay: 30, dueDay: 7 }];
        }
        if (table === openFinanceCredentials) return [{ clientIdEnvelope: "test", clientSecretEnvelope: "test" }];
        return [];
      };
      const query = {
        from: (value: unknown) => { table = value; return query; },
        innerJoin: () => query,
        where: (value: SQL) => { predicate = value; return query; },
        for: () => query,
        limit: async () => rows(),
        then: (resolve: (value: unknown[]) => unknown) => Promise.resolve(rows()).then(resolve),
      };
      return query;
    });
    mocks.remote.mockResolvedValue([{ id: "remote-card", type: "CREDIT", currencyCode: "BRL", balance: 1500 }]);
    mocks.bills.mockResolvedValue([
      { id: "bill-2026-11", dueDate: "2026-11-10T00:00:00Z", totalAmount: 1958.25, totalAmountCurrencyCode: "BRL" },
      { id: "bill-2026-12", dueDate: "2026-12-10T00:00:00Z", totalAmount: 1417.17, totalAmountCurrencyCode: "BRL" },
    ]);
    mocks.remoteTx.mockResolvedValue({
      transactions: [
        // Mercado Livre 3x: 01 e 02 POSTED, 03 PENDING regressivo para 10-08/2026-11
        { id: "ml-1", accountId: "remote-card", date: "2026-10-08T12:00:00Z", amount: 613.51, type: "DEBIT", status: "POSTED", billId: "bill-2026-11", description: "MERCADOLIVRE*MERCA01/03", currencyCode: "BRL", creditCardMetadata: { installmentNumber: 1, totalInstallments: 3 } },
        { id: "ml-2", accountId: "remote-card", date: "2026-11-03T12:00:00Z", amount: 613.51, type: "DEBIT", status: "POSTED", billId: "bill-2026-12", description: "MERCADOLIVRE*MERCA02/03", currencyCode: "BRL", creditCardMetadata: { installmentNumber: 2, totalInstallments: 3 } },
        { id: "ml-3", accountId: "remote-card", date: "2026-10-08T12:00:00Z", amount: 613.51, type: "DEBIT", status: "PENDING", description: "MERCADOLIVRE*MERCA03/03", currencyCode: "BRL", creditCardMetadata: { installmentNumber: 3, totalInstallments: 3 } },
        // Airbnb 3x: 01 POSTED 225.23, 02 e 03 PENDING 225.22 empilhadas em 11-04
        { id: "ab-1", accountId: "remote-card", date: "2026-11-04T12:00:00Z", amount: 225.23, type: "DEBIT", status: "POSTED", billId: "bill-2026-12", description: "AIRBNB * HMNCJDFSA01/03", currencyCode: "BRL", creditCardMetadata: { installmentNumber: 1, totalInstallments: 3 } },
        { id: "ab-2", accountId: "remote-card", date: "2026-11-04T12:00:00Z", amount: 225.22, type: "DEBIT", status: "PENDING", description: "AIRBNB * HMNCJDFSA02/03", currencyCode: "BRL", creditCardMetadata: { installmentNumber: 2, totalInstallments: 3 } },
        { id: "ab-3", accountId: "remote-card", date: "2026-11-04T12:00:00Z", amount: 225.22, type: "DEBIT", status: "PENDING", description: "AIRBNB * HMNCJDFSA03/03", currencyCode: "BRL", creditCardMetadata: { installmentNumber: 3, totalInstallments: 3 } },
      ],
      invalid: 0,
    });
    mocks.transaction.mockImplementation(async (callback) => callback({
      select: mocks.select,
      update: () => ({ set: () => ({ where: async () => {} }) }),
      insert: (table: unknown) => ({
        values: (rows: Array<Record<string, unknown>>) => {
          if (table === transactions) inserted.push(...rows);
          return { onConflictDoUpdate: async () => {} };
        },
      }),
    }));

    expect(await syncOpenFinanceForUser("owner", id, "manual")).toMatchObject({ ok: true, status: "UPDATED" });
    const byExt = new Map(inserted.map((r) => [r.externalId as string, r]));

    // Mercado Livre: POSTED intactos, PENDING 03/03 vai para 2026-12-08 / 2027-01
    expect((byExt.get("ml-1")?.date as Date).toISOString().slice(0, 10)).toBe("2026-10-08");
    expect(byExt.get("ml-1")?.invoiceRef).toBe("2026-11");
    expect((byExt.get("ml-2")?.date as Date).toISOString().slice(0, 10)).toBe("2026-11-03");
    expect(byExt.get("ml-2")?.invoiceRef).toBe("2026-12");
    expect((byExt.get("ml-3")?.date as Date).toISOString().slice(0, 10)).toBe("2026-12-08");
    expect(byExt.get("ml-3")?.invoiceRef).toBe("2027-01");

    // Airbnb: POSTED intacto, PENDING 02 e 03 avançados mesmo com 1 centavo de diferença
    expect((byExt.get("ab-1")?.date as Date).toISOString().slice(0, 10)).toBe("2026-11-04");
    expect(byExt.get("ab-1")?.invoiceRef).toBe("2026-12");
    expect((byExt.get("ab-2")?.date as Date).toISOString().slice(0, 10)).toBe("2026-12-04");
    expect(byExt.get("ab-2")?.invoiceRef).toBe("2027-01");
    expect((byExt.get("ab-3")?.date as Date).toISOString().slice(0, 10)).toBe("2027-01-04");
    expect(byExt.get("ab-3")?.invoiceRef).toBe("2027-02");
  });

  it("auto-preenche dueDay via balanceDueDate ou moda de bills.dueDate e closingDay somente quando não nulo, sem zerar nem sobrescrever conta já configurada", async () => {
    const runSyncWithCard = async (opts: {
      localClosingDay: number | null;
      localDueDay: number | null;
      creditData?: Record<string, unknown>;
      bills?: Array<{ id: string; dueDate: string; totalAmount: number; totalAmountCurrencyCode: string }>;
    }) => {
      const accountUpdates: Array<Record<string, unknown>> = [];
      mocks.select.mockImplementation(() => {
        let table: unknown, predicate: SQL;
        const rows = () => {
          if (table === openFinanceConnections) {
            const params = new PgDialect().sqlToQuery(predicate).params;
            return params.includes("owner") ? [{ ...connection }] : [];
          }
          if (table === accounts) {
            return [{ id: "acc-card", name: "Cartão Itaú", type: "CREDIT_CARD", externalAccountId: "remote-card", closingDay: opts.localClosingDay, dueDay: opts.localDueDay }];
          }
          if (table === openFinanceCredentials) return [{ clientIdEnvelope: "test", clientSecretEnvelope: "test" }];
          return [];
        };
        const query = {
          from: (value: unknown) => { table = value; return query; },
          innerJoin: () => query,
          where: (value: SQL) => { predicate = value; return query; },
          for: () => query,
          limit: async () => rows(),
          then: (resolve: (value: unknown[]) => unknown) => Promise.resolve(rows()).then(resolve),
        };
        return query;
      });
      mocks.remote.mockResolvedValue([{
        id: "remote-card",
        type: "CREDIT",
        currencyCode: "BRL",
        balance: 500,
        creditData: opts.creditData ?? null,
      }]);
      mocks.bills.mockResolvedValue(opts.bills ?? []);
      mocks.remoteTx.mockResolvedValue({ transactions: [], invalid: 0 });
      mocks.transaction.mockImplementation(async (callback) => callback({
        select: mocks.select,
        update: (table: unknown) => ({
          set: (values: Record<string, unknown>) => ({
            where: async () => {
              if (table === accounts) accountUpdates.push(values);
            },
          }),
        }),
        insert: () => ({ values: () => ({ onConflictDoUpdate: async () => {} }) }),
      }));
      const res = await syncOpenFinanceForUser("owner", id, "manual");
      expect(res).toMatchObject({ ok: true, status: "UPDATED" });
      return accountUpdates[0]!;
    };

    // 1) closingDay já configurado (1), dueDay vazio (null), balanceCloseDate null e bills [13/10, 10/11, 10/12] -> preenche dueDay=10 e NÃO zera closingDay
    const upd1 = await runSyncWithCard({
      localClosingDay: 1,
      localDueDay: null,
      creditData: { creditLimit: 10500, availableCreditLimit: 6200, balanceCloseDate: null, balanceDueDate: null },
      bills: [
        { id: "b1", dueDate: "2026-10-13T00:00:00Z", totalAmount: 1393.12, totalAmountCurrencyCode: "BRL" },
        { id: "b2", dueDate: "2026-11-10T00:00:00Z", totalAmount: 1958.25, totalAmountCurrencyCode: "BRL" },
        { id: "b3", dueDate: "2026-12-10T00:00:00Z", totalAmount: 1417.17, totalAmountCurrencyCode: "BRL" },
      ],
    });
    expect(upd1.dueDay).toBe(10);
    expect(upd1).not.toHaveProperty("closingDay");

    // 2) Ambos vazios + balanceCloseDate e balanceDueDate presentes -> preenche ambos
    vi.advanceTimersByTime(SYNC_COOLDOWN_MS + 1000);
    claimed = false;
    const upd2 = await runSyncWithCard({
      localClosingDay: null,
      localDueDay: null,
      creditData: {
        creditLimit: 10500,
        availableCreditLimit: 6200,
        balanceCloseDate: "2027-01-01T00:00:00",
        balanceDueDate: "2027-01-10T00:00:00Z",
      },
    });
    expect(upd2.closingDay).toBe(1);
    expect(upd2.dueDay).toBe(10);

    // 3) Ambos já configurados manualmente -> não sobrescreve
    vi.advanceTimersByTime(SYNC_COOLDOWN_MS + 1000);
    claimed = false;
    const upd3 = await runSyncWithCard({
      localClosingDay: 25,
      localDueDay: 5,
      creditData: {
        creditLimit: 10500,
        availableCreditLimit: 6200,
        balanceCloseDate: "2027-01-01T00:00:00Z",
        balanceDueDate: "2027-01-10T00:00:00Z",
      },
    });
    expect(upd3).not.toHaveProperty("closingDay");
    expect(upd3).not.toHaveProperty("dueDay");
  });
});
