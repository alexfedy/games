(function (root, factory) {
  if (typeof module === "object" && module.exports) module.exports = factory();
  else {
    root.Games = root.Games || {};
    root.Games.RNG = factory();
  }
})(typeof self !== "undefined" ? self : this, function () {
  "use strict";

  function create(seed) {
    var state = (seed >>> 0) || 0x9e3779b9;

    function next() {
      state = (state + 0x6d2b79f5) | 0;
      var t = Math.imul(state ^ (state >>> 15), 1 | state);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    }

    return {
      next: next,
      int: function (n) {
        return (next() * n) | 0;
      },
      chance: function (p) {
        return next() < p;
      },
      pick: function (list) {
        return list[(next() * list.length) | 0];
      },
      shuffle: function (list) {
        for (var i = list.length - 1; i > 0; i--) {
          var j = (next() * (i + 1)) | 0;
          var tmp = list[i];
          list[i] = list[j];
          list[j] = tmp;
        }
        return list;
      },
    };
  }

  return {
    create: create,
    seedFrom: function () {
      return (Date.now() ^ (Math.random() * 0xffffffff)) >>> 0;
    },
  };
});
