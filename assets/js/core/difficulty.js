(function (root, factory) {
  if (typeof module === "object" && module.exports) module.exports = factory();
  else {
    root.Games = root.Games || {};
    root.Games.Difficulty = factory();
  }
})(typeof self !== "undefined" ? self : this, function () {
  "use strict";

  var ORDER = ["easy", "medium", "hard"];

  var poker = {
    easy: {
      key: "easy",
      label: "Easy",
      blurb: "Loose, passive, misses value. Calls too much and rarely bluffs.",
      mistake: 0.24,
      aggression: 0.24,
      bluff: 0.03,
      callEdge: -0.1,
      raiseEq: 0.73,
      preflopTight: -0.02,
      sims: 700,
      polar: false,
      rangeRead: 0,
      think: [420, 700],
    },
    medium: {
      key: "medium",
      label: "Medium",
      blurb: "Solid ABC poker. Respects pot odds and bets for value.",
      mistake: 0.08,
      aggression: 0.55,
      bluff: 0.11,
      callEdge: -0.015,
      raiseEq: 0.67,
      preflopTight: 0.015,
      sims: 1100,
      polar: false,
      rangeRead: 0.05,
      think: [380, 660],
    },
    hard: {
      key: "hard",
      label: "Hard",
      blurb: "Aggressive and range-aware. Polarised sizing, semi-bluffs, punishes leaks.",
      mistake: 0.02,
      aggression: 0.82,
      bluff: 0.18,
      callEdge: 0.005,
      raiseEq: 0.63,
      preflopTight: 0.035,
      sims: 1500,
      polar: true,
      rangeRead: 0.11,
      think: [320, 560],
    },
  };

  var blackjack = {
    easy: {
      key: "easy",
      label: "Easy",
      blurb: "Strategy hints always on. Lower stakes.",
      hint: "auto",
      minBet: 5,
      maxBet: 100,
      think: 260,
    },
    medium: {
      key: "medium",
      label: "Medium",
      blurb: "Hints on request. Standard stakes.",
      hint: "button",
      minBet: 5,
      maxBet: 250,
      think: 200,
    },
    hard: {
      key: "hard",
      label: "Hard",
      blurb: "No hints. Higher stakes, faster decisions.",
      hint: "off",
      minBet: 25,
      maxBet: 500,
      think: 140,
    },
  };

  function list(game) {
    return ORDER.map(function (k) {
      return game === "blackjack" ? blackjack[k] : poker[k];
    });
  }

  return { ORDER: ORDER, poker: poker, blackjack: blackjack, list: list };
});
