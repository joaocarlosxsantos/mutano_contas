"use client";

import { translatePlanning } from "@/lib/i18n/dictionaries/planning";
import { useLocale } from "@/lib/i18n/context";
import { useState, useTransition } from "react";
import { Trash2 } from "lucide-react";
import { deleteDebt, updateDebtField } from "@/server/actions/debts";
import { formatCents, formatCentsPlain } from "@/lib/money";
import { DEBT_KIND_LABEL, annualRateFromMonthly } from "@/lib/debts";
import { cn } from "@/lib/cn";
import { useConfirm } from "@/components/ui/confirm-dialog";
import { Hint } from "@/components/ui/hint";

import { DebtPaymentsSection } from "./debt-payments-section";
import type { DebtPayment } from "@/lib/debt-payment-note";

type Debt = {
  payments: DebtPayment[];
  id: string;
  name: string;
  creditor: string | null;
  kind: string;
  balanceCents: number;
  monthlyRateBps: number;
  minimumPaymentCents: number;
  dueDay: number;
  monthlyInterestCents: number;
  paidSoFarCents: number;
};

export function DebtList({ debts }: { debts: Debt[] }) {
  return (
    <ul className="divide-y">
      {debts.map((debt) => (
        <Row key={debt.id} debt={debt} />
      ))}
    </ul>
  );
}

function Row({ debt }: { debt: Debt }) {
  const locale = useLocale();
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const confirm = useConfirm();

  return (
    <li className={cn("px-5 py-4 transition-opacity", pending && "opacity-50")}>
      <div className="mb-3 flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <h3 title={debt.name} className="min-w-0 break-words text-[0.9375rem] font-semibold [overflow-wrap:anywhere]">{debt.name}</h3>
            {DEBT_KIND_LABEL[debt.kind] &&
            DEBT_KIND_LABEL[debt.kind].toLowerCase() !== debt.name.trim().toLowerCase() ? (
              <span className="muted rounded-md bg-[var(--surface-2)] px-1.5 py-0.5 text-xs font-medium ring-1 ring-[var(--border)] ring-inset">
                {translatePlanning(locale, DEBT_KIND_LABEL[debt.kind])}
              </span>
            ) : null}
          </div>
          <p className="muted mt-1 text-xs">
            {debt.creditor ? `${debt.creditor} · ` : ""}{translatePlanning(locale, "vence todo dia")} {debt.dueDay}
            {debt.paidSoFarCents > 0 ? translatePlanning(locale, " · já abatido {0}", formatCents(debt.paidSoFarCents, locale)) : ""}
          </p>
        </div>

        <button
          type="button"
          aria-label={translatePlanning(locale, "Excluir {0}", debt.name)}
          disabled={pending}
          onClick={async () => {
            const ok = await confirm({
              title: translatePlanning(locale, "Excluir a dívida \"{0}\"?", debt.name),
              confirmLabel: translatePlanning(locale, "Excluir"),
              tone: "danger",
            });
            if (!ok) return;
            start(async () => {
              setError(null);
              try {
                const result = await deleteDebt(debt.id);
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
              className="min-h-11 min-w-11 ml-auto text-[0.75rem] font-medium hover:underline"
            >
              {translatePlanning(locale, "Fechar")} </button>
          </Hint>
        </div>
      )}

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        <EditableField
          label={translatePlanning(locale, "Saldo devedor")}
          value={formatCentsPlain(debt.balanceCents, locale)}
          prefix="R$"
          onSave={(value) => updateDebtField({ id: debt.id, field: "balance", value })}
          onError={setError}
        />
        <EditableField
          label={translatePlanning(locale, "Juros ao mês")}
          value={(debt.monthlyRateBps / 100).toFixed(2).replace(".", locale === "en" ? "." : ",")}
          suffix="%"
          onSave={(value) => updateDebtField({ id: debt.id, field: "rate", value })}
          onError={setError}
        />
        <EditableField
          label={translatePlanning(locale, "Parcela mínima")}
          value={formatCentsPlain(debt.minimumPaymentCents, locale)}
          prefix="R$"
          onSave={(value) => updateDebtField({ id: debt.id, field: "minimum", value })}
          onError={setError}
        />
      </div>

      <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs">
        {debt.monthlyRateBps > 0 ? (
          <>
            <span className="font-medium text-[var(--text-out)]">
              {translatePlanning(locale, "Custa")} {formatCents(debt.monthlyInterestCents, locale)} {translatePlanning(locale, "por mês só de juros")} </span>
            <span className="muted">
              {(debt.monthlyRateBps / 100).toLocaleString(locale === "en" ? "en-US" : "pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}{translatePlanning(locale, "% a.m.")} ≈ {annualRateFromMonthly(debt.monthlyRateBps).toLocaleString(locale === "en" ? "en-US" : "pt-BR")}{translatePlanning(locale, "% ao ano")} </span>
          </>
        ) : (
          <span className="muted">{translatePlanning(locale, "Sem juros informados")}</span>
        )}
      </div>

      <DebtPaymentsSection debt={debt} />
    </li>
  );
}

export async function saveEditableFieldValue(params: {
  current: string;
  value: string;
  onSave: (value: string) => Promise<{ error?: string; ok?: boolean }>;
  onError: (message: string | null) => void;
  fallbackError: string;
}): Promise<{ ok: boolean; nextValue: string }> {
  if (params.current.trim() === params.value.trim()) {
    return { ok: true, nextValue: params.current };
  }
  params.onError(null);
  try {
    const res = await params.onSave(params.current);
    if (res?.error) {
      params.onError(res.error);
      return { ok: false, nextValue: params.current };
    }
    return { ok: true, nextValue: params.current };
  } catch {
    params.onError(params.fallbackError);
    return { ok: false, nextValue: params.current };
  }
}

function EditableField({
  label,
  value,
  prefix,
  suffix,
  onSave,
  onError,
}: {
  label: string;
  value: string;
  prefix?: string;
  suffix?: string;
  onSave: (value: string) => Promise<{ error?: string; ok?: boolean }>;
  onError: (message: string | null) => void;
}) {
  const locale = useLocale();
  const [current, setCurrent] = useState(value);
  const [synced, setSynced] = useState(value);
  const [pending, start] = useTransition();

  if (value !== synced) {
    setSynced(value);
    setCurrent(value);
  }

  return (
    <label className="block">
      <span className="muted mb-1 block text-xs">{label}</span>
      <span className="relative block">
        {prefix ? (
          <span className="muted pointer-events-none absolute top-1/2 left-2.5 -translate-y-1/2 text-xs">
            {prefix}
          </span>
        ) : null}
        <input
          value={current}
          onChange={(e) => setCurrent(e.target.value)}
          onBlur={() => {
            if (current.trim() === value.trim()) return;
            start(async () => {
              const result = await saveEditableFieldValue({
                current,
                value,
                onSave,
                onError,
                fallbackError: translatePlanning(locale, "Não foi possível concluir. Tente novamente."),
              });
              setCurrent(result.nextValue);
            });
          }}
          onKeyDown={(e) => {
            if (e.key === "Enter") e.currentTarget.blur();
          }}
          inputMode="decimal"
          disabled={pending}
          className={["min-h-12 min-w-0 max-w-full text-base!", cn("input-base tnum h-9 py-0 text-right text-[0.8125rem]", prefix && "pl-8", suffix && "pr-7")].filter(Boolean).join(" ")}
        />
        {suffix ? (
          <span className="muted pointer-events-none absolute top-1/2 right-2.5 -translate-y-1/2 text-xs">
            {suffix}
          </span>
        ) : null}
      </span>
    </label>
  );
}
