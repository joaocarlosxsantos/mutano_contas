"use server";

import type { Locale } from "@/lib/i18n/config";
import { translateServer } from "@/lib/i18n/dictionaries/server";
import { revalidatePath } from "next/cache";
import { and, eq, inArray, ne, sql } from "drizzle-orm";
import { db } from "@/db";
import { accounts, debts, openFinanceConnections, openFinanceCredentials, openFinanceDeleted, openFinanceInvoices, transactions, users } from "@/db/schema";
import { requireUserId } from "@/lib/auth";
import { getProfileRestriction } from "@/server/usage-profile";
import { amountToCents, connectPluggyItemSchema, deleteAllOpenFinanceSchema, deletePluggyTransactionSchema, importPluggyLoansSchema, isCompatiblePluggyAccount, linkOpenFinanceAccountSchema, openFinanceConnectionIdSchema, refreshOpenFinanceAccountBalanceSchema, removeOpenFinanceConnectionSchema, removeOpenFinanceCredentialsSchema, saveOpenFinanceCredentialsSchema, saveOpenFinanceSetupSchema } from "@/server/open-finance/schemas";
import { canDeletePluggyTransaction, planConnectionDataDeletion } from "@/server/open-finance/deletion-policy";
import { decryptSecret, encryptSecret, secretFingerprint } from "@/server/open-finance/crypto";
import { authenticatePluggy, createPluggyConnectToken, getPluggyAccountBalance, getPluggyAccounts, getPluggyItem, getPluggyItemResources, getPluggyLoans, investmentRemoteId, PluggyHttpError, pluggyErrorForUser } from "@/server/open-finance/client";
import { mapPluggyLoansToDebtCandidates, normalizeDebtName } from "@/server/open-finance/loans";
import { checkRateLimit } from "@/lib/rate-limit";
import { resolvePluggyApiKey, safeError, syncOpenFinanceForUser } from "@/server/open-finance/sync";
import { maskClientId } from "@/server/open-finance/access";
import { summarizeInitialOnboardingSync } from "@/lib/onboarding";

const OPEN_FINANCE_SETUP_LIMIT = 10;
const OPEN_FINANCE_SETUP_WINDOW_MS = 60 * 60 * 1000;

function pluggyMessage(status: number, code: string): string {
  return pluggyErrorForUser(new PluggyHttpError(status, code, "", ""));
}

function connectionErrorMessage(value: string | null, locale: Locale = "pt-BR"): string | null {
  if (!value) return null;
  if (value === "NO_LINKED_ACCOUNTS") return translateServer(locale, "Nenhuma conta local está vinculada a esta conexão. Vincule uma conta antes de sincronizar.");
  if (value === "SYNC_ACCOUNT_ERRORS") return translateServer(locale, "Algumas contas não puderam ser sincronizadas. Consulte o resumo por conta.");
  if (value.includes("USER_AUTHORIZATION_EXPIRED")) {
    return translateServer(locale, "O consentimento desta conexão expirou. Renove a autorização no Pluggy Passport ou reconecte sua conta.");
  }
  if (value.includes("LOGIN_ERROR")) {
    return translateServer(locale, "Erro de acesso no banco. Confira suas credenciais ou renove a autorização no Pluggy.");
  }
  try {
    const parsed = JSON.parse(value) as { status?: unknown; code?: unknown; message?: unknown };
    if (typeof parsed.status === "number" && Number.isInteger(parsed.status) && typeof parsed.code === "string" && typeof parsed.message === "string") {
      return translateServer(locale, pluggyMessage(parsed.status, parsed.code));
    }
  } catch { /* Older rows contain a plain sanitized error code. */ }
  return translateServer(locale, "Não foi possível sincronizar esta conexão. Confira os dados e tente novamente.");
}

export async function saveOpenFinanceCredentials(input: unknown) {
  const locale = await import("@/lib/i18n/server").then(({ getLocale }) => getLocale()).catch(() => "pt-BR" as const);
  const userId = await requireUserId();
  const restriction = await getProfileRestriction(userId, "integration");
  if (restriction) return { error: translateServer(locale, restriction) };

  if (!checkRateLimit(`open-finance-creds:${userId}`, 10, Date.now(), 60 * 60 * 1000).allowed) {
    return { error: translateServer(locale, "Muitas tentativas. Aguarde uma hora e tente novamente.") };
  }

  const parsed = saveOpenFinanceCredentialsSchema.safeParse(input);
  if (!parsed.success) return { error: translateServer(locale, parsed.error.issues[0]?.message ?? translateServer(locale, "Confira os campos informados.")) };
  const { clientId, clientSecret } = parsed.data;

  try {
    // Valida as credenciais chamando a Pluggy antes de persistir
    await authenticatePluggy(clientId, clientSecret);

    await db
      .insert(openFinanceCredentials)
      .values({
        userId,
        clientIdEnvelope: encryptSecret(clientId, userId, "clientId"),
        clientSecretEnvelope: encryptSecret(clientSecret, userId, "clientSecret"),
        updatedAt: new Date(),
      })
      .onConflictDoUpdate({
        target: openFinanceCredentials.userId,
        set: {
          clientIdEnvelope: encryptSecret(clientId, userId, "clientId"),
          clientSecretEnvelope: encryptSecret(clientSecret, userId, "clientSecret"),
          updatedAt: new Date(),
        },
      });
  } catch (error) {
    if (error instanceof PluggyHttpError && error.code === "CLIENT_DISABLED") return { error: translateServer(locale, "Aplicação Pluggy desativada. Confira a aplicação no Dashboard antes de tentar novamente.") };
    if (error instanceof PluggyHttpError && error.code === "CLIENT_KEYS_UNAUTHORIZED") return { error: translateServer(locale, "Par de credenciais inválido. Confira Client ID, Client Secret e ambiente da mesma aplicação.") };
    return { error: translateServer(locale, safeError(error)) };
  }

  revalidatePath("/configuracoes/integracao");
  return { ok: true };
}

