import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  revalidatePath: vi.fn(),
  deleteReturning: vi.fn(),
  selectLimit: vi.fn(),
  updateWhere: vi.fn(),
}));

vi.mock("next/cache", () => ({
  revalidatePath: (...args: unknown[]) => mocks.revalidatePath(...args),
}));

vi.mock("@/lib/auth", () => ({
  requireUserId: async () => "user-reval-test",
}));

vi.mock("@/lib/i18n/server", () => ({
  getLocale: async () => "pt-BR",
}));

vi.mock("@/db", () => ({
  db: {
    select: () => ({
      from: () => ({
        where: () => ({
          limit: () => mocks.selectLimit(),
        }),
      }),
    }),
    update: () => ({
      set: () => ({
        where: () => mocks.updateWhere(),
      }),
    }),
    delete: () => ({
      where: () => ({
        returning: () => mocks.deleteReturning(),
        then: (resolve: (value: unknown) => unknown) => Promise.resolve(undefined).then(resolve),
      }),
    }),
  },
}));

import { toggleBillRule } from "./bills";
import { deleteImportBatch } from "./import";

describe("revalidation coverage for bills and import actions", () => {
  beforeEach(() => {
    mocks.revalidatePath.mockReset();
    mocks.deleteReturning.mockReset();
    mocks.selectLimit.mockReset();
    mocks.updateWhere.mockReset();
  });

  it("bills actions revalidate /contas-a-pagar, /painel and /insights", async () => {
    mocks.updateWhere.mockResolvedValueOnce(undefined);
    expect(await toggleBillRule("rule-1", false)).toEqual({ ok: true });
    expect(mocks.revalidatePath).toHaveBeenCalledWith("/contas-a-pagar");
    expect(mocks.revalidatePath).toHaveBeenCalledWith("/painel");
    expect(mocks.revalidatePath).toHaveBeenCalledWith("/insights");
  });

  it("deleteImportBatch revalidates balances, budget, insights and planning pages", async () => {
    mocks.selectLimit.mockResolvedValueOnce([{ id: "batch-1" }]);
    mocks.deleteReturning.mockResolvedValueOnce([{ id: "tx-1" }]);
    expect(await deleteImportBatch("batch-1")).toEqual({ deleted: 1 });
    for (const path of [
      "/lancamentos",
      "/painel",
      "/importar",
      "/contas",
      "/orcamento",
      "/insights",
      "/metas",
      "/projecoes",
      "/dividas",
      "/recorrentes",
      "/contas-a-pagar",
    ]) {
      expect(mocks.revalidatePath).toHaveBeenCalledWith(path);
    }
  });
});
