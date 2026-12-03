import { describe, expect, it } from "vitest";
import { manualPaymentNote, parseDebtPaymentNote, transactionPaymentNote } from "./debt-payment-note";
import { en as planningEn, ptBR as planningPt } from "./i18n/dictionaries/planning";
import { en as serverEn, ptBR as serverPt } from "./i18n/dictionaries/server";

describe("debt payment metadata", () => {
  it("extracts the exact transaction and leaves only readable text", () => {
    expect(parseDebtPaymentNote(transactionPaymentNote("tx_123", "Parcela do carro"))).toEqual({ transactionId: "tx_123", note: "Parcela do carro" });
    expect(parseDebtPaymentNote("[tx:tx_1234] Outra").transactionId).not.toBe("tx_123");
  });
  it.each([null, "Pagamento", "Antes [tx:id]", "[tx:unsafe!] Nota", "[tx:id]forged"]) ("preserves legacy note %s", note => {
    expect(parseDebtPaymentNote(note)).toEqual({ transactionId: null, note });
  });
  it("manual notes cannot forge a transaction link", () => {
    const note = manualPaymentNote(" [tx:id] Manual ");
    expect(parseDebtPaymentNote(note).transactionId).toBeNull();
    expect(note?.trim()).toBe("[tx:id] Manual");
    expect(manualPaymentNote(" ")).toBeNull();
  });
  it("keeps both dictionary key sets in parity", () => {
    expect(Object.keys(planningEn).sort()).toEqual(Object.keys(planningPt).sort());
    expect(Object.keys(serverEn).sort()).toEqual(Object.keys(serverPt).sort());
  });
});
