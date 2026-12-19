# Stool Pigeon — Multiplayer and player-facing table plan

Status: **implemented** in the current build. The remaining notes below are
kept as the design record for the change.

All UI direction and construction questions from the first two reviews are answered below.

This document captures two connected changes:

1. expanding online Stool Pigeon beyond two players;
2. rebuilding the table so it feels **player-facing** rather than **board-facing**.

It captures the agreed product and UI decisions and leaves no open design questions before implementation.

---

## 1. Goals

- Support online tables with **more than two players**: 4 players in the first release, with room to consider 5–6 later.
- Keep the server authoritative and never leak hidden cards, draw-pile order, or private looks.
- Keep the current two-player online game and solo game working while the N-player path is added.
- Make the table read as **your side of the table**: your cards are the foreground, your opponent(s) are further away and smaller, and the draw/play area is the centre of attention.
- Keep the existing identity: cream paper, navy ink, coral accent, drawn-power actions, the Rat, the race window, and the natural-motion rules.

### Non-goals for the first multiplayer release

- Bots in online multiplayer rooms.
- Spectators.
- Accounts, friends lists, chat or voice.
- Tables larger than 4 in the first release (revisit 5–6 after playtesting).
- Matchmaking beyond a four-digit room code.

---

## 2. Player-facing UI (requested direction)

The current table is **board-facing**: both players' scenes sit in a neutral shared layout and compete for the same visual weight. The requested direction is the opposite: the screen should feel like **the player's own place at the table**.

### Visual hierarchy

From nearest/largest to furthest/smallest:

1. **Your scene / hand** — the largest cards on screen, anchored low, close to the action bar.
2. **Draw pile, played card and play pile** — prominent in the middle between you and the opponents; the drawn card and its choices stay in this central deck/play area.
3. **Opponents** — smaller cards and shorter seat strips, set back near the top edge.
4. **Log, record, rules rail** — secondary information, pushed to the edge or below the table.

The player should mostly see **their own four cards, the deck and the current decision**. Opponents remain visible and targetable, but they should not dominate the composition.

### Locked UI decisions

These were confirmed in the first review:

| Decision | Choice |
| --- | --- |
| Opponent visibility | Keep opponent mini cards visible on desktop. They stay targetable without opening a panel. |
| Your cards | Keep the 2×2 scene, but make it larger and lower on the screen. |
| First player count | 4 players. |
| Phone opponents | Auto-collapse to compact strips; tap any opponent strip to expand or collapse it at any time. |
| Drawn card | Stays in the central deck/play area, not beside your hand. |
| Seat names | A name field when joining (and for the host when creating); fallback to a default seat name if left blank. |
| Start flow | Host presses the final start button once every player has finished their opening looks. |
| Rematch | Every seat must accept (unanimous ready). |
| Solo layout | Apply the player-facing layout to both solo and online at the same time. |
| Table metaphor | “Your side of a shared table”: opponents across from you, deck between you. |

### What that means in practice

- Your scene cards become noticeably larger than the current shared-table size.
- Opponent scenes shrink to a compact representation, especially on phones.
- The gap and scale difference between your row and the opponents' row creates depth without adding fake 3D.
- The draw pile, played card and play pile form a prominent central work area between you and the opponents; the drawn card and its choices stay there.
- The action bar stays directly under your cards.
- Turn indicators, names and activity markers identify opponents without pulling focus from your hand.
- All targeting still works: slam, peek, swap, give and Kingpin plant must remain easy to hit even when opponent cards are small.

### Important constraint

Opponent cards still need to be readable enough to click for peeks, swaps and slaps. On desktop they remain visible as mini cards. On phones they auto-collapse into compact name/count strips; tapping a strip expands it at any time, and tapping again collapses it.

### Mobile behaviour

The first-person hierarchy matters most on phones:

- Your cards keep priority in both size and screen position.
- Opponents auto-collapse into compact top strips with names, card counts and mini card backs.
- Tapping an opponent strip expands it at any time; tapping it again collapses it, so expansion is reversible and not tied only to targeting.
- The deck, played card, drawn card and primary action stay visible without scrolling.

