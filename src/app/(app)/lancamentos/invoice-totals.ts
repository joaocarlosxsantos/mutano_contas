export type CardInvoiceTotalEntry = {
  accountId: string;
  kind: "INCOME" | "EXPENSE";
  amountCents: number;
};

/**
 * Calcula o bruto, pago e saldo restante de fatura agregando por cartão:
 * `remaining = sum(max(0, bruto_cartao - pago_cartao))`, evitando que
 * pagamento excedente em um cartão esconda dívida em aberto de outro.
 */
export function computeMultiCardInvoiceTotals(
  cards: readonly { id: string }[],
  cardTransactions: readonly CardInvoiceTotalEntry[],
  paidByCardId: ReadonlyMap<string, number>,
): { grossCents: number; paidCents: number; remainingCents: number } {
  let grossCents = 0;
  let paidCents = 0;
  let remainingCents = 0;

  for (const card of cards) {
    let expenses = 0;
    let refunds = 0;
    for (const tx of cardTransactions) {
      if (tx.accountId !== card.id) continue;
      if (tx.kind === "EXPENSE") expenses += tx.amountCents;
      else refunds += tx.amountCents;
    }
    const cardGross = Math.max(0, expenses - refunds);
    const cardPaid = Math.max(0, paidByCardId.get(card.id) ?? 0);
    grossCents += cardGross;
    paidCents += cardPaid;
    remainingCents += Math.max(0, cardGross - cardPaid);
  }

  return { grossCents, paidCents, remainingCents };
}
