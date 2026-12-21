import { beforeEach, describe, expect, it, vi } from "vitest";
import { z } from "zod";

const { executeMock } = vi.hoisted(() => ({
  executeMock: vi.fn(),
}));

vi.mock("@/db", () => ({
  db: {
    execute: executeMock,
  },
}));

import {
  buildCumulativeUserGrowth,
  fillDailyCounts,
  getPulseProductSnapshot,
} from "./snapshot";

// Espelho estrito do contrato PulseProductSnapshotV1 (C:\Projetos\mutano-pulse\src\lib\pulse-snapshot.ts).
const strictSnapshotSchema = z
  .object({
    schemaVersion: z.literal(1),
    generatedAt: z.string().min(1).max(64),
    health: z
      .object({
        dbOk: z.boolean(),
        latencyMs: z.number().finite().min(0),
      })
      .strict(),
    kpis: z
      .array(
        z
          .object({
            key: z.string().min(1).max(128),
            label: z.string().min(1).max(200),
            value: z.number().finite(),
            format: z.enum(["number", "percent", "ms", "bytes"]).optional(),
            hint: z.string().max(300).optional(),
          })
          .strict(),
      )
      .max(24)
      .optional(),
    users: z
      .object({
        total: z.number().int().min(0),
        today: z.number().int().min(0),
        last7d: z.number().int().min(0),
        last30d: z.number().int().min(0),
        onboardedPct: z.number().finite().min(0).max(100).optional(),
        active7d: z.number().int().min(0).optional(),
        active30d: z.number().int().min(0).optional(),
        dailyNew30d: z
          .array(
            z
              .object({
                day: z.string().min(1).max(32),
                count: z.number().int().min(0),
              })
              .strict(),
          )
          .max(60),
        growthTimeline: z
          .array(
            z
              .object({
                day: z.string().min(1).max(32),
                newUsers: z.number().int().min(0),
                totalUsers: z.number().int().min(0),
              })
              .strict(),
          )
          .max(400),
        segments: z
          .array(
            z
              .object({
                key: z.string().min(1).max(128),
                label: z.string().min(1).max(200),
                count: z.number().int().min(0),
              })
              .strict(),
          )
          .max(32)
          .optional(),
      })
      .strict()
      .optional(),
    userList: z
      .object({
        items: z
          .array(
            z
              .object({
                id: z.string().min(1).max(128),
                name: z.string().min(1).max(200),
                email: z.string().max(254).optional(),
                segmentKey: z.string().min(1).max(128).optional(),
                segmentLabel: z.string().min(1).max(200).optional(),
                statusKey: z.string().min(1).max(128).optional(),
                statusLabel: z.string().min(1).max(200).optional(),
                activitySummary: z.string().max(300).optional(),
                badges: z
                  .array(
                    z
                      .object({
                        label: z.string().min(1).max(64),
                        tone: z.enum(["info", "accent", "warn", "ok", "neutral"]).optional(),
                      })
                      .strict(),
                  )
                  .max(10)
                  .optional(),
                createdAt: z.string().min(1).max(64),
                lastLoginAt: z.string().min(1).max(64).nullable(),
              })
              .strict(),
          )
          .max(1000),
        limit: z.number().int().min(1).max(1000),
        truncated: z.boolean(),
        loadError: z.boolean(),
      })
      .strict()
      .optional(),
    series: z
      .array(
        z
          .object({
            key: z.string().min(1).max(128),
            title: z.string().min(1).max(200),
            subtitle: z.string().max(300).optional(),
            unit: z.string().max(32).optional(),
            points: z
              .array(
                z
                  .object({
                    day: z.string().min(1).max(32),
                    value: z.number().finite(),
                  })
                  .strict(),
              )
              .max(400),
          })
          .strict(),
      )
      .max(16)
      .optional(),
    breakdowns: z
      .array(
        z
          .object({
            key: z.string().min(1).max(128),
            title: z.string().min(1).max(200),
            subtitle: z.string().max(300).optional(),
            items: z
              .array(
                z
                  .object({
                    label: z.string().min(1).max(200),
                    count: z.number().int().min(0),
                  })
                  .strict(),
              )
              .max(100),
          })
          .strict(),
      )
      .max(16)
      .optional(),
    adoption: z
      .array(
        z
          .object({
            key: z.string().min(1).max(128),
            label: z.string().min(1).max(200),
            value: z.number().finite(),
            tone: z.enum(["default", "ok", "warn", "danger"]).optional(),
          })
          .strict(),
      )
      .max(64)
      .optional(),
  })
  .strict();

