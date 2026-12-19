"use strict";

/*
 * Online rooms for Stool Pigeon.
 *
 * One room is one JSON document in a shared store, keyed by a four-digit code.
 * Every mutation happens under a short Redis lock, then the server hands each
 * seat its own honest view of the table (engine.viewFor). No accounts, no
 * database schema: a room is enough.
 */

var crypto = require("crypto");
var E = require("../assets/js/pigeon/engine.js");

var ROOM_PREFIX = "pigeon:room:";
var LOCK_PREFIX = "pigeon:lock:";
var ROOM_TTL_SECONDS = 60 * 60 * 6;
var LOCK_MS = 4000;
var LOCK_TRIES = 25;
var CODE_RE = /^[0-9]{4}$/;

function sleep(ms) {
  return new Promise(function (resolve) {
    setTimeout(resolve, ms);
  });
}

function fail(status, code, message) {
  return { status: status, body: { error: code, message: message } };
}

function meta(data) {
  return { ok: true, meta: data };
}

function boom(code, message, mutated) {
  return { ok: false, error: code, message: message, mutated: !!mutated };
}

function isIndex(value) {
  return typeof value === "number" && isFinite(value) && Math.floor(value) === value && value >= 0;
}

function codeOf(value) {
  var code = value == null ? "" : String(value).replace(/[^0-9]/g, "");
  return CODE_RE.test(code) ? code : null;
}