export async function getOpenFinanceSetup() {
  const locale = await import("@/lib/i18n/server").then(({ getLocale }) => getLocale()).catch(() => "pt-BR" as const);
  const userId = await requireUserId();
  const restriction = await getProfileRestriction(userId, "integration");
  if (restriction) throw new Error(translateServer(locale, restriction));

  const [credential] = await db
    .select({
      clientIdEnvelope: openFinanceCredentials.clientIdEnvelope,
      updatedAt: openFinanceCredentials.updatedAt,
    })
    .from(openFinanceCredentials)
    .where(eq(openFinanceCredentials.userId, userId))
    .limit(1);

  let clientIdMasked: string | null = null;
  if (credential) {
    try {
      const rawClientId = decryptSecret(credential.clientIdEnvelope, userId, "clientId");
      clientIdMasked = maskClientId(rawClientId);
    } catch {
      clientIdMasked = "••••";
    }
  }

  const storedConnections = (await db
    .select({
      id: openFinanceConnections.id,
      itemIdEnvelope: openFinanceConnections.itemIdEnvelope,
      label: openFinanceConnections.label,
      status: openFinanceConnections.status,
      lastErrorCode: openFinanceConnections.lastErrorCode,
      lastAttemptAt: openFinanceConnections.lastAttemptAt,
      lastSyncedAt: openFinanceConnections.lastSyncedAt,
      importFromDate: openFinanceConnections.importFromDate,
    })
    .from(openFinanceConnections)
    .where(eq(openFinanceConnections.userId, userId))) ?? [];

  let apiKeyForConsent: string | null = null;
  if (credential && Array.isArray(storedConnections) && storedConnections.length > 0) {
    try {
      apiKeyForConsent = await resolvePluggyApiKey(userId);
    } catch {
      apiKeyForConsent = null;
    }
  }

  const connections = Array.isArray(storedConnections)
    ? await Promise.all(storedConnections.map(async ({ itemIdEnvelope, ...connection }) => {
        let consentExpiresAt: string | null = null;
        let pendingResourceTypes: string[] = [];
        if (apiKeyForConsent && itemIdEnvelope) {
          try {
            const itemId = decryptSecret(itemIdEnvelope, userId, "itemId");
            const item = await getPluggyItem(apiKeyForConsent, itemId);
            consentExpiresAt = item.consentExpiresAt;
            if (item.hasResourcesPendingAuthorization === true) {
              try {
                const resources = await getPluggyItemResources(apiKeyForConsent, itemId, "PENDING_AUTHORISATION");
                pendingResourceTypes = Array.from(new Set(resources.map((resource) => resource.type)));
              } catch {
                pendingResourceTypes = [];
              }
            }
          } catch {
            consentExpiresAt = null;
            pendingResourceTypes = [];
          }
        }
        const errorDetail = connection.lastErrorCode ?? (connection.status === "LOGIN_ERROR" ? "LOGIN_ERROR" : null);
        const consentExpired = consentExpiresAt ? new Date(consentExpiresAt).getTime() <= Date.now() : false;
        return {
          ...connection,
          consentExpiresAt,
          consentExpired,
          pendingResourceTypes,
          lastErrorMessage: connectionErrorMessage(errorDetail, locale),
        };
      }))
    : [];

  const localAccounts = (await db
    .select({
      id: accounts.id,
      name: accounts.name,
      type: accounts.type,
      financeMode: accounts.financeMode,
      externalAccountId: accounts.externalAccountId,
      bankBalanceCents: accounts.bankBalanceCents,
      bankBalanceAt: accounts.bankBalanceAt,
      creditLimitCents: accounts.creditLimitCents,
      availableCreditCents: accounts.availableCreditCents,
      creditSnapshotAt: accounts.creditSnapshotAt,
    })
    .from(accounts)
    .where(and(eq(accounts.userId, userId), eq(accounts.archived, false)))) ?? [];

  const invoices = (await db
    .select({
      accountId: openFinanceInvoices.accountId,
      invoiceRef: openFinanceInvoices.invoiceRef,
      dueDate: openFinanceInvoices.dueDate,
      totalAmountCents: openFinanceInvoices.totalAmountCents,
      minimumPaymentCents: openFinanceInvoices.minimumPaymentCents,
    })
    .from(openFinanceInvoices)
    .where(eq(openFinanceInvoices.userId, userId))) ?? [];

  return {
    credentialConfigured: Boolean(credential),
    clientIdMasked,
    connections,
    accounts: localAccounts,
    invoices,
  };
}

export async function getPluggyConnectToken() {
  const locale = await import("@/lib/i18n/server").then(({ getLocale }) => getLocale()).catch(() => "pt-BR" as const);
  const userId = await requireUserId();
  const restriction = await getProfileRestriction(userId, "integration");
  if (restriction) return { error: translateServer(locale, restriction) };

  const [credentials] = await db
    .select({
      clientIdEnvelope: openFinanceCredentials.clientIdEnvelope,
      clientSecretEnvelope: openFinanceCredentials.clientSecretEnvelope,
    })
    .from(openFinanceCredentials)
    .where(eq(openFinanceCredentials.userId, userId))
    .limit(1);

  if (!credentials) {
    return {
      error: translateServer(locale, "Configure suas credenciais da Pluggy antes de conectar."),
      needsCredentials: true,
    };
  }

  if (!checkRateLimit(`open-finance-token:${userId}`, 10, Date.now(), 60 * 1000).allowed) {
    return { error: translateServer(locale, "Muitas tentativas. Aguarde um momento e tente novamente.") };
  }

  try {
    const clientId = decryptSecret(credentials.clientIdEnvelope, userId, "clientId");
    const clientSecret = decryptSecret(credentials.clientSecretEnvelope, userId, "clientSecret");
    const apiKey = await authenticatePluggy(clientId, clientSecret);
    const connectToken = await createPluggyConnectToken(apiKey, {
      clientUserId: userId,
      avoidDuplicates: true,
    });
    return { ok: true, connectToken };
  } catch (error) {
    const errorType = error instanceof PluggyHttpError
      ? `PluggyHttpError(${error.status}:${error.code})`
      : error instanceof Error
        ? `${error.name}: ${error.message.replace(/[\r\n]/g, " ").slice(0, 80)}`
        : "UnknownError";
    console.error("Open Finance connectToken generation failed", { errorType });
    if (error instanceof PluggyHttpError && error.status === 401 && error.code !== "CLIENT_SECRET_EXPIRED") {
      return { error: translateServer(locale, "Credenciais da Pluggy inválidas ou expiradas. Atualize seu Client ID e Client Secret em Configurações > Integração.") };
    }
    return { error: translateServer(locale, safeError(error)) };
  }
}

