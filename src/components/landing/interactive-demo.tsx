"use client";

import { useId, useMemo, useState, type CSSProperties } from "react";
import Link from "next/link";
import { ArrowRight, RotateCcw } from "lucide-react";
import { useLocale } from "@/lib/i18n/context";
import { useTranslation } from "@/lib/i18n/use-translation";
import { formatCents } from "@/lib/money";
import {
  DEFAULT_DEMO_CUTS,
  DEMO_DEFAULT_INCOME_CENTS,
  DEMO_INCOME_PRESETS_CENTS,
  DEMO_INCOME_STEP_CENTS,
  DEMO_MAX_INCOME_CENTS,
  DEMO_MIN_INCOME_CENTS,
  simulateLandingDemo,
  type ControllableExpenseKey,
  type DemoCuts,
} from "./interactive-demo-model";

const CUT_MAX_PCT: Record<ControllableExpenseKey, number> = {
  delivery: 60,
  subscriptions: 80,
  shopping: 60,
};

function sliderStyle(value: number, min: number, max: number): CSSProperties {
  const pct = max > min ? ((value - min) / (max - min)) * 100 : 0;
  return { "--slider-progress": `${pct.toFixed(2)}%` } as CSSProperties;
}

export function InteractiveDemo() {
  const locale = useLocale();
  const t = useTranslation();
  const baseId = useId();

  const [incomeCents, setIncomeCents] = useState<number>(DEMO_DEFAULT_INCOME_CENTS);
  const [cuts, setCuts] = useState<DemoCuts>(DEFAULT_DEMO_CUTS);

  const sim = useMemo(() => simulateLandingDemo(incomeCents, cuts), [incomeCents, cuts]);

  const hasChanges =
    incomeCents !== DEMO_DEFAULT_INCOME_CENTS ||
    cuts.delivery !== 0 ||
    cuts.subscriptions !== 0 ||
    cuts.shopping !== 0;

  const expenseLabel: Record<ControllableExpenseKey, string> = {
    delivery: t("Delivery e lazer"),
    subscriptions: t("Assinaturas"),
    shopping: t("Compras e extras"),
  };

  function handleCutChange(key: ControllableExpenseKey, value: number) {
    setCuts((prev) => ({ ...prev, [key]: value }));
  }

  function handleReset() {
    setIncomeCents(DEMO_DEFAULT_INCOME_CENTS);
    setCuts(DEFAULT_DEMO_CUTS);
  }

  const incomeSliderId = `${baseId}-income`;

  return (
    <div className="rounded-[var(--radius-card)] border border-[var(--line)] bg-[var(--surface)] p-4 shadow-[var(--shadow-card)] sm:p-6">
      <div className="flex flex-col gap-2 border-b border-[var(--line)] pb-4 sm:flex-row sm:items-end sm:justify-between">
        <div className="min-w-0">
          <h2 className="text-xl font-semibold tracking-tight sm:text-2xl">
            {t("Simule em 10 segundos, sem cadastro")}
          </h2>
          <p className="muted mt-1 text-sm leading-relaxed">
            {t("Veja quanto sobra por mês, quanto gastar por dia e em quantos meses você fecha sua reserva.")}
          </p>
        </div>
        {hasChanges ? (
          <button
            type="button"
            onClick={handleReset}
            className="inline-flex min-h-10 shrink-0 items-center gap-1.5 self-start rounded-xl border border-[var(--line)] bg-[var(--surface-2)] px-3 py-1.5 text-xs font-medium text-[var(--text)] transition-colors hover:bg-[var(--surface-3)] sm:self-auto"
          >
            <RotateCcw className="size-3.5" aria-hidden="true" />
            {t("Restaurar simulação")}
          </button>
        ) : null}
      </div>

      <div className="mt-5 grid grid-cols-1 gap-6 lg:grid-cols-12">
        {/* Controles */}
        <div className="min-w-0 space-y-5 lg:col-span-5">
          <div className="rounded-xl border border-[var(--line)] bg-[var(--surface-2)] p-4">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <label htmlFor={incomeSliderId} className="text-sm font-medium">
                {t("Renda mensal")}
              </label>
              <span className="tnum text-lg font-semibold">
                {formatCents(sim.incomeCents, locale)}
              </span>
            </div>

            <input
              id={incomeSliderId}
              type="range"
              min={DEMO_MIN_INCOME_CENTS}
              max={DEMO_MAX_INCOME_CENTS}
              step={DEMO_INCOME_STEP_CENTS}
              value={incomeCents}
              aria-valuetext={formatCents(sim.incomeCents, locale)}
              style={sliderStyle(incomeCents, DEMO_MIN_INCOME_CENTS, DEMO_MAX_INCOME_CENTS)}
              onChange={(e) => setIncomeCents(Number(e.target.value))}
              className="demo-range mt-2"
            />

            <div className="mt-2 flex flex-wrap gap-2">
              {DEMO_INCOME_PRESETS_CENTS.map((preset) => {
                const active = incomeCents === preset;
                return (
                  <button
                    key={preset}
                    type="button"
                    onClick={() => setIncomeCents(preset)}
                    aria-pressed={active}
                    className={`tnum min-h-9 rounded-lg border px-2.5 py-1 text-xs font-medium transition-colors ${
                      active
                        ? "border-[var(--acento)] bg-[var(--acento)] text-[var(--on-acento)]"
                        : "border-[var(--line)] bg-[var(--surface)] text-[var(--text)] hover:bg-[var(--surface-3)]"
                    }`}
                  >
                    {formatCents(preset, locale)}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="rounded-xl border border-[var(--line)] bg-[var(--surface-2)] p-4">
            <h3 className="text-sm font-medium">
              {t("Gastos controláveis (e se eu reduzir?)")}
            </h3>
            <div className="mt-3 space-y-4">
              {sim.controllable.map((item) => {
                const sliderId = `${baseId}-${item.key}`;
                const maxPct = CUT_MAX_PCT[item.key];
                const valueText = `${item.cutPct}% — ${formatCents(item.afterCutCents, locale)}`;
                return (
                  <div key={item.key} className="min-w-0">
                    <div className="flex flex-wrap items-baseline justify-between gap-2 text-xs sm:text-sm">
                      <label htmlFor={sliderId} className="font-medium">
                        {expenseLabel[item.key]}
                      </label>
                      <div className="tnum flex items-baseline gap-2">
                        {item.cutPct > 0 ? (
                          <span className="text-xs text-[var(--text-in)]">
                            -{item.cutPct}%
                          </span>
                        ) : null}
                        <span className="font-semibold">
                          {formatCents(item.afterCutCents, locale)}
                        </span>
                      </div>
                    </div>
                    <input
                      id={sliderId}
                      type="range"
                      min={0}
                      max={maxPct}
                      step={5}
                      value={item.cutPct}
                      aria-valuetext={valueText}
                      style={sliderStyle(item.cutPct, 0, maxPct)}
                      onChange={(e) => handleCutChange(item.key, Number(e.target.value))}
                      className="demo-range mt-1"
                    />
                    <div className="flex items-center justify-between text-[11px] text-[var(--text-muted)]">
                      <span>{t("Corte de")} <span className="tnum">{item.cutPct}%</span></span>
                      {item.savedCents > 0 ? (
                        <span className="tnum font-medium text-[var(--text-in)]">
                          +{formatCents(item.savedCents, locale)}
                        </span>
                      ) : null}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </div>

        {/* Resultados em tempo real */}
        <div className="min-w-0 flex flex-col justify-between gap-4 lg:col-span-7">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            {/* Quanto posso gastar por dia */}
            <div className="rounded-xl border border-[var(--line)] bg-[var(--surface-2)] p-4">
              <p className="text-xs font-medium text-[var(--text-muted)]">
                {t("Quanto posso gastar por dia")}
              </p>
              <p className="tnum mt-1 text-2xl font-semibold tracking-tight sm:text-3xl">
                {formatCents(sim.dailyBudgetCents, locale)}
                <span className="text-sm font-normal text-[var(--text-muted)]">{t("/dia")}</span>
              </p>
              <p className="mt-1.5 text-xs text-[var(--text-muted)]">
                {t("Ritmo recomendado para manter 20% no futuro.")}
              </p>
              <p className="tnum mt-1 text-xs font-medium text-[var(--text)]">
                {t("Ritmo atual dos variáveis:")}{" "}
                <span
                  className={
                    sim.dailyCurrentSpendCents <= sim.dailyBudgetCents
                      ? "text-[var(--text-in)]"
                      : "text-[var(--text-warn)]"
                  }
                >
                  {formatCents(sim.dailyCurrentSpendCents, locale)}
                  {t("/dia")}
                </span>
              </p>
            </div>

            {/* Sobra mensal */}
            <div className="rounded-xl border border-[var(--line)] bg-[var(--surface-2)] p-4">
              <p className="text-xs font-medium text-[var(--text-muted)]">
                {t("Sobra mensal")}
              </p>
              <p className="tnum mt-1 text-2xl font-semibold tracking-tight text-[var(--text-in)] sm:text-3xl">
                {formatCents(sim.monthlySurplusCents, locale)}
              </p>
              <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs">
                <span className="text-[var(--text-muted)]">
                  {t("Taxa de economia")}:{" "}
                  <strong className="tnum text-[var(--text)]">
                    {sim.savingsRatePct.toLocaleString(locale === "en" ? "en-US" : "pt-BR", {
                      minimumFractionDigits: 1,
                      maximumFractionDigits: 1,
                    })}
                    %
                  </strong>
                </span>
                <span className="text-[var(--text-muted)]">{t("Meta saudável: 20%+")}</span>
              </div>
              {sim.totalSavedByCutsCents > 0 ? (
                <p className="tnum mt-1 text-xs font-medium text-[var(--text-in)]">
                  {t("Economia com cortes:")} +{formatCents(sim.totalSavedByCutsCents, locale)}
                </p>
              ) : null}
            </div>

            {/* Reserva de emergência */}
            <div className="rounded-xl border border-[var(--line)] bg-[var(--surface-2)] p-4 sm:col-span-2">
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <p className="text-xs font-medium text-[var(--text-muted)]">
                  {t("Reserva de emergência (6 meses)")}
                </p>
                <span className="tnum text-xs text-[var(--text-muted)]">
                  {t("Alvo de")} {formatCents(sim.emergencyTargetCents, locale)}
                </span>
              </div>
              {sim.monthsToEmergency !== null ? (
                <p className="mt-1 text-base font-medium sm:text-lg">
                  {t("Reserva pronta em cerca de")}{" "}
                  <strong className="tnum text-[var(--text-in)]">
                    {sim.monthsToEmergency} {t("meses")}
                  </strong>
                </p>
              ) : (
                <p className="mt-1 text-sm font-medium text-[var(--text-warn)]">
                  {t("Ajuste os gastos para gerar sobra mensal.")}
                </p>
              )}
            </div>

            {/* Divisão 50/30/20 */}
            <div className="rounded-xl border border-[var(--line)] bg-[var(--surface-2)] p-4 sm:col-span-2">
              <p className="text-xs font-medium text-[var(--text-muted)]">
                {t("Divisão 50 / 30 / 20 recomendada")}
              </p>
              <div
                aria-hidden="true"
                className="mt-2.5 flex h-2.5 w-full overflow-hidden rounded-full bg-[var(--surface-3)]"
              >
                <div className="h-full w-1/2 bg-[var(--text-info)]" />
                <div className="h-full w-[30%] bg-[var(--text-warn)]" />
                <div className="h-full w-1/5 bg-[var(--text-in)]" />
              </div>
              <div className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-3">
                <div className="min-w-0">
                  <p className="text-xs text-[var(--text-muted)]">{t("Essenciais")} (50%)</p>
                  <p className="tnum text-sm font-semibold">
                    {formatCents(sim.split503020.necessitiesCents, locale)}
                  </p>
                </div>
                <div className="min-w-0">
                  <p className="text-xs text-[var(--text-muted)]">{t("Estilo de vida")} (30%)</p>
                  <p className="tnum text-sm font-semibold">
                    {formatCents(sim.split503020.wantsCents, locale)}
                  </p>
                </div>
                <div className="min-w-0">
                  <p className="text-xs text-[var(--text-muted)]">{t("Futuro")} (20%)</p>
                  <p className="tnum text-sm font-semibold">
                    {formatCents(sim.split503020.futureCents, locale)}
                  </p>
                </div>
              </div>
            </div>
          </div>

          {/* CTA contextual */}
          <div className="flex flex-col items-start justify-between gap-3 rounded-xl border border-[var(--line)] bg-[var(--surface-2)] p-4 sm:flex-row sm:items-center">
            <p className="text-xs leading-relaxed text-[var(--text-muted)]">
              {t("100% em memória — nada é salvo nem enviado antes de você criar sua conta.")}
            </p>
            <Link
              href="/cadastro"
              className="inline-flex min-h-11 shrink-0 items-center gap-2 rounded-xl bg-brand-600 px-5 py-2.5 text-sm font-medium text-[var(--on-acento)] shadow-sm transition-colors hover:bg-brand-700"
            >
              {t("Salvar esse plano na minha conta gratuita")}
              <ArrowRight className="size-4" aria-hidden="true" />
            </Link>
          </div>
        </div>
      </div>
    </div>
  );
}
