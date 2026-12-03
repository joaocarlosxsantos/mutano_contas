/** Reserved metadata appears only at the start; manual notes must not forge it. */
export function parseDebtPaymentNote(note: string | null) {
  const match = /^\[tx:([a-zA-Z0-9_-]{1,32})\](?: |$)/.exec(note ?? "");
  return { transactionId: match?.[1] ?? null, note: match ? note!.slice(match[0].length) || null : note };
}

export function transactionPaymentNote(transactionId: string, description: string): string {
  return `[tx:${transactionId}] ${description}`;
}

export function manualPaymentNote(note: string): string | null {
  return note.trim() ? ` ${note.trim()}` : null;
}

export type DebtPayment = {
  id: string;
  amountCents: number;
  date: Date | string;
  note: string | null;
  transactionId: string | null;
};
