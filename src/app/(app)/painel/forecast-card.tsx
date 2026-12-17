import { Card, CardHeader } from "@/components/ui/card";
import { Money, SensitiveMoney } from "@/components/ui/money";
import type { DashboardForecast } from "@/lib/dashboard-forecast";
import type { Locale } from "@/lib/i18n/config";
import { getActivityDict } from "@/lib/i18n/dictionaries/activity";

interface ForecastCardProps {
  forecast: DashboardForecast;
  monthName: string;
  className?: string;
  locale?: Locale;
}

export function ForecastCard({ forecast, monthName, className, locale = "pt-BR" }: ForecastCardProps) {
  const dict = getActivityDict(locale);
  const past = forecast.period === "past";
  const current = forecast.period === "current";
  const title = past ? dict["Fechamento do mês"] : current ? dict["Previsão de fim do mês"] : dict["Planejamento do mês"];
  const isNegative = forecast.projectedBalanceCents < 0;
  const cells = past ? [
    { label: dict["Receita realizada"], cents: forecast.realizedIncomeCents },
    { label: dict["Despesa realizada"], cents: forecast.realizedExpenseCents },
  ] : current ? [
    { label: dict["Saldo realizado no mês"], cents: forecast.realizedBalanceCents },
  ] : [
    { label: dict["A receber"], cents: forecast.receivableCents },
    { label: dict["A pagar"], cents: forecast.payableCents },
  ];

  return (
    <Card className={`flex h-full min-w-0 flex-col justify-between ${className ?? ""}`}>
      <div title={!past ? dict["A receber considera a renda mensal cadastrada ainda não recebida e as entradas previstas, sem duplicar valores. Resultado do mês, sem saldo inicial das contas."] : undefined}>
        <CardHeader
          title={title}
          subtitle={
            past
              ? `${dict["Entradas e saídas realizadas em "]}${monthName}.`
              : current
                ? `${dict["Resultado de caixa estimado para "]}${monthName}.`
                : `${dict["Entradas e saídas previstas para "]}${monthName}${dict[", sem estimativa por média."]}`
          }
        />

        {!forecast.hasData ? (
          <p className="text-sm text-[var(--text-muted)]">
            {past
              ? dict["Sem movimentações realizadas neste mês. Nenhum resultado estimado."]
              : dict["Sem movimentações ou recorrências previstas neste mês. Nenhum resultado estimado."]}
          </p>
        ) : (
          <div className="space-y-4">
            <div className="min-w-0">
              <p className="text-xs font-medium text-[var(--text-muted)]">
                {past ? dict["Resultado realizado"] : current ? dict["Resultado estimado"] : dict["Resultado previsto"]}
              </p>
              <div className="mt-1">
                <Money
                  cents={forecast.projectedBalanceCents}
                  tone={isNegative ? "out" : undefined}
                  size="lg"
                  className="text-2xl font-semibold"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 gap-2 rounded-[var(--radius-sm)] bg-[var(--surface-2)]/60 p-3 sm:grid-cols-2 sm:gap-4">
              {cells.map((cell) => (
                <div key={cell.label} className="min-w-0">
                  <p className="text-xs font-medium text-[var(--text-muted)]">{cell.label}</p>
                  <div className="mt-0.5">
                    <Money cents={cell.cents} size="sm" className="font-semibold" />
                  </div>
                </div>
              ))}
              {current && (
                <div className="min-w-0">
                  <p className="text-xs font-medium text-[var(--text-muted)]">{dict["A receber / a pagar"]}</p>
                  <div className="tnum mt-0.5 flex flex-wrap gap-x-3 text-xs font-medium">
                    <span className="text-[var(--text-in)]"><SensitiveMoney cents={forecast.receivableCents} prefix="+ " locale={locale} /></span>
                    <span className="text-[var(--text-out)]"><SensitiveMoney cents={forecast.payableCents} prefix="− " locale={locale} /></span>
                  </div>
                </div>
              )}
            </div>
          </div>
        )}
      </div>

      {forecast.hasData && current && (
        <p className="tnum mt-4 border-t border-[var(--border)] pt-3 text-xs text-[var(--text-muted)]">
          {forecast.daysRemaining} {forecast.daysRemaining === 1 ? dict["dia restante"] : dict["dias restantes"]} · {dict["Ritmo:"]}{" "}
          <SensitiveMoney cents={forecast.dailyAvgCents} suffix={dict["/dia"]} locale={locale} />
        </p>
      )}
    </Card>
  );
}
