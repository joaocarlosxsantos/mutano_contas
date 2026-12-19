"use client";

import Link from "next/link";
import { useEffect, useRef, useState, useTransition } from "react";
import { CheckCircle2, Sparkles, X } from "lucide-react";
import { SensitiveMoney } from "@/components/ui/money";
import { Button } from "@/components/ui/button";
import { monthLabel } from "@/lib/dates";
import { cn } from "@/lib/cn";
import { useLocale } from "@/lib/i18n/context";
import { getComponentsTranslator } from "@/lib/i18n/dictionaries/components";
import { completeMonthlyReview } from "@/server/actions/monthly-review";
import type { MonthlyReviewSummary } from "@/server/monthly-review";

const FOCUSABLE_SELECTOR =
  'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

export function resolveFocusTrapTarget<T>(
  focusables: readonly T[],
  active: T | null,
  shiftKey: boolean,
): T | null {
  if (focusables.length === 0) return null;
  const first = focusables[0];
  const last = focusables[focusables.length - 1];
  if (active === null || !focusables.includes(active)) {
    return shiftKey ? last : first;
  }
  if (shiftKey && active === first) return last;
  if (!shiftKey && active === last) return first;
  return null;
}

function getFocusableElements(container: HTMLElement | null): HTMLElement[] {
  if (!container) return [];
  return Array.from(container.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR)).filter(
    (el) => el.getAttribute("aria-hidden") !== "true",
  );
}

