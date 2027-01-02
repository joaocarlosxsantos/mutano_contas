"use server";

import type { Locale } from "@/lib/i18n/config";
import { translateServer } from "@/lib/i18n/dictionaries/server";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { and, eq, inArray, isNull } from "drizzle-orm";
import { db } from "@/db";
import { accounts, categories, transactions } from "@/db/schema";
import { requireUserId } from "@/lib/auth";
import { getProfileRestriction } from "@/server/usage-profile";
import { parseMoneyToCents, MAX_CENTS } from "@/lib/money";
import { fingerprint } from "@/lib/categorize";
import { createId } from "@/lib/id";
import { transferLegs } from "@/lib/transfers";
import { resolveTransactionInvoiceRef } from "@/lib/invoices";
import { insertInstallments } from "@/server/installments";
import { learnCategoryRule, loadUserRulesMap, revertLearnedCategoryRule } from "@/server/categorization/learning";
import { sanitizeServerErrorForLog } from "@/server/error-log";
import { categorizeDeterministic, type CategorizationCategory } from "@/server/categorization";
import { isCardInvoicePaymentTransaction } from "@/lib/import-filters";
import {
  safeDescriptionSchema,
  safeNotesSchema,
  sanitizeFreeText,
} from "@/server/validation/sanitization";

export type ActionState = { error?: string; ok?: boolean; groupId?: string };

async function learnCategoryRuleSafely(
  context: string,
  params: { userId: string; description: string; categoryId: string; source?: "USER" | "AI" },
): Promise<boolean> {
  try {
    await learnCategoryRule(db, params);
    return true;
  } catch (err) {
    console.error(`[transactions/${context}]`, sanitizeServerErrorForLog(err));
    return false;
  }
}

async function revertLearnedCategoryRuleSafely(
  context: string,
  params: { userId: string; description: string; expectedCategoryId: string },
): Promise<boolean> {
  try {
    await revertLearnedCategoryRule(db, params);
    return true;
  } catch (err) {
    console.error(`[transactions/${context}]`, sanitizeServerErrorForLog(err));
    return false;
  }
}

function localizedschema(locale: Locale) { return z.object({
  date: z.string().min(1, translateServer(locale, "Informe a data.")),
  description: safeDescriptionSchema(2, 255, translateServer(locale, "Descreva o lançamento.")),
  amount: z.string().min(1, translateServer(locale, "Informe o valor.")),
  kind: z.enum(["INCOME", "EXPENSE"]),
  nature: z.enum(["FIXED", "VARIABLE"]),
  accountId: z.string().min(1, translateServer(locale, "Escolha a conta.")),
  categoryId: z.string().optional(),
  notes: safeNotesSchema(2000),
  /** 1 = lançamento único. Acima disso vira compra parcelada. */
  installments: z.coerce.number().int().min(1).max(60).optional(),
}); }


function readForm(formData: FormData, locale: Locale = "pt-BR") {
  return localizedschema(locale).safeParse({
    date: formData.get("date"),
    description: formData.get("description"),
    amount: formData.get("amount"),
    kind: formData.get("kind"),
    nature: formData.get("nature"),
    accountId: formData.get("accountId"),
    categoryId: formData.get("categoryId") || undefined,
    notes: formData.get("notes") || undefined,
    installments: formData.get("installments") || undefined,
  });
}

function refresh() {
  for (const path of [
    "/lancamentos",
    "/painel",
    "/contas",
    "/orcamento",
    "/insights",
    "/metas",
    "/projecoes",
    "/recorrentes",
    "/contas-a-pagar",
    "/dividas",
  ]) {
    revalidatePath(path);
  }
}

function isValidCalendarDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(`${value}T00:00:00.000Z`);
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

/**
 * Confere que a conta (e a categoria, se informada) pertencem mesmo a quem
 * está fazendo a gravação — sem isso, alguém poderia gravar um lançamento seu
 * apontando para o `accountId`/`categoryId` de outra pessoa (o nome/cor da
 * conta ou categoria de outro usuário vazaria pro seu próprio extrato via
 * JOIN). Mesmo padrão de checagem já usado no resto do código.
 */
