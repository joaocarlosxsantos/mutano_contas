"use server";

import type { Locale } from "@/lib/i18n/config";
import { translateServer } from "@/lib/i18n/dictionaries/server";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { and, eq, inArray } from "drizzle-orm";
import { db } from "@/db";
import { accounts, categories, recurringRules, transactions } from "@/db/schema";
import { requireUserId } from "@/lib/auth";
import { getProfileRestriction } from "@/server/usage-profile";
import { parseMoneyToCents, MAX_CENTS } from "@/lib/money";
import { safeDescriptionSchema, safeNotesSchema } from "@/server/validation/sanitization";
import type { MonthRef } from "@/lib/dates";
import { dateForMonth } from "@/lib/installments";
import { resolveTransactionInvoiceRef } from "@/lib/invoices";

export type ActionState = { error?: string; ok?: boolean };

function refresh() {
  for (const path of [
    "/recorrentes",
    "/lancamentos",
    "/painel",
    "/orcamento",
    "/contas",
    "/insights",
    "/metas",
    "/projecoes",
    "/dividas",
    "/contas-a-pagar",
  ]) {
    revalidatePath(path);
  }
}

function localizedruleSchema(locale: Locale) { return z.object({
  description: safeDescriptionSchema(2, 255, translateServer(locale, "Descreva o lançamento.")),
  amount: z.string().min(1, translateServer(locale, "Informe o valor.")),
  kind: z.enum(["INCOME", "EXPENSE"]),
  nature: z.enum(["FIXED", "VARIABLE"]),
  dayOfMonth: z.coerce.number().int().min(1).max(31),
  accountId: z.string().min(1, translateServer(locale, "Escolha a conta.")),
  categoryId: z.string().optional(),
  notes: safeNotesSchema(2000),
  startMonth: z.string().regex(/^\d{4}-\d{2}$/, translateServer(locale, "Informe o mês de início.")),
  endMonth: z.string().optional(),
}); }


export async function createRecurringRule(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const locale = await import("@/lib/i18n/server").then(({ getLocale }) => getLocale()).catch(() => "pt-BR" as const);
  try {
    const userId = await requireUserId();
    const restriction = await getProfileRestriction(userId, "manual-entry");
    if (restriction) return { error: translateServer(locale, restriction) };

    const parsed = localizedruleSchema(locale).safeParse({
      description: formData.get("description"),
      amount: formData.get("amount"),
      kind: formData.get("kind"),
      nature: formData.get("nature"),
      dayOfMonth: formData.get("dayOfMonth"),
      accountId: formData.get("accountId"),
      categoryId: formData.get("categoryId") || undefined,
      notes: formData.get("notes") || undefined,
      startMonth: formData.get("startMonth"),
      endMonth: formData.get("endMonth") || undefined,
    });

    if (!parsed.success) return { error: translateServer(locale, parsed.error.issues[0]?.message ?? translateServer(locale, "Confira os campos.")) };

    const d = parsed.data;
    const amountCents = Math.abs(parseMoneyToCents(d.amount));
    if (amountCents > MAX_CENTS) return { error: translateServer(locale, "Valor muito alto.") };
    if (amountCents <= 0) return { error: translateServer(locale, "O valor precisa ser maior que zero.") };

    const [account] = await db
      .select({ id: accounts.id, financeMode: accounts.financeMode })
      .from(accounts)
      .where(and(eq(accounts.id, d.accountId), eq(accounts.userId, userId)))
      .limit(1);
    if (!account) return { error: translateServer(locale, "Conta inválida.") };
    if (account.financeMode === "integracao") return { error: translateServer(locale, "Esta conta está integrada. Troque para modo manual antes de criar recorrências.") };

    if (d.categoryId) {
      const [category] = await db.select({ id: categories.id }).from(categories)
        .where(and(eq(categories.id, d.categoryId), eq(categories.userId, userId))).limit(1);
      if (!category) return { error: translateServer(locale, "Categoria inválida.") };
    }

    const [startYear, startMonth] = d.startMonth.split("-").map(Number);
    const end = d.endMonth && /^\d{4}-\d{2}$/.test(d.endMonth) ? d.endMonth.split("-").map(Number) : null;

    if (end && end[0] * 12 + end[1] < startYear * 12 + startMonth) {
      return { error: translateServer(locale, "O mês final não pode ser anterior ao inicial.") };
    }

    await db.insert(recurringRules).values({
      userId,
      accountId: d.accountId,
      categoryId: d.categoryId || null,
      description: d.description,
      amountCents,
      kind: d.kind,
      nature: d.kind === "INCOME" ? "VARIABLE" : d.nature,
      notes: d.notes || null,
      dayOfMonth: d.dayOfMonth,
      startYear,
      startMonth,
      endYear: end ? end[0] : null,
      endMonth: end ? end[1] : null,
    });

    refresh();
    return { ok: true };
  } catch (err) {
    console.error("createRecurringRule error:", err);
    return { error: translateServer(locale, "Não foi possível concluir. Tente novamente.") };
  }
}

