import { describe, expect, it, vi } from "vitest";

const { limitMock, selectCalls, ilikeCalls } = vi.hoisted(() => ({
  limitMock: vi.fn(),
  selectCalls: [] as unknown[],
  ilikeCalls: [] as Array<{ pattern: string }>,
}));

vi.mock("drizzle-orm", async (importOriginal) => {
  const actual = await importOriginal<typeof import("drizzle-orm")>();
  return {
    ...actual,
    ilike: (col: unknown, pattern: string) => {
      ilikeCalls.push({ pattern });
      return actual.ilike(col as never, pattern);
    },
  };
});

vi.mock("@/db", () => ({
  db: {
    select: () => {
      selectCalls.push(1);
      const chain = {
        from: () => chain,
        leftJoin: () => chain,
        innerJoin: () => chain,
        where: () => chain,
        groupBy: async () => [],
        orderBy: () => ({
          limit: (n: number) => {
            limitMock(n);
            return Promise.resolve([]);
          },
        }),
      };
      return chain;
    },
  },
}));

import { getCreditCardsOverview, getTransactions } from "./queries";

describe("queries optimizations and safety", () => {
  it("getTransactions escapa curingas \\, % e _ no ILIKE e limita take a 5000", async () => {
    ilikeCalls.length = 0;
    limitMock.mockClear();

    await getTransactions("user-1", { search: "100%_off\\vip" }, 999999);

    expect(ilikeCalls[0]?.pattern).toBe("%100\\%\\_off\\\\vip%");
    expect(limitMock).toHaveBeenCalledWith(5000);

    limitMock.mockClear();
    await getTransactions("user-1", {}, 0);
    expect(limitMock).toHaveBeenCalledWith(1);
  });

  it("getCreditCardsOverview evita N+1 usando 1 query de faturas e 1 query agregada de transações", async () => {
    let callIdx = 0;
    const cards = [
      { id: "card-1", name: "Card 1", institution: "Bank A", closingDay: 10, dueDay: 17, creditLimitCents: 100000, availableCreditCents: 80000 },
      { id: "card-2", name: "Card 2", institution: "Bank B", closingDay: 5, dueDay: 12, creditLimitCents: 200000, availableCreditCents: null },
      { id: "card-3", name: "Card 3", institution: "Bank C", closingDay: 15, dueDay: 22, creditLimitCents: 300000, availableCreditCents: null },
    ];

    const fakeConnection = {
      select: () => {
        const idx = ++callIdx;
        const chain = {
          from: () => chain,
          where: () => {
            if (idx === 2) {
              return Promise.resolve([
                { accountId: "card-1", invoiceRef: "2026-12", totalAmountCents: 15000 },
              ]);
            }
            return chain;
          },
          orderBy: async () => cards,
          groupBy: async () => [
            { accountId: "card-2", total: 25000 },
            { accountId: "card-3", total: 35000 },
          ],
        };
        return chain;
      },
    };

    const result = await getCreditCardsOverview("user-1", new Date("2026-12-01T12:00:00Z"), fakeConnection as never);

    expect(callIdx).toBe(3);
    expect(result).toHaveLength(3);
    expect(result[0]?.invoiceCents).toBe(15000);
    expect(result[1]?.invoiceCents).toBe(25000);
    expect(result[2]?.invoiceCents).toBe(35000);
  });
});
