const test = require("node:test");
const assert = require("node:assert/strict");

const Cards = require("../assets/js/core/cards.js");
const Chart = require("../assets/js/poker/chart.js");

const parse = (s) => Cards.parse(s);

test("chart grid is 13x13 with sane corners", () => {
  assert.equal(Chart.grid.length, 13);
  Chart.grid.forEach((row) => assert.equal(row.length, 13));
  assert.ok(Chart.grid[0][0] >= 80, "AA strongest");
  assert.ok(Chart.grid[0][0] === Math.max(...Chart.grid.flat()), "AA is the max cell");
  assert.ok(Chart.grid[12][7] <= 40, "72o territory is weak");
  assert.ok(Chart.grid[1][0] > Chart.grid[12][12], "AKo beats 22 in equity");
});

test("cell mapping follows suited/offsuit/pair convention", () => {
  const aa = Chart.cellFor([parse("As"), parse("Ah")]);
  assert.deepEqual([aa.row, aa.col, aa.kind], [0, 0, "pair"]);

  const aks = Chart.cellFor([parse("Ac"), parse("Kc")]);
  assert.deepEqual([aks.row, aks.col, aks.kind], [0, 1, "suited"]);

  const ako = Chart.cellFor([parse("Kd"), parse("As")]);
  assert.deepEqual([ako.row, ako.col, ako.kind], [1, 0, "offsuit"]);

  const sevenTwoOff = Chart.cellFor([parse("7d"), parse("2c")]);
  assert.deepEqual([sevenTwoOff.row, sevenTwoOff.col, sevenTwoOff.kind], [12, 7, "offsuit"]);
});

test("labels and descriptions use chart shorthand and full names", () => {
  assert.equal(Chart.labelFor(0, 0), "AA");
  assert.equal(Chart.labelFor(0, 1), "AKs");
  assert.equal(Chart.labelFor(1, 0), "AKo");
  assert.equal(Chart.labelFor(12, 12), "22");
  assert.equal(Chart.describe([parse("Qd"), parse("Qc")]), "Pair of Queens");
  assert.equal(Chart.describe([parse("Ah"), parse("Th")]), "Ace\u2013Ten suited");
  assert.equal(Chart.describe([parse("7d"), parse("2c")]), "Seven\u2013Two offsuit");
  assert.equal(Chart.cellFor(null), null);
  assert.equal(Chart.cellFor([parse("As")]), null);
});
