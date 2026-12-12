import { MobileDisclosure } from "@/components/ui/mobile-disclosure";
import { Repeat } from "lucide-react";
import { requireUserId } from "@/lib/auth";
import { canUseCapability } from "@/lib/usage-profile";
import { getUsageProfile } from "@/server/usage-profile";
import { getAccounts, getCategories, getDetectedSubscriptions, getRecurringStatus, getUser } from "@/server/queries";
import { monthRefFromParam, monthLabel } from "@/lib/dates";
import { formatCents, pct } from "@/lib/money";
import { PageHeader } from "@/components/page-header";
import { MonthSwitcher } from "@/components/month-switcher";
import { Card, CardHeader } from "@/components/ui/card";
import { Hint } from "@/components/ui/hint";
import { EmptyState } from "@/components/ui/empty";
import { type Locale } from "@/lib/i18n/config";
import { getActivityDict } from "@/lib/i18n/dictionaries/activity";
import { PendingPanel } from "./pending-panel";
import { RuleList } from "./rule-list";
import { RuleComposer } from "./rule-composer";
import { SubscriptionsPanel } from "./subscriptions-panel";
import { SubscriptionAnnualSummary } from "@/components/subscription-annual-summary";

async function resolveLocale(): Promise<Locale> {
  try {
    const { getLocale } = await import("@/lib/i18n/server");
    return await getLocale();
  } catch {
    return "pt-BR";
  }
}

export async function generateMetadata() {
  const locale = await resolveLocale();
  const dict = getActivityDict(locale);
  return { title: dict["Recorrentes"] };
}

