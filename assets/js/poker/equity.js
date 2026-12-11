(function (root, factory) {
  if (typeof module === "object" && module.exports) {
    module.exports = factory(
      require("../core/cards"),
      require("../core/rng"),
      require("./evaluator")
    );
  } else {
    root.Games = root.Games || {};
    root.Games.Poker = root.Games.Poker || {};
    root.Games.Poker.Equity = factory(root.Games.Cards, root.Games.RNG, root.Games.Evaluator);
  }
})(typeof self !== "undefined" ? self : this, function (Cards, RNG, Evaluator) {
  "use strict";

  function available(hole, board, dead) {
    var used = new Uint8Array(52);
    var all = [].concat(hole || [], board || [], dead || []);
    for (var i = 0; i < all.length; i++) used[Cards.key(all[i])] = 1;

    var out = [];
    for (var s = 0; s < 4; s++) {
      for (var r = 2; r <= 14; r++) {
        var c = { r: r, s: Cards.SUITS[s] };
        if (!used[Cards.key(c)]) out.push(c);
      }
    }
    return out;
  }

  function batch(avail, hole, board, n, rng, acc) {
    var boardNeed = 5 - board.length;
    var draw = 2 + boardNeed;
    for (var i = 0; i < n; i++) {
      var d = avail.slice();
      var len = d.length;
      for (var k = 0; k < draw; k++) {
        var j = k + ((rng.next() * (len - k)) | 0);
        var tmp = d[k];
        d[k] = d[j];
        d[j] = tmp;
      }

      var run = board.slice();
      for (var m = 0; m < boardNeed; m++) run.push(d[2 + m]);

      var heroKey = Evaluator.evaluate(hole.concat(run));
      var villainKey = Evaluator.evaluate([d[0], d[1]].concat(run));

      if (heroKey > villainKey) acc.win++;
      else if (heroKey === villainKey) acc.tie++;
    }
  }

  function sync(hole, board, sims, rng, dead) {
    rng = rng || RNG.create(RNG.seedFrom());
    var avail = available(hole, board, dead);
    var acc = { win: 0, tie: 0, sims: sims };
    batch(avail, hole, board, sims, rng, acc);
    acc.equity = (acc.win + acc.tie / 2) / sims;
    acc.pWin = acc.win / sims;
    acc.pTie = acc.tie / sims;
    return acc;
  }

  function river(hole, board) {
    if (board.length !== 5) return null;
    var avail = available(hole, board);
    var heroKey = Evaluator.evaluate(hole.concat(board));
    var win = 0;
    var tie = 0;
    var n = 0;

    for (var i = 0; i < avail.length; i++) {
      for (var j = i + 1; j < avail.length; j++) {
        var villainKey = Evaluator.evaluate([avail[i], avail[j]].concat(board));
        if (heroKey > villainKey) win++;
        else if (heroKey === villainKey) tie++;
        n++;
      }
    }

    return {
      win: win / n,
      tie: tie / n,
      equity: (win + tie / 2) / n,
      sims: n,
      exact: true,
      done: true,
    };
  }

  function start(opts) {
    var rng = opts.rng || RNG.create(opts.seed == null ? RNG.seedFrom() : opts.seed);
    var avail = available(opts.hole, opts.board, opts.dead);
    var target = opts.sims || 20000;
    var chunk = opts.chunk || 2000;
    var acc = { win: 0, tie: 0, sims: 0 };
    var cancelled = false;
    var timer = null;

    function emit() {
      var done = acc.sims;
      var res = {
        win: acc.win / done,
        tie: acc.tie / done,
        equity: (acc.win + acc.tie / 2) / done,
        sims: done,
        done: done >= target,
      };
      if (opts.onUpdate) opts.onUpdate(res);
      return res;
    }

    function tick() {
      if (cancelled) return;
      var n = Math.min(chunk, target - acc.sims);
      batch(avail, opts.hole, opts.board, n, rng, acc);
      acc.sims += n;

      var res = emit();
      if (acc.sims < target) {
        timer = setTimeout(tick, 0);
      } else if (opts.onDone) {
        opts.onDone(res);
      }
    }

    tick();

    return {
      cancel: function () {
        cancelled = true;
        if (timer) clearTimeout(timer);
      },
    };
  }

  return {
    available: available,
    estimate: sync,
    river: river,
    start: start,
  };
});