export async function toggleRecurringRule(id: string, active: boolean): Promise<ActionState> {
  const locale = await import("@/lib/i18n/server").then(({ getLocale }) => getLocale()).catch(() => "pt-BR" as const);
  try {
    const userId = await requireUserId();
    const restriction = await getProfileRestriction(userId, "manual-entry");
    if (restriction) return { error: translateServer(locale, restriction) };
    await db
      .update(recurringRules)
      .set({ active, updatedAt: new Date() })
      .where(and(eq(recurringRules.id, id), eq(recurringRules.userId, userId)));
    refresh();
    return { ok: true };
  } catch (err) {
    console.error("toggleRecurringRule error:", err);
    return { error: translateServer(locale, "Não foi possível concluir. Tente novamente.") };
  }
}

/**
 * Apaga a regra. Os lançamentos já gerados continuam onde estão â€” apagar
 * histórico junto seria destrutivo demais e mudaria meses já fechados.
 */
export async function deleteRecurringRule(id: string): Promise<ActionState> {
  const locale = await import("@/lib/i18n/server").then(({ getLocale }) => getLocale()).catch(() => "pt-BR" as const);
  try {
    const userId = await requireUserId();
    await db
      .delete(recurringRules)
      .where(and(eq(recurringRules.id, id), eq(recurringRules.userId, userId)));
    refresh();
    return { ok: true };
  } catch (err) {
    console.error("deleteRecurringRule error:", err);
    return { error: translateServer(locale, "Não foi possível concluir. Tente novamente.") };
  }
}

/** Gera os lançamentos de todas as regras vigentes que ainda não caíram no mês. */
export async function generateRecurring(
  ref: MonthRef,
  ruleId?: string,
): Promise<{ created: number; skippedIntegrated?: number; error?: string }> {
  const locale = await import("@/lib/i18n/server").then(({ getLocale }) => getLocale()).catch(() => "pt-BR" as const);
  try {
    const userId = await requireUserId();
    const restriction = await getProfileRestriction(userId, "manual-entry");
    if (restriction) return { created: 0, error: translateServer(locale, restriction) };
    const { getRecurringStatus } = await import("@/server/queries");

    const status = await getRecurringStatus(userId, ref);
    let target = ruleId ? status.pending.filter((r) => r.id === ruleId) : status.pending;
    let skippedIntegrated = 0;

    const targetAccountIds = [...new Set(target.map((r) => r.accountId))];
    const accountMetaById = new Map<
      string,
      {
        id: string;
        financeMode: string;
        type: string;
        closingDay: number | null;
        dueDay: number | null;
      }
    >();
    if (targetAccountIds.length) {
      const accountRows = await db
        .select({
          id: accounts.id,
          financeMode: accounts.financeMode,
          type: accounts.type,
          closingDay: accounts.closingDay,
          dueDay: accounts.dueDay,
        })
        .from(accounts)
        .where(and(inArray(accounts.id, targetAccountIds), eq(accounts.userId, userId)));
      for (const acc of accountRows) {
        accountMetaById.set(acc.id, acc);
      }
      const integratedIds = new Set(
        accountRows.filter((a) => a.financeMode === "integracao").map((a) => a.id),
      );
      skippedIntegrated = target.filter((r) => integratedIds.has(r.accountId)).length;
      target = target.filter((r) => !integratedIds.has(r.accountId));
    }

    if (!target.length) return { created: 0, skippedIntegrated, error: skippedIntegrated ? translateServer(locale, "As recorrencias de contas integradas foram ignoradas.") : translateServer(locale, "Nada pendente para gerar neste mes.") };

    const inserted = await db
      .insert(transactions)
      .values(
        target.map((rule) => {
          const date = dateForMonth(ref, rule.dayOfMonth);
          const meta = accountMetaById.get(rule.accountId);
          const invoiceRef =
            meta?.type === "CREDIT_CARD" && rule.kind === "EXPENSE"
              ? resolveTransactionInvoiceRef({
                  accountType: meta.type,
                  closingDay: meta.closingDay,
                  dueDay: meta.dueDay,
                  date,
                })
              : null;

          return {
            userId,
            accountId: rule.accountId,
            categoryId: rule.categoryId,
            date,
            invoiceRef,
            description: rule.description,
            amountCents: rule.amountCents,
            kind: rule.kind,
            nature: rule.nature,
            notes: rule.notes,
            recurringRuleId: rule.id,
            // Uma ocorrência por regra por mês â€” a chave única cuida do resto.
            fingerprint: `rule:${rule.id}|${ref.year}-${String(ref.month).padStart(2, "0")}`,
          };
        }),
      )
      .onConflictDoNothing()
      .returning({ id: transactions.id });

    refresh();
    return { created: inserted.length, ...(skippedIntegrated ? { skippedIntegrated } : {}) };
  } catch (err) {
    console.error("generateRecurring error:", err);
    return { created: 0, error: translateServer(locale, "Não foi possível concluir. Tente novamente.") };
  }
}

/** Apaga todas as parcelas de uma compra parcelada. */
export async function deleteInstallmentGroup(groupId: string): Promise<ActionState> {
  const locale = await import("@/lib/i18n/server").then(({ getLocale }) => getLocale()).catch(() => "pt-BR" as const);
  try {
    const userId = await requireUserId();
    await db
      .delete(transactions)
      .where(
        and(eq(transactions.userId, userId), eq(transactions.installmentGroupId, groupId)),
      );
    refresh();
    return { ok: true };
  } catch (err) {
    console.error("deleteInstallmentGroup error:", err);
    return { error: translateServer(locale, "Não foi possível concluir. Tente novamente.") };
  }
}
