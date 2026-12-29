import type { Locale } from "@/lib/i18n/config";
import { translatePlanning } from "@/lib/i18n/dictionaries/planning";
import { getLocale } from "@/lib/i18n/server";
import Link from "next/link";
import { MobileDisclosure } from "@/components/ui/mobile-disclosure";
import { Wallet } from "lucide-react";
import { requireUserId } from "@/lib/auth";
import { getBillGroupings, getBillRulesStatus, getBillsForMonth } from "@/server/queries";
import { getCashFlowTimeline } from "@/server/cash-flow-timeline";
import { CashFlowTimelineCard } from "@/components/cash-flow-timeline-card";
import { currentMonthRef, monthRefFromParam, monthLabel } from "@/lib/dates";
import { PageHeader } from "@/components/page-header";
import { MonthSwitcher } from "@/components/month-switcher";
import { Card } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty";
import { BillsPendingBanner } from "./bills-pending-banner";
import { BillCalendar } from "./bill-calendar";
import { BillList } from "./bill-list";
import { NewBillForm } from "./new-bill-form";
import { BillRulesManager } from "./bill-rules-manager";
import { BillGroupingsManager } from "./bill-groupings-manager";
import { BillsTabs, type BillsTabType } from "./bills-tabs";

function localizedmetadata(locale: Locale) { return { title: translatePlanning(locale, "Contas a pagar") }; }
export async function generateMetadata() { return localizedmetadata(await getLocale()); }

export default async function BillsPage({
  searchParams,
}: {
  searchParams: Promise<{ m?: string; aba?: string }>;
}) {
  const locale = await getLocale().catch(() => "pt-BR" as const);
  const userId = await requireUserId();
  const sp = await searchParams;
  const ref = monthRefFromParam(sp.m);
  const currentRef = currentMonthRef();
  const isCurrentMonth = ref.year === currentRef.year && ref.month === currentRef.month;
  const activeTab: BillsTabType =
    sp.aba === "compartilhadas"
      ? "compartilhadas"
      : sp.aba === "calendario"
        ? "calendario"
        : "contas";

  const [groupings, rulesStatus, bills, cashFlowTimeline] = await Promise.all([
    getBillGroupings(userId),
    getBillRulesStatus(userId, ref),
    getBillsForMonth(userId, ref),
    isCurrentMonth ? getCashFlowTimeline(userId).catch(() => null) : null,
  ]);

  const individualCount = bills.filter((b) => b.type === "INDIVIDUAL").length;
  const sharedCount = bills.filter((b) => b.type === "GROUP").length;

  return (
    <>
      <PageHeader
        title={translatePlanning(locale, "Contas a pagar")}
        description={translatePlanning(locale, "Controle de vencimentos e rateio de despesas do mês.")}
        action={<>
          <Link href="/contas-a-pagar/grupos" className="inline-flex min-h-11 items-center rounded-xl border border-[var(--line-strong)] px-3 text-sm font-medium hover:bg-[var(--surface-2)] focus-visible:outline-2 focus-visible:outline-[var(--acento)]">{translatePlanning(locale, "Grupos e acertos")}</Link>
          <MonthSwitcher value={ref} />
        </>}
      />

      <BillsPendingBanner monthRef={ref} monthName={monthLabel(ref, locale)} pending={rulesStatus.pending} />

      <div className="mb-5 grid grid-cols-1 gap-4 lg:grid-cols-[minmax(0,1fr)_360px]">
        <div className="min-w-0 space-y-4">
          <BillsTabs
            activeTab={activeTab}
            monthParam={sp.m}
            individualCount={individualCount}
            sharedCount={sharedCount}
          />

          <div
            role="tabpanel"
            id={`tabpanel-${activeTab}`}
            aria-labelledby={`tab-${activeTab}`}
          >
            <Card className="min-w-0 p-0">
              {activeTab === "calendario" ? (
                <BillCalendar
                  key={`${ref.year}-${ref.month}`}
                  bills={bills}
                  year={ref.year}
                  month={ref.month}
                  monthLabel={monthLabel(ref, locale)}
                  groupings={groupings}
                />
              ) : bills.length ? (
                <BillList
                  bills={bills}
                  monthLabel={monthLabel(ref, locale)}
                  groupings={groupings}
                  activeTab={activeTab}
                />
              ) : (
                <EmptyState
                  icon={Wallet}
                  title={translatePlanning(locale, "Nada em {0}", monthLabel(ref, locale))}
                  description={translatePlanning(locale, "Crie uma conta recorrente ou avulsa ao lado para começar a controlar.")}
                />
              )}
            </Card>
          </div>
        </div>

        <div className="space-y-4 lg:sticky lg:top-6 lg:self-start">
          {cashFlowTimeline && cashFlowTimeline.eventCount > 0 ? (
            <CashFlowTimelineCard timeline={cashFlowTimeline} locale={locale} compact />
          ) : null}

          <Card className="min-w-0">
            <h2 className="mb-3 text-[0.75rem] font-semibold tracking-normal text-[var(--text-muted)]">{translatePlanning(locale, "Nova conta")}</h2>
            <MobileDisclosure label={translatePlanning(locale, "Preencher nova conta")}><NewBillForm groupings={groupings} monthRef={ref} /></MobileDisclosure>
          </Card>

          <Card className="min-w-0">
            <h2 className="mb-3 text-[0.75rem] font-semibold tracking-normal text-[var(--text-muted)]">{translatePlanning(locale, "Contas recorrentes")}</h2>
            <BillRulesManager rules={rulesStatus.rules} monthRef={ref} />
          </Card>

          <Card className="min-w-0">
            <h2 className="mb-3 text-[0.75rem] font-semibold tracking-normal text-[var(--text-muted)]">{translatePlanning(locale, "Agrupamentos")}</h2>
            <BillGroupingsManager groupings={groupings} />
          </Card>
        </div>
      </div>
    </>
  );
}
