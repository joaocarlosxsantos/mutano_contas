import { describe, expect, it, vi } from "vitest";
import { accounts, categories, categoryRules } from "@/db/schema";
import { recategorizeUserTransactions } from "./recategorize";

describe("recategorizeUserTransactions", () => {
  it("scans uncategorized transactions in dry-run without writes", async () => {
    const pending = [{ id: "tx-1", description: "NETFLIX", kind: "EXPENSE" as const }];
    const select = vi.fn(() => {
      const builder = {
        from: (table: unknown) => ({
          where: async () => table === categories ? [{ id: "subs", name: "Assinaturas", kind: "EXPENSE", nature: "FIXED", keywords: ["netflix"] }] : table === categoryRules ? [] : table === accounts ? [] : pending,
        }),
      };
      return builder;
    });
    const db = { select, insert: vi.fn(), update: vi.fn() } as never;

    const result = await recategorizeUserTransactions(db, "user-1", { dryRun: true, bootstrapHistory: false });

    expect(result).toMatchObject({ scanned: 1, rulesBootstrapped: 0, updated: 0, byLayer: { dictionary: 1 } });
    expect(select).toHaveBeenCalledTimes(4);
  });

  it("batches transaction updates by (categoryId, isTransfer, nature) instead of 1-by-1", async () => {
    const pending = [
      { id: "tx-1", description: "NETFLIX", kind: "EXPENSE" as const },
      { id: "tx-2", description: "SPOTIFY", kind: "EXPENSE" as const },
      { id: "tx-3", description: "UBER", kind: "EXPENSE" as const },
    ];
    const select = vi.fn(() => ({
      from: (table: unknown) => ({
        where: async () =>
          table === categories
            ? [
                { id: "subs", name: "Assinaturas", kind: "EXPENSE", nature: "FIXED", keywords: ["netflix", "spotify"] },
                { id: "transp", name: "Transporte", kind: "EXPENSE", nature: "VARIABLE", keywords: ["uber"] },
              ]
            : table === categoryRules
              ? []
              : table === accounts
                ? []
                : pending,
      }),
    }));
    const returning = vi
      .fn()
      .mockResolvedValueOnce([{ id: "tx-1" }, { id: "tx-2" }])
      .mockResolvedValueOnce([{ id: "tx-3" }]);
    const where = vi.fn(() => ({ returning }));
    const set = vi.fn(() => ({ where }));
    const update = vi.fn(() => ({ set }));
    const db = { select, insert: vi.fn(), update } as never;

    const result = await recategorizeUserTransactions(db, "user-1", { dryRun: false, bootstrapHistory: false });

    expect(result).toMatchObject({ scanned: 3, rulesBootstrapped: 0, updated: 3, byLayer: { dictionary: 3 } });
    // 2 groups: (subs, false, FIXED) for tx-1 & tx-2, and (transp, false, VARIABLE) for tx-3
    expect(update).toHaveBeenCalledTimes(2);
  });
});
