(function (root, factory) {
  if (typeof module === "object" && module.exports) module.exports = factory();
  else {
    root.Games = root.Games || {};
    root.Games.Storage = factory();
  }
})(typeof self !== "undefined" ? self : this, function () {
  "use strict";

  var KEY = "games.v1";
  var memory = null;

  function defaults() {
    return {
      v: 1,
      wallet: 5000,
      settings: { fastBot: false },
      poker: {
        seated: false,
        stack: 0,
        hands: 0,
        wins: 0,
        net: 0,
        biggest: 0,
        difficulty: "medium",
      },
      blackjack: {
        hands: 0,
        wins: 0,
        losses: 0,
        pushes: 0,
        net: 0,
        biggest: 0,
        difficulty: "medium",
      },
      pigeon: {
        games: 0,
        wins: 0,
        losses: 0,
        ties: 0,
        streak: 0,
        best: 0,
        difficulty: "medium",
      },
    };
  }

  function merge(base, saved) {
    if (!saved || typeof saved !== "object") return base;
    var out = {};
    Object.keys(base).forEach(function (k) {
      var b = base[k];
      var s = saved[k];
      if (b && typeof b === "object" && !Array.isArray(b)) {
        out[k] = merge(b, s);
      } else if (s !== undefined && typeof s === typeof b) {
        out[k] = s;
      } else {
        out[k] = b;
      }
    });
    return out;
  }

  function hasStore() {
    try {
      return typeof localStorage !== "undefined" && localStorage !== null;
    } catch (e) {
      return false;
    }
  }

  function load() {
    var base = defaults();
    if (!hasStore()) return memory || base;
    try {
      var raw = localStorage.getItem(KEY);
      if (!raw) return base;
      var saved = JSON.parse(raw);
      if (!saved || saved.v !== 1) return base;
      return merge(base, saved);
    } catch (e) {
      return base;
    }
  }

  function save(state) {
    memory = state;
    if (!hasStore()) return;
    try {
      localStorage.setItem(KEY, JSON.stringify(state));
    } catch (e) {
      /* quota or private mode: keep in memory */
    }
  }

  function reset() {
    memory = defaults();
    if (!hasStore()) return memory;
    try {
      localStorage.removeItem(KEY);
    } catch (e) {
      /* ignore */
    }
    return memory;
  }

  function total(state) {
    return state.wallet + (state.poker && state.poker.seated ? state.poker.stack : 0);
  }

  return { KEY: KEY, defaults: defaults, load: load, save: save, reset: reset, total: total };
});
