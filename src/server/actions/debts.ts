"use server";

import type { Locale } from "@/lib/i18n/config";
import { translateServer } from "@/lib/i18n/dictionaries/server";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { and, eq } from "drizzle-orm";
import { db } from "@/db";
import { debtPayments, debts, transactions } from "@/db/schema";
import { manualPaymentNote, parseDebtPaymentNote, transactionPaymentNote } from "@/lib/debt-payment-note";
import { requireUserId } from "@/lib/auth";
import { effectiveDelta } from "@/lib/effectiveDelta";
import { parseMoneyToCents, parseRateToBps, MAX_CENTS } from "@/lib/money";
import {
  safeNameSchema,
  safeNotesSchema,
  safeOptionalTextSchema,
} from "@/server/validation/sanitization";

export type ActionState = { error?: string; ok?: boolean };

const debtIdSchema = z.string().regex(/^[a-zA-Z0-9_-]{1,32}$/);

const updateDebtFieldSchema = z.object({
  id: debtIdSchema,
  field: z.enum(["balance", "rate", "minimum"]),
  value: z
    .string()
    .trim()
    .max(50)
    .refine((v) => v === "" || /^(?:r\$\s*)?[-\d.,\s]+%?$/i.test(v)),
});

function refresh() {
  for (const path of ["/dividas", "/painel", "/contas", "/orcamento", "/metas", "/projecoes"]) {
    revalidatePath(path);
  }
}

function localizeddebtSchema(locale: Locale) { return z.object({
  name: safeNameSchema(2, 100, translateServer(locale, "Dê um nome para a dívida.")),
  creditor: safeOptionalTextSchema(100),
  kind: z.enum([
    "CARD_REVOLVING",
    "OVERDRAFT",
    "PERSONAL_LOAN",
    "FINANCING",
    "INSTALLMENT",
    "OTHER",
  ]),
  balance: z.string().min(1, translateServer(locale, "Informe o saldo devedor.")),
  rate: z.string().optional(),
  minimum: z.string().optional(),
  dueDay: z.coerce.number().int().min(1).max(31),
  note: safeNotesSchema(2000),
}); }


export async function createDebt(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const locale = await import("@/lib/i18n/server").then(({ getLocale }) => getLocale()).catch(() => "pt-BR" as const);
  try {
    const userId = await requireUserId();

    const parsed = localizeddebtSchema(locale).safeParse({
      name: formData.get("name"),
      creditor: formData.get("creditor") || undefined,
      kind: formData.get("kind"),
      balance: formData.get("balance"),
      rate: formData.get("rate") || undefined,
      minimum: formData.get("minimum") || undefined,
      dueDay: formData.get("dueDay"),
      note: formData.get("note") || undefined,
    });
    if (!parsed.success) return { error: translateServer(locale, parsed.error.issues[0]?.message ?? translateServer(locale, "Confira os campos.")) };

    const balanceCents = Math.abs(parseMoneyToCents(parsed.data.balance));

    if (balanceCents > MAX_CENTS) return { error: translateServer(locale, "Valor muito alto.") };
    if (balanceCents <= 0) return { error: translateServer(locale, "O saldo devedor precisa ser maior que zero.") };

    const minimumPaymentCents = Math.abs(parseMoneyToCents(parsed.data.minimum ?? "0"));
    if (minimumPaymentCents > MAX_CENTS) return { error: translateServer(locale, "Valor muito alto.") };

    await db.insert(debts).values({
      userId,
      name: parsed.data.name,
      creditor: parsed.data.creditor || null,
      kind: parsed.data.kind,
      balanceCents,
      monthlyRateBps: parseRateToBps(parsed.data.rate ?? "0"),
      minimumPaymentCents,
      dueDay: parsed.data.dueDay,
      note: parsed.data.note || null,
    });

    refresh();
    return { ok: true };
  } catch (err) {
    console.error("createDebt error:", err);
    return { error: translateServer(locale, "Não foi possível concluir. Tente novamente.") };
  }
}

