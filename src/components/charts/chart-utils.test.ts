import { test } from "vitest";
import assert from "node:assert/strict";
import {
  isSeriesDataEmpty,
  isProjectionDataEmpty,
  getZeroSafeDomain,
  getZeroSafeTicks,
  getMoneyScale,
  buildCategoryDonutSlices,
  buildPatrimonyData,
} from "./chart-utils";

test("isSeriesDataEmpty detecta dados zerados ou vazios", () => {
  assert.equal(isSeriesDataEmpty([]), true);
  assert.equal(isSeriesDataEmpty(null), true);
  assert.equal(isSeriesDataEmpty(undefined), true);

  assert.equal(
    isSeriesDataEmpty([
      { entrou: 0, saiu: 0, sobrou: 0, fixo: 0, variavel: 0 },
      { entrou: 0, saiu: 0, sobrou: 0, fixo: 0, variavel: 0 },
    ]),
    true,
  );

  // Se entrou algum valor
  assert.equal(
    isSeriesDataEmpty([
      { entrou: 100, saiu: 0, sobrou: 100, fixo: 0, variavel: 0 },
    ]),
    false,
  );

  // Se sobrou negativo
  assert.equal(
    isSeriesDataEmpty([
      { entrou: 0, saiu: 50, sobrou: -50, fixo: 50, variavel: 0 },
    ]),
    false,
  );
});

test("escala monetária contém zero, negativos e extremos sem mais de quatro ticks", () => {
  for (const values of [[], [0], [1, 2], [100, 200], [-200, -100], [-105, 107], [-2000000000, 1900000000], [NaN, Infinity, 99]]) {
    const { domain, ticks } = getMoneyScale(values);
    assert.ok(domain[0] <= 0 && domain[1] >= 0 && domain[1] > domain[0]);
    assert.ok(ticks.length >= 2 && ticks.length <= 4);
    assert.ok(ticks.every(Number.isInteger));
    for (const value of values.filter(Number.isFinite)) {
      assert.ok(value >= domain[0] && value <= domain[1]);
    }
  }
});

test("isProjectionDataEmpty detecta dados de projecao zerados", () => {
  assert.equal(isProjectionDataEmpty([], ["realista"]), true);
  assert.equal(isProjectionDataEmpty(null, ["realista"]), true);
  assert.equal(isProjectionDataEmpty([{ realista: 100 }], []), true);

  assert.equal(
    isProjectionDataEmpty(
      [
        { label: "Mês 1", conservador: 0, realista: 0, otimista: 0 },
        { label: "Mês 2", conservador: 0, realista: 0, otimista: 0 },
      ],
      ["conservador", "realista", "otimista"],
    ),
    true,
  );

  assert.equal(
    isProjectionDataEmpty(
      [
        { label: "Mês 1", conservador: 0, realista: 500, otimista: 0 },
      ],
      ["conservador", "realista", "otimista"],
    ),
    false,
  );
});

test("getZeroSafeDomain e getZeroSafeTicks retornam parametros discretos quando zerado", () => {
  assert.deepEqual(getZeroSafeDomain(true), [0, 1000]);
  assert.deepEqual(getZeroSafeDomain(false), ["auto", "auto"]);

  assert.deepEqual(getZeroSafeTicks(true), [0, 1000]);
  assert.equal(getZeroSafeTicks(false), undefined);
});

test("buildCategoryDonutSlices agrupa Top 5 e consolida o restante em Outras", () => {
  const empty = buildCategoryDonutSlices([{ id: "1", name: "A", totalCents: 0 }]);
  assert.equal(empty.totalCents, 0);
  assert.deepEqual(empty.rows, []);

  const input = [
    { id: "c1", name: "Moradia", totalCents: 300000 },
    { id: "c2", name: "Mercado", totalCents: 150000 },
    { id: "c3", name: "Transporte", totalCents: 80000 },
    { id: "c4", name: "Lazer", totalCents: 50000 },
    { id: "c5", name: "Saúde", totalCents: 40000 },
    { id: "c6", name: "Educação", totalCents: 30000 },
    { id: "c7", name: "Outros", totalCents: 10000 },
  ];

  const { rows, totalCents } = buildCategoryDonutSlices(input, 5, "Outras");
  assert.equal(totalCents, 660000);
  assert.equal(rows.length, 6);
  assert.equal(rows[0].name, "Moradia");
  assert.equal(rows[5].id, "chart-others");
  assert.equal(rows[5].name, "Outras");
  assert.equal(rows[5].totalCents, 40000);
});

test("buildPatrimonyData monta as 4 barras e adapta cor de patrimonio negativo", () => {
  const labels = {
    available: "Disponível em contas",
    invested: "Investido",
    liabilities: "Faturas / Dívidas",
    netWorth: "Patrimônio líquido",
  };

  const positive = buildPatrimonyData(
    { availableCents: 100000, investedCents: 200000, invoicesAndDebtsCents: 50000, netWorthCents: 250000 },
    labels,
  );
  assert.equal(positive.length, 4);
  assert.equal(positive[0].amountCents, 100000);
  assert.equal(positive[2].amountCents, 50000);
  assert.equal(positive[3].fill, "var(--text)");

  const negative = buildPatrimonyData(
    { availableCents: 10000, investedCents: 0, invoicesAndDebtsCents: 90000, netWorthCents: -80000 },
    labels,
  );
  assert.equal(negative[3].amountCents, -80000);
  assert.equal(negative[3].fill, "var(--text-out)");
});