async function getAccountAndVerify(
  userId: string,
  accountId: string,
  categoryId: string | null,
): Promise<{ error?: string; account?: { id: string; type: string; closingDay: number | null; dueDay: number | null; financeMode: string } }> {
  const locale = await import("@/lib/i18n/server").then(({ getLocale }) => getLocale()).catch(() => "pt-BR" as const);
  const [account] = await db
    .select({
      id: accounts.id,
      type: accounts.type,
      closingDay: accounts.closingDay,
      dueDay: accounts.dueDay,
      financeMode: accounts.financeMode,
    })
    .from(accounts)
    .where(and(eq(accounts.id, accountId), eq(accounts.userId, userId)))
    .limit(1);
  if (!account) return { error: translateServer(locale, "Conta inválida.") };

  if (categoryId) {
    const [category] = await db
      .select({ id: categories.id })
      .from(categories)
      .where(and(eq(categories.id, categoryId), eq(categories.userId, userId)))
      .limit(1);
    if (!category) return { error: translateServer(locale, "Categoria inválida.") };
  }

  return { account };
}

export async function createTransaction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const locale = await import("@/lib/i18n/server").then(({ getLocale }) => getLocale()).catch(() => "pt-BR" as const);
  const userId = await requireUserId();
  const restriction = await getProfileRestriction(userId, "manual-entry");
  if (restriction) return { error: translateServer(locale, restriction) };
  const parsed = readForm(formData, locale);
  if (!parsed.success) return { error: translateServer(locale, parsed.error.issues[0]?.message ?? translateServer(locale, "Confira os campos.")) };

  const d = parsed.data;
  if (!isValidCalendarDate(d.date)) return { error: translateServer(locale, "Informe uma data válida.") };
  const userExplicitCategory = Boolean(d.categoryId);
  let inferredTransfer = false;
  if (!d.categoryId) {
    const [categoryRows, rules, ownAccounts] = await Promise.all([
      db.select({ id: categories.id, name: categories.name, kind: categories.kind, nature: categories.nature, keywords: categories.keywords }).from(categories).where(and(eq(categories.userId, userId), eq(categories.archived, false))),
      loadUserRulesMap(db, userId),
      db.select({ id: accounts.id, name: accounts.name, type: accounts.type }).from(accounts).where(and(eq(accounts.userId, userId), eq(accounts.archived, false))),
    ]);
    const categoryOptions: CategorizationCategory[] = categoryRows;
    const userRuleIds = new Map([...rules].map(([pattern, rule]) => [pattern, rule.categoryId]));
    const selectedAccountType = ownAccounts.find((row) => row.id === d.accountId)?.type;
    const result = categorizeDeterministic({ description: d.description, kind: d.kind, accountType: selectedAccountType }, categoryOptions, userRuleIds, ownAccounts.map((row) => row.name));
    d.categoryId = result.categoryId ?? undefined;
    if (result.nature) d.nature = result.nature;
    inferredTransfer = result.isTransfer;
  }

  const amountCents = Math.abs(parseMoneyToCents(d.amount));
  if (amountCents > MAX_CENTS) return { error: translateServer(locale, "Valor muito alto.") };
  if (amountCents <= 0) return { error: translateServer(locale, "O valor precisa ser maior que zero.") };

  const check = await getAccountAndVerify(userId, d.accountId, d.categoryId || null);
  if (check.error || !check.account) return { error: check.error ?? translateServer(locale, "Conta inválida.") };
  const account = check.account;
  if (account.financeMode === "integracao") return { error: translateServer(locale, "Esta conta recebe lançamentos automaticamente. Troque o modo em Configurações → Integração para lançar manualmente.") };

  const date = new Date(`${d.date}T12:00:00.000Z`);
  const installments = d.installments ?? 1;

  // Compra parcelada: uma transação por parcela, nos meses seguintes.
  if (installments > 1) {
    if (d.kind !== "EXPENSE") {
      return { error: translateServer(locale, "Parcelamento só faz sentido para saídas.") };
    }
    const { created } = await insertInstallments({
      userId,
      description: d.description,
      totalCents: amountCents,
      count: installments,
      firstDate: date,
      kind: d.kind,
      nature: d.nature,
      accountId: d.accountId,
      categoryId: d.categoryId || null,
      notes: d.notes || null,
      closingDay: account.closingDay,
      dueDay: account.dueDay,
    });

    if (userExplicitCategory && d.categoryId) {
      await learnCategoryRuleSafely("createTransaction:installments:learn", {
        userId,
        description: d.description,
        categoryId: d.categoryId,
        source: "USER",
      });
    }

    refresh();
    return created ? { ok: true } : { error: translateServer(locale, "Não foi possível criar as parcelas.") };
  }

  const invoiceRef = resolveTransactionInvoiceRef({
    accountType: account.type,
    closingDay: account.closingDay,
    dueDay: account.dueDay,
    date,
  });

  await db.insert(transactions).values({
    userId,
    accountId: d.accountId,
    categoryId: d.categoryId || null,
    date,
    description: d.description,
    amountCents,
    kind: d.kind,
    isTransfer: inferredTransfer,
    nature: d.kind === "INCOME" ? "VARIABLE" : d.nature,
    notes: d.notes || null,
    invoiceRef,
    // sufixo "m" = manual, para não colidir com uma linha importada idêntica
    fingerprint: `${fingerprint({ accountId: d.accountId, date, amountCents, description: d.description })}|m|${Date.now()}`,
  });

  if (userExplicitCategory && d.categoryId) {
    await learnCategoryRuleSafely("createTransaction:learn", {
      userId,
      description: d.description,
      categoryId: d.categoryId,
      source: "USER",
    });
  }

  refresh();
  return { ok: true };
}

