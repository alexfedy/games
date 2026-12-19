"use strict";

const test = require("node:test");
const assert = require("node:assert");
const Engine = require("../assets/js/pigeon/engine.js");

function witness(wv) {
  return { r: wv === 1 ? 14 : wv, s: "s", kind: "witness", wv: wv, pts: wv };
}
function power(kind, pts) {
  return { r: 11, s: "d", kind: kind, pts: pts };
}
function rat() {
  return { joker: 2, r: 15, s: "j", kind: "rat", pts: null };
}
function meatball() {
  return { joker: 1, r: 15, s: "j", kind: "meatball", pts: 0 };
}
function e(card) {
  return { card: card, known: [false, false] };
}

function fakeState() {
  const s = Engine.create({ deck: new Array(54).fill(0).map((_, i) => witness((i % 10) + 1)) });
  return s;
}

test("deck has 54 cards in the right proportions", () => {
  const deck = Engine.buildDeck();
  assert.equal(deck.length, 54);
  const count = (k) => deck.filter((c) => c.kind === k).length;
  assert.equal(count("witness"), 36);
  assert.equal(count("kingpin"), 4);
  assert.equal(count("pigeon"), 4);
  assert.equal(count("vendetta"), 4);
  assert.equal(count("bamboozle"), 4);
  assert.equal(count("meatball"), 1);
  assert.equal(count("rat"), 1);
});

test("witnesses run 2 to 10, four of each", () => {
  const deck = Engine.buildDeck();
  const witnesses = deck.filter((c) => c.kind === "witness");
  assert.equal(witnesses.length, 36);
  assert.equal(new Set(witnesses.map((c) => c.wv)).size, 9);
  assert.equal(witnesses.filter((c) => c.wv === 2).length, 4);
  assert.equal(witnesses.filter((c) => c.wv === 10).length, 4);
  assert.equal(witnesses.filter((c) => c.wv === 1).length, 0);
});

test("deal gives four cards; only the bot pre-peeks its bottom two", () => {
  const s = Engine.create();
  assert.equal(s.players[0].scene.length, 4);
  assert.equal(s.players[1].scene.length, 4);
  assert.equal(s.draw.length, 54 - 8);
  assert.equal(s.players[0].scene[2].known[0], false);
  assert.equal(s.players[0].scene[3].known[0], false);
  assert.equal(s.players[0].scene[0].known[0], false);
  assert.equal(s.players[1].scene[2].known[1], true);
  assert.equal(s.players[1].scene[3].known[1], true);
  assert.equal(s.openingLeft, 2);
  assert.equal(s.turn, 0);
  assert.equal(s.phase, "draw");
});

test("the opening peek is two cards of your choice", () => {
  const s = Engine.create();
  assert.equal(Engine.openingPeek(s, 0).ok, true);
  assert.equal(Engine.openingPeek(s, 3).ok, true);
  assert.equal(s.players[0].scene[0].known[0], true);
  assert.equal(s.players[0].scene[3].known[0], true);
  assert.equal(s.players[0].scene[1].known[0], false);
  assert.equal(s.openingLeft, 0);
  assert.equal(Engine.openingPeek(s, 1).ok, false);
});

test("ditching a witness plays it and opens the race immediately", () => {
  const s = fakeState();
  s.turn = 0;
  s.phase = "draw";
  s.players[0].scene = [e(witness(9)), e(witness(4))];
  s.players[1].scene = [e(witness(2))];
  s.draw = [witness(2)];

  Engine.draw(s, "draw");
  const res = Engine.discard(s);
  assert.equal(res.ok, true);
  assert.equal(res.event, "race");
  assert.equal(s.phase, "race");
  assert.equal(s.play[s.play.length - 1].wv, 2);
  assert.equal(s.drawn, null);
  assert.equal(s.race.wv, 2);
});

