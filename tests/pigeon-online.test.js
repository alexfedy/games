"use strict";

var test = require("node:test");
var assert = require("node:assert/strict");

var E = require("../assets/js/pigeon/engine.js");
var room = require("../lib/pigeon-room.js");

function w(n) {
  return { r: n, s: "s", kind: "witness", wv: n, pts: n };
}

function p(kind) {
  var pts = { kingpin: 1, pigeon: 7, vendetta: 4, bamboozle: 5 }[kind];
  var r = { kingpin: 11, pigeon: 12, vendetta: 13, bamboozle: 14 }[kind];
  return { r: r, s: "d", kind: kind, pts: pts };
}

function mb() {
  return { joker: 1, r: 15, s: "j", kind: "meatball", pts: 0 };
}

function entry(card) {
  return { card: card, known: [false, false] };
}

// A rigged online game: host has a witness 4 to swap out, the deck's top card
// is also a witness 4 so the first swap opens a race.
function riggedGame() {
  var state = E.create({ online: true, first: 0 });
  state.players[0].scene = [
    entry(w(9)),
    entry(w(4)),
    entry(p("bamboozle")),
    entry(w(6)),
  ];
  state.players[1].scene = [entry(w(8)), entry(w(3)), entry(w(5)), entry(w(7))];
  state.draw = [w(10), p("pigeon"), w(2), p("kingpin"), mb(), w(4)];
  state.play = [];
  state.log = [];
  state.round = 1;
  state.phase = "draw";
  state.turn = 0;
  state.drawn = null;
  state.openingLeft = 2;
  state.openingLeftBy = [2, 2];
  return state;
}

function memoryStore() {
  var data = new Map();
  return {
    data: data,
    async get(key) {
      return data.has(key) ? data.get(key) : null;
    },
    async set(key, value) {
      data.set(key, value);
      return "OK";
    },
    async del(key) {
      return data.delete(key) ? 1 : 0;
    },
    async setNX(key, value) {
      if (data.has(key)) return false;
      data.set(key, value);
      return true;
    },
  };
}

function harness(newGame) {
  var clock = 1000000;
  var tokens = 0;
  var store = memoryStore();
  var service = room.createService(store, {
    now: function () {
      return clock;
    },
    newGame: newGame || riggedGame,
    newToken: function () {
      tokens += 1;
      return "token-" + tokens;
    },
    random: function () {
      return 0.9;
    },
  });
  return {
    service: service,
    store: store,
    advance: function (ms) {
      clock += ms;
    },
    clock: function () {
      return clock;
    },
  };
}

async function openTable(h) {
  var created = await h.service.handle({ op: "create" });
  assert.equal(created.status, 200);
  assert.match(created.body.code, /^[0-9]{4}$/);
  var joined = await h.service.handle({
    op: "join",
    code: created.body.code,
  });
  assert.equal(joined.status, 200);
  return {
    code: created.body.code,
    host: created.body.token,
    guest: joined.body.token,
    hostView: joined.body.view,
  };
}

async function opening(h, table) {
  for (var i = 0; i < 2; i++) {
    var hostPeek = await h.service.handle({
      op: "action",
      code: table.code,
      token: table.host,
      action: { type: "openingPeek", index: i },
    });
    assert.equal(hostPeek.status, 200);
    var guestPeek = await h.service.handle({
      op: "action",
      code: table.code,
      token: table.guest,
      action: { type: "openingPeek", index: i },
    });
    assert.equal(guestPeek.status, 200);
  }
  return h.service.handle({ op: "state", code: table.code, token: table.host });
}

test("rooms use four-digit codes and only two seats", async function () {
  var h = harness();
  var created = await h.service.handle({ op: "create" });
  assert.match(created.body.code, /^[0-9]{4}$/);
  assert.equal(created.body.seat, 0);
  assert.equal(created.body.status, "waiting");

  var joined = await h.service.handle({ op: "join", code: created.body.code });
  assert.equal(joined.status, 200);
  assert.equal(joined.body.seat, 1);
  assert.equal(joined.body.status, "playing");

  var third = await h.service.handle({ op: "join", code: created.body.code });
  assert.equal(third.status, 409);
  assert.equal(third.body.error, "full");

  var missing = await h.service.handle({ op: "join", code: "0000" });
  assert.equal(missing.status, 404);
});

