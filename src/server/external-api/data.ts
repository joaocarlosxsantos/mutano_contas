import { and, asc, desc, eq, gte, isNull, lt, or, sql } from "drizzle-orm";
import { db } from "@/db";
import { accounts, categories, openFinanceConnections, openFinanceInvoices, transactions } from "@/db/schema";
import { currentMonthRef, getNowInSaoPaulo, monthRefToParam } from "@/lib/dates";
import { formatCents } from "@/lib/money";
import { isCardInvoicePaymentTransaction } from "@/lib/import-filters";
import { isCardInvoicePaymentSql, notCardInvoicePaymentSql } from "@/server/card-payments";
import { openFinanceAgeLine, openFinanceDataDate } from "@/server/open-finance/data-age";
import {
  getAvgMonthlyCostCents,
  getBalances,
  getBillsForMonth,
  getBudgetOverview,
  getEmergencyFundSavedCents,
  getGoals,
  getMonthSummary,
} from "@/server/queries";
import { loadCardSummariesData } from "@/server/telegram/card-summary";
import { loadPeriodMovements } from "@/server/telegram/daily-summary";
import { loadSpendingForecast } from "@/server/telegram/spending-forecast";
import { tryAutoSyncForSummary, type SummarySyncInfo } from "./sync";

function fmt(cents: number): string {
  return formatCents(cents).replace(/\u00A0/g, " ");
}

export async function getExternalDataAge(userId: string, now = new Date()) {
  const data = await openFinanceDataDate(userId);
  if (!data.present) {
    return {
      present: false,
      snapshotAt: null as string | null,
      ageSeconds: null as number | null,
      label: null as string | null,
    };
  }

  const snapshotAt = data.date ? data.date.toISOString() : null;
  const ageSeconds = data.date
    ? Math.max(0, Math.floor((now.getTime() - data.date.getTime()) / 1000))
    : null;

  return {
    present: true,
    snapshotAt,
    ageSeconds,
    label: openFinanceAgeLine(data.date, now, "pt-BR"),
  };
}

export async function getExternalAccountsData(userId: string) {
  const balances = await getBalances(userId);

  const items = balances.accounts.map((account) => ({
    id: account.id,
    name: account.name,
    type: account.type,
    institution: account.institution ?? null,
    isInvestment: account.type === "INVESTMENT",
    financeMode: account.financeMode,
    balanceCents: account.balanceCents,
    balanceFormatted: fmt(account.balanceCents),
    bankBalanceAt: account.bankBalanceAt ? account.bankBalanceAt.toISOString() : null,
  }));

  const investmentItems = items.filter((item) => item.isInvestment);

  return {
    accounts: {
      items,
      availableCents: balances.availableCents,
      availableFormatted: fmt(balances.availableCents),
      investmentsCents: balances.investedCents,
      investmentsFormatted: fmt(balances.investedCents),
      savedInGoalsCents: balances.savedInGoalsCents,
      savedInGoalsFormatted: fmt(balances.savedInGoalsCents),
      allocatedInAccountsCents: balances.allocatedInAccountsCents,
      allocatedInAccountsFormatted: fmt(balances.allocatedInAccountsCents),
      debtBalanceCents: balances.debtBalanceCents,
      debtBalanceFormatted: fmt(balances.debtBalanceCents),
      totalNetWorthCents: balances.netWorthCents,
      totalNetWorthFormatted: fmt(balances.netWorthCents),
      totalIncomplete: balances.totalIncomplete,
    },
    investments: {
      items: investmentItems,
      totalInvestmentsCents: balances.investedCents,
      totalInvestmentsFormatted: fmt(balances.investedCents),
    },
  };
}

