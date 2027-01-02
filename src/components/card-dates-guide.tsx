"use client";

import { useState } from "react";
import { CalendarClock, ChevronDown, HelpCircle, TriangleAlert } from "lucide-react";
import { Field, Input } from "@/components/ui/field";
import { buildCardCyclePreview } from "@/lib/card-cycle-preview";
import { cn } from "@/lib/cn";
import type { Locale } from "@/lib/i18n/config";
import { useLocale } from "@/lib/i18n/context";
import { getComponentsTranslator } from "@/lib/i18n/dictionaries/components";

type CardDatesFieldsProps = {
  defaultClosingDay?: number | null;
  defaultDueDay?: number | null;
  today?: Date;
  locale?: Locale;
};

export function CardDatesFields({
  defaultClosingDay,
  defaultDueDay,
  today,
  locale: propLocale,
}: CardDatesFieldsProps) {
  const contextLocale = useLocale();
  const locale = propLocale ?? contextLocale;
  const t = getComponentsTranslator(locale);

  const [closingDay, setClosingDay] = useState(
    defaultClosingDay != null ? String(defaultClosingDay) : "",
  );
  const [dueDay, setDueDay] = useState(
    defaultDueDay != null ? String(defaultDueDay) : "",
  );

  const preview = buildCardCyclePreview({
    closingDay,
    dueDay,
    today,
    locale,
  });

  const previewToneClass =
    preview.status === "invalid"
      ? "border-[var(--text-warn)]/30 bg-[var(--warn-soft)] text-[var(--text-warn)]"
      : preview.status === "ready"
        ? "border-[var(--border)] bg-[var(--surface)] text-[var(--text)]"
        : "border-[var(--border)] bg-[var(--surface)] text-[var(--text-muted)]";

  return (
    <div className="min-w-0 space-y-3">
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <Field label={t("Dia de fechamento")}>
          <Input
            className="min-h-12 min-w-0 max-w-full text-base!"
            name="closingDay"
            type="number"
            inputMode="numeric"
            min={1}
            max={31}
            value={closingDay}
            onChange={(event) => setClosingDay(event.target.value)}
            placeholder={t("Ex.: 1")}
          />
        </Field>
        <Field label={t("Dia de vencimento")}>
          <Input
            className="min-h-12 min-w-0 max-w-full text-base!"
            name="dueDay"
            type="number"
            inputMode="numeric"
            min={1}
            max={31}
            value={dueDay}
            onChange={(event) => setDueDay(event.target.value)}
            placeholder={t("Ex.: 10")}
          />
        </Field>
      </div>

      <div
        role="status"
        aria-live="polite"
        aria-label={t("Prévia do ciclo da fatura")}
        className={cn(
          "flex min-w-0 items-start gap-2.5 rounded-[var(--radius-md)] border px-3 py-2.5 text-xs leading-relaxed",
          previewToneClass,
        )}
      >
        {preview.status === "invalid" ? (
          <TriangleAlert aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
        ) : (
          <CalendarClock aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-[var(--text-muted)]" />
        )}
        <p className="min-w-0 break-words">{preview.summary}</p>
      </div>

      <details className="group min-w-0 rounded-[var(--radius-md)] border border-[var(--border)] bg-[var(--surface)]">
        <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-2 px-3 py-2 text-xs font-medium text-[var(--text)] select-none [&::-webkit-details-marker]:hidden">
          <span className="flex min-w-0 items-center gap-2">
            <HelpCircle aria-hidden="true" className="size-4 shrink-0 text-[var(--text-muted)]" />
            <span className="min-w-0 break-words">{t("Como encontrar no app do banco")}</span>
          </span>
          <ChevronDown
            aria-hidden="true"
            className="size-4 shrink-0 text-[var(--text-muted)] transition-transform group-open:rotate-180"
          />
        </summary>
        <ol className="list-decimal space-y-2 border-t border-[var(--border)] px-3 py-3 pl-7 text-xs leading-relaxed text-[var(--text-muted)]">
          <li className="min-w-0 break-words">
            <strong className="font-semibold text-[var(--text)]">{t("Dia de fechamento (corte):")}</strong>{" "}
            {t("dia em que a fatura fecha (diferente do \"melhor dia de compra\", que normalmente é 1 dia depois).")}
          </li>
          <li className="min-w-0 break-words">
            <strong className="font-semibold text-[var(--text)]">{t("Dia de vencimento:")}</strong>{" "}
            {t("dia limite de pagamento da fatura (no Open Finance, é preenchido/conferido pelas faturas do banco).")}
          </li>
          <li className="min-w-0 break-words">
            <strong className="font-semibold text-[var(--text)]">{t("Por que importa:")}</strong>{" "}
            {t("define em qual mês caem compras novas e parcelas futuras.")}
          </li>
        </ol>
      </details>
    </div>
  );
}