test("views hide the opponent's cards, the draw pile and private peeks", async function () {
  var h = harness();
  var table = await openTable(h);

  var host = await h.service.handle({ op: "state", code: table.code, token: table.host });
  assert.equal(host.body.view.players[1].scene[0].card.hidden, true);
  assert.equal(host.body.view.draw.length, 6);
  assert.ok(host.body.view.draw.every(function (card) { return card.hidden; }));

  // the host peeks at one of its own cards: only the host view learns it
  var peek = await h.service.handle({
    op: "action",
    code: table.code,
    token: table.host,
    action: { type: "openingPeek", index: 1 },
  });
  assert.equal(peek.status, 200);
  assert.equal(peek.body.view.players[0].scene[1].card.hidden, undefined);
  assert.equal(peek.body.view.players[0].scene[1].known[0], true);

  var guest = await h.service.handle({ op: "state", code: table.code, token: table.guest });
  assert.equal(guest.body.view.players[1].scene[1].card.hidden, true);
  assert.equal(guest.body.view.players[1].scene[1].known[0], false);

  // no hidden card value ever appears in a serialized view
  var serialized = JSON.stringify(guest.body.view);
  assert.equal(serialized.indexOf("Bamboozle"), -1);
});

test("moves are gated until both seats spend their two opening looks", async function () {
  var h = harness();
  var table = await openTable(h);

  var early = await h.service.handle({
    op: "action",
    code: table.code,
    token: table.host,
    action: { type: "draw" },
  });
  assert.equal(early.status, 409);
  assert.equal(early.body.error, "opening");

  var state = await opening(h, table);
  assert.equal(state.body.view.openingLeft, 0);
  assert.equal(state.body.view.openingOpponentLeft, 0);
  assert.equal(state.body.view.phase, "draw");
});

test("kingpin elimination removes the chosen card without a replacement", async function () {
  function kingpinGame() {
    var state = riggedGame();
    state.draw = [w(10), p("pigeon"), w(2), mb(), p("kingpin")];
    return state;
  }
  var h = harness(kingpinGame);
  var table = await openTable(h);
  await opening(h, table);

  var draw = await h.service.handle({
    op: "action",
    code: table.code,
    token: table.host,
    action: { type: "draw", from: "draw" },
  });
  assert.equal(draw.body.view.drawn.kind, "kingpin");

  var use = await h.service.handle({
    op: "action",
    code: table.code,
    token: table.host,
    action: { type: "discard" },
  });
  assert.equal(use.body.view.phase, "effect");
  assert.equal(use.body.view.effect.kind, "kingpin");
  assert.equal(use.body.view.players[0].scene.length, 4);

  // the host eliminates the witness 9 it saw in the opening looks
  var elim = await h.service.handle({
    op: "action",
    code: table.code,
    token: table.host,
    action: { type: "eliminate", index: 0 },
  });
  assert.equal(elim.status, 200);
  assert.equal(elim.body.meta.action, "eliminate");
  assert.equal(elim.body.meta.card.wv, 9);
  assert.equal(elim.body.view.players[0].scene.length, 3);
  assert.equal(elim.body.view.players[0].scene[0].card.wv, 4); // the old slot 2 shifted down
  assert.equal(elim.body.view.players[0].scene[0].known[0], true);
  assert.equal(elim.body.view.players[0].scene[1].card.hidden, true);
  assert.equal(elim.body.view.draw.length, 4); // nothing drawn in as a replacement
  assert.equal(elim.body.view.turn, 1);
  assert.equal(elim.body.view.phase, "draw");
});

