"use server";

import type { Locale } from "@/lib/i18n/config";
import { translateServer } from "@/lib/i18n/dictionaries/server";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { and, eq, inArray, or } from "drizzle-orm";
import { db } from "@/db";
import { accounts, categories, transactions, users } from "@/db/schema";
import { requireUserId } from "@/lib/auth";
import { getProfileRestriction } from "@/server/usage-profile";
import { isUsageProfile } from "@/lib/usage-profile";
import { onboardingCalibrationSchema } from "@/lib/onboarding";
import { accountSchema } from "@/lib/account-schema";
import { parseMoneyToCents, MAX_CENTS } from "@/lib/money";
import {
  clusterInstallmentItems,
  MAX_INSTALLMENT_TOTAL,
  normalizeInstallmentDescription,
} from "@/lib/card-installments";
import { invoiceRefForInstallment, resolveTransactionInvoiceRef } from "@/lib/invoices";
import { safeNameSchema, safeOptionalTextSchema } from "@/server/validation/sanitization";

export type ActionState = { error?: string; ok?: boolean };

function localizedprofileSchema(locale: Locale) { return z.object({
  name: safeNameSchema(2, 100, translateServer(locale, "Digite seu nome.")),
  income: z.string().min(1, translateServer(locale, "Informe sua renda mensal.")),
  emergencyMonths: z.coerce.number().int().min(1).max(24),
  savingsTargetPct: z.coerce.number().int().min(0).max(90),
}); }


export async function saveProfile(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const locale = await import("@/lib/i18n/server").then(({ getLocale }) => getLocale()).catch(() => "pt-BR" as const);
  const userId = await requireUserId();
  const parsed = localizedprofileSchema(locale).safeParse({
    name: formData.get("name"),
    income: formData.get("income"),
    emergencyMonths: formData.get("emergencyMonths"),
    savingsTargetPct: formData.get("savingsTargetPct"),
  });
  if (!parsed.success) return { error: translateServer(locale, parsed.error.issues[0]?.message ?? translateServer(locale, "Confira os campos.")) };

  const monthlyIncomeCents = Math.abs(parseMoneyToCents(parsed.data.income));
  if (monthlyIncomeCents > MAX_CENTS) return { error: translateServer(locale, "Valor muito alto.") };

  await db
    .update(users)
    .set({
      name: parsed.data.name,
      monthlyIncomeCents,
      emergencyMonths: parsed.data.emergencyMonths,
      savingsTargetPct: parsed.data.savingsTargetPct,
      updatedAt: new Date(),
    })
    .where(eq(users.id, userId));

  revalidatePath("/", "layout");
  for (const path of [
    "/configuracoes",
    "/painel",
    "/metas",
    "/usuario",
    "/orcamento",
    "/dividas",
    "/recorrentes",
    "/projecoes",
  ]) {
    revalidatePath(path);
  }
  return { ok: true };
}

export async function completeOnboarding(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const locale = await import("@/lib/i18n/server").then(({ getLocale }) => getLocale()).catch(() => "pt-BR" as const);
  const userId = await requireUserId();
  const usageProfile = formData.get("usageProfile");
  if (!isUsageProfile(usageProfile)) return { error: translateServer(locale, "Escolha como quer usar o app.") };
  const parsed = onboardingCalibrationSchema.safeParse({ usageProfile, income: formData.get("income"),
    emergencyMonths: formData.get("emergencyMonths") ?? undefined, savingsTargetPct: formData.get("savingsTargetPct") ?? undefined });
  if (!parsed.success) return { error: translateServer(locale, parsed.error.issues[0]?.message ?? translateServer(locale, "Confira os campos.")) };

  const changed = await db
    .update(users)
    .set({
      usageProfile,
      monthlyIncomeCents: parsed.data.income,
      emergencyMonths: parsed.data.emergencyMonths,
      savingsTargetPct: parsed.data.savingsTargetPct,
      onboardedAt: new Date(),
      updatedAt: new Date(),
    })
    .where(eq(users.id, userId)).returning({ id: users.id });
  if (!changed.length) return { error: translateServer(locale, "Usuário não encontrado.") };
  revalidatePath("/", "layout");
  redirect("/painel");
}

