import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { accounts, debts, openFinanceConnections } from "@/db/schema";

const mocks = vi.hoisted(() => ({
  userId: "user-owner-1",
  profile: "integracao_total" as "integracao_total" | "hibrido" | "manual",
  dbAccounts: [] as Array<Record<string, unknown>>,
  dbConnections: [] as Array<Record<string, unknown>>,
  dbDebts: [] as Array<Record<string, unknown>>,
  dbCredentials: [{ clientIdEnvelope: "enc-id", updatedAt: new Date("2026-01-01") }] as Array<Record<string, unknown>>,
  updatedAccounts: [] as Array<Record<string, unknown>>,
  updatedConnections: [] as Array<Record<string, unknown>>,
  insertedDebts: [] as Array<Record<string, unknown>>,
  revalidatePath: vi.fn(),
  resolvePluggyApiKey: vi.fn(),
  getPluggyLoans: vi.fn(),
  getPluggyItem: vi.fn(),
  getPluggyItemResources: vi.fn(),
  triggerPluggyItemUpdate: vi.fn(),
}));

vi.mock("@/lib/auth", () => ({
  requireUserId: vi.fn().mockImplementation(() => Promise.resolve(mocks.userId)),
}));

vi.mock("@/server/usage-profile", async () => {
  const { profileRestriction } = await import("@/lib/usage-profile");
  return {
    getProfileRestriction: async (_userId: string, capability: "manual-entry" | "integration") =>
      profileRestriction(mocks.profile, capability),
  };
});

vi.mock("next/cache", () => ({
  revalidatePath: mocks.revalidatePath,
}));

vi.mock("@/lib/i18n/server", () => ({
  getLocale: vi.fn().mockResolvedValue("pt-BR"),
}));

vi.mock("@/server/open-finance/crypto", () => ({
  decryptSecret: (val: string) => val.replace(/^enc:/, ""),
  encryptSecret: (val: string) => `enc:${val}`,
  secretFingerprint: (val: string) => `hash:${val}`,
}));

vi.mock("@/server/open-finance/sync", () => ({
  resolvePluggyApiKey: mocks.resolvePluggyApiKey,
  safeError: (err: unknown) => (err instanceof Error ? err.message : "Erro"),
  syncOpenFinanceForUser: vi.fn(),
}));

vi.mock("@/server/open-finance/client", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/server/open-finance/client")>();
  return {
    ...actual,
    getPluggyLoans: mocks.getPluggyLoans,
    getPluggyItem: mocks.getPluggyItem,
    getPluggyItemResources: mocks.getPluggyItemResources,
    triggerPluggyItemUpdate: mocks.triggerPluggyItemUpdate,
  };
});

vi.mock("@/db", () => ({
  db: {
    select: vi.fn().mockImplementation(() => ({
      from: vi.fn().mockImplementation((table) => {
        const whereResult = (rows: unknown[]) => ({
          limit: vi.fn().mockResolvedValue(rows),
          then: (resolve: (value: unknown[]) => unknown) => Promise.resolve(rows).then(resolve),
        });
        return {
          where: vi.fn().mockImplementation(() => {
            if (table === accounts) return whereResult(mocks.dbAccounts);
            if (table === openFinanceConnections) return whereResult(mocks.dbConnections);
            if (table === debts) return whereResult(mocks.dbDebts);
            return whereResult(mocks.dbCredentials);
          }),
        };
      }),
    })),
    update: vi.fn().mockImplementation((table) => ({
      set: vi.fn().mockImplementation((patch) => ({
        where: vi.fn().mockImplementation(async () => {
          if (table === accounts) mocks.updatedAccounts.push(patch);
          if (table === openFinanceConnections) mocks.updatedConnections.push(patch);
        }),
      })),
    })),
    insert: vi.fn().mockImplementation((table) => ({
      values: vi.fn().mockImplementation(async (rows) => {
        if (table === debts) {
          const list = Array.isArray(rows) ? rows : [rows];
          mocks.insertedDebts.push(...list);
        }
      }),
    })),
  },
}));

import {
  getOpenFinanceSetup,
  importPluggyLoans,
  listPluggyLoansForImport,
  triggerPluggyConnectionRefresh,
} from "./open-finance";
import { PluggyHttpError } from "@/server/open-finance/client";

