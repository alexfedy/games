(function () {
  "use strict";

  var G = window.Games;
  var h = G.DOM.h;
  var E = G.Pigeon.Engine;

  var save = G.Storage.load();
  var tier = save.pigeon && save.pigeon.difficulty ? save.pigeon.difficulty : "medium";
  var rng = G.RNG.create(G.RNG.seedFrom());

  var TIERS = [
    { key: "easy", label: "Easy", title: "Slow hands, hazy memory" },
    { key: "medium", label: "Medium", title: "Remembers what it sees" },
    { key: "hard", label: "Hard", title: "Fast hands, sharp memory" },
  ];

  var game = null;
  var busy = false;
  var raceTimer = null;
  var botTimer = null;
  var toastTimer = null;
  var reveal = null;
  var selection = null;
  var kingpinMode = null;

  var el = {
    wallet: document.getElementById("wallet-value"),
    difficulty: document.getElementById("difficulty"),
    botSeat: document.getElementById("bot-seat"),
    youSeat: document.getElementById("you-seat"),
    botScene: document.getElementById("bot-scene"),
    youScene: document.getElementById("you-scene"),
    botSub: document.getElementById("bot-sub"),
    youSub: document.getElementById("you-sub"),
    botTotal: document.getElementById("bot-total"),
    youTotal: document.getElementById("you-total"),
    drawBtn: document.getElementById("draw-btn"),
    drawCount: document.getElementById("draw-count"),
    takeBtn: document.getElementById("take-btn"),
    play: document.getElementById("play-pile"),
    banner: document.getElementById("banner"),
    actions: document.getElementById("actions"),
    notes: document.getElementById("notes"),
    log: document.getElementById("log"),
    toast: document.getElementById("toast"),
    newGame: document.getElementById("new-game"),
  };

  /* ----------------------------- small helpers ----------------------------- */

  function clearTimers() {
    if (raceTimer) clearTimeout(raceTimer);
    if (botTimer) clearTimeout(botTimer);
    raceTimer = null;
    botTimer = null;
  }

  function toast(msg) {
    el.toast.textContent = msg;
    el.toast.classList.add("is-live");
    if (toastTimer) clearTimeout(toastTimer);
    toastTimer = setTimeout(function () {
      el.toast.classList.remove("is-live");
    }, 2400);
  }

  function cardLabel(card) {
    if (!card) return "?";
    if (card.kind === "witness") return card.wv + (card.s === "c" ? "\u2663" : card.s === "d" ? "\u2666" : card.s === "h" ? "\u2665" : "\u2660");
    var names = {
      kingpin: "Kingpin",
      pigeon: "Stool Pigeon",
      vendetta: "Vendetta",
      bamboozle: "Bamboozle",
      meatball: "Meatball",
      rat: "Rat",
    };
    return names[card.kind] || "card";
  }

  function pointsOf(card) {
    if (!card) return 0;
    if (card.kind === "rat") return "?";
    if (card.kind === "witness") return card.wv;
    if (card.kind === "meatball") return 0;
    return E.KINDS[card.kind].points;
  }

  var SUIT_GLYPH = { c: "\u2663", d: "\u2666", h: "\u2665", s: "\u2660", j: "\u2726" };

  /* ------------------------------ card markup ------------------------------ */

  function cardEl(card, opts) {
    opts = opts || {};
    var faceDown = opts.faceDown;

    if (faceDown) {
      var back = h("div", {
        class: "pc pc--back" + (opts.size ? " pc--" + opts.size : "") +
          (opts.clickable ? " is-clickable" : "") +
          (opts.selected ? " is-selected" : "") +
          (opts.deal ? " is-deal" : ""),
      });
      back.appendChild(h("span", { class: "pc__back-mark", text: "\u25C8" }));
      if (opts.slot != null) back.appendChild(h("span", { class: "pc__slot", text: String(opts.slot) }));
      if (opts.clickable) back.addEventListener("click", opts.onClick);
      return back;
    }

    var cls = "pc";
    if (opts.size) cls += " pc--" + opts.size;
    if (card.kind !== "witness" && card.kind !== "meatball" && card.kind !== "rat") {
      cls += " pc--" + card.kind;
    }
    if (card.kind === "witness" && (card.s === "d" || card.s === "h")) cls += " pc--red";
    if (card.kind === "meatball") cls += " pc--meatball";
    if (card.kind === "rat") cls += " pc--rat";
    if (opts.clickable) cls += " is-clickable";
    if (opts.selected) cls += " is-selected";
    if (opts.deal) cls += " is-deal";

    var node = h("div", { class: cls });

    node.appendChild(h("span", { class: "pc__pt", text: String(pointsOf(card)) }));
    node.appendChild(h("span", { class: "pc__suit", text: SUIT_GLYPH[card.s] || "" }));

    var face = h("div", { class: "pc__face" });
    if (card.kind === "witness") {
      face.appendChild(h("span", { class: "pc__rank", text: String(card.wv) }));
      face.appendChild(h("span", { class: "pc__tag", text: "witness" }));
    } else if (card.kind === "meatball") {
      face.appendChild(h("span", { class: "pc__rank", text: "0" }));
      face.appendChild(h("span", { class: "pc__tag", text: "meatball" }));
    } else if (card.kind === "rat") {
      face.appendChild(h("span", { class: "pc__rank", text: "?" }));
      face.appendChild(h("span", { class: "pc__tag", text: "rat" }));
    } else {
      face.appendChild(h("span", { class: "pc__word", text: E.cardName(card) }));
      face.appendChild(
        h("span", {
          class: "pc__tag",
          text: (card.r === 11 ? "J" : card.r === 12 ? "Q" : "K") + (SUIT_GLYPH[card.s] || ""),
        })
      );
    }
    node.appendChild(face);

    if (opts.slot != null) node.appendChild(h("span", { class: "pc__slot", text: String(opts.slot) }));
    if (opts.clickable) node.addEventListener("click", opts.onClick);
    return node;
  }

  /* ------------------------------- rendering ------------------------------- */

  function isRaceOpen() {
    return game && game.phase === "race" && !!game.race;
  }

  function canPickOwnForSwap() {
    return game && game.phase === "swap" && game.turn === 0 && !busy;
  }

  function canGive() {
    return game && game.phase === "give" && game.givePending && game.givePending.from === 0;
  }

  function effectTargets() {
    if (!game || game.phase !== "effect" || game.turn !== 0) return false;
    return true;
  }

  function ownClickable() {
    return canPickOwnForSwap() || canGive() || isRaceOpen() || effectTargets();
  }

  function sceneClickable(owner) {
    if (isRaceOpen()) return true;
    if (owner !== 0) return effectTargets() && (game.effect.kind === "peek" || game.effect.kind === "swap" || game.effect.kind === "vendetta");
    if (canPickOwnForSwap() || canGive()) return true;
    if (effectTargets()) {
      var k = game.effect.kind;
      if (k === "peek" || k === "swap" || k === "vendetta") return true;
      if (k === "kingpin" && kingpinMode === "eliminate") return true;
    }
    return false;
  }

  function paintScene(container, owner) {
    container.innerHTML = "";
    var scene = game.players[owner].scene;
    var clickable = sceneClickable(owner);
    var revealAll = game.phase === "over";

    scene.forEach(function (entry, index) {
      var shown =
        revealAll || (reveal && reveal.owner === owner && reveal.index === index);
      var selected =
        selection &&
        selection.some(function (s) {
          return s.owner === owner && s.index === index;
        });

      container.appendChild(
        cardEl(entry.card, {
          faceDown: !shown,
          clickable: clickable,
          selected: selected,
          slot: !shown ? index + 1 : null,
          onClick: function () {
            handleCardClick(owner, index);
          },
        })
      );
    });
  }

  function paintTotals() {
    if (game.phase === "over") {
      el.youTotal.textContent = String(game.result.scores[0]);
      el.botTotal.textContent = String(game.result.scores[1]);
      el.youTotal.parentNode.querySelector("span").textContent = "points";
      el.botTotal.parentNode.querySelector("span").textContent = "points";
    } else {
      el.youTotal.textContent = String(game.players[0].scene.length);
      el.botTotal.textContent = String(game.players[1].scene.length);
      el.youTotal.parentNode.querySelector("span").textContent = "cards";
      el.botTotal.parentNode.querySelector("span").textContent = "cards";
    }
  }

  function paintBanner() {
    var text = "";
    var live = false;
    var isRace = false;
    if (game.phase === "race" && game.race) {
      text = game.race.wv === 0 ? "MEATBALL DOWN — SLAM IT" : "WITNESS " + game.race.wv + " — SLAM IT";
      live = true;
      isRace = true;
    } else if (game.phase === "effect" && game.turn === 0) {
      var eff = game.effect;
      if (eff.kind === "kingpin") text = "KINGPIN — eliminate or plant";
      else if (eff.kind === "peek") text = "STOOL PIGEON — peek at a card";
      else if (eff.kind === "swap") text = "BAMBOOZLE — swap two cards";
      else if (eff.kind === "vendetta") text = "VENDETTA — peek, then swap";
      live = true;
    } else if (game.phase === "give") {
      text = "MATCHED — hand over a card";
      live = true;
    } else if (game.phase === "over") {
      text = game.result.winner === 0 ? "YOU WIN" : game.result.winner === 1 ? "PIGEON WINS" : "DEAD TIE";
      live = true;
    }
    el.banner.textContent = text;
    el.banner.classList.toggle("is-live", live);
    el.banner.classList.toggle("is-race", isRace);
  }

  function paintPiles() {
    el.drawCount.textContent = String(game.draw.length);

    var canDraw = game.phase === "draw" && game.turn === 0 && game.draw.length > 0;
    el.drawBtn.disabled = !canDraw;
    el.drawBtn.classList.toggle("is-live", canDraw);

    var top = game.play[game.play.length - 1];
    el.play.innerHTML = "";
    if (top) {
      el.play.appendChild(cardEl(top, { size: "lg" }));
    } else {
      el.play.appendChild(
        h("div", { class: "pg-play__empty", text: "empty" })
      );
    }

    var takeable = game.phase === "draw" && game.turn === 0 && E.canTakeFromPlay(game);
    el.takeBtn.disabled = !takeable;
    el.takeBtn.classList.toggle("is-live", takeable);
  }

  function paintNotes() {
    el.notes.innerHTML = "";
    var rows = [];
    [0, 1].forEach(function (p) {
      game.players[p].scene.forEach(function (entry, i) {
        if (entry.known[0]) rows.push({ owner: p, slot: i + 1, card: entry.card });
      });
    });
    if (!rows.length) {
      el.notes.appendChild(
        h("div", {
          class: "notes-empty",
          text: "Nothing memorised yet. Peeks and the cards you place show up here.",
        })
      );
      return;
    }
    rows.forEach(function (row) {
      el.notes.appendChild(
        h(
          "div",
          { class: "note-row" + (row.owner === 1 ? " is-theirs" : "") },
          h("span", { class: "note-dot" }),
          h("b", { text: row.owner === 0 ? "Yours " + row.slot : "Pigeon " + row.slot }),
          h("span", { text: cardLabel(row.card) })
        )
      );
    });
  }

  function paintLog() {
    el.log.innerHTML = "";
    game.log
      .slice(-14)
      .reverse()
      .forEach(function (row) {
        var who = row.who === 0 ? "You" : row.who === 1 ? "Pigeon" : "\u2014";
        el.log.appendChild(h("div", null, h("b", { text: who }), h("span", { text: row.text })));
      });
  }

  function btn(label, opts) {
    opts = opts || {};
    var b = h("button", {
      class: "btn " + (opts.class || "btn--ghost") + (opts.sm ? " btn--sm" : ""),
      type: "button",
      text: label,
    });
    if (opts.disabled) b.disabled = true;
    b.addEventListener("click", opts.onClick || function () {});
    return b;
  }

  function paintActions() {
    el.actions.innerHTML = "";
    var hint = h("div", { class: "pg-hint" });
    el.actions.appendChild(hint);

    if (game.phase === "over") {
      hint.textContent = "The scenes are open. Lowest total takes it.";
      el.actions.appendChild(btn("Deal again", { class: "btn btn--primary", onClick: newGame }));
      return;
    }

    if (game.turn === 1 && game.phase !== "race") {
      hint.innerHTML =
        "Pigeon is thinking" + (game.knockedBy != null ? " \u00b7 <strong>final turn</strong>" : "") + "\u2026";
      return;
    }

    if (game.phase === "race") {
      hint.innerHTML =
        "A witness is down \u2014 slap the matching number from <strong>any</strong> scene before the window closes.";
      return;
    }

    if (game.phase === "give") {
      hint.innerHTML = "You took it off their pile. Click one of <strong>your</strong> cards to hand over.";
      return;
    }

    if (game.phase === "effect") {
      paintEffectActions(hint);
      return;
    }

    if (game.phase === "end") {
      hint.textContent = "\u2026";
      return;
    }

    if (game.phase === "swap") {
      hint.innerHTML = "Click one of your cards to swap it out. The card that leaves gets played.";
      return;
    }

    // draw
    hint.innerHTML =
      "Round " + game.round + (game.knockedBy != null ? " \u00b7 <strong>final turn</strong>" : "") +
      " \u2014 draw a card, or knock if you like your scene.";
    el.actions.appendChild(
      btn("Draw", {
        class: "btn btn--primary",
        disabled: !game.draw.length,
        onClick: function () {
          doDraw("draw");
        },
      })
    );
    el.actions.appendChild(
      btn("Take the pile", {
        class: "btn btn--ghost",
        disabled: !E.canTakeFromPlay(game),
        onClick: function () {
          doDraw("play");
        },
      })
    );
    if (game.knockedBy == null) {
      el.actions.appendChild(
        btn("Knock", {
          class: "btn btn--danger",
          onClick: function () {
            doKnock();
          },
        })
      );
    }
  }

  function paintEffectActions(hint) {
    var eff = game.effect;
    if (!eff) {
      hint.textContent = "";
      return;
    }
    if (eff.kind === "kingpin") {
      hint.innerHTML = kingpinMode
        ? "Click one of your cards to eliminate it."
        : "Kingpin: get rid of one of your cards, or plant the top draw card on Pigeon.";
      el.actions.appendChild(
        btn("Eliminate mine", {
          class: "btn " + (kingpinMode === "eliminate" ? "btn--primary" : "btn--ghost"),
          onClick: function () {
            kingpinMode = "eliminate";
            render();
          },
        })
      );
      el.actions.appendChild(
        btn("Plant on Pigeon", {
          class: "btn btn--ghost",
          disabled: !game.draw.length,
          onClick: function () {
            E.kingpinDrop(game, 1);
            E.effectEnd(game);
            toast("A card lands in the Pigeon's scene.");
            render();
            scheduleAdvance(620);
          },
        })
      );
      return;
    }
    if (eff.kind === "peek") {
      hint.innerHTML = "Click any face-down card to look at it.";
      return;
    }
    if (eff.kind === "swap" || (eff.kind === "vendetta" && eff.step === "swapA")) {
      hint.innerHTML = selection
        ? "Now click the second card."
        : "Click two face-down cards to swap them \u2014 yours or theirs.";
      return;
    }
    if (eff.kind === "vendetta" && eff.step === "peek") {
      hint.innerHTML = "Click a card to peek at it first.";
    }
  }

  function render() {
    if (!game) return;
    paintScene(el.botScene, 1);
    paintScene(el.youScene, 0);
    paintTotals();
    paintPiles();
    paintBanner();
    paintNotes();
    paintLog();
    paintActions();

    el.botSeat.classList.toggle("is-active", game.turn === 1 && game.phase !== "over");
    el.youSeat.classList.toggle("is-active", game.turn === 0 && game.phase !== "over");

    el.botSub.textContent =
      game.phase === "over"
        ? "revealed"
        : game.players[1].scene.length + " card" + (game.players[1].scene.length === 1 ? "" : "s") +
          (game.turn === 1 ? " \u00b7 thinking" : "");
    el.youSub.textContent =
      game.phase === "over"
        ? "revealed"
        : game.players[0].scene.length + " card" + (game.players[0].scene.length === 1 ? "" : "s") +
          (game.knockedBy != null ? " \u00b7 knocked" : "");

    el.wallet.textContent = G.Money.format(G.Storage.total(save));
  }

  /* ------------------------------- actions ------------------------------- */

  function doDraw(from) {
    if (busy) return;
    var res = E.draw(game, from);
    if (!res.ok) {
      toast(res.reason === "play-pile-blocked" ? "That pile is blocked." : "Nothing to draw.");
      return;
    }
    render();
  }

  function handleCardClick(owner, index) {
    if (!game) return;

    if (game.phase === "race") {
      humanSlam(owner, index);
      return;
    }
    if (busy) return;
    if (game.phase === "swap" && game.turn === 0 && owner === 0) {
      var res = E.swap(game, index);
      afterAction(res);
      return;
    }
    if (game.phase === "give" && game.givePending && game.givePending.from === 0 && owner === 0) {
      E.give(game, 0, index);
      toast("Card handed over.");
      render();
      scheduleAdvance(520);
      return;
    }
    if (game.phase === "effect" && game.turn === 0) {
      effectClick(owner, index);
    }
  }

  function afterAction(res) {
    if (!res || !res.ok) {
      render();
      return;
    }
    if (res.event === "race" && !game.race) {
      render();
      scheduleAdvance(620);
      return;
    }
    if (res.event === "race") {
      openRace();
      return;
    }
    if (res.event === "effect") {
      kingpinMode = null;
      selection = null;
      render();
      return;
    }
    if (res.event === "rat") {
      toast("The Rat scurries home \u2014 you keep the drawn card.");
      render();
      scheduleAdvance(760);
      return;
    }
    render();
  }

  function effectClick(owner, index) {
    var eff = game.effect;
    if (!eff) return;

    if (eff.kind === "kingpin") {
      if (kingpinMode !== "eliminate" || owner !== 0) return;
      E.eliminate(game, 0, 0, index);
      E.effectEnd(game);
      toast("Eliminated.");
      render();
      scheduleAdvance(620);
      return;
    }

    if (eff.kind === "peek") {
      E.peek(game, 0, owner, index);
      revealAndAdvance(owner, index, "You peeked at " + cardLabel(game.players[owner].scene[index].card) + ".", 1500);
      return;
    }

    if (eff.kind === "vendetta" && eff.step === "peek") {
      E.peek(game, 0, owner, index);
      var label = cardLabel(game.players[owner].scene[index].card);
      revealAndAdvance(owner, index, "Vendetta: " + label + ". Now swap two cards.", 1400, function () {
        E.effectPeekDone(game);
        selection = null;
        render();
      });
      return;
    }

    // swap / bamboozle / vendetta swap step
    var pick = { owner: owner, index: index };
    if (!selection) {
      selection = [pick];
      render();
      return;
    }
    if (selection[0].owner === owner && selection[0].index === index) {
      selection = null;
      render();
      return;
    }
    var r = E.effectSwap(game, selection[0], pick);
    selection = null;
    if (!r.ok) {
      render();
      return;
    }
    E.effectEnd(game);
    toast("Two cards change places.");
    render();
    scheduleAdvance(720);
  }

  function revealAndAdvance(owner, index, message, ms, then) {
    reveal = { owner: owner, index: index };
    render();
    toast(message);
    if (ms) {
      raceTimer = setTimeout(function () {
        reveal = null;
        if (then) then();
        else {
          E.effectPeekDone(game);
          render();
          scheduleAdvance(560);
        }
      }, ms);
    }
  }

  function doKnock() {
    if (busy) return;
    E.knock(game);
    toast("You knock. One last turn each.");
    render();
    if (game.phase === "over") return finishGame();
    maybeBot();
  }

  /* -------------------------------- the race -------------------------------- */

  function openRace() {
    busy = false;
    render();
    var prof = E.botProfile(tier);
    var target = E.botSlam(game, tier);

    if (!target && tier === "easy" && game.players[1].scene.length && rng.chance(0.2)) {
      // a wild guess from the easy bot
      target = { owner: 1, index: rng.int(game.players[1].scene.length) };
    }

    raceTimer = setTimeout(function () {
      raceTimer = null;
      if (game.phase !== "race") return;
      toast("Nobody slapped it. The witness stays on the pile.");
      advance();
    }, 1600);

    if (target) {
      var delay =
        prof.reaction[0] + rng.next() * Math.max(1, prof.reaction[1] - prof.reaction[0]);
      botTimer = setTimeout(function () {
        botTimer = null;
        if (game.phase !== "race" || !game.race) return;
        botSlam(target);
      }, delay);
    }
  }

  function humanSlam(owner, index) {
    if (game.phase !== "race") return;
    clearTimers();
    var res = E.slam(game, 0, owner, index);
    if (!res.ok) {
      toast("Wrong card \u2014 penalty card added to your scene.");
      render();
      scheduleAdvance(1000);
      return;
    }
    if (res.give) {
      render();
      toast("Matched! Hand one of yours to the Pigeon.");
      return;
    }
    toast("Matched.");
    render();
    scheduleAdvance(760);
  }

  function botSlam(target) {
    if (game.phase !== "race" || !game.race) return;
    clearTimers();
    var res = E.slam(game, 1, target.owner, target.index);
    if (!res.ok) {
      toast("The Pigeon slapped the wrong card and took a penalty.");
      render();
      scheduleAdvance(1000);
      return;
    }
    if (res.give) {
      var scene = game.players[1].scene;
      var idx = 0;
      var worst = -1;
      scene.forEach(function (entry, i) {
        var v = E.scoreOfCard(entry.card, game);
        if (entry.known[1] && v > worst) {
          worst = v;
          idx = i;
        }
      });
      E.give(game, 1, idx);
    }
    toast("The Pigeon matched it.");
    render();
    scheduleAdvance(900);
  }

  /* -------------------------------- game flow -------------------------------- */

  function scheduleAdvance(ms) {
    clearTimers();
    botTimer = setTimeout(function () {
      botTimer = null;
      advance();
    }, ms);
  }

  function advance() {
    if (!game || game.phase === "over") return;
    E.endTurn(game);
    if (game.phase === "over") return finishGame();
    render();
    maybeBot();
  }

  function maybeBot() {
    if (!game || game.phase === "over") return;
    if (game.turn !== 1 || game.phase !== "draw") return;
    busy = true;
    botTimer = setTimeout(function () {
      botTimer = null;
      botTurn();
    }, 520);
  }

  function botTurn() {
    if (!game || game.turn !== 1) return;
    var from = E.botDrawChoice(game, tier);
    if (from === "play" && !E.canTakeFromPlay(game)) from = "draw";
    var res = E.draw(game, from);
    if (!res.ok) {
      // nothing legal left: knock
      E.knock(game);
      busy = false;
      render();
      if (game.phase === "over") return finishGame();
      return;
    }
    render();
    botTimer = setTimeout(function () {
      botTimer = null;
      botSwap();
    }, 400);
  }

  function botSwap() {
    if (!game || game.turn !== 1 || game.phase !== "swap") return;
    var index = E.botSwapChoice(game, tier);
    var res = E.swap(game, index);
    render();
    if (res.event === "race" && !game.race) {
      busy = false;
      scheduleAdvance(620);
      return;
    }
    if (res.event === "race") {
      openRace();
      return;
    }
    if (res.event === "effect") {
      botTimer = setTimeout(function () {
        botTimer = null;
        botEffect();
      }, 460);
      return;
    }
    if (res.event === "rat") {
      toast("The Pigeon's Rat runs home.");
    }
    busy = false;
    scheduleAdvance(700);
  }

  function botEffect() {
    var eff = game.effect;
    if (!eff) return;
    var humanScene = game.players[0].scene;
    var pick = humanScene.length ? rng.int(humanScene.length) : -1;

    if (eff.kind === "kingpin") {
      var ch = E.botKingpinChoice(game, tier);
      if (ch.mode === "drop" && game.draw.length) E.kingpinDrop(game, 0);
      else E.eliminate(game, 1, 1, ch.index);
      E.effectEnd(game);
    } else if (eff.kind === "peek") {
      if (pick >= 0) E.peek(game, 1, 0, pick);
      E.effectPeekDone(game);
    } else if (eff.kind === "vendetta") {
      if (pick >= 0) E.peek(game, 1, 0, pick);
      E.effectPeekDone(game);
      var pair = E.botSwapTargets(game, tier);
      if (pair) E.effectSwap(game, pair[0], pair[1]);
      E.effectEnd(game);
    } else if (eff.kind === "swap") {
      var pair2 = E.botSwapTargets(game, tier);
      if (pair2) E.effectSwap(game, pair2[0], pair2[1]);
      E.effectEnd(game);
    } else {
      E.effectEnd(game);
    }

    busy = false;
    render();
    scheduleAdvance(720);
  }

  /* -------------------------------- results -------------------------------- */

  function finishGame() {
    clearTimers();
    busy = false;
    var st = save.pigeon || (save.pigeon = {});
    st.games = (st.games || 0) + 1;
    if (game.result.winner === 0) {
      st.wins = (st.wins || 0) + 1;
      st.streak = (st.streak || 0) + 1;
      if (!st.best || st.streak > st.best) st.best = st.streak;
    } else if (game.result.winner === 1) {
      st.losses = (st.losses || 0) + 1;
      st.streak = 0;
    } else {
      st.ties = (st.ties || 0) + 1;
    }
    G.Storage.save(save);
    render();
    setTimeout(showResult, 420);
  }

  function showResult() {
    var existing = document.querySelector(".modal");
    if (existing) existing.remove();

    var res = game.result;
    var title = res.winner === 0 ? "You win" : res.winner === 1 ? "Pigeon wins" : "Nobody wins";
    var line =
      res.winner == null
        ? "Scores were level on points and cards, so the hand is dead."
        : res.tiebreak
        ? "Level on points \u2014 fewest cards broke the tie."
        : "Lowest total takes the hand.";

    var wrap = h("div", { class: "modal" });
    var card = h("div", { class: "modal__card" });
    card.appendChild(h("h2", { text: title }));
    card.appendChild(h("p", { text: line }));

    var row = h("div", { class: "modal__row" });
    row.appendChild(h("span", { text: "You" }));
    row.appendChild(h("b", { text: res.scores[0] + " pts \u00b7 " + res.counts[0] + " cards" }));
    card.appendChild(row);

    var row2 = h("div", { class: "modal__row" });
    row2.appendChild(h("span", { text: "Pigeon" }));
    row2.appendChild(h("b", { text: res.scores[1] + " pts \u00b7 " + res.counts[1] + " cards" }));
    card.appendChild(row2);

    var acts = h("div", { class: "modal__actions" });
    var again = h("button", { class: "btn btn--primary", type: "button", text: "Deal again" });
    again.addEventListener("click", function () {
      wrap.remove();
      newGame();
    });
    acts.appendChild(again);
    card.appendChild(acts);
    wrap.appendChild(card);
    document.body.appendChild(wrap);
  }

  /* -------------------------------- start-up -------------------------------- */

  function showPeek() {
    var existing = document.querySelector(".pg-peek");
    if (existing) existing.remove();

    var wrap = h("div", { class: "pg-peek" });
    var card = h("div", { class: "pg-peek__card" });
    card.appendChild(h("h2", { text: "Your crime scene" }));
    card.appendChild(
      h("p", {
        text:
          "Only the bottom two are yours to see, once. After this the cards go face down \u2014 the notes panel keeps what you've learned.",
      })
    );

    var row = h("div", { class: "pg-peek__row" });
    var scene = game.players[0].scene;
    [2, 3].forEach(function (i) {
      if (scene[i]) row.appendChild(cardEl(scene[i].card, { size: "lg", deal: true }));
    });
    card.appendChild(row);

    var go = h("button", { class: "btn btn--primary", type: "button", text: "Got it" });
    go.addEventListener("click", function () {
      wrap.remove();
      render();
      maybeBot();
    });
    card.appendChild(go);

    wrap.appendChild(card);
    document.body.appendChild(wrap);
  }

  function newGame() {
    clearTimers();
    selection = null;
    kingpinMode = null;
    reveal = null;
    busy = false;
    game = E.create({ rng: rng, first: 0 });
    save.pigeon = save.pigeon || {};
    save.pigeon.difficulty = tier;
    G.Storage.save(save);
    render();
    showPeek();
  }

  G.UI.segmented(el.difficulty, TIERS, tier, function (key) {
    tier = key;
    save.pigeon = save.pigeon || {};
    save.pigeon.difficulty = key;
    G.Storage.save(save);
    newGame();
  });

  el.drawBtn.addEventListener("click", function () {
    if (game.phase === "draw" && game.turn === 0) doDraw("draw");
  });
  el.takeBtn.addEventListener("click", function () {
    if (game.phase === "draw" && game.turn === 0) doDraw("play");
  });
  el.newGame.addEventListener("click", newGame);

  newGame();
})();
