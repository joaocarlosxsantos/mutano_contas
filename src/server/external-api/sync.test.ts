import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  select: vi.fn(),
  syncOpenFinanceForUser: vi.fn(),
}));

vi.mock("@/db", () => ({
  db: {
    select: mocks.select,
  },
}));

vi.mock("@/server/open-finance/sync", () => ({
  syncOpenFinanceForUser: mocks.syncOpenFinanceForUser,
}));

import { syncUserOpenFinance, tryAutoSyncForSummary } from "./sync";

function mockConnections(rows: Array<{ id: string; label: string | null }>) {
  const orderBy = vi.fn().mockResolvedValue(rows);
  const where = vi.fn().mockReturnValue({ orderBy });
  const from = vi.fn().mockReturnValue({ where });
  mocks.select.mockReturnValueOnce({ from });
}

describe("external-api sync", () => {
  beforeEach(() => {
    vi.resetAllMocks();
  });

  it("aggregates synced, skipped, and error connections without leaking secrets", async () => {
    mockConnections([
      { id: "conn_1", label: "Nubank" },
      { id: "conn_2", label: "Itaú" },
      { id: "conn_3", label: "Inter" },
    ]);

    mocks.syncOpenFinanceForUser
      .mockResolvedValueOnce({ ok: true, imported: 4 })
      .mockResolvedValueOnce({ skipped: true, error: "Aguarde pelo menos 5 minutos entre sincronizações." })
      .mockRejectedValueOnce(new Error("APP_ENCRYPTION_KEY=supersecret"));

    const res = await syncUserOpenFinance("user_1");
    expect(res.ok).toBe(true);
    expect(res.synced).toBe(true);
    expect(res.skippedCount).toBe(1);
    expect(res.errorCount).toBe(1);
    expect(res.connections).toEqual([
      { connectionId: "conn_1", label: "Nubank", status: "SYNCED", skipped: false, imported: 4 },
      {
        connectionId: "conn_2",
        label: "Itaú",
        status: "SKIPPED",
        skipped: true,
        imported: 0,
        error: "Aguarde pelo menos 5 minutos entre sincronizações.",
      },
      {
        connectionId: "conn_3",
        label: "Inter",
        status: "ERROR",
        skipped: false,
        imported: 0,
        error: "Não foi possível concluir a sincronização desta conexão.",
      },
    ]);
    expect(JSON.stringify(res)).not.toContain("supersecret");
    expect(mocks.syncOpenFinanceForUser).toHaveBeenCalledWith("user_1", "conn_1", "auto", {
      revalidate: expect.any(Function),
    });
  });

  it("tryAutoSyncForSummary falls back safely on unexpected DB error", async () => {
    mocks.select.mockImplementationOnce(() => {
      throw new Error("db secret crash");
    });

    const res = await tryAutoSyncForSummary("user_1");
    expect(res).toEqual({
      attempted: true,
      synced: false,
      error: "Não foi possível sincronizar Open Finance.",
    });
  });
});
