(function (root, factory) {
  if (typeof module === "object" && module.exports) module.exports = factory();
  else {
    root.Games = root.Games || {};
    root.Games.Blackjack = root.Games.Blackjack || {};
    root.Games.Blackjack.Odds = factory();
  }
})(typeof self !== "undefined" ? self : this, function () {
  "use strict";

  // counts: 10 slots, index 0..8 -> values 2..10, index 9 -> ace (11).
  // 10/J/Q/K all live in index 8.

  function value(card) {
    if (card.r === 14) return 11;
    return Math.min(10, card.r);
  }

  function indexOfValue(v) {
    return v - 2;
  }

  function countsFrom(cards) {
    var counts = [0, 0, 0, 0, 0, 0, 0, 0, 0, 0];
    for (var i = 0; i < cards.length; i++) counts[indexOfValue(value(cards[i]))]++;
    return counts;
  }

  function total(counts) {
    var n = 0;
    for (var i = 0; i < 10; i++) n += counts[i];
    return n;
  }

  // Canonical hand state: base = every ace counted as 1; aces = number of aces.
  // Soft total adds 10 when an ace can still count as 11.
  function handState(cards) {
    var base = 0;
    var aces = 0;
    for (var i = 0; i < cards.length; i++) {
      var v = value(cards[i]);
      if (v === 11) {
        aces++;
        base += 1;
      } else base += v;
    }
    return finishState(base, aces);
  }

  function finishState(base, aces) {
    var soft = aces > 0 && base + 10 <= 21;
    return {
      base: base,
      aces: aces,
      soft: soft,
      total: base > 21 ? base : base + (soft ? 10 : 0),
      bust: base > 21,
    };
  }

  var distCache = {};
  var distKeys = [];

  function cacheKey(upValue, counts) {
    return upValue + "|" + counts.join(",");
  }

  function dealerDistribution(upValue, counts) {
    var key = cacheKey(upValue, counts);
    if (distCache[key]) return distCache[key];

    var remaining = total(counts);
    if (remaining <= 0) return {};

    var memo = Object.create(null);
    var nodes = 0;

    function rec(base, aces, c, left) {
      var soft = aces > 0 && base + 10 <= 21;
      var sum = base > 21 ? base : soft ? base + 10 : base;
      if (sum >= 17 || base > 21) {
        var leaf = Object.create(null);
        leaf[sum] = 1;
        return leaf;
      }

      var k = base + "|" + aces + "|" + c.join(",");
      if (memo[k]) return memo[k];
      if (++nodes > 400000) throw new Error("dealer distribution too large");

      var out = Object.create(null);
      for (var i = 0; i < 10; i++) {
        var n = c[i];
        if (!n) continue;
        var v = i + 2;
        c[i] = n - 1;
        var nextBase = base + (v === 11 ? 1 : v);
        var nextAces = aces + (v === 11 ? 1 : 0);
        var sub = rec(nextBase, nextAces, c, left - 1);
        c[i] = n;
        var p = n / left;
        for (var t in sub) out[t] = (out[t] || 0) + p * sub[t];
      }
      memo[k] = out;
      return out;
    }

    var dist = rec(
      upValue === 11 ? 1 : upValue,
      upValue === 11 ? 1 : 0,
      counts,
      remaining
    );

    // The dealer peeks for blackjack: a live hand is conditioned on no natural.
    var pBJ = 0;
    if (upValue === 11) pBJ = counts[8] / remaining;
    else if (upValue === 10) pBJ = counts[9] / remaining;

    var final = {};
    var norm = 1;
    if (pBJ > 0) {
      norm = 1 / (1 - pBJ);
      dist[21] = (dist[21] || 0) - pBJ;
      if (dist[21] < 0) dist[21] = 0;
    }
    for (var t in dist) final[t] = dist[t] * norm;

    if (distKeys.length > 40) {
      distKeys.forEach(function (k) {
        delete distCache[k];
      });
      distKeys = [];
    }
    distCache[key] = final;
    distKeys.push(key);

    return final;
  }

  function standOdds(cards, upValue, counts) {
    var me = handState(cards);
    if (me.bust) return { win: 0, push: 0, lose: 1, total: me.total, dist: {} };

    var dist = dealerDistribution(upValue, counts);
    var win = 0;
    var push = 0;
    var lose = 0;

    for (var t in dist) {
      var p = dist[t];
      var dt = Number(t);
      if (dt > 21) win += p;
      else if (dt > me.total) lose += p;
      else if (dt === me.total) push += p;
      else win += p;
    }

    var sum = win + push + lose;
    if (sum > 0) {
      win /= sum;
      push /= sum;
      lose /= sum;
    }

    return { win: win, push: push, lose: lose, total: me.total, dist: dist };
  }

  function bustOdds(cards, counts) {
    var me = handState(cards);
    var remaining = total(counts);
    if (!remaining) return 1;
    var bust = 0;
    for (var i = 0; i < 10; i++) {
      if (!counts[i]) continue;
      var v = i + 2;
      var base = me.base + (v === 11 ? 1 : v);
      if (base > 21) bust += counts[i];
    }
    return bust / remaining;
  }

  function dealerBust(upValue, counts) {
    var dist = dealerDistribution(upValue, counts);
    var p = 0;
    for (var t in dist) if (Number(t) > 21) p += dist[t];
    return p;
  }

  function basicStrategy(cards, upValue, opts) {
    opts = opts || {};
    var canDouble = opts.canDouble !== false;
    var canSplit = opts.canSplit !== false && cards.length === 2;
    var st = handState(cards);

    if (canSplit && value(cards[0]) === value(cards[1])) {
      var pair = value(cards[0]);
      if (pair === 11) return "split";
      if (pair === 10) return "stand";
      if (pair === 9) return upValue === 7 || upValue === 10 || upValue === 11 ? "stand" : "split";
      if (pair === 8) return "split";
      if (pair === 7) return upValue <= 7 ? "split" : "hit";
      if (pair === 6) return upValue <= 6 ? "split" : "hit";
      if (pair === 5) return upValue <= 9 && canDouble ? "double" : "hit";
      if (pair === 4) return (upValue === 5 || upValue === 6) && canDouble ? "split" : "hit";
      if (pair === 3 || pair === 2) return upValue <= 7 ? "split" : "hit";
    }

    if (st.soft) {
      var s = st.total;
      if (s >= 19) return "stand";
      if (s === 18) {
        if (upValue <= 2 || upValue === 7 || upValue === 8) return "stand";
        if (upValue >= 3 && upValue <= 6) return canDouble ? "double" : "stand";
        return "hit";
      }
      if (s === 17) return upValue >= 3 && upValue <= 6 && canDouble ? "double" : "hit";
      if (s === 16 || s === 15) return upValue >= 4 && upValue <= 6 && canDouble ? "double" : "hit";
      if (s === 14 || s === 13) return upValue >= 5 && upValue <= 6 && canDouble ? "double" : "hit";
      return "hit";
    }

    var h = st.total;
    if (h >= 17) return "stand";
    if (h >= 13) return upValue <= 6 ? "stand" : "hit";
    if (h === 12) return upValue >= 4 && upValue <= 6 ? "stand" : "hit";
    if (h === 11) return canDouble ? "double" : "hit";
    if (h === 10) return upValue <= 9 && canDouble ? "double" : "hit";
    if (h === 9) return upValue >= 3 && upValue <= 6 && canDouble ? "double" : "hit";
    return "hit";
  }

  return {
    value: value,
    indexOfValue: indexOfValue,
    countsFrom: countsFrom,
    total: total,
    handState: handState,
    dealerDistribution: dealerDistribution,
    standOdds: standOdds,
    bustOdds: bustOdds,
    dealerBust: dealerBust,
    basicStrategy: basicStrategy,
  };
});
