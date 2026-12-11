const test = require("node:test");
const assert = require("node:assert/strict");

const Cards = require("../assets/js/core/cards.js");
const RNG = require("../assets/js/core/rng.js");

test("card keys are unique and cover 0..51", () => {
  const deck = Cards.makeDeck(1);
  assert.equal(deck.length, 52);
  const keys = new Set(deck.map(Cards.key));
  assert.equal(keys.size, 52);
  const sorted = [...keys].sort((a, b) => a - b);
  assert.deepEqual(sorted, Array.from({ length: 52 }, (_, i) => i));
});

test("parsing round-trips through label", () => {
  const shown = { 2: "2", 9: "9", T: "10", J: "J", Q: "Q", K: "K", A: "A" };
  for (const s of ["2", "9", "T", "J", "Q", "K", "A"]) {
    for (const suit of ["c", "d", "h", "s"]) {
      const c = Cards.parse(s + suit);
      assert.equal(Cards.label(c), shown[s] + Cards.SUIT_SYMBOL[suit]);
      assert.equal(Cards.isRed(c), suit === "d" || suit === "h");
    }
  }
  assert.equal(Cards.label(Cards.parse("Ts")), "10\u2660");
  assert.equal(Cards.label(Cards.parse("10s")), "10\u2660");
  assert.throws(() => Cards.parse("1x"));
});

test("deckOut removes exactly the seen copies from every deck", () => {
  const seen = [Cards.parse("As"), Cards.parse("As"), Cards.parse("Kd")];
  const deck = Cards.deckOut(2, seen);
  assert.equal(deck.length, 101);
  assert.equal(deck.filter((c) => Cards.label(c) === "A\u2660").length, 0);
  assert.equal(deck.filter((c) => Cards.label(c) === "K\u2666").length, 1);
});

test("shuffle is a permutation and stays inside bounds", () => {
  const rng = RNG.create(1234);
  const out = rng.shuffle(Array.from({ length: 500 }, (_, i) => i));
  assert.deepEqual([...out].sort((a, b) => a - b), Array.from({ length: 500 }, (_, i) => i));
  for (let i = 0; i < 1000; i++) {
    const v = rng.next();
    assert.ok(v >= 0 && v < 1, "next() out of range: " + v);
  }
});
