import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { PgDialect } from "drizzle-orm/pg-core";
import type { SQL } from "drizzle-orm";
const mocks = vi.hoisted(() => ({ restriction: vi.fn(), select: vi.fn(), update: vi.fn(), transaction: vi.fn(), auth: vi.fn(), item: vi.fn(), itemStatus: vi.fn(), remote: vi.fn(), remoteTx: vi.fn(), dispatch: vi.fn() }));
vi.mock("@/db", () => ({ db: { select: mocks.select, update: mocks.update, transaction: mocks.transaction } }));
vi.mock("@/server/usage-profile", () => ({ getProfileRestriction: mocks.restriction }));
vi.mock("./crypto", () => ({ decryptSecret: () => "test-value" }));
vi.mock("./client", async importOriginal => ({ ...await importOriginal<typeof import("./client")>(), authenticatePluggy: mocks.auth, getPluggyItem: mocks.item, getPluggyItemStatus: mocks.itemStatus, getPluggyAccounts: mocks.remote, getPluggyTransactions: mocks.remoteTx, getPluggyBills: async () => [] }));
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
  mocks.itemStatus.mockResolvedValue({ status: "UPDATED", executionStatus: "SUCCESS" }); mocks.remote.mockResolvedValue([]);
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
});
