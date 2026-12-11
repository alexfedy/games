(function (root, factory) {
  if (typeof module === "object" && module.exports) module.exports = factory();
  else {
    root.Games = root.Games || {};
    root.Games.Cards = factory();
  }
})(typeof self !== "undefined" ? self : this, function () {
  "use strict";

  var SUITS = ["c", "d", "h", "s"];
  var SUIT_SYMBOL = { c: "\u2663", d: "\u2666", h: "\u2665", s: "\u2660" };
  var SUIT_NAME = { c: "clubs", d: "diamonds", h: "hearts", s: "spades" };

  function card(rank, suit) {
    return { r: rank, s: suit };
  }

  function makeDeck(count) {
    var deck = [];
    for (var d = 0; d < (count || 1); d++) {
      for (var s = 0; s < 4; s++) {
        for (var r = 2; r <= 14; r++) deck.push(card(r, SUITS[s]));
      }
    }
    return deck;
  }

  function rankChar(rank) {
    if (rank === 14) return "A";
    if (rank === 13) return "K";
    if (rank === 12) return "Q";
    if (rank === 11) return "J";
    if (rank === 10) return "10";
    return String(rank);
  }

  function rankName(rank) {
    var names = {
      2: "two", 3: "three", 4: "four", 5: "five", 6: "six", 7: "seven",
      8: "eight", 9: "nine", 10: "ten", 11: "jack", 12: "queen",
      13: "king", 14: "ace",
    };
    return names[rank] || String(rank);
  }

  function isRed(c) {
    return c.s === "d" || c.s === "h";
  }

  function label(c) {
    return rankChar(c.r) + SUIT_SYMBOL[c.s];
  }

  function key(c) {
    return (c.r - 2) * 4 + SUITS.indexOf(c.s);
  }

  function parse(str) {
    var suits = { c: "c", d: "d", h: "h", s: "s" };
    var ranks = { "2": 2, "3": 3, "4": 4, "5": 5, "6": 6, "7": 7, "8": 8, "9": 9,
      T: 10, "10": 10, J: 11, Q: 12, K: 13, A: 14 };
    str = str.trim();
    var suit = str[str.length - 1].toLowerCase();
    var rank = str.slice(0, -1).toUpperCase();
    if (!suits[suit] || !ranks[rank]) throw new Error("bad card: " + str);
    return card(ranks[rank], suit);
  }

  function deckOut(count, seen, rng) {
    var deck = makeDeck(count || 6);
    if (seen && seen.length) {
      for (var i = 0; i < seen.length; i++) {
        for (var j = 0; j < deck.length; j++) {
          if (deck[j].r === seen[i].r && deck[j].s === seen[i].s) {
            deck.splice(j, 1);
            break;
          }
        }
      }
    }
    return rng ? rng.shuffle(deck) : deck;
  }

  return {
    SUITS: SUITS,
    SUIT_SYMBOL: SUIT_SYMBOL,
    SUIT_NAME: SUIT_NAME,
    card: card,
    makeDeck: makeDeck,
    rankChar: rankChar,
    rankName: rankName,
    isRed: isRed,
    label: label,
    key: key,
    parse: parse,
    deckOut: deckOut,
  };
});