/** Ajusta saldo, taxa ou parcela mínima direto na lista. */
export async function updateDebtField(input: {
  id: string;
  field: "balance" | "rate" | "minimum";
  value: string;
}): Promise<ActionState> {
  const locale = await import("@/lib/i18n/server").then(({ getLocale }) => getLocale()).catch(() => "pt-BR" as const);
  try {
    const userId = await requireUserId();

    const parsed = updateDebtFieldSchema.safeParse(input);
    if (!parsed.success) return { error: translateServer(locale, "Confira os campos.") };

    const patch =
      parsed.data.field === "balance"
        ? { balanceCents: Math.abs(parseMoneyToCents(parsed.data.value)) }
        : parsed.data.field === "minimum"
          ? { minimumPaymentCents: Math.abs(parseMoneyToCents(parsed.data.value)) }
          : { monthlyRateBps: parseRateToBps(parsed.data.value) };

    if (Object.values(patch).some((v) => v > MAX_CENTS)) return { error: translateServer(locale, "Valor muito alto.") };

    await db
      .update(debts)
      .set({ ...patch, updatedAt: new Date() })
      .where(and(eq(debts.id, parsed.data.id), eq(debts.userId, userId)));

    refresh();
    return { ok: true };
  } catch (err) {
    console.error("updateDebtField error:", err);
    return { error: translateServer(locale, "Não foi possível concluir. Tente novamente.") };
  }
}

/**
 * Registra um pagamento e abate o saldo devedor.
 * Não cria lançamento: o pagamento da dívida você lança normalmente em
 * Lançamentos, se quiser que ele apareça no gasto do mês.
 */
export async function registerDebtPayment(
  debtId: string,
  formData: FormData,
): Promise<ActionState> {
  const locale = await import("@/lib/i18n/server").then(({ getLocale }) => getLocale()).catch(() => "pt-BR" as const);
  try {
    const userId = await requireUserId();

    const amountCents = Math.abs(parseMoneyToCents(String(formData.get("amount") ?? "")));
    if (!debtIdSchema.safeParse(debtId).success) return { error: translateServer(locale, "Confira os campos.") };
    const note = safeNotesSchema(2000).safeParse(String(formData.get("note") ?? ""));
    if (!note.success) return { error: translateServer(locale, "Confira os campos.") };

    if (amountCents > MAX_CENTS) return { error: translateServer(locale, "Valor muito alto.") };
    if (amountCents <= 0) return { error: translateServer(locale, "Informe o valor pago.") };

    // Mesma ideia das metas: trava a linha, calcula o abatimento efetivo (piso em 0) e grava o
    // mesmo valor no saldo e no histórico.
    const found = await db.transaction(async (tx) => {
      const [debt] = await tx
        .select({ balanceCents: debts.balanceCents })
        .from(debts)
        .where(and(eq(debts.id, debtId), eq(debts.userId, userId)))
        .for("update")
        .limit(1);
      if (!debt) return { error: translateServer(locale, "Dívida não encontrada.") };

      const paid = -effectiveDelta(debt.balanceCents, -amountCents);
      if (paid === 0) return { error: translateServer(locale, "Esta dívida já está quitada.") };

      await tx
        .update(debts)
        .set({ balanceCents: debt.balanceCents - paid, updatedAt: new Date() })
        .where(and(eq(debts.id, debtId), eq(debts.userId, userId)));
      await tx.insert(debtPayments).values({
        debtId,
        amountCents: paid,
        note: manualPaymentNote(note.data ?? ""),
      });
      return { ok: true };
    });
    if (found.error) return found;

    refresh();
    return { ok: true };
  } catch (err) {
    console.error("registerDebtPayment error:", err);
    return { error: translateServer(locale, "Não foi possível concluir. Tente novamente.") };
  }
}

