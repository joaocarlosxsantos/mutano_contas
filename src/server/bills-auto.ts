import { and, desc, eq, gt, inArray, sql } from "drizzle-orm";
import { db } from "@/db";
import { billParticipants, bills } from "@/db/schema";
import { ESTIMATED_BILL_NOTE } from "@/lib/bills";
import type { MonthRef } from "@/lib/dates";
import { getBillRulesStatus } from "@/server/queries";

export { ESTIMATED_BILL_NOTE };

export type EnsureBillsResult = {
  created: number;
  estimatedCount: number;
};

/**
 * Gera automaticamente as contas do mês para as regras recorrentes pendentes
 * do usuário. Regras INDIVIDUAL recebem como estimativa inicial o `totalCents`
 * da conta mais recente anterior ao mês alvo com valor > 0, marcadas em `note`
 * com `ESTIMATED_BILL_NOTE`. Regras GROUP nascem zeradas (0).
 */
export async function ensureBillsForMonth(
  userId: string,
  ref: MonthRef,
  ruleId?: string,
): Promise<EnsureBillsResult> {
  const status = await getBillRulesStatus(userId, ref);
  const target = ruleId ? status.pending.filter((r) => r.id === ruleId) : status.pending;
  if (!target.length) return { created: 0, estimatedCount: 0 };

  const individualRuleIds = target.filter((r) => r.type === "INDIVIDUAL").map((r) => r.id);
  const estimatedByRule = new Map<string, number>();

  if (individualRuleIds.length > 0) {
    const targetSerial = ref.year * 12 + ref.month;
    const previousRows = await db
      .select({
        ruleId: bills.ruleId,
        totalCents: bills.totalCents,
      })
      .from(bills)
      .where(
        and(
          eq(bills.userId, userId),
          inArray(bills.ruleId, individualRuleIds),
          gt(bills.totalCents, 0),
          sql`(${bills.year} * 12 + ${bills.month}) < ${targetSerial}`,
        ),
      )
      .orderBy(desc(bills.year), desc(bills.month));

    for (const row of previousRows) {
      if (row.ruleId && !estimatedByRule.has(row.ruleId)) {
        estimatedByRule.set(row.ruleId, row.totalCents);
      }
    }
  }

  let created = 0;
  let estimatedCount = 0;

  await db.transaction(async (tx) => {
    const inserted = await tx
      .insert(bills)
      .values(
        target.map((rule) => {
          const estimatedCents = rule.type === "INDIVIDUAL" ? (estimatedByRule.get(rule.id) ?? 0) : 0;
          const hasEstimate = estimatedCents > 0;
          return {
            userId,
            ruleId: rule.id,
            groupingId: rule.groupingId,
            name: rule.name,
            type: rule.type,
            year: ref.year,
            month: ref.month,
            totalCents: hasEstimate ? estimatedCents : 0,
            note: hasEstimate ? ESTIMATED_BILL_NOTE : null,
            dueDay: rule.dueDay ?? null,
            paid: false,
          };
        }),
      )
      // Uma geração por regra por mês (índice único) — concorrência/duplicação é idempotente.
      .onConflictDoNothing()
      .returning({ id: bills.id, ruleId: bills.ruleId, note: bills.note });

    created = inserted.length;
    if (!inserted.length) return;

    estimatedCount = inserted.filter((row) => row.note === ESTIMATED_BILL_NOTE).length;

    const ruleById = new Map(target.map((r) => [r.id, r]));
    const participantValues: Array<typeof billParticipants.$inferInsert> = [];
    for (const bill of inserted) {
      if (!bill.ruleId) continue;
      const rule = ruleById.get(bill.ruleId);
      if (rule?.type === "GROUP" && rule.participants.length) {
        for (const p of rule.participants) {
          participantValues.push({
            billId: bill.id,
            name: p.name,
            phone: p.phone,
            amountCents: 0,
          });
        }
      }
    }

    if (participantValues.length > 0) {
      await tx.insert(billParticipants).values(participantValues);
    }
  });

  return { created, estimatedCount };
}
