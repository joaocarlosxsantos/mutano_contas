import type { Locale } from "./i18n/config";
import { getComponentsTranslator } from "./i18n/dictionaries/components";
import { formatDayMonth, monthLabel } from "./dates";
import { getCivilToday, invoiceCycle, toCivilUtcDate, type InvoiceCycle } from "./invoices";

export type CardCyclePreviewInput = {
  closingDay?: number | string | null;
  dueDay?: number | string | null;
  today?: Date;
  locale?: Locale;
};

export type CardCyclePreview =
  | {
      status: "incomplete";
      missingClosingDay: boolean;
      missingDueDay: boolean;
      summary: string;
    }
  | {
      status: "invalid";
      invalidClosingDay: boolean;
      invalidDueDay: boolean;
      summary: string;
    }
  | {
      status: "ready";
      closingDay: number;
      dueDay: number;
      currentCycle: InvoiceCycle;
      nextCycle: InvoiceCycle;
      bestPurchaseDate: Date;
      bestPurchaseDay: number;
      dueInSameMonthAsClose: boolean;
      closingDateLabel: string;
      dueDateLabel: string;
      bestPurchaseDateLabel: string;
      currentInvoiceLabel: string;
      nextInvoiceLabel: string;
      summary: string;
    };

type ParsedDay =
  | { kind: "empty" }
  | { kind: "invalid" }
  | { kind: "valid"; value: number };

function parseDay(raw: number | string | null | undefined): ParsedDay {
  if (raw === null || raw === undefined) return { kind: "empty" };
  if (typeof raw === "number") {
    if (!Number.isInteger(raw) || raw < 1 || raw > 31) return { kind: "invalid" };
    return { kind: "valid", value: raw };
  }
  const trimmed = raw.trim();
  if (!trimmed) return { kind: "empty" };
  if (!/^\d+$/.test(trimmed)) return { kind: "invalid" };
  const parsed = Number.parseInt(trimmed, 10);
  if (!Number.isInteger(parsed) || parsed < 1 || parsed > 31) return { kind: "invalid" };
  return { kind: "valid", value: parsed };
}

function addOneUtcCivilDay(date: Date): Date {
  return new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate() + 1, 12, 0, 0));
}

function invoiceMonthLabel(dueOn: Date, locale: Locale): string {
  return monthLabel({ year: dueOn.getUTCFullYear(), month: dueOn.getUTCMonth() + 1 }, locale);
}

/**
 * Calcula um resumo legível do ciclo atual da fatura a partir de `closingDay` e `dueDay`.
 * Função pura: não acessa banco de dados e usa `invoiceCycle` como fonte única de regra.
 */
export function buildCardCyclePreview({
  closingDay,
  dueDay,
  today,
  locale = "pt-BR",
}: CardCyclePreviewInput): CardCyclePreview {
  const t = getComponentsTranslator(locale);
  const parsedClosing = parseDay(closingDay);
  const parsedDue = parseDay(dueDay);

  if (parsedClosing.kind === "invalid" || parsedDue.kind === "invalid") {
    return {
      status: "invalid",
      invalidClosingDay: parsedClosing.kind === "invalid",
      invalidDueDay: parsedDue.kind === "invalid",
      summary: t("Use números inteiros entre 1 e 31 para fechamento e vencimento."),
    };
  }

  if (parsedClosing.kind === "empty" || parsedDue.kind === "empty") {
    const missingClosingDay = parsedClosing.kind === "empty";
    const missingDueDay = parsedDue.kind === "empty";
    const summary =
      missingClosingDay && missingDueDay
        ? t("Preencha o dia de fechamento e o dia de vencimento para ver como as compras entram na fatura.")
        : missingClosingDay
          ? t("Informe o dia de fechamento para calcular o ciclo da fatura.")
          : t("Informe o dia de vencimento para calcular o ciclo da fatura.");

    return {
      status: "incomplete",
      missingClosingDay,
      missingDueDay,
      summary,
    };
  }

  const closing = parsedClosing.value;
  const due = parsedDue.value;
  const referenceDate = today ? toCivilUtcDate(today) : getCivilToday();

  const currentCycle = invoiceCycle(referenceDate, closing, due);
  const bestPurchaseDate = addOneUtcCivilDay(currentCycle.closesOn);
  const nextCycle = invoiceCycle(bestPurchaseDate, closing, due);

  const closingDateLabel = formatDayMonth(currentCycle.closesOn, locale);
  const dueDateLabel = formatDayMonth(currentCycle.dueOn, locale);
  const bestPurchaseDateLabel = formatDayMonth(bestPurchaseDate, locale);
  const currentInvoiceLabel = invoiceMonthLabel(currentCycle.dueOn, locale);
  const nextInvoiceLabel = invoiceMonthLabel(nextCycle.dueOn, locale);

  return {
    status: "ready",
    closingDay: closing,
    dueDay: due,
    currentCycle,
    nextCycle,
    bestPurchaseDate,
    bestPurchaseDay: bestPurchaseDate.getUTCDate(),
    dueInSameMonthAsClose: due > closing,
    closingDateLabel,
    dueDateLabel,
    bestPurchaseDateLabel,
    currentInvoiceLabel,
    nextInvoiceLabel,
    summary: t(
      "Compras até {closingDate} entram na fatura de {currentInvoice} (vence em {dueDate}); compras a partir de {bestPurchaseDate} vão para a próxima fatura ({nextInvoice}).",
      {
        closingDate: closingDateLabel,
        currentInvoice: currentInvoiceLabel,
        dueDate: dueDateLabel,
        bestPurchaseDate: bestPurchaseDateLabel,
        nextInvoice: nextInvoiceLabel,
      },
    ),
  };
}