function mockSnapshotQueries(options?: { openFinanceError?: number; failUserList?: boolean }) {
  const openFinanceError = options?.openFinanceError ?? 1;
  const responses: unknown[] = [
    // 1. userSummaryRows
    [{ total: 12, today: 1, last_7d: 4, last_30d: 9, onboarded: 9 }],
    // 2. usageProfileRows
    [
      { profile: "integracao_total", count: 5 },
      { profile: "hibrido", count: 4 },
      { profile: "manual", count: 3 },
    ],
    // 3. dailyNewUsersRows
    [{ day: "2026-12-20", count: 2 }],
    // 4. txSummaryRows
    [{ total: 340, last_7d: 42, last_30d: 180 }],
    // 5. txOriginRows
    [
      { origin: "MANUAL", count: 200 },
      { origin: "PLUGGY", count: 140 },
    ],
    // 6. dailyTxRows
    [{ day: "2026-12-20", count: 15 }],
    // 7. adoptionRows
    [
      {
        accounts: 20,
        credit_cards: 6,
        goals: 8,
        budgets: 11,
        debts: 3,
        bills: 14,
        shared_groups: 2,
        import_batches: 5,
        open_finance_active: 4,
        open_finance_error: openFinanceError,
        telegram_links: 7,
        push_subscriptions: 9,
        ai_credentials: 2,
      },
    ],
    // 8. growthRows
    [
      { day: "2026-12-01", count: 10 },
      { day: "2026-12-20", count: 2 },
    ],
    // 9. activeRows
    [{ active_7d: 6, active_30d: 10 }],
  ];

  let idx = 0;
  executeMock.mockImplementation(async () => {
    const currentIdx = idx++;
    if (currentIdx < responses.length) {
      return responses[currentIdx];
    }
    if (options?.failUserList) {
      throw new Error("query_failed");
    }
    return [
      {
        id: "usr_1",
        name: "Ana Silva",
        email: "ana@example.com",
        usage_profile: "integracao_total",
        onboarded: true,
        created_at: new Date("2026-12-20T10:00:00Z"),
        last_login_at: new Date("2026-12-21T12:00:00Z"),
        transactions_count: 14,
        accounts_count: 2,
        has_open_finance: true,
        has_telegram: true,
      },
    ];
  });
}

describe("pulse snapshot helpers", () => {
  beforeEach(() => {
    executeMock.mockReset();
  });

  it("preenche 30 dias UTC com zeros mantendo ordem crescente", () => {
    const now = new Date("2026-12-21T12:00:00Z");
    const filled = fillDailyCounts([{ day: "2026-12-21", count: 4 }], 30, now);

    expect(filled).toHaveLength(30);
    expect(filled[0]).toEqual({ day: "2026-11-22", count: 0 });
    expect(filled[29]).toEqual({ day: "2026-12-21", count: 4 });
  });

  it("constroi growthTimeline cumulativo limitado a 365 dias preservando baseline", () => {
    const now = new Date("2026-12-21T12:00:00Z");
    const timeline = buildCumulativeUserGrowth(
      [
        { day: "2025-10-01", count: 7 },
        { day: "2026-12-20", count: 3 },
      ],
      now,
    );

    expect(timeline).toHaveLength(365);
    expect(timeline[0]).toEqual({ day: "2025-12-22", newUsers: 0, totalUsers: 7 });
    expect(timeline[timeline.length - 2]).toEqual({
      day: "2026-12-20",
      newUsers: 3,
      totalUsers: 10,
    });
    expect(timeline[timeline.length - 1]).toEqual({
      day: "2026-12-21",
      newUsers: 0,
      totalUsers: 10,
    });
  });

  it("retorna PulseProductSnapshotV1 estrito sem passwordHash, saldos ou rendas", async () => {
    mockSnapshotQueries({ openFinanceError: 2 });

    const snapshot = await getPulseProductSnapshot();
    const validated = strictSnapshotSchema.parse(snapshot);

    expect(validated.schemaVersion).toBe(1);
    expect(validated.health.dbOk).toBe(true);
    expect(validated.kpis).toEqual([
      {
        key: "transactions",
        label: "Transações registradas",
        value: 340,
        format: "number",
        hint: "7d: 42 · 30d: 180",
      },
    ]);
    expect(validated.users?.segments).toEqual([
      { key: "integracao_total", label: "Integração total", count: 5 },
      { key: "hibrido", label: "Híbrido", count: 4 },
      { key: "manual", label: "Manual", count: 3 },
    ]);
    expect(validated.users?.dailyNew30d).toHaveLength(30);
    expect(validated.userList?.items[0]).toMatchObject({
      id: "usr_1",
      name: "Ana Silva",
      email: "ana@example.com",
      segmentKey: "integracao_total",
      segmentLabel: "Integração total",
      statusKey: "onboarded",
      statusLabel: "Onboarded",
      activitySummary: "14 tx · 2 contas",
      badges: [
        { label: "Pluggy", tone: "info" },
        { label: "Telegram", tone: "accent" },
      ],
    });

    const serialized = JSON.stringify(validated);
    expect(serialized).not.toContain("passwordHash");
    expect(serialized).not.toContain("password_hash");
    expect(serialized).not.toContain("monthlyIncomeCents");
    expect(serialized).not.toContain("openingBalanceCents");

    const openFinanceErrItem = validated.adoption?.find((a) => a.key === "openFinanceError");
    expect(openFinanceErrItem?.tone).toBe("danger");
    expect(validated.adoption).toHaveLength(13);
  });

  it("marca openFinanceError com tone ok quando valor e zero e sinaliza loadError se userList falhar", async () => {
    mockSnapshotQueries({ openFinanceError: 0, failUserList: true });

    const snapshot = await getPulseProductSnapshot();
    const validated = strictSnapshotSchema.parse(snapshot);

    const openFinanceErrItem = validated.adoption?.find((a) => a.key === "openFinanceError");
    expect(openFinanceErrItem?.tone).toBe("ok");
    expect(validated.userList?.loadError).toBe(true);
    expect(validated.userList?.items).toEqual([]);
  });
});
