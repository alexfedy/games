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

  var RACE_MS = E.RACE_MS || 3200;

  var game = null;
  var online = null;
  var onlineRevealTimer = null;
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
  var startOpen = false;
  var decision = { sig: null, node: null };

  var el = {
    record: document.getElementById("record"),
    difficulty: document.getElementById("difficulty"),
    onlineBtn: document.getElementById("online-btn"),
    room: document.getElementById("online-room"),
    roomCode: document.getElementById("online-code"),
    onlineLeave: document.getElementById("online-leave"),
    opponents: document.getElementById("opponents"),
    youSeat: document.getElementById("you-seat"),
    youScene: document.getElementById("you-scene"),
    youSub: document.getElementById("you-sub"),
    youTotal: document.getElementById("you-total"),
    drawBtn: document.getElementById("draw-btn"),
    drawCount: document.getElementById("draw-count"),
    takeBtn: document.getElementById("take-btn"),
    playSlot: document.getElementById("play-slot"),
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

  el.recordBox = el.record.closest(".pg-record");

  var tableUi = { opponentOpen: {} };

  function isNarrowScreen() {
    return !!(window.matchMedia && window.matchMedia("(max-width: 720px)").matches);
  }

  function nameOf(owner) {
    if (!game || !game.players || !game.players[owner]) return "Player";
    if (owner === 0) return "You";
    return game.players[owner].name || "Player " + (owner + 1);
  }

  function initialsOf(name) {
    var parts = String(name || "P").trim().split(/\s+/);
    var out = parts[0] ? parts[0].charAt(0) : "P";
    if (parts[1]) out += parts[1].charAt(0);
    return out.toUpperCase().slice(0, 2);
  }

  function openingPending() {
    if (!game) return false;
    if ((game.openingLeft || 0) > 0 || (game.openingOpponentLeft || 0) > 0) return true;
    if (game.openingLefts) {
      for (var i = 0; i < game.openingLefts.length; i++) {
        if (game.openingLefts[i] > 0) return true;
      }
    }
    return false;
  }

  function tableStarted() {
    return !online || online.status === "playing";
  }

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
    if (card.hidden) return "Face-down card";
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
      (card.kind === "kingpin" ||
        card.kind === "pigeon" ||
        card.kind === "vendetta" ||
        card.kind === "bamboozle")
    );
  }

  function faceDownTotal() {
    if (!game) return 0;
    var total = 0;
    game.players.forEach(function (player) {
      total += player.scene.length;
    });
    return total;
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
    if (card.hidden) return 0;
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

  // Positions are always seat-relative in a view: 0 is you, 1..N-1 are the
  // other seats in clockwise order.
  function positionLabel(owner, index, actor) {
    if (owner === 0) return "your " + slotName(index);
    if (owner === actor) return "their " + slotName(index);
    return nameOf(owner) + "'s " + slotName(index);
  }

  // A log row for a peek or swap says where it happened, never what was seen.
  function activityLogText(row) {
    if (row.peek) {
      return "Peeks at " + positionLabel(row.peek.owner, row.peek.index, row.who) + ".";
    }
    if (row.swap && row.swap.length === 2) {
      return (
        "Swaps " +
        positionLabel(row.swap[0].owner, row.swap[0].index, row.who) +
        " \u2194 " +
        positionLabel(row.swap[1].owner, row.swap[1].index, row.who) +
        "."
      );
    }
    return row.text;
  }

  function activityLabel(act) {
    if (!act) return "";
    var actor = nameOf(act.by);
    if (act.kind === "peek") {
      return actor + " peeks at " + positionLabel(act.owner, act.index, act.by);
    }
    if (act.kind === "swap" && act.a && act.b) {
      return (
        actor +
        " swaps " +
        positionLabel(act.a.owner, act.a.index, act.by) +
        " \u2194 " +
        positionLabel(act.b.owner, act.b.index, act.by)
      );
    }
    return "";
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
    var hidden = !!card.hidden;
    var isPower = isPowerCard(card);
    var action = isPower ? ACTION_FOR[card.kind] || tagOf(card).toUpperCase() : "";
    var vertical = hidden
      ? ""
      : (card.kind === "witness" ? "Witness" : E.cardName(card)).toUpperCase();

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
      "aria-label": hidden
        ? "Face-down card"
        : cardLabel(card) +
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

    if (!hidden) {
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
    }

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
    if (online && (online.actionPending || !tableStarted())) return false;
    if (openingPending()) return false;
    if (game.phase === "race") return true;
    if (busy) return false;
    if (game.phase === "give") {
      return !!(game.givePending && game.givePending.from === 0) && owner === 0;
    }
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
      if (online) {
        // online views are rebuilt on every poll, so track faces by identity
        var key = owner + ":" + index + ":" + (entry.card.hidden ? "h" : E.cid(entry.card));
        if (shown) {
          flipIn = !online.shown[key];
          online.shown[key] = true;
        } else {
          delete online.shown[key];
        }
      } else if (shown) {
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
      el.youTotal.parentNode.querySelector("span").textContent = "points";
    } else {
      el.youTotal.textContent = String(game.players[0].scene.length);
      el.youTotal.parentNode.querySelector("span").textContent = "cards";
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
      text =
        game.givePending && game.givePending.from !== 0
          ? nameOf(game.givePending.from).toUpperCase() + " \u2014 HANDING OVER A CARD"
          : "MATCHED \u2014 HAND OVER A CARD";
      live = true;
    } else if (openingPending()) {
      // the opening look modal and hint own this moment
    } else if (game.phase === "effect" && game.turn === 0) {
      var eff = game.effect;
      if (eff.kind === "kingpin") {
        text =
          kingpinMode === "eliminate"
            ? "KINGPIN — PICK A CARD TO ELIMINATE"
            : "KINGPIN — ELIMINATE OR PLANT";
      }
      else if (eff.kind === "peek") text = "STOOL PIGEON — PEEK AT ANY CARD";
      else if (eff.kind === "swap") text = "BAMBOOZLE — SWAP TWO CARDS";
      else if (eff.kind === "vendetta") text = "VENDETTA — PEEK, THEN SWAP";
      live = true;
    } else if (game.phase === "over") {
      text =
        game.result.winner === 0
          ? "YOU WIN"
          : game.result.winner != null
          ? nameOf(game.result.winner).toUpperCase() + " WINS"
          : "DEAD TIE";
      live = true;
    }

    el.banner.textContent = text;
    el.banner.classList.toggle("is-live", live);
    el.banner.classList.toggle("is-race", isRace);
  }

  function paintPiles() {
    el.drawCount.textContent = String(game.draw.length);

    var opening = openingPending();
    var canDraw =
      tableStarted() &&
      !opening &&
      game.phase === "draw" &&
      game.turn === 0 &&
      game.draw.length > 0;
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

    var takeable =
      tableStarted() &&
      !opening &&
      game.phase === "draw" &&
      game.turn === 0 &&
      E.canTakeFromPlay(game);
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
      el.drawnLabel.textContent = isYou ? "Your draw" : nameOf(game.turn) + " drew";
    } else {
      el.drawn.appendChild(h("div", { class: "pg-drawn__empty", text: "\u2014" }));
      el.drawnLabel.textContent = "Drawn";
    }
  }

  function paintNotes() {
    el.notes.innerHTML = "";
    var rows = [];
    game.players.forEach(function (player, p) {
      player.scene.forEach(function (entry, i) {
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
          { class: "note-row" + (row.owner !== 0 ? " is-theirs" : "") },
          h("span", { class: "note-dot" }),
          h("b", { text: (row.owner === 0 ? "You" : nameOf(row.owner)) + " \u00b7 " + slotName(row.slot) }),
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
    var rules = who === 0 ? HUMAN_VERB : who > 0 ? BOT_VERB : [];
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
        var who = row.who === 0 ? "You" : row.who > 0 ? nameOf(row.who) : "\u2014";
        el.log.appendChild(
          h(
            "div",
            null,
            h("b", { text: who }),
            h("span", { text: logText(row.who, activityLogText(row)) })
          )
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

    if (startOpen) {
      hint.textContent = "Choose how you want to play.";
      return;
    }

    if (online && !tableStarted()) {
      hint.textContent = "Waiting for the host to start the table.";
      return;
    }

    if (game.phase === "over") {
      hint.textContent = "The scenes are open. Lowest total takes it.";
      if (online) {
        var voted = !!(online.rematch && online.rematch[online.seat]);
        var filled = game.players.length;
        var ready = (online.rematch || []).filter(Boolean).length;
        addBtn(voted ? "Waiting for others (" + ready + "/" + filled + ")" : "Deal again", {
          primary: true,
          disabled: voted,
          onClick: function () {
            onlineSend({ type: "rematch" });
          },
        });
      } else {
        addBtn("Deal again", { primary: true, onClick: newGame });
      }
      return;
    }

    if (openingPending()) {
      hint.innerHTML =
        (game.openingLeft || 0) > 0
          ? "Choose your <strong>two</strong> opening looks to begin."
          : "Your looks are locked in. Waiting for the others to choose two\u2026";
      return;
    }

    if (game.phase === "race") {
      hint.innerHTML =
        "A witness hit the pile \u2014 slap the matching number from <strong>any</strong> scene before the window closes.";
      var raceBar = h("div", { class: "pg-racebar" }, h("i", {}));
      var raceFill = raceBar.firstChild;
      raceFill.style.animationDuration = RACE_MS + "ms";
      if (online && game.race && game.race.startedAt != null) {
        var elapsed = Math.max(0, Math.min(RACE_MS, Date.now() - game.race.startedAt));
        raceFill.style.animationDelay = "-" + elapsed + "ms";
      }
      el.actions.appendChild(raceBar);
      return;
    }

    if (game.phase === "give") {
      if (game.givePending && game.givePending.from !== 0) {
        hint.innerHTML =
          "<strong>" + nameOf(game.givePending.from) + "</strong> is handing one of their cards over\u2026";
      } else {
        var giveTo = game.givePending ? nameOf(game.givePending.to) : "them";
        hint.innerHTML =
          "You took it off <strong>" +
          giveTo +
          "</strong>'s pile. Click one of <strong>your</strong> cards to hand over.";
      }
      return;
    }

    if (game.turn !== 0) {
      var dots = h("span", { class: "pg-thinking", "aria-hidden": "true" });
      dots.appendChild(h("i", {}));
      dots.appendChild(h("i", {}));
      dots.appendChild(h("i", {}));
      var turnName = nameOf(game.turn);
      var line = h("span", { text: online ? "Waiting for " + turnName : botNote || "Thinking" });
      line.appendChild(dots);
      el.actions.appendChild(
        h(
          "div",
          { class: "pg-turnline" },
          h("em", {
            text: game.knockedBy != null ? turnName + " \u00b7 final turn" : turnName + "'s turn",
          }),
          line
        )
      );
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
        // The use-it-or-keep-it question is a modal now, so leave the bar
        // beneath the table quiet rather than repeating the same buttons.
        hint.textContent =
          online && online.actionPending ? "Sending your choice\u2026" : "Choose in the pop-up.";
        return;
      }

      // Plain value cards have no action to ask about: drag the drawn card
      // onto one of your own cards to take it in, or onto the pile to ditch it.
      if (drawn.kind === "rat") {
        hint.innerHTML =
          "You drew the <strong>Rat</strong>. Swap it into your scene, or send it straight home — either way it lands in your scene. Swap out a Rat already in your scene and it runs back while you keep the new card.";
        addBtn("Keep it", { primary: true, title: "Swap the drawn card into your scene", onClick: enterPickMode });
        addBtn("Send it home", { title: "Put the Rat straight into your scene", onClick: doDitch });
        return;
      }

      hint.innerHTML =
        "You drew <strong>" +
        cardLabel(drawn) +
        "</strong>. Drag it onto one of your cards to swap, or onto the play pile to ditch it.";
      addBtn("Keep it", { primary: true, title: "Swap the drawn card into your scene", onClick: enterPickMode });
      addBtn("Ditch it", { title: "Play the drawn card straight onto the pile", onClick: doDitch });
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

  /* --------------------------- decision modals --------------------------- */

  // Only action cards pop the drawn-card question (use a power or keep it);
  // the Kingpin choice pops as a modal too. Plain value cards keep the normal
  // drag-to-hand or drag-to-pile flow beneath the table. Modals are rebuilt
  // only when the question itself changes, never on a plain repaint of the
  // table underneath.
  function currentDecision() {
    if (!game || startOpen) return null;
    if (online && (online.actionPending || online.openingOpen)) return null;

    if (game.phase === "swap" && game.turn === 0 && game.drawn && !pickMode) {
      var card = game.drawn;
      if (!isPowerCard(card)) return null;
      var usable = powerUsable(card);
      return {
        kind: "power",
        card: card,
        usable: usable,
        sig:
          "draw:" +
          game.round +
          ":" +
          E.cid(card) +
          ":" +
          (usable ? "1" : "0"),
      };
    }

    if (
      game.phase === "effect" &&
      game.turn === 0 &&
      game.effect &&
      game.effect.kind === "kingpin" &&
      kingpinMode !== "eliminate"
    ) {
      var canElim = game.players[0].scene.length > 0;
      var canPlant = game.draw.length > 0;
      var plantTargets = [];
      for (var kpOwner = 1; kpOwner < game.players.length; kpOwner++) {
        plantTargets.push({ owner: kpOwner, name: nameOf(kpOwner) });
      }
      return {
        kind: "kingpin",
        canElim: canElim,
        canPlant: canPlant,
        plantTargets: plantTargets,
        sig:
          "kingpin:" +
          game.round +
          ":" +
          (canElim ? "e" : "-") +
          (canPlant ? "p" : "-") +
          ":" +
          plantTargets.length,
      };
    }
    return null;
  }

  function syncDecision() {
    if (decision.node && !decision.node.isConnected) {
      decision.node = null;
      decision.sig = null;
    }
    var info = currentDecision();
    if (!info) {
      if (decision.node) decision.node.remove();
      decision.node = null;
      decision.sig = null;
      return;
    }
    if (decision.node && decision.sig === info.sig) return;
    if (decision.node) decision.node.remove();
    decision.sig = info.sig;
    decision.node = buildDecision(info);
    document.body.appendChild(decision.node);
  }

  function decisionBtn(label, primary, onClick, disabled) {
    var b = h("button", {
      class: "btn " + (primary ? "btn--primary" : "btn--ghost"),
      type: "button",
      text: label,
    });
    if (disabled) b.disabled = true;
    b.addEventListener("click", onClick || function () {});
    return b;
  }

  function keepDrawn() {
    if (busy) return;
    enterPickMode();
  }

  function buildDecision(info) {
    var wrap = h("div", {
      class: "modal pg-choice",
      id: "decision-modal",
      role: "dialog",
      "aria-modal": "true",
    });
    var card = h("div", { class: "modal__card pg-choice__card" });
    var acts = h("div", { class: "pg-choice__actions" });

    if (info.kind === "power") {
      var art = h("div", { class: "pg-choice__art", "aria-hidden": "true" });
      art.appendChild(cardEl(info.card, { faceDown: false, size: "lg" }));
      card.appendChild(art);
      card.appendChild(h("h2", { text: "You drew " + cardLabel(info.card) }));
      var body = h("p");
      var action = ACTION_FOR[info.card.kind];
      if (info.usable) {
        body.textContent =
          "Play its " +
          action +
          " action now, or keep it as a " +
          pointsOf(info.card) +
          "-point card in your scene.";
        acts.appendChild(
          decisionBtn(USE_FOR[info.card.kind], true, function () {
            if (busy) return;
            useDrawnPower();
          })
        );
        acts.appendChild(decisionBtn("Keep it", false, keepDrawn));
      } else {
        body.textContent =
          "No legal target for its " +
          action +
          " action right now. Keep it as a " +
          pointsOf(info.card) +
          "-point card in your scene.";
        acts.appendChild(decisionBtn("Keep it", true, keepDrawn));
      }
      card.appendChild(body);
    } else {
      card.appendChild(h("h2", { text: "Kingpin" }));
      var kp = h("p");
      if (!info.canElim && !info.canPlant) {
        kp.textContent =
          "Nothing on the table to eliminate or plant \u2014 the effect ends.";
        acts.appendChild(
          decisionBtn("Continue", true, function () {
            if (busy) return;
            finishEffect();
          })
        );
      } else {
        kp.textContent =
          "Eliminate one of your own cards for good, or plant the top draw card face down on " +
          (info.plantTargets.length === 1 ? info.plantTargets[0].name : "an opponent") +
          ".";
        acts.appendChild(
          decisionBtn(
            "Eliminate mine",
            true,
            function () {
              if (busy) return;
              kingpinMode = "eliminate";
              render();
              toast("Choose one of your own cards to eliminate.");
            },
            !info.canElim
          )
        );
        info.plantTargets.forEach(function (target) {
          acts.appendChild(
            decisionBtn(
              "Plant on " + target.name,
              false,
              function () {
                if (busy) return;
                plantOn(target.owner);
              },
              !info.canPlant
            )
          );
        });
      }
      card.appendChild(kp);
    }

    card.appendChild(acts);
    wrap.appendChild(card);
    return wrap;
  }

  function paintEffectActions(hint) {
    var eff = game.effect;
    if (!eff) {
      hint.textContent = "";
      return;
    }
    var total = faceDownTotal();

    if (eff.kind === "kingpin") {
      if (kingpinMode === "eliminate") {
        hint.innerHTML = "Click one of your own cards to eliminate it for good.";
        addBtn("Cancel", { onClick: resetPick });
        return;
      }

      // The eliminate-or-plant question is a modal now.
      hint.textContent =
        online && online.actionPending ? "Sending your choice\u2026" : "Choose in the pop-up.";
      return;
    }

    if (eff.kind === "peek") {
      if (!total) {
        hint.innerHTML = "No face-down cards to peek at.";
        addBtn("Continue", { primary: true, onClick: finishEffect });
        return;
      }
      hint.innerHTML =
        "Click <strong>any</strong> face-down card \u2014 yours or another player's \u2014 to flip it and look.";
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
        : "Click <strong>any two</strong> face-down cards on the table \u2014 yours or another player's.";
      if (selection) addBtn("Clear pick", { onClick: resetPick });
      addBtn("Skip swap", { onClick: finishEffect });
    }
  }

  function opponentExpanded(owner) {
    if (Object.prototype.hasOwnProperty.call(tableUi.opponentOpen, owner)) {
      return !!tableUi.opponentOpen[owner];
    }
    if (isNarrowScreen()) {
      // On phones the strips start collapsed, except while a card must be
      // picked off the table (a race slap or an effect target).
      return !!(game && (game.phase === "race" || game.phase === "effect"));
    }
    return true;
  }

  function toggleOpponent(owner) {
    if (!isNarrowScreen()) return;
    tableUi.opponentOpen[owner] = !opponentExpanded(owner);
    render();
  }

  function buildOpponent(owner, dealing) {
    var p = game.players[owner];
    var active = game.turn === owner && game.phase !== "over";
    var expanded = opponentExpanded(owner);
    var seat = h("div", {
      class:
        "pg-seat pg-opponent" +
        (active ? " is-active" : "") +
        (expanded ? " is-expanded" : ""),
      "data-owner": String(owner),
    });
    var head = h("button", {
      class: "pg-opponent__head",
      type: "button",
      "aria-expanded": expanded ? "true" : "false",
      "aria-label": "Show or hide " + nameOf(owner) + "'s cards",
    });
    head.appendChild(h("span", { class: "seat-avatar", text: initialsOf(nameOf(owner)) }));
    var who = h("div", { class: "pg-opponent__who" });
    who.appendChild(h("div", { class: "seat-name", text: nameOf(owner) }));
    var subText =
      game.phase === "over"
        ? "revealed"
        : p.scene.length +
          " card" +
          (p.scene.length === 1 ? "" : "s") +
          (game.turn === owner ? (online ? " \u00b7 their move" : " \u00b7 thinking") : "");
    who.appendChild(h("div", { class: "seat-sub", text: subText }));
    head.appendChild(who);
    var mini = h("span", { class: "pg-opponent__mini", "aria-hidden": "true" });
    for (var m = 0; m < p.scene.length; m++) mini.appendChild(h("i", { class: "pg-mini-back" }));
    head.appendChild(mini);
    var total = h("div", { class: "seat-total" });
    total.appendChild(
      h("b", {
        text: String(game.phase === "over" ? game.result.scores[owner] : p.scene.length),
      })
    );
    total.appendChild(h("span", { text: game.phase === "over" ? "points" : "cards" }));
    head.appendChild(total);
    head.addEventListener("click", function () {
      toggleOpponent(owner);
    });
    seat.appendChild(head);
    var scene = h("div", { class: "pg-scene pg-opponent__scene" });
    seat.appendChild(scene);
    paintScene(scene, owner, dealing);
    return seat;
  }

  function paintOpponents(dealing) {
    el.opponents.innerHTML = "";
    var n = game.players.length;
    el.opponents.dataset.count = String(Math.max(1, n - 1));
    for (var owner = 1; owner < n; owner++) {
      el.opponents.appendChild(buildOpponent(owner, dealing));
    }
  }

  function render() {
    if (!game) return;
    var dealing = dealPending;
    dealPending = false;
    paintOpponents(dealing);
    paintScene(el.youScene, 0, dealing);
    paintTotals();
    paintPiles();
    paintDrawn();
    paintBanner();
    paintNotes();
    paintLog();
    paintActions();
    syncDecision();

    el.youSeat.classList.toggle("is-active", game.turn === 0 && game.phase !== "over");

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
    if (!online) syncSoloActivity();
    paintActivityMarks();
  }

  // Ring the slots an opponent just peeked at or swapped between. Only slots
  // are marked; the cards stay face down until their owner looks at them.
  var activityMark = null;
  var activityTimer = null;
  var soloActivitySeq = 0;

  function paintActivityMarks() {
    document.querySelectorAll(".pc.is-activity").forEach(function (node) {
      node.classList.remove("is-activity", "is-activity--peek", "is-activity--swap");
    });
    if (!activityMark) return;
    var act = activityMark;
    if (act.kind === "peek") {
      var one = cardNode(act.owner, act.index);
      if (one) one.classList.add("is-activity", "is-activity--peek");
    } else if (act.kind === "swap" && act.a && act.b) {
      [act.a, act.b].forEach(function (pos) {
        var node = cardNode(pos.owner, pos.index);
        if (node) node.classList.add("is-activity", "is-activity--swap");
      });
    }
  }

  function syncSoloActivity() {
    var act = game && game.activity;
    if (!act || typeof act.seq !== "number" || act.seq <= soloActivitySeq) return;
    soloActivitySeq = act.seq;
    if (act.by !== 0) showActivityMark(act);
    else clearActivityMark();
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
    var dist = Math.sqrt(dx * dx + dy * dy);
    // Short hops land quickly; long throws get a little more air, capped so
    // the table never waits on a card.
    var duration = opts.throw
      ? Math.round(Math.max(320, Math.min(400, 300 + dist * 0.12)))
      : Math.round(Math.max(240, Math.min(380, 200 + dist * 0.2)));

    // A throw tumbles end over end onto the play pile; a swap arcs neatly.
    // Both land flat (rotate 0) so the handoff to the card on the table is seamless.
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
              ") rotate(-14deg)",
            offset: 0.45,
          },
          {
            transform:
              "translate3d(" +
              dx * 0.94 +
              "px," +
              (dy * 0.94 - 8) +
              "px,0) scale(" +
              (scale * 1.04) +
              ") rotate(8deg)",
            offset: 0.82,
          },
          {
            transform: "translate3d(" + dx + "px," + dy + "px,0) scale(" + scale + ") rotate(0deg)",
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
      duration: duration,
      easing: "cubic-bezier(0.22, 1, 0.36, 1)",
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
    }, 600);
  }

  /* -------------------------------- dragging -------------------------------- */

  var drag = null;
  var dragFrame = 0;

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

    // Keep the touch (and its pointer events) on the card even if the finger
    // slides off it, and stop iOS from offering a selection or callout.
    if (node.setPointerCapture) {
      try {
        node.setPointerCapture(e.pointerId);
      } catch (err) {}
    }
    if (e.cancelable) e.preventDefault();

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
    // Follow the finger 1:1 and tilt slightly with horizontal travel, like a
    // card held between two fingers.
    var tilt = Math.max(-8, Math.min(8, dx * 0.06));
    drag.ghost.style.transform =
      "translate3d(" + dx + "px," + dy + "px,0) rotate(" + tilt.toFixed(2) + "deg) scale(1.04)";
  }

  function updateDropTarget() {
    if (!drag) return;
    var under = document.elementFromPoint(drag.x, drag.y);
    var hand = null;
    var pile = null;

    if (under && under.closest) {
      var pc = under.closest(".pc");
      if (pc && pc.dataset.zone === "scene" && pc.dataset.owner === "0") hand = pc;
      if (el.playSlot && el.playSlot.contains(under)) pile = el.playSlot;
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

  function paintDrag() {
    dragFrame = 0;
    if (!drag) return;
    updateDragGhost();
    updateDropTarget();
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

    if (e.cancelable) e.preventDefault();
    // Coalesce moves into one layout read + transform per frame; doing the
    // elementFromPoint hit test on every raw pointermove is what made dragging
    // feel sticky on phones.
    if (!dragFrame) dragFrame = window.requestAnimationFrame(paintDrag);
  }

  function onDragEnd(e) {
    if (!drag || e.pointerId !== drag.id) return;
    drag.x = e.clientX;
    drag.y = e.clientY;
    if (drag.active) {
      // A coalesced frame may not have run yet; settle the ghost and drop
      // target here so a quick release still lands where the finger is.
      if (dragFrame) {
        window.cancelAnimationFrame(dragFrame);
        dragFrame = 0;
      }
      updateDragGhost();
      updateDropTarget();
    }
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
    if (dragFrame) {
      window.cancelAnimationFrame(dragFrame);
      dragFrame = 0;
    }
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
    if (online) {
      onlineSend({ type: "effectEnd" }, function () {
        E.effectEnd(game);
      });
      return;
    }
    kingpinMode = null;
    selection = null;
    E.effectEnd(game);
    render();
    scheduleAdvance(520);
  }

  function skipToSwap() {
    if (busy || !game || game.phase !== "effect" || !game.effect) return;
    if (online) {
      selection = null;
      onlineSend({ type: "effectPeekDone" }, function () {
        E.effectPeekDone(game);
      });
      return;
    }
    E.effectPeekDone(game);
    selection = null;
    render();
  }

  function plantOn(targetOwner) {
    if (busy || !game || game.phase !== "effect" || !game.effect || game.effect.kind !== "kingpin") return;
    var target = targetOwner >= 1 && targetOwner < game.players.length ? targetOwner : 1;
    if (online) {
      onlineSend({ type: "plant", target: target }, function () {
        var r = E.kingpinDrop(game, target);
        E.effectEnd(game);
        return r;
      });
      return;
    }
    var drawRect = rectOf("#draw-btn .pc");
    var before = game.players[target].scene.length;
    var drop = E.kingpinDrop(game, target);
    E.effectEnd(game);
    render();
    if (drop.ok) {
      flyCard(drop.card, drawRect, sceneRect(target, before), { faceUp: false });
      toast("A card lands face down in " + nameOf(target) + "'s scene.");
    }
    scheduleAdvance(760);
  }

  function doDraw(from) {
    if (busy || !game) return;
    if (game.phase !== "draw" || game.turn !== 0) return;

    if (online) {
      pickMode = false;
      onlineSend({ type: "draw", from: from === "play" ? "play" : "draw" });
      return;
    }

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
    toast(
      (res.refilled ? "Draw pile refilled from the play pile. " : "") +
        "You drew " +
        cardLabel(res.card) +
        "."
    );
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
      { duration: 280, easing: "cubic-bezier(0.22, 1, 0.36, 1)" }
    );
  }

  function humanSwap(index, fromRect, force) {
    if (busy || !game || game.phase !== "swap" || game.turn !== 0) return;
    if (!pickMode && !force) return;
    if (!game.players[0].scene[index] || !game.drawn) return;

    if (online) {
      pickMode = false;
      var sent = onlineSend({ type: "swap", index: index }, function () {
        return E.swap(game, index);
      });
      if (sent && sent.local && !sent.local.ok && sent.local.reason === "rat-locked") {
        pickMode = true;
        toast("The Rat has to stay \u2014 pick another card.");
        render();
        flashScene(0, index);
      }
      return;
    }

    var slotRect = sceneRect(0, index);
    var slotCard = game.players[0].scene[index].card;
    var drawnCard = game.drawn;
    var sourceRect = fromRect || drawnRect();

    var res = E.swap(game, index);
    // The Rat can't leave the scene. The attempt marks it known and logs it,
    // then the player is still picking a slot to replace.
    if (!res.ok) {
      if (res.reason === "rat-locked") {
        pickMode = true;
        render();
        toast("The Rat has to stay \u2014 pick another card.");
        flashScene(0, index);
      } else {
        render();
      }
      return;
    }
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

    if (online) {
      pickMode = false;
      onlineSend({ type: "discard" }, function () {
        return E.discard(game);
      });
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
      if (online) {
        onlineSend({ type: "give", index: index }, function () {
          return E.give(game, 0, index);
        });
        return;
      }
      var node = cardNode(0, index);
      var fromRect = node ? node.getBoundingClientRect() : null;
      var card = game.players[0].scene[index].card;
      var r = E.give(game, 0, index);
      if (!r.ok) return;
      render();
      var giveTo = r.to != null ? r.to : game.players.length > 1 ? 1 : 0;
      flyCard(
        card,
        fromRect,
        sceneRect(giveTo, Math.max(0, game.players[giveTo].scene.length - 1)),
        { faceUp: false }
      );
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

    if (online) {
      if (eff.kind === "kingpin") {
        if (kingpinMode !== "eliminate" || owner !== 0) return;
        kingpinMode = null;
        onlineSend({ type: "eliminate", index: index }, function () {
          var r = E.eliminate(game, 0, 0, index);
          E.effectEnd(game);
          return r;
        });
        return;
      }
      if (eff.kind === "peek" || (eff.kind === "vendetta" && eff.step === "peek")) {
        // The card only turns up when the server says which one it was.
        onlineSend({ type: "peek", owner: owner, index: index });
        return;
      }
      if (!selection) {
        selection = [{ owner: owner, index: index }];
        render();
        return;
      }
      if (selection[0].owner === owner && selection[0].index === index) {
        selection = null;
        render();
        return;
      }
      var firstPick = selection[0];
      var secondPick = { owner: owner, index: index };
      selection = null;
      onlineSend(
        {
          type: "effectSwap",
          a: { owner: firstPick.owner, index: firstPick.index },
          b: { owner: secondPick.owner, index: secondPick.index },
        },
        function () {
          var r = E.effectSwap(game, firstPick, secondPick);
          E.effectEnd(game);
          return r;
        }
      );
      return;
    }

    if (eff.kind === "kingpin") {
      if (kingpinMode !== "eliminate" || owner !== 0) return;
      var goneNode = cardNode(0, index);
      var goneRect = goneNode ? goneNode.getBoundingClientRect() : null;
      var goneCard = game.players[0].scene[index] ? game.players[0].scene[index].card : null;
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
    if (online) {
      onlineSend({ type: "knock" }, function () {
        return E.knock(game);
      });
      return;
    }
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
    if (online) {
      if (busy || online.actionPending) return;
      var targetEntry =
        game.players[owner] && game.players[owner].scene
          ? game.players[owner].scene[index]
          : null;
      // A known card can be settled on the spot; a gamble on a face-down card
      // waits for the server, which is the only one who knows what it is.
      var knownTarget = !!(targetEntry && targetEntry.card && !targetEntry.card.hidden);
      if (knownTarget) {
        onlineSend({ type: "slam", owner: owner, index: index }, function () {
          return E.slam(game, 0, owner, index);
        });
      } else {
        onlineSend({ type: "slam", owner: owner, index: index });
      }
      return;
    }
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
      toast(
        "Matched! Hand one of yours to " +
          nameOf(game.givePending ? game.givePending.to : 1) +
          "."
      );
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
    if (!game) return;
    // A move may already have ended the hand (an emptied scene wins at once).
    if (game.phase === "over") {
      finishGame();
      return;
    }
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
    if (res.refilled) {
      toast("Draw pile refilled from the play pile.");
    }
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
      // Every card it could swap out is a Rat (or the scene is empty): keep
      // the drawn card and play it straight instead. Knocking isn't legal
      // once the card is in hand.
      if (game.drawn) {
        botNote = "No legal swap \u2014 playing the drawn card instead";
        botDitch();
        return;
      }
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
      // First beat: the peek, so the marked slot can be read before the
      // swap changes the layout. Second beat: the two cards trade places.
      if (pick >= 0) E.peek(game, 1, 0, pick);
      E.effectPeekDone(game);
      botNote = "Vendetta \u2014 peeks first, then swaps two cards";
      render();
      botTimer = setTimeout(function () {
        botTimer = null;
        if (
          !game ||
          game.phase !== "effect" ||
          !game.effect ||
          game.effect.kind !== "vendetta"
        ) {
          busy = false;
          return;
        }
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
        busy = false;
        botNote = "Ending its turn";
        render();
        scheduleAdvance(1050);
      }, 1150);
      return;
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

  /* -------------------------------- online -------------------------------- */

  var ONLINE_KEY = "pigeon.online";

  function apiPost(payload, opts) {
    if (location.protocol === "file:") {
      var offline = new Error("Online play works on the live site.");
      offline.code = "offline";
      return Promise.reject(offline);
    }
    var init = {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
      cache: "no-store",
    };
    if (opts && opts.signal) init.signal = opts.signal;
    return fetch("/api/pigeon", init).then(function (res) {
      return res
        .json()
        .catch(function () {
          return {};
        })
        .then(function (body) {
          if (!res.ok || (body && body.error)) {
            var err = new Error(
              (body && body.message) || "The table didn't answer."
            );
            err.code = body && body.error;
            throw err;
          }
          return body;
        });
    });
  }

  function onlineError(err) {
    var code = err && err.code;
    if (code === "not-found") return "No table with that code.";
    if (code === "full") return "That table is already full.";
    if (code === "bad-code") return "Enter the four-digit code.";
    if (code === "bad-size") return "Choose a table of 2 to 4 players.";
    if (code === "bad-token") return "That room session has expired.";
    if (code === "busy") return "The table is busy \u2014 try again.";
    if (code === "opening") return "Finish your two looks first.";
    if (code === "not-your-turn") return "It's not your turn yet.";
    if (code === "not-host") return "Only the host can start the table.";
    if (code === "not-lobby") return "The table isn't waiting to start.";
    if (code === "not-started") return "Waiting for the host to start the table.";
    if (code === "not-ready") return "The table hasn't been dealt yet.";
    if (code === "race-over") return "Too slow \u2014 the race is over.";
    if (code === "rat-locked") return "The Rat has to stay \u2014 pick another card.";
    if (code === "offline") return "Online play works on the live site.";
    return (err && err.message) || "Couldn't reach the table.";
  }

  function rememberOnline(info) {
    try {
      sessionStorage.setItem(
        ONLINE_KEY,
        JSON.stringify({ code: info.code, token: info.token, seat: info.seat })
      );
    } catch (err) {
      /* a private window may refuse session storage */
    }
  }

  function forgetOnline() {
    try {
      sessionStorage.removeItem(ONLINE_KEY);
    } catch (err) {}
  }

  function beginOnline(info) {
    startOpen = false;
    clearTimers();
    if (onlineRevealTimer) {
      clearTimeout(onlineRevealTimer);
      onlineRevealTimer = null;
    }
    document.querySelectorAll(".pg-peek, .modal").forEach(function (node) {
      node.remove();
    });

    online = {
      code: info.code,
      token: info.token,
      seat: info.seat || 0,
      version: info.version || 0,
      paintedVersion: -1,
      paintedWaitingVersion: -1,
      status: info.status || (info.waiting === false ? "lobby" : "waiting"),
      maxPlayers: info.maxPlayers || 2,
      hostSeat: info.hostSeat || 0,
      seats: info.seats || [],
      rematch: info.rematch || [],
      pollTimer: null,
      pollAbort: null,
      pollSeq: 0,
      actionPending: false,
      openingSeen: false,
      openingOpen: false,
      openingSig: null,
      openingFlipped: {},
      shown: {},
      activitySeq: 0,
    };
    rememberOnline(online);
    clearActivityMark();
    tableUi.opponentOpen = {};

    el.difficulty.hidden = true;
    el.recordBox.hidden = true;
    el.onlineBtn.hidden = true;
    el.room.hidden = false;
    el.roomCode.textContent = online.code;
    document.body.classList.add("is-online");

    game = null;
    reveal = null;
    selection = null;
    kingpinMode = null;
    pickMode = false;
    busy = false;
    botNote = "";
    settled = false;
    dealPending = false;
    drawFlight = null;
    shownEntries = new WeakSet();
    el.actions.innerHTML = "";
    el.actions.appendChild(
      h("div", { class: "pg-hint", text: "Connecting to the table\u2026" })
    );
    schedulePoll(250);
  }

  function leaveOnline(reason) {
    if (!online) return;
    clearPoll();
    if (onlineRevealTimer) {
      clearTimeout(onlineRevealTimer);
      onlineRevealTimer = null;
    }
    if (resultTimer) {
      clearTimeout(resultTimer);
      resultTimer = null;
    }
    forgetOnline();
    clearActivityMark();
    online = null;

    document
      .querySelectorAll(".pg-peek, .modal, #online-modal, #online-opening")
      .forEach(function (node) {
        node.remove();
      });
    el.difficulty.hidden = false;
    el.recordBox.hidden = false;
    el.onlineBtn.hidden = false;
    el.room.hidden = true;
    document.body.classList.remove("is-online");

    reveal = null;
    selection = null;
    kingpinMode = null;
    pickMode = false;
    busy = false;
    settled = false;
    botNote = "";
    tableUi.opponentOpen = {};
    if (reason) toast(reason);
  }

  function endOnline(reason) {
    leaveOnline(reason);
    newGame({ start: true });
  }

  function clearActivityMark() {
    if (activityTimer) {
      clearTimeout(activityTimer);
      activityTimer = null;
    }
    activityMark = null;
    var pill = document.getElementById("activity-callout");
    if (pill) pill.remove();
    document.querySelectorAll(".pc.is-activity").forEach(function (node) {
      node.classList.remove("is-activity", "is-activity--peek", "is-activity--swap");
    });
  }

  // Show where the Pigeon just peeked or swapped for a beat. No card faces
  // travel with this — only positions, matching the log line.
  function showActivityMark(act) {
    if (!act) return;
    clearActivityMark();
    var label = activityLabel(act);
    if (!label) return;
    activityMark = act;
    paintActivityMarks();
    var table = document.getElementById("table");
    if (table) {
      table.appendChild(
        h("div", {
          class: "pg-activity",
          id: "activity-callout",
          role: "status",
          text: label,
        })
      );
    }
    activityTimer = setTimeout(function () {
      activityTimer = null;
      clearActivityMark();
    }, 2500);
  }

  function noteOnlineActivity(prev, view) {
    if (!online || !view) return;
    var act = view.activity || null;
    var seq = act && typeof act.seq === "number" ? act.seq : 0;
    if (!prev || (prev.phase === "over" && view.phase !== "over")) {
      online.activitySeq = seq;
      clearActivityMark();
      return;
    }
    if (view.phase === "over") {
      online.activitySeq = Math.max(online.activitySeq || 0, seq);
      clearActivityMark();
      return;
    }
    if (seq > (online.activitySeq || 0)) {
      online.activitySeq = seq;
      if (act.by !== 0) showActivityMark(act);
      else clearActivityMark();
    }
  }

  function clearPoll() {
    if (!online) return;
    if (online.pollTimer) {
      clearTimeout(online.pollTimer);
      online.pollTimer = null;
    }
    if (online.pollAbort) {
      var abort = online.pollAbort;
      online.pollAbort = null;
      try {
        abort.abort();
      } catch (err) {}
    }
    online.pollSeq = (online.pollSeq || 0) + 1;
  }

  // Park a long-poll for the next change. Clearing first cancels any request
  // already waiting, so a tab only ever has one state request in flight.
  function schedulePoll(ms) {
    if (!online) return;
    clearPoll();
    var session = online;
    var seq = session.pollSeq;
    session.pollTimer = setTimeout(function () {
      pollOnline(seq);
    }, ms);
  }

  var ONLINE_WAIT_MS = 8000;

  function pollOnline(seq) {
    if (!online || seq !== online.pollSeq) return;
    online.pollTimer = null;
    var session = online;
    var ctrl = typeof AbortController === "function" ? new AbortController() : null;
    session.pollAbort = ctrl;
    apiPost(
      {
        op: "state",
        code: session.code,
        token: session.token,
        since: session.version,
        wait: ONLINE_WAIT_MS,
      },
      ctrl ? { signal: ctrl.signal } : null
    )
      .then(function (res) {
        if (!online || online !== session || seq !== session.pollSeq) return;
        session.pollAbort = null;
        // An own move is in flight. Its answer reconciles the table and starts
        // the next long-poll; applying a view now would undo the optimistic
        // move under the player's fingers.
        if (session.actionPending) return;
        applyOnlineResponse(res);
        if (online === session) schedulePoll(res.status === "waiting" ? 200 : 0);
      })
      .catch(function (err) {
        if (!online || online !== session || seq !== session.pollSeq) return;
        session.pollAbort = null;
        if (err && err.name === "AbortError") return;
        if (err && (err.code === "not-found" || err.code === "bad-token")) {
          endOnline("That room has closed.");
          return;
        }
        schedulePoll(1200);
      });
  }

  // Send one move. The optional local `apply` runs straight away so the table
  // answers the player immediately; the server's view then replaces it, or
  // the snapshot comes back if the move is refused.
  function onlineSend(action, apply) {
    if (!online || online.actionPending) return null;
    var session = online;
    session.actionPending = true;
    busy = true;
    var snapshot = null;
    var local = null;
    var applied = false;
    if (typeof apply === "function" && game) {
      snapshot = E.clone(game);
      try {
        local = apply();
        applied = true;
      } catch (err) {
        game = snapshot;
        snapshot = null;
        local = null;
      }
    }
    if (!session.openingOpen) render();
    apiPost({
      op: "action",
      code: session.code,
      token: session.token,
      action: action,
    })
      .then(function (res) {
        if (!online || online !== session) return;
        session.actionPending = false;
        applyOnlineResponse(res, res.meta || null);
        if (online === session) schedulePoll(0);
      })
      .catch(function (err) {
        if (!online || online !== session) return;
        session.actionPending = false;
        if (err && (err.code === "not-found" || err.code === "bad-token")) {
          endOnline("That room has closed.");
          return;
        }
        if (err && err.code === "rat-locked") {
          // The server refused the swap but still remembered the Rat. Put the
          // table back, mark that slot known, and let the player pick again.
          if (snapshot) game = snapshot;
          var idx = action && action.type === "swap" ? action.index : -1;
          if (
            idx >= 0 &&
            game &&
            game.players &&
            game.players[0] &&
            game.players[0].scene[idx]
          ) {
            game.players[0].scene[idx].known[0] = true;
          }
          selection = null;
          kingpinMode = null;
          busy = false;
          pickMode = !!(game && game.phase === "swap" && game.turn === 0 && game.drawn);
          toast("The Rat has to stay \u2014 pick another card.");
          render();
          if (idx >= 0) flashScene(0, idx);
          schedulePoll(0);
          return;
        }
        if (applied && snapshot) game = snapshot;
        pickMode = false;
        busy = false;
        toast(onlineError(err));
        render();
        if (online.openingOpen) syncOnlineOpening();
        schedulePoll(0);
      });
    return { sent: true, local: local };
  }

  function applyOnlineResponse(res, meta) {
    if (!online || !res) return;
    if (res.status === "waiting") {
      // Track the room's version even while waiting; otherwise every poll
      // would be answered at once against the stale version.
      if (typeof res.version === "number" && res.version >= online.version) {
        online.version = res.version;
      }
      online.status = "waiting";
      online.waiting = true;
      if (res.maxPlayers) online.maxPlayers = res.maxPlayers;
      if (res.hostSeat != null) online.hostSeat = res.hostSeat;
      if (res.seats) online.seats = res.seats;
      if (res.rematch) online.rematch = res.rematch;
      if (
        !document.querySelector("#online-modal") ||
        online.paintedWaitingVersion !== res.version
      ) {
        online.paintedWaitingVersion = res.version;
        showWaiting();
      }
      return;
    }
    var prevStatus = online.status;
    online.status = res.status || "playing";
    online.waiting = false;
    if (res.maxPlayers) online.maxPlayers = res.maxPlayers;
    if (res.hostSeat != null) online.hostSeat = res.hostSeat;
    if (res.seats) online.seats = res.seats;
    if (res.rematch) online.rematch = res.rematch;
    if (typeof res.version === "number") {
      if (res.version < online.version) return;
      online.version = res.version;
    }
    closeOnlineModal();
    if (!res.view) return;
    // Polls repeat the same version until someone moves. Repainting the table
    // for those would rebuild every card (and restart the race bar) for no
    // reason, which is what makes phones stutter between moves.
    var freshMeta = meta || res.meta || null;
    if (!freshMeta && res.version === online.paintedVersion && prevStatus === online.status) {
      return;
    }
    online.paintedVersion = res.version;
    applyOnlineView(res.view, freshMeta, prevStatus);
  }

  function applyOnlineView(view, meta, prevStatus) {
    if (!online || !view) return;
    var prev = game;
    var prevPhase = prev && prev.phase;
    game = view;
    if (game.activitySeq == null) {
      game.activitySeq = view.activity && typeof view.activity.seq === "number" ? view.activity.seq : 0;
    }

    if (prevPhase === "over" && view.phase !== "over") {
      settled = false;
      online.activitySeq = 0;
      clearActivityMark();
      online.openingSeen = false;
      online.openingOpen = false;
      online.openingSig = null;
      online.openingFlipped = {};
      online.shown = {};
      online.rematch = [];
      shownEntries = new WeakSet();
      tableUi.opponentOpen = {};
      if (resultTimer) {
        clearTimeout(resultTimer);
        resultTimer = null;
      }
      document.querySelectorAll(".modal").forEach(function (node) {
        node.remove();
      });
    }

    if (online.status === "lobby" && view.phase !== "over") {
      if (!online.openingSeen) {
        online.openingSeen = true;
        online.openingOpen = true;
      }
    } else if (online.status === "playing" || view.phase === "over") {
      online.openingOpen = false;
    }

    if (view.phase !== "swap" || view.turn !== 0 || !view.drawn) pickMode = false;
    if (view.phase !== "effect") {
      selection = null;
      kingpinMode = null;
    } else if (
      prev &&
      prev.effect &&
      view.effect &&
      (prev.effect.kind !== view.effect.kind || prev.effect.step !== view.effect.step)
    ) {
      selection = null;
      if (view.effect.kind !== "kingpin") kingpinMode = null;
    }

    presentOnline(meta, prev, view, prevStatus);
    busy = online.actionPending || !!reveal;
    // The opening modal covers the table; repainting the table beneath it just
    // burns frames (and can flash behind the overlay). The Start button paints
    // the table once when the modal closes.
    syncOnlineOpening();
    if (!online.openingOpen) render();
    noteOnlineActivity(prev, view);

    if (view.phase === "over") finishGame();
  }

  function presentOnline(meta, prev, view, prevStatus) {
    if (!meta) {
      if (prev && prev.phase === "race" && view.phase !== "race") {
        var last = view.log && view.log.length ? view.log[view.log.length - 1].text : "";
        if (!/Matched|Slapped/.test(last)) {
          toast("Nobody slapped it. The witness stays on the pile.");
        }
      } else if (prevStatus === "lobby" && online.status === "playing") {
        toast("The table starts.");
      } else if (prev && prev.phase === "over" && view.phase !== "over") {
        toast("A new hand is dealt.");
      }
      return;
    }

    if (meta.action === "start") {
      toast("You started the table.");
      return;
    }
    if (meta.action === "rematch") {
      toast(meta.dealt ? "A new hand is dealt." : "Ready for a rematch.");
      return;
    }

    if (meta.action === "draw") {
      if (view.turn === 0 && view.drawn && !view.drawn.hidden) {
        drawFlight = { card: view.drawn, from: null };
        setTimeout(function () {
          if (drawFlight && drawFlight.card === view.drawn) drawFlight = null;
        }, 600);
        if (meta.card) {
          toast(
            (meta.refilled ? "Draw pile refilled from the play pile. " : "") +
              "You drew " +
              cardLabel(meta.card) +
              "."
          );
        }
      }
      return;
    }
    if (meta.action === "discard") {
      if (meta.event === "rat") {
        toast("The Rat runs straight home \u2014 it's in your scene now.");
      } else if (meta.event === "effect" && meta.card) {
        toast("You played " + cardLabel(meta.card) + ".");
      }
      return;
    }
    if (meta.action === "swap") {
      if (meta.event === "dead" && meta.card) {
        toast(cardLabel(meta.card) + " is a dead card on the pile \u2014 no action.");
      } else if (meta.event === "rat" && meta.card) {
        toast("The Rat runs home \u2014 you keep " + cardLabel(meta.card) + ".");
      }
      return;
    }
    if (meta.action === "slam") {
      if (meta.event === "wrong") {
        toast(
          meta.penalty
            ? "Wrong card \u2014 penalty card added to your scene."
            : "Wrong card \u2014 the draw pile is empty, so no penalty card."
        );
      } else if (meta.event === "give") {
        var giveName = game.givePending ? nameOf(game.givePending.to) : "them";
        toast("Matched! Hand one of yours to " + giveName + ".");
      } else {
        toast("Matched.");
      }
      return;
    }
    if (meta.action === "give") {
      toast("Card handed over.");
      return;
    }
    if (meta.action === "peek") {
      reveal = { owner: meta.owner, index: meta.index };
      busy = true;
      toast("You peeked at " + cardLabel(meta.card) + ".");
      if (onlineRevealTimer) clearTimeout(onlineRevealTimer);
      onlineRevealTimer = setTimeout(function () {
        onlineRevealTimer = null;
        reveal = null;
        busy = false;
        if (online) onlineSend({ type: "effectPeekDone" });
      }, 1400);
      return;
    }
    if (meta.action === "effectSwap") {
      toast("Two cards change places.");
      return;
    }
    if (meta.action === "eliminate") {
      toast("Eliminated" + (meta.card ? " " + cardLabel(meta.card) : "") + ".");
      return;
    }
    if (meta.action === "plant") {
      var plantTarget = meta.target != null ? meta.target : 1;
      toast("A card lands face down in " + nameOf(plantTarget) + "'s scene.");
      return;
    }
    if (meta.action === "knock") {
      toast("You knock. One last turn each.");
    }
  }

  function onlineOpeningNode() {
    return document.getElementById("online-opening");
  }

  // A poll can carry the same opening as the last one. Repainting the modal for
  // an unchanged view would swap out the card nodes under the player's cursor
  // and cut short a flip, so only rebuild it when the player's own looks or
  // known cards actually moved. Other seats' progress is patched in place.
  function onlineOpeningSignature() {
    var mine = game.players && game.players[0] ? game.players[0].scene : [];
    var known = "";
    for (var i = 0; i < mine.length; i++) {
      known += mine[i].known && mine[i].known[0] ? "1" : "0";
    }
    return (game.openingLeft || 0) + ":" + known + ":" + (online.seat === online.hostSeat ? "h" : "g");
  }

  function onlineOpeningLefts() {
    if (game.openingLefts) return game.openingLefts;
    return [game.openingLeft || 0, game.openingOpponentLeft || 0];
  }

  function onlineHostName() {
    var seats = online.seats || [];
    for (var i = 0; i < seats.length; i++) {
      if (seats[i] && seats[i].isHost && seats[i].name) return seats[i].name;
    }
    return "the host";
  }

  function onlineOpeningCountText() {
    var lefts = onlineOpeningLefts();
    var left = lefts[0] || 0;
    var others = lefts.slice(1).filter(function (value) {
      return value > 0;
    }).length;
    if (left > 0) return left + " look" + (left === 1 ? "" : "s") + " left";
    if (others > 0) {
      return "Waiting for " + others + " other" + (others === 1 ? "" : "s") + " to finish looking\u2026";
    }
    return "Everyone has looked";
  }

  function updateOnlineOpening(node) {
    if (!node || !online || !game) return;
    var lefts = onlineOpeningLefts();
    var left = lefts[0] || 0;
    var othersLeft = lefts.slice(1).reduce(function (sum, value) {
      return sum + value;
    }, 0);
    var isHost = online.seat === online.hostSeat;

    var count = node.querySelector(".pg-peek__count");
    if (count) {
      count.textContent = onlineOpeningCountText();
      count.classList.toggle("is-done", left === 0);
    }

    var seatsBox = node.querySelector(".pg-peek__seats");
    if (seatsBox) {
      seatsBox.innerHTML = "";
      game.players.forEach(function (player, owner) {
        var seatLeft = lefts[owner] || 0;
        var seatActual = player.seat != null ? player.seat : owner;
        var hostHere = seatActual === online.hostSeat;
        var row = h("div", {
          class:
            "pg-peek__seat" +
            (owner === 0 ? " is-you" : "") +
            (hostHere ? " is-host" : "") +
            (seatLeft <= 0 ? " is-ready" : ""),
        });
        row.appendChild(
          h("b", {
            text:
              (owner === 0 ? "You" : nameOf(owner)) +
              (hostHere ? " \u00b7 host" : ""),
          })
        );
        row.appendChild(
          h("span", {
            text: seatLeft > 0
              ? seatLeft + " look" + (seatLeft === 1 ? "" : "s") + " left"
              : "Ready",
          })
        );
        seatsBox.appendChild(row);
      });
    }

    var start = node.querySelector(".pg-peek__start");
    if (start) {
      start.hidden = !isHost;
      start.disabled = left > 0 || othersLeft > 0 || !!online.actionPending;
    }

    var hint = node.querySelector(".pg-peek__hint");
    if (hint) {
      if (left > 0) {
        hint.textContent = "Click a face-down card to spend a look \u2014 you can't take it back.";
      } else if (!isHost) {
        hint.textContent = "Waiting for " + onlineHostName() + " to start the table.";
      } else if (othersLeft > 0) {
        hint.textContent = "Waiting for the others to finish their looks.";
      } else {
        hint.textContent = "Everyone has looked. Start the table when you're ready.";
      }
    }
  }

  function syncOnlineOpening() {
    if (!online || !game) return;
    if (online.status !== "lobby" || game.phase === "over") {
      var stale = onlineOpeningNode();
      if (stale) stale.remove();
      online.openingOpen = false;
      online.openingSig = null;
      return;
    }
    if (!online.openingOpen) {
      online.openingSig = null;
      return;
    }
    var node = onlineOpeningNode();
    var sig = onlineOpeningSignature();
    if (sig === online.openingSig && node) {
      updateOnlineOpening(node);
      return;
    }
    online.openingSig = sig;
    renderOnlineOpening();
  }

  function renderOnlineOpening() {
    var existing = onlineOpeningNode();
    var firstOpen = !existing;
    if (existing) existing.remove();
    if (!online || !game) return;

    var left = game.openingLeft || 0;
    var isHost = online.seat === online.hostSeat;
    var wrap = h("div", {
      class: "pg-peek" + (firstOpen ? " is-entering" : ""),
      id: "online-opening",
    });
    var card = h("div", { class: "pg-peek__card" });
    card.appendChild(
      h("h2", { text: left > 0 ? "Choose two looks" : "Looks locked in" })
    );
    card.appendChild(
      h("p", {
        text:
          left > 0
            ? "Four cards, face down. Flip any two to memorise them \u2014 everyone is choosing at the same time."
            : "Your looks are spent. The cards stay face up here until the host starts the table.",
      })
    );

    var grid = h("div", { class: "pg-peek__grid" });
    game.players[0].scene.forEach(function (entry, index) {
      var seen = !!entry.known[0];
      // Only animate a card the first time it turns face up; rebuilding the
      // modal for the second look (or another seat's status) must not re-flip
      // a card the player already saw.
      var seenKey = "open:" + index + ":" + (entry.card.hidden ? "h" : E.cid(entry.card));
      var firstReveal = seen && !online.openingFlipped[seenKey];
      if (seen) online.openingFlipped[seenKey] = true;
      var node = cardEl(entry.card, {
        faceDown: !seen,
        flipIn: firstReveal,
        flipDelay: 30 + index * 40,
        clickable: !seen && left > 0,
        owner: 0,
        index: index,
        zone: "opening",
        onClick: function () {
          if (!online || online.actionPending || (game.openingLeft || 0) <= 0) return;
          onlineSend({ type: "openingPeek", index: index });
        },
      });
      grid.appendChild(node);
    });

    var count = h("div", {
      class: "pg-peek__count" + (left === 0 ? " is-done" : ""),
      text: onlineOpeningCountText(),
    });
    var seatsBox = h("div", { class: "pg-peek__seats", "aria-live": "polite" });

    var acts = h("div", { class: "pg-peek__actions" });
    var start = h("button", {
      class: "btn btn--primary pg-peek__start",
      type: "button",
      text: "Start the table",
    });
    start.addEventListener("click", function () {
      if (!online || online.actionPending || online.seat !== online.hostSeat) return;
      var lefts = onlineOpeningLefts();
      for (var i = 0; i < lefts.length; i++) {
        if (lefts[i] > 0) return;
      }
      start.disabled = true;
      onlineSend({ type: "start" });
    });
    acts.appendChild(start);

    var hint = h("div", { class: "pg-peek__hint" });
    card.appendChild(grid);
    card.appendChild(count);
    card.appendChild(seatsBox);
    card.appendChild(acts);
    card.appendChild(hint);
    wrap.appendChild(card);
    document.body.appendChild(wrap);
    updateOnlineOpening(wrap);
  }

  function removeOnlineModal() {
    var node = document.getElementById("online-modal");
    if (node) node.remove();
  }

  function closeOnlineModal() {
    removeOnlineModal();
  }

  function copyCode(code, button) {
    function done() {
      if (!button || !button.isConnected) return;
      var label = button.textContent;
      button.textContent = "Copied";
      setTimeout(function () {
        if (button.isConnected) button.textContent = label;
      }, 1500);
    }
    function fallback() {
      var area = h("textarea", { class: "pg-copy-fallback" });
      area.value = code;
      document.body.appendChild(area);
      area.select();
      try {
        document.execCommand("copy");
      } catch (err) {}
      area.remove();
      done();
    }
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(code).then(done).catch(fallback);
    } else {
      fallback();
    }
  }

  function showWaiting() {
    if (!online) return;
    removeOnlineModal();
    var code = online.code;
    var max = online.maxPlayers || 2;
    var seats = online.seats || [];
    var filled = seats.filter(function (s) {
      return s && s.filled;
    }).length;
    if (!filled) filled = 1;

    var wrap = h("div", { class: "modal pg-online", id: "online-modal" });
    var card = h("div", { class: "modal__card pg-online__card" });
    card.appendChild(h("h2", { text: "Room ready" }));
    card.appendChild(
      h("p", {
        text:
          max > 2
            ? "Share this four-digit code with friends. The table deals when all " +
              max +
              " seats are filled."
            : "Share this four-digit code with a friend. The table deals the moment they join.",
      })
    );

    var digits = h("div", { class: "pg-waiting__code", "aria-label": "Room code " + code });
    code.split("").forEach(function (digit) {
      digits.appendChild(h("span", { text: digit }));
    });
    card.appendChild(digits);

    var list = h("div", { class: "pg-seat-list" });
    for (var i = 0; i < max; i++) {
      var s = seats[i];
      var occupied = !!(s && s.filled);
      var row = h("div", { class: "pg-seat-list__row" + (occupied ? " is-filled" : "") });
      row.appendChild(
        h("span", {
          class: "seat-avatar",
          text: occupied ? initialsOf(s.name) : String(i + 1),
        })
      );
      row.appendChild(
        h("b", {
          text: occupied
            ? s.name + (s.isHost ? " \u00b7 host" : "") + (s.isYou ? " \u00b7 you" : "")
            : "Waiting for a player\u2026",
        })
      );
      row.appendChild(
        h("span", { class: "pg-seat-list__tag", text: occupied ? "Seated" : "Open" })
      );
      list.appendChild(row);
    }
    card.appendChild(list);

    var status = h("div", { class: "pg-waiting__status" });
    status.appendChild(
      h("span", { text: filled + " of " + max + " seats filled" })
    );
    var dots = h("span", { class: "pg-thinking", "aria-hidden": "true" });
    dots.appendChild(h("i", {}));
    dots.appendChild(h("i", {}));
    dots.appendChild(h("i", {}));
    status.appendChild(dots);
    card.appendChild(status);

    var acts = h("div", { class: "pg-online__actions" });
    var copy = h("button", { class: "btn btn--primary", type: "button", text: "Copy code" });
    copy.addEventListener("click", function () {
      copyCode(code, copy);
    });
    var cancel = h("button", { class: "btn btn--ghost", type: "button", text: "Cancel" });
    cancel.addEventListener("click", closeOnlineRoom);
    acts.appendChild(copy);
    acts.appendChild(cancel);
    card.appendChild(acts);

    wrap.appendChild(card);
    document.body.appendChild(wrap);
  }

  // The first thing on the page: pick a bot table or a room. The table behind
  // is already dealt so the choice sits over a real scene rather than a blank
  // page, but the solo opening looks only start once the bot game is picked.
  function showStart() {
    if (online) return;
    startOpen = true;
    document.querySelectorAll(".pg-peek, .modal").forEach(function (n) {
      n.remove();
    });

    var wrap = h("div", { class: "modal pg-online pg-start", id: "start-modal" });
    var card = h("div", { class: "modal__card pg-online__card pg-start__card" });
    card.appendChild(h("h2", { text: "Stool Pigeon" }));
    card.appendChild(
      h("p", {
        text:
          "Four cards each, two looks, lowest total escapes the law. Play the Pigeon or open a table with friends.",
      })
    );

    var computer = h("button", {
      class: "btn btn--primary pg-online__create",
      type: "button",
      text: "Play the computer",
    });
    computer.addEventListener("click", function () {
      if (online) return;
      startOpen = false;
      wrap.remove();
      render();
      showOpening();
    });

    var friend = h("button", {
      class: "btn btn--ghost pg-start__online",
      type: "button",
      text: "Play a friend",
    });
    friend.addEventListener("click", function () {
      if (online) return;
      wrap.remove();
      showOnlineMenu({ fromStart: true });
    });

    var hint = h("div", {
      class: "pg-start__hint",
      text:
        "A friend needs the four-digit room code. Tables seat 2 or 4 players; the Pigeon is always ready on its own.",
    });

    card.appendChild(computer);
    card.appendChild(friend);
    card.appendChild(hint);
    wrap.appendChild(card);
    document.body.appendChild(wrap);
  }

  function rememberName(value) {
    save.pigeon = save.pigeon || {};
    save.pigeon.name = String(value || "").trim().slice(0, 16);
    G.Storage.save(save);
  }

  function showOnlineMenu(opts) {
    opts = opts || {};
    removeOnlineModal();
    var wrap = h("div", { class: "modal pg-online", id: "online-modal" });
    var card = h("div", { class: "modal__card pg-online__card" });
    card.appendChild(h("h2", { text: "Play a friend" }));
    card.appendChild(
      h("p", {
        text:
          "Create a room and share the four-digit code, or join with a code someone sent you.",
      })
    );

    var nameInput = h("input", {
      class: "pg-online__input pg-online__name",
      type: "text",
      maxlength: "16",
      placeholder: "Your name",
      autocomplete: "nickname",
      "aria-label": "Your name",
    });
    nameInput.value = (save.pigeon && save.pigeon.name) || "";

    var chosenSize = 4;
    var sizeButtons = [];
    var sizes = h("div", {
      class: "pg-online__sizes",
      role: "group",
      "aria-label": "Table size",
    });
    [2, 4].forEach(function (size) {
      var b = h("button", {
        class: "pg-online__size" + (size === chosenSize ? " is-active" : ""),
        type: "button",
        "aria-pressed": size === chosenSize ? "true" : "false",
        text: size + " players",
      });
      b.addEventListener("click", function () {
        chosenSize = size;
        sizeButtons.forEach(function (btn) {
          var on = btn.dataset.size === String(size);
          btn.classList.toggle("is-active", on);
          btn.setAttribute("aria-pressed", on ? "true" : "false");
        });
      });
      b.dataset.size = String(size);
      sizeButtons.push(b);
      sizes.appendChild(b);
    });

    var err = h("div", { class: "pg-online__error", role: "alert" });
    var create = h("button", {
      class: "btn btn--primary pg-online__create",
      type: "button",
      text: "Create a room",
    });
    var input = h("input", {
      class: "pg-online__input pg-online__code",
      type: "text",
      inputmode: "numeric",
      pattern: "[0-9]*",
      maxlength: "4",
      placeholder: "0000",
      autocomplete: "off",
      "aria-label": "Four-digit room code",
    });
    input.addEventListener("input", function () {
      var clean = input.value.replace(/[^0-9]/g, "").slice(0, 4);
      if (input.value !== clean) input.value = clean;
    });
    var join = h("button", { class: "btn btn--ghost", type: "button", text: "Join room" });
    var row = h("div", { class: "pg-online__join" }, input, join);
    var working = false;

    create.addEventListener("click", function () {
      if (working) return;
      working = true;
      create.disabled = true;
      err.textContent = "";
      rememberName(nameInput.value);
      apiPost({ op: "create", size: chosenSize, name: nameInput.value })
        .then(function (res) {
          if (!res || !res.code || !res.token) throw new Error("Couldn't open a room.");
          removeOnlineModal();
          beginOnline({
            code: res.code,
            token: res.token,
            seat: res.seat || 0,
            version: res.version,
            status: res.status,
            maxPlayers: res.maxPlayers,
            hostSeat: res.hostSeat,
            seats: res.seats,
            rematch: res.rematch,
            waiting: res.status === "waiting",
          });
          showWaiting();
        })
        .catch(function (e) {
          working = false;
          create.disabled = false;
          err.textContent = onlineError(e);
        });
    });

    function joinRoom() {
      var code = input.value.replace(/[^0-9]/g, "");
      if (code.length !== 4) {
        err.textContent = "Enter the four-digit code.";
        input.focus();
        return;
      }
      if (working) return;
      working = true;
      join.disabled = true;
      err.textContent = "";
      rememberName(nameInput.value);
      apiPost({ op: "join", code: code, name: nameInput.value })
        .then(function (res) {
          if (!res || !res.token) throw new Error("Couldn't join that room.");
          removeOnlineModal();
          beginOnline({
            code: res.code,
            token: res.token,
            seat: res.seat,
            version: res.version,
            status: res.status,
            maxPlayers: res.maxPlayers,
            hostSeat: res.hostSeat,
            seats: res.seats,
            rematch: res.rematch,
            waiting: res.status === "waiting",
          });
          applyOnlineResponse(res);
        })
        .catch(function (e) {
          working = false;
          join.disabled = false;
          err.textContent = onlineError(e);
        });
    }
    join.addEventListener("click", joinRoom);
    input.addEventListener("keydown", function (e) {
      if (e.key === "Enter") {
        e.preventDefault();
        joinRoom();
      }
    });

    var cancel = h("button", {
      class: "btn btn--ghost pg-online__cancel",
      type: "button",
      text: opts.fromStart ? "Cancel" : "Back to the Pigeon",
    });
    cancel.addEventListener("click", function () {
      removeOnlineModal();
      if (opts.fromStart) showStart();
    });

    var nameField = h(
      "label",
      { class: "pg-online__field" },
      h("span", { class: "pg-online__label", text: "Your name" }),
      nameInput
    );
    var sizeField = h(
      "div",
      { class: "pg-online__field" },
      h("span", { class: "pg-online__label", text: "Table size" }),
      sizes
    );

    card.appendChild(nameField);
    card.appendChild(sizeField);
    card.appendChild(create);
    card.appendChild(h("div", { class: "pg-online__or", text: "or" }));
    card.appendChild(row);
    card.appendChild(err);
    card.appendChild(cancel);
    wrap.appendChild(card);
    wrap.addEventListener("click", function (e) {
      if (e.target !== wrap) return;
      wrap.remove();
      if (opts.fromStart) showStart();
    });
    document.body.appendChild(wrap);
    setTimeout(function () {
      (nameInput.value ? input : nameInput).focus();
    }, 60);
  }

  function restoreOnline() {
    var raw = null;
    try {
      raw = sessionStorage.getItem(ONLINE_KEY);
    } catch (err) {
      raw = null;
    }
    if (!raw) return false;
    var saved = null;
    try {
      saved = JSON.parse(raw);
    } catch (err) {
      return false;
    }
    if (!saved || !saved.code || !saved.token) return false;
    beginOnline({
      code: saved.code,
      token: saved.token,
      seat: saved.seat,
      version: 0,
      waiting: true,
    });
    return true;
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
    if (game.result.reason === "empty") {
      var emptyWinner = game.result.winner;
      toast(
        emptyWinner === 0
          ? "Scene emptied \u2014 you win on the spot!"
          : emptyWinner != null
          ? online
            ? nameOf(emptyWinner) + "'s scene is empty \u2014 they win on the spot."
            : "The Pigeon's scene is empty \u2014 it wins on the spot."
          : "An empty scene ends the hand."
      );
    }

    // online hands are between people: they don't touch the solo record
    if (!online) {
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
    }

    render();
    resultTimer = setTimeout(showResult, 760);
  }

  function showResult() {
    resultTimer = null;
    if (!game || !game.result) return;
    var existing = document.querySelector(".modal");
    if (existing) existing.remove();

    var res = game.result;
    var title =
      res.winner === 0
        ? "You win"
        : res.winner != null
        ? nameOf(res.winner) + " wins"
        : "Nobody wins";
    var line;
    if (res.reason === "empty") {
      if (res.winner === 0) {
        line = "An empty scene wins at once \u2014 your scene was cleared.";
      } else if (res.winner != null) {
        line =
          !online && res.winner === 1
            ? "An empty scene wins at once \u2014 the Pigeon's scene was cleared."
            : "An empty scene wins at once \u2014 " + nameOf(res.winner) + "'s scene was cleared.";
      } else {
        line = "An empty scene wins at once.";
      }
    } else {
      line =
        res.winner == null
          ? "Scores were level on points and cards, so the hand is dead."
          : res.tiebreak
          ? "Level on points \u2014 fewest cards broke the tie."
          : "Lowest total takes the hand.";
    }

    var wrap = h("div", { class: "modal" });
    var card = h("div", { class: "modal__card pg-result" });
    card.appendChild(h("h2", { text: title }));
    card.appendChild(h("p", { text: line }));

    var order =
      res.ranking && res.ranking.length
        ? res.ranking.slice()
        : game.players.map(function (_, i) {
            return i;
          });
    order.forEach(function (owner, rank) {
      var row = h("div", {
        class: "modal__row" + (owner === res.winner ? " is-winner" : ""),
      });
      row.appendChild(
        h("span", { text: rank + 1 + ". " + (owner === 0 ? "You" : nameOf(owner)) })
      );
      row.appendChild(
        h("b", {
          text:
            res.scores[owner] +
            (res.scores[owner] === 1 ? " pt" : " pts") +
            " \u00b7 " +
            res.counts[owner] +
            (res.counts[owner] === 1 ? " card" : " cards"),
        })
      );
      card.appendChild(row);
    });

    var acts = h("div", { class: "modal__actions" });
    var again = h("button", { class: "btn btn--primary", type: "button", text: "Deal again" });
    if (online && online.rematch && online.rematch[online.seat]) {
      again.disabled = true;
      again.textContent = "Waiting for others";
    }
    again.addEventListener("click", function () {
      if (again.disabled) return;
      wrap.remove();
      if (online) onlineSend({ type: "rematch" });
      else newGame();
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

    var wrap = h("div", { class: "pg-peek is-entering" });
    var card = h("div", { class: "pg-peek__card" });
    card.appendChild(h("h2", { text: "Choose two looks" }));
    card.appendChild(
      h("p", {
        text:
          "Four cards, face down, in a 2\u00d72. Flip any two to memorise them \u2014 once flipped they stay put, and those are your only looks. When you start, every card goes back face down.",
      })
    );

    var grid = h("div", { class: "pg-peek__grid" });
    var nodes = [];
    var count = h("div", { class: "pg-peek__count" });

    var start = h("button", { class: "btn btn--primary", type: "button", text: "Start the table" });
    start.disabled = true;

    function looksLeft() {
      return game.openingLeft || 0;
    }

    function refresh() {
      var left = looksLeft();
      count.textContent =
        left === 0 ? "Two looks locked in" : left + " look" + (left === 1 ? "" : "s") + " left";
      count.classList.toggle("is-done", left === 0);
      start.disabled = left !== 0;
      nodes.forEach(function (node, index) {
        var locked = !!game.players[0].scene[index].known[0];
        node.classList.toggle("is-clickable", !locked && left > 0);
      });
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
        // A flipped card stays flipped: no putting it back to free up a look.
        if (game.players[0].scene[index].known[0]) return;
        if (looksLeft() <= 0) return;
        var peeked = E.openingPeek(game, index);
        if (!peeked.ok) return;
        node.classList.add("is-faceup");
        refresh();
      });
      nodes.push(node);
      grid.appendChild(node);
    });

    start.addEventListener("click", function () {
      if (looksLeft() !== 0) return;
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
        text: "Pick any two cards to look at. Once flipped they stay face up \u2014 you can't put one back or look at another.",
      })
    );
    wrap.appendChild(card);
    document.body.appendChild(wrap);
    refresh();
  }

  function newGame(opts) {
    if (online) return;
    opts = opts || {};
    startOpen = !!opts.start;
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
    soloActivitySeq = 0;
    clearActivityMark();
    tableUi.opponentOpen = {};

    game = E.create({ rng: rng, first: 0 });
    save.pigeon = save.pigeon || {};
    save.pigeon.difficulty = tier;
    G.Storage.save(save);

    dealPending = !opts.start;
    render();
    if (opts.start) showStart();
    else showOpening();
  }

  /* ------------------------------ confirmations ------------------------------ */

  function closeConfirm() {
    var node = document.getElementById("confirm-modal");
    if (node) node.remove();
    document.removeEventListener("keydown", onConfirmKey);
  }

  function onConfirmKey(e) {
    if (e.key === "Escape") closeConfirm();
  }

  function openConfirm(opts) {
    closeConfirm();
    var wrap = h("div", {
      class: "modal pg-confirm",
      id: "confirm-modal",
      role: "dialog",
      "aria-modal": "true",
    });
    var card = h("div", { class: "modal__card pg-choice__card" });
    card.appendChild(h("h2", { text: opts.title }));
    card.appendChild(h("p", { text: opts.body }));
    var acts = h("div", { class: "pg-choice__actions" });
    var end = h("button", {
      class: "btn btn--danger",
      type: "button",
      text: opts.confirmLabel || "End game",
    });
    var keep = h("button", {
      class: "btn btn--ghost",
      type: "button",
      text: opts.cancelLabel || "Keep playing",
    });
    end.addEventListener("click", function () {
      closeConfirm();
      if (opts.onConfirm) opts.onConfirm();
    });
    keep.addEventListener("click", function () {
      closeConfirm();
      if (opts.onCancel) opts.onCancel();
    });
    acts.appendChild(end);
    acts.appendChild(keep);
    card.appendChild(acts);
    wrap.appendChild(card);
    wrap.addEventListener("click", function (e) {
      if (e.target === wrap) closeConfirm();
    });
    document.body.appendChild(wrap);
    document.addEventListener("keydown", onConfirmKey);
    keep.focus();
  }

  function askNewGame() {
    if (online) {
      openConfirm({
        title: "Leave the table and start a new game?",
        body:
          online.maxPlayers > 2
            ? "The other players will lose this table."
            : "Your opponent will lose this table.",
        onConfirm: closeOnlineRoom,
      });
      return;
    }
    openConfirm({
      title: "Start a new game?",
      body: "Current hand will be lost.",
      onConfirm: function () {
        newGame();
      },
    });
  }

  /* -------------------------------- start-up -------------------------------- */

  G.UI.segmented(el.difficulty, TIERS, tier, function (key) {
    if (online) return;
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

  el.onlineBtn.addEventListener("click", function () {
    if (location.protocol === "file:") {
      toast("Online play works on the live site.");
      return;
    }
    if (online) return;
    showOnlineMenu();
  });

  function closeOnlineRoom() {
    if (!online) return;
    var session = online;
    leaveOnline();
    apiPost({ op: "leave", code: session.code, token: session.token }).catch(function () {});
    newGame({ start: true });
  }

  el.onlineLeave.addEventListener("click", function () {
    if (online) askNewGame();
  });

  el.newGame.addEventListener("click", askNewGame);

  var lastNarrow = isNarrowScreen();
  window.addEventListener("resize", function () {
    var narrow = isNarrowScreen();
    if (narrow === lastNarrow) return;
    lastNarrow = narrow;
    tableUi.opponentOpen = {};
    if (game && !(online && online.openingOpen)) render();
  });

  if (!restoreOnline()) newGame({ start: true });
})();
