(function (root, factory) {
  if (typeof module === "object" && module.exports) module.exports = factory();
  else {
    root.Games = root.Games || {};
    root.Games.DOM = factory();
  }
})(typeof self !== "undefined" ? self : this, function () {
  "use strict";

  function append(el, child) {
    if (child == null || child === false) return;
    if (Array.isArray(child)) {
      child.forEach(function (c) {
        append(el, c);
      });
      return;
    }
    if (child.nodeType) el.appendChild(child);
    else el.appendChild(document.createTextNode(String(child)));
  }

  function h(tag, props) {
    var el = document.createElement(tag);
    if (props) {
      Object.keys(props).forEach(function (k) {
        var v = props[k];
        if (v == null || v === false) return;
        if (k === "class") el.className = v;
        else if (k === "text") el.textContent = v;
        else if (k === "dataset") {
          Object.keys(v).forEach(function (d) {
            el.dataset[d] = v[d];
          });
        } else if (k.slice(0, 2) === "on" && typeof v === "function") {
          el.addEventListener(k.slice(2).toLowerCase(), v);
        } else if (k in el) el[k] = v;
        else el.setAttribute(k, v === true ? "" : v);
      });
    }
    for (var i = 2; i < arguments.length; i++) append(el, arguments[i]);
    return el;
  }

  function clear(el) {
    while (el.firstChild) el.removeChild(el.firstChild);
    return el;
  }

  function sleep(ms) {
    return new Promise(function (resolve) {
      setTimeout(resolve, ms);
    });
  }

  function raf() {
    return new Promise(function (resolve) {
      if (typeof requestAnimationFrame === "function") requestAnimationFrame(resolve);
      else setTimeout(resolve, 16);
    });
  }

  return { h: h, clear: clear, append: append, sleep: sleep, raf: raf };
});
