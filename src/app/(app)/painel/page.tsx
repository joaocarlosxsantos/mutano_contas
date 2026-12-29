import { canUseCapability } from "@/lib/usage-profile";
import Link from "next/link";
import { investmentPosition } from "@/lib/investments";
import { requireUserId } from "@/lib/auth";
import {
  getAvgMonthlyCostCents,
  getBalances,
  getBillsForMonth,
  getBudgetOverview,
  getDebtOverview,
  getCardCategoryBreakdown,
  getCategoryBreakdown,
  getCreditCardsOverview,
  getEmergencyFundSavedCents,
  getGoals,
  getMonthSummary,
  getMonthlySeries,
  getOnboardingChecklist,
  getRecurringStatus,
  getTotalSavedCents,
  getUser,
} from "@/server/queries";
import { monthRefFromParam, monthRefToParam, monthLabel } from "@/lib/dates";
import { pct } from "@/lib/money";
import { SensitiveMoney } from "@/components/ui/money";
import {
  balanceCents,
  emergencyTargetCents,
  fiftyThirtyTwenty,
  financialHealth,
  monthsOfRunway,
  savingsRate,
} from "@/lib/finance";
import { dashboardForecast, forecastCalendar, type ForecastTotals } from "@/lib/dashboard-forecast";
import { getDashboardForecast } from "@/server/dashboard-forecast";
import { getFutureCardCommitments } from "@/server/card-installments";
import { getCashFlowTimeline } from "@/server/cash-flow-timeline";
import { getNetWorthTrend } from "@/server/net-worth-trend";
import { NetWorthTrendCard } from "@/components/net-worth-trend-card";
import { loadSpendingForecast } from "@/server/telegram/spending-forecast";
import { AtypicalSpendingBanner } from "@/components/atypical-spending-banner";
import { getAtypicalSpendingToday } from "@/server/queries";
import { buildBudgetAlerts, buildGoalAlerts } from "@/lib/alerts";
import { PageHeader } from "@/components/page-header";
import { MonthSwitcher } from "@/components/month-switcher";
import { RecurringBanner } from "@/components/recurring-banner";
import { Money } from "@/components/ui/money";
import { Card, CardHeader } from "@/components/ui/card";
import { Hint } from "@/components/ui/hint";
import { Progress } from "@/components/ui/progress";
import { MonthlyFlowChart, FixedVariableChart } from "@/components/charts/monthly-flow";
import { CategoryBars } from "@/components/charts/category-bars";
import { CategoryDonutChart } from "@/components/charts/category-donut";
import { PatrimonyChart } from "@/components/charts/patrimony-chart";
import { type Locale } from "@/lib/i18n/config";
import { getActivityDict } from "@/lib/i18n/dictionaries/activity";
import { HealthCard } from "./health-card";
import { BudgetCard } from "./budget-card";
import { DebtCard } from "./debt-card";
import { AlertsCard } from "./alerts-card";
import { OnboardingCard } from "./onboarding-card";
import { ForecastCard } from "./forecast-card";
import { DailyBudgetCard } from "./daily-budget-card";
import { OverviewKpis } from "./overview-kpis";
import { MoneyInMotionCard } from "./money-in-motion-card";
import { ValueGainedCard } from "./value-gained-card";
import { PlanningTabs } from "./planning-tabs";
import { CardInstallmentsCommitment } from "@/components/card-installments-commitment";
import { CashFlowTimelineCard } from "@/components/cash-flow-timeline-card";
import { computePerceivedValue } from "@/lib/perceived-value";
import { getMonthlyReviewSummary, isMonthlyReviewDue } from "@/server/monthly-review";
import { MonthlyReviewBanner } from "@/components/monthly-review-banner";

async function resolveLocale(): Promise<Locale> {
  try {
    const { getLocale } = await import("@/lib/i18n/server");
    return await getLocale();
  } catch {
    return "pt-BR";
  }
}

