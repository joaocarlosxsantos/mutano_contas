"use server";

import { translateServer } from "@/lib/i18n/dictionaries/server";
import { revalidatePath } from "next/cache";
import { and, eq, inArray, sql } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/db";
import { budgets, categories } from "@/db/schema";
import { requireUserId } from "@/lib/auth";
import { parseMoneyToCents, MAX_CENTS } from "@/lib/money";
import { shiftMonth, type MonthRef } from "@/lib/dates";

export type ActionState = { error?: string; ok?: boolean };

const monthRefSchema = z.object({
  year: z.number().int().min(2000).max(2100),
  month: z.number().int().min(1).max(12),
});

const categoryIdSchema = z.string().trim().min(1);

const setBudgetSchema = monthRefSchema.extend({
  categoryId: categoryIdSchema,
  amount: z.string(),
});

const removeBudgetSchema = monthRefSchema.extend({
  categoryId: categoryIdSchema,
});

const toggleBudgetRolloverSchema = monthRefSchema.extend({
  categoryId: categoryIdSchema,
  rollover: z.boolean(),
});

const suggestFromHistorySchema = z.object({
  ref: monthRefSchema,
  months: z.number().int().min(1).max(24),
});

const applyBudgetSuggestionSchema = monthRefSchema.extend({
  categoryId: categoryIdSchema,
  limitCents: z.number().int().positive().max(MAX_CENTS),
});

const applyAllBudgetSuggestionsSchema = z.object({
  ref: monthRefSchema,
  items: z
    .array(
      z.object({
        categoryId: categoryIdSchema,
        limitCents: z.number().int().positive().max(MAX_CENTS),
      }),
    )
    .min(1),
});

function refresh() {
  revalidatePath("/orcamento");
  revalidatePath("/painel");
  revalidatePath("/metas");
}

/**
 * Define (ou atualiza) o limite de uma categoria no mês.
 * Limite zero remove o orçamento — é o jeito natural de "desligar" pela interface.
 */
export async function setBudget(input: {
  categoryId: string;
  year: number;
  month: number;
  amount: string;
}): Promise<ActionState> {
  const locale = await import("@/lib/i18n/server").then(({ getLocale }) => getLocale()).catch(() => "pt-BR" as const);
  try {
    const userId = await requireUserId();

    const parsed = setBudgetSchema.safeParse(input);
    if (!parsed.success) {
      return { error: translateServer(locale, "Período inválido.") };
    }
    const { categoryId, year, month, amount } = parsed.data;

    const [category] = await db
      .select({ id: categories.id, kind: categories.kind })
      .from(categories)
      .where(and(eq(categories.id, categoryId), eq(categories.userId, userId)))
      .limit(1);

    if (!category) return { error: translateServer(locale, "Categoria não encontrada.") };
    if (category.kind !== "EXPENSE") {
      return { error: translateServer(locale, "Só faz sentido definir limite para categorias de gasto.") };
    }

    const limitCents = Math.abs(parseMoneyToCents(amount));

    if (limitCents > MAX_CENTS) return { error: translateServer(locale, "Valor muito alto.") };

    if (limitCents === 0) {
      return removeBudget(categoryId, year, month);
    }

    await db
      .insert(budgets)
      .values({
        userId,
        categoryId,
        periodYear: year,
        periodMonth: month,
        limitCents,
      })
      .onConflictDoUpdate({
        target: [budgets.userId, budgets.categoryId, budgets.periodYear, budgets.periodMonth],
        set: { limitCents, updatedAt: new Date() },
      });

    refresh();
    return { ok: true };
  } catch (err) {
    console.error("setBudget error:", err);
    return { error: translateServer(locale, "Não foi possível concluir. Tente novamente.") };
  }
}

export async function removeBudget(categoryId: string, year: number, month: number): Promise<ActionState> {
  const locale = await import("@/lib/i18n/server").then(({ getLocale }) => getLocale()).catch(() => "pt-BR" as const);
  try {
    const userId = await requireUserId();

    const parsed = removeBudgetSchema.safeParse({ categoryId, year, month });
    if (!parsed.success) {
      return { error: translateServer(locale, "Período inválido.") };
    }

    await db
      .delete(budgets)
      .where(
        and(
          eq(budgets.userId, userId),
          eq(budgets.categoryId, parsed.data.categoryId),
          eq(budgets.periodYear, parsed.data.year),
          eq(budgets.periodMonth, parsed.data.month),
        ),
      );

    refresh();
    return { ok: true };
  } catch (err) {
    console.error("removeBudget error:", err);
    return { error: translateServer(locale, "Não foi possível concluir. Tente novamente.") };
  }
}

