"use server";

import type { Locale } from "@/lib/i18n/config";
import { translateServer } from "@/lib/i18n/dictionaries/server";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { createId } from "@/lib/id";
import { and, eq, inArray, sql } from "drizzle-orm";
import { db } from "@/db";
import { accounts, goalContributions, goalRecurringRules, goals, transactions } from "@/db/schema";
import { requireUserId } from "@/lib/auth";
import { parseMoneyToCents, MAX_CENTS } from "@/lib/money";
import { transferLegs } from "@/lib/transfers";
import type { MonthRef } from "@/lib/dates";
import { dateForMonth } from "@/lib/installments";
import { safeNotesSchema } from "@/server/validation/sanitization";

export type ActionState = { error?: string; ok?: boolean };

function refresh() {
  for (const path of ["/metas", "/painel", "/projecoes", "/contas", "/orcamento", "/lancamentos"]) {
    revalidatePath(path);
  }
}

function localizedruleSchema(locale: Locale) { return z.object({
  goalId: z.string().min(1, translateServer(locale, "Escolha a meta.")),
  amount: z.string().min(1, translateServer(locale, "Informe o valor.")),
  dayOfMonth: z.coerce.number().int().min(1).max(31),
  note: safeNotesSchema(2000),
  startMonth: z.string().regex(/^\d{4}-\d{2}$/, translateServer(locale, "Informe o mês de início.")),
  endMonth: z.string().optional(),
}); }


export async function createGoalRecurringRule(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const locale = await import("@/lib/i18n/server").then(({ getLocale }) => getLocale()).catch(() => "pt-BR" as const);
  try {
    const userId = await requireUserId();

    const parsed = localizedruleSchema(locale).safeParse({
      goalId: formData.get("goalId"),
      amount: formData.get("amount"),
      dayOfMonth: formData.get("dayOfMonth"),
      note: formData.get("note") || undefined,
      startMonth: formData.get("startMonth"),
      endMonth: formData.get("endMonth") || undefined,
    });
    if (!parsed.success) return { error: translateServer(locale, parsed.error.issues[0]?.message ?? translateServer(locale, "Confira os campos.")) };

    const d = parsed.data;
    const amountCents = Math.abs(parseMoneyToCents(d.amount));
    if (amountCents > MAX_CENTS) return { error: translateServer(locale, "Valor muito alto.") };
    if (amountCents <= 0) return { error: translateServer(locale, "O valor precisa ser maior que zero.") };

    const [goal] = await db
      .select({ id: goals.id, accountId: goals.accountId })
      .from(goals)
      .where(and(eq(goals.id, d.goalId), eq(goals.userId, userId)))
      .limit(1);
    if (!goal) return { error: translateServer(locale, "Meta não encontrada.") };

    if (goal.accountId) {
      const [linkedAccount] = await db
        .select({ id: accounts.id, financeMode: accounts.financeMode })
        .from(accounts)
        .where(and(eq(accounts.id, goal.accountId), eq(accounts.userId, userId)))
        .limit(1);
      if (linkedAccount?.financeMode === "integracao") {
        return {
          error: translateServer(
            locale,
            "Esta meta está vinculada a uma conta Open Finance. O saldo é atualizado automaticamente — desvincule a conta para usar aporte recorrente manual.",
          ),
        };
      }
    }

    const [startYear, startMonth] = d.startMonth.split("-").map(Number);
    const end = d.endMonth && /^\d{4}-\d{2}$/.test(d.endMonth) ? d.endMonth.split("-").map(Number) : null;

    if (end && end[0] * 12 + end[1] < startYear * 12 + startMonth) {
      return { error: translateServer(locale, "O mês final não pode ser anterior ao inicial.") };
    }

    await db.insert(goalRecurringRules).values({
      userId,
      goalId: d.goalId,
      amountCents,
      dayOfMonth: d.dayOfMonth,
      note: d.note || null,
      startYear,
      startMonth,
      endYear: end ? end[0] : null,
      endMonth: end ? end[1] : null,
    });

    refresh();
    return { ok: true };
  } catch (err) {
    console.error("createGoalRecurringRule error:", err);
    return { error: translateServer(locale, "Não foi possível concluir. Tente novamente.") };
  }
}

