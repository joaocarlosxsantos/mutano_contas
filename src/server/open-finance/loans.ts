import { MAX_CENTS } from "@/lib/money";
import type { PluggyLoan } from "./client";
import { amountToCents } from "./schemas";

export type PluggyDebtKind = "PERSONAL_LOAN" | "FINANCING" | "OVERDRAFT" | "OTHER";

export type PluggyLoanDebtCandidate = {
  externalLoanId: string;
  name: string;
  creditor: string | null;
  kind: PluggyDebtKind;
  balanceCents: number;
  monthlyRateBps: number;
  minimumPaymentCents: number;
  dueDay: number;
  remainingInstallments: number | null;
};

function annualRateToMonthlyBps(annualRate: number): number {
  if (!Number.isFinite(annualRate) || annualRate <= 0) return 0;
  const monthly = Math.pow(1 + annualRate, 1 / 12) - 1;
  if (!Number.isFinite(monthly) || monthly <= 0) return 0;
  return Math.min(1_000_000, Math.max(0, Math.round(monthly * 10_000)));
}

function mapLoanKind(type?: string | null, productName?: string | null): PluggyDebtKind {
  const haystack = `${type ?? ""} ${productName ?? ""}`.toUpperCase();
  if (/(OVERDRAFT|CHEQUE_ESPECIAL|AD_DEPOSITANTE)/.test(haystack)) return "OVERDRAFT";
  if (/(FINANCING|FINANCIAMENTO|VEHICLE|REAL_ESTATE|HOME|IMOBILIARIO)/.test(haystack)) return "FINANCING";
  if (/(LOAN|EMPRESTIMO|CREDITO_PESSOAL|CONSIGNADO|PERSONAL)/.test(haystack)) return "PERSONAL_LOAN";
  return "OTHER";
}

function extractMonthlyRateBps(loan: PluggyLoan): number {
  if (loan.CET != null && Number.isFinite(loan.CET) && loan.CET > 0) {
    return annualRateToMonthlyBps(loan.CET);
  }
  const rates = loan.interestRates ?? [];
  for (const rate of rates) {
    const value = rate.preFixedRate;
    if (value == null || !Number.isFinite(value) || value <= 0) continue;
    const periodicity = `${rate.calculationType ?? ""} ${rate.interestRateType ?? ""}`.toUpperCase();
    if (/(MONTHLY|MENSAL|MONTH)/.test(periodicity)) {
      return Math.min(1_000_000, Math.max(0, Math.round(value * 10_000)));
    }
    return annualRateToMonthlyBps(value);
  }
  return 0;
}

function extractDueDay(loan: PluggyLoan): number {
  const raw = loan.dueDate ?? loan.firstInstallmentDueDate;
  if (!raw) return 10;
  const match = raw.match(/^\d{4}-\d{2}-(\d{2})/);
  if (!match) return 10;
  const day = Number(match[1]);
  return Number.isInteger(day) && day >= 1 && day <= 31 ? day : 10;
}

function extractRemainingInstallments(loan: PluggyLoan): number | null {
  const inst = loan.installments;
  if (!inst) return null;
  if (inst.contractRemainingNumber != null && inst.contractRemainingNumber >= 0) {
    return inst.contractRemainingNumber;
  }
  if (inst.totalNumberOfInstallments != null && inst.paidInstallments != null) {
    return Math.max(0, inst.totalNumberOfInstallments - inst.paidInstallments);
  }
  return null;
}

export function normalizeDebtName(value: string): string {
  return value.trim().toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/\s+/g, " ");
}

export function mapPluggyLoanToDebtCandidate(
  loan: PluggyLoan,
  connectionLabel?: string | null,
): PluggyLoanDebtCandidate | null {
  if (loan.currencyCode && loan.currencyCode !== "BRL") return null;

  const rawBalance = loan.payments?.contractOutstandingBalance ?? loan.contractAmount;
  let balanceCents: number | null = null;
  try {
    balanceCents = amountToCents(rawBalance);
  } catch {
    return null;
  }
  if (balanceCents == null || balanceCents <= 0 || balanceCents > MAX_CENTS) return null;

  let minimumPaymentCents = 0;
  const rawInstallment = loan.payments?.installmentAmount;
  if (rawInstallment != null && Number.isFinite(rawInstallment) && rawInstallment > 0) {
    try {
      const converted = amountToCents(rawInstallment);
      if (converted != null && converted > 0 && converted <= MAX_CENTS) {
        minimumPaymentCents = converted;
      }
    } catch {
      minimumPaymentCents = 0;
    }
  }

  const rawName = loan.productName?.trim()
    || (loan.contractNumber?.trim() ? `Empréstimo ${loan.contractNumber.trim()}` : "Empréstimo Pluggy");
  const name = rawName.slice(0, 100);
  const creditor = connectionLabel?.trim() ? connectionLabel.trim().slice(0, 100) : null;

  return {
    externalLoanId: loan.id,
    name,
    creditor,
    kind: mapLoanKind(loan.type, loan.productName),
    balanceCents,
    monthlyRateBps: extractMonthlyRateBps(loan),
    minimumPaymentCents,
    dueDay: extractDueDay(loan),
    remainingInstallments: extractRemainingInstallments(loan),
  };
}

export function mapPluggyLoansToDebtCandidates(
  loans: PluggyLoan[],
  connectionLabel?: string | null,
): PluggyLoanDebtCandidate[] {
  const candidates: PluggyLoanDebtCandidate[] = [];
  for (const loan of loans) {
    const candidate = mapPluggyLoanToDebtCandidate(loan, connectionLabel);
    if (candidate) candidates.push(candidate);
  }
  return candidates;
}
