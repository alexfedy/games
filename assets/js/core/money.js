(function (root, factory) {
  if (typeof module === "object" && module.exports) module.exports = factory();
  else {
    root.Games = root.Games || {};
    root.Games.Money = factory();
  }
})(typeof self !== "undefined" ? self : this, function () {
  "use strict";

  function format(n) {
    var v = Math.round(n);
    return v.toString().replace(/\B(?=(\d{3})+(?!\d))/g, ",");
  }

  function pct(x, digits) {
    if (!isFinite(x)) return "\u2014";
    return (x * 100).toFixed(digits == null ? 1 : digits) + "%";
  }

  function signed(n) {
    var v = Math.round(n);
    return (v > 0 ? "+" : v < 0 ? "\u2212" : "") + format(Math.abs(v));
  }

  function clamp(n, lo, hi) {
    return Math.max(lo, Math.min(hi, n));
  }

  function roundTo(n, step) {
    return Math.round(n / step) * step;
  }

  return { format: format, pct: pct, signed: signed, clamp: clamp, roundTo: roundTo };
});
