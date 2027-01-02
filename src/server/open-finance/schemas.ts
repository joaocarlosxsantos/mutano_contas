import { z } from "zod";
import { isInvoicePaymentLine } from "@/lib/import-filters";
import { MAX_CENTS } from "@/lib/money";

const ISO_NAIVE_DATETIME_RE = /^(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{2}):(\d{2}):(\d{2})(?:\.\d{1,9})?)?$/;

function isValidNaiveIsoDateOrDatetime(value: string): boolean {
  const match = ISO_NAIVE_DATETIME_RE.exec(value);
  if (!match) return false;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (month < 1 || month > 12 || day < 1 || day > 31) return false;
  const date = new Date(Date.UTC(year, month - 1, day));
  if (
    date.getUTCFullYear() !== year ||
    date.getUTCMonth() !== month - 1 ||
    date.getUTCDate() !== day
  ) {
    return false;
  }
  if (match[4] !== undefined) {
    const hour = Number(match[4]);
    const minute = Number(match[5]);
    const second = Number(match[6]);
    if (hour > 23 || minute > 59 || second > 59) return false;
  }
  return true;
}

const optionalCardDate = z
  .union([
    z.string().date(),
    z.string().datetime({ offset: true }),
    z.string().max(40).refine(isValidNaiveIsoDateOrDatetime),
  ])
  .nullish()
  .catch(null);
const optionalInstallment = z.number().int().min(1).max(2147483647).nullish().catch(null);

export const pluggyTransactionSchema = z.object({
  id: z.string().min(1).max(200), accountId: z.string().min(1).max(200),
  description: z.string().min(1).max(500), date: z.string().datetime({ offset: true }),
  amount: z.number().finite(), currencyCode: z.string().length(3),
  type: z.enum(["DEBIT", "CREDIT"]), status: z.enum(["POSTED", "PENDING"]),
  operationType: z.string().nullable().optional(), billId: z.string().nullable().optional(), billPostDate: z.string().nullable().optional(), billForecastDate: z.string().nullable().optional(),
  creditCardMetadata: z.object({
    payeeMCC: z.number().int().nullable().optional(),
    installmentNumber: optionalInstallment,
    totalInstallments: optionalInstallment,
    purchaseDate: optionalCardDate,
    billPostDate: optionalCardDate,
    billForecastDate: z.string().min(7).max(40).nullish().catch(null),
    billId: z.string().min(1).max(200).nullish().catch(null),
  }).passthrough().nullable().optional(),
});
export const pluggyAccountSchema = z.object({
  id: z.string().min(1).max(200), itemId: z.string().min(1).max(200),
  type: z.enum(["BANK", "CREDIT"]), subtype: z.string().nullable().optional(),
  name: z.string().max(200).optional(), currencyCode: z.string().length(3),
  updatedAt: z.string().datetime({ offset: true }).optional(),
  balance: z.number().finite().nullable().optional(),
  creditData: z.object({
    creditLimit: z.number().finite().nullable().optional(),
    availableCreditLimit: z.number().finite().nullable().optional(),
    balanceCloseDate: optionalCardDate,
    balanceDueDate: optionalCardDate,
  }).nullable().optional(),
});

const localIdSchema = z.string().regex(/^[a-z0-9]{26}$/);
export const linkOpenFinanceAccountSchema = z.object({
  accountId: localIdSchema,
  connectionId: localIdSchema,
  externalAccountId: z.string().trim().min(1).max(200).nullable(),
  mode: z.enum(["manual", "integracao"]),
}).strict().superRefine((value, ctx) => {
  if (value.mode === "integracao" && value.externalAccountId === null) {
    ctx.addIssue({ code: "custom", path: ["externalAccountId"], message: "Escolha uma conta externa." });
  }
  if (value.mode === "manual" && value.externalAccountId !== null) {
    ctx.addIssue({ code: "custom", path: ["externalAccountId"], message: "Conta externa inesperada para modo manual." });
  }
});

