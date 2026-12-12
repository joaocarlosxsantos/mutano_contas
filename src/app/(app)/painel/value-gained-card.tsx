import Link from "next/link";
import { AlertCircle, PiggyBank, Repeat, Sparkles, Target, TrendingDown, TrendingUp } from "lucide-react";
import { Card } from "@/components/ui/card";
import type { Locale } from "@/lib/i18n/config";
import { getActivityDict } from "@/lib/i18n/dictionaries/activity";
import { formatCents } from "@/lib/money";
import type { PerceivedValueHighlight, PerceivedValueSummary } from "@/lib/perceived-value";
import { cn } from "@/lib/cn";

function highlightMeta(highlight: PerceivedValueHighlight, locale: Locale, dict: ReturnType<typeof getActivityDict>) {
  switch (highlight.kind) {
    case "expense-saved":
      return {
        href: "/lancamentos",
        icon: TrendingDown,
        title: `${dict["Você economizou "]}${formatCents(highlight.amountCents ?? 0, locale)}`,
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
        sub: count > 0 ? dict["Orçamentos no limite"] : dict["Revise os tetos para ajustar o mês"],
      };
    }
    case "price-hikes":
      return {
        href: "/recorrentes",
        icon: AlertCircle,
        title: `${highlight.count ?? 0} ${dict["Reajustes detectados"].toLowerCase()}`,
        sub: `${highlight.count ?? 0}${dict[" assinatura(s) com variação de preço"]}`,
      };
    case "recurring-monitored":
      return {
        href: "/recorrentes",
        icon: Repeat,
        title: `${highlight.count ?? 0}`,
        sub: `${dict["Assinaturas monitoradas"]} · ${highlight.count ?? 0}${dict[" recorrente(s) acompanhada(s) no mês"]}`,
      };
    case "emergency-reserve":
      return {
        href: "/metas",
        icon: PiggyBank,
        title: formatCents(highlight.amountCents ?? 0, locale),
        sub:
          typeof highlight.percent === "number"
            ? `${dict["Reserva de emergência acumulada"]} · ${highlight.percent}${dict["% da meta"]}`
            : dict["Reserva de emergência acumulada"],
      };
  }
}

const toneClasses: Record<PerceivedValueHighlight["tone"], string> = {
  positive: "bg-[var(--in-soft)] text-[var(--text-in)]",
  attention: "bg-[var(--warn-soft)] text-[var(--text-warn)]",
  neutral: "bg-transparent text-[var(--text)]",
};

const iconToneClasses: Record<PerceivedValueHighlight["tone"], string> = {
  positive: "text-[var(--text-in)]",
  attention: "text-[var(--text-warn)]",
  neutral: "text-[var(--text-muted)]",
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
    <section className={cn("mt-4 min-w-0", className)} aria-label={dict["Valor ganho com o Mutano Contas"]}>
      <Card className="min-w-0 p-0 overflow-hidden">
        <div className="flex items-center justify-between gap-2 border-b border-[var(--border)] px-4 py-2.5 sm:px-5">
          <span className="inline-flex items-center gap-2 text-xs font-semibold text-[var(--text-muted)]">
            <Sparkles className="size-3.5 shrink-0 text-[var(--text-brand)]" aria-hidden="true" />
            <span>{dict["Valor ganho com o Mutano Contas"]}</span>
          </span>
        </div>

        <div className="grid min-w-0 grid-cols-1 divide-y divide-[var(--border)] sm:grid-cols-2 sm:divide-y-0 sm:divide-x lg:grid-cols-4">
          {summary.highlights.map((highlight) => {
            const meta = highlightMeta(highlight, locale, dict);
            const Icon = meta.icon;
            return (
              <Link
                key={highlight.id}
                href={meta.href}
                className={cn(
                  "flex min-h-11 min-w-0 flex-col justify-between gap-1 px-4 py-3 transition-colors hover:bg-[var(--surface-2)]/70 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[var(--acento)]",
                  toneClasses[highlight.tone],
                )}
              >
                <div className="flex items-start justify-between gap-2">
                  <span className="tnum min-w-0 break-words text-sm font-semibold leading-snug">
                    {meta.title}
                  </span>
                  <Icon className={cn("size-4 shrink-0 mt-0.5", iconToneClasses[highlight.tone])} aria-hidden="true" />
                </div>
                <p className="tnum text-xs leading-snug text-[var(--text-muted)]">
                  {highlight.kind === "budgets-on-track"
                    ? `${meta.sub}${highlight.count ? dict[" categorias dentro da meta"] : ""}`
                    : meta.sub}
                </p>
              </Link>
            );
          })}
        </div>
      </Card>
    </section>
  );
}
