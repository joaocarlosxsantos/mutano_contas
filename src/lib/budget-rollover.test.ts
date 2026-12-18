import { describe, expect, it } from "vitest";
import { MAX_CENTS } from "@/lib/money";
import { computeBudgetRollover } from "./budget-rollover";

describe("computeBudgetRollover", () => {
  it("soma a sobra positiva do mês anterior quando rollover está ligado", () => {
    expect(
      computeBudgetRollover({
        limitCents: 100_000,
        rollover: true,
        previousLimitCents: 80_000,
        previousSpentCents: 55_000,
      }),
    ).toEqual({
      rolloverCarryCents: 25_000,
      effectiveLimitCents: 125_000,
    });
  });

  it("retorna rolloverCarryCents 0 quando o mês anterior estourou o limite", () => {
    expect(
      computeBudgetRollover({
        limitCents: 100_000,
        rollover: true,
        previousLimitCents: 80_000,
        previousSpentCents: 95_000,
      }),
    ).toEqual({
      rolloverCarryCents: 0,
      effectiveLimitCents: 100_000,
    });
  });

  it("retorna rolloverCarryCents 0 quando rollover está desligado", () => {
    expect(
      computeBudgetRollover({
        limitCents: 100_000,
        rollover: false,
        previousLimitCents: 80_000,
        previousSpentCents: 20_000,
      }),
    ).toEqual({
      rolloverCarryCents: 0,
      effectiveLimitCents: 100_000,
    });
  });

  it("retorna rolloverCarryCents 0 quando não há limite no mês anterior ou é <= 0", () => {
    expect(
      computeBudgetRollover({
        limitCents: 100_000,
        rollover: true,
        previousLimitCents: null,
        previousSpentCents: 10_000,
      }),
    ).toEqual({
      rolloverCarryCents: 0,
      effectiveLimitCents: 100_000,
    });

    expect(
      computeBudgetRollover({
        limitCents: 100_000,
        rollover: true,
        previousLimitCents: 0,
        previousSpentCents: 0,
      }),
    ).toEqual({
      rolloverCarryCents: 0,
      effectiveLimitCents: 100_000,
    });
  });

  it("respeita o teto MAX_CENTS e nunca retorna negativos ou NaN", () => {
    expect(
      computeBudgetRollover({
        limitCents: MAX_CENTS - 1_000,
        rollover: true,
        previousLimitCents: 50_000,
        previousSpentCents: 0,
      }),
    ).toEqual({
      rolloverCarryCents: 50_000,
      effectiveLimitCents: MAX_CENTS,
    });

    expect(
      computeBudgetRollover({
        limitCents: Number.NaN,
        rollover: true,
        previousLimitCents: 10_000,
        previousSpentCents: -500,
      }),
    ).toEqual({
      rolloverCarryCents: 10_000,
      effectiveLimitCents: 10_000,
    });
  });
});
