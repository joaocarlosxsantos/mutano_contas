import { Card, CardHeader } from "@/components/ui/card";
import { Money, SensitiveMoney } from "@/components/ui/money";
import type { DailyBudgetResult } from "@/lib/daily-budget";
import type { Locale } from "@/lib/i18n/config";
import { getActivityDict } from "@/lib/i18n/dictionaries/activity";

export function DailyBudgetCard({
  dailyBudget,
  spentTodayCents,
  historyDays,
  availableBalanceCents,
  reservedCommitmentsCents,
  pendingBillsCount,
  className,
  locale = "pt-BR",
}: {
  dailyBudget: DailyBudgetResult;
  spentTodayCents: number;
  historyDays: number;
  availableBalanceCents?: number | null;
  reservedCommitmentsCents?: number;
  pendingBillsCount?: number;
  className?: string;
  locale?: Locale;
}) {
  const dict = getActivityDict(locale);

  return (
    <Card className={`flex h-full min-w-0 flex-col justify-between ${className ?? ""}`}>
      <div title={dict["Cota estimada para gastos variáveis, ponderada pelo dia da semana e pela renda prevista, após reservar compromissos do mês."]}>
        <CardHeader title={dict["Quanto posso gastar hoje?"]} />

        <div className="min-w-0">
          <p className="muted text-xs">{dict["Restante hoje"]}</p>
          <div className="mt-1">
            <Money
              cents={dailyBudget.remainingTodayCents}
              size="lg"
              tone={dailyBudget.status === "exceeded" ? "out" : undefined}
              className="text-2xl font-semibold"
            />
          </div>
        </div>

        <dl className="mt-4 grid grid-cols-2 gap-3 border-t border-[var(--border)] pt-3">
          <div className="min-w-0">
            <dt className="muted text-xs">{dict["Cota segura de hoje"]}</dt>
            <dd className="mt-0.5"><Money cents={dailyBudget.dailyAllowanceCents} size="sm" className="font-medium" /></dd>
          </div>
          <div className="min-w-0">
            <dt className="muted text-xs">{dict["Já gasto hoje"]}</dt>
            <dd className="mt-0.5"><Money cents={spentTodayCents} size="sm" className="font-medium" /></dd>
          </div>
        </dl>
      </div>

      <div className="mt-4 border-t border-[var(--border)] pt-3">
        <p className="tnum flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-[var(--text-muted)]">
          {availableBalanceCents !== null && availableBalanceCents !== undefined && (
            <span>
              {dict["Saldo:"]}{" "}
              <strong className="font-medium text-[var(--text)]"><SensitiveMoney cents={availableBalanceCents} locale={locale} /></strong>
            </span>
          )}
          {reservedCommitmentsCents !== undefined && (
            <span>
              {dict["Reservado:"]}{" "}
              <strong className="font-medium text-[var(--text)]"><SensitiveMoney cents={reservedCommitmentsCents} locale={locale} /></strong>
            </span>
          )}
          <span>
            {dict["Ciclo:"]}{" "}
            <strong className="font-medium text-[var(--text)]">
              {dailyBudget.daysRemainingWithToday} {dailyBudget.daysRemainingWithToday === 1 ? dict["dia"] : dict["dias"]}
            </strong>
          </span>
        </p>
        {dailyBudget.remainingTodayCents === 0 && (
          <p className="mt-1.5 text-xs text-[var(--text-out)]">{dict["Sem margem para novos gastos variáveis hoje."]}</p>
        )}
        {reservedCommitmentsCents && reservedCommitmentsCents > 0 && pendingBillsCount && pendingBillsCount > 0 ? (
          <p className="muted mt-1.5 text-xs">
            {(pendingBillsCount === 1
              ? dict["Inclui {0} conta pendente"]
              : dict["Inclui {0} contas pendentes"]
            ).replace("{0}", String(pendingBillsCount))}
          </p>
        ) : null}
        {historyDays < 14 && (
          <p className="muted mt-1.5 text-xs">{dict["Histórico curto (menos de 14 dias). Use esta estimativa com cuidado."]}</p>
        )}
      </div>
    </Card>
  );
}