test("using a drawn power plays it and triggers its effect", () => {
  const s = fakeState();
  s.turn = 0;
  s.phase = "draw";
  s.players[0].scene = [e(witness(9))];
  s.draw = [power("bamboozle", 5)];

  Engine.draw(s, "draw");
  const res = Engine.discard(s);
  assert.equal(res.event, "effect");
  assert.equal(s.phase, "effect");
  assert.equal(s.play[s.play.length - 1].kind, "bamboozle");
  assert.equal(s.effect.kind, "swap");
});

test("a power swapped out of a scene is a dead value card", () => {
  const s = fakeState();
  s.turn = 0;
  s.phase = "draw";
  s.players[0].scene = [e(power("bamboozle", 5))];
  s.players[1].scene = [];
  s.draw = [witness(2)];

  Engine.draw(s, "draw");
  const res = Engine.swap(s, 0);

  assert.equal(res.ok, true);
  assert.equal(res.event, "dead");
  assert.equal(s.phase, "end");
  assert.equal(s.effect, null);
  assert.equal(s.play[s.play.length - 1].kind, "bamboozle");
  assert.equal(s.players[0].scene[0].card.wv, 2);
  assert.equal(s.players[0].scene[0].known[0], true);
});

test("ditching a witness with no match just ends the turn", () => {
  const s = fakeState();
  s.turn = 0;
  s.phase = "draw";
  s.players[0].scene = [e(witness(9))];
  s.players[1].scene = [];
  s.draw = [witness(2)];

  Engine.draw(s, "draw");
  const res = Engine.discard(s);
  assert.equal(res.ok, true);
  assert.equal(res.event, "end");
  assert.equal(s.phase, "end");
  assert.equal(s.play[s.play.length - 1].wv, 2);
});

test("ditching the rat bounces it home and does not put it on the pile", () => {
  const s = fakeState();
  s.turn = 0;
  s.phase = "draw";
  s.players[0].scene = [e(witness(9)), e(witness(4))];
  s.draw = [rat()];

  Engine.draw(s, "draw");
  const res = Engine.discard(s);
  assert.equal(res.ok, true);
  assert.equal(res.event, "rat");
  assert.equal(s.phase, "end");
  assert.equal(s.play.length, 0);
  assert.equal(s.players[0].scene.length, 3);
  const last = s.players[0].scene[2];
  assert.equal(last.card.kind, "rat");
  assert.equal(last.known[0], true);
});

test("draw then swap puts the swapped card on the play pile", () => {
  const s = fakeState();
  s.turn = 0;
  s.phase = "draw";
  s.players[0].scene = [e(witness(9))];
  s.players[1].scene = [];
  s.draw = [witness(2), witness(3)];
  const top = s.draw.length;

  assert.equal(Engine.draw(s, "draw").ok, true);
  assert.equal(s.phase, "swap");
  assert.equal(s.drawn.wv, 3);
  assert.equal(s.draw.length, top - 1);

  Engine.swap(s, 0);
  assert.equal(s.phase, "end");
  assert.equal(s.play[s.play.length - 1].wv, 9);
  assert.equal(s.players[0].scene[0].card.wv, 3);
  assert.equal(s.players[0].scene[0].known[0], true);
});

test("cannot take a bamboozle back off the play pile", () => {
  const s = fakeState();
  s.play = [power("bamboozle", 5)];
  assert.equal(Engine.canTakeFromPlay(s), false);
  assert.equal(Engine.draw(s, "play").ok, false);
});

test("a witness opens a race only when someone holds a match", () => {
  const s = fakeState();
  s.turn = 0;
  s.phase = "draw";
  s.players[0].scene = [e(witness(7))];
  s.players[1].scene = [];
  s.draw = [witness(2)];
  Engine.draw(s, "draw");
  Engine.swap(s, 0);
  assert.equal(s.phase, "end"); // nobody can match a 7
  assert.equal(s.play[s.play.length - 1].wv, 7);
});

