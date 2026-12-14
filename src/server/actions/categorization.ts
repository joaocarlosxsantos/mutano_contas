"use server";

import { revalidatePath } from "next/cache";
import { db } from "@/db";
import { requireUserId } from "@/lib/auth";
import { recategorizeUserTransactions } from "@/server/categorization/recategorize";

export async function recategorizeUncategorizedTransactions() {
  const userId = await requireUserId();
  try {
    const result = await recategorizeUserTransactions(db, userId, { bootstrapHistory: true });
    revalidatePath("/lancamentos");
    revalidatePath("/painel");
    return { ok: true as const, updated: result.updated, counts: result.byLayer };
  } catch (error) {
    console.error("[recategorizeUncategorizedTransactions]", error);
    return { ok: false as const, error: "Falha ao categorizar." };
  }
}