beforeEach(() => {
  mocks.userId = "user-owner-1";
  mocks.profile = "integracao_total";
  mocks.dbAccounts = [];
  mocks.dbConnections = [];
  mocks.dbDebts = [];
  mocks.dbCredentials = [{ clientIdEnvelope: "enc-id", updatedAt: new Date("2026-01-01") }];
  mocks.updatedAccounts = [];
  mocks.updatedConnections = [];
  mocks.insertedDebts = [];
  mocks.resolvePluggyApiKey.mockResolvedValue("api-key-1");
});

afterEach(() => {
  vi.clearAllMocks();
});

describe("listPluggyLoansForImport e importPluggyLoans", () => {
  it("tolera erro parcial de uma conexão e marca empréstimos já existentes", async () => {
    mocks.dbConnections = [
      { id: "c1", itemIdEnvelope: "enc:item-1", label: "Banco A" },
      { id: "c2", itemIdEnvelope: "enc:item-2", label: "Banco B" },
    ];
    mocks.dbDebts = [{ name: "Credito Pessoal", balanceCents: 100000 }];
    mocks.getPluggyLoans
      .mockResolvedValueOnce([
        { id: "l1", productName: "Crédito Pessoal", currencyCode: "BRL", payments: { contractOutstandingBalance: 1000 } },
        { id: "l2", productName: "Financiamento Auto", type: "VEHICLE_FINANCING", currencyCode: "BRL", payments: { contractOutstandingBalance: 25000 } },
      ])
      .mockRejectedValueOnce(new Error("timeout"));

    const res = await listPluggyLoansForImport();
    expect(res.partialErrors).toBe(1);
    expect(res.loans).toHaveLength(2);
    expect(res.loans?.[0]?.alreadyExists).toBe(true);
    expect(res.loans?.[1]?.alreadyExists).toBe(false);
  });

  it("valida entrada e insere dívidas com userId do usuário autenticado", async () => {
    const invalid = await importPluggyLoans([{ name: "X", kind: "PERSONAL_LOAN", balanceCents: 0, monthlyRateBps: 0, minimumPaymentCents: 0, dueDay: 10 }]);
    expect(invalid).toMatchObject({ error: expect.any(String) });

    const valid = await importPluggyLoans([
      {
        name: "Financiamento Auto",
        creditor: "Banco A",
        kind: "FINANCING",
        balanceCents: 2500000,
        monthlyRateBps: 150,
        minimumPaymentCents: 80000,
        dueDay: 12,
      },
    ]);
    expect(valid).toEqual({ ok: true, imported: 1 });
    expect(mocks.insertedDebts).toHaveLength(1);
    expect(mocks.insertedDebts[0]).toMatchObject({
      userId: "user-owner-1",
      name: "Financiamento Auto",
      balanceCents: 2500000,
    });
    expect(mocks.revalidatePath).toHaveBeenCalledWith("/dividas");
    expect(mocks.revalidatePath).toHaveBeenCalledWith("/painel");
  });
});

describe("getOpenFinanceSetup pendingResourceTypes", () => {
  it("busca recursos pendentes apenas quando hasResourcesPendingAuthorization é true", async () => {
    mocks.dbConnections = [
      { id: "c1", itemIdEnvelope: "enc:item-1", label: "Banco A", status: "UPDATED", lastErrorCode: null, lastAttemptAt: null, lastSyncedAt: null, importFromDate: new Date() },
      { id: "c2", itemIdEnvelope: "enc:item-2", label: "Banco B", status: "UPDATED", lastErrorCode: null, lastAttemptAt: null, lastSyncedAt: null, importFromDate: new Date() },
    ];
    mocks.getPluggyItem
      .mockResolvedValueOnce({ id: "item-1", status: "UPDATED", executionStatus: "SUCCESS", consentExpiresAt: null, hasResourcesPendingAuthorization: true, resourcesCollectedAt: null, errorCode: null })
      .mockResolvedValueOnce({ id: "item-2", status: "UPDATED", executionStatus: "SUCCESS", consentExpiresAt: null, hasResourcesPendingAuthorization: false, resourcesCollectedAt: null, errorCode: null });
    mocks.getPluggyItemResources.mockResolvedValueOnce([
      { type: "LOAN", status: "PENDING_AUTHORISATION" },
      { type: "LOAN", status: "PENDING_AUTHORISATION" },
      { type: "INVESTMENT", status: "PENDING_AUTHORISATION" },
    ]);

    const setup = await getOpenFinanceSetup();
    expect(mocks.getPluggyItemResources).toHaveBeenCalledTimes(1);
    expect(mocks.getPluggyItemResources).toHaveBeenCalledWith("api-key-1", "item-1", "PENDING_AUTHORISATION");
    expect(setup.connections[0]?.pendingResourceTypes).toEqual(["LOAN", "INVESTMENT"]);
    expect(setup.connections[1]?.pendingResourceTypes).toEqual([]);
  });
});

