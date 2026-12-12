"use server";

import { revalidatePath } from "next/cache";
import { db } from "@/db";
import { requireUserId } from "@/lib/auth";
import { recategorizeUserTransactions } from "@/server/categorization/recategorize";

export async function recategorizeUncategorizedTransactions() {
  const userId = await requireUserId();
  const result = await recategorizeUserTransactions(db, userId, { bootstrapHistory: true });
  revalidatePath("/lancamentos");
  revalidatePath("/painel");
  return { ok: true, updated: result.updated, counts: result.byLayer };
}
