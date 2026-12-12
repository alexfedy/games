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
  assert.equal(count("witness"), 40);
  assert.equal(count("kingpin"), 3);
  assert.equal(count("pigeon"), 3);
  assert.equal(count("vendetta"), 3);
  assert.equal(count("bamboozle"), 3);
  assert.equal(count("meatball"), 1);
  assert.equal(count("rat"), 1);
});

test("ace is witness 1 and ten is witness 10", () => {
  const deck = Engine.buildDeck();
  const ace = deck.find((c) => c.kind === "witness" && c.r === 14);
  const ten = deck.find((c) => c.kind === "witness" && c.r === 10);
  assert.equal(ace.wv, 1);
  assert.equal(ten.wv, 10);
  assert.equal(deck.filter((c) => c.kind === "witness" && c.wv === 1).length, 4);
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

test("ditching a witness plays it, grants a look, then opens the race", () => {
  const s = fakeState();
  s.turn = 0;
  s.phase = "draw";
  s.players[0].scene = [e(witness(9)), e(witness(4))];
  s.players[1].scene = [e(witness(2))];
  s.draw = [witness(2)];

  Engine.draw(s, "draw");
  const res = Engine.discard(s);
  assert.equal(res.ok, true);
  assert.equal(res.needsPeek, true);
  assert.equal(s.phase, "ditchPeek");
  assert.equal(s.play[s.play.length - 1].wv, 2);
  assert.equal(s.drawn, null);

  assert.equal(Engine.ditchPeek(s, 0).ok, true);
  assert.equal(s.players[0].scene[0].known[0], true);
  const done = Engine.finishDitchPeek(s);
  assert.equal(done.event, "race");
  assert.equal(s.phase, "race");
  assert.equal(s.race.wv, 2);
});

test("ditching a power plays it and triggers its effect after the look", () => {
  const s = fakeState();
  s.turn = 0;
  s.phase = "draw";
  s.players[0].scene = [e(witness(9))];
  s.draw = [power("bamboozle", 5)];

  Engine.draw(s, "draw");
  Engine.discard(s);
  assert.equal(s.phase, "ditchPeek");
  assert.equal(s.play[s.play.length - 1].kind, "bamboozle");

  Engine.ditchPeek(s, 0);
  const done = Engine.finishDitchPeek(s);
  assert.equal(done.event, "effect");
  assert.equal(s.phase, "effect");
  assert.equal(s.effect.kind, "swap");
});

test("ditching with every card known skips the look", () => {
  const s = fakeState();
  s.turn = 0;
  s.phase = "draw";
  s.players[0].scene = [e(witness(9))];
  s.players[0].scene[0].known[0] = true;
  s.players[1].scene = [];
  s.draw = [witness(2)];

  Engine.draw(s, "draw");
  const res = Engine.discard(s);
  assert.equal(res.ok, true);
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
  assert.equal(s.phase, "ditchPeek");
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

test("the rat bounces home and you keep the drawn card", () => {
  const s = fakeState();
  s.turn = 0;
  s.phase = "draw";
  s.players[0].scene = [e(rat())];
  s.draw = [witness(2), witness(3)];
  Engine.draw(s, "draw");
  Engine.swap(s, 0);
  assert.equal(s.phase, "end");
  assert.equal(s.players[0].scene.length, 2);
  assert.ok(s.players[0].scene.some((x) => x.card.kind === "rat"));
  assert.equal(s.play.length, 0);
});

test("kingpin can eliminate one of your own cards", () => {
  const s = fakeState();
  s.turn = 0;
  s.phase = "effect";
  s.effect = { kind: "kingpin", step: "choose", mode: null };
  s.players[0].scene = [e(witness(9)), e(witness(1))];
  s.draw = [witness(4)];
  const res = Engine.eliminate(s, 0, 0, 0);
  assert.equal(res.ok, true);
  assert.equal(s.players[0].scene.length, 2); // one out, one replacement in
  assert.equal(s.players[0].scene[1].card.kind, "witness");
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
        if (guard % 5 === 0) {
          Engine.discard(s);
          if (s.phase === "ditchPeek") {
            let idx = -1;
            s.players[s.turn].scene.forEach((x, i) => {
              if (!x.known[s.turn]) idx = i;
            });
            if (idx >= 0) Engine.ditchPeek(s, idx);
            Engine.finishDitchPeek(s);
          }
        } else {
          Engine.swap(s, 0);
        }
      } else if (s.phase === "ditchPeek") {
        let idx = -1;
        s.players[s.turn].scene.forEach((x, i) => {
          if (!x.known[s.turn]) idx = i;
        });
        if (idx >= 0) Engine.ditchPeek(s, idx);
        Engine.finishDitchPeek(s);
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