export async function getExternalCardsData(userId: string, now = new Date()) {
  const [summaries, cardMetaRows, ofInvoiceRows] = await Promise.all([
    loadCardSummariesData(userId, db, now),
    db
      .select({
        id: accounts.id,
        closingDay: accounts.closingDay,
        dueDay: accounts.dueDay,
      })
      .from(accounts)
      .where(and(eq(accounts.userId, userId), eq(accounts.type, "CREDIT_CARD"), eq(accounts.archived, false))),
    db
      .select({
        accountId: openFinanceInvoices.accountId,
        invoiceRef: openFinanceInvoices.invoiceRef,
        dueDate: openFinanceInvoices.dueDate,
        totalAmountCents: openFinanceInvoices.totalAmountCents,
      })
      .from(openFinanceInvoices)
      .where(eq(openFinanceInvoices.userId, userId))
      .orderBy(asc(openFinanceInvoices.invoiceRef)),
  ]);

  const metaById = new Map(cardMetaRows.map((row) => [row.id, row]));
  const currentRef = monthRefToParam(currentMonthRef(now));

  const items = summaries.map((card) => {
    const meta = metaById.get(card.id);
    const limitCents = card.totalLimitCents ?? null;
    const availableLimitCents = card.availableLimitCents ?? null;
    const refForUpcoming = card.invoiceRef ?? currentRef;
    const upcomingInvoices = ofInvoiceRows
      .filter((inv) => inv.accountId === card.id && inv.invoiceRef > refForUpcoming && inv.totalAmountCents !== null)
      .map((inv) => ({
        invoiceRef: inv.invoiceRef,
        dueDate: inv.dueDate.toISOString().slice(0, 10),
        amountCents: inv.totalAmountCents!,
        amountFormatted: fmt(inv.totalAmountCents!),
      }));

    if (
      card.nextInvoiceRef
      && card.nextInvoiceCents != null
      && card.nextInvoiceCents > 0
      && card.nextInvoiceRef > refForUpcoming
      && !upcomingInvoices.some((inv) => inv.invoiceRef === card.nextInvoiceRef)
    ) {
      upcomingInvoices.push({
        invoiceRef: card.nextInvoiceRef,
        dueDate: card.nextInvoiceDueDate ?? `${card.nextInvoiceRef}-${String(card.dueDay ?? meta?.dueDay ?? 1).padStart(2, "0")}`,
        amountCents: card.nextInvoiceCents,
        amountFormatted: fmt(card.nextInvoiceCents),
      });
      upcomingInvoices.sort((a, b) => a.invoiceRef.localeCompare(b.invoiceRef));
    }

    return {
      id: card.id,
      name: card.name,
      limitCents,
      limitFormatted: limitCents !== null ? fmt(limitCents) : null,
      currentInvoiceCents: card.invoiceCents,
      currentInvoiceFormatted: fmt(card.invoiceCents),
      availableLimitCents,
      availableLimitFormatted: availableLimitCents !== null ? fmt(availableLimitCents) : null,
      closingDay: meta?.closingDay ?? null,
      dueDay: card.dueDay ?? meta?.dueDay ?? null,
      invoiceRef: card.invoiceRef ?? null,
      upcomingInvoices,
      recentPurchases: card.recentPurchases.map((p) => ({
        description: p.description,
        amountCents: p.amountCents,
        amountFormatted: fmt(p.amountCents),
        date: new Date(p.date).toISOString().slice(0, 10),
      })),
    };
  });

  const totalInvoiceCents = items.reduce((sum, c) => sum + c.currentInvoiceCents, 0);
  const totalLimitCents = items.reduce((sum, c) => sum + (c.limitCents ?? 0), 0);
  const totalAvailableLimitCents = items.reduce((sum, c) => sum + (c.availableLimitCents ?? 0), 0);

  return {
    items,
    totalInvoiceCents,
    totalInvoiceFormatted: fmt(totalInvoiceCents),
    totalLimitCents,
    totalLimitFormatted: fmt(totalLimitCents),
    totalAvailableLimitCents,
    totalAvailableLimitFormatted: fmt(totalAvailableLimitCents),
  };
}

async function loadTodayMovements(userId: string, now: Date) {
  const spNow = getNowInSaoPaulo(now);
  const start = new Date(Date.UTC(spNow.getFullYear(), spNow.getMonth(), spNow.getDate(), 3, 0, 0));
  const end = new Date(start.getTime() + 86_400_000);

  const rows = await db
    .select({
      kind: transactions.kind,
      total: sql<number>`coalesce(sum(${transactions.amountCents}), 0)::int`,
    })
    .from(transactions)
    .leftJoin(accounts, and(eq(accounts.id, transactions.accountId), eq(accounts.userId, userId)))
    .where(
      and(
        eq(transactions.userId, userId),
        eq(transactions.isTransfer, false),
        eq(transactions.isCardPayment, false),
        notCardInvoicePaymentSql(transactions, accounts),
        or(isNull(transactions.externalStatus), eq(transactions.externalStatus, "POSTED")),
        gte(transactions.date, start),
        lt(transactions.date, end),
      ),
    )
    .groupBy(transactions.kind);

  const incomeCents = Number(rows.find((r) => r.kind === "INCOME")?.total ?? 0);
  const expenseCents = Number(rows.find((r) => r.kind === "EXPENSE")?.total ?? 0);

  return {
    incomeCents,
    incomeFormatted: fmt(incomeCents),
    expenseCents,
    expenseFormatted: fmt(expenseCents),
    netCents: incomeCents - expenseCents,
    netFormatted: fmt(incomeCents - expenseCents),
    hasMovements: incomeCents > 0 || expenseCents > 0,
  };
}

