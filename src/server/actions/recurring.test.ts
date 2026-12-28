import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  getRecurringStatus: vi.fn(),
  insertValues: vi.fn(),
  returning: vi.fn(),
  revalidatePath: vi.fn(),
}));

vi.mock("@/lib/auth", () => ({ requireUserId: async () => "user_1" }));
vi.mock("@/server/usage-profile", () => ({ getProfileRestriction: async () => null }));
vi.mock("next/cache", () => ({ revalidatePath: (...args: unknown[]) => mocks.revalidatePath(...args) }));
vi.mock("@/lib/i18n/server", () => ({ getLocale: async () => "pt-BR" }));
vi.mock("@/server/queries", () => ({
  getRecurringStatus: mocks.getRecurringStatus,
}));

let mockAccounts: Array<{
  id: string;
  financeMode: string;
  type: string;
  closingDay: number | null;
  dueDay: number | null;
}> = [];

vi.mock("@/db", () => ({
  db: {
    select: () => {
      const query = {
        from: () => query,
        where: async () => mockAccounts,
      };
      return query;
    },
    insert: () => ({
      values: (vals: unknown[]) => {
        mocks.insertValues(vals);
        return {
          onConflictDoNothing: () => ({
            returning: mocks.returning,
          }),
        };
      },
    }),
  },
}));

import { generateRecurring } from "./recurring";

describe("generateRecurring invoiceRef", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockAccounts = [];
    mocks.returning.mockResolvedValue([{ id: "tx_1" }]);
  });

  it("grava invoiceRef correto em CREDIT_CARD para dueDay <= closingDay e dueDay > closingDay, null sem fechamento/vencimento, null em CHECKING e ignora conta integrada", async () => {
    mockAccounts = [
      {
        id: "card_due_after",
        financeMode: "manual",
        type: "CREDIT_CARD",
        closingDay: 10,
        dueDay: 17,
      },
      {
        id: "card_due_before",
        financeMode: "manual",
        type: "CREDIT_CARD",
        closingDay: 15,
        dueDay: 10,
      },
      {
        id: "card_no_cycle",
        financeMode: "manual",
        type: "CREDIT_CARD",
        closingDay: null,
        dueDay: null,
      },
      {
        id: "checking_1",
        financeMode: "manual",
        type: "CHECKING",
        closingDay: null,
        dueDay: null,
      },
      {
        id: "card_integrated",
        financeMode: "integracao",
        type: "CREDIT_CARD",
        closingDay: 10,
        dueDay: 17,
      },
    ];

    mocks.getRecurringStatus.mockResolvedValue({
      pending: [
        {
          id: "rule_1",
          accountId: "card_due_after",
          categoryId: "cat_1",
          dayOfMonth: 8,
          description: "Netflix",
          amountCents: 5590,
          kind: "EXPENSE",
          nature: "FIXED",
          notes: null,
        },
        {
          id: "rule_2",
          accountId: "card_due_before",
          categoryId: "cat_1",
          dayOfMonth: 12,
          description: "Spotify",
          amountCents: 2190,
          kind: "EXPENSE",
          nature: "FIXED",
          notes: null,
        },
        {
          id: "rule_3",
          accountId: "card_due_before",
          categoryId: "cat_1",
          dayOfMonth: 20,
          description: "iCloud",
          amountCents: 1490,
          kind: "EXPENSE",
          nature: "FIXED",
          notes: null,
        },
        {
          id: "rule_4",
          accountId: "card_no_cycle",
          categoryId: "cat_1",
          dayOfMonth: 5,
          description: "Seguro",
          amountCents: 9900,
          kind: "EXPENSE",
          nature: "FIXED",
          notes: null,
        },
        {
          id: "rule_5",
          accountId: "checking_1",
          categoryId: "cat_2",
          dayOfMonth: 10,
          description: "Aluguel",
          amountCents: 250000,
          kind: "EXPENSE",
          nature: "FIXED",
          notes: null,
        },
        {
          id: "rule_6",
          accountId: "card_due_after",
          categoryId: "cat_3",
          dayOfMonth: 8,
          description: "Estorno",
          amountCents: 1000,
          kind: "INCOME",
          nature: "FIXED",
          notes: null,
        },
        {
          id: "rule_integrated",
          accountId: "card_integrated",
          categoryId: "cat_1",
          dayOfMonth: 8,
          description: "Integrado",
          amountCents: 3000,
          kind: "EXPENSE",
          nature: "FIXED",
          notes: null,
        },
      ],
    });

    mocks.returning.mockResolvedValue([
      { id: "t1" },
      { id: "t2" },
      { id: "t3" },
      { id: "t4" },
      { id: "t5" },
      { id: "t6" },
    ]);

    const res = await generateRecurring({ year: 2026, month: 12 });

    expect(res).toEqual({ created: 6, skippedIntegrated: 1 });
    expect(mocks.insertValues).toHaveBeenCalledTimes(1);

    const inserted = mocks.insertValues.mock.calls[0]![0] as Array<{
      recurringRuleId: string;
      invoiceRef: string | null;
    }>;

    expect(inserted.map((r) => [r.recurringRuleId, r.invoiceRef])).toEqual([
      // dueDay (17) > closingDay (10), dia 8 <= 10 -> fecha 2026-12, vence 2026-12
      ["rule_1", "2026-12"],
      // dueDay (10) <= closingDay (15), dia 12 <= 15 -> fecha 2026-12, vence 2027-01
      ["rule_2", "2027-01"],
      // dueDay (10) <= closingDay (15), dia 20 > 15 -> fecha 2027-01, vence 2027-02
      ["rule_3", "2027-02"],
      // cartão sem closingDay/dueDay -> null
      ["rule_4", null],
      // conta corrente -> null
      ["rule_5", null],
      // INCOME em cartão -> null
      ["rule_6", null],
    ]);
    expect(mocks.revalidatePath).toHaveBeenCalledWith("/dividas");
    expect(mocks.revalidatePath).toHaveBeenCalledWith("/projecoes");
  });
});
