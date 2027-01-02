import { and, eq, gte, inArray, isNull, lte, or, sql } from "drizzle-orm";
import { db } from "@/db";
import {
  accounts,
  bills,
  openFinanceInvoices,
  recurringRules,
  transactions,
  users,
} from "@/db/schema";
import {
  buildCashFlowTimeline,
  type CashFlowCardInvoiceInput,
  type CashFlowTimelineResult,
} from "@/lib/cash-flow-timeline";
import { todayRef } from "@/lib/dates";
import {
  computeCardInvoicePaidCents,
  effectiveRemainingInvoiceCents,
  invoiceCycleBoundsFromDueDate,
} from "@/lib/import-filters";
import { getCivilToday, invoiceCyclesInRange } from "@/lib/invoices";
import { isCardPaymentCreditOnCardSql, loadCardInvoicePaymentCandidates } from "@/server/card-payments";
import { getBalances } from "@/server/queries";
import { transactionsInInvoice } from "@/server/transaction-dates";

const LIQUID_ACCOUNT_TYPES = ["CHECKING", "SAVINGS", "CASH"] as const;
const HORIZON_DAYS = 60;

function toUtcYmd(date: Date | string): string {
  const d = date instanceof Date ? date : new Date(date);
  return d.toISOString().slice(0, 10);
}

function listMonthsBetween(startYmd: string, endDate: Date): Array<{ year: number; month: number }> {
  const [startYear, startMonth] = startYmd.split("-").map(Number);
  const endYear = endDate.getUTCFullYear();
  const endMonth = endDate.getUTCMonth() + 1;
  const result: Array<{ year: number; month: number }> = [];
  let y = startYear;
  let m = startMonth;
  while (y * 12 + m <= endYear * 12 + endMonth) {
    result.push({ year: y, month: m });
    m += 1;
    if (m > 12) {
      m = 1;
      y += 1;
    }
  }
  return result;
}

