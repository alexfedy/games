(function (root, factory) {
  if (typeof module === "object" && module.exports) module.exports = factory();
  else {
    root.Games = root.Games || {};
    root.Games.Pigeon = root.Games.Pigeon || {};
    root.Games.Pigeon.Engine = factory();
  }
})(typeof self !== "undefined" ? self : this, function () {
  "use strict";

  /* ------------------------------------------------------------------ *
   * Stool Pigeon — the Pigeon Mafia card game, recreated for the table.
   *
   *   Witness 2-10    -> 4 copies of each number (36)
   *   Kingpin    (1)  -> 4 copies
   *   Stool Pig. (7)  -> 4 copies
   *   Vendetta   (4)  -> 4 copies
   *   Bamboozle  (5)  -> 4 copies
   *   Meatball   (0)  -> joker #1
   *   Rat        (?)  -> joker #2   (worth the top of the draw pile)
   *
   * 36 + 16 + 2 = 54 cards. The cards carry no suits; the engine keeps
   * a suit/rank pair only as an internal unique id.
   * ------------------------------------------------------------------ */

  var KINDS = {
    witness: { label: "Witness", points: null },
    kingpin: { label: "Kingpin", points: 1 },
    pigeon: { label: "Stool Pigeon", points: 7 },
    vendetta: { label: "Vendetta", points: 4 },
    bamboozle: { label: "Bamboozle", points: 5 },
    meatball: { label: "Meatball", points: 0 },
    rat: { label: "Rat", points: null },
  };

  var SUITS = ["c", "d", "h", "s"];

  // How long the race stays open after a witness hits the pile.
  var RACE_MS = 3200;

  var SPECIALS = [
    { kind: "kingpin", r: 11, pts: 1 },
    { kind: "pigeon", r: 12, pts: 7 },
    { kind: "vendetta", r: 13, pts: 4 },
    { kind: "bamboozle", r: 14, pts: 5 },
  ];

  function cid(card) {
    if (!card) return "";
    if (card.joker) return "joker" + card.joker;
    return card.r + card.s;
  }

  function witnessValue(rank) {
    return rank === 14 ? 1 : rank;
  }

  function buildDeck() {
    var deck = [];
    var witnessRanks = [2, 3, 4, 5, 6, 7, 8, 9, 10];
    for (var s = 0; s < SUITS.length; s++) {
      var suit = SUITS[s];
      for (var i = 0; i < witnessRanks.length; i++) {
        var r = witnessRanks[i];
        deck.push({
          r: r,
          s: suit,
          kind: "witness",
          wv: witnessValue(r),
          pts: witnessValue(r),
        });
      }
      for (var k = 0; k < SPECIALS.length; k++) {
        var sp = SPECIALS[k];
        deck.push({ r: sp.r, s: suit, kind: sp.kind, pts: sp.pts });
      }
    }
    deck.push({ joker: 1, r: 15, s: "j", kind: "meatball", pts: 0 });
    deck.push({ joker: 2, r: 15, s: "j", kind: "rat", pts: null });
    return deck;
  }

  function shuffle(list, rng) {
    for (var i = list.length - 1; i > 0; i--) {
      var j = rng.int(i + 1);
      var t = list[i];
      list[i] = list[j];
      list[j] = t;
    }
    return list;
  }

  function entry(card, count) {
    var known = [];
    var n = count || 2;
    for (var i = 0; i < n; i++) known.push(false);
    return { card: card, known: known };
  }

  function clone(state) {
    return JSON.parse(JSON.stringify(state));
  }

  function log(state, who, text, extra) {
    var row = { who: who, text: text, turn: state.round };
    if (extra) {
      for (var k in extra) row[k] = extra[k];
    }
    state.log.push(row);
    if (state.log.length > 60) state.log.shift();
  }

  function hasUnknown(state, who) {
    var scene = state.players[who].scene;
    for (var i = 0; i < scene.length; i++) {
      if (!scene[i].known[who]) return true;
    }
    return false;
  }

  function publicName(card) {
    if (!card) return "card";
    if (card.kind === "witness") return "Witness " + card.wv;
    if (card.kind === "meatball") return "Meatball";
    if (card.kind === "rat") return "Rat";
    return KINDS[card.kind].label;
  }

  function playerCount(value) {
    var n = Number(value);
    if (!isFinite(n) || n < 2) return 2;
    return Math.min(6, Math.floor(n));
  }

  /* ---------------------------- setup ---------------------------- */

  function create(opts) {
    opts = opts || {};
    var rng = opts.rng;
    var deck = opts.deck ? opts.deck.slice() : buildDeck();
    if (rng && !opts.deck) shuffle(deck, rng);
    if (!rng && !opts.deck) {
      for (var i = deck.length - 1; i > 0; i--) {
        var j = (Math.random() * (i + 1)) | 0;
        var t = deck[i];
        deck[i] = deck[j];
        deck[j] = t;
      }
    }

    // Online tables can seat 2-6 people; the solo bot is always heads-up.
    var count = opts.online ? playerCount(opts.playerCount) : 2;
    var players = [];
    for (var p = 0; p < count; p++) {
      var defaultName = p === 0 ? (opts.online ? "Player 1" : "You") : opts.online ? "Player " + (p + 1) : "Pigeon";
      players.push({
        name:
          opts.names && typeof opts.names[p] === "string" && opts.names[p]
            ? opts.names[p]
            : defaultName,
        isBot: !opts.online && p === 1,
        scene: [],
      });
    }

    for (var q = 0; q < players.length; q++) {
      for (var c = 0; c < 4; c++) players[q].scene.push(entry(deck.pop(), count));
    }

    // The bot remembers its bottom two. You choose any two in the opening peek.
    // Online all seats are people, so nobody gets a free look.
    if (!opts.online) {
      players[1].scene[2].known[1] = true;
      players[1].scene[3].known[1] = true;
    }

    var openingBy = [];
    for (var o = 0; o < count; o++) openingBy.push(opts.online ? 2 : o === 0 ? 2 : 0);

    var state = {
      v: 1,
      draw: deck,
      play: [],
      players: players,
      turn: opts.first || 0,
      round: 0,
      phase: "draw",
      drawn: null,
      swapped: null,
      race: null,
      effect: null,
      knockedBy: null,
      turnsLeft: 0,
      log: [],
      result: null,
      peeked: null,
      penaltyFlash: null,
      givePending: null,
      openingLeft: 2,
      openingLeftBy: openingBy,
      activity: null,
      activitySeq: 0,
      online: !!opts.online,
    };

    log(state, -1, "Four cards each, face down. Look at any two of yours.");
    beginTurn(state);
    return state;
  }

  // the opening looks; each seat picks any two cards in its own scene
  function openingPeekAs(state, seat, index) {
    var bySeat = state.openingLeftBy;
    var left = bySeat ? bySeat[seat] : seat === 0 ? state.openingLeft : 0;
    if (!left) return { ok: false, reason: "no-looks-left" };
    var scene = state.players[seat].scene;
    if (!scene[index]) return { ok: false, reason: "no-card" };
    if (scene[index].known[seat]) return { ok: false, reason: "already-known" };
    scene[index].known[seat] = true;
    if (bySeat) bySeat[seat] = left - 1;
    if (seat === 0) state.openingLeft = Math.max(0, state.openingLeft - 1);
    return {
      ok: true,
      card: scene[index].card,
      left: bySeat ? bySeat[seat] : state.openingLeft,
    };
  }

  // the human's two opening looks in a solo game
  function openingPeek(state, index) {
    return openingPeekAs(state, 0, index);
  }

  function beginTurn(state) {
    if (state.phase === "over") return state;
    state.drawn = null;
    state.swapped = null;
    state.race = null;
    state.effect = null;
    state.peeked = null;
    state.phase = "draw";
    state.round += 1;

    var player = state.players[state.turn];
    if (player.scene.length === 0) {
      // An empty scene is already a win, even if it somehow reaches a turn.
      emptyWin(state, state.turn);
      return state;
    }
    refillDraw(state);
    if (!state.draw.length && !state.play.length) {
      log(state, state.turn, "Both piles are dead — forced to knock.");
      knock(state);
    }
    return state;
  }

  /* ---------------------------- drawing ---------------------------- */

  function canTakeFromPlay(state) {
    var top = state.play[state.play.length - 1];
    if (!top) return false;
    // eliminated cards and face-up pigeon cards stay put
    return top.kind === "witness" || top.kind === "meatball";
  }

  function shuffleRandom(list) {
    for (var i = list.length - 1; i > 0; i--) {
      var j = Math.floor(Math.random() * (i + 1));
      var t = list[i];
      list[i] = list[j];
      list[j] = t;
    }
    return list;
  }

  // The draw pile ran dry: keep the top play-pile card where it is and shuffle
  // the rest back into the draw pile. If only one card is left there, shuffle
  // that too. Eliminated cards are already gone, and scenes are never touched.
  function refillDraw(state) {
    if (state.draw.length || !state.play.length) return false;
    var cards;
    if (state.play.length === 1) {
      cards = [state.play.pop()];
    } else {
      var top = state.play[state.play.length - 1];
      cards = state.play.slice(0, -1);
      state.play = [top];
    }
    shuffleRandom(cards);
    for (var i = 0; i < cards.length; i++) state.draw.push(cards[i]);
    log(state, -1, "The draw pile is empty \u2014 the play pile is shuffled back in.");
    return true;
  }

  // Take the next card the deck owes, refilling from the play pile when the
  // draw pile runs dry. Whatever comes out, refill straight away once the draw
  // pile empties again, so the pile never sits at zero while the play pile
  // still holds cards.
  function pullDraw(state) {
    if (!state.draw.length) refillDraw(state);
    if (!state.draw.length) return null;
    var card = state.draw.pop();
    if (!state.draw.length) refillDraw(state);
    return card;
  }

  function draw(state, from) {
    if (state.phase !== "draw") return { ok: false, reason: "not-your-turn-to-draw" };
    var card;
    var refilled = false;
    if (from === "play") {
      if (!canTakeFromPlay(state)) return { ok: false, reason: "play-pile-blocked" };
      card = state.play.pop();
    } else {
      if (!state.draw.length && state.play.length) refilled = refillDraw(state);
      if (!state.draw.length) return { ok: false, reason: "draw-pile-empty" };
      card = state.draw.pop();
      if (!state.draw.length && state.play.length) {
        refilled = refillDraw(state) || refilled;
      }
    }
    state.drawn = card;
    state.phase = "swap";
    log(
      state,
      state.turn,
      "Drew " + (from === "play" ? "from the play pile" : "from the draw pile") + "."
    );
    return { ok: true, card: card, refilled: refilled };
  }

  function swap(state, index) {
    if (state.phase !== "swap") return { ok: false, reason: "nothing-drawn" };
    var player = state.players[state.turn];
    if (index < 0 || index >= player.scene.length) return { ok: false, reason: "bad-slot" };

    var gone = player.scene[index];
    // The Rat stays put: a swap attempt is rejected with no board change, but
    // the player now knows that card for sure and may pick another slot.
    if (gone.card.kind === "rat") {
      gone.known[state.turn] = true;
      log(state, state.turn, "Tries to swap out the Rat \u2014 it has to stay.");
      return { ok: false, reason: "rat-locked", index: index };
    }

    var incoming = entry(state.drawn, state.players.length);
    incoming.known[state.turn] = true; // you know what you just placed
    player.scene[index] = incoming;
    state.drawn = null;
    state.swapped = gone.card;
    state.phase = "resolve";
    log(state, state.turn, "Swaps a card into the scene.");
    return resolve(state);
  }

  // ditch the drawn card: play it immediately, with no free look
  function discard(state) {
    if (state.phase !== "swap" || !state.drawn) {
      return { ok: false, reason: "nothing-drawn" };
    }
    var who = state.turn;
    var card = state.drawn;
    state.drawn = null;

    if (card.kind === "rat") {
      var e = entry(card, state.players.length);
      e.known[who] = true;
      state.players[who].scene.push(e);
      state.phase = "end";
      log(state, who, "Ditches the Rat \u2014 it runs straight home.");
      return { ok: true, event: "rat", card: card };
    }

    state.play.push(card);

    if (card.kind === "witness" || card.kind === "meatball") {
      log(state, who, "Ditches " + publicName(card) + " onto the pile.");
      var wv = card.kind === "witness" ? card.wv : 0;
      state.phase = "end";
      for (var p = 0; p < state.players.length; p++) {
        if (findMatch(state, p, wv) !== -1) {
          state.phase = "race";
          state.race = { wv: wv, card: card, resolved: false };
          return { ok: true, event: "race", race: state.race, card: card };
        }
      }
      return { ok: true, event: "end", card: card };
    }

    // A power card can only be used as an action straight from the draw pile.
    log(state, who, "Uses " + publicName(card) + ".");
    state.phase = "effect";
    state.effect = effectFor(card);
    return { ok: true, event: "effect", effect: state.effect, card: card };
  }

  function resolve(state) {
    var card = state.swapped;
    state.swapped = null;
    if (!card) return { ok: false, reason: "nothing-to-resolve" };

    if (card.kind === "rat") {
      // the rat scurries home and you keep the card you drew
      var me = state.players[state.turn];
      var e = entry(card, state.players.length);
      e.known[state.turn] = true;
      me.scene.push(e);
      log(state, state.turn, "Keeps the drawn card as the Rat runs home.");
      state.phase = "end";
      return { ok: true, event: "rat", card: card };
    }

    if (card.hidden) {
      // Optimistic client swaps can't see the card leaving the scene. Leave
      // the outcome to the server's answer instead of guessing a race.
      state.phase = "end";
      return { ok: true, event: "end", card: card };
    }

    state.play.push(card);

    if (card.kind === "witness" || card.kind === "meatball") {
      log(state, state.turn, "Plays " + publicName(card) + ".");
      state.phase = "race";
      state.race = { wv: card.kind === "witness" ? card.wv : 0, card: card, resolved: false };
      var canRace = false;
      for (var p = 0; p < state.players.length; p++) {
        if (findMatch(state, p, state.race.wv) !== -1) canRace = true;
      }
      if (!canRace) {
        state.race = null;
        state.phase = "end";
      }
      return { ok: true, event: "race", race: state.race, card: card };
    }

    // A power card swapped out of a scene is a dead value card: no action.
    log(state, state.turn, "Plays " + publicName(card) + " as a plain card \u2014 no action from a scene.");
    state.phase = "end";
    return { ok: true, event: "dead", card: card };
  }

  function effectFor(card) {
    if (card.kind === "kingpin") return { kind: "kingpin", step: "choose", mode: null };
    if (card.kind === "pigeon") return { kind: "peek", step: "choose" };
    if (card.kind === "bamboozle") return { kind: "swap", step: "first" };
    if (card.kind === "vendetta") return { kind: "vendetta", step: "peek" };
    return { kind: "none" };
  }

  function cardName(card) {
    if (!card) return "card";
    if (card.kind === "meatball") return "Meatball";
    if (card.kind === "rat") return "Rat";
    return KINDS[card.kind].label;
  }

  /* --------------------------- the race --------------------------- */

  // nobody slapped in time: the witness stays on the pile, the turn ends
  function raceExpire(state) {
    if (state.phase !== "race" || !state.race) return { ok: false, reason: "no-race" };
    state.race = null;
    log(state, -1, "Nobody slapped it. The witness stays on the pile.");
    state.phase = "end";
    return { ok: true };
  }

  function findMatch(state, playerIdx, wv) {
    var scene = state.players[playerIdx].scene;
    for (var i = 0; i < scene.length; i++) {
      var c = scene[i].card;
      if (c.kind === "witness" && c.wv === wv) return i;
      if (wv === 0 && c.kind === "meatball") return i;
    }
    return -1;
  }

  // a player slams: { player, owner, index }
  function slam(state, who, owner, index) {
    if (state.phase !== "race" || !state.race) return { ok: false, reason: "no-race" };
    var scene = state.players[owner].scene;
    if (!scene[index]) return { ok: false, reason: "no-card" };
    var card = scene[index].card;
    var match =
      (card.kind === "witness" && card.wv === state.race.wv) ||
      (state.race.wv === 0 && card.kind === "meatball");

    if (!match) {
      // wrong card: put it back and take a penalty from the draw pile
      var penalty = pullDraw(state);
      if (penalty) state.players[who].scene.push(entry(penalty, state.players.length));
      state.penaltyFlash = { player: who, card: penalty };
      log(
        state,
        who,
        "Slapped the wrong card" + (penalty ? ". Penalty card added to the scene." : ".")
      );
      state.race = null;
      state.phase = "end";
      return { ok: false, reason: "wrong-card", penalty: penalty };
    }

    scene.splice(index, 1);
    state.play.push(card);
    state.race = null;
    log(state, who, "Matched the " + matchLabel(card) + ".");

    if (owner !== who) {
      // you took it from their scene: hand one of yours back. Their scene is
      // only short by one until the replacement lands, so it can't win yet.
      state.givePending = { from: who, to: owner };
      state.phase = "give";
      return { ok: true, event: "slam", card: card, give: { from: who, to: owner } };
    }
    // matched your own card: an empty scene wins on the spot
    if (emptyWin(state, who)) {
      return { ok: true, event: "slam", card: card, win: true };
    }
    state.phase = "end";
    return { ok: true, event: "slam", card: card };
  }

  function matchLabel(card) {
    if (card.kind === "meatball") return "Meatball";
    return String(card.wv);
  }

  function give(state, from, index) {
    var giver = state.players[from];
    var card = giver.scene[index];
    if (!card) return { ok: false, reason: "no-card" };
    var to = (from + 1) % state.players.length;
    if (state.givePending) to = state.givePending.to;
    giver.scene.splice(index, 1);
    var e = entry(card.card, state.players.length);
    e.known[from] = true; // the giver knows the card and where it went
    state.players[to].scene.push(e);
    state.givePending = null;
    state.phase = "end";
    log(state, from, "Hands a card over as replacement.");
    // Handing over your last card empties your scene: that wins at once.
    if (emptyWin(state, from)) return { ok: true, to: to, win: true };
    return { ok: true, to: to };
  }

  /* ---------------------------- effects ---------------------------- */

  function peek(state, who, owner, index) {
    var scene = state.players[owner].scene;
    if (!scene[index]) return { ok: false, reason: "no-card" };
    scene[index].known[who] = true;
    state.peeked = { player: who, owner: owner, index: index, card: scene[index].card };
    state.activity = {
      seq: ++state.activitySeq,
      kind: "peek",
      by: who,
      owner: owner,
      index: index,
    };
    log(state, who, "Peeks at a card.", { peek: { owner: owner, index: index } });
    return { ok: true, card: scene[index].card };
  }

  function effectPeekDone(state) {
    if (!state.effect) return { ok: false };
    var eff = state.effect;
    if (eff.kind === "peek") {
      state.effect = null;
      state.phase = "end";
      return { ok: true, done: true };
    }
    if (eff.kind === "vendetta") {
      eff.step = "swapA";
      return { ok: true, done: false };
    }
    return { ok: false };
  }

  function effectSwap(state, a, b) {
    // a / b = { owner, index }
    if (!a || !b || (a.owner === b.owner && a.index === b.index)) {
      return { ok: false, reason: "bad-swap" };
    }
    var ea = state.players[a.owner].scene[a.index];
    var eb = state.players[b.owner].scene[b.index];
    if (!ea || !eb) return { ok: false, reason: "no-card" };
    state.players[a.owner].scene[a.index] = eb;
    state.players[b.owner].scene[b.index] = ea;
    state.activity = {
      seq: ++state.activitySeq,
      kind: "swap",
      by: state.turn,
      a: { owner: a.owner, index: a.index },
      b: { owner: b.owner, index: b.index },
    };
    log(state, state.turn, "Swaps two cards.", {
      swap: [
        { owner: a.owner, index: a.index },
        { owner: b.owner, index: b.index },
      ],
    });
    return { ok: true };
  }

  function effectEnd(state) {
    state.effect = null;
    if (state.phase !== "over") state.phase = "end";
    return { ok: true };
  }

  function eliminate(state, who, owner, index) {
    var scene = state.players[owner].scene;
    if (!scene[index]) return { ok: false, reason: "no-card" };
    var card = scene[index].card;
    // The eliminated card leaves the table for good; it is not replaced.
    scene.splice(index, 1);
    log(state, who, "Eliminates a card with Kingpin.");
    // Eliminating the last card in a scene empties it: that wins at once.
    var win = emptyWin(state, owner);
    return { ok: true, card: card, win: win };
  }

  function kingpinDrop(state, to, index) {
    if (state.effect && state.effect.kind === "kingpin") {
      // add the top draw card to another player's scene
      var card = pullDraw(state);
      if (!card) return { ok: false, reason: "empty-draw" };
      state.players[to].scene.push(entry(card, state.players.length));
      var targetName =
        to === state.turn
          ? "their own"
          : state.players[to].name === "You"
          ? "your"
          : state.players[to].name + "'s";
      log(state, state.turn, "Plants a card in " + targetName + " scene.");
      return { ok: true, card: card };
    }
    return { ok: false };
  }

  /* ----------------------------- turn end ----------------------------- */

  function endTurn(state) {
    if (state.phase === "over") return state;
    state.drawn = null;
    state.swapped = null;
    state.race = null;
    state.effect = null;
    state.peeked = null;
    state.penaltyFlash = null;
    state.givePending = null;

    if (state.knockedBy != null) {
      state.turnsLeft -= 1;
      if (state.turnsLeft <= 0) return reveal(state);
    }
    state.turn = (state.turn + 1) % state.players.length;
    beginTurn(state);
    return state;
  }

  function knock(state) {
    if (state.phase === "over") return state;
    // someone already knocked: this is the last turn, so the game just ends
    if (state.knockedBy != null) return reveal(state);
    var who = state.turn;
    state.knockedBy = who;
    state.turnsLeft = state.players.length - 1;
    log(state, who, "KNOCKS. One last turn for everyone else.");
    state.phase = "knocked";
    state.drawn = null;
    state.swapped = null;

    if (state.turnsLeft <= 0) return reveal(state);
    state.turn = (who + 1) % state.players.length;
    beginTurn(state);
    return state;
  }

  function ratValue(state) {
    var top = state.draw[state.draw.length - 1];
    if (!top) return 0;
    return scoreOfCard(top, state);
  }

  function scoreOfCard(card, state) {
    if (!card) return 0;
    if (card.kind === "rat") return state ? ratValue(state) : 0;
    if (card.kind === "meatball") return 0;
    if (card.kind === "witness") return card.wv;
    return KINDS[card.kind].points;
  }

  function score(state, idx) {
    var scene = state.players[idx].scene;
    var total = 0;
    for (var i = 0; i < scene.length; i++) total += scoreOfCard(scene[i].card, state);
    return total;
  }

  // Sort seats by the reveal order: fewest points, then fewest cards, then
  // lowest single card as the last tiebreak. Seat order keeps it stable.
  function rankRows(state) {
    var rows = [];
    for (var i = 0; i < state.players.length; i++) {
      rows.push({
        seat: i,
        score: score(state, i),
        count: state.players[i].scene.length,
        lowest: lowest(state, i),
      });
    }
    rows.sort(function (a, b) {
      if (a.score !== b.score) return a.score - b.score;
      if (a.count !== b.count) return a.count - b.count;
      if (a.lowest !== b.lowest) return a.lowest - b.lowest;
      return a.seat - b.seat;
    });
    return rows;
  }

  // Lock in the final scores and close the hand. `reason` is null for a
  // knock/reveal finish or "empty" when a scene was cleared. `winner` is a
  // state seat index, or null for a dead tie on every tiebreak.
  function closeHand(state, winner, tiebreak, reason) {
    var n = state.players.length;
    var scores = [];
    var counts = [];
    for (var i = 0; i < n; i++) {
      scores.push(score(state, i));
      counts.push(state.players[i].scene.length);
    }
    var ranking = rankRows(state).map(function (row) {
      return row.seat;
    });
    state.knockedBy = null;
    state.turnsLeft = 0;
    state.drawn = null;
    state.swapped = null;
    state.race = null;
    state.effect = null;
    state.peeked = null;
    state.givePending = null;
    state.phase = "over";
    state.result = {
      scores: scores,
      counts: counts,
      winner: winner,
      tiebreak: !!tiebreak,
      reason: reason || null,
      ranking: ranking,
    };
    return state;
  }

  function reveal(state) {
    var rows = rankRows(state);
    var best = rows[0];
    var exact = rows.filter(function (row) {
      return row.score === best.score && row.count === best.count && row.lowest === best.lowest;
    });
    var scoreTie =
      rows.filter(function (row) {
        return row.score === best.score;
      }).length > 1;
    var winner = exact.length === 1 ? best.seat : null;
    return closeHand(state, winner, scoreTie, null);
  }

  // A player's scene is empty: the hand ends right there and that player wins,
  // whatever the points say. Nothing else is scored after this.
  function emptyWin(state, who) {
    if (!state || state.phase === "over") return false;
    if (who < 0 || who >= state.players.length) return false;
    if (!state.players[who] || state.players[who].scene.length !== 0) return false;
    closeHand(state, who, false, "empty");
    log(state, who, "Emptied the scene — the hand is over.");
    return true;
  }

  function lowest(state, idx) {
    var scene = state.players[idx].scene;
    var low = Infinity;
    for (var i = 0; i < scene.length; i++) {
      low = Math.min(low, scoreOfCard(scene[i].card, state));
    }
    return low === Infinity ? 0 : low;
  }

  /* --------------------------- online views --------------------------- */

  // A card the receiver is not allowed to know. Never carries its value.
  var HIDDEN = { hidden: true, kind: "hidden", pts: 0 };

  // View-owner index for an actual state seat. View owner 0 is always you,
  // then the other seats follow in clockwise order.
  function viewIndex(actualSeat, viewerSeat, count) {
    return (actualSeat - viewerSeat + count) % count;
  }

  // Build the honest view of the table for one seat. Everything the seat has
  // not seen is replaced by HIDDEN. View owner 0 is the viewer, and the other
  // seats appear in clockwise order (1 = next to act, etc.).
  function viewFor(state, seat) {
    if (!state) return null;
    var n = state.players.length;
    seat = Math.max(0, Math.min(n - 1, Math.floor(Number(seat) || 0)));
    var over = state.phase === "over";

    function ownerOf(actual) {
      return viewIndex(actual, seat, n);
    }

    function projectScene(player) {
      return player.scene.map(function (entry) {
        var known = over || !!entry.known[seat];
        return {
          card: known ? entry.card : HIDDEN,
          known: [known, false],
        };
      });
    }

    var players = [];
    for (var owner = 0; owner < n; owner++) {
      var actual = (seat + owner) % n;
      var p = state.players[actual];
      players.push({
        seat: actual,
        name: owner === 0 ? "You" : p.name,
        isBot: !!p.isBot,
        isYou: owner === 0,
        scene: projectScene(p),
      });
    }

    var openingLefts = [];
    for (var oi = 0; oi < n; oi++) {
      var openingSeat = (seat + oi) % n;
      var leftVal = state.openingLeftBy
        ? state.openingLeftBy[openingSeat]
        : openingSeat === 0
        ? state.openingLeft
        : 0;
      openingLefts.push(leftVal || 0);
    }
    var othersLeft = openingLefts.slice(1).reduce(function (sum, value) {
      return sum + value;
    }, 0);

    var view = {
      v: state.v,
      online: true,
      seat: seat,
      seatCount: n,
      activitySeq: state.activitySeq,
      phase: state.phase,
      round: state.round,
      turn: state.turn === seat ? 0 : ownerOf(state.turn),
      knockedBy:
        state.knockedBy == null ? null : ownerOf(state.knockedBy),
      turnsLeft: state.turnsLeft,
      players: players,
      play: state.play.slice(),
      draw: [],
      drawn: null,
      swapped: null,
      race: null,
      effect: null,
      peeked: null,
      penaltyFlash: null,
      givePending: null,
      openingLeft: openingLefts[0] || 0,
      openingOpponentLeft: othersLeft,
      openingLefts: openingLefts,
      result: null,
      log: state.log.map(function (row) {
        var out = {
          who: row.who === -1 ? -1 : ownerOf(row.who),
          text: row.text,
          turn: row.turn,
        };
        // Position-only descriptions travel with the log line; card faces
        // never do.
        if (row.peek) {
          out.peek = { owner: ownerOf(row.peek.owner), index: row.peek.index };
        }
        if (row.swap) {
          out.swap = row.swap.map(function (pos) {
            return { owner: ownerOf(pos.owner), index: pos.index };
          });
        }
        return out;
      }),
    };

    // The latest peek/swap as positions only (seat-relative, never a face).
    if (state.activity) {
      var act = state.activity;
      var shown = { seq: act.seq, kind: act.kind, by: ownerOf(act.by) };
      if (act.kind === "peek") {
        shown.owner = ownerOf(act.owner);
        shown.index = act.index;
      } else if (act.kind === "swap") {
        shown.a = { owner: ownerOf(act.a.owner), index: act.a.index };
        shown.b = { owner: ownerOf(act.b.owner), index: act.b.index };
      }
      view.activity = shown;
    }

    for (var i = 0; i < state.draw.length; i++) view.draw.push(HIDDEN);

    if (state.drawn) {
      view.drawn = state.turn === seat || over ? state.drawn : HIDDEN;
    }

    if (state.race) {
      view.race = {
        wv: state.race.wv,
        card: state.race.card,
        startedAt: state.race.startedAt || null,
      };
    }

    if (state.effect) {
      view.effect = {
        kind: state.effect.kind,
        step: state.effect.step,
        mode: state.effect.mode,
      };
    }

    if (state.peeked && state.peeked.player === seat) {
      view.peeked = {
        owner: ownerOf(state.peeked.owner),
        index: state.peeked.index,
        card: state.peeked.card,
      };
    }

    if (state.givePending) {
      view.givePending = {
        from: ownerOf(state.givePending.from),
        to: ownerOf(state.givePending.to),
      };
    }

    // At reveal the whole table is public, draw pile included (the Rat's value
    // depends on the top card, so every seat needs to see it).
    if (over) {
      view.draw = state.draw.slice();
    }

    if (over && state.result) {
      var rscores = [];
      var rcounts = [];
      for (var r = 0; r < n; r++) {
        var resultSeat = (seat + r) % n;
        rscores.push(state.result.scores[resultSeat]);
        rcounts.push(state.result.counts[resultSeat]);
      }
      view.result = {
        scores: rscores,
        counts: rcounts,
        winner:
          state.result.winner == null ? null : ownerOf(state.result.winner),
        tiebreak: state.result.tiebreak,
        reason: state.result.reason || null,
        ranking: (state.result.ranking || []).map(function (resultSeatIdx) {
          return ownerOf(resultSeatIdx);
        }),
      };
    }

    return view;
  }

  /* ------------------------------ bot ------------------------------ */

  var BOT = {
    easy: { known: 0.45, reaction: [620, 1050], greedy: 0.35, knockAt: 9 },
    medium: { known: 0.8, reaction: [380, 720], greedy: 0.6, knockAt: 8 },
    hard: { known: 1, reaction: [210, 430], greedy: 0.85, knockAt: 7 },
  };

  function botProfile(tier) {
    return BOT[tier] || BOT.medium;
  }

  // bot only knows cards it has legitimately seen (index 1 in entry.known)
  function knownCards(state, who) {
    var out = [];
    state.players[who].scene.forEach(function (e, i) {
      if (e.known[who]) out.push({ index: i, card: e.card });
    });
    return out;
  }

  function botDrawChoice(state, tier) {
    var top = state.play[state.play.length - 1];
    if (!top || !canTakeFromPlay(state)) return "draw";
    var val = scoreOfCard(top, state);
    var power = top.kind !== "witness" && top.kind !== "rat" && top.kind !== "meatball";
    if (val <= 2) return "play";
    if (power && val <= 5) return "play";
    if (val <= 4 && top.kind === "witness") return "play";
    return "draw";
  }

  // which card of mine do I most want to get rid of / play right now
  // powers kept in a scene are just value cards now: judge them by points
  function playPriority(card, state) {
    var v = scoreOfCard(card, state);
    if (card.kind === "rat") return -8; // never volunteer the rat
    if (card.kind === "meatball") return -6; // keep the zero
    return v; // witnesses and dead-value powers: dump the priciest
  }

  function botSwapChoice(state, tier) {
    var prof = botProfile(tier);
    var scene = state.players[1].scene;
    var drawn = state.drawn;
    var keepScore = playPriority(drawn, state);
    var best = null;

    scene.forEach(function (e, i) {
      // A Rat already in the scene can never be swapped out.
      if (!e.known[1] || e.card.kind === "rat") return;
      var pr = playPriority(e.card, state);
      if (!best || pr > best.priority) best = { index: i, priority: pr };
    });

    // play the worst known card when the drawn card is worth keeping
    if (best && keepScore < best.priority) return best.index;

    // otherwise dig into an unknown slot (gamble), sometimes at random
    var unknown = [];
    scene.forEach(function (e, i) {
      if (!e.known[1] && e.card.kind !== "rat") unknown.push(i);
    });
    if (unknown.length && prof.greedy < 0.9) {
      return unknown[prof.greedy > 0.5 ? unknown.length - 1 : 0];
    }
    if (best) return best.index;
    if (unknown.length) return unknown[unknown.length - 1];
    // -1: every slot it could swap out is a Rat (or its scene is empty)
    return -1;
  }

  // would the bot rather play the drawn card than swap it in?
  function botDitchWanted(state, tier) {
    var drawn = state.drawn;
    if (!drawn) return false;
    if (drawn.kind === "rat" || drawn.kind === "meatball") return false;
    var prof = botProfile(tier);
    if (drawn.kind === "witness") {
      var unknown = hasUnknown(state, 1);
      return unknown && playPriority(drawn, state) >= (prof.greedy > 0.7 ? 5 : 6);
    }
    return true; // face cards are worth playing for their power
  }

  // bot kingpin: plant a card on the human when it can, else eliminate its own worst
  function botKingpinChoice(state, tier) {
    var prof = botProfile(tier);
    if (state.draw.length && prof.greedy > 0.55) return { mode: "drop", to: 0 };
    var best = null;
    state.players[1].scene.forEach(function (e, i) {
      if (!e.known[1]) return;
      var v = scoreOfCard(e.card, state);
      if (!best || v > best.v) best = { index: i, v: v };
    });
    if (best) return { mode: "eliminate", owner: 1, index: best.index };
    return { mode: "eliminate", owner: 1, index: state.players[1].scene.length - 1 };
  }

  function botSwapTargets(state, tier) {
    // swap the human's most valuable known card with the bot's worst known card
    var mine = null;
    var theirs = null;
    state.players[1].scene.forEach(function (e, i) {
      if (!e.known[1]) return;
      var v = scoreOfCard(e.card, state);
      if (!mine || v > mine.v) mine = { owner: 1, index: i, v: v };
    });
    state.players[0].scene.forEach(function (e, i) {
      if (!e.known[1]) return;
      var v = scoreOfCard(e.card, state);
      if (!theirs || v < theirs.v) theirs = { owner: 0, index: i, v: v };
    });
    if (mine && theirs) return [mine, theirs];
    if (state.players[0].scene.length && state.players[1].scene.length) {
      return [
        { owner: 1, index: state.players[1].scene.length - 1 },
        { owner: 0, index: state.players[0].scene.length - 1 },
      ];
    }
    return null;
  }

  function botSlam(state, tier) {
    if (state.phase !== "race" || !state.race) return null;
    var prof = botProfile(tier);
    var wv = state.race.wv;
    var mine = findMatch(state, 1, wv);
    var theirs = findMatch(state, 0, wv);
    var knows = function (owner, idx) {
      return state.players[owner].scene[idx].known[1];
    };
    // only slam cards the bot actually remembers
    if (mine >= 0 && knows(1, mine)) return { owner: 1, index: mine, ownerIsMe: true };
    if (theirs >= 0 && prof.greedy > 0.5 && knows(0, theirs)) {
      return { owner: 0, index: theirs, ownerIsMe: false };
    }
    return null;
  }

  function botKNockCheck(state, tier) {
    var prof = botProfile(tier);
    var s = score(state, 1);
    var n = state.players[1].scene.length;
    if (n === 0) return true;
    if (state.round < 4) return false;
    return s <= prof.knockAt || n >= 7;
  }

  return {
    KINDS: KINDS,
    RACE_MS: RACE_MS,
    buildDeck: buildDeck,
    create: create,
    openingPeek: openingPeek,
    openingPeekAs: openingPeekAs,
    viewFor: viewFor,
    raceExpire: raceExpire,
    clone: clone,
    cid: cid,
    cardName: cardName,
    publicName: publicName,
    draw: draw,
    canTakeFromPlay: canTakeFromPlay,
    swap: swap,
    discard: discard,
    resolve: resolve,
    slam: slam,
    give: give,
    peek: peek,
    effectPeekDone: effectPeekDone,
    effectSwap: effectSwap,
    effectEnd: effectEnd,
    eliminate: eliminate,
    kingpinDrop: kingpinDrop,
    endTurn: endTurn,
    knock: knock,
    emptyWin: emptyWin,
    refillDraw: refillDraw,
    score: score,
    scoreOfCard: scoreOfCard,
    reveal: reveal,
    ratValue: ratValue,
    findMatch: findMatch,
    beginTurn: beginTurn,
    knownCards: knownCards,
    hasUnknown: hasUnknown,
    botProfile: botProfile,
    botDrawChoice: botDrawChoice,
    botSwapChoice: botSwapChoice,
    botDitchWanted: botDitchWanted,
    botKingpinChoice: botKingpinChoice,
    botSwapTargets: botSwapTargets,
    botSlam: botSlam,
    botKnockCheck: botKNockCheck,
  };
});