export async function updateTransaction(id: string, formData: FormData): Promise<ActionState> {
  const locale = await import("@/lib/i18n/server").then(({ getLocale }) => getLocale()).catch(() => "pt-BR" as const);
  const userId = await requireUserId();
  const restriction = await getProfileRestriction(userId, "manual-entry");
  if (restriction) return { error: translateServer(locale, restriction) };
  const parsed = readForm(formData, locale);
  if (!parsed.success) return { error: translateServer(locale, parsed.error.issues[0]?.message ?? translateServer(locale, "Confira os campos.")) };

  const d = parsed.data;
  if (!isValidCalendarDate(d.date)) return { error: translateServer(locale, "Informe uma data válida.") };
  const amountCents = Math.abs(parseMoneyToCents(d.amount));
  if (amountCents > MAX_CENTS) return { error: translateServer(locale, "Valor muito alto.") };
  if (amountCents <= 0) return { error: translateServer(locale, "O valor precisa ser maior que zero.") };

  const check = await getAccountAndVerify(userId, d.accountId, d.categoryId || null);
  if (check.error || !check.account) return { error: check.error ?? translateServer(locale, "Conta inválida.") };
  const account = check.account;
  if (account.financeMode === "integracao") return { error: translateServer(locale, "Esta conta recebe lançamentos automaticamente. Troque o modo em Configurações → Integração para lançar manualmente.") };

  const date = new Date(`${d.date}T12:00:00.000Z`);

  const [existing] = await db
    .select({
      accountId: transactions.accountId,
      accountType: accounts.type,
      date: transactions.date,
      description: transactions.description,
      kind: transactions.kind,
      isCardPayment: transactions.isCardPayment,
      installmentGroupId: transactions.installmentGroupId,
      importBatchId: transactions.importBatchId,
      transferGroupId: transactions.transferGroupId,
      origin: transactions.origin,
    })
    .from(transactions)
    .innerJoin(accounts, and(eq(accounts.id, transactions.accountId), eq(accounts.userId, userId)))
    .where(and(eq(transactions.id, id), eq(transactions.userId, userId)))
    .limit(1);
  if (!existing) return { error: translateServer(locale, "Não encontrado.") };
  if (existing.origin === "PLUGGY") {
    await db.update(transactions).set({ categoryId: d.categoryId || null, notes: d.notes || null, updatedAt: new Date() }).where(and(eq(transactions.id, id), eq(transactions.userId, userId)));
    const skipLearning = Boolean(existing.isCardPayment)
      || isCardInvoicePaymentTransaction({
        accountType: existing.accountType,
        kind: existing.kind,
        description: existing.description,
        isCardPayment: existing.isCardPayment,
      });
    if (d.categoryId && !skipLearning) {
      await learnCategoryRuleSafely("updateTransaction:pluggy:learn", {
        userId,
        description: existing.description,
        categoryId: d.categoryId,
        source: "USER",
      });
    }
    refresh();
    return { ok: true };
  }
  // Editar uma perna isolada deixaria o par de transferência inconsistente.
  if (existing.transferGroupId) {
    return { error: translateServer(locale, "Transferência: exclua e crie de novo para alterar.") };
  }

  // Parcelas e linhas importadas guardam a fatura do lote/ciclo original (a data da linha não
  // reproduz o ciclo); só recalcula quando é lançamento manual e data ou conta mudaram.
  const keepRef =
    !!existing.installmentGroupId ||
    !!existing.importBatchId ||
    (existing.accountId === d.accountId && existing.date.getTime() === date.getTime());
  const invoiceRef = keepRef
    ? undefined
    : resolveTransactionInvoiceRef({
        accountType: account.type,
        closingDay: account.closingDay,
        dueDay: account.dueDay,
        date,
      });

  const result = await db
    .update(transactions)
    .set({
      accountId: d.accountId,
      categoryId: d.categoryId || null,
      date,
      description: d.description,
      amountCents,
      kind: d.kind,
      nature: d.kind === "INCOME" ? "VARIABLE" : d.nature,
      notes: d.notes || null,
      invoiceRef,
      updatedAt: new Date(),
    })
    .where(and(eq(transactions.id, id), eq(transactions.userId, userId)))
    .returning({ id: transactions.id });

  if (result.length === 0) return { error: translateServer(locale, "Não encontrado.") };

  if (d.categoryId) {
    await learnCategoryRuleSafely("updateTransaction:learn", {
      userId,
      description: d.description,
      categoryId: d.categoryId,
      source: "USER",
    });
  }

  refresh();
  return { ok: true };
}

