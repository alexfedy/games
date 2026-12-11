(function (root, factory) {
  if (typeof module === "object" && module.exports) {
    module.exports = factory(require("./equity"));
  } else {
    root.Games = root.Games || {};
    root.Games.Poker = root.Games.Poker || {};
    root.Games.Poker.Bot = factory(root.Games.Poker.Equity);
  }
})(typeof self !== "undefined" ? self : this, function (Equity) {
  "use strict";

  function round5(n) {
    return Math.round(n / 5) * 5;
  }

  function sizeBet(view, profile, rng) {
    var pot = Math.max(20, view.pot);
    var target;

    if (view.street === "preflop") {
      target = view.currentBet + (rng.next() < 0.5 ? 40 : 60);
    } else {
      var fracs = profile.polar ? [0.33, 0.66, 1.0] : [0.5, 0.75];
      var frac = rng.pick(fracs);
      target = view.currentBet + pot * frac;
    }

    target = round5(target);
    target = Math.max(view.minRaiseTo, Math.min(target, view.maxRaiseTo));

    if (view.maxRaiseTo - target <= 40 && rng.next() < 0.55) {
      target = view.maxRaiseTo;
    }

    return Math.min(view.maxRaiseTo, Math.max(Math.min(view.minRaiseTo, view.maxRaiseTo), target));
  }

  function randomAction(view, profile, rng) {
    var options = [];
    if (view.canCheck) options.push({ action: "check" });
    if (view.canCall) options.push({ action: "call" }, { action: "call" });
    if (view.canRaise) options.push({ action: "raise", amount: sizeBet(view, profile, rng) });
    options.push({ action: "fold" });
    return rng.pick(options);
  }

  function decide(view, profile, rng) {
    var estimate = Equity.estimate(view.hole, view.board, profile.sims, rng);
    var eq = estimate.equity;

    if (profile.rangeRead && view.board.length >= 3) {
      if (view.heroRaises > 0) {
        eq -= profile.rangeRead * (0.7 + Math.min(view.heroRaises, 2) * 0.25);
      } else if (view.heroCalls > 0) {
        eq -= profile.rangeRead * 0.3;
      }
    }

    if (view.street === "preflop") eq -= profile.preflopTight;

    if (rng.next() < profile.mistake) return randomAction(view, profile, rng);

    if (view.toCall === 0) {
      var valueBar = view.board.length >= 3 ? 0.57 : 0.6;
      if (view.canRaise && eq > valueBar) {
        return {
          action: view.street === "preflop" ? "raise" : "bet",
          amount: sizeBet(view, profile, rng),
        };
      }
      if (view.canRaise && view.board.length >= 3 && rng.next() < profile.bluff) {
        return { action: "bet", amount: sizeBet(view, profile, rng) };
      }
      return { action: "check" };
    }

    var price = view.toCall / (view.pot + view.toCall);
    var edge = eq - price;

    if (edge < profile.callEdge) {
      if (view.canRaise && view.board.length >= 3 && rng.next() < profile.bluff * 0.6) {
        return { action: "raise", amount: sizeBet(view, profile, rng) };
      }
      return { action: "fold" };
    }

    var raiseBar = view.street === "preflop" ? 0.68 : 0.65;
    if (view.canRaise && eq > raiseBar && rng.next() < profile.aggression) {
      return { action: "raise", amount: sizeBet(view, profile, rng) };
    }

    return { action: "call" };
  }

  return { decide: decide, sizeBet: sizeBet };
});
