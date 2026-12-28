"use server";

import type { Locale } from "@/lib/i18n/config";
import { translateServer } from "@/lib/i18n/dictionaries/server";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { and, eq } from "drizzle-orm";
import { db } from "@/db";
import { accounts, categories, users } from "@/db/schema";
import { requireUserId } from "@/lib/auth";
import { getProfileRestriction } from "@/server/usage-profile";
import { isUsageProfile } from "@/lib/usage-profile";
import { onboardingCalibrationSchema } from "@/lib/onboarding";
import { accountSchema } from "@/lib/account-schema";
import { parseMoneyToCents, MAX_CENTS } from "@/lib/money";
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
    .select({ id: accounts.id, financeMode: accounts.financeMode })
    .from(accounts)
    .where(and(eq(accounts.id, id), eq(accounts.userId, userId)))
    .limit(1);
  if (!existing) return { error: translateServer(locale, "Conta não encontrada.") };
  if (existing.financeMode === "integracao") return { error: translateServer(locale, "Desvincule a conta em Configurações → Integração antes de alterar o tipo.") };

  const isCard = parsed.data.type === "CREDIT_CARD";

  await db
    .update(accounts)
    .set({
      name: parsed.data.name,
      type: parsed.data.type,
      institution: parsed.data.institution || null,
      color: parsed.data.color || "#294f59",
      closingDay: isCard ? (parsed.data.closingDay ?? null) : null,
      dueDay: isCard ? (parsed.data.dueDay ?? null) : null,
    })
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
