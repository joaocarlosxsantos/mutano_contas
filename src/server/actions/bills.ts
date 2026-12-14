"use server";

import type { Locale } from "@/lib/i18n/config";
import { translateServer } from "@/lib/i18n/dictionaries/server";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { and, eq, inArray, sql } from "drizzle-orm";
import { db } from "@/db";
import {
  billGroupings,
  billParticipants,
  billRuleParticipants,
  billRules,
  bills,
} from "@/db/schema";
import { requireUserId } from "@/lib/auth";
import { parseMoneyToCents, formatCents, MAX_CENTS } from "@/lib/money";
import { checkManualSplit, recalculateSplit, splitBillEqually } from "@/lib/bills";
import { shiftMonth } from "@/lib/dates";
import { billMonthSchema } from "@/server/validation/bill-month";
import { safeNameSchema, sanitizeFreeText } from "@/server/validation/sanitization";

export type ActionState = { error?: string; ok?: boolean };

function localizeddueDaySchema(locale: Locale) { return z.preprocess((v) => {
  if (v === "" || v === null || v === undefined) return null;
  const num = Number(v);
  return Number.isFinite(num) ? num : NaN;
}, z.number({ message: translateServer(locale, "Dia de vencimento deve estar entre 1 e 31.") }).int(translateServer(locale, "Dia de vencimento deve estar entre 1 e 31.")).min(1, translateServer(locale, "Dia de vencimento deve estar entre 1 e 31.")).max(31, translateServer(locale, "Dia de vencimento deve estar entre 1 e 31.")).nullable().optional()); }
const dueDaySchema = localizeddueDaySchema("pt-BR");


/**
 * "Contas a pagar" fica inteiramente fora dos lançamentos e relatórios
 * financeiros — decisão do João: é só organização e controle, não mexe no
 * Painel nem em nenhum relatório. Por isso `refresh` só revalida a própria
 * seção.
 */
function refresh() {
  revalidatePath("/contas-a-pagar");
}

/**
 * Confere que o agrupamento pertence mesmo a quem está criando a conta —
 * mesma checagem que `updateBillGrouping` já faz ao mover uma conta existente,
 * só que também na criação (sem isso, dava pra criar uma conta apontando para
 * o `groupingId` de outra pessoa, vazando o nome/cor do agrupamento dela).
 */
async function verifyGroupingOwnership(userId: string, groupingId: string | null): Promise<string | null> {
  const locale = await import("@/lib/i18n/server").then(({ getLocale }) => getLocale()).catch(() => "pt-BR" as const);
  if (!groupingId) return null;
  const [grouping] = await db
    .select({ id: billGroupings.id })
    .from(billGroupings)
    .where(and(eq(billGroupings.id, groupingId), eq(billGroupings.userId, userId)))
    .limit(1);
  return grouping ? null : translateServer(locale, "Agrupamento não encontrado.");
}

// ---------------------------------------------------------------- agrupamentos

function localizedgroupingSchema(locale: Locale) { return z.object({
  name: safeNameSchema(1, 100, translateServer(locale, "Dê um nome ao agrupamento.")),
  color: z.string().trim().min(1).max(50),
}); }


export async function createBillGrouping(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const locale = await import("@/lib/i18n/server").then(({ getLocale }) => getLocale()).catch(() => "pt-BR" as const);
  try {
    const userId = await requireUserId();
    const parsed = localizedgroupingSchema(locale).safeParse({
      name: formData.get("name"),
      color: formData.get("color"),
    });
    if (!parsed.success) return { error: translateServer(locale, parsed.error.issues[0]?.message ?? translateServer(locale, "Confira os campos.")) };

    await db.insert(billGroupings).values({ userId, name: parsed.data.name, color: parsed.data.color });
    refresh();
    return { ok: true };
  } catch (err) {
    console.error("createBillGrouping error:", err);
    return { error: translateServer(locale, "Não foi possível concluir. Tente novamente.") };
  }
}

