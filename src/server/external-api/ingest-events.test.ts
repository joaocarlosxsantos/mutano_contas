import { beforeEach, describe, expect, it, vi } from "vitest";
import { MAX_CENTS } from "@/lib/money";

type StoredRow = {
  id: string;
  userId: string;
  outcome: string;
  reason: string | null;
  matchedBy: string | null;
  merchant: string | null;
  cardName: string | null;
  amountCents: number | null;
  accountId: string | null;
  accountName: string | null;
  transactionId: string | null;
  createdAt: Date;
};

const state = vi.hoisted(() => ({
  rows: [] as StoredRow[],
  nextId: 1,
  failInsert: false,
  failSelect: false,
  lastDeletedIds: [] as string[],
}));

vi.mock("drizzle-orm", () => ({
  eq: (col: unknown, val: unknown) => ({ op: "eq", col, val }),
  desc: (col: unknown) => ({ op: "desc", col }),
  inArray: (col: unknown, vals: unknown[]) => ({ op: "inArray", col, vals }),
  and: (...conds: unknown[]) => ({ op: "and", conds }),
}));

vi.mock("@/db/schema", () => ({
  externalIngestEvents: {
    id: "id",
    userId: "user_id",
    outcome: "outcome",
    reason: "reason",
    matchedBy: "matched_by",
    merchant: "merchant",
    cardName: "card_name",
    amountCents: "amount_cents",
    accountId: "account_id",
    accountName: "account_name",
    transactionId: "transaction_id",
    createdAt: "created_at",
  },
}));

function extractUserId(cond: unknown): string | null {
  if (!cond || typeof cond !== "object") return null;
  const c = cond as { op?: string; col?: string; val?: unknown; conds?: unknown[] };
  if (c.op === "eq" && c.col === "user_id" && typeof c.val === "string") return c.val;
  if (c.op === "and" && Array.isArray(c.conds)) {
    for (const sub of c.conds) {
      const found = extractUserId(sub);
      if (found) return found;
    }
  }
  return null;
}

function extractInArrayIds(cond: unknown): string[] {
  if (!cond || typeof cond !== "object") return [];
  const c = cond as { op?: string; col?: string; vals?: unknown[]; conds?: unknown[] };
  if (c.op === "inArray" && c.col === "id" && Array.isArray(c.vals)) {
    return c.vals as string[];
  }
  if (c.op === "and" && Array.isArray(c.conds)) {
    for (const sub of c.conds) {
      const found = extractInArrayIds(sub);
      if (found.length > 0) return found;
    }
  }
  return [];
}

vi.mock("@/db", () => ({
  db: {
    insert: () => ({
      values: async (vals: Omit<StoredRow, "id" | "createdAt">) => {
        if (state.failInsert) throw new Error("db insert failed");
        const id = `evt_${String(state.nextId++).padStart(4, "0")}`;
        const createdAt = new Date(Date.UTC(2026, 11, 18, 12, 0, state.nextId));
        state.rows.push({
          id,
          userId: vals.userId,
          outcome: vals.outcome,
          reason: vals.reason ?? null,
          matchedBy: vals.matchedBy ?? null,
          merchant: vals.merchant ?? null,
          cardName: vals.cardName ?? null,
          amountCents: vals.amountCents ?? null,
          accountId: vals.accountId ?? null,
          accountName: vals.accountName ?? null,
          transactionId: vals.transactionId ?? null,
          createdAt,
        });
      },
    }),
    select: () => ({
      from: () => ({
        where: (cond: unknown) => {
          const userId = extractUserId(cond);
          const getSorted = () =>
            state.rows
              .filter((r) => (userId ? r.userId === userId : true))
              .sort((a, b) => {
                const diff = b.createdAt.getTime() - a.createdAt.getTime();
                return diff !== 0 ? diff : b.id.localeCompare(a.id);
              });

          return {
            orderBy: () => {
              const exec = async (limitCount?: number) => {
                if (state.failSelect) throw new Error("db select failed");
                const sorted = getSorted();
                return typeof limitCount === "number" ? sorted.slice(0, limitCount) : sorted;
              };
              return {
                limit: (n: number) => exec(n),
                then: (
                  resolve: (v: StoredRow[]) => void,
                  reject: (e: unknown) => void,
                ) => exec().then(resolve, reject),
              };
            },
          };
        },
      }),
    }),
    delete: () => ({
      where: async (cond: unknown) => {
        const userId = extractUserId(cond);
        const ids = new Set(extractInArrayIds(cond));
        state.lastDeletedIds = [...ids];
        state.rows = state.rows.filter(
          (r) => !(r.userId === userId && ids.has(r.id)),
        );
      },
    }),
  },
}));