export async function toggleGoalRecurringRule(id: string, active: boolean): Promise<ActionState> {
  const locale = await import("@/lib/i18n/server").then(({ getLocale }) => getLocale()).catch(() => "pt-BR" as const);
  try {
    const userId = await requireUserId();
    await db
      .update(goalRecurringRules)
      .set({ active, updatedAt: new Date() })
      .where(and(eq(goalRecurringRules.id, id), eq(goalRecurringRules.userId, userId)));
    refresh();
    return { ok: true };
  } catch (err) {
    console.error("toggleGoalRecurringRule error:", err);
    return { error: translateServer(locale, "Não foi possível concluir. Tente novamente.") };
  }
}

/** Apaga a regra. Os aportes já gerados continuam na meta — apagar histórico
 * junto tiraria dinheiro que a pessoa já contava como guardado. */
export async function deleteGoalRecurringRule(id: string): Promise<ActionState> {
  const locale = await import("@/lib/i18n/server").then(({ getLocale }) => getLocale()).catch(() => "pt-BR" as const);
  try {
    const userId = await requireUserId();
    await db
      .delete(goalRecurringRules)
      .where(and(eq(goalRecurringRules.id, id), eq(goalRecurringRules.userId, userId)));
    refresh();
    return { ok: true };
  } catch (err) {
    console.error("deleteGoalRecurringRule error:", err);
    return { error: translateServer(locale, "Não foi possível concluir. Tente novamente.") };
  }
}

