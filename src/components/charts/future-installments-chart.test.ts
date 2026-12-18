import { describe, expect, it } from "vitest";
import type { FutureInstallmentMonth } from "@/lib/card-installments";
import { toFutureInstallmentsChartRows } from "./future-installments-chart";

describe("toFutureInstallmentsChartRows", () => {
  const sample: FutureInstallmentMonth[] = [
    {
      ref: "2027-01",
      installmentsCents: 15000,
      recurringCents: 4990,
      totalCents: 19990,
      installmentCount: 2,
      incomeSharePct: 10,
    },
  ];

  it("maps ref to monthRef without a ref property in pt-BR", () => {
    const rows = toFutureInstallmentsChartRows(sample, "pt-BR");
    expect(rows).toHaveLength(1);
    const [row] = rows;
    expect(row.monthRef).toBe("2027-01");
    expect("ref" in row).toBe(false);
    expect(Object.hasOwn(row, "ref")).toBe(false);
    expect(row.label).toBe("jan/27");
    expect(row.installmentsCents).toBe(15000);
    expect(row.recurringCents).toBe(4990);
    expect(row.totalCents).toBe(19990);
  });

  it("maps ref to monthRef without a ref property in en", () => {
    const rows = toFutureInstallmentsChartRows(sample, "en");
    expect(rows).toHaveLength(1);
    const [row] = rows;
    expect(row.monthRef).toBe("2027-01");
    expect("ref" in row).toBe(false);
    expect(Object.hasOwn(row, "ref")).toBe(false);
    expect(row.label).toBe("Jan/27");
    expect(row.installmentsCents).toBe(15000);
    expect(row.recurringCents).toBe(4990);
    expect(row.totalCents).toBe(19990);
  });
});
