import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  execute: vi.fn(),
}));

vi.mock("@/db", () => ({
  db: {
    execute: mocks.execute,
  },
}));

import {
  buildCumulativeUserGrowth,
  fillDailyCounts,
  fillDailyViews,
  getAdminDashboardMetrics,
} from "./metrics";

describe("admin metrics", () => {
  beforeEach(() => {
    mocks.execute.mockReset();
  });

  it("preenche série diária de 30 dias com zeros para dias vazios", () => {
    const now = new Date("2026-04-10T12:00:00.000Z");
    const counts = fillDailyCounts([{ day: "2026-04-10", count: 5 }], 30, now);
    expect(counts).toHaveLength(30);
    expect(counts[29]).toEqual({ day: "2026-04-10", count: 5 });
    expect(counts[0]).toEqual({ day: "2026-03-12", count: 0 });

    const views = fillDailyViews([{ day: "2026-04-09", views: 42 }], 30, now);
    expect(views).toHaveLength(30);
    expect(views[28]).toEqual({ day: "2026-04-09", views: 42 });
  });

  it("constrói série cumulativa de crescimento de usuários preenchendo lacunas", () => {
    const now = new Date("2026-04-10T12:00:00.000Z");

    expect(buildCumulativeUserGrowth([], now)).toEqual([]);

    const single = buildCumulativeUserGrowth([{ day: "2026-04-10", count: 3 }], now);
    expect(single).toEqual([{ day: "2026-04-10", newUsers: 3, totalUsers: 3 }]);

    const multi = buildCumulativeUserGrowth(
      [
        { day: "2026-04-07", count: 2 },
        { day: "2026-04-09", count: 4 },
      ],
      now,
    );
    expect(multi).toEqual([
      { day: "2026-04-07", newUsers: 2, totalUsers: 2 },
      { day: "2026-04-08", newUsers: 0, totalUsers: 2 },
      { day: "2026-04-09", newUsers: 4, totalUsers: 6 },
      { day: "2026-04-10", newUsers: 0, totalUsers: 6 },
    ]);
  });

  it("limita série de crescimento a 365 dias preservando baseline acumulado", () => {
    const now = new Date("2026-04-10T12:00:00.000Z");
    const timeline = buildCumulativeUserGrowth(
      [
        { day: "2025-01-01", count: 10 },
        { day: "2026-04-09", count: 2 },
      ],
      now,
    );

    expect(timeline).toHaveLength(365);
    expect(timeline[0]).toEqual({ day: "2025-04-11", newUsers: 0, totalUsers: 10 });
    expect(timeline[363]).toEqual({ day: "2026-04-09", newUsers: 2, totalUsers: 12 });
    expect(timeline[364]).toEqual({ day: "2026-04-10", newUsers: 0, totalUsers: 12 });
  });

  it("retorna agregados gerais e trata graciosamente falhas de telemetria", async () => {
    let call = 0;
    mocks.execute.mockImplementation(async () => {
      call += 1;
      switch (call) {
        case 1:
          return [{ total: 100, today: 2, last_7d: 14, last_30d: 45, onboarded: 75 }];
        case 2:
          return [{ profile: "hibrido", count: 60 }, { profile: "manual", count: 40 }];
        case 3:
          return [{ day: "2026-04-10", count: 2 }];
        case 4:
          return [{ total: 1200, last_7d: 180, last_30d: 640 }];
        case 5:
          return [{ origin: "MANUAL", count: 900 }, { origin: "PLUGGY", count: 300 }];
        case 6:
          return [{ day: "2026-04-10", count: 35 }];
        case 7:
          return [
            {
              accounts: 210,
              credit_cards: 90,
              goals: 80,
              budgets: 70,
              debts: 25,
              bills: 110,
              shared_groups: 12,
              import_batches: 33,
              open_finance_active: 18,
              open_finance_error: 2,
              telegram_links: 40,
              push_subscriptions: 55,
              ai_credentials: 15,
            },
          ];
        case 8:
          return [
            { day: "2026-04-08", count: 1 },
            { day: "2026-04-10", count: 2 },
          ];
        case 9:
          return [{ active_7d: 32, active_30d: 68 }];
        case 10:
        case 11:
        case 12:
          // Simula site_access_daily ainda vazio/ausente (3 queries em paralelo)
          throw new Error("relation site_access_daily does not exist");
        case 13:
          return [
            {
              id: "usr_1",
              name: "Alice Silva",
              email: "alice@example.com",
              usage_profile: "hibrido",
              onboarded: true,
              created_at: new Date("2026-04-08T10:00:00.000Z"),
              last_login_at: new Date("2026-04-10T11:30:00.000Z"),
              transactions_count: 14,
              accounts_count: 2,
              has_open_finance: true,
              has_telegram: false,
            },
          ];
        default:
          return [];
      }
    });

    const metrics = await getAdminDashboardMetrics();
    expect(metrics.users.total).toBe(100);
    expect(metrics.users.onboardedPct).toBe(75);
    expect(metrics.users.active7d).toBe(32);
    expect(metrics.users.active30d).toBe(68);
    expect(metrics.users.growthTimeline.length).toBeGreaterThanOrEqual(3);
    expect(metrics.transactions.total).toBe(1200);
    expect(metrics.adoption.openFinanceActive).toBe(18);
    expect(metrics.adoption.openFinanceError).toBe(2);
    expect(metrics.access.today).toBe(0);
    expect(metrics.access.topRoutes30d).toEqual([]);
    expect(metrics.userList.limit).toBe(500);
    expect(metrics.userList.truncated).toBe(true);
    expect(metrics.userList.loadError).toBe(false);
    expect(metrics.userList.items).toEqual([
      {
        id: "usr_1",
        name: "Alice Silva",
        email: "alice@example.com",
        usageProfile: "hibrido",
        onboarded: true,
        createdAt: "2026-04-08T10:00:00.000Z",
        lastLoginAt: "2026-04-10T11:30:00.000Z",
        transactionsCount: 14,
        accountsCount: 2,
        hasOpenFinance: true,
        hasTelegram: false,
      },
    ]);
    const item = metrics.userList.items[0] as unknown as Record<string, unknown>;
    expect(item).not.toHaveProperty("passwordHash");
    expect(item).not.toHaveProperty("password_hash");
    expect(item).not.toHaveProperty("monthlyIncomeCents");
    expect(item).not.toHaveProperty("monthly_income_cents");
    expect(metrics.health.dbOk).toBe(true);
  });

  it("marca loadError=true quando a consulta da listagem de usuários falha", async () => {
    let call = 0;
    mocks.execute.mockImplementation(async () => {
      call += 1;
      switch (call) {
        case 1:
          return [{ total: 10, today: 0, last_7d: 1, last_30d: 5, onboarded: 8 }];
        case 2:
          return [{ profile: "hibrido", count: 10 }];
        case 3:
          return [{ day: "2026-04-10", count: 0 }];
        case 4:
          return [{ total: 50, last_7d: 5, last_30d: 20 }];
        case 5:
          return [{ origin: "MANUAL", count: 50 }];
        case 6:
          return [{ day: "2026-04-10", count: 2 }];
        case 7:
          return [
            {
              accounts: 10,
              credit_cards: 2,
              goals: 1,
              budgets: 1,
              debts: 0,
              bills: 1,
              shared_groups: 0,
              import_batches: 0,
              open_finance_active: 0,
              open_finance_error: 0,
              telegram_links: 0,
              push_subscriptions: 0,
              ai_credentials: 0,
            },
          ];
        case 8:
          return [{ day: "2026-04-01", count: 10 }];
        case 9:
          return [{ active_7d: 2, active_30d: 5 }];
        case 10:
        case 11:
        case 12:
          return [];
        default:
          throw new Error("query failed");
      }
    });

    const metrics = await getAdminDashboardMetrics();
    expect(metrics.userList.items).toEqual([]);
    expect(metrics.userList.loadError).toBe(true);
  });
});
