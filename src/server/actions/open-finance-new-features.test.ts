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
  getPluggyAccountBalance: vi.fn(),
  getPluggyLoans: vi.fn(),
  getPluggyItem: vi.fn(),
  getPluggyItemResources: vi.fn(),
  checkRateLimit: vi.fn(),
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

vi.mock("@/lib/rate-limit", () => ({
  checkRateLimit: mocks.checkRateLimit,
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
    getPluggyAccountBalance: mocks.getPluggyAccountBalance,
    getPluggyLoans: mocks.getPluggyLoans,
    getPluggyItem: mocks.getPluggyItem,
    getPluggyItemResources: mocks.getPluggyItemResources,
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

import { PluggyHttpError } from "@/server/open-finance/client";
import {
  getOpenFinanceSetup,
  importPluggyLoans,
  listPluggyLoansForImport,
  refreshOpenFinanceAccountBalance,
} from "./open-finance";

const VALID_ACCOUNT_ID = "acc12345678901234567890123";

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
  mocks.checkRateLimit.mockReturnValue({ allowed: true });
  mocks.resolvePluggyApiKey.mockResolvedValue("api-key-1");
});

afterEach(() => {
  vi.clearAllMocks();
});

describe("refreshOpenFinanceAccountBalance", () => {
  it("atualiza bankBalanceCents e bankBalanceAt para conta corrente integrada", async () => {
    mocks.dbAccounts = [{
      id: VALID_ACCOUNT_ID,
      type: "CHECKING",
      financeMode: "integracao",
      externalAccountId: "ext-acc-1",
      externalConnectionId: "conn-1",
    }];
    mocks.getPluggyAccountBalance.mockResolvedValue({
      balance: 2540.75,
      currencyCode: "BRL",
      updateDateTime: "2026-12-16T15:00:00.000Z",
    });

    const res = await refreshOpenFinanceAccountBalance({ accountId: VALID_ACCOUNT_ID });
    expect(res).toMatchObject({ ok: true, bankBalanceCents: 254075 });
    expect(mocks.updatedAccounts).toHaveLength(1);
    expect(mocks.updatedAccounts[0]).toMatchObject({ bankBalanceCents: 254075 });
    expect(mocks.revalidatePath).toHaveBeenCalledWith("/contas");
    expect(mocks.revalidatePath).toHaveBeenCalledWith("/painel");
  });

  it("bloqueia cartão de crédito, investimentos, conta manual ou conta de outro usuário", async () => {
    mocks.dbAccounts = [];
    expect(await refreshOpenFinanceAccountBalance({ accountId: VALID_ACCOUNT_ID })).toMatchObject({ error: expect.any(String) });

    mocks.dbAccounts = [{ id: VALID_ACCOUNT_ID, type: "CREDIT_CARD", financeMode: "integracao", externalAccountId: "ext-1" }];
    expect(await refreshOpenFinanceAccountBalance({ accountId: VALID_ACCOUNT_ID })).toMatchObject({ error: expect.stringContaining("contas bancárias") });

    mocks.dbAccounts = [{ id: VALID_ACCOUNT_ID, type: "INVESTMENT", financeMode: "integracao", externalAccountId: "investments:conn-1" }];
    expect(await refreshOpenFinanceAccountBalance({ accountId: VALID_ACCOUNT_ID })).toMatchObject({ error: expect.stringContaining("contas bancárias") });
    expect(mocks.getPluggyAccountBalance).not.toHaveBeenCalled();
  });

  it("aplica cooldown de 60s e rejeita moeda diferente de BRL", async () => {
    mocks.dbAccounts = [{ id: VALID_ACCOUNT_ID, type: "SAVINGS", financeMode: "integracao", externalAccountId: "ext-1" }];
    mocks.checkRateLimit.mockReturnValueOnce({ allowed: false });
    const limited = await refreshOpenFinanceAccountBalance({ accountId: VALID_ACCOUNT_ID });
    expect(limited).toMatchObject({ error: expect.stringContaining("1 minuto") });

    mocks.checkRateLimit.mockReturnValueOnce({ allowed: true });
    mocks.getPluggyAccountBalance.mockResolvedValueOnce({
      balance: 100,
      currencyCode: "USD",
      updateDateTime: "2026-12-16T15:00:00.000Z",
    });
    const usd = await refreshOpenFinanceAccountBalance({ accountId: VALID_ACCOUNT_ID });
    expect(usd).toMatchObject({ error: expect.stringContaining("BRL") });
    expect(mocks.updatedAccounts).toHaveLength(0);
  });

  it("não marca conexão com erro em falhas temporárias, mas marca em BALANCE_CONSENT_ERROR", async () => {
    mocks.dbAccounts = [{
      id: VALID_ACCOUNT_ID,
      type: "CHECKING",
      financeMode: "integracao",
      externalAccountId: "ext-1",
      externalConnectionId: "conn-1",
    }];

    mocks.getPluggyAccountBalance.mockRejectedValueOnce(
      new PluggyHttpError(503, "BALANCE_INSTITUTION_RATE_LIMITED", "rate limit", "/accounts/:id/balance"),
    );
    await refreshOpenFinanceAccountBalance({ accountId: VALID_ACCOUNT_ID });
    expect(mocks.updatedConnections).toHaveLength(0);

    mocks.getPluggyAccountBalance.mockRejectedValueOnce(
      new PluggyHttpError(403, "BALANCE_CONSENT_ERROR", "no consent", "/accounts/:id/balance"),
    );
    const consentErr = await refreshOpenFinanceAccountBalance({ accountId: VALID_ACCOUNT_ID });
    expect(consentErr).toMatchObject({ error: expect.stringContaining("Reconecte") });
    expect(mocks.updatedConnections).toEqual([{ status: "LOGIN_ERROR", lastErrorCode: "BALANCE_CONSENT_ERROR" }]);
  });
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
