import { and, eq, gte, isNull, lte, or, sql } from "drizzle-orm";
import { db } from "@/db";
import { accounts, openFinanceInvoices, transactions } from "@/db/schema";
import { getCivilToday, resolveCardCycles, type InvoiceCycle } from "@/lib/invoices";
import { computeCardInvoicePaidCents, effectiveRemainingInvoiceCents } from "@/lib/import-filters";
import { isCardPaymentCreditOnCardSql, loadCardInvoicePaymentCandidates } from "@/server/card-payments";
import { cardPurchasesThrough, transactionDateOrder, transactionsInInvoice } from "../transaction-dates";

export interface CardPurchase {
  description: string;
  amountCents: number;
  date: Date;
}

export interface CardSummaryData {
  id: string;
  name: string;
  invoiceCents: number;
  invoiceRef?: string;
  invoiceStatus?: "closed" | "open";
  nextInvoiceCents?: number | null;
  nextInvoiceRef?: string | null;
  nextInvoiceDueDate?: string | null;
  dueDay?: number | null;
  availableLimitCents?: number | null;
  totalLimitCents?: number | null;
  recentPurchases: CardPurchase[];
}

export function sanitizeCardName(name: string): string {
  if (!name) return "Cartão de Crédito";
  // Remove caracteres de controle e quebras de linha
  let cleaned = name.replace(/[\u0000-\u001f\u007f\r\n\t]/g, " ").replace(/\s+/g, " ").trim();
  // Se contiver sequência de dígitos longa (como número de cartão > 4 dígitos com ou sem espaços)
  // Mas preserva se já for "Final 1234"
  cleaned = cleaned.replace(/(?:Final\s+)?(\d[\d\s-]{4,}\d)/i, (match) => {
    const digits = match.replace(/\D/g, "");
    if (digits.length <= 4) return match;
    const last4 = digits.slice(-4);
    return `Final ${last4}`;
  });
  return cleaned.slice(0, 50);
}

export function sanitizePurchaseDescription(desc: string): string {
  if (!desc) return "Compra";
  const cleaned = desc.replace(/[\u0000-\u001f\u007f\r\n\t]/g, " ").replace(/\s+/g, " ").trim();
  return cleaned.slice(0, 45);
}

function formatCurrency(cents: number): string {
  return new Intl.NumberFormat("pt-BR", {
    style: "currency",
    currency: "BRL",
  }).format(cents / 100);
}

function formatDayMonth(d: Date): string {
  const day = String(d.getUTCDate()).padStart(2, "0");
  const month = String(d.getUTCMonth() + 1).padStart(2, "0");
  return `${day}/${month}`;
}

export function formatCardSummary(cards: CardSummaryData[]): string {
  if (cards.length === 0) {
    return "💳 Você ainda não tem um cartão cadastrado. Adicione em Configurações > Contas no Mutano Contas.";
  }

  const displayedCards = cards.slice(0, 5);
  const blocks: string[] = [];

  for (const card of displayedCards) {
    const cardTitle = sanitizeCardName(card.name);
    const invoiceFormatted = formatCurrency(card.invoiceCents);
    const limitFormatted =
      card.availableLimitCents !== undefined && card.availableLimitCents !== null
        ? formatCurrency(card.availableLimitCents)
        : "não informado";

    const lines: string[] = [
      `💳 ${cardTitle}`,
      `🧾 Fatura atual: ${invoiceFormatted}`,
      ...(card.nextInvoiceCents !== undefined && card.nextInvoiceCents !== null && card.nextInvoiceCents > 0
        ? [`🧾 Próxima fatura${card.nextInvoiceRef ? ` (${card.nextInvoiceRef})` : ""}: ${formatCurrency(card.nextInvoiceCents)}`]
        : []),
      `💰 Limite disponível: ${limitFormatted}`,
    ];

    if (card.recentPurchases.length === 0) {
      lines.push("🛍️ Nenhuma compra recente registrada");
    } else {
      lines.push("🛍️ Últimas compras:");
      for (const purchase of card.recentPurchases.slice(0, 5)) {
        const desc = sanitizePurchaseDescription(purchase.description);
        const amount = formatCurrency(purchase.amountCents);
        const dateStr = formatDayMonth(new Date(purchase.date));
        lines.push(`  📅 ${dateStr} · 🛍️ ${desc}: 💰 ${amount}`);
      }
    }

    blocks.push(lines.join("\n"));
  }

  return blocks.join("\n\n").slice(0, 3800);
}