export async function createAccount(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const locale = await import("@/lib/i18n/server").then(({ getLocale }) => getLocale()).catch(() => "pt-BR" as const);
  const userId = await requireUserId();
  const restriction = await getProfileRestriction(userId, "manual-entry");
  if (restriction) return { error: translateServer(locale, restriction) };
  const parsed = accountSchema.safeParse({
    name: formData.get("name"),
    type: formData.get("type"),
    institution: formData.get("institution") || undefined,
    color: formData.get("color") || undefined,
    closingDay: formData.get("closingDay"),
    dueDay: formData.get("dueDay"),
  });
  if (!parsed.success) return { error: translateServer(locale, parsed.error.issues[0]?.message ?? translateServer(locale, "Confira os campos.")) };

  const isCard = parsed.data.type === "CREDIT_CARD";

  await db.insert(accounts).values({
    userId,
    name: parsed.data.name,
    type: parsed.data.type,
    institution: parsed.data.institution || null,
    color: parsed.data.color || "#294f59",
    closingDay: isCard ? (parsed.data.closingDay ?? null) : null,
    dueDay: isCard ? (parsed.data.dueDay ?? null) : null,
  });

  revalidatePath("/", "layout");
  for (const path of [
    "/contas",
    "/configuracoes",
    "/importar",
    "/lancamentos",
    "/painel",
    "/metas",
    "/recorrentes",
    "/projecoes",
    "/contas-a-pagar",
  ]) {
    revalidatePath(path);
  }
  return { ok: true };
}

function localizedcategorySchema(locale: Locale) { return z.object({
  name: safeNameSchema(2, 100, translateServer(locale, "Dê um nome para a categoria.")),
  kind: z.enum(["INCOME", "EXPENSE"]),
  nature: z.enum(["FIXED", "VARIABLE"]),
  color: safeOptionalTextSchema(50),
  keywords: safeOptionalTextSchema(500),
}); }


export async function createCategory(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const locale = await import("@/lib/i18n/server").then(({ getLocale }) => getLocale()).catch(() => "pt-BR" as const);
  const userId = await requireUserId();
  const parsed = localizedcategorySchema(locale).safeParse({
    name: formData.get("name"),
    kind: formData.get("kind"),
    nature: formData.get("nature"),
    color: formData.get("color") || undefined,
    keywords: formData.get("keywords") || undefined,
  });
  if (!parsed.success) return { error: translateServer(locale, parsed.error.issues[0]?.message ?? translateServer(locale, "Confira os campos.")) };

  const keywords = (parsed.data.keywords ?? "")
    .split(",")
    .map((k) => k.trim())
    .filter(Boolean);

  try {
    await db.insert(categories).values({
      userId,
      name: parsed.data.name,
      kind: parsed.data.kind,
      nature: parsed.data.kind === "INCOME" ? "VARIABLE" : parsed.data.nature,
      color: parsed.data.color || "#64748b",
      keywords,
    });
  } catch {
    return { error: translateServer(locale, "Já existe uma categoria com esse nome.") };
  }

  revalidatePath("/", "layout");
  for (const path of [
    "/configuracoes",
    "/lancamentos",
    "/orcamento",
    "/painel",
    "/importar",
    "/recorrentes",
  ]) {
    revalidatePath(path);
  }
  return { ok: true };
}

/**
 * Define o saldo inicial da conta e a data em que ele valia.
 * Lançamentos anteriores a essa data param de contar no saldo — é assim que
 * você concilia com o extrato do banco sem apagar histórico.
 */