function itemLinkLockKey(itemIdHash: string): string {
  return BigInt.asIntN(64, BigInt(`0x${itemIdHash.slice(0, 16)}`)).toString();
}

/**
 * Itens criados pelo Meu Pluggy/Passport podem chegar sem clientUserId ou com o id próprio
 * da Pluggy. Como são lidos com as credenciais do usuário (resolvePluggyApiKey), só rejeita
 * quando clientUserId pertence a OUTRO usuário do Mutano ou o itemId já está em outro usuário.
 */
async function canLinkPluggyItem(
  item: { clientUserId?: string | null },
  itemId: string,
  userId: string,
  executor: Pick<typeof db, "select"> = db,
) {
  if (item.clientUserId && item.clientUserId !== userId) {
    const [otherMutanoUser] = await executor
      .select({ id: users.id })
      .from(users)
      .where(eq(users.id, item.clientUserId))
      .limit(1);
    if (otherMutanoUser) return false;
  }
  const [other] = await executor
    .select({ userId: openFinanceConnections.userId })
    .from(openFinanceConnections)
    .where(and(eq(openFinanceConnections.itemIdHash, secretFingerprint(itemId)), ne(openFinanceConnections.userId, userId)))
    .limit(1);
  return !other;
}

export async function connectPluggyItem(input: unknown) {
  const locale = await import("@/lib/i18n/server").then(({ getLocale }) => getLocale()).catch(() => "pt-BR" as const);
  const userId = await requireUserId();
  const restriction = await getProfileRestriction(userId, "integration");
  if (restriction) return { error: translateServer(locale, restriction) };

  if (!checkRateLimit(`open-finance-connect:${userId}`, 10, Date.now(), 60 * 1000).allowed) {
    return { error: translateServer(locale, "Muitas tentativas de conexão. Aguarde um momento.") };
  }

  const parsed = connectPluggyItemSchema.safeParse(input);
  if (!parsed.success) return { error: translateServer(locale, "Dados inválidos.") };
  const { itemId, label } = parsed.data;

  try {
    const apiKey = await resolvePluggyApiKey(userId);

    // Validação de Segurança Crucial (Anti-IDOR):
    const item = await getPluggyItem(apiKey, itemId);
    const itemIdHash = secretFingerprint(itemId);
    const importFromDate = new Date();
    importFromDate.setDate(1); // Primeiro dia do mês atual
    const lockKey = itemLinkLockKey(itemIdHash);

    const txResult = await db.transaction(async (tx) => {
      await tx.execute(sql`SELECT pg_advisory_xact_lock(${lockKey}::bigint)`);
      if (!(await canLinkPluggyItem(item, itemId, userId, tx))) {
        return { unauthorized: true as const };
      }

      await tx
        .insert(openFinanceConnections)
        .values({
          userId,
          itemIdEnvelope: encryptSecret(itemId, userId, "itemId"),
          itemIdHash,
          label: label?.trim().slice(0, 100) || translateServer(locale, "Conexão Pluggy"),
          importFromDate,
          status: item.status ?? "UPDATING",
        })
        .onConflictDoUpdate({
          target: [openFinanceConnections.userId, openFinanceConnections.itemIdHash],
          set: {
            label: label?.trim().slice(0, 100) || translateServer(locale, "Conexão Pluggy"),
            status: item.status ?? "UPDATING",
          },
        });

      const [row] = await tx
        .select({ id: openFinanceConnections.id })
        .from(openFinanceConnections)
        .where(and(eq(openFinanceConnections.userId, userId), eq(openFinanceConnections.itemIdHash, itemIdHash)))
        .limit(1);

      return { unauthorized: false as const, connection: row };
    });

    if (txResult.unauthorized) {
      return { error: translateServer(locale, "Item não autorizado para este usuário.") };
    }
    const connection = txResult.connection;

    if (!connection) return { error: translateServer(locale, "A conexão não pôde ser confirmada. Tente novamente.") };
    let initialSync = summarizeInitialOnboardingSync({ skipped: true });
    if (connection) {
      try {
        initialSync = summarizeInitialOnboardingSync(await syncOpenFinance({ connectionId: connection.id }));
      } catch {
        initialSync = summarizeInitialOnboardingSync(null);
      }
    }

    revalidatePath("/configuracoes/integracao");
    return { ok: true, connected: true, connectionId: connection.id, initialSync };
  } catch (error) {
    return { error: translateServer(locale, safeError(error)) };
  }
}

