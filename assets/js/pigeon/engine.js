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
   * Stool Pigeon on a standard deck.
   *
   *   Witness 1-10   -> A,2..10 in all four suits (A counts as 1)
   *   Kingpin    (1) -> J spade / heart / diamond
   *   Stool Pig. (1) -> Q spade / heart / diamond
   *   Vendetta   (3) -> K spade / heart / diamond
   *   Bamboozle  (5) -> J,Q,K of clubs
   *   Meatball   (0) -> joker #1
   *   Rat        (?) -> joker #2   (worth the top of the draw pile)
   *
   * 40 + 3 + 3 + 3 + 3 + 1 + 1 = 54 cards.
   * ------------------------------------------------------------------ */

  var KINDS = {
    witness: { label: "Witness", points: null },
    kingpin: { label: "Kingpin", points: 1 },
    pigeon: { label: "Stool Pigeon", points: 1 },
    vendetta: { label: "Vendetta", points: 3 },
    bamboozle: { label: "Bamboozle", points: 5 },
    meatball: { label: "Meatball", points: 0 },
    rat: { label: "Rat", points: null },
  };

  var SUITS = ["c", "d", "h", "s"];
  var SUIT_GLYPH = { c: "\u2663", d: "\u2666", h: "\u2665", s: "\u2660" };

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
    var suits = SUITS;
    for (var s = 0; s < suits.length; s++) {
      var suit = suits[s];
      var witnessRanks = [14, 2, 3, 4, 5, 6, 7, 8, 9, 10];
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
      if (suit === "c") {
        deck.push({ r: 11, s: "c", kind: "bamboozle", pts: 5 });
        deck.push({ r: 12, s: "c", kind: "bamboozle", pts: 5 });
        deck.push({ r: 13, s: "c", kind: "bamboozle", pts: 5 });
      } else {
        deck.push({ r: 11, s: suit, kind: "kingpin", pts: 1 });
        deck.push({ r: 12, s: suit, kind: "pigeon", pts: 1 });
        deck.push({ r: 13, s: suit, kind: "vendetta", pts: 3 });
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

  function entry(card) {
    return { card: card, known: [false, false] };
  }

  function clone(state) {
    return JSON.parse(JSON.stringify(state));
  }

  function log(state, who, text) {
    state.log.push({ who: who, text: text, turn: state.round });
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
    if (card.kind === "witness") return card.wv + (SUIT_GLYPH[card.s] || "");
    if (card.kind === "meatball") return "Meatball";
    if (card.kind === "rat") return "Rat";
    return KINDS[card.kind].label;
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

    var players = [
      { name: "You", isBot: false, scene: [] },
      { name: "Pigeon", isBot: true, scene: [] },
    ];

    for (var p = 0; p < players.length; p++) {
      for (var c = 0; c < 4; c++) players[p].scene.push(entry(deck.pop()));
    }

    // The bot remembers its bottom two. You choose any two in the opening peek.
    players[1].scene[2].known[1] = true;
    players[1].scene[3].known[1] = true;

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
      ditch: null,
      openingLeft: 2,
    };

    log(state, -1, "Four cards each, face down. Look at any two of yours.");
    beginTurn(state);
    return state;
  }

  // the human's two opening looks; pick any two cards in their own scene
  function openingPeek(state, index) {
    if (!state.openingLeft) return { ok: false, reason: "no-looks-left" };
    var scene = state.players[0].scene;
    if (!scene[index]) return { ok: false, reason: "no-card" };
    if (scene[index].known[0]) return { ok: false, reason: "already-known" };
    scene[index].known[0] = true;
    state.openingLeft -= 1;
    return { ok: true, card: scene[index].card, left: state.openingLeft };
  }

  function beginTurn(state) {
    if (state.phase === "over") return state;
    state.drawn = null;
    state.swapped = null;
    state.race = null;
    state.effect = null;
    state.peeked = null;
    state.ditch = null;
    state.phase = "draw";
    state.round += 1;

    var player = state.players[state.turn];
    if (player.scene.length === 0) {
      log(state, state.turn, "Nothing left to hide — forced to knock.");
      knock(state);
      return state;
    }
    if (!state.draw.length && !canTakeFromPlay(state)) {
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

  function draw(state, from) {
    if (state.phase !== "draw") return { ok: false, reason: "not-your-turn-to-draw" };
    var card;
    if (from === "play") {
      if (!canTakeFromPlay(state)) return { ok: false, reason: "play-pile-blocked" };
      card = state.play.pop();
    } else {
      if (!state.draw.length) return { ok: false, reason: "draw-pile-empty" };
      card = state.draw.pop();
    }
    state.drawn = card;
    state.phase = "swap";
    log(
      state,
      state.turn,
      "Drew " + (from === "play" ? "from the play pile" : "from the draw pile") + "."
    );
    return { ok: true, card: card };
  }

  function swap(state, index) {
    if (state.phase !== "swap") return { ok: false, reason: "nothing-drawn" };
    var player = state.players[state.turn];
    if (index < 0 || index >= player.scene.length) return { ok: false, reason: "bad-slot" };

    var gone = player.scene[index];
    var incoming = entry(state.drawn);
    incoming.known[state.turn] = true; // you know what you just placed
    player.scene[index] = incoming;
    state.drawn = null;
    state.swapped = gone.card;
    state.phase = "resolve";
    log(state, state.turn, "Swaps a card into the scene.");
    return resolve(state);
  }

  // ditch the drawn card: play it, then let the drawer look at one of their own cards
  function discard(state) {
    if (state.phase !== "swap" || !state.drawn) {
      return { ok: false, reason: "nothing-drawn" };
    }
    var who = state.turn;
    var card = state.drawn;
    state.drawn = null;

    var pending = { card: card, race: null, effect: null, rat: false };

    if (card.kind === "rat") {
      var e = entry(card);
      e.known[who] = true;
      state.players[who].scene.push(e);
      pending.rat = true;
      log(state, who, "Ditches the Rat \u2014 it runs straight home.");
    } else {
      state.play.push(card);
      log(state, who, "Ditches and plays " + publicName(card) + ".");

      if (card.kind === "witness" || card.kind === "meatball") {
        var wv = card.kind === "witness" ? card.wv : 0;
        var canRace = false;
        for (var p = 0; p < state.players.length; p++) {
          if (findMatch(state, p, wv) !== -1) canRace = true;
        }
        if (canRace) pending.race = { wv: wv, card: card, resolved: false };
      } else {
        pending.effect = effectFor(card);
      }
    }

    state.ditch = pending;
    state.phase = "ditchPeek";

    if (!hasUnknown(state, who)) {
      var done = finishDitchPeek(state);
      done.ditched = true;
      done.card = card;
      return done;
    }
    return { ok: true, event: "ditch", card: card, needsPeek: true };
  }

  function ditchPeek(state, index) {
    if (state.phase !== "ditchPeek") return { ok: false, reason: "not-ditching" };
    var who = state.turn;
    var scene = state.players[who].scene;
    if (!scene[index]) return { ok: false, reason: "no-card" };
    if (scene[index].known[who]) return { ok: false, reason: "already-known" };
    scene[index].known[who] = true;
    state.peeked = { player: who, owner: who, index: index, card: scene[index].card };
    log(state, who, who === 0 ? "Checks one of their own cards." : "Checks one of its own cards.");
    return { ok: true, card: scene[index].card };
  }

  function finishDitchPeek(state) {
    if (state.phase !== "ditchPeek") return { ok: false, reason: "not-ditching" };
    var d = state.ditch;
    state.ditch = null;
    state.peeked = null;

    if (d && d.race) {
      state.phase = "race";
      state.race = d.race;
      return { ok: true, event: "race", race: d.race };
    }
    if (d && d.effect) {
      state.phase = "effect";
      state.effect = d.effect;
      return { ok: true, event: "effect", effect: d.effect };
    }
    state.phase = "end";
    return { ok: true, event: "end" };
  }

  function resolve(state) {
    var card = state.swapped;
    state.swapped = null;
    if (!card) return { ok: false, reason: "nothing-to-resolve" };

    if (card.kind === "rat") {
      // the rat scurries home and you keep the card you drew
      var me = state.players[state.turn];
      var e = entry(card);
      e.known[state.turn] = true;
      me.scene.push(e);
      log(state, state.turn, "The Rat runs straight back into the scene \u2014 you keep the new card.");
      state.phase = "end";
      return { ok: true, event: "rat", card: card };
    }

    state.play.push(card);
    log(state, state.turn, "Plays " + publicName(card) + ".");

    if (card.kind === "witness" || card.kind === "meatball") {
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

    // pigeon card: set up its effect
    state.phase = "effect";
    state.effect = effectFor(card);
    return { ok: true, event: "effect", effect: state.effect, card: card };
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
      var penalty = null;
      if (state.draw.length) {
        penalty = state.draw.pop();
        state.players[who].scene.push(entry(penalty));
      }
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
    state.phase = "end";

    if (owner !== who) {
      // you took it from their scene: hand one of yours back
      state.givePending = { from: who, to: owner };
      state.phase = "give";
      return { ok: true, event: "slam", card: card, give: { from: who, to: owner } };
    }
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
    var to = from === 0 ? 1 : 0;
    if (state.givePending) to = state.givePending.to;
    giver.scene.splice(index, 1);
    var e = entry(card.card);
    e.known[from] = true; // the giver knows the card and where it went
    state.players[to].scene.push(e);
    state.givePending = null;
    state.phase = "end";
    log(state, from, "Hands a card over as replacement.");
    return { ok: true, to: to };
  }

  /* ---------------------------- effects ---------------------------- */

  function peek(state, who, owner, index) {
    var scene = state.players[owner].scene;
    if (!scene[index]) return { ok: false, reason: "no-card" };
    scene[index].known[who] = true;
    state.peeked = { player: who, owner: owner, index: index, card: scene[index].card };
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
    log(state, state.turn, "Two cards change places.");
    return { ok: true };
  }

  function effectEnd(state) {
    state.effect = null;
    state.phase = "end";
    return { ok: true };
  }

  function eliminate(state, who, owner, index) {
    var scene = state.players[owner].scene;
    if (!scene[index]) return { ok: false, reason: "no-card" };
    var card = scene[index].card;
    scene.splice(index, 1);
    var replaced = null;
    if (state.draw.length) {
      replaced = state.draw.pop();
      var e = entry(replaced);
      if (owner === who) e.known[who] = true;
      scene.push(e);
    }
    log(state, who, "Kingpin eliminates a card.");
    return { ok: true, card: card, replaced: replaced };
  }

  function kingpinDrop(state, to, index) {
    if (state.effect && state.effect.kind === "kingpin") {
      // add the top draw card to another player's scene
      if (!state.draw.length) return { ok: false, reason: "empty-draw" };
      var card = state.draw.pop();
      state.players[to].scene.push(entry(card));
      log(state, state.turn, "Kingpin plants a card in the other scene.");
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
    state.ditch = null;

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

  function reveal(state) {
    state.knockedBy = null;
    state.phase = "over";
    var a = score(state, 0);
    var b = score(state, 1);
    var winner = null;
    if (a < b) winner = 0;
    else if (b < a) winner = 1;
    else {
      var ca = state.players[0].scene.length;
      var cb = state.players[1].scene.length;
      if (ca < cb) winner = 0;
      else if (cb < ca) winner = 1;
      else {
        var la = lowest(state, 0);
        var lb = lowest(state, 1);
        if (la < lb) winner = 0;
        else if (lb < la) winner = 1;
      }
    }
    state.result = {
      scores: [a, b],
      counts: [state.players[0].scene.length, state.players[1].scene.length],
      winner: winner,
      tiebreak: a === b,
    };
    return state;
  }

  function lowest(state, idx) {
    var scene = state.players[idx].scene;
    var low = Infinity;
    for (var i = 0; i < scene.length; i++) {
      low = Math.min(low, scoreOfCard(scene[i].card, state));
    }
    return low === Infinity ? 0 : low;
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
  function playPriority(card, state) {
    var v = scoreOfCard(card, state);
    if (card.kind === "rat") return -8; // never volunteer the rat
    if (card.kind === "meatball") return -6; // keep the zero
    if (card.kind === "bamboozle") return 9;
    if (card.kind === "kingpin") return 8;
    if (card.kind === "pigeon") return 6;
    if (card.kind === "vendetta") return 7;
    return v; // witnesses: dump the priciest
  }

  function botSwapChoice(state, tier) {
    var prof = botProfile(tier);
    var scene = state.players[1].scene;
    var drawn = state.drawn;
    var keepScore = playPriority(drawn, state);
    var best = null;

    scene.forEach(function (e, i) {
      if (!e.known[1]) return;
      var pr = playPriority(e.card, state);
      if (!best || pr > best.priority) best = { index: i, priority: pr };
    });

    // play the worst known card when the drawn card is worth keeping
    if (best && keepScore < best.priority) return best.index;

    // otherwise dig into an unknown slot (gamble), sometimes at random
    var unknown = [];
    scene.forEach(function (e, i) {
      if (!e.known[1]) unknown.push(i);
    });
    if (unknown.length && prof.greedy < 0.9) {
      return unknown[prof.greedy > 0.5 ? unknown.length - 1 : 0];
    }
    if (best) return best.index;
    if (unknown.length) return unknown[unknown.length - 1];
    return scene.length - 1;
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

  // bot kingpin: plant a card on the human when it can, else dump its own worst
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
    buildDeck: buildDeck,
    create: create,
    openingPeek: openingPeek,
    clone: clone,
    cid: cid,
    cardName: cardName,
    publicName: publicName,
    draw: draw,
    canTakeFromPlay: canTakeFromPlay,
    swap: swap,
    discard: discard,
    ditchPeek: ditchPeek,
    finishDitchPeek: finishDitchPeek,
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
