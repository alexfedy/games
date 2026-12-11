(function (root, factory) {
  if (typeof module === "object" && module.exports) {
    module.exports = factory(require("../core/cards"), require("./evaluator"));
  } else {
    root.Games = root.Games || {};
    root.Games.Poker = root.Games.Poker || {};
    root.Games.Poker.Engine = factory(root.Games.Cards, root.Games.Evaluator);
  }
})(typeof self !== "undefined" ? self : this, function (Cards, Evaluator) {
  "use strict";

  var SB = 10;
  var BB = 20;

  function other(p) {
    return p === "hero" ? "bot" : "hero";
  }

  function createSession(opts) {
    opts = opts || {};
    return {
      stacks: { hero: opts.stack == null ? 1000 : opts.stack, bot: opts.botStack == null ? 1000 : opts.botStack },
      button: opts.button || "bot",
      handsPlayed: 0,
      difficulty: opts.difficulty || "medium",
    };
  }

  function startHand(session, rng) {
    if (session.stacks.hero < BB || session.stacks.bot < BB) {
      throw new Error("both players need at least " + BB + " chips");
    }

    session.button = other(session.button);
    var button = session.button;
    var sb = button;
    var bb = other(button);
    var deck = rng.shuffle(Cards.makeDeck(1));

    var hand = {
      id: ++session.handsPlayed,
      button: button,
      sb: sb,
      bb: bb,
      stacks: session.stacks,
      deck: deck,
      board: [],
      hole: { hero: [], bot: [] },
      pot: 0,
      contrib: { hero: 0, bot: 0 },
      streetBets: { hero: 0, bot: 0 },
      currentBet: 0,
      minRaise: BB,
      street: "preflop",
      toAct: sb,
      hasActed: { hero: false, bot: false },
      over: false,
      result: null,
      log: [],
    };

    hand.hole.hero.push(deck.pop(), deck.pop());
    hand.hole.bot.push(deck.pop(), deck.pop());

    post(hand, sb, SB);
    post(hand, bb, BB);

    hand.currentBet = Math.max(hand.streetBets.hero, hand.streetBets.bot);
    hand.minRaise = BB;
    hand.toAct = sb;

    if (hand.stacks[sb] === 0) runout(hand);

    return hand;
  }

  function post(hand, who, amount) {
    var pay = Math.min(amount, hand.stacks[who]);
    hand.stacks[who] -= pay;
    hand.pot += pay;
    hand.contrib[who] += pay;
    hand.streetBets[who] += pay;
  }

  function legal(hand) {
    var me = hand.toAct;
    var opp = other(me);
    var toCall = Math.max(0, hand.currentBet - hand.streetBets[me]);
    var stack = hand.stacks[me];
    var maxRaiseTo = hand.streetBets[me] + stack;
    var canRaise =
      stack > toCall && hand.stacks[opp] > 0 && maxRaiseTo > hand.currentBet;
    var minRaiseTo = Math.min(
      hand.currentBet === 0 ? BB : hand.currentBet + hand.minRaise,
      maxRaiseTo
    );

    return {
      toCall: toCall,
      callCost: Math.min(toCall, stack),
      canCheck: toCall === 0,
      canCall: toCall > 0 && stack > 0,
      canFold: true,
      canRaise: canRaise && stack > 0,
      minRaiseTo: minRaiseTo,
      maxRaiseTo: maxRaiseTo,
    };
  }

  function act(hand, who, action, amount) {
    if (hand.over) throw new Error("hand is over");
    if (who !== hand.toAct) throw new Error("not " + who + "'s turn");

    var me = who;
    var opp = other(who);
    var L = legal(hand);

    if (action === "fold") {
      hand.log.push({ who: me, action: "fold", street: hand.street });
      hand.over = true;
      hand.result = { type: "fold", winner: opp, pot: 0 };
      settle(hand, opp);
      return hand;
    }

    if (action === "check") {
      if (!L.canCheck) throw new Error("cannot check facing a bet");
      hand.hasActed[me] = true;
      hand.log.push({ who: me, action: "check", street: hand.street });
    } else if (action === "call") {
      if (!L.canCall) throw new Error("nothing to call");
      var paid = L.callCost;
      hand.stacks[me] -= paid;
      hand.pot += paid;
      hand.contrib[me] += paid;
      hand.streetBets[me] += paid;
      hand.hasActed[me] = true;
      hand.log.push({ who: me, action: "call", amount: paid, street: hand.street });
    } else if (action === "raise" || action === "bet") {
      var to = amount == null ? L.minRaiseTo : Math.round(amount);
      to = Math.min(to, L.maxRaiseTo);
      if (to < L.minRaiseTo && to !== L.maxRaiseTo) {
        throw new Error("raise to " + to + " is below the minimum " + L.minRaiseTo);
      }
      var add = to - hand.streetBets[me];
      if (add <= 0) throw new Error("raise adds no chips");
      hand.stacks[me] -= add;
      hand.pot += add;
      hand.contrib[me] += add;
      hand.streetBets[me] = to;
      hand.minRaise = Math.max(BB, hand.minRaise, to - hand.currentBet);
      hand.currentBet = to;
      hand.hasActed[me] = true;
      hand.hasActed[opp] = false;
      hand.log.push({
        who: me,
        action: hand.street === "preflop" ? "raise" : "bet",
        to: to,
        street: hand.street,
      });
    } else {
      throw new Error("unknown action: " + action);
    }

    advance(hand);
    return hand;
  }

  function bettingDone(hand) {
    var heroIn = hand.stacks.hero === 0;
    var botIn = hand.stacks.bot === 0;
    if (!heroIn && !botIn) return false;
    if (heroIn && botIn) return true;
    var live = heroIn ? "bot" : "hero";
    var short = heroIn ? "hero" : "bot";
    return hand.streetBets[live] >= hand.streetBets[short];
  }

  function advance(hand) {
    if (hand.over) return;

    if (bettingDone(hand)) {
      endStreet(hand);
      return;
    }

    var next = other(hand.toAct);
    if (hand.stacks[next] === 0) {
      endStreet(hand);
      return;
    }

    if (
      hand.hasActed.hero &&
      hand.hasActed.bot &&
      hand.streetBets.hero === hand.streetBets.bot
    ) {
      endStreet(hand);
      return;
    }

    hand.toAct = next;
  }

  function nextStreet(street) {
    return street === "preflop"
      ? "flop"
      : street === "flop"
      ? "turn"
      : street === "turn"
      ? "river"
      : "showdown";
  }

  function dealBoard(hand) {
    var n = hand.street === "flop" ? 3 : hand.street === "turn" || hand.street === "river" ? 1 : 0;
    for (var i = 0; i < n; i++) {
      if (hand.deck.length) hand.board.push(hand.deck.pop());
    }
  }

  function endStreet(hand) {
    if (hand.over) return;
    if (hand.street === "river") {
      showdown(hand);
      return;
    }

    hand.streetBets.hero = 0;
    hand.streetBets.bot = 0;
    hand.currentBet = 0;
    hand.minRaise = BB;
    hand.hasActed.hero = false;
    hand.hasActed.bot = false;

    hand.street = nextStreet(hand.street);
    dealBoard(hand);

    if (hand.stacks.hero === 0 || hand.stacks.bot === 0) {
      runout(hand);
      return;
    }

    hand.toAct = hand.bb;
  }

  function runout(hand) {
    while (hand.street !== "river" && !hand.over) {
      hand.street = nextStreet(hand.street);
      dealBoard(hand);
    }
    showdown(hand);
  }

  function showdown(hand) {
    hand.over = true;
    var heroKey = Evaluator.evaluate(hand.hole.hero.concat(hand.board));
    var botKey = Evaluator.evaluate(hand.hole.bot.concat(hand.board));
    var winner = heroKey === botKey ? "tie" : heroKey > botKey ? "hero" : "bot";
    hand.result = {
      type: "showdown",
      winner: winner,
      pot: 0,
      heroKey: heroKey,
      botKey: botKey,
      heroName: Evaluator.describe(heroKey),
      botName: Evaluator.describe(botKey),
    };
    settle(hand, winner);
  }

  function settle(hand, winner) {
    var c = hand.contrib;
    var matched = Math.min(c.hero, c.bot);
    var refundHero = c.hero - matched;
    var refundBot = c.bot - matched;
    if (refundHero) hand.stacks.hero += refundHero;
    if (refundBot) hand.stacks.bot += refundBot;

    hand.pot = matched * 2;
    hand.result.pot = hand.pot;

    if (winner === "tie") {
      hand.stacks.hero += Math.ceil(hand.pot / 2);
      hand.stacks.bot += Math.floor(hand.pot / 2);
    } else {
      hand.stacks[winner] += hand.pot;
    }
  }

  function countHero(hand, action) {
    return hand.log.filter(function (e) {
      return e.who === "hero" && e.action === action;
    }).length;
  }

  function botView(hand, difficulty) {
    var L = legal(hand);
    return {
      hole: hand.hole.bot.slice(),
      board: hand.board.slice(),
      street: hand.street,
      pot: hand.pot,
      toCall: L.toCall,
      callCost: L.callCost,
      stack: hand.stacks.bot,
      heroStack: hand.stacks.hero,
      currentBet: hand.currentBet,
      streetBet: hand.streetBets.bot,
      minRaiseTo: L.minRaiseTo,
      maxRaiseTo: L.maxRaiseTo,
      canCheck: L.canCheck,
      canCall: L.canCall,
      canRaise: L.canRaise,
      heroRaises: countHero(hand, "raise") + countHero(hand, "bet"),
      heroCalls: countHero(hand, "call"),
      heroChecks: countHero(hand, "check"),
      heroFolds: countHero(hand, "fold"),
      difficulty: difficulty || "medium",
    };
  }

  return {
    SB: SB,
    BB: BB,
    other: other,
    createSession: createSession,
    startHand: startHand,
    legal: legal,
    act: act,
    botView: botView,
    showdown: showdown,
  };
});
