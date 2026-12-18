import type { Locale } from "@/lib/i18n/config";
import { translatePlanning } from "@/lib/i18n/dictionaries/planning";
import { getLocale } from "@/lib/i18n/server";
import { MobileDisclosure } from "@/components/ui/mobile-disclosure";
import { Target } from "lucide-react";
import { requireUserId } from "@/lib/auth";
import {
  getAvgMonthlyCostCents,
  getBudgetOverview,
  getDebtOverview,
  getGoalRecurringStatus,
  getGoals,
  getMonthSummary,
  getUser,
  getBalances,
} from "@/server/queries";
import { SavingsTranslatorCard } from "@/components/savings-translator-card";
import { InvestmentSummary } from "@/components/investment-summary";
import { currentMonthRef } from "@/lib/dates";
import { formatCents } from "@/lib/money";
import { balanceCents, emergencyTargetCents, monthsToTarget } from "@/lib/finance";
import { PageHeader } from "@/components/page-header";
import { Card, CardHeader } from "@/components/ui/card";
import { Hint } from "@/components/ui/hint";
import { EmptyState } from "@/components/ui/empty";
import { EmergencyPanel } from "./emergency-panel";
import { GoalCard } from "./goal-card";
import { GoalComposer } from "./goal-composer";
import { GoalRecurringBanner } from "./goal-recurring-banner";
import type { PlainGoalRecurringRule } from "./goal-recurring-control";

function localizedmetadata(locale: Locale) { return { title: translatePlanning(locale, "Metas e reserva") }; }
export async function generateMetadata() { return localizedmetadata(await getLocale()); }