export async function toggleBudgetRollover(input: {
  categoryId: string;
  year: number;
  month: number;
  rollover: boolean;
}): Promise<ActionState> {
  const locale = await import("@/lib/i18n/server").then(({ getLocale }) => getLocale()).catch(() => "pt-BR" as const);
  try {
    const userId = await requireUserId();

    const parsed = toggleBudgetRolloverSchema.safeParse(input);
    if (!parsed.success) {
      return { error: translateServer(locale, "Período inválido.") };
    }

    const updated = await db
      .update(budgets)
      .set({ rollover: parsed.data.rollover, updatedAt: new Date() })
      .where(
        and(
          eq(budgets.userId, userId),
          eq(budgets.categoryId, parsed.data.categoryId),
          eq(budgets.periodYear, parsed.data.year),
          eq(budgets.periodMonth, parsed.data.month),
        ),
      )
      .returning({ id: budgets.id });

    if (!updated.length) {
      return { error: translateServer(locale, "Defina um limite antes de ativar o rollover.") };
    }

    refresh();
    return { ok: true };
  } catch (err) {
    console.error("toggleBudgetRollover error:", err);
    return { error: translateServer(locale, "Não foi possível concluir. Tente novamente.") };
  }
}

/**
 * Copia os limites do mês anterior para o mês atual.
 * Não sobrescreve limites já definidos — o que você ajustou continua valendo.
 */
export async function copyPreviousMonth(ref: MonthRef): Promise<{ copied: number; error?: string }> {
  const locale = await import("@/lib/i18n/server").then(({ getLocale }) => getLocale()).catch(() => "pt-BR" as const);
  try {
    const userId = await requireUserId();

    const parsed = monthRefSchema.safeParse(ref);
    if (!parsed.success) {
      return { copied: 0, error: translateServer(locale, "Período inválido.") };
    }
    const validRef = parsed.data;
    const previous = shiftMonth(validRef, -1);

    const source = await db
      .select({
        categoryId: budgets.categoryId,
        limitCents: budgets.limitCents,
        rollover: budgets.rollover,
      })
      .from(budgets)
      .where(
        and(
          eq(budgets.userId, userId),
          eq(budgets.periodYear, previous.year),
          eq(budgets.periodMonth, previous.month),
        ),
      );

    if (!source.length) return { copied: 0, error: translateServer(locale, "O mês anterior não tem nenhum limite definido.") };

    const inserted = await db
      .insert(budgets)
      .values(
        source.map((b) => ({
          userId,
          categoryId: b.categoryId,
          periodYear: validRef.year,
          periodMonth: validRef.month,
          limitCents: b.limitCents,
          rollover: b.rollover,
        })),
      )
      .onConflictDoNothing()
      .returning({ id: budgets.id });

    refresh();
    return { copied: inserted.length };
  } catch (err) {
    console.error("copyPreviousMonth error:", err);
    return { copied: 0, error: translateServer(locale, "Não foi possível concluir. Tente novamente.") };
  }
}

/**
 * Sugere um limite por categoria a partir da média gasta nos últimos meses.
 * Ponto de partida honesto: orçamento que ignora o histórico não se sustenta.
 */
export async function suggestFromHistory(
  ref: MonthRef,
  months = 3,
): Promise<{ applied: number; error?: string }> {
  const locale = await import("@/lib/i18n/server").then(({ getLocale }) => getLocale()).catch(() => "pt-BR" as const);
  try {
    const userId = await requireUserId();

    const parsed = suggestFromHistorySchema.safeParse({ ref, months });
    if (!parsed.success) {
      return { applied: 0, error: translateServer(locale, "Período inválido.") };
    }

    const { getCategoryBreakdown } = await import("@/server/queries");

    const refs = Array.from({ length: parsed.data.months }, (_, i) =>
      shiftMonth(parsed.data.ref, -(i + 1)),
    );
    const breakdowns = await Promise.all(refs.map((r) => getCategoryBreakdown(userId, r)));

    const totals = new Map<string, { sum: number; months: number }>();
    for (const list of breakdowns) {
      for (const slice of list) {
        if (slice.id === "sem-categoria") continue;
        const entry = totals.get(slice.id) ?? { sum: 0, months: 0 };
        entry.sum += slice.totalCents;
        entry.months += 1;
        totals.set(slice.id, entry);
      }
    }

    if (!totals.size) return { applied: 0 };

    const values = [...totals.entries()].map(([categoryId, { sum, months: n }]) => ({
      userId,
      categoryId,
      periodYear: ref.year,
      periodMonth: ref.month,
      // Arredonda para a dezena de reais mais próxima — limite quebrado não ajuda ninguém.
      limitCents: Math.max(1000, Math.round(sum / n / 1000) * 1000),
    }));

    const inserted = await db
      .insert(budgets)
      .values(values)
      .onConflictDoNothing()
      .returning({ id: budgets.id });

    refresh();
    return { applied: inserted.length };
  } catch (err) {
    console.error("suggestFromHistory error:", err);
    return { applied: 0, error: translateServer(locale, "Não foi possível concluir. Tente novamente.") };
  }
}