function sanitizeServerErrorForLog(err: unknown) {
  const name = err instanceof Error ? err.name : typeof err;
  const rawCode =
    (err as { code?: unknown })?.code ??
    ((err as { cause?: { code?: unknown } })?.cause)?.code;
  const pgCode =
    typeof rawCode === "string" && /^[A-Za-z0-9_]{1,16}$/.test(rawCode)
      ? rawCode
      : undefined;

  const cleanMsg = (raw: string): string => {
    if (
      /failed query:|params:|select\s|insert\s|update\s|delete\s|postgres:|postgresql:|bearer\s|token|secret|password/i.test(
        raw
      )
    ) {
      return "[redacted_sql_or_secret]";
    }
    return raw
      .replace(/https?:\/\/\S+/g, "[url]")
      .replace(/\S+@\S+/g, "[email]")
      .replace(
        /(?:\+?\d{1,3}[\s.-]?)?(?:\(?\d{2,3}\)?[\s.-]?)?\d{3,5}[\s.-]\d{2,4}(?:[\s.-]\d{2,4})*/g,
        "[num]"
      )
      .replace(/\d{4,}/g, "[num]")
      .replace(/\s+/g, " ")
      .trim()
      .slice(0, 160);
  };

  const message =
    err instanceof Error ? cleanMsg(err.message) : cleanMsg(String(err));
  const causeMessage =
    err instanceof Error && err.cause instanceof Error
      ? cleanMsg(err.cause.message)
      : undefined;
  const stackFrames =
    err instanceof Error && typeof err.stack === "string"
      ? err.stack
          .split("\n")
          .slice(1)
          .filter((line) => /^\s*at\s+/.test(line))
          .slice(0, 4)
          .map((line) => line.trim())
          .join(" | ")
          .slice(0, 320)
      : undefined;

  return { name, pgCode, message, causeMessage, stackFrames };
}

export async function generateMetadata() {
  const locale = await resolveLocale();
  const dict = getActivityDict(locale);
  return { title: dict["Painel"] };
}