export async function getExternalMovementsData(userId: string, now = new Date()) {
  const ref = currentMonthRef(now);
  const [month, today, weekly] = await Promise.all([
    getMonthSummary(userId, ref),
    loadTodayMovements(userId, now),
    loadPeriodMovements(userId, now, 7),
  ]);

  const monthNetCents = month.incomeCents - month.expenseCents;
  const weeklyNetCents = weekly.incomeCents - weekly.expenseCents;

  return {
    incomeCents: month.incomeCents,
    incomeFormatted: fmt(month.incomeCents),
    expenseCents: month.expenseCents,
    expenseFormatted: fmt(month.expenseCents),
    netCents: monthNetCents,
    netFormatted: fmt(monthNetCents),
    fixedCents: month.fixedCents,
    variableCents: month.variableCents,
    today,
    weekly: {
      incomeCents: weekly.incomeCents,
      incomeFormatted: fmt(weekly.incomeCents),
      expenseCents: weekly.expenseCents,
      expenseFormatted: fmt(weekly.expenseCents),
      netCents: weeklyNetCents,
      netFormatted: fmt(weeklyNetCents),
      hasMovements: weekly.hasMovements,
    },
  };
}

export async function getExternalEstimatesData(userId: string, now = new Date()) {
  const ref = currentMonthRef(now);
  const spNow = getNowInSaoPaulo(now);
  const todayDay = spNow.getDate();

  const [forecastResult, bills, budgetOverview, goals, emergencyFundSavedCents, avgMonthlyCostCents] =
    await Promise.all([
      loadSpendingForecast(userId, db, now),
      getBillsForMonth(userId, ref),
      getBudgetOverview(userId, ref),
      getGoals(userId),
      getEmergencyFundSavedCents(userId),
      getAvgMonthlyCostCents(userId, 3),
    ]);

  const upcomingBills = bills
    .filter((bill) => !bill.paid)
    .map((bill) => {
      const daysUntilDue = bill.dueDay !== null ? bill.dueDay - todayDay : null;
      const overdue = daysUntilDue !== null && daysUntilDue < 0;
      return {
        id: bill.id,
        name: bill.name,
        type: bill.type,
        totalCents: bill.totalCents,
        totalFormatted: fmt(bill.totalCents),
        dueDay: bill.dueDay,
        daysUntilDue,
        overdue,
      };
    })
    .sort((a, b) => (a.dueDay ?? 99) - (b.dueDay ?? 99));

  const budgetItems = budgetOverview.rows
    .filter((row) => row.limitCents !== null || row.spentCents > 0)
    .map((row) => ({
      categoryId: row.categoryId,
      name: row.name,
      nature: row.nature,
      limitCents: row.limitCents,
      limitFormatted: row.limitCents !== null ? fmt(row.limitCents) : null,
      spentCents: row.spentCents,
      spentFormatted: fmt(row.spentCents),
      remainingCents: row.remainingCents,
      remainingFormatted: fmt(row.remainingCents),
      usedPct: row.usedPct,
      status: row.status,
    }));

  const goalItems = goals.map((goal) => {
    const progressPct = goal.targetCents > 0
      ? Math.min(100, Math.round((goal.savedCents / goal.targetCents) * 1000) / 10)
      : 0;
    return {
      id: goal.id,
      name: goal.name,
      kind: goal.kind,
      targetCents: goal.targetCents,
      targetFormatted: fmt(goal.targetCents),
      savedCents: goal.savedCents,
      savedFormatted: fmt(goal.savedCents),
      progressPct,
      targetDate: goal.targetDate ? goal.targetDate.toISOString().slice(0, 10) : null,
    };
  });

  const totalGoalSavedCents = goalItems.reduce((sum, g) => sum + g.savedCents, 0);

  return {
    projectedClosingBalanceCents: forecastResult.forecast.projectedBalanceCents,
    projectedClosingBalanceFormatted: fmt(forecastResult.forecast.projectedBalanceCents),
    projectedExpenseCents: forecastResult.forecast.projectedExpenseCents,
    projectedExpenseFormatted: fmt(forecastResult.forecast.projectedExpenseCents),
    forecastStatus: forecastResult.forecast.status,
    savingsRatePct: forecastResult.forecast.savingsRatePct,
    daysRemaining: forecastResult.forecast.daysRemaining,
    dailySafeToSpendCents: forecastResult.daily.remainingTodayCents,
    dailySafeToSpendFormatted: fmt(forecastResult.daily.remainingTodayCents),
    dailyAllowanceCents: forecastResult.daily.dailyAllowanceCents,
    dailyAllowanceFormatted: fmt(forecastResult.daily.dailyAllowanceCents),
    availableForRestOfMonthCents: forecastResult.daily.availableForRestOfMonthCents,
    availableForRestOfMonthFormatted: fmt(forecastResult.daily.availableForRestOfMonthCents),
    dailyStatus: forecastResult.daily.status,
    upcomingBills,
    budgets: {
      totalLimitCents: budgetOverview.totalLimitCents,
      totalLimitFormatted: fmt(budgetOverview.totalLimitCents),
      totalSpentCents: budgetOverview.totalSpentCents,
      totalSpentFormatted: fmt(budgetOverview.totalSpentCents),
      overLimitCount: budgetItems.filter((item) => item.status === "estourou").length,
      items: budgetItems,
    },
    goals: {
      totalSavedCents: totalGoalSavedCents,
      totalSavedFormatted: fmt(totalGoalSavedCents),
      emergencyFundSavedCents,
      emergencyFundSavedFormatted: fmt(emergencyFundSavedCents),
      avgMonthlyCostCents,
      avgMonthlyCostFormatted: fmt(avgMonthlyCostCents),
      items: goalItems,
    },
    spendingForecast: {
      dailyAvgCents: forecastResult.forecast.dailyAvgCents,
      dailyAvgFormatted: fmt(forecastResult.forecast.dailyAvgCents),
      spentTodayCents: forecastResult.spentTodayCents,
      spentTodayFormatted: fmt(forecastResult.spentTodayCents),
      committedCents: forecastResult.committedCents,
      committedFormatted: fmt(forecastResult.committedCents),
      historyDays: forecastResult.historyDays,
      insights: forecastResult.insights,
    },
  };
}

