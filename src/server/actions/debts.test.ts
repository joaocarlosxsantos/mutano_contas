import { beforeEach, describe, expect, it, vi } from "vitest";
import { PgDialect } from "drizzle-orm/pg-core";
import { MAX_CENTS } from "@/lib/money";
const mocks = vi.hoisted(() => ({ user: vi.fn(), transaction: vi.fn(), refresh: vi.fn(), updateWhere: vi.fn(), deleteReturning: vi.fn() }));
vi.mock("@/lib/auth", () => ({ requireUserId: mocks.user }));
vi.mock("@/db", () => ({
  db: {
    transaction: mocks.transaction,
    update: () => ({
      set: (value: unknown) => {
        updates(value);
        return {
          where: (condition: Parameters<PgDialect["sqlToQuery"]>[0]) => {
            filters.push(new PgDialect().sqlToQuery(condition));
            return mocks.updateWhere();
          },
        };
      },
    }),
    delete: () => {
      deletes();
      return {
        where: (condition: Parameters<PgDialect["sqlToQuery"]>[0]) => {
          filters.push(new PgDialect().sqlToQuery(condition));
          return { returning: mocks.deleteReturning };
        },
      };
    },
  },
}));
vi.mock("next/cache", () => ({ revalidatePath: mocks.refresh }));
vi.mock("@/lib/i18n/server", () => ({ getLocale: async () => "en" }));
import { deleteDebt, deleteDebtPayment, registerDebtPayment, registerDebtPaymentFromTransaction, updateDebtField } from "./debts";

let results: unknown[][];
let filters: { sql: string; params: unknown[] }[];
let locks: string[];
let updates: ReturnType<typeof vi.fn<(value: unknown) => void>>;
let inserts: ReturnType<typeof vi.fn<(value: unknown) => void>>;
let deletes: ReturnType<typeof vi.fn<() => void>>;
beforeEach(() => {
  vi.resetAllMocks(); results = []; filters = []; locks = [];
  mocks.user.mockResolvedValue("owner");
  mocks.updateWhere.mockResolvedValue(undefined);
  mocks.deleteReturning.mockResolvedValue([]);
  updates = vi.fn(); inserts = vi.fn(); deletes = vi.fn();
  const query = () => {
    const chain = {
      from: () => chain, innerJoin: () => chain,
      where: (condition: Parameters<PgDialect["sqlToQuery"]>[0]) => { filters.push(new PgDialect().sqlToQuery(condition)); return chain; },
      for: (lock: string) => { locks.push(lock); return chain; },
      limit: async () => results.shift() ?? [],
      then: (resolve: (rows: unknown[]) => unknown) => Promise.resolve(results.shift() ?? []).then(resolve),
    };
    return chain;
  };
  const tx = {
    select: () => query(),
    update: () => ({ set: (value: unknown) => { updates(value); return { where: async () => {} }; } }),
    insert: () => ({ values: inserts }),
    delete: () => { deletes(); return { where: () => ({ returning: async () => results.shift() ?? [] }) }; },
  };
  mocks.transaction.mockImplementation(async callback => callback(tx));
});
const debt = { id: "debt", balanceCents: 5000 };
const expense = { id: "expense", amountCents: 7000, description: "Loan installment", date: new Date("2026-12-01") };

