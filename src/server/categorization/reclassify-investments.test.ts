import { describe, expect, it, vi } from "vitest";
import { PgDialect } from "drizzle-orm/pg-core";
import type { SQL } from "drizzle-orm";
vi.mock("@/db", () => ({ db: {} }));
import { isInvestmentTransferDescription, reclassifyInvestmentTransfers } from "./reclassify-investments";

describe("reclassify-investments", () => {
  it("detecta aplicações e resgates sem marcar impostos ou rendimentos", () => {
    expect(isInvestmentTransferDescription("Aplicação em CDB Banco X")).toBe(true);
    expect(isInvestmentTransferDescription("Aporte Tesouro Direto")).toBe(true);
    expect(isInvestmentTransferDescription("Resgate Caixinha")).toBe(true);
    expect(isInvestmentTransferDescription("Resgate Caixinhas")).toBe(true);
    expect(isInvestmentTransferDescription("Aplicação Cofrinho")).toBe(true);
    expect(isInvestmentTransferDescription("Saída APLICACAO COFRINHOS")).toBe(true);
    expect(isInvestmentTransferDescription("Entrada RESGATE COFRINHOS")).toBe(true);
    expect(isInvestmentTransferDescription("RESGATE COFRINHO ITAU")).toBe(true);
    expect(isInvestmentTransferDescription("Qualquer descrição", "INVESTMENT")).toBe(true);
    expect(isInvestmentTransferDescription("IOF sobre resgate CDB", "INVESTMENT")).toBe(false);
    expect(isInvestmentTransferDescription("IOF COFRINHOS")).toBe(false);
    expect(isInvestmentTransferDescription("IRRF Fundo DI", "INVESTMENT_TRANSFER")).toBe(false);
    expect(isInvestmentTransferDescription("Taxa de administração fundo")).toBe(false);
    expect(isInvestmentTransferDescription("Rendimento CDB", "INVESTMENT")).toBe(false);
    expect(isInvestmentTransferDescription("RENDIMENTO COFRINHOS")).toBe(false);
    // COFRINHO(S) isolado em compra de cartão de crédito não é transferência de investimento
    expect(isInvestmentTransferDescription("LOJA DOS COFRINHOS", null, { accountType: "CREDIT_CARD", kind: "EXPENSE" })).toBe(false);
    expect(isInvestmentTransferDescription("COFRINHO KIDS", null, { accountType: "CREDIT_CARD", kind: "EXPENSE" })).toBe(false);
    expect(isInvestmentTransferDescription("COFRINHOS", null, { accountType: "CHECKING", kind: "EXPENSE" })).toBe(true);
  });

  it("reclassifica em lote apenas registros elegíveis e filtra por userId", async () => {
    const selectPredicates: SQL[] = [];
    const updatePayloads: unknown[] = [];
    const updatePredicates: SQL[] = [];

    const rows = [
      { id: "tx-1", description: "APLICACAO CDB", accountType: "CHECKING", kind: "EXPENSE" },
      { id: "tx-2", description: "IOF RESGATE CDB", accountType: "INVESTMENT", kind: "EXPENSE" },
      { id: "tx-3", description: "MOVIMENTACAO", accountType: "INVESTMENT", kind: "EXPENSE" },
      { id: "tx-4", description: "SUPERMERCADO", accountType: "CHECKING", kind: "EXPENSE" },
      { id: "tx-5", description: "LOJA DOS COFRINHOS", accountType: "CREDIT_CARD", kind: "EXPENSE" },
    ];

    const connection = {
      select: vi.fn(() => {
        const chain = {
          from: () => chain,
          innerJoin: () => chain,
          where: (predicate: SQL) => {
            selectPredicates.push(predicate);
            return Promise.resolve(rows);
          },
        };
        return chain;
      }),
      update: vi.fn(() => ({
        set: (payload: unknown) => {
          updatePayloads.push(payload);
          return {
            where: async (predicate: SQL) => {
              updatePredicates.push(predicate);
            },
          };
        },
      })),
    } as unknown as Parameters<typeof reclassifyInvestmentTransfers>[1];

    const result = await reclassifyInvestmentTransfers("user-123", connection);

    expect(result).toEqual({
      scanned: 5,
      updated: 2,
      updatedIds: ["tx-1", "tx-3"],
    });
    expect(updatePayloads).toHaveLength(1);
    expect(updatePayloads[0]).toMatchObject({ isTransfer: true, categoryId: null });

    const dialect = new PgDialect();
    expect(dialect.sqlToQuery(selectPredicates[0]!).params).toContain("user-123");
    expect(dialect.sqlToQuery(updatePredicates[0]!).params).toContain("user-123");
  });
});
