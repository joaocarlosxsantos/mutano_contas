import {
  clusterInstallmentItems,
  MAX_INSTALLMENT_TOTAL,
  normalizeInstallmentDescription,
} from "@/lib/card-installments";
import { addMonthsKeepingDay } from "@/lib/installments";
import { invoiceRefForInstallment, resolveTransactionInvoiceRef } from "@/lib/invoices";
import { anchorPluggyCivilDate } from "./cutoff";

const ISO_DATE_PREFIX_RE = /^(\d{4})-(\d{2})-(\d{2})/;

/**
 * Extrai o dia civil (1..31) de uma data ISO (com ou sem offset) ou Date UTC.
 * Valida ano/mês/dia no calendário para rejeitar datas impossíveis (ex.: 2026-02-31).
 */
export function extractCivilDayFromIsoDate(value: string | Date | null | undefined): number | null {
  if (!value) return null;
  if (value instanceof Date) {
    if (Number.isNaN(value.getTime())) return null;
    const day = value.getUTCDate();
    return day >= 1 && day <= 31 ? day : null;
  }
  const trimmed = value.trim();
  const match = ISO_DATE_PREFIX_RE.exec(trimmed);
  if (match) {
    const year = Number(match[1]);
    const month = Number(match[2]);
    const day = Number(match[3]);
    if (month < 1 || month > 12 || day < 1 || day > 31) return null;
    const check = new Date(Date.UTC(year, month - 1, day));
    if (
      check.getUTCFullYear() !== year ||
      check.getUTCMonth() !== month - 1 ||
      check.getUTCDate() !== day
    ) {
      return null;
    }
    return day;
  }
  const parsed = new Date(trimmed);
  if (Number.isNaN(parsed.getTime())) return null;
  const day = parsed.getUTCDate();
  return day >= 1 && day <= 31 ? day : null;
}

/**
 * Extrai `closingDay` e `dueDay` a partir dos metadados do cartão na Pluggy:
 * - `closingDay`: somente quando `creditData.balanceCloseDate` vier preenchido (nunca `null`).
 * - `dueDay`: primeiro `creditData.balanceDueDate`; senão, moda dos dias em `billDueDates`
 *   (desempate pelo menor dia, pois feriados/fins de semana só adiam o vencimento).
 */
export function extractCardCycleDaysFromPluggy(input: {
  creditData?: { balanceCloseDate?: string | null; balanceDueDate?: string | null } | null;
  billDueDates?: ReadonlyArray<string | Date | null | undefined>;
}): { closingDay: number | null; dueDay: number | null } {
  const closingDay = extractCivilDayFromIsoDate(input.creditData?.balanceCloseDate);
  const directDueDay = extractCivilDayFromIsoDate(input.creditData?.balanceDueDate);
  if (directDueDay !== null) {
    return { closingDay, dueDay: directDueDay };
  }

  const freq = new Map<number, number>();
  for (const raw of input.billDueDates ?? []) {
    const day = extractCivilDayFromIsoDate(raw);
    if (day === null) continue;
    freq.set(day, (freq.get(day) ?? 0) + 1);
  }

  let dueDay: number | null = null;
  let bestCount = 0;
  for (const [day, count] of freq) {
    if (count > bestCount || (count === bestCount && (dueDay === null || day < dueDay))) {
      bestCount = count;
      dueDay = day;
    }
  }

  return { closingDay, dueDay };
}

export type CardInstallmentScheduleEntry = {
  description: string;
  amountCents: number;
  status: "POSTED" | "PENDING";
  isCardBillCredit: boolean;
  date: Date;
  invoiceRef: string | null;
  installmentNumber: number | null;
  installmentTotal: number | null;
  purchaseDateRaw: string | null;
  hasOfficialBillRef: boolean;
  hasExplicitBillPostDate: boolean;
  billForecastDate: string | null;
};