export interface ExternalAlert {
  type: "FORECAST_NEGATIVE" | "OVERDUE_BILL" | "BUDGET_EXCEEDED" | "SYNC_ERROR";
  severity: "warning" | "critical";
  message: string;
  amountCents?: number;
  resourceId?: string;
}

export type ExternalTransactionTypeFilter = "INCOME" | "EXPENSE" | "TRANSFER";

export async function getExternalRecentTransactionsData(
  userId: string,
  options: { limit?: number; type?: ExternalTransactionTypeFilter } = {},
) {
  const rawLimit = options.limit ?? 20;
  const limit = Math.max(1, Math.min(50, Math.trunc(rawLimit)));

  const conditions = [
    eq(transactions.userId, userId),
    or(isNull(transactions.externalStatus), eq(transactions.externalStatus, "POSTED")),
  ];

  if (options.type === "TRANSFER") {
    conditions.push(or(eq(transactions.isTransfer, true), eq(transactions.isCardPayment, true), isCardInvoicePaymentSql(transactions, accounts))!);
  } else if (options.type === "INCOME") {
    conditions.push(
      eq(transactions.isTransfer, false),
      eq(transactions.isCardPayment, false),
      eq(transactions.kind, "INCOME"),
      notCardInvoicePaymentSql(transactions, accounts),
    );
  } else if (options.type === "EXPENSE") {
    conditions.push(
      eq(transactions.isTransfer, false),
      eq(transactions.isCardPayment, false),
      eq(transactions.kind, "EXPENSE"),
    );
  }

  const rows = await db
    .select({
      id: transactions.id,
      date: transactions.date,
      description: transactions.description,
      amountCents: transactions.amountCents,
      kind: transactions.kind,
      nature: transactions.nature,
      isTransfer: transactions.isTransfer,
      isCardPayment: transactions.isCardPayment,
      origin: transactions.origin,
      installmentNumber: transactions.installmentNumber,
      installmentTotal: transactions.installmentTotal,
      invoiceRef: transactions.invoiceRef,
      accountId: transactions.accountId,
      accountName: accounts.name,
      accountType: accounts.type,
      categoryId: transactions.categoryId,
      categoryName: categories.name,
    })
    .from(transactions)
    .leftJoin(accounts, and(eq(transactions.accountId, accounts.id), eq(accounts.userId, userId)))
    .leftJoin(categories, and(eq(transactions.categoryId, categories.id), eq(categories.userId, userId)))
    .where(and(...conditions))
    .orderBy(desc(transactions.date), desc(transactions.createdAt))
    .limit(limit);

  const items = rows.map((row) => {
    const effectiveCardPayment =
      row.isCardPayment ||
      isCardInvoicePaymentTransaction({
        accountType: row.accountType,
        kind: row.kind,
        description: row.description,
        isCardPayment: row.isCardPayment,
      });
    const type: ExternalTransactionTypeFilter =
      row.isTransfer || effectiveCardPayment ? "TRANSFER" : row.kind === "INCOME" ? "INCOME" : "EXPENSE";

    return {
      id: row.id,
      date: row.date.toISOString(),
      description: row.description,
      amountCents: row.amountCents,
      amountFormatted: fmt(row.amountCents),
      type,
      kind: row.kind,
      nature: row.nature,
      accountId: row.accountId,
      accountName: row.accountName ?? null,
      categoryId: effectiveCardPayment && row.accountType === "CREDIT_CARD" ? null : row.categoryId ?? null,
      categoryName: effectiveCardPayment && row.accountType === "CREDIT_CARD" ? null : row.categoryName ?? null,
      origin: row.origin,
      isTransfer: row.isTransfer,
      isCardPayment: effectiveCardPayment,
      installmentNumber: row.installmentNumber ?? null,
      installmentTotal: row.installmentTotal ?? null,
      invoiceRef: row.invoiceRef ?? null,
    };
  });

  return {
    items,
    count: items.length,
    limit,
    filterType: options.type ?? null,
  };
}