export async function saveOpeningBalance(input: {
  accountId: string;
  amount: string;
  date?: string | null;
}): Promise<ActionState> {
  const locale = await import("@/lib/i18n/server").then(({ getLocale }) => getLocale()).catch(() => "pt-BR" as const);
  const userId = await requireUserId();
  const restriction = await getProfileRestriction(userId, "manual-entry");
  if (restriction) return { error: translateServer(locale, restriction) };
  if (input.date && (!/^\d{4}-\d{2}-\d{2}$/.test(input.date) || !Number.isFinite(new Date(`${input.date}T00:00:00.000Z`).getTime()) || new Date(`${input.date}T00:00:00.000Z`).toISOString().slice(0, 10) !== input.date)) {
    return { error: translateServer(locale, "Informe uma data válida.") };
  }

  const [account] = await db
    .select({ id: accounts.id, financeMode: accounts.financeMode })
    .from(accounts)
    .where(and(eq(accounts.id, input.accountId), eq(accounts.userId, userId)))
    .limit(1);
  if (!account) return { error: translateServer(locale, "Conta não encontrada.") };
  if (account.financeMode === "integracao") return { error: translateServer(locale, "O saldo inicial fica preservado enquanto a conta está integrada.") };

  const openingBalanceCents = parseMoneyToCents(input.amount);
  if (Math.abs(openingBalanceCents) > MAX_CENTS) return { error: translateServer(locale, "Valor muito alto.") };

  await db
    .update(accounts)
    .set({
      openingBalanceCents,
      openingBalanceDate: input.date ? new Date(`${input.date}T00:00:00.000Z`) : null,
    })
    .where(and(eq(accounts.id, input.accountId), eq(accounts.userId, userId)));

  for (const path of [
    "/contas",
    "/configuracoes",
    "/painel",
    "/metas",
    "/projecoes",
    "/insights",
    "/contas-a-pagar",
  ]) {
    revalidatePath(path);
  }
  return { ok: true };
}

export async function updateCategory(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const locale = await import("@/lib/i18n/server").then(({ getLocale }) => getLocale()).catch(() => "pt-BR" as const);
  const userId = await requireUserId();
  const id = String(formData.get("id") ?? "");
  if (!id) return { error: translateServer(locale, "Categoria não encontrada.") };

  const parsed = localizedcategorySchema(locale).safeParse({
    name: formData.get("name"),
    kind: formData.get("kind"),
    nature: formData.get("nature"),
    color: formData.get("color") || undefined,
    keywords: formData.get("keywords") || undefined,
  });
  if (!parsed.success) return { error: translateServer(locale, parsed.error.issues[0]?.message ?? translateServer(locale, "Confira os campos.")) };

  const [existing] = await db
    .select({ id: categories.id })
    .from(categories)
    .where(and(eq(categories.id, id), eq(categories.userId, userId)))
    .limit(1);
  if (!existing) return { error: translateServer(locale, "Categoria não encontrada.") };

  const keywords = (parsed.data.keywords ?? "")
    .split(",")
    .map((k) => k.trim())
    .filter(Boolean);

  try {
    await db
      .update(categories)
      .set({
        name: parsed.data.name,
        kind: parsed.data.kind,
        nature: parsed.data.kind === "INCOME" ? "VARIABLE" : parsed.data.nature,
        color: parsed.data.color || "#64748b",
        keywords,
      })
      .where(and(eq(categories.id, id), eq(categories.userId, userId)));
  } catch {
    return { error: translateServer(locale, "Já existe uma categoria com esse nome.") };
  }

  revalidatePath("/", "layout");
  for (const path of [
    "/configuracoes",
    "/lancamentos",
    "/orcamento",
    "/painel",
    "/insights",
    "/importar",
    "/recorrentes",
  ]) {
    revalidatePath(path);
  }
  return { ok: true };
}

export async function deleteCategory(id: string): Promise<ActionState> {
  const locale = await import("@/lib/i18n/server").then(({ getLocale }) => getLocale()).catch(() => "pt-BR" as const);
  const userId = await requireUserId();
  if (typeof id !== "string" || !id.trim()) {
    return { error: translateServer(locale, "Categoria não encontrada.") };
  }
  try {
    await db
      .update(categories)
      .set({ archived: true })
      .where(and(eq(categories.id, id), eq(categories.userId, userId)));
    revalidatePath("/", "layout");
    for (const path of [
      "/configuracoes",
      "/lancamentos",
      "/orcamento",
      "/painel",
      "/insights",
      "/importar",
      "/recorrentes",
    ]) {
      revalidatePath(path);
    }
    return { ok: true };
  } catch {
    return { error: translateServer(locale, "Não foi possível arquivar a categoria. Tente novamente.") };
  }
}