function partitionDuplicateInstallments<T extends CardInstallmentScheduleEntry>(items: T[]): T[][] {
  const seenNumbers = new Set<number>();
  let hasDuplicate = false;
  for (const item of items) {
    const k = item.installmentNumber!;
    if (seenNumbers.has(k)) {
      hasDuplicate = true;
      break;
    }
    seenNumbers.add(k);
  }
  if (!hasDuplicate) return [items];

  const sorted = [...items].sort((a, b) => {
    const numDiff = a.installmentNumber! - b.installmentNumber!;
    if (numDiff !== 0) return numDiff;
    return a.date.getTime() - b.date.getTime();
  });

  type SubGroup = {
    items: T[];
    usedNumbers: Set<number>;
    seedNumber: number;
    seedDate: Date;
    purchaseYmd: string | null;
  };
  const subGroups: SubGroup[] = [];

  for (const item of sorted) {
    const k = item.installmentNumber!;
    const itemPurchaseYmd = item.purchaseDateRaw ? item.purchaseDateRaw.slice(0, 10) : null;

    let bestGroup: SubGroup | null = null;
    let bestScore = Number.POSITIVE_INFINITY;

    for (const group of subGroups) {
      if (group.usedNumbers.has(k)) continue;
      if (itemPurchaseYmd && group.purchaseYmd) {
        if (itemPurchaseYmd === group.purchaseYmd) {
          bestGroup = group;
          bestScore = 0;
          break;
        }
        continue;
      }
      const sameDateDiff = Math.abs(item.date.getTime() - group.seedDate.getTime());
      const expectedDate = addMonthsKeepingDay(group.seedDate, k - group.seedNumber);
      const expectedDiff = Math.abs(item.date.getTime() - expectedDate.getTime());
      const score = item.status === "PENDING" ? Math.min(sameDateDiff, expectedDiff) : expectedDiff;
      if (score < bestScore) {
        bestScore = score;
        bestGroup = group;
      }
    }

    if (bestGroup) {
      bestGroup.items.push(item);
      bestGroup.usedNumbers.add(k);
      if (!bestGroup.purchaseYmd && itemPurchaseYmd) {
        bestGroup.purchaseYmd = itemPurchaseYmd;
      }
    } else {
      subGroups.push({
        items: [item],
        usedNumbers: new Set([k]),
        seedNumber: k,
        seedDate: item.date,
        purchaseYmd: itemPurchaseYmd,
      });
    }
  }

  return subGroups.map((g) => g.items);
}

/**
 * Resolve em nível de grupo `1..N` parcelas `PENDING` (`k > 1`) empilhadas na mesma
 * data/fatura ou regressivas no batch da Pluggy, avançando `date` e `invoiceRef`
 * mês a mês a partir da âncora do grupo (`1/N`, `purchaseDate` ou `POSTED` anterior).
 *
 * Parcelas `POSTED` são sempre preservadas intactas.
 * Idempotente: depende apenas dos dados do payload atual, nunca produzindo deslocamento duplo.
 */