export async function saveOpenFinanceSetup(input: unknown) {
  const locale = await import("@/lib/i18n/server").then(({ getLocale }) => getLocale()).catch(() => "pt-BR" as const);
  const userId = await requireUserId();
  const restriction = await getProfileRestriction(userId, "integration");
  if (restriction) return { error: translateServer(locale, restriction) };
  if (!checkRateLimit(`open-finance-setup:${userId}`, OPEN_FINANCE_SETUP_LIMIT, Date.now(), OPEN_FINANCE_SETUP_WINDOW_MS).allowed) {
    return { error: translateServer(locale, "Muitas tentativas de configuração. Aguarde uma hora e tente novamente.") };
  }
  const parsed = saveOpenFinanceSetupSchema.safeParse(input);
  if (!parsed.success) return { error: parsed.error.issues.length === 1 && parsed.error.issues[0]?.path[0] === "importFromDate"
    ? translateServer(locale, "A data inicial precisa ser válida e não futura.") : translateServer(locale, "Confira os campos informados.") };
  const data = parsed.data;
  const date = new Date(`${data.importFromDate}T00:00:00.000Z`);
  if (!Number.isFinite(date.getTime()) || date > new Date()) return { error: translateServer(locale, "A data inicial precisa ser válida e não futura.") };
  try {
    const [stored] = await db.select().from(openFinanceCredentials).where(eq(openFinanceCredentials.userId, userId)).limit(1);
    const clientId = data.clientId || (stored ? decryptSecret(stored.clientIdEnvelope, userId, "clientId") : "");
    const clientSecret = data.clientSecret || (stored ? decryptSecret(stored.clientSecretEnvelope, userId, "clientSecret") : "");
    if (!clientId || !clientSecret) return { error: translateServer(locale, "Informe clientId e clientSecret para a primeira conexão.") };
    const apiKey = await authenticatePluggy(clientId, clientSecret);
    const item = await getPluggyItem(apiKey, data.itemId);
    if (!(await canLinkPluggyItem(item, data.itemId, userId))) return { error: translateServer(locale, "Item não autorizado para este usuário.") };
    await getPluggyAccounts(apiKey, data.itemId);
    const itemIdHash = secretFingerprint(data.itemId);
    const lockKey = itemLinkLockKey(itemIdHash);
    const unauthorized = await db.transaction(async (tx) => {
      await tx.execute(sql`SELECT pg_advisory_xact_lock(${lockKey}::bigint)`);
      if (!(await canLinkPluggyItem(item, data.itemId, userId, tx))) return true;
      if (!stored || data.clientId || data.clientSecret) await tx.insert(openFinanceCredentials).values({ userId, clientIdEnvelope: encryptSecret(clientId, userId, "clientId"), clientSecretEnvelope: encryptSecret(clientSecret, userId, "clientSecret") }).onConflictDoUpdate({ target: openFinanceCredentials.userId, set: { clientIdEnvelope: encryptSecret(clientId, userId, "clientId"), clientSecretEnvelope: encryptSecret(clientSecret, userId, "clientSecret"), updatedAt: new Date() } });
      await tx.insert(openFinanceConnections).values({ userId, itemIdEnvelope: encryptSecret(data.itemId, userId, "itemId"), itemIdHash, label: data.label?.trim().slice(0, 100) || translateServer(locale, "Conexão Pluggy"), importFromDate: date }).onConflictDoUpdate({ target: [openFinanceConnections.userId, openFinanceConnections.itemIdHash], set: { label: data.label?.trim().slice(0, 100) || translateServer(locale, "Conexão Pluggy"), importFromDate: date } });
      return false;
    });
    if (unauthorized) return { error: translateServer(locale, "Item não autorizado para este usuário.") };
  } catch (error) { return { error: translateServer(locale, safeError(error)) }; }
  revalidatePath("/configuracoes/integracao");
  return { ok: true };
}

export async function discoverOpenFinanceAccounts(input: unknown) {
  const locale = await import("@/lib/i18n/server").then(({ getLocale }) => getLocale()).catch(() => "pt-BR" as const);
  const userId = await requireUserId();
  const restriction = await getProfileRestriction(userId, "integration");
  if (restriction) return { error: translateServer(locale, restriction) };
  const parsed = openFinanceConnectionIdSchema.safeParse({ connectionId: input });
  if (!parsed.success) return { error: translateServer(locale, "Conexão inválida.") };
  const connectionId = parsed.data.connectionId;
  const [connection] = await db.select().from(openFinanceConnections).where(and(eq(openFinanceConnections.id, connectionId), eq(openFinanceConnections.userId, userId))).limit(1);
  if (!connection) return { error: translateServer(locale, "Conexão não encontrada.") };
  try {
    const key = await resolvePluggyApiKey(userId);
    const rows = await getPluggyAccounts(key, decryptSecret(connection.itemIdEnvelope, userId, "itemId"));
    const accountsOut: Array<{ id: string; name: string; type: "BANK" | "CREDIT" | "INVESTMENT"; currency: string }> = rows.map((a) => ({ id: a.id, name: a.name ?? a.subtype ?? a.type, type: a.type, currency: a.currencyCode }));
    accountsOut.push({ id: investmentRemoteId(connection.id), name: translateServer(locale, "Investimentos da conexão"), type: "INVESTMENT", currency: "BRL" });
    return { accounts: accountsOut };
  } catch (error) { return { error: translateServer(locale, safeError(error)) }; }
}

export async function linkOpenFinanceAccount(input: { accountId: string; connectionId: string; externalAccountId: string | null; mode: "manual" | "integracao" }) {
  const locale = await import("@/lib/i18n/server").then(({ getLocale }) => getLocale()).catch(() => "pt-BR" as const);
  const userId = await requireUserId();
  const restriction = await getProfileRestriction(userId, "integration");
  if (restriction) return { error: translateServer(locale, restriction) };
  const parsed = linkOpenFinanceAccountSchema.safeParse(input);
  if (!parsed.success) return { error: translateServer(locale, parsed.error.issues[0]?.message ?? translateServer(locale, "Confira os campos informados.")) };
  const data = parsed.data;
  if (data.mode === "manual") {
    const manualRestriction = await getProfileRestriction(userId, "manual-entry");
    if (manualRestriction) return { error: translateServer(locale, manualRestriction) };
  }
  const [account] = await db.select({ id: accounts.id, type: accounts.type, financeMode: accounts.financeMode,
    externalAccountId: accounts.externalAccountId, externalConnectionId: accounts.externalConnectionId,
  }).from(accounts).where(and(eq(accounts.id, data.accountId), eq(accounts.userId, userId))).limit(1);
  if (!account) return { error: translateServer(locale, "Conta não encontrada.") };
  const [connection] = await db.select().from(openFinanceConnections).where(and(eq(openFinanceConnections.id, data.connectionId), eq(openFinanceConnections.userId, userId))).limit(1);
  if (!connection) return { error: translateServer(locale, "Conexão não encontrada.") };
  if (data.mode === "integracao") {
    if (!data.externalAccountId) return { error: translateServer(locale, "Escolha uma conta Pluggy válida.") };
    if (data.externalAccountId.startsWith("investments:")) {
      if (data.externalAccountId !== investmentRemoteId(connection.id) || account.type !== "INVESTMENT") return { error: translateServer(locale, "Investimentos só podem ser vinculados a uma conta do tipo Investimento desta conexão.") };
    } else if (account.type === "INVESTMENT") return { error: translateServer(locale, "Conta de investimento deve usar a opção Investimentos da conexão.") };
    else try {
      const key = await resolvePluggyApiKey(userId);
      const remote = (await getPluggyAccounts(key, decryptSecret(connection.itemIdEnvelope, userId, "itemId"))).find((item) => item.id === data.externalAccountId);
      if (!remote || !isCompatiblePluggyAccount(account.type, remote.type)) return { error: translateServer(locale, "A conta externa não pertence a essa conexão ou tem tipo incompatível.") };
    } catch (error) { return { error: translateServer(locale, safeError(error)) }; }
    const [duplicate] = await db.select({ id: accounts.id }).from(accounts).where(and(eq(accounts.userId, userId), eq(accounts.externalAccountId, data.externalAccountId))).limit(1);
    if (duplicate && duplicate.id !== account.id) return { error: translateServer(locale, "Essa conta externa já está vinculada.") };
  }
  const externalAccountId = data.mode === "integracao" ? data.externalAccountId : null;
  const externalConnectionId = data.mode === "integracao" ? data.connectionId : null;
  const mappingChanged = account.financeMode !== data.mode || account.externalAccountId !== externalAccountId || account.externalConnectionId !== externalConnectionId;
  if (mappingChanged) await db.transaction(async tx => {
    await tx.update(accounts).set({ financeMode: data.mode, externalAccountId, externalConnectionId }).where(and(eq(accounts.id, account.id), eq(accounts.userId, userId)));
    // A new account mapping needs a fresh local sync; keep the historical success timestamp.
    if (data.mode === "integracao") await tx.update(openFinanceConnections).set({ status: "NOT_SYNCED", lastErrorCode: null })
      .where(and(eq(openFinanceConnections.id, data.connectionId), eq(openFinanceConnections.userId, userId)));
  });
  revalidatePath("/configuracoes"); revalidatePath("/contas"); revalidatePath("/importar");
  return { ok: true };
}

