(function (root, factory) {
  if (typeof module === "object" && module.exports) {
    module.exports = factory(require("../core/cards"), require("../core/dom"));
  } else {
    root.Games = root.Games || {};
    root.Games.Poker = root.Games.Poker || {};
    root.Games.Poker.Chart = factory(root.Games.Cards, root.Games.DOM);
  }
})(typeof self !== "undefined" ? self : this, function (Cards, DOM) {
  "use strict";

  var h = DOM.h;

  /* Preflop equity vs a random hand (%), by cell. Rows/cols are ranks
     A K Q J T 9 8 7 6 5 4 3 2. Diagonal = pairs, above = suited,
     below = offsuit. Values from 4,000-runout Monte Carlo per cell. */
  var GRID = [[86,68,66,66,64,62,61,61,61,61,59,59,57],[66,84,64,63,62,59,58,57,57,56,55,54,52],[64,62,81,60,59,59,56,55,54,51,51,52,50],[64,60,59,76,58,56,54,52,51,50,48,48,47],[63,61,57,57,75,54,52,51,50,48,47,45,44],[60,58,56,52,51,72,50,50,46,45,44,43,43],[60,56,53,51,50,48,70,49,45,47,42,40,40],[60,57,53,49,49,47,44,66,45,45,42,40,39],[56,54,52,48,45,44,44,43,62,43,41,39,37],[57,54,51,46,45,43,41,40,39,61,42,40,38],[57,52,49,46,44,42,40,38,38,38,56,37,37],[56,52,49,46,41,40,38,37,36,36,36,53,38],[54,51,48,44,42,38,38,34,34,33,33,33,49]];

  var SHORT = { 14: "A", 13: "K", 12: "Q", 11: "J", 10: "T", 9: "9", 8: "8", 7: "7", 6: "6", 5: "5", 4: "4", 3: "3", 2: "2" };

  function idx(rank) {
    return 14 - rank;
  }

  function cellFor(hole) {
    if (!hole || hole.length !== 2) return null;
    var a = hole[0];
    var b = hole[1];
    if (a.r === b.r) return { row: idx(a.r), col: idx(a.r), kind: "pair" };
    var hi = a.r > b.r ? a : b;
    var lo = a.r > b.r ? b : a;
    var suited = a.s === b.s;
    return suited
      ? { row: idx(hi.r), col: idx(lo.r), kind: "suited" }
      : { row: idx(lo.r), col: idx(hi.r), kind: "offsuit" };
  }

  function labelFor(row, col) {
    var R = ["A", "K", "Q", "J", "T", "9", "8", "7", "6", "5", "4", "3", "2"];
    if (row === col) return R[row] + R[col];
    return row < col ? R[row] + R[col] + "s" : R[col] + R[row] + "o";
  }

  function describe(hole) {
    if (!hole || hole.length !== 2) return "";
    var a = hole[0];
    var b = hole[1];
    if (a.r === b.r) {
      var name = Cards.rankName(a.r);
      return "Pair of " + name.charAt(0).toUpperCase() + name.slice(1) + "s";
    }
    var hi = a.r > b.r ? a : b;
    var lo = a.r > b.r ? b : a;
    var kind = a.s === b.s ? "suited" : "offsuit";
    function cap(s) {
      return s.charAt(0).toUpperCase() + s.slice(1);
    }
    return cap(Cards.rankName(hi.r)) + "\u2013" + cap(Cards.rankName(lo.r)) + " " + kind;
  }

  function colorFor(eq) {
    var t = Math.max(0, Math.min(1, (eq - 33) / (86 - 33)));
    var hue = Math.round(212 - t * 208);
    var sat = Math.round(52 + t * 18);
    var light = Math.round(34 + t * 10);
    return "hsl(" + hue + " " + sat + "% " + light + "%)";
  }

  function build(host) {
    host.innerHTML = "";
    host.classList.add("hand-chart");
    for (var r = 0; r < 13; r++) {
      for (var c = 0; c < 13; c++) {
        var eq = GRID[r][c];
        var label = labelFor(r, c);
        var cell = h(
          "div",
          {
            class: "chart-cell",
            title: label + " · " + eq + "% vs a random hand",
            style: "background:" + colorFor(eq),
          },
          h("span", { class: "chart-cell__label", text: label }),
          h("span", { class: "chart-cell__eq", text: String(eq) })
        );
        cell.dataset.row = String(r);
        cell.dataset.col = String(c);
        host.appendChild(cell);
      }
    }
  }

  function highlight(host, detail, hole) {
    var cells = host.children;
    var spot = cellFor(hole);
    host.classList.toggle("has-hero", !!spot);
    for (var i = 0; i < cells.length; i++) {
      var cell = cells[i];
      var on =
        spot &&
        Number(cell.dataset.row) === spot.row &&
        Number(cell.dataset.col) === spot.col;
      cell.classList.remove("chart-cell--hero");
      if (on) {
        void cell.offsetWidth;
        cell.classList.add("chart-cell--hero");
      }
    }
    if (detail) {
      detail.textContent = spot
        ? describe(hole) + " · " + GRID[spot.row][spot.col] + "% vs a random hand"
        : "—";
    }
    return spot;
  }

  return {
    grid: GRID,
    build: build,
    highlight: highlight,
    cellFor: cellFor,
    labelFor: labelFor,
    describe: describe,
    short: function (rank) {
      return SHORT[rank];
    },
  };
});
