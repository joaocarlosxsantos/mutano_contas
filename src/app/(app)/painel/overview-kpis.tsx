import Link from "next/link";
import { ArrowUpRight, CreditCard, Landmark, Receipt, TrendingUp } from "lucide-react";
import { Money } from "@/components/ui/money";
import type { Locale } from "@/lib/i18n/config";
import { getIntlLocale } from "@/lib/i18n/config";
import { getActivityDict } from "@/lib/i18n/dictionaries/activity";

export function OverviewKpis({
  availableCents,
  investedCents,
  investedSharePct,
  totalCardInvoicesCents,
  cardCount,
  pendingBillsCents,
  paidBillsCount,
  pendingBillsCount,
  locale = "pt-BR",
}: {
  availableCents: number;
  investedCents: number;
  investedSharePct: number | null;
  totalCardInvoicesCents: number;
  cardCount: number;
  pendingBillsCents: number;
  paidBillsCount: number;
  pendingBillsCount: number;
  locale?: Locale;
}) {
  const dict = getActivityDict(locale);
  const intlLocale = getIntlLocale(locale);

  const items = [
    {
      key: "accounts",
      href: "/contas",
      label: dict["Saldo em Contas"],
      cents: availableCents,
      tone: availableCents < 0 ? ("out" as const) : undefined,
      sub: dict["Contas e reservas"],
      icon: Landmark,
    },
    {
      key: "investments",
      href: "/contas",
      label: dict["Investimentos"],
      cents: investedCents,
      tone: undefined,
      sub:
        investedSharePct !== null
          ? `${investedSharePct.toLocaleString(intlLocale)}% ${dict["do patrimônio líquido"]}`
          : dict["Aplicações e reservas"],
      icon: TrendingUp,
    },
    {
      key: "cards",
      href: "/lancamentos?acc=CARD",
      label: dict["Faturas de Cartão"],
      cents: totalCardInvoicesCents,
      tone: totalCardInvoicesCents > 0 ? ("out" as const) : undefined,
      sub:
        cardCount === 1
          ? `1 ${dict["cartão ativo"]}`
          : `${cardCount} ${dict["cartões ativos"]}`,
      icon: CreditCard,
    },
    {
      key: "bills",
      href: "/contas-a-pagar",
      label: dict["Contas a Pagar"],
      cents: pendingBillsCents,
      tone: pendingBillsCents > 0 ? ("out" as const) : undefined,
      sub: `${paidBillsCount} ${dict["pagas"]} · ${pendingBillsCount} ${dict["pendentes"]}`,
      icon: Receipt,
    },
  ];

  return (
    <section
      className="mt-4 grid min-w-0 grid-cols-2 gap-3 lg:grid-cols-4"
      aria-label={dict["Visão geral rápida"]}
    >
      {items.map((item, index) => {
        const Icon = item.icon;
        return (
          <Link
            key={item.key}
            href={item.href}
            className={`card t-card-hover t-panel-reveal t-stagger-${index + 1} group min-w-0 p-3.5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--acento)] sm:p-4`}
          >
            <div className="flex items-center justify-between gap-2">
              <span className="flex min-w-0 items-center gap-1.5 text-xs font-medium text-[var(--text-muted)]">
                <Icon className="size-3.5 shrink-0" aria-hidden="true" />
                <span className="truncate">{item.label}</span>
              </span>
              <ArrowUpRight
                className="size-3.5 shrink-0 text-[var(--text-subtle)] transition-transform group-hover:translate-x-0.5 group-hover:-translate-y-0.5"
                aria-hidden="true"
              />
            </div>
            <div className="mt-2 min-w-0">
              <Money cents={item.cents} tone={item.tone} size="md" className="text-base sm:text-lg font-semibold" />
            </div>
            <p className="tnum muted mt-1 truncate text-[0.75rem]">{item.sub}</p>
          </Link>
        );
      })}
    </section>
  );
}
