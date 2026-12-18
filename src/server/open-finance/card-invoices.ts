import { and, eq, isNotNull } from "drizzle-orm";
import { db } from "@/db";
import { openFinanceInvoices } from "@/db/schema";

/** Faturas do usuário com data de vencimento, para casar com débitos de pagamento de fatura. */
export async function getCardInvoicesForMatching(userId: string): Promise<Array<{ invoiceRef: string; dueDate: string; totalAmountCents: number }>> {
  const rows = await db
    .select({ invoiceRef: openFinanceInvoices.invoiceRef, dueDate: openFinanceInvoices.dueDate, totalAmountCents: openFinanceInvoices.totalAmountCents })
    .from(openFinanceInvoices)
    .where(and(eq(openFinanceInvoices.userId, userId), isNotNull(openFinanceInvoices.totalAmountCents)));
  return rows.flatMap((row) => (row.totalAmountCents === null ? [] : [{ invoiceRef: row.invoiceRef, dueDate: row.dueDate.toISOString().slice(0, 10), totalAmountCents: row.totalAmountCents }]));
}