export default async function DashboardPage({
  searchParams,
}: {
  searchParams: Promise<{ m?: string }>;
}) {
  const locale = await resolveLocale();
  const dict = getActivityDict(locale);
  const userId = await requireUserId();
  const { m } = await searchParams;
  const ref = monthRefFromParam(m);

  const {
    user,
    summary,
    series,
    breakdown,
    cardBreakdown,
    avgCost,
    saved,
    emergencySaved,
    budget,
    recurring,
    debts,
    onboarding,
    balances,
    monthBills,
    creditCards,
    position,
    alerts,
    totalCardInvoicesCents,
    paidBillsCount,
    pendingBillsCount,
    pendingBillsCents,
    sobrou,
    rate,
    costBase,
    emergencyTarget,
    runway,
    split,
    fixedShare,
    health,
    hasData,
    perceivedValue,
    isCurrentMonth,
    forecast,
    dailyAnalysis,
    atypicalSpending,
    futureCardCommitments,
    cashFlowTimeline,
    netWorthTrend,
    monthlyReview,
  } = await (async () => {
    try {
      const now = new Date();
  const [
    user,
    summary,
    cardBreakdown,
    avgCost,
    saved,
    emergencySaved,
    budget,
    recurring,
    debts,
    goals,
    onboarding,
    balances,
    monthBills,
    creditCards,
  ] = await Promise.all([
    getUser(userId),
    getMonthSummary(userId, ref, { cardMode: "cash" }),
    getCardCategoryBreakdown(userId, ref),
    getAvgMonthlyCostCents(userId, 3),
    getTotalSavedCents(userId),
    getEmergencyFundSavedCents(userId),
    getBudgetOverview(userId, ref),
    getRecurringStatus(userId, ref),
    getDebtOverview(userId),
    getGoals(userId),
    getOnboardingChecklist(userId),
    getBalances(userId),
    getBillsForMonth(userId, ref),
    getCreditCardsOverview(userId, now),
  ]);

  const position = investmentPosition(balances);
  const alerts = [...buildBudgetAlerts(budget.rows), ...buildGoalAlerts(goals)];

  const totalCardInvoicesCents = creditCards.reduce((sum, c) => sum + c.invoiceCents, 0);
  const paidBillsCount = monthBills.filter((b) => b.paid).length;
  const pendingBills = monthBills.filter((b) => !b.paid);
  const pendingBillsCents = pendingBills.reduce((sum, b) => sum + b.totalCents, 0);
  const pendingBillsCount = pendingBills.length;

  const sobrou = balanceCents(summary);
  const rate = savingsRate(summary);
  const costBase = avgCost > 0 ? avgCost : Math.round(user.monthlyIncomeCents * 0.7);
  const emergencyTarget = emergencyTargetCents(costBase, user.emergencyMonths);
  const runway = monthsOfRunway(emergencySaved, costBase);
  const split = fiftyThirtyTwenty(user.monthlyIncomeCents || summary.incomeCents);

  const fixedShare = user.monthlyIncomeCents
    ? pct(summary.fixedCents, user.monthlyIncomeCents)
    : pct(summary.fixedCents, summary.incomeCents || 1);

  const health = financialHealth({
    savingsRatePct: rate,
    runwayMonths: runway,
    emergencyMonthsTarget: user.emergencyMonths,
    fixedShareOfIncomePct: fixedShare,
  });

  const hasData = summary.incomeCents > 0 || summary.expenseCents > 0 || cardBreakdown.length > 0;

  const calendar = forecastCalendar(ref, now);
  const isCurrentMonth = calendar.period === "current";
  const emptyTotals: ForecastTotals = { incomeCents: 0, expenseCents: 0, variableCents: 0, count: 0 };
  const reviewDue = isMonthlyReviewDue(now, user.lastReviewedMonth);

  const [
    series,
    breakdown,
    forecast,
    dailyAnalysis,
    atypicalSpending,
    futureCardCommitments,
    cashFlowTimeline,
    netWorthTrend,
    monthlyReview,
  ] = hasData
    ? await Promise.all([
        getMonthlySeries(userId, 6, ref, { cardMode: "cash" }),
        getCategoryBreakdown(userId, ref, { cardMode: "cash" }),
        getDashboardForecast(userId, ref, {
          now,
          expectedIncomeCents: user.monthlyIncomeCents,
          pendingRules: canUseCapability(user.usageProfile, "manual-entry") ? recurring.pending : [],
        }),
        isCurrentMonth ? loadSpendingForecast(userId, undefined, now) : null,
        isCurrentMonth ? getAtypicalSpendingToday(userId, now) : [],
        creditCards.length > 0
          ? getFutureCardCommitments(userId, { now, monthlyIncomeCents: user.monthlyIncomeCents }).catch(
              (err) => {
                console.error("[painel/card-installments]", sanitizeServerErrorForLog(err));
                return null;
              }
            )
          : null,
        isCurrentMonth
          ? getCashFlowTimeline(userId, now).catch((err) => {
              console.error("[painel/cash-flow-timeline]", sanitizeServerErrorForLog(err));
              return null;
            })
          : null,
        getNetWorthTrend(userId).catch((err) => {
          console.error("[painel/net-worth-trend]", sanitizeServerErrorForLog(err));
          return null;
        }),
        reviewDue.due
          ? getMonthlyReviewSummary(userId, reviewDue.targetMonthRef).catch((err) => {
              console.error("[painel/monthly-review]", sanitizeServerErrorForLog(err));
              return null;
            })
          : null,
      ])
    : [
        [],
        [],
        dashboardForecast({
          ref,
          now,
          expectedIncomeCents: user.monthlyIncomeCents,
          realized: emptyTotals,
          scheduled: emptyTotals,
        }),
        null,
        [],
        null,
        null,
        null,
        null,
      ];

  const previousMonthPoint = series.length >= 2 ? series[series.length - 2] : undefined;
  const previousMonthExpenseCents =
    previousMonthPoint && (previousMonthPoint.saiu > 0 || previousMonthPoint.entrou > 0)
      ? previousMonthPoint.saiu
      : null;
  const budgetedRows = (budget.rows ?? []).filter((r) => r.limitCents !== null);
  const budgetsTotal = budgetedRows.length;
  const budgetsWithinLimit = budgetedRows.filter((r) => r.status !== "estourou").length;
  const recurringCount = (recurring.rules ?? []).filter((r) => r.active && r.kind === "EXPENSE").length;

  const perceivedValue = hasData
    ? computePerceivedValue({
        currentMonthExpenseCents: summary.expenseCents,
        previousMonthExpenseCents,
        budgetsWithinLimit,
        budgetsTotal,
        recurringCount,
        emergencySavedCents: emergencySaved,
        emergencyTargetCents: emergencyTarget,
      })
    : null;

      return {
        user,
        summary,
        series,
        breakdown,
        cardBreakdown,
        avgCost,
        saved,
        emergencySaved,
        budget,
        recurring,
        debts,
        goals,
        onboarding,
        balances,
        monthBills,
        creditCards,
        position,
        alerts,
        totalCardInvoicesCents,
        paidBillsCount,
        pendingBillsCount,
        pendingBillsCents,
        sobrou,
        rate,
        costBase,
        emergencyTarget,
        runway,
        split,
        fixedShare,
        health,
        hasData,
        perceivedValue,
        isCurrentMonth,
        forecast,
        dailyAnalysis,
        atypicalSpending,
        futureCardCommitments,
        cashFlowTimeline,
        netWorthTrend,
        monthlyReview,
      };
    } catch (err) {
      if (
        typeof (err as { digest?: unknown })?.digest === "string" &&
        (err as { digest: string }).digest.startsWith("NEXT_")
      ) {
        throw err;
      }
      console.error("[painel/server-error]", sanitizeServerErrorForLog(err));
      throw err;
    }
  })();

  return (
    <>
      <PageHeader
        title={`${dict["Olá, "]}${user.name.split(" ")[0]}`}
        description={dict["Resumo do mês: entradas, saídas e saldo."]}
        action={<MonthSwitcher value={ref} />}
      />

      {monthlyReview ? <MonthlyReviewBanner summary={monthlyReview} className="mb-4" /> : null}

      <AtypicalSpendingBanner items={atypicalSpending} userId={userId} />

      {!hasData && onboarding.journey ? (
        <OnboardingCard
          journey={onboarding.journey}
          profile={user.usageProfile}
          userId={userId}
          hasData={false}
          incomeCents={user.monthlyIncomeCents}
          className="mb-6"
        />
      ) : null}

      {/* 1. Primeira seção: números em destaque (Hero + KPIs) + gráficos principais */}
      <div className="min-w-0">
        {/* Hero mês: 'Sobrou' grande + linha Entrou/Saiu/Fixo menores */}
        <section
          className="card t-card-hover t-panel-reveal min-w-0 p-4 sm:p-6 lg:grid lg:grid-cols-12 lg:items-center lg:gap-8"
          aria-label={dict["Resumo financeiro do mês"]}
        >
          <div className="flex flex-col gap-2 sm:flex-row sm:items-baseline sm:justify-between lg:col-span-5">
            <div>
              <span className="text-[0.75rem] font-semibold tracking-normal text-[var(--text-muted)]">
                {dict["Sobrou no mês"]}
              </span>
              <div className="mt-1 flex flex-wrap items-baseline gap-3">
                <Money
                  cents={sobrou}
                  tone={sobrou < 0 ? "out" : undefined}
                  size="hero"
                  className="font-semibold"
                />
                <span className="text-xs font-medium text-[var(--text-muted)]">
                  {sobrou >= 0
                    ? `${dict["Taxa de economia:"]} ${rate}% ${dict["da renda"]}`
                    : dict["Gastos superaram as receitas no mês"]}
                </span>
              </div>
            </div>
          </div>

          <div className="mt-3 grid min-w-0 grid-cols-3 gap-2 border-t border-[var(--border)] pt-3 sm:mt-5 sm:gap-0 sm:divide-x sm:divide-[var(--border)] sm:pt-4 lg:col-span-7 lg:mt-0 lg:border-t-0 lg:pt-0">
            <div className="min-w-0 sm:pr-4">
              <p className="text-[0.75rem] font-medium tracking-normal text-[var(--text-muted)]">
                {dict["Entrou"]}
              </p>
              <div className="mt-1">
                <Money
                  cents={summary.incomeCents}
                  tone="in"
                  size="md"
                  className="text-sm sm:text-base font-medium"
                />
              </div>
              <p className="muted mt-0.5 hidden text-xs sm:block truncate">
                {dict["Salário e receitas"]}
              </p>
            </div>

            <div className="min-w-0 sm:px-4">
              <p className="text-[0.75rem] font-medium tracking-normal text-[var(--text-muted)]">
                {dict["Saiu"]}
              </p>
              <div className="mt-1">
                <Money
                  cents={summary.expenseCents}
                  tone="out"
                  size="md"
                  className="text-sm sm:text-base font-medium"
                />
              </div>
              <p className="muted mt-0.5 hidden text-xs sm:block truncate">
                <SensitiveMoney cents={summary.variableCents} locale={locale} /> {dict["variável"]}
              </p>
            </div>

            <div className="min-w-0 sm:pl-4">
              <p className="text-[0.75rem] font-medium tracking-normal text-[var(--text-muted)]">
                {dict["Fixo"]}
              </p>
              <div className="mt-1">
                <Money
                  cents={summary.fixedCents}
                  size="md"
                  className="text-sm sm:text-base font-medium"
                />
              </div>
              <p className="muted mt-0.5 hidden text-xs sm:block truncate">
                {fixedShare > 0 ? `${fixedShare}% ${dict["da renda"]}` : dict["Compromissos"]}
              </p>
            </div>
          </div>
        </section>

        <OverviewKpis
          locale={locale}
          availableCents={balances.availableCents}
          investedCents={balances.investedCents}
          investedSharePct={position.sharePct}
          totalCardInvoicesCents={totalCardInvoicesCents}
          cardCount={creditCards.length}
          pendingBillsCents={pendingBillsCents}
          paidBillsCount={paidBillsCount}
          pendingBillsCount={pendingBillsCount}
        />

        {hasData && perceivedValue?.hasHighlights ? (
          <ValueGainedCard summary={perceivedValue} locale={locale} />
        ) : null}

        {/* Gráficos principais imediatamente abaixo dos números */}
        {hasData ? (
        <section
          className="t-panel-reveal t-stagger-2 mt-4 grid min-w-0 w-full max-w-full grid-cols-1 gap-4 overflow-x-clip lg:grid-cols-12"
          aria-label={dict["Fluxo e categorias"]}
        >
          <Card className="t-card-hover min-w-0 max-w-full overflow-x-clip lg:col-span-7">
            <CardHeader
              title={dict["Entrou, saiu e sobrou nos últimos 6 meses"]}
              mobileTitle={dict["Fluxo dos últimos 6 meses"]}
              subtitle={dict["Histórico de entradas, saídas e saldo líquido mês a mês."]}
            />
            <MonthlyFlowChart data={series} />
          </Card>

          <Card className="t-card-hover min-w-0 max-w-full overflow-x-clip lg:col-span-5">
            <CardHeader
              title={`${dict["Para onde foi o dinheiro em "]}${monthLabel(ref, locale)}`}
              subtitle={dict["Ranking das categorias que mais pesaram no mês."]}
            />
            {breakdown.length ? (
              <CategoryDonutChart slices={breakdown} />
            ) : (
              <p className="muted py-8 text-center text-[0.8125rem]">
                {dict["Sem despesas registradas neste mês."]}
              </p>
            )}
          </Card>
        </section>
        ) : null}
      </div>

      {/* 2. Camada 2: Ação imediata & pulso */}
      <section
        className={`t-panel-reveal t-stagger-3 mt-6 space-y-3 ${isCurrentMonth && dailyAnalysis ? "lg:grid lg:grid-cols-2 lg:items-stretch lg:gap-4 lg:space-y-0" : ""}`}
        aria-label={dict["Ritmo e previsões"]}
      >
        {isCurrentMonth && dailyAnalysis && (
          <DailyBudgetCard
            locale={locale}
            dailyBudget={dailyAnalysis.daily}
            spentTodayCents={dailyAnalysis.spentTodayCents}
            historyDays={dailyAnalysis.historyDays}
            availableBalanceCents={dailyAnalysis.availableBalanceCents}
            reservedCommitmentsCents={dailyAnalysis.reservedCommitmentsCents}
            pendingBillsCount={pendingBillsCount}
          />
        )}
        <ForecastCard locale={locale} forecast={forecast} monthName={monthLabel(ref, locale)} />
      </section>

      {isCurrentMonth && cashFlowTimeline ? (
        <CashFlowTimelineCard timeline={cashFlowTimeline} locale={locale} className="mt-4" />
      ) : null}

      <section
        className={`t-panel-reveal t-stagger-4 mt-4 grid min-w-0 w-full max-w-full grid-cols-1 gap-4 ${cardBreakdown.length > 0 ? "lg:grid-cols-12" : ""}`}
        aria-label={dict["Patrimônio e vencimentos"]}
      >
        <MoneyInMotionCard
          cards={creditCards}
          bills={monthBills}
          locale={locale}
          className={cardBreakdown.length > 0 ? "lg:col-span-7" : undefined}
        />

        {cardBreakdown.length > 0 ? (
          <Card className="t-card-hover min-w-0 lg:col-span-5">
            <CardHeader
              title={`${dict["Faturas de cartão de "]}${monthLabel(ref, locale)}`}
              subtitle={dict["Demonstrativo de compras faturadas no cartão de crédito."]}
              action={
                <Link
                  href={`/lancamentos?acc=CARD&m=${monthRefToParam(ref)}`}
                  className="inline-flex min-h-11 items-center text-[0.8125rem] font-medium text-brand-600 hover:underline dark:text-brand-300"
                >
                  {dict["Ver lançamentos do cartão"]}
                </Link>
              }
            />
            <CategoryBars slices={cardBreakdown} />
          </Card>
        ) : null}
      </section>

      {futureCardCommitments ? <CardInstallmentsCommitment data={futureCardCommitments} compact className="mt-4" /> : null}

      {/* Banners e alertas */}
      <div className="mt-4 space-y-3">
        {hasData && onboarding.journey ? <OnboardingCard journey={onboarding.journey} profile={user.usageProfile} userId={userId} hasData={true} incomeCents={user.monthlyIncomeCents} /> : null}

        {canUseCapability(user.usageProfile, "manual-entry") && (<RecurringBanner
          monthRef={ref}
          monthName={monthLabel(ref, locale)}
          count={recurring.pending.length}
          incomeCents={recurring.pendingIncomeCents}
          expenseCents={recurring.pendingExpenseCents}
        />)}

        <AlertsCard alerts={alerts} locale={locale} />
      </div>

      {/* 3. Camada 3: Saúde & planejamento em abas */}
      <section
        className="mt-6"
        aria-label={dict["Planejamento e saúde financeira"]}
      >
        <Card className="min-w-0">
          <CardHeader
            title={dict["Saúde e planejamento"]}
            subtitle={dict["Indicadores de reserva, orçamento, proporção 50/30/20 e patrimônio."]}
          />
          <PlanningTabs
            ariaLabel={dict["Planejamento e saúde financeira"]}
            tabs={[
              {
                id: "health",
                label: dict["Saúde & Reserva"],
                content: (
                  <div className="grid min-w-0 grid-cols-1 gap-6 lg:grid-cols-2">
                    <HealthCard locale={locale} health={health} />

                    <div id="reserva-emergencia" className="min-w-0 scroll-mt-20">
                      <div className="mb-4 flex items-start justify-between gap-4 border-b border-[var(--line)] pb-2">
                        <div className="min-w-0">
                          <h2 className="text-[0.75rem] font-semibold tracking-normal text-[var(--text-muted)]">
                            {dict["Reserva de emergência"]}
                          </h2>
                          <p className="muted mt-1 text-[0.8125rem] leading-snug">
                            {dict["Meta de "]}{user.emergencyMonths}{dict[" meses de custo de vida."]}
                          </p>
                        </div>
                        <Link
                          href="/metas"
                          className="inline-flex min-h-11 items-center shrink-0 text-[0.8125rem] font-medium text-brand-600 hover:underline dark:text-brand-300"
                        >
                          {dict["Gerenciar"]}
                        </Link>
                      </div>

                      <div className="mb-2 flex items-baseline justify-between">
                        <Money cents={emergencySaved} size="lg" className="text-2xl font-semibold" />
                        <span className="muted text-[0.8125rem]">
                          {dict["de "]}{<Money cents={emergencyTarget} size="sm" />}
                        </span>
                      </div>
                      <Progress
                        label={dict["Progresso da reserva de emergência"]}
                        value={emergencyTarget ? (emergencySaved / emergencyTarget) * 100 : 0}
                        color="var(--color-save)"
                        height={8}
                      />
                      <p className="muted mt-2 text-xs leading-relaxed">
                        {dict["Base de cálculo: custo de vida de "]}<strong><SensitiveMoney cents={costBase} locale={locale} /></strong>{dict[" por mês"]}
                        {avgCost > 0 ? dict[" (média real recente)"] : dict[" (estimado em 70% da renda)"]}
                        {saved > emergencySaved ? <>{dict[" · Total em metas: "]}<SensitiveMoney cents={saved} locale={locale} /></> : ""}.
                      </p>
                      <div className="mt-3">
                        <Hint tone={runway >= user.emergencyMonths ? "good" : "info"}>
                          {runway >= user.emergencyMonths
                            ? dict["Reserva completa. O excedente pode ir para investimentos de longo prazo."]
                            : <>{runway === 1 ? dict["Cobre 1 mês sem renda."] : `${dict["Cobre "]}${runway}${dict[" meses sem renda."]}`}{dict[" Faltam "]}<SensitiveMoney cents={Math.max(0, emergencyTarget - emergencySaved)} locale={locale} />{dict[" para a meta."]}</>}
                        </Hint>
                      </div>
                    </div>
                  </div>
                ),
              },
              {
                id: "budget",
                label: dict["Orçamento & 50/30/20"],
                content: (
                  <div className="grid min-w-0 grid-cols-1 gap-6 lg:grid-cols-2">
                    <BudgetCard locale={locale} overview={budget} monthRef={ref} />

                    <div className="min-w-0">
                      <div className="mb-4 border-b border-[var(--line)] pb-3">
                        <h2 className="text-[0.75rem] font-semibold tracking-normal text-[var(--text-muted)]">
                          {dict["Como dividir a sua renda"]}
                        </h2>
                        <p className="muted mt-1 text-[0.8125rem] leading-snug">
                          {dict["Referência 50/30/20 aplicada à sua renda mensal."]}
                        </p>
                      </div>

                      <ul className="space-y-4">
                        <SplitRow
                          label={dict["Essenciais"]}
                          hint={dict["Moradia, contas, mercado, transporte, saúde"]}
                          target={split.necessitiesCents}
                          actual={summary.fixedCents}
                          color="var(--text-brand)"
                          share={50}
                          dict={dict}
                        />
                        <SplitRow
                          label={dict["Estilo de vida"]}
                          hint={dict["Lazer, delivery, assinaturas, compras"]}
                          target={split.wantsCents}
                          actual={summary.variableCents}
                          color="var(--color-variable)"
                          share={30}
                          dict={dict}
                        />
                        <SplitRow
                          label={dict["Futuro"]}
                          hint={dict["Reserva, investimentos e quitação de dívidas"]}
                          target={split.futureCents}
                          actual={Math.max(0, sobrou)}
                          color="var(--color-money-in)"
                          share={20}
                          dict={dict}
                        />
                      </ul>
                    </div>
                  </div>
                ),
              },
              {
                id: "analytics",
                label: dict["Análises & Dívidas"],
                content: (
                  <div className="grid min-w-0 grid-cols-1 gap-6 lg:grid-cols-2">
                    <div className="min-w-0">
                      <div className="mb-4 border-b border-[var(--line)] pb-3">
                        <h2 className="text-[0.75rem] font-semibold tracking-normal text-[var(--text-muted)]">
                          {dict["Gasto fixo x variável"]}
                        </h2>
                        <p className="muted mt-1 text-[0.8125rem] leading-snug">
                          {dict["Evolução de compromissos fixos e gastos controláveis nos últimos 6 meses."]}
                        </p>
                      </div>
                      <div className="min-w-0 max-w-full overflow-hidden">
                        {hasData ? (
                          <FixedVariableChart data={series} />
                        ) : (
                          <p className="muted py-6 text-center text-[0.8125rem]">
                            {dict["Sem despesas registradas neste mês."]}
                          </p>
                        )}
                      </div>
                      <div className="mt-3">
                        <Hint tone={fixedShare > 60 ? "warn" : "tip"}>
                          {fixedShare > 0 ? (
                            <>
                              {dict["Gastos fixos consomem "]}<strong>{fixedShare}%</strong> {dict["da renda"]}.{" "}
                              {fixedShare > 60
                                ? dict["Acima de 60% o orçamento engessa e reduz flexibilidade."]
                                : dict["Abaixo de 50% é o equilíbrio ideal para absorver imprevistos."]}
                            </>
                          ) : (
                            <>{dict["Classifique lançamentos como fixo ou variável para esta análise."]}</>
                          )}
                        </Hint>
                      </div>
                    </div>

                    <div className="min-w-0 space-y-6">
                      <div>
                        <div className="mb-4 flex items-start justify-between gap-4 border-b border-[var(--line)] pb-3">
                          <div className="min-w-0">
                            <h2 className="text-[0.75rem] font-semibold tracking-normal text-[var(--text-muted)]">
                              {dict["Composição patrimonial e compromissos"]}
                            </h2>
                            <p className="muted mt-1 text-[0.8125rem] leading-snug">
                              {dict["Disponível em contas, investimentos, faturas/dívidas e patrimônio líquido."]}
                            </p>
                          </div>
                          <Link
                            href="/contas"
                            className="inline-flex min-h-11 items-center shrink-0 text-[0.8125rem] font-medium text-brand-600 hover:underline dark:text-brand-300"
                          >
                            {dict["Ver contas"]}
                          </Link>
                        </div>
                        {hasData ? (
                          <>
                            <PatrimonyChart
                              availableCents={balances.availableCents}
                              investedCents={balances.investedCents}
                              invoicesAndDebtsCents={balances.debtBalanceCents + totalCardInvoicesCents}
                              netWorthCents={balances.netWorthCents}
                            />
                            {netWorthTrend ? <NetWorthTrendCard trend={netWorthTrend} className="mt-4" /> : null}
                          </>
                        ) : (
                          <p className="muted py-6 text-center text-[0.8125rem]">
                            {dict["Sem despesas registradas neste mês."]}
                          </p>
                        )}
                      </div>

                      {debts.debts.length > 0 ? (
                        <div className="border-t border-[var(--border)] pt-4">
                          <DebtCard
                            locale={locale}
                            overview={debts}
                            incomeCents={user.monthlyIncomeCents}
                          />
                        </div>
                      ) : null}
                    </div>
                  </div>
                ),
              },
            ]}
          />
        </Card>
      </section>
    </>
  );
}

function SplitRow({
  label,
  hint,
  target,
  actual,
  color,
  share,
  dict,
}: {
  label: string;
  hint: string;
  target: number;
  actual: number;
  color: string;
  share: number;
  dict: Record<string, string>;
}) {
  const ratio = target ? (actual / target) * 100 : 0;
  return (
    <li>
      <div className="mb-1.5 flex items-baseline justify-between gap-3">
        <span className="flex items-center gap-2 text-[0.875rem] font-medium">
          <span className="size-2.5 rounded-[3px]" style={{ background: color }} />
          {label}
          <span className="muted text-xs font-normal">{share}%</span>
        </span>
        <span className="text-[0.8125rem]">
          <strong><Money cents={actual} size="sm" /></strong>
          <span className="muted"> / <Money cents={target} size="sm" /></span>
        </span>
      </div>
      <Progress value={ratio} color={color} label={`${label}${dict[": quanto do sugerido já foi usado"]}`} />
      <p className="muted mt-1 text-xs">{hint}</p>
    </li>
  );
}