---

## 3. Rules decisions to lock before coding

These are product decisions, not implementation details.

| Topic | Current 2-player behaviour | Question for N players |
| --- | --- | --- |
| Table size | Always 2 | Locked: 4-player tables in the first release, while keeping the 2-player option. |
| Deal | 4 cards each | Keep 4 each? With 6 players that is 24 dealt, 30 in the draw pile. |
| Opening looks | 2 cards each | Keep 2 each, all chosen before the hand starts. |
| Start | Joiner triggers the deal | Locked: all players finish opening looks, then the host presses the final start button. |
| Turn order | Alternating | Clockwise seat order, starting at a random seat. |
| Knock | One final turn for the other player | One final turn for every other player (`turnsLeft = players - 1`). |
| Race | One 3.2s window, anyone can slap | Same global window; decide whether it needs to shrink with more players. |
| Empty scene | First empty scene wins immediately | Keep “first to empty wins” with N players. |
| Give after a steal | Thief hands one card to the victim | Same, targeted at the player whose card was taken. |
| Rematch | One player restarts the table | Locked: unanimous ready across every remaining seat. |
| Leaving | Room closes for both players | Close for everyone, or remove one seat and continue? |
| Disconnect | Reload restores the seat from the tab token | Same; decide whether a missing player blocks the table. |

### Recommended starting point

- **4-player maximum** for the first release.
- 4 cards each, 2 opening looks each.
- Every player finishes opening looks; the host presses the final start button.
- Clockwise turns from a random seat.
- Keep the 3.2s race window for the first playtest.
- Any explicit leave closes the table for everyone, matching today.
- Rematch requires every remaining seat to accept.
- The player-facing layout ships for solo and online together.

---

## 4. Technical plan

The two-player assumption lives in three layers. Change them in this order.

### Phase 1 — Generalise the engine

File: `assets/js/pigeon/engine.js`

- `create()` accepts `playerCount`, defaulting to 2 so solo and the current online game stay unchanged.
- Keep the solo bot path explicitly two-player.
- Replace the two-seat projection in `viewFor()`:
  - current code forces `seat` to 0 or 1 and uses `other = 1 - seat`;
  - new view should carry every player with `{ seat, name, isYou, scene }`;
  - the viewer should still be easy to identify, but the UI must not assume “the opponent is players[1]”.
- Generalise `closeHand()`, `reveal()` and `result`:
  - N scores and card counts;
  - a ranking, not just “you vs Pigeon”;
  - winner/tie handling across N players.
- Audit every hardcoded target:
  - slam owner/index;
  - give from/to;
  - peek and effect-swap owners;
  - Kingpin plant target;
  - activity owners and log positions.
- Turn cycling (`% players.length`), knock countdown (`players.length - 1`), opening looks per seat and race matching already have useful N-player foundations.
- Do **not** generalise the bot helpers yet; online multiplayer is human-only.

### Phase 2 — Generalise the room service

File: `lib/pigeon-room.js`

- Replace the fixed two-seat array with a fixed-size seats array and `maxPlayers`.
- `create` accepts a table size; `join` fills the first free seat and rejects only when full.
- `stateResponse` exposes:
  - `seatCount` / `maxPlayers`;
  - display names for each seat (from the create/join name field, with a safe default if blank);
  - the seat-relative view;
  - never another seat's token.
- The host gets a final start action once every seat has finished opening looks.
- Rematch waits for every remaining seat to accept before dealing again.
- Keep the single JSON room document and Redis lock. They work for 4–6 players.
- Keep the long-poll; all seats wake on a room version change.
- Add a table-size or protocol field so a room created by an older client is rejected cleanly after deploy.
- Follow the v1 rule: an explicit leave closes the table for everyone; reloading restores a seat from the tab token.

### Phase 3 — Rebuild the table UI

Files: `pigeon.html`, `assets/js/pigeon/ui.js`, `assets/css/pigeon.css`