describe("debt payment actions", () => {
  it("locks the debt and expense, isolates ownership, caps payment and records the source date", async () => {
    results = [[debt], [expense], []];
    expect(await registerDebtPaymentFromTransaction("debt", "expense")).toEqual({ ok: true });
    expect(locks).toEqual(["update", "share"]);
    expect(filters[0].params).toEqual(["debt", "owner"]);
    expect(filters[1].params).toEqual(["expense", "owner", "EXPENSE", false]);
    expect(updates).toHaveBeenCalledWith(expect.objectContaining({ balanceCents: 0 }));
    expect(inserts).toHaveBeenCalledWith({ debtId: "debt", amountCents: 5000, date: expense.date, note: "[tx:expense] Loan installment" });
  });
  it("rejects a debt belonging to another user before reading the expense", async () => {
    results = [[]];
    expect((await registerDebtPaymentFromTransaction("foreign", "expense")).error).toBe("Debt not found.");
    expect(filters).toHaveLength(1); expect(updates).not.toHaveBeenCalled();
  });
  it("rejects inaccessible, income or transfer transactions using the constrained query", async () => {
    results = [[debt], []];
    expect((await registerDebtPaymentFromTransaction("debt", "foreign")).error).toBe("Expense not found.");
    expect(filters[1].params).toEqual(["foreign", "owner", "EXPENSE", false]);
    expect(inserts).not.toHaveBeenCalled();
  });
  it("deduplicates the exact marker while holding the debt lock", async () => {
    results = [[debt], [expense], [{ note: "[tx:expense] Old description" }]];
    expect((await registerDebtPaymentFromTransaction("debt", "expense")).error).toBe("This expense has already been recorded against this debt.");
    expect(updates).not.toHaveBeenCalled(); expect(inserts).not.toHaveBeenCalled();
  });
  it("does not confuse similarly prefixed transaction IDs", async () => {
    results = [[debt], [expense], [{ note: "[tx:expense2] Other" }]];
    expect(await registerDebtPaymentFromTransaction("debt", "expense")).toEqual({ ok: true });
  });
  it("rejects settled debts", async () => {
    results = [[{ ...debt, balanceCents: 0 }], [expense], []];
    expect((await registerDebtPaymentFromTransaction("debt", "expense")).error).toBe("This debt has already been paid off.");
    expect(inserts).not.toHaveBeenCalled();
  });
  it("reverses only the returned deleted amount with a balance ceiling", async () => {
    results = [[{ debtId: "debt" }], [{ ...debt, balanceCents: MAX_CENTS - 100 }], [{ amountCents: 1000 }]];
    expect(await deleteDebtPayment("payment")).toEqual({ ok: true });
    expect(filters[0].params).toEqual(["payment", "owner"]);
    expect(filters[1].params).toEqual(["debt", "owner"]);
    expect(locks).toEqual(["update"]);
    expect(updates).toHaveBeenCalledWith(expect.objectContaining({ balanceCents: MAX_CENTS }));
  });
  it("cannot delete another user's payment", async () => {
    results = [[]];
    expect((await deleteDebtPayment("foreign")).error).toBe("Payment not found.");
    expect(deletes).not.toHaveBeenCalled(); expect(updates).not.toHaveBeenCalled();
  });
  it("does not restore a payment twice when a concurrent reversal deleted it", async () => {
    results = [[{ debtId: "debt" }], [debt], []];
    expect((await deleteDebtPayment("payment")).error).toBe("Payment not found.");
    expect(updates).not.toHaveBeenCalled();
  });
  it("validates IDs before entering a transaction", async () => {
    expect((await registerDebtPaymentFromTransaction("bad id", "expense")).error).toBeTruthy();
    expect((await deleteDebtPayment("x".repeat(33))).error).toBeTruthy();
    expect(mocks.transaction).not.toHaveBeenCalled();
  });
  it("requires authentication for both actions", async () => {
    mocks.user.mockRejectedValue(new Error("unauthorized"));
    await expect(registerDebtPaymentFromTransaction("debt", "expense")).rejects.toThrow("unauthorized");
    await expect(deleteDebtPayment("payment")).rejects.toThrow("unauthorized");
    expect(mocks.transaction).not.toHaveBeenCalled();
  });
  it("manual payments report settled debts instead of silently succeeding", async () => {
    results = [[{ ...debt, balanceCents: 0 }]];
    const form = new FormData(); form.set("amount", "10,00");
    expect((await registerDebtPayment("debt", form)).error).toBe("This debt has already been paid off.");
    expect(inserts).not.toHaveBeenCalled();
  });
  it("validates id, field, and value in updateDebtField while isolating by userId", async () => {
    expect((await updateDebtField({ id: "bad id", field: "balance", value: "100" })).error).toBe("Check the fields.");
    expect((await updateDebtField({ id: "debt", field: "other" as "balance", value: "100" })).error).toBe("Check the fields.");
    expect((await updateDebtField({ id: "debt", field: "balance", value: "abc" })).error).toBe("Check the fields.");
    expect(updates).not.toHaveBeenCalled();

    expect(await updateDebtField({ id: "debt", field: "balance", value: "150,00" })).toEqual({ ok: true });
    expect(updates).toHaveBeenCalledWith(expect.objectContaining({ balanceCents: 15000 }));
    expect(filters[0].params).toEqual(["debt", "owner"]);
    expect(mocks.refresh).toHaveBeenCalledWith("/dividas");
    expect(mocks.refresh).toHaveBeenCalledWith("/painel");
    expect(mocks.refresh).toHaveBeenCalledWith("/contas");
    expect(mocks.refresh).toHaveBeenCalledWith("/orcamento");
    expect(mocks.refresh).toHaveBeenCalledWith("/metas");
    expect(mocks.refresh).toHaveBeenCalledWith("/projecoes");
  });
  it("validates id in deleteDebt and preserves userId ownership check", async () => {
    expect((await deleteDebt("bad id")).error).toBe("Check the fields.");
    expect(deletes).not.toHaveBeenCalled();

    mocks.deleteReturning.mockResolvedValueOnce([]);
    expect((await deleteDebt("foreign")).error).toBe("Not found.");
    expect(filters[0].params).toEqual(["foreign", "owner"]);

    mocks.deleteReturning.mockResolvedValueOnce([{ id: "debt" }]);
    expect(await deleteDebt("debt")).toEqual({ ok: true });
    expect(filters[1].params).toEqual(["debt", "owner"]);
  });
});