export function MonthlyReviewBanner({
  summary,
  className,
  initialOpen = false,
  initialStep = 1,
}: {
  summary: MonthlyReviewSummary | null;
  className?: string;
  initialOpen?: boolean;
  initialStep?: 1 | 2 | 3;
}) {
  const locale = useLocale();
  const t = getComponentsTranslator(locale);
  const [open, setOpen] = useState(initialOpen);
  const [step, setStep] = useState<1 | 2 | 3>(initialStep);
  const [dismissed, setDismissed] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const dialogRef = useRef<HTMLDivElement | null>(null);

  function closeDialog() {
    setOpen(false);
    if (typeof requestAnimationFrame === "function") {
      requestAnimationFrame(() => triggerRef.current?.focus());
    } else {
      triggerRef.current?.focus();
    }
  }

  useEffect(() => {
    if (!open) return;
    const initialFocusables = getFocusableElements(dialogRef.current);
    const initialTarget = initialFocusables[0] ?? dialogRef.current;
    initialTarget?.focus();

    function onKeyDown(e: KeyboardEvent) {
      if (e.key === "Escape") {
        e.preventDefault();
        closeDialog();
        return;
      }
      if (e.key === "Tab") {
        const focusables = getFocusableElements(dialogRef.current);
        const active = document.activeElement instanceof HTMLElement ? document.activeElement : null;
        const target = resolveFocusTrapTarget(focusables, active, e.shiftKey);
        if (target) {
          e.preventDefault();
          target.focus();
        }
      }
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open]);

  if (!summary || dismissed) return null;

  const formattedMonth = monthLabel(summary.monthRef, locale);

  function handleComplete(closeAfter: boolean) {
    if (!summary) return;
    setError(null);
    startTransition(async () => {
      try {
        const res = await completeMonthlyReview(summary.monthKey);
        if (res.error) {
          setError(res.error);
          return;
        }
        setDismissed(true);
        if (closeAfter) {
          closeDialog();
        }
      } catch {
        setError(t("Não foi possível carregar. Tente novamente."));
      }
    });
  }

  return (
    <>
      <section
        aria-label={t("Fechamento de {month} — revise em 60s", { month: formattedMonth })}
        className={cn(
          "rounded-xl border border-[var(--border)] bg-[var(--surface)] px-4 py-3 sm:px-5",
          className,
        )}
      >
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="min-w-0 flex-1 space-y-0.5">
            <div className="flex items-center gap-2 text-sm font-semibold text-[var(--text)]">
              <Sparkles className="size-4 shrink-0 text-[var(--color-brand)]" aria-hidden="true" />
              <span>{t("Fechamento de {month} — revise em 60s", { month: formattedMonth })}</span>
            </div>
            <p className="tnum text-xs text-[var(--text-muted)]">
              {summary.surplusCents >= 0 ? t("Sobra de") : t("Fechou no negativo em")}{" "}
              <strong className="font-semibold text-[var(--text)]">
                <SensitiveMoney cents={Math.abs(summary.surplusCents)} locale={locale} />
              </strong>{" "}
              · {t("{count} pendente(s)", { count: summary.uncategorizedCount })}
            </p>
            {error ? (
              <p role="alert" className="text-xs text-[var(--text-warn)]">
                {error}
              </p>
            ) : null}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              ref={triggerRef}
              type="button"
              disabled={pending}
              onClick={() => {
                setStep(1);
                setOpen(true);
              }}
              className="inline-flex min-h-11 cursor-pointer items-center justify-center rounded-lg bg-[var(--color-brand)] px-4 text-xs font-medium text-white transition-opacity hover:opacity-90 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--acento)] disabled:opacity-50"
            >
              {t("Revisar")}
            </button>
            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={pending}
              onClick={() => handleComplete(false)}
              className="min-h-11 px-3 text-xs font-medium"
            >
              {t("Dispensar")}
            </Button>
          </div>
        </div>
      </section>

      {open ? (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"
          onClick={(e) => {
            if (e.target === e.currentTarget) closeDialog();
          }}
        >
          <div
            ref={dialogRef}
            tabIndex={-1}
            role="dialog"
            aria-modal="true"
            aria-labelledby="monthly-review-title"
            className="w-full max-w-lg rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-5 shadow-xl sm:p-6"
          >
            <div className="flex items-start justify-between gap-3 border-b border-[var(--border)] pb-3">
              <div>
                <p className="text-xs font-medium text-[var(--text-brand)]">
                  {t("Passo {step} de 3", { step })}
                </p>
                <h2 id="monthly-review-title" className="mt-0.5 text-base font-semibold text-[var(--text)]">
                  {t("Fechamento de {month} — revise em 60s", { month: formattedMonth })}
                </h2>
              </div>
              <button
                type="button"
                aria-label={t("Fechar")}
                onClick={closeDialog}
                className="inline-flex min-h-11 min-w-11 cursor-pointer items-center justify-center rounded-lg text-[var(--text-muted)] hover:bg-[var(--surface-2)] hover:text-[var(--text)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--acento)]"
              >
                <X className="size-4" aria-hidden="true" />
              </button>
            </div>

            <div className="mt-3 grid grid-cols-3 gap-1.5" aria-hidden="true">
              {[1, 2, 3].map((idx) => (
                <span
                  key={idx}
                  className={cn(
                    "h-1.5 rounded-full transition-colors",
                    idx <= step ? "bg-[var(--color-brand)]" : "bg-[var(--surface-2)]",
                  )}
                />
              ))}
            </div>

            <div className="mt-5 min-h-28 space-y-3">
              {step === 1 ? (
                <>
                  <h3 className="text-sm font-semibold text-[var(--text)]">
                    {t("Categorizar pendentes")}
                  </h3>
                  <p className="text-sm text-[var(--text-muted)]">
                    {summary.uncategorizedCount > 0
                      ? t("Você tem {count} despesa(s) sem categoria no mês anterior.", {
                          count: summary.uncategorizedCount,
                        })
                      : t("Nenhuma despesa pendente de categorização no mês anterior.")}
                  </p>
                  <div>
                    <Link
                      href={`/lancamentos?m=${summary.monthKey}&cat=NONE`}
                      className="inline-flex min-h-11 items-center rounded-lg border border-[var(--border)] bg-[var(--surface-2)] px-3.5 text-xs font-medium text-[var(--text)] hover:bg-[var(--surface-3)]"
                    >
                      {t("Categorizar lançamentos")}
                    </Link>
                  </div>
                </>
              ) : null}

              {step === 2 ? (
                <>
                  <h3 className="text-sm font-semibold text-[var(--text)]">
                    {t("Destinar sobra")}
                  </h3>
                  {summary.surplusCents > 0 ? (
                    <>
                      <p className="tnum text-sm text-[var(--text-muted)]">
                        {t("O mês fechou com sobra de")}{" "}
                        <strong className="font-semibold text-[var(--text-in)]">
                          <SensitiveMoney cents={summary.surplusCents} locale={locale} />
                        </strong>
                        .
                      </p>
                      <div className="flex flex-wrap gap-2">
                        <Link
                          href="/metas"
                          className="inline-flex min-h-11 items-center rounded-lg border border-[var(--border)] bg-[var(--surface-2)] px-3.5 text-xs font-medium text-[var(--text)] hover:bg-[var(--surface-3)]"
                        >
                          {summary.topGoal
                            ? t("Aportar em {name}", { name: summary.topGoal.name })
                            : t("Ver metas")}
                        </Link>
                        <Link
                          href="/dividas"
                          className="inline-flex min-h-11 items-center rounded-lg border border-[var(--border)] bg-[var(--surface-2)] px-3.5 text-xs font-medium text-[var(--text)] hover:bg-[var(--surface-3)]"
                        >
                          {summary.topDebt
                            ? t("Abater dívida: {name}", { name: summary.topDebt.name })
                            : t("Ver dívidas")}
                        </Link>
                      </div>
                    </>
                  ) : (
                    <p className="text-sm text-[var(--text-muted)]">
                      {t("Mês sem sobra disponível — priorize equilibrar os gastos variáveis no novo ciclo.")}
                    </p>
                  )}
                </>
              ) : null}

              {step === 3 ? (
                <>
                  <h3 className="text-sm font-semibold text-[var(--text)]">
                    {t("Ajustar limites")}
                  </h3>
                  <p className="text-sm text-[var(--text-muted)]">
                    {summary.budgetsTotal > 0
                      ? t("{within} de {total} orçamentos fecharam dentro do limite.", {
                          within: summary.budgetsWithinLimit,
                          total: summary.budgetsTotal,
                        })
                      : t("Nenhum orçamento definido no mês anterior.")}
                  </p>
                  <div>
                    <Link
                      href={`/orcamento?m=${summary.monthKey}`}
                      className="inline-flex min-h-11 items-center rounded-lg border border-[var(--border)] bg-[var(--surface-2)] px-3.5 text-xs font-medium text-[var(--text)] hover:bg-[var(--surface-3)]"
                    >
                      {t("Ajustar orçamentos")}
                    </Link>
                  </div>
                </>
              ) : null}
            </div>

            {error ? (
              <p role="alert" className="mt-3 text-xs text-[var(--text-warn)]">
                {error}
              </p>
            ) : null}

            <div className="mt-5 flex flex-wrap items-center justify-between gap-2 border-t border-[var(--border)] pt-3">
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={pending}
                onClick={closeDialog}
                className="min-h-11 px-3 text-xs font-medium"
              >
                {t("Fechar")}
              </Button>
              <div className="flex items-center gap-2">
                {step > 1 ? (
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    disabled={pending}
                    onClick={() => setStep((s) => (s === 3 ? 2 : 1))}
                    className="min-h-11 px-3 text-xs font-medium"
                  >
                    {t("Anterior")}
                  </Button>
                ) : null}
                {step < 3 ? (
                  <Button
                    type="button"
                    size="sm"
                    disabled={pending}
                    onClick={() => setStep((s) => (s === 1 ? 2 : 3))}
                    className="min-h-11 px-4 text-xs font-medium"
                  >
                    {t("Próximo")}
                  </Button>
                ) : (
                  <Button
                    type="button"
                    size="sm"
                    disabled={pending}
                    onClick={() => handleComplete(true)}
                    className="min-h-11 gap-1.5 px-4 text-xs font-medium"
                  >
                    <CheckCircle2 className="size-4" aria-hidden="true" />
                    {t("Concluir fechamento")}
                  </Button>
                )}
              </div>
            </div>
          </div>
        </div>
      ) : null}
    </>
  );
}