const localEntityIdSchema = z.string().regex(/^[a-z0-9]{26}$/);
const pastedValue = (minimum: number, maximum: number, label: string) => z.string().trim().min(minimum, `Informe ${label}.`).max(maximum, `${label} muito longo.`)
  .refine(value => !/[\u0000-\u0020\u007f]/.test(value) && !/^["']|["']$/.test(value)
    && !/^(?:client[_-]?(?:id|secret)|api[_-]?key|connect[_-]?token|item[_-]?id)\s*=/i.test(value), `Cole somente o valor de ${label}, sem aspas, espaços ou prefixos.`);

// Opaque provider values: their format is not a UUID guarantee; authenticate on the server.
export const saveOpenFinanceCredentialsSchema = z.object({ clientId: pastedValue(4, 300, "Client ID"), clientSecret: pastedValue(8, 1000, "Client Secret") }).strict();
export const connectPluggyItemSchema = z.object({ itemId: pastedValue(1, 200, "itemId"), label: z.string().trim().max(100).refine(value => !/[\u0000-\u001f\u007f]/.test(value)).optional() }).strict();
export const deletePluggyTransactionSchema = z.object({ transactionId: localEntityIdSchema, confirmation: z.literal("EXCLUIR LANCAMENTO PLUGGY") }).strict();
export const openFinanceConnectionIdSchema = z.object({ connectionId: localEntityIdSchema }).strict();
export const saveOpenFinanceSetupSchema = z.object({
  clientId: z.union([z.literal(""), pastedValue(4, 300, "Client ID")]),
  clientSecret: z.union([z.literal(""), pastedValue(8, 1000, "Client Secret")]),
  itemId: pastedValue(1, 200, "itemId"),
  label: z.string().trim().max(100).optional(),
  importFromDate: z.string().date(),
}).strict().refine(value => Boolean(value.clientId) === Boolean(value.clientSecret), "Informe o par de credenciais completo ou mantenha ambos vazios.");
export const deleteAllOpenFinanceSchema = z.object({ connectionId: localEntityIdSchema, confirmation: z.literal("EXCLUIR DADOS PLUGGY") }).strict();
export const removeOpenFinanceCredentialsSchema = z.object({ confirmation: z.literal("REMOVER CREDENCIAIS") }).strict();
export const removeOpenFinanceConnectionSchema = z.object({
  connectionId: localEntityIdSchema,
  confirmation: z.literal("REMOVER CONEXAO"),
  deleteImported: z.boolean(),
}).strict();

export const importPluggyLoansSchema = z.array(z.object({
  name: z.string().trim().min(2).max(100).refine(value => !/[\u0000-\u001f\u007f]/.test(value)),
  creditor: z.string().trim().max(100).refine(value => !/[\u0000-\u001f\u007f]/.test(value)).nullable().optional(),
  kind: z.enum(["PERSONAL_LOAN", "FINANCING", "OVERDRAFT", "OTHER"]),
  balanceCents: z.number().int().positive().max(MAX_CENTS),
  monthlyRateBps: z.number().int().min(0).max(1_000_000),
  minimumPaymentCents: z.number().int().min(0).max(MAX_CENTS),
  dueDay: z.number().int().min(1).max(31),
}).strict()).min(1).max(50);

export function amountToCents(amount: number | null | undefined): number | null {
  if (amount == null) return null;
  if (!Number.isFinite(amount)) throw new Error("Valor monetário inválido.");
  const cents = Math.round((amount + Math.sign(amount) * Number.EPSILON) * 100);
  if (!Number.isSafeInteger(cents) || Math.abs(cents) > MAX_CENTS) throw new Error("Valor fora do limite suportado.");
  return cents;
}

export function transactionKind(accountType: "BANK" | "CREDIT", type: "DEBIT" | "CREDIT"): "INCOME" | "EXPENSE" {
  if (accountType === "CREDIT") return type === "DEBIT" ? "EXPENSE" : "INCOME";
  return type === "DEBIT" ? "EXPENSE" : "INCOME";
}

export function isCompatiblePluggyAccount(localType: string, remoteType: "BANK" | "CREDIT"): boolean {
  return (localType === "CREDIT_CARD") === (remoteType === "CREDIT");
}

export function isCardPayment(
  accountType: "BANK" | "CREDIT",
  transaction: { type: "DEBIT" | "CREDIT"; operationType?: string | null; description?: string | null },
): boolean {
  if (accountType !== "CREDIT" || transaction.type !== "CREDIT") return false;
  if (transaction.operationType === "PAGAMENTO_FATURA") return true;
  return Boolean(transaction.description && isInvoicePaymentLine(transaction.description));
}

/**
 * Todos os lançamentos válidos da Pluggy são importados — inclusive créditos de
 * pagamento de fatura no cartão (`isCardPayment === true`), que são gravados com
 * `isCardPayment: true` e `categoryId: null` para manter o vínculo exato por
 * conta no cálculo de fatura paga, ficando fora de receitas e relatórios.
 */
export function shouldImportPluggyTransaction(
  accountType: "BANK" | "CREDIT",
  transaction: { type: "DEBIT" | "CREDIT"; operationType?: string | null; description?: string | null },
): boolean {
  void accountType;
  void transaction;
  return true;
}

export function hasPossibleCardPaymentMatch(
  bankDebit: { date: string; amountCents: number; origin: string; isCardPayment: boolean },
  invoices: Array<{ invoiceRef: string; totalAmountCents: number }>,
): boolean {
  if (bankDebit.origin === "MANUAL" || bankDebit.isCardPayment) return false;
  const month = bankDebit.date.slice(0, 7);
  return invoices.some((invoice) => invoice.invoiceRef === month && invoice.totalAmountCents === bankDebit.amountCents);
}

export function isSettled(status: "POSTED" | "PENDING"): boolean {
  return status === "POSTED";
}

export function periodExpenseCents(transactions: Array<{ month: string; kind: "INCOME" | "EXPENSE"; amountCents: number; isCard: boolean; isCardPayment: boolean }>, month: string, mode: "cash" | "accrual"): number {
  return transactions.filter((tx) => tx.month === month && (mode === "cash" ? !tx.isCard : !tx.isCardPayment)).reduce((sum, tx) => sum + (tx.kind === "EXPENSE" ? tx.amountCents : -tx.amountCents), 0);
}
