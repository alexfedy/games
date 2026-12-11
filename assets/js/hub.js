(function () {
  "use strict";

  var G = window.Games;
  var state = G.Storage.load();

  function setText(id, value) {
    var el = document.getElementById(id);
    if (el) el.textContent = value;
  }

  function money(n) {
    return G.Money.format(n);
  }

  function rate(wins, hands) {
    return hands ? (wins / hands) * 100 : 0;
  }

  function paint() {
    setText("wallet-value", money(G.Storage.total(state)));

    var p = state.poker;
    setText("poker-hands", String(p.hands));
    setText("poker-wr", p.hands ? rate(p.wins, p.hands).toFixed(0) + "%" : "—");
    var pn = document.getElementById("poker-net");
    pn.textContent = G.Money.signed(p.net);
    pn.className = p.net > 0 ? "pos" : p.net < 0 ? "neg" : "";

    var b = state.blackjack;
    setText("bj-hands", String(b.hands));
    setText("bj-wr", b.hands ? rate(b.wins + b.pushes, b.hands).toFixed(0) + "%" : "—");
    var bn = document.getElementById("bj-net");
    bn.textContent = G.Money.signed(b.net);
    bn.className = b.net > 0 ? "pos" : b.net < 0 ? "neg" : "";

    var g = state.pigeon;
    setText("pg-games", String(g.games));
    setText("pg-wr", g.games ? rate(g.wins, g.games).toFixed(0) + "%" : "—");
    setText("pg-streak", g.streak ? "W" + g.streak : g.best ? "best " + g.best : "0");
  }

  function renderFan(id, cards) {
    var host = document.getElementById(id);
    if (!host) return;
    cards.forEach(function (c) {
      host.appendChild(G.CardUI.card(c));
    });
  }

  renderFan("poker-fan", [
    G.Cards.parse("As"),
    G.Cards.parse("Kh"),
    G.Cards.parse("7d"),
  ]);
  renderFan("bj-fan", [G.Cards.parse("Ah"), G.Cards.parse("Ks")]);

  var pgFan = document.getElementById("pg-fan");
  if (pgFan) {
    renderFan("pg-fan", [G.Cards.parse("As"), G.Cards.parse("Kd")]);
    pgFan.appendChild(G.CardUI.card(null, { back: true }));
  }

  paint();

  document.getElementById("menu-btn").addEventListener("click", function () {
    G.UI.menu({
      title: "Options",
      rows: [
        {
          title: "Reset bankroll",
          desc: "Restores 5,000 chips. Stats are kept.",
          button: "Reset",
          onClick: function () {
            state.wallet = 5000;
            if (state.poker.seated) {
              state.poker.stack = 0;
              state.poker.seated = false;
            }
            G.Storage.save(state);
            paint();
          },
        },
        {
          title: "Reset everything",
          desc: "Bankroll, stats and settings. Cannot be undone.",
          button: "Erase",
          danger: true,
          onClick: function () {
            state = G.Storage.reset();
            paint();
          },
        },
      ],
    });
  });
})();