export async function deletePluggyTransaction(input: unknown) {
  const locale = await import("@/lib/i18n/server").then(({ getLocale }) => getLocale()).catch(() => "pt-BR" as const);
  const userId = await requireUserId();
  const restriction = await getProfileRestriction(userId, "integration");
  if (restriction) return { error: translateServer(locale, restriction) };
  const parsed = deletePluggyTransactionSchema.safeParse(input);
  if (!parsed.success) return { error: translateServer(locale, "Lançamento inválido.") };
  try {
    const [row] = await db.select({ id: transactions.id, userId: transactions.userId, accountId: transactions.accountId, externalId: transactions.externalId, origin: transactions.origin }).from(transactions).where(and(eq(transactions.id, parsed.data.transactionId), eq(transactions.userId, userId))).limit(1);
    const candidate = row ?? null;
    if (!canDeletePluggyTransaction(candidate, userId) || !candidate.externalId) return { error: translateServer(locale, "Lançamento Pluggy não encontrado.") };
    await db.transaction(async (tx) => {
      await tx.insert(openFinanceDeleted).values({ userId, accountId: candidate.accountId, externalId: candidate.externalId }).onConflictDoNothing();
      await tx.delete(transactions).where(and(eq(transactions.id, candidate.id), eq(transactions.userId, userId), eq(transactions.accountId, candidate.accountId), eq(transactions.externalId, candidate.externalId), eq(transactions.origin, "PLUGGY")));
    });
    revalidatePath("/lancamentos"); revalidatePath("/painel"); revalidatePath("/contas");
    return { ok: true };
  } catch (error) {
    return { error: translateServer(locale, safeError(error)) };
  }
}

export async function getOpenFinanceDeletionCounts(input: unknown) {
  const locale = await import("@/lib/i18n/server").then(({ getLocale }) => getLocale()).catch(() => "pt-BR" as const);
  const userId = await requireUserId();
  const restriction = await getProfileRestriction(userId, "integration");
  if (restriction) return { error: translateServer(locale, restriction) };
  const parsed = openFinanceConnectionIdSchema.safeParse(input);
  if (!parsed.success) return { error: translateServer(locale, "Conexão inválida.") };
  try {
    const [connection] = await db.select({ id: openFinanceConnections.id }).from(openFinanceConnections).where(and(eq(openFinanceConnections.id, parsed.data.connectionId), eq(openFinanceConnections.userId, userId))).limit(1);
    if (!connection) return { error: translateServer(locale, "Conexão não encontrada.") };
    const localAccounts = await db.select({ id: accounts.id }).from(accounts).where(and(eq(accounts.userId, userId), eq(accounts.externalConnectionId, connection.id)));
    const accountIds = localAccounts.map((account) => account.id);
    if (!accountIds.length) return { transactions: 0, invoices: 0, tombstones: 0 };
    const [transactionRows, invoiceRows, tombstoneRows] = await Promise.all([
      db.select({ id: transactions.id, userId: transactions.userId, accountId: transactions.accountId, origin: transactions.origin }).from(transactions).where(and(eq(transactions.userId, userId), eq(transactions.origin, "PLUGGY"), inArray(transactions.accountId, accountIds))),
      db.select({ id: openFinanceInvoices.id, userId: openFinanceInvoices.userId, accountId: openFinanceInvoices.accountId }).from(openFinanceInvoices).where(and(eq(openFinanceInvoices.userId, userId), inArray(openFinanceInvoices.accountId, accountIds))),
      db.select({ userId: openFinanceDeleted.userId, accountId: openFinanceDeleted.accountId, externalId: openFinanceDeleted.externalId }).from(openFinanceDeleted).where(and(eq(openFinanceDeleted.userId, userId), inArray(openFinanceDeleted.accountId, accountIds))),
    ]);
    const plan = planConnectionDataDeletion({ userId, accountIds, transactions: transactionRows, invoices: invoiceRows, tombstones: tombstoneRows });
    return { transactions: plan.transactionIds.length, invoices: plan.invoiceIds.length, tombstones: plan.tombstoneExternalIds.length };
  } catch (error) {
    return { error: translateServer(locale, safeError(error)) };
  }
}

