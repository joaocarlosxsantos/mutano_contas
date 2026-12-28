"use server";

import type { Locale } from "@/lib/i18n/config";
import { translateServer } from "@/lib/i18n/dictionaries/server";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { createId } from "@/lib/id";
import { and, eq } from "drizzle-orm";
import { db } from "@/db";
import { accounts, goalContributions, goals, transactions } from "@/db/schema";
import { requireUserId } from "@/lib/auth";
import { effectiveDelta } from "@/lib/effectiveDelta";
import { parseMoneyToCents, MAX_CENTS } from "@/lib/money";
import { transferLegs } from "@/lib/transfers";
import {
  safeNameSchema,
  safeNotesSchema,
  safeOptionalTextSchema,
} from "@/server/validation/sanitization";

export type ActionState = { error?: string; ok?: boolean };

function refresh() {
  for (const path of ["/metas", "/painel", "/projecoes", "/contas", "/orcamento", "/lancamentos"]) {
    revalidatePath(path);
  }
}

async function resolveGoalAccountId(
  userId: string,
  rawAccountId: unknown,
  locale: Locale,
): Promise<{ accountId: string | null; error?: undefined } | { accountId?: undefined; error: string }> {
  const normalized = typeof rawAccountId === "string" ? rawAccountId.trim() : "";
  if (!normalized) {
    return { accountId: null };
  }

  const [account] = await db
    .select({ id: accounts.id, type: accounts.type })
    .from(accounts)
    .where(and(eq(accounts.id, normalized), eq(accounts.userId, userId), eq(accounts.archived, false)))
    .limit(1);

  if (!account || account.type === "CREDIT_CARD") {
    return { error: translateServer(locale, "Selecione uma conta válida para vincular a meta.") };
  }

  return { accountId: account.id };
}

function localizedgoalSchema(locale: Locale) { return z.object({
  name: safeNameSchema(2, 100, translateServer(locale, "Dê um nome para a meta.")),
  kind: z.enum(["EMERGENCY_FUND", "PURCHASE", "TRIP", "DEBT_PAYOFF", "INVESTMENT", "CUSTOM"]),
  target: z.string().min(1, translateServer(locale, "Informe o valor da meta.")),
  saved: z.string().optional(),
  targetDate: z.string().optional(),
  color: safeOptionalTextSchema(50),
  note: safeNotesSchema(2000),
}); }


export async function createGoal(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const locale = await import("@/lib/i18n/server").then(({ getLocale }) => getLocale()).catch(() => "pt-BR" as const);
  try {
    const userId = await requireUserId();
    const parsed = localizedgoalSchema(locale).safeParse({
      name: formData.get("name"),
      kind: formData.get("kind"),
      target: formData.get("target"),
      saved: formData.get("saved") || undefined,
      targetDate: formData.get("targetDate") || undefined,
      color: formData.get("color") || undefined,
      note: formData.get("note") || undefined,
    });
    if (!parsed.success) return { error: translateServer(locale, parsed.error.issues[0]?.message ?? translateServer(locale, "Confira os campos.")) };

    const d = parsed.data;
    const targetCents = Math.abs(parseMoneyToCents(d.target));
    if (targetCents > MAX_CENTS) return { error: translateServer(locale, "Valor muito alto.") };
    if (targetCents <= 0) return { error: translateServer(locale, "O valor da meta precisa ser maior que zero.") };

    const savedCents = Math.abs(parseMoneyToCents(d.saved ?? "0"));
    if (savedCents > MAX_CENTS) return { error: translateServer(locale, "Valor muito alto.") };

    const resolvedOrigin = await resolveGoalAccountId(userId, formData.get("accountId"), locale);
    if (resolvedOrigin.error) return { error: resolvedOrigin.error };

    await db.insert(goals).values({
      userId,
      name: d.name,
      kind: d.kind,
      targetCents,
      savedCents,
      targetDate: d.targetDate ? new Date(`${d.targetDate}T12:00:00.000Z`) : null,
      // a coluna guarda só hex (#rrggbb); qualquer outra coisa cai na cor padrão
      color: d.color && /^#[0-9a-fA-F]{6}$/.test(d.color) ? d.color : "#2349C9",
      note: d.note || null,
      accountId: resolvedOrigin.accountId,
    });

    refresh();
    return { ok: true };
  } catch (err) {
    console.error("createGoal error:", err);
    return { error: translateServer(locale, "Não foi possível concluir. Tente novamente.") };
  }
}