function createService(store, options) {
  options = options || {};

  var now = options.now || Date.now;
  var random = options.random || Math.random;
  var newToken =
    options.newToken ||
    function () {
      return crypto.randomBytes(16).toString("hex");
    };
  var newGame =
    options.newGame ||
    function () {
      return E.create({ online: true, first: random() < 0.5 ? 0 : 1 });
    };

  function roomKey(code) {
    return ROOM_PREFIX + code;
  }

  function seatFor(room, token) {
    if (!room || !token) return -1;
    for (var i = 0; i < room.seats.length; i++) {
      if (room.seats[i] && room.seats[i].token === token) return i;
    }
    return -1;
  }

  async function loadRoom(code) {
    var raw = await store.get(roomKey(code));
    if (!raw) return null;
    try {
      var room = JSON.parse(raw);
      if (!room || room.code !== code || !Array.isArray(room.seats)) return null;
      return room;
    } catch (err) {
      return null;
    }
  }

  async function saveRoom(room) {
    room.updatedAt = now();
    await store.set(roomKey(room.code), JSON.stringify(room), ROOM_TTL_SECONDS);
  }

  async function withLock(code, fn) {
    var key = LOCK_PREFIX + code;
    var id = newToken();
    var locked = false;

    for (var i = 0; i < LOCK_TRIES; i++) {
      locked = await store.setNX(key, id, LOCK_MS);
      if (locked) break;
      await sleep(30 + Math.floor(random() * 40));
    }
    if (!locked) {
      var busy = new Error("busy");
      busy.busy = true;
      throw busy;
    }

    try {
      return await fn();
    } finally {
      try {
        await store.del(key);
      } catch (err) {
        /* the lock expires on its own */
      }
    }
  }

  function stateResponse(room, seat, extra) {
    var body = {
      code: room.code,
      seat: seat,
      version: room.version,
      status: room.status,
      view: room.game ? E.viewFor(room.game, seat) : null,
    };
    if (extra) body.meta = extra;
    return { status: 200, body: body };
  }

  function openingLeft(state) {
    if (state.openingLeftBy) return state.openingLeftBy;
    return [state.openingLeft || 0, 0];
  }

  function needsSettle(state, at) {
    if (!state) return false;
    if (state.phase === "end") return true;
    if (
      state.phase === "race" &&
      state.race &&
      state.race.startedAt != null &&
      at - state.race.startedAt >= E.RACE_MS
    ) {
      return true;
    }
    return false;
  }

  // Close expired races and run out any turn that has already ended.
  function settleGame(state, at) {
    var changed = false;
    for (var guard = 0; guard < 40; guard++) {
      if (!state || state.phase === "over") break;
      if (state.phase === "race") {
        if (!state.race) {
          state.phase = "end";
          changed = true;
          continue;
        }
        if (state.race.startedAt == null) {
          state.race.startedAt = at;
          changed = true;
        }
        if (at - state.race.startedAt >= E.RACE_MS) {
          E.raceExpire(state);
          changed = true;
          continue;
        }
        break;
      }
      if (state.phase === "end") {
        E.endTurn(state);
        changed = true;
        continue;
      }
      break;
    }
    return changed;
  }

  function translateOwner(owner, seat) {
    if (owner === 0) return seat;
    if (owner === 1) return 1 - seat;
    return -1;
  }

  function applyAction(state, seat, action, at) {
    var other = 1 - seat;

    switch (action.type) {
      case "openingPeek": {
        if (!isIndex(action.index)) return boom("bad-card", "Pick one of your cards.");
        var peek = E.openingPeekAs(state, seat, action.index);
        if (!peek.ok) {
          return boom(
            peek.reason,
            peek.reason === "already-known"
              ? "You've already seen that card."
              : peek.reason === "no-looks-left"
              ? "Both looks are spent."
              : "Pick one of your cards."
          );
        }
        return meta({ action: "openingPeek", left: peek.left, card: peek.card });
      }

      case "draw": {
        if (state.phase !== "draw") return boom("not-drawing", "You can't draw right now.");
        if (state.turn !== seat) return boom("not-your-turn", "It's the Pigeon's turn.");
        var from = action.from === "play" ? "play" : "draw";
        var drawn = E.draw(state, from);
        if (!drawn.ok) {
          return boom(
            drawn.reason,
            drawn.reason === "play-pile-blocked"
              ? "Only a witness or the Meatball can be taken from the pile."
              : "The draw pile is empty."
          );
        }
        return meta({
          action: "draw",
          from: from,
          card: drawn.card,
          refilled: !!drawn.refilled,
        });
      }

      case "discard": {
        if (state.phase !== "swap" || state.turn !== seat || !state.drawn) {
          return boom("nothing-drawn", "There's no drawn card to play.");
        }
        var played = E.discard(state);
        if (!played.ok) return boom(played.reason, "There's no drawn card to play.");
        return meta({ action: "discard", event: played.event, card: played.card || null });
      }

      case "swap": {
        if (state.phase !== "swap" || state.turn !== seat || !state.drawn) {
          return boom("nothing-drawn", "There's no drawn card to swap.");
        }
        if (!state.players[seat].scene[action.index]) {
          return boom("bad-card", "Pick one of your cards.");
        }
        var swapped = E.swap(state, action.index);
        if (!swapped.ok) {
          // Trying to swap out the Rat is refused, but the attempt itself is
          // remembered: the Rat is now known to that seat and the log notes
          // it, so this rejection does mutate the saved room.
          if (swapped.reason === "rat-locked") {
            return boom("rat-locked", "The Rat has to stay — pick another card.", true);
          }
          return boom(swapped.reason, "That swap isn't legal.");
        }
        return meta({ action: "swap", event: swapped.event, card: swapped.card || null });
      }

      case "slam": {
        if (state.phase !== "race" || !state.race) {
          return boom("race-over", "Too slow — the race is already over.");
        }
        if (action.owner !== 0 && action.owner !== 1) return boom("bad-card", "Pick a card.");
        if (!isIndex(action.index)) return boom("bad-card", "Pick a card.");
        var slammed = E.slam(state, seat, translateOwner(action.owner, seat), action.index);
        if (!slammed.ok) {
          return meta({ action: "slam", event: "wrong", penalty: !!slammed.penalty });
        }
        return meta({ action: "slam", event: slammed.give ? "give" : "match" });
      }

      case "give": {
        if (state.phase !== "give" || !state.givePending || state.givePending.from !== seat) {
          return boom("not-giving", "Nothing to hand over.");
        }
        if (!state.players[seat].scene[action.index]) {
          return boom("bad-card", "Pick one of your cards.");
        }
        var gave = E.give(state, seat, action.index);
        if (!gave.ok) return boom(gave.reason, "Pick one of your cards.");
        return meta({ action: "give" });
      }

      case "peek": {
        var eff = state.effect;
        if (state.phase !== "effect" || state.turn !== seat || !eff) {
          return boom("no-effect", "There's no peek to use.");
        }
        if (!(eff.kind === "peek" || (eff.kind === "vendetta" && eff.step === "peek"))) {
          return boom("no-effect", "There's no peek to use.");
        }
        var owner = translateOwner(action.owner, seat);
        if (owner < 0 || !isIndex(action.index)) return boom("bad-card", "Pick a card.");
        var peeked = E.peek(state, seat, owner, action.index);
        if (!peeked.ok) return boom(peeked.reason, "Pick a face-down card.");
        return meta({
          action: "peek",
          card: peeked.card,
          owner: action.owner,
          index: action.index,
          effect: eff.kind,
        });
      }

      case "effectPeekDone": {
        var doneEff = state.effect;
        if (
          state.phase !== "effect" ||
          state.turn !== seat ||
          !doneEff ||
          !(doneEff.kind === "peek" || (doneEff.kind === "vendetta" && doneEff.step === "peek"))
        ) {
          return boom("no-effect", "There's no peek to finish.");
        }
        E.effectPeekDone(state);
        return meta({ action: "effectPeekDone" });
      }

      case "effectSwap": {
        var swapEff = state.effect;
        if (
          state.phase !== "effect" ||
          state.turn !== seat ||
          !swapEff ||
          !(swapEff.kind === "swap" || (swapEff.kind === "vendetta" && swapEff.step === "swapA"))
        ) {
          return boom("no-effect", "There's no swap to make.");
        }
        if (!action.a || !action.b) return boom("bad-swap", "Pick two cards.");
        var pair = [
          {
            owner: translateOwner(action.a.owner, seat),
            index: action.a.index,
          },
          {
            owner: translateOwner(action.b.owner, seat),
            index: action.b.index,
          },
        ];
        if (pair[0].owner < 0 || pair[1].owner < 0) return boom("bad-card", "Pick two cards.");
        var swappedPair = E.effectSwap(state, pair[0], pair[1]);
        if (!swappedPair.ok) return boom("bad-swap", "Pick two different cards.");
        E.effectEnd(state);
        return meta({ action: "effectSwap" });
      }

      case "effectEnd": {
        if (state.phase !== "effect" || state.turn !== seat || !state.effect) {
          return boom("no-effect", "There's no effect to skip.");
        }
        E.effectEnd(state);
        return meta({ action: "effectEnd" });
      }

      case "eliminate": {
        if (state.phase !== "effect" || state.turn !== seat || !state.effect) {
          return boom("no-effect", "There's no Kingpin to use.");
        }
        if (state.effect.kind !== "kingpin") return boom("no-effect", "That isn't the Kingpin.");
        if (!state.players[seat].scene[action.index]) {
          return boom("bad-card", "Pick one of your cards.");
        }
        var gone = E.eliminate(state, seat, seat, action.index);
        E.effectEnd(state);
        return meta({ action: "eliminate", card: gone.card });
      }

      case "plant": {
        if (state.phase !== "effect" || state.turn !== seat || !state.effect) {
          return boom("no-effect", "There's no Kingpin to use.");
        }
        if (state.effect.kind !== "kingpin") return boom("no-effect", "That isn't the Kingpin.");
        var planted = E.kingpinDrop(state, other);
        if (!planted.ok) return boom("empty-draw", "The draw pile is empty.");
        E.effectEnd(state);
        return meta({ action: "plant" });
      }

      case "knock": {
        if (state.phase !== "draw" || state.turn !== seat) {
          return boom("not-your-turn", "You can only knock on your turn.");
        }
        E.knock(state);
        return meta({ action: "knock" });
      }

      default:
        return boom("bad-action", "That move doesn't exist.");
    }
  }

  async function createRoom() {
    for (var attempt = 0; attempt < 20; attempt++) {
      var code = String(crypto.randomInt(1000, 10000));
      try {
        var created = await withLock(code, async function () {
          var existing = await store.get(roomKey(code));
          if (existing) return null;
          var room = {
            v: 1,
            code: code,
            createdAt: now(),
            updatedAt: now(),
            version: 1,
            status: "waiting",
            seats: [{ token: newToken(), joinedAt: now() }, null],
            game: null,
          };
          await saveRoom(room);
          return {
            status: 200,
            body: {
              code: code,
              seat: 0,
              token: room.seats[0].token,
              version: room.version,
              status: room.status,
              view: null,
            },
          };
        });
        if (created) return created;
      } catch (err) {
        if (!err.busy) throw err;
      }
    }
    return fail(503, "busy", "Couldn't find a free table. Try again.");
  }

  async function joinRoom(request) {
    var code = codeOf(request.code);
    if (!code) return fail(400, "bad-code", "Enter a four-digit room code.");

    try {
      return await withLock(code, async function () {
        var room = await loadRoom(code);
        if (!room) {
          return fail(404, "not-found", "No table with that code. Check the four digits.");
        }
        if (room.seats[1]) {
          if (request.token && room.seats[1].token === request.token) {
            return stateResponse(room, 1);
          }
          return fail(409, "full", "That table already has two players.");
        }
        room.seats[1] = { token: newToken(), joinedAt: now() };
        room.status = "playing";
        room.game = newGame();
        room.version += 1;
        await saveRoom(room);
        var body = stateResponse(room, 1).body;
        body.token = room.seats[1].token;
        return { status: 200, body: body };
      });
    } catch (err) {
      if (err.busy) return fail(503, "busy", "The table is busy. Try again.");
      throw err;
    }
  }

  async function readOnce(request) {
    var code = codeOf(request.code);
    if (!code) return fail(400, "bad-code", "Enter a four-digit room code.");

    try {
      var room = await loadRoom(code);
      if (!room) return fail(404, "not-found", "That room has closed.");
      var seat = seatFor(room, request.token);
      if (seat < 0) return fail(403, "bad-token", "That seat isn't yours.");

      if (!room.game || !needsSettle(room.game, now())) {
        return stateResponse(room, seat);
      }

      return await withLock(code, async function () {
        var fresh = await loadRoom(code);
        if (!fresh) return fail(404, "not-found", "That room has closed.");
        var freshSeat = seatFor(fresh, request.token);
        if (freshSeat < 0) return fail(403, "bad-token", "That seat isn't yours.");
        if (fresh.game && settleGame(fresh.game, now())) {
          fresh.version += 1;
          await saveRoom(fresh);
        }
        return stateResponse(fresh, freshSeat);
      });
    } catch (err) {
      if (err.busy) return fail(503, "busy", "The table is busy. Try again.");
      throw err;
    }
  }

  // A bounded long-poll: when the caller sends the version it already has
  // (`since`) plus a `wait` budget, hold the request open until the room's
  // version moves (a move, a join, a settled race) or the budget runs out.
  // Each check is a single small read; the lock is only taken when a race or
  // turn actually needs settling.
  var WAIT_MAX_MS = 8000;
  var WAIT_STEP_MS = 150;

  function waitBudget(value) {
    var n = Number(value);
    if (!isFinite(n) || n <= 0) return 0;
    return Math.min(WAIT_MAX_MS, Math.floor(n));
  }

  function sinceVersion(value) {
    if (value == null || value === "") return null;
    var n = Number(value);
    if (!isFinite(n) || n < 0) return null;
    return Math.floor(n);
  }

  async function readState(request) {
    var code = codeOf(request.code);
    if (!code) return fail(400, "bad-code", "Enter a four-digit room code.");
    var wait = waitBudget(request.wait);
    var since = sinceVersion(request.since);
    var started = Date.now();
    var out = await readOnce(request);
    if (wait <= 0 || since == null) return out;
    while (
      out.status === 200 &&
      out.body &&
      typeof out.body.version === "number" &&
      out.body.version === since
    ) {
      if (Date.now() - started >= wait) break;
      await sleep(WAIT_STEP_MS);
      out = await readOnce(request);
    }
    return out;
  }

  async function doAction(request) {
    var code = codeOf(request.code);
    if (!code) return fail(400, "bad-code", "Enter a four-digit room code.");
    var action = request.action;
    if (!action || typeof action !== "object" || typeof action.type !== "string") {
      return fail(400, "bad-action", "That move doesn't exist.");
    }

    try {
      return await withLock(code, async function () {
        var room = await loadRoom(code);
        if (!room) return fail(404, "not-found", "That room has closed.");
        var seat = seatFor(room, request.token);
        if (seat < 0) return fail(403, "bad-token", "That seat isn't yours.");
        if (room.status !== "playing" || !room.game) {
          return fail(409, "not-ready", "The table hasn't dealt yet.");
        }

        var game = room.game;
        var changed = settleGame(game, now());
        var extra = null;

        if (action.type === "rematch") {
          if (game.phase !== "over") return fail(409, "not-over", "The hand isn't over yet.");
          room.game = newGame();
          room.version += 1;
          await saveRoom(room);
          return stateResponse(room, seat, { action: "rematch" });
        }

        if (action.type !== "openingPeek") {
          var left = openingLeft(game);
          if (left[0] > 0 || left[1] > 0) {
            return fail(409, "opening", "Finish your two looks first.");
          }
        }

        var result = applyAction(game, seat, action, now());
        if (!result.ok) {
          if (changed || result.mutated) {
            room.version += 1;
            await saveRoom(room);
          }
          return fail(409, result.error, result.message);
        }
        extra = result.meta;

        settleGame(game, now());
        if (game.phase === "race" && game.race && game.race.startedAt == null) {
          game.race.startedAt = now();
        }

        room.version += 1;
        await saveRoom(room);
        return stateResponse(room, seat, extra);
      });
    } catch (err) {
      if (err.busy) return fail(503, "busy", "The table is busy. Try again.");
      throw err;
    }
  }

  async function leaveRoom(request) {
    var code = codeOf(request.code);
    if (!code) return fail(400, "bad-code", "Enter a four-digit room code.");

    try {
      return await withLock(code, async function () {
        var room = await loadRoom(code);
        if (!room) return { status: 200, body: { left: true } };
        var seat = seatFor(room, request.token);
        if (seat < 0) return fail(403, "bad-token", "That seat isn't yours.");
        // leaving closes the table: whoever remains is told the room is gone
        // instead of facing an opponent that will never move again
        await store.del(roomKey(code));
        return { status: 200, body: { left: true } };
      });
    } catch (err) {
      if (err.busy) return fail(503, "busy", "The table is busy. Try again.");
      throw err;
    }
  }

  async function handle(request) {
    request = request || {};
    switch (request.op) {
      case "create":
        return createRoom();
      case "join":
        return joinRoom(request);
      case "state":
        return readState(request);
      case "action":
        return doAction(request);
      case "leave":
        return leaveRoom(request);
      default:
        return fail(400, "bad-request", "Unknown request.");
    }
  }

  return {
    handle: handle,
    create: createRoom,
    join: joinRoom,
    state: readState,
    action: doAction,
    leave: leaveRoom,
  };
}

module.exports = {
  createService: createService,
  RACE_MS: E.RACE_MS,
  ROOM_TTL_SECONDS: ROOM_TTL_SECONDS,
};