export async function deleteAllOpenFinanceData(input: unknown) {
  const locale = await import("@/lib/i18n/server").then(({ getLocale }) => getLocale()).catch(() => "pt-BR" as const);
  const userId = await requireUserId();
  const restriction = await getProfileRestriction(userId, "integration");
  if (restriction) return { error: translateServer(locale, restriction) };
  const parsed = deleteAllOpenFinanceSchema.safeParse(input);
  if (!parsed.success) return { error: translateServer(locale, "Confirme explicitamente a exclusão dos dados Pluggy.") };
  try {
    const result = await db.transaction(async (tx) => {
      const [connection] = await tx.select({ id: openFinanceConnections.id, status: openFinanceConnections.status }).from(openFinanceConnections).where(and(eq(openFinanceConnections.id, parsed.data.connectionId), eq(openFinanceConnections.userId, userId))).for("update").limit(1);
      if (!connection) return { error: translateServer(locale, "Conexão não encontrada.") };
      if (connection.status === "SYNCING") return { error: translateServer(locale, "Aguarde a sincronizacao terminar antes de excluir os dados.") };
      const localAccounts = await tx.select({ id: accounts.id }).from(accounts).where(and(eq(accounts.userId, userId), eq(accounts.externalConnectionId, connection.id)));
      const accountIds = localAccounts.map((account) => account.id);
      if (!accountIds.length) return { ok: true, transactions: 0, invoices: 0, tombstones: 0 };
      const [transactionRows, invoiceRows, tombstoneRows] = await Promise.all([
        tx.select({ id: transactions.id, userId: transactions.userId, accountId: transactions.accountId, origin: transactions.origin }).from(transactions).where(and(eq(transactions.userId, userId), eq(transactions.origin, "PLUGGY"), inArray(transactions.accountId, accountIds))),
        tx.select({ id: openFinanceInvoices.id, userId: openFinanceInvoices.userId, accountId: openFinanceInvoices.accountId }).from(openFinanceInvoices).where(and(eq(openFinanceInvoices.userId, userId), inArray(openFinanceInvoices.accountId, accountIds))),
        tx.select({ userId: openFinanceDeleted.userId, accountId: openFinanceDeleted.accountId, externalId: openFinanceDeleted.externalId }).from(openFinanceDeleted).where(and(eq(openFinanceDeleted.userId, userId), inArray(openFinanceDeleted.accountId, accountIds))),
      ]);
      const plan = planConnectionDataDeletion({ userId, accountIds, transactions: transactionRows, invoices: invoiceRows, tombstones: tombstoneRows });
      if (plan.transactionIds.length) await tx.delete(transactions).where(and(eq(transactions.userId, userId), eq(transactions.origin, "PLUGGY"), inArray(transactions.id, plan.transactionIds)));
      if (plan.invoiceIds.length) await tx.delete(openFinanceInvoices).where(and(eq(openFinanceInvoices.userId, userId), inArray(openFinanceInvoices.id, plan.invoiceIds)));
      if (plan.tombstoneExternalIds.length) await tx.delete(openFinanceDeleted).where(and(eq(openFinanceDeleted.userId, userId), inArray(openFinanceDeleted.accountId, accountIds), inArray(openFinanceDeleted.externalId, plan.tombstoneExternalIds)));
      return { ok: true, transactions: plan.transactionIds.length, invoices: plan.invoiceIds.length, tombstones: plan.tombstoneExternalIds.length };
    });
    if ("ok" in result) { revalidatePath("/configuracoes/integracao"); revalidatePath("/lancamentos"); revalidatePath("/contas"); revalidatePath("/painel"); }
    return result;
  } catch (error) {
    return { error: translateServer(locale, safeError(error)) };
  }
}

export async function removeOpenFinanceCredentials(input: unknown) {
  const locale = await import("@/lib/i18n/server").then(({ getLocale }) => getLocale()).catch(() => "pt-BR" as const);
  const userId = await requireUserId();
  const restriction = await getProfileRestriction(userId, "integration");
  if (restriction) return { error: translateServer(locale, restriction) };
  const parsed = removeOpenFinanceCredentialsSchema.safeParse(input);
  if (!parsed.success) return { error: translateServer(locale, "Confirme explicitamente a remoção das credenciais.") };
  try {
    const result = await db.transaction(async (tx) => {
      const [connection] = await tx.select({ id: openFinanceConnections.id }).from(openFinanceConnections).where(eq(openFinanceConnections.userId, userId)).limit(1);
      if (connection) return { error: translateServer(locale, "Remova todas as conexões antes de remover as credenciais.") };
      const deleted = await tx.delete(openFinanceCredentials).where(eq(openFinanceCredentials.userId, userId)).returning({ userId: openFinanceCredentials.userId });
      return deleted.length ? { ok: true } : { error: translateServer(locale, "Nenhuma credencial salva.") };
    });
    if ("ok" in result) revalidatePath("/configuracoes/integracao");
    return result;
  } catch (error) {
    return { error: translateServer(locale, safeError(error)) };
  }
}