export async function archiveBillGrouping(id: string): Promise<ActionState> {
  const locale = await import("@/lib/i18n/server").then(({ getLocale }) => getLocale()).catch(() => "pt-BR" as const);
  try {
    const userId = await requireUserId();
    // O diálogo de confirmação avisa que as contas ficam "sem agrupamento" — por
    // isso o groupingId é zerado nas contas e nas regras, não só marcado como
    // arquivado no agrupamento em si. Sem isso, o nome do agrupamento arquivado
    // continuaria aparecendo como cabeçalho na lista de contas do mês.
    await db.transaction(async (tx) => {
      const [grouping] = await tx
        .select({ id: billGroupings.id })
        .from(billGroupings)
        .where(and(eq(billGroupings.id, id), eq(billGroupings.userId, userId)));
      if (!grouping) return;

      await tx
        .update(billGroupings)
        .set({ archived: true })
        .where(and(eq(billGroupings.id, id), eq(billGroupings.userId, userId)));
      await tx
        .update(bills)
        .set({ groupingId: null })
        .where(and(eq(bills.groupingId, id), eq(bills.userId, userId)));
      await tx
        .update(billRules)
        .set({ groupingId: null })
        .where(and(eq(billRules.groupingId, id), eq(billRules.userId, userId)));
    });
    refresh();
    return { ok: true };
  } catch (err) {
    console.error("archiveBillGrouping error:", err);
    return { error: translateServer(locale, "Não foi possível concluir. Tente novamente.") };
  }
}

// ---------------------------------------------------------------- regras (recorrentes)

function readParticipants(formData: FormData): { name: string; phone: string | null }[] {
  const names = formData.getAll("participantName").map((v) => sanitizeFreeText(v, false).slice(0, 100));
  const phones = formData.getAll("participantPhone").map((v) => sanitizeFreeText(v, false).slice(0, 30));
  const out: { name: string; phone: string | null }[] = [];
  for (let i = 0; i < names.length; i++) {
    if (!names[i]) continue;
    out.push({ name: names[i], phone: phones[i] || null });
  }
  return out;
}

function localizedruleSchema(locale: Locale) { return z.object({
  name: safeNameSchema(1, 100, translateServer(locale, "Dê um nome à conta.")),
  type: z.enum(["INDIVIDUAL", "GROUP"]),
  groupingId: z.string().optional(),
  dueDay: dueDaySchema,
}); }


/** Cria o molde de uma conta recorrente. Nenhum valor em dinheiro mora aqui — cada mês tem o seu, preenchido na geração. */
export async function createBillRule(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const locale = await import("@/lib/i18n/server").then(({ getLocale }) => getLocale()).catch(() => "pt-BR" as const);
  try {
    const userId = await requireUserId();
    const parsed = localizedruleSchema(locale).safeParse({
      name: formData.get("name"),
      type: formData.get("type"),
      groupingId: formData.get("groupingId") || undefined,
      dueDay: formData.get("dueDay"),
    });
    if (!parsed.success) return { error: translateServer(locale, parsed.error.issues[0]?.message ?? translateServer(locale, "Confira os campos.")) };

    const d = parsed.data;
    const participants = d.type === "GROUP" ? readParticipants(formData) : [];
    if (d.type === "GROUP" && !participants.length) {
      return { error: translateServer(locale, "Informe ao menos uma pessoa para dividir a conta.") };
    }

    const groupingError = await verifyGroupingOwnership(userId, d.groupingId || null);
    if (groupingError) return { error: translateServer(locale, groupingError) };

    await db.transaction(async (tx) => {
      const [rule] = await tx
        .insert(billRules)
        .values({
          userId,
          name: d.name,
          type: d.type,
          groupingId: d.groupingId || null,
          dueDay: d.dueDay ?? null,
        })
        .returning({ id: billRules.id });

      if (participants.length) {
        await tx
          .insert(billRuleParticipants)
          .values(participants.map((p) => ({ ruleId: rule.id, name: p.name, phone: p.phone })));
      }
    });

    refresh();
    return { ok: true };
  } catch (err) {
    console.error("createBillRule error:", err);
    return { error: translateServer(locale, "Não foi possível concluir. Tente novamente.") };
  }
}

