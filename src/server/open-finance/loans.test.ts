import { describe, expect, it } from "vitest";
import { mapPluggyLoanToDebtCandidate, mapPluggyLoansToDebtCandidates } from "./loans";

describe("Pluggy loans mapper", () => {
  it("mapeia empréstimo BRL com CET anual para taxa mensal em bps", () => {
    const candidate = mapPluggyLoanToDebtCandidate(
      {
        id: "loan-1",
        productName: "Crédito Pessoal Consignado",
        type: "CREDITO_PESSOAL_CONSIGNADO",
        currencyCode: "BRL",
        CET: 0.2682417945625455, // (1 + 0.02)^12 - 1 ≈ 26.82% a.a. => 2% a.m. = 200 bps
        dueDate: "2027-01-15",
        installments: { totalNumberOfInstallments: 24, paidInstallments: 6 },
        payments: { contractOutstandingBalance: 1500.5, installmentAmount: 120.25 },
      },
      "Banco Exemplo",
    );

    expect(candidate).toEqual({
      externalLoanId: "loan-1",
      name: "Crédito Pessoal Consignado",
      creditor: "Banco Exemplo",
      kind: "PERSONAL_LOAN",
      balanceCents: 150050,
      monthlyRateBps: 200,
      minimumPaymentCents: 12025,
      dueDay: 15,
      remainingInstallments: 18,
    });
  });

  it("usa interestRates mensal diretamente quando calculationType é MONTHLY e anual quando ANNUAL", () => {
    const monthly = mapPluggyLoanToDebtCandidate({
      id: "loan-m",
      type: "VEHICLE_FINANCING",
      currencyCode: "BRL",
      interestRates: [{ calculationType: "MONTHLY", preFixedRate: 0.015 }],
      payments: { contractOutstandingBalance: 10000 },
    });
    expect(monthly?.kind).toBe("FINANCING");
    expect(monthly?.monthlyRateBps).toBe(150);

    const annual = mapPluggyLoanToDebtCandidate({
      id: "loan-a",
      type: "OVERDRAFT",
      currencyCode: "BRL",
      interestRates: [{ calculationType: "ANNUAL", preFixedRate: 0.12682503013196977 }], // ~1% a.m.
      payments: { contractOutstandingBalance: 500 },
    });
    expect(annual?.kind).toBe("OVERDRAFT");
    expect(annual?.monthlyRateBps).toBe(100);
  });

  it("ignora empréstimos quitados (saldo <= 0) e moedas diferentes de BRL", () => {
    const result = mapPluggyLoansToDebtCandidates([
      { id: "paid", currencyCode: "BRL", payments: { contractOutstandingBalance: 0 } },
      { id: "negative", currencyCode: "BRL", payments: { contractOutstandingBalance: -10 } },
      { id: "usd", currencyCode: "USD", payments: { contractOutstandingBalance: 1000 } },
      { id: "valid", currencyCode: "BRL", contractNumber: "9988", contractAmount: 250 },
    ]);

    expect(result).toHaveLength(1);
    expect(result[0]?.externalLoanId).toBe("valid");
    expect(result[0]?.name).toBe("Empréstimo 9988");
    expect(result[0]?.balanceCents).toBe(25000);
    expect(result[0]?.dueDay).toBe(10);
  });
});
