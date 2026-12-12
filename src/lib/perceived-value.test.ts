import { describe, expect, it } from "vitest";
import { computePerceivedValue } from "./perceived-value";

describe("computePerceivedValue", () => {
  it("calculates positive savings, budgets on track, recurring monitored and emergency reserve", () => {
    const result = computePerceivedValue({
      currentMonthExpenseCents: 240_000,
      previousMonthExpenseCents: 300_000,
      budgetsWithinLimit: 3,
      budgetsTotal: 4,
      recurringCount: 5,
      emergencySavedCents: 600_000,
      emergencyTargetCents: 1_200_000,
    });

    expect(result.hasHighlights).toBe(true);
    expect(result.tone).toBe("positive");
    expect(result.savedVsPreviousCents).toBe(60_000);
    expect(result.expenseDeltaPct).toBe(-20);
    expect(result.emergencyProgressPct).toBe(50);

    expect(result.highlights.map((h) => h.kind)).toEqual([
      "expense-saved",
      "budgets-on-track",
      "recurring-monitored",
      "emergency-reserve",
    ]);
    expect(result.highlights[0]).toMatchObject({
      kind: "expense-saved",
      tone: "positive",
      amountCents: 60_000,
      percent: 20,
    });
    expect(result.highlights[1]).toMatchObject({
      kind: "budgets-on-track",
      tone: "positive",
      count: 3,
      total: 4,
    });
    expect(result.highlights[2]).toMatchObject({
      kind: "recurring-monitored",
      tone: "positive",
      count: 5,
    });
    expect(result.highlights[3]).toMatchObject({
      kind: "emergency-reserve",
      tone: "positive",
      amountCents: 600_000,
      targetCents: 1_200_000,
      percent: 50,
    });
  });

  it("omits month-over-month comparison when there is no previous month history", () => {
    const result = computePerceivedValue({
      currentMonthExpenseCents: 150_000,
      previousMonthExpenseCents: null,
      budgetsWithinLimit: 2,
      budgetsTotal: 2,
      recurringCount: 0,
      emergencySavedCents: 0,
      emergencyTargetCents: 500_000,
    });

    expect(result.savedVsPreviousCents).toBeNull();
    expect(result.expenseDeltaPct).toBeNull();
    expect(result.emergencyProgressPct).toBe(0);
    expect(result.highlights).toHaveLength(1);
    expect(result.highlights[0]?.kind).toBe("budgets-on-track");
  });

  it("treats zero previous month expense as no comparable history", () => {
    const result = computePerceivedValue({
      currentMonthExpenseCents: 100_000,
      previousMonthExpenseCents: 0,
      budgetsWithinLimit: 0,
      budgetsTotal: 0,
      emergencySavedCents: 0,
      emergencyTargetCents: 0,
    });

    expect(result.hasHighlights).toBe(false);
    expect(result.savedVsPreviousCents).toBeNull();
    expect(result.expenseDeltaPct).toBeNull();
    expect(result.highlights).toEqual([]);
  });

  it("keeps constructive tone and puts positive highlights first when expenses exceed previous month", () => {
    const result = computePerceivedValue({
      currentMonthExpenseCents: 330_000,
      previousMonthExpenseCents: 300_000,
      budgetsWithinLimit: 2,
      budgetsTotal: 3,
      recurringCount: 4,
      emergencySavedCents: 100_000,
      emergencyTargetCents: 1_000_000,
    });

    expect(result.savedVsPreviousCents).toBeNull();
    expect(result.expenseDeltaPct).toBe(10);
    expect(result.tone).toBe("positive");
    expect(result.highlights.map((h) => h.kind)).toEqual([
      "budgets-on-track",
      "recurring-monitored",
      "emergency-reserve",
      "expense-above",
    ]);
    expect(result.highlights[3]).toMatchObject({
      kind: "expense-above",
      tone: "neutral",
      amountCents: 30_000,
      percent: 10,
    });
  });

  it("uses constructive summary tone when expenses exceed previous month and no positive metrics exist", () => {
    const result = computePerceivedValue({
      currentMonthExpenseCents: 250_000,
      previousMonthExpenseCents: 200_000,
      budgetsWithinLimit: 0,
      budgetsTotal: 2,
      emergencySavedCents: 0,
      emergencyTargetCents: 500_000,
    });

    expect(result.tone).toBe("constructive");
    expect(result.highlights.every((h) => h.tone === "neutral")).toBe(true);
  });

  it("prioritizes detected price hikes over generic recurring count when present", () => {
    const result = computePerceivedValue({
      currentMonthExpenseCents: 180_000,
      previousMonthExpenseCents: 200_000,
      budgetsWithinLimit: 0,
      budgetsTotal: 0,
      detectedPriceHikesCount: 2,
      recurringCount: 5,
      emergencySavedCents: 0,
      emergencyTargetCents: 0,
    });

    expect(result.highlights.map((h) => h.kind)).toEqual(["expense-saved", "price-hikes"]);
    expect(result.highlights[1]).toMatchObject({
      kind: "price-hikes",
      tone: "attention",
      count: 2,
    });
  });
});