/**
 * Aplica a sugestão automática para uma categoria individual.
 */
export async function applyBudgetSuggestion(input: {
  categoryId: string;
  year: number;
  month: number;
  limitCents: number;
}): Promise<ActionState> {
  const locale = await import("@/lib/i18n/server").then(({ getLocale }) => getLocale()).catch(() => "pt-BR" as const);
  try {
    const userId = await requireUserId();

    const parsed = applyBudgetSuggestionSchema.safeParse(input);
    if (!parsed.success) {
      const hasLimitError = parsed.error.issues.some((issue) => issue.path[0] === "limitCents");
      return {
        error: translateServer(locale, hasLimitError ? "Valor sugerido inválido." : "Período inválido."),
      };
    }
    const { categoryId, year, month, limitCents } = parsed.data;

    const [category] = await db
      .select({ id: categories.id, kind: categories.kind })
      .from(categories)
      .where(and(eq(categories.id, categoryId), eq(categories.userId, userId)))
      .limit(1);

    if (!category) return { error: translateServer(locale, "Categoria não encontrada.") };
    if (category.kind !== "EXPENSE") {
      return { error: translateServer(locale, "Só faz sentido definir limite para categorias de gasto.") };
    }

    await db
      .insert(budgets)
      .values({
        userId,
        categoryId,
        periodYear: year,
        periodMonth: month,
        limitCents,
      })
      .onConflictDoUpdate({
        target: [budgets.userId, budgets.categoryId, budgets.periodYear, budgets.periodMonth],
        set: { limitCents, updatedAt: new Date() },
      });

    refresh();
    return { ok: true };
  } catch (err) {
    console.error("applyBudgetSuggestion error:", err);
    return { error: translateServer(locale, "Não foi possível concluir. Tente novamente.") };
  }
}

/**
 * Aplica sugestões automáticas em lote para várias categorias.
 */
export async function applyAllBudgetSuggestions(
  ref: MonthRef,
  items: Array<{ categoryId: string; limitCents: number }>,
): Promise<{ applied: number; error?: string }> {
  const locale = await import("@/lib/i18n/server").then(({ getLocale }) => getLocale()).catch(() => "pt-BR" as const);
  try {
    const userId = await requireUserId();

    const refParsed = monthRefSchema.safeParse(ref);
    if (!refParsed.success) {
      return { applied: 0, error: translateServer(locale, "Período inválido.") };
    }

    const batchParsed = applyAllBudgetSuggestionsSchema.safeParse({ ref, items });
    if (!batchParsed.success) {
      return { applied: 0, error: translateServer(locale, "Dados inválidos.") };
    }
    const validItems = batchParsed.data.items;

    // Garante que só categorias de despesa do próprio usuário sejam atualizadas
    const categoryIds = [...new Set(validItems.map((i) => i.categoryId))];
    const userCategories = await db
      .select({ id: categories.id })
      .from(categories)
      .where(
        and(
          eq(categories.userId, userId),
          eq(categories.kind, "EXPENSE"),
          inArray(categories.id, categoryIds),
        ),
      );

    const allowedIds = new Set(userCategories.map((c) => c.id));
    const toUpsert = validItems.filter((i) => allowedIds.has(i.categoryId));

    if (toUpsert.length === 0) {
      return { applied: 0 };
    }

    const dedupedUpsert = [...new Map(toUpsert.map((item) => [item.categoryId, item])).values()];
    const now = new Date();
    await db
      .insert(budgets)
      .values(
        dedupedUpsert.map((item) => ({
          userId,
          categoryId: item.categoryId,
          periodYear: ref.year,
          periodMonth: ref.month,
          limitCents: item.limitCents,
        })),
      )
      .onConflictDoUpdate({
        target: [budgets.userId, budgets.categoryId, budgets.periodYear, budgets.periodMonth],
        set: { limitCents: sql`excluded.limit_cents`, updatedAt: now },
      });

    refresh();
    return { applied: dedupedUpsert.length };
  } catch (err) {
    console.error("applyAllBudgetSuggestions error:", err);
    return { applied: 0, error: translateServer(locale, "Não foi possível concluir. Tente novamente.") };
  }
}