export async function contributeToGoal(goalId: string, formData: FormData): Promise<ActionState> {
  const locale = await import("@/lib/i18n/server").then(({ getLocale }) => getLocale()).catch(() => "pt-BR" as const);
  try {
    const userId = await requireUserId();
    const noteResult = safeNotesSchema(2000).safeParse(String(formData.get("note") ?? ""));
    if (!noteResult.success) return { error: translateServer(locale, noteResult.error.issues[0]?.message ?? translateServer(locale, "Anotação inválida.")) };
    const cents = Math.abs(parseMoneyToCents(String(formData.get("amount") ?? "")));
    if (cents > MAX_CENTS) return { error: translateServer(locale, "Valor muito alto.") };
    if (cents <= 0) return { error: translateServer(locale, "Informe um valor válido.") };

    const delta = String(formData.get("mode") ?? "add") === "withdraw" ? -cents : cents;
    const sourceAccountId = String(formData.get("sourceAccountId") ?? "").trim() || null;

    // Lê o saldo travando a linha (FOR UPDATE): o delta efetivo (piso em 0) é calculado sobre o
    // saldo atual e o mesmo valor vai para o UPDATE e para o histórico, sem corrida entre cliques.
    const outcome = await db.transaction(async (tx) => {
      const [goal] = await tx
        .select({ savedCents: goals.savedCents, accountId: goals.accountId })
        .from(goals)
        .where(and(eq(goals.id, goalId), eq(goals.userId, userId)))
        .for("update")
        .limit(1);
      if (!goal) return { status: "not_found" as const };

      let linkedAccount:
        | { id: string; financeMode: string; type: string; archived: boolean }
        | undefined;
      if (goal.accountId) {
        const [acc] = await tx
          .select({
            id: accounts.id,
            financeMode: accounts.financeMode,
            type: accounts.type,
            archived: accounts.archived,
          })
          .from(accounts)
          .where(and(eq(accounts.id, goal.accountId), eq(accounts.userId, userId)))
          .limit(1);
        linkedAccount = acc;
      }

      if (sourceAccountId) {
        if (!goal.accountId) {
          return {
            status: "error" as const,
            error: translateServer(locale, "Metas externas não aceitam transferência entre contas."),
          };
        }
        if (sourceAccountId === goal.accountId) {
          return {
            status: "error" as const,
            error: translateServer(locale, "A conta de origem deve ser diferente da conta vinculada à meta."),
          };
        }
        if (
          !linkedAccount ||
          linkedAccount.archived ||
          linkedAccount.financeMode === "integracao" ||
          linkedAccount.type === "CREDIT_CARD"
        ) {
          return {
            status: "error" as const,
            error: translateServer(locale, "A conta vinculada à meta não aceita transferências manuais."),
          };
        }

        const [sourceAccount] = await tx
          .select({
            id: accounts.id,
            financeMode: accounts.financeMode,
            type: accounts.type,
            archived: accounts.archived,
          })
          .from(accounts)
          .where(and(eq(accounts.id, sourceAccountId), eq(accounts.userId, userId), eq(accounts.archived, false)))
          .limit(1);

        if (!sourceAccount || sourceAccount.financeMode === "integracao" || sourceAccount.type === "CREDIT_CARD") {
          return {
            status: "error" as const,
            error: translateServer(locale, "Selecione uma conta manual válida como origem da transferência."),
          };
        }
      }

      const applied = effectiveDelta(goal.savedCents, delta);
      if (applied === 0) return { status: "ok" as const };
      if (goal.savedCents + applied > MAX_CENTS) return { status: "max" as const };

      const now = new Date();
      await tx
        .update(goals)
        .set({ savedCents: goal.savedCents + applied, updatedAt: now })
        .where(and(eq(goals.id, goalId), eq(goals.userId, userId)));
      await tx.insert(goalContributions).values({
        goalId,
        deltaCents: applied,
        note: noteResult.data || null,
      });

      if (sourceAccountId && goal.accountId) {
        const legs =
          applied > 0
            ? transferLegs(sourceAccountId, goal.accountId, applied, now, noteResult.data || null, createId())
            : transferLegs(goal.accountId, sourceAccountId, Math.abs(applied), now, noteResult.data || null, createId());
        await tx.insert(transactions).values(legs.map((leg) => ({ ...leg, userId })));
      }

      return { status: "ok" as const };
    });
    if (outcome.status === "not_found") return { error: translateServer(locale, "Meta não encontrada.") };
    if (outcome.status === "max") return { error: translateServer(locale, "Valor muito alto.") };
    if (outcome.status === "error") return { error: outcome.error };

    refresh();
    return { ok: true };
  } catch (err) {
    console.error("contributeToGoal error:", err);
    return { error: translateServer(locale, "Não foi possível concluir. Tente novamente.") };
  }
}