export async function loadCardSummariesData(
  userId: string,
  connection: Pick<typeof db, "select"> = db,
  now: Date = new Date(),
): Promise<CardSummaryData[]> {
  // Busca cartões de crédito não arquivados do usuário (máximo 5)
  const cardAccounts = await connection
    .select({
      id: accounts.id,
      name: accounts.name,
      institution: accounts.institution,
      closingDay: accounts.closingDay,
      dueDay: accounts.dueDay,
      creditLimitCents: accounts.creditLimitCents,
      availableCreditCents: accounts.availableCreditCents,
    })
    .from(accounts)
    .where(
      and(
        eq(accounts.userId, userId),
        eq(accounts.type, "CREDIT_CARD"),
        eq(accounts.archived, false),
      ),
    )
    .limit(5);

  if (cardAccounts.length === 0) {
    return [];
  }

  const civilToday = getCivilToday(now);
  const allCards = cardAccounts.map((card) => ({
    cardId: card.id,
    cardName: card.name,
    institution: card.institution,
  }));
  const paymentWindowStart = new Date(civilToday.getTime() - 45 * 86_400_000);
  const paymentWindowEnd = new Date(civilToday.getTime() + 45 * 86_400_000);
  const paymentCandidates = await loadCardInvoicePaymentCandidates(
    userId,
    paymentWindowStart,
    paymentWindowEnd,
    connection,
  );

  const cardSummaries: CardSummaryData[] = await Promise.all(
    cardAccounts.map(async (card) => {
      let closedPendingCycle: InvoiceCycle | null = null;
      let openCycle: InvoiceCycle | null = null;

      if (card.closingDay && card.dueDay) {
        try {
          const resolved = resolveCardCycles(civilToday, card.closingDay, card.dueDay);
          closedPendingCycle = resolved.closedPending;
          openCycle = resolved.open;
        } catch {
          // Valores fora do intervalo 1-31 caem no fallback
        }
      }

      const resolveCycleInvoice = async (
        cycle: InvoiceCycle | null,
      ): Promise<{ invoiceCents: number; dueDate: string | null }> => {
        const ref = cycle?.ref ?? null;
        const periodStart = cycle?.periodStart ?? null;
        const closesOn = cycle?.closesOn ?? null;
        const cycleDueOn = cycle?.dueOn ?? null;

        // 1. Busca fatura do Open Finance, se houver
        let rawInvoiceCents: number | null = null;
        let ofDueDate: string | null = null;
        if (ref) {
          const [ofInvoice] = await connection
            .select({
              totalAmountCents: openFinanceInvoices.totalAmountCents,
              dueDate: openFinanceInvoices.dueDate,
            })
            .from(openFinanceInvoices)
            .where(
              and(
                eq(openFinanceInvoices.userId, userId),
                eq(openFinanceInvoices.accountId, card.id),
                eq(openFinanceInvoices.invoiceRef, ref),
              ),
            )
            .limit(1);

          if (ofInvoice && ofInvoice.totalAmountCents !== null) {
            rawInvoiceCents = ofInvoice.totalAmountCents;
            ofDueDate = ofInvoice.dueDate instanceof Date
              ? ofInvoice.dueDate.toISOString().slice(0, 10)
              : ofInvoice.dueDate
                ? new Date(ofInvoice.dueDate).toISOString().slice(0, 10)
                : null;
          }
        }

        const loadGrossCycleCents = async (): Promise<number> => {
          const invoiceConditions = [
            eq(transactions.userId, userId),
            eq(transactions.accountId, card.id),
            eq(transactions.isTransfer, false),
            eq(transactions.isCardPayment, false),
            sql`not ${isCardPaymentCreditOnCardSql(transactions)}`,
            or(
              isNull(transactions.externalStatus),
              eq(transactions.externalStatus, "POSTED"),
              eq(transactions.externalStatus, "PENDING"),
            ),
          ];

          if (ref && periodStart && closesOn) {
            const periodStart00Z = new Date(`${periodStart.toISOString().slice(0, 10)}T00:00:00.000Z`);
            const closesOn2359Z = new Date(`${closesOn.toISOString().slice(0, 10)}T23:59:59.999Z`);
            invoiceConditions.push(
              transactionsInInvoice(
                ref,
                and(
                  gte(transactions.date, periodStart00Z),
                  lte(transactions.date, closesOn2359Z),
                ),
              ),
            );
          }

          const [txSum] = await connection
            .select({
              total: sql<number>`coalesce(sum(case when ${transactions.kind} = 'EXPENSE' then ${transactions.amountCents} else -${transactions.amountCents} end), 0)::int`,
            })
            .from(transactions)
            .where(and(...invoiceConditions));

          return Math.max(0, Number(txSum?.total ?? 0));
        };

        const dueDate = ofDueDate ?? (cycleDueOn ? cycleDueOn.toISOString().slice(0, 10) : null);
        const paidCents = ref
          ? computeCardInvoicePaidCents(
              {
                cardId: card.id,
                cardName: card.name,
                institution: card.institution,
                invoiceRef: ref,
                dueDate,
                periodStart: periodStart ? periodStart.toISOString().slice(0, 10) : null,
                closesOn: closesOn ? closesOn.toISOString().slice(0, 10) : null,
              },
              paymentCandidates,
              { cardCount: cardAccounts.length, allCards },
            )
          : 0;

        // 2. Se não houver fatura do Open Finance, calcula a soma líquida das compras do ciclo.
        // Se houver fatura Open Finance E pagamento no ciclo, carrega o bruto do ciclo para
        // a guarda conservadora contra abatimento duplo (caso a Pluggy já devolva total líquido).
        let grossCycleCents: number | null = null;
        if (rawInvoiceCents === null) {
          rawInvoiceCents = await loadGrossCycleCents();
        } else if (paidCents > 0) {
          grossCycleCents = await loadGrossCycleCents();
        }

        return {
          invoiceCents: effectiveRemainingInvoiceCents(rawInvoiceCents, paidCents, grossCycleCents),
          dueDate,
        };
      };

      let invoiceCents = 0;
      let currentCycleRef: string | undefined = openCycle?.ref;
      let invoiceStatus: "closed" | "open" = "open";
      let nextInvoiceCents: number | null = null;
      let nextInvoiceRef: string | null = null;
      let nextInvoiceDueDate: string | null = null;

      if (closedPendingCycle && openCycle) {
        const closedResult = await resolveCycleInvoice(closedPendingCycle);
        const openResult = await resolveCycleInvoice(openCycle);
        if (closedResult.invoiceCents > 0) {
          invoiceCents = closedResult.invoiceCents;
          currentCycleRef = closedPendingCycle.ref;
          invoiceStatus = "closed";
          nextInvoiceCents = openResult.invoiceCents;
          nextInvoiceRef = openCycle.ref;
          nextInvoiceDueDate = openResult.dueDate;
        } else {
          invoiceCents = openResult.invoiceCents;
          currentCycleRef = openCycle.ref;
          invoiceStatus = "open";
        }
      } else {
        const openResult = await resolveCycleInvoice(openCycle);
        invoiceCents = openResult.invoiceCents;
      }

      // 3. Limite disponível:
      // Se availableCreditCents estiver preenchido, usa diretamente;
      // senão, se houver creditLimitCents, calcula (limite total - fatura atual);
      // senão, não informado.
      let availableLimitCents: number | null = null;
      if (card.availableCreditCents !== null && card.availableCreditCents !== undefined) {
        availableLimitCents = card.availableCreditCents;
      } else if (card.creditLimitCents !== null && card.creditLimitCents !== undefined) {
        availableLimitCents = Math.max(0, card.creditLimitCents - (invoiceCents + (nextInvoiceCents ?? 0)));
      }

      // 4. Últimas 5 compras
      const recentPurchases = await connection
        .select({
          description: transactions.description,
          amountCents: transactions.amountCents,
          date: transactions.date,
        })
        .from(transactions)
        .where(
          and(
            eq(transactions.userId, userId),
            eq(transactions.accountId, card.id),
            eq(transactions.kind, "EXPENSE"),
            eq(transactions.isTransfer, false),
            eq(transactions.isCardPayment, false),
            cardPurchasesThrough(civilToday),
            or(
              isNull(transactions.externalStatus),
              eq(transactions.externalStatus, "POSTED"),
              eq(transactions.externalStatus, "PENDING"),
            ),
          ),
        )
        .orderBy(...transactionDateOrder("desc"))
        .limit(5);

      return {
        id: card.id,
        name: card.name,
        invoiceCents,
        invoiceRef: currentCycleRef,
        invoiceStatus,
        nextInvoiceCents,
        nextInvoiceRef,
        nextInvoiceDueDate,
        dueDay: card.dueDay,
        availableLimitCents,
        totalLimitCents: card.creditLimitCents,
        recentPurchases,
      };
    }),
  );

  return cardSummaries;
}

export async function loadCardSummary(
  userId: string,
  connection: Pick<typeof db, "select"> = db,
  now: Date = new Date(),
): Promise<string> {
  const summaries = await loadCardSummariesData(userId, connection, now);
  return formatCardSummary(summaries);
}
