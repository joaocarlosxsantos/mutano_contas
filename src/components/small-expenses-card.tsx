"use client";

import Link from "next/link";
import { useState } from "react";
import { ChevronDown, ArrowUpRight, ArrowDownRight, Minus } from "lucide-react";
import type { MerchantInsightsSummary } from "@/lib/merchant-insights";
import { cn } from "@/lib/cn";
import { formatDayMonth } from "@/lib/dates";
import { useLocale } from "@/lib/i18n/context";
import { getComponentsTranslator } from "@/lib/i18n/dictionaries/components";
import { Card, CardHeader } from "@/components/ui/card";
import { SensitiveMoney } from "@/components/ui/money";

function formatDeltaLabel(deltaPct: number): string {
  const sign = deltaPct > 0 ? "+" : deltaPct < 0 ? "-" : "";
  return `${sign}${Math.abs(deltaPct)}%`;
}

function DeltaBadge({
  deltaPct,
  suffix,
}: {
  deltaPct: number | null;
  suffix?: string;
}) {
  if (deltaPct === null) return null;

  const toneClass =
    deltaPct > 0
      ? "text-[var(--text-out)]"
      : deltaPct < 0
        ? "text-[var(--text-in)]"
        : "text-[var(--text-muted)]";

  return (
    <span className={cn("inline-flex items-center gap-1 text-xs font-medium", toneClass)}>
      {deltaPct > 0 ? (
        <ArrowUpRight className="size-3.5 shrink-0" aria-hidden="true" />
      ) : deltaPct < 0 ? (
        <ArrowDownRight className="size-3.5 shrink-0" aria-hidden="true" />
      ) : (
        <Minus className="size-3.5 shrink-0" aria-hidden="true" />
      )}
      <span className="tnum">
        {formatDeltaLabel(deltaPct)}
        {suffix ? ` ${suffix}` : ""}
      </span>
    </span>
  );
}

