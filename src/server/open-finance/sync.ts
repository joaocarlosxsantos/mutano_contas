import { and, eq, gte, inArray, isNull, like, lt, lte, ne, or, sql } from "drizzle-orm";
import { db } from "@/db";
import { accounts, categories, categoryRules, openFinanceConnections, openFinanceCredentials, openFinanceDeleted, openFinanceInvoices, transactions } from "@/db/schema";
import { getProfileRestriction } from "@/server/usage-profile";
import { amountToCents, isCardPayment, isCompatiblePluggyAccount, openFinanceConnectionIdSchema, shouldImportPluggyTransaction, transactionKind } from "./schemas";
import { decryptSecret } from "./crypto";
import { authenticatePluggy, getPluggyAccounts, getPluggyBills, getPluggyInvestmentSnapshot, investmentRemoteId, getPluggyItemStatus, getPluggyTransactions, PluggyHttpError, pluggyErrorForUser } from "./client";
import { todayRef } from "@/lib/dates";
import { createId } from "@/lib/id";
import { resolveTransactionInvoiceRef } from "@/lib/invoices";
import { anchorPluggyCivilDate, isBeforeCutoff } from "./cutoff";
import { extractCardCycleDaysFromPluggy, resolveCardInstallmentSchedule } from "./installment-schedule";
import { categorizeBatch, getCategorizerProvider, type CategorizationCategory } from "@/server/categorization";
import { isExternalIdentityTombstoned } from "./deletion-policy";
import { findMatchingIngestTransaction, type ExistingIngestRow } from "./reconcile-ingest";
import { isBankInvoicePaymentDescription, matchBankDebitToCardPaymentCredit, matchCardPaymentDebit, type CardPaymentCreditSignal } from "@/lib/import-filters";
import { loadCardPaymentCreditSignals } from "@/server/card-payments";

import { notificationDispatcher } from "@/server/notifications/dispatcher";
import { describeSyncFailure, pluggyItemFailure, type SyncStage } from "./sync-failure";

export const SYNC_STALE_LOCK_MS = 20 * 60_000;
export const SYNC_COOLDOWN_MS = 60 * 1000;
const AUTO_SYNC_COOLDOWN_MS = 5 * 60 * 1000;
const PLUGGY_FETCH_CONCURRENCY = 4;
const DB_BATCH_SIZE = 250;

async function mapWithConcurrency<T, R>(
  items: readonly T[],
  concurrency: number,
  worker: (item: T) => Promise<R>,
): Promise<R[]> {
  if (items.length === 0) return [];
  const results = new Array<R>(items.length);
  let nextIndex = 0;
  const runners = Array.from({ length: Math.min(concurrency, items.length) }, async () => {
    while (nextIndex < items.length) {
      const current = nextIndex++;
      results[current] = await worker(items[current]!);
    }
  });
  await Promise.all(runners);
  return results;
}
export const safeError = (error: unknown) => error instanceof PluggyHttpError
  ? pluggyErrorForUser(error)
  : "Não foi possível concluir. Confira a conexão e tente novamente.";

function persistedError(error: ReturnType<typeof describeSyncFailure>): string {
  return `${error.stage}:${error.code}`;
}

export async function resolvePluggyApiKey(userId: string, signal?: AbortSignal, onAuthenticate?: () => void): Promise<string> {
  signal?.throwIfAborted();
  const [credentials] = await db
    .select({
      clientIdEnvelope: openFinanceCredentials.clientIdEnvelope,
      clientSecretEnvelope: openFinanceCredentials.clientSecretEnvelope,
    })
    .from(openFinanceCredentials)
    .where(eq(openFinanceCredentials.userId, userId))
    .limit(1);

  if (!credentials) {
    throw new Error("Credenciais Pluggy não configuradas para este usuário.");
  }

  const clientId = decryptSecret(credentials.clientIdEnvelope, userId, "clientId");
  const clientSecret = decryptSecret(credentials.clientSecretEnvelope, userId, "clientSecret");
  onAuthenticate?.();
  return authenticatePluggy(clientId, clientSecret, signal);
}