export async function deleteTransaction(id: string): Promise<ActionState> {
  const locale = await import("@/lib/i18n/server").then(({ getLocale }) => getLocale()).catch(() => "pt-BR" as const);
  try {
    const userId = await requireUserId();

    const [tx] = await db
      .select({ id: transactions.id, transferGroupId: transactions.transferGroupId, origin: transactions.origin })
      .from(transactions)
      .where(and(eq(transactions.id, id), eq(transactions.userId, userId)))
      .limit(1);

    if (!tx) return { error: translateServer(locale, "Lançamento não encontrado.") };
    if (tx.origin === "PLUGGY") {
      return { error: translateServer(locale, "Lançamentos sincronizados pelo Open Finance não podem ser excluídos manualmente.") };
    }

    if (tx.transferGroupId) {
      // Apaga o grupo inteiro (2 DELETE em db.transaction, exige 2 linhas)
      await db.transaction(async (txDb) => {
        const legs = await txDb
          .select({ id: transactions.id })
          .from(transactions)
          .where(
            and(
              eq(transactions.transferGroupId, tx.transferGroupId!),
              eq(transactions.userId, userId),
            ),
          );

        // 2 pernas normalmente; 1 quando a outra conta foi excluída (perna órfã, ON DELETE CASCADE)
        if (legs.length < 1 || legs.length > 2) {
          throw new Error(translateServer(locale, "Transferência inválida para exclusão."));
        }

        let deletedRows = 0;
        for (const leg of legs) {
          const deleted = await txDb
            .delete(transactions)
            .where(and(eq(transactions.id, leg.id), eq(transactions.userId, userId)))
            .returning({ id: transactions.id });
          deletedRows += deleted.length;
        }

        if (deletedRows !== legs.length) {
          throw new Error(translateServer(locale, "Esperado exclusão de {0} linhas, mas foram excluídas {1}.", legs.length, deletedRows));
        }
      });
    } else {
      await db.delete(transactions).where(and(eq(transactions.id, id), eq(transactions.userId, userId)));
    }

    refresh();
    return { ok: true };
  } catch (err) {
    console.error("[transactions/deleteTransaction]", sanitizeServerErrorForLog(err));
    return { error: translateServer(locale, "Não foi possível concluir. Tente novamente.") };
  }
}

