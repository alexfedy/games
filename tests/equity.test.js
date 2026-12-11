const test = require("node:test");
const assert = require("node:assert/strict");

const Cards = require("../assets/js/core/cards.js");
const RNG = require("../assets/js/core/rng.js");
const Equity = require("../assets/js/poker/equity.js");

const parse = (s) => Cards.parse(s);

test("available deck excludes known cards", () => {
  const avail = Equity.available(
    [parse("As"), parse("Ah")],
    [parse("Kd"), parse("7c"), parse("2s")]
  );
  assert.equal(avail.length, 47);
  const labels = avail.map(Cards.label);
  assert.ok(!labels.includes("A\u2660"));
  assert.ok(!labels.includes("K\u2666"));
});

test("aces are a big favourite and 72o is not", () => {
  const rng = RNG.create(42);
  const aces = Equity.estimate([parse("As"), parse("Ah")], [], 30000, rng);
  const worst = Equity.estimate([parse("7d"), parse("2c")], [], 30000, rng);

  assert.ok(aces.equity > 0.82 && aces.equity < 0.89, "AA equity " + aces.equity);
  assert.ok(worst.equity > 0.28 && worst.equity < 0.40, "72o equity " + worst.equity);
  assert.equal(aces.sims, 30000);
  assert.ok(aces.pWin + aces.pTie <= 1 + 1e-9);
  assert.ok(Math.abs(aces.equity - (aces.pWin + aces.pTie / 2)) < 1e-9);
});

test("river equity is exact over all opponent combinations", () => {
  const hole = [parse("As"), parse("Ad")];
  const board = ["2c", "7d", "9h", "Js", "3s"].map(parse);
  const res = Equity.river(hole, board);

  assert.equal(res.sims, 990);
  assert.equal(res.exact, true);
  assert.ok(res.equity > 0.8 && res.equity < 0.95);
  assert.ok(res.win + res.tie <= 1 + 1e-9);
  assert.ok(Math.abs(res.equity - (res.win + res.tie / 2)) < 1e-9);
  assert.equal(Equity.river(hole, board.slice(0, 4)), null);
});

test("async estimator reports monotonically growing samples", async () => {
  const seen = [];
  await new Promise((resolve, reject) => {
    Equity.start({
      hole: [parse("Ks"), parse("Kh")],
      board: [parse("2d"), parse("7c"), parse("Th")],
      sims: 6000,
      chunk: 1000,
      seed: 9,
      onUpdate: (res) => {
        seen.push(res);
        assert.ok(res.win >= 0 && res.win <= 1);
        assert.ok(res.tie >= 0 && res.tie <= 1);
      },
      onDone: resolve,
    });
  });

  assert.ok(seen.length >= 6);
  assert.equal(seen[seen.length - 1].sims, 6000);
  assert.equal(seen[seen.length - 1].done, true);
  for (let i = 1; i < seen.length; i++) {
    assert.ok(seen[i].sims > seen[i - 1].sims);
  }
});