test("a matching witness in either scene triggers the race", () => {
  const s = fakeState();
  s.turn = 0;
  s.phase = "draw";
  s.players[0].scene = [e(witness(7)), e(witness(7))];
  s.players[1].scene = [e(witness(7))];
  s.draw = [witness(3)];
  Engine.draw(s, "draw");
  Engine.swap(s, 0);
  assert.equal(s.phase, "race");
  assert.equal(s.race.wv, 7);
  assert.equal(Engine.findMatch(s, 0, 7), 1);
  assert.equal(Engine.findMatch(s, 1, 7), 0);
});

test("slamming your own match removes it from your scene", () => {
  const s = fakeState();
  s.turn = 0;
  s.phase = "draw";
  s.players[0].scene = [e(witness(7)), e(witness(7))];
  s.players[1].scene = [];
  s.draw = [witness(3)];
  Engine.draw(s, "draw");
  Engine.swap(s, 0);
  const res = Engine.slam(s, 0, 0, 1);
  assert.equal(res.ok, true);
  assert.equal(s.players[0].scene.length, 1);
  assert.equal(s.play[s.play.length - 1].wv, 7);
  assert.equal(s.phase, "end");
});

test("slamming an opponent's match costs you a card", () => {
  const s = fakeState();
  s.turn = 0;
  s.phase = "draw";
  s.players[0].scene = [e(witness(7)), e(witness(7))];
  s.players[1].scene = [e(witness(7)), e(witness(4))];
  s.draw = [witness(3)];
  Engine.draw(s, "draw");
  Engine.swap(s, 0);
  const res = Engine.slam(s, 1, 0, 1);
  assert.equal(res.ok, true);
  assert.equal(res.give.from, 1);
  assert.equal(res.give.to, 0);
  assert.equal(s.players[0].scene.length, 1);
  assert.equal(s.players[1].scene.length, 2);
  assert.equal(s.phase, "give");

  Engine.give(s, res.give.from, 0);
  assert.equal(s.players[1].scene.length, 1);
  assert.equal(s.players[0].scene.length, 2);
  assert.equal(s.players[0].scene[1].known[1], true); // giver remembers the replacement
  assert.equal(s.phase, "end");
});

test("a wrong slam returns the card and adds a penalty from the draw pile", () => {
  const s = fakeState();
  s.turn = 0;
  s.phase = "draw";
  s.players[0].scene = [e(witness(7)), e(witness(7))];
  s.players[1].scene = [e(witness(4)), e(witness(7))];
  s.draw = [meatball(), witness(4)];
  Engine.draw(s, "draw");
  Engine.swap(s, 0);
  const before = s.players[1].scene.length;
  const res = Engine.slam(s, 1, 1, 0); // the 4 is not a 7
  assert.equal(res.ok, false);
  assert.equal(res.reason, "wrong-card");
  assert.equal(s.players[1].scene.length, before + 1);
  assert.equal(s.penaltyFlash.card.kind, "meatball");
});

test("a Rat in your scene can't be swapped out, and trying marks it known", () => {
  const s = fakeState();
  s.turn = 0;
  s.phase = "draw";
  s.players[0].scene = [e(rat()), e(witness(4))];
  s.draw = [witness(2), witness(3)];
  Engine.draw(s, "draw");
  const logBefore = s.log.length;
  const res = Engine.swap(s, 0);
  assert.equal(res.ok, false);
  assert.equal(res.reason, "rat-locked");
  assert.equal(s.phase, "swap"); // still holding the drawn card, no penalty
  assert.equal(s.drawn.wv, 3);
  assert.equal(s.players[0].scene.length, 2);
  assert.equal(s.players[0].scene[0].card.kind, "rat");
  assert.equal(s.players[0].scene[0].known[0], true); // now memorised
  assert.equal(s.log.length, logBefore + 1);
  assert.match(s.log[s.log.length - 1].text, /Rat/);

  // another slot is still legal
  const next = Engine.swap(s, 1);
  assert.equal(next.ok, true);
  assert.equal(s.players[0].scene[0].card.kind, "rat");
  assert.equal(s.players[0].scene[1].card.wv, 3);
  assert.equal(s.phase, "end");
});

