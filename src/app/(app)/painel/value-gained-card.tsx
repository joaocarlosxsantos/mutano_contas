import Link from "next/link";
import {
  AlertCircle,
  ArrowUpRight,
  PiggyBank,
  Repeat,
  Sparkles,
  Target,
  TrendingDown,
  TrendingUp,
} from "lucide-react";
import { Card, CardHeader } from "@/components/ui/card";
import { SensitiveMoney } from "@/components/ui/money";
import type { Locale } from "@/lib/i18n/config";
import { getActivityDict } from "@/lib/i18n/dictionaries/activity";
import type { PerceivedValueHighlight, PerceivedValueSummary } from "@/lib/perceived-value";
import { cn } from "@/lib/cn";

function highlightMeta(
  highlight: PerceivedValueHighlight,
  locale: Locale,
  dict: ReturnType<typeof getActivityDict>,
) {
  switch (highlight.kind) {
    case "expense-saved":
      return {
        href: "/lancamentos",
        icon: TrendingDown,
        title: <>{dict["Você economizou "]}<SensitiveMoney cents={highlight.amountCents ?? 0} locale={locale} /></>,
        sub: `${highlight.percent ?? 0}%${dict[" vs. mês passado"]}`,
      };
    case "expense-on-track":
      return {
        href: "/lancamentos",
        icon: TrendingDown,
        title: dict["Gastos no mesmo patamar do mês passado"],
        sub: dict["Foco nos próximos dias mantém o equilíbrio"],
      };
    case "expense-above":
      return {
        href: "/lancamentos",
        icon: TrendingUp,
        title: `${dict["Gastos "]}${highlight.percent ?? 0}${dict["% acima do mês passado"]}`,
        sub: dict["Foco nos próximos dias mantém o equilíbrio"],
      };
    case "budgets-on-track": {
      const count = highlight.count ?? 0;
      const total = highlight.total ?? 0;
      return {
        href: "/orcamento",
        icon: Target,
        title: `${count}${dict[" de "]}${total}`,
        sub:
          count > 0
            ? dict["Categorias dentro do orçamento"]
            : dict["Revise os tetos para ajustar o mês"],
      };
    }
    case "price-hikes": {
      const count = highlight.count ?? 0;
      return {
        href: "/recorrentes",
        icon: AlertCircle,
        title: `${count} ${count === 1 ? dict["reajuste detectado"] : dict["reajustes detectados"]}`,
        sub:
          count === 1
            ? dict["Assinatura com variação de preço"]
            : dict["Assinaturas com variação de preço"],
      };
    }
    case "recurring-monitored": {
      const count = highlight.count ?? 0;
      return {
        href: "/recorrentes",
        icon: Repeat,
        title: `${count}`,
        sub:
          count === 1
            ? dict["Assinatura monitorada no mês"]
            : dict["Assinaturas monitoradas no mês"],
      };
    }
    case "emergency-reserve":
      return {
        href: "/metas",
        icon: PiggyBank,
        title: <SensitiveMoney cents={highlight.amountCents ?? 0} locale={locale} />,
        sub:
          typeof highlight.percent === "number"
            ? `${dict["Reserva de emergência"]} · ${highlight.percent}${dict["% da meta"]}`
            : dict["Reserva de emergência acumulada"],
      };
  }
}

const tileClasses: Record<PerceivedValueHighlight["tone"], string> = {
  positive: "border-[var(--line)] bg-[var(--surface)] hover:bg-[var(--in-soft)]/50",
  attention: "border-[var(--line)] bg-[var(--surface)] hover:bg-[var(--warn-soft)]/50",
  neutral: "border-[var(--line)] bg-[var(--surface)] hover:bg-[var(--surface-2)]/70",
};

const iconBadgeClasses: Record<PerceivedValueHighlight["tone"], string> = {
  positive: "bg-[var(--in-soft)] text-[var(--text-in)]",
  attention: "bg-[var(--warn-soft)] text-[var(--text-warn)]",
  neutral: "bg-[var(--surface-2)] text-[var(--text-muted)]",
};

const metricToneClasses: Record<PerceivedValueHighlight["tone"], string> = {
  positive: "text-[var(--text-in)]",
  attention: "text-[var(--text-warn)]",
  neutral: "text-[var(--text)]",
};

export function ValueGainedCard({
  summary,
  locale = "pt-BR",
  className,
}: {
  summary: PerceivedValueSummary;
  locale?: Locale;
  className?: string;
}) {
  if (!summary.hasHighlights) return null;

  const dict = getActivityDict(locale);

  return (
    <section
      className={cn("mt-4 min-w-0", className)}
      aria-label={dict["Valor ganho com o Mutano Contas"]}
    >
      <Card className="min-w-0 border-[var(--acento)]/20">
        <CardHeader
          title={
            <span className="inline-flex items-center gap-2">
              <Sparkles className="size-4 shrink-0 text-[var(--acento)]" aria-hidden="true" />
              <span>{dict["Valor ganho com o Mutano Contas"]}</span>
            </span>
          }
          subtitle={dict["Ganhos reais calculados com seus dados do mês."]}
        />

        <div className="grid min-w-0 grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {summary.highlights.map((highlight) => {
            const meta = highlightMeta(highlight, locale, dict);
            const Icon = meta.icon;
            return (
              <Link
                key={highlight.id}
                href={meta.href}
                className={cn(
                  "t-card-hover group flex min-h-11 min-w-0 flex-col justify-between gap-3 rounded-xl border p-3.5 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--acento)] sm:p-4",
                  tileClasses[highlight.tone],
                )}
              >
                <div className="flex items-start justify-between gap-2">
                  <span
                    className={cn(
                      "inline-flex size-8 shrink-0 items-center justify-center rounded-lg",
                      iconBadgeClasses[highlight.tone],
                    )}
                  >
                    <Icon className="size-4" aria-hidden="true" />
                  </span>
                  <ArrowUpRight
                    className="size-3.5 shrink-0 text-[var(--text-subtle)] transition-transform group-hover:translate-x-0.5 group-hover:-translate-y-0.5"
                    aria-hidden="true"
                  />
                </div>

                <div className="min-w-0">
                  <p
                    className={cn(
                      "tnum min-w-0 break-words text-base font-semibold leading-snug sm:text-lg",
                      metricToneClasses[highlight.tone],
                    )}
                  >
                    {meta.title}
                  </p>
                  <p className="tnum mt-1 min-w-0 break-words text-xs leading-snug text-[var(--text-muted)]">
                    {meta.sub}
                  </p>
                </div>
              </Link>
            );
          })}
        </div>
      </Card>
    </section>
  );
}