- The DOM currently has exactly two seat blocks (`bot-seat`, `you-seat`) and fixed scene containers.
- Render your seat as the large foreground position and opponents as compact top seats.
- Replace all `game.players[1]` / `owner === 1` assumptions with seat-aware rendering.
- Make labels owner-aware:
  - “your top left” vs “Maya's top left”;
  - “Pigeon peeks…” becomes “Maya peeks…”;
  - result rows become a ranking table.
- Add a name field when creating or joining a table, with a fallback default seat name if left blank.
- Add a waiting room / start panel showing every seat, its opening-look progress, and a host-only final start button.
- On phones, opponent strips expand and collapse on tap at any time, including outside targeting.
- Keep activity highlights position-only and extend them to any opponent.
- Ensure the race bar, give prompt, peek/swap hints and Kingpin copy all name the acting player.
- Preserve the existing motion language: short entrances, no decorative loops, distance-scaled flights, reduced-motion fallbacks.

### Phase 4 — Test and roll out

Engine tests:

- 3-, 4- and 6-player deal and turn cycling;
- knock countdown and reveal ranking;
- race and slap from every seat;
- peek, swap, eliminate and plant targeting across seats;
- give chains and empty-scene wins;
- draw-pile refill with N players;
- seat-relative views never leak faces or draw order.

Room tests:

- create with a size, fill all seats, reject an extra join;
- wrong token rejected;
- long-poll wakes every seat;
- Rat rejection marks the acting seat only;
- leave/rematch behaviour;
- old protocol/table-size room rejected.

Browser tests:

- 3 and 4 tabs on the same table;
- desktop and 390px phone widths;
- opponent mini-cards remain targetable;
- player-facing hierarchy holds at both sizes;
- result ranking and rematch across all seats.

Rollout order:

1. Engine `playerCount` with all existing 2-player tests still green.
2. Room seats and joins, still behind a 4-player room option.
3. Player-facing layout for the current 2-player option.
4. Enable 3–4 player rooms.
5. Consider 5–6 only after pacing and mobile layout are proven.

---

## 5. Proposed layout sketches (text)

### 2 players

```
[ Maya — 4 cards, small top row ]

        [ draw ] [ played ] [ play ]

[ your four cards — large, close ]

[ action bar / decisions ]
```

### 3 players

```
[ Maya — small ]     [ Sam — small ]

           [ draw ] [ played ] [ play ]

[ your four cards — large, close ]

[ action bar / decision ]
```

### 4 players

```
[ Maya — small ]  [ Sam — small ]  [ Alex — small ]

              [ draw ] [ played ] [ play ]

[ your four cards — large, close ]

[ action bar / decision ]
```

### Phone

```
[ opponent strips: name + card count + mini backs ]
              [ draw ] [ played ] [ play ]
[ your four cards — dominant, near the action bar ]
[ action bar ]
```

Tapping any collapsed opponent strip expands that opponent's cards at any time; tapping it again collapses it.

## 6. Resolved construction decisions

These were confirmed after the first UI review:

1. **Drawn card location:** stays in the central deck/play area.
2. **Phone opponent expansion:** tapping any opponent strip expands or collapses it at any time.
3. **Seat names:** a name field when joining (and for the host when creating), with a fallback default if left blank.
4. **Start flow:** the host presses the final start button once everyone has finished their opening looks.
5. **Rematch:** unanimous ready across every remaining seat.

Leaving and disconnect behaviour follow the recommended starting point unless changed later: an explicit leave closes the table for everyone, and a reload restores the seat from the tab token.

---

## 7. Acceptance criteria

- A room can be created for the agreed player count and all seats can join with four-digit codes.
- No client receives another seat's hidden card, private peek, or draw-pile contents.
- Turn order, knock, race, give, peek, swap, eliminate and empty-scene wins work for every seat.
- On desktop and phone, the player's own cards are the largest, closest cards on screen; opponents are compact but still targetable.
- The draw pile, played card, play pile and current decision stay in the central work area, visible without scrolling.
- The two-player solo and online paths still pass their existing tests.
- The full suite and browser checks pass before deploy.