test("a client view can apply its own swap optimistically without seeing the outgoing card", () => {
  const s = fakeState();
  s.turn = 0;
  s.phase = "draw";
  s.players[0].scene = [e(witness(9)), e(witness(4))];
  s.players[1].scene = [e(witness(2)), e(witness(3))];
  s.draw = [witness(7)];
  Engine.draw(s, "draw");
  const view = Engine.viewFor(s, 0);
  assert.equal(view.players[0].scene[0].card.hidden, true); // own slot not memorised
  const res = Engine.swap(view, 0);
  assert.equal(res.ok, true);
  assert.equal(view.phase, "end");
  assert.equal(view.players[0].scene[0].card.wv, 7);
  assert.equal(view.drawn, null);
  // the authoritative state is untouched; the server's view settles the race
  assert.equal(s.phase, "swap");
  assert.equal(s.players[0].scene[0].card.wv, 9);
});

test("the bot never picks a Rat to swap out, known or unknown", () => {
  const s = fakeState();
  s.turn = 1;
  s.phase = "swap";
  s.drawn = witness(2);
  s.players[1].scene = [e(rat()), e(rat())];
  s.players[1].scene[0].known[1] = true;
  assert.equal(Engine.botSwapChoice(s, "easy"), -1);
  assert.equal(Engine.botSwapChoice(s, "medium"), -1);
  assert.equal(Engine.botSwapChoice(s, "hard"), -1);
});

test("drawing the Rat and swapping it in puts the Rat in your scene", () => {
  const s = fakeState();
  s.turn = 0;
  s.phase = "draw";
  s.players[0].scene = [e(witness(9))];
  s.players[1].scene = [];
  s.draw = [witness(3), rat()]; // the Rat sits on top of the draw pile
  const drew = Engine.draw(s, "draw");
  assert.equal(drew.card.kind, "rat");
  const res = Engine.swap(s, 0);
  assert.equal(res.ok, true);
  assert.equal(res.event, "race");
  assert.equal(s.race, null); // the swapped-out 9 has no match
  assert.equal(s.phase, "end");
  assert.equal(s.players[0].scene.length, 1);
  assert.equal(s.players[0].scene[0].card.kind, "rat");
  assert.equal(s.play[s.play.length - 1].wv, 9);
});

test("kingpin removes the chosen card from your scene for good", () => {
  const s = fakeState();
  s.turn = 0;
  s.phase = "effect";
  s.effect = { kind: "kingpin", step: "choose", mode: null };
  s.players[0].scene = [e(witness(9)), e(witness(1))];
  s.draw = [witness(4)];
  const res = Engine.eliminate(s, 0, 0, 0);
  assert.equal(res.ok, true);
  assert.equal(s.players[0].scene.length, 1);
  assert.equal(s.players[0].scene[0].card.wv, 1);
  assert.equal(s.draw.length, 1); // the draw pile is untouched
});

test("kingpin can plant a card in the other scene", () => {
  const s = fakeState();
  s.turn = 0;
  s.phase = "effect";
  s.effect = { kind: "kingpin", step: "choose", mode: null };
  s.players[1].scene = [];
  s.draw = [witness(6)];
  Engine.kingpinDrop(s, 1);
  assert.equal(s.players[1].scene.length, 1);
  assert.equal(s.draw.length, 0);
});

test("bamboozle swaps any two cards", () => {
  const s = fakeState();
  s.turn = 0;
  s.players[0].scene = [e(witness(9))];
  s.players[1].scene = [e(witness(2))];
  Engine.effectSwap(s, { owner: 0, index: 0 }, { owner: 1, index: 0 });
  assert.equal(s.players[0].scene[0].card.wv, 2);
  assert.equal(s.players[1].scene[0].card.wv, 9);
});

test("scoring values every card, and the rat reads the draw pile", () => {
  const s = fakeState();
  s.players[0].scene = [
    e(witness(4)),
    e(witness(10)),
    e(meatball()),
    e(power("bamboozle", 5)),
  ];
  assert.equal(Engine.score(s, 0), 19);

  s.players[1].scene = [e(rat()), e(witness(1))];
  s.draw = [witness(2), witness(6)];
  assert.equal(Engine.score(s, 1), 7);
});