export async function removeOpenFinanceConnection(input: unknown) {
  const locale = await import("@/lib/i18n/server").then(({ getLocale }) => getLocale()).catch(() => "pt-BR" as const);
  const userId = await requireUserId();
  const restriction = await getProfileRestriction(userId, "integration");
  if (restriction) return { error: translateServer(locale, restriction) };
  const parsed = removeOpenFinanceConnectionSchema.safeParse(input);
  if (!parsed.success) return { error: translateServer(locale, "Confirme explicitamente a remoção da conexão.") };
  try {
    const result = await db.transaction(async (tx) => {
      const [connection] = await tx.select({ id: openFinanceConnections.id, status: openFinanceConnections.status }).from(openFinanceConnections).where(and(eq(openFinanceConnections.id, parsed.data.connectionId), eq(openFinanceConnections.userId, userId))).for("update").limit(1);
      if (!connection) return { error: translateServer(locale, "Conexão não encontrada.") };
      if (connection.status === "SYNCING") return { error: translateServer(locale, "Aguarde a sincronizacao terminar antes de remover a conexao.") };
      const localAccounts = await tx.select({ id: accounts.id }).from(accounts).where(and(eq(accounts.userId, userId), eq(accounts.externalConnectionId, connection.id)));
      const accountIds = localAccounts.map((account) => account.id);
      let deletedTransactions = 0;
      let deletedInvoices = 0;
      if (accountIds.length) {
        const invoiceRows = await tx.select({ id: openFinanceInvoices.id, userId: openFinanceInvoices.userId, accountId: openFinanceInvoices.accountId }).from(openFinanceInvoices).where(and(eq(openFinanceInvoices.userId, userId), inArray(openFinanceInvoices.accountId, accountIds)));
        deletedInvoices = invoiceRows.length;
        if (parsed.data.deleteImported) {
          const [transactionRows, tombstoneRows] = await Promise.all([
            tx.select({ id: transactions.id, userId: transactions.userId, accountId: transactions.accountId, origin: transactions.origin }).from(transactions).where(and(eq(transactions.userId, userId), eq(transactions.origin, "PLUGGY"), inArray(transactions.accountId, accountIds))),
            tx.select({ userId: openFinanceDeleted.userId, accountId: openFinanceDeleted.accountId, externalId: openFinanceDeleted.externalId }).from(openFinanceDeleted).where(and(eq(openFinanceDeleted.userId, userId), inArray(openFinanceDeleted.accountId, accountIds))),
          ]);
          const plan = planConnectionDataDeletion({ userId, accountIds, transactions: transactionRows, invoices: invoiceRows, tombstones: tombstoneRows });
          deletedTransactions = plan.transactionIds.length;
          if (plan.transactionIds.length) await tx.delete(transactions).where(and(eq(transactions.userId, userId), eq(transactions.origin, "PLUGGY"), inArray(transactions.id, plan.transactionIds)));
          if (plan.tombstoneExternalIds.length) await tx.delete(openFinanceDeleted).where(and(eq(openFinanceDeleted.userId, userId), inArray(openFinanceDeleted.accountId, accountIds), inArray(openFinanceDeleted.externalId, plan.tombstoneExternalIds)));
        }
        if (deletedInvoices) await tx.delete(openFinanceInvoices).where(and(eq(openFinanceInvoices.userId, userId), inArray(openFinanceInvoices.accountId, accountIds)));
        await tx.update(accounts).set({ financeMode: "manual", externalAccountId: null, externalConnectionId: null, bankBalanceCents: null, bankBalanceAt: null, creditLimitCents: null, availableCreditCents: null, creditSnapshotAt: null }).where(and(eq(accounts.userId, userId), eq(accounts.externalConnectionId, connection.id)));
      }
      await tx.delete(openFinanceConnections).where(and(eq(openFinanceConnections.id, connection.id), eq(openFinanceConnections.userId, userId)));
      return { ok: true, deletedTransactions, deletedInvoices, importedPreserved: !parsed.data.deleteImported };
    });
    if ("ok" in result) { revalidatePath("/configuracoes/integracao"); revalidatePath("/lancamentos"); revalidatePath("/contas"); revalidatePath("/painel"); revalidatePath("/importar"); }
    return result;
  } catch (error) {
    return { error: translateServer(locale, safeError(error)) };
  }
}

// Chamado pelo painel a cada visita: só sincroniza se a última tentativa tem 5+ min.
export async function autoSyncOpenFinance(): Promise<{ synced: boolean; error?: string }> {
  const locale = await import("@/lib/i18n/server").then(({ getLocale }) => getLocale()).catch(() => "pt-BR" as const);
  const userId = await requireUserId();
  const restriction = await getProfileRestriction(userId, "integration");
  if (restriction) return { synced: false, error: translateServer(locale, restriction) };
  let synced = false;
  let failed = false;
  try {
    const rows = await db.select({ id: openFinanceConnections.id }).from(openFinanceConnections).where(eq(openFinanceConnections.userId, userId));
    for (const row of rows) {
      try {
        const result = await syncOpenFinance(row.id, "auto");
        if (!result || ("skipped" in result && result.skipped)) continue;
        if ("error" in result && result.error) failed = true;
        else synced = true;
      } catch {
        failed = true;
        console.error("Open Finance auto sync failed", { code: "AUTO_SYNC_FAILED" });
        try {
          await db.update(openFinanceConnections).set({ status: "ERROR", lastErrorCode: "AUTO_SYNC_FAILED" })
            .where(and(eq(openFinanceConnections.id, row.id), eq(openFinanceConnections.userId, userId)));
        } catch {
          console.error("Open Finance auto sync error could not be saved", { code: "AUTO_SYNC_ERROR_WRITE_FAILED" });
        }
      }
    }
  } catch {
    failed = true;
    console.error("Open Finance auto sync unavailable", { code: "AUTO_SYNC_UNAVAILABLE" });
  }
  return { synced, ...(failed ? { error: translateServer(locale, "Não foi possível concluir a sincronização automática. Confira as integrações e tente novamente.") } : {}) };
}

export async function syncOpenFinance(input: unknown, mode: "manual" | "auto" = "manual") {
  const locale = await import("@/lib/i18n/server").then(({ getLocale }) => getLocale()).catch(() => "pt-BR" as const);
  const userId = await requireUserId();
  const result = await syncOpenFinanceForUser(userId, input, mode, { revalidate: revalidatePath });
  return {
    ...result,
    ...("error" in result && result.error ? { error: translateServer(locale, result.error) } : {}),
    ...("accounts" in result && result.accounts ? { accounts: result.accounts.map(account => ({
      ...account, ...(account.error ? { error: translateServer(locale, account.error) } : {}),
    })) } : {}),
  };
}

