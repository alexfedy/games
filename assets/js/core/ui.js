(function (root, factory) {
  if (typeof module === "object" && module.exports) module.exports = factory();
  else {
    root.Games = root.Games || {};
    root.Games.UI = factory();
  }
})(typeof self !== "undefined" ? self : this, function () {
  "use strict";

  function segmented(container, options, value, onChange) {
    container.innerHTML = "";
    options.forEach(function (opt) {
      var btn = document.createElement("button");
      btn.type = "button";
      btn.textContent = opt.label;
      btn.title = opt.title || "";
      btn.setAttribute("aria-pressed", String(opt.key === value));
      btn.addEventListener("click", function () {
        Array.prototype.forEach.call(container.children, function (child) {
          child.setAttribute("aria-pressed", String(child === btn));
        });
        onChange(opt.key);
      });
      container.appendChild(btn);
    });
  }

  function menu(opts) {
    var existing = document.querySelector(".modal");
    if (existing) existing.remove();

    var wrap = document.createElement("div");
    wrap.className = "modal";

    var card = document.createElement("div");
    card.className = "modal__card";
    card.setAttribute("role", "dialog");
    card.setAttribute("aria-modal", "true");

    var title = document.createElement("h2");
    title.textContent = opts.title || "Options";
    card.appendChild(title);

    (opts.rows || []).forEach(function (row) {
      var line = document.createElement("div");
      line.className = "modal__row";

      var text = document.createElement("div");
      var t = document.createElement("div");
      t.style.fontSize = "13.5px";
      t.style.fontWeight = "550";
      t.textContent = row.title;
      text.appendChild(t);
      if (row.desc) {
        var d = document.createElement("p");
        d.textContent = row.desc;
        text.appendChild(d);
      }

      var btn = document.createElement("button");
      btn.type = "button";
      btn.className = "btn btn--sm" + (row.danger ? " btn--danger" : "");
      btn.textContent = row.button || "Open";
      btn.addEventListener("click", function () {
        wrap.remove();
        if (row.onClick) row.onClick();
      });

      line.appendChild(text);
      line.appendChild(btn);
      card.appendChild(line);
    });

    var actions = document.createElement("div");
    actions.className = "modal__actions";
    var close = document.createElement("button");
    close.type = "button";
    close.className = "btn btn--ghost btn--block";
    close.textContent = "Close";
    close.addEventListener("click", function () {
      wrap.remove();
    });
    actions.appendChild(close);
    card.appendChild(actions);

    wrap.appendChild(card);
    wrap.addEventListener("click", function (e) {
      if (e.target === wrap) wrap.remove();
    });

    document.body.appendChild(wrap);

    function onKey(e) {
      if (e.key === "Escape") {
        wrap.remove();
        document.removeEventListener("keydown", onKey);
      }
    }
    document.addEventListener("keydown", onKey);
    close.focus();
  }

  function flash(el, className) {
    if (!el) return;
    el.classList.add(className);
    setTimeout(function () {
      el.classList.remove(className);
    }, 320);
  }

  return { segmented: segmented, menu: menu, flash: flash };
});