test("knock gives the other player one last turn, then reveals the lowest total", () => {
  const s = fakeState();
  s.turn = 0;
  s.phase = "draw";
  s.players[0].scene = [e(witness(2))];
  s.players[1].scene = [e(witness(9))];
  s.draw = [witness(5), witness(6)];
  s.round = 5;

  Engine.knock(s);
  assert.equal(s.phase, "draw");
  assert.equal(s.turn, 1);
  assert.equal(s.knockedBy, 0);

  Engine.endTurn(s);

  assert.equal(s.phase, "over");
  assert.equal(s.result.winner, 0);
  assert.equal(s.result.scores[0], 2);
  assert.equal(s.result.scores[1], 9);
});

test("a tie on points falls back to fewest cards", () => {
  const s = fakeState();
  s.players[0].scene = [e(witness(3)), e(witness(3)), e(witness(3))];
  s.players[1].scene = [e(witness(4)), e(witness(5))];
  Engine.reveal(s);
  assert.equal(s.result.winner, 1);
  assert.equal(s.result.tiebreak, true);
});

test("an empty draw pile refills from the play pile, keeping the top card in place", () => {
  const s = fakeState();
  s.turn = 0;
  s.phase = "draw";
  s.players[0].scene = [e(witness(9)), e(witness(4))];
  s.play = [witness(2), witness(3), witness(5)]; // top of pile is the 5
  s.draw = [witness(6)];

  const r = Engine.draw(s, "draw");
  assert.equal(r.ok, true);
  assert.equal(r.card.wv, 6);
  assert.equal(r.refilled, true);
  assert.equal(s.play.length, 1);
  assert.equal(s.play[0].wv, 5); // the top play card stayed put
  assert.deepEqual(s.draw.map((c) => c.wv).sort(), [2, 3]);
  // scenes were never touched
  assert.deepEqual(s.players[0].scene.map((x) => x.card.wv), [9, 4]);
});

test("a one-card play pile is shuffled back in too and eliminated cards stay gone", () => {
  const s = fakeState();
  s.turn = 0;
  s.phase = "draw";
  s.players[0].scene = [e(witness(9)), e(witness(4))];
  s.players[1].scene = [e(witness(8))];
  s.play = [power("bamboozle", 5)];
  s.draw = [witness(6)];

  const r = Engine.draw(s, "draw");
  assert.equal(r.ok, true);
  assert.equal(s.play.length, 0);
  assert.equal(s.draw.length, 1);
  assert.equal(s.draw[0].kind, "bamboozle");

  // an eliminated card is not in any pile, so a later refill cannot bring it back
  const s2 = fakeState();
  s2.players[0].scene = [e(witness(9)), e(witness(4))];
  s2.players[1].scene = [];
  s2.phase = "effect";
  s2.effect = { kind: "kingpin", step: "choose", mode: null };
  const gone = Engine.eliminate(s2, 0, 0, 0);
  assert.equal(gone.card.wv, 9);
  s2.phase = "draw";
  s2.draw = [witness(6)];
  s2.play = [witness(2), witness(3)];
  Engine.draw(s2, "draw");
  const all = s2.draw.concat(s2.play, s2.players[0].scene.map((x) => x.card));
  assert.equal(all.some((c) => c.wv === 9), false);
});

test("a wrong slam pulls its penalty through the refilled draw pile", () => {
  const s = fakeState();
  s.turn = 0;
  s.phase = "race";
  s.race = { wv: 7, card: witness(7), resolved: false };
  s.players[0].scene = [e(witness(3))];
  s.players[1].scene = [e(witness(4))];
  s.draw = [];
  s.play = [witness(2), witness(5)]; // top 5 stays on the pile
  const res = Engine.slam(s, 0, 0, 0); // slaps a 3 for a 7: wrong
  assert.equal(res.ok, false);
  assert.equal(res.penalty.wv, 2); // the only shuffled card, drawn as penalty
  // the top card stayed put until the penalty drew it; then it was alone and shuffled in
  assert.equal(s.play.length, 0);
  assert.equal(s.draw.length, 1);
  assert.equal(s.draw[0].wv, 5);
  assert.equal(s.players[0].scene[1].card.wv, 2);
});

