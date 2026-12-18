import crypto from "node:crypto";
import { and, eq, gte, lte, ne, sql } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/db";
import { accounts, categories, categoryRules, transactions } from "@/db/schema";
import { todayRef } from "@/lib/dates";
import { createId } from "@/lib/id";
import { resolveTransactionInvoiceRef } from "@/lib/invoices";
import { MAX_CENTS } from "@/lib/money";
import { categorizeDeterministic, type CategorizationCategory } from "@/server/categorization";
import { normalizeDescription } from "@/server/categorization/normalize";
import { anchorPluggyCivilDate } from "@/server/open-finance/cutoff";
import {
  descriptionsCompatible,
  INGEST_RECONCILE_WINDOW_MS,
} from "@/server/open-finance/reconcile-ingest";

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

function isValidCalendarDate(value: string): boolean {
  if (!DATE_RE.test(value)) return false;
  const [y, m, d] = value.split("-").map(Number);
  const utc = new Date(Date.UTC(y, m - 1, d));
  return utc.getUTCFullYear() === y && utc.getUTCMonth() === m - 1 && utc.getUTCDate() === d;
}

export function sanitizeText(value: string): string {
  return value.replace(/[\u0000-\u001F\u007F]/g, " ").replace(/\s+/g, " ").trim();
}

/**
 * Converte número finito ou string monetária ("45,90", "R$ 45,90", "45.90", "1.234,56")
 * em centavos inteiros sem usar aritmética de ponto flutuante.
 */
export function parseIngestAmountToCents(input: string | number): number | null {
  let raw: string;
  if (typeof input === "number") {
    if (!Number.isFinite(input) || input <= 0) return null;
    raw = input.toFixed(2);
  } else {
    raw = input.trim().replace(/[^\d,.\-]/g, "");
    if (!raw || raw.includes("-")) return null;

    const lastComma = raw.lastIndexOf(",");
    const lastDot = raw.lastIndexOf(".");
    if (lastComma > -1 && lastDot > -1) {
      if (lastComma > lastDot) {
        raw = raw.replace(/\./g, "").replace(",", ".");
      } else {
        raw = raw.replace(/,/g, "");
      }
    } else if (lastComma > -1) {
      raw = raw.length - lastComma - 1 === 3 ? raw.replace(/,/g, "") : raw.replace(",", ".");
    } else if (lastDot > -1) {
      raw = raw.length - lastDot - 1 === 3 ? raw.replace(/\./g, "") : raw;
    }
  }

  const match = /^(\d+)(?:\.(\d+))?$/.exec(raw);
  if (!match) return null;

  const intPart = Number.parseInt(match[1]!, 10);
  if (!Number.isSafeInteger(intPart)) return null;

  const fracRaw = match[2] ?? "";
  const padded = fracRaw.padEnd(2, "0");
  const frac2 = Number.parseInt(padded.slice(0, 2), 10);
  const roundUp = padded.length > 2 && padded[2]! >= "5" ? 1 : 0;

  const cents = intPart * 100 + frac2 + roundUp;
  if (!Number.isSafeInteger(cents) || cents < 1 || cents > MAX_CENTS) return null;
  return cents;
}

export const externalIngestSchema = z
  .object({
    amount: z.union([z.number().finite().positive(), z.string().min(1).max(40)]).optional(),
    amountCents: z.number().int().min(1).max(MAX_CENTS).optional(),
    merchant: z.string().min(1).max(255).optional(),
    description: z.string().min(1).max(255).optional(),
    cardName: z.string().min(1).max(120).optional(),
    accountName: z.string().min(1).max(120).optional(),
    accountId: z.string().min(1).max(32).optional(),
    last4: z
      .string()
      .trim()
      .regex(/^\d{4}$/, { message: "Últimos 4 dígitos inválidos. Use 4 dígitos." })
      .optional(),
    cardLast4: z
      .string()
      .trim()
      .regex(/^\d{4}$/, { message: "Últimos 4 dígitos inválidos. Use 4 dígitos." })
      .optional(),
    date: z
      .string()
      .refine(isValidCalendarDate, { message: "Data inválida. Use YYYY-MM-DD." })
      .optional(),
    kind: z.enum(["EXPENSE", "INCOME"]).default("EXPENSE"),
  })
  .strict()
  .superRefine((data, ctx) => {
    if (data.amount === undefined && data.amountCents === undefined) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["amount"],
        message: "Informe amount ou amountCents.",
      });
    }
    if (data.amount !== undefined && parseIngestAmountToCents(data.amount) === null) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["amount"],
        message: "Valor monetário inválido.",
      });
    }

    const rawText = data.merchant ?? data.description;
    if (!rawText) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["merchant"],
        message: "Informe merchant ou description.",
      });
    } else {
      const cleaned = sanitizeText(rawText);
      if (cleaned.length < 2 || cleaned.length > 255) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["merchant"],
          message: "Descrição deve ter entre 2 e 255 caracteres.",
        });
      }
    }
  });

