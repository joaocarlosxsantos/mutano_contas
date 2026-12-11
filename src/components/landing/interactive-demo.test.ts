import { describe, expect, it } from "vitest";
import {
  DEMO_DEFAULT_INCOME_CENTS,
  DEMO_INCOME_PRESETS_CENTS,
  DEMO_MAX_INCOME_CENTS,
  DEMO_MIN_INCOME_CENTS,
  simulateLandingDemo,
} from "./interactive-demo-model";

describe("simulateLandingDemo", () => {
  it("calculates baseline 50/30/20, daily budget, surplus and 6-month reserve for default income", () => {
    const sim = simulateLandingDemo(DEMO_DEFAULT_INCOME_CENTS);

    expect(sim.incomeCents).toBe(550_000);
    expect(sim.split503020).toEqual({
      necessitiesCents: 275_000,
      wantsCents: 165_000,
      futureCents: 110_000,
    });
    expect(sim.dailyBudgetCents).toBe(5_500);
    expect(sim.controllableBaseTotalCents).toBe(192_500);
    expect(sim.totalSavedByCutsCents).toBe(0);
    expect(sim.monthlySurplusCents).toBe(82_500);
    expect(sim.savingsRatePct).toBe(15);
    expect(sim.emergencyMonthsTarget).toBe(6);
    expect(sim.emergencyTargetCents).toBe(sim.totalExpensesCents * 6);
    expect(sim.monthsToEmergency).toBe(34);
  });

  it("increases surplus, savings rate and reduces months to emergency fund when cuts are applied", () => {
    const baseline = simulateLandingDemo(550_000);
    const withCuts = simulateLandingDemo(550_000, {
      delivery: 40,
      subscriptions: 50,
      shopping: 30,
    });

    expect(withCuts.totalSavedByCutsCents).toBeGreaterThan(0);
    expect(withCuts.monthlySurplusCents).toBe(
      baseline.monthlySurplusCents + withCuts.totalSavedByCutsCents,
    );
    expect(withCuts.savingsRatePct).toBeGreaterThan(baseline.savingsRatePct);
    expect(withCuts.dailyCurrentSpendCents).toBeLessThan(baseline.dailyCurrentSpendCents);
    expect(withCuts.monthsToEmergency).not.toBeNull();
    expect(withCuts.monthsToEmergency!).toBeLessThan(baseline.monthsToEmergency!);
  });

  it("clamps income and cut percentages to safe bounds", () => {
    const low = simulateLandingDemo(10_000, { delivery: -10, subscriptions: 200 });
    expect(low.incomeCents).toBe(DEMO_MIN_INCOME_CENTS);
    expect(low.controllable.find((c) => c.key === "delivery")?.cutPct).toBe(0);
    expect(low.controllable.find((c) => c.key === "subscriptions")?.cutPct).toBe(80);

    const high = simulateLandingDemo(99_999_999);
    expect(high.incomeCents).toBe(DEMO_MAX_INCOME_CENTS);
  });

  it("produces consistent results across all quick presets", () => {
    for (const preset of DEMO_INCOME_PRESETS_CENTS) {
      const sim = simulateLandingDemo(preset);
      expect(sim.incomeCents).toBe(preset);
      expect(sim.monthlySurplusCents).toBeGreaterThan(0);
      expect(sim.monthsToEmergency).toBeGreaterThan(0);
    }
  });
});
