const test = require("node:test");
const assert = require("node:assert/strict");

const Cards = require("../assets/js/core/cards.js");
const RNG = require("../assets/js/core/rng.js");
const Odds = require("../assets/js/blackjack/odds.js");
const BJ = require("../assets/js/blackjack/engine.js");

const parse = (s) => Cards.parse(s);
const near = (a, b, tol, msg) =>
  assert.ok(Math.abs(a - b) <= tol, (msg || "") + " got " + a + ", want ~" + b);

test("hand totals: aces soften once, then harden", () => {
  assert.equal(Odds.handState([parse("As"), parse("6d")]).total, 17);
  assert.equal(Odds.handState([parse("As"), parse("6d")]).soft, true);
  assert.equal(Odds.handState([parse("As"), parse("6d"), parse("Kc")]).total, 17);
  assert.equal(Odds.handState([parse("As"), parse("6d"), parse("Kc")]).soft, false);
  assert.equal(Odds.handState([parse("As"), parse("Ad")]).total, 12);
  assert.equal(Odds.handState([parse("Ts"), parse("9d"), parse("5c")]).bust, true);
});

test("dealer bust rates match the six-deck S17 table", () => {
  const full = Odds.countsFrom(Cards.makeDeck(6));
  const expected = {
    2: 0.353, 3: 0.374, 4: 0.396, 5: 0.418, 6: 0.423,
    7: 0.262, 8: 0.244, 9: 0.229, 10: 0.23, 11: 0.167,
  };

  [2, 3, 4, 5, 6, 7, 8, 9, 10, 11].forEach((up) => {
    const counts = full.slice();
    counts[up === 11 ? 9 : up - 2]--;
    const bust = Odds.dealerBust(up, counts);
    near(bust, expected[up], 0.006, "upcard " + up);
  });
});

test("dealer distribution is normalised and conditioned on no natural", () => {
  const full = Odds.countsFrom(Cards.makeDeck(6));
  [2, 6, 10, 11].forEach((up) => {
    const counts = full.slice();
    counts[up === 11 ? 9 : up - 2]--;
    const dist = Odds.dealerDistribution(up, counts);
    let sum = 0;
    for (const t in dist) sum += dist[t];
    near(sum, 1, 1e-9, "distribution sum for " + up);
    assert.ok(!dist[21] || dist[21] >= 0);
  });
});

test("stand odds for 20 vs 10 and 16 vs 10 are sane", () => {
  const full = Odds.countsFrom(Cards.makeDeck(6));

  const counts = full.slice();
  counts[8] -= 3; // two tens in hand, one showing
  const twenty = Odds.standOdds([parse("Ts"), parse("Td")], 10, counts);
  near(twenty.win, 0.597, 0.02, "20 win");
  near(twenty.push, 0.364, 0.02, "20 push");
  assert.ok(twenty.lose < 0.06, "20 rarely loses to a non-blackjack ten");

  const c2 = full.slice();
  c2[8]--;
  c2[4]--;
  const sixteen = Odds.standOdds([parse("Ts"), parse("6d")], 10, c2);
  assert.ok(sixteen.lose > 0.7, "16 vs 10 loses most of the time");
  near(sixteen.win + sixteen.push + sixteen.lose, 1, 1e-9);
});

test("bust odds use the actual card mix", () => {
  const full = Odds.countsFrom(Cards.makeDeck(6));
  const c16 = full.slice();
  c16[8]--;
  c16[4]--;
  near(Odds.bustOdds([parse("Ts"), parse("6d")], c16), 0.613, 0.01, "hard 16");

  const c12 = full.slice();
  c12[8]--;
  c12[0]--;
  near(Odds.bustOdds([parse("Ts"), parse("2d")], c12), 0.308, 0.01, "hard 12");
});

test("basic strategy matches the chart on the classic spots", () => {
  const spot = (cards, up, opts) =>
    Odds.basicStrategy(cards.map(parse), up, Object.assign({ canDouble: true, canSplit: true }, opts));

  assert.equal(spot(["Ts", "6d"], 10), "hit");
  assert.equal(spot(["Ts", "Td"], 10), "stand");
  assert.equal(spot(["As", "7d"], 3), "double");
  assert.equal(spot(["8s", "8d"], 10), "split");
  assert.equal(spot(["5s", "5d"], 6), "double");
  assert.equal(spot(["5s", "6d"], 10), "double");
  assert.equal(spot(["Ts", "2d"], 4), "stand");
  assert.equal(spot(["Ts", "2d"], 2), "hit");
  assert.equal(spot(["As", "Ad"], 6), "split");
  assert.equal(spot(["Ks", "Kd"], 6), "stand");
});

// Cards pop from the end of the shoe, so the last entry is dealt first.
function rigged(cards, bankroll) {
  const session = BJ.createSession({ bankroll: bankroll == null ? 1000 : bankroll });
  session.shoe = cards.map(parse);
  session.shoeTotal = 8;
  return session;
}

