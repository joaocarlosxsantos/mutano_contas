"use server";

import { revalidatePath } from "next/cache";
import { eq } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/db";
import { users } from "@/db/schema";
import { requireUserId } from "@/lib/auth";
import { translateServer } from "@/lib/i18n/dictionaries/server";

const monthKeySchema = z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/);

export async function completeMonthlyReview(
  monthKey: string,
): Promise<{ ok?: boolean; error?: string }> {
  const locale = await import("@/lib/i18n/server")
    .then(({ getLocale }) => getLocale())
    .catch(() => "pt-BR" as const);

  try {
    const userId = await requireUserId();

    const parsed = monthKeySchema.safeParse(monthKey);
    if (!parsed.success) {
      return { error: translateServer(locale, "Mês inválido.") };
    }

    await db
      .update(users)
      .set({ lastReviewedMonth: parsed.data, updatedAt: new Date() })
      .where(eq(users.id, userId));

    revalidatePath("/painel");
    return { ok: true };
  } catch (err) {
    console.error("completeMonthlyReview error:", err);
    return { error: translateServer(locale, "Não foi possível concluir. Tente novamente.") };
  }
}