export async function deleteAccount(id: string): Promise<ActionState> {
  const locale = await import("@/lib/i18n/server").then(({ getLocale }) => getLocale()).catch(() => "pt-BR" as const);
  const userId = await requireUserId();
  if (typeof id !== "string" || !id.trim()) {
    return { error: translateServer(locale, "Conta não encontrada.") };
  }
  try {
    await db
      .update(accounts)
      .set({ archived: true })
      .where(and(eq(accounts.id, id), eq(accounts.userId, userId)));
    revalidatePath("/", "layout");
    for (const path of [
      "/configuracoes",
      "/contas",
      "/importar",
      "/lancamentos",
      "/painel",
      "/metas",
      "/recorrentes",
      "/projecoes",
      "/contas-a-pagar",
    ]) {
      revalidatePath(path);
    }
    return { ok: true };
  } catch {
    return { error: translateServer(locale, "Não foi possível arquivar a conta. Tente novamente.") };
  }
}

type RecalcInvoiceRow = {
  id: string;
  date: Date;
  description: string;
  amountCents: number;
  invoiceRef: string | null;
  installmentGroupId: string | null;
  installmentNumber: number | null;
  installmentTotal: number | null;
};

function computeRecalculatedInvoiceRefs(
  rows: RecalcInvoiceRow[],
  closingDay: number | null,
  dueDay: number | null,
): Map<string | null, string[]> {
  const updatesByRef = new Map<string | null, string[]>();
  const record = (row: RecalcInvoiceRow, nextRef: string | null) => {
    if (nextRef === row.invoiceRef) return;
    const list = updatesByRef.get(nextRef);
    if (list) list.push(row.id);
    else updatesByRef.set(nextRef, [row.id]);
  };

  const manualGroups = new Map<string, RecalcInvoiceRow[]>();
  const ungroupedInstallments: RecalcInvoiceRow[] = [];
  const standalone: RecalcInvoiceRow[] = [];

  for (const row of rows) {
    if (row.installmentGroupId) {
      const list = manualGroups.get(row.installmentGroupId);
      if (list) list.push(row);
      else manualGroups.set(row.installmentGroupId, [row]);
    } else if (
      row.installmentNumber !== null &&
      row.installmentTotal !== null &&
      Number.isInteger(row.installmentNumber) &&
      Number.isInteger(row.installmentTotal) &&
      row.installmentNumber >= 1 &&
      row.installmentTotal >= 2 &&
      row.installmentTotal <= MAX_INSTALLMENT_TOTAL &&
      row.installmentNumber <= row.installmentTotal
    ) {
      ungroupedInstallments.push(row);
    } else {
      standalone.push(row);
    }
  }

  for (const row of standalone) {
    const nextRef = resolveTransactionInvoiceRef({
      accountType: "CREDIT_CARD",
      closingDay,
      dueDay,
      date: row.date,
    });
    record(row, nextRef);
  }

  const processGroup = (group: RecalcInvoiceRow[]) => {
    const sorted = [...group].sort((a, b) => {
      const numDiff = (a.installmentNumber ?? Number.MAX_SAFE_INTEGER) - (b.installmentNumber ?? Number.MAX_SAFE_INTEGER);
      if (numDiff !== 0) return numDiff;
      return a.date.getTime() - b.date.getTime();
    });
    const anchor = sorted[0]!;
    const anchorNumber = anchor.installmentNumber;
    const anchorRef = resolveTransactionInvoiceRef({
      accountType: "CREDIT_CARD",
      closingDay,
      dueDay,
      date: anchor.date,
    });

    for (const row of sorted) {
      let nextRef: string | null;
      if (
        anchorRef &&
        anchorNumber !== null &&
        row.installmentNumber !== null &&
        row.installmentNumber >= anchorNumber
      ) {
        nextRef = invoiceRefForInstallment(anchorRef, 1 + (row.installmentNumber - anchorNumber));
      } else {
        nextRef = resolveTransactionInvoiceRef({
          accountType: "CREDIT_CARD",
          closingDay,
          dueDay,
          date: row.date,
        });
      }
      record(row, nextRef);
    }
  };

  for (const group of manualGroups.values()) {
    processGroup(group);
  }

  if (ungroupedInstallments.length > 0) {
    const clusters = clusterInstallmentItems(ungroupedInstallments, (row) => ({
      bucketKey: `${normalizeInstallmentDescription(row.description, row.installmentNumber, row.installmentTotal)}|${row.installmentTotal}`,
      amountAbs: Math.abs(row.amountCents),
      installmentTotal: row.installmentTotal!,
    }));
    for (const cluster of clusters) {
      const seenNumbers = new Set<number>();
      let hasDuplicate = false;
      for (const item of cluster.items) {
        if (seenNumbers.has(item.installmentNumber!)) {
          hasDuplicate = true;
          break;
        }
        seenNumbers.add(item.installmentNumber!);
      }
      if (!hasDuplicate) {
        processGroup(cluster.items);
      } else {
        for (const row of cluster.items) {
          const nextRef = resolveTransactionInvoiceRef({
            accountType: "CREDIT_CARD",
            closingDay,
            dueDay,
            date: row.date,
          });
          record(row, nextRef);
        }
      }
    }
  }

  return updatesByRef;
}