/**
 * Marca (ou desmarca) o lançamento como transferência entre contas suas.
 * Transferência não é gasto nem receita: sai dos totais para o dinheiro não
 * ser contado duas vezes — o caso clássico é o pagamento da fatura do cartão.
 */
export async function setTransactionTransfer(id: string, isTransfer: boolean): Promise<ActionState> {
  const locale = await import("@/lib/i18n/server").then(({ getLocale }) => getLocale()).catch(() => "pt-BR" as const);
  const userId = await requireUserId();

  const [source] = await db.select({ origin: transactions.origin }).from(transactions).where(and(eq(transactions.id, id), eq(transactions.userId, userId))).limit(1);
  if (source?.origin === "PLUGGY") return { error: translateServer(locale, "Movimentos Pluggy não podem ser reclassificados como transferência manual.") };

  if (!isTransfer) {
    const [tx] = await db
      .select({ transferGroupId: transactions.transferGroupId })
      .from(transactions)
      .where(and(eq(transactions.id, id), eq(transactions.userId, userId)))
      .limit(1);

    if (tx?.transferGroupId) {
      return { error: translateServer(locale, "Excluir a transferencia inteira em vez de parcelar") };
    }
  }

  const result = await db
    .update(transactions)
    .set({ isTransfer, updatedAt: new Date() })
    .where(and(eq(transactions.id, id), eq(transactions.userId, userId)))
    .returning({ id: transactions.id });
  if (result.length === 0) return { error: translateServer(locale, "Não encontrado.") };
  refresh();
  revalidatePath("/orcamento");
  return { ok: true };
}

/** Marker manual para que um débito bancário de fatura fique no cash e fora do accrual. */
export async function setTransactionCardPayment(id: string, isCardPayment: boolean): Promise<ActionState> {
  const locale = await import("@/lib/i18n/server").then(({ getLocale }) => getLocale()).catch(() => "pt-BR" as const);
  const userId = await requireUserId();
  const [row] = await db.select({ id: transactions.id, origin: transactions.origin, kind: transactions.kind, accountType: accounts.type }).from(transactions).innerJoin(accounts, and(eq(accounts.id, transactions.accountId), eq(accounts.userId, userId))).where(and(eq(transactions.id, id), eq(transactions.userId, userId))).limit(1);
  if (!row || row.origin === "MANUAL" || row.accountType === "CREDIT_CARD" || row.kind !== "EXPENSE") return { error: translateServer(locale, "O marcador só se aplica a débitos importados de contas bancárias.") };
  await db.update(transactions).set({ isCardPayment, updatedAt: new Date() }).where(and(eq(transactions.id, id), eq(transactions.userId, userId)));
  refresh();
  revalidatePath("/orcamento");
  return { ok: true };
}

export type UpdateTransferInput = {
  amountCents?: number;
  date?: Date | string;
  note?: string | null;
  fromAccountId?: string;
  toAccountId?: string;
};