export async function registerDebtPaymentFromTransaction(debtId: string, transactionId: string): Promise<ActionState> {
  const locale = await import("@/lib/i18n/server").then(({ getLocale }) => getLocale()).catch(() => "pt-BR" as const);
  const userId = await requireUserId();
  try {
    if (!z.object({ debtId: debtIdSchema, transactionId: debtIdSchema }).safeParse({ debtId, transactionId }).success) return { error: translateServer(locale, "Confira os campos.") };
    const result = await db.transaction(async tx => {
      const [debt] = await tx.select().from(debts).where(and(eq(debts.id, debtId), eq(debts.userId, userId))).for("update").limit(1);
      if (!debt) return { error: translateServer(locale, "Dívida não encontrada.") };
      const [expense] = await tx.select().from(transactions).where(and(eq(transactions.id, transactionId), eq(transactions.userId, userId), eq(transactions.kind, "EXPENSE"), eq(transactions.isTransfer, false))).for("share").limit(1);
      if (!expense) return { error: translateServer(locale, "Despesa não encontrada.") };
      const payments = await tx.select({ note: debtPayments.note }).from(debtPayments).where(eq(debtPayments.debtId, debtId));
      if (payments.some(payment => parseDebtPaymentNote(payment.note).transactionId === transactionId)) return { error: translateServer(locale, "Esta despesa já foi lançada nesta dívida.") };
      if (!Number.isSafeInteger(expense.amountCents) || expense.amountCents <= 0 || expense.amountCents > MAX_CENTS) return { error: translateServer(locale, "Informe o valor pago.") };
      const paid = -effectiveDelta(debt.balanceCents, -expense.amountCents);
      if (paid === 0) return { error: translateServer(locale, "Esta dívida já está quitada.") };
      await tx.update(debts).set({ balanceCents: debt.balanceCents - paid, updatedAt: new Date() }).where(and(eq(debts.id, debtId), eq(debts.userId, userId)));
      await tx.insert(debtPayments).values({ debtId, amountCents: paid, date: expense.date, note: transactionPaymentNote(transactionId, expense.description) });
      return { ok: true };
    });
    if (result.ok) refresh();
    return result;
  } catch (err) {
    console.error("registerDebtPaymentFromTransaction error:", err);
    return { error: translateServer(locale, "Não foi possível concluir. Tente novamente.") };
  }
}

export async function deleteDebtPayment(paymentId: string): Promise<ActionState> {
  const locale = await import("@/lib/i18n/server").then(({ getLocale }) => getLocale()).catch(() => "pt-BR" as const);
  const userId = await requireUserId();
  try {
    if (!debtIdSchema.safeParse(paymentId).success) return { error: translateServer(locale, "Confira os campos.") };
    const result = await db.transaction(async tx => {
      // Find the owner first; always lock the debt before deleting a payment.
      const [owned] = await tx.select({ debtId: debts.id }).from(debtPayments).innerJoin(debts, eq(debtPayments.debtId, debts.id)).where(and(eq(debtPayments.id, paymentId), eq(debts.userId, userId))).limit(1);
      if (!owned) return { error: translateServer(locale, "Pagamento não encontrado.") };
      const [debt] = await tx.select().from(debts).where(and(eq(debts.id, owned.debtId), eq(debts.userId, userId))).for("update").limit(1);
      if (!debt) return { error: translateServer(locale, "Dívida não encontrada.") };
      const [payment] = await tx.delete(debtPayments).where(and(eq(debtPayments.id, paymentId), eq(debtPayments.debtId, debt.id))).returning({ amountCents: debtPayments.amountCents });
      if (!payment) return { error: translateServer(locale, "Pagamento não encontrado.") };
      await tx.update(debts).set({ balanceCents: Math.min(MAX_CENTS, debt.balanceCents + payment.amountCents), updatedAt: new Date() }).where(and(eq(debts.id, debt.id), eq(debts.userId, userId)));
      return { ok: true };
    });
    if (result.ok) refresh();
    return result;
  } catch (err) {
    console.error("deleteDebtPayment error:", err);
    return { error: translateServer(locale, "Não foi possível concluir. Tente novamente.") };
  }
}

export async function deleteDebt(id: string): Promise<ActionState> {
  const locale = await import("@/lib/i18n/server").then(({ getLocale }) => getLocale()).catch(() => "pt-BR" as const);
  try {
    const userId = await requireUserId();
    const parsed = debtIdSchema.safeParse(id);
    if (!parsed.success) return { error: translateServer(locale, "Confira os campos.") };
    const result = await db
      .delete(debts)
      .where(and(eq(debts.id, parsed.data), eq(debts.userId, userId)))
      .returning({ id: debts.id });
    if (result.length === 0) return { error: translateServer(locale, "Não encontrado.") };
    refresh();
    return { ok: true };
  } catch (err) {
    console.error("deleteDebt error:", err);
    return { error: translateServer(locale, "Não foi possível concluir. Tente novamente.") };
  }
}
