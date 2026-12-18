"use client";

import { useId, useMemo, useState } from "react";
import { PiggyBank, Target, TrendingDown } from "lucide-react";
import { cn } from "@/lib/cn";
import { useLocale } from "@/lib/i18n/context";
import { translatePlanning } from "@/lib/i18n/dictionaries/planning";
import {
  computeMonthlyCutCents,
  getTranslatableCategories,
  translateSavingsImpact,
  type CutPreset,
  type TranslatableCategory,
  type TranslatableDebt,
  type TranslatableGoal,
} from "@/lib/savings-translator";
import { useHideValues } from "@/components/privacy-values";
import { Card, CardHeader } from "@/components/ui/card";
import { SensitiveMoney } from "@/components/ui/money";

export interface SavingsTranslatorCardProps {
  categories: TranslatableCategory[];
  goals: TranslatableGoal[];
  debts: TranslatableDebt[];
  baselineMonthlyCapacityCents: number;
  defaultPreset?: CutPreset;
  className?: string;
}

const PRESET_OPTIONS: Array<{ value: CutPreset; labelKey: "-10%" | "-20%" | "Mediana" }> = [
  { value: "10", labelKey: "-10%" },
  { value: "20", labelKey: "-20%" },
  { value: "median", labelKey: "Mediana" },
];