export default async function RecurringPage({
  searchParams,
}: {
  searchParams: Promise<{ m?: string }>;
}) {
  const locale = await resolveLocale();
  const dict = getActivityDict(locale);
  const userId = await requireUserId();
  const { m } = await searchParams;
  const ref = monthRefFromParam(m);

  const [profile, user, status, accounts, categories, detectedSubscriptions] = await Promise.all([
    getUsageProfile(userId),
    getUser(userId),
    getRecurringStatus(userId, ref),
    getAccounts(userId),
    getCategories(userId),
    getDetectedSubscriptions(userId),
  ]);
  const manualEntry = canUseCapability(profile, "manual-entry");

  const income = user.monthlyIncomeCents;
  const comprometido = income ? pct(status.monthlyExpenseCents, income) : 0;

  return (
    <>
      <PageHeader
        title={dict["Lançamentos recorrentes"]}
        description={dict["Compromissos e receitas que se repetem todo mês."]}
        action={<MonthSwitcher value={ref} />}
      />

      <SubscriptionAnnualSummary subscriptions={detectedSubscriptions} />

      {!manualEntry ? (
        <Hint tone="info" title={dict["Revisão automática de assinaturas"]} className="mb-4">
          {dict["No perfil automático, esta página exibe as assinaturas e cobranças recorrentes detectadas nos seus lançamentos sincronizados. Criação e edição manual de regras ficam desativadas."]}
        </Hint>
      ) : null}

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-[minmax(0,1fr)_360px]">
        <div className="space-y-4">
          {manualEntry ? (
            status.pending.length ? (
              <PendingPanel
                monthRef={ref}
                monthName={monthLabel(ref, locale)}
                pending={status.pending.map((r) => ({
                  id: r.id,
                  description: r.description,
                  amountCents: r.amountCents,
                  kind: r.kind,
                  dayOfMonth: r.dayOfMonth,
                  categoryName: r.categoryName,
                  categoryColor: r.categoryColor,
                }))}
                incomeCents={status.pendingIncomeCents}
                expenseCents={status.pendingExpenseCents}
              />
            ) : status.rules.length ? (
              <Hint tone="good" title={`${dict["Tudo lançado em "]}${monthLabel(ref, locale)}`}>
                {dict["Todas as recorrências ativas já foram lançadas neste mês."]}
              </Hint>
            ) : null
          ) : null}

          {manualEntry || status.rules.length ? (
            <Card className="min-w-0 p-0">
              <div className="border-b border-[var(--line)] px-5 py-4">
                <h2 className="text-[0.75rem] font-semibold tracking-normal text-[var(--text-muted)]">
                  {dict["Suas recorrências"]}
                </h2>
                <p className="muted mt-0.5 text-xs">
                  {dict["Pausar interrompe a geração futura sem apagar lançamentos anteriores."]}
                </p>
              </div>

              {status.rules.length ? (
                <RuleList
                  monthRef={ref}
                  readOnly={!manualEntry}
                  rules={status.rules.map((r) => ({
                    id: r.id,
                    description: r.description,
                    amountCents: r.amountCents,
                    kind: r.kind,
                    nature: r.nature,
                    dayOfMonth: r.dayOfMonth,
                    active: r.active,
                    categoryName: r.categoryName,
                    categoryColor: r.categoryColor,
                    accountName: r.accountName,
                    generated: r.generated,
                    dueThisMonth: r.dueThisMonth,
                    endYear: r.endYear,
                    endMonth: r.endMonth,
                  }))}
                />
              ) : (
                <EmptyState
                  icon={Repeat}
                  title={dict["Nenhuma recorrência cadastrada"]}
                  description={dict["Cadastre compromissos mensais (aluguel, contas, assinaturas ou salário) ao lado."]}
                />
              )}
            </Card>
          ) : null}

          <SubscriptionsPanel subscriptions={detectedSubscriptions} locale={locale} />

          {manualEntry ? (
            <Hint tone="tip" title={dict["Geração sob controle"]}>
              {dict["Lançamentos recorrentes não entram nos lançamentos automaticamente: confira e aprove na lista antes de lançar."]}
            </Hint>
          ) : !detectedSubscriptions.length ? (
            <Card className="min-w-0 p-0">
              <EmptyState
                icon={Repeat}
                title={dict["Revisão automática de assinaturas"]}
                description={dict["As assinaturas detectadas aparecem abaixo conforme seus lançamentos são sincronizados."]}
              />
            </Card>
          ) : null}
        </div>

        <div className="space-y-4 lg:sticky lg:top-6 lg:self-start">
          <Card className="min-w-0">
            <CardHeader title={dict["Compromisso mensal"]} subtitle={dict["Soma das recorrências ativas."]} />
            <ul className="space-y-3 text-[0.8125rem]">
              <li className="flex items-baseline justify-between gap-3">
                <span className="muted">{dict["Entradas previstas"]}</span>
                <span className="tnum font-mono font-semibold text-[var(--text-in)]">
                  {formatCents(status.monthlyIncomeCents, locale)}
                </span>
              </li>
              <li className="flex items-baseline justify-between gap-3">
                <span className="muted">{dict["Saídas previstas"]}</span>
                <span className="tnum font-mono font-semibold text-[var(--text-out)]">
                  {formatCents(status.monthlyExpenseCents, locale)}
                </span>
              </li>
              <li className="flex items-baseline justify-between gap-3 border-t border-[var(--line)] pt-3">
                <span className="muted">{dict["Da renda já comprometida"]}</span>
                <span className="tnum font-mono font-semibold">{income ? `${comprometido}%` : "—"}</span>
              </li>
            </ul>

            {income && comprometido > 0 ? (
              <div className="mt-4">
                <Hint tone={comprometido > 60 ? "warn" : "info"}>
                  {comprometido > 60 ? (
                    <>
                      <strong>{comprometido}%</strong>{dict[" da renda comprometida antes de qualquer gasto discricionário."]}
                    </>
                  ) : (
                    <>
                      <strong>{comprometido}%</strong>{dict[" da renda representa seu piso de custo fixo mensal."]}
                    </>
                  )}
                </Hint>
              </div>
            ) : null}
          </Card>

          {manualEntry ? (
            <Card className="min-w-0">
              <CardHeader
                title={dict["Nova recorrência"]}
                subtitle={dict["Receitas ou despesas fixas mensais."]}
              />
              <MobileDisclosure label={dict["Preencher recorrência"]}><RuleComposer
                monthRef={ref}
                accounts={accounts.map((a) => ({ id: a.id, name: a.name }))}
                categories={categories.map((c) => ({
                  id: c.id,
                  name: c.name,
                  kind: c.kind as "INCOME" | "EXPENSE",
                  nature: c.nature as "FIXED" | "VARIABLE",
                }))}
              /></MobileDisclosure>
            </Card>
          ) : null}
        </div>
      </div>
    </>
  );
}
