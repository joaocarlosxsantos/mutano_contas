import { drizzle } from "drizzle-orm/pg-proxy";
import { describe, expect, it, vi } from "vitest";
vi.mock("@/db", () => ({ db: {} }));
import { getFutureCardCommitments } from "./card-installments";

describe("getFutureCardCommitments", () => {
  it("retorna vazio sem queries adicionais quando o usuário não tem cartão CREDIT_CARD ativo", async () => {
    const queries: { query: string; params: unknown[] }[] = [];
    const connection = drizzle(async (query, params) => {
      queries.push({ query, params });
      return { rows: [] };
    });

    const result = await getFutureCardCommitments(
      "user-sem-cartao",
      {
        now: new Date("2026-11-10T15:00:00Z"),
        monthlyIncomeCents: 400000,
        connection,
      },
    );

    expect(queries).toHaveLength(1);
    expect(queries[0].query).toContain('from "accounts"');
    expect(queries[0].params).toContain("user-sem-cartao");
    expect(result.months).toEqual([]);
    expect(result.activePlanCount).toBe(0);
    expect(result.monthlyIncomeCents).toBe(400000);
  });

  it("filtra estritamente por userId em accounts, transactions, recurring_rules e users", async () => {
    const queries: { query: string; params: unknown[] }[] = [];
    const connection = drizzle(async (query, params) => {
      queries.push({ query, params });
      if (query.includes('from "accounts"')) {
        return { rows: [["card-1", "Nubank", 10, 20]] };
      }
      if (query.includes('from "users"')) {
        return { rows: [[500000]] };
      }
      return { rows: [] };
    });

    await getFutureCardCommitments("owner-123", {
      now: new Date("2026-11-10T15:00:00Z"),
      connection,
    });

    const accountsQuery = queries.find((q) => q.query.includes('from "accounts"'));
    const txQuery = queries.find((q) => q.query.includes('from "transactions"'));
    const rrQuery = queries.find((q) => q.query.includes('from "recurring_rules"'));
    const usersQuery = queries.find((q) => q.query.includes('from "users"'));

    expect(accountsQuery).toBeDefined();
    expect(accountsQuery!.query).toContain('"accounts"."user_id" =');
    expect(accountsQuery!.query).toContain('"accounts"."type" =');
    expect(accountsQuery!.query).toContain('"accounts"."archived" =');
    expect(accountsQuery!.params).toContain("owner-123");

    expect(txQuery).toBeDefined();
    expect(txQuery!.query).toContain('"transactions"."user_id" =');
    expect(txQuery!.query).toContain('"transactions"."account_id" in');
    expect(txQuery!.query).toContain('"transactions"."kind" =');
    expect(txQuery!.query).toContain('"transactions"."is_transfer" =');
    expect(txQuery!.query).toContain('"transactions"."is_card_payment" =');
    expect(txQuery!.query).toContain('"transactions"."installment_total" >=');
    expect(txQuery!.query).toContain('"transactions"."date" >=');
    expect(txQuery!.params).toContain("owner-123");
    expect(txQuery!.params).toContain("card-1");

    expect(rrQuery).toBeDefined();
    expect(rrQuery!.query).toContain('"recurring_rules"."user_id" =');
    expect(rrQuery!.query).toContain('"recurring_rules"."account_id" in');
    expect(rrQuery!.query).toContain('"recurring_rules"."active" =');
    expect(rrQuery!.query).toContain('"recurring_rules"."kind" =');
    expect(rrQuery!.params).toContain("owner-123");
    expect(rrQuery!.params).toContain("card-1");

    expect(usersQuery).toBeDefined();
    expect(usersQuery!.query).toContain('"users"."id" =');
    expect(usersQuery!.params).toContain("owner-123");
  });

  it("consolida cartões, parcelas manuais, projeção Pluggy, recorrentes e renda do usuário", async () => {
    const connection = drizzle(async (query) => {
      if (query.includes('from "accounts"')) {
        return {
          rows: [["card-1", "Nubank", null, null]],
        };
      }
      if (query.includes('from "transactions"')) {
        return {
          rows: [
            [
              "tx-manual-future",
              "card-1",
              "TV Sala (2/2)",
              100000,
              "2026-12-05T12:00:00.000Z",
              "2026-12",
              "grp-tv",
              2,
              2,
              "MANUAL",
            ],
            [
              "tx-pluggy-1",
              "card-1",
              "Farmacia 1/3",
              20000,
              "2026-11-05T12:00:00.000Z",
              "2026-11",
              null,
              1,
              3,
              "PLUGGY",
            ],
          ],
        };
      }
      if (query.includes('from "recurring_rules"')) {
        return {
          rows: [
            ["rr-1", "card-1", "Internet", 15000, 10, 2026, 1, null, null],
          ],
        };
      }
      if (query.includes('from "users"')) {
        return { rows: [[400000]] };
      }
      return { rows: [] };
    });

    const result = await getFutureCardCommitments("owner-1", {
      now: new Date("2026-11-10T15:00:00Z"),
      horizonMonths: 3,
      connection,
    });

    expect(result.monthlyIncomeCents).toBe(400000);
    expect(result.activePlanCount).toBe(2);
    expect(result.months.map((m) => ({
      ref: m.ref,
      installmentsCents: m.installmentsCents,
      recurringCents: m.recurringCents,
      totalCents: m.totalCents,
      installmentCount: m.installmentCount,
    }))).toEqual([
      {
        ref: "2026-12",
        installmentsCents: 120000,
        recurringCents: 15000,
        totalCents: 135000,
        installmentCount: 2,
      },
      {
        ref: "2027-01",
        installmentsCents: 20000,
        recurringCents: 15000,
        totalCents: 35000,
        installmentCount: 1,
      },
      {
        ref: "2027-02",
        installmentsCents: 0,
        recurringCents: 15000,
        totalCents: 15000,
        installmentCount: 0,
      },
    ]);
    // 135000 / 400000 = 33.75% -> 33.8% (>= 30%)
    expect(result.highCommitmentMonths.map((m) => m.ref)).toEqual(["2026-12"]);
    expect(result.peakMonthRef).toBe("2026-12");
    expect(result.peakMonthCents).toBe(135000);
    expect(result.totalRemainingInstallmentsCents).toBe(140000);
  });
});