export function SavingsTranslatorCard({
  categories,
  goals,
  debts,
  baselineMonthlyCapacityCents,
  defaultPreset = "10",
  className,
}: SavingsTranslatorCardProps) {
  const locale = useLocale();
  const { hidden } = useHideValues();
  const selectId = useId();
  const t = (key: string, ...values: unknown[]) => translatePlanning(locale, key, ...values);

  const translatableCategories = useMemo(
    () => getTranslatableCategories(categories),
    [categories],
  );

  const [selectedCategoryId, setSelectedCategoryId] = useState<string>(
    () => translatableCategories[0]?.categoryId ?? "",
  );
  const [preset, setPreset] = useState<CutPreset>(defaultPreset);

  const activeCategory =
    translatableCategories.find((c) => c.categoryId === selectedCategoryId) ??
    translatableCategories[0] ??
    null;

  const cutResult = useMemo(
    () =>
      activeCategory
        ? computeMonthlyCutCents(activeCategory, preset)
        : { cutCents: 0, usedSuggestedMedian: false },
    [activeCategory, preset],
  );

  const impact = useMemo(
    () =>
      translateSavingsImpact({
        monthlyCutCents: cutResult.cutCents,
        baselineMonthlyCapacityCents,
        goals,
        debts,
      }),
    [cutResult.cutCents, baselineMonthlyCapacityCents, goals, debts],
  );

  if (!activeCategory || (!impact.goalImpact && !impact.debtImpact)) {
    return null;
  }

  function formatGoalHeadline() {
    if (!impact.goalImpact) return "";
    const { monthsBefore, monthsAfter, monthsSaved } = impact.goalImpact;

    if (monthsSaved !== null && monthsSaved > 0) {
      return monthsSaved === 1
        ? t("Antecipa em {0} mês", monthsSaved)
        : t("Antecipa em {0} meses", monthsSaved);
    }

    if (monthsBefore === null && monthsAfter !== null) {
      return monthsAfter === 1
        ? t("Atinge em {0} mês", monthsAfter)
        : t("Atinge em {0} meses", monthsAfter);
    }

    if (monthsAfter !== null && monthsAfter <= 1) {
      return t("Meta já atingida no mês");
    }

    if (monthsAfter !== null) {
      return t("Mantém o prazo de {0} meses", monthsAfter);
    }

    return t("Corte insuficiente para estimar o prazo");
  }

  function formatDebtMonths() {
    if (!impact.debtImpact) return "";
    const { monthsSaved } = impact.debtImpact;
    if (monthsSaved === null) {
      return t("Sem redução de prazo no limite simulado");
    }
    return monthsSaved === 1
      ? t("Reduz {0} mês", monthsSaved)
      : t("Reduz {0} meses", monthsSaved);
  }

  return (
    <Card className={cn("min-w-0", className)} data-privacy-hidden={hidden ? "true" : undefined}>
      <CardHeader
        title={t("E se eu cortar um pouco?")}
        subtitle={t(
          "Veja quanto um ajuste mensal em gastos variáveis acelera suas metas e reduz juros.",
        )}
      />

      <div className="space-y-3">
        <div className="space-y-2">
          <label htmlFor={selectId} className="block text-xs font-medium text-[var(--text-muted)]">
            {t("Categoria variável")}
          </label>
          <select
            id={selectId}
            aria-label={t("Categoria variável")}
            value={activeCategory.categoryId}
            onChange={(e) => setSelectedCategoryId(e.target.value)}
            className="min-h-11 w-full rounded-lg border border-[var(--line)] bg-[var(--surface)] px-3 text-sm font-medium text-[var(--text)] transition-colors focus:border-[var(--text-brand)] focus:outline-none"
          >
            {translatableCategories.map((cat) => (
              <option key={cat.categoryId} value={cat.categoryId}>
                {cat.name}
              </option>
            ))}
          </select>
        </div>

        <div className="space-y-1.5">
          <span className="block text-xs font-medium text-[var(--text-muted)]">
            {t("Quanto cortar")}
          </span>
          <div className="grid grid-cols-3 gap-2" role="group" aria-label={t("Quanto cortar")}>
            {PRESET_OPTIONS.map((option) => {
              const active = preset === option.value;
              return (
                <button
                  key={option.value}
                  type="button"
                  aria-pressed={active}
                  onClick={() => setPreset(option.value)}
                  className={cn(
                    "min-h-11 rounded-lg border px-2.5 text-xs font-semibold transition-colors",
                    active
                      ? "border-[var(--text-brand)] bg-[var(--surface-2)] text-[var(--text-brand)]"
                      : "border-[var(--line)] bg-[var(--surface)] text-[var(--text-muted)] hover:text-[var(--text)]",
                  )}
                >
                  {t(option.labelKey)}
                </button>
              );
            })}
          </div>
          {preset === "median" ? (
            <p className="text-[11px] text-[var(--text-muted)]">
              {cutResult.usedSuggestedMedian
                ? t("Ajuste pela mediana sugerida")
                : t("Sem mediana abaixo do gasto atual — simulando -15%")}
            </p>
          ) : null}
        </div>

        <div className="grid grid-cols-2 gap-2.5 rounded-xl border border-[var(--line)] bg-[var(--surface-2)] p-3">
          <div className="min-w-0">
            <p className="flex items-center gap-1.5 text-[11px] font-medium text-[var(--text-muted)]">
              <PiggyBank className="size-3.5 shrink-0" aria-hidden="true" />
              <span>{t("Corte mensal")}</span>
            </p>
            <p className="tnum mt-1 text-base font-semibold text-[var(--text)]">
              <SensitiveMoney cents={impact.monthlyCutCents} locale={locale} />
            </p>
          </div>
          <div className="min-w-0">
            <p className="text-[11px] font-medium text-[var(--text-muted)]">{t("Em 1 ano")}</p>
            <p className="tnum mt-1 text-base font-semibold text-[var(--text-in)]">
              <SensitiveMoney cents={impact.annualSavedCents} locale={locale} />
            </p>
          </div>
        </div>

        {impact.goalImpact ? (
          <div className="rounded-xl border border-[var(--line)] bg-[var(--surface)] p-3">
            <div className="flex items-center gap-1.5 text-xs font-semibold text-[var(--text)]">
              <Target className="size-3.5 shrink-0 text-[var(--text-brand)]" aria-hidden="true" />
              <span>{t("Metas")}</span>
              <span className="muted truncate font-normal">· {impact.goalImpact.goalName}</span>
            </div>
            <p className="mt-1 text-sm font-medium text-[var(--text-in)]">
              {formatGoalHeadline()}
            </p>
          </div>
        ) : null}

        {impact.debtImpact ? (
          <div className="rounded-xl border border-[var(--line)] bg-[var(--surface)] p-3">
            <div className="flex items-center justify-between gap-2 text-xs font-semibold text-[var(--text)]">
              <span className="flex items-center gap-1.5">
                <TrendingDown className="size-3.5 shrink-0 text-[var(--text-in)]" aria-hidden="true" />
                <span>{t("Dívidas")}</span>
              </span>
              <span className="muted truncate font-normal">
                {t("Prioridade: {0}", impact.debtImpact.topDebtName)}
              </span>
            </div>
            <div className="mt-1.5 flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
              {impact.debtImpact.enablesPayoff && impact.debtImpact.monthsAfter !== null ? (
                <span className="text-xs font-medium text-[var(--text-in)]">
                  {impact.debtImpact.monthsAfter === 1
                    ? t("Torna a quitação possível em {0} mês", impact.debtImpact.monthsAfter)
                    : t("Torna a quitação possível em {0} meses", impact.debtImpact.monthsAfter)}
                </span>
              ) : impact.debtImpact.afterImpossible ? (
                <span className="text-xs text-[var(--text-muted)]">
                  {t("Corte insuficiente para quitar os juros mensais")}
                </span>
              ) : (
                <>
                  <span className="text-xs text-[var(--text-muted)]">
                    {t("Economia em juros")}:{" "}
                    <strong className="tnum font-semibold text-[var(--text-in)]">
                      <SensitiveMoney cents={impact.debtImpact.interestSavedCents} locale={locale} />
                    </strong>
                  </span>
                  <span className="text-xs font-medium text-[var(--text)]">{formatDebtMonths()}</span>
                </>
              )}
            </div>
          </div>
        ) : null}
      </div>
    </Card>
  );
}