export async function refreshOpenFinanceAccountBalance(input: unknown) {
  const locale = await import("@/lib/i18n/server").then(({ getLocale }) => getLocale()).catch(() => "pt-BR" as const);
  const userId = await requireUserId();
  const restriction = await getProfileRestriction(userId, "integration");
  if (restriction) return { error: translateServer(locale, restriction) };

  const parsed = refreshOpenFinanceAccountBalanceSchema.safeParse(input);
  if (!parsed.success) return { error: translateServer(locale, "Conta inválida.") };
  const { accountId } = parsed.data;

  const [account] = await db
    .select({
      id: accounts.id,
      type: accounts.type,
      financeMode: accounts.financeMode,
      externalAccountId: accounts.externalAccountId,
      externalConnectionId: accounts.externalConnectionId,
    })
    .from(accounts)
    .where(and(eq(accounts.id, accountId), eq(accounts.userId, userId)))
    .limit(1);

  if (!account) return { error: translateServer(locale, "Conta não encontrada.") };
  if (
    account.financeMode !== "integracao"
    || !account.externalAccountId
    || account.externalAccountId.startsWith("investments:")
    || account.type === "CREDIT_CARD"
  ) {
    return { error: translateServer(locale, "Saldo em tempo real disponível apenas para contas bancárias integradas.") };
  }

  if (!checkRateLimit(`of-rt-balance:${userId}:${accountId}`, 1, Date.now(), 60_000).allowed) {
    return { error: translateServer(locale, "Aguarde 1 minuto antes de atualizar este saldo novamente.") };
  }

  try {
    const apiKey = await resolvePluggyApiKey(userId);
    const live = await getPluggyAccountBalance(apiKey, account.externalAccountId);
    if (live.currencyCode !== "BRL") {
      return { error: translateServer(locale, "Moeda da conta diferente de BRL; saldo não atualizado.") };
    }
    const bankBalanceCents = amountToCents(live.balance);
    if (bankBalanceCents === null) {
      return { error: translateServer(locale, "Saldo retornado pela Pluggy é inválido.") };
    }
    const updatedAt = new Date(live.updateDateTime);
    if (Number.isNaN(updatedAt.getTime())) {
      return { error: translateServer(locale, "Data de atualização do saldo inválida.") };
    }

    await db
      .update(accounts)
      .set({ bankBalanceCents, bankBalanceAt: updatedAt })
      .where(and(eq(accounts.id, account.id), eq(accounts.userId, userId)));

    revalidatePath("/contas");
    revalidatePath("/painel");
    revalidatePath("/configuracoes/integracao");
    return { ok: true, bankBalanceCents, bankBalanceAt: updatedAt.toISOString() };
  } catch (error) {
    if (error instanceof PluggyHttpError && error.code === "BALANCE_CONSENT_ERROR") {
      if (account.externalConnectionId) {
        try {
          await db
            .update(openFinanceConnections)
            .set({ status: "LOGIN_ERROR", lastErrorCode: "BALANCE_CONSENT_ERROR" })
            .where(and(eq(openFinanceConnections.id, account.externalConnectionId), eq(openFinanceConnections.userId, userId)));
        } catch {
          // Não mascara o erro principal ao usuário.
        }
      }
      return { error: translateServer(locale, pluggyErrorForUser(error)) };
    }
    return { error: translateServer(locale, safeError(error)) };
  }
}

export async function listPluggyLoansForImport() {
  const locale = await import("@/lib/i18n/server").then(({ getLocale }) => getLocale()).catch(() => "pt-BR" as const);
  const userId = await requireUserId();
  const restriction = await getProfileRestriction(userId, "integration");
  if (restriction) return { error: translateServer(locale, restriction) };

  const connections = await db
    .select({
      id: openFinanceConnections.id,
      itemIdEnvelope: openFinanceConnections.itemIdEnvelope,
      label: openFinanceConnections.label,
    })
    .from(openFinanceConnections)
    .where(eq(openFinanceConnections.userId, userId));

  if (connections.length === 0) {
    return { loans: [], partialErrors: 0 };
  }

  let apiKey: string;
  try {
    apiKey = await resolvePluggyApiKey(userId);
  } catch (error) {
    return { error: translateServer(locale, safeError(error)) };
  }

  const settled = await Promise.allSettled(
    connections.map(async (connection) => {
      const itemId = decryptSecret(connection.itemIdEnvelope, userId, "itemId");
      const rawLoans = await getPluggyLoans(apiKey, itemId);
      return mapPluggyLoansToDebtCandidates(rawLoans, connection.label);
    }),
  );

  const candidates = settled.flatMap((result) => (result.status === "fulfilled" ? result.value : []));
  const failedCount = settled.filter((result) => result.status === "rejected").length;
  if (failedCount === connections.length) {
    const firstFailure = settled.find((result): result is PromiseRejectedResult => result.status === "rejected");
    return { error: translateServer(locale, safeError(firstFailure?.reason)) };
  }

  const existingDebts = await db
    .select({ name: debts.name, balanceCents: debts.balanceCents })
    .from(debts)
    .where(and(eq(debts.userId, userId), eq(debts.archived, false)));

  const existingNames = new Set(existingDebts.map((d) => normalizeDebtName(d.name)));
  const existingBalances = new Set(existingDebts.map((d) => d.balanceCents));

  const loans = candidates.map((candidate) => ({
    ...candidate,
    alreadyExists:
      existingNames.has(normalizeDebtName(candidate.name))
      || existingBalances.has(candidate.balanceCents),
  }));

  return { loans, partialErrors: failedCount };
}

export async function importPluggyLoans(input: unknown) {
  const locale = await import("@/lib/i18n/server").then(({ getLocale }) => getLocale()).catch(() => "pt-BR" as const);
  const userId = await requireUserId();
  const restriction = await getProfileRestriction(userId, "integration");
  if (restriction) return { error: translateServer(locale, restriction) };

  const parsed = importPluggyLoansSchema.safeParse(input);
  if (!parsed.success) return { error: translateServer(locale, "Confira os empréstimos selecionados.") };

  try {
    await db.insert(debts).values(
      parsed.data.map((loan) => ({
        userId,
        name: loan.name,
        creditor: loan.creditor || null,
        kind: loan.kind,
        balanceCents: loan.balanceCents,
        monthlyRateBps: loan.monthlyRateBps,
        minimumPaymentCents: loan.minimumPaymentCents,
        dueDay: loan.dueDay,
      })),
    );
    revalidatePath("/dividas");
    revalidatePath("/painel");
    return { ok: true, imported: parsed.data.length };
  } catch (error) {
    return { error: translateServer(locale, safeError(error)) };
  }
}