export async function deleteGoal(goalId: string): Promise<ActionState> {
  const locale = await import("@/lib/i18n/server").then(({ getLocale }) => getLocale()).catch(() => "pt-BR" as const);
  try {
    const userId = await requireUserId();
    const result = await db
      .delete(goals)
      .where(and(eq(goals.id, goalId), eq(goals.userId, userId)))
      .returning({ id: goals.id });
    if (result.length === 0) return { error: translateServer(locale, "Não encontrado.") };
    refresh();
    return { ok: true };
  } catch (err) {
    console.error("deleteGoal error:", err);
    return { error: translateServer(locale, "Não foi possível concluir. Tente novamente.") };
  }
}

export async function updateGoalOrigin(goalId: string, accountId: string | null): Promise<ActionState> {
  const locale = await import("@/lib/i18n/server").then(({ getLocale }) => getLocale()).catch(() => "pt-BR" as const);
  try {
    const userId = await requireUserId();
    const resolvedOrigin = await resolveGoalAccountId(userId, accountId, locale);
    if (resolvedOrigin.error) return { error: resolvedOrigin.error };

    const updated = await db
      .update(goals)
      .set({ accountId: resolvedOrigin.accountId, updatedAt: new Date() })
      .where(and(eq(goals.id, goalId), eq(goals.userId, userId)))
      .returning({ id: goals.id });

    if (updated.length === 0) return { error: translateServer(locale, "Meta não encontrada.") };

    refresh();
    return { ok: true };
  } catch (err) {
    console.error("updateGoalOrigin error:", err);
    return { error: translateServer(locale, "Não foi possível concluir. Tente novamente.") };
  }
}

/** Cria (ou atualiza) a meta de reserva de emergência calculada pelo sistema. */
export async function upsertEmergencyGoal(targetCents: number, accountId?: string | null): Promise<ActionState> {
  const locale = await import("@/lib/i18n/server").then(({ getLocale }) => getLocale()).catch(() => "pt-BR" as const);
  try {
    const userId = await requireUserId();
    if (!Number.isSafeInteger(targetCents) || targetCents <= 0 || targetCents > MAX_CENTS) {
      return { error: translateServer(locale, "Valor inválido.") };
    }

    let resolvedAccountId: string | null | undefined;
    if (accountId !== undefined) {
      const resolved = await resolveGoalAccountId(userId, accountId, locale);
      if (resolved.error) return { error: resolved.error };
      resolvedAccountId = resolved.accountId;
    }

    const [existing] = await db
      .select({ id: goals.id })
      .from(goals)
      .where(and(eq(goals.userId, userId), eq(goals.kind, "EMERGENCY_FUND")))
      .limit(1);

    if (existing) {
      await db
        .update(goals)
        .set({
          targetCents,
          archived: false,
          ...(resolvedAccountId !== undefined ? { accountId: resolvedAccountId } : {}),
          updatedAt: new Date(),
        })
        .where(and(eq(goals.id, existing.id), eq(goals.userId, userId)));
    } else {
      await db.insert(goals).values({
        userId,
        name: translateServer(locale, "Reserva de emergência"),
        kind: "EMERGENCY_FUND",
        targetCents,
        color: "#0891b2",
        note: translateServer(locale, "Dinheiro para imprevistos. Deve ficar em algo com liquidez diária."),
        ...(resolvedAccountId !== undefined ? { accountId: resolvedAccountId } : {}),
      });
    }

    refresh();
    return { ok: true };
  } catch (err) {
    console.error("upsertEmergencyGoal error:", err);
    return { error: translateServer(locale, "Não foi possível concluir. Tente novamente.") };
  }
}
