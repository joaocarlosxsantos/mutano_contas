"use client";

import type { Locale } from "@/lib/i18n/config";
import { translatePlanning } from "@/lib/i18n/dictionaries/planning";
import { useLocale } from "@/lib/i18n/context";
import { useState, useTransition } from "react";
import { Trash2 } from "lucide-react";
import { contributeToGoal, deleteGoal } from "@/server/actions/goals";
import { Progress } from "@/components/ui/progress";
import { Button } from "@/components/ui/button";
import { Field, MoneyInput, Select } from "@/components/ui/field";
import { formatCents, pct } from "@/lib/money";
import { formatDate } from "@/lib/dates";
import { monthlySavingsNeeded } from "@/lib/finance";
import { cn } from "@/lib/cn";
import { useConfirm } from "@/components/ui/confirm-dialog";
import { Hint } from "@/components/ui/hint";
import { GoalRecurringControl, type PlainGoalRecurringRule } from "./goal-recurring-control";
import { GoalOriginBadge, GoalOriginEditor, type OriginAccount } from "./goal-origin-control";

function localizedKIND_LABEL(locale: Locale): Record<string, string> { return {
  EMERGENCY_FUND: translatePlanning(locale, "Reserva"),
  PURCHASE: translatePlanning(locale, "Compra"),
  TRIP: translatePlanning(locale, "Viagem"),
  DEBT_PAYOFF: translatePlanning(locale, "Quitar dívida"),
  INVESTMENT: translatePlanning(locale, "Investimento"),
  CUSTOM: translatePlanning(locale, "Meta"),
}; }


export type PlainGoal = {
  id: string;
  name: string;
  kind: string;
  targetCents: number;
  savedCents: number;
  targetDate: string | null;
  color: string;
  note: string | null;
  accountId?: string | null;
};

