# COOK OFF: The Chef's Game

A browser prototype of the **COOK OFF** board game (rulebook v0.6). Run a kitchen against 1–3 AI chefs: cook multi-step dishes before they spoil, read the order rush, and plate your Signature when you're ahead.

The whole game is a single self-contained `index.html` with no network calls, served by GitHub Pages from the repo root. You can also open it straight from disk.

## How to play

**Goal:** finish with the most points.

> Points = order VP + combo VP + event VP + Signature VP + (leftover $ ÷ 3) − 1 per spoiled, scrapped, unsold or unfinished component − unpaid wages.

**Each Shift**
1. **Staff.** You start with 3 **Cooks** (kitchen actions) and 1 **Marketer** (reserves orders, serves walk-ins from the shared queue). Hiring adds a Cook or a Marketer, who joins next Shift; Marketers are permanent. Wages at Cleanup are $1 per Cook and $2 per Marketer.
2. **Take turns.** On your turn:
   - **Components age.** Every unfinished component loses 1 freshness and spoils at 0. A 🧊 Fridge halves ageing, a ❄️ Freezer stops it (thawing is free, but needed before the dish's last step), and ♨ Oven steps are ready next turn.
   - **One cook per dish per turn:** each dish can take at most one step per turn, and you can have one dish in progress per Cook (3 at the start).
   - **Cook actions** (one per Cook): cook the next step of a dish, build or upgrade a station, buy a Fridge or Freezer, or hire. A station's level is how many cooks can use it per turn. Each card prints its **station gate**: "start" means any built station, "Heat L3" needs Heat level 3.
   - **Starting a dish:** you may only start a dish that matches one of your reserved orders or an order in the shared queue.
   - **Marketers** reserve one order per turn into your private queue. Tier-3 orders need 3 Marketers.
   - **Serve** a plated dish to a matching order for money and VP. Combos trigger off your Served Log: Evolution, One-shot, Scaling and Tempo.
3. **The bell.** It can't ring in the game's first round, so every player gets a first turn. Serving a 🔔 Dinner rings the bell, and the Shift ends after that round. A Dinner that ages off the end of the queue rings it too.
4. **Cleanup.** Extra spoilage, then **income**: +$1 per Shift for every dish you have served so far (a permanent track). Then wages and a queue refresh; new hires join and the first player rotates.

**Game end:** the first **Signature** plated ends the game immediately. Each one needs two high-level stations plus a Fridge or Freezer. House rule for this build: the game also ends after Shift 8 (`CFG.MAX_SHIFTS`).

The in-game **Rules** button has the same summary.

## Repository layout

```
data/
  cards.csv     Recipe card catalogue (source of truth).
  art/          One illustration per recipe card (<card-id>.webp), embedded into index.html by the build.
src/
  cards.js      GENERATED from data/cards.csv by scripts/cards.js (do not edit).
  engine.js     Rules engine + AI. Pure JS, no DOM; runs in the browser (window.CO) and in Node (require).
  actions.js    Every player move as a plain, serialisable action (applyAction) + a state checksum. DOM-free.
  net.js        Online PvP transport over PeerJS (browser only).
  ui.js         Vanilla-JS interface. Renders from engine state; every move goes through actions.js.
  style.css     Flat kitchen theme.
scripts/
  cards.js      CSV → src/cards.js converter (parses combo text). `--report` lists unsupported combos.
  cards-from-pdf.py   Rebuilds data/cards.csv from the print-and-play card PDF (plain or illustrated).
  art-from-pdf.py     Extracts the card illustrations from the illustrated PDF into data/art/.
  build.js      Runs the card converter, then inlines src/* and data/art/* into index.html.
  sim.js        Headless AI-vs-AI simulator / smoke test.
  pvp-test.js   PvP lockstep test: random moves applied to two games must keep them identical.
vendor/
  peerjs.min.js PeerJS 1.5.4 (MIT, see PEERJS-LICENSE), inlined into index.html for online play.
index.html      Built output (committed, served by GitHub Pages).
.github/workflows/smoke.yml   CI: build freshness check + simulator runs.
```

## Online PvP

Choose **Online PvP** on the start screen to play a friend on another device.

- **Host** gets a random 4-digit code to share. **Join** with that code. The host is player 1, the guest player 2, and the first player is random.
- Both browsers run the same rules engine from the same random seed and exchange only moves. The host sequences them: it applies its own moves at once, applies the guest's in arrival order, and broadcasts each one with a state checksum. A banner warns if the two games ever differ.
- If the guest's connection drops, they rejoin with the same code; the host sends the move log and the guest replays it. The game lives in the host's browser, so if the host closes or reloads the page, the game is lost.
- After the game the host can start a **Rematch**.

Players are paired through PeerJS's free public server (`0.peerjs.com`), and the game data then flows directly between the two browsers (WebRTC). Very strict networks (some offices or schools) can block WebRTC. Single-player mode makes no network connections at all.

To use your own pairing server (for example the [`peer`](https://www.npmjs.com/package/peer) package), add `?peerhost=HOST&peerport=PORT&peerpath=/PATH` to the page URL, plus `&peersecure=0` for plain http.

`node scripts/pvp-test.js [games]` checks the lockstep without a network: two copies of a game take thousands of random legal moves of every kind, and their checksums must match after every move and after a full replay. It runs in `npm run smoke` and CI.

## Building

Requires Node 18+. There are no dependencies to install.

```bash
npm run build      # or: node scripts/build.js
```

This writes `index.html` at the repo root, with `style.css`, `engine.js` and `ui.js` inlined. **Commit `index.html` after changing anything in `src/`.** CI fails if the committed file is stale.

## Simulator

```bash
node scripts/sim.js [games=40] [numAIs=2] [logSeed]
```

- Plays `games` seeded AI-only games (seeds 1..N) with `numAIs` chefs. It prints one JSON line: how each game ended, average shifts, scores, deliveries, money, unpaid wages, spoilage and wins per seat.
- With a third argument, it replays that seed and prints the last 60 log lines plus the final score breakdown.
- It exits with code **1** if any game throws or doesn't finish.

`npm run smoke` runs 100 games each for 2, 3 and 4 AIs, matching CI.

## Tuning and card data

All tuning knobs are in `CFG` at the top of `src/engine.js`: queue size and tier mix, starting money, costs, wages, shelf life, shift limit and so on.

### Recipe cards: `data/cards.csv`

The recipe catalogue lives in **`data/cards.csv`**, one row per unique card. It's the source of truth. `npm run build` converts it into `src/cards.js` (generated; don't edit it) and inlines that into `index.html`. The simulator loads the same file, so the CSV drives both.

| Column | Example | Notes |
| --- | --- | --- |
| `name` | `Beef Wellington` | Unique. The card id is the name lower-cased without punctuation (`beefwellington`). |
| `tier` | `3` | 1, 2 or 3. |
| `tags` | `BAKED\|MEAT` | `\|`-separated. Current tags: VEG GRAIN DAIRY MEAT SEAFOOD SPICED SOUP SWEET BREAKFAST, plus methods COLD GRILLED FRIED BAKED. |
| `chain` | `Heat\|Prep\|Oven` | Steps in order: Prep, Heat, Pass, Oven, Cold. |
| `money`, `vp` | `5`, `9` | |
| `gate` | `start` or `Heat L3` | `start` = any built station. `Heat L3` = Heat level 3. Several gates can be separated with `;`. |
| `bell` | `1` | 1 = Dinner 🔔 card. |
| `combo_type` | `TEMPO` | EVOLUTION, ONE-SHOT, SCALING or TEMPO. |
| `combo_text` | `When served, take an extra Cook action this turn.` | The printed text. `scripts/cards.js` parses it into an effect. |
| `copies` | `2` | Copies in the deck. |

**Combo text the converter understands.** Anything else is kept and shown in-game as ⚠ *Not in this build yet*.

- **Evolution:** `Once you've served a <Tag> dish, evolve to <Name> ($M/V)` with optional `; +1 <Ingredient>`. The evolved form keeps the chain, adds a `+Ingredient` step and adds the matching tag.
- **One-shot (once per game):**
  - `gain $N if you've served a <Tag> dish`
  - `gain $N if you've served 3+ <Tag> dishes`
  - `if you've served a <Tag> dish, gain $N`
  - `gain N free <Ingredient> next Dinner` (optionally with `$N`): grants 🎟️ free-step tokens. A token does the next step of any dish the player chooses instead of a Cook action: no Cook, no station slot, no ingredient cost. The station must still meet the card's gate, and it counts as that dish's one cook this turn. (The ingredient named on the card is flavour.)
  - `gain $N and refresh one public Order`: after serving, the player picks a public order to replace with a new one of the same tier (lost if not used that turn).
  - `draw (the) top (Recipe) card; may swap it into / add it to the public board`: pick a tier pile, draw its top card, then swap it onto the board (the replaced order is discarded) or discard it.
  - `gain $N and …`: the money part runs; the rest is flagged.
- **Scaling:** `+1 VP per N <Tag> dishes served (max +M)` or `+$1 per <Tag> dish served (max +$M)`. The dish being served counts.
- **Tempo:**
  - `take an extra Cook action this turn`
  - `gain a temporary 4th queue slot next Shift`
  - `claim 2 Orders this turn` (a second reservation this turn)
  - `refresh the entire public board`: every public order is replaced at once
  - `peek (the) top N deck cards and reorder`: pick a tier pile and reorder its top N cards (top = drawn next)
  - `take any Recipe from the discard (pile) into your (personal) queue`: pick any discarded order into your reserved orders. The card names no limit, so this may exceed your reserve slots.

**Deck and discard.** The order deck is three piles, one per tier; a pile that runs low is topped up from below with a fresh shuffle, so the top cards stay put. Orders that leave the board unserved (aged off, refreshed away, swapped out, or a drawn card you decline) go to the **discard pile**. The queue panel shows each pile's size and opens the discard pile. Deck effects are resolved right after the serve, and any not used by the end of the turn are lost.

Run `node scripts/cards.js --report` to see which cards are partial or not yet supported. All 100 combos currently run fully.

**Importing from the print-and-play PDF.** `scripts/cards-from-pdf.py` rebuilds the CSV from the card PDF, plain or illustrated. It needs `pdftotext` from poppler-utils.

```bash
pdftotext -raw COOK_OFF_Recipe_Cards_PnP.pdf cards.txt
```

```bash
python3 scripts/cards-from-pdf.py cards.txt data/cards.csv
```

**Card illustrations.** `scripts/art-from-pdf.py` cuts each card's round food illustration out of the illustrated PDF into `data/art/<card-id>.webp`: 160 px, transparent corners, about 3 KB each. It finds the circles by their beige ring and matches the Nth circle to the Nth row of `data/cards.csv`, refusing to write anything if the counts differ. It needs `pdftoppm` (poppler-utils), Pillow with WebP, and numpy.

```bash
pdftoppm -r 300 -png COOK_OFF_Recipe_Cards_Illustrated.pdf pages/pg
```

```bash
python3 scripts/art-from-pdf.py pages data/cards.csv data/art
```

`npm run build` embeds every file in `data/art/` as a data URI, so `index.html` stays a single offline file (about 0.5 MB with all 100 pictures). A card with no picture simply shows none; upgraded dishes use their base card's picture.

### Signatures and events

These are still defined in `src/engine.js` (`SIGS`, `EVENTS`). Event effects are keyed by `id` in `claimEvent()` / `G.fx`, so a new event *type* needs engine code.