export async function toggleBillRule(id: string, active: boolean): Promise<ActionState> {
  const locale = await import("@/lib/i18n/server").then(({ getLocale }) => getLocale()).catch(() => "pt-BR" as const);
  try {
    const userId = await requireUserId();
    await db
      .update(billRules)
      .set({ active, updatedAt: new Date() })
      .where(and(eq(billRules.id, id), eq(billRules.userId, userId)));
    refresh();
    return { ok: true };
  } catch (err) {
    console.error("toggleBillRule error:", err);
    return { error: translateServer(locale, "Não foi possível concluir. Tente novamente.") };
  }
}

/** Apaga a regra. As contas já geradas continuam existindo (ficam avulsas — `ruleId` vira nulo), pelo mesmo motivo de Recorrentes: apagar histórico junto seria perder controle de algo que já aconteceu. */
export async function deleteBillRule(id: string): Promise<ActionState> {
  const locale = await import("@/lib/i18n/server").then(({ getLocale }) => getLocale()).catch(() => "pt-BR" as const);
  try {
    const userId = await requireUserId();
    await db.delete(billRules).where(and(eq(billRules.id, id), eq(billRules.userId, userId)));
    refresh();
    return { ok: true };
  } catch (err) {
    console.error("deleteBillRule error:", err);
    return { error: translateServer(locale, "Não foi possível concluir. Tente novamente.") };
  }
}

/**
 * Formulário único de "nova conta": o campo oculto `recurring` decide se vira
 * uma regra recorrente (sem valor, só o molde) ou uma conta avulsa (já com
 * ano/mês, valor ainda zero) — mesma UI, ação certa por baixo.
 */
export async function createBill(prev: ActionState, formData: FormData): Promise<ActionState> {

  return formData.get("recurring") === "1" ? createBillRule(prev, formData) : createOneOffBill(prev, formData);
}

// ---------------------------------------------------------------- geração mensal

