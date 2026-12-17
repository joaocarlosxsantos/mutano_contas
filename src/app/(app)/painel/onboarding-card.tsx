"use client";

import { useState } from "react";
import Link from "next/link";
import { Check, Circle, CreditCard, Landmark, MessageCircle, PlusCircle, SkipForward, Smartphone, Target, Upload } from "lucide-react";
import { deriveCoreOnboardingSteps, type OnboardingJourney, type OnboardingStepId } from "@/lib/onboarding";
import { cn } from "@/lib/cn";
import { useOnboardingState } from "@/components/onboarding/use-onboarding-state";
import { TOUR_REQUEST_EVENT } from "@/components/onboarding/section-tour";
import { PWA_INSTALL_REQUEST_EVENT } from "@/components/pwa-install-banner";
import { canUseCapability, type UsageProfile } from "@/lib/usage-profile";
import { fiftyThirtyTwenty } from "@/lib/finance";
import { SensitiveMoney } from "@/components/ui/money";
import { useLocale } from "@/lib/i18n/context";
import { getActivityDict } from "@/lib/i18n/dictionaries/activity";
import { MobileDisclosure } from "@/components/ui/mobile-disclosure";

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
  const [pwaTipOpen, setPwaTipOpen] = useState(false);
  const { state, dispatch } = useOnboardingState(userId, profile);
  const steps = deriveCoreOnboardingSteps(journey, state, locale);
  const completed = steps.filter((step) => step.status === "concluido").length;
  const skipped = steps.filter((step) => step.status === "pulado").length;
  if (state.tour.status === "dismissed" || (hasData && completed === steps.length && skipped === 0)) return null;
  const next = steps.find((step) => step.status === "pendente" || step.status === "em_andamento");
  const manualEntry = canUseCapability(profile, "manual-entry");
  const canIntegrate = canUseCapability(profile, "integration");
  const split = incomeCents > 0 ? fiftyThirtyTwenty(incomeCents) : null;

  function handlePwaClick() {
    setPwaTipOpen((prev) => !prev);
    if (typeof window !== "undefined") {
      window.dispatchEvent(new Event(PWA_INSTALL_REQUEST_EVENT));
    }
  }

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
                <SensitiveMoney cents={incomeCents} locale={locale} />
              </p>
              <div className="mt-3 grid grid-cols-1 gap-2.5 sm:grid-cols-3">
                <div className="rounded-lg bg-[var(--surface)] p-2.5">
                  <p className="text-[0.6875rem] text-[var(--text-muted)]">{dict["Essenciais (50%)"]}</p>
                  <p className="tnum mt-0.5 text-sm font-semibold text-[var(--text)]"><SensitiveMoney cents={split.necessitiesCents} locale={locale} /></p>
                </div>
                <div className="rounded-lg bg-[var(--surface)] p-2.5">
                  <p className="text-[0.6875rem] text-[var(--text-muted)]">{dict["Estilo de vida (30%)"]}</p>
                  <p className="tnum mt-0.5 text-sm font-semibold text-[var(--text)]"><SensitiveMoney cents={split.wantsCents} locale={locale} /></p>
                </div>
                <div className="rounded-lg bg-[var(--surface)] p-2.5">
                  <p className="text-[0.6875rem] text-[var(--text-muted)]">{dict["Futuro (20%)"]}</p>
                  <p className="tnum mt-0.5 text-sm font-semibold text-[var(--text)]"><SensitiveMoney cents={split.futureCents} locale={locale} /></p>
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

      <div className="mt-4">
        <MobileDisclosure label={dict["Como funciona"]}>
          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3">
            <div className="rounded-xl border border-[var(--line)] bg-[var(--surface-2)] p-3">
              <p className="text-xs font-semibold text-[var(--text)]">{dict["O que você faz aqui"]}</p>
              <p className="mt-1 text-xs leading-relaxed text-[var(--text-muted)]">
                {dict["Centralize contas, cartões, gastos e metas em um só lugar, sem planilhas."]}
              </p>
            </div>
            <div className="rounded-xl border border-[var(--line)] bg-[var(--surface-2)] p-3">
              <p className="text-xs font-semibold text-[var(--text)]">{dict["Como funciona"]}</p>
              <p className="mt-1 text-xs leading-relaxed text-[var(--text-muted)]">
                {dict["Registre um gasto à mão, importe um extrato ou conecte seu banco para entrar sozinho."]}
              </p>
            </div>
            <div className="rounded-xl border border-[var(--line)] bg-[var(--surface-2)] p-3">
              <p className="text-xs font-semibold text-[var(--text)]">{dict["Por que vale a pena"]}</p>
              <p className="mt-1 text-xs leading-relaxed text-[var(--text-muted)]">
                {dict["Veja quanto pode gastar hoje, evite sustos na fatura e receba alertas antes do limite."]}
              </p>
            </div>
          </div>
        </MobileDisclosure>
      </div>

      <section
        aria-label={dict["Turbine seu controle automático"]}
        className="mt-4 rounded-xl border border-[var(--line)] bg-[var(--surface-2)] p-3.5"
      >
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h3 className="text-xs font-semibold text-[var(--text)]">{dict["Turbine seu controle automático"]}</h3>
          <p className="text-[0.6875rem] text-[var(--text-muted)]">
            {dict["Menos digitação manual e avisos na hora certa."]}
          </p>
        </div>

        <div className="mt-2.5 grid grid-cols-1 gap-2 sm:grid-cols-2">
          <button
            type="button"
            onClick={handlePwaClick}
            aria-expanded={pwaTipOpen}
            className="flex min-h-11 cursor-pointer items-start gap-2.5 rounded-xl border border-[var(--line)] bg-[var(--surface)] p-3 text-left transition hover:border-[var(--line-strong)] hover:bg-[var(--surface-3)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--acento)]"
          >
            <Smartphone className="mt-0.5 size-4 shrink-0 text-[var(--text-brand)]" aria-hidden="true" />
            <span className="min-w-0 flex-1">
              <span className="block text-xs font-semibold text-[var(--text)]">
                {dict["Instalar app na Tela Inicial"]}
              </span>
              <span className="mt-0.5 block text-[0.6875rem] leading-relaxed text-[var(--text-muted)]">
                {dict["Acesso rápido em 1 toque e alertas no celular."]}
              </span>
            </span>
          </button>

          <Link
            href={canIntegrate ? "/configuracoes?secao=conexoes#open-finance" : "/configuracoes?secao=conexoes"}
            className="flex min-h-11 items-start gap-2.5 rounded-xl border border-[var(--line)] bg-[var(--surface)] p-3 transition hover:border-[var(--line-strong)] hover:bg-[var(--surface-3)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--acento)]"
          >
            <Landmark className="mt-0.5 size-4 shrink-0 text-[var(--text-brand)]" aria-hidden="true" />
            <span className="min-w-0 flex-1">
              <span className="block text-xs font-semibold text-[var(--text)]">
                {canIntegrate ? dict["Conectar Open Finance"] : dict["Conexões e Open Finance"]}
              </span>
              <span className="mt-0.5 block text-[0.6875rem] leading-relaxed text-[var(--text-muted)]">
                {canIntegrate
                  ? dict["Puxa saldo e compras do seu banco automaticamente, sem digitar."]
                  : dict["No modo manual o banco fica desligado. Abra Conexões para ativar quando quiser."]}
              </span>
            </span>
          </Link>

          <Link
            href="/configuracoes?secao=conexoes#apple-pay"
            className="flex min-h-11 items-start gap-2.5 rounded-xl border border-[var(--line)] bg-[var(--surface)] p-3 transition hover:border-[var(--line-strong)] hover:bg-[var(--surface-3)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--acento)]"
          >
            <CreditCard className="mt-0.5 size-4 shrink-0 text-[var(--text-brand)]" aria-hidden="true" />
            <span className="min-w-0 flex-1">
              <span className="block text-xs font-semibold text-[var(--text)]">
                {dict["Atalho Apple Pay"]}
              </span>
              <span className="mt-0.5 block text-[0.6875rem] leading-relaxed text-[var(--text-muted)]">
                {dict["Pagou com o iPhone? O gasto cai no app na hora, sem duplicar."]}
              </span>
            </span>
          </Link>

          <Link
            href="/configuracoes?secao=conexoes#telegram"
            className="flex min-h-11 items-start gap-2.5 rounded-xl border border-[var(--line)] bg-[var(--surface)] p-3 transition hover:border-[var(--line-strong)] hover:bg-[var(--surface-3)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--acento)]"
          >
            <MessageCircle className="mt-0.5 size-4 shrink-0 text-[var(--text-brand)]" aria-hidden="true" />
            <span className="min-w-0 flex-1">
              <span className="block text-xs font-semibold text-[var(--text)]">
                {dict["Chat no Telegram"]}
              </span>
              <span className="mt-0.5 block text-[0.6875rem] leading-relaxed text-[var(--text-muted)]">
                {dict["Pergunte quanto pode gastar ou lance despesas direto pelo chat."]}
              </span>
            </span>
          </Link>
        </div>

        {pwaTipOpen ? (
          <p className="mt-2.5 rounded-lg border border-[var(--line)] bg-[var(--surface)] px-3 py-2 text-[0.6875rem] leading-relaxed text-[var(--text-muted)]">
            {dict["Se o aviso de instalação não abrir sozinho: no iPhone (Safari), toque em Compartilhar e depois em Adicionar à Tela de Início; no Android (Chrome), toque no menu ⋮ e em Instalar app; no computador (Chrome/Edge), clique no ícone de instalar na barra de endereço."]}
          </p>
        ) : null}
      </section>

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