export async function createTransfer(
  fromAccountId: string,
  toAccountId: string,
  amountCents: number,
  date: Date | string,
  note?: string | null,
): Promise<ActionState> {
  const locale = await import("@/lib/i18n/server").then(({ getLocale }) => getLocale()).catch(() => "pt-BR" as const);
  const userId = await requireUserId();
  const restriction = await getProfileRestriction(userId, "manual-entry");
  if (restriction) return { error: translateServer(locale, restriction) };

  if (!fromAccountId || !toAccountId || fromAccountId === toAccountId) {
    return { error: translateServer(locale, "As contas de origem e destino devem ser diferentes.") };
  }

  if (
    typeof amountCents !== "number" ||
    !Number.isFinite(amountCents) ||
    !Number.isInteger(amountCents) ||
    amountCents <= 0
  ) {
    return { error: translateServer(locale, "O valor precisa ser maior que zero.") };
  }

  if (amountCents > MAX_CENTS) {
    return { error: translateServer(locale, "Valor muito alto.") };
  }

  // Verifica que ambas as contas existem e pertencem ao usuário
  const userAccounts = await db
    .select({ id: accounts.id, financeMode: accounts.financeMode })
    .from(accounts)
    .where(and(eq(accounts.userId, userId), inArray(accounts.id, [fromAccountId, toAccountId])));

  if (userAccounts.length !== 2) {
    return { error: translateServer(locale, "Contas inválidas ou não pertencem ao usuário.") };
  }
  if (userAccounts.some((a) => a.financeMode === "integracao")) return { error: translateServer(locale, "Troque as contas integradas para o modo manual antes de criar transferência.") };

  const parsedDate =
    typeof date === "string"
      ? new Date(date.includes("T") ? date : `${date}T12:00:00.000Z`)
      : date;

  if (isNaN(parsedDate.getTime())) {
    return { error: translateServer(locale, "Data inválida.") };
  }

  const cleanNote = note ? sanitizeFreeText(note, true).slice(0, 2000) || null : null;
  const groupId = createId();

  let outgoingLeg;
  let incomingLeg;
  try {
    const legs = transferLegs(fromAccountId, toAccountId, amountCents, parsedDate, cleanNote, groupId);
    outgoingLeg = legs[0];
    incomingLeg = legs[1];
  } catch (err) {
    console.error("[transactions/createTransfer:legs]", sanitizeServerErrorForLog(err));
    return { error: translateServer(locale, "Erro ao gerar pernas da transferência.") };
  }

  try {
    await db.transaction(async (tx) => {
      await tx.insert(transactions).values([
        {
          ...outgoingLeg,
          userId,
        },
        {
          ...incomingLeg,
          userId,
        },
      ]);
    });
  } catch (err) {
    console.error("[transactions/createTransfer]", sanitizeServerErrorForLog(err));
    return { error: translateServer(locale, "Não foi possível concluir. Tente novamente.") };
  }

  refresh();
  revalidatePath("/orcamento");
  return { ok: true, groupId };
}