test("a drawn witness opens a race; slapping across the table asks for a card", async function () {
  var h = harness();
  var table = await openTable(h);
  await opening(h, table);

  var draw = await h.service.handle({
    op: "action",
    code: table.code,
    token: table.host,
    action: { type: "draw", from: "draw" },
  });
  assert.equal(draw.status, 200);
  assert.equal(draw.body.meta.card.wv, 4);
  assert.equal(draw.body.view.drawn.wv, 4);

  var swap = await h.service.handle({
    op: "action",
    code: table.code,
    token: table.host,
    action: { type: "swap", index: 1 },
  });
  assert.equal(swap.status, 200);
  assert.equal(swap.body.meta.event, "race");
  assert.equal(swap.body.view.phase, "race");
  assert.equal(swap.body.view.players[0].scene[1].card.hidden, undefined);
  assert.ok(swap.body.view.race.startedAt > 0);

  var guest = await h.service.handle({ op: "state", code: table.code, token: table.guest });
  assert.equal(guest.body.view.phase, "race");
  assert.equal(guest.body.view.players[1].scene[1].card.hidden, true);

  // the guest slaps the witness in the host's scene
  var slam = await h.service.handle({
    op: "action",
    code: table.code,
    token: table.guest,
    action: { type: "slam", owner: 1, index: 1 },
  });
  assert.equal(slam.status, 200);
  assert.equal(slam.body.meta.event, "give");
  assert.equal(slam.body.view.phase, "give");
  assert.equal(slam.body.view.givePending.from, 0);

  var give = await h.service.handle({
    op: "action",
    code: table.code,
    token: table.guest,
    action: { type: "give", index: 0 },
  });
  assert.equal(give.status, 200);
  assert.equal(give.body.view.phase, "draw");
  assert.equal(give.body.view.turn, 0);
  assert.equal(give.body.view.players[1].scene.length, 4);
});

test("an expired race advances the turn on the next read", async function () {
  var h = harness();
  var table = await openTable(h);
  await opening(h, table);
  await h.service.handle({
    op: "action",
    code: table.code,
    token: table.host,
    action: { type: "draw", from: "draw" },
  });
  await h.service.handle({
    op: "action",
    code: table.code,
    token: table.host,
    action: { type: "swap", index: 1 },
  });

  h.advance(E.RACE_MS + 50);
  var state = await h.service.handle({ op: "state", code: table.code, token: table.host });
  assert.equal(state.body.view.phase, "draw");
  assert.equal(state.body.view.turn, 1);
  assert.ok(
    state.body.view.log.some(function (row) {
      return /Nobody slapped it/.test(row.text);
    })
  );
});

test("a wrong slap gives the slapper a penalty card", async function () {
  var h = harness();
  var table = await openTable(h);
  await opening(h, table);
  await h.service.handle({
    op: "action",
    code: table.code,
    token: table.host,
    action: { type: "draw", from: "draw" },
  });
  await h.service.handle({
    op: "action",
    code: table.code,
    token: table.host,
    action: { type: "swap", index: 1 },
  });

  var slam = await h.service.handle({
    op: "action",
    code: table.code,
    token: table.guest,
    action: { type: "slam", owner: 0, index: 0 },
  });
  assert.equal(slam.status, 200);
  assert.equal(slam.body.meta.event, "wrong");
  assert.equal(slam.body.meta.penalty, true);
  assert.equal(slam.body.view.players[0].scene.length, 5);
  assert.equal(slam.body.view.phase, "draw");
});

test("both seats see their own cards at the bottom and a revealed table at the end", async function () {
  var h = harness();
  var table = await openTable(h);
  await opening(h, table);

  var guest = await h.service.handle({ op: "state", code: table.code, token: table.guest });
  assert.equal(guest.body.view.turn, 1);
  assert.equal(guest.body.view.players[0].scene[0].card.wv, 8);
  assert.equal(guest.body.view.players[1].scene[0].card.hidden, true);

  // host knocks, guest takes the last turn, then both scenes are public
  await h.service.handle({
    op: "action",
    code: table.code,
    token: table.host,
    action: { type: "knock" },
  });
  var finalTurn = await h.service.handle({ op: "state", code: table.code, token: table.guest });
  assert.equal(finalTurn.body.view.turn, 0);
  assert.equal(finalTurn.body.view.knockedBy, 1);

  await h.service.handle({
    op: "action",
    code: table.code,
    token: table.guest,
    action: { type: "draw", from: "draw" },
  });
  var race = await h.service.handle({
    op: "action",
    code: table.code,
    token: table.guest,
    action: { type: "discard" },
  });
  assert.equal(race.body.view.phase, "race");

  h.advance(E.RACE_MS + 10);
  var end = await h.service.handle({ op: "state", code: table.code, token: table.guest });
  assert.equal(end.body.view.phase, "over");
  assert.ok(end.body.view.result);
  assert.equal(
    end.body.view.players[0].scene.every(function (entry) {
      return entry.card.hidden === undefined;
    }),
    true
  );
  assert.equal(
    end.body.view.players[1].scene.every(function (entry) {
      return entry.card.hidden === undefined;
    }),
    true
  );
});

