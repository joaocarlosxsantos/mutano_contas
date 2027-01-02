import { describe, expect, it } from "vitest";
import { buildCardCyclePreview } from "./card-cycle-preview";

function utcDate(year: number, month: number, day: number): Date {
  return new Date(Date.UTC(year, month - 1, day, 12, 0, 0));
}

describe("buildCardCyclePreview", () => {
  it("calculates preview when closingDay < dueDay (same-month due)", () => {
    const preview = buildCardCyclePreview({
      closingDay: 1,
      dueDay: 10,
      today: utcDate(2027, 1, 2),
      locale: "pt-BR",
    });

    expect(preview.status).toBe("ready");
    if (preview.status !== "ready") return;

    expect(preview.dueInSameMonthAsClose).toBe(true);
    expect(preview.currentCycle.ref).toBe("2027-02");
    expect(preview.nextCycle.ref).toBe("2027-03");
    expect(preview.bestPurchaseDay).toBe(2);
    expect(preview.closingDateLabel).toBe("01 fev");
    expect(preview.dueDateLabel).toBe("10 fev");
    expect(preview.bestPurchaseDateLabel).toBe("02 fev");
    expect(preview.summary).toBe(
      "Compras até 01 fev entram na fatura de fevereiro de 2027 (vence em 10 fev); compras a partir de 02 fev vão para a próxima fatura (março de 2027).",
    );
  });

  it("calculates preview when closingDay > dueDay (next-month due)", () => {
    const preview = buildCardCyclePreview({
      closingDay: 25,
      dueDay: 5,
      today: utcDate(2027, 1, 10),
      locale: "pt-BR",
    });

    expect(preview.status).toBe("ready");
    if (preview.status !== "ready") return;

    expect(preview.dueInSameMonthAsClose).toBe(false);
    expect(preview.currentCycle.ref).toBe("2027-02");
    expect(preview.nextCycle.ref).toBe("2027-03");
    expect(preview.bestPurchaseDay).toBe(26);
    expect(preview.summary).toBe(
      "Compras até 25 jan entram na fatura de fevereiro de 2027 (vence em 05 fev); compras a partir de 26 jan vão para a próxima fatura (março de 2027).",
    );
  });

  it("calculates preview when closingDay === dueDay (due next month)", () => {
    const preview = buildCardCyclePreview({
      closingDay: 10,
      dueDay: 10,
      today: utcDate(2027, 1, 5),
      locale: "pt-BR",
    });

    expect(preview.status).toBe("ready");
    if (preview.status !== "ready") return;

    expect(preview.dueInSameMonthAsClose).toBe(false);
    expect(preview.currentCycle.ref).toBe("2027-02");
    expect(preview.nextCycle.ref).toBe("2027-03");
    expect(preview.bestPurchaseDay).toBe(11);
    expect(preview.summary).toContain("10 jan");
    expect(preview.summary).toContain("10 fev");
    expect(preview.summary).toContain("11 jan");
  });

  it("clamps end-of-month closingDay 31 and 30 properly in February", () => {
    const nonLeap = buildCardCyclePreview({
      closingDay: 31,
      dueDay: 10,
      today: utcDate(2026, 2, 15),
      locale: "pt-BR",
    });
    expect(nonLeap.status).toBe("ready");
    if (nonLeap.status === "ready") {
      expect(nonLeap.closingDateLabel).toBe("28 fev");
      expect(nonLeap.bestPurchaseDateLabel).toBe("01 mar");
      expect(nonLeap.bestPurchaseDay).toBe(1);
      expect(nonLeap.currentCycle.ref).toBe("2026-03");
      expect(nonLeap.nextCycle.ref).toBe("2026-04");
    }

    const leap = buildCardCyclePreview({
      closingDay: 30,
      dueDay: 31,
      today: utcDate(2028, 2, 10),
      locale: "en",
    });
    expect(leap.status).toBe("ready");
    if (leap.status === "ready") {
      expect(leap.closingDateLabel).toBe("29 Feb");
      expect(leap.dueDateLabel).toBe("29 Feb");
      expect(leap.bestPurchaseDateLabel).toBe("01 Mar");
      expect(leap.currentCycle.ref).toBe("2028-02");
      expect(leap.nextCycle.ref).toBe("2028-03");
      expect(leap.summary).toBe(
        "Purchases through 29 Feb go on the February 2028 statement (due 29 Feb); purchases from 01 Mar onward go on the next statement (March 2028).",
      );
    }
  });

  it("signals incomplete when closingDay and/or dueDay are empty", () => {
    const bothMissing = buildCardCyclePreview({ closingDay: "", dueDay: "", locale: "pt-BR" });
    expect(bothMissing).toEqual({
      status: "incomplete",
      missingClosingDay: true,
      missingDueDay: true,
      summary: "Preencha o dia de fechamento e o dia de vencimento para ver como as compras entram na fatura.",
    });

    const missingClosing = buildCardCyclePreview({ closingDay: null, dueDay: "10", locale: "en" });
    expect(missingClosing).toEqual({
      status: "incomplete",
      missingClosingDay: true,
      missingDueDay: false,
      summary: "Enter the closing day to calculate the statement cycle.",
    });

    const missingDue = buildCardCyclePreview({ closingDay: "1", dueDay: undefined, locale: "en" });
    expect(missingDue).toEqual({
      status: "incomplete",
      missingClosingDay: false,
      missingDueDay: true,
      summary: "Enter the due day to calculate the statement cycle.",
    });
  });

  it("signals invalid when day values are outside 1..31 or non-integer", () => {
    for (const [closingDay, dueDay] of [
      [0, 10],
      [32, 10],
      [10, -1],
      ["1.5", "10"],
      ["abc", "10"],
      [Number.NaN, 10],
    ] as const) {
      const res = buildCardCyclePreview({ closingDay, dueDay, locale: "pt-BR" });
      expect(res.status).toBe("invalid");
    }
  });
});
