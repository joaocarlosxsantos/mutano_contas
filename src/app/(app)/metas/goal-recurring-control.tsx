"use client";

import { translatePlanning } from "@/lib/i18n/dictionaries/planning";
import { useLocale } from "@/lib/i18n/context";
import { useActionState, useEffect, useRef, useState, useTransition } from "react";
import { Repeat, Pause, Play, Trash2 } from "lucide-react";
import {
  createGoalRecurringRule,
  deleteGoalRecurringRule,
  toggleGoalRecurringRule,
  type ActionState,
} from "@/server/actions/goal-recurring";
import { Field, MoneyInput, Input } from "@/components/ui/field";
import { SubmitButton, Button } from "@/components/ui/button";
import { formatCents } from "@/lib/money";
import { monthRefToParam, currentMonthRef } from "@/lib/dates";
import { useConfirm } from "@/components/ui/confirm-dialog";

export type PlainGoalRecurringRule = {
  id: string;
  amountCents: number;
  dayOfMonth: number;
  active: boolean;
  /** Já caiu um aporte desta regra no mês corrente? */
  generated: boolean;
};

const initial: ActionState = {};

/**
 * "Guarde R$ 200 todo dia 5 nesta meta" — o mesmo conceito de Recorrentes,
 * só que para metas. Sem regra ainda: um link abre o formulário de criar.
 * Com regra: uma linha compacta com pausar/retomar e excluir.
 */
export function GoalRecurringControl({
  goalId,
  rule,
  linkedAccountMode,
}: {
  goalId: string;
  rule: PlainGoalRecurringRule | null;
  linkedAccountMode?: string | null;
}) {
  const locale = useLocale();
  const [open, setOpen] = useState(false);
  const [state, formAction] = useActionState(createGoalRecurringRule, initial);
  const [actionError, setActionError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const confirm = useConfirm();
  const formRef = useRef<HTMLFormElement>(null);

  useEffect(() => {
    if (state.ok) {
      formRef.current?.reset();
// eslint-disable-next-line react-hooks/set-state-in-effect -- After recurring goal creation succeeds, reset its form and close the dialog.
      setOpen(false);
    }
  }, [state]);

  function runRuleAction(action: () => Promise<ActionState>) {
    setActionError(null);
    start(async () => {
      try {
        const res = await action();
        if (res.error) setActionError(res.error);
      } catch {
        setActionError(translatePlanning(locale, "Não foi possível concluir. Tente novamente."));
      }
    });
  }

  if (rule) {
    return (
      <div className={pending ? "opacity-50" : undefined}>
        <div className="mt-2 flex flex-wrap items-center gap-2 rounded-xl border bg-[var(--surface-2)] px-3 py-2 text-[0.8125rem]">
          <Repeat className="muted size-3.5 shrink-0" />
          <span className="min-w-0 flex-1">
            <strong className="tnum">{formatCents(rule.amountCents, locale)}</strong> {translatePlanning(locale, "todo dia")} {rule.dayOfMonth}
            {!rule.active ? <span className="muted"> {translatePlanning(locale, "· pausado")}</span> : null}
            {rule.active && rule.generated ? <span className="muted"> {translatePlanning(locale, "· já caiu este mês")}</span> : null}
          </span>
          <button
            type="button"
            disabled={pending}
            title={rule.active ? translatePlanning(locale, "Pausar aporte automático") : translatePlanning(locale, "Retomar aporte automático")}
            onClick={() => runRuleAction(() => toggleGoalRecurringRule(rule.id, !rule.active))}
            className="min-h-11 min-w-11 muted cursor-pointer rounded-lg p-1.5 hover:bg-[var(--surface)]"
          >
            {rule.active ? <Pause className="size-3.5" /> : <Play className="size-3.5" />}
          </button>
          <button
            type="button"
            disabled={pending}
            title={translatePlanning(locale, "Excluir aporte automático")}
            onClick={async () => {
              const ok = await confirm({
                title: translatePlanning(locale, "Excluir este aporte automático?"),
                confirmLabel: translatePlanning(locale, "Excluir"),
                tone: "danger",
              });
              if (!ok) return;
              runRuleAction(() => deleteGoalRecurringRule(rule.id));
            }}
            className="inline-flex items-center justify-center min-h-11 min-w-11 muted cursor-pointer rounded-lg p-1.5 hover:bg-[var(--color-money-out-soft)] hover:text-[var(--text-out)]"
          >
            <Trash2 className="size-3.5" />
          </button>
        </div>
        {actionError ? <p role="alert" className="mt-1.5 text-xs text-[var(--text-out)]">{actionError}</p> : null}
      </div>
    );
  }

  if (!rule && linkedAccountMode === "integracao") {
    return (
      <p className="muted mt-2 text-xs">
        {translatePlanning(locale, "Saldo sincronizado via Open Finance — aporte recorrente manual indisponível.")}
      </p>
    );
  }

  return (
    <div className="mt-2">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        className="min-h-11 min-w-11 inline-flex cursor-pointer items-center gap-1.5 text-[0.8125rem] font-medium text-[var(--text-brand)] hover:underline"
      >
        <Repeat className="size-3.5" />
        {open ? translatePlanning(locale, "Fechar") : translatePlanning(locale, "Configurar aporte automático")}
      </button>

      {open ? (
        <form
          ref={formRef}
          action={formAction}
          className="mt-2 flex flex-wrap items-end gap-2 rounded-xl border bg-[var(--surface-2)] p-3"
        >
          <input type="hidden" name="goalId" value={goalId} />
          <input type="hidden" name="startMonth" value={monthRefToParam(currentMonthRef())} />
          <div className="min-w-28 flex-1">
            <Field label={translatePlanning(locale, "Valor")}>
              <MoneyInput className="min-h-12 min-w-0 max-w-full text-base!" name="amount" inputMode="decimal" placeholder={translatePlanning(locale, "0,00")} required />
            </Field>
          </div>
          <div className="w-24">
            <Field label={translatePlanning(locale, "Dia do mês")}>
              <Input className="min-h-12 min-w-0 max-w-full text-base!" name="dayOfMonth" type="number" min={1} max={31} defaultValue={5} required />
            </Field>
          </div>
          <SubmitButton className="min-h-11 min-w-11" size="sm" pendingLabel={translatePlanning(locale, "Criando...")}>
            {translatePlanning(locale, "Guardar")} </SubmitButton>
          <Button className="min-h-11 min-w-11" type="button" size="sm" variant="outline" onClick={() => setOpen(false)}>
            {translatePlanning(locale, "Cancelar")} </Button>
          {state.error ? (
            <p role="alert" className="w-full text-[0.75rem] text-[var(--text-out)]">{state.error}</p>
          ) : null}
        </form>
      ) : null}
    </div>
  );
}
