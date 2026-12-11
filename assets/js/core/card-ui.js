(function (root, factory) {
  if (typeof module === "object" && module.exports) module.exports = factory(require("./cards"), require("./dom"));
  else {
    root.Games = root.Games || {};
    root.Games.CardUI = factory(root.Games.Cards, root.Games.DOM);
  }
})(typeof self !== "undefined" ? self : this, function (Cards, DOM) {
  "use strict";

  var h = DOM.h;

  function corner(card) {
    return h(
      "div",
      { class: "card__corner" },
      h("span", { class: "card__rank", text: Cards.rankChar(card.r) }),
      h("span", { class: "card__suit", text: Cards.SUIT_SYMBOL[card.s] })
    );
  }

  function cardEl(card, opts) {
    opts = opts || {};
    if (opts.back || !card) {
      var backEl = h("div", {
        class: "card card--back " + (opts.className || ""),
        "aria-hidden": "true",
      });
      if (opts.delay) backEl.style.animationDelay = opts.delay + "ms";
      if (opts.animate === false) backEl.classList.add("card--still");
      return backEl;
    }
    var cls = "card" + (Cards.isRed(card) ? " card--red" : "");
    if (opts.className) cls += " " + opts.className;
    if (opts.animate === false) cls += " card--still";
    var el = h(
      "div",
      {
        class: cls.trim(),
        role: "img",
        "aria-label": Cards.rankName(card.r) + " of " + Cards.SUIT_NAME[card.s],
      },
      corner(card),
      h("span", { class: "card__pip", "aria-hidden": "true", text: Cards.SUIT_SYMBOL[card.s] })
    );
    if (opts.delay) el.style.animationDelay = opts.delay + "ms";
    return el;
  }

  function sync(container, signature, build) {
    if (container.dataset.sig === signature) return false;
    container.dataset.sig = signature;
    container.innerHTML = "";
    build(container);
    return true;
  }

  function emptyEl(opts) {
    opts = opts || {};
    return h("div", {
      class: "card card--outline " + (opts.className || ""),
      "aria-hidden": "true",
    });
  }

  function row(cards, opts) {
    opts = opts || {};
    return h(
      "div",
      { class: "card-row " + (opts.className || "") },
      cards.map(function (c) {
        return cardEl(c, opts);
      })
    );
  }

  return {
    card: cardEl,
    back: cardEl.bind(null, null, { back: true }),
    empty: emptyEl,
    row: row,
    sync: sync,
  };
});
