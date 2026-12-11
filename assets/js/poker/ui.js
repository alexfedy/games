(function () {
  "use strict";

  var G = window.Games;
  var h = G.DOM.h;

  var state = G.Storage.load();
  var rng = G.RNG.create(G.RNG.seedFrom());
  var session = null;
  var hand = null;
  var equity = null;
  var busy = false;
  var raiseTo = 0;
  var turnKey = "";
  var boardKey = "";
  var startStack = 0;
  var fastBot = !!state.settings.fastBot;

  var el = {
    wallet: document.getElementById("wallet-value"),
    heroStack: document.getElementById("hero-stack"),
    botStack: document.getElementById("bot-stack"),
    heroCards: document.getElementById("hero-cards"),
    botCards: document.getElementById("bot-cards"),
    botThinking: document.getElementById("bot-thinking"),
    board: document.getElementById("board"),
    pot: document.getElementById("pot"),
    street: document.getElementById("street-label"),
    streetHint: document.getElementById("street-hint"),
    actions: document.getElementById("action-bar"),
    banner: document.getElementById("banner"),
    winPct: document.getElementById("win-pct"),
    tiePct: document.getElementById("tie-pct"),
    winBar: document.getElementById("win-bar"),
    tieBar: document.getElementById("tie-bar"),
    eqDot: document.getElementById("eq-dot"),
    eqNote: document.getElementById("eq-note"),
    metaPot: document.getElementById("meta-pot"),
    metaCall: document.getElementById("meta-call"),
    oppStyle: document.getElementById("opp-style"),
    oppBlurb: document.getElementById("opp-blurb"),
    history: document.getElementById("history"),
    botAction: document.getElementById("bot-action"),
    handChart: document.getElementById("hand-chart"),
    chartDetail: document.getElementById("chart-detail"),
  };

  var botBubbleTimer = null;
  var botBubbleHideTimer = null;
  var lastBotLogSig = "";

  function hideBotAction() {
    if (botBubbleTimer) clearTimeout(botBubbleTimer);
    if (botBubbleHideTimer) clearTimeout(botBubbleHideTimer);
    botBubbleTimer = null;
    botBubbleHideTimer = null;
    el.botAction.classList.remove("bot-action--hide");
    el.botAction.hidden = true;
  }

  function showBotAction(text) {
    if (botBubbleTimer) clearTimeout(botBubbleTimer);
    if (botBubbleHideTimer) clearTimeout(botBubbleHideTimer);
    el.botAction.textContent = text;
    el.botAction.hidden = false;
    el.botAction.classList.remove("bot-action--hide");
    void el.botAction.offsetWidth;
    el.botAction.style.animation = "none";
    void el.botAction.offsetWidth;
    el.botAction.style.animation = "";
    botBubbleTimer = setTimeout(function () {
      el.botAction.classList.add("bot-action--hide");
      botBubbleHideTimer = setTimeout(function () {
        el.botAction.hidden = true;
        el.botAction.classList.remove("bot-action--hide");
      }, 320);
    }, 1900);
  }

  function actionText(e) {
    if (e.action === "raise") return "Raises to " + G.Money.format(e.to);
    if (e.action === "bet") return "Bets " + G.Money.format(e.to);
    if (e.action === "call") return "Calls " + G.Money.format(e.amount);
    if (e.action === "check") return "Checks";
    if (e.action === "fold") return "Folds";
    return e.action;
  }

  function save() {
    state.poker.difficulty = session ? session.difficulty : state.poker.difficulty;
    state.settings.fastBot = fastBot;
    if (session) {
      state.poker.stack = session.stacks.hero;
      state.poker.botStack = session.stacks.bot;
    }
    G.Storage.save(state);
  }

  function seat() {
    if (state.poker.seated) {
      if (state.poker.stack >= 20) return true;
      state.wallet += state.poker.stack;
      state.poker.stack = 0;
      state.poker.seated = false;
    }
    var buyIn = Math.min(1000, state.wallet);
    if (buyIn < 100) return false;
    state.wallet -= buyIn;
    state.poker.stack = buyIn;
    state.poker.seated = true;
    G.Storage.save(state);
    return true;
  }

  function boot() {
    if (!seat()) {
      outOfChips();
      return;
    }
    if (!G.Difficulty.poker[state.poker.difficulty]) {
      state.poker.difficulty = "medium";
    }
    session = G.Poker.Engine.createSession({
      stack: state.poker.stack,
      botStack: state.poker.botStack || 1000,
      difficulty: state.poker.difficulty,
    });
    if (session.stacks.bot < 20) session.stacks.bot = 1000;
    if (G.Poker.Chart && el.handChart) G.Poker.Chart.build(el.handChart);
    renderDifficulty();
    syncChrome();
    newHand();
  }

  function renderDifficulty() {
    var host = document.getElementById("difficulty");
    G.UI.segmented(
      host,
      G.Difficulty.list("poker").map(function (p) {
        return { key: p.key, label: p.label, title: p.blurb };
      }),
      session.difficulty,
      function (key) {
        session.difficulty = key;
        state.poker.difficulty = key;
        G.Storage.save(state);
        renderOpponent();
        setActions();
      }
    );
  }

  function renderOpponent() {
    var p = G.Difficulty.poker[session.difficulty];
    el.oppStyle.textContent = p.label;
    el.oppBlurb.textContent = p.blurb;
  }

  function syncChrome() {
    el.wallet.textContent = G.Money.format(session.stacks.hero);
    el.heroStack.textContent = G.Money.format(session.stacks.hero);
    el.botStack.textContent = G.Money.format(session.stacks.bot);
  }

  function cardsKey() {
    if (!hand) return "";
    return hand.board.map(G.Cards.label).join(",") + "|" + hand.street;
  }

  /* ---------- hand flow ---------- */

  function newHand() {
    if (busy) return;
    if (hand && !hand.over) return;
    if (session.stacks.hero < 20) {
      if (!rebuy()) {
        outOfChips();
        return;
      }
    }
    if (session.stacks.bot < 20) session.stacks.bot = 1000;

    startStack = session.stacks.hero;
    hand = G.Poker.Engine.startHand(session, rng);
    boardKey = cardsKey();
    turnKey = "";
    lastBotLogSig = "";
    hideBotAction();
    hideBanner();
    syncChrome();
    render();
    updateEquity();
    maybeBot();
  }

  function rebuy() {
    var amount = Math.min(1000, state.wallet);
    if (amount < 20) return false;
    state.wallet -= amount;
    session.stacks.hero += amount;
    save();
    return true;
  }

  async function maybeBot() {
    if (!hand || hand.over || hand.toAct !== "bot") return;

    busy = true;
    el.botThinking.classList.remove("hidden");
    setActions();

    var profile = G.Difficulty.poker[session.difficulty];
    var wait = fastBot
      ? 90
      : profile.think[0] + rng.int(profile.think[1] - profile.think[0]);
    await G.DOM.sleep(wait);

    if (!hand || hand.over || hand.toAct !== "bot") {
      busy = false;
      el.botThinking.classList.add("hidden");
      setActions();
      return;
    }

    var view = G.Poker.Engine.botView(hand, session.difficulty);
    var decision;
    try {
      decision = G.Poker.Bot.decide(view, profile, rng);
      G.Poker.Engine.act(hand, "bot", decision.action, decision.amount);
    } catch (err) {
      if (window.console) console.warn("bot fallback", err);
      var legal = G.Poker.Engine.legal(hand);
      G.Poker.Engine.act(hand, "bot", legal.canCheck ? "check" : "fold");
    }

    busy = false;
    el.botThinking.classList.add("hidden");
    afterAction();
  }

  function heroAct(action, amount) {
    if (!hand || hand.over || hand.toAct !== "hero" || busy) return;
    try {
      G.Poker.Engine.act(hand, "hero", action, amount);
    } catch (err) {
      if (window.console) console.warn(err);
      return;
    }
    afterAction();
  }

  function afterAction() {
    syncChrome();
    render();

    if (hand.over) {
      finishHand();
      return;
    }

    var key = cardsKey();
    if (key !== boardKey) {
      boardKey = key;
      updateEquity();
    }

    if (hand.toAct === "bot") maybeBot();
  }

  function finishHand() {
    if (equity) {
      equity.cancel();
      equity = null;
    }

    var delta = session.stacks.hero - startStack;
    var r = hand.result;

    state.poker.hands++;
    if (r.winner === "hero") state.poker.wins++;
    state.poker.net += delta;
    if (r.winner === "hero" && r.pot > state.poker.biggest) state.poker.biggest = r.pot;
    save();

    renderBanner(r, delta);
    render();
    syncChrome();

    if (r.type === "showdown") {
      var exact = G.Poker.Equity.river(hand.hole.hero, hand.board);
      if (exact) {
        paintEquity(exact);
        el.eqNote.textContent = "Exact: all 990 opponent hands on this board.";
      }
    } else {
      paintEquity(null);
    }
  }

  function renderBanner(r, delta) {
    var win = r.winner === "hero";
    var tie = r.winner === "tie";
    var cls = tie ? "" : win ? "banner--win" : "banner--lose";

    var title;
    var sub;

    if (tie) {
      title = "Split pot · " + G.Money.format(r.pot);
      sub = r.type === "showdown" ? "Both players: " + r.heroName : "Tie";
    } else if (win) {
      title = "You win " + G.Money.format(r.pot);
      sub =
        r.type === "fold"
          ? "Bot folded"
          : r.heroName + " beats " + r.botName;
    } else {
      title = "Bot wins " + G.Money.format(r.pot);
      sub = r.type === "fold" ? "You folded" : r.botName + " beats " + r.heroName;
    }

    var net = (delta >= 0 ? "+" : "\u2212") + G.Money.format(Math.abs(delta));
    el.banner.className = "banner " + cls;
    el.banner.innerHTML = "";
    el.banner.appendChild(h("strong", { text: title }));
    el.banner.appendChild(
      h("span", { text: sub + " · " + net + " this hand" })
    );
    el.banner.hidden = false;
  }

  function hideBanner() {
    el.banner.hidden = true;
  }

  /* ---------- equity ---------- */

  function updateEquity() {
    if (equity) {
      equity.cancel();
      equity = null;
    }
    if (!hand || hand.over) return;

    el.eqNote.textContent = "Against a random hand, 20,000 runouts.";
    el.eqDot.classList.add("eq-live--busy");
    equity = G.Poker.Equity.start({
      hole: hand.hole.hero,
      board: hand.board,
      sims: 20000,
      chunk: 2500,
      onUpdate: function (res) {
        paintEquity(res);
      },
      onDone: function () {
        el.eqDot.classList.remove("eq-live--busy");
      },
    });
  }

  function paintWinColor(pct) {
    var big = el.winPct.parentNode;
    var good = typeof pct === "number" && pct >= 55;
    var bad = typeof pct === "number" && pct <= 45;
    big.classList.toggle("prob--good", good);
    big.classList.toggle("prob--bad", bad);
    el.winBar.classList.toggle("bar__fill--good", good);
    el.winBar.classList.toggle("bar__fill--bad", bad);
  }

  function paintEquity(res) {
    if (!res) {
      el.winPct.textContent = "—";
      el.tiePct.textContent = "—";
      el.winBar.style.width = "0%";
      el.tieBar.style.width = "0%";
      paintWinColor(null);
      return;
    }
    var win = res.win * 100;
    var tie = res.tie * 100;
    el.winPct.textContent = win.toFixed(1);
    el.tiePct.textContent = tie.toFixed(1) + "%";
    el.winBar.style.width = win + "%";
    el.tieBar.style.width = tie + "%";
    paintWinColor(win);
    if (res.done) {
      el.eqNote.textContent =
        "Against a random hand, " + G.Money.format(res.sims) + " runouts.";
    }
  }

  /* ---------- render ---------- */

  function render() {
    syncChrome();
    renderBoard();
    renderSeats();
    renderMeta();
    renderHistory();
    renderOpponent();
    setActions();
  }

  function renderBoard() {
    var cards = hand ? hand.board : [];
    G.CardUI.sync(el.board, cards.map(G.Cards.label).join(","), function (host) {
      cards.forEach(function (c, i) {
        host.appendChild(G.CardUI.card(c, { delay: i * 75 }));
      });
      for (var i = cards.length; i < 5; i++) host.appendChild(G.CardUI.empty());
    });

    if (!hand) {
      el.street.textContent = "Pre-flop";
      el.streetHint.textContent = "Pre-flop";
      el.pot.innerHTML = "Pot <b>0</b>";
      return;
    }

    var names = { preflop: "Pre-flop", flop: "Flop", turn: "Turn", river: "River" };
    el.street.textContent = hand.over ? (hand.result.type === "showdown" ? "Showdown" : "Hand over") : names[hand.street];
    el.streetHint.textContent = names[hand.street] || "Showdown";
    el.pot.innerHTML = "Pot <b>" + G.Money.format(hand.pot) + "</b>";
  }

  function renderSeats() {
    var reveal = !!(hand && hand.over && hand.result.type === "showdown");
    var id = hand ? hand.id : "none";

    G.CardUI.sync(el.heroCards, id + "|hero", function (host) {
      if (hand) {
        hand.hole.hero.forEach(function (c, i) {
          host.appendChild(G.CardUI.card(c, { delay: i * 85 }));
        });
      } else {
        host.appendChild(G.CardUI.empty());
        host.appendChild(G.CardUI.empty());
      }
    });

    G.CardUI.sync(el.botCards, id + "|bot|" + (reveal ? "up" : "down"), function (host) {
      if (!hand) return;
      hand.hole.bot.forEach(function (c, i) {
        host.appendChild(
          reveal
            ? G.CardUI.card(c, { delay: i * 85 })
            : G.CardUI.card(null, { back: true, delay: i * 85 })
        );
      });
    });

    if (G.Poker.Chart && el.handChart) {
      G.Poker.Chart.highlight(el.handChart, el.chartDetail, hand ? hand.hole.hero : null);
    }

    var heroSeat = el.heroCards.closest ? el.heroCards.closest(".seat") : null;
    var botSeat = el.botCards.closest ? el.botCards.closest(".seat") : null;
    if (heroSeat) heroSeat.classList.toggle("seat--turn", !!(hand && !hand.over && hand.toAct === "hero"));
    if (botSeat) botSeat.classList.toggle("seat--turn", !!(hand && !hand.over && hand.toAct === "bot"));
  }

  function renderMeta() {
    if (!hand) {
      el.metaPot.textContent = "0";
      el.metaCall.textContent = "0";
      return;
    }
    el.metaPot.textContent = G.Money.format(hand.pot);
    var legal = G.Poker.Engine.legal(hand);
    el.metaCall.textContent =
      hand.toAct === "hero" ? G.Money.format(legal.toCall) : "—";
  }

  function logStreetName(street) {
    return { preflop: "Pre-flop", flop: "Flop", turn: "Turn", river: "River" }[street] || street;
  }

  function renderHistory() {
    el.history.innerHTML = "";
    if (!hand || !hand.log.length) {
      el.history.appendChild(h("span", { class: "history__empty", text: "No action yet." }));
      return;
    }

    var street = "";
    hand.log.forEach(function (e) {
      if (e.street && e.street !== street) {
        street = e.street;
        el.history.appendChild(
          h("div", { class: "history__item history__item--street", text: logStreetName(street) })
        );
      }
      var who = e.who === "hero" ? "You" : "Bot";
      var verb = e.action;
      if (e.action === "raise") verb = "raise to " + G.Money.format(e.to);
      else if (e.action === "bet") verb = "bet " + G.Money.format(e.to);
      else if (e.action === "call") verb = "call " + G.Money.format(e.amount);
      else if (e.action === "check") verb = "check";
      else if (e.action === "fold") verb = "fold";

      var item = h("div", { class: "history__item" });
      item.appendChild(h("b", { text: who }));
      item.appendChild(h("span", { text: verb }));
      el.history.appendChild(item);
    });

    el.history.scrollTop = el.history.scrollHeight;

    if (hand) {
      for (var i = hand.log.length - 1; i >= 0; i--) {
        if (hand.log[i].who === "bot") {
          var sig = hand.id + ":" + i + ":" + hand.log[i].action + ":" + (hand.log[i].to || "") + ":" + (hand.log[i].amount || "");
          if (sig !== lastBotLogSig) {
            lastBotLogSig = sig;
            showBotAction(actionText(hand.log[i]));
          }
          break;
        }
      }
    }
  }

  function defaultRaise(legal) {
    if (!legal.canRaise) return legal.maxRaiseTo;
    var base = Math.max(hand.pot * 0.66, legal.minRaiseTo);
    var target = Math.round(base / 5) * 5;
    return G.Money.clamp(target, legal.minRaiseTo, legal.maxRaiseTo);
  }

  function setActions() {
    el.actions.innerHTML = "";

    if (!hand) {
      el.actions.appendChild(
        h(
          "button",
          {
            class: "btn btn--primary btn--block",
            type: "button",
            text: "Deal",
            onClick: newHand,
          }
        )
      );
      return;
    }

    if (hand.over) {
      var next = h("button", {
        class: "btn btn--primary btn--block",
        type: "button",
        text: "Next hand",
        onClick: newHand,
      });
      next.disabled = busy;
      el.actions.appendChild(next);
      return;
    }

    if (busy || hand.toAct === "bot") {
      el.actions.appendChild(
        h(
          "div",
          { class: "turn-status" },
          h("span", { class: "dot dot--idle" }),
          "Bot is thinking"
        )
      );
      return;
    }

    var legal = G.Poker.Engine.legal(hand);
    var key = hand.id + ":" + hand.log.length;
    if (key !== turnKey) {
      turnKey = key;
      raiseTo = defaultRaise(legal);
    }
    raiseTo = G.Money.clamp(raiseTo, legal.minRaiseTo, legal.maxRaiseTo);

    var box = h("div", { class: "raise-box" });

    if (legal.canRaise) {
      var slider = h("input", {
        class: "slider",
        type: "range",
        min: legal.minRaiseTo,
        max: legal.maxRaiseTo,
        step: 5,
        value: raiseTo,
        "aria-label": "Raise amount",
      });

      var readout = h(
        "div",
        { class: "raise-readout" },
        h("small", { text: hand.currentBet ? "Raise to" : "Bet" }),
        h("span", { id: "raise-value", text: G.Money.format(raiseTo) })
      );

      function paintSlider() {
        var pct = ((raiseTo - legal.minRaiseTo) / Math.max(1, legal.maxRaiseTo - legal.minRaiseTo)) * 100;
        slider.style.setProperty("--fill", pct + "%");
        readout.querySelector("span").textContent = G.Money.format(raiseTo);
        el.actions.querySelector(".btn--raise").textContent =
          (hand.currentBet ? "Raise to " : "Bet ") + G.Money.format(raiseTo);
      }

      slider.addEventListener("input", function () {
        raiseTo = Number(slider.value);
        paintSlider();
      });

      var presets = h("div", { class: "presets" });
      [
        { label: "\u00bd pot", frac: 0.5 },
        { label: "\u00be pot", frac: 0.75 },
        { label: "Pot", frac: 1 },
      ].forEach(function (p) {
        presets.appendChild(
          h("button", {
            class: "preset",
            type: "button",
            text: p.label,
            onClick: function () {
              var target = hand.currentBet + Math.round((hand.pot * p.frac) / 5) * 5;
              raiseTo = G.Money.clamp(target, legal.minRaiseTo, legal.maxRaiseTo);
              slider.value = raiseTo;
              paintSlider();
            },
          })
        );
      });
      presets.appendChild(
        h("button", {
          class: "preset",
          type: "button",
          text: "All-in",
          onClick: function () {
            raiseTo = legal.maxRaiseTo;
            slider.value = raiseTo;
            paintSlider();
          },
        })
      );

      var left = h("div", {}, presets, slider);
      box.appendChild(left);
      box.appendChild(readout);

      el.actions.appendChild(box);
    }

    var row = h("div", { class: "actions" });

    var fold = h("button", {
      class: "btn btn--ghost",
      type: "button",
      text: "Fold",
      onClick: function () {
        heroAct("fold");
      },
    });

    var callLabel = legal.canCheck
      ? "Check"
      : legal.callCost >= session.stacks.hero
      ? "Call all-in " + G.Money.format(legal.callCost)
      : "Call " + G.Money.format(legal.callCost);

    var call = h("button", {
      class: "btn",
      type: "button",
      text: callLabel,
      onClick: function () {
        heroAct(legal.canCheck ? "check" : "call");
      },
    });
    call.disabled = !legal.canCheck && !legal.canCall;

    var raise = h("button", {
      class: "btn btn--raise",
      type: "button",
      text: (hand.currentBet ? "Raise to " : "Bet ") + G.Money.format(raiseTo),
      onClick: function () {
        heroAct(hand.currentBet ? "raise" : "bet", raiseTo);
      },
    });
    raise.disabled = !legal.canRaise;

    row.appendChild(fold);
    row.appendChild(call);
    row.appendChild(raise);
    el.actions.appendChild(row);

    var pct = ((raiseTo - legal.minRaiseTo) / Math.max(1, legal.maxRaiseTo - legal.minRaiseTo)) * 100;
    var sliderEl = el.actions.querySelector(".slider");
    if (sliderEl) sliderEl.style.setProperty("--fill", pct + "%");
  }

  /* ---------- chrome ---------- */

  function outOfChips() {
    G.UI.menu({
      title: "Out of chips",
      rows: [
        {
          title: "Reset bankroll",
          desc: "Restore 5,000 chips and sit back down. Stats are kept.",
          button: "Reset",
          onClick: function () {
            state.wallet = 5000;
            state.poker.stack = 0;
            state.poker.seated = false;
            G.Storage.save(state);
            window.location.reload();
          },
        },
      ],
    });
  }

  document.getElementById("menu-btn").addEventListener("click", function () {
    var rows = [
      {
        title: "Fast bot",
        desc: fastBot ? "Bot acts almost instantly." : "Bot pauses to think.",
        button: fastBot ? "On" : "Off",
        onClick: function () {
          fastBot = !fastBot;
          state.settings.fastBot = fastBot;
          G.Storage.save(state);
        },
      },
    ];

    if (!hand || hand.over) {
      rows.push({
        title: "Leave table",
        desc: "Return your stack to the wallet and go back to the hub.",
        button: "Leave",
        onClick: function () {
          state.wallet += session.stacks.hero;
          state.poker.stack = 0;
          state.poker.seated = false;
          G.Storage.save(state);
          window.location.href = "index.html";
        },
      });
    }

    rows.push({
      title: "Reset everything",
      desc: "Bankroll, stats and settings. Cannot be undone.",
      button: "Erase",
      danger: true,
      onClick: function () {
        G.Storage.reset();
        window.location.reload();
      },
    });

    G.UI.menu({ title: "Options", rows: rows });
  });

  document.addEventListener("keydown", function (e) {
    if (e.target && /input|textarea|select/i.test(e.target.tagName)) return;
    if (e.target && e.target.tagName === "BUTTON" && (e.key === " " || e.key === "Enter")) return;
    if (!hand) {
      if (e.key === " " || e.key === "Enter") {
        e.preventDefault();
        newHand();
      }
      return;
    }
    if (hand.over) {
      if (e.key === " " || e.key === "Enter") {
        e.preventDefault();
        newHand();
      }
      return;
    }
    if (hand.toAct !== "hero" || busy) return;

    var key = e.key.toLowerCase();
    var legal = G.Poker.Engine.legal(hand);
    if (key === "f") heroAct("fold");
    else if (key === "c") heroAct(legal.canCheck ? "check" : "call");
    else if (key === "r" && legal.canRaise) heroAct(hand.currentBet ? "raise" : "bet", raiseTo);
  });

  boot();
})();