export async function getCashFlowTimeline(
  userId: string,
  now: Date = new Date(),
  connection: Pick<typeof db, "select"> = db,
): Promise<CashFlowTimelineResult | null> {
  const today = todayRef(now);
  const [year, month, day] = today.split("-").map(Number);

  const monthStart = new Date(Date.UTC(year, month - 1, 1, 0, 0, 0));
  const todayStart = new Date(Date.UTC(year, month - 1, day, 0, 0, 0));
  const horizonEnd = new Date(Date.UTC(year, month - 1, day + HORIZON_DAYS, 23, 59, 59, 999));
  const monthsInWindow = listMonthsBetween(today, horizonEnd);

  const [balances, txRows, ruleRows, billRows, invoiceRows, cardAccountRows, userRows] = await Promise.all([
    getBalances(userId, connection),

    connection
      .select({
        date: transactions.date,
        description: transactions.description,
        amountCents: transactions.amountCents,
        kind: transactions.kind,
        isCardPayment: transactions.isCardPayment,
        recurringRuleId: transactions.recurringRuleId,
      })
      .from(transactions)
      .innerJoin(
        accounts,
        and(eq(accounts.id, transactions.accountId), eq(accounts.userId, userId)),
      )
      .where(
        and(
          eq(transactions.userId, userId),
          eq(accounts.archived, false),
          inArray(accounts.type, [...LIQUID_ACCOUNT_TYPES]),
          eq(transactions.isTransfer, false),
          or(
            isNull(transactions.externalStatus),
            eq(transactions.externalStatus, "POSTED"),
            eq(transactions.externalStatus, "PENDING"),
          ),
          gte(transactions.date, monthStart),
          lte(transactions.date, horizonEnd),
        ),
      ),

    connection
      .select({
        id: recurringRules.id,
        description: recurringRules.description,
        amountCents: recurringRules.amountCents,
        kind: recurringRules.kind,
        dayOfMonth: recurringRules.dayOfMonth,
        startYear: recurringRules.startYear,
        startMonth: recurringRules.startMonth,
        endYear: recurringRules.endYear,
        endMonth: recurringRules.endMonth,
      })
      .from(recurringRules)
      .innerJoin(
        accounts,
        and(eq(accounts.id, recurringRules.accountId), eq(accounts.userId, userId)),
      )
      .where(
        and(
          eq(recurringRules.userId, userId),
          eq(recurringRules.active, true),
          eq(accounts.archived, false),
          inArray(accounts.type, [...LIQUID_ACCOUNT_TYPES]),
        ),
      ),

    connection
      .select({
        name: bills.name,
        totalCents: bills.totalCents,
        dueDay: bills.dueDay,
        year: bills.year,
        month: bills.month,
        paid: bills.paid,
      })
      .from(bills)
      .where(
        and(
          eq(bills.userId, userId),
          eq(bills.paid, false),
          or(...monthsInWindow.map((m) => and(eq(bills.year, m.year), eq(bills.month, m.month)))),
        ),
      ),

    connection
      .select({
        accountId: openFinanceInvoices.accountId,
        invoiceRef: openFinanceInvoices.invoiceRef,
        cardName: accounts.name,
        institution: accounts.institution,
        closingDay: accounts.closingDay,
        dueDay: accounts.dueDay,
        dueDate: openFinanceInvoices.dueDate,
        totalAmountCents: openFinanceInvoices.totalAmountCents,
      })
      .from(openFinanceInvoices)
      .innerJoin(
        accounts,
        and(eq(accounts.id, openFinanceInvoices.accountId), eq(accounts.userId, userId)),
      )
      .where(
        and(
          eq(openFinanceInvoices.userId, userId),
          eq(accounts.archived, false),
          gte(openFinanceInvoices.dueDate, todayStart),
          lte(openFinanceInvoices.dueDate, horizonEnd),
        ),
      ),

    connection
      .select({
        id: accounts.id,
        name: accounts.name,
        institution: accounts.institution,
        closingDay: accounts.closingDay,
        dueDay: accounts.dueDay,
      })
      .from(accounts)
      .where(
        and(
          eq(accounts.userId, userId),
          eq(accounts.type, "CREDIT_CARD"),
          eq(accounts.archived, false),
        ),
      ),

    connection
      .select({
        monthlyIncomeCents: users.monthlyIncomeCents,
      })
      .from(users)
      .where(eq(users.id, userId))
      .limit(1),
  ]);

  const civilToday = getCivilToday(now);
  const horizonEndCivil = new Date(civilToday.getTime() + HORIZON_DAYS * 86_400_000);
  const activeInvoices = invoiceRows.filter((row) => (row.totalAmountCents ?? 0) > 0);
  const ofInvoiceKeys = new Set(activeInvoices.map((row) => `${row.accountId}:${row.invoiceRef}`));

  type FallbackInvoiceTarget = {
    accountId: string;
    invoiceRef: string;
    cardName: string;
    institution: string | null;
    dueDate: string;
    bounds: { periodStart: string; closesOn: string };
  };

  const fallbackCycles: FallbackInvoiceTarget[] = [];
  for (const card of cardAccountRows) {
    if (!card.closingDay || !card.dueDay) continue;
    try {
      const cycles = invoiceCyclesInRange(civilToday, horizonEndCivil, card.closingDay, card.dueDay);
      for (const cycle of cycles) {
        if (ofInvoiceKeys.has(`${card.id}:${cycle.ref}`)) continue;
        fallbackCycles.push({
          accountId: card.id,
          invoiceRef: cycle.ref,
          cardName: card.name,
          institution: card.institution,
          dueDate: cycle.dueOn.toISOString().slice(0, 10),
          bounds: {
            periodStart: cycle.periodStart.toISOString().slice(0, 10),
            closesOn: cycle.closesOn.toISOString().slice(0, 10),
          },
        });
      }
    } catch {
      // Valores inválidos de closingDay/dueDay são ignorados com segurança.
    }
  }

  const cardInvoices: CashFlowCardInvoiceInput[] = [];

  if (activeInvoices.length > 0 || fallbackCycles.length > 0) {
    const dueTimestamps = [
      ...activeInvoices.map((row) => (row.dueDate instanceof Date ? row.dueDate : new Date(row.dueDate)).getTime()),
      ...fallbackCycles.map((item) => new Date(`${item.dueDate}T12:00:00Z`).getTime()),
    ].filter((t) => Number.isFinite(t));
    const minDueMs = dueTimestamps.length ? Math.min(...dueTimestamps) : todayStart.getTime();
    const maxDueMs = dueTimestamps.length ? Math.max(...dueTimestamps) : horizonEnd.getTime();
    // Recua 35 dias antes do menor vencimento para incluir pagamentos feitos no fim do mês anterior
    // (ex.: pagamento em 28/12 para fatura de 05/01 ou 10/01 ao consultar o fluxo de caixa em 02/01).
    const paymentWindowStart = new Date(minDueMs - 35 * 86_400_000);
    const paymentWindowEnd = new Date(maxDueMs + 6 * 86_400_000);

    const paymentCandidates = await loadCardInvoicePaymentCandidates(
      userId,
      paymentWindowStart,
      paymentWindowEnd,
      connection,
    );

    const uniqueCardsMap = new Map<string, { cardId: string; cardName: string; institution: string | null }>();
    for (const card of cardAccountRows) {
      uniqueCardsMap.set(card.id, {
        cardId: card.id,
        cardName: card.name,
        institution: card.institution,
      });
    }
    for (const inv of activeInvoices) {
      if (!uniqueCardsMap.has(inv.accountId)) {
        uniqueCardsMap.set(inv.accountId, {
          cardId: inv.accountId,
          cardName: inv.cardName,
          institution: inv.institution,
        });
      }
    }
    const allCards = [...uniqueCardsMap.values()];

    const computedOf = activeInvoices.map((row) => {
      const dueDate = toUtcYmd(row.dueDate);
      const bounds = invoiceCycleBoundsFromDueDate(dueDate, row.closingDay, row.dueDay);
      const paidCents = computeCardInvoicePaidCents(
        {
          cardId: row.accountId,
          cardName: row.cardName,
          institution: row.institution,
          invoiceRef: row.invoiceRef,
          dueDate,
          periodStart: bounds?.periodStart ?? null,
          closesOn: bounds?.closesOn ?? null,
        },
        paymentCandidates,
        { cardCount: allCards.length, allCards },
      );
      return { row, dueDate, bounds, paidCents };
    });

    const computedFallback = fallbackCycles.map((item) => {
      const paidCents = computeCardInvoicePaidCents(
        {
          cardId: item.accountId,
          cardName: item.cardName,
          institution: item.institution,
          invoiceRef: item.invoiceRef,
          dueDate: item.dueDate,
          periodStart: item.bounds.periodStart,
          closesOn: item.bounds.closesOn,
        },
        paymentCandidates,
        { cardCount: allCards.length, allCards },
      );
      return { item, paidCents };
    });

    type GrossQueryTarget = {
      accountId: string;
      invoiceRef: string;
      bounds: { periodStart: string; closesOn: string } | null;
    };

    const grossTargets: GrossQueryTarget[] = [
      ...computedOf
        .filter((item) => item.paidCents > 0)
        .map(({ row, bounds }) => ({
          accountId: row.accountId,
          invoiceRef: row.invoiceRef,
          bounds,
        })),
      ...computedFallback.map(({ item }) => ({
        accountId: item.accountId,
        invoiceRef: item.invoiceRef,
        bounds: item.bounds,
      })),
    ];

    const grossByCardRef = new Map<string, number>();

    if (grossTargets.length > 0) {
      const perInvoiceConditions = grossTargets.map(({ accountId, invoiceRef, bounds }) => {
        const parts = [eq(transactions.accountId, accountId)];
        if (bounds) {
          parts.push(
            transactionsInInvoice(
              invoiceRef,
              and(
                gte(transactions.date, new Date(`${bounds.periodStart}T00:00:00.000Z`)),
                lte(transactions.date, new Date(`${bounds.closesOn}T23:59:59.999Z`)),
              ),
            ),
          );
        } else {
          parts.push(transactionsInInvoice(invoiceRef, undefined));
        }
        return and(...parts)!;
      });

      const grossRows = await connection
        .select({
          accountId: transactions.accountId,
          invoiceRef: transactions.invoiceRef,
          date: transactions.date,
          kind: transactions.kind,
          amountCents: transactions.amountCents,
        })
        .from(transactions)
        .where(
          and(
            eq(transactions.userId, userId),
            inArray(transactions.accountId, [...new Set(grossTargets.map((i) => i.accountId))]),
            eq(transactions.isTransfer, false),
            eq(transactions.isCardPayment, false),
            sql`not ${isCardPaymentCreditOnCardSql(transactions)}`,
            or(
              isNull(transactions.externalStatus),
              eq(transactions.externalStatus, "POSTED"),
              eq(transactions.externalStatus, "PENDING"),
            ),
            or(...perInvoiceConditions),
          ),
        );

      for (const { accountId, invoiceRef, bounds } of grossTargets) {
        let gross = 0;
        for (const tx of grossRows) {
          if (tx.accountId !== accountId) continue;
          const inInvoice = tx.invoiceRef
            ? tx.invoiceRef === invoiceRef
            : Boolean(bounds && toUtcYmd(tx.date) >= bounds.periodStart && toUtcYmd(tx.date) <= bounds.closesOn);
          if (!inInvoice) continue;
          gross += tx.kind === "EXPENSE" ? Number(tx.amountCents) : -Number(tx.amountCents);
        }
        grossByCardRef.set(`${accountId}:${invoiceRef}`, Math.max(0, gross));
      }
    }

    for (const { row, dueDate, bounds, paidCents } of computedOf) {
      const grossCycleCents = grossByCardRef.get(`${row.accountId}:${row.invoiceRef}`) ?? null;
      const remainingCents = effectiveRemainingInvoiceCents(row.totalAmountCents ?? 0, paidCents, grossCycleCents);
      cardInvoices.push({
        cardId: row.accountId,
        cardName: row.cardName,
        institution: row.institution,
        invoiceRef: row.invoiceRef,
        dueDate,
        periodStart: bounds?.periodStart ?? null,
        closesOn: bounds?.closesOn ?? null,
        remainingCents,
        paidAlreadyDeducted: true,
      });
    }

    for (const { item, paidCents } of computedFallback) {
      const grossCycleCents = grossByCardRef.get(`${item.accountId}:${item.invoiceRef}`) ?? 0;
      if (grossCycleCents <= 0) continue;
      const remainingCents = effectiveRemainingInvoiceCents(grossCycleCents, paidCents);
      if (remainingCents <= 0) continue;
      cardInvoices.push({
        cardId: item.accountId,
        cardName: item.cardName,
        institution: item.institution,
        invoiceRef: item.invoiceRef,
        dueDate: item.dueDate,
        periodStart: item.bounds.periodStart,
        closesOn: item.bounds.closesOn,
        remainingCents,
        paidAlreadyDeducted: true,
      });
    }
  }

  const liquidAccounts = balances.accounts.filter(
    (a) => a.type === "CHECKING" || a.type === "SAVINGS" || a.type === "CASH",
  );
  const expectedMonthlyIncomeCents =
    liquidAccounts.length > 0 ? Math.max(0, Number(userRows[0]?.monthlyIncomeCents ?? 0)) : 0;

  const timeline = buildCashFlowTimeline({
    today,
    startingBalanceCents: balances.availableCents,
    horizonDays: HORIZON_DAYS,
    scheduledTransactions: txRows.map((row) => ({
      date: toUtcYmd(row.date),
      description: row.description,
      amountCents: row.amountCents,
      kind: row.kind,
      isCardPayment: row.isCardPayment,
      recurringRuleId: row.recurringRuleId,
    })),
    recurringRules: ruleRows,
    bills: billRows,
    cardInvoices,
    expectedMonthlyIncomeCents,
  });

  if (liquidAccounts.length === 0 && timeline.eventCount === 0) {
    return null;
  }

  return timeline;
}
