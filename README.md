# COOK OFF: The Chef's Game

A browser prototype of the **COOK OFF** board game (rulebook v0.6). Run a kitchen against 1–3 AI chefs: cook multi-step dishes before they spoil, read the order rush, and plate your Signature when you're ahead.

The whole game is a single self-contained `index.html` with no network calls, served by GitHub Pages from the repo root. You can also open it straight from disk.

## How to play

**Goal:** finish with the most points.

> Points = order VP + combo VP + event VP + Signature VP + (leftover $ ÷ 3) − 1 per spoiled, scrapped, unsold or unfinished component − unpaid wages.

**Each Shift**
1. **Assign workers.** Split your staff into **Cooks** (kitchen actions) and **Marketers** (reserve orders, serve walk-ins from the shared queue). Wages at Cleanup are $1 per Cook and $2 per Marketer.
2. **Take turns.** On your turn:
   - **Components age.** Every unfinished component loses 1 freshness and spoils at 0. A 🧊 Fridge halves ageing, a ❄️ Freezer stops it (thawing costs an action), and ♨ Oven steps are ready next turn.
   - **Cook actions** (one per Cook): cook the next step of a dish, build or upgrade a station, buy a Fridge or Freezer, or hire. A station's level is how many cooks can use it per turn. Heat level gates dish tier (Tier 2 needs Heat 2, Tier 3 needs Heat 3).
   - **Starting a dish:** you may only start a dish that matches one of your reserved orders or an order in the shared queue.
   - **Marketers** reserve one order per turn into your private queue. Tier-3 orders need 3 Marketers.
   - **Serve** a plated dish to a matching order for money and VP. Combos trigger off your Served Log: Evolution, One-shot, Scaling and Tempo.
3. **The bell.** Serving a 🔔 Dinner rings the bell, and the Shift ends after that round. A Dinner that ages off the end of the queue rings it too.
4. **Cleanup.** Extra spoilage, wages, queue refresh. The first player rotates.

**Game end:** the first **Signature** plated ends the game immediately. Each one needs two high-level stations plus a Fridge or Freezer. House rule for this build: the game also ends after Shift 8 (`CFG.MAX_SHIFTS`).

The in-game **Rules** button has the same summary.

## Repository layout

```
src/
  engine.js     Rules engine + AI. Pure JS, no DOM; runs in the browser (window.CO) and in Node (require).
  ui.js         Vanilla-JS interface. Renders from engine state and calls engine functions.
  style.css     Flat kitchen theme.
scripts/
  build.js      Inlines src/* into index.html.
  sim.js        Headless AI-vs-AI simulator / smoke test.
index.html      Built output (committed, served by GitHub Pages).
.github/workflows/smoke.yml   CI: build freshness check + simulator runs.
```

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

The card data block follows directly after:

| Data | Where | Shape |
| --- | --- | --- |
| Recipes | `rc(id, name, tier, tags, chain, money, vp, combo, copies, bell)` | `chain` is a space-separated step list: `P` Prep, `H` Heat, `S` Pass, `O` Oven, `C` Cold, `+Dairy` etc. for paid extra ingredients. `combo` is built with `evo()`, `one()`, `scale()` or `tempo()`. |
| Evolved forms | `ev(id, baseId, name, tier, tags, chain, money, vp)` | Referenced by an `evo(trigger, id)` combo on the base recipe. |
| Signatures | `SIGS` array | `req` = minimum station levels. |
| Events | `EVENTS` array | Effects are keyed by `id` in `claimEvent()` / `G.fx`, so new event *types* need engine code. New data-only cards don't. |

### Swapping in the full card catalogue (CSV)

The engine only reads cards through `R`, `BASE`, `SIGS` and `EVENTS`, so a 265-card CSV can replace the data block without touching the rules. Two ways to do it:

1. **Build-time (recommended):** add `data/cards.csv` and have `scripts/build.js` (or a small `scripts/cards.js`) parse it into the same `rc()` / `ev()` / `SIGS` / `EVENTS` structures, emitted as `src/cards.js` (loaded before `engine.js`). This keeps `index.html` a single offline file and lets `sim.js` load the same data.
2. **Inline:** paste the CSV into a JS template string and parse it at load time inside the card-data block. This is simpler, but the data then lives inside the engine file.

Either way, each CSV row needs the `rc()` fields above. The combo column needs a small syntax such as `evo:DAIRY:cheesefries`, `one:GRILLED:3:0`, `scale:COLD:3:3` or `tempo:extra`. Anything the current engine doesn't model (new step codes, combo or event types) will need engine changes.
