"use client";

import { useState, useTransition } from "react";
import { CalendarClock, Check } from "lucide-react";
import { generateRecurring } from "@/server/actions/recurring";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { formatCents } from "@/lib/money";
import { useLocale } from "@/lib/i18n/context";
import { getActivityDict } from "@/lib/i18n/dictionaries/activity";
import type { MonthRef } from "@/lib/dates";

type Pending = {
  id: string;
  description: string;
  amountCents: number;
  kind: "INCOME" | "EXPENSE";
  dayOfMonth: number;
  categoryName: string | null;
  categoryColor: string | null;
};

export function PendingPanel({
  monthRef,
  monthName,
  pending,
  incomeCents,
  expenseCents,
}: {
  monthRef: MonthRef;
  monthName: string;
  pending: Pending[];
  incomeCents: number;
  expenseCents: number;
}) {
  const locale = useLocale();
  const dict = getActivityDict(locale);
  const [busy, start] = useTransition();
  const [feedback, setFeedback] = useState<{ text: string; isError?: boolean } | null>(null);

  function generate(ruleId?: string) {
    setFeedback(null);
    start(async () => {
      try {
        const { created, skippedIntegrated, error } = await generateRecurring(monthRef, ruleId);
        if (error) {
          setFeedback({ text: error, isError: true });
          return;
        }
        setFeedback({
          text: `${created}${dict[" lançamento(s) criado(s)."]}${skippedIntegrated ? ` ${skippedIntegrated}${dict[" conta(s) integrada(s) ignorada(s)."]}` : ""}`,
        });
        setTimeout(() => setFeedback(null), 4000);
      } catch {
        setFeedback({
          text: locale === "en" ? "Could not generate recurring entries. Try again." : "Não foi possível gerar os lançamentos. Tente novamente.",
          isError: true,
        });
      }
    });
  }

  return (
    <Card className="min-w-0 border-[var(--border)]">
      <div className="mb-4 flex flex-wrap items-start justify-between gap-3">
        <div className="flex items-start gap-3">
          <span className="flex size-10 shrink-0 items-center justify-center rounded-[var(--radius-button)] bg-[var(--color-save-soft)] text-[var(--text-brand)]">
            <CalendarClock className="size-5" />
          </span>
          <div>
            <h2 className="text-[0.9375rem] font-semibold tracking-tight">
              {pending.length}{dict[" recorrência(s) ainda não lançada(s) em "]}{" "}
              <span className="first-letter:uppercase">{monthName}</span>
            </h2>
            <p className="muted mt-0.5 text-[0.8125rem]">
              {formatCents(incomeCents, locale)}{dict[" a entrar · "]}{formatCents(expenseCents, locale)}{dict[" a sair"]}
            </p>
          </div>
        </div>
        <Button className="min-h-11 min-w-11" onClick={() => generate()} disabled={busy}>
          {busy ? dict["Lançando..."] : dict["Lançar todas"]}
        </Button>
      </div>

      <ul className="divide-y divide-[var(--line)] rounded-[var(--radius-card)] border border-[var(--border)]">
        {pending.map((p) => (
          <li key={p.id} className="flex items-center gap-3 px-4 py-2.5 text-[0.8125rem]">
            <span
              className="size-2.5 shrink-0 rounded-full"
              style={{ background: p.categoryColor ?? "var(--text-muted)" }}
            />
            <span className="min-w-0 flex-1 truncate font-medium">{p.description}</span>
            <span className="muted shrink-0 text-xs">{dict["dia "]}{p.dayOfMonth}</span>
            <span
              className="tnum font-mono shrink-0 font-semibold"
              style={{
                color: p.kind === "INCOME" ? "var(--text-in)" : "var(--text-out)",
              }}
            >
              {p.kind === "INCOME" ? "+" : "−"} {formatCents(p.amountCents, locale)}
            </span>
            <button
              type="button"
              onClick={() => generate(p.id)}
              disabled={busy}
              className="min-h-11 min-w-11 shrink-0 cursor-pointer rounded-lg px-2 py-1 text-xs font-medium text-[var(--text-brand)] hover:bg-[var(--surface-2)]"
            >
              {dict["lançar"]}
            </button>
          </li>
        ))}
      </ul>

      {feedback ? (
        feedback.isError ? (
          <p role="alert" className="mt-3 text-[0.8125rem] text-[var(--text-out)]">
            {feedback.text}
          </p>
        ) : (
          <p role="status" className="mt-3 inline-flex items-center gap-1.5 text-[0.8125rem] text-[var(--text-in)]">
            <Check className="size-4" />
            {feedback.text}
          </p>
        )
      ) : null}
    </Card>
  );
}
