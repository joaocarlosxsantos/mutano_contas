import { beforeEach, describe, expect, it, vi } from "vitest";
import { PgDialect } from "drizzle-orm/pg-core";
import type { SQL } from "drizzle-orm";

const mocks = vi.hoisted(() => ({
  billRulesStatus: vi.fn(),
  previousRows: [] as Array<{ ruleId: string; totalCents: number }>,
  filters: [] as unknown[],
  orderBys: [] as unknown[],
  insertedBills: [] as Array<Record<string, unknown>>,
  insertedParticipants: [] as Array<Record<string, unknown>>,
  returningBills: null as Array<{ id: string; ruleId: string | null; note: string | null }> | null,
}));

vi.mock("@/server/queries", () => ({
  getBillRulesStatus: (...args: unknown[]) => mocks.billRulesStatus(...args),
}));

vi.mock("@/db", () => ({
  db: {
    select: () => {
      const query = {
        from: () => query,
        where: (condition: unknown) => {
          mocks.filters.push(condition);
          return query;
        },
        orderBy: (...cols: unknown[]) => {
          mocks.orderBys.push(...cols);
          return Promise.resolve(mocks.previousRows);
        },
      };
      return query;
    },
    transaction: async (callback: (tx: unknown) => Promise<unknown>) =>
      callback({
        insert: () => ({
          values: (rows: Array<Record<string, unknown>>) => {
            if (rows.length > 0 && "billId" in rows[0]) {
              mocks.insertedParticipants.push(...rows);
              return Promise.resolve([]);
            }
            mocks.insertedBills.push(...rows);
            return {
              onConflictDoNothing: () => ({
                returning: async () => {
                  if (mocks.returningBills !== null) return mocks.returningBills;
                  return rows.map((row, idx) => ({
                    id: `bill-${idx + 1}`,
                    ruleId: (row.ruleId as string | null) ?? null,
                    note: (row.note as string | null) ?? null,
                  }));
                },
              }),
            };
          },
        }),
      }),
  },
}));

import { ESTIMATED_BILL_NOTE, ensureBillsForMonth } from "./bills-auto";

const dialect = new PgDialect();
const toSql = (node: unknown) => dialect.sqlToQuery(node as SQL);

beforeEach(() => {
  vi.clearAllMocks();
  mocks.previousRows = [];
  mocks.filters = [];
  mocks.orderBys = [];
  mocks.insertedBills = [];
  mocks.insertedParticipants = [];
  mocks.returningBills = null;
});

