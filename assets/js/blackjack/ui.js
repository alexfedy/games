(function () {
  "use strict";

  var G = window.Games;
  var h = G.DOM.h;
  var Odds = G.Blackjack.Odds;
  var Engine = G.Blackjack.Engine;

  var state = G.Storage.load();
  var rng = G.RNG.create(G.RNG.seedFrom());
  var saved = G.Difficulty.blackjack[state.blackjack.difficulty]
    ? state.blackjack.difficulty
    : "medium";
  state.blackjack.difficulty = saved;
  var profile = G.Difficulty.blackjack[saved];
  var session = Engine.createSession({ bankroll: state.wallet, difficulty: profile.key });

  var bet = Math.min(25, profile.maxBet);
  var hand = null;
  var revealHint = false;
  var recorded = 0;

  var el = {
    wallet: document.getElementById("wallet-value"),
    dealerCards: document.getElementById("dealer-cards"),
    dealerTotal: document.getElementById("dealer-total"),
    dealerUp: document.getElementById("dealer-up"),
    hands: document.getElementById("hands"),
    playerTotal: document.getElementById("player-total"),
    banner: document.getElementById("bj-banner"),
    actions: document.getElementById("bj-actions"),
    shoeFill: document.getElementById("shoe-fill"),
    shoePct: document.getElementById("shoe-pct"),
    winPct: document.getElementById("win-pct"),
    pushPct: document.getElementById("push-pct"),
    losePct: document.getElementById("lose-pct"),
    winBar: document.getElementById("win-bar"),
    pushBar: document.getElementById("push-bar"),
    loseBar: document.getElementById("lose-bar"),
    bustPct: document.getElementById("bust-pct"),
    oddsNote: document.getElementById("odds-note"),
    oddsDot: document.getElementById("odds-dot"),
    metaBet: document.getElementById("meta-bet"),
    metaBankroll: document.getElementById("meta-bankroll"),
    metaLimits: document.getElementById("meta-limits"),
    hintPanel: document.getElementById("hint-panel"),
    sHands: document.getElementById("s-hands"),
    sWl: document.getElementById("s-wl"),
    sNet: document.getElementById("s-net"),
  };

  function clampBet() {
    bet = Math.max(profile.minBet, Math.min(bet, profile.maxBet));
    if (bet > session.bankroll && session.bankroll >= profile.minBet) {
      bet = Math.max(profile.minBet, Math.floor(session.bankroll / 5) * 5);
    }
  }

  function save() {
    state.wallet = session.bankroll;
    state.blackjack.difficulty = session.difficulty;
    G.Storage.save(state);
  }

  function totalText(cards) {
    var st = Odds.handState(cards);
    if (st.bust) return st.total + " bust";
    if (st.soft) return st.base + " / " + st.total;
    return String(st.total);
  }

  function renderDifficulty() {
    G.UI.segmented(
      document.getElementById("difficulty"),
      G.Difficulty.list("blackjack").map(function (p) {
        return { key: p.key, label: p.label, title: p.blurb };
      }),
      session.difficulty,
      function (key) {
        session.difficulty = key;
        profile = G.Difficulty.blackjack[key];
        clampBet();
        save();
        render();
      }
    );
  }

  /* ---------- actions ---------- */

  function deal() {
    if (hand && !hand.over) return;
    if (session.bankroll < profile.minBet) {
      outOfChips();
      return;
    }
    clampBet();
    if (bet > session.bankroll) return;

    hand = Engine.startHand(session, bet, rng);
    revealHint = false;
    if (hand.over) finishHand();
    render();
  }

  function act(kind) {
    if (!hand || hand.over) return;
    try {
      if (kind === "hit") Engine.hit(session, hand, rng);
      else if (kind === "stand") Engine.stand(session, hand);
      else if (kind === "double") Engine.double(session, hand, rng);
      else if (kind === "split") Engine.split(session, hand, rng);
    } catch (err) {
      if (window.console) console.warn(err);
      return;
    }
    if (hand.over) finishHand();
    render();
  }

  function finishHand() {
    if (hand.id === recorded) return;
    recorded = hand.id;

    var s = state.blackjack;
    s.hands++;
    hand.results.forEach(function (r) {
      if (r.result === "win" || r.result === "blackjack") s.wins++;
      else if (r.result === "push") s.pushes++;
      else s.losses++;
    });
    s.net += hand.net;
    if (hand.net > s.biggest) s.biggest = hand.net;
    save();
  }

  /* ---------- render ---------- */

  function render() {
    el.wallet.textContent = G.Money.format(session.bankroll);
    renderDealer();
    renderHands();
    renderBanner();
    paintOdds();
    renderTableMeta();
    renderHint();
    renderActions();
    renderSession();
  }

  function renderDealer() {
    if (!hand) {
      G.CardUI.sync(el.dealerCards, "none", function (host) {
        host.appendChild(G.CardUI.empty());
        host.appendChild(G.CardUI.empty());
      });
      el.dealerTotal.textContent = "—";
      el.dealerUp.textContent = "—";
      return;
    }

    var sig =
      hand.id +
      "|" +
      hand.dealer.cards.map(G.Cards.label).join(",") +
      "|" +
      (hand.dealer.hidden ? "down" : "up");

    G.CardUI.sync(el.dealerCards, sig, function (host) {
      hand.dealer.cards.forEach(function (c, i) {
        var hidden = i === 1 && hand.dealer.hidden;
        var last = i === hand.dealer.cards.length - 1;
        var opts = hand.dealer.hidden
          ? { delay: i * 85 }
          : { animate: last, delay: last ? 0 : 0 };
        host.appendChild(hidden ? G.CardUI.card(null, { back: true, delay: i * 85 }) : G.CardUI.card(c, opts));
      });
    });

    if (hand.dealer.hidden) {
      el.dealerTotal.textContent = "shows " + G.Cards.rankChar(hand.dealer.cards[0].r);
      el.dealerUp.textContent = "Shows " + G.Cards.rankChar(hand.dealer.cards[0].r);
    } else {
      el.dealerTotal.textContent = totalText(hand.dealer.cards);
      el.dealerUp.textContent = "Total " + totalText(hand.dealer.cards);
    }
  }

  function renderHands() {
    el.hands.dataset.count = String(hand ? hand.hands.length : 1);

    if (!hand) {
      G.CardUI.sync(el.hands, "none", function (host) {
        var ghost = h("div", { class: "hand" });
        var ghostCards = h("div", { class: "cards" });
        ghostCards.appendChild(G.CardUI.empty());
        ghostCards.appendChild(G.CardUI.empty());
        ghost.appendChild(ghostCards);
        host.appendChild(ghost);
      });
      el.playerTotal.textContent = "—";
      return;
    }

    var sig =
      hand.id +
      "|" +
      hand.hands
        .map(function (hnd) {
          return (
            hnd.cards.map(G.Cards.label).join(",") +
            ":" +
            hnd.bet +
            ":" +
            (hnd.doubled ? "d" : "") +
            ":" +
            (hnd.result || "") +
            ":" +
            (hnd.done ? "done" : "")
          );
        })
        .join("/");

    G.CardUI.sync(el.hands, sig, function (host) {
      hand.hands.forEach(function (hnd, i) {
        var active = !hand.over && i === hand.active && !hnd.done;
        var box = h("div", {
          class:
            "hand" +
            (active ? " hand--active" : "") +
            (hnd.done && !hand.over ? " hand--done" : ""),
        });

        var cards = h("div", { class: "cards" });
        hnd.cards.forEach(function (c, ci) {
          var lastCard = ci === hnd.cards.length - 1;
          var animate = !hnd.result && (hnd.cards.length === 2 || lastCard);
          cards.appendChild(
            G.CardUI.card(c, { animate: animate, delay: hnd.cards.length === 2 ? ci * 80 + i * 60 : 0 })
          );
        });
        box.appendChild(cards);

        var total = h("div", { class: "hand__total" });
        total.appendChild(h("span", { text: "total " }));
        total.appendChild(h("b", { text: totalText(hnd.cards) }));
        box.appendChild(total);

        box.appendChild(
          h("div", {
            class: "hand__bet",
            text: (hnd.doubled ? "Double · " : "Bet ") + G.Money.format(hnd.bet),
          })
        );

        if (hnd.result) {
          var map = {
            win: { cls: "chip--win", label: "Win" },
            blackjack: { cls: "chip--bj", label: "Blackjack" },
            push: { cls: "chip--push", label: "Push" },
            lose: { cls: "chip--lose", label: "Lose" },
          };
          var m = map[hnd.result] || map.lose;
          box.appendChild(h("span", { class: "hand__result chip " + m.cls, text: m.label }));
        }

        host.appendChild(box);
      });
    });

    if (hand) {
      Array.prototype.forEach.call(el.hands.children, function (box, i) {
        var hnd = hand.hands[i];
        if (!hnd) return;
        box.classList.toggle("hand--active", !hand.over && i === hand.active && !hnd.done);
        box.classList.toggle("hand--done", !!(hnd.done && !hand.over));
      });
    }

    var activeHand = hand.hands[hand.active] || hand.hands[0];
    el.playerTotal.textContent = totalText(activeHand.cards);
  }

  function renderBanner() {
    el.banner.innerHTML = "";
    if (!hand) {
      el.banner.appendChild(h("span", { class: "muted", text: "Place a bet to start" }));
      return;
    }
    if (!hand.over) return;

    var net = hand.net;
    var title = net > 0 ? "You win" : net < 0 ? "Dealer wins" : "Push";
    var chipCls = net > 0 ? "chip--win" : net < 0 ? "chip--lose" : "chip--push";

    if (hand.results.some(function (r) { return r.result === "blackjack"; })) {
      title = "Blackjack";
      chipCls = "chip--bj";
    } else if (hand.events.indexOf("dealer-blackjack") >= 0) {
      title = "Dealer blackjack";
    }

    el.banner.appendChild(h("span", { text: title }));
    el.banner.appendChild(
      h("span", { class: "chip " + chipCls, text: G.Money.signed(net) })
    );
  }

  function paintOdds() {
    var rows = [
      [el.winPct, el.winBar],
      [el.pushPct, el.pushBar],
      [el.losePct, el.loseBar],
    ];
    function clear() {
      rows.forEach(function (r) {
        r[0].textContent = "—";
        r[1].style.width = "0%";
      });
      el.bustPct.textContent = "—";
      el.bustPct.classList.remove("hot", "safe");
      el.winPct.classList.remove("prob--good", "prob--bad");
      el.oddsDot.classList.add("dot--idle");
    }

    if (!hand || hand.over) {
      clear();
      if (hand) el.oddsNote.textContent = "Hand complete.";
      else el.oddsNote.textContent = "Composition of the live shoe, dealer stands on soft 17.";
      return;
    }

    var active = Engine.activeHand(hand);
    if (!active) {
      clear();
      return;
    }

    var up = Odds.value(hand.dealer.cards[0]);
    var counts = Odds.countsFrom(session.shoe);
    var stand = Odds.standOdds(active.cards, up, counts);
    var bust = Odds.bustOdds(active.cards, counts);

    el.winPct.textContent = (stand.win * 100).toFixed(1) + "%";
    el.pushPct.textContent = (stand.push * 100).toFixed(1) + "%";
    el.losePct.textContent = (stand.lose * 100).toFixed(1) + "%";
    el.winBar.style.width = stand.win * 100 + "%";
    el.pushBar.style.width = stand.push * 100 + "%";
    el.loseBar.style.width = stand.lose * 100 + "%";

    el.winPct.classList.toggle("prob--good", stand.win > stand.lose);
    el.winPct.classList.toggle("prob--bad", stand.lose > stand.win);

    el.bustPct.textContent = (bust * 100).toFixed(1) + "%";
    el.bustPct.classList.toggle("hot", bust > 0.4);
    el.bustPct.classList.toggle("safe", bust < 0.12);
    el.oddsDot.classList.remove("dot--idle");
    el.oddsNote.textContent =
      "Dealer shows " + G.Cards.rankChar(hand.dealer.cards[0].r) + " · " + session.shoe.length + " cards left.";
  }

  function renderTableMeta() {
    el.metaBet.textContent = G.Money.format(bet);
    el.metaBankroll.textContent = G.Money.format(session.bankroll);
    el.metaLimits.textContent = profile.minBet + " – " + profile.maxBet;

    var pct = session.shoeTotal ? (session.shoe.length / session.shoeTotal) * 100 : 100;
    el.shoeFill.style.width = pct + "%";
    el.shoePct.textContent = Math.round(pct) + "%";
  }

  function hintText(action) {
    return { hit: "hit", stand: "stand", double: "double", split: "split" }[action] || action;
  }

  function renderHint() {
    el.hintPanel.innerHTML = "";
    el.hintPanel.appendChild(
      h("div", { class: "panel__head" }, h("span", { class: "panel__label", text: "Strategy" }))
    );

    if (!hand || hand.over) {
      el.hintPanel.appendChild(
        h("div", { class: "hint-empty", text: "Deal a hand to see the basic-strategy play." })
      );
      return;
    }

    if (profile.hint === "off") {
      el.hintPanel.appendChild(
        h("div", { class: "hint-empty", text: "Hints are off at this difficulty." })
      );
      return;
    }

    if (profile.hint === "button" && !revealHint) {
      el.hintPanel.appendChild(
        h("button", {
          class: "btn btn--sm hint-btn",
          type: "button",
          text: "Show hint",
          onClick: function () {
            revealHint = true;
            renderHint();
          },
        })
      );
      return;
    }

    var active = Engine.activeHand(hand);
    var up = Odds.value(hand.dealer.cards[0]);
    var action = Odds.basicStrategy(active.cards, up, {
      canDouble: Engine.canDouble(hand) && session.bankroll >= active.bet,
      canSplit: Engine.canSplit(hand) && session.bankroll >= active.bet,
    });

    el.hintPanel.appendChild(
      h(
        "div",
        { class: "hint" },
        h("span", { class: "hint__key", text: hintText(action).toUpperCase() }),
        h("span", {}, "Basic strategy says ", h("b", { text: hintText(action) }), ".")
      )
    );
  }

  function chipButton(value) {
    var disabled =
      value > session.bankroll || value < profile.minBet || value > profile.maxBet;
    return h("button", {
      class: "chip-btn",
      type: "button",
      text: G.Money.format(value),
      "aria-pressed": String(value === bet),
      disabled: disabled,
      onClick: function () {
        bet = value;
        render();
      },
    });
  }

  function renderActions() {
    el.actions.innerHTML = "";

    if (!hand || hand.over) {
      if (session.bankroll < profile.minBet) {
        el.actions.appendChild(
          h("p", {
            class: "stat-note",
            style: "border:0;margin:0 0 10px;padding:0",
            text: "Your bankroll is below the table minimum.",
          })
        );
        el.actions.appendChild(
          h("button", {
            class: "btn btn--primary btn--block",
            type: "button",
            text: "Reset bankroll",
            onClick: outOfChips,
          })
        );
        return;
      }

      var bar = h("div", { class: "bet-bar" });
      var chips = h(
        "div",
        { class: "bet-bar__chips" },
        [5, 25, 100, 250, 500].map(function (v) {
          return chipButton(v);
        })
      );
      bar.appendChild(chips);
      bar.appendChild(
        h(
          "div",
          { class: "bet-bar__stake" },
          h("small", { text: "Bet" }),
          h("span", { text: G.Money.format(bet) })
        )
      );
      el.actions.appendChild(bar);

      var canDeal = session.bankroll >= bet && bet >= profile.minBet && bet <= profile.maxBet;
      var dealBtn = h("button", {
        class: "btn btn--primary btn--block",
        type: "button",
        style: "margin-top:10px",
        text: hand ? "Deal next hand" : "Deal",
        onClick: deal,
      });
      dealBtn.disabled = !canDeal;
      el.actions.appendChild(dealBtn);
      return;
    }

    var row = h("div", { class: "bj-actions__row" });
    var active = Engine.activeHand(hand);

    row.appendChild(
      h("button", { class: "btn", type: "button", text: "Hit", onClick: function () { act("hit"); } })
    );
    row.appendChild(
      h("button", {
        class: "btn", type: "button", text: "Stand", onClick: function () { act("stand"); },
      })
    );

    var dbl = h("button", {
      class: "btn", type: "button", text: "Double", onClick: function () { act("double"); },
    });
    dbl.disabled = !Engine.canDouble(hand) || session.bankroll < active.bet;

    var spl = h("button", {
      class: "btn", type: "button", text: "Split", onClick: function () { act("split"); },
    });
    spl.disabled = !Engine.canSplit(hand) || session.bankroll < active.bet;

    row.appendChild(dbl);
    row.appendChild(spl);
    el.actions.appendChild(row);
  }

  function renderSession() {
    var s = state.blackjack;
    el.sHands.textContent = G.Money.format(s.hands);
    el.sWl.textContent = s.wins + " / " + s.losses + " / " + s.pushes;
    el.sNet.textContent = G.Money.signed(s.net);
    el.sNet.className = s.net > 0 ? "pos" : s.net < 0 ? "neg" : "";
  }

  /* ---------- chrome ---------- */

  function outOfChips() {
    G.UI.menu({
      title: "Out of chips",
      rows: [
        {
          title: "Reset bankroll",
          desc: "Restore 5,000 chips. Stats are kept.",
          button: "Reset",
          onClick: function () {
            session.bankroll = 5000;
            state.wallet = 5000;
            G.Storage.save(state);
            clampBet();
            render();
          },
        },
      ],
    });
  }

  document.getElementById("menu-btn").addEventListener("click", function () {
    G.UI.menu({
      title: "Options",
      rows: [
        {
          title: "Reset bankroll",
          desc: "Restore 5,000 chips. Stats are kept.",
          button: "Reset",
          onClick: function () {
            session.bankroll = 5000;
            state.wallet = 5000;
            G.Storage.save(state);
            render();
          },
        },
        {
          title: "Reset everything",
          desc: "Bankroll, stats and settings. Cannot be undone.",
          button: "Erase",
          danger: true,
          onClick: function () {
            G.Storage.reset();
            window.location.reload();
          },
        },
      ],
    });
  });

  document.addEventListener("keydown", function (e) {
    if (e.target && /input|textarea|select/i.test(e.target.tagName)) return;
    if (e.target && e.target.tagName === "BUTTON" && (e.key === " " || e.key === "Enter")) return;

    if (!hand || hand.over) {
      if (e.key === " " || e.key === "Enter") {
        e.preventDefault();
        deal();
      }
      return;
    }

    var k = e.key.toLowerCase();
    if (k === "h") act("hit");
    else if (k === "s") act("stand");
    else if (k === "d") act("double");
    else if (k === "p") act("split");
  });

  renderDifficulty();
  clampBet();
  render();
})();