export async function updateAccount(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const locale = await import("@/lib/i18n/server").then(({ getLocale }) => getLocale()).catch(() => "pt-BR" as const);
  const userId = await requireUserId();
  const id = String(formData.get("id") ?? "");
  if (!id) return { error: translateServer(locale, "Conta não encontrada.") };

  const parsed = accountSchema.safeParse({
    name: formData.get("name"),
    type: formData.get("type"),
    institution: formData.get("institution") || undefined,
    color: formData.get("color") || undefined,
    closingDay: formData.get("closingDay"),
    dueDay: formData.get("dueDay"),
  });
  if (!parsed.success) return { error: translateServer(locale, parsed.error.issues[0]?.message ?? translateServer(locale, "Confira os campos.")) };

  const [existing] = await db
    .select({
      id: accounts.id,
      type: accounts.type,
      financeMode: accounts.financeMode,
      closingDay: accounts.closingDay,
      dueDay: accounts.dueDay,
    })
    .from(accounts)
    .where(and(eq(accounts.id, id), eq(accounts.userId, userId)))
    .limit(1);
  if (!existing) return { error: translateServer(locale, "Conta não encontrada.") };
  if (existing.financeMode === "integracao" && parsed.data.type !== existing.type) {
    return { error: translateServer(locale, "Desvincule a conta em Configurações → Integração antes de alterar o tipo.") };
  }

  const isCard = parsed.data.type === "CREDIT_CARD";
  const nextClosingDay = isCard ? (parsed.data.closingDay ?? null) : null;
  const nextDueDay = isCard ? (parsed.data.dueDay ?? null) : null;
  const cycleChanged =
    isCard && (nextClosingDay !== existing.closingDay || nextDueDay !== existing.dueDay);

  await db.transaction(async (tx) => {
    await tx
      .update(accounts)
      .set({
        name: parsed.data.name,
        type: parsed.data.type,
        institution: parsed.data.institution || null,
        color: parsed.data.color || "#294f59",
        closingDay: nextClosingDay,
        dueDay: nextDueDay,
      })
      .where(and(eq(accounts.id, id), eq(accounts.userId, userId)));

    if (cycleChanged) {
      const candidateRows = await tx
        .select({
          id: transactions.id,
          date: transactions.date,
          description: transactions.description,
          amountCents: transactions.amountCents,
          invoiceRef: transactions.invoiceRef,
          installmentGroupId: transactions.installmentGroupId,
          installmentNumber: transactions.installmentNumber,
          installmentTotal: transactions.installmentTotal,
        })
        .from(transactions)
        .where(
          and(
            eq(transactions.userId, userId),
            eq(transactions.accountId, id),
            eq(transactions.isCardPayment, false),
            or(
              eq(transactions.origin, "MANUAL"),
              eq(transactions.externalStatus, "PENDING"),
            ),
          ),
        );

      const updatesByRef = computeRecalculatedInvoiceRefs(candidateRows, nextClosingDay, nextDueDay);
      const updatedAt = new Date();
      for (const [nextRef, txIds] of updatesByRef) {
        for (let i = 0; i < txIds.length; i += 250) {
          await tx
            .update(transactions)
            .set({ invoiceRef: nextRef, updatedAt })
            .where(
              and(
                eq(transactions.userId, userId),
                eq(transactions.accountId, id),
                eq(transactions.isCardPayment, false),
                or(
                  eq(transactions.origin, "MANUAL"),
                  eq(transactions.externalStatus, "PENDING"),
                ),
                inArray(transactions.id, txIds.slice(i, i + 250)),
              ),
            );
        }
      }
    }
  });

  revalidatePath("/", "layout");
  for (const path of [
    "/configuracoes",
    "/contas",
    "/importar",
    "/lancamentos",
    "/painel",
    "/metas",
    "/recorrentes",
    "/projecoes",
    "/insights",
    "/contas-a-pagar",
  ]) {
    revalidatePath(path);
  }
  return { ok: true };
}