export async function updateTransfer(
  userId: string,
  groupId: string,
  updates: UpdateTransferInput & { kind?: never },
): Promise<ActionState> {
  const locale = await import("@/lib/i18n/server").then(({ getLocale }) => getLocale()).catch(() => "pt-BR" as const);
  const authUserId = await requireUserId();
  const restriction = await getProfileRestriction(authUserId, "manual-entry");
  if (restriction) return { error: translateServer(locale, restriction) };
  if (userId && userId !== authUserId) {
    return { error: translateServer(locale, "Não autorizado.") };
  }
  const effectiveUserId = authUserId || userId;

  if (!groupId) {
    return { error: translateServer(locale, "Grupo de transferência não informado.") };
  }

  // Não permite trocar kind
  if ("kind" in (updates as Record<string, unknown>)) {
    return { error: translateServer(locale, "Não é permitido alterar o tipo (kind) da transferência.") };
  }

  if (updates.amountCents !== undefined) {
    if (
      typeof updates.amountCents !== "number" ||
      !Number.isFinite(updates.amountCents) ||
      !Number.isInteger(updates.amountCents) ||
      updates.amountCents <= 0
    ) {
      return { error: translateServer(locale, "O valor precisa ser maior que zero.") };
    }
    if (updates.amountCents > MAX_CENTS) {
      return { error: translateServer(locale, "Valor muito alto.") };
    }
  }

  // Busca as 2 pernas existentes no banco pelo transferGroupId e userId
  const legs = await db
    .select()
    .from(transactions)
    .where(and(eq(transactions.transferGroupId, groupId), eq(transactions.userId, effectiveUserId)));

  if (legs.length !== 2) {
    return { error: translateServer(locale, "Transferência não encontrada ou incompleta.") };
  }

  const outgoingLeg = legs.find((l) => l.kind === "EXPENSE");
  const incomingLeg = legs.find((l) => l.kind === "INCOME");

  if (!outgoingLeg || !incomingLeg) {
    return { error: translateServer(locale, "Pernas da transferência inválidas.") };
  }

  const targetFrom = updates.fromAccountId ?? outgoingLeg.accountId;
  const targetTo = updates.toAccountId ?? incomingLeg.accountId;

  if (targetFrom === targetTo) {
    return { error: translateServer(locale, "As contas de origem e destino devem ser diferentes.") };
  }

  if (updates.fromAccountId || updates.toAccountId) {
    const accountsToCheck = Array.from(new Set([targetFrom, targetTo]));
    const userAccounts = await db
      .select({ id: accounts.id })
      .from(accounts)
      .where(and(eq(accounts.userId, effectiveUserId), inArray(accounts.id, accountsToCheck)));

    if (userAccounts.length !== accountsToCheck.length) {
      return { error: translateServer(locale, "Contas inválidas ou não pertencem ao usuário.") };
    }
  }

  let parsedDate: Date | undefined;
  if (updates.date !== undefined) {
    parsedDate =
      typeof updates.date === "string"
        ? new Date(updates.date.includes("T") ? updates.date : `${updates.date}T12:00:00.000Z`)
        : updates.date;
    if (isNaN(parsedDate.getTime())) {
      return { error: translateServer(locale, "Data inválida.") };
    }
  }

  const commonUpdates: {
    amountCents?: number;
    date?: Date;
    notes?: string | null;
    description?: string;
    updatedAt: Date;
  } = {
    updatedAt: new Date(),
  };

  if (updates.amountCents !== undefined) {
    commonUpdates.amountCents = updates.amountCents;
  }
  if (parsedDate !== undefined) {
    commonUpdates.date = parsedDate;
  }
  if (updates.note !== undefined) {
    const cleanNote = updates.note ? sanitizeFreeText(updates.note, true).slice(0, 2000) || null : null;
    commonUpdates.notes = cleanNote;
    commonUpdates.description = cleanNote ? sanitizeFreeText(cleanNote, false).slice(0, 255) || translateServer(locale, "Transferência") : translateServer(locale, "Transferência");
  }

  try {
    await db.transaction(async (tx) => {
      const resOut = await tx
        .update(transactions)
        .set({
          ...commonUpdates,
          ...(updates.fromAccountId ? { accountId: updates.fromAccountId } : {}),
        })
        .where(
          and(
            eq(transactions.id, outgoingLeg.id),
            eq(transactions.userId, effectiveUserId),
            eq(transactions.transferGroupId, groupId),
            eq(transactions.kind, "EXPENSE"),
          ),
        )
        .returning({ id: transactions.id });

      const resIn = await tx
        .update(transactions)
        .set({
          ...commonUpdates,
          ...(updates.toAccountId ? { accountId: updates.toAccountId } : {}),
        })
        .where(
          and(
            eq(transactions.id, incomingLeg.id),
            eq(transactions.userId, effectiveUserId),
            eq(transactions.transferGroupId, groupId),
            eq(transactions.kind, "INCOME"),
          ),
        )
        .returning({ id: transactions.id });

      const affected = resOut.length + resIn.length;
      if (affected !== 2) {
        throw new Error(translateServer(locale, "Esperado atualizar exatamente 2 linhas, mas foram afetadas {0}.", affected));
      }
    });
  } catch (err) {
    console.error("[transactions/updateTransfer]", sanitizeServerErrorForLog(err));
    return { error: translateServer(locale, "Erro ao atualizar transferência.") };
  }

  refresh();
  revalidatePath("/orcamento");
  return { ok: true };
}

export type SetTransactionCategoryOptions = {
  expectedCategoryId?: string | null;
  expectedIsTransfer?: boolean;
  restoreNature?: "FIXED" | "VARIABLE";
  skipLearning?: boolean;
};

const setTransactionCategoryOptionsSchema = z
  .object({
    expectedCategoryId: z.string().min(1).nullable().optional(),
    expectedIsTransfer: z.boolean().optional(),
    restoreNature: z.enum(["FIXED", "VARIABLE"]).optional(),
    skipLearning: z.boolean().optional(),
  })
  .strict();