describe("triggerPluggyConnectionRefresh", () => {
  it("solicita atualização na Pluggy com sucesso e retorna status UPDATING", async () => {
    const connId = "a0000000000000000000000001";
    mocks.dbConnections = [{ id: connId, itemIdEnvelope: "enc:item-secret-1" }];
    mocks.triggerPluggyItemUpdate.mockResolvedValueOnce({
      id: "item-secret-1",
      status: "UPDATING",
      executionStatus: "CREATED",
      lastUpdatedAt: "2026-12-18T14:00:00.000Z",
      nextAutoSyncAt: null,
      autoSyncDisabled: false,
    });

    const res = await triggerPluggyConnectionRefresh({ connectionId: connId });
    expect(mocks.triggerPluggyItemUpdate).toHaveBeenCalledWith("api-key-1", "item-secret-1");
    expect(res).toMatchObject({
      ok: true,
      status: "UPDATING",
      executionStatus: "CREATED",
      lastUpdatedAt: "2026-12-18T14:00:00.000Z",
      nextAutoSyncAt: null,
    });
    expect((res as { message: string }).message).toContain("UPDATING");
  });

  it("bloqueia perfil manual", async () => {
    mocks.profile = "manual";
    const res = await triggerPluggyConnectionRefresh({ connectionId: "a0000000000000000000000002" });
    expect(res).toMatchObject({ error: expect.any(String) });
    expect(mocks.triggerPluggyItemUpdate).not.toHaveBeenCalled();
  });

  it("bloqueia acesso IDOR quando conexão não pertence ao usuário ou não existe", async () => {
    mocks.dbConnections = [];
    const res = await triggerPluggyConnectionRefresh("a0000000000000000000000003");
    expect(res).toEqual({ error: "Conexão não encontrada." });
    expect(mocks.triggerPluggyItemUpdate).not.toHaveBeenCalled();
  });

  it("aplica rate limit de 1 hora por conexão", async () => {
    const connId = "a0000000000000000000000004";
    mocks.dbConnections = [{ id: connId, itemIdEnvelope: "enc:item-rl" }];
    mocks.triggerPluggyItemUpdate.mockResolvedValueOnce({
      id: "item-rl",
      status: "UPDATING",
      executionStatus: null,
      lastUpdatedAt: null,
      nextAutoSyncAt: null,
      autoSyncDisabled: null,
    });

    const first = await triggerPluggyConnectionRefresh({ connectionId: connId });
    expect(first).toMatchObject({ ok: true });

    const second = await triggerPluggyConnectionRefresh({ connectionId: connId });
    expect(second).toEqual({
      error: "Aguarde 1 hora antes de solicitar outra atualização na Pluggy.",
    });
    expect(mocks.triggerPluggyItemUpdate).toHaveBeenCalledTimes(1);
  });

  it("retorna erro sanitizado em PluggyHttpError sem expor itemId ou apiKey", async () => {
    const connId = "a0000000000000000000000005";
    mocks.dbConnections = [{ id: connId, itemIdEnvelope: "enc:secret-item-id-99" }];
    mocks.triggerPluggyItemUpdate.mockRejectedValueOnce(
      new PluggyHttpError(400, "ITEM_UPDATE_BLOCKED", "Proxy item [redacted] cannot be updated", "/items/:id"),
    );

    const res = await triggerPluggyConnectionRefresh({ connectionId: connId });
    expect(res).toEqual({
      error: expect.any(String),
      httpStatus: 400,
      code: "ITEM_UPDATE_BLOCKED",
      providerMessage: "Proxy item [redacted] cannot be updated",
    });
    const serialized = JSON.stringify(res);
    expect(serialized).not.toContain("secret-item-id-99");
    expect(serialized).not.toContain("api-key-1");
  });
});
