"use client";

import { translatePlanning } from "@/lib/i18n/dictionaries/planning";
import { useLocale } from "@/lib/i18n/context";
import { useState, useTransition } from "react";
import { AlertTriangle, Check, Sparkles, TrendingUp } from "lucide-react";
import { applyAllBudgetSuggestions, applyBudgetSuggestion, setBudget, toggleBudgetRollover } from "@/server/actions/budgets";
import { Progress } from "@/components/ui/progress";
import { Button } from "@/components/ui/button";
import { Hint } from "@/components/ui/hint";
import { useConfirm } from "@/components/ui/confirm-dialog";
import { formatCents, formatCentsPlain } from "@/lib/money";
import { SensitiveMoney } from "@/components/ui/money";
import { computeBudgetPacing } from "@/lib/budget-pacing";
import { translateServer } from "@/lib/i18n/dictionaries/server";
import { cn } from "@/lib/cn";
import type { BudgetRow, BudgetStatus } from "@/server/queries";
import type { MonthRef } from "@/lib/dates";

/** Cor da barra — marca, mínimo de 3:1. */
const STATUS_COLOR: Record<BudgetStatus, string> = {
  ok: "var(--color-money-in)",
  atencao: "var(--color-variable)",
  estourou: "var(--color-money-out)",
  "sem-limite": "var(--text-muted)",
};

/** Mesma semântica, escurecida para uso em texto (mínimo de 4.5:1). */
const STATUS_TEXT: Record<BudgetStatus, string> = {
  ok: "var(--text-in)",
  atencao: "var(--text-warn)",
  estourou: "var(--text-out)",
  "sem-limite": "var(--text-muted)",
};

export function BudgetList({
  rows,
  monthRef,
  monthProgress = 0,
}: {
  rows: BudgetRow[];
  monthRef: MonthRef;
  monthProgress?: number;
}) {
  const locale = useLocale();
  const confirm = useConfirm();
  const [applyingAll, startTransition] = useTransition();
  const [actionError, setActionError] = useState<string | null>(null);

  if (!rows.length) {
    return (
      <p className="muted px-5 py-10 text-center text-[0.8125rem]">
        {translatePlanning(locale, "Nenhuma categoria de gasto com movimento ou limite neste mês.")} </p>
    );
  }

  const rowsWithSuggestion = rows.filter(
    (r) =>
      r.suggestedLimitCents !== null &&
      r.suggestedLimitCents !== undefined &&
      r.suggestedLimitCents > 0,
  );

  async function handleApplyAll() {
    if (!rowsWithSuggestion.length) return;
    const willOverwrite = rowsWithSuggestion.filter(
      (r) => r.limitCents !== null && r.limitCents !== r.suggestedLimitCents,
    );

    const ok = await confirm({
      title: translatePlanning(locale, "Aplicar todas as sugestões?"),
      description:
        willOverwrite.length > 0
          ? translatePlanning(locale, "Deseja aplicar as sugestões em {0} categoria(s)? {1} categoria(s) já possuem limite definido e serão atualizadas.", rowsWithSuggestion.length, willOverwrite.length)
          : translatePlanning(locale, "Deseja definir o limite sugerido para as {0} categoria(s)?", rowsWithSuggestion.length),
      confirmLabel: translatePlanning(locale, "Aplicar todas"),
    });

    if (!ok) return;

    setActionError(null);
    startTransition(async () => {
      try {
        const result = (await applyAllBudgetSuggestions(
          monthRef,
          rowsWithSuggestion.map((r) => ({
            categoryId: r.categoryId,
            limitCents: r.suggestedLimitCents!,
          })),
        )) as { error?: string } | void;
        if (result?.error) {
          setActionError(result.error);
        }
      } catch {
        setActionError(translatePlanning(locale, "Não foi possível aplicar as sugestões. Tente novamente."));
      }
    });
  }

  return (
    <div>
      {rowsWithSuggestion.length > 0 ? (
        <div className="flex flex-wrap items-center justify-between gap-3 border-b bg-[var(--surface-2)]/40 px-4 py-2.5 sm:px-5">
          <div className="flex items-center gap-2 text-xs text-[var(--text-muted)]">
            <Sparkles className="size-3.5 text-[var(--color-brand)]" aria-hidden="true" />
            <span>{translatePlanning(locale, "Sugestões calculadas com base na média dos últimos 3 meses fechados.")}</span>
          </div>
          <Button
            size="sm"
            variant="outline"
            disabled={applyingAll}
            onClick={handleApplyAll}
            className="min-h-9 text-xs font-medium"
          >
            {applyingAll ? translatePlanning(locale, "Aplicando...") : translatePlanning(locale, "Aplicar todas ({0})", rowsWithSuggestion.length)}
          </Button>
        </div>
      ) : null}

      {actionError ? (
        <div role="alert" className="px-4 py-2.5 sm:px-5">
          <Hint tone="warn" className="flex items-center justify-between gap-2">
            <span>{actionError}</span>
            <button
              type="button"
              onClick={() => setActionError(null)}
              className="ml-auto min-h-11 min-w-11 shrink-0 cursor-pointer text-xs font-medium hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--acento)]"
            >
              {translatePlanning(locale, "Fechar")}
            </button>
          </Hint>
        </div>
      ) : null}

      <ul className="space-y-3 sm:space-y-0 sm:divide-y 2xl:grid 2xl:grid-cols-2 2xl:gap-x-6 2xl:divide-y-0 2xl:[&>li]:border-b">
        {rows.map((row) => (
          <Row key={row.categoryId} row={row} monthRef={monthRef} monthProgress={monthProgress} />
        ))}
      </ul>
    </div>
  );
}