/** Gera a conta deste mês para as regras recorrentes que ainda não geraram. */
export async function generateBillsForMonth(
  input: unknown,
  ruleId?: string,
): Promise<{ created: number; error?: string }> {
  const locale = await import("@/lib/i18n/server").then(({ getLocale }) => getLocale()).catch(() => "pt-BR" as const);
  try {
    const userId = await requireUserId();
    const parsed = billMonthSchema.safeParse(input);
    if (!parsed.success) return { created: 0, error: translateServer(locale, parsed.error.issues[0]?.message ?? translateServer(locale, "Mês inválido. Use YYYY-MM.")) };
    const ref = parsed.data;
    const { getBillRulesStatus } = await import("@/server/queries");

    const status = await getBillRulesStatus(userId, ref);
    const target = ruleId ? status.pending.filter((r) => r.id === ruleId) : status.pending;
    if (!target.length) return { created: 0, error: translateServer(locale, "Nada pendente para gerar neste mês.") };

    let created = 0;
    await db.transaction(async (tx) => {
      const inserted = await tx
        .insert(bills)
        .values(
          target.map((rule) => ({
            userId,
            ruleId: rule.id,
            groupingId: rule.groupingId,
            name: rule.name,
            type: rule.type,
            year: ref.year,
            month: ref.month,
            totalCents: 0,
            dueDay: rule.dueDay ?? null,
            paid: false,
          })),
        )
        // Uma geração por regra por mês (índice único) — clicar duas vezes não duplica.
        .onConflictDoNothing()
        .returning({ id: bills.id, ruleId: bills.ruleId });

      created = inserted.length;
      if (!inserted.length) return;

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

    refresh();
    return { created };
  } catch (err) {
    console.error("generateBillsForMonth error:", err);
    return { created: 0, error: translateServer(locale, "Não foi possível concluir. Tente novamente.") };
  }
}

// ---------------------------------------------------------------- conta avulsa

function localizedoneOffSchema(locale: Locale) { return z.object({
  name: safeNameSchema(1, 100, translateServer(locale, "Dê um nome à conta.")),
  type: z.enum(["INDIVIDUAL", "GROUP"]),
  groupingId: z.string().optional(),
  year: z.coerce.number().int().min(2000).max(2100, translateServer(locale, "Ano deve estar entre 2000 e 2100.")),
  month: z.coerce.number().int().min(1).max(12),
  dueDay: dueDaySchema,
}); }


/**
 * Conta "única daquele mês" — sem regra recorrente por trás. O valor total é
 * opcional na criação (dá pra deixar em branco e preencher depois, igual à
 * regra recorrente) — mas como essa já nasce presa a um mês, não custa deixar
 * preencher de uma vez. Em grupo, um valor informado aqui já nasce dividido
 * igualmente entre as pessoas — é só o ponto de partida, dá pra trocar pra
 * divisão manual depois editando a conta.
 */
export async function createOneOffBill(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const locale = await import("@/lib/i18n/server").then(({ getLocale }) => getLocale()).catch(() => "pt-BR" as const);
  try {
    const userId = await requireUserId();
    const parsed = localizedoneOffSchema(locale).safeParse({
      name: formData.get("name"),
      type: formData.get("type"),
      groupingId: formData.get("groupingId") || undefined,
      year: formData.get("year"),
      month: formData.get("month"),
      dueDay: formData.get("dueDay"),
    });
    if (!parsed.success) return { error: translateServer(locale, parsed.error.issues[0]?.message ?? translateServer(locale, "Confira os campos.")) };

    const d = parsed.data;
    const participants = d.type === "GROUP" ? readParticipants(formData) : [];
    if (d.type === "GROUP" && !participants.length) {
      return { error: translateServer(locale, "Informe ao menos uma pessoa para dividir a conta.") };
    }

    const groupingError = await verifyGroupingOwnership(userId, d.groupingId || null);
    if (groupingError) return { error: translateServer(locale, groupingError) };

    const totalCents = Math.abs(parseMoneyToCents(formData.get("total") as string | null));
    if (totalCents > MAX_CENTS) return { error: translateServer(locale, "Valor muito alto.") };
    const shares = totalCents > 0 && participants.length ? splitBillEqually(totalCents, participants.length) : null;

    await db.transaction(async (tx) => {
      const [bill] = await tx
        .insert(bills)
        .values({
          userId,
          ruleId: null,
          groupingId: d.groupingId || null,
          name: d.name,
          type: d.type,
          year: d.year,
          month: d.month,
          totalCents,
          dueDay: d.dueDay ?? null,
          paid: false,
        })
        .returning({ id: bills.id });

      if (participants.length) {
        await tx.insert(billParticipants).values(
          participants.map((p, i) => ({
            billId: bill.id,
            name: p.name,
            phone: p.phone,
            amountCents: shares ? shares[i] : 0,
          })),
        );
      }
    });

    refresh();
    return { ok: true };
  } catch (err) {
    console.error("createOneOffBill error:", err);
    return { error: translateServer(locale, "Não foi possível concluir. Tente novamente.") };
  }
}

// ---------------------------------------------------------------- participantes de uma conta

async function batchUpdateParticipantAmounts(
  tx: Parameters<Parameters<typeof db.transaction>[0]>[0],
  participants: { id: string }[],
  amounts: number[],
) {
  if (participants.length === 0) return;
  if (participants.length === 1) {
    await tx
      .update(billParticipants)
      .set({ amountCents: amounts[0] })
      .where(eq(billParticipants.id, participants[0].id));
    return;
  }
  const sqlChunks = [sql`case ${billParticipants.id}`];
  for (let i = 0; i < participants.length; i++) {
    sqlChunks.push(sql`when ${participants[i].id} then ${amounts[i]}::int`);
  }
  sqlChunks.push(sql`else ${billParticipants.amountCents} end`);
  const caseClause = sql.join(sqlChunks, sql.raw(" "));
  await tx
    .update(billParticipants)
    .set({ amountCents: caseClause })
    .where(inArray(billParticipants.id, participants.map((p) => p.id)));
}

export async function addBillParticipant(billId: string, name: string, phone?: string): Promise<ActionState> {
  const locale = await import("@/lib/i18n/server").then(({ getLocale }) => getLocale()).catch(() => "pt-BR" as const);
  try {
    const userId = await requireUserId();
    const trimmed = sanitizeFreeText(name).slice(0, 100).trim();
    const cleanPhone = phone ? sanitizeFreeText(phone).slice(0, 30).trim() : "";
    if (!trimmed) return { error: translateServer(locale, "Informe o nome.") };

    const [bill] = await db
      .select({ id: bills.id, type: bills.type, totalCents: bills.totalCents })
      .from(bills)
      .where(and(eq(bills.id, billId), eq(bills.userId, userId)))
      .limit(1);
    if (!bill) return { error: translateServer(locale, "Conta não encontrada.") };
    if (bill.type !== "GROUP") return { error: translateServer(locale, "Só contas em grupo têm participantes.") };

    await db.transaction(async (tx) => {
      const oldParticipants = await tx
        .select({ id: billParticipants.id, amountCents: billParticipants.amountCents })
        .from(billParticipants)
        .where(eq(billParticipants.billId, billId))
        .orderBy(billParticipants.createdAt, billParticipants.id);

      const oldAmounts = oldParticipants.map((p) => p.amountCents);
      const newCount = oldParticipants.length + 1;

      await tx.insert(billParticipants).values({ billId, name: trimmed, phone: cleanPhone || null });

      const allParticipants = await tx
        .select({ id: billParticipants.id })
        .from(billParticipants)
        .where(eq(billParticipants.billId, billId))
        .orderBy(billParticipants.createdAt, billParticipants.id);

      const newAmounts = recalculateSplit(bill.totalCents, oldAmounts, newCount);

      await batchUpdateParticipantAmounts(tx, allParticipants, newAmounts);
    });

    refresh();
    return { ok: true };
  } catch (err) {
    console.error("addBillParticipant error:", err);
    return { error: translateServer(locale, "Não foi possível concluir. Tente novamente.") };
  }
}

export async function removeBillParticipant(participantId: string): Promise<ActionState> {
  const locale = await import("@/lib/i18n/server").then(({ getLocale }) => getLocale()).catch(() => "pt-BR" as const);
  try {
    const userId = await requireUserId();
    const [row] = await db
      .select({ id: billParticipants.id, billId: bills.id, totalCents: bills.totalCents })
      .from(billParticipants)
      .innerJoin(bills, eq(bills.id, billParticipants.billId))
      .where(and(eq(billParticipants.id, participantId), eq(bills.userId, userId)))
      .limit(1);
    if (!row) return { error: translateServer(locale, "Participante não encontrado.") };

    await db.transaction(async (tx) => {
      const oldParticipants = await tx
        .select({ id: billParticipants.id, amountCents: billParticipants.amountCents })
        .from(billParticipants)
        .where(eq(billParticipants.billId, row.billId))
        .orderBy(billParticipants.createdAt, billParticipants.id);

      const oldAmounts = oldParticipants.map((p) => p.amountCents);
      const removedIndex = oldParticipants.findIndex((p) => p.id === participantId);

      await tx.delete(billParticipants).where(eq(billParticipants.id, participantId));

      const remainingParticipants = await tx
        .select({ id: billParticipants.id })
        .from(billParticipants)
        .where(eq(billParticipants.billId, row.billId))
        .orderBy(billParticipants.createdAt, billParticipants.id);

      const newCount = remainingParticipants.length;
      const newAmounts = recalculateSplit(row.totalCents, oldAmounts, newCount, removedIndex);

      await batchUpdateParticipantAmounts(tx, remainingParticipants, newAmounts);
    });

    refresh();
    return { ok: true };
  } catch (err) {
    console.error("removeBillParticipant error:", err);
    return { error: translateServer(locale, "Não foi possível concluir. Tente novamente.") };
  }
}

// ---------------------------------------------------------------- valor e divisão

/**
 * Define o valor total da conta do mês. Para conta em grupo, também divide
 * entre as pessoas — igualmente (sempre bate, sem perder centavo) ou
 * manualmente (validado: a soma tem que bater exatamente com o total, nem
 * faltar nem passar — é a regra que o João pediu).
 */
export async function updateBillAmount(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const locale = await import("@/lib/i18n/server").then(({ getLocale }) => getLocale()).catch(() => "pt-BR" as const);
  try {
    const userId = await requireUserId();
    const billId = formData.get("billId") as string | null;
    if (!billId) return { error: translateServer(locale, "Conta inválida.") };

    const [bill] = await db
      .select({ id: bills.id, type: bills.type })
      .from(bills)
      .where(and(eq(bills.id, billId), eq(bills.userId, userId)))
      .limit(1);
    if (!bill) return { error: translateServer(locale, "Conta não encontrada.") };

    let nextDueDay: number | null | undefined = undefined;
    if (formData.has("dueDay")) {
      const parsedDue = localizeddueDaySchema(locale).safeParse(formData.get("dueDay"));
      if (!parsedDue.success) {
        return { error: translateServer(locale, parsedDue.error.issues[0]?.message ?? "Dia de vencimento inválido.") };
      }
      nextDueDay = parsedDue.data ?? null;
    }

    const totalCents = Math.abs(parseMoneyToCents(formData.get("total") as string | null));
    if (totalCents <= 0) return { error: translateServer(locale, "O valor total precisa ser maior que zero.") };
    if (totalCents > MAX_CENTS) return { error: translateServer(locale, "Valor muito alto.") };

    const billUpdates: { totalCents: number; updatedAt: Date; dueDay?: number | null } = {
      totalCents,
      updatedAt: new Date(),
    };
    if (nextDueDay !== undefined) {
      billUpdates.dueDay = nextDueDay;
    }

    if (bill.type === "INDIVIDUAL") {
      await db.update(bills).set(billUpdates).where(and(eq(bills.id, billId), eq(bills.userId, userId)));
      refresh();
      return { ok: true };
    }

    const participants = await db
      .select({ id: billParticipants.id })
      .from(billParticipants)
      .where(eq(billParticipants.billId, billId));
    if (!participants.length) return { error: translateServer(locale, "Adicione ao menos uma pessoa antes de definir o valor.") };

    const mode = formData.get("mode") === "MANUAL" ? "MANUAL" : "EQUAL";

    let amounts: number[];
    if (mode === "EQUAL") {
      amounts = splitBillEqually(totalCents, participants.length);
    } else {
      amounts = participants.map((p) =>
        Math.abs(parseMoneyToCents(formData.get(`amount_${p.id}`) as string | null)),
      );
      const check = checkManualSplit(totalCents, amounts);
      if (!check.ok) {
        return {
          error:
            check.remainingCents > 0
              ? translateServer(locale, "Falta dividir {0} ainda.", formatCents(check.remainingCents, locale))
              : translateServer(locale, "A divisão passou o total em {0}.", formatCents(-check.remainingCents, locale)),
        };
      }
    }

    await db.transaction(async (tx) => {
      await tx.update(bills).set(billUpdates).where(and(eq(bills.id, billId), eq(bills.userId, userId)));
      await batchUpdateParticipantAmounts(tx, participants, amounts);
    });

    refresh();
    return { ok: true };
  } catch (err) {
    console.error("updateBillAmount error:", err);
    return { error: translateServer(locale, "Não foi possível concluir. Tente novamente.") };
  }
}

async function generateNextMonthForBill(
  tx: Parameters<Parameters<typeof db.transaction>[0]>[0],
  userId: string,
  bill: {
    id: string;
    ruleId: string | null;
    groupingId: string | null;
    name: string;
    type: "INDIVIDUAL" | "GROUP";
    year: number;
    month: number;
    totalCents: number;
    dueDay: number | null;
  },
) {
  if (!bill.ruleId) return;

  const [rule] = await tx
    .select({ id: billRules.id, active: billRules.active })
    .from(billRules)
    .where(and(eq(billRules.id, bill.ruleId), eq(billRules.userId, userId)))
    .limit(1);

  if (!rule || !rule.active) return;

  const next = shiftMonth({ year: bill.year, month: bill.month }, 1);
  const [existing] = await tx
    .select({ id: bills.id })
    .from(bills)
    .where(
      and(
        eq(bills.userId, userId),
        eq(bills.ruleId, bill.ruleId),
        eq(bills.year, next.year),
        eq(bills.month, next.month),
      ),
    )
    .limit(1);

  if (existing) return;

  const [newBill] = await tx
    .insert(bills)
    .values({
      userId,
      ruleId: bill.ruleId,
      groupingId: bill.groupingId,
      name: bill.name,
      type: bill.type,
      year: next.year,
      month: next.month,
      totalCents: bill.totalCents,
      dueDay: bill.dueDay,
      paid: false,
    })
    .onConflictDoNothing()
    .returning({ id: bills.id });

  if (newBill && bill.type === "GROUP") {
    const participants = await tx
      .select({
        name: billParticipants.name,
        phone: billParticipants.phone,
        amountCents: billParticipants.amountCents,
      })
      .from(billParticipants)
      .where(eq(billParticipants.billId, bill.id));

    if (participants.length > 0) {
      await tx.insert(billParticipants).values(
        participants.map((p) => ({
          billId: newBill.id,
          name: p.name,
          phone: p.phone,
          amountCents: p.amountCents,
          paid: false, // Participantes clonados sempre nascem com paid = false
        })),
      );
    }
  }
}

function localizedtogglePaidSchema(locale: Locale) { return z.object({
  billId: z.string().trim().min(1, translateServer(locale, "Conta inválida.")),
  paid: z.boolean(),
}); }


export async function toggleBillPaid(billId: string, paid: boolean): Promise<ActionState> {
  const locale = await import("@/lib/i18n/server").then(({ getLocale }) => getLocale()).catch(() => "pt-BR" as const);
  try {
    const parsed = localizedtogglePaidSchema(locale).safeParse({ billId, paid });
    if (!parsed.success) return { error: translateServer(locale, parsed.error.issues[0]?.message ?? translateServer(locale, "Dados inválidos.")) };

    const userId = await requireUserId();

    const result = await db.transaction(async (tx) => {
      const [bill] = await tx
        .select()
        .from(bills)
        .where(and(eq(bills.id, parsed.data.billId), eq(bills.userId, userId)))
        .limit(1);

      if (!bill) return { error: translateServer(locale, "Conta não encontrada.") };

      await tx
        .update(bills)
        .set({ paid: parsed.data.paid, updatedAt: new Date() })
        .where(and(eq(bills.id, bill.id), eq(bills.userId, userId)));

      // Se for conta em grupo, atualiza todos os participantes para o mesmo status
      if (bill.type === "GROUP") {
        await tx
          .update(billParticipants)
          .set({ paid: parsed.data.paid })
          .where(eq(billParticipants.billId, bill.id));
      }

      if (parsed.data.paid) {
        await generateNextMonthForBill(tx, userId, bill);
      }

      return { ok: true };
    });

    if (result.error) return result;

    refresh();
    return { ok: true };
  } catch (err) {
    console.error("toggleBillPaid error:", err);
    return { error: translateServer(locale, "Não foi possível concluir. Tente novamente.") };
  }
}

function localizedtoggleParticipantPaidSchema(locale: Locale) { return z.object({
  participantId: z.string().trim().min(1, translateServer(locale, "Participante inválido.")),
  paid: z.boolean(),
}); }


export async function toggleParticipantPaid(participantId: string, paid: boolean): Promise<ActionState> {
  const locale = await import("@/lib/i18n/server").then(({ getLocale }) => getLocale()).catch(() => "pt-BR" as const);
  try {
    const parsed = localizedtoggleParticipantPaidSchema(locale).safeParse({ participantId, paid });
    if (!parsed.success) return { error: translateServer(locale, parsed.error.issues[0]?.message ?? translateServer(locale, "Dados inválidos.")) };

    const userId = await requireUserId();

    const result = await db.transaction(async (tx) => {
      const [row] = await tx
        .select({
          participantId: billParticipants.id,
          billId: bills.id,
          ruleId: bills.ruleId,
          groupingId: bills.groupingId,
          name: bills.name,
          type: bills.type,
          year: bills.year,
          month: bills.month,
          totalCents: bills.totalCents,
          dueDay: bills.dueDay,
        })
        .from(billParticipants)
        .innerJoin(bills, eq(bills.id, billParticipants.billId))
        .where(and(eq(billParticipants.id, parsed.data.participantId), eq(bills.userId, userId)))
        .limit(1);

      if (!row) return { error: translateServer(locale, "Participante não encontrado.") };

      await tx
        .update(billParticipants)
        .set({ paid: parsed.data.paid })
        .where(eq(billParticipants.id, row.participantId));

      const allParticipants = await tx
        .select({ id: billParticipants.id, paid: billParticipants.paid })
        .from(billParticipants)
        .where(eq(billParticipants.billId, row.billId));

      const allPaid = allParticipants.length > 0 && allParticipants.every((p) => p.paid);

      if (allPaid) {
        await tx
          .update(bills)
          .set({ paid: true, updatedAt: new Date() })
          .where(and(eq(bills.id, row.billId), eq(bills.userId, userId)));

        await generateNextMonthForBill(tx, userId, { ...row, id: row.billId });
      } else {
        await tx
          .update(bills)
          .set({ paid: false, updatedAt: new Date() })
          .where(and(eq(bills.id, row.billId), eq(bills.userId, userId)));
      }

      return { ok: true };
    });

    if (result.error) return result;

    refresh();
    return { ok: true };
  } catch (err) {
    console.error("toggleParticipantPaid error:", err);
    return { error: translateServer(locale, "Não foi possível concluir. Tente novamente.") };
  }
}

/**
 * Move (ou tira) uma conta de um agrupamento. Se a conta veio de uma regra
 * recorrente, a regra também é atualizada — senão o mês que vem geraria a
 * conta de volta no agrupamento antigo (a regra é quem decide o agrupamento
 * das próximas gerações; ver comentário em `billRules` no schema).
 */
export async function updateBillGrouping(billId: string, groupingId: string | null): Promise<ActionState> {
  const locale = await import("@/lib/i18n/server").then(({ getLocale }) => getLocale()).catch(() => "pt-BR" as const);
  try {
    const userId = await requireUserId();
    const [bill] = await db
      .select({ id: bills.id, ruleId: bills.ruleId })
      .from(bills)
      .where(and(eq(bills.id, billId), eq(bills.userId, userId)))
      .limit(1);
    if (!bill) return { error: translateServer(locale, "Conta não encontrada.") };

    if (groupingId) {
      const [grouping] = await db
        .select({ id: billGroupings.id })
        .from(billGroupings)
        .where(and(eq(billGroupings.id, groupingId), eq(billGroupings.userId, userId)))
        .limit(1);
      if (!grouping) return { error: translateServer(locale, "Agrupamento não encontrado.") };
    }

    await db.transaction(async (tx) => {
      await tx.update(bills).set({ groupingId, updatedAt: new Date() }).where(and(eq(bills.id, billId), eq(bills.userId, userId)));
      if (bill.ruleId) {
        await tx
          .update(billRules)
          .set({ groupingId, updatedAt: new Date() })
          .where(and(eq(billRules.id, bill.ruleId), eq(billRules.userId, userId)));
      }
    });

    refresh();
    return { ok: true };
  } catch (err) {
    console.error("updateBillGrouping error:", err);
    return { error: translateServer(locale, "Não foi possível concluir. Tente novamente.") };
  }
}

export async function deleteBill(id: string): Promise<ActionState> {
  const locale = await import("@/lib/i18n/server").then(({ getLocale }) => getLocale()).catch(() => "pt-BR" as const);
  try {
    const userId = await requireUserId();
    await db.delete(bills).where(and(eq(bills.id, id), eq(bills.userId, userId)));
    refresh();
    return { ok: true };
  } catch (err) {
    console.error("deleteBill error:", err);
    return { error: translateServer(locale, "Não foi possível concluir. Tente novamente.") };
  }
}