export async function getExternalSummaryData(
  userId: string,
  options: { sync?: boolean; now?: Date } = {},
) {
  const now = options.now ?? new Date();
  const sync: SummarySyncInfo = options.sync
    ? await tryAutoSyncForSummary(userId)
    : { attempted: false, synced: false };

  const [dataAge, accountsData, cards, movements, estimates, errorConnections] = await Promise.all([
    getExternalDataAge(userId, now),
    getExternalAccountsData(userId),
    getExternalCardsData(userId, now),
    getExternalMovementsData(userId, now),
    getExternalEstimatesData(userId, now),
    db
      .select({ id: openFinanceConnections.id, label: openFinanceConnections.label })
      .from(openFinanceConnections)
      .where(and(eq(openFinanceConnections.userId, userId), eq(openFinanceConnections.status, "ERROR"))),
  ]);

  const alerts: ExternalAlert[] = [];

  if (estimates.projectedClosingBalanceCents < 0) {
    alerts.push({
      type: "FORECAST_NEGATIVE",
      severity: "warning",
      amountCents: estimates.projectedClosingBalanceCents,
      message: `Previsão de fechamento negativa: ${estimates.projectedClosingBalanceFormatted}.`,
    });
  }

  for (const bill of estimates.upcomingBills) {
    if (bill.overdue) {
      alerts.push({
        type: "OVERDUE_BILL",
        severity: "critical",
        resourceId: bill.id,
        amountCents: bill.totalCents,
        message: `Conta vencida: ${bill.name} (${bill.totalFormatted}).`,
      });
    }
  }

  for (const budget of estimates.budgets.items) {
    if (budget.status === "estourou") {
      alerts.push({
        type: "BUDGET_EXCEEDED",
        severity: "warning",
        resourceId: budget.categoryId,
        amountCents: budget.spentCents,
        message: `Orçamento estourado em ${budget.name}: ${budget.spentFormatted} de ${budget.limitFormatted}.`,
      });
    }
  }

  for (const conn of errorConnections) {
    alerts.push({
      type: "SYNC_ERROR",
      severity: "warning",
      resourceId: conn.id,
      message: `Conexão Open Finance com erro${conn.label ? `: ${conn.label}` : ""}.`,
    });
  }

  return {
    generatedAt: now.toISOString(),
    referenceMonth: monthRefToParam(currentMonthRef(now)),
    currency: "BRL" as const,
    sync,
    dataAge,
    accounts: accountsData.accounts,
    investments: accountsData.investments,
    cards,
    movements,
    estimates,
    alerts,
  };
}
