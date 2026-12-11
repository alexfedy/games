const test = require("node:test");
const assert = require("node:assert/strict");

const Cards = require("../assets/js/core/cards.js");
const Ev = require("../assets/js/poker/evaluator.js");

// Exhaustive 5-card category counts. These are the textbook totals.
const EXPECTED = [
  1302540, // high card
  1098240, // one pair
  123552, // two pair
  54912, // three of a kind
  10200, // straight
  5108, // flush
  3744, // full house
  624, // four of a kind
  40, // straight flush
];

test("evaluator reproduces exact 5-card category distribution", () => {
  const deck = Cards.makeDeck(1);
  const counts = new Array(9).fill(0);
  let total = 0;

  for (let a = 0; a < 48; a++)
    for (let b = a + 1; b < 49; b++)
      for (let c = b + 1; c < 50; c++)
        for (let d = c + 1; d < 51; d++)
          for (let e = d + 1; e < 52; e++) {
            const key = Ev.evaluate5(deck[a], deck[b], deck[c], deck[d], deck[e]);
            counts[Math.floor(key / 759375)]++;
            total++;
          }

  assert.equal(total, 2598960);
  assert.deepEqual(counts, EXPECTED);
});

test("known hands rank in the right order", () => {
  const royal = ["As", "Ks", "Qs", "Js", "Ts"].map(Cards.parse);
  const quads = ["9s", "9h", "9d", "9c", "2s"].map(Cards.parse);
  const boat = ["Ks", "Kh", "Kd", "4c", "4s"].map(Cards.parse);
  const flush = ["Ah", "Jh", "8h", "5h", "2h"].map(Cards.parse);
  const straight = ["9s", "8h", "7d", "6c", "5s"].map(Cards.parse);
  const trips = ["Qs", "Qh", "Qd", "9c", "2s"].map(Cards.parse);
  const twoPair = ["Js", "Jh", "4d", "4c", "9s"].map(Cards.parse);
  const pair = ["Ts", "Th", "8d", "5c", "3s"].map(Cards.parse);
  const high = ["As", "Jh", "8d", "5c", "3s"].map(Cards.parse);

  const order = [royal, quads, boat, flush, straight, trips, twoPair, pair, high].map(
    (hand) => Ev.evaluate(hand)
  );
  for (let i = 1; i < order.length; i++) {
    assert.ok(order[i - 1] > order[i], "category " + i + " should outrank the next");
  }
  assert.equal(Ev.describe(order[0]), "Royal flush");
  assert.equal(Ev.category(order[3]), "Flush");
});

test("seven-card evaluation picks the best five", () => {
  const cards = ["As", "Ks", "Qs", "Js", "Ts", "2d", "3c"].map(Cards.parse);
  assert.equal(Ev.describe(Ev.evaluate(cards)), "Royal flush");

  const wheel = ["As", "2d", "3c", "4h", "5s", "Kd", "Qh"].map(Cards.parse);
  assert.equal(Ev.describe(Ev.evaluate(wheel)), "Straight, Five high");
});