export async function setTransactionCategory(
  id: string,
  categoryId: string | null,
  options?: SetTransactionCategoryOptions,
): Promise<ActionState> {
  const locale = await import("@/lib/i18n/server").then(({ getLocale }) => getLocale()).catch(() => "pt-BR" as const);
  const userId = await requireUserId();

  let parsedOptions: SetTransactionCategoryOptions | undefined;
  if (options !== undefined) {
    const parsed = setTransactionCategoryOptionsSchema.safeParse(options);
    if (!parsed.success) return { error: translateServer(locale, "Dados inválidos.") };
    parsedOptions = parsed.data;
  }

  try {
    const [ownedTransaction] = await db
      .select({
        description: transactions.description,
        kind: transactions.kind,
        isCardPayment: transactions.isCardPayment,
        accountType: accounts.type,
      })
      .from(transactions)
      .innerJoin(accounts, and(eq(accounts.id, transactions.accountId), eq(accounts.userId, userId)))
      .where(and(eq(transactions.id, id), eq(transactions.userId, userId)))
      .limit(1);
    if (!ownedTransaction) return { error: translateServer(locale, "Não encontrado.") };

    let nature: "FIXED" | "VARIABLE" | undefined = parsedOptions?.restoreNature;
    if (categoryId) {
      const [cat] = await db
        .select({ id: categories.id, nature: categories.nature })
        .from(categories)
        .where(and(eq(categories.id, categoryId), eq(categories.userId, userId)))
        .limit(1);
      if (!cat) return { error: translateServer(locale, "Categoria não encontrada.") };
      if (!nature) nature = cat.nature;
    }

    const whereConditions = [eq(transactions.id, id), eq(transactions.userId, userId)];
    const hasExpectedCategoryGuard = Boolean(
      parsedOptions &&
        Object.prototype.hasOwnProperty.call(parsedOptions, "expectedCategoryId") &&
        parsedOptions.expectedCategoryId !== undefined,
    );
    if (hasExpectedCategoryGuard) {
      whereConditions.push(
        parsedOptions!.expectedCategoryId === null
          ? isNull(transactions.categoryId)
          : eq(transactions.categoryId, parsedOptions!.expectedCategoryId!),
      );
    }
    const hasExpectedTransferGuard = parsedOptions?.expectedIsTransfer !== undefined;
    if (hasExpectedTransferGuard) {
      whereConditions.push(eq(transactions.isTransfer, parsedOptions!.expectedIsTransfer!));
    }

    const result = await db
      .update(transactions)
      .set({
        categoryId,
        ...(categoryId ? { isTransfer: false } : {}),
        ...(nature ? { nature } : {}),
        updatedAt: new Date(),
      })
      .where(and(...whereConditions))
      .returning({ id: transactions.id });

    if (result.length === 0) {
      if (hasExpectedCategoryGuard || hasExpectedTransferGuard) {
        return { error: translateServer(locale, "Este lançamento foi alterado depois. Não foi possível desfazer.") };
      }
      return { error: translateServer(locale, "Não encontrado.") };
    }

    const isCardPaymentSkipLearning =
      Boolean(ownedTransaction.isCardPayment) ||
      isCardInvoicePaymentTransaction({
        accountType: ownedTransaction.accountType,
        kind: ownedTransaction.kind,
        description: ownedTransaction.description,
        isCardPayment: ownedTransaction.isCardPayment,
      });

    if (parsedOptions?.skipLearning) {
      if (
        typeof parsedOptions.expectedCategoryId === "string" &&
        parsedOptions.expectedCategoryId &&
        parsedOptions.expectedCategoryId !== categoryId
      ) {
        const reverted = await revertLearnedCategoryRuleSafely("setTransactionCategory:revert", {
          userId,
          description: ownedTransaction.description,
          expectedCategoryId: parsedOptions.expectedCategoryId,
        });
        if (reverted) revalidatePath("/configuracoes");
      }
    } else if (categoryId && !isCardPaymentSkipLearning) {
      const learned = await learnCategoryRuleSafely("setTransactionCategory:learn", {
        userId,
        description: ownedTransaction.description,
        categoryId,
        source: "USER",
      });
      if (learned) revalidatePath("/configuracoes");
    }
    refresh();
    return { ok: true };
  } catch (err) {
    console.error("[transactions/setTransactionCategory]", sanitizeServerErrorForLog(err));
    return { error: translateServer(locale, "Erro ao atualizar categoria.") };
  }
}
