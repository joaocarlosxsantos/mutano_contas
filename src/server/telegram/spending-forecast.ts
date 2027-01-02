import { and, eq, gte, inArray, isNull, lt, or, sql } from "drizzle-orm";
import { db } from "@/db";
import { accounts, bills, budgets, categories, openFinanceInvoices, recurringRules, transactions, users } from "@/db/schema";
import { todayRef } from "@/lib/dates";
import {
  computeCardInvoicePaidCents,
  effectiveRemainingInvoiceCents,
  invoiceCycleBoundsFromDueDate,
  isCardInvoicePaymentTransaction,
} from "@/lib/import-filters";
import { resolveCardCycles, resolveTransactionInvoiceRef, type InvoiceCycle } from "@/lib/invoices";
import {
  spendingForecast,
  type Commitment,
  type CreditCardCycle,
  type ForecastBill,
  type SpendingEntry,
} from "@/lib/spending-forecast";

/** All sources use the authenticated owner and the caller's connection. No writes. */
export async function loadSpendingForecast(userId: string, connection: Pick<typeof db, "select"> = db, now = new Date()) {
  const today = todayRef(now);
  const date = new Date(`${today}T00:00:00Z`);
  const year = date.getUTCFullYear();
  const month = date.getUTCMonth() + 1;
  const monthRef = today.slice(0, 7);
  const period = year * 12 + month;
  const monthStart = new Date(Date.UTC(year, month - 1, 1));
  const historyStart = new Date(Math.min(date.getTime() - 56 * 86_400_000, Date.UTC(year, month - 2, 1)));
  const end = new Date(Date.UTC(year, month, 1));
  const formatYm = (offset: number) => {
    const d = new Date(Date.UTC(year, month - 1 + offset, 1));
    return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`;
  };
  const candidateInvoiceRefs = [monthRef, formatYm(1), formatYm(2)];

  const [rows, rules, monthBills, [user], limits, accountRows, invoiceRows] = await Promise.all([
    connection.select({
      date: transactions.date,
      amountCents: transactions.amountCents,
      kind: transactions.kind,
      nature: transactions.nature,
      description: transactions.description,
      category: categories.name,
      accountType: accounts.type,
      accountId: transactions.accountId,
      invoiceRef: transactions.invoiceRef,
      closingDay: accounts.closingDay,
      dueDay: accounts.dueDay,
      isTransfer: transactions.isTransfer,
      isCardPayment: transactions.isCardPayment,
      externalStatus: transactions.externalStatus,
      recurringRuleId: transactions.recurringRuleId,
      installmentGroupId: transactions.installmentGroupId,
    }).from(transactions)
      .innerJoin(accounts, and(eq(accounts.id, transactions.accountId), eq(accounts.userId, userId)))
      .leftJoin(categories, and(eq(categories.id, transactions.categoryId), eq(categories.userId, userId)))
      .where(and(eq(transactions.userId, userId), gte(transactions.date, historyStart), lt(transactions.date, end))),

    connection.select({ rule: recurringRules, accountType: accounts.type }).from(recurringRules)
      .innerJoin(accounts, and(eq(accounts.id, recurringRules.accountId), eq(accounts.userId, userId)))
      .where(and(eq(recurringRules.userId, userId), eq(recurringRules.active, true))),

    connection.select().from(bills).where(and(eq(bills.userId, userId), eq(bills.year, year), eq(bills.month, month))),

    connection.select({ monthlyIncomeCents: users.monthlyIncomeCents }).from(users).where(eq(users.id, userId)).limit(1),

    connection.select({ category: categories.name, limitCents: budgets.limitCents }).from(budgets)
      .innerJoin(categories, and(eq(categories.id, budgets.categoryId), eq(categories.userId, userId)))
      .where(and(eq(budgets.userId, userId), eq(budgets.periodYear, year), eq(budgets.periodMonth, month))),

    connection.select({
      id: accounts.id,
      name: accounts.name,
      institution: accounts.institution,
      type: accounts.type,
      financeMode: accounts.financeMode,
      openingBalanceCents: accounts.openingBalanceCents,
      bankBalanceCents: accounts.bankBalanceCents,
      closingDay: accounts.closingDay,
      dueDay: accounts.dueDay,
    }).from(accounts)
      .where(and(eq(accounts.userId, userId), eq(accounts.archived, false))),

    connection.select({
      accountId: openFinanceInvoices.accountId,
      invoiceRef: openFinanceInvoices.invoiceRef,
      dueDate: openFinanceInvoices.dueDate,
      totalAmountCents: openFinanceInvoices.totalAmountCents,
    }).from(openFinanceInvoices)
      .where(and(eq(openFinanceInvoices.userId, userId), inArray(openFinanceInvoices.invoiceRef, candidateInvoiceRefs))),
  ]);

  const entries: SpendingEntry[] = rows.map((r) => ({
    ...r,
    date: r.date.toISOString().slice(0, 10),
    category: r.category ?? "Sem categoria",
  }));

  const generated = new Set(
    entries
      .filter((r) => r.date >= monthStart.toISOString().slice(0, 10)
        && (r.externalStatus === null || r.externalStatus === "POSTED" || r.externalStatus === "PENDING"))
      .map((r) => r.recurringRuleId),
  );

  const commitments: Commitment[] = [];
  const incomeDays: number[] = [];
  const dueDate = (day: number) =>
    new Date(Date.UTC(year, month - 1, Math.min(day, new Date(end.getTime() - 86_400_000).getUTCDate()))).toISOString().slice(0, 10);

  for (const { rule, accountType } of rules) {
    if (accountType === "INVESTMENT" || rule.startYear * 12 + rule.startMonth > period
      || (rule.endYear !== null && rule.endMonth !== null && rule.endYear * 12 + rule.endMonth < period)) continue;
    if (rule.kind === "INCOME") {
      incomeDays.push(rule.dayOfMonth);
    }
    if (generated.has(rule.id)) continue;
    // Overdue ungenerated rules still reserve money this month.
    commitments.push({ date: dueDate(rule.dayOfMonth), amountCents: rule.amountCents, kind: rule.kind, name: rule.description });
  }

  const forecastBills: ForecastBill[] = monthBills.map((bill) => ({
    name: bill.name,
    amountCents: bill.totalCents,
    dueDay: bill.dueDay,
    paid: bill.paid,
  }));

  const liquidAccounts = accountRows.filter((a) => a.type === "CHECKING" || a.type === "SAVINGS" || a.type === "CASH");
  let availableBalanceCents: number | undefined;

  if (liquidAccounts.length > 0) {
    const manualAccounts = liquidAccounts.filter((a) => a.financeMode !== "integracao");
    const manualMovements = new Map<string, { income: number; expense: number }>();

    if (manualAccounts.length > 0) {
      const movementRows = await connection
        .select({
          accountId: transactions.accountId,
          kind: transactions.kind,
          total: sql<number>`coalesce(sum(${transactions.amountCents}), 0)::int`,
        })
        .from(transactions)
        .innerJoin(accounts, and(eq(accounts.id, transactions.accountId), eq(accounts.userId, userId)))
        .where(
          and(
            eq(transactions.userId, userId),
            or(isNull(transactions.externalStatus), eq(transactions.externalStatus, "POSTED")),
            sql`(${accounts.openingBalanceDate} is null or ${transactions.date} >= ${accounts.openingBalanceDate})`,
          ),
        )
        .groupBy(transactions.accountId, transactions.kind);

      for (const m of movementRows) {
        const entry = manualMovements.get(m.accountId) ?? { income: 0, expense: 0 };
        if (m.kind === "INCOME") entry.income += Number(m.total);
        else entry.expense += Number(m.total);
        manualMovements.set(m.accountId, entry);
      }
    }

    availableBalanceCents = liquidAccounts.reduce((acc, account) => {
      if (account.financeMode === "integracao") {
        return acc + (account.bankBalanceCents ?? 0);
      }
      const moved = manualMovements.get(account.id) ?? { income: 0, expense: 0 };
      return acc + account.openingBalanceCents + moved.income - moved.expense;
    }, 0);
  }

  const cardAccounts = accountRows.filter((a) => a.type === "CREDIT_CARD");
  const allCards = cardAccounts.map((card) => ({
    cardId: card.id,
    cardName: card.name,
    institution: card.institution,
  }));
  const paymentCandidates = entries.map((r) => ({
    accountId: r.accountId ?? "",
    accountType: r.accountType,
    kind: r.kind,
    amountCents: r.amountCents,
    date: r.date,
    description: r.description,
    isCardPayment: r.isCardPayment,
    isTransfer: r.isTransfer,
    invoiceRef: r.invoiceRef,
    externalStatus: r.externalStatus,
  }));

  const civilToday = new Date(`${today}T12:00:00Z`);
  const monthStartStr = monthStart.toISOString().slice(0, 10);
  const preMonthPaymentCandidates = paymentCandidates.filter((c) => c.date < monthStartStr);

  const creditCardCycles: CreditCardCycle[] = cardAccounts.map((card) => {
    let closedPendingCycle: InvoiceCycle | null = null;
    let openCycle: InvoiceCycle | null = null;
    if (card.closingDay && card.dueDay) {
      try {
        const resolved = resolveCardCycles(civilToday, card.closingDay, card.dueDay);
        closedPendingCycle = resolved.closedPending;
        openCycle = resolved.open;
      } catch {
        closedPendingCycle = null;
        openCycle = null;
      }
    }

    const computeCycleStats = (
      targetRef: string,
      targetDueDate: string | null,
      targetBounds: { periodStart: string; closesOn: string } | null,
    ) => {
      const target = {
        cardId: card.id,
        cardName: card.name,
        institution: card.institution,
        invoiceRef: targetRef,
        dueDate: targetDueDate,
        periodStart: targetBounds?.periodStart ?? null,
        closesOn: targetBounds?.closesOn ?? null,
      };
      const paidCents = computeCardInvoicePaidCents(target, paymentCandidates, {
        cardCount: cardAccounts.length,
        allCards,
      });
      const paidBeforeMonthCents = computeCardInvoicePaidCents(target, preMonthPaymentCandidates, {
        cardCount: cardAccounts.length,
        allCards,
      });

      let gross = 0;
      for (const r of entries) {
        if (r.accountId !== card.id || r.accountType !== "CREDIT_CARD") continue;
        if (r.isTransfer || r.isCardPayment || isCardInvoicePaymentTransaction(r)) continue;
        if (r.externalStatus !== null && r.externalStatus !== "POSTED" && r.externalStatus !== "PENDING") continue;
        const entryRef =
          r.invoiceRef
          ?? (card.closingDay && card.dueDay
            ? resolveTransactionInvoiceRef({
                accountType: "CREDIT_CARD",
                closingDay: card.closingDay,
                dueDay: card.dueDay,
                date: new Date(`${r.date}T12:00:00Z`),
              })
            : null);
        const inCycle = entryRef
          ? entryRef === targetRef
          : targetBounds
            ? r.date >= targetBounds.periodStart && r.date <= targetBounds.closesOn
            : r.date.startsWith(targetRef);
        if (!inCycle) continue;
        gross += r.kind === "EXPENSE" ? r.amountCents : -r.amountCents;
      }

      return {
        paidCents,
        paidBeforeMonthCents,
        grossCycleCents: Math.max(0, gross),
      };
    };

    const cardInvoices = invoiceRows.filter((inv) => inv.accountId === card.id);
    const upcomingInvoices = cardInvoices
      .filter((inv) => inv.dueDate.toISOString().slice(0, 10) >= today)
      .sort((a, b) => a.dueDate.getTime() - b.dueDate.getTime());
    const monthInvoice = upcomingInvoices.find((inv) => inv.invoiceRef === monthRef);
    // Se a fatura do mês corrente ainda vai vencer (>= hoje), prioriza-a no fluxo de caixa;
    // caso já tenha vencido, escolhe a próxima fatura futura (>= hoje, ex.: fechada a vencer
    // ou ciclo aberto) sem nunca cair de volta em fatura já vencida.
    const invoice = monthInvoice ?? upcomingInvoices[0];

    let selectedCycle: InvoiceCycle | null = openCycle;
    let precomputedStats: ReturnType<typeof computeCycleStats> | null = null;
    if (!invoice && closedPendingCycle) {
      const closedDueDate = closedPendingCycle.dueOn.toISOString().slice(0, 10);
      const closedBounds = {
        periodStart: closedPendingCycle.periodStart.toISOString().slice(0, 10),
        closesOn: closedPendingCycle.closesOn.toISOString().slice(0, 10),
      };
      const closedStats = computeCycleStats(closedPendingCycle.ref, closedDueDate, closedBounds);
      if (effectiveRemainingInvoiceCents(closedStats.grossCycleCents, closedStats.paidCents) > 0) {
        selectedCycle = closedPendingCycle;
        precomputedStats = closedStats;
      }
    }

    const invoiceRef = invoice?.invoiceRef ?? selectedCycle?.ref ?? monthRef;
    const invoiceDueDate = invoice
      ? invoice.dueDate.toISOString().slice(0, 10)
      : selectedCycle
        ? selectedCycle.dueOn.toISOString().slice(0, 10)
        : null;
    const bounds = invoiceDueDate
      ? invoiceCycleBoundsFromDueDate(invoiceDueDate, card.closingDay, card.dueDay)
      : selectedCycle
        ? {
            periodStart: selectedCycle.periodStart.toISOString().slice(0, 10),
            closesOn: selectedCycle.closesOn.toISOString().slice(0, 10),
          }
        : null;

    const stats = precomputedStats ?? computeCycleStats(invoiceRef, invoiceDueDate, bounds);

    return {
      accountId: card.id,
      closingDay: card.closingDay,
      dueDay: card.dueDay,
      invoiceTotalCents: invoice?.totalAmountCents ?? null,
      invoiceRef,
      invoiceDueDate,
      paidCents: stats.paidCents,
      paidBeforeMonthCents: stats.paidBeforeMonthCents,
      grossCycleCents: stats.grossCycleCents,
    };
  });

  return spendingForecast({
    today,
    entries,
    commitments,
    expectedIncomeCents: user?.monthlyIncomeCents ?? 0,
    budgets: limits,
    availableBalanceCents,
    incomeDays,
    creditCardCycles,
    bills: forecastBills,
  });
}
