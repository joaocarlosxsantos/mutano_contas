"use client";

import Link from "next/link";
import { Check, Circle, PlusCircle, SkipForward, Target, Upload } from "lucide-react";
import { deriveCoreOnboardingSteps, type OnboardingJourney, type OnboardingStepId } from "@/lib/onboarding";
import { cn } from "@/lib/cn";
import { useOnboardingState } from "@/components/onboarding/use-onboarding-state";
import { TOUR_REQUEST_EVENT } from "@/components/onboarding/section-tour";
import { canUseCapability, type UsageProfile } from "@/lib/usage-profile";
import { fiftyThirtyTwenty } from "@/lib/finance";
import { formatCents } from "@/lib/money";
import { useLocale } from "@/lib/i18n/context";
import { getActivityDict } from "@/lib/i18n/dictionaries/activity";

export function OnboardingCard({
  journey,
  profile,
  userId,
  hasData = true,
  incomeCents = 0,
  className,
}: {
  journey: OnboardingJourney;
  profile: UsageProfile;
  userId: string;
  hasData?: boolean;
  incomeCents?: number;
  className?: string;
}) {
  const locale = useLocale();
  const dict = getActivityDict(locale);
  const { state, dispatch } = useOnboardingState(userId, profile);
  const steps = deriveCoreOnboardingSteps(journey, state, locale);
  const completed = steps.filter((step) => step.status === "concluido").length;
  const skipped = steps.filter((step) => step.status === "pulado").length;
  if (state.tour.status === "dismissed" || (hasData && completed === steps.length && skipped === 0)) return null;
  const next = steps.find((step) => step.status === "pendente" || step.status === "em_andamento");
  const manualEntry = canUseCapability(profile, "manual-entry");
  const split = incomeCents > 0 ? fiftyThirtyTwenty(incomeCents) : null;

  return (
    <aside
      id="primeiros-passos"
      data-guided-onboarding={!hasData ? "true" : undefined}
      className={cn("scroll-mt-24 rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-4 sm:p-6", className)}
      aria-label={dict["Trilha dos primeiros passos"]}
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-base font-semibold text-[var(--text)]">
            {!hasData
              ? dict["Boas-vindas · Primeiros passos"]
              : completed === steps.length && skipped === 0
                ? dict["Trilha concluída"]
                : dict["Seus primeiros passos"]}
          </h2>
          <p className="mt-1 text-xs text-[var(--text-muted)]">
            {!hasData
              ? dict["Comece com o essencial: veja sua divisão sugerida e escolha uma ação abaixo."]
              : `${completed} ${dict["de "] ?? "de "}${steps.length}${dict[" ações concluídas"]}${skipped ? ` · ${skipped}${dict[" adiadas"]}` : ""}`}
          </p>
        </div>
        <button
          type="button"
          onClick={() => window.dispatchEvent(new Event(TOUR_REQUEST_EVENT))}
          className="inline-flex min-h-11 items-center text-xs font-medium text-[var(--text-brand)] underline"
        >
          {dict["Conhecer o app"]}
        </button>
      </div>

      {!hasData ? (
        <>
          {split ? (
            <div className="mt-4 rounded-xl border border-[var(--line)] bg-[var(--surface-2)] p-3.5 sm:p-4">
              <p className="text-xs font-semibold text-[var(--text-brand)]">
                {dict["Prévia 50/30/20 para sua renda de "]}
                {formatCents(incomeCents, locale)}
              </p>
              <div className="mt-3 grid grid-cols-1 gap-2.5 sm:grid-cols-3">
                <div className="rounded-lg bg-[var(--surface)] p-2.5">
                  <p className="text-[0.6875rem] text-[var(--text-muted)]">{dict["Essenciais (50%)"]}</p>
                  <p className="tnum mt-0.5 text-sm font-semibold text-[var(--text)]">{formatCents(split.necessitiesCents, locale)}</p>
                </div>
                <div className="rounded-lg bg-[var(--surface)] p-2.5">
                  <p className="text-[0.6875rem] text-[var(--text-muted)]">{dict["Estilo de vida (30%)"]}</p>
                  <p className="tnum mt-0.5 text-sm font-semibold text-[var(--text)]">{formatCents(split.wantsCents, locale)}</p>
                </div>
                <div className="rounded-lg bg-[var(--surface)] p-2.5">
                  <p className="text-[0.6875rem] text-[var(--text-muted)]">{dict["Futuro (20%)"]}</p>
                  <p className="tnum mt-0.5 text-sm font-semibold text-[var(--text)]">{formatCents(split.futureCents, locale)}</p>
                </div>
              </div>
            </div>
          ) : (
            <div className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[var(--line)] bg-[var(--surface-2)] p-3.5">
              <p className="text-xs text-[var(--text-muted)]">
                {dict["Informe sua renda mensal para calcular automaticamente sua prévia 50/30/20."]}
              </p>
              <Link
                href="/onboarding"
                className="inline-flex min-h-11 items-center text-xs font-semibold text-[var(--text-brand)] underline"
              >
                {dict["Informar renda"]}
              </Link>
            </div>
          )}

          <div className="mt-4 flex flex-wrap gap-2.5">
            {manualEntry ? (
              <>
                <Link
                  href="/lancamentos"
                  className="inline-flex min-h-11 items-center gap-2 rounded-xl bg-[var(--acento)] px-4 text-sm font-semibold text-[var(--on-acento)]"
                >
                  <PlusCircle className="size-4" aria-hidden="true" />
                  {dict["Adicionar 1º lançamento"]}
                </Link>
                <Link
                  href="/importar"
                  className="inline-flex min-h-11 items-center gap-2 rounded-xl border border-[var(--line-strong)] bg-[var(--surface-2)] px-4 text-sm font-medium text-[var(--text)] hover:bg-[var(--surface-3)]"
                >
                  <Upload className="size-4" aria-hidden="true" />
                  {dict["Importar extrato"]}
                </Link>
              </>
            ) : (
              <>
                <Link
                  href="/configuracoes/integracao"
                  className="inline-flex min-h-11 items-center gap-2 rounded-xl bg-[var(--acento)] px-4 text-sm font-semibold text-[var(--on-acento)]"
                >
                  {dict["Conectar e sincronizar"]}
                </Link>
                <Link
                  href="/contas"
                  className="inline-flex min-h-11 items-center gap-2 rounded-xl border border-[var(--line-strong)] bg-[var(--surface-2)] px-4 text-sm font-medium text-[var(--text)] hover:bg-[var(--surface-3)]"
                >
                  {dict["Ver contas"]}
                </Link>
              </>
            )}
            <Link
              href="/orcamento"
              className="inline-flex min-h-11 items-center gap-2 rounded-xl border border-[var(--line-strong)] bg-[var(--surface-2)] px-4 text-sm font-medium text-[var(--text)] hover:bg-[var(--surface-3)]"
            >
              <Target className="size-4" aria-hidden="true" />
              {dict["Definir orçamento"]}
            </Link>
          </div>
        </>
      ) : null}

      <div
        className="mt-4 h-2 overflow-hidden rounded-full bg-[var(--surface-3)]"
        role="progressbar"
        aria-label={dict["Progresso dos primeiros passos"]}
        aria-valuemin={0}
        aria-valuemax={steps.length}
        aria-valuenow={completed}
      >
        <div
          className="h-full rounded-full bg-[var(--acento)] transition-[width] motion-reduce:transition-none"
          style={{ width: `${steps.length ? (completed / steps.length) * 100 : 0}%` }}
        />
      </div>

      {hasData && next ? (
        <div className="mt-4 rounded-xl bg-[var(--surface-2)] p-3.5">
          <p className="text-xs font-semibold text-[var(--text-brand)]">
            {dict["Próximo passo · "]}{steps.findIndex((step) => step.id === next.id) + 1}{dict[" de 3"]}
          </p>
          <h3 className="mt-1 text-sm font-semibold text-[var(--text)]">{next.title}</h3>
          <p className="mt-1 text-xs leading-relaxed text-[var(--text-muted)]">{next.description}</p>
          <div className="mt-3 flex flex-wrap gap-2">
            <Link
              href={next.href}
              onClick={() => dispatch({ type: "resume-step", stepId: next.id })}
              className="inline-flex min-h-11 items-center rounded-lg bg-[var(--acento)] px-3.5 text-xs font-semibold text-[var(--on-acento)]"
            >
              {next.actionLabel}
            </Link>
            {next.canSkip ? (
              <button
                type="button"
                onClick={() => dispatch({ type: "skip", stepId: next.id })}
                className="inline-flex min-h-11 items-center gap-1.5 rounded-lg px-3 text-xs text-[var(--text-muted)]"
              >
                <SkipForward className="size-3.5" />
                {dict["Adiar etapa"]}
              </button>
            ) : null}
          </div>
        </div>
      ) : null}

      <ol className="mt-4 space-y-2 border-t border-[var(--line)] pt-3">
        {steps.map((step, index) => (
          <li key={step.id} className="flex items-start gap-2.5 py-1">
            {step.status === "concluido" ? (
              <Check aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-[var(--text-in)]" />
            ) : (
              <Circle aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-[var(--text-muted)]" />
            )}
            <div className="min-w-0 flex-1">
              <p className="text-xs font-medium text-[var(--text)]">
                {index + 1}. {step.title}
              </p>
              <p className="text-[0.6875rem] text-[var(--text-muted)]">
                {step.status === "pulado"
                  ? dict["Adiada; você pode retomá-la"]
                  : step.status === "concluido"
                    ? dict["Concluída"]
                    : step.status === "em_andamento"
                      ? dict["Em andamento"]
                      : dict["Pendente"]}
              </p>
            </div>
            {step.status === "pulado" ? (
              <button
                type="button"
                onClick={() => dispatch({ type: "resume-step", stepId: step.id as OnboardingStepId })}
                className="min-h-11 px-2 text-xs font-medium text-[var(--text-brand)] underline"
              >
                {dict["Retomar"]}
              </button>
            ) : null}
          </li>
        ))}
      </ol>
    </aside>
  );
}