test("rematch deals a fresh hand with new opening looks", async function () {
  var h = harness();
  var table = await openTable(h);
  await opening(h, table);
  await h.service.handle({
    op: "action",
    code: table.code,
    token: table.host,
    action: { type: "knock" },
  });
  await h.service.handle({
    op: "action",
    code: table.code,
    token: table.guest,
    action: { type: "draw", from: "draw" },
  });
  var race = await h.service.handle({
    op: "action",
    code: table.code,
    token: table.guest,
    action: { type: "discard" },
  });
  // the ditched witness 4 finds its twin in the host's scene
  assert.equal(race.body.view.phase, "race");

  h.advance(E.RACE_MS + 10);
  var end = await h.service.handle({ op: "state", code: table.code, token: table.host });
  assert.equal(end.body.view.phase, "over");

  var early = await h.service.handle({
    op: "action",
    code: table.code,
    token: table.host,
    action: { type: "rematch" },
  });
  assert.equal(early.status, 200);
  assert.equal(early.body.view.phase, "draw");
  assert.equal(early.body.view.openingLeft, 2);
  assert.equal(early.body.view.openingOpponentLeft, 2);
  assert.equal(early.body.view.round, 1);
});

test("closing a waiting room frees the code", async function () {
  var h = harness();
  var created = await h.service.handle({ op: "create" });
  var left = await h.service.handle({
    op: "leave",
    code: created.body.code,
    token: created.body.token,
  });
  assert.equal(left.status, 200);

  var joined = await h.service.handle({ op: "join", code: created.body.code });
  assert.equal(joined.status, 404);
  assert.equal(joined.body.error, "not-found");
});

test("online state long-polls until the room version moves", async function () {
  var h = harness();
  var created = await h.service.handle({ op: "create" });
  var code = created.body.code;
  var host = created.body.token;
  assert.equal(created.body.version, 1);

  // the host parks a long-poll on version 1; a join 120ms later wakes it
  var started = Date.now();
  var waiting = h.service.handle({
    op: "state",
    code: code,
    token: host,
    since: 1,
    wait: 4000,
  });
  await new Promise(function (resolve) {
    setTimeout(resolve, 140);
  });
  var joined = await h.service.handle({ op: "join", code: code });
  var woke = await waiting;
  assert.equal(woke.status, 200);
  assert.equal(woke.body.status, "playing");
  assert.equal(woke.body.version, 2);
  assert.ok(woke.body.view, "the joiner's arrival delivered the first view");
  assert.ok(Date.now() - started < 2500, "long-poll woke promptly instead of timing out");

  // with no change, the same call returns the unchanged version when its budget ends
  var t0 = Date.now();
  var idle = await h.service.handle({
    op: "state",
    code: code,
    token: joined.body.token,
    since: 2,
    wait: 260,
  });
  assert.equal(idle.status, 200);
  assert.equal(idle.body.version, 2);
  assert.ok(Date.now() - t0 >= 200, "unchanged state waits out the budget");
});

