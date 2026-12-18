import Link from "next/link";
import { AlertTriangle } from "lucide-react";
import { Progress } from "@/components/ui/progress";
import { SensitiveMoney } from "@/components/ui/money";
import { monthRefToParam, type MonthRef } from "@/lib/dates";
import type { BudgetOverview } from "@/server/queries";
import { cn } from "@/lib/cn";
import type { Locale } from "@/lib/i18n/config";
import { getActivityDict } from "@/lib/i18n/dictionaries/activity";

export function BudgetCard({
  overview,
  monthRef,
  className,
  locale = "pt-BR",
}: {
  overview: BudgetOverview;
  monthRef: MonthRef;
  className?: string;
  locale?: Locale;
}) {
  const dict = getActivityDict(locale);
  const href = `/orcamento?m=${monthRefToParam(monthRef)}`;
  const hasBudgets = overview.totalLimitCents > 0;

  if (!hasBudgets) {
    return (
      <section aria-label={dict["Orçamento do mês"]} className={cn("h-full", className)}>
        <div className="mb-3 flex items-baseline justify-between border-b border-[var(--line)] pb-2">
          <h2 className="text-[0.75rem] font-semibold tracking-normal text-[var(--text-muted)]">
            {dict["Orçamento do mês"]}
          </h2>
          <Link
            href={href}
            className="inline-flex min-h-11 items-center text-xs font-medium text-[var(--text-brand)] hover:underline"
          >
            {dict["Definir limites"]}
          </Link>
        </div>
        <p className="text-xs text-[var(--text-muted)] leading-relaxed py-2">
          {dict["Nenhum limite definido ainda. Defina tetos por categoria para acompanhar seus gastos no mês."]}
        </p>
      </section>
    );
  }

  const usage = (overview.budgetedSpentCents / overview.totalLimitCents) * 100;
  const color =
    usage > 100
      ? "var(--color-money-out)"
      : usage >= 80
        ? "var(--color-variable)"
        : "var(--color-money-in)";

  const atRisk = overview.rows
    .filter((r) => r.status === "estourou" || r.status === "atencao")
    .slice(0, 3);
  const expectedPacePct =
    overview.monthProgress > 0 && overview.monthProgress < 1
      ? Math.round(overview.monthProgress * 100)
      : undefined;

  return (
    <section aria-label={dict["Orçamento do mês"]} className={cn("h-full", className)}>
      <div className="mb-3 flex items-baseline justify-between border-b border-[var(--line)] pb-2">
        <h2 className="text-[0.75rem] font-semibold tracking-normal text-[var(--text-muted)]">
          {dict["Orçamento do mês"]}
        </h2>
        <Link
          href={href}
          className="inline-flex min-h-11 items-center text-xs font-medium text-[var(--text-brand)] hover:underline"
        >
          {dict["Gerenciar"]}
        </Link>
      </div>

      <div className="mb-2 flex items-baseline justify-between gap-3">
        <span className="tnum font-mono text-xl font-semibold tracking-tight text-[var(--text)]">
          <SensitiveMoney cents={overview.budgetedSpentCents} locale={locale} />
        </span>
        <span className="tnum font-mono text-xs text-[var(--text-muted)]">
          {dict["de "]}<SensitiveMoney cents={overview.totalLimitCents} locale={locale} />
        </span>
      </div>
      <Progress
        label={dict["Consumo do orçamento"]}
        value={usage}
        color={color}
        height={4}
        marker={expectedPacePct}
        markerLabel={
          expectedPacePct !== undefined
            ? dict["Ritmo esperado: {0}% do mês"].replace("{0}", String(expectedPacePct))
            : undefined
        }
      />
      {expectedPacePct !== undefined ? (
        <p className="mt-1.5 text-[0.6875rem] text-[var(--text-muted)]">
          {dict["Ritmo esperado: {0}% do mês"].replace("{0}", String(expectedPacePct))}
        </p>
      ) : null}

      {atRisk.length ? (
        <ul className="mt-3.5 space-y-2 text-xs" role="list">
          {atRisk.map((row) => (
            <li key={row.categoryId} className="flex items-center gap-2">
              <span className="size-1.5 shrink-0 rounded-full" style={{ background: row.color }} />
              <span className="truncate font-medium text-[var(--text)]">{row.name}</span>
              <span
                className="tnum font-mono ml-auto shrink-0 font-semibold"
                style={{
                  color: row.status === "estourou" ? "var(--text-out)" : "var(--text-warn)",
                }}
              >
                {row.usedPct}%
              </span>
            </li>
          ))}
        </ul>
      ) : (
        <p className="mt-3 text-xs text-[var(--text-muted)]">
          {dict["Nenhuma categoria perto do limite."]}
        </p>
      )}

      {overview.unbudgetedSpentCents > 0 ? (
        <p className="mt-3 flex items-center gap-1.5 text-xs text-[var(--text-muted)]">
          <AlertTriangle className="size-3 shrink-0 text-[var(--text-warn)]" />
          <span><SensitiveMoney cents={overview.unbudgetedSpentCents} locale={locale} />{dict[" em categorias sem limite."]}</span>
        </p>
      ) : null}
    </section>
  );
}