function Row({
  row,
  monthRef,
  monthProgress,
}: {
  row: BudgetRow;
  monthRef: MonthRef;
  monthProgress: number;
}) {
  const locale = useLocale();
  const confirm = useConfirm();
  const serverValue = row.limitCents === null ? "" : formatCentsPlain(row.limitCents, locale);

  const [value, setValue] = useState(serverValue);
  const [syncedWith, setSyncedWith] = useState(serverValue);
  const [pending, start] = useTransition();
  const [saved, setSaved] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);

  // O limite pode mudar por fora deste input (sugerir pelo histórico, copiar do
  // mês anterior, troca de mês). Quando isso acontece, o campo acompanha.
  if (serverValue !== syncedWith) {
    setSyncedWith(serverValue);
    setValue(serverValue);
  }

  const color = STATUS_COLOR[row.status];
  const textColor = STATUS_TEXT[row.status];

  function save() {
    if (value.trim() === serverValue.trim()) return;

    setActionError(null);
    start(async () => {
      try {
        const result = (await setBudget({
          categoryId: row.categoryId,
          year: monthRef.year,
          month: monthRef.month,
          amount: value.trim() || "0",
        })) as { error?: string } | void;
        if (result?.error) {
          setActionError(result.error);
          return;
        }
        setSaved(true);
        setTimeout(() => setSaved(false), 1600);
      } catch {
        setActionError(translatePlanning(locale, "Não foi possível salvar o limite. Tente novamente."));
      }
    });
  }

  async function handleApplySuggestion() {
    if (!row.suggestedLimitCents) return;
    if (row.limitCents !== null && row.limitCents !== row.suggestedLimitCents) {
      const ok = await confirm({
        title: translatePlanning(locale, "Substituir limite de {0}?", row.name),
        description: translatePlanning(locale, "O limite atual é {0}. Deseja substituir pela sugestão de {1} ({2})?", formatCents(row.limitCents, locale), formatCents(row.suggestedLimitCents, locale), row.suggestionLabel),
        confirmLabel: translatePlanning(locale, "Substituir limite"),
      });
      if (!ok) return;
    }

    setActionError(null);
    start(async () => {
      try {
        const result = (await applyBudgetSuggestion({
          categoryId: row.categoryId,
          year: monthRef.year,
          month: monthRef.month,
          limitCents: row.suggestedLimitCents!,
        })) as { error?: string } | void;
        if (result?.error) {
          setActionError(result.error);
          return;
        }
        setSaved(true);
        setTimeout(() => setSaved(false), 1600);
      } catch {
        setActionError(translatePlanning(locale, "Não foi possível aplicar a sugestão. Tente novamente."));
      }
    });
  }

  async function handleToggleRollover() {
    if (row.limitCents === null) return;
    setActionError(null);
    start(async () => {
      try {
        const result = (await toggleBudgetRollover({
          categoryId: row.categoryId,
          year: monthRef.year,
          month: monthRef.month,
          rollover: !row.rollover,
        })) as { error?: string } | void;
        if (result?.error) {
          setActionError(result.error);
        }
      } catch {
        setActionError(translatePlanning(locale, "Não foi possível atualizar o rollover. Tente novamente."));
      }
    });
  }

  const projetaEstouro =
    row.limitCents !== null && row.status !== "estourou" && row.projectedCents > row.effectiveLimitCents;

  const hasSuggestion = Boolean(row.suggestedLimitCents && row.suggestedLimitCents > 0);
  const pacing =
    row.limitCents !== null
      ? computeBudgetPacing({
          year: monthRef.year,
          month: monthRef.month,
          monthProgress,
          limitCents: row.effectiveLimitCents,
          spentCents: row.spentCents,
          nature: row.nature,
        })
      : null;

  return (
    <li
      className={cn(
        "min-w-0 rounded-xl border bg-[var(--surface)] px-3 py-3 transition-opacity sm:rounded-none sm:border-0 sm:bg-transparent sm:px-5 sm:py-4",
        pending && "opacity-50",
      )}
    >
      <div className="mb-2.5 grid min-w-0 grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-x-3 gap-y-2">
        <span className="size-2.5 shrink-0 rounded-full" style={{ background: row.color }} />
        <span title={row.name} className="min-w-0 truncate text-[0.875rem] font-medium">
          {row.name}
        </span>
        {row.nature === "FIXED" ? (
          <span className="muted rounded-md bg-[var(--surface-2)] px-1.5 py-0.5 text-xs font-medium ring-1 ring-[var(--border)] ring-inset">
            {translatePlanning(locale, "fixo")} </span>
        ) : null}

        <div className="col-span-3 flex min-w-0 flex-wrap items-center gap-2">
          <span className="tnum w-full break-all text-[0.875rem] font-semibold sm:w-auto">
            <SensitiveMoney cents={row.spentCents} locale={locale} />
          </span>
          <span className="muted text-[0.8125rem]">{translatePlanning(locale, "de")}</span>
          <div className="relative min-w-0 flex-1 sm:ml-auto sm:flex-none">
            <span className="muted pointer-events-none absolute top-1/2 left-2.5 -translate-y-1/2 text-xs">
              R$
            </span>
            <input
              value={value}
              onChange={(e) => setValue(e.target.value)}
              onBlur={save}
              onKeyDown={(e) => {
                if (e.key === "Enter") e.currentTarget.blur();
              }}
              inputMode="decimal"
              placeholder={translatePlanning(locale, "sem limite")}
              aria-label={translatePlanning(locale, "Limite mensal de {0}", row.name)}
              className="input-base tnum min-h-12 min-w-0 max-w-full w-full py-0 pl-8 text-right text-base! sm:w-40"
            />
          </div>
          <span className="w-4 shrink-0">
            {saved ? <Check className="size-4 text-[var(--text-in)]" /> : null}
          </span>
        </div>
      </div>

      {hasSuggestion ? (
        <div className="mb-2.5 flex min-w-0 flex-wrap items-center justify-between gap-2 rounded-lg bg-[var(--surface-2)]/60 px-2.5 py-1.5 text-xs">
          <span className="text-[var(--text-muted)]">
            {translatePlanning(locale, "sugerido")}{" "}
            <strong className="font-semibold text-[var(--foreground)]">
              <SensitiveMoney cents={row.suggestedLimitCents!} locale={locale} />
            </strong>{" "}
            <span className="text-[0.6875rem] text-[var(--text-muted)]">
              ({translateServer(locale, row.suggestionLabel ?? "")})
            </span>
          </span>
          <button
            type="button"
            disabled={pending}
            onClick={handleApplySuggestion}
            className="inline-flex min-h-7 items-center rounded px-2 py-0.5 text-xs font-medium text-[var(--text-brand)] hover:bg-[var(--surface-3)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)] disabled:opacity-50 cursor-pointer"
          >
            {translatePlanning(locale, "Aplicar sugestão")} </button>
        </div>
      ) : null}

      {row.limitCents !== null && pacing ? (
        <>
          <Progress
            label={translatePlanning(locale, "{0}: {1}% do limite", row.name, row.usedPct)}
            value={row.usedPct}
            color={color}
            height={7}
            marker={pacing.isCurrentMonth ? pacing.expectedPct : undefined}
            markerLabel={
              pacing.isCurrentMonth
                ? translatePlanning(locale, "Ritmo esperado do mês ({0}%)", pacing.expectedPct)
                : undefined
            }
          />
          <div className="mt-2 flex min-w-0 flex-wrap items-center gap-x-4 gap-y-1 text-xs [overflow-wrap:anywhere]">
            <span className="tnum font-medium" style={{ color: textColor }}>
              {row.usedPct}{translatePlanning(locale, "% do limite")} </span>
            <span className="muted tnum">
              {(() => {
                const [before, after] = translatePlanning(
                  locale,
                  row.remainingCents >= 0 ? "ainda cabem {0}" : "passou {0}",
                ).split("{0}");
                return (
                  <>
                    {before}
                    <SensitiveMoney cents={Math.abs(row.remainingCents)} locale={locale} />
                    {after}
                  </>
                );
              })()}
            </span>
            {pacing.isCurrentMonth && pacing.dailyCapCents > 0 ? (() => {
              const [before, after] = translatePlanning(locale, "até {0}/dia").split("{0}");
              return (
                <span className="muted tnum">
                  {before}
                  <SensitiveMoney cents={pacing.dailyCapCents} locale={locale} />
                  {after}
                </span>
              );
            })() : null}
            {pacing.isAheadOfPace && row.status === "ok" ? (
              <span className="inline-flex items-center gap-1 font-medium text-[var(--text-warn)]">
                {translatePlanning(locale, "Ritmo acelerado")}
              </span>
            ) : null}
            {projetaEstouro ? (
              <span className="ml-auto inline-flex items-center gap-1.5 text-[var(--text-warn)]">
                <TrendingUp className="size-3.5" />
                {translatePlanning(locale, "No ritmo atual fecha em")}{" "}
                <SensitiveMoney cents={row.projectedCents} locale={locale} />
              </span>
            ) : null}
            {row.status === "estourou" ? (
              <span className="ml-auto inline-flex items-center gap-1.5 text-[var(--text-out)]">
                <AlertTriangle className="size-3.5" />
                {translatePlanning(locale, "Limite estourado")} </span>
            ) : null}
          </div>
          <div className="mt-2 flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={pending}
              aria-pressed={Boolean(row.rollover)}
              onClick={handleToggleRollover}
              className={cn(
                "inline-flex min-h-11 cursor-pointer items-center gap-1.5 rounded-lg border px-2.5 text-xs font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--acento)] disabled:opacity-50",
                row.rollover
                  ? "border-[var(--color-brand)]/40 bg-[var(--color-brand)]/10 text-[var(--text-brand)]"
                  : "border-[var(--border)] bg-[var(--surface-2)] text-[var(--text-muted)] hover:text-[var(--foreground)]",
              )}
            >
              {translatePlanning(locale, "Acumular sobra")}
            </button>
            {row.rollover && row.rolloverCarryCents > 0 ? (
              <span className="tnum inline-flex items-center gap-1 rounded-md bg-[var(--surface-2)] px-2 py-1 text-xs font-medium text-[var(--text-in)]">
                +<SensitiveMoney cents={row.rolloverCarryCents} locale={locale} />{" "}
                {translatePlanning(locale, "do mês anterior")}
              </span>
            ) : null}
          </div>
        </>
      ) : row.spentCents > 0 ? (
        <p className="muted text-xs">
          {translatePlanning(locale, "Sem limite definido — este gasto não entra no acompanhamento do orçamento.")} </p>
      ) : null}

      {actionError ? (
        <div role="alert" className="mt-2.5">
          <Hint tone="warn" className="flex items-center justify-between gap-2">
            <span>{actionError}</span>
            <button
              type="button"
              onClick={() => setActionError(null)}
              className="ml-auto min-h-11 min-w-11 shrink-0 cursor-pointer text-xs font-medium hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--acento)]"
            >
              {translatePlanning(locale, "Fechar")}
            </button>
          </Hint>
        </div>
      ) : null}
    </li>
  );
}
