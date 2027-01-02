import { describe, expect, it } from "vitest";
import { computeMultiCardInvoiceTotals } from "./invoice-totals";

describe("computeMultiCardInvoiceTotals", () => {
  it("não compensa excesso de pagamento de um cartão na dívida em aberto de outro", () => {
    const cards = [{ id: "card-a" }, { id: "card-b" }];
    const transactions = [
      { accountId: "card-a", kind: "EXPENSE" as const, amountCents: 10_000 },
      { accountId: "card-b", kind: "EXPENSE" as const, amountCents: 20_000 },
    ];
    const paidByCardId = new Map<string, number>([
      ["card-a", 15_000],
      ["card-b", 0],
    ]);

    const result = computeMultiCardInvoiceTotals(cards, transactions, paidByCardId);

    expect(result).toEqual({
      grossCents: 30_000,
      paidCents: 15_000,
      remainingCents: 20_000,
    });
  });

  it("abate estornos dentro do próprio cartão com piso zero", () => {
    const cards = [{ id: "card-a" }, { id: "card-b" }];
    const transactions = [
      { accountId: "card-a", kind: "EXPENSE" as const, amountCents: 10_000 },
      { accountId: "card-a", kind: "INCOME" as const, amountCents: 12_000 },
      { accountId: "card-b", kind: "EXPENSE" as const, amountCents: 5_000 },
    ];
    const paidByCardId = new Map<string, number>([
      ["card-a", 0],
      ["card-b", 2_000],
    ]);

    const result = computeMultiCardInvoiceTotals(cards, transactions, paidByCardId);

    expect(result).toEqual({
      grossCents: 5_000,
      paidCents: 2_000,
      remainingCents: 3_000,
    });
  });
});
