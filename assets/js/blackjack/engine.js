(function (root, factory) {
  if (typeof module === "object" && module.exports) {
    module.exports = factory(require("../core/cards"), require("./odds"));
  } else {
    root.Games = root.Games || {};
    root.Games.Blackjack = root.Games.Blackjack || {};
    root.Games.Blackjack.Engine = factory(root.Games.Cards, root.Games.Blackjack.Odds);
  }
})(typeof self !== "undefined" ? self : this, function (Cards, Odds) {
  "use strict";

  var DECKS = 6;
  var RESHUFFLE_AT = 0.25;

  function createSession(opts) {
    opts = opts || {};
    return {
      bankroll: opts.bankroll == null ? 1000 : opts.bankroll,
      decks: DECKS,
      shoe: [],
      shoeTotal: 0,
      handsPlayed: 0,
      difficulty: opts.difficulty || "medium",
    };
  }

  function shuffle(session, rng) {
    session.shoe = rng.shuffle(Cards.makeDeck(session.decks));
    session.shoeTotal = session.shoe.length;
  }

  function draw(session) {
    return session.shoe.pop();
  }

  function needShoe(session, rng) {
    if (
      !session.shoe.length ||
      session.shoe.length < session.shoeTotal * RESHUFFLE_AT
    ) {
      shuffle(session, rng);
      return true;
    }
    return false;
  }

  function isNatural(cards, fromSplit) {
    return !fromSplit && cards.length === 2 && Odds.handState(cards).total === 21;
  }

  function makeHand(bet, cards, fromSplit) {
    return {
      cards: cards,
      bet: bet,
      doubled: false,
      fromSplit: !!fromSplit,
      done: false,
      bust: false,
      blackjack: isNatural(cards, fromSplit),
      result: null,
      payout: 0,
    };
  }

  function startHand(session, bet, rng) {
    bet = Math.round(bet);
    if (bet <= 0) throw new Error("bet must be positive");
    if (bet > session.bankroll) throw new Error("not enough chips");

    var shuffled = needShoe(session, rng);
    session.bankroll -= bet;

    var p1 = draw(session);
    var d1 = draw(session);
    var p2 = draw(session);
    var d2 = draw(session);

    var hand = {
      id: ++session.handsPlayed,
      bet: bet,
      hands: [makeHand(bet, [p1, p2], false)],
      active: 0,
      dealer: { cards: [d1, d2], hidden: true },
      phase: "player",
      over: false,
      results: [],
      events: shuffled ? ["shuffle"] : [],
      shuffled: shuffled,
    };

    var up = Odds.value(d1);
    var dealerNatural = Odds.handState(hand.dealer.cards).total === 21;

    if ((up === 11 || up === 10) && dealerNatural) {
      hand.events.push("dealer-blackjack");
      settle(session, hand);
      return hand;
    }

    if (hand.hands[0].blackjack) {
      hand.events.push("player-blackjack");
      settle(session, hand);
      return hand;
    }

    return hand;
  }

  function activeHand(hand) {
    return hand.hands[hand.active];
  }

  function canDouble(hand) {
    var h = activeHand(hand);
    if (!h || hand.over) return false;
    return h.cards.length === 2 && !h.doubled && !h.done;
  }

  function canSplit(hand) {
    var h = activeHand(hand);
    if (!h || hand.over) return false;
    if (h.cards.length !== 2 || hand.hands.length >= 4) return false;
    return Odds.value(h.cards[0]) === Odds.value(h.cards[1]);
  }

  function advance(session, hand) {
    for (var i = 0; i < hand.hands.length; i++) {
      if (!hand.hands[i].done) {
        hand.active = i;
        return;
      }
    }
    dealerTurn(session, hand);
  }

  function hit(session, hand, rng) {
    if (hand.over) throw new Error("hand is over");
    var h = activeHand(hand);
    if (h.done) throw new Error("hand is done");

    h.cards.push(draw(session));
    var st = Odds.handState(h.cards);
    if (st.total > 21) {
      h.bust = true;
      h.done = true;
    } else if (st.total === 21) {
      h.done = true;
    }
    if (h.done) advance(session, hand);
    return hand;
  }

  function stand(session, hand) {
    if (hand.over) throw new Error("hand is over");
    var h = activeHand(hand);
    h.done = true;
    advance(session, hand);
    return hand;
  }

  function double(session, hand, rng) {
    if (!canDouble(hand)) throw new Error("cannot double now");
    var h = activeHand(hand);
    if (session.bankroll < h.bet) throw new Error("not enough chips to double");

    session.bankroll -= h.bet;
    h.bet *= 2;
    h.doubled = true;
    h.cards.push(draw(session));
    if (Odds.handState(h.cards).total > 21) h.bust = true;
    h.done = true;
    advance(session, hand);
    return hand;
  }

  function split(session, hand, rng) {
    if (!canSplit(hand)) throw new Error("cannot split now");
    var h = activeHand(hand);
    if (session.bankroll < h.bet) throw new Error("not enough chips to split");

    session.bankroll -= h.bet;
    var moved = h.cards.pop();
    var aces = Odds.value(h.cards[0]) === 11;

    var a = makeHand(h.bet, [h.cards[0], draw(session)], true);
    var b = makeHand(h.bet, [moved, draw(session)], true);

    if (aces) {
      a.done = true;
      b.done = true;
    } else {
      if (Odds.handState(a.cards).total === 21) a.done = true;
      if (Odds.handState(b.cards).total === 21) b.done = true;
    }

    hand.hands.splice(hand.active, 1, a, b);

    if (a.done) advance(session, hand);
    else hand.active = hand.active;

    return hand;
  }

  function dealerTurn(session, hand) {
    hand.phase = "dealer";
    hand.dealer.hidden = false;

    var anyLive = hand.hands.some(function (h) {
      return !h.bust;
    });

    if (anyLive) {
      var guard = 20;
      while (guard-- > 0) {
        if (Odds.handState(hand.dealer.cards).total >= 17) break;
        hand.dealer.cards.push(draw(session));
      }
    }

    settle(session, hand);
  }

  function settle(session, hand) {
    var dealerState = Odds.handState(hand.dealer.cards);
    var dealerBJ = hand.dealer.cards.length === 2 && dealerState.total === 21;
    var dealerTotal = dealerState.total;

    hand.over = true;
    hand.phase = "settled";
    hand.dealer.hidden = false;
    hand.results = [];

    hand.hands.forEach(function (h) {
      var st = Odds.handState(h.cards);
      var payout = 0;
      var result;

      if (h.bust) {
        result = "lose";
      } else if (h.blackjack && dealerBJ) {
        result = "push";
        payout = h.bet;
      } else if (h.blackjack) {
        result = "blackjack";
        payout = h.bet + Math.floor(h.bet * 1.5);
      } else if (dealerBJ) {
        result = "lose";
      } else if (dealerTotal > 21) {
        result = "win";
        payout = h.bet * 2;
      } else if (st.total > dealerTotal) {
        result = "win";
        payout = h.bet * 2;
      } else if (st.total === dealerTotal) {
        result = "push";
        payout = h.bet;
      } else {
        result = "lose";
      }

      h.result = result;
      h.payout = payout;
      hand.results.push({ hand: h, result: result, payout: payout });
    });

    var paid = hand.results.reduce(function (s, r) {
      return s + r.payout;
    }, 0);

    var wagered = hand.hands.reduce(function (s, h) {
      return s + h.bet;
    }, 0);

    session.bankroll += paid;
    hand.payout = paid;
    hand.net = paid - wagered;
  }

  return {
    DECKS: DECKS,
    createSession: createSession,
    shuffle: shuffle,
    startHand: startHand,
    hit: hit,
    stand: stand,
    double: double,
    split: split,
    canDouble: canDouble,
    canSplit: canSplit,
    activeHand: activeHand,
  };
});
