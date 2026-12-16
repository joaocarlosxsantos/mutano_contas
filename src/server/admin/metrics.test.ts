import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  execute: vi.fn(),
}));

vi.mock("@/db", () => ({
  db: {
    execute: mocks.execute,
  },
}));

import { fillDailyCounts, fillDailyViews, getAdminDashboardMetrics } from "./metrics";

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
          return [{ active_7d: 32, active_30d: 68 }];
        default:
          // Simula site_access_daily ainda vazio/ausente
          throw new Error("relation site_access_daily does not exist");
      }
    });

    const metrics = await getAdminDashboardMetrics();
    expect(metrics.users.total).toBe(100);
    expect(metrics.users.onboardedPct).toBe(75);
    expect(metrics.users.active7d).toBe(32);
    expect(metrics.users.active30d).toBe(68);
    expect(metrics.transactions.total).toBe(1200);
    expect(metrics.adoption.openFinanceActive).toBe(18);
    expect(metrics.adoption.openFinanceError).toBe(2);
    expect(metrics.access.today).toBe(0);
    expect(metrics.access.topRoutes30d).toEqual([]);
    expect(metrics.health.dbOk).toBe(true);
  });
});
