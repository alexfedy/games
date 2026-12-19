# Games

Three practice tables against a bot: heads-up no-limit hold'em, six-deck
blackjack, and Stool Pigeon dealt from a standard deck plus two jokers. No build step and no
dependencies — opening `index.html` directly works, and solo play never touches the network.
Online Stool Pigeon for 2-4 players adds one serverless function and a Redis store on Vercel.

```
index.html          hub: wallet, lifetime stats, all three tables
poker.html          10/20 heads-up NLHE with live equity
blackjack.html      six-deck blackjack with shoe-aware odds
pigeon.html         Stool Pigeon — paper, navy ink and one coral accent
api/pigeon.js       Vercel function for online rooms
lib/pigeon-room.js  room service: create / join / state / action / leave
lib/store-upstash.js  tiny Upstash Redis REST client
assets/css/         tokens, base, hub, poker, blackjack, pigeon
assets/js/core/     cards, rng, money, storage, difficulty, dom, card-ui, ui
assets/js/poker/    evaluator, engine, equity, bot, ui
assets/js/blackjack/engine, odds, ui
assets/js/pigeon/   engine, ui
assets/js/hub.js
tests/              node --test suites
```

## Playing

Open `index.html` in a browser. Everything is vanilla HTML/CSS/JS loaded as
classic scripts, so `file://` works.

**Poker** — 10/20 blinds, you sit with up to 1,000 chips (100bb) taken from the
shared wallet. Fold / check / call / raise with the slider or the ½, ¾, pot and
all-in presets. `F` fold, `C` check or call, `R` raise, `Space` deal and advance.
A hand-rankings cheat sheet sits under the win-probability panel, and a
starting-hand chart (equity vs a random hand for all 169 hands) highlights the
cell your hole cards land on. The bot's latest action also pops up as a bubble
beside its cards and fades out after a couple of seconds.
Your stack is returned to the wallet when you leave the table.

**Blackjack** — pick a chip, then Deal. `H` hit, `S` stand, `D` double, `P` split,
`Space` deal the next hand.

**Stool Pigeon** — four cards go face down in front of you and the Pigeon, laid
out 2×2. You choose which two of yours to flip and memorise before every card
goes back face down. Draw, then swap the card into your scene (the replaced card
is played) or play the drawn card straight to the pile. A power card you just
drew can be used for its action instead of kept. When a witness hits the pile you
have about three seconds to slap the same number from either crime scene.
Click a card to act; the bar under the table always says what is legal.

The wallet is shared. If a table goes broke, options offer a bankroll reset
without wiping lifetime stats. Stool Pigeon costs nothing to play — it keeps its
own win/streak record.

### Online Stool Pigeon

Press **Play a friend** on the Stool Pigeon page, enter a name, choose a 2- or
4-player table, create a room, and share the four-digit number it shows. Other
players enter that number and a name to take the open seats. The table deals
when every seat is filled; everyone takes two opening looks at the same time,
then the host presses **Start the table** and the first player is picked at
random.

The table is player-facing: your own scene is the large foreground hand, the
draw and play piles sit in the middle, and opponents appear as smaller seats
across the top. On phones opponents collapse into compact strips and expand on
tap at any time.

The server owns the game. Each browser only ever receives its own seat's view —
the other players' face-down cards, the draw pile and private peeks are never
sent. During a race every seat sees the same deadline, so the slap window is
shared. Moves travel over a single `POST /api/pigeon` call and the client
long-polls the room state, so other seats' moves arrive without a fixed polling
delay.

Reloading the page keeps your seat for that tab; **New game** or the room's
leave button ends the room for everyone. A rematch needs every remaining seat
to accept before the next hand is dealt. Online hands do not count toward the
solo win/loss record. On the `file://` copy the button only explains that
online play lives on the live site.

Rooms live in Upstash Redis under `pigeon:room:<code>` for six hours. The
Vercel project needs one of the Marketplace variable pairs
`UPSTASH_REDIS_REST_URL` / `UPSTASH_REDIS_REST_TOKEN`,
`UPSTASH_REDIS_KV_REST_API_URL` / `UPSTASH_REDIS_KV_REST_API_TOKEN`, or
`KV_REST_API_URL` / `KV_REST_API_TOKEN` (set automatically by installing
Upstash from the Vercel Marketplace). Without them `/api/pigeon` answers 503
and the page says online play isn't configured yet.

## Rules

Poker is standard heads-up no-limit hold'em with a single 20-chip big blind,
minimum raise tracking, and uncalled all-in bets refunded before the pot is paid.
The bot only ever receives its own hole cards plus public state, so the equity
number cannot leak its hand.

Blackjack uses six decks, dealer stands on all 17s, blackjack pays 3:2, double on
any first two cards, split up to four hands, double after split allowed, no
surrender and no insurance. The dealer peeks for blackjack on an ace or ten.
Naturals pay `bet + floor(bet * 1.5)`.

### Stool Pigeon on a standard deck

The retail game ships 54 cards in the same proportions as a standard deck plus
two jokers, so the mapping is exact — and the printed point values match:

| Stool Pigeon | Standard deck | Copies | Points |
| --- | --- | --- | --- |
| Witness 2–10 | 2–10 in all four suits | 4 each (36) | face value |
| Kingpin | J♠ J♥ J♦ J♣ | 4 | 1 |
| Stool Pigeon | Q♠ Q♥ Q♦ Q♣ | 4 | 7 |
| Vendetta | K♠ K♥ K♦ K♣ | 4 | 4 |
| Bamboozle | A♠ A♥ A♦ A♣ | 4 | 5 |
| Meatball | one joker | 1 | 0 |
| Rat | the other joker | 1 | top of the draw pile |

