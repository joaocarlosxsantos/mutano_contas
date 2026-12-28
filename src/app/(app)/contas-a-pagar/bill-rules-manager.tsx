"use client";

import { translatePlanning } from "@/lib/i18n/dictionaries/planning";
import { useLocale } from "@/lib/i18n/context";
import { useState, useTransition } from "react";
import { Pause, Play, Trash2, Users } from "lucide-react";
import { deleteBillRule, toggleBillRule } from "@/server/actions/bills";
import { useConfirm } from "@/components/ui/confirm-dialog";
import type { MonthRef } from "@/lib/dates";

export type PlainBillRule = {
  id: string;
  name: string;
  type: "INDIVIDUAL" | "GROUP";
  active: boolean;
  groupingName: string | null;
  participants: { id: string; name: string }[];
  generated: boolean;
};

/**
 * Lista de todas as regras recorrentes (independente do mês) com
 * pausar/retomar e excluir. Contas já geradas continuam existindo mesmo se a
 * regra for excluída (viram avulsas) — ver comentário em `deleteBillRule`.
 */
export function BillRulesManager({ rules, monthRef }: { rules: PlainBillRule[]; monthRef: MonthRef }) {
  const locale = useLocale();
  const [pending, start] = useTransition();
  const [actionError, setActionError] = useState<string | null>(null);
  const confirm = useConfirm();

  if (!rules.length) {
    return <p className="muted text-[0.8125rem]">{translatePlanning(locale, "Nenhuma conta recorrente ainda.")}</p>;
  }

  function runRuleAction(action: () => Promise<{ error?: string }>) {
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

  async function remove(id: string, name: string) {
    const ok = await confirm({
      title: translatePlanning(locale, "Excluir a regra \"{0}\"?", name),
      description: translatePlanning(locale, "As contas já geradas de meses anteriores continuam salvas, só viram avulsas."),
      confirmLabel: translatePlanning(locale, "Excluir"),
      tone: "danger",
    });
    if (!ok) return;
    runRuleAction(() => deleteBillRule(id));
  }

  return (
    <div className="space-y-2">
    {actionError ? <p role="alert" className="text-xs text-[var(--text-out)]">{actionError}</p> : null}
    <ul className={`divide-y divide-[var(--border)] rounded-[var(--radius-card)] border border-[var(--border)] ${pending ? "opacity-60" : ""}`}>
      {rules.map((r) => (
        <li key={r.id} className="px-3 py-2.5">
          <div className="flex items-center gap-2">
            <div className="min-w-0 flex-1">
              <p className="truncate text-[0.8125rem] font-medium">
                {r.name}
                {r.type === "GROUP" ? <Users className="muted ml-1.5 inline size-3 align-middle" /> : null}
              </p>
              <p className="muted truncate text-xs">
                {r.groupingName ? `${r.groupingName} · ` : ""}
                {!r.active
                  ? "pausada"
                  : r.generated
                    ? translatePlanning(locale, "já gerada em {0}/{1}", monthRef.month, monthRef.year)
                    : translatePlanning(locale, "pendente este mês")}
                {r.type === "GROUP" && r.participants.length
                  ? ` · ${r.participants.map((p) => p.name).join(", ")}`
                  : ""}
              </p>
            </div>
            <button
              type="button"
              title={r.active ? translatePlanning(locale, "Pausar") : translatePlanning(locale, "Retomar")}
              onClick={() => runRuleAction(() => toggleBillRule(r.id, !r.active))}
              className="min-h-11 min-w-11 muted cursor-pointer rounded-lg p-1.5 hover:bg-[var(--surface-2)]"
            >
              {r.active ? <Pause className="size-3.5" /> : <Play className="size-3.5" />}
            </button>
            <button
              type="button"
              title={translatePlanning(locale, "Excluir regra")}
              onClick={() => void remove(r.id, r.name)}
              className="inline-flex items-center justify-center min-h-11 min-w-11 muted cursor-pointer rounded-lg p-1.5 hover:bg-[var(--color-money-out-soft)] hover:text-[var(--text-out)]"
            >
              <Trash2 className="size-3.5" />
            </button>
          </div>
        </li>
      ))}
    </ul>
    </div>
  );
}