export function GoalCard({
  goal,
  monthsAtCurrentPace,
  recurringRule,
  accounts = [],
}: {
  goal: PlainGoal;
  monthsAtCurrentPace: number | null;
  recurringRule?: PlainGoalRecurringRule | null;
  accounts?: OriginAccount[];
}) {
  const locale = useLocale();
  const [open, setOpen] = useState(false);
  const [originOpen, setOriginOpen] = useState(false);
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const confirm = useConfirm();
  const progress = goal.targetCents ? (goal.savedCents / goal.targetCents) * 100 : 0;
  const done = goal.savedCents >= goal.targetCents;
  const savingsNeeded = !done ? monthlySavingsNeeded(goal.targetCents, goal.savedCents, goal.targetDate) : null;
  const linkedAccount = goal.accountId ? accounts.find((a) => a.id === goal.accountId) : undefined;
  const transferAccounts =
    linkedAccount?.financeMode === "manual"
      ? accounts.filter((a) => a.id !== linkedAccount.id && a.financeMode === "manual" && a.type !== "CREDIT_CARD")
      : [];

  return (
    <div className={cn("min-w-0 rounded-xl border bg-[var(--surface)] px-3 py-3 transition-opacity sm:rounded-none sm:border-0 sm:bg-transparent sm:px-5 sm:py-5", pending && "opacity-50")}>
      <div className="mb-3 flex items-start gap-3">
        <span className="mt-1.5 size-2.5 shrink-0 rounded-full" style={{ background: "var(--text-info)" }} />
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <h3 title={goal.name} className="min-w-0 break-words text-[0.9375rem] font-semibold [overflow-wrap:anywhere]">{goal.name}</h3>
            <span className="muted rounded-md bg-[var(--surface-2)] px-1.5 py-0.5 text-xs font-medium ring-1 ring-[var(--border)] ring-inset">
              {localizedKIND_LABEL(locale)[goal.kind] ?? translatePlanning(locale, "Meta")}
            </span>
            <GoalOriginBadge accountId={goal.accountId} accounts={accounts} />
            {done ? (
              <span className="rounded-md bg-[var(--color-money-in-soft)] px-1.5 py-0.5 text-xs font-medium text-[var(--text-in)]">
                {translatePlanning(locale, "concluída")} </span>
            ) : null}
          </div>
          {goal.note ? <p className="muted mt-1 text-[0.8125rem] leading-snug">{goal.note}</p> : null}
        </div>
        <button
          type="button"
          aria-label={translatePlanning(locale, "Excluir meta {0}", goal.name)}
          onClick={async () => {
            const ok = await confirm({
              title: translatePlanning(locale, "Excluir a meta \"{0}\"?", goal.name),
              confirmLabel: translatePlanning(locale, "Excluir"),
              tone: "danger",
            });
            if (!ok) return;
            start(async () => {
              setError(null);
              try {
                const result = await deleteGoal(goal.id);
                if (result.error) {
                  setError(result.error);
                }
              } catch {
                setError(translatePlanning(locale, "Não foi possível concluir. Tente novamente."));
              }
            });
          }}
          className="inline-flex items-center justify-center min-h-11 min-w-11 muted shrink-0 cursor-pointer rounded-lg p-2.5 hover:bg-[var(--color-money-out-soft)] hover:text-[var(--text-out)]"
        >
          <Trash2 className="size-4" />
        </button>
      </div>

      {error && (
        <div className="mb-3" role="alert">
          <Hint tone="warn" className="flex items-center justify-between gap-2">
            <span>{error}</span>
            <button
              type="button"
              onClick={() => setError(null)}
              className="ml-auto min-h-11 min-w-11 cursor-pointer text-[0.75rem] font-medium hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--acento)]"
            >
              {translatePlanning(locale, "Fechar")} </button>
          </Hint>
        </div>
      )}

      <div className="mb-1.5 flex flex-wrap items-baseline justify-between gap-3">
        <span className="tnum break-all text-lg font-semibold">{formatCents(goal.savedCents, locale)}</span>
        <span className="muted tnum text-[0.8125rem]">
          {pct(goal.savedCents, goal.targetCents)}{translatePlanning(locale, "% de")} {formatCents(goal.targetCents, locale)}
        </span>
      </div>
      <Progress value={progress} color={done ? "var(--text-in)" : "var(--text-info)"} label={translatePlanning(locale, "Progresso da meta {0}", goal.name)} />

      {savingsNeeded !== null && savingsNeeded > 0 ? (
        <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2 rounded-lg bg-[var(--surface-2)] px-2.5 py-1.5 text-xs">
          <div className="flex items-center gap-1.5">
            <span className="font-medium text-[var(--text-brand)]">{translatePlanning(locale, "Quanto guardar por mês:")}</span>
            <strong className="tnum font-semibold text-[var(--text-primary)]">{formatCents(savingsNeeded, locale)}{translatePlanning(locale, "/mês")}</strong>
          </div>
          {goal.targetDate ? <span className="muted">{translatePlanning(locale, "para atingir até")} {formatDate(goal.targetDate, locale)}</span> : null}
        </div>
      ) : null}

      <div className="muted mt-3 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs">
        <span>{translatePlanning(locale, "Falta")} {formatCents(Math.max(0, goal.targetCents - goal.savedCents), locale)}</span>
        {goal.targetDate ? <span>{translatePlanning(locale, "Prazo:")} {formatDate(goal.targetDate, locale)}</span> : null}
        {!done && monthsAtCurrentPace !== null ? (
          <span>
            {translatePlanning(locale, "No ritmo atual: ~")}{monthsAtCurrentPace} {monthsAtCurrentPace === 1 ? translatePlanning(locale, "mês") : translatePlanning(locale, "meses")}
          </span>
        ) : null}
        <div className="ml-auto flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => {
              setOriginOpen((v) => !v);
              setOpen(false);
            }}
            className="min-h-11 min-w-11 cursor-pointer font-medium text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:underline"
          >
            {originOpen ? translatePlanning(locale, "Fechar") : translatePlanning(locale, "Alterar origem")}
          </button>
          <button
            type="button"
            onClick={() => {
              setOpen((v) => !v);
              setOriginOpen(false);
            }}
            className="min-h-11 min-w-11 cursor-pointer font-medium text-[var(--text-brand)] hover:underline"
          >
            {open ? translatePlanning(locale, "Fechar") : translatePlanning(locale, "Registrar aporte")}
          </button>
        </div>
      </div>

      {open ? (
        <form
          className="mt-3 flex flex-wrap items-end gap-2 rounded-xl border bg-[var(--surface-2)] p-3"
          action={(formData) => {
            setError(null);
            start(async () => {
              try {
                const res = await contributeToGoal(goal.id, formData);
                if (res?.error) {
                  setError(res.error);
                  return;
                }
                setOpen(false);
              } catch {
                setError(translatePlanning(locale, "Não foi possível concluir. Tente novamente."));
              }
            });
          }}
        >
          <div className="min-w-36 flex-1">
            <label className="mb-1.5 block text-xs font-medium">{translatePlanning(locale, "Valor")}</label>
            <MoneyInput className="min-h-12 min-w-0 max-w-full text-base!" name="amount" inputMode="decimal" placeholder={translatePlanning(locale, "0,00")} required />
          </div>
          {transferAccounts.length > 0 ? (
            <div className="min-w-48 flex-1">
              <Field label={translatePlanning(locale, "Transferir da conta (opcional)")}>
                <Select className="min-h-12 min-w-0 max-w-full text-base!" name="sourceAccountId" defaultValue="">
                  <option value="">{translatePlanning(locale, "Não transferir (apenas registrar na meta)")}</option>
                  {transferAccounts.map((a) => (
                    <option key={a.id} value={a.id}>
                      {a.name} ({translatePlanning(locale, a.type)})
                    </option>
                  ))}
                </Select>
              </Field>
            </div>
          ) : null}
          <Button className="min-h-11 min-w-11" type="submit" name="mode" value="add" size="sm" disabled={pending}>
            {pending ? translatePlanning(locale, "Salvando...") : translatePlanning(locale, "Guardar")} </Button>
          <Button className="min-h-11 min-w-11" type="submit" name="mode" value="withdraw" variant="outline" size="sm" disabled={pending}>
            {translatePlanning(locale, "Resgatar")} </Button>
        </form>
      ) : null}

      <GoalOriginEditor
        goalId={goal.id}
        accountId={goal.accountId}
        accounts={accounts}
        open={originOpen}
        onClose={() => setOriginOpen(false)}
      />

      <GoalRecurringControl
        goalId={goal.id}
        rule={recurringRule ?? null}
        linkedAccountMode={linkedAccount?.financeMode ?? null}
      />
    </div>
  );
}