export type ExternalIngestInput = z.infer<typeof externalIngestSchema>;

export type IngestMatchedBy = "accountId" | "last4" | "exact" | "tokens" | "single_card";

export type IngestResult =
  | {
      ok: true;
      ignored: true;
      reason: "account_not_found" | "unmatched_card" | "ambiguous_card";
    }
  | {
      ok: true;
      ignored: false;
      duplicate: boolean;
      transactionId?: string;
      accountId: string;
      accountName: string;
      matchedBy: IngestMatchedBy;
      amountCents: number;
      categoryId: string | null;
      isTransfer: boolean;
    };

export class IngestValidationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "IngestValidationError";
  }
}

function normalizeCardLabel(value: string): string {
  return value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

const KNOWN_SHORT_BANK_TOKENS = new Set(["c6", "xp", "bb"]);

const CARD_TOKEN_ALIASES: Record<string, readonly string[]> = {
  itaucard: ["itau"],
  uniclass: ["itau"],
  personnalite: ["itau"],
  latam: ["itau"],
  azul: ["itau"],
  credicard: ["itau"],
  magalu: ["itau"],
  passai: ["itau"],
  bradescard: ["bradesco"],
  aeternum: ["bradesco"],
  ultravioleta: ["nubank"],
  ourocard: ["bb", "brasil"],
  carbon: ["c6"],
  ultrablue: ["btg"],
};

const BENEFIT_CARD_TOKENS = new Set([
  "alelo",
  "sodexo",
  "pluxee",
  "ticket",
  "vr",
  "flash",
  "caju",
  "swile",
  "ben",
  "verocard",
  "greencard",
  "vale",
  "alimentacao",
  "refeicao",
  "beneficio",
  "beneficios",
  "ifood",
]);

const KNOWN_BANK_TOKENS = new Set([
  "itau",
  "nubank",
  "bradesco",
  "santander",
  "inter",
  "c6",
  "btg",
  "xp",
  "caixa",
  "bb",
  "picpay",
  "neon",
  "safra",
  "sicoob",
  "sicredi",
  "digio",
  "original",
  "pan",
  "next",
  "rico",
  "porto",
  "will",
  "banrisul",
  "mercadopago",
  "pagbank",
  "pagseguro",
  "stone",
  "nomad",
  "wise",
  "revolut",
]);

const COMPOUND_BANK_PHRASES: ReadonlyArray<readonly [RegExp, string]> = [
  [/(?:^| )mercado pago(?:$| )/, "mercadopago"],
  [/(?:^| )banco do brasil(?:$| )/, "bb"],
  [/(?:^| )porto (?:seguro|bank)(?:$| )/, "porto"],
  [/(?:^| )banco pan(?:$| )/, "pan"],
];

const PAYMENT_NETWORK_TOKENS = new Set([
  "visa",
  "mastercard",
  "elo",
  "amex",
  "hipercard",
  "diners",
]);

function isBenefitCardLabel(normalized: string): boolean {
  if (!normalized) return false;
  if (/(?:^| )green card(?:$| )/.test(normalized)) return true;
  return normalized.split(" ").some((token) => BENEFIT_CARD_TOKENS.has(token));
}

function extractKnownBankTokens(normalized: string): Set<string> {
  const result = new Set<string>();
  if (!normalized) return result;
  for (const token of expandCreditCardTokens(normalized)) {
    if (KNOWN_BANK_TOKENS.has(token)) {
      result.add(token);
    }
  }
  for (const [pattern, bankToken] of COMPOUND_BANK_PHRASES) {
    if (pattern.test(normalized)) {
      result.add(bankToken);
    }
  }
  return result;
}

function hasConflictingBankToken(target: string, singleCardBankTokens: ReadonlySet<string>): boolean {
  for (const bankToken of extractKnownBankTokens(target)) {
    if (!singleCardBankTokens.has(bankToken)) {
      return true;
    }
  }
  return false;
}

function hasPaymentNetworkToken(normalized: string): boolean {
  if (!normalized) return false;
  if (/(?:^| )american express(?:$| )/.test(normalized)) return true;
  return normalized.split(" ").some((token) => PAYMENT_NETWORK_TOKENS.has(token));
}

function extractCardTokens(normalized: string): string[] {
  const result = new Set<string>();
  for (const rawToken of normalized.split(" ")) {
    const token = rawToken.trim();
    if (token.length >= 3 || KNOWN_SHORT_BANK_TOKENS.has(token)) {
      result.add(token);
    }
  }
  return [...result];
}

function expandCreditCardTokens(normalized: string): string[] {
  const result = new Set<string>();
  for (const token of extractCardTokens(normalized)) {
    result.add(token);
    const aliases = CARD_TOKEN_ALIASES[token];
    if (aliases) {
      for (const alias of aliases) {
        if (alias.length >= 3 || KNOWN_SHORT_BANK_TOKENS.has(alias)) {
          result.add(alias);
        }
      }
    }
  }
  return [...result];
}

function extractLast4Candidates(value: string | undefined): string[] {
  if (!value) return [];
  const matches = value.match(/(?<!\d)\d{4}(?!\d)/g);
  return matches ? [...new Set(matches)] : [];
}

function countMatchedTokens(accountTokens: Set<string>, targetTokens: readonly string[]): number {
  if (accountTokens.size === 0 || targetTokens.length === 0) return 0;
  const seen = new Set<string>();
  let count = 0;
  for (const token of targetTokens) {
    if (!seen.has(token) && accountTokens.has(token)) {
      seen.add(token);
      count += 1;
    }
  }
  return count;
}

export interface IngestAccountCandidate {
  id: string;
  name: string;
  type: string;
  institution: string | null;
  closingDay: number | null;
  dueDay: number | null;
}

function pickBestAccountMatch(
  candidates: readonly IngestAccountCandidate[],
  target: string,
  targetLast4s: readonly string[],
  targetTokens: readonly string[],
  tokenizeAccount: (normalized: string) => string[] = extractCardTokens,
):
  | { account: IngestAccountCandidate; matchedBy: IngestMatchedBy }
  | { ignoredReason: "ambiguous_card" }
  | null {
  let best: { account: IngestAccountCandidate; score: number; matchedBy: IngestMatchedBy } | null = null;
  let tied = false;

  for (const acc of candidates) {
    const accLast4s = extractLast4Candidates(acc.name);
    const last4Matched =
      targetLast4s.length > 0 && targetLast4s.some((digits) => accLast4s.includes(digits));

    const nameNorm = normalizeCardLabel(acc.name);
    const instNorm = acc.institution ? normalizeCardLabel(acc.institution) : "";
    const isCardBonus = acc.type === "CREDIT_CARD" ? 10 : 0;

    const exactMatched =
      Boolean(target) && (nameNorm === target || (Boolean(instNorm) && instNorm === target));
    const accountTokens = new Set([
      ...tokenizeAccount(nameNorm),
      ...tokenizeAccount(instNorm),
    ]);
    const tokenMatches = countMatchedTokens(accountTokens, targetTokens);

    let baseScore = 0;
    let matchedBy: IngestMatchedBy | null = null;

    if (last4Matched) {
      baseScore = 1000 + (exactMatched ? 200 : tokenMatches * 20);
      matchedBy = "last4";
    } else if (exactMatched) {
      baseScore = 200;
      matchedBy = "exact";
    } else if (tokenMatches > 0) {
      baseScore = tokenMatches * 20;
      matchedBy = "tokens";
    }

    if (baseScore === 0 || !matchedBy) continue;

    const totalScore = baseScore + isCardBonus;
    if (!best || totalScore > best.score) {
      best = { account: acc, score: totalScore, matchedBy };
      tied = false;
    } else if (totalScore === best.score) {
      tied = true;
    }
  }

  if (tied) {
    return { ignoredReason: "ambiguous_card" };
  }
  return best ? { account: best.account, matchedBy: best.matchedBy } : null;
}

export function selectIngestAccount(
  userAccounts: readonly IngestAccountCandidate[],
  selector: { accountId?: string; cardName?: string; last4?: string; merchant?: string },
):
  | { account: IngestAccountCandidate; matchedBy: IngestMatchedBy }
  | { ignoredReason: "account_not_found" | "unmatched_card" | "ambiguous_card" } {
  if (selector.accountId) {
    const found = userAccounts.find((acc) => acc.id === selector.accountId);
    return found ? { account: found, matchedBy: "accountId" } : { ignoredReason: "account_not_found" };
  }

  const targetLast4s = selector.last4
    ? extractLast4Candidates(selector.last4)
    : extractLast4Candidates(selector.cardName);
  const target = selector.cardName ? normalizeCardLabel(selector.cardName) : "";

  if (targetLast4s.length > 0 || target) {
    const creditCards = userAccounts.filter((acc) => acc.type === "CREDIT_CARD");
    const creditCardMatch = pickBestAccountMatch(
      creditCards,
      target,
      targetLast4s,
      expandCreditCardTokens(target),
      expandCreditCardTokens,
    );
    if (creditCardMatch) {
      return creditCardMatch;
    }

    const otherAccounts = userAccounts.filter((acc) => acc.type !== "CREDIT_CARD");
    const fallbackMatch = pickBestAccountMatch(
      otherAccounts,
      target,
      targetLast4s,
      extractCardTokens(target),
      extractCardTokens,
    );
    if (fallbackMatch) {
      return fallbackMatch;
    }

    if (creditCards.length === 1 && target) {
      const singleCard = creditCards[0]!;
      const singleCardBankTokens = new Set([
        ...extractKnownBankTokens(normalizeCardLabel(singleCard.name)),
        ...extractKnownBankTokens(singleCard.institution ? normalizeCardLabel(singleCard.institution) : ""),
      ]);

      const blockedByBenefit = isBenefitCardLabel(target);
      const blockedByBank = hasConflictingBankToken(target, singleCardBankTokens);
      const missingNetwork = !hasPaymentNetworkToken(target);
      const blockedByLast4 =
        targetLast4s.length > 0 && extractLast4Candidates(singleCard.name).length > 0;
      const blockedByMerchantEqualsCard =
        Boolean(selector.merchant) && normalizeCardLabel(selector.merchant!) === target;

      if (
        !blockedByBenefit &&
        !blockedByBank &&
        !missingNetwork &&
        !blockedByLast4 &&
        !blockedByMerchantEqualsCard
      ) {
        return { account: singleCard, matchedBy: "single_card" };
      }
    }

    return { ignoredReason: "unmatched_card" };
  }

  const creditCards = userAccounts.filter((acc) => acc.type === "CREDIT_CARD");
  if (creditCards.length === 1) {
    return { account: creditCards[0]!, matchedBy: "single_card" };
  }
  return { ignoredReason: "ambiguous_card" };
}

export async function ingestExternalTransaction(
  userId: string,
  rawPayload: unknown,
): Promise<IngestResult> {
  const parsed = externalIngestSchema.safeParse(rawPayload);
  if (!parsed.success) {
    const firstIssue = parsed.error.issues[0]?.message ?? "Payload inválido.";
    throw new IngestValidationError(firstIssue);
  }

  const data = parsed.data;
  const amountCents =
    data.amountCents ?? parseIngestAmountToCents(data.amount!);
  if (amountCents === null) {
    throw new IngestValidationError("Valor monetário inválido.");
  }

  const description = sanitizeText(data.merchant ?? data.description!);
  const cardLabelRaw = data.cardName ?? data.accountName;
  const cardName = cardLabelRaw ? sanitizeText(cardLabelRaw) : undefined;
  const last4 = data.last4 ?? data.cardLast4;
  const dateStr = data.date ?? todayRef();

  const userAccounts = await db
    .select({
      id: accounts.id,
      name: accounts.name,
      type: accounts.type,
      institution: accounts.institution,
      closingDay: accounts.closingDay,
      dueDay: accounts.dueDay,
    })
    .from(accounts)
    .where(and(eq(accounts.userId, userId), eq(accounts.archived, false), ne(accounts.type, "INVESTMENT")));

  const selection = selectIngestAccount(userAccounts, {
    accountId: data.accountId?.trim(),
    cardName,
    last4,
    merchant: description,
  });

  if ("ignoredReason" in selection) {
    return { ok: true, ignored: true, reason: selection.ignoredReason };
  }

  const { account, matchedBy } = selection;
  const date = anchorPluggyCivilDate(dateStr);
  const windowStart = new Date(date.getTime() - INGEST_RECONCILE_WINDOW_MS);
  const windowEnd = new Date(date.getTime() + INGEST_RECONCILE_WINDOW_MS);

  const recentPluggyRows = await db
    .select({
      id: transactions.id,
      description: transactions.description,
      date: transactions.date,
      categoryId: transactions.categoryId,
      isTransfer: transactions.isTransfer,
    })
    .from(transactions)
    .where(
      and(
        eq(transactions.userId, userId),
        eq(transactions.accountId, account.id),
        eq(transactions.origin, "PLUGGY"),
        eq(transactions.kind, data.kind),
        eq(transactions.amountCents, amountCents),
        gte(transactions.date, windowStart),
        lte(transactions.date, windowEnd),
      ),
    );

  const existingPluggy = recentPluggyRows
    .filter((row) => descriptionsCompatible(row.description, description))
    .sort(
      (a, b) =>
        Math.abs(a.date.getTime() - date.getTime()) -
        Math.abs(b.date.getTime() - date.getTime()),
    )[0];

  if (existingPluggy) {
    return {
      ok: true,
      ignored: false,
      duplicate: true,
      transactionId: existingPluggy.id,
      accountId: account.id,
      accountName: account.name,
      matchedBy,
      amountCents,
      categoryId: existingPluggy.categoryId ?? null,
      isTransfer: existingPluggy.isTransfer ?? false,
    };
  }

  const normalized = normalizeDescription(description);
  const idempotencyKey = crypto
    .createHash("sha256")
    .update(`${userId}|${account.id}|${dateStr}|${amountCents}|${normalized.key}`, "utf8")
    .digest("hex")
    .slice(0, 24);
  const externalId = `ingest:${idempotencyKey}`;

  const [categoryRows, ruleRows] = await Promise.all([
    db
      .select({
        id: categories.id,
        name: categories.name,
        kind: categories.kind,
        nature: categories.nature,
        keywords: categories.keywords,
      })
      .from(categories)
      .where(and(eq(categories.userId, userId), eq(categories.archived, false))),
    db
      .select({
        normalizedPattern: categoryRules.normalizedPattern,
        categoryId: categoryRules.categoryId,
        source: categoryRules.source,
      })
      .from(categoryRules)
      .where(eq(categoryRules.userId, userId)),
  ]);

  const categoryOptions: CategorizationCategory[] = categoryRows;
  const userRules = new Map(
    ruleRows.filter((r) => r.source === "USER").map((r) => [r.normalizedPattern, r.categoryId]),
  );
  const ownAccountNames = userAccounts.map((acc) => acc.name);

  const categorization = categorizeDeterministic(
    { description, kind: data.kind },
    categoryOptions,
    userRules,
    ownAccountNames,
  );

  const invoiceRef =
    account.type === "CREDIT_CARD"
      ? resolveTransactionInvoiceRef({
          accountType: account.type,
          closingDay: account.closingDay,
          dueDay: account.dueDay,
          date,
        })
      : null;

  const categoryId = categorization.isTransfer ? null : categorization.categoryId;
  const nature = categorization.nature ?? "VARIABLE";

  const inserted = await db
    .insert(transactions)
    .values({
      id: createId(),
      userId,
      accountId: account.id,
      date,
      description,
      amountCents,
      kind: data.kind,
      nature,
      categoryId,
      isTransfer: categorization.isTransfer,
      origin: "MANUAL",
      externalId,
      externalStatus: null,
      invoiceRef,
    })
    .onConflictDoNothing({
      target: [transactions.userId, transactions.accountId, transactions.externalId],
      where: sql`${transactions.externalId} is not null`,
    })
    .returning({ id: transactions.id });

  const duplicate = inserted.length === 0;

  return {
    ok: true,
    ignored: false,
    duplicate,
    ...(inserted[0]?.id ? { transactionId: inserted[0].id } : {}),
    accountId: account.id,
    accountName: account.name,
    matchedBy,
    amountCents,
    categoryId,
    isTransfer: categorization.isTransfer,
  };
}