test("emptying your scene on a slam wins the hand on the spot", () => {
  const s = fakeState();
  s.turn = 0;
  s.phase = "draw";
  s.players[0].scene = [e(witness(7))];
  s.players[1].scene = [e(witness(4))];
  s.draw = [witness(2), witness(7)]; // drawn card is the 7

  Engine.draw(s, "draw");
  Engine.swap(s, 0); // replaces the 7 with the drawn 7, plays a 7: race
  assert.equal(s.phase, "race");
  assert.equal(s.race.wv, 7);

  const res = Engine.slam(s, 0, 0, 0);
  assert.equal(res.ok, true);
  assert.equal(res.win, true);
  assert.equal(s.phase, "over");
  assert.equal(s.result.winner, 0);
  assert.equal(s.result.reason, "empty");
  assert.equal(s.result.counts[0], 0);
  assert.equal(s.result.scores[0], 0);
  assert.equal(s.result.scores[1], 4);
});

test("handing over your last card empties your scene and wins at once", () => {
  const s = fakeState();
  s.turn = 0;
  s.phase = "draw";
  s.players[0].scene = [e(witness(7))];
  s.players[1].scene = [e(witness(7)), e(witness(4))];
  s.draw = [witness(2), witness(3)]; // drawn card is the 3

  Engine.draw(s, "draw");
  Engine.swap(s, 0); // plays the 7: race on 7 (the Pigeon holds one)
  assert.equal(s.phase, "race");
  const slam = Engine.slam(s, 0, 1, 0); // take the Pigeon's 7, then give one back
  assert.equal(slam.ok, true);
  assert.ok(slam.give);
  assert.equal(s.phase, "give");

  const gave = Engine.give(s, 0, 0);
  assert.equal(gave.ok, true);
  assert.equal(gave.win, true);
  assert.equal(s.phase, "over");
  assert.equal(s.result.winner, 0);
  assert.equal(s.result.reason, "empty");
  assert.equal(s.result.counts[0], 0);
  assert.equal(s.players[0].scene.length, 0);
});

test("eliminating your last card wins on the spot and effectEnd can't reopen play", () => {
  const s = fakeState();
  s.turn = 0;
  s.phase = "effect";
  s.effect = { kind: "kingpin", step: "choose", mode: null };
  s.players[0].scene = [e(witness(9))];
  s.players[1].scene = [e(witness(3))];

  const res = Engine.eliminate(s, 0, 0, 0);
  assert.equal(res.ok, true);
  assert.equal(res.win, true);
  assert.equal(s.phase, "over");
  assert.equal(s.result.winner, 0);
  assert.equal(s.result.reason, "empty");

  Engine.effectEnd(s);
  assert.equal(s.phase, "over");
  assert.equal(s.effect, null);
});

test("a turn that somehow starts with an empty scene is already over", () => {
  const s = fakeState();
  s.turn = 0;
  s.phase = "draw";
  s.players[0].scene = [];
  s.players[1].scene = [e(witness(3))];
  Engine.beginTurn(s);
  assert.equal(s.phase, "over");
  assert.equal(s.result.winner, 0);
  assert.equal(s.result.reason, "empty");
});

