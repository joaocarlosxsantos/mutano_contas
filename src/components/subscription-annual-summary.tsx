"use client";

import { useLocale } from "@/lib/i18n/context";
import { getComponentsTranslator } from "@/lib/i18n/dictionaries/components";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { Card, CardHeader } from "@/components/ui/card";
import { annualSubscriptionCents } from "@/lib/insight-metrics";
import { formatCents } from "@/lib/money";
import type { DetectedSubscription } from "@/lib/subscriptions";

export function SubscriptionAnnualSummary({ subscriptions }: { subscriptions: DetectedSubscription[] }) {
  const locale = useLocale();
  const t = getComponentsTranslator(locale);
  const pathname = usePathname();

  if (!subscriptions.length) return null;
  const total = subscriptions.reduce((sum, sub) => sum + annualSubscriptionCents(sub.currentAmountCents, sub.cadence), 0);
  const increases = subscriptions.filter(sub => sub.hasPriceIncrease && (sub.priceIncreaseCents ?? 0) > 0);
  return (
    <Card className="mb-4 min-w-0">
      <CardHeader title={t("Custo anual de assinaturas")} subtitle={t("Estimativa com base nas cobranças detectadas, mensais e anuais.")} />
      <p className="text-sm">{t("Você gasta")} <strong className="tnum">{formatCents(total, locale)}{t("/ano")}</strong>  {t("em assinaturas.")}</p>
      {increases.length > 0 && (
        <ul className="mt-3 space-y-2 text-xs">
          {increases.map(sub => <li key={sub.normalizedName} className="flex flex-wrap items-center gap-2">
            <span className="break-words font-medium">{sub.name}</span>
            <span className="rounded-md bg-[var(--out-soft)] px-2 py-1 text-[var(--text-out)]">
              {t("Aumento: +")}{formatCents(annualSubscriptionCents(sub.priceIncreaseCents!, sub.cadence), locale)}{t("/ano")}</span>
          </li>)}
        </ul>
      )}
      {pathname === "/recorrentes" ? (
        <button
          type="button"
          onClick={() => {
            const el = document.getElementById("assinaturas");
            el?.scrollIntoView({ behavior: "smooth", block: "start" });
            el?.focus({ preventScroll: true });
          }}
          className="mt-2 inline-flex min-h-11 cursor-pointer items-center text-xs underline underline-offset-4 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--accent)]"
        >
          {t("Revisar assinaturas")}
        </button>
      ) : (
        <Link href="/recorrentes#assinaturas" className="mt-2 inline-flex min-h-11 items-center text-xs underline underline-offset-4">
          {t("Revisar assinaturas")}
        </Link>
      )}
    </Card>
  );
}