/** Gera os aportes de todas as regras vigentes que ainda não caíram no mês. */
export async function generateGoalRecurring(
  ref: MonthRef,
  ruleId?: string,
  sourceAccountId?: string | null,
): Promise<{ created: number; skippedIntegrated?: number; error?: string }> {
  const locale = await import("@/lib/i18n/server").then(({ getLocale }) => getLocale()).catch(() => "pt-BR" as const);
  try {
    const userId = await requireUserId();
    const { getGoalRecurringStatus } = await import("@/server/queries");

    const status = await getGoalRecurringStatus(userId, ref);
    const target = ruleId ? status.pending.filter((r) => r.id === ruleId) : status.pending;

    if (!target.length) return { created: 0, error: translateServer(locale, "Nada pendente para gerar neste mês.") };

    const uniqueGoalIds = Array.from(new Set(target.map((r) => r.goalId)));
    const goalRows = await db
      .select({ id: goals.id, accountId: goals.accountId })
      .from(goals)
      .where(and(eq(goals.userId, userId), inArray(goals.id, uniqueGoalIds)))
      .limit(uniqueGoalIds.length);

    const goalAccountById = new Map<string, string | null>();
    for (const g of goalRows) {
      goalAccountById.set(g.id, g.accountId ?? null);
    }

    const linkedAccountIds = Array.from(
      new Set(goalRows.map((g) => g.accountId).filter((id): id is string => Boolean(id))),
    );
    const accountById = new Map<string, { id: string; financeMode: string; type: string; archived: boolean }>();
    if (linkedAccountIds.length > 0) {
      const accountRows = await db
        .select({
          id: accounts.id,
          financeMode: accounts.financeMode,
          type: accounts.type,
          archived: accounts.archived,
        })
        .from(accounts)
        .where(and(eq(accounts.userId, userId), inArray(accounts.id, linkedAccountIds)))
        .limit(linkedAccountIds.length);
      for (const acc of accountRows) {
        accountById.set(acc.id, acc);
      }
    }

    let skippedIntegrated = 0;
    const eligibleTarget = target.filter((rule) => {
      const linkedAccountId = goalAccountById.get(rule.goalId);
      const linkedAccount = linkedAccountId ? accountById.get(linkedAccountId) : undefined;
      if (linkedAccount?.financeMode === "integracao") {
        skippedIntegrated += 1;
        return false;
      }
      return true;
    });

    if (!eligibleTarget.length) {
      return {
        created: 0,
        skippedIntegrated,
        error: translateServer(
          locale,
          "As metas selecionadas estão vinculadas a contas Open Finance e são atualizadas automaticamente.",
        ),
      };
    }

    const normalizedSourceId = typeof sourceAccountId === "string" ? sourceAccountId.trim() || null : null;
    if (normalizedSourceId) {
      const [sourceAccount] = await db
        .select({
          id: accounts.id,
          financeMode: accounts.financeMode,
          type: accounts.type,
          archived: accounts.archived,
        })
        .from(accounts)
        .where(and(eq(accounts.id, normalizedSourceId), eq(accounts.userId, userId), eq(accounts.archived, false)))
        .limit(1);

      if (!sourceAccount || sourceAccount.financeMode !== "manual" || sourceAccount.type === "CREDIT_CARD") {
        return {
          created: 0,
          ...(skippedIntegrated > 0 ? { skippedIntegrated } : {}),
          error: translateServer(locale, "Selecione uma conta manual válida como origem da transferência."),
        };
      }

      for (const rule of eligibleTarget) {
        const targetAccountId = goalAccountById.get(rule.goalId);
        const targetAccount = targetAccountId ? accountById.get(targetAccountId) : undefined;
        if (!targetAccountId) {
          return {
            created: 0,
            ...(skippedIntegrated > 0 ? { skippedIntegrated } : {}),
            error: translateServer(locale, "Metas externas não aceitam transferência entre contas."),
          };
        }
        if (
          !targetAccount ||
          targetAccount.archived ||
          targetAccount.financeMode !== "manual" ||
          targetAccount.type === "CREDIT_CARD"
        ) {
          return {
            created: 0,
            ...(skippedIntegrated > 0 ? { skippedIntegrated } : {}),
            error: translateServer(locale, "A conta vinculada à meta não aceita transferências manuais."),
          };
        }
        if (targetAccountId === normalizedSourceId) {
          return {
            created: 0,
            ...(skippedIntegrated > 0 ? { skippedIntegrated } : {}),
            error: translateServer(locale, "A conta de origem deve ser diferente da conta vinculada à meta."),
          };
        }
      }
    }

    let created = 0;
    await db.transaction(async (tx) => {
      const inserted = await tx
        .insert(goalContributions)
        .values(
          eligibleTarget.map((rule) => ({
            goalId: rule.goalId,
            deltaCents: rule.amountCents,
            date: dateForMonth(ref, rule.dayOfMonth),
            note: rule.note ?? translateServer(locale, "Aporte automático"),
            recurringRuleId: rule.id,
          })),
        )
        // Uma geração por regra por dia (índice único) — clicar duas vezes
        // não duplica o aporte.
        .onConflictDoNothing()
        .returning({
          goalId: goalContributions.goalId,
          deltaCents: goalContributions.deltaCents,
          recurringRuleId: goalContributions.recurringRuleId,
        });

      created = inserted.length;
      if (!inserted.length) return;

      const deltaByGoal = new Map<string, number>();
      const transferRows: Array<ReturnType<typeof transferLegs>[number] & { userId: string }> = [];

      for (let i = 0; i < inserted.length; i++) {
        const row = inserted[i]!;
        const fallback = inserted.length === eligibleTarget.length ? eligibleTarget[i] : undefined;
        const rule =
          (row.recurringRuleId ? eligibleTarget.find((r) => r.id === row.recurringRuleId) : undefined) ?? fallback;
        const goalId = row.goalId ?? rule?.goalId;
        const deltaCents = typeof row.deltaCents === "number" ? row.deltaCents : rule?.amountCents;
        if (!goalId || typeof deltaCents !== "number") continue;
        deltaByGoal.set(goalId, (deltaByGoal.get(goalId) ?? 0) + deltaCents);

        if (normalizedSourceId && deltaCents > 0) {
          const targetAccountId = goalAccountById.get(goalId);
          const targetAccount = targetAccountId ? accountById.get(targetAccountId) : undefined;
          if (
            targetAccountId &&
            targetAccountId !== normalizedSourceId &&
            targetAccount &&
            !targetAccount.archived &&
            targetAccount.financeMode === "manual" &&
            targetAccount.type !== "CREDIT_CARD"
          ) {
            const date = rule ? dateForMonth(ref, rule.dayOfMonth) : new Date();
            const note = rule?.note ?? translateServer(locale, "Aporte automático");
            const legs = transferLegs(normalizedSourceId, targetAccountId, deltaCents, date, note, createId());
            for (const leg of legs) {
              transferRows.push({ ...leg, userId });
            }
          }
        }
      }

      const now = new Date();
      for (const [goalId, delta] of deltaByGoal) {
        await tx
          .update(goals)
          .set({ savedCents: sql`${goals.savedCents} + ${delta}`, updatedAt: now })
          .where(and(eq(goals.id, goalId), eq(goals.userId, userId)));
      }

      if (transferRows.length > 0) {
        await tx.insert(transactions).values(transferRows);
      }
    });

    refresh();
    return { created, ...(skippedIntegrated > 0 ? { skippedIntegrated } : {}) };
  } catch (err) {
    console.error("generateGoalRecurring error:", err);
    return { created: 0, error: translateServer(locale, "Não foi possível concluir. Tente novamente.") };
  }
}
