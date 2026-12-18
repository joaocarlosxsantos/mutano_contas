import { describe, expect, it } from "vitest";
import { findMatchingIngestTransaction, type ExistingIngestRow } from "./reconcile-ingest";

function makeIngestRow(overrides: Partial<ExistingIngestRow> = {}): ExistingIngestRow {
  return {
    id: "tx_ingest_1",
    kind: "EXPENSE",
    amountCents: 4590,
    date: new Date("2026-12-08T12:00:00.000Z"),
    description: "Uber",
    categoryId: "cat_transporte",
    nature: "VARIABLE",
    isTransfer: false,
    externalId: "ingest:abc123",
    ...overrides,
  };
}

describe("findMatchingIngestTransaction", () => {
  it("concilia transação Pluggy com registro ingest:% dentro de ±3 dias e descrição compatível", () => {
    const ingestRows = [makeIngestRow()];
    const match = findMatchingIngestTransaction(
      {
        kind: "EXPENSE",
        amountCents: 4590,
        date: new Date("2026-12-10T12:00:00.000Z"),
        description: "UBER *TRIP HELP.UBER.COM",
      },
      ingestRows,
    );

    expect(match?.id).toBe("tx_ingest_1");
  });

  it("concilia pelo fallback quando há único ingest:% com mesmo valor e tipo na janela de ±3 dias", () => {
    const ingestRows = [makeIngestRow({ description: "Estabelecimento Apple Pay" })];
    const match = findMatchingIngestTransaction(
      {
        kind: "EXPENSE",
        amountCents: 4590,
        date: new Date("2026-12-09T12:00:00.000Z"),
        description: "MP *PADARIA CENTRAL",
      },
      ingestRows,
    );

    expect(match?.id).toBe("tx_ingest_1");
  });

  it("não concilia quando diferença de data excede 3 dias ou valor/tipo difere", () => {
    const ingestRows = [makeIngestRow()];

    expect(
      findMatchingIngestTransaction(
        {
          kind: "EXPENSE",
          amountCents: 4590,
          date: new Date("2026-12-12T12:00:00.000Z"),
          description: "Uber",
        },
        ingestRows,
      ),
    ).toBeNull();

    expect(
      findMatchingIngestTransaction(
        {
          kind: "EXPENSE",
          amountCents: 4591,
          date: new Date("2026-12-08T12:00:00.000Z"),
          description: "Uber",
        },
        ingestRows,
      ),
    ).toBeNull();

    expect(
      findMatchingIngestTransaction(
        {
          kind: "INCOME",
          amountCents: 4590,
          date: new Date("2026-12-08T12:00:00.000Z"),
          description: "Uber",
        },
        ingestRows,
      ),
    ).toBeNull();
  });

  it("não usa fallback ambíguo quando há dois ingest:% com mesmo valor e descrições incompatíveis", () => {
    const ingestRows = [
      makeIngestRow({ id: "tx_1", description: "Padaria A" }),
      makeIngestRow({ id: "tx_2", description: "Farmacia B" }),
    ];

    expect(
      findMatchingIngestTransaction(
        {
          kind: "EXPENSE",
          amountCents: 4590,
          date: new Date("2026-12-08T12:00:00.000Z"),
          description: "Posto Shell",
        },
        ingestRows,
      ),
    ).toBeNull();
  });

  it("concilia compra parcelada ingest:% (valor cheio 60000) com parcela Pluggy 1/6 (10000)", () => {
    const ingestRows = [
      makeIngestRow({
        id: "tx_ingest_parcelado",
        amountCents: 60000,
        description: "Amazon",
      }),
    ];

    const match = findMatchingIngestTransaction(
      {
        kind: "EXPENSE",
        amountCents: 10000,
        date: new Date("2026-12-09T12:00:00.000Z"),
        description: "AMAZON.COM.BR",
        installmentNumber: 1,
        installmentTotal: 6,
      },
      ingestRows,
    );

    expect(match?.id).toBe("tx_ingest_parcelado");
  });

  it("aceita tolerância de arredondamento de 1 centavo por parcela e rejeita acima", () => {
    const ingestRows = [
      makeIngestRow({
        id: "tx_ingest_3x",
        amountCents: 60000,
        description: "Mercado Livre",
      }),
    ];

    const withinTolerance = findMatchingIngestTransaction(
      {
        kind: "EXPENSE",
        amountCents: 19999,
        date: new Date("2026-12-08T12:00:00.000Z"),
        description: "MERCADO LIVRE*LOJA",
        installmentNumber: 1,
        installmentTotal: 3,
      },
      ingestRows,
    );
    expect(withinTolerance?.id).toBe("tx_ingest_3x");

    const outsideTolerance = findMatchingIngestTransaction(
      {
        kind: "EXPENSE",
        amountCents: 19998,
        date: new Date("2026-12-08T12:00:00.000Z"),
        description: "MERCADO LIVRE*LOJA",
        installmentNumber: 1,
        installmentTotal: 3,
      },
      ingestRows,
    );
    expect(outsideTolerance).toBeNull();
  });

  it("não concilia parcela >= 2/N contra valor cheio e exige descrição compatível", () => {
    const ingestRows = [
      makeIngestRow({
        id: "tx_ingest_parcelado",
        amountCents: 60000,
        description: "Amazon",
      }),
    ];

    expect(
      findMatchingIngestTransaction(
        {
          kind: "EXPENSE",
          amountCents: 10000,
          date: new Date("2026-12-08T12:00:00.000Z"),
          description: "AMAZON.COM.BR",
          installmentNumber: 2,
          installmentTotal: 6,
        },
        ingestRows,
      ),
    ).toBeNull();

    expect(
      findMatchingIngestTransaction(
        {
          kind: "EXPENSE",
          amountCents: 10000,
          date: new Date("2026-12-08T12:00:00.000Z"),
          description: "MAGAZINE LUIZA",
          installmentNumber: 1,
          installmentTotal: 6,
        },
        ingestRows,
      ),
    ).toBeNull();
  });
});