test("an opponent peek or swap exposes positions only, never card faces", () => {
  const s = fakeState();
  s.turn = 0;
  s.phase = "effect";
  s.effect = { kind: "bamboozle", step: "first" };
  s.players[0].scene = [e(witness(7))];
  s.players[1].scene = [e(rat()), e(witness(4))];

  const peeked = Engine.peek(s, 0, 1, 0);
  assert.equal(peeked.ok, true);
  assert.equal(s.activity.kind, "peek");
  const victim = Engine.viewFor(s, 1); // seat 1 is the one whose Rat was peeked
  assert.deepEqual(victim.activity, {
    seq: s.activity.seq,
    kind: "peek",
    by: 1,
    owner: 0,
    index: 0,
  });
  const peekedFace = victim.players[0].scene[0];
  assert.equal(peekedFace.card.hidden, true); // the peeker's knowledge stays theirs
  assert.equal(JSON.stringify(victim.activity).includes("rat"), false);
  const peekRow = victim.log[victim.log.length - 1];
  assert.equal(peekRow.who, 1);
  assert.deepEqual(peekRow.peek, { owner: 0, index: 0 });

  const swap = fakeState();
  swap.turn = 0;
  swap.phase = "effect";
  swap.effect = { kind: "bamboozle", step: "first" };
  swap.players[0].scene = [e(witness(7))];
  swap.players[1].scene = [e(rat()), e(witness(4))];
  Engine.effectSwap(swap, { owner: 0, index: 0 }, { owner: 1, index: 1 });
  const viewer = Engine.viewFor(swap, 0);
  assert.deepEqual(viewer.activity, {
    seq: swap.activity.seq,
    kind: "swap",
    by: 0,
    a: { owner: 0, index: 0 },
    b: { owner: 1, index: 1 },
  });
  // seat 0 has never seen seat 1's Rat: it is still hidden everywhere in the view
  assert.equal(viewer.players[1].scene[0].card.hidden, true);
  const text = JSON.stringify({ activity: viewer.activity, log: viewer.log });
  assert.equal(/"rat"|"witness"|"wv"/.test(text), false);
  const swapRow = viewer.log[viewer.log.length - 1];
  assert.deepEqual(swapRow.swap, [
    { owner: 0, index: 0 },
    { owner: 1, index: 1 },
  ]);
});

test("four-player tables deal, cycle turns and project every seat", () => {
  const s = Engine.create({
    online: true,
    playerCount: 4,
    names: ["Ann", "Ben", "Cara", "Dev"],
    first: 0,
  });
  assert.equal(s.players.length, 4);
  assert.deepEqual(s.openingLeftBy, [2, 2, 2, 2]);
  assert.equal(s.draw.length, 54 - 16);
  s.players.forEach((player) => assert.equal(player.scene.length, 4));

  const view = Engine.viewFor(s, 2);
  assert.equal(view.seat, 2);
  assert.equal(view.seatCount, 4);
  assert.equal(view.players.length, 4);
  assert.deepEqual(view.players.map((p) => p.name), ["You", "Dev", "Ann", "Ben"]);
  assert.deepEqual(view.players.map((p) => p.seat), [2, 3, 0, 1]);
  assert.equal(view.turn, 2); // state seat 0 is two places after the viewer
  assert.deepEqual(view.openingLefts, [2, 2, 2, 2]);

  s.turn = 3;
  Engine.endTurn(s);
  assert.equal(s.turn, 0);
  assert.equal(s.round, 2);
});

test("four-player knock gives every other seat one last turn", () => {
  const s = Engine.create({ online: true, playerCount: 4, first: 0 });
  s.players[0].scene = [e(witness(2))];
  s.players[1].scene = [e(witness(4))];
  s.players[2].scene = [e(witness(6))];
  s.players[3].scene = [e(witness(3))];
  s.draw = [witness(5), witness(6), witness(7), witness(8)];

  Engine.knock(s);
  assert.equal(s.knockedBy, 0);
  assert.equal(s.turnsLeft, 3);
  assert.equal(s.turn, 1);

  Engine.endTurn(s);
  assert.equal(s.turn, 2);
  Engine.endTurn(s);
  assert.equal(s.turn, 3);
  Engine.endTurn(s);
  assert.equal(s.phase, "over");
  assert.equal(s.result.winner, 0); // score 2
  assert.equal(s.result.ranking[0], 0);
  assert.equal(s.result.ranking.length, 4);
});

