"use client";

import { translatePlanning } from "@/lib/i18n/dictionaries/planning";
import { useLocale } from "@/lib/i18n/context";
import { useState, useTransition } from "react";
import { updateGoalOrigin } from "@/server/actions/goals";
import { Button } from "@/components/ui/button";
import { Select } from "@/components/ui/field";
import { Hint } from "@/components/ui/hint";

export type OriginAccount = {
  id: string;
  name: string;
  type: string;
  institution: string | null;
  financeMode?: string;
};

export function resolveOriginLabel(accountId: string | null | undefined, accounts: OriginAccount[], externalLabel: string): string {
  if (!accountId) return externalLabel;
  const match = accounts.find((a) => a.id === accountId);
  return match ? match.name : externalLabel;
}

export function GoalOriginBadge({
  accountId,
  accounts,
}: {
  accountId: string | null | undefined;
  accounts: OriginAccount[];
}) {
  const locale = useLocale();
  const label = resolveOriginLabel(accountId, accounts, translatePlanning(locale, "Origem externa"));

  return (
    <span className="muted rounded-md bg-[var(--surface-2)] px-1.5 py-0.5 text-xs font-medium ring-1 ring-[var(--border)] ring-inset">
      {translatePlanning(locale, "Origem:")} {label}
    </span>
  );
}

export function GoalOriginEditor({
  goalId,
  accountId,
  accounts,
  open,
  onClose,
}: {
  goalId: string;
  accountId: string | null | undefined;
  accounts: OriginAccount[];
  open: boolean;
  onClose: () => void;
}) {
  const locale = useLocale();
  const serverAccountId = accountId ?? "";
  const [selected, setSelected] = useState(serverAccountId);
  const [syncedState, setSyncedState] = useState(`${open}:${serverAccountId}`);
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);

  const currentSyncKey = `${open}:${serverAccountId}`;
  if (currentSyncKey !== syncedState) {
    setSyncedState(currentSyncKey);
    if (open) {
      setSelected(serverAccountId);
      setError(null);
    }
  }

  if (!open) return null;

  return (
    <div className="mt-3 rounded-xl border bg-[var(--surface-2)] p-3">
      <div className="flex flex-wrap items-end gap-2">
        <div className="min-w-44 flex-1">
          <label className="mb-1.5 block text-xs font-medium" htmlFor={`goal-origin-${goalId}`}>
            {translatePlanning(locale, "Origem do valor")}
          </label>
          <Select
            id={`goal-origin-${goalId}`}
            className="min-h-11 min-w-0 max-w-full text-base!"
            value={selected}
            disabled={pending}
            onChange={(e) => setSelected(e.target.value)}
          >
            <option value="">{translatePlanning(locale, "Origem externa (fora das contas)")}</option>
            {accounts.map((a) => (
              <option key={a.id} value={a.id}>
                {a.name} ({translatePlanning(locale, a.type)})
              </option>
            ))}
          </Select>
        </div>
        <Button
          type="button"
          size="sm"
          className="min-h-11 min-w-11"
          disabled={pending}
          onClick={() => {
            setError(null);
            start(async () => {
              try {
                const result = await updateGoalOrigin(goalId, selected || null);
                if (result.error) {
                  setError(result.error);
                  return;
                }
                onClose();
              } catch {
                setError(translatePlanning(locale, "Não foi possível concluir. Tente novamente."));
              }
            });
          }}
        >
          {pending ? translatePlanning(locale, "Salvando...") : translatePlanning(locale, "Salvar")}
        </Button>
        <Button type="button" variant="outline" size="sm" className="min-h-11 min-w-11" disabled={pending} onClick={onClose}>
          {translatePlanning(locale, "Fechar")}
        </Button>
      </div>

      {error ? (
        <div className="mt-2" role="alert">
          <Hint tone="warn">{error}</Hint>
        </div>
      ) : null}
    </div>
  );
}