describe("ensureBillsForMonth", () => {
  it("retorna { created: 0, estimatedCount: 0 } quando não há regras pendentes", async () => {
    mocks.billRulesStatus.mockResolvedValue({ rules: [], pending: [] });

    const res = await ensureBillsForMonth("user-1", { year: 2026, month: 12 });

    expect(res).toEqual({ created: 0, estimatedCount: 0 });
    expect(mocks.insertedBills).toHaveLength(0);
  });

  it("pré-preenche INDIVIDUAL com o mês anterior mais recente > 0 e grava ESTIMATED_BILL_NOTE", async () => {
    mocks.billRulesStatus.mockResolvedValue({
      rules: [],
      pending: [
        {
          id: "rule-luz",
          name: "Conta de luz",
          type: "INDIVIDUAL",
          active: true,
          dueDay: 10,
          groupingId: "grp-casa",
          groupingName: "Casa",
          participants: [],
          generated: false,
        },
        {
          id: "rule-agua",
          name: "Conta de água",
          type: "INDIVIDUAL",
          active: true,
          dueDay: 15,
          groupingId: null,
          groupingName: null,
          participants: [],
          generated: false,
        },
      ],
    });

    // Simula retorno ordenado por desc(year), desc(month): primeiro registro de cada ruleId é o mais recente > 0
    mocks.previousRows = [
      { ruleId: "rule-luz", totalCents: 18500 },
      { ruleId: "rule-luz", totalCents: 15000 },
    ];

    const res = await ensureBillsForMonth("user-1", { year: 2026, month: 12 });

    expect(res).toEqual({ created: 2, estimatedCount: 1 });
    expect(mocks.insertedBills).toEqual([
      {
        userId: "user-1",
        ruleId: "rule-luz",
        groupingId: "grp-casa",
        name: "Conta de luz",
        type: "INDIVIDUAL",
        year: 2026,
        month: 12,
        totalCents: 18500,
        note: ESTIMATED_BILL_NOTE,
        dueDay: 10,
        paid: false,
      },
      {
        userId: "user-1",
        ruleId: "rule-agua",
        groupingId: null,
        name: "Conta de água",
        type: "INDIVIDUAL",
        year: 2026,
        month: 12,
        totalCents: 0,
        note: null,
        dueDay: 15,
        paid: false,
      },
    ]);
  });

  it("filtra estritamente por userId, totalCents > 0 e ano/mês estritamente anterior ao ref", async () => {
    mocks.billRulesStatus.mockResolvedValue({
      rules: [],
      pending: [
        {
          id: "rule-net",
          name: "Internet",
          type: "INDIVIDUAL",
          active: true,
          dueDay: 5,
          groupingId: null,
          groupingName: null,
          participants: [],
          generated: false,
        },
      ],
    });

    await ensureBillsForMonth("user-scoped", { year: 2026, month: 1 });

    expect(mocks.billRulesStatus).toHaveBeenCalledWith("user-scoped", { year: 2026, month: 1 });
    expect(mocks.filters).toHaveLength(1);
    const compiled = toSql(mocks.filters[0]);
    expect(compiled.params).toContain("user-scoped");
    expect(compiled.params).toContain("rule-net");
    expect(compiled.params).toContain(0); // gt(totalCents, 0)
    expect(compiled.params).toContain(2026 * 12 + 1); // < targetSerial (ignora mês atual e futuros)
    expect(compiled.sql).toContain("<");
    expect(mocks.orderBys).toHaveLength(2);
  });

  it("não estima regras GROUP e cria billParticipants com amountCents: 0", async () => {
    mocks.billRulesStatus.mockResolvedValue({
      rules: [],
      pending: [
        {
          id: "rule-apt",
          name: "Condomínio",
          type: "GROUP",
          active: true,
          dueDay: 20,
          groupingId: "grp-1",
          groupingName: "Apartamento",
          participants: [
            { id: "rp-1", name: "Ana", phone: "11999990000" },
            { id: "rp-2", name: "Beto", phone: null },
          ],
          generated: false,
        },
      ],
    });

    const res = await ensureBillsForMonth("user-1", { year: 2026, month: 12 });

    expect(res).toEqual({ created: 1, estimatedCount: 0 });
    expect(mocks.filters).toHaveLength(0); // Não consulta histórico para GROUP
    expect(mocks.insertedBills[0]).toMatchObject({
      userId: "user-1",
      ruleId: "rule-apt",
      type: "GROUP",
      totalCents: 0,
      note: null,
    });
    expect(mocks.insertedParticipants).toEqual([
      { billId: "bill-1", name: "Ana", phone: "11999990000", amountCents: 0 },
      { billId: "bill-1", name: "Beto", phone: null, amountCents: 0 },
    ]);
  });

  it("é idempotente quando onConflictDoNothing retorna vazio (não insere participantes)", async () => {
    mocks.billRulesStatus.mockResolvedValue({
      rules: [],
      pending: [
        {
          id: "rule-apt",
          name: "Condomínio",
          type: "GROUP",
          active: true,
          dueDay: 20,
          groupingId: null,
          groupingName: null,
          participants: [{ id: "rp-1", name: "Ana", phone: null }],
          generated: false,
        },
      ],
    });
    mocks.returningBills = [];

    const res = await ensureBillsForMonth("user-1", { year: 2026, month: 12 });

    expect(res).toEqual({ created: 0, estimatedCount: 0 });
    expect(mocks.insertedParticipants).toHaveLength(0);
  });
});
