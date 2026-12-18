import { describe, expect, it } from "vitest";
import type { CashFlowTimelinePoint } from "@/lib/cash-flow-timeline";
import { toCashFlowChartRows } from "./cash-flow-timeline-chart";

describe("toCashFlowChartRows", () => {
  const sample: CashFlowTimelinePoint[] = [
    {
      date: "2026-04-05",
      inflowsCents: 0,
      outflowsCents: 120_000,
      netCents: -120_000,
      balanceCents: -70_000,
      events: [{ label: "Aluguel", amountCents: 120_000, kind: "EXPENSE" }],
    },
  ];

  it("maps point without a ref property in pt-BR (React 19 #284 guard)", () => {
    const rows = toCashFlowChartRows(sample, "pt-BR");
    expect(rows).toHaveLength(1);
    const [row] = rows;
    expect(row.dayKey).toBe("2026-04-05");
    expect(row.date).toBe("2026-04-05");
    expect(row.label).toBe("05 abr");
    expect(row.balanceCents).toBe(-70_000);
    expect("ref" in row).toBe(false);
    expect(Object.hasOwn(row, "ref")).toBe(false);
  });

  it("maps point without a ref property in en (React 19 #284 guard)", () => {
    const rows = toCashFlowChartRows(sample, "en");
    expect(rows).toHaveLength(1);
    const [row] = rows;
    expect(row.dayKey).toBe("2026-04-05");
    expect(row.date).toBe("2026-04-05");
    expect(row.label).toBe("05 Apr");
    expect(row.balanceCents).toBe(-70_000);
    expect("ref" in row).toBe(false);
    expect(Object.hasOwn(row, "ref")).toBe(false);
  });
});
