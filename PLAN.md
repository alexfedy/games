# Games — Poker & Blackjack vs Bot

Plan of record. No implementation until approved.

## 1. Locked decisions

| Decision | Choice |
| --- | --- |
| Poker game | Heads-up No-Limit Texas Hold'em (100bb stacks) |
| Poker stat (v1) | Win equity vs unknown bot hand, live per street |
| Blackjack rules | 6 decks, S17, BJ 3:2, double any two, split to 4, DAS, no surrender |
| Blackjack stats (v1) | Win / push / lose % and bust % |
| Difficulty | 3 tiers: Easy / Medium / Hard, distinct personalities |
| Stack | Vanilla HTML + CSS + JS, no build step, no dependencies |
| Look | Modern minimal dark, sans font, gold % accent (offsuit.app feel) |
| Persistence | localStorage: bankroll, settings, lifetime stats + reset |

Explicitly out of v1 (easy to add later): best-hand %, nut-closeness %, outs/improve, hand-category
distribution, pot-odds row, dealer final-hand distribution, card counting, insurance, surrender.

## 2. Constraints and how they shape the build

- **Must run by double-clicking `index.html`.** Chrome blocks ES modules and Web Workers on
  `file://`. Therefore: classic `<script>` tags, each file an IIFE attached to one global
  namespace (`window.Games`), and **no workers**. Poker equity runs as a time-sliced Monte Carlo
  loop (batches of ~2k sims per animation frame) so the UI never freezes.
- **Tests must run in Node.** Each logic file exports UMD-style (`if (typeof module !== 'undefined')
  module.exports = X`) so `node --test` can require it while the browser still gets the global.
- **No framework, no Tailwind.** Hand-written CSS with custom properties; components are small
  render functions returning DOM nodes.
- **The bot must not see your cards.** Game engine exposes two views: `publicState` and
  `botView` (bot hole cards + public only). The bot policy receives only `botView`, enforced by
  a test that asserts `heroHole` is absent.

## 3. File tree

```
games/
  index.html                 hub: two game cards, wallet, lifetime stats
  poker.html
  blackjack.html
  PLAN.md
  assets/
    css/
      tokens.css             colours, type scale, radii, shadows, motion
      base.css               reset, layout primitives, buttons, pills, stats rail
      hub.css
      poker.css
      blackjack.css
    js/
      core/
        rng.js               mulberry32 seeded RNG (reproducible bots + tests)
        cards.js             Card, Deck, 6-deck shoe, shuffle, rank/suit helpers
        money.js             integer cents/chips, formatting, payout helpers
        storage.js           versioned localStorage schema + migrations + reset
        difficulty.js        the three profiles (single source of truth)
        dom.js               tiny h()/mount helpers, number tweens
      poker/
        evaluator.js         7-card evaluator -> category + tiebreak array
        equity.js            time-sliced Monte Carlo equity
        engine.js            blinds, streets, betting legality, showdown, pots
        bot.js               policy driven by difficulty profile
        ui.js                table, cards, action bar, stats rail
      blackjack/
        engine.js            shoe, deal, actions, splits, payouts
        odds.js              composition-aware win/push/lose + bust
        ui.js
  tests/
    evaluator.test.js
    equity.test.js
    poker-engine.test.js
    blackjack-engine.test.js
    blackjack-odds.test.js
    sim.test.js
```

## 4. Design system

Tokens (dark):

```
--bg:#0A0B0D  --surface:#131519  --surface-2:#1A1D23  --line:rgba(255,255,255,.07)
--text:#F2F3F5  --muted:#8A9099  --accent:#F0B429 (gold, matches offsuit readouts)
--good:#3DD68C  --bad:#E5484D  --radius:12/16/24  --deal:180ms ease-out
```

- Type: system sans stack (Inter if installed), `font-variant-numeric: tabular-nums` on every
  number so percentages don't wobble as they update.
- Cards: white face, 16:22 ratio, 1px border, soft shadow, minimal pips for number cards,
  letterform centre for face cards. Card back: fine diagonal hatch, no logo.
- Layout: mobile-first single column; ≥900px two columns — table left, 320px stats rail right.
- Stats rail: label + big % (gold), thin progress bar, small secondary line for context
  ("vs random hand"). Numbers animate 120ms, respect `prefers-reduced-motion`.
- Bot presence: circular avatar, name, stack, "thinking…" pulse, difficulty tag.
- Accessibility: all actions real `<button>`s, focus rings, `aria-live="polite"` on the stats
  rail, keyboard shortcuts (`F` fold, `C` check/call, `R` raise, `H` hit, `S` stand, `D` double,
  `Space` deal/next).

## 5. Poker

### Rules implemented
- 2 players, button = small blind, alternately. Blinds 10/20, buy-in 1,000 (100bb).
- Streets: preflop, flop, turn, river, showdown. All-in runs out the board with no further betting.
- No-limit betting: min bet = BB, min raise = size of previous raise increment, all-in for less
  is legal, no string bets. Heads-up only, so **no side pots** — one pot, split on ties with the
  odd chip going to the hero.
- Actions: fold, check, call, bet/raise with slider + ½ / ¾ / pot / all-in presets.
- Showdown shows bot cards at showdown; folded hands never revealed.

### Equity engine (the visible percentage)
- Monte Carlo: deal the bot a uniformly random hand, run out the remaining board, evaluate both
  7-card hands, count win/tie. Repeat in time-sliced batches, target 20,000 sims (~±1% at 95%),
  display one decimal, cancel and restart whenever the board changes.