test("trying to swap out the Rat online is rejected, marks it known and changes nothing else", async function () {
  function ratGame() {
    var state = riggedGame();
    state.players[0].scene[0] = entry({ joker: 2, r: 15, s: "j", kind: "rat", pts: null });
    state.draw = [w(10), w(2)]; // top card is the witness 2
    return state;
  }
  var h = harness(ratGame);
  var table = await openTable(h);

  // host looks at slots 1 and 3, leaving the Rat in slot 0 unknown to it
  for (var i = 0; i < 2; i++) {
    await h.service.handle({
      op: "action",
      code: table.code,
      token: table.host,
      action: { type: "openingPeek", index: [1, 3][i] },
    });
    await h.service.handle({
      op: "action",
      code: table.code,
      token: table.guest,
      action: { type: "openingPeek", index: i },
    });
  }

  var draw = await h.service.handle({
    op: "action",
    code: table.code,
    token: table.host,
    action: { type: "draw", from: "draw" },
  });
  assert.equal(draw.body.view.drawn.wv, 2);
  assert.equal(draw.body.view.players[0].scene[0].card.hidden, true);
  var versionBefore = draw.body.version;

  var refused = await h.service.handle({
    op: "action",
    code: table.code,
    token: table.host,
    action: { type: "swap", index: 0 },
  });
  assert.equal(refused.status, 409);
  assert.equal(refused.body.error, "rat-locked");

  // the rejection still saved the memorised Rat and the log line
  var host = await h.service.handle({ op: "state", code: table.code, token: table.host });
  assert.equal(host.body.version, versionBefore + 1);
  assert.equal(host.body.view.phase, "swap"); // drawn card still in hand, no penalty
  assert.equal(host.body.view.drawn.wv, 2);
  assert.equal(host.body.view.players[0].scene.length, 4);
  assert.equal(host.body.view.players[0].scene[0].card.kind, "rat");
  assert.equal(host.body.view.players[0].scene[0].known[0], true);
  var lastLog = host.body.view.log[host.body.view.log.length - 1];
  assert.equal(lastLog.who, 0);
  assert.match(lastLog.text, /Rat/);

  // the opponent only learns the position and the log, never the Rat's face
  var guest = await h.service.handle({ op: "state", code: table.code, token: table.guest });
  assert.equal(guest.body.view.players[1].scene[0].card.hidden, true);
  assert.equal(guest.body.view.players[1].scene[0].known[0], false);
  var guestLog = guest.body.view.log[guest.body.view.log.length - 1];
  assert.equal(guestLog.who, 1);
  assert.equal(/"rat"|"joker"/.test(JSON.stringify(guestLog)), false);

  // another slot is still legal on the very next action
  var ok = await h.service.handle({
    op: "action",
    code: table.code,
    token: table.host,
    action: { type: "swap", index: 1 },
  });
  assert.equal(ok.status, 200);
  assert.equal(ok.body.view.players[0].scene[0].card.kind, "rat");
  assert.equal(ok.body.view.phase, "draw");
  assert.equal(ok.body.view.turn, 1);
});

test("emptying a scene online ends the hand at once and lets the table rematch", async function () {
  var h = harness();
  var table = await openTable(h);
  await opening(h, table);

  // rig the saved game into a one-card scene for the host, mid-turn
  var key = "pigeon:room:" + table.code;
  var roomDoc = JSON.parse(h.store.data.get(key));
  roomDoc.game.players[0].scene = [entry(w(4))];
  roomDoc.game.players[1].scene = [entry(w(4)), entry(w(8))];
  roomDoc.game.draw = [w(2), w(4)];
  roomDoc.game.play = [];
  roomDoc.game.turn = 0;
  roomDoc.game.phase = "draw";
  roomDoc.game.round = 3;
  h.store.data.set(key, JSON.stringify(roomDoc));

  await h.service.handle({
    op: "action",
    code: table.code,
    token: table.host,
    action: { type: "draw", from: "draw" },
  });
  var swap = await h.service.handle({
    op: "action",
    code: table.code,
    token: table.host,
    action: { type: "swap", index: 0 },
  });
  assert.equal(swap.body.view.phase, "race");
  assert.equal(swap.body.view.race.wv, 4);

  var slam = await h.service.handle({
    op: "action",
    code: table.code,
    token: table.host,
    action: { type: "slam", owner: 0, index: 0 },
  });
  assert.equal(slam.status, 200);
  assert.equal(slam.body.view.phase, "over");
  assert.equal(slam.body.view.players[0].scene.length, 0);
  assert.equal(slam.body.view.result.winner, 0);
  assert.equal(slam.body.view.result.reason, "empty");
  assert.equal(slam.body.view.result.scores[0], 0);

  var guest = await h.service.handle({ op: "state", code: table.code, token: table.guest });
  assert.equal(guest.body.view.phase, "over");
  assert.equal(guest.body.view.result.winner, 1);

  var rematch = await h.service.handle({
    op: "action",
    code: table.code,
    token: table.guest,
    action: { type: "rematch" },
  });
  assert.equal(rematch.status, 200);
  assert.equal(rematch.body.view.phase, "draw");
});

test("leaving mid-game closes the room instead of stranding the other seat", async function () {
  var h = harness();
  var table = await openTable(h);
  await opening(h, table);

  var left = await h.service.handle({
    op: "leave",
    code: table.code,
    token: table.host,
  });
  assert.equal(left.status, 200);

  var guest = await h.service.handle({ op: "state", code: table.code, token: table.guest });
  assert.equal(guest.status, 404);
  assert.equal(guest.body.error, "not-found");
});