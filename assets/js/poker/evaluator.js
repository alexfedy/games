(function (root, factory) {
  if (typeof module === "object" && module.exports) module.exports = factory();
  else {
    root.Games = root.Games || {};
    root.Games.Evaluator = factory();
  }
})(typeof self !== "undefined" ? self : this, function () {
  "use strict";

  var P = 15;
  var P2 = 225;
  var P3 = 3375;
  var P4 = 50625;
  var P5 = 759375;

  var CATEGORIES = [
    "High card",
    "Pair",
    "Two pair",
    "Three of a kind",
    "Straight",
    "Flush",
    "Full house",
    "Four of a kind",
    "Straight flush",
  ];

  var scratch = new Uint8Array(15);
  var combos = {};

  (function buildCombos() {
    [5, 6, 7].forEach(function (n) {
      var out = [];
      var idx = [0, 1, 2, 3, 4];
      while (true) {
        out.push(idx.slice());
        var i = 4;
        while (i >= 0 && idx[i] === n - 5 + i) i--;
        if (i < 0) break;
        idx[i]++;
        for (var j = i + 1; j < 5; j++) idx[j] = idx[j - 1] + 1;
      }
      combos[n] = out;
    });
  })();

  function makeKey(cat, a, b, c, d, e) {
    return cat * P5 + (a || 0) * P4 + (b || 0) * P3 + (c || 0) * P2 + (d || 0) * P + (e || 0);
  }

  function eval5(c0, c1, c2, c3, c4) {
    var rc = scratch;
    rc.fill(0);
    rc[c0.r]++;
    rc[c1.r]++;
    rc[c2.r]++;
    rc[c3.r]++;
    rc[c4.r]++;

    var flush =
      c0.s === c1.s && c0.s === c2.s && c0.s === c3.s && c0.s === c4.s;

    var uniq = [];
    var v;
    for (v = 14; v >= 2; v--) if (rc[v]) uniq.push(v);

    var straight =
      uniq.length === 5 &&
      (uniq[0] - uniq[4] === 4 || (uniq[0] === 14 && uniq[1] === 5));
    var straightHigh = uniq[0] === 14 && uniq[1] === 5 ? 5 : uniq[0];

    if (straight && flush) return makeKey(8, straightHigh);
    if (straight) return makeKey(4, straightHigh);

    var quads = 0;
    var trips = [];
    var pairs = [];
    for (v = 14; v >= 2; v--) {
      if (rc[v] === 4) quads = v;
      else if (rc[v] === 3) trips.push(v);
      else if (rc[v] === 2) pairs.push(v);
    }

    if (quads) {
      var kicker = 0;
      for (v = 14; v >= 2; v--) {
        if (v !== quads && rc[v]) {
          kicker = v;
          break;
        }
      }
      return makeKey(7, quads, kicker);
    }

    if (trips.length) {
      var second = trips.length > 1 ? trips[1] : pairs.length ? pairs[0] : 0;
      if (second) return makeKey(6, trips[0], second);
    }

    if (flush) return makeKey(5, uniq[0], uniq[1], uniq[2], uniq[3], uniq[4]);

    if (trips.length) {
      var k1 = 0;
      var k2 = 0;
      for (v = 14; v >= 2; v--) {
        if (v !== trips[0] && rc[v]) {
          if (!k1) k1 = v;
          else if (!k2) k2 = v;
        }
      }
      return makeKey(3, trips[0], k1, k2);
    }

    if (pairs.length === 2) {
      var pk = 0;
      for (v = 14; v >= 2; v--) {
        if (v !== pairs[0] && v !== pairs[1] && rc[v]) {
          pk = v;
          break;
        }
      }
      return makeKey(2, pairs[0], pairs[1], pk);
    }

    if (pairs.length === 1) {
      var ks = [];
      for (v = 14; v >= 2; v--) if (v !== pairs[0] && rc[v]) ks.push(v);
      return makeKey(1, pairs[0], ks[0], ks[1], ks[2]);
    }

    return makeKey(0, uniq[0], uniq[1], uniq[2], uniq[3], uniq[4]);
  }

  function evaluate(cards) {
    var n = cards.length;
    if (n < 5 || n > 7) throw new Error("evaluate expects 5-7 cards, got " + n);
    var list = combos[n];
    var best = 0;
    for (var i = 0; i < list.length; i++) {
      var c = list[i];
      var key = eval5(cards[c[0]], cards[c[1]], cards[c[2]], cards[c[3]], cards[c[4]]);
      if (key > best) best = key;
    }
    return best;
  }

  function parts(key) {
    return {
      cat: Math.floor(key / P5),
      a: Math.floor(key / P4) % 15,
      b: Math.floor(key / P3) % 15,
      c: Math.floor(key / P2) % 15,
      d: Math.floor(key / P) % 15,
      e: key % 15,
    };
  }

  var PLURAL = {
    2: "twos", 3: "threes", 4: "fours", 5: "fives", 6: "sixes", 7: "sevens",
    8: "eights", 9: "nines", 10: "tens", 11: "jacks", 12: "queens",
    13: "kings", 14: "aces",
  };

  var SINGULAR = {
    2: "Two", 3: "Three", 4: "Four", 5: "Five", 6: "Six", 7: "Seven",
    8: "Eight", 9: "Nine", 10: "Ten", 11: "Jack", 12: "Queen", 13: "King",
    14: "Ace",
  };

  function describe(key) {
    var p = parts(key);
    var cat = p.cat;

    if (cat === 8) {
      return p.a === 14 ? "Royal flush" : "Straight flush, " + SINGULAR[p.a] + " high";
    }
    if (cat === 7) return "Four " + PLURAL[p.a];
    if (cat === 6) return PLURAL[p.a] + " full of " + PLURAL[p.b];
    if (cat === 5) return "Flush, " + SINGULAR[p.a] + " high";
    if (cat === 4) return "Straight, " + SINGULAR[p.a] + " high";
    if (cat === 3) return "Three " + PLURAL[p.a];
    if (cat === 2) return PLURAL[p.a] + " and " + PLURAL[p.b];
    if (cat === 1) return "Pair of " + PLURAL[p.a];
    return SINGULAR[p.a] + " high";
  }

  function category(key) {
    return CATEGORIES[parts(key).cat];
  }

  return {
    CATEGORIES: CATEGORIES,
    evaluate: evaluate,
    evaluate5: eval5,
    describe: describe,
    category: category,
    parts: parts,
    compare: function (a, b) {
      return a === b ? 0 : a > b ? 1 : -1;
    },
  };
});