/** Núcleo único: identidade já autenticada pelo chamador; cooldown e claim compartilhados. */
export async function syncOpenFinanceForUser(userId: string, input: unknown, mode: "manual" | "auto" | "webhook" = "manual", options: { signal?: AbortSignal; revalidate?: (path: string) => void; onlyIfNewer?: boolean } = {}) {
  const { signal } = options;
  const revalidatePath = options.revalidate ?? (() => {});
  signal?.throwIfAborted();
  const cooldownMs = mode === "webhook" ? 0 : mode === "auto" ? AUTO_SYNC_COOLDOWN_MS : SYNC_COOLDOWN_MS;
  const restriction = await getProfileRestriction(userId, "integration");
  if (restriction) return { error: restriction };
  const parsed = openFinanceConnectionIdSchema.safeParse({ connectionId: input });
  if (!parsed.success) return { error: "Conexão inválida." };
  const connectionId = parsed.data.connectionId;
  const [connection] = await db.select().from(openFinanceConnections).where(and(eq(openFinanceConnections.id, connectionId), eq(openFinanceConnections.userId, userId))).limit(1);
  if (!connection) return { error: "Conexão não encontrada." };
  signal?.throwIfAborted();
  const now = Date.now();
  const lastAttemptTime = connection?.lastAttemptAt instanceof Date ? connection.lastAttemptAt.getTime() : null;
  if (lastAttemptTime !== null && now - lastAttemptTime < cooldownMs) return { skipped: true, error: `Aguarde pelo menos ${mode === "auto" ? "5 minutos" : "60 segundos"} entre sincronizações.` };
  const lock = await db.update(openFinanceConnections).set({ status: "SYNCING", lastAttemptAt: new Date(now), lastErrorCode: null }).where(and(eq(openFinanceConnections.id, connectionId), eq(openFinanceConnections.userId, userId), or(isNull(openFinanceConnections.lastAttemptAt), lte(openFinanceConnections.lastAttemptAt, new Date(now - cooldownMs))), or(ne(openFinanceConnections.status, "SYNCING"), lt(openFinanceConnections.lastAttemptAt, new Date(now - SYNC_STALE_LOCK_MS))))).returning({ id: openFinanceConnections.id });
  if (!lock.length) return { skipped: true, error: "Esta conexão já está sincronizando. Aguarde e tente novamente." };
  let upstreamStatus: string | null = null;
  let stage: SyncStage = "load";
  type Summary = { accountName: string; accountType: string; read: number; ignoredByDate: number; ignoredByTombstone: number; ignoredByType: number; invalid: number; inserted: number; updated: number; status: "PENDING" | "OK" | "ERROR"; error?: string };
  const summaries: Summary[] = [];
  const categorizationCounts = { user: 0, rule: 0, dictionary: 0, provider: 0, none: 0, transfers: 0, cardPaymentSuggestions: 0 };
  const summariesByAccountId = new Map<string, Summary>();
  const counts = () => summaries.reduce((total, row) => ({
    accounts: total.accounts + 1, read: total.read + row.read, ignoredByDate: total.ignoredByDate + row.ignoredByDate,
    ignoredByTombstone: total.ignoredByTombstone + row.ignoredByTombstone, ignoredByType: total.ignoredByType + row.ignoredByType,
    invalid: total.invalid + row.invalid, inserted: total.inserted + row.inserted, updated: total.updated + row.updated,
  }), { accounts: 0, read: 0, ignoredByDate: 0, ignoredByTombstone: 0, ignoredByType: 0, invalid: 0, inserted: 0, updated: 0 });
  try {
    signal?.throwIfAborted();
    const linked = await db.select({ id: accounts.id, name: accounts.name, type: accounts.type, externalAccountId: accounts.externalAccountId, closingDay: accounts.closingDay, dueDay: accounts.dueDay }).from(accounts).where(and(eq(accounts.userId, userId), eq(accounts.externalConnectionId, connection.id), eq(accounts.financeMode, "integracao"), eq(accounts.archived, false)));
    const [categoryRows, ruleRows, ownAccountRows] = await Promise.all([
      db.select({ id: categories.id, name: categories.name, kind: categories.kind, nature: categories.nature, keywords: categories.keywords }).from(categories).where(and(eq(categories.userId, userId), eq(categories.archived, false))),
      db.select({ normalizedPattern: categoryRules.normalizedPattern, categoryId: categoryRules.categoryId, source: categoryRules.source }).from(categoryRules).where(eq(categoryRules.userId, userId)),
      db.select({ name: accounts.name }).from(accounts).where(and(eq(accounts.userId, userId), eq(accounts.archived, false))),
    ]);
    const categoryOptions: CategorizationCategory[] = categoryRows;
    const userRules = new Map(ruleRows.filter((rule) => rule.source === "USER").map((rule) => [rule.normalizedPattern, rule.categoryId]));
    const providerCache = new Map(ruleRows.filter((rule) => rule.source === "AI").flatMap((rule) => {
      const category = categoryRows.find((candidate) => candidate.id === rule.categoryId);
      return category ? [[rule.normalizedPattern, { categoryKey: category.name, confidence: 1 }] as const] : [];
    }));
    if (!linked.length) {
      const error = "Nenhuma conta local está vinculada a esta conexão. Vincule uma conta antes de sincronizar.";
      await db.update(openFinanceConnections).set({ status: "ERROR", lastErrorCode: "NO_LINKED_ACCOUNTS" }).where(and(eq(openFinanceConnections.id, connectionId), eq(openFinanceConnections.userId, userId)));
      console.error("Open Finance sync summary", { ...counts(), status: "ERROR" });
      revalidatePath("/configuracoes");
      revalidatePath("/configuracoes/integracao");
      return { error, status: "ERROR", imported: 0, accounts: summaries };
    }
    for (const row of linked) {
      const summary: Summary = { accountName: row.name, accountType: row.type, read: 0, ignoredByDate: 0, ignoredByTombstone: 0, ignoredByType: 0, invalid: 0, inserted: 0, updated: 0, status: "PENDING" };
      summaries.push(summary);
      summariesByAccountId.set(row.id, summary);
    }
    stage = "credentials";
    const apiKey = await resolvePluggyApiKey(userId, signal, () => { stage = "auth"; });
    const itemId = decryptSecret(connection.itemIdEnvelope, userId, "itemId");
    stage = "item";
    const item = await getPluggyItemStatus(apiKey, itemId, signal);
    upstreamStatus = item.status;
    if (mode === "auto" && item.status === "UPDATING") {
      await db.update(openFinanceConnections).set({ status: "UPDATING", lastErrorCode: null }).where(and(eq(openFinanceConnections.id, connectionId), eq(openFinanceConnections.userId, userId), eq(openFinanceConnections.lastAttemptAt, new Date(now))));
      return { skipped: true, status: "UPDATING" as const, imported: 0, accounts: summaries };
    }
    if (
      options.onlyIfNewer === true &&
      item.status === "UPDATED" &&
      item.executionStatus === "SUCCESS" &&
      "lastUpdatedAt" in item &&
      item.lastUpdatedAt &&
      connection.lastSyncedAt instanceof Date
    ) {
      const itemUpdatedMs = new Date(item.lastUpdatedAt).getTime();
      if (!Number.isNaN(itemUpdatedMs) && itemUpdatedMs <= connection.lastSyncedAt.getTime()) {
        await db.update(openFinanceConnections).set({ status: "UPDATED", lastErrorCode: null }).where(and(eq(openFinanceConnections.id, connectionId), eq(openFinanceConnections.userId, userId), eq(openFinanceConnections.lastAttemptAt, new Date(now))));
        return { skipped: true, status: "UPDATED" as const, reason: "up_to_date" as const, imported: 0, accounts: summaries };
      }
    }
    if (item.status !== "UPDATED" || item.executionStatus !== "SUCCESS") throw pluggyItemFailure(item.status, item.executionStatus, "errorCode" in item ? item.errorCode : null);
    stage = "accounts";
    const invId = investmentRemoteId(connection.id);
    const hasInvestment = linked.some((row) => row.type === "INVESTMENT" && row.externalAccountId === invId);
    const [remoteAccounts, investment] = await Promise.all([
      getPluggyAccounts(apiKey, itemId, signal),
      hasInvestment ? getPluggyInvestmentSnapshot(apiKey, itemId, invId, signal) : Promise.resolve(null),
    ]);
    // Conta virtual "BANK": reaproveita o fluxo de saldo + lançamentos.
    if (investment) remoteAccounts.push({ id: invId, itemId, type: "BANK", name: "Investimentos", currencyCode: "BRL", balance: investment.balance });
    const cutoff = connection.importFromDate.toISOString().slice(0, 10);
    stage = "transactions";
    const fetched = await mapWithConcurrency(linked, PLUGGY_FETCH_CONCURRENCY, async (local) => {
      signal?.throwIfAborted();
      const summary = summariesByAccountId.get(local.id)!;
      const remote = remoteAccounts.find((item) => item.id === local.externalAccountId);
      if (!remote || !isCompatiblePluggyAccount(local.type, remote.type) || (local.type === "INVESTMENT") !== (remote.id === invId)) {
        summary.status = "ERROR";
        summary.error = "Conta externa não encontrada ou incompatível com o tipo da conta local.";
        return null;
      }
      if (remote.currencyCode !== "BRL") {
        summary.status = "ERROR";
        summary.error = "Moeda da conta não suportada.";
        return null;
      }
      const snapshot = amountToCents(remote.balance);
      const snapshotAt = remote.updatedAt ? new Date(remote.updatedAt) : new Date();
      const [bills, remoteTx] = await Promise.all([
        remote.type === "CREDIT" ? getPluggyBills(apiKey, remote.id, signal) : Promise.resolve([]),
        investment && remote.id === invId ? Promise.resolve(investment.transactions) : getPluggyTransactions(apiKey, remote.id, cutoff, signal),
      ]);
      summary.read = remoteTx.transactions.length + remoteTx.invalid;
      summary.invalid += remoteTx.invalid;
      return { local, remote, summary, snapshot, snapshotAt, bills, transactions: remoteTx };
    });
    const prepared = fetched.filter((entry): entry is NonNullable<typeof entry> => entry !== null);
    signal?.throwIfAborted();
    stage = "persist";
    await db.transaction(async (tx) => {
      signal?.throwIfAborted();
      const storedInvoices = await tx.select({ accountId: openFinanceInvoices.accountId, externalId: openFinanceInvoices.externalId, dueDate: openFinanceInvoices.dueDate, totalAmountCents: openFinanceInvoices.totalAmountCents }).from(openFinanceInvoices).where(eq(openFinanceInvoices.userId, userId));
      const storedInvoiceExternalIds = new Set(storedInvoices.map((inv) => inv.externalId).filter((extId): extId is string => Boolean(extId)));
      const cardInvoices: Array<{ dueDate: string; totalAmountCents: number }> = [
        ...storedInvoices
          .filter((invoice): invoice is typeof invoice & { totalAmountCents: number } => invoice.totalAmountCents !== null)
          .map((invoice) => ({ dueDate: invoice.dueDate.toISOString().slice(0, 10), totalAmountCents: invoice.totalAmountCents })),
        ...prepared.flatMap((entry) => entry.remote.type === "CREDIT"
          ? entry.bills.flatMap((bill) => {
            const totalAmountCents = bill.totalAmountCurrencyCode === "BRL" ? amountToCents(bill.totalAmount) : null;
            return totalAmountCents === null ? [] : [{ dueDate: new Date(bill.dueDate).toISOString().slice(0, 10), totalAmountCents }];
          })
          : []),
      ];
      const preparedCreditKeys = new Set<string>();
      const preparedCreditIndexByKey = new Map<string, number>();
      const cardPaymentCredits: CardPaymentCreditSignal[] = [];
      for (const entry of prepared) {
        if (entry.remote.type !== "CREDIT") continue;
        const entryBillMonth = new Map(entry.bills.map((bill) => [bill.id, new Date(bill.dueDate).toISOString().slice(0, 7)]));
        for (const row of entry.transactions.transactions) {
          if (row.accountId !== entry.remote.id || row.currencyCode !== "BRL") continue;
          if (isBeforeCutoff(row.date, cutoff)) continue;
          if (!isCardPayment("CREDIT", row)) continue;
          let value: number | null;
          try { value = amountToCents(row.amount); } catch { continue; }
          if (value === null || value === 0) continue;
          const date = anchorPluggyCivilDate(row.date);
          const billId = row.billId ?? row.creditCardMetadata?.billId;
          const invoiceRef = (billId ? entryBillMonth.get(billId) : row.billForecastDate?.slice(0, 7)) ?? null;
          const creditKey = `${entry.local.id}:${row.id}`;
          preparedCreditKeys.add(creditKey);
          preparedCreditIndexByKey.set(creditKey, cardPaymentCredits.length);
          cardPaymentCredits.push({ accountId: entry.local.id, date: date.toISOString().slice(0, 10), amountCents: Math.abs(value), invoiceRef });
        }
      }
      // Complementa com créditos de pagamento no cartão já gravados no banco (outra conexão Pluggy
      // ou sincronização assíncrona), escopado por userId e janela compatível com os débitos do batch.
      const bankDebitCandidateMs: number[] = [];
      for (const entry of prepared) {
        if (entry.local.type !== "CHECKING" && entry.local.type !== "SAVINGS") continue;
        for (const row of entry.transactions.transactions) {
          if (row.accountId !== entry.remote.id || row.currencyCode !== "BRL") continue;
          if (isBeforeCutoff(row.date, cutoff)) continue;
          if (transactionKind(entry.remote.type, row.type) !== "EXPENSE") continue;
          if (!isBankInvoicePaymentDescription(row.description, row.operationType)) continue;
          const ms = anchorPluggyCivilDate(row.date).getTime();
          if (Number.isFinite(ms)) bankDebitCandidateMs.push(ms);
        }
      }
      if (bankDebitCandidateMs.length > 0) {
        const windowMarginMs = 6 * 86_400_000;
        const storedCredits = await loadCardPaymentCreditSignals(
          userId,
          new Date(Math.min(...bankDebitCandidateMs) - windowMarginMs),
          new Date(Math.max(...bankDebitCandidateMs) + windowMarginMs),
          tx,
        );
        for (const credit of storedCredits) {
          if (credit.externalId && preparedCreditKeys.has(`${credit.accountId}:${credit.externalId}`)) {
            continue;
          }
          cardPaymentCredits.push({
            accountId: credit.accountId,
            date: credit.date,
            amountCents: credit.amountCents,
            invoiceRef: credit.invoiceRef,
          });
        }
      }
      const matchedCardCreditIndexes = new Set<number>();
      const newCardCreditIndexes = new Set<number>();
      const newlyMatchedBankKeys = new Set<string>();
      const newlyInsertedCardInvoices: Array<{ dueDate: string; totalAmountCents: number }> = [];
      for (const batch of prepared) {
        signal?.throwIfAborted();
        const [current] = await tx.select({ id: accounts.id }).from(accounts).where(and(eq(accounts.id, batch.local.id), eq(accounts.userId, userId), eq(accounts.externalConnectionId, connection.id), eq(accounts.financeMode, "integracao"), eq(accounts.archived, false))).for("update").limit(1);
        if (!current) { batch.summary.status = "ERROR"; batch.summary.error = "Conta desvinculada durante a sincronização."; continue; }
        const billMonth = new Map(batch.bills.map((bill) => [bill.id, new Date(bill.dueDate).toISOString().slice(0, 7)]));
        const tombstoneRows = await tx.select({ externalId: openFinanceDeleted.externalId }).from(openFinanceDeleted).where(and(eq(openFinanceDeleted.userId, userId), eq(openFinanceDeleted.accountId, batch.local.id)));
        const tombstonedExternalIds = new Set(tombstoneRows.map((row) => row.externalId));
        const existingRows = await tx.select({ externalId: transactions.externalId }).from(transactions).where(and(eq(transactions.userId, userId), eq(transactions.accountId, batch.local.id), eq(transactions.origin, "PLUGGY")));
        const existingExternalIds = new Set(existingRows.map((row) => row.externalId).filter((id): id is string => Boolean(id)));
        const ingestRowsRaw = await tx
          .select({
            id: transactions.id,
            kind: transactions.kind,
            amountCents: transactions.amountCents,
            date: transactions.date,
            description: transactions.description,
            categoryId: transactions.categoryId,
            nature: transactions.nature,
            isTransfer: transactions.isTransfer,
            externalId: transactions.externalId,
          })
          .from(transactions)
          .where(and(eq(transactions.userId, userId), eq(transactions.accountId, batch.local.id), like(transactions.externalId, "ingest:%")));
        const availableIngestRows: ExistingIngestRow[] = ingestRowsRaw.filter((row) => row.externalId?.startsWith("ingest:"));
        let effectiveClosingDay = batch.local.closingDay ?? null;
        let effectiveDueDay = batch.local.dueDay ?? null;
        if (batch.remote.type === "BANK") {
          await tx
            .update(accounts)
            .set({ bankBalanceCents: batch.snapshot, bankBalanceAt: batch.snapshotAt })
            .where(and(eq(accounts.id, batch.local.id), eq(accounts.userId, userId), eq(accounts.financeMode, "integracao")));
        } else {
          const billDueDatesByKey = new Map<string, string | Date>();
          for (const inv of storedInvoices) {
            if (inv.accountId !== batch.local.id || !inv.dueDate) continue;
            const key = inv.externalId ?? inv.dueDate.toISOString().slice(0, 7);
            billDueDatesByKey.set(key, inv.dueDate);
          }
          for (const bill of batch.bills) {
            billDueDatesByKey.set(bill.id, bill.dueDate);
          }
          const detectedCycle = extractCardCycleDaysFromPluggy({
            creditData: batch.remote.creditData,
            billDueDates: [...billDueDatesByKey.values()],
          });
          const fillClosingDay = effectiveClosingDay === null && detectedCycle.closingDay !== null
            ? detectedCycle.closingDay
            : null;
          const fillDueDay = effectiveDueDay === null && detectedCycle.dueDay !== null
            ? detectedCycle.dueDay
            : null;
          if (fillClosingDay !== null) effectiveClosingDay = fillClosingDay;
          if (fillDueDay !== null) effectiveDueDay = fillDueDay;
          await tx
            .update(accounts)
            .set({
              bankBalanceCents: batch.snapshot,
              bankBalanceAt: batch.snapshotAt,
              creditLimitCents: amountToCents(batch.remote.creditData?.creditLimit),
              availableCreditCents: amountToCents(batch.remote.creditData?.availableCreditLimit),
              creditSnapshotAt: batch.snapshotAt,
              ...(fillClosingDay !== null ? { closingDay: fillClosingDay } : {}),
              ...(fillDueDay !== null ? { dueDay: fillDueDay } : {}),
            })
            .where(and(eq(accounts.id, batch.local.id), eq(accounts.userId, userId), eq(accounts.financeMode, "integracao")));
        }
        const validRows: Array<{
          row: typeof batch.transactions.transactions[number];
          description: string;
          status: "POSTED" | "PENDING";
          amountCents: number;
          kind: ReturnType<typeof transactionKind>;
          date: Date;
          invoiceRef: string | null;
          installmentNumber: number | null;
          installmentTotal: number | null;
          purchaseDateRaw: string | null;
          hasOfficialBillRef: boolean;
          hasExplicitBillPostDate: boolean;
          billForecastDate: string | null;
          matchedIngest: ExistingIngestRow | null;
          wasExisting: boolean;
          isCardBillCredit: boolean;
        }> = [];
        const existingCardPaymentUpdates: Array<{ externalId: string; date: Date; description: string; amountCents: number; kind: ReturnType<typeof transactionKind>; externalStatus: string; invoiceRef: string | null }> = [];
        const seenLegacyCardPayments = new Set<string>();
        for (const row of batch.transactions.transactions) {
          if (row.accountId !== batch.remote.id) { batch.summary.invalid++; continue; }
          if (isBeforeCutoff(row.date, cutoff)) { batch.summary.ignoredByDate++; continue; }
          if (isExternalIdentityTombstoned(row.id, tombstonedExternalIds)) { batch.summary.ignoredByTombstone++; continue; }
          if (!shouldImportPluggyTransaction(batch.remote.type, row)) { batch.summary.ignoredByType++; continue; }
          if (row.currencyCode !== "BRL") { batch.summary.invalid++; continue; }
          let value: number | null;
          try { value = amountToCents(row.amount); } catch { batch.summary.invalid++; continue; }
          if (value === null || value === 0) { batch.summary.invalid++; continue; }
          const isCardBillCredit = isCardPayment(batch.remote.type, row);
          const wasExisting = existingExternalIds.has(row.id);
          if (isCardBillCredit && wasExisting) {
            if (seenLegacyCardPayments.has(row.id)) { batch.summary.invalid++; continue; }
            const legacyDate = anchorPluggyCivilDate(row.date);
            const legacyBillId = row.billId ?? row.creditCardMetadata?.billId;
            const legacyInvoiceRef = (legacyBillId ? billMonth.get(legacyBillId) : row.billForecastDate?.slice(0, 7)) ?? null;
            seenLegacyCardPayments.add(row.id);
            existingCardPaymentUpdates.push({
              externalId: row.id,
              date: legacyDate,
              description: row.description,
              amountCents: Math.abs(value),
              kind: transactionKind(batch.remote.type, row.type),
              externalStatus: row.status,
              invoiceRef: legacyInvoiceRef,
            });
            batch.summary.updated++;
            continue;
          }
          if (wasExisting) {
            if (validRows.some((candidate) => candidate.row.id === row.id)) { batch.summary.invalid++; continue; }
          }
          const kind = transactionKind(batch.remote.type, row.type);
          const isCard = batch.local.type === "CREDIT_CARD";
          const metadata = isCard ? row.creditCardMetadata : null;
          const installmentNumber = metadata?.installmentNumber ?? null;
          const total = metadata?.totalInstallments ?? null;
          const installmentTotal = installmentNumber !== null && total !== null && total >= installmentNumber ? total : null;
          const billId = row.billId ?? metadata?.billId ?? null;
          const officialBillRef = billId ? (billMonth.get(billId) ?? null) : null;
          const explicitBillPostDate = metadata?.billPostDate ?? row.billPostDate ?? null;
          const purchaseDateRaw = metadata?.purchaseDate ?? null;
          const billForecastDate = row.billForecastDate ?? metadata?.billForecastDate ?? null;
          const billForecastRef = billForecastDate && /^\d{4}-\d{2}/.test(billForecastDate)
            ? billForecastDate.slice(0, 7)
            : null;
          const cardDate = installmentNumber === 1 ? purchaseDateRaw
            : installmentNumber !== null ? explicitBillPostDate : null;
          const date = anchorPluggyCivilDate(cardDate?.slice(0, 10) ?? row.date);
          // Crédito de pagamento de fatura no cartão não deve herdar invoiceRef calculado
          // pela regra de compras (pagamento após fechamento pertence à fatura que está
          // vencendo, não à próxima); só usa billId/billForecastDate explícitos da Pluggy.
          const invoiceRef = isCardBillCredit
            ? (officialBillRef ?? billForecastRef)
            : isCard
              ? (officialBillRef ?? billForecastRef
                ?? resolveTransactionInvoiceRef({ accountType: batch.local.type, closingDay: effectiveClosingDay, dueDay: effectiveDueDay, date }))
              : null;
          const amountCents = Math.abs(value);
          validRows.push({
            row,
            description: row.description,
            status: row.status,
            amountCents,
            kind,
            date,
            invoiceRef,
            installmentNumber,
            installmentTotal,
            purchaseDateRaw,
            hasOfficialBillRef: officialBillRef !== null,
            hasExplicitBillPostDate: Boolean(explicitBillPostDate),
            billForecastDate,
            matchedIngest: null,
            wasExisting,
            isCardBillCredit,
          });
          existingExternalIds.add(row.id);
        }
        if (batch.local.type === "CREDIT_CARD") {
          resolveCardInstallmentSchedule(validRows, {
            closingDay: effectiveClosingDay,
            dueDay: effectiveDueDay,
          });
        }
        for (const candidate of validRows) {
          const matchedIngest = !candidate.wasExisting && !candidate.isCardBillCredit
            ? findMatchingIngestTransaction(
                {
                  kind: candidate.kind,
                  amountCents: candidate.amountCents,
                  date: candidate.date,
                  description: candidate.row.description,
                  installmentNumber: candidate.installmentNumber,
                  installmentTotal: candidate.installmentTotal,
                },
                availableIngestRows,
              )
            : null;
          if (matchedIngest) {
            candidate.matchedIngest = matchedIngest;
            const idx = availableIngestRows.indexOf(matchedIngest);
            if (idx !== -1) availableIngestRows.splice(idx, 1);
          }
          if (candidate.wasExisting || matchedIngest) batch.summary.updated++;
          else batch.summary.inserted++;
        }
        const categorized = await categorizeBatch(validRows.map(({ row, kind }) => ({ description: row.description, kind, operationType: row.operationType, payeeMCC: row.creditCardMetadata?.payeeMCC, accountType: batch.local.type })), { categories: categoryOptions, userRules, providerCache, ownAccountNames: ownAccountRows.map((account) => account.name), provider: getCategorizerProvider() });
        signal?.throwIfAborted();
        for (const key of Object.keys(categorizationCounts) as (keyof typeof categorizationCounts)[]) categorizationCounts[key] += categorized.counts[key];
        if (categorized.aiCacheUpdates.length > 0) {
          const aiDeduped = new Map<string, typeof categorized.aiCacheUpdates[number]>();
          for (const item of categorized.aiCacheUpdates) aiDeduped.set(item.normalizedKey, item);
          const aiNow = new Date();
          const aiValues = [...aiDeduped.values()].map((cacheUpdate) => ({
            userId,
            normalizedPattern: cacheUpdate.normalizedKey,
            categoryId: cacheUpdate.categoryId,
            source: "AI" as const,
            updatedAt: aiNow,
          }));
          for (let i = 0; i < aiValues.length; i += DB_BATCH_SIZE) {
            await tx
              .insert(categoryRules)
              .values(aiValues.slice(i, i + DB_BATCH_SIZE))
              .onConflictDoUpdate({
                target: [categoryRules.userId, categoryRules.normalizedPattern],
                set: {
                  categoryId: sql`excluded.category_id`,
                  source: "AI",
                  updatedAt: sql`excluded.updated_at`,
                },
              });
          }
        }
        if (validRows.length) {
          const upsertRows: Array<{ id: string; userId: string; accountId: string; date: Date; description: string; amountCents: number; kind: ReturnType<typeof transactionKind>; nature: "FIXED" | "VARIABLE"; categoryId: string | null; isTransfer: boolean; origin: "PLUGGY"; externalId: string; externalStatus: string; invoiceRef: string | null; installmentNumber: number | null; installmentTotal: number | null; isCardPayment: boolean }> = [];
          for (let index = 0; index < validRows.length; index++) {
            const candidate = validRows[index]!;
            const category = categorized.results[index]!;
            if (candidate.matchedIngest) {
              const match = candidate.matchedIngest;
              await tx
                .update(transactions)
                .set({
                  externalId: candidate.row.id,
                  origin: "PLUGGY",
                  externalStatus: candidate.row.status,
                  amountCents: candidate.amountCents,
                  invoiceRef: candidate.invoiceRef,
                  installmentNumber: candidate.installmentNumber,
                  installmentTotal: candidate.installmentTotal,
                  categoryId: match.categoryId ?? (category.isTransfer ? null : category.categoryId),
                  nature: match.categoryId ? match.nature : (category.nature ?? "VARIABLE"),
                  isTransfer: match.categoryId ? match.isTransfer : category.isTransfer,
                  updatedAt: new Date(),
                })
                .where(and(eq(transactions.id, match.id), eq(transactions.userId, userId)));
            } else {
              // isCardPayment só na inserção: o onConflictDoUpdate abaixo não o altera, preservando decisões manuais.
              const debitCandidate = { date: candidate.date.toISOString().slice(0, 10), amountCents: candidate.amountCents, description: candidate.row.description, operationType: candidate.row.operationType };
              if (candidate.isCardBillCredit && !candidate.wasExisting) {
                const creditIdx = preparedCreditIndexByKey.get(`${batch.local.id}:${candidate.row.id}`);
                if (creditIdx !== undefined) newCardCreditIndexes.add(creditIdx);
              }
              const matchedNewBankDebit = !candidate.isCardBillCredit
                && !candidate.wasExisting
                && (batch.local.type === "CHECKING" || batch.local.type === "SAVINGS")
                && candidate.kind === "EXPENSE"
                && !category.isTransfer
                && (matchCardPaymentDebit(debitCandidate, cardInvoices) === "exact"
                  || matchBankDebitToCardPaymentCredit(debitCandidate, cardPaymentCredits, matchedCardCreditIndexes) !== null);
              if (matchedNewBankDebit) {
                newlyMatchedBankKeys.add(`${batch.local.id}:${candidate.row.id}`);
              }
              const isCardPaymentFlag = candidate.isCardBillCredit || matchedNewBankDebit;
              upsertRows.push({
                id: createId(),
                userId,
                accountId: batch.local.id,
                date: candidate.date,
                description: candidate.row.description,
                amountCents: candidate.amountCents,
                kind: candidate.kind,
                nature: category.nature ?? "VARIABLE",
                categoryId: candidate.isCardBillCredit ? null : category.categoryId,
                isTransfer: candidate.isCardBillCredit ? false : category.isTransfer,
                origin: "PLUGGY" as const,
                externalId: candidate.row.id,
                externalStatus: candidate.row.status,
                invoiceRef: candidate.invoiceRef,
                installmentNumber: candidate.installmentNumber,
                installmentTotal: candidate.installmentTotal,
                isCardPayment: isCardPaymentFlag,
              });
            }
          }
          if (upsertRows.length) {
            await tx.insert(transactions).values(upsertRows).onConflictDoUpdate({
              target: [transactions.userId, transactions.accountId, transactions.externalId],
              targetWhere: sql`${transactions.externalId} is not null`,
              set: {
                date: sql`excluded.date`, description: sql`excluded.description`,
                amountCents: sql`excluded.amount_cents`, kind: sql`excluded.kind`,
                categoryId: sql`CASE WHEN ${transactions.categoryId} IS NOT NULL THEN ${transactions.categoryId} WHEN excluded.is_transfer THEN NULL ELSE excluded.category_id END`,
                nature: sql`CASE WHEN ${transactions.categoryId} IS NULL THEN excluded.nature ELSE ${transactions.nature} END`,
                isTransfer: sql`CASE WHEN ${transactions.categoryId} IS NOT NULL THEN ${transactions.isTransfer} WHEN excluded.is_transfer THEN true ELSE excluded.is_transfer END`,
                externalStatus: sql`excluded.external_status`, invoiceRef: sql`excluded.invoice_ref`,
                installmentNumber: sql`COALESCE(excluded.installment_number, ${transactions.installmentNumber})`,
                installmentTotal: sql`COALESCE(excluded.installment_total, ${transactions.installmentTotal})`,
                updatedAt: new Date(),
              },
            });
          }
        }
        for (const legacyPayment of existingCardPaymentUpdates) {
          // Atualiza registro já existente de pagamento de fatura no cartão (ex.: PENDING -> POSTED)
          // marcando isCardPayment = true sem sobrescrever categoria escolhida manualmente pelo dono.
          await tx
            .update(transactions)
            .set({
              date: legacyPayment.date,
              description: legacyPayment.description,
              amountCents: legacyPayment.amountCents,
              kind: legacyPayment.kind,
              externalStatus: legacyPayment.externalStatus,
              invoiceRef: legacyPayment.invoiceRef,
              isCardPayment: true,
              updatedAt: new Date(),
            })
            .where(
              and(
                eq(transactions.userId, userId),
                eq(transactions.accountId, batch.local.id),
                eq(transactions.externalId, legacyPayment.externalId),
                eq(transactions.origin, "PLUGGY"),
              ),
            );
        }
        if (batch.remote.type === "CREDIT" && batch.bills.length > 0) {
          const nowSynced = new Date();
          const invoiceDeduped = new Map<string, typeof openFinanceInvoices.$inferInsert>();
          for (const bill of batch.bills) {
            signal?.throwIfAborted();
            if (bill.totalAmountCurrencyCode !== "BRL") continue;
            const cents = amountToCents(bill.totalAmount);
            const minimum = amountToCents(bill.minimumPaymentAmount);
            const dueDate = new Date(bill.dueDate);
            const invoiceRef = dueDate.toISOString().slice(0, 7);
            if (cents !== null && cents > 0 && !storedInvoiceExternalIds.has(bill.id)) {
              newlyInsertedCardInvoices.push({ dueDate: dueDate.toISOString().slice(0, 10), totalAmountCents: cents });
            }
            invoiceDeduped.set(bill.id, {
              id: createId(),
              userId,
              accountId: batch.local.id,
              externalId: bill.id,
              invoiceRef,
              dueDate,
              totalAmountCents: cents,
              minimumPaymentCents: minimum,
              syncedAt: nowSynced,
            });
          }
          const invoiceValues = [...invoiceDeduped.values()];
          for (let i = 0; i < invoiceValues.length; i += DB_BATCH_SIZE) {
            await tx
              .insert(openFinanceInvoices)
              .values(invoiceValues.slice(i, i + DB_BATCH_SIZE))
              .onConflictDoUpdate({
                target: [openFinanceInvoices.userId, openFinanceInvoices.accountId, openFinanceInvoices.externalId],
                set: {
                  invoiceRef: sql`excluded.invoice_ref`,
                  dueDate: sql`excluded.due_date`,
                  totalAmountCents: sql`excluded.total_amount_cents`,
                  minimumPaymentCents: sql`excluded.minimum_payment_cents`,
                  syncedAt: sql`excluded.synced_at`,
                },
              });
          }
        }
        signal?.throwIfAborted();
        batch.summary.status = "OK";
      }
      // Reconciliação assíncrona controlada: quando um crédito de pagamento ou fatura nova chega
      // após o débito bancário já ter sido importado, marca isCardPayment = true somente em débitos
      // PLUGGY ainda não categorizados (categoryId IS NULL) e com pareamento comprovado 1-para-1.
      const unmatchedNewCredits = [...newCardCreditIndexes]
        .filter((idx) => !matchedCardCreditIndexes.has(idx))
        .map((idx) => cardPaymentCredits[idx]!);
      if (unmatchedNewCredits.length > 0 || newlyInsertedCardInvoices.length > 0) {
        const signalMs = [
          ...unmatchedNewCredits.map((credit) => Date.parse(`${credit.date}T12:00:00Z`)),
          ...newlyInsertedCardInvoices.map((inv) => Date.parse(`${inv.dueDate}T12:00:00Z`)),
        ].filter((ms) => Number.isFinite(ms));
        if (signalMs.length > 0) {
          const windowMarginMs = 6 * 86_400_000;
          const bankDebits = await tx
            .select({
              id: transactions.id,
              accountId: transactions.accountId,
              date: transactions.date,
              amountCents: transactions.amountCents,
              description: transactions.description,
              isCardPayment: transactions.isCardPayment,
              categoryId: transactions.categoryId,
              externalId: transactions.externalId,
            })
            .from(transactions)
            .innerJoin(accounts, and(eq(accounts.id, transactions.accountId), eq(accounts.userId, userId)))
            .where(
              and(
                eq(transactions.userId, userId),
                inArray(accounts.type, ["CHECKING", "SAVINGS"]),
                eq(transactions.origin, "PLUGGY"),
                eq(transactions.kind, "EXPENSE"),
                eq(transactions.isTransfer, false),
                or(
                  isNull(transactions.externalStatus),
                  eq(transactions.externalStatus, "POSTED"),
                  eq(transactions.externalStatus, "PENDING"),
                ),
                gte(transactions.date, new Date(Math.min(...signalMs) - windowMarginMs)),
                lte(transactions.date, new Date(Math.max(...signalMs) + windowMarginMs)),
              ),
            );
          const validBankDebits = bankDebits.flatMap((row) => {
            if (!row.id || !row.date || typeof row.amountCents !== "number" || typeof row.description !== "string" || typeof row.isCardPayment !== "boolean") {
              return [];
            }
            const dateObj = row.date instanceof Date ? row.date : new Date(row.date);
            if (Number.isNaN(dateObj.getTime())) return [];
            return [{ ...row, dateYmd: dateObj.toISOString().slice(0, 10) }];
          });
          const usedNewCreditIndexes = new Set<number>();
          for (const row of validBankDebits) {
            if (!row.isCardPayment) continue;
            if (row.externalId && newlyMatchedBankKeys.has(`${row.accountId}:${row.externalId}`)) continue;
            matchBankDebitToCardPaymentCredit(
              { date: row.dateYmd, amountCents: row.amountCents, description: row.description },
              unmatchedNewCredits,
              usedNewCreditIndexes,
            );
          }
          for (const row of validBankDebits) {
            if (row.isCardPayment || row.categoryId !== null) continue;
            const debitCandidate = { date: row.dateYmd, amountCents: row.amountCents, description: row.description };
            const matched =
              matchBankDebitToCardPaymentCredit(debitCandidate, unmatchedNewCredits, usedNewCreditIndexes) !== null
              || matchCardPaymentDebit(debitCandidate, newlyInsertedCardInvoices) === "exact";
            if (!matched) continue;
            await tx
              .update(transactions)
              .set({ isCardPayment: true, updatedAt: new Date() })
              .where(
                and(
                  eq(transactions.id, row.id),
                  eq(transactions.userId, userId),
                  eq(transactions.origin, "PLUGGY"),
                  eq(transactions.isCardPayment, false),
                  isNull(transactions.categoryId),
                ),
              );
          }
        }
      }
      signal?.throwIfAborted();
    });
    signal?.throwIfAborted();
    stage = "finalize";
    const imported = summaries.reduce((total, row) => total + row.inserted + row.updated, 0);
    const accountErrors = summaries.filter((summary) => summary.status === "ERROR").length;
    const finalStatus = accountErrors ? "ERROR" : "UPDATED";
    const lastSyncedAt = finalStatus === "UPDATED" ? new Date() : connection.lastSyncedAt;
    await db.update(openFinanceConnections).set({ status: finalStatus, ...(finalStatus === "UPDATED" ? { lastSyncedAt } : {}), lastErrorCode: accountErrors ? "SYNC_ACCOUNT_ERRORS" : null }).where(and(eq(openFinanceConnections.id, connectionId), eq(openFinanceConnections.userId, userId), eq(openFinanceConnections.lastAttemptAt, new Date(now))));
    console.info("Open Finance sync summary", { ...counts(), categorization: categorizationCounts });
    for (const path of [
      "/configuracoes",
      "/configuracoes/integracao",
      "/contas",
      "/painel",
      "/lancamentos",
      "/orcamento",
      "/insights",
      "/metas",
      "/projecoes",
      "/recorrentes",
      "/contas-a-pagar",
    ]) {
      revalidatePath(path);
    }
    const inserted = summaries.reduce((total, row) => total + row.inserted, 0);
    if (mode !== "webhook" && !accountErrors && inserted > 0) {
      try {
        await notificationDispatcher.dispatch({
          userId, category: "syncAlerts", type: "pluggy_sync_updated",
          body: `Dados atualizados: ${inserted} nova${inserted === 1 ? "" : "s"} transaç${inserted === 1 ? "ão" : "ões"}`,
          actionUrl: "/configuracoes/integracao",
          dedupeKey: `pluggy_sync_${connection.id}_${todayRef(new Date(now))}`,
        });
      } catch {
        console.error("Open Finance sync notification failed");
      }
    }
    return { ok: true, status: finalStatus, lastSyncedAt, imported, accounts: summaries, categorization: categorizationCounts, ...(accountErrors ? { error: "Algumas contas não puderam ser sincronizadas. Consulte o resumo por conta." } : {}) };
  } catch (error) {
    const failure = describeSyncFailure(stage, error);
    const detail = persistedError(failure);
    const message = safeError(error);
    for (const summary of summaries) if (summary.status === "PENDING") { summary.status = "ERROR"; summary.error = message; }
    await db.update(openFinanceConnections).set({ status: upstreamStatus && upstreamStatus !== "UPDATED" ? upstreamStatus : "ERROR", lastErrorCode: detail }).where(and(eq(openFinanceConnections.id, connectionId), eq(openFinanceConnections.userId, userId), eq(openFinanceConnections.lastAttemptAt, new Date(now))));
    console.error("Open Finance sync failed", { ...failure, mode, ...counts() });
    revalidatePath("/configuracoes");
    revalidatePath("/configuracoes/integracao");
    return { error: message, status: "ERROR", imported: 0, accounts: summaries };
  }
}
