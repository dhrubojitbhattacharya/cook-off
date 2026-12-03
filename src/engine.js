/* COOK OFF — rules engine + AI. Pure JS, no DOM. Works in browser (window.CO) and Node. */
(function (root) {
'use strict';

// ───────────────────────── constants (all "tuning" knobs live here)
const CFG = {
  MAX_SHIFTS: 8,          // safety backstop (house rule): game ends after this many Shifts
  QSIZE: 10,              // shared order queue size
  TARGET: {1: 5, 2: 4, 3: 1}, // 8:6:1 scaled to 10 slots
  DISHES_PER_COOK: 1,     // dishes in progress at once = Cooks × this (one cook per dish per turn)
  START_MONEY: 10,
  START_COOKS: 3, START_MARKETERS: 1, // staff is permanent; Hire adds a Cook or a Marketer
  FRIDGE_SLOTS: 3, FREEZER_SLOTS: 3,
  FRIDGE_COST: 3, FREEZER_COST: 4, HIRE_COST: 4, MAX_WORKERS: 6,
  INCOME_PER_SERVE: 1,    // permanent income: +$1 per Shift for every dish you have served
  WAGE_COOK: 1, WAGE_MKT: 2,
  COSTS: { prep: [0, 0, 5, 8], heat: [0, 0, 6, 9], pass: [0, 0, 5, 8], oven: [0, 5, 6, 8], cold: [0, 4, 5, 7] },
  SHELF: { P: 4, H: 4, S: 4, O: 5, C: 5, X: 5, FISH_P: 3 }, // turns a fresh component lasts
};
const CODE = { P: 'prep', H: 'heat', S: 'pass', O: 'oven', C: 'cold' };
const SNAME = { prep: 'Prep', heat: 'Heat', pass: 'Pass', oven: 'Oven', cold: 'Cold' };
const SICON = { prep: '🔪', heat: '🔥', pass: '🍽️', oven: '🥖', cold: '🥶' };
const ING = { Veg: 'VEG', Grain: 'GRAIN', Dairy: 'DAIRY', Meat: 'MEAT', Fish: 'SEAFOOD', Spice: 'SPICED' }; // extra-ingredient steps → tag
const cap = s => s.charAt(0) + s.slice(1).toLowerCase();

// ───────────────────────── card data
// Recipes come from the card catalogue: data/cards.csv -> scripts/cards.js -> src/cards.js (CO_CARDS).
// Each recipe: { id, name, tier, tags, chain: ['P','H','+Dairy'…], money, vp, gate: {heat:3}, bell, copies,
//   combo, comboText, evolvesTo? }. combo.missing marks printed effects this build doesn't run yet.
const CARDS = root.CO_CARDS || (typeof require === 'function' ? require('./cards.js') : null);
if (!CARDS) throw new Error('COOK OFF: card data (cards.js) must load before engine.js');
const R = {};      // all recipes incl. evolved forms
const BASE = [];   // base recipe ids
for (const c of CARDS.recipes) {
  R[c.id] = Object.assign({}, c, { base: c.id, combo: c.combo || null, copies: c.copies || 1, bell: !!c.bell, gate: c.gate || {} });
  BASE.push(c.id);
  if (c.evolvesTo) { const e = c.evolvesTo; R[e.id] = Object.assign({}, e, { base: c.id, combo: null, copies: 0, bell: false, evolved: true, gate: e.gate || {} }); }
}

// Signatures — prestige dishes (reqs = minimum station levels; also need Fridge or Freezer)
const SIGS = [
  { id: 'tomahawk', name: 'Tomahawk Feast', arch: 'Grill Master', tags: ['GRILLED', 'MEAT'], chain: 'P H H +Spice S'.split(' '), money: 8, vp: 15, req: { heat: 3, pass: 2 } },
  { id: 'patisserie', name: "Pâtissier's Masterpiece", arch: 'Baker', tags: ['BAKED', 'DAIRY'], chain: 'P H O +Dairy S'.split(' '), money: 8, vp: 15, req: { oven: 3, heat: 2 } },
  { id: 'imperial', name: 'Imperial Omakase', arch: 'Fish Master', tags: ['COLD', 'SEAFOOD'], chain: 'P C P C S'.split(' '), money: 8, vp: 15, req: { cold: 3, prep: 2 } },
  { id: 'harvest', name: 'Harvest Banquet', arch: 'Throughput', tags: ['COLD', 'VEG'], chain: 'P P P C S'.split(' '), money: 8, vp: 16, req: { prep: 3, pass: 3, cold: 1 } },
  { id: 'goldentower', name: 'Golden Fry Tower', arch: 'Fry Cook', tags: ['FRIED', 'VEG', 'DAIRY'], chain: 'P H H +Dairy S'.split(' '), money: 8, vp: 15, req: { heat: 3, prep: 2 } },
];

const EVENTS = [
  { id: 'critic', kind: 'claim', name: 'Food Critic Visit', text: 'First to serve a Tier-3 dish this Shift claims this card: +7 VP.' },
  { id: 'blogger', kind: 'claim', name: 'Food Blogger', text: 'First to serve a Cold dish this Shift: +3 VP and $2.' },
  { id: 'caterer', kind: 'claim', name: 'Catering Gig', text: 'First to serve 3 dishes this Shift: +4 VP.' },
  { id: 'scout', kind: 'claim', name: 'Guide Scout', text: 'First to build a station to level 3 this Shift: +$6 and 1 VP.' },
  { id: 'rush', kind: 'board', name: 'Dinner Rush', text: 'This Shift all Tier-3 orders pay +2 VP.' },
  { id: 'heatwave', kind: 'board', name: 'Heat Wave', text: 'Food spoils faster: unrefrigerated components lose 2 freshness per turn.' },
  { id: 'slow', kind: 'board', name: 'Slow Night', text: "The Dinner bell can't close the Shift before Round 4." },
  { id: 'happy', kind: 'board', name: 'Happy Hour', text: 'Tier-1 orders pay +$1 this Shift.' },
];

// Printed card text when we have it; otherwise a generated description.
function comboText(c, rec) {
  if (!c) return '';
  if (rec && rec.comboText) return rec.comboText;
  if (c.t === 'evo') { const e = R[c.to]; return `Serve after any ${cap(c.trig)} dish → permanently upgrade to ${e.name} ($${e.money}/${e.vp}).`; }
  if (c.t === 'one') return `${c.cond ? `If you've served ${c.min > 1 ? c.min + '+' : 'a'} ${cap(c.cond)} dish${c.min > 1 ? 'es' : ''}: gain` : 'Gain'} ${c.money ? '$' + c.money : ''}${c.vp ? c.vp + ' VP' : ''} (once).`;
  if (c.t === 'scale') return c.unit === 'money' ? `+$1 per ${cap(c.tag)} dish served, max +$${c.max}.` : `+1 VP per ${c.per} ${cap(c.tag)} dishes served, max +${c.max}.`;
  if (c.t === 'tempo') return TEMPO_TEXT[c.fx] || '';
  return '';
}
const TEMPO_TEXT = { extra: 'Tempo: +1 Cook action next turn.', action: 'Tempo: +1 Cook action this turn.', slot: 'Tempo: +1 personal-queue slot next Shift.', claim2: 'Tempo: reserve a second order this turn.', board: 'Tempo: refresh the whole order board.', peek: 'Tempo: peek at the top order cards and reorder them.', discard: 'Tempo: take a recipe from the discard.' };
// Where a player stands on a recipe's combo, mirroring serve(). Pure; for display.
// state: 'done' (claimed / upgraded / maxed), 'active' (pays on the next serve), 'ready' (condition met,
// fires on the next serve), 'pending' (condition not met yet), 'always' (Tempo), 'off' (no combo applies).
// `missing` (if set) names the printed part this build doesn't run yet.
function comboStatus(G, p, baseId) {
  const rec = R[baseId], c = rec && rec.combo;
  if (!c) return { state: 'off', text: '' };
  const miss = c.missing ? { missing: c.missing } : {};
  if (c.t === 'text') return { state: 'off', text: 'Not in this build yet', missing: c.missing };
  const n = t => p.served[t] || 0;
  if (c.t === 'evo') {
    if (p.evolved[baseId]) return { state: 'done', text: `Upgraded to ${R[c.to].name}` };
    return n(c.trig) > 0 ? { state: 'ready', text: `${cap(c.trig)} served: your next serve upgrades it` }
      : { state: 'pending', text: `Serve a ${cap(c.trig)} dish first` };
  }
  if (p.evolved[baseId]) return { state: 'off', text: 'No combo on your upgraded version' };
  if (c.t === 'one') {
    const gain = [c.money ? '$' + c.money : '', c.vp ? '+' + c.vp + ' VP' : '', c.free ? `${c.free.n} free ${c.free.ing}` : '', c.refresh ? 'an order refresh' : '', c.draw ? 'a card draw' : ''].filter(Boolean).join(' + ') || 'its effect';
    if (p.once[baseId]) return Object.assign({ state: 'done', text: `Claimed (${gain})` }, miss);
    if (!c.cond) return Object.assign({ state: 'ready', text: `${gain} on your next serve` }, miss);
    const min = c.min || 1;
    return n(c.cond) >= min ? Object.assign({ state: 'ready', text: `${cap(c.cond)} served: ${gain} on your next serve` }, miss)
      : Object.assign({ state: 'pending', text: min > 1 ? `${n(c.cond)}/${min} ${cap(c.cond)} served` : `Serve a ${cap(c.cond)} dish first` }, miss);
  }
  if (c.t === 'scale') {
    const after = n(c.tag) + (formOf(p, baseId).tags.includes(c.tag) ? 1 : 0); // serve() counts this dish too
    const b = Math.min(c.max, Math.floor(after / c.per)), unit = v => c.unit === 'money' ? '+$' + v : '+' + v + ' VP';
    if (b >= c.max) return { state: 'done', text: `Maxed: ${unit(b)} per serve (${n(c.tag)} ${cap(c.tag)} served)` };
    if (b > 0) return { state: 'active', text: `${unit(b)} on your next serve (${n(c.tag)} ${cap(c.tag)} served)` };
    const need = c.per - after;
    return { state: 'pending', text: `${n(c.tag)} ${cap(c.tag)} served: serve ${need} more ${cap(c.tag)} dish${need > 1 ? 'es' : ''} before this pays ${unit(1)}` };
  }
  if (c.t === 'tempo') return Object.assign({ state: 'always', text: 'Triggers every time you serve it' }, miss);
  return { state: 'off', text: '' };
}
function stepLabel(code) { return code[0] === '+' ? code : SNAME[CODE[code]]; }

// ───────────────────────── helpers
function mulberry(a) { return function () { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }
function shuffle(G, a) { for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(G.rng() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; }
function log(G, msg, cls, pid) { G.log.push({ msg, cls: cls || '', pid: pid == null ? -1 : pid, shift: G.shift }); if (G.log.length > 400) G.log.shift(); }
// Station level a recipe needs: whatever its card prints ("Heat L3"), otherwise just a built station.
function needLevel(rec, st) { return (rec && rec.gate && rec.gate[st]) || 1; }
function canCookChain(p, rec) { return rec.chain.every(code => code[0] === '+' || p.st[CODE[code]] >= needLevel(rec, CODE[code])); }
function maxDishes(p) { return p.workers.cooks * CFG.DISHES_PER_COOK; }
function depth(p) { const m = p.workers.markets; return (m >= 3 ? 3 : m >= 2 ? 2 : 1) + p.slotBonus; }
function wip(p) { return p.dishes.reduce((a, d) => a + d.steps.filter(s => s.comp).length, 0); }
function stored(p, where) { let n = 0; for (const d of p.dishes) for (const s of d.steps) if (s.comp && s.comp.store === where) n++; return n; }
function formOf(p, baseId) { return R[p.evolved[baseId] || baseId]; }
function shelfFor(dish, code) {
  if (code[0] === '+') return CFG.SHELF.X;
  if (code === 'P' && dish.tags.includes('SEAFOOD')) return CFG.SHELF.FISH_P;
  return CFG.SHELF[code];
}

// ───────────────────────── setup
function newGame(opts) {
  const G = { rng: opts.seed != null ? mulberry(opts.seed) : Math.random, players: [], shift: 0, round: 1, turnPos: 0, order: [], first: 0,
    queue: [], piles: { 1: [], 2: [], 3: [] }, discard: [], events: [], evPile: [], fx: {}, sigs: [], bellRung: false, over: false, phase: 'turn', turnNo: 0, log: [], uid: 1, result: null, minRounds: 1 };
  opts.players.forEach((pl, i) => G.players.push({
    id: i, name: pl.name, ai: !!pl.ai, money: CFG.START_MONEY, orderVP: 0, comboVP: 0, eventVP: 0, sigVP: 0,
    total: 4, pendingHire: 0, pendingCooks: 0, pendingMarkets: 0, workers: { cooks: CFG.START_COOKS, markets: CFG.START_MARKETERS },
    st: { prep: 1, heat: 1, pass: 1, oven: 0, cold: 0 }, fridge: false, freezer: false,
    dishes: [], ready: [], pq: [], served: {}, servedList: [], once: {}, evolved: {}, spoiled: 0, delivered: 0, unpaid: 0, income: 0,
    actionsLeft: 0, used: {}, claimed: false, extraClaims: 0, tokens: [], refreshes: 0, pending: [], drawn: null, extraNext: 0, slotNext: 0, slotBonus: 0, shiftDeliveries: 0, claims: [], sigDone: null,
  }));
  G.first = opts.first || 0;
  G.sigs = shuffle(G, SIGS.slice()).slice(0, G.players.length + 1).map(s => Object.assign({}, s, { claimedBy: null }));
  G.evPile = [];
  fillQueue(G);
  for (const t of [1, 2, 3]) ensurePile(G, t, DECK_MIN);
  startShift(G);
  return G;
}

function drawCard(G, tier, wantBell) {
  const pile = G.piles[tier];
  const refill = () => { const a = []; for (const id of BASE) if (R[id].tier === tier) for (let i = 0; i < R[id].copies; i++) a.push(id); shuffle(G, a); G.piles[tier] = a; return a; };
  let p = pile.length ? pile : refill();
  if (wantBell) {
    let i = p.findIndex(id => R[id].bell);
    if (i < 0) { p = refill(); i = p.findIndex(id => R[id].bell); }
    const card = { uid: G.uid++, id: p.splice(i, 1)[0] }; ensurePile(G, tier, DECK_MIN); return card;
  }
  const card = { uid: G.uid++, id: p.pop() }; ensurePile(G, tier, DECK_MIN); return card;
}
function neededTier(G) {
  const c = { 1: 0, 2: 0, 3: 0 };
  G.queue.forEach(q => c[R[q.id].tier]++);
  let best = 1, bd = -99;
  for (const t of [3, 2, 1]) { const d = CFG.TARGET[t] - c[t]; if (d > bd) { bd = d; best = t; } }
  return best;
}
function fillQueue(G) {
  while (G.queue.length < CFG.QSIZE) G.queue.unshift(drawCard(G, neededTier(G)));
  // The bell must never stall: guarantee at least one Dinner is somewhere in the queue.
  if (!G.queue.some(q => R[q.id].bell)) {
    const i = G.queue.findIndex(q => R[q.id].tier >= 2);
    if (i >= 0) G.queue[i] = drawCard(G, R[G.queue[i].id].tier, true);
  }
}
function queueRemove(G, idx) { G.queue.splice(idx, 1); fillQueue(G); }
// Refresh: replace one public order in place with a new card of the same tier (a removed Dinner doesn't ring the bell)
function refreshOrder(G, p, qi) {
  if (G.phase !== 'turn' || cur(G) !== p) return 'Not your turn';
  if (!(p.refreshes > 0)) return 'No order refresh available';
  const old = G.queue[qi]; if (!old) return 'No such order';
  G.discard.push(old); G.queue[qi] = drawCard(G, R[old.id].tier); p.refreshes--;
  fillQueue(G); // keeps the "at least one Dinner" guarantee
  log(G, `♻️ ${p.name} refreshes ${R[old.id].name} → ${R[G.queue[qi].id].name}.`, 'order', p.id);
  return null;
}
function skipRefresh(G, p) { p.refreshes = 0; }
// Refresh the whole board: every public order is replaced
function refreshBoard(G, p) {
  G.discard.push(...G.queue); G.queue = []; fillQueue(G);
  log(G, `♻️ ${p.name} refreshes the whole order board.`, 'order', p.id);
}
// ───────── deck & discard effects
// The order deck is three piles (one per tier); the top of a pile is its last element.
function ensurePile(G, tier, n) { // top up from below so the top cards stay put
  while (G.piles[tier].length < n) { const a = []; for (const id of BASE) if (R[id].tier === tier) for (let i = 0; i < R[id].copies; i++) a.push(id); shuffle(G, a); G.piles[tier].unshift(...a); }
}
const DECK_MIN = 5; // every pile keeps at least this many cards (the biggest peek), topped up during real draws
function deckTop(G, tier, n) { return G.piles[tier].slice(-n).reverse(); } // top first; pure, safe to call while rendering
function pendingNow(p) { return p.pending[0] || null; }
function popPending(p, kind) { const e = p.pending[0]; if (e && e.kind === kind) p.pending.shift(); }
function myTurnCheck(G, p) { return G.phase !== 'turn' || cur(G) !== p ? 'Not your turn' : null; }
// Peek: reorder the top n of one tier pile. order = recipe ids, top first (a permutation of deckTop).
function resolvePeek(G, p, tier, order) {
  const e = pendingNow(p); if (myTurnCheck(G, p)) return 'Not your turn'; if (!e || e.kind !== 'peek') return 'Nothing to peek';
  const top = deckTop(G, tier, e.n);
  if (!order) order = top;
  if (order.length !== top.length || order.slice().sort().join() !== top.slice().sort().join()) return 'Reorder exactly the cards you peeked';
  G.piles[tier].splice(-e.n, e.n, ...order.slice().reverse());
  popPending(p, 'peek');
  log(G, `🔍 ${p.name} peeks at the top ${e.n} Tier-${tier} orders and reorders them.`, 'order', p.id);
  return null;
}
// Draw: take the top card of a tier pile; then place it on the board (swap) or discard it.
function drawForPlace(G, p, tier) {
  const e = pendingNow(p); if (myTurnCheck(G, p)) return 'Not your turn'; if (!e || e.kind !== 'draw' || p.drawn) return 'Nothing to draw';
  ensurePile(G, tier, 1); p.drawn = { uid: G.uid++, id: G.piles[tier].pop() };
  log(G, `🃏 ${p.name} draws ${R[p.drawn.id].name} from the Tier-${tier} deck.`, 'order', p.id);
  return null;
}
function placeDrawn(G, p, qi) { // qi = board slot to swap into, or null to discard the drawn card
  if (myTurnCheck(G, p)) return 'Not your turn'; if (!p.drawn) return 'No drawn card';
  if (qi == null) { G.discard.push(p.drawn); log(G, `${p.name} discards ${R[p.drawn.id].name}.`, 'order', p.id); }
  else { const old = G.queue[qi]; if (!old) return 'No such order'; G.discard.push(old); G.queue[qi] = p.drawn; fillQueue(G);
    log(G, `🃏 ${p.name} swaps ${R[p.drawn.id].name} onto the board for ${R[old.id].name}.`, 'order', p.id); }
  p.drawn = null; popPending(p, 'draw');
  return null;
}
// Discard pick: take any card from the discard pile into your reserved orders (even if they are full).
function takeFromDiscard(G, p, uid) {
  const e = pendingNow(p); if (myTurnCheck(G, p)) return 'Not your turn'; if (!e || e.kind !== 'discard') return 'Nothing to take';
  const i = G.discard.findIndex(c => c.uid === uid); if (i < 0) return 'Not in the discard pile';
  // the card names no limit, so this reservation may exceed your reserve slots
  const card = G.discard.splice(i, 1)[0]; p.pq.push(card); popPending(p, 'discard');
  log(G, `♻️ ${p.name} takes ${R[card.id].name} from the discard into their reserved orders.`, 'order', p.id);
  return null;
}
function skipPending(G, p) { const e = p.pending.shift(); if (e && e.kind === 'draw' && p.drawn) { G.discard.push(p.drawn); p.drawn = null; } }
function bellLocked(G) { return G.shift === 1 && G.round === 1; } // nobody rings the bell on their very first turn
function queueAdvance(G, times) { // conveyor: oldest card leaves the back; if it's a Dinner the rush passes and the bell rings
  for (let i = 0; i < times; i++) {
    const gone = G.queue.pop();
    if (gone) G.discard.push(gone);
    if (gone && R[gone.id].bell && !G.bellRung && bellLocked(G)) log(G, `${R[gone.id].name} aged off the queue (the bell can't ring in the first round).`, 'bell');
    else if (gone && R[gone.id].bell && !G.bellRung) { G.bellRung = true; G.bellBy = G.lastBell = { aged: true, dish: R[gone.id].name, round: G.round, shift: G.shift }; log(G, `🔔 The rush passed: ${R[gone.id].name} aged off the queue. The bell rings!`, 'bell'); }
    fillQueue(G);
  }
}

// ───────────────────────── shifts & turns
function startShift(G) {
  G.shift++; G.round = 1; G.bellRung = false; G.bellBy = null;
  G.events = [];
  const n = G.shift >= 2 && G.rng() < 0.5 ? 2 : 1;
  for (let i = 0; i < n; i++) {
    if (!G.evPile.length) G.evPile = shuffle(G, EVENTS.slice());
    const e = G.evPile.pop();
    if (!G.events.some(x => x.id === e.id)) G.events.push(Object.assign({}, e, { claimedBy: null }));
  }
  G.fx = { rush: false, heatwave: false, slow: false, happy: false };
  G.events.forEach(e => { if (e.kind === 'board') G.fx[e.id] = true; });
  G.minRounds = G.fx.slow ? 4 : 1;
  G.order = G.players.map((_, i) => (G.first + i) % G.players.length);
  G.turnPos = 0;
  log(G, `━━ Shift ${G.shift} ━━`, 'shift');
  G.events.forEach(e => log(G, `${e.kind === 'claim' ? '🎯' : '🌦️'} ${e.name}: ${e.text}`, 'event'));
  G.players.forEach(p => { p.slotBonus = p.slotNext; p.slotNext = 0; p.shiftDeliveries = 0; p.total = p.workers.cooks + p.workers.markets; });
  G.phase = 'turn'; G.turnPos = 0;
  beginTurn(G);
}
function cur(G) { return G.players[G.order[G.turnPos]]; }

function beginTurn(G) {
  const p = cur(G);
  G.turnNo++;
  // (an unused order refresh is lost at the end of the turn)
  if (p.drawn) { G.discard.push(p.drawn); p.drawn = null; }
  p.used = {}; p.claimed = false; p.extraClaims = 0; p.refreshes = 0; p.pending = []; p.actionsLeft = p.workers.cooks + p.extraNext; p.extraNext = 0;
  // 01 Age your prep
  const amt = G.fx.heatwave ? 2 : 1;
  for (const d of p.dishes) for (const s of d.steps) {
    const c = s.comp; if (!c) continue;
    if (c.bake) { c.bake = false; continue; }
    if (c.store === 'freezer') continue;
    if (c.store === 'fridge') { c.tick = (c.tick + 1) % 2; if (c.tick !== 0) continue; c.fresh -= 1; }
    else c.fresh -= amt;
    if (c.fresh <= 0) { s.comp = null; p.spoiled++; log(G, `🤢 ${p.name}'s ${stepLabel(s.code)} component for ${d.name} spoiled!`, 'bad', p.id); }
  }
  for (const d of p.dishes.slice()) {
    if (d.steps.every(s => s.comp)) completeDish(G, p, d);
    else if (!d.steps.some(s => s.comp)) p.dishes.splice(p.dishes.indexOf(d), 1);
  }
  if (G.over) return;
  log(G, `${p.name}'s turn — ${p.actionsLeft} action${p.actionsLeft === 1 ? '' : 's'}.`, 'turn', p.id);
}

function endTurn(G) {
  if (G.over) return;
  G.turnPos++;
  if (G.turnPos >= G.players.length) { // round complete
    queueAdvance(G, 1);
    if (G.bellRung && G.round >= G.minRounds) { cleanup(G); return; }
    G.round++; G.turnPos = 0;
  }
  beginTurn(G);
}

function cleanup(G) {
  log(G, '🧽 Cleanup: spoilage, wages, new orders.', 'shift');
  for (const p of G.players) {
    for (const d of p.dishes) for (const s of d.steps) { const c = s.comp; if (!c || c.bake || c.store) continue; c.fresh -= 1; if (c.fresh <= 0) { s.comp = null; p.spoiled++; log(G, `🤢 ${p.name}'s ${stepLabel(s.code)} component for ${d.name} spoiled in cleanup.`, 'bad', p.id); } }
    p.dishes = p.dishes.filter(d => d.steps.some(s => s.comp));
    if (p.income) { p.money += p.income; log(G, `${p.name} collects $${p.income} income.`, 'good', p.id); }
    const wage = p.workers.cooks * CFG.WAGE_COOK + p.workers.markets * CFG.WAGE_MKT;
    if (p.money >= wage) { p.money -= wage; log(G, `${p.name} pays $${wage} in wages.`, '', p.id); }
    else { const short = wage - p.money; p.money = 0; p.unpaid += short; log(G, `${p.name} can't cover wages: $${short} short (−${short} VP).`, 'bad', p.id); }
    p.workers.cooks += p.pendingCooks; p.workers.markets += p.pendingMarkets;
    p.total = p.workers.cooks + p.workers.markets; p.pendingCooks = p.pendingMarkets = p.pendingHire = 0;
  }
  queueAdvance(G, 2);
  if (G.shift >= CFG.MAX_SHIFTS) { endGame(G, 'shifts'); return; }
  G.first = (G.first + 1) % G.players.length;
  startShift(G);
}

// ───────────────────────── cooking
// A dish not yet started has uid null; cook() gives it one. Building previews must not change game state (PvP lockstep).
function newDish(G, p, base) {
  const f = formOf(p, base);
  return { uid: null, rid: f.id, base: f.base, name: f.name, tier: f.tier, tags: f.tags, sig: false, steps: f.chain.map(code => ({ code, comp: null })) };
}
// A free-ingredient token pays for a matching '+Ingredient' step; 'next Dinner' tokens only on a Dinner 🔔 dish.
// A 🎟️ token completes one step of any dish instead of a Cook action: no action, no station slot, no ingredient $.
// It still needs the station built to the card's gate and still counts as that dish's one cook this turn.
function checkCook(G, p, dish, isNew, useToken) {
  const no = reason => ({ ok: false, reason });
  if (G.phase !== 'turn' || cur(G) !== p) return no('Not your turn');
  const idx = dish.steps.findIndex(s => !s.comp);
  if (idx < 0) return no('Dish is complete');
  if (useToken ? !p.tokens.length : p.actionsLeft <= 0) return no(useToken ? 'No free-step tokens' : 'No Cook actions left');
  if (!isNew && dish.workedTurn === G.turnNo) return no('Already worked on this turn (one cook per dish per turn)');
  if (isNew && p.dishes.length >= maxDishes(p)) return no(`Max ${maxDishes(p)} dishes in progress (one per Cook)`);
  // Rule: a new dish must match one of your reserved orders or an order in the shared queue (display).
  if (isNew && !dish.sig && !p.pq.some(c => c.id === dish.base) && !G.queue.some(c => c.id === dish.base)) return no('No reserved or open order for this dish');
  const code = dish.steps[idx].code;
  if (idx > 0 && dish.steps[idx - 1].comp.bake) return no('Still baking — ready next turn');
  if (idx === dish.steps.length - 1 && dish.steps.some(s => s.comp && s.comp.store === 'freezer')) return no('Thaw frozen components first');
  if (code[0] === '+') {
    if (useToken) return { ok: true, idx, code, cost: 0, st: null, token: true };
    const cost = G.fx.farmers ? 0 : 1;
    if (p.money < cost) return no('Need $1 for the ingredient');
    return { ok: true, idx, code, cost, st: null };
  }
  const st = CODE[code], lvl = p.st[st];
  if (lvl < 1) return no(`Build the ${SNAME[st]} station first`);
  if (!dish.sig) { const need = needLevel(R[dish.rid], st); if (lvl < need) return no(`Needs ${SNAME[st]} level ${need}`); }
  if (useToken) return { ok: true, idx, code, cost: 0, st: null, token: true };
  if ((p.used[st] || 0) >= lvl) return no(`${SNAME[st]} is busy (level ${lvl} = ${lvl} cook${lvl > 1 ? 's' : ''}/turn)`);
  return { ok: true, idx, code, cost: 0, st };
}
function cook(G, p, dish, useToken) {
  const isNew = !p.dishes.includes(dish);
  const c = checkCook(G, p, dish, isNew, useToken);
  if (!c.ok) return c;
  if (c.token) { const t = p.tokens.shift(); log(G, `🎟️ ${p.name} uses a free ${t.ing} token: ${stepLabel(c.code)} for ${dish.name} done without a Cook.`, 'good', p.id); }
  else { p.actionsLeft--; if (c.st) p.used[c.st] = (p.used[c.st] || 0) + 1; }
  p.money -= c.cost; dish.workedTurn = G.turnNo;
  const sh = shelfFor(dish, c.code);
  dish.steps[c.idx].comp = { fresh: sh, max: sh, store: null, bake: c.code === 'O', tick: 0 };
  if (isNew) { if (dish.uid == null) dish.uid = G.uid++; p.dishes.push(dish); }
  log(G, `${p.name} cooks ${stepLabel(c.code)} for ${dish.name}.`, 'cook', p.id);
  if (c.idx === dish.steps.length - 1) {
    if (dish.steps[c.idx].comp.bake) dish.steps.forEach(s => { if (s.comp) s.comp.bake = true; }); // everything is in the oven: nothing ages, ready next turn
    else completeDish(G, p, dish);
  }
  return c;
}
function completeDish(G, p, dish) {
  p.dishes.splice(p.dishes.indexOf(dish), 1);
  if (dish.sig) { claimSignature(G, p, dish); return; }
  p.ready.push({ uid: dish.uid, rid: dish.rid, base: dish.base, name: dish.name });
  log(G, `✅ ${p.name} plates ${dish.name}.`, 'good', p.id);
}
function abandonDish(G, p, dish) {
  const n = dish.steps.filter(s => s.comp).length;
  p.spoiled += n; p.dishes.splice(p.dishes.indexOf(dish), 1);
  log(G, `${p.name} scraps ${dish.name} (−${n} wasted).`, 'bad', p.id);
}
function storeComp(G, p, dish, idx, where) {
  const s = dish.steps[idx], c = s.comp; if (!c) return 'Nothing there';
  if (where === null) { c.store = null; return null; } // taking out of the Fridge or Freezer (thawing) is free
  if (c.bake) return 'Still baking';
  if (where === 'fridge') { if (!p.fridge) return 'Buy a Fridge first'; if (stored(p, 'fridge') >= CFG.FRIDGE_SLOTS && c.store !== 'fridge') return 'Fridge is full'; }
  if (where === 'freezer') { if (!p.freezer) return 'Buy a Freezer first'; if (stored(p, 'freezer') >= CFG.FREEZER_SLOTS && c.store !== 'freezer') return 'Freezer is full'; }
  c.store = where; c.tick = 0; return null;
}
function thaw(G, p, dish, idx) {
  if (G.phase !== 'turn' || cur(G) !== p) return 'Not your turn';
  const c = dish.steps[idx].comp; if (!c || c.store !== 'freezer') return 'Not frozen';
  c.store = null; log(G, `${p.name} thaws a component of ${dish.name}.`, 'cook', p.id); return null; // free
}

// ───────────────────────── kitchen actions
function buildInfo(p, target) {
  if (target === 'fridge') return p.fridge ? { ok: false, reason: 'Already built' } : { ok: true, cost: CFG.FRIDGE_COST };
  if (target === 'freezer') return p.freezer ? { ok: false, reason: 'Already built' } : { ok: true, cost: CFG.FREEZER_COST };
  if (target === 'hireCook' || target === 'hireMarketer') return p.total + p.pendingHire >= CFG.MAX_WORKERS ? { ok: false, reason: `Max ${CFG.MAX_WORKERS} workers` } : { ok: true, cost: CFG.HIRE_COST };
  const lvl = p.st[target]; if (lvl >= 3) return { ok: false, reason: 'Max level' };
  return { ok: true, cost: CFG.COSTS[target][lvl + 1], level: lvl + 1 };
}
function build(G, p, target) {
  if (G.phase !== 'turn' || cur(G) !== p) return 'Not your turn';
  if (p.actionsLeft <= 0) return 'No Cook actions left';
  const b = buildInfo(p, target); if (!b.ok) return b.reason;
  if (p.money < b.cost) return `Need $${b.cost}`;
  p.money -= b.cost; p.actionsLeft--;
  if (target === 'fridge') { p.fridge = true; log(G, `${p.name} buys a Fridge.`, 'build', p.id); }
  else if (target === 'freezer') { p.freezer = true; log(G, `${p.name} buys a Freezer.`, 'build', p.id); }
  else if (target === 'hireCook') { p.pendingHire++; p.pendingCooks++; log(G, `${p.name} hires a Cook (starts next Shift).`, 'build', p.id); }
  else if (target === 'hireMarketer') { p.pendingHire++; p.pendingMarkets++; log(G, `${p.name} hires a Marketer for good (starts next Shift).`, 'build', p.id); }
  else { p.st[target] = b.level; log(G, `${p.name} ${b.level === 1 ? 'builds' : 'upgrades'} ${SNAME[target]} to level ${b.level}.`, 'build', p.id);
    if (b.level === 3) claimEvent(G, p, 'scout'); }
  return null;
}

// ───────────────────────── orders
function reserve(G, p, qi) {
  if (G.phase !== 'turn' || cur(G) !== p) return 'Not your turn';
  const card = G.queue[qi]; if (!card) return 'No such order';
  if (p.workers.markets < 1) return 'Needs a Marketer';
  if (p.claimed && p.extraClaims < 1) return 'Already reserved an order this turn';
  if (p.pq.length >= depth(p)) return `Personal queue full (${depth(p)})`;
  if (R[card.id].tier === 3 && p.workers.markets < 3) return 'Reserving Tier-3 needs 3 Marketers';
  if (p.claimed) p.extraClaims--; p.claimed = true; p.pq.push(card); queueRemove(G, qi);
  log(G, `${p.name} reserves ${R[card.id].name}.`, 'order', p.id);
  return null;
}
function canServe(G, p, dish, src, idx) {
  const card = src === 'pq' ? p.pq[idx] : G.queue[idx];
  if (!card) return 'No such order';
  if (card.id !== dish.base) return 'Wrong dish';
  if (src === 'queue' && p.workers.markets < 1) return 'Walk-in needs a Marketer';
  return null;
}
function claimEvent(G, p, id, extra) {
  const e = G.events.find(x => x.id === id && !x.claimedBy); if (!e) return;
  if (id === 'caterer' && p.shiftDeliveries < 3) return;
  e.claimedBy = p.id;
  if (id === 'critic') { p.eventVP += 7; log(G, `🎯 ${p.name} claims ${e.name}: +7 VP!`, 'event', p.id); }
  if (id === 'blogger') { p.eventVP += 3; p.money += 2; log(G, `🎯 ${p.name} claims ${e.name}: +3 VP, +$2!`, 'event', p.id); }
  if (id === 'caterer') { p.eventVP += 4; log(G, `🎯 ${p.name} claims ${e.name}: +4 VP!`, 'event', p.id); }
  if (id === 'scout') { p.eventVP += 1; p.money += 6; log(G, `🎯 ${p.name} claims ${e.name}: +$6, +1 VP!`, 'event', p.id); }
}
function serve(G, p, dishUid, src, idx) {
  if (G.phase !== 'turn' || cur(G) !== p) return { err: 'Not your turn' };
  const dish = p.ready.find(d => d.uid === dishUid); if (!dish) return { err: 'No such dish' };
  const e = canServe(G, p, dish, src, idx); if (e) return { err: e };
  const card = src === 'pq' ? p.pq[idx] : G.queue[idx];
  const rec = R[card.id], form = R[dish.rid];
  p.ready.splice(p.ready.indexOf(dish), 1);
  if (src === 'pq') p.pq.splice(idx, 1); else queueRemove(G, idx);
  let money = form.money, vp = form.vp; const notes = [];
  if (rec.tier === 1) { vp += 1; if (G.fx.happy) { money += 1; notes.push('Happy Hour +$1'); } }
  if (rec.tier === 3 && G.fx.rush) { vp += 2; notes.push('Dinner Rush +2 VP'); }
  p.money += money; p.orderVP += vp; p.delivered++; p.shiftDeliveries++; p.income += CFG.INCOME_PER_SERVE;
  p.servedList.push({ uid: dish.uid, rid: form.id, base: rec.id, name: form.name, tier: rec.tier, tags: form.tags, money, vp, shift: G.shift }); // display only
  // combos fire off the Served Log as it stood before this dish; scaling counts this dish too
  const before = Object.assign({}, p.served);
  form.tags.forEach(t => p.served[t] = (p.served[t] || 0) + 1);
  const c = rec.combo;
  if (c && !form.evolved) {
    if (c.t === 'evo' && (before[c.trig] || 0) > 0 && !p.evolved[rec.id]) { p.evolved[rec.id] = c.to; notes.push(`Menu upgraded → ${R[c.to].name}!`); }
    if (c.t === 'one' && !p.once[rec.id] && (!c.cond || (before[c.cond] || 0) >= (c.min || 1))) {
      p.once[rec.id] = true; p.money += c.money; p.comboVP += c.vp;
      if (c.money || c.vp) notes.push(`Combo: ${c.money ? '+$' + c.money : '+' + c.vp + ' VP'}`);
      if (c.refresh) { p.refreshes += c.refresh; notes.push('Refresh one public order'); }
      if (c.draw) { p.pending.push({ kind: 'draw' }); notes.push('Draw a card and place it on the board'); }
      if (c.free) { for (let i = 0; i < c.free.n; i++) p.tokens.push({ ing: c.free.ing, dinner: c.free.dinner }); notes.push(`+${c.free.n} free ${c.free.ing}${c.free.dinner ? ' for your next Dinner' : ''}`); }
    }
    if (c.t === 'scale') { const b = Math.min(c.max, Math.floor((p.served[c.tag] || 0) / c.per)); if (b > 0) { if (c.unit === 'money') { p.money += b; notes.push(`Combo: +$${b}`); } else { p.comboVP += b; notes.push(`Combo: +${b} VP`); } } }
    if (c.t === 'tempo') {
      if (c.fx === 'extra') { p.extraNext++; notes.push('Tempo: +1 action next turn'); }
      else if (c.fx === 'action') { p.actionsLeft++; notes.push('Tempo: +1 Cook action now'); }
      else if (c.fx === 'claim2') { p.extraClaims++; notes.push('Tempo: reserve a second order this turn'); }
      else if (c.fx === 'board') { refreshBoard(G, p); notes.push('Tempo: the whole board is refreshed'); }
      else if (c.fx === 'peek') { p.pending.push({ kind: 'peek', n: c.peek }); notes.push(`Tempo: peek at the top ${c.peek} orders`); }
      else if (c.fx === 'discard') { p.pending.push({ kind: 'discard' }); notes.push('Tempo: take a recipe from the discard'); }
      else { p.slotNext++; notes.push('Tempo: +1 queue slot next Shift'); }
      if (c.fx !== 'peek' && c.peek) { p.pending.push({ kind: 'peek', n: c.peek }); notes.push(`peek at the top ${c.peek} orders`); }
    }
  }
  log(G, `💰 ${p.name} serves ${dish.name}: +$${money}, +${vp} VP${notes.length ? ' (' + notes.join('; ') + ')' : ''}.`, 'good', p.id);
  if (rec.tier === 3) claimEvent(G, p, 'critic');
  if (form.tags.includes('COLD')) claimEvent(G, p, 'blogger');
  claimEvent(G, p, 'caterer');
  if (rec.bell && !G.bellRung && bellLocked(G)) log(G, `🔕 ${p.name} serves a Dinner, but the bell can't ring in the first round.`, 'bell', p.id);
  else if (rec.bell && !G.bellRung) { G.bellRung = true; G.bellBy = G.lastBell = { pid: p.id, dish: dish.name, round: G.round, shift: G.shift }; log(G, `🔔 ${p.name} serves a Dinner — the bell rings! The Shift ends after this round.`, 'bell', p.id); }
  return { ok: true, money, vp, notes };
}

// ───────────────────────── signatures & scoring
function sigStatus(G, p, sig) {
  const miss = [];
  for (const [st, l] of Object.entries(sig.req)) if (p.st[st] < l) miss.push(`${SNAME[st]} L${l}`);
  if (!p.fridge && !p.freezer) miss.push('Fridge or Freezer');
  return miss;
}
function startSig(G, p, sigId) {
  if (G.phase !== 'turn' || cur(G) !== p) return 'Not your turn';
  const sig = G.sigs.find(s => s.id === sigId && !s.claimedBy); if (!sig) return 'Unavailable';
  if (p.dishes.some(d => d.sig)) return 'Already cooking a Signature';
  if (p.sigDone) return 'One Signature per player';
  if (p.dishes.length >= maxDishes(p)) return 'Too many dishes in progress';
  const miss = sigStatus(G, p, sig); if (miss.length) return 'Needs ' + miss.join(', ');
  p.dishes.push({ uid: G.uid++, rid: sig.id, base: sig.id, name: sig.name, tier: 3, tags: sig.tags, sig: true, sigId: sig.id, steps: sig.chain.map(code => ({ code, comp: null })) });
  log(G, `⭐ ${p.name} begins ${sig.name}!`, 'event', p.id);
  return null;
}
function claimSignature(G, p, dish) {
  const sig = G.sigs.find(s => s.id === dish.sigId);
  sig.claimedBy = p.id; p.sigDone = sig.id; p.sigVP = sig.vp; p.money += sig.money;
  p.servedList.push({ uid: dish.uid, rid: sig.id, base: sig.id, name: sig.name, tier: 3, tags: sig.tags, money: sig.money, vp: sig.vp, shift: G.shift, sig: true });
  log(G, `⭐⭐ ${p.name} plates ${sig.name} and claims their Signature! +${sig.vp} VP. The game ends NOW.`, 'bell', p.id);
  endGame(G, 'signature', p.id);
}
function score(G, p) {
  const unsold = p.ready.length, w = wip(p);
  const s = { orders: p.orderVP, combos: p.comboVP, events: p.eventVP, sig: p.sigVP, money: Math.floor(p.money / 3), spoiled: -p.spoiled, unsold: -unsold, wip: -w, unpaid: -p.unpaid };
  s.total = s.orders + s.combos + s.events + s.sig + s.money + s.spoiled + s.unsold + s.wip + s.unpaid;
  return s;
}
function endGame(G, reason, by) {
  G.over = true; G.phase = 'over';
  const rows = G.players.map(p => ({ p, s: score(G, p) }));
  rows.sort((a, b) => b.s.total - a.s.total || b.p.delivered - a.p.delivered || b.p.money - a.p.money);
  G.result = { reason, by, rows };
}

// ───────────────────────── AI
function bestOrderFor(G, p, base) { // best value of an order for dish `base` the player could serve
  const f = formOf(p, base); let best = null;
  const val = tier => f.money + 1.3 * (f.vp + (tier === 1 ? 1 : 0) + (tier === 3 && G.fx.rush ? 2 : 0)) + (tier === 1 && G.fx.happy ? 1 : 0);
  p.pq.forEach((c, i) => { if (c.id === base) { const v = val(R[c.id].tier) + 0.3; if (!best || v > best.v) best = { v, src: 'pq', idx: i }; } });
  if (p.workers.markets >= 1) G.queue.forEach((c, i) => { if (c.id === base) { const v = val(R[c.id].tier); if (!best || v > best.v) best = { v, src: 'queue', idx: i }; } });
  return best;
}
function ordersAvail(G, p, base) { let n = p.pq.filter(c => c.id === base).length; if (p.workers.markets >= 1) n += G.queue.filter(c => c.id === base).length; return n; }
function remainingSteps(d) { return d.steps.filter(s => !s.comp).length; }
function oppBest(G, p) { return Math.max(...G.players.filter(q => q !== p).map(q => score(G, q).total)); }
function aiTargetSig(G, p) {
  let best = null, bc = 1e9;
  for (const s of G.sigs) { if (s.claimedBy) continue; let c = 0; for (const [st, l] of Object.entries(s.req)) for (let k = p.st[st] + 1; k <= l; k++) c += CFG.COSTS[st][k]; if (!p.fridge && !p.freezer) c += CFG.FRIDGE_COST; if (c < bc) { bc = c; best = s; } }
  return best;
}
function hypotheticalOk(G, p, base) { const d = newDish(G, p, base); return checkCook(G, p, d, true); }

// AI options, all on by default. Tested head-to-head against the previous AI (2,000–3,000 games per matchup):
//  store   — buy a Freezer early and keep at-risk components in cold storage, everything at a Shift's last round
//  endgame — in the game's final round, only start dishes that can be finished this turn
// Also tried and dropped: an early Oven/Cold push for Tier-3 dishes, and hiring up to 3 Marketers (no gain).
const AI_DEFAULT = { store: true, endgame: true };
function aiStep(G, p) {
  if (G.phase !== 'turn' || cur(G) !== p) return null;
  const O = Object.assign({}, AI_DEFAULT, p.aiOpts || {});
  const lastRound = G.bellRung && G.round >= G.minRounds; // this Shift ends when the round finishes
  const finalRound = lastRound && G.shift >= CFG.MAX_SHIFTS; // ...and the game with it
  // 1. serve whatever we can
  let bestServe = null;
  for (const d of p.ready) { const o = bestOrderFor(G, p, d.base); if (o && (!bestServe || o.v > bestServe.o.v)) bestServe = { d, o }; }
  if (bestServe) { const r = serve(G, p, bestServe.d.uid, bestServe.o.src, bestServe.o.idx); if (r.ok) return 'serve'; }
  // 2. reserve a good order we are about to cook
  if (p.workers.markets >= 1 && (!p.claimed || p.extraClaims > 0) && p.pq.length < depth(p)) {
    let pick = null;
    G.queue.forEach((c, i) => {
      const rec = R[c.id]; if (rec.tier === 3 && p.workers.markets < 3) return;
      const have = p.ready.some(d => d.base === c.id) || p.dishes.some(d => d.base === c.id);
      const f = formOf(p, c.id);
      const feasible = canCookChain(p, f);
      if (!have && !(feasible && rec.tier >= 2 && f.money + f.vp >= 9)) return;
      const v = f.money + 1.3 * f.vp + (have ? 6 : 0); if (!pick || v > pick.v) pick = { v, i };
    });
    if (pick && !(G.players.length > 1 && pick.v < 8)) { if (!reserve(G, p, pick.i)) return 'reserve'; }
  }
  // 2z. pending deck effects
  const pe = pendingNow(p);
  if (pe) {
    const val = id => { const f = formOf(p, id); return canCookChain(p, f) ? f.money + 1.3 * f.vp : 0; };
    const bestTier = p.st.heat >= 3 ? 3 : 2;
    if (pe.kind === 'peek') { const top = deckTop(G, bestTier, pe.n); if (!resolvePeek(G, p, bestTier, top.slice().sort((a, b) => val(b) - val(a)))) return 'peek'; }
    if (pe.kind === 'draw') {
      if (!p.drawn) { if (!drawForPlace(G, p, bestTier)) return 'draw'; }
      else { let worst = -1, wv = Infinity; G.queue.forEach((c, i) => { const v = val(c.id) + (p.dishes.some(d => d.base === c.id) ? 1e6 : 0); if (v < wv) { wv = v; worst = i; } });
        if (!placeDrawn(G, p, val(p.drawn.id) > wv + 1 ? worst : null)) return 'place'; }
    }
    if (pe.kind === 'discard' && G.discard.length) {
      const best = G.discard.slice().sort((a, b) => val(b.id) - val(a.id))[0];
      if (val(best.id) > 0 && !takeFromDiscard(G, p, best.uid)) return 'discard';
    }
    skipPending(G, p); return 'skip';
  }
  // 2a. a pending order refresh: replace the public order this chef values least
  if (p.refreshes > 0) {
    let worst = -1, wv = Infinity;
    G.queue.forEach((c, i) => {
      const f = formOf(p, c.id), mine = p.dishes.some(d => d.base === c.id) || p.ready.some(d => d.base === c.id);
      const v = mine ? 1e6 : (canCookChain(p, f) ? f.money + 1.3 * f.vp : 0) + (R[c.id].bell ? 0.5 : 0);
      if (v < wv) { wv = v; worst = i; }
    });
    if (worst >= 0 && !refreshOrder(G, p, worst)) return 'refresh';
    p.refreshes = 0;
  }
  // 2b. free: thaw frozen parts of any dish that is one step from done, so it can be finished
  for (const d of p.dishes) if (remainingSteps(d) === 1) for (let i = 0; i < d.steps.length; i++) { const c = d.steps[i].comp; if (c && c.store === 'freezer') { thaw(G, p, d, i); return 'store'; } }
  // 3. candidate actions that use a Cook
  const cands = [];
  const queued = p.dishes.reduce((a, d) => a + remainingSteps(d), 0);
  const nextCooks = p.workers.cooks;
  for (const d of p.dishes) {
    const c = checkCook(G, p, d, false); if (!c.ok) continue;
    const minFresh = Math.min(...d.steps.filter(s => s.comp).map(s => s.comp.fresh));
    const last = remainingSteps(d) === 1;
    let sc;
    if (d.sig) sc = 40;
    else { const o = bestOrderFor(G, p, d.base); sc = (o ? o.v * 0.7 : 1) + 4 + (minFresh <= 1 ? 4 : 0) + (last ? 5 : 0); }
    cands.push({ sc, act: () => cook(G, p, d) });
  }
  // start a new dish for an order we can see
  const seen = new Set();
  const bases = []; G.queue.forEach(c => bases.push(c.id)); p.pq.forEach(c => bases.push(c.id));
  for (const base of bases) {
    if (seen.has(base)) continue; seen.add(base);
    if (p.dishes.length >= maxDishes(p)) break;
    const f = formOf(p, base);
    const mine = p.dishes.filter(d => d.base === base).length + p.ready.filter(d => d.base === base).length;
    if (ordersAvail(G, p, base) <= mine) continue;
    const o = bestOrderFor(G, p, base); if (!o) continue;
    const h = hypotheticalOk(G, p, base); if (!h.ok) continue;
    // full-chain feasibility: every station in the chain must be available at its gate level
    if (!canCookChain(p, f)) continue;
    const steps = f.chain.length;
    if (queued + steps > p.actionsLeft + nextCooks) continue;
    if (G.fx.heatwave && (steps > 1 || f.chain.includes('O'))) continue; // food spoils twice as fast: finish it now or not at all
    const extra = f.chain.filter(c => c[0] === '+').length;
    const stationLoad = {}; f.chain.forEach(code => { if (code[0] !== '+') { const s = CODE[code]; stationLoad[s] = (stationLoad[s] || 0) + 1; } });
    if (Object.entries(stationLoad).some(([s, n]) => n > p.st[s] * 2)) continue; // would take >2 turns on station capacity
    if (O.endgame && finalRound && steps > 1) continue; // it would be left unfinished at the end (−1 VP per component)
    const sc = o.v - 0.8 * steps - extra + (steps <= p.actionsLeft ? 2 : 0) + (f.combo && f.combo.t === 'evo' && !p.evolved[base] ? 1.5 : 0) + (f.combo && f.combo.t === 'tempo' ? 2 : 0);
    if (sc > 1) cands.push({ sc, act: () => cook(G, p, newDish(G, p, base)) });
  }
  // signature attempt
  const sigTarget = aiTargetSig(G, p);
  if (!p.sigDone && !p.dishes.some(d => d.sig) && sigTarget) {
    for (const s of G.sigs) {
      if (s.claimedBy || sigStatus(G, p, s).length) continue;
      const mine = score(G, p).total + s.vp + Math.floor(s.money / 3) - 1;
      const late = G.shift >= 6 || G.players.some(q => q !== p && q.sigDone === undefined && false);
      if ((mine > oppBest(G, p) + 2 || late) && p.workers.cooks >= 3 && p.actionsLeft >= 2 && p.dishes.length < maxDishes(p)) {
        cands.push({ sc: 35, act: () => { const e = startSig(G, p, s.id); if (e) return { ok: false }; const d = p.dishes.find(x => x.sig); return cook(G, p, d); } });
      }
    }
  }
  // build / hire
  const money = p.money;
  const tryBuild = (target, sc) => { const b = buildInfo(p, target); if (!b.ok || money - b.cost < 2) return; cands.push({ sc, act: () => ({ ok: !build(G, p, target) }) }); };
  const econ = p.st.heat >= 2 && p.st.prep >= 2 && p.st.pass >= 2;
  if (p.st.heat < 2) tryBuild('heat', 9.5);
  if (p.st.prep < 2) tryBuild('prep', p.st.heat >= 2 ? 8.5 : 7);
  if (p.st.pass < 2) tryBuild('pass', p.st.heat >= 2 ? 8 : 6.5);
  if (p.st.oven < 1 && (p.st.heat >= 2 || G.shift >= 2)) tryBuild('oven', 6);
  if (p.st.cold < 1 && econ) tryBuild('cold', 4.5);
  if (O.store) { if (!p.freezer && (G.shift >= 2 || p.st.heat >= 2)) tryBuild('freezer', 7.2); if (!p.fridge && p.freezer && G.shift >= 2) tryBuild('fridge', 6); }
  else { if (!p.fridge && G.shift >= 2 && econ) tryBuild('fridge', 5.5); if (!p.freezer && G.shift >= 2 && econ) tryBuild('freezer', 5); }
  // Hire Cooks up to the staff cap whenever $4 stays in hand: each Cook is another action and another dish slot.
  // (Beat 'second Marketer first' 56-44 and the old policy 59-41 in 2-player simulations.)
  { const b = buildInfo(p, 'hireCook'); if (b.ok && money >= b.cost + 4) tryBuild('hireCook', 8); }
  if (sigTarget && (econ || G.shift >= 4)) for (const [st, l] of Object.entries(sigTarget.req)) if (p.st[st] < l) tryBuild(st, 6.5 + (G.shift >= 4 ? 2 : 0));
  if (econ && G.shift >= 3) { if (p.st.heat < 3) tryBuild('heat', 4); if (p.st.oven >= 1 && p.st.oven < 2) tryBuild('oven', 3.5); }
  cands.sort((a, b) => b.sc - a.sc);
  for (const c of cands) { if (c.sc <= 0) break; const r = c.act(); if (r && r.ok) return 'act'; }
  if (p.tokens.length && p.actionsLeft <= 0) {
    const ds = p.dishes.filter(d => checkCook(G, p, d, false, true).ok).sort((a, b) => (b.sig - a.sig) || (remainingSteps(a) - remainingSteps(b)));
    if (ds.length && cook(G, p, ds[0], true).ok) return 'token';
  }
  // 4. free housekeeping: put expiring components in the fridge
  if (O.store) {
    // store the components most at risk: lowest freshness first; at a Shift's last round everything is at risk (Cleanup ages it too)
    const risk = [];
    for (const d of p.dishes) d.steps.forEach((st, i) => { const c = st.comp; if (c && !c.store && !c.bake && remainingSteps(d) > 0 && (lastRound || c.fresh <= 2)) risk.push({ d, i, f: c.fresh - (d.sig ? 1 : 0) }); });
    risk.sort((a, b) => a.f - b.f);
    for (const r of risk) for (const where of ['freezer', 'fridge']) {
      if (!p[where] || stored(p, where) >= (where === 'fridge' ? CFG.FRIDGE_SLOTS : CFG.FREEZER_SLOTS)) continue;
      if (!storeComp(G, p, r.d, r.i, where)) return 'store';
    }
  } else for (const where of ['fridge', 'freezer']) {
    if (!p[where] || stored(p, where) >= (where === 'fridge' ? CFG.FRIDGE_SLOTS : CFG.FREEZER_SLOTS)) continue;
    for (const d of p.dishes) for (let i = 0; i < d.steps.length; i++) { const c = d.steps[i].comp; if (c && !c.store && !c.bake && c.fresh <= (d.sig ? 2 : 1) && remainingSteps(d) > 1) { if (!storeComp(G, p, d, i, where)) return 'store'; } }
  }
  return null;
}

root.CO = { CFG, R, BASE, SIGS, EVENTS, CODE, SNAME, SICON, ING, newGame, cur, beginTurn, endTurn, checkCook, cook, newDish, abandonDish, storeComp, thaw,
  AI_DEFAULT, buildInfo, build, reserve, serve, canServe, sigStatus, startSig, score, aiStep, comboText, comboStatus, stepLabel, depth, wip, stored, formOf, needLevel, canCookChain, cap, shelfFor, endGame, bellLocked, maxDishes, refreshOrder, skipRefresh, deckTop, resolvePeek, drawForPlace, placeDrawn, takeFromDiscard, skipPending };
if (typeof module !== 'undefined') module.exports = root.CO;
})(typeof window !== 'undefined' ? window : globalThis);