export function SmallExpensesCard({
  data,
  defaultExpandedKey,
  className,
}: {
  data: MerchantInsightsSummary;
  defaultExpandedKey?: string;
  className?: string;
}) {
  const locale = useLocale();
  const t = getComponentsTranslator(locale);
  const [expanded, setExpanded] = useState<Record<string, boolean>>(() =>
    defaultExpandedKey ? { [defaultExpandedKey]: true } : {},
  );

  if (data.smallExpensesCount === 0 && data.topMerchants.length === 0) {
    return null;
  }

  function toggleMerchant(key: string) {
    setExpanded((prev) => ({ ...prev, [key]: !prev[key] }));
  }

  return (
    <Card className={cn("min-w-0", className)}>
      <CardHeader
        title={t("Pequenos gastos e hábitos frequentes")}
        subtitle={t("Compras pontuais de até R$ 50 e estabelecimentos repetidos no mês.")}
      />

      {data.smallExpensesCount > 0 ? (
        <div className="rounded-xl border border-[var(--line)] bg-[var(--surface-2)] p-3.5">
          <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
            <div className="min-w-0">
              <p className="text-xs font-medium text-[var(--text-muted)]">
                {t("Compras até R$ 50")}
              </p>
              <p className="tnum mt-1 text-xl font-semibold tracking-tight text-[var(--text)]">
                <SensitiveMoney cents={data.smallExpensesTotalCents} locale={locale} />
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-[var(--text-muted)] sm:justify-end">
              <span className="inline-flex items-center rounded-md border border-[var(--line)] bg-[var(--surface)] px-2 py-0.5 font-medium text-[var(--text)]">
                {t("{count} compra(s)", { count: data.smallExpensesCount })}
              </span>
              {data.smallExpensesVariableSharePct !== null ? (
                <span className="tnum">
                  {t("{pct}% do gasto variável", {
                    pct: data.smallExpensesVariableSharePct,
                  })}
                </span>
              ) : null}
              {data.smallExpensesDeltaPct !== null ? (
                <DeltaBadge
                  deltaPct={data.smallExpensesDeltaPct}
                  suffix={t("{delta} vs. mês anterior", { delta: "" }).trim()}
                />
              ) : null}
            </div>
          </div>
        </div>
      ) : null}

      {data.topMerchants.length > 0 ? (
        <div className={cn(data.smallExpensesCount > 0 && "mt-4")}>
          <p className="mb-2 text-xs font-medium text-[var(--text-muted)]">
            {t("Estabelecimentos mais frequentes")}
          </p>
          <ul className="divide-y divide-[var(--line)] rounded-xl border border-[var(--line)] bg-[var(--surface-2)] px-3.5">
            {data.topMerchants.map((merchant) => {
              const isOpen = Boolean(expanded[merchant.key]);
              const samplesId = `merchant-samples-${merchant.key.replace(/[^a-zA-Z0-9_-]/g, "_")}`;

              return (
                <li key={merchant.key} className="py-3">
                  <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="break-words text-sm font-medium text-[var(--text)] [overflow-wrap:anywhere]">
                          {merchant.displayName}
                        </span>
                        <span className="tnum inline-flex items-center rounded-md border border-[var(--line)] bg-[var(--surface)] px-1.5 py-0.5 text-[11px] font-medium text-[var(--text-muted)]">
                          {merchant.count}x
                        </span>
                      </div>
                      <p className="mt-0.5 text-xs text-[var(--text-muted)]">
                        {t("Média:")}{" "}
                        <span className="tnum font-medium text-[var(--text)]">
                          <SensitiveMoney cents={merchant.avgTicketCents} locale={locale} />
                        </span>
                      </p>
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 sm:justify-end">
                      <DeltaBadge deltaPct={merchant.deltaPct} />
                      <span className="tnum text-sm font-semibold text-[var(--text)]">
                        <SensitiveMoney cents={merchant.totalCents} locale={locale} />
                      </span>
                    </div>
                  </div>

                  <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
                    <button
                      type="button"
                      aria-expanded={isOpen}
                      aria-controls={samplesId}
                      onClick={() => toggleMerchant(merchant.key)}
                      className="inline-flex min-h-11 cursor-pointer items-center gap-1.5 rounded-lg px-2 text-xs font-medium text-[var(--text-muted)] transition-colors hover:text-[var(--text)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--acento)]"
                    >
                      <span>
                        {isOpen ? t("Ocultar lançamentos") : t("Ver últimos lançamentos")}
                      </span>
                      <ChevronDown
                        className={cn(
                          "size-3.5 shrink-0 transition-transform",
                          isOpen && "rotate-180",
                        )}
                        aria-hidden="true"
                      />
                    </button>

                    <Link
                      href={`/lancamentos?q=${encodeURIComponent(merchant.searchQuery)}`}
                      className="inline-flex min-h-11 items-center px-2 text-xs font-medium text-[var(--text-info)] hover:underline"
                    >
                      {t("Ver no extrato")}
                    </Link>
                  </div>

                  {isOpen && merchant.sampleTransactions.length > 0 ? (
                    <ul
                      id={samplesId}
                      className="mt-2 divide-y divide-[var(--line)] rounded-lg border border-[var(--line)] bg-[var(--surface)] px-3"
                    >
                      {merchant.sampleTransactions.map((tx) => (
                        <li
                          key={tx.id}
                          className="flex items-center justify-between gap-3 py-2 text-xs"
                        >
                          <div className="min-w-0 flex-1">
                            <span className="muted mr-2">{formatDayMonth(tx.date, locale)}</span>
                            <span className="break-words text-[var(--text)] [overflow-wrap:anywhere]">
                              {tx.description}
                            </span>
                          </div>
                          <span className="tnum shrink-0 font-medium text-[var(--text)]">
                            <SensitiveMoney cents={tx.amountCents} locale={locale} />
                          </span>
                        </li>
                      ))}
                    </ul>
                  ) : null}
                </li>
              );
            })}
          </ul>
        </div>
      ) : null}
    </Card>
  );
}