Only numbers are witnesses. Cards are played without suits; the rank and suit
pair is kept solely as an internal unique id.

- **Kingpin** — eliminate one of your own cards (it leaves your scene for good,
  with no replacement), or plant the top draw card in the other player's scene.
- **Stool Pigeon** — look at any face-down card.
- **Bamboozle** — swap any two face-down cards, yours or theirs.
- **Vendetta** — look at a card, then swap any two.
- **Rat** — drawing it and playing it sends it straight into your scene. Swapping
  a Rat out of a scene makes it bounce back, and its owner keeps the drawn card.
  Only a swap or an elimination moves it.
- **Meatball** — a witness worth zero. Only one exists, so it can never be
  matched.

A power card can only be used for its action when it is drawn from the deck. Once
a power has entered a scene, swapping it out puts it on the pile as a dead value
card — no action.

A played witness stays on the pile until someone matches it or another card is
played on top. Matching from the other player's scene costs you one of your own
cards. A wrong slap returns the card and adds a penalty card from the draw pile.
You may not take a face-up pigeon card off the play pile with your draw, and you
may not slap a witness onto a pigeon card that happens to share its point value.

A ditched witness can start a race; a drawn power played straight to the pile
resolves its action. Powers swapped out of a scene are dead. The only looks you
get are the two opening looks and the Stool Pigeon and Vendetta powers — nothing
else reveals your own cards.

Knocking ends your turn and gives the other player one last turn, then both
scenes are revealed. Lowest total wins; ties go to fewest cards, then the lowest
single card. You are forced to knock if your scene is empty or if both piles run
dry.

One deliberate simplification: a knocked game gives the opponent exactly one
turn, so a second knock simply ends the hand.

## Difficulty

| | Poker | Blackjack | Stool Pigeon |
| --- | --- | --- | --- |
| Easy | Loose and passive; calls too much, rarely bluffs | Hints always on, 5–100 stakes | Slow hands, hazier memory, occasional wild slap |
| Medium | Solid ABC; respects pot odds | Hint on request, 5–250 stakes | Remembers its peeks, solid reaction time |
| Hard | Aggressive and range-aware; semi-bluffs | No hints, 25–500 stakes | Fast hands, remembers everything it has seen |

Poker difficulty changes the bot's mistake rate, aggression, bluff frequency,
calling threshold and simulation count. Blackjack rules are fixed; difficulty
changes hints and table limits. Stool Pigeon difficulty changes how much the bot
remembers, how fast it slaps, and how willing it is to knock.

## How the odds are calculated

**Poker equity** is the chance of winning against a random opponent hand, given
your cards and the board. It runs 20,000 Monte Carlo runouts, sliced into
timeouts so the table stays responsive, and updates as each street is dealt. On
the river every opponent combination is enumerated instead of sampled, which is
exact and marked as such in the panel.

**Blackjack odds** come from the exact composition of the remaining shoe. The
dealer's final-total distribution is computed by recursion with memoisation,
conditioned on the peek (a dealer natural is not a live outcome). Win, push and
lose are read off that distribution for standing; bust odds are the share of
remaining cards that would break the hand. These update after every card.

Both are estimates of the game state, not promises about the next card.

The win figure is tinted by the odds instead of sitting at one colour: green at
55% and above, red at 45% and below, gold in between. Blackjack tints the stand
win figure green when winning is likelier than losing and red when it is not,
and the bust figure turns red above 40%.

Stool Pigeon has no odds panel — the hidden information *is* the game. Instead
the rail keeps a notes list of every card you have legitimately seen: your two
starting peeks, cards you placed yourself, and anything a pigeon power revealed.

## Storage

Bankroll, the seated poker stack, lifetime hands, wins, net and biggest pot are
stored under `localStorage["games.v1"]`. Nothing leaves the browser except the
moves of an online Stool Pigeon room. Options on each page reset the bankroll or
erase everything.

An online room's seat token lives in `sessionStorage["pigeon.online"]` for the
tab, so a reload rejoins the same seat. The room document itself sits in
Upstash Redis and expires after six hours of inactivity.

## Tests

```powershell
node --test "tests/*.test.js"
```

The suites cover:

- card keys, parsing, deck construction and shuffle
- exhaustive five-card hand frequencies (2,598,960 combinations) and hand ranking
- poker blinds, action legality, all-in refunds, split pots and chip conservation
  over random self-play
- bot view isolation (no hero cards in the bot's state)
- exact river equity, Monte Carlo bounds for AA and 72o
- blackjack hand totals, dealer bust rates against the published six-deck S17
  table, dealer distribution normalisation, stand and bust odds
- blackjack payouts, doubles, splits, split aces, reshuffling, and bankroll
  conservation under 20,000 hands of basic strategy
- Stool Pigeon deck composition (54 cards, 36 witnesses 2–10, 4/4/4/4 powers),
  dealing and the choose-two opening peek, draw-swap-resolution, ditching, the
  stacking race and wrong-card penalties, the give-back rule, the rat bounce,
  every pigeon effect, scoring including the rat's draw-pile value, knock and
  tiebreaks, and termination over random self-play
- online rooms: four-digit codes, 2-4 seats with names, hidden-card isolation
  between seats, host start after opening looks, action validation, shared
  opening looks, the race deadline and expired race settlement, unanimous
  rematch, and closing a room