export function resolveCardInstallmentSchedule<T extends CardInstallmentScheduleEntry>(
  entries: T[],
  cycle: { closingDay: number | null; dueDay: number | null },
): void {
  const eligible = entries.filter(
    (entry) =>
      !entry.isCardBillCredit &&
      entry.installmentNumber !== null &&
      entry.installmentTotal !== null &&
      Number.isInteger(entry.installmentNumber) &&
      Number.isInteger(entry.installmentTotal) &&
      entry.installmentNumber >= 1 &&
      entry.installmentTotal >= 2 &&
      entry.installmentTotal <= MAX_INSTALLMENT_TOTAL &&
      entry.installmentNumber <= entry.installmentTotal,
  );

  if (eligible.length === 0) return;

  const clusters = clusterInstallmentItems(eligible, (item) => ({
    bucketKey: `${normalizeInstallmentDescription(item.description, item.installmentNumber, item.installmentTotal)}|${item.installmentTotal}`,
    amountAbs: Math.abs(item.amountCents),
    installmentTotal: item.installmentTotal!,
  }));

  for (const cluster of clusters) {
    const groups = partitionDuplicateInstallments(cluster.items);

    for (const group of groups) {
      const sorted = [...group].sort((a, b) => a.installmentNumber! - b.installmentNumber!);

      const firstInstallment = sorted.find((item) => item.installmentNumber === 1) ?? null;
      const itemWithPurchaseDate = sorted.find((item) => Boolean(item.purchaseDateRaw)) ?? null;
      const postedItems = sorted.filter((item) => item.status === "POSTED");
      const latestPosted = postedItems.length > 0 ? postedItems[postedItems.length - 1]! : null;

      let anchorK: number;
      let anchorDate: Date;
      let anchorRef: string | null;

      if (firstInstallment) {
        anchorK = 1;
        anchorDate = firstInstallment.date;
        anchorRef =
          firstInstallment.invoiceRef ??
          resolveTransactionInvoiceRef({
            accountType: "CREDIT_CARD",
            closingDay: cycle.closingDay,
            dueDay: cycle.dueDay,
            date: firstInstallment.date,
          });
      } else if (itemWithPurchaseDate?.purchaseDateRaw) {
        anchorK = 1;
        anchorDate = anchorPluggyCivilDate(itemWithPurchaseDate.purchaseDateRaw.slice(0, 10));
        anchorRef = resolveTransactionInvoiceRef({
          accountType: "CREDIT_CARD",
          closingDay: cycle.closingDay,
          dueDay: cycle.dueDay,
          date: anchorDate,
        });
      } else if (latestPosted) {
        anchorK = latestPosted.installmentNumber!;
        anchorDate = latestPosted.date;
        anchorRef =
          latestPosted.invoiceRef ??
          resolveTransactionInvoiceRef({
            accountType: "CREDIT_CARD",
            closingDay: cycle.closingDay,
            dueDay: cycle.dueDay,
            date: latestPosted.date,
          });
      } else {
        const earliest = sorted[0]!;
        anchorK = earliest.installmentNumber!;
        anchorDate = earliest.date;
        anchorRef =
          earliest.invoiceRef ??
          resolveTransactionInvoiceRef({
            accountType: "CREDIT_CARD",
            closingDay: cycle.closingDay,
            dueDay: cycle.dueDay,
            date: earliest.date,
          });
      }

      let prevEffectiveDate: Date | null = null;
      let prevEffectiveRef: string | null = null;

      for (const item of sorted) {
        const k = item.installmentNumber!;

        // Preserva sempre parcelas POSTED intactas.
        if (item.status === "POSTED" || k <= anchorK) {
          prevEffectiveDate = item.date;
          if (item.invoiceRef) prevEffectiveRef = item.invoiceRef;
          continue;
        }

        // Parcela PENDING com k > anchorK: verifica evidência de empilhamento/regressão
        // ou avanço determinístico via purchaseDate quando não há bill oficial/explícita.
        const dateStackedOrRegressive =
          item.date.getTime() <= anchorDate.getTime() ||
          (prevEffectiveDate !== null && item.date.getTime() <= prevEffectiveDate.getTime());
        const refStackedOrRegressive =
          (item.invoiceRef !== null && anchorRef !== null && item.invoiceRef <= anchorRef) ||
          (item.invoiceRef !== null && prevEffectiveRef !== null && item.invoiceRef <= prevEffectiveRef);
        const canAdvanceFromPurchase =
          !item.hasOfficialBillRef &&
          !item.billForecastDate &&
          !item.hasExplicitBillPostDate &&
          Boolean(item.purchaseDateRaw);

        if (dateStackedOrRegressive || refStackedOrRegressive || canAdvanceFromPurchase) {
          const monthsAhead = k - anchorK;
          item.date = addMonthsKeepingDay(anchorDate, monthsAhead);
          item.invoiceRef = anchorRef
            ? invoiceRefForInstallment(anchorRef, 1 + monthsAhead)
            : resolveTransactionInvoiceRef({
                accountType: "CREDIT_CARD",
                closingDay: cycle.closingDay,
                dueDay: cycle.dueDay,
                date: item.date,
              });
        }

        prevEffectiveDate = item.date;
        if (item.invoiceRef) prevEffectiveRef = item.invoiceRef;
      }
    }
  }
}
