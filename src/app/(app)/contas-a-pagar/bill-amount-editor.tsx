"use client";

import type { Locale } from "@/lib/i18n/config";
import { translatePlanning } from "@/lib/i18n/dictionaries/planning";
import { useLocale } from "@/lib/i18n/context";
import { useActionState, useEffect, useMemo, useState } from "react";
import { updateBillAmount, type ActionState } from "@/server/actions/bills";
import { Field, Input } from "@/components/ui/field";
import { Button, SubmitButton } from "@/components/ui/button";
import { useHideValues } from "@/components/privacy-values";
import { formatCents, formatCentsPlain, parseMoneyToCents } from "@/lib/money";
import { checkManualSplit } from "@/lib/bills";

const initial: ActionState = {};

export type EditorParticipant = { id: string; name: string; amountCents: number };

export type BillEditorSyncInput = {
  billId: string;
  totalCents: number;
  dueDay?: number | null;
  participants: EditorParticipant[];
  locale: Locale;
};

export type BillEditorSyncState = {
  billId: string;
  serverTotal: string;
  serverDueDay: string;
  serverAmounts: Record<string, string>;
  participantIds: string[];
  total: string;
  dueDayVal: string;
  amounts: Record<string, string>;
};

function formatParticipantAmount(amountCents: number, locale: Locale): string {
  return amountCents ? formatCentsPlain(amountCents, locale) : "";
}

export function createBillEditorSyncState(input: BillEditorSyncInput): BillEditorSyncState {
  const serverTotal = input.totalCents ? formatCentsPlain(input.totalCents, input.locale) : "";
  const serverDueDay = input.dueDay != null ? String(input.dueDay) : "";
  const serverAmounts = Object.fromEntries(
    input.participants.map((p) => [p.id, formatParticipantAmount(p.amountCents, input.locale)]),
  );
  return {
    billId: input.billId,
    serverTotal,
    serverDueDay,
    serverAmounts,
    participantIds: input.participants.map((p) => p.id),
    total: serverTotal,
    dueDayVal: serverDueDay,
    amounts: { ...serverAmounts },
  };
}

/**
 * Sincroniza apenas o que realmente mudou no servidor sem descartar o que o
 * usuário já digitou no formulário:
 * - Troca de billId reseta o rascunho inteiro;
 * - total e dueDay só atualizam quando o valor vindo do servidor muda;
 * - participants acrescenta IDs novos, remove IDs excluídos, atualiza os
 *   valores não editados pelo usuário quando o servidor recalcula e preserva
 *   os valores já editados manualmente.
 */
export function syncBillEditorState(
  current: BillEditorSyncState,
  next: BillEditorSyncInput,
): BillEditorSyncState {
  if (next.billId !== current.billId) {
    return createBillEditorSyncState(next);
  }

  const nextServerTotal = next.totalCents ? formatCentsPlain(next.totalCents, next.locale) : "";
  const nextServerDueDay = next.dueDay != null ? String(next.dueDay) : "";
  const nextIds = next.participants.map((p) => p.id);
  const nextServerAmounts = Object.fromEntries(
    next.participants.map((p) => [p.id, formatParticipantAmount(p.amountCents, next.locale)]),
  );

  const totalChanged = nextServerTotal !== current.serverTotal;
  const dueDayChanged = nextServerDueDay !== current.serverDueDay;
  const idsChanged =
    nextIds.length !== current.participantIds.length ||
    nextIds.some((id, idx) => id !== current.participantIds[idx]);
  const serverAmountsChanged =
    idsChanged ||
    next.participants.some((p) => nextServerAmounts[p.id] !== current.serverAmounts[p.id]);

  if (!totalChanged && !dueDayChanged && !serverAmountsChanged) {
    return current;
  }

  const nextAmounts = serverAmountsChanged
    ? Object.fromEntries(
        next.participants.map((p) => {
          const hasLocal = Object.hasOwn(current.amounts, p.id);
          const userEdited = hasLocal && current.amounts[p.id] !== current.serverAmounts[p.id];
          return [p.id, userEdited ? current.amounts[p.id] : nextServerAmounts[p.id]];
        }),
      )
    : current.amounts;

  return {
    billId: next.billId,
    serverTotal: nextServerTotal,
    serverDueDay: nextServerDueDay,
    serverAmounts: nextServerAmounts,
    participantIds: nextIds,
    total: totalChanged ? nextServerTotal : current.total,
    dueDayVal: dueDayChanged ? nextServerDueDay : current.dueDayVal,
    amounts: nextAmounts,
  };
}