- Runs against a *random* hand, never the bot's actual cards — the % must be honest.
- Evaluator precomputes a rank key `[category, k1..k5]` so comparison is an array compare; no
  string parsing in the hot loop.

### Bot (three profiles, one code path)
Bot estimates its own equity against a modelled hero range (Easy: random; Medium: preflop chart +
made hands; Hard: weighted range that tightens with hero aggression), adds noise, then picks an
action from thresholds. All differences live in `difficulty.js`:

| Parameter | Easy | Medium | Hard |
| --- | --- | --- | --- |
| Mistake rate (random legal action) | 25% | 8% | 2% |
| Aggression (bet/raise propensity) | 0.25 | 0.55 | 0.80 |
| Bluff frequency | 0.03 | 0.12 | 0.18 |
| Call threshold (equity vs price) | -8% | 0% | +4% |
| Bet sizing | ½ pot only | ½–¾ pot | polarised ⅓ / ¾ / overbet |
| Preflop range | ~70% | ~45% | ~28%, 3-bet/4-bet aware |
| Exploits hero | none | none | punishes over-folding / over-calling |

Think time 400–900ms (skippable in settings). Bot never peeks. Difficulty changeable mid-session
from a segmented control in the rail.

## 6. Blackjack

### Rules
- 6 decks, shuffled; reshuffle at 75% penetration (4.5 decks) with a "shuffling" flash.
- Dealer stands on all 17. BJ pays 3:2. Double on any two cards. Split up to 4 hands, DAS on,
  split aces receive one card. No surrender, no insurance in v1.
- Bet 5 / 25 / 100 chips, capped by bankroll. Actions: hit, stand, double, split (buttons enable
  only when legal).

### Odds engine (the visible percentages)
- Bust % on the next card: exact — sum of remaining ranks that exceed 21 ÷ cards remaining.
- Win / push / lose for standing pat: build the dealer's final-total distribution from the
  **actual remaining shoe composition** via memoised recursion over `(total, soft, upcard)`, then
  compare against the player's total. Recompute when the composition changes (once per hand),
  so the numbers react to cards already seen rather than using a static table.
- Fallback if the recursion exceeds a 50ms budget: 25,000-sample Monte Carlo from the live shoe.
  Both paths must agree within ±0.5% in tests.
- Displayed for the current hand, assuming you stand now; updates after each hit, split hand
  switch, and new deal. Dealer hole card is hidden and never used by the odds.

### Payout and accounting
- Bankroll in integer chips. Every hand must satisfy: `bankroll_after = bankroll_before - stake +
  payout`. Property test over 100k simulated hands, plus "no negative bankroll, no stuck state".

## 7. Shared session and stats

- One wallet shared by both games (default 5,000) so the hub feels like a casino, per-game table
  minimums. Reload restores it; "Reset everything" wipes with confirmation.
- Tracked per game: hands played, wins/losses/pushes (blackjack), net chips, biggest pot/win,
  current streak, best difficulty beaten. Hub shows a compact summary card per game.
- Persisted under `games.v1` with a schema version; unknown/future version resets cleanly.

## 8. Build phases

**Phase 0 — scaffold.** `games/` dir, token + base CSS, hub page shell, `rng`, `cards`, `money`,
`storage`, `dom`, difficulty profiles, `node --test` wiring. Done when hub renders at 375px and
1440px and tests run green.

**Phase 1 — poker engine.** Evaluator + exhaustive tests, betting state machine, blinds/button
rotation, showdown and split pot, all-in runout. Done when 100k bot-vs-bot hands run without an
illegal state and chip conservation holds.

**Phase 2 — poker brains.** Time-sliced equity engine (+ AA-vs-random ≈ 85% test), the three bot
policies, bot-vs-bot self-play stats per tier (Hard must beat Easy over 50k hands; Hard must be
profitable vs a fixed calling station).

**Phase 3 — poker UI.** Table, cards with deal animation, action bar with raise slider, stats rail
with equity bar, difficulty control, hand history strip, showdown reveal.

**Phase 4 — blackjack engine + odds.** Shoe, actions, splits, payouts, composition-aware odds, and
tests against published 6-deck S17 figures (dealer bust ≈ 28.2%, 21 ≈ 7.8%).

**Phase 5 — blackjack UI.** Felt-less minimal table, dealer/player rows, per-hand chips and result
badges, win/push/lose + bust readout, bet selector, shoe indicator.

**Phase 6 — polish.** Persistence wiring, lifetime stats, responsive pass, keyboard shortcuts,
reduced motion, focus states, empty/insufficient-funds states, README with how to play and how to
run tests.

## 9. Risks

- **Exact blackjack odds are the hardest piece.** Mitigated by a fixed-composition fallback and a
  test that both paths agree; if the recursion proves slow it ships as the Monte Carlo path with
  the same UI.
- **"Hard" bot is heuristic, not a GTO solver.** Plan states this plainly in the README; the goal
  is a credible, punishing opponent, not solver-grade play.
- **file:// limits.** Already designed around (classic scripts, no workers). If you later want
  modules/workers, a two-line `npx serve` note covers it.
- **Equity must stay honest.** The stats rail reads only from the random-hand engine, never the
  bot view.

## 10. Defaults I'll assume unless you say otherwise

1. Shared 5,000-chip wallet, per-game minimums; poker buy-in 1,000 at 10/20.
2. Bot cards hidden until showdown; mucking is automatic when the bot folds.
3. No sound effects (silent by default, no assets to ship).
4. Mobile play supported but desktop-first layout for the stats rail.