test("four-player reveal ranks every seat and handles a points tie", () => {
  const s = Engine.create({ online: true, playerCount: 4, first: 0 });
  s.players[0].scene = [e(witness(3)), e(witness(3)), e(witness(3))];
  s.players[1].scene = [e(witness(9))];
  s.players[2].scene = [e(witness(4)), e(witness(5))];
  s.players[3].scene = [e(witness(2)), e(witness(3)), e(witness(4))];
  Engine.reveal(s);
  assert.equal(s.result.winner, 1);
  assert.deepEqual(s.result.ranking, [1, 2, 3, 0]);
  assert.equal(s.result.tiebreak, true);
  assert.deepEqual(s.result.scores, [9, 9, 9, 9]);
});

test("peek and swap positions stay position-only across four seats", () => {
  const s = Engine.create({ online: true, playerCount: 4, first: 2 });
  s.players[3].scene = [e(rat()), e(witness(4))];

  Engine.peek(s, 2, 3, 0);
  const victim = Engine.viewFor(s, 3);
  assert.deepEqual(victim.activity, {
    seq: s.activity.seq,
    kind: "peek",
    by: 3,
    owner: 0,
    index: 0,
  });
  assert.equal(victim.players[0].scene[0].card.hidden, true);
  assert.equal(JSON.stringify(victim.activity).includes("rat"), false);

  const other = Engine.viewFor(s, 0);
  assert.deepEqual(other.activity, {
    seq: s.activity.seq,
    kind: "peek",
    by: 2,
    owner: 3,
    index: 0,
  });
  assert.deepEqual(other.log[other.log.length - 1].peek, { owner: 3, index: 0 });
});

test("kingpin can plant on any chosen opponent and empty any seat wins", () => {
  const s = Engine.create({
    online: true,
    playerCount: 4,
    names: ["Ann", "Ben", "Cara", "Dev"],
    first: 0,
  });
  s.phase = "effect";
  s.effect = { kind: "kingpin", step: "choose", mode: null };
  s.draw = [witness(4)];
  const before = s.players[2].scene.length;
  Engine.kingpinDrop(s, 2);
  assert.equal(s.players[2].scene.length, before + 1);
  assert.match(s.log[s.log.length - 1].text, /Cara/);

  const empty = Engine.create({ online: true, playerCount: 4, first: 0 });
  empty.players[2].scene = [];
  assert.equal(Engine.emptyWin(empty, 2), true);
  assert.equal(empty.result.winner, 2);
  assert.equal(empty.result.reason, "empty");
  assert.equal(empty.result.scores.length, 4);
});

test("full random game terminates and yields a result", () => {
  for (let g = 0; g < 40; g++) {
    const s = Engine.create({ first: g % 2 });
    let guard = 0;
    while (s.phase !== "over" && guard < 900) {
      guard++;
      if (s.phase === "draw") {
        if (s.round > 26) Engine.knock(s);
        else {
          const from =
            Engine.canTakeFromPlay(s) && s.play.length ? "play" : "draw";
          const r = Engine.draw(s, from);
          if (!r.ok) Engine.knock(s);
        }
      } else if (s.phase === "swap") {
        if (guard % 5 === 0) Engine.discard(s);
        else Engine.swap(s, 0);
      } else if (s.phase === "race") {
        Engine.endTurn(s);
      } else if (s.phase === "effect") {
        Engine.effectEnd(s);
      } else if (s.phase === "give") {
        const who = s.givePending ? s.givePending.from : 0;
        if (!Engine.give(s, who, 0).ok) Engine.effectEnd(s);
      } else if (s.phase === "end") {
        Engine.endTurn(s);
      } else {
        break;
      }
    }
    assert.equal(s.phase, "over", "game did not finish: " + s.phase);
    assert.ok(s.result, "no result");
    assert.equal(s.result.scores.length, 2);
    assert.equal(s.result.scores[0], Engine.score(s, 0));
  }
});