export function applyHiddenBillEditorValues(
  formData: FormData,
  hidden: boolean,
  total: string,
  participants: EditorParticipant[],
  amounts: Record<string, string>,
): FormData {
  if (!hidden) return formData;
  formData.set("total", total);
  for (const p of participants) {
    formData.set(`amount_${p.id}`, amounts[p.id] ?? "");
  }
  return formData;
}

export function maskBillEditorServerError(error: string, locale: Locale): string {
  return error.replace(/(?:R\$|US\$|\$|€|£)\s*\d(?:[\d.,]*\d)?/g, translatePlanning(locale, "Valor oculto"));
}

/**
 * Define o valor total da conta do mês e, para conta em grupo, a divisão
 * entre as pessoas — igualmente (recalcula sozinho) ou manualmente (cada
 * campo é um valor, e a soma precisa bater exatamente com o total: o
 * indicador abaixo mostra ao vivo quanto falta ou quanto passou, antes mesmo
 * de tentar salvar).
 */
export function BillAmountEditor({
  billId,
  totalCents,
  dueDay,
  participants,
  onDone,
}: {
  billId: string;
  totalCents: number;
  dueDay?: number | null;
  participants: EditorParticipant[];
  onDone: () => void;
}) {
  const locale = useLocale();
  const { hidden } = useHideValues();
  const [mode, setMode] = useState<"EQUAL" | "MANUAL">("EQUAL");
  const [draft, setDraft] = useState<BillEditorSyncState>(() =>
    createBillEditorSyncState({ billId, totalCents, dueDay, participants, locale }),
  );

  const syncedDraft = syncBillEditorState(draft, { billId, totalCents, dueDay, participants, locale });
  if (syncedDraft !== draft) {
    setDraft(syncedDraft);
  }

  const { total, dueDayVal, amounts } = syncedDraft;

  const [state, formAction] = useActionState(
    (prev: ActionState, formData: FormData) => {
      applyHiddenBillEditorValues(formData, hidden, total, participants, amounts);
      return updateBillAmount(prev, formData);
    },
    initial,
  );

  useEffect(() => {
    if (state.ok) onDone();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state]);

  const totalCentsPreview = parseMoneyToCents(total);
  const manualCheck = useMemo(() => {
    if (mode !== "MANUAL" || !participants.length) return null;
    const values = participants.map((p) => parseMoneyToCents(amounts[p.id] ?? ""));
    return checkManualSplit(totalCentsPreview, values);
  }, [mode, participants, amounts, totalCentsPreview]);

  const visibleError = state.error
    ? hidden
      ? maskBillEditorServerError(state.error, locale)
      : state.error
    : null;

  return (
    <form action={formAction} className="space-y-3 rounded-[var(--radius-card)] border border-[var(--border)] bg-[var(--surface-2)] p-3">
      <input type="hidden" name="billId" value={billId} />
      <input type="hidden" name="mode" value={mode} />

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <Field label={translatePlanning(locale, "Valor total")}>
          <Input
            className="min-h-12 min-w-0 max-w-full text-base!"
            name={hidden ? undefined : "total"}
            type="text"
            inputMode={hidden ? undefined : "decimal"}
            placeholder={hidden ? undefined : translatePlanning(locale, "0,00")}
            required={!hidden}
            readOnly={hidden}
            data-sensitive-value="true"
            data-masked={hidden ? "true" : undefined}
            value={hidden ? (total ? "••••" : "") : total}
            onChange={hidden ? undefined : (e) => setDraft((d) => ({ ...d, total: e.target.value }))}
          />
        </Field>

        <Field label={translatePlanning(locale, "Dia de vencimento")} hint={translatePlanning(locale, "Opcional (1 a 31).")}>
          <Input className="min-h-12 min-w-0 max-w-full text-base!"
            name="dueDay"
            type="number"
            min={1}
            max={31}
            placeholder={translatePlanning(locale, "Ex.: 10")}
            value={dueDayVal}
            onChange={(e) => setDraft((d) => ({ ...d, dueDayVal: e.target.value }))}
          />
        </Field>
      </div>

      {participants.length ? (
        <>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => setMode("EQUAL")}
              className={["min-h-11 min-w-11", `flex-1 rounded-[var(--radius-button)] border px-3 py-1.5 text-[0.8125rem] font-medium transition-colors ${
                mode === "EQUAL" ? "border-[var(--text-brand)] bg-[var(--color-save-soft)] text-[var(--text-brand)]" : "border-[var(--border)] text-[var(--text-muted)]"
              }`].filter(Boolean).join(" ")}
            >
              {translatePlanning(locale, "Dividir igualmente")} </button>
            <button
              type="button"
              onClick={() => setMode("MANUAL")}
              className={["min-h-11 min-w-11", `flex-1 rounded-[var(--radius-button)] border px-3 py-1.5 text-[0.8125rem] font-medium transition-colors ${
                mode === "MANUAL" ? "border-[var(--text-brand)] bg-[var(--color-save-soft)] text-[var(--text-brand)]" : "border-[var(--border)] text-[var(--text-muted)]"
              }`].filter(Boolean).join(" ")}
            >
              {translatePlanning(locale, "Dividir manualmente")} </button>
          </div>

          {mode === "MANUAL" ? (
            <div className="space-y-2">
              {participants.map((p) => (
                <div key={p.id} className="flex items-center gap-2">
                  <span className="min-w-0 flex-1 truncate text-[0.8125rem]">{p.name}</span>
                  <Input
                    name={hidden ? undefined : `amount_${p.id}`}
                    type="text"
                    aria-label={
                      hidden
                        ? `${translatePlanning(locale, "Valor de {0}", p.name)}: ${translatePlanning(locale, "Valor oculto")}`
                        : translatePlanning(locale, "Valor de {0}", p.name)
                    }
                    inputMode={hidden ? undefined : "decimal"}
                    placeholder={hidden ? undefined : translatePlanning(locale, "0,00")}
                    readOnly={hidden}
                    data-sensitive-value="true"
                    data-masked={hidden ? "true" : undefined}
                    className="min-h-12 min-w-0 max-w-full text-base! w-28"
                    value={hidden ? (amounts[p.id] ? "••••" : "") : (amounts[p.id] ?? "")}
                    onChange={
                      hidden
                        ? undefined
                        : (e) =>
                            setDraft((d) => ({ ...d, amounts: { ...d.amounts, [p.id]: e.target.value } }))
                    }
                  />
                </div>
              ))}
              {manualCheck ? (
                <p
                  data-sensitive-value={!manualCheck.ok ? "true" : undefined}
                  data-masked={!manualCheck.ok && hidden ? "true" : undefined}
                  className={`text-[0.8125rem] font-medium ${
                    manualCheck.ok
                      ? "text-[var(--text-in)]"
                      : "text-[var(--text-out)]"
                  }`}
                >
                  {manualCheck.ok
                    ? translatePlanning(locale, "A divisão bate certinho com o total.")
                    : manualCheck.remainingCents > 0
                      ? translatePlanning(
                          locale,
                          "Falta dividir {0}.",
                          hidden
                            ? translatePlanning(locale, "Valor oculto")
                            : formatCents(manualCheck.remainingCents, locale),
                        )
                      : translatePlanning(
                          locale,
                          "Passou do total em {0}.",
                          hidden
                            ? translatePlanning(locale, "Valor oculto")
                            : formatCents(-manualCheck.remainingCents, locale),
                        )}
                </p>
              ) : null}
            </div>
          ) : null}
        </>
      ) : null}

      {visibleError ? (
        <p
          data-sensitive-value="true"
          data-masked={hidden ? "true" : undefined}
          className="text-[0.8125rem] text-[var(--text-out)]"
        >
          {visibleError}
        </p>
      ) : null}

      <div className="flex gap-2">
        <SubmitButton className="min-h-11 min-w-11" size="sm" pendingLabel={translatePlanning(locale, "Salvando...")}>
          {translatePlanning(locale, "Salvar")} </SubmitButton>
        <Button className="min-h-11 min-w-11" type="button" size="sm" variant="ghost" onClick={onDone}>
          {translatePlanning(locale, "Cancelar")} </Button>
      </div>
    </form>
  );
}