/** Reverte o arquivamento — a conta volta a aparecer em todo o sistema. */
export async function restoreAccount(id: string): Promise<ActionState> {
  const locale = await import("@/lib/i18n/server").then(({ getLocale }) => getLocale()).catch(() => "pt-BR" as const);
  const userId = await requireUserId();
  if (typeof id !== "string" || !id.trim()) {
    return { error: translateServer(locale, "Conta não encontrada.") };
  }
  try {
    await db
      .update(accounts)
      .set({ archived: false })
      .where(and(eq(accounts.id, id), eq(accounts.userId, userId)));
    revalidatePath("/", "layout");
    for (const path of [
      "/configuracoes",
      "/contas",
      "/importar",
      "/lancamentos",
      "/painel",
      "/metas",
      "/recorrentes",
      "/projecoes",
      "/contas-a-pagar",
    ]) {
      revalidatePath(path);
    }
    return { ok: true };
  } catch {
    return { error: translateServer(locale, "Não foi possível reativar a conta. Tente novamente.") };
  }
}

/**
 * Apaga a conta de vez — só funciona em conta já arquivada (o `where` exige
 * `archived = true`, então mesmo uma chamada indevida não apaga uma conta em
 * uso). Por causa do `onDelete: "cascade"` no schema, isso também apaga para
 * sempre os lançamentos, recorrências e lotes de importação daquela conta —
 * a UI precisa avisar isso antes de chamar.
 */
export async function deleteAccountPermanently(id: string): Promise<ActionState> {
  const locale = await import("@/lib/i18n/server").then(({ getLocale }) => getLocale()).catch(() => "pt-BR" as const);
  const userId = await requireUserId();
  if (typeof id !== "string" || !id.trim()) {
    return { error: translateServer(locale, "Conta não encontrada.") };
  }
  try {
    await db
      .delete(accounts)
      .where(and(eq(accounts.id, id), eq(accounts.userId, userId), eq(accounts.archived, true)));
    revalidatePath("/", "layout");
    for (const path of [
      "/configuracoes",
      "/contas",
      "/painel",
      "/lancamentos",
      "/orcamento",
      "/insights",
      "/importar",
      "/metas",
      "/recorrentes",
      "/projecoes",
      "/contas-a-pagar",
    ]) {
      revalidatePath(path);
    }
    return { ok: true };
  } catch {
    return { error: translateServer(locale, "Não foi possível excluir a conta. Tente novamente.") };
  }
}