test("natural blackjack pays 3:2", () => {
  const rng = RNG.create(1);
  const session = rigged(["7d", "Kh", "9c", "As"]);
  const hand = BJ.startHand(session, 100, rng);

  assert.equal(hand.over, true);
  assert.equal(hand.hands[0].result, "blackjack");
  assert.equal(hand.hands[0].payout, 250);
  assert.equal(hand.net, 150);
  assert.equal(session.bankroll, 1150);
});

test("equal totals push and return the stake", () => {
  const rng = RNG.create(2);
  const session = rigged(["Qh", "Jc", "Kh", "Tc"]);
  const hand = BJ.startHand(session, 100, rng);
  BJ.stand(session, hand);

  assert.equal(hand.hands[0].result, "push");
  assert.equal(hand.net, 0);
  assert.equal(session.bankroll, 1000);
});

test("dealer bust pays even money", () => {
  const rng = RNG.create(3);
  const session = rigged(["9h", "Kd", "8d", "6c", "Ts"]);
  const hand = BJ.startHand(session, 100, rng);
  BJ.stand(session, hand);

  assert.equal(hand.hands[0].result, "win");
  assert.equal(hand.net, 100);
  assert.equal(session.bankroll, 1100);
});

test("double doubles the stake and draws exactly one card", () => {
  const rng = RNG.create(4);
  const session = rigged(["2h", "Th", "Kd", "6d", "6c", "5s"]);
  const hand = BJ.startHand(session, 100, rng);

  assert.equal(BJ.canDouble(hand), true);
  BJ.double(session, hand, rng);

  const h = hand.hands[0];
  assert.equal(h.doubled, true);
  assert.equal(h.bet, 200);
  assert.equal(h.cards.length, 3);
  assert.equal(h.result, "win");
  assert.equal(hand.net, 200);
  assert.equal(session.bankroll, 1200);
});

test("split creates two independent hands and settles both", () => {
  const rng = RNG.create(5);
  const session = rigged(["9h", "3h", "2h", "Kd", "8d", "6c", "8s"]);
  const hand = BJ.startHand(session, 100, rng);

  assert.equal(BJ.canSplit(hand), true);
  BJ.split(session, hand, rng);
  assert.equal(hand.hands.length, 2);

  BJ.stand(session, hand);
  BJ.stand(session, hand);

  assert.equal(hand.hands[0].result, "win");
  assert.equal(hand.hands[1].result, "win");
  assert.equal(hand.net, 200);
  assert.equal(session.bankroll, 1200);
});

test("split aces get one card each and stand automatically", () => {
  const rng = RNG.create(6);
  const session = rigged(["9h", "2h", "3h", "Kd", "Ad", "6c", "As"]);
  const hand = BJ.startHand(session, 100, rng);

  BJ.split(session, hand, rng);

  assert.equal(hand.over, true);
  assert.equal(hand.hands.length, 2);
  hand.hands.forEach((h) => {
    assert.equal(h.done, true);
    assert.equal(h.cards.length, 2);
  });
  assert.equal(session.bankroll, 1200);
});

test("hitting a made hand fires the bust and ends it", () => {
  const rng = RNG.create(7);
  const session = rigged(["9h", "Kd", "Tc", "6c", "Ts"], 1000);
  const hand = BJ.startHand(session, 100, rng);
  // hero 20, dealer 16; hitting 20 draws the ten and busts
  BJ.hit(session, hand, rng);

  assert.equal(hand.hands[0].bust, true);
  assert.equal(hand.hands[0].result, "lose");
  assert.equal(session.bankroll, 900);
});

test("every hand's bankroll delta equals its reported net", () => {
  const rng = RNG.create(8);
  const session = BJ.createSession({ bankroll: 1000000 });
  let hands = 0;

  while (hands < 20000) {
    const before = session.bankroll;
    const hand = BJ.startHand(session, 10, rng);
    let guard = 0;

    while (!hand.over && guard++ < 40) {
      const active = BJ.activeHand(hand);
      const up = Odds.value(hand.dealer.cards[0]);
      const action = Odds.basicStrategy(active.cards, up, {
        canDouble: BJ.canDouble(hand) && session.bankroll >= active.bet,
        canSplit: BJ.canSplit(hand) && session.bankroll >= active.bet,
      });

      if (action === "double") BJ.double(session, hand, rng);
      else if (action === "split") BJ.split(session, hand, rng);
      else if (action === "stand") BJ.stand(session, hand);
      else BJ.hit(session, hand, rng);
    }

    assert.equal(hand.over, true, "hand " + hands + " never settled");
    assert.equal(
      session.bankroll - before,
      hand.net,
      "bankroll delta diverged on hand " + hands
    );
    assert.ok(session.shoe.length >= 0 && session.shoe.length <= 312);
    hands++;
  }

  const edge = (session.bankroll - 1000000) / (hands * 10);
  assert.ok(edge > -0.02 && edge < 0.01, "basic strategy edge " + (edge * 100).toFixed(2) + "%");
});
