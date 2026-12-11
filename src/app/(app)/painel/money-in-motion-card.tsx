import Link from "next/link";
import { CheckCircle2, Clock, CreditCard, Receipt } from "lucide-react";
import { Card, CardHeader } from "@/components/ui/card";
import { Money } from "@/components/ui/money";
import { Progress } from "@/components/ui/progress";
import type { Locale } from "@/lib/i18n/config";
import { getIntlLocale } from "@/lib/i18n/config";
import { getActivityDict } from "@/lib/i18n/dictionaries/activity";
import type { BillRow, CreditCardOverviewRow } from "@/server/queries";

export function MoneyInMotionCard({
  cards,
  bills,
  locale = "pt-BR",
  className,
}: {
  cards: CreditCardOverviewRow[];
  bills: BillRow[];
  locale?: Locale;
  className?: string;
}) {
  const dict = getActivityDict(locale);
  const intlLocale = getIntlLocale(locale);

  const sortedBills = [...bills]
    .sort((a, b) => {
      if (a.paid !== b.paid) return a.paid ? 1 : -1;
      return (a.dueDay ?? 31) - (b.dueDay ?? 31);
    })
    .slice(0, 5);

  return (
    <Card className={`min-w-0 ${className ?? ""}`}>
      <CardHeader
        title={dict["Contas, Cartões & Próximos Vencimentos"]}
        subtitle={dict["Limite dos cartões e situação das contas do mês."]}
        action={
          <Link
            href="/contas-a-pagar"
            className="inline-flex min-h-11 items-center text-[0.8125rem] font-medium text-brand-600 hover:underline dark:text-brand-300"
          >
            {dict["Ver vencimentos"]}
          </Link>
        }
      />

      <div className="space-y-5">
        <div>
          <div className="mb-2 flex items-center justify-between gap-2">
            <h3 className="flex items-center gap-1.5 text-xs font-semibold text-[var(--text-muted)]">
              <CreditCard className="size-3.5" aria-hidden="true" />
              {dict["Cartões de crédito"]}
            </h3>
            <Link
              href="/contas"
              className="text-xs font-medium text-brand-600 hover:underline dark:text-brand-300"
            >
              {dict["Ver contas"]}
            </Link>
          </div>

          {cards.length > 0 ? (
            <ul className="space-y-3">
              {cards.map((card) => {
                const limit = card.creditLimitCents ?? 0;
                const used = card.usedLimitCents ?? card.invoiceCents;
                const usedPct = limit > 0 ? Math.min(100, Math.round((used / limit) * 100)) : 0;

                return (
                  <li
                    key={card.id}
                    className="rounded-xl border border-[var(--border)] bg-[var(--surface-2)]/40 p-3"
                  >
                    <div className="flex min-w-0 items-baseline justify-between gap-3">
                      <div className="min-w-0">
                        <p className="truncate text-sm font-medium text-[var(--text)]">
                          {card.name}
                        </p>
                        {(card.closingDay || card.dueDay) && (
                          <p className="tnum muted mt-0.5 text-xs">
                            {card.closingDay ? `${dict["Fecha dia"]} ${card.closingDay}` : ""}
                            {card.closingDay && card.dueDay ? " · " : ""}
                            {card.dueDay ? `${dict["Vence dia"]} ${card.dueDay}` : ""}
                          </p>
                        )}
                      </div>
                      <div className="shrink-0 text-right">
                        <Money
                          cents={card.invoiceCents}
                          size="sm"
                          tone={card.invoiceCents > 0 ? "out" : undefined}
                          className="font-semibold"
                        />
                        <p className="muted text-[0.6875rem]">{dict["Fatura atual"]}</p>
                      </div>
                    </div>

                    {limit > 0 && (
                      <div className="mt-2.5">
                        <div className="tnum mb-1 flex items-baseline justify-between gap-2 text-[0.75rem] text-[var(--text-muted)]">
                          <span>
                            {dict["Limite usado:"]} {usedPct.toLocaleString(intlLocale)}%
                          </span>
                          <span>
                            <Money cents={used} size="sm" /> / <Money cents={limit} size="sm" />
                          </span>
                        </div>
                        <Progress
                          value={usedPct}
                          label={`${card.name}: ${dict["Limite usado"]} ${usedPct}%`}
                          color={usedPct >= 85 ? "var(--text-out)" : "var(--text-brand)"}
                          height={6}
                        />
                      </div>
                    )}
                  </li>
                );
              })}
            </ul>
          ) : (
            <p className="muted text-xs">{dict["Nenhum cartão de crédito cadastrado."]}</p>
          )}
        </div>

        <div className="border-t border-[var(--border)] pt-4">
          <h3 className="mb-2 flex items-center gap-1.5 text-xs font-semibold text-[var(--text-muted)]">
            <Receipt className="size-3.5" aria-hidden="true" />
            {dict["Próximas contas a pagar"]}
          </h3>

          {sortedBills.length > 0 ? (
            <ul className="divide-y divide-[var(--border)] text-[0.8125rem]">
              {sortedBills.map((bill) => (
                <li key={bill.id} className="flex min-w-0 items-center justify-between gap-3 py-2">
                  <div className="flex min-w-0 items-center gap-2">
                    {bill.paid ? (
                      <CheckCircle2
                        className="size-4 shrink-0 text-[var(--text-in)]"
                        aria-hidden="true"
                      />
                    ) : (
                      <Clock
                        className="size-4 shrink-0 text-[var(--text-warn)]"
                        aria-hidden="true"
                      />
                    )}
                    <div className="min-w-0">
                      <p className="truncate font-medium text-[var(--text)]">{bill.name}</p>
                      <p className="tnum muted text-xs">
                        {bill.dueDay ? `${dict["Dia"]} ${bill.dueDay}` : dict["Sem vencimento"]}
                        {" · "}
                        <span className={bill.paid ? "text-[var(--text-in)]" : "text-[var(--text-warn)]"}>
                          {bill.paid ? dict["Paga"] : dict["Pendente"]}
                        </span>
                      </p>
                    </div>
                  </div>
                  <Money
                    cents={bill.totalCents}
                    size="sm"
                    tone={!bill.paid && bill.totalCents > 0 ? "out" : undefined}
                    className="shrink-0 font-medium"
                  />
                </li>
              ))}
            </ul>
          ) : (
            <p className="muted text-xs">{dict["Nenhuma conta a pagar neste mês."]}</p>
          )}
        </div>
      </div>
    </Card>
  );
}
