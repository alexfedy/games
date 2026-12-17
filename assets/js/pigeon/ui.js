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

  var RACE_MS = 1600;

  var game = null;
  var busy = false;
  var raceTimer = null;
  var botTimer = null;
  var resultTimer = null;
  var toastTimer = null;
  var reveal = null;
  var selection = null;
  var kingpinMode = null;
  var pickMode = false;
  var dealPending = false;
  var settled = false;
  var drawFlight = null;
  var shownEntries = new WeakSet();
  var botNote = "";

  var el = {
    record: document.getElementById("record"),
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
    drawn: document.getElementById("drawn-slot"),
    drawnLabel: document.getElementById("drawn-label"),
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
    if (resultTimer) clearTimeout(resultTimer);
    raceTimer = null;
    botTimer = null;
    resultTimer = null;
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
    if (card.kind === "witness") return "Witness " + card.wv;
    if (card.kind === "meatball") return "Meatball";
    if (card.kind === "rat") return "Rat";
    return E.KINDS[card.kind].label;
  }

  var SVG_NS = "http://www.w3.org/2000/svg";

  function svgEl(tag, attrs) {
    var n = document.createElementNS(SVG_NS, tag);
    for (var k in attrs) n.setAttribute(k, attrs[k]);
    return n;
  }

  function iconSvg(name) {
    var svg = svgEl("svg", {
      viewBox: "0 0 48 48",
      fill: "none",
      stroke: "currentColor",
      "stroke-width": "2.6",
      "stroke-linecap": "round",
      "stroke-linejoin": "round",
      "aria-hidden": "true",
    });
    var add = function (tag, attrs) {
      svg.appendChild(svgEl(tag, attrs));
    };

    if (name === "peek") {
      add("circle", { cx: "20", cy: "20", r: "10" });
      add("path", { d: "m27.5 27.5 11 11" });
      add("path", { d: "M15.5 20c1.6-3 3.2-4.2 4.5-4.5" });
    } else if (name === "swap") {
      add("path", { d: "M9 17h28l-6-6" });
      add("path", { d: "M39 31H11l6 6" });
    } else if (name === "peekSwap") {
      add("circle", { cx: "16", cy: "17", r: "7.5" });
      add("path", { d: "m21.4 22.4 6 6" });
      add("path", { d: "M28 31h12l-4-4" });
      add("path", { d: "M40 39H28l4 4" });
    } else if (name === "eliminate") {
      add("circle", { cx: "24", cy: "24", r: "10" });
      add("path", { d: "M24 8v6.5M24 33.5V40M8 24h6.5M33.5 24H40" });
      add("circle", { cx: "24", cy: "24", r: "2", fill: "currentColor", stroke: "none" });
    }
    return svg;
  }

  var ICON_FOR = {
    kingpin: "eliminate",
    pigeon: "peek",
    bamboozle: "swap",
    vendetta: "peekSwap",
  };

  var ACTION_FOR = {
    kingpin: "ELIMINATE",
    pigeon: "PEEK",
    bamboozle: "SWAP",
    vendetta: "PEEK + SWAP",
  };

  var USE_FOR = {
    kingpin: "Use Eliminate",
    pigeon: "Use Peek",
    bamboozle: "Use Swap",
    vendetta: "Use Peek + Swap",
  };

  function isPowerCard(card) {
    return (
      !!card &&
      card.kind !== "witness" &&
      card.kind !== "meatball" &&
      card.kind !== "rat"
    );
  }

  function faceDownTotal() {
    if (!game) return 0;
    return game.players[0].scene.length + game.players[1].scene.length;
  }

  // A drawn power needs at least one legal target for its action.
  function powerUsable(card) {
    if (!card || !game) return false;
    if (card.kind === "kingpin") {
      return game.players[0].scene.length > 0 || game.draw.length > 0;
    }
    if (card.kind === "pigeon") return faceDownTotal() > 0;
    if (card.kind === "bamboozle") return faceDownTotal() >= 2;
    if (card.kind === "vendetta") return faceDownTotal() > 0;
    return false;
  }

  function pointsOf(card) {
    if (!card) return 0;
    if (card.kind === "rat") return "?";
    if (card.kind === "witness") return card.wv;
    if (card.kind === "meatball") return 0;
    return E.KINDS[card.kind].points;
  }

  function tagOf(card) {
    if (card.kind === "witness") return "witness";
    if (card.kind === "meatball") return "meatball";
    if (card.kind === "rat") return "rat";
    if (card.kind === "kingpin") return "eliminate";
    if (card.kind === "pigeon") return "peek";
    if (card.kind === "bamboozle") return "swap";
    if (card.kind === "vendetta") return "peek + swap";
    return "";
  }

  function slotName(i) {
    var names = ["top left", "top right", "bottom left", "bottom right"];
    if (i < 4) return names[i];
    return "row " + (Math.floor(i / 2) + 1) + (i % 2 ? " right" : " left");
  }

  function cardNode(owner, index) {
    return document.querySelector(
      '.pc[data-zone="scene"][data-owner="' + owner + '"][data-index="' + index + '"]'
    );
  }

  function sceneRect(owner, index) {
    var n = cardNode(owner, index);
    return n ? n.getBoundingClientRect() : null;
  }

  function drawnRect() {
    var n = document.querySelector('.pc[data-zone="drawn"]');
    return n ? n.getBoundingClientRect() : null;
  }

  function playTopRect() {
    var n = document.querySelector(".pg-play__stack .pc:last-child");
    if (!n) n = document.querySelector(".pg-play");
    return n ? n.getBoundingClientRect() : null;
  }

  function rectOf(selector) {
    var n = document.querySelector(selector);
    return n ? n.getBoundingClientRect() : null;
  }

  function reducedMotion() {
    return window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  }

  /* ------------------------------ card markup ------------------------------ */

  function cardEl(card, opts) {
    opts = opts || {};
    var faceDown = opts.faceDown === true;
    var isPower = card.kind !== "witness" && card.kind !== "meatball" && card.kind !== "rat";
    var action = isPower ? ACTION_FOR[card.kind] || tagOf(card).toUpperCase() : "";
    var vertical = (card.kind === "witness" ? "Witness" : E.cardName(card)).toUpperCase();

    var cls = "pc";
    if (opts.size) cls += " pc--" + opts.size;
    if (isPower) cls += " pc--power";
    if (action.length > 5) cls += " pc--long";
    if (opts.clickable) cls += " is-clickable";
    if (opts.invite) cls += " is-invite";
    if (opts.selected) cls += " is-selected";
    if (opts.target) cls += " is-target";
    if (opts.deal) cls += " is-deal";
    if (!faceDown && !opts.flipIn) cls += " is-faceup";

    var node = h("div", {
      class: cls,
      "aria-label":
        cardLabel(card) +
        (card.kind === "rat" ? ", worth the top of the deck" : ", " + pointsOf(card) + " points"),
    });
    if (opts.owner != null) node.dataset.owner = String(opts.owner);
    if (opts.index != null) node.dataset.index = String(opts.index);
    if (opts.zone) node.dataset.zone = opts.zone;
    if (opts.deal && opts.dealDelay) node.style.animationDelay = opts.dealDelay + "ms";

    var inner = h("div", { class: "pc__inner" });

    var back = h("div", { class: "pc__side pc__back" });
    if (opts.slot != null) back.appendChild(h("span", { class: "pc__slot", text: String(opts.slot) }));
    if (opts.known) back.appendChild(h("span", { class: "pc__known" }));

    var front = h("div", { class: "pc__side pc__front" });
    if (isPower) front.appendChild(h("span", { class: "pc__pt", text: String(pointsOf(card)) }));
    front.appendChild(h("span", { class: "pc__name", text: vertical }));

    var face = h("div", { class: "pc__face" });
    if (card.kind === "witness") {
      face.appendChild(h("span", { class: "pc__rank", text: String(card.wv) }));
    } else if (card.kind === "meatball") {
      face.appendChild(h("span", { class: "pc__rank", text: "0" }));
    } else if (card.kind === "rat") {
      face.appendChild(
        h("span", {
          class: "pc__rank",
          text: opts.ratValue != null ? String(opts.ratValue) : "?",
        })
      );
    } else {
      face.appendChild(h("span", { class: "pc__word", text: action }));
      var glyph = h("span", { class: "pc__icon" });
      glyph.appendChild(iconSvg(ICON_FOR[card.kind] || "peek"));
      face.appendChild(glyph);
    }
    front.appendChild(face);
    front.appendChild(h("span", { class: "pc__stripes" }));

    inner.appendChild(back);
    inner.appendChild(front);
    node.appendChild(inner);

    if (opts.clickable) node.addEventListener("click", opts.onClick || function () {});

    if (!faceDown && opts.flipIn) {
      var delay = opts.flipDelay == null ? 30 : opts.flipDelay;
      setTimeout(function () {
        if (node.isConnected) node.classList.add("is-faceup");
      }, delay);
    }

    return node;
  }

  /* ------------------------------ clickability ------------------------------ */

  function sceneClickable(owner) {
    if (!game) return false;
    if (game.phase === "race") return true;
    if (busy) return false;
    if (game.phase === "give") return owner === 0;
    if (game.phase === "swap" && game.turn === 0) return owner === 0 && pickMode;
    if (game.phase === "effect" && game.turn === 0 && game.effect) {
      var k = game.effect.kind;
      if (k === "peek" || k === "swap" || k === "vendetta") return true;
      if (k === "kingpin" && kingpinMode === "eliminate") return owner === 0;
    }
    return false;
  }

  /* ------------------------------- rendering ------------------------------- */

  function paintScene(container, owner, dealing) {
    container.innerHTML = "";
    var scene = game.players[owner].scene;
    var canClick = sceneClickable(owner);
    var revealAll = game.phase === "over";

    scene.forEach(function (entry, index) {
      var isReveal = reveal && reveal.owner === owner && reveal.index === index;
      var shown = revealAll || isReveal;
      var flipIn = false;
      if (shown) {
        flipIn = !shownEntries.has(entry);
        shownEntries.add(entry);
      } else {
        shownEntries.delete(entry);
      }
      var selected =
        selection &&
        selection.some(function (s) {
          return s.owner === owner && s.index === index;
        });

      var clickable = canClick;

      var flipDelay = isReveal ? 30 : owner * 40 + index * 55 + 120;
      var node = cardEl(entry.card, {
        faceDown: !shown,
        flipIn: flipIn,
        flipDelay: flipDelay,
        clickable: clickable,
        invite:
          clickable &&
          !shown &&
          game.phase === "effect" &&
          game.effect &&
          game.effect.kind !== "kingpin",
        selected: selected,
        target:
          clickable &&
          ((game.phase === "swap" && pickMode) ||
            (game.phase === "effect" && kingpinMode === "eliminate")),
        slot: shown ? null : index + 1,
        known: !shown && entry.known[0],
        owner: owner,
        index: index,
        zone: "scene",
        ratValue: revealAll && entry.card.kind === "rat" ? E.scoreOfCard(entry.card, game) : null,
        deal: dealing,
        dealDelay: owner * 45 + index * 35,
        onClick: function () {
          handleCardClick(owner, index);
        },
      });

      container.appendChild(node);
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
      text = game.race.wv === 0 ? "MEATBALL — SLAP IT" : "WITNESS " + game.race.wv + " — SLAP IT";
      live = true;
      isRace = true;
    } else if (game.phase === "swap" && game.turn === 0) {
      if (pickMode) {
        text = "PICK THE CARD TO REPLACE";
      } else if (isPowerCard(game.drawn)) {
        text = ACTION_FOR[game.drawn.kind] + " \u2014 USE IT OR KEEP IT";
      } else if (game.drawn && game.drawn.kind === "rat") {
        text = "RAT \u2014 SWAP IT IN OR SEND IT HOME";
      } else {
        text = "DRAG TO A CARD OR THE PILE";
      }
      live = true;
    } else if (game.phase === "give") {
      text = "MATCHED — HAND OVER A CARD";
      live = true;
    } else if (game.phase === "effect" && game.turn === 0) {
      var eff = game.effect;
      if (eff.kind === "kingpin") text = "KINGPIN — ELIMINATE OR PLANT";
      else if (eff.kind === "peek") text = "STOOL PIGEON — PEEK AT ANY CARD";
      else if (eff.kind === "swap") text = "BAMBOOZLE — SWAP TWO CARDS";
      else if (eff.kind === "vendetta") text = "VENDETTA — PEEK, THEN SWAP";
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

    el.play.innerHTML = "";
    var recent = game.play.slice(-3);
    if (recent.length) {
      var stack = h("div", { class: "pg-play__stack" });
      recent.forEach(function (card, i) {
        var off = i - (recent.length - 1);
        var node = cardEl(card, { size: "lg", zone: "play" });
        node.style.setProperty("--off", String(off));
        node.style.zIndex = String(i + 1);
        stack.appendChild(node);
      });
      el.play.appendChild(stack);
      el.play.appendChild(h("span", { class: "pg-count", text: String(game.play.length) }));
    } else {
      el.play.appendChild(h("div", { class: "pg-play__empty", text: "empty" }));
    }

    var takeable = game.phase === "draw" && game.turn === 0 && E.canTakeFromPlay(game);
    el.takeBtn.disabled = !takeable;
    el.takeBtn.classList.toggle("is-live", takeable);
  }

  function paintDrawn() {
    el.drawn.innerHTML = "";
    el.drawn.classList.remove("is-live");

    var inHand = game.phase === "swap" && !!game.drawn;
    if (inHand) {
      var isYou = game.turn === 0;
      var flying = isYou && drawFlight && drawFlight.card === game.drawn;
      el.drawn.classList.add("is-live");
      var node = cardEl(game.drawn, {
        faceDown: !isYou,
        size: "lg",
        zone: "drawn",
        flipIn: flying,
        flipDelay: flying ? 165 : 30,
      });
      if (isYou) {
        node.classList.add("pc--draggable");
        node.addEventListener("pointerdown", onDrawnPointerDown);
      }
      el.drawn.appendChild(node);
      el.drawnLabel.textContent = isYou ? "Your draw" : "Pigeon drew";
    } else {
      el.drawn.appendChild(h("div", { class: "pg-drawn__empty", text: "\u2014" }));
      el.drawnLabel.textContent = "Drawn";
    }
  }

  function paintNotes() {
    el.notes.innerHTML = "";
    var rows = [];
    [0, 1].forEach(function (p) {
      game.players[p].scene.forEach(function (entry, i) {
        if (entry.known[0]) rows.push({ owner: p, slot: i, card: entry.card });
      });
    });

    if (!rows.length) {
      el.notes.appendChild(
        h("div", {
          class: "notes-empty",
          text: "Nothing memorised yet. Opening looks, cards you place and peeks show up here.",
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
          h("b", { text: (row.owner === 0 ? "You" : "Pigeon") + " \u00b7 " + slotName(row.slot) }),
          h("span", { class: "note-value", text: cardLabel(row.card) })
        )
      );
    });
  }

  var HUMAN_VERB = [
    [/^Drew /, "draw "],
    [/^Swaps /, "swap "],
    [/^Switched /, "switch "],
    [/^Plays /, "play "],
    [/^Ditches /, "ditch "],
    [/^Uses /, "use "],
    [/^Peeks /, "peek "],
    [/^Keeps /, "keep "],
    [/^Matches /, "match "],
    [/^Matched /, "match "],
    [/^Slapped /, "slap "],
    [/^Eliminates /, "eliminate "],
    [/^Plants /, "plant "],
    [/^Hands /, "hand "],
    [/^KNOCKS\b/, "knock"],
  ];
  var BOT_VERB = [
    [/^Drew /, "draws "],
    [/^Swaps /, "swaps "],
    [/^Switched /, "switches "],
    [/^Plays /, "plays "],
    [/^Ditches /, "ditches "],
    [/^Uses /, "uses "],
    [/^Peeks /, "peeks "],
    [/^Keeps /, "keeps "],
    [/^Matches /, "matches "],
    [/^Matched /, "matches "],
    [/^Slapped /, "slaps "],
    [/^Eliminates /, "eliminates "],
    [/^Plants /, "plants "],
    [/^Hands /, "hands "],
    [/^KNOCKS\b/, "knocks"],
  ];

  function logText(who, text) {
    var t = text;
    var changed = false;
    var rules = who === 0 ? HUMAN_VERB : who === 1 ? BOT_VERB : [];
    rules.forEach(function (r) {
      var next = t.replace(r[0], r[1]);
      if (next !== t) {
        t = next;
        changed = true;
      }
    });
    if (changed) t = t.charAt(0).toLowerCase() + t.slice(1);
    return t;
  }

  function paintLog() {
    el.log.innerHTML = "";
    game.log
      .slice(-7)
      .reverse()
      .forEach(function (row) {
        var who = row.who === 0 ? "You" : row.who === 1 ? "Pigeon" : "\u2014";
        el.log.appendChild(
          h("div", null, h("b", { text: who }), h("span", { text: logText(row.who, row.text) }))
        );
      });
  }

  function addBtn(label, opts) {
    opts = opts || {};
    var cls = "btn " + (opts.primary ? "btn--primary" : "btn--ghost");
    if (opts.danger) cls += " btn--danger";
    var b = h("button", { class: cls, type: "button", text: label });
    if (opts.disabled) b.disabled = true;
    if (opts.title) b.title = opts.title;
    b.addEventListener("click", opts.onClick || function () {});
    el.actions.appendChild(b);
    return b;
  }

  function paintActions() {
    el.actions.innerHTML = "";
    var hint = h("div", { class: "pg-hint" });
    el.actions.appendChild(hint);

    if (game.phase === "over") {
      hint.textContent = "The scenes are open. Lowest total takes it.";
      addBtn("Deal again", { primary: true, onClick: newGame });
      return;
    }

    if (game.turn === 1 && game.phase !== "race") {
      var dots = h("span", { class: "pg-thinking", "aria-hidden": "true" });
      dots.appendChild(h("i", {}));
      dots.appendChild(h("i", {}));
      dots.appendChild(h("i", {}));
      var line = h("span", { text: botNote || "Thinking" });
      line.appendChild(dots);
      el.actions.appendChild(
        h(
          "div",
          { class: "pg-turnline" },
          h("em", {
            text: game.knockedBy != null ? "Pigeon \u00b7 final turn" : "Pigeon's turn",
          }),
          line
        )
      );
      return;
    }

    if (game.phase === "race") {
      hint.innerHTML =
        "A witness hit the pile \u2014 slap the matching number from <strong>either</strong> scene before the window closes.";
      el.actions.appendChild(h("div", { class: "pg-racebar" }, h("i", {})));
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

    if (game.phase === "swap" && game.drawn) {
      var drawn = game.drawn;
      var power = isPowerCard(drawn);

      if (pickMode) {
        if (power) {
          hint.innerHTML =
            "Click the card to replace with <strong>" +
            cardLabel(drawn) +
            "</strong>. You keep it as a value card; the card it replaces goes to the pile — a witness can start a race, a power is dead.";
          addBtn(USE_FOR[drawn.kind] + " instead", {
            primary: true,
            disabled: !powerUsable(drawn),
            onClick: useDrawnPower,
          });
          addBtn("Back", { onClick: resetPick });
        } else {
          hint.innerHTML =
            "Click the card you want to replace, or drag the drawn card straight onto it. The replaced card goes to the pile — a witness can start a race; a power is a dead value card.";
          addBtn("Back", { onClick: resetPick });
          addBtn(drawn.kind === "rat" ? "Send it home" : "Ditch instead", { onClick: doDitch });
        }
        return;
      }

      if (power) {
        hint.innerHTML =
          "You drew <strong>" +
          cardLabel(drawn) +
          "</strong> (" +
          pointsOf(drawn) +
          " pts). Use its <strong>" +
          ACTION_FOR[drawn.kind] +
          "</strong> action, or swap it into your scene to keep it.";
        addBtn(USE_FOR[drawn.kind], {
          primary: true,
          disabled: !powerUsable(drawn),
          title: powerUsable(drawn)
            ? "Play the drawn power card for its action"
            : "No legal target on the table \u2014 keep it as a value card",
          onClick: useDrawnPower,
        });
        addBtn("Keep it", {
          title: "Swap the drawn card into your scene",
          onClick: enterPickMode,
        });
        return;
      }

      if (drawn.kind === "rat") {
        hint.innerHTML =
          "You drew the <strong>Rat</strong>. Swap it into your scene, or send it straight home — either way it lands in your scene. Swap out a Rat already in your scene and it runs back while you keep the new card.";
        addBtn("Keep it", {
          primary: true,
          title: "Swap the drawn card into your scene",
          onClick: enterPickMode,
        });
        addBtn("Send it home", {
          title: "Put the Rat straight into your scene",
          onClick: doDitch,
        });
        return;
      }

      hint.innerHTML =
        "You drew <strong>" +
        cardLabel(drawn) +
        "</strong>. Drag it onto one of your cards to swap, or onto the play pile to ditch it.";
      addBtn("Keep it", {
        primary: true,
        title: "Swap the drawn card into your scene",
        onClick: enterPickMode,
      });
      addBtn("Ditch it", {
        title: "Play the drawn card straight onto the pile",
        onClick: doDitch,
      });
      return;
    }

    if (game.phase === "draw" || game.phase === "knocked") {
      hint.innerHTML =
        "Round " + game.round +
        (game.knockedBy != null ? " \u00b7 <strong>final turn</strong>" : "") +
        " \u2014 draw a card, take the pile, or knock.";
      addBtn("Draw", {
        primary: true,
        disabled: !game.draw.length,
        onClick: function () {
          doDraw("draw");
        },
      });
      addBtn("Take pile", {
        disabled: !E.canTakeFromPlay(game),
        onClick: function () {
          doDraw("play");
        },
      });
      if (game.knockedBy == null) {
        addBtn("Knock", { danger: true, onClick: doKnock });
      }
      return;
    }

    hint.textContent = game.phase === "end" ? "Resolving\u2026" : "\u2026";
  }

  function paintEffectActions(hint) {
    var eff = game.effect;
    if (!eff) {
      hint.textContent = "";
      return;
    }
    var total = faceDownTotal();

    if (eff.kind === "kingpin") {
      var canElim = game.players[0].scene.length > 0;
      var canPlant = game.draw.length > 0;

      if (kingpinMode === "eliminate") {
        hint.innerHTML = canPlant
          ? "Click one of your own cards to eliminate it. It is replaced from the top of the draw pile."
          : "Click one of your own cards to eliminate it. The draw pile is empty, so nothing replaces it.";
        addBtn("Cancel", { onClick: resetPick });
        return;
      }

      if (!canElim && !canPlant) {
        hint.innerHTML = "Kingpin has nothing to target — the effect ends.";
        addBtn("Continue", { primary: true, onClick: finishEffect });
        return;
      }

      hint.innerHTML =
        "Kingpin: eliminate one of your <strong>own</strong> cards, or plant the top draw card face down on the Pigeon.";
      addBtn("Eliminate mine", {
        disabled: !canElim,
        onClick: function () {
          kingpinMode = "eliminate";
          render();
        },
      });
      addBtn("Plant on Pigeon", {
        primary: true,
        disabled: !canPlant,
        onClick: plantOnPigeon,
      });
      return;
    }

    if (eff.kind === "peek") {
      if (!total) {
        hint.innerHTML = "No face-down cards to peek at.";
        addBtn("Continue", { primary: true, onClick: finishEffect });
        return;
      }
      hint.innerHTML =
        "Click <strong>any</strong> face-down card — yours or the Pigeon's — to flip it and look.";
      addBtn("Skip peek", { onClick: finishEffect });
      return;
    }

    if (eff.kind === "vendetta" && eff.step === "peek") {
      if (!total) {
        hint.innerHTML = "No face-down cards to peek at — moving on to the swap.";
        addBtn("Continue", { primary: true, onClick: skipToSwap });
        return;
      }
      hint.innerHTML =
        "Vendetta: flip <strong>any</strong> face-down card first, then swap any two cards on the table.";
      addBtn("Skip peek", { onClick: skipToSwap });
      return;
    }

    if (eff.kind === "swap" || (eff.kind === "vendetta" && eff.step === "swapA")) {
      if (total < 2) {
        hint.innerHTML = "Fewer than two face-down cards on the table — nothing to swap.";
        addBtn("Continue", { primary: true, onClick: finishEffect });
        return;
      }
      hint.innerHTML = selection
        ? "Now click the second card. The two cards trade places."
        : "Click <strong>any two</strong> face-down cards on the table — yours or the Pigeon's.";
      if (selection) addBtn("Clear pick", { onClick: resetPick });
      addBtn("Skip swap", { onClick: finishEffect });
    }
  }

  function render() {
    if (!game) return;
    var dealing = dealPending;
    dealPending = false;
    paintScene(el.botScene, 1, dealing);
    paintScene(el.youScene, 0, dealing);
    paintTotals();
    paintPiles();
    paintDrawn();
    paintBanner();
    paintNotes();
    paintLog();
    paintActions();

    el.botSeat.classList.toggle("is-active", game.turn === 1 && game.phase !== "over");
    el.youSeat.classList.toggle("is-active", game.turn === 0 && game.phase !== "over");

    el.botSub.textContent =
      game.phase === "over"
        ? "revealed"
        : game.players[1].scene.length +
          " card" +
          (game.players[1].scene.length === 1 ? "" : "s") +
          (game.turn === 1 ? " \u00b7 thinking" : "");

    var youState =
      game.phase === "over"
        ? "revealed"
        : game.turn !== 0
        ? ""
        : game.phase === "draw"
        ? " \u00b7 your move"
        : game.phase === "swap"
        ? pickMode
          ? " \u00b7 picking a card"
          : " \u00b7 card drawn"
        : " \u00b7 your turn";
    el.youSub.textContent =
      game.phase === "over"
        ? "revealed"
        : game.players[0].scene.length +
          " card" +
          (game.players[0].scene.length === 1 ? "" : "s") +
          youState;

    var st = save.pigeon || {};
    el.record.textContent = (st.wins || 0) + "\u2013" + (st.losses || 0);
  }

  /* ------------------------------- animation ------------------------------- */

  function flyCard(card, from, to, opts) {
    opts = opts || {};
    if (!card || !from || !to || reducedMotion()) return;
    if (!from.width || !to.width) return;
    if (
      !isFinite(from.left) ||
      !isFinite(from.top) ||
      !isFinite(to.left) ||
      !isFinite(to.top)
    ) {
      return;
    }

    var faceUp = opts.faceUp !== false;
    var ghost = cardEl(card, {
      faceDown: !faceUp,
      size: "lg",
      zone: "ghost",
    });
    ghost.classList.add("is-ghost");
    ghost.style.left = from.left + "px";
    ghost.style.top = from.top + "px";
    ghost.style.width = from.width + "px";
    ghost.style.height = from.height + "px";
    ghost.style.setProperty("--w", from.width + "px");
    document.body.appendChild(ghost);

    var dx = to.left - from.left;
    var dy = to.top - from.top;
    var scale = to.width / from.width;
    var mid = (1 + scale) / 2;

    // A throw tumbles end over end onto the play pile; a swap arcs neatly.
    var frames = opts.throw
      ? [
          { transform: "translate3d(0,0,0) scale(1) rotate(0deg)" },
          {
            transform:
              "translate3d(" +
              dx * 0.5 +
              "px," +
              (dy * 0.5 - 34) +
              "px,0) scale(" +
              (mid + 0.08) +
              ") rotate(-16deg)",
            offset: 0.5,
          },
          {
            transform:
              "translate3d(" +
              dx * 0.94 +
              "px," +
              (dy * 0.94 - 8) +
              "px,0) scale(" +
              (scale * 1.04) +
              ") rotate(12deg)",
            offset: 0.86,
          },
          {
            transform: "translate3d(" + dx + "px," + dy + "px,0) scale(" + scale + ") rotate(5deg)",
          },
        ]
      : [
          { transform: "translate3d(0, 0, 0) scale(1) rotate(0deg)" },
          {
            transform:
              "translate3d(" +
              dx * 0.55 +
              "px," +
              (dy * 0.55 - 18) +
              "px,0) scale(" +
              mid +
              ") rotate(2.5deg)",
            offset: 0.6,
          },
          {
            transform: "translate3d(" + dx + "px," + dy + "px,0) scale(" + scale + ") rotate(0deg)",
          },
        ];

    var anim = ghost.animate(frames, {
      duration: opts.throw ? 460 : 400,
      easing: "cubic-bezier(.2,.75,.3,1)",
    });
    anim.onfinish = function () {
      ghost.remove();
    };
    anim.oncancel = function () {
      ghost.remove();
    };
  }

  function flashScene(owner, index) {
    var n = cardNode(owner, index);
    if (!n) return;
    n.classList.add("is-flash");
    setTimeout(function () {
      n.classList.remove("is-flash");
    }, 650);
  }

  /* -------------------------------- dragging -------------------------------- */

  var drag = null;

  function onDrawnPointerDown(e) {
    if (drag || busy || !game || game.phase !== "swap" || game.turn !== 0 || !game.drawn) return;
    if (e.pointerType === "mouse" && e.button !== 0) return;

    var node = e.currentTarget;
    var rect = node.getBoundingClientRect();
    drag = {
      id: e.pointerId,
      node: node,
      startX: e.clientX,
      startY: e.clientY,
      x: e.clientX,
      y: e.clientY,
      rect: rect,
      active: false,
      ghost: null,
      dropEl: null,
      dropKind: null,
      dropIndex: -1,
    };

    window.addEventListener("pointermove", onDragMove, { passive: false });
    window.addEventListener("pointerup", onDragEnd);
    window.addEventListener("pointercancel", onDragCancel);
  }

  function startDragGhost() {
    var ghost = cardEl(game.drawn, { size: "lg", zone: "drag" });
    ghost.classList.add("is-ghost");
    ghost.style.left = drag.rect.left + "px";
    ghost.style.top = drag.rect.top + "px";
    ghost.style.width = drag.rect.width + "px";
    ghost.style.height = drag.rect.height + "px";
    ghost.style.setProperty("--w", drag.rect.width + "px");
    document.body.appendChild(ghost);

    drag.ghost = ghost;
    drag.active = true;
    drag.node.classList.add("is-dragging");
    document.body.classList.add("is-dragging-card");
    updateDragGhost();
  }

  function updateDragGhost() {
    if (!drag || !drag.ghost) return;
    var dx = drag.x - drag.startX;
    var dy = drag.y - drag.startY;
    drag.ghost.style.transform =
      "translate3d(" + dx + "px," + dy + "px,0) rotate(2deg) scale(1.04)";
  }

  function updateDropTarget() {
    if (!drag) return;
    var under = document.elementFromPoint(drag.x, drag.y);
    var hand = null;
    var pile = null;

    if (under && under.closest) {
      var pc = under.closest(".pc");
      if (pc && pc.dataset.zone === "scene" && pc.dataset.owner === "0") hand = pc;
      var slot = document.getElementById("play-slot");
      if (slot && slot.contains(under)) pile = slot;
    }

    var dropEl = hand || pile;
    if (dropEl !== drag.dropEl) {
      if (drag.dropEl) drag.dropEl.classList.remove("is-drop");
      if (dropEl) dropEl.classList.add("is-drop");
    }
    drag.dropEl = dropEl;
    drag.dropKind = hand ? "hand" : pile ? "pile" : null;
    drag.dropIndex = hand ? parseInt(hand.dataset.index, 10) : -1;
  }

  function onDragMove(e) {
    if (!drag || e.pointerId !== drag.id) return;
    drag.x = e.clientX;
    drag.y = e.clientY;

    if (!drag.active) {
      var dx = drag.x - drag.startX;
      var dy = drag.y - drag.startY;
      if (dx * dx + dy * dy < 36) return;
      startDragGhost();
    }

    e.preventDefault();
    updateDragGhost();
    updateDropTarget();
  }

  function onDragEnd(e) {
    if (!drag || e.pointerId !== drag.id) return;
    var wasActive = drag.active;
    var kind = drag.dropKind;
    var index = drag.dropIndex;
    var from = drag.ghost ? drag.ghost.getBoundingClientRect() : drag.rect;
    cleanupDrag();

    if (!wasActive) return;
    if (kind === "pile") {
      doDitch(from);
    } else if (kind === "hand" && index >= 0) {
      humanSwap(index, from, true);
    }
  }

  function onDragCancel(e) {
    if (!drag || e.pointerId !== drag.id) return;
    cleanupDrag();
  }

  function cleanupDrag() {
    if (!drag) return;
    if (drag.ghost) drag.ghost.remove();
    if (drag.node) drag.node.classList.remove("is-dragging");
    if (drag.dropEl) drag.dropEl.classList.remove("is-drop");
    document.body.classList.remove("is-dragging-card");
    window.removeEventListener("pointermove", onDragMove);
    window.removeEventListener("pointerup", onDragEnd);
    window.removeEventListener("pointercancel", onDragCancel);
    drag = null;
  }

  function revealAndAdvance(owner, index, message, ms, then) {
    reveal = { owner: owner, index: index };
    busy = true;
    render();
    flashScene(owner, index);
    toast(message);
    raceTimer = setTimeout(function () {
      raceTimer = null;
      reveal = null;
      busy = false;
      if (!game) return;
      if (then) {
        then();
      } else {
        E.effectPeekDone(game);
        render();
        scheduleAdvance(560);
      }
    }, ms);
  }

  /* -------------------------------- actions -------------------------------- */

  function resetPick() {
    pickMode = false;
    kingpinMode = null;
    selection = null;
    render();
  }

  function enterPickMode() {
    pickMode = true;
    render();
  }

  function useDrawnPower() {
    if (busy || !game || game.phase !== "swap" || game.turn !== 0 || !game.drawn) return;
    if (!isPowerCard(game.drawn) || !powerUsable(game.drawn)) return;
    doDitch();
  }

  function finishEffect() {
    if (busy || !game || game.phase !== "effect") return;
    kingpinMode = null;
    selection = null;
    E.effectEnd(game);
    render();
    scheduleAdvance(520);
  }

  function skipToSwap() {
    if (busy || !game || game.phase !== "effect" || !game.effect) return;
    E.effectPeekDone(game);
    selection = null;
    render();
  }

  function plantOnPigeon() {
    if (!game || game.phase !== "effect" || !game.effect || game.effect.kind !== "kingpin") return;
    var drawRect = rectOf("#draw-btn .pc");
    var before = game.players[1].scene.length;
    var drop = E.kingpinDrop(game, 1);
    E.effectEnd(game);
    render();
    if (drop.ok) {
      flyCard(drop.card, drawRect, sceneRect(1, before), { faceUp: false });
      toast("A card lands face down in the Pigeon's scene.");
    }
    scheduleAdvance(760);
  }

  function doDraw(from) {
    if (busy || !game) return;
    if (game.phase !== "draw" || game.turn !== 0) return;

    var fromRect = from === "play" ? playTopRect() : rectOf("#draw-btn .pc");
    var res = E.draw(game, from);
    if (!res.ok) {
      toast(res.reason === "play-pile-blocked" ? "That pile is blocked." : "Nothing to draw.");
      return;
    }

    pickMode = false;
    drawFlight = { card: res.card, from: fromRect };
    render();
    animateDrawFlight();
    toast("You drew " + cardLabel(res.card) + ".");
  }

  function animateDrawFlight() {
    if (!drawFlight) return;
    var flight = drawFlight;
    drawFlight = null;

    var node = document.querySelector('.pc[data-zone="drawn"]');
    if (!node) return;
    if (reducedMotion() || !flight.from) {
      node.classList.add("is-faceup");
      return;
    }

    var to = node.getBoundingClientRect();
    if (!to.width) return;

    var dx = flight.from.left - to.left;
    var dy = flight.from.top - to.top;
    var scale = flight.from.width / to.width;

    node.animate(
      [
        {
          transform:
            "translate3d(" + dx + "px," + dy + "px,0) scale(" + scale + ") rotate(-3deg)",
          opacity: 0.9,
        },
        {
          transform:
            "translate3d(" + dx * 0.4 + "px," + (dy * 0.4 - 14) + "px,0) scale(" +
            (1 + scale) / 2 + ") rotate(1.5deg)",
          opacity: 1,
          offset: 0.6,
        },
        { transform: "translate3d(0,0,0) scale(1) rotate(0deg)", opacity: 1 },
      ],
      { duration: 320, easing: "cubic-bezier(.2,.8,.3,1)" }
    );
  }

  function humanSwap(index, fromRect, force) {
    if (busy || !game || game.phase !== "swap" || game.turn !== 0) return;
    if (!pickMode && !force) return;
    if (!game.players[0].scene[index] || !game.drawn) return;

    var slotRect = sceneRect(0, index);
    var slotCard = game.players[0].scene[index].card;
    var drawnCard = game.drawn;
    var sourceRect = fromRect || drawnRect();

    var res = E.swap(game, index);
    pickMode = false;
    render();

    flyCard(drawnCard, sourceRect, sceneRect(0, index), { faceUp: true });
    if (res.event === "rat") {
      flyCard(slotCard, slotRect, sceneRect(0, game.players[0].scene.length - 1), { faceUp: true });
      toast("The Rat runs home \u2014 you keep " + cardLabel(drawnCard) + ".");
    } else {
      flyCard(slotCard, slotRect, playTopRect(), { faceUp: true, throw: true });
    }
    handleOutcome(res);
  }

  function doDitch(fromRect) {
    if (busy || !game || game.phase !== "swap" || game.turn !== 0) return;
    var card = game.drawn;
    if (!card) return;
    if (isPowerCard(card) && !powerUsable(card)) {
      toast("No legal target for " + cardLabel(card) + " \u2014 keep it instead.");
      return;
    }

    var sourceRect = fromRect || drawnRect();
    var res = E.discard(game);
    if (!res.ok) return;

    pickMode = false;
    render();

    if (res.event === "rat") {
      flyCard(card, sourceRect, sceneRect(0, game.players[0].scene.length - 1), { faceUp: false });
    } else {
      flyCard(card, sourceRect, playTopRect(), { faceUp: true, throw: true });
    }
    handleOutcome(res);
  }

  function handleOutcome(res) {
    if (!res || !res.ok) {
      render();
      return;
    }
    if (res.event === "race") {
      if (game.race) {
        openRace();
      } else {
        render();
        scheduleAdvance(620);
      }
      return;
    }
    if (res.event === "effect") {
      kingpinMode = null;
      selection = null;
      render();
      return;
    }
    if (res.event === "dead") {
      toast(cardLabel(res.card) + " is a dead card on the pile \u2014 no action.");
      render();
      scheduleAdvance(820);
      return;
    }
    if (res.event === "rat") {
      toast("The Rat runs straight home \u2014 it's in your scene now.");
      render();
      scheduleAdvance(1000);
      return;
    }
    render();
    scheduleAdvance(620);
  }

  function handleCardClick(owner, index) {
    if (!game) return;
    if (game.phase === "race") {
      humanSlam(owner, index);
      return;
    }
    if (busy) return;

    if (game.phase === "swap" && game.turn === 0 && pickMode) {
      humanSwap(index);
      return;
    }

    if (game.phase === "give" && game.givePending && game.givePending.from === 0 && owner === 0) {
      var node = cardNode(0, index);
      var fromRect = node ? node.getBoundingClientRect() : null;
      var card = game.players[0].scene[index].card;
      var r = E.give(game, 0, index);
      if (!r.ok) return;
      render();
      flyCard(card, fromRect, sceneRect(1, game.players[1].scene.length - 1), { faceUp: false });
      toast("Card handed over.");
      scheduleAdvance(600);
      return;
    }

    if (game.phase === "effect" && game.turn === 0) {
      effectClick(owner, index);
    }
  }

  function effectClick(owner, index) {
    var eff = game.effect;
    if (!eff) return;

    if (eff.kind === "kingpin") {
      if (kingpinMode !== "eliminate" || owner !== 0) return;
      var goneNode = cardNode(0, index);
      var goneRect = goneNode ? goneNode.getBoundingClientRect() : null;
      var goneCard = game.players[0].scene[index] ? game.players[0].scene[index].card : null;
      var drawRect = rectOf("#draw-btn .pc");
      var r = E.eliminate(game, 0, 0, index);
      if (!r.ok) return;
      E.effectEnd(game);
      kingpinMode = null;
      render();
      if (goneRect) {
        flyCard(goneCard, goneRect, {
          left: goneRect.left,
          top: goneRect.top - 170,
          width: goneRect.width,
          height: goneRect.height,
        }, { faceUp: true, throw: true });
      }
      if (r.replaced) {
        flyCard(r.replaced, drawRect, sceneRect(0, game.players[0].scene.length - 1), {
          faceUp: false,
        });
      }
      toast("Eliminated" + (goneCard ? " " + cardLabel(goneCard) : "") + ".");
      scheduleAdvance(720);
      return;
    }

    if (eff.kind === "peek") {
      var p = E.peek(game, 0, owner, index);
      if (!p.ok) return;
      revealAndAdvance(
        owner,
        index,
        "You peeked at " + cardLabel(game.players[owner].scene[index].card) + ".",
        1400
      );
      return;
    }

    if (eff.kind === "vendetta" && eff.step === "peek") {
      var v = E.peek(game, 0, owner, index);
      if (!v.ok) return;
      var label = cardLabel(game.players[owner].scene[index].card);
      revealAndAdvance(owner, index, "Vendetta: " + label + ". Now swap two cards.", 1400, function () {
        E.effectPeekDone(game);
        selection = null;
        render();
      });
      return;
    }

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

    var a = selection[0];
    var b = pick;
    var aRect = sceneRect(a.owner, a.index);
    var bRect = sceneRect(b.owner, b.index);
    var aCard = game.players[a.owner].scene[a.index] ? game.players[a.owner].scene[a.index].card : null;
    var bCard = game.players[b.owner].scene[b.index] ? game.players[b.owner].scene[b.index].card : null;

    var swapped = E.effectSwap(game, a, b);
    selection = null;
    if (!swapped.ok) {
      render();
      return;
    }

    E.effectEnd(game);
    render();
    flyCard(aCard, aRect, bRect, { faceUp: false });
    flyCard(bCard, bRect, aRect, { faceUp: false });
    toast("Two cards change places.");
    scheduleAdvance(780);
  }

  function doKnock() {
    if (busy || !game || game.phase !== "draw" || game.turn !== 0) return;
    E.knock(game);
    toast("You knock. One last turn each.");
    if (game.phase === "over") {
      finishGame();
      return;
    }
    render();
    maybeBot();
  }

  /* -------------------------------- the race -------------------------------- */

  function openRace() {
    if (!game || game.phase !== "race" || !game.race) return;
    busy = false;
    botNote = "";
    pickMode = false;
    selection = null;
    kingpinMode = null;
    render();

    var prof = E.botProfile(tier);
    var target = E.botSlam(game, tier);
    if (!target && tier === "easy" && game.players[1].scene.length && rng.chance(0.2)) {
      target = { owner: 1, index: rng.int(game.players[1].scene.length) };
    }

    raceTimer = setTimeout(function () {
      raceTimer = null;
      if (game.phase !== "race") return;
      toast("Nobody slapped it. The witness stays on the pile.");
      advance();
    }, RACE_MS);

    if (target) {
      var delay = prof.reaction[0] + rng.next() * Math.max(1, prof.reaction[1] - prof.reaction[0]);
      botTimer = setTimeout(function () {
        botTimer = null;
        if (game.phase !== "race" || !game.race) return;
        botSlam(target);
      }, delay);
    }
  }

  function humanSlam(owner, index) {
    if (!game || game.phase !== "race") return;
    clearTimers();

    var node = cardNode(owner, index);
    var fromRect = node ? node.getBoundingClientRect() : null;
    var card = game.players[owner].scene[index] ? game.players[owner].scene[index].card : null;
    var res = E.slam(game, 0, owner, index);

    if (!res.ok) {
      toast(
        res.penalty
          ? "Wrong card \u2014 penalty card added to your scene."
          : "Wrong card \u2014 the draw pile is empty, so no penalty card."
      );
      render();
      if (res.penalty) {
        flyCard(
          res.penalty,
          rectOf("#draw-btn .pc"),
          sceneRect(0, game.players[0].scene.length - 1),
          { faceUp: false }
        );
      }
      scheduleAdvance(1000);
      return;
    }

    render();
    flyCard(card, fromRect, playTopRect(), { faceUp: true, throw: true });

    if (res.give) {
      toast("Matched! Hand one of yours to the Pigeon.");
      return;
    }
    toast("Matched.");
    scheduleAdvance(800);
  }

  function botSlam(target) {
    if (!game || game.phase !== "race" || !game.race) return;
    clearTimers();

    var node = cardNode(target.owner, target.index);
    var fromRect = node ? node.getBoundingClientRect() : null;
    var card = game.players[target.owner].scene[target.index]
      ? game.players[target.owner].scene[target.index].card
      : null;
    var res = E.slam(game, 1, target.owner, target.index);

    if (!res.ok) {
      toast("The Pigeon slapped the wrong card and took a penalty.");
      render();
      if (res.penalty) {
        flyCard(
          res.penalty,
          rectOf("#draw-btn .pc"),
          sceneRect(1, game.players[1].scene.length - 1),
          { faceUp: false }
        );
      }
      scheduleAdvance(1000);
      return;
    }

    render();
    flyCard(card, fromRect, playTopRect(), { faceUp: true, throw: true });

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
      var giveNode = cardNode(1, idx);
      var giveRect = giveNode ? giveNode.getBoundingClientRect() : null;
      var giveCard = scene[idx] ? scene[idx].card : null;
      E.give(game, 1, idx);
      render();
      flyCard(giveCard, giveRect, sceneRect(0, game.players[0].scene.length - 1), {
        faceUp: false,
      });
    }

    toast("The Pigeon matched it.");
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
    if (game.phase === "over") {
      finishGame();
      return;
    }
    busy = false;
    botNote = "";
    render();
    maybeBot();
  }

  function maybeBot() {
    if (!game || game.phase === "over") return;
    if (game.turn !== 1 || game.phase !== "draw") return;
    busy = true;
    botNote = "Deciding whether to draw or knock";
    render();
    botTimer = setTimeout(function () {
      botTimer = null;
      botTurn();
    }, 980);
  }

  function botTurn() {
    if (!game || game.turn !== 1 || game.phase !== "draw") return;

    var from = E.botDrawChoice(game, tier);
    if (from === "play" && !E.canTakeFromPlay(game)) from = "draw";
    var sourceRect = from === "play" ? playTopRect() : rectOf("#draw-btn .pc");
    var res = E.draw(game, from);

    if (!res.ok) {
      botNote = "Nothing to draw \u2014 knocking";
      E.knock(game);
      busy = false;
      render();
      if (game.phase === "over") finishGame();
      return;
    }

    botNote = from === "play" ? "Takes the top of the play pile" : "Draws a card";
    drawFlight = { card: res.card, from: sourceRect };
    render();
    animateDrawFlight();
    botTimer = setTimeout(function () {
      botTimer = null;
      botNote = "Deciding what to do with it";
      render();
      botTimer = setTimeout(function () {
        botTimer = null;
        botDecide();
      }, 680);
    }, 1000);
  }

  function botDecide() {
    if (!game || game.turn !== 1 || game.phase !== "swap") return;

    if (E.botDitchWanted(game, tier)) {
      botNote = "Ditching it straight to the pile";
      botDitch();
      return;
    }

    var index = E.botSwapChoice(game, tier);
    if (!game.players[1].scene[index] || !game.drawn) {
      botNote = "Nothing worth swapping \u2014 knocking";
      E.knock(game);
      busy = false;
      render();
      if (game.phase === "over") finishGame();
      return;
    }

    botNote = "Swapping it into its scene";
    var slotRect = sceneRect(1, index);
    var slotCard = game.players[1].scene[index].card;
    var drawnCard = game.drawn;
    var sourceRect = drawnRect();

    var res = E.swap(game, index);
    render();

    flyCard(drawnCard, sourceRect, sceneRect(1, index), { faceUp: false });
    if (res.event === "rat") {
      flyCard(slotCard, slotRect, sceneRect(1, game.players[1].scene.length - 1), {
        faceUp: false,
      });
    } else {
      flyCard(slotCard, slotRect, playTopRect(), { faceUp: true, throw: true });
    }
    botAfterAction(res);
  }

  function botDitch() {
    if (!game || game.turn !== 1 || game.phase !== "swap") return;
    var card = game.drawn;
    botNote = isPowerCard(card)
      ? "Using " + cardLabel(card) + "'s power"
      : "Ditching it straight to the pile";
    var sourceRect = drawnRect();
    var res = E.discard(game);
    if (!res.ok) {
      botAfterAction(res);
      return;
    }

    render();
    if (res.event === "rat") {
      flyCard(card, sourceRect, sceneRect(1, game.players[1].scene.length - 1), { faceUp: false });
    } else {
      flyCard(card, sourceRect, playTopRect(), { faceUp: true, throw: true });
    }

    botAfterAction(res);
  }

  function botAfterAction(res) {
    if (!res || !res.ok) {
      busy = false;
      botNote = "";
      render();
      scheduleAdvance(950);
      return;
    }
    if (res.event === "race") {
      if (game.race) {
        botNote = "";
        openRace();
      } else {
        busy = false;
        botNote = "";
        render();
        scheduleAdvance(950);
      }
      return;
    }
    if (res.event === "effect") {
      botNote = "Played " + cardLabel(res.card) + " \u2014 using its power";
      render();
      botTimer = setTimeout(function () {
        botTimer = null;
        botEffect();
      }, 980);
      return;
    }
    if (res.event === "dead") {
      busy = false;
      botNote = cardLabel(res.card) + " is a dead card on the pile";
      render();
      scheduleAdvance(1050);
      return;
    }
    if (res.event === "rat") {
      botNote = "The Rat scurries home to its scene";
      toast("The Rat runs home \u2014 the Pigeon keeps what it drew.");
      render();
      scheduleAdvance(1100);
      return;
    }
    busy = false;
    botNote = "Ending its turn";
    render();
    scheduleAdvance(950);
  }

  function botEffect() {
    if (!game || !game.effect) return;
    var eff = game.effect;
    var humanScene = game.players[0].scene;
    var pick = humanScene.length ? rng.int(humanScene.length) : -1;

    botNote =
      eff.kind === "kingpin"
        ? "Kingpin \u2014 eliminating a card or planting one on you"
        : eff.kind === "peek"
        ? "Stool Pigeon \u2014 peeking at one of your cards"
        : eff.kind === "swap"
        ? "Bamboozle \u2014 swapping two cards on the table"
        : eff.kind === "vendetta"
        ? "Vendetta \u2014 peeking at one of yours, then swapping two"
        : "Using a power";

    if (eff.kind === "kingpin") {
      var ch = E.botKingpinChoice(game, tier);
      if (ch.mode === "drop" && game.draw.length) {
        var drawRect = rectOf("#draw-btn .pc");
        var before = game.players[0].scene.length;
        E.kingpinDrop(game, 0);
        var added = game.players[0].scene.length > before
          ? game.players[0].scene[game.players[0].scene.length - 1].card
          : null;
        E.effectEnd(game);
        render();
        if (added) {
          flyCard(added, drawRect, sceneRect(0, game.players[0].scene.length - 1), {
            faceUp: false,
          });
        }
      } else {
        E.eliminate(game, 1, 1, ch.index);
        E.effectEnd(game);
      }
    } else if (eff.kind === "peek") {
      if (pick >= 0) E.peek(game, 1, 0, pick);
      E.effectPeekDone(game);
    } else if (eff.kind === "vendetta") {
      if (pick >= 0) E.peek(game, 1, 0, pick);
      E.effectPeekDone(game);
      var pair = E.botSwapTargets(game, tier);
      if (pair) {
        var aRect = sceneRect(pair[0].owner, pair[0].index);
        var bRect = sceneRect(pair[1].owner, pair[1].index);
        var aCard = game.players[pair[0].owner].scene[pair[0].index]
          ? game.players[pair[0].owner].scene[pair[0].index].card
          : null;
        var bCard = game.players[pair[1].owner].scene[pair[1].index]
          ? game.players[pair[1].owner].scene[pair[1].index].card
          : null;
        E.effectSwap(game, pair[0], pair[1]);
        render();
        flyCard(aCard, aRect, bRect, { faceUp: false });
        flyCard(bCard, bRect, aRect, { faceUp: false });
      }
      E.effectEnd(game);
    } else if (eff.kind === "swap") {
      var pair2 = E.botSwapTargets(game, tier);
      if (pair2) {
        var aRect2 = sceneRect(pair2[0].owner, pair2[0].index);
        var bRect2 = sceneRect(pair2[1].owner, pair2[1].index);
        var aCard2 = game.players[pair2[0].owner].scene[pair2[0].index]
          ? game.players[pair2[0].owner].scene[pair2[0].index].card
          : null;
        var bCard2 = game.players[pair2[1].owner].scene[pair2[1].index]
          ? game.players[pair2[1].owner].scene[pair2[1].index].card
          : null;
        E.effectSwap(game, pair2[0], pair2[1]);
        render();
        flyCard(aCard2, aRect2, bRect2, { faceUp: false });
        flyCard(bCard2, bRect2, aRect2, { faceUp: false });
      }
      E.effectEnd(game);
    } else {
      E.effectEnd(game);
    }

    busy = false;
    botNote = "Ending its turn";
    render();
    scheduleAdvance(1050);
  }

  /* -------------------------------- results -------------------------------- */

  function finishGame() {
    if (settled || !game || !game.result) {
      render();
      return;
    }
    settled = true;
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
    resultTimer = setTimeout(showResult, 760);
  }

  function showResult() {
    resultTimer = null;
    if (!game || !game.result) return;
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
    var card = h("div", { class: "modal__card pg-result" });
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
    var close = h("button", { class: "btn btn--ghost", type: "button", text: "Look at the table" });
    close.addEventListener("click", function () {
      wrap.remove();
    });
    acts.appendChild(again);
    acts.appendChild(close);
    card.appendChild(acts);

    wrap.appendChild(card);
    wrap.addEventListener("click", function (e) {
      if (e.target === wrap) wrap.remove();
    });
    document.body.appendChild(wrap);
  }

  /* -------------------------------- opening -------------------------------- */

  function showOpening() {
    var existing = document.querySelector(".pg-peek");
    if (existing) existing.remove();

    var wrap = h("div", { class: "pg-peek" });
    var card = h("div", { class: "pg-peek__card" });
    card.appendChild(h("h2", { text: "Choose two looks" }));
    card.appendChild(
      h("p", {
        text:
          "Four cards, face down, in a 2\u00d72. Flip any two to memorise them. After that every card goes back face down \u2014 the rest is memory.",
      })
    );

    var grid = h("div", { class: "pg-peek__grid" });
    var picks = [];
    var count = h("div", { class: "pg-peek__count" });

    var start = h("button", { class: "btn btn--primary", type: "button", text: "Start the table" });
    start.disabled = true;

    function refresh() {
      var left = 2 - picks.length;
      count.textContent =
        left === 0 ? "Two looks locked in" : left + " look" + (left === 1 ? "" : "s") + " left";
      count.classList.toggle("is-done", left === 0);
      start.disabled = picks.length !== 2;
    }

    game.players[0].scene.forEach(function (entry, index) {
      var node = cardEl(entry.card, {
        faceDown: true,
        clickable: true,
        owner: 0,
        index: index,
        zone: "opening",
      });
      node.addEventListener("click", function () {
        var at = picks.indexOf(index);
        if (at >= 0) {
          picks.splice(at, 1);
          node.classList.remove("is-faceup");
          refresh();
          return;
        }
        if (picks.length >= 2) {
          toast("Two looks is the limit.");
          return;
        }
        picks.push(index);
        node.classList.add("is-faceup");
        refresh();
      });
      grid.appendChild(node);
    });

    start.addEventListener("click", function () {
      if (picks.length !== 2) return;
      picks.forEach(function (index) {
        E.openingPeek(game, index);
      });
      wrap.remove();
      dealPending = true;
      render();
      maybeBot();
    });

    card.appendChild(grid);
    card.appendChild(count);
    var acts = h("div", { class: "pg-peek__actions" });
    acts.appendChild(start);
    card.appendChild(acts);
    card.appendChild(
      h("div", {
        class: "pg-peek__hint",
        text: "Click a flipped card to put it back. You only get these two looks.",
      })
    );
    wrap.appendChild(card);
    document.body.appendChild(wrap);
    refresh();
  }

  function newGame() {
    clearTimers();
    if (toastTimer) clearTimeout(toastTimer);
    document.querySelectorAll(".pg-peek, .modal").forEach(function (n) {
      n.remove();
    });

    selection = null;
    kingpinMode = null;
    reveal = null;
    busy = false;
    botNote = "";
    pickMode = false;
    settled = false;
    drawFlight = null;
    shownEntries = new WeakSet();

    game = E.create({ rng: rng, first: 0 });
    save.pigeon = save.pigeon || {};
    save.pigeon.difficulty = tier;
    G.Storage.save(save);

    dealPending = true;
    render();
    showOpening();
  }

  /* -------------------------------- start-up -------------------------------- */

  G.UI.segmented(el.difficulty, TIERS, tier, function (key) {
    tier = key;
    save.pigeon = save.pigeon || {};
    save.pigeon.difficulty = key;
    G.Storage.save(save);
    newGame();
  });

  el.drawBtn.addEventListener("click", function () {
    if (game && game.phase === "draw" && game.turn === 0) doDraw("draw");
  });

  el.takeBtn.addEventListener("click", function () {
    if (game && game.phase === "draw" && game.turn === 0 && E.canTakeFromPlay(game)) doDraw("play");
  });

  el.newGame.addEventListener("click", newGame);

  newGame();
})();