export default async function GoalsPage() {
  const locale = await getLocale().catch(() => "pt-BR" as const);
  const userId = await requireUserId();
  const ref = currentMonthRef();

  const [user, goals, avgCost, summary, goalRecurring, balances, budgetOverview, debtOverview] = await Promise.all([
    getUser(userId),
    getGoals(userId),
    getAvgMonthlyCostCents(userId, 3),
    getMonthSummary(userId, ref),
    getGoalRecurringStatus(userId, ref),
    getBalances(userId),
    getBudgetOverview(userId, ref),
    getDebtOverview(userId),
  ]);

  // Uma regra por meta é o fluxo pensado na interface — se existir mais de
  // uma (só possível mexendo direto no banco), mostramos a primeira.
  const ruleByGoal = new Map<string, PlainGoalRecurringRule>();
  for (const r of goalRecurring.rules) {
    if (!ruleByGoal.has(r.goalId)) {
      ruleByGoal.set(r.goalId, { id: r.id, amountCents: r.amountCents, dayOfMonth: r.dayOfMonth, active: r.active, generated: r.generated });
    }
  }

  const costBase = avgCost > 0 ? avgCost : Math.round(user.monthlyIncomeCents * 0.7);
  const emergencyTarget = emergencyTargetCents(costBase, user.emergencyMonths);
  const emergency = goals.find((g) => g.kind === "EMERGENCY_FUND") ?? null;
  const others = goals.filter((g) => g.kind !== "EMERGENCY_FUND");

  const monthlyCapacity = Math.max(
    0,
    balanceCents(summary) || Math.round((user.monthlyIncomeCents * user.savingsTargetPct) / 100),
  );
  const originAccounts = balances.accounts.map((a) => ({
    id: a.id,
    name: a.name,
    type: a.type,
    institution: a.institution,
    financeMode: a.financeMode,
  }));

  return (
    <>
      <PageHeader
        title={translatePlanning(locale, "Metas e reserva")}
        description={translatePlanning(locale, "Primeiro o colchão de segurança, depois os sonhos. Cada meta mostra quanto falta e em quanto tempo você chega no ritmo atual.")}
      />

      <GoalRecurringBanner count={goalRecurring.pending.length} amountCents={goalRecurring.pendingAmountCents} />
      <InvestmentSummary balance={balances}>
        {translatePlanning(locale, "Compare o saldo investido com sua meta de investimento. Metas vinculadas a uma conta não são somadas duas vezes no patrimônio líquido, enquanto metas sem vínculo seguem como origem externa.")} </InvestmentSummary>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-[minmax(0,1fr)_360px]">
        <div className="space-y-4">
          <EmergencyPanel
            target={emergencyTarget}
            saved={emergency?.savedCents ?? 0}
            months={user.emergencyMonths}
            costBase={costBase}
            usingRealCost={avgCost > 0}
            goalId={emergency?.id ?? null}
            accountId={emergency?.accountId ?? null}
            accounts={originAccounts}
            monthlyCapacity={monthlyCapacity}
            recurringRule={emergency ? (ruleByGoal.get(emergency.id) ?? null) : null}
          />

          <Card className="min-w-0 p-0 max-sm:border-0 max-sm:bg-transparent max-sm:shadow-none">
            <div className="border-b px-5 py-4">
              <h2 className="text-[0.9375rem] font-semibold tracking-tight">{translatePlanning(locale, "Suas metas")}</h2>
              <p className="muted mt-0.5 text-[0.8125rem]">
                {translatePlanning(locale, "Viagem, carro, entrada do apartamento, quitar uma dívida — tudo entra aqui.")} </p>
            </div>

            {others.length ? (
              <div className="space-y-3 sm:space-y-0 sm:divide-y 2xl:grid 2xl:grid-cols-2 2xl:gap-x-6 2xl:divide-y-0 2xl:[&>div]:border-b 2xl:[&>div:only-child]:col-span-2">
                {others.map((goal) => (
                  <GoalCard
                    key={goal.id}
                    goal={{
                      id: goal.id,
                      name: goal.name,
                      kind: goal.kind,
                      targetCents: goal.targetCents,
                      savedCents: goal.savedCents,
                      targetDate: goal.targetDate ? goal.targetDate.toISOString().slice(0, 10) : null,
                      color: goal.color,
                      note: goal.note,
                      accountId: goal.accountId ?? null,
                    }}
                    accounts={originAccounts}
                    monthsAtCurrentPace={monthsToTarget(
                      goal.savedCents,
                      monthlyCapacity,
                      0,
                      goal.targetCents,
                    )}
                    recurringRule={ruleByGoal.get(goal.id) ?? null}
                  />
                ))}
              </div>
            ) : (
              <EmptyState
                icon={Target}
                title={translatePlanning(locale, "Nenhuma meta ainda")}
                description={translatePlanning(locale, "Uma meta com nome e prazo tem muito mais chance de sair do papel do que 'guardar dinheiro'.")}
              />
            )}
          </Card>

          <SavingsTranslatorCard
            categories={budgetOverview.rows.map((r) => ({
              categoryId: r.categoryId,
              name: r.name,
              color: r.color,
              spentCents: r.spentCents,
              suggestedLimitCents: r.suggestedLimitCents ?? null,
              nature: r.nature,
            }))}
            goals={goals.map((g) => ({
              id: g.id,
              name: g.name,
              savedCents: g.savedCents,
              targetCents: g.targetCents,
              kind: g.kind,
            }))}
            debts={debtOverview.debts.map((d) => ({
              id: d.id,
              name: d.name,
              balanceCents: d.balanceCents,
              monthlyRateBps: d.monthlyRateBps,
              minimumPaymentCents: d.minimumPaymentCents,
            }))}
            baselineMonthlyCapacityCents={monthlyCapacity}
          />

          <Hint tone="info" title={translatePlanning(locale, "Está endividado? A ordem muda.")}>
            {translatePlanning(locale, "Se você paga juros de rotativo ou cheque especial, quitar essa dívida rende mais que qualquer investimento. Monte uma reserva mínima de 1 mês, cadastre a dívida como meta de quitação e ataque a de maior juros primeiro.")} </Hint>
        </div>

        <div className="lg:sticky lg:top-6 lg:self-start">
          <Card className="min-w-0">
            <CardHeader
              title={translatePlanning(locale, "Nova meta")}
              subtitle={
                monthlyCapacity > 0
                  ? translatePlanning(locale, "Você tem sobrado cerca de {0} por mês.", formatCents(monthlyCapacity, locale))
                  : translatePlanning(locale, "Cadastre lançamentos para o sistema estimar quanto você consegue guardar.")
              }
            />
            <MobileDisclosure label={translatePlanning(locale, "Preencher nova meta")}><GoalComposer accounts={originAccounts} /></MobileDisclosure>
          </Card>
        </div>
      </div>
    </>
  );
}