import {
  getRecentExternalIngestEvents,
  MAX_STORED_INGEST_EVENTS_PER_USER,
  recordExternalIngestEvent,
} from "./ingest-events";

describe("ingest-events", () => {
  beforeEach(() => {
    state.rows = [];
    state.nextId = 1;
    state.failInsert = false;
    state.failSelect = false;
    state.lastDeletedIds = [];
  });

  it("sanitiza e trunca textos em 120 caracteres e valida amountCents", async () => {
    const longMerchant = "A".repeat(150);
    await recordExternalIngestEvent({
      userId: "user_1",
      outcome: "created",
      merchant: `  Padaria\n\tCentral  ${longMerchant} `,
      cardName: "   ",
      accountName: "Itaú\u0000 Black",
      amountCents: 4590,
    });

    await recordExternalIngestEvent({
      userId: "user_1",
      outcome: "invalid_payload",
      merchant: "Café",
      amountCents: MAX_CENTS + 1,
    });

    await recordExternalIngestEvent({
      userId: "user_1",
      outcome: "invalid_payload",
      merchant: "Mercado",
      amountCents: 0,
    });

    expect(state.rows).toHaveLength(3);
    expect(state.rows[0]?.merchant?.length).toBe(120);
    expect(state.rows[0]?.merchant).toMatch(/^Padaria Central A+$/);
    expect(state.rows[0]?.cardName).toBeNull();
    expect(state.rows[0]?.accountName).toBe("Itaú Black");
    expect(state.rows[0]?.amountCents).toBe(4590);

    expect(state.rows[1]?.amountCents).toBeNull();
    expect(state.rows[2]?.amountCents).toBeNull();
  });

  it("é best-effort e não lança erro quando o banco falha ao gravar", async () => {
    state.failInsert = true;
    await expect(
      recordExternalIngestEvent({
        userId: "user_1",
        outcome: "created",
        merchant: "Padaria",
        amountCents: 1200,
      }),
    ).resolves.toBeUndefined();
  });

  it("poda registros excedentes mantendo apenas os 30 mais recentes por usuário", async () => {
    for (let i = 1; i <= 32; i++) {
      await recordExternalIngestEvent({
        userId: "user_1",
        outcome: "created",
        merchant: `Compra ${i}`,
        amountCents: 100 * i,
      });
    }
    await recordExternalIngestEvent({
      userId: "user_2",
      outcome: "created",
      merchant: "Outro usuário",
      amountCents: 500,
    });

    const user1Rows = state.rows.filter((r) => r.userId === "user_1");
    const user2Rows = state.rows.filter((r) => r.userId === "user_2");

    expect(user1Rows).toHaveLength(MAX_STORED_INGEST_EVENTS_PER_USER);
    expect(user2Rows).toHaveLength(1);
    expect(user1Rows.some((r) => r.merchant === "Compra 1")).toBe(false);
    expect(user1Rows.some((r) => r.merchant === "Compra 2")).toBe(false);
    expect(user1Rows.some((r) => r.merchant === "Compra 32")).toBe(true);
  });

  it("lê apenas eventos do usuário solicitado com createdAt em ISO", async () => {
    await recordExternalIngestEvent({
      userId: "user_1",
      outcome: "created",
      merchant: "U1 Compra",
      amountCents: 2500,
      transactionId: "tx_1",
    });
    await recordExternalIngestEvent({
      userId: "user_2",
      outcome: "ignored",
      reason: "unmatched_card",
      merchant: "U2 Compra",
      amountCents: 9900,
    });

    const res = await getRecentExternalIngestEvents("user_1", 15);
    expect(res.loadError).toBe(false);
    expect(res.events).toHaveLength(1);
    expect(res.events[0]).toMatchObject({
      outcome: "created",
      merchant: "U1 Compra",
      amountCents: 2500,
      transactionId: "tx_1",
    });
    expect(typeof res.events[0]?.createdAt).toBe("string");
    expect(Number.isNaN(Date.parse(res.events[0]!.createdAt))).toBe(false);
  });

  it("retorna loadError: true quando a leitura falha", async () => {
    state.failSelect = true;
    const res = await getRecentExternalIngestEvents("user_1", 15);
    expect(res).toEqual({ events: [], loadError: true });
  });
});
