const test = require("node:test");
const assert = require("node:assert/strict");

const Cards = require("../assets/js/core/cards.js");
const RNG = require("../assets/js/core/rng.js");
const Engine = require("../assets/js/poker/engine.js");

const parse = (s) => Cards.parse(s);

function rig(hand, hero, bot, board) {
  hand.hole.hero = hero.map(parse);
  hand.hole.bot = bot.map(parse);
  hand.board = board.map(parse);
}

test("blinds are posted and the small blind acts first", () => {
  const rng = RNG.create(1);
  const session = Engine.createSession({ stack: 1000 });
  const hand = Engine.startHand(session, rng);

  assert.equal(hand.button, "hero");
  assert.equal(session.stacks.hero, 990);
  assert.equal(session.stacks.bot, 980);
  assert.equal(hand.pot, 30);
  assert.equal(hand.toAct, "hero");

  const legal = Engine.legal(hand);
  assert.equal(legal.toCall, 10);
  assert.equal(legal.canCheck, false);
  assert.equal(legal.canCall, true);
  assert.equal(legal.canRaise, true);
  assert.equal(legal.minRaiseTo, 40);
  assert.equal(legal.maxRaiseTo, 1000);
});

test("illegal actions are rejected", () => {
  const rng = RNG.create(2);
  const session = Engine.createSession({ stack: 1000 });
  const hand = Engine.startHand(session, rng);

  assert.throws(() => Engine.act(hand, "hero", "check"), /cannot check/);
  assert.throws(() => Engine.act(hand, "bot", "call"), /turn/);
  assert.throws(() => Engine.act(hand, "hero", "raise", 30), /minimum/);
  assert.throws(() => Engine.act(hand, "hero", "dance"), /unknown action/);
});

test("fold awards the pot after refunding the uncalled blind", () => {
  const rng = RNG.create(3);
  const session = Engine.createSession({ stack: 1000 });
  const hand = Engine.startHand(session, rng);
  Engine.act(hand, "hero", "fold");

  assert.equal(hand.over, true);
  assert.equal(hand.result.type, "fold");
  assert.equal(hand.result.winner, "bot");
  assert.equal(hand.result.pot, 20);
  assert.equal(session.stacks.hero, 990);
  assert.equal(session.stacks.bot, 1010);
});

test("showdown pays the winner and conserves chips", () => {
  const rng = RNG.create(4);
  const session = Engine.createSession({ stack: 1000 });
  const hand = Engine.startHand(session, rng);
  rig(hand, ["As", "Ks"], ["7c", "2d"], ["Qs", "Js", "Ts", "4h", "3c"]);
  Engine.showdown(hand);

  assert.equal(hand.result.winner, "hero");
  assert.equal(hand.result.heroName, "Royal flush");
  assert.equal(session.stacks.hero, 1010);
  assert.equal(session.stacks.bot, 990);
});

test("split pot on a chopped board", () => {
  const rng = RNG.create(5);
  const session = Engine.createSession({ stack: 1000 });
  const hand = Engine.startHand(session, rng);
  rig(hand, ["2c", "3d"], ["4c", "5d"], ["As", "Ks", "Qs", "Js", "Ts"]);
  Engine.showdown(hand);

  assert.equal(hand.result.winner, "tie");
  assert.equal(session.stacks.hero, 1000);
  assert.equal(session.stacks.bot, 1000);
});

test("all-in for less refunds the uncalled excess", () => {
  const rng = RNG.create(6);
  const session = Engine.createSession({ stack: 500, botStack: 1000 });
  const hand = Engine.startHand(session, rng);

  Engine.act(hand, "hero", "call", 0);
  Engine.act(hand, "bot", "raise", 1000);
  assert.equal(hand.toAct, "hero");
  assert.equal(session.stacks.hero, 480);

  Engine.act(hand, "hero", "call");
  assert.equal(hand.over, true);
  assert.equal(hand.result.pot, 1000, "only the matched 500 each is at stake");
  assert.equal(hand.contrib.hero, 500);
  assert.equal(hand.contrib.bot, 1000);
  assert.equal(session.stacks.hero + session.stacks.bot, 1500);
  assert.ok(session.stacks.bot >= 500 && session.stacks.bot <= 1000);
});

test("botView never contains the hero's hole cards", () => {
  const rng = RNG.create(7);
  const session = Engine.createSession({ stack: 1000 });
  const hand = Engine.startHand(session, rng);
  hand.hole.hero = [parse("As"), parse("Ad")];
  hand.hole.bot = [parse("7c"), parse("2d")];
  hand.board = [parse("Kh"), parse("9h"), parse("4c")];

  const view = Engine.botView(hand, "hard");
  const dump = JSON.stringify(view);
  assert.equal(view.hole.length, 2);
  assert.equal(view.hole[0].r, 7);
  assert.ok(!dump.includes("\u2660"), "no spade from the hero hand leaks");
  assert.ok(!view.hole.some((c) => c.r === 14), "no ace leaks into the bot hand");
  assert.equal(view.board.length, 3);
});

test("random legal self-play conserves chips over 600 hands", () => {
  const rng = RNG.create(8);
  const session = Engine.createSession({ stack: 1000 });
  const total = 2000;

  for (let i = 0; i < 600; i++) {
    if (session.stacks.hero < 20 || session.stacks.bot < 20) {
      session.stacks.hero = 1000;
      session.stacks.bot = 1000;
    }
    const hand = Engine.startHand(session, rng);
    let guard = 0;

    while (!hand.over && guard++ < 80) {
      const L = Engine.legal(hand);
      const options = ["fold"];
      if (L.canCheck) options.push("check");
      if (L.canCall) options.push("call");
      if (L.canRaise) options.push("raise");

      const action = options[rng.int(options.length)];
      let amount;
      if (action === "raise") {
        const span = L.maxRaiseTo - L.minRaiseTo;
        amount =
          span <= 0
            ? L.maxRaiseTo
            : Math.min(
                L.maxRaiseTo,
                L.minRaiseTo + 5 * Math.floor(rng.next() * (span / 5))
              );
      }
      Engine.act(hand, hand.toAct, action, amount);
    }

    assert.equal(hand.over, true, "hand " + i + " stalled");
    assert.equal(
      session.stacks.hero + session.stacks.bot,
      total,
      "chips leaked on hand " + i
    );
    assert.equal(
      hand.result.pot,
      2 * Math.min(hand.contrib.hero, hand.contrib.bot),
      "pot must only contain matched chips"
    );
  }
});
