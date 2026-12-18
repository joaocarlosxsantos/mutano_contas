import { beforeEach, describe, expect, it, vi } from "vitest";
import { completeMonthlyReview } from "./monthly-review";

const updateSetMock = vi.fn();
const updateWhereMock = vi.fn();
const revalidatePathMock = vi.fn();

vi.mock("next/cache", () => ({
  revalidatePath: (...args: unknown[]) => revalidatePathMock(...args),
}));

vi.mock("@/lib/auth", () => ({
  requireUserId: async () => "user-review-test",
}));

vi.mock("@/lib/i18n/server", () => ({
  getLocale: async () => "pt-BR",
}));

vi.mock("@/db", () => ({
  db: {
    update: () => ({
      set: (values: unknown) => {
        updateSetMock(values);
        return {
          where: (...args: unknown[]) => updateWhereMock(...args),
        };
      },
    }),
  },
}));

describe("completeMonthlyReview", () => {
  beforeEach(() => {
    updateSetMock.mockReset();
    updateWhereMock.mockReset();
    revalidatePathMock.mockReset();
  });

  it("rejeita monthKey fora do padrão YYYY-MM", async () => {
    expect(await completeMonthlyReview("2026-13")).toEqual({ error: "Mês inválido." });
    expect(await completeMonthlyReview("2026-00")).toEqual({ error: "Mês inválido." });
    expect(await completeMonthlyReview("26-03")).toEqual({ error: "Mês inválido." });
    expect(await completeMonthlyReview("")).toEqual({ error: "Mês inválido." });
    expect(updateSetMock).not.toHaveBeenCalled();
  });

  it("atualiza lastReviewedMonth e revalida /painel quando válido", async () => {
    updateWhereMock.mockResolvedValueOnce(undefined);

    expect(await completeMonthlyReview("2026-03")).toEqual({ ok: true });
    expect(updateSetMock).toHaveBeenCalledWith(
      expect.objectContaining({
        lastReviewedMonth: "2026-03",
        updatedAt: expect.any(Date),
      }),
    );
    expect(revalidatePathMock).toHaveBeenCalledWith("/painel");
  });

  it("trata falha de banco retornando mensagem amigável", async () => {
    updateWhereMock.mockRejectedValueOnce(new Error("db error"));
    expect(await completeMonthlyReview("2026-03")).toEqual({
      error: "Não foi possível concluir. Tente novamente.",
    });
  });
});
