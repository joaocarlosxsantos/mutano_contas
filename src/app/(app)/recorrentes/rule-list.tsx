"use client";

import { useState, useTransition } from "react";
import { Pause, Play, Trash2 } from "lucide-react";
import { deleteRecurringRule, toggleRecurringRule } from "@/server/actions/recurring";
import { formatCents } from "@/lib/money";
import { cn } from "@/lib/cn";
import { useConfirm } from "@/components/ui/confirm-dialog";
import { Hint } from "@/components/ui/hint";
import { useLocale } from "@/lib/i18n/context";
import { getActivityDict } from "@/lib/i18n/dictionaries/activity";
import type { MonthRef } from "@/lib/dates";

type Rule = {
  id: string;
  description: string;
  amountCents: number;
  kind: "INCOME" | "EXPENSE";
  nature: "FIXED" | "VARIABLE";
  dayOfMonth: number;
  active: boolean;
  categoryName: string | null;
  categoryColor: string | null;
  accountName: string;
  generated: boolean;
  dueThisMonth: boolean;
  endYear: number | null;
  endMonth: number | null;
};

export function RuleList({ rules, readOnly = false }: { rules: Rule[]; monthRef?: MonthRef; readOnly?: boolean }) {
  return (
    <ul className="divide-y">
      {rules.map((rule) => (
        <Row key={rule.id} rule={rule} readOnly={readOnly} />
      ))}
    </ul>
  );
}

function statusOf(rule: Rule, dict: Record<string, string>): { label: string; className: string } {
  if (!rule.active) {
    return { label: dict["pausada"], className: "bg-[var(--surface-2)] text-[var(--text-muted)]" };
  }
  if (rule.generated) {
    return {
      label: dict["lançada no mês"],
      className:
        "bg-[var(--color-money-in-soft)] text-[var(--text-in)]",
    };
  }
  if (rule.dueThisMonth) {
    return {
      label: dict["pendente"],
      className: "bg-[var(--color-save-soft)] text-[var(--text-brand)]",
    };
  }
  return { label: dict["fora do período"], className: "bg-[var(--surface-2)] text-[var(--text-muted)]" };
}

function Row({ rule, readOnly }: { rule: Rule; readOnly: boolean }) {
  const locale = useLocale();
  const dict = getActivityDict(locale);
  const [pending, start] = useTransition();
  const [actionError, setActionError] = useState<string | null>(null);
  const confirm = useConfirm();
  const status = statusOf(rule, dict);

  function runRuleAction(action: () => Promise<unknown>, fallbackMessage: string) {
    setActionError(null);
    start(async () => {
      try {
        const result = (await action()) as { error?: string } | void;
        if (result?.error) {
          setActionError(result.error);
        }
      } catch {
        setActionError(fallbackMessage);
      }
    });
  }

  return (
    <li className={cn("flex flex-wrap items-center gap-3 px-5 py-3.5", pending && "opacity-50")}>
      <span
        className="size-2.5 shrink-0 rounded-full"
        style={{ background: rule.categoryColor ?? "var(--text-muted)" }}
      />

      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-2">
          <span title={rule.description} className="min-w-0 truncate text-[0.875rem] font-medium">{rule.description}</span>
          <span className={cn("rounded-md px-1.5 py-0.5 text-xs font-medium", status.className)}>
            {status.label}
          </span>
        </div>
        <p className="muted mt-1 truncate text-xs">
          {dict["todo dia "]}{rule.dayOfMonth} · {rule.categoryName ?? dict["sem categoria"]} · {rule.accountName}
          {rule.endYear && rule.endMonth
            ? `${dict[" até "]}${String(rule.endMonth).padStart(2, "0")}/${rule.endYear}`
            : ""}
        </p>
      </div>

      <span
        className="tnum font-mono shrink-0 text-[0.9375rem] font-semibold"
        style={{
          color: rule.kind === "INCOME" ? "var(--text-in)" : "var(--text-out)",
        }}
      >
        {rule.kind === "INCOME" ? "+" : "−"} {formatCents(rule.amountCents, locale)}
      </span>

      {!readOnly ? (
        <>
          <button
            type="button"
            aria-label={rule.active ? `${dict["Pausar "]}${rule.description}` : `${dict["Retomar "]}${rule.description}`}
            title={rule.active ? dict["Pausar"] : dict["Retomar"]}
            disabled={pending}
            onClick={() =>
              runRuleAction(
                () => toggleRecurringRule(rule.id, !rule.active),
                dict["Não foi possível atualizar a recorrência. Tente novamente."],
              )
            }
            className="min-h-11 min-w-11 muted shrink-0 cursor-pointer rounded-lg p-2.5 hover:bg-[var(--surface-2)]"
          >
            {rule.active ? <Pause className="size-4" /> : <Play className="size-4" />}
          </button>

          <button
            type="button"
            aria-label={`${dict["Excluir "]}${rule.description}`}
            disabled={pending}
            onClick={async () => {
              const ok = await confirm({
                title: `${dict["Excluir a recorrência \""]}${rule.description}${dict["\"?"]}`,
                description: dict["Os lançamentos já criados continuam no histórico."],
                confirmLabel: dict["Excluir"],
                tone: "danger",
              });
              if (!ok) return;
              runRuleAction(
                () => deleteRecurringRule(rule.id),
                dict["Não foi possível excluir a recorrência. Tente novamente."],
              );
            }}
            className="inline-flex items-center justify-center min-h-11 min-w-11 muted shrink-0 cursor-pointer rounded-lg p-2.5 hover:bg-[var(--color-money-out-soft)] hover:text-[var(--text-out)]"
          >
            <Trash2 className="size-4" />
          </button>
        </>
      ) : null}

      {actionError ? (
        <div role="alert" className="w-full pt-1">
          <Hint tone="warn" className="flex items-center justify-between gap-2">
            <span>{actionError}</span>
            <button
              type="button"
              onClick={() => setActionError(null)}
              className="ml-auto min-h-11 min-w-11 shrink-0 cursor-pointer text-xs font-medium hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--acento)]"
            >
              {dict["Fechar"]}
            </button>
          </Hint>
        </div>
      ) : null}
    </li>
  );
}
