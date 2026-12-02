/* COOK OFF — rules engine + AI. Pure JS, no DOM. Works in browser (window.CO) and Node. */
(function (root) {
'use strict';

// ───────────────────────── constants (all "tuning" knobs live here)
const CFG = {
  MAX_SHIFTS: 8,          // safety backstop (house rule): game ends after this many Shifts
  QSIZE: 10,              // shared order queue size
  TARGET: {1: 5, 2: 4, 3: 1}, // 8:6:1 scaled to 10 slots
  MAXDISH: 4,             // dishes in progress at once
  START_MONEY: 10,
  FRIDGE_SLOTS: 3, FREEZER_SLOTS: 2,
  FRIDGE_COST: 4, FREEZER_COST: 6, HIRE_COST: 4, MAX_WORKERS: 6,
  WAGE_COOK: 1, WAGE_MKT: 2,
  COSTS: { prep: [0, 0, 5, 8], heat: [0, 0, 6, 9], pass: [0, 0, 5, 8], oven: [0, 5, 6, 8], cold: [0, 4, 5, 7] },
  SHELF: { P: 2, H: 2, S: 2, O: 3, C: 3, X: 3, FISH_P: 1 },
};
const CODE = { P: 'prep', H: 'heat', S: 'pass', O: 'oven', C: 'cold' };
const SNAME = { prep: 'Prep', heat: 'Heat', pass: 'Pass', oven: 'Oven', cold: 'Cold' };
const SICON = { prep: '🔪', heat: '🔥', pass: '🍽️', oven: '🥖', cold: '🥶' };
const ING = { VEG: 'Veg', GRAIN: 'Grain', DAIRY: 'Dairy', MEAT: 'Meat', FISH: 'Fish', SPICE: 'Spice' };
const cap = s => s.charAt(0) + s.slice(1).toLowerCase();

// ───────────────────────── card data
// Card catalogue plug-in point: everything from here to the end of EVENTS is data.
// A CSV catalogue would replace the rc()/ev() calls (and SIGS / EVENTS) with rows that
// produce the same shapes — see "Swapping in the full card catalogue" in README.md.
const R = {};      // all recipes incl. evolved forms
const BASE = [];   // base recipe ids
function rc(id, name, tier, tags, chain, money, vp, combo, copies, bell, extra) {
  R[id] = Object.assign({ id, name, tier, tags, chain: chain.split(' '), money, vp, combo: combo || null, copies: copies || 1, bell: !!bell, base: id }, extra || {});
  BASE.push(id);
}
function ev(id, base, name, tier, tags, chain, money, vp) {
  R[id] = { id, name, tier, tags, chain: chain.split(' '), money, vp, combo: null, copies: 0, bell: false, base, evolved: true };
}
const evo = (trig, to) => ({ t: 'evo', trig, to });
const one = (cond, money, vp) => ({ t: 'one', cond, money: money || 0, vp: vp || 0 });
const scale = (tag, per, max) => ({ t: 'scale', tag, per, max });
const tempo = fx => ({ t: 'tempo', fx });

// Tier 1 — two quick steps
rc('fries', 'Fries', 1, ['FRIED', 'VEG'], 'P H', 4, 0, evo('DAIRY', 'cheesefries'), 3);
rc('salad', 'Garden Salad', 1, ['COLD', 'VEG'], 'P S', 3, 1, scale('COLD', 3, 3), 3);
rc('club', 'Club Sandwich', 1, ['COLD', 'GRAIN'], 'P S', 4, 0, one('GRILLED', 3), 3);
rc('grilledcheese', 'Grilled Cheese', 1, ['GRILLED', 'DAIRY', 'GRAIN'], 'P H', 4, 1, one('VEG', 2), 3);
rc('friedrice', 'Fried Rice', 1, ['FRIED', 'GRAIN'], 'P H', 4, 1, scale('FRIED', 3, 2), 3);
rc('tomatosoup', 'Tomato Soup', 1, ['BOILED', 'VEG'], 'P H', 3, 1, evo('GRAIN', 'bisque'), 3);
rc('garlicbread', 'Garlic Bread', 1, ['BAKED', 'GRAIN'], 'P O', 3, 1, one('DAIRY', 2), 3);
rc('fruit', 'Fruit Plate', 1, ['COLD', 'VEG'], 'P C', 3, 1, scale('COLD', 3, 3), 2);
rc('caprese', 'Caprese', 1, ['COLD', 'DAIRY', 'VEG'], 'P C', 4, 1, one('GRILLED', 0, 1), 2);
rc('wings', 'Chicken Wings', 1, ['FRIED', 'MEAT'], 'P H', 4, 1, evo('SPICE', 'buffalo'), 3);
rc('fishsticks', 'Fish Sticks', 1, ['FRIED', 'FISH'], 'P H', 4, 1, one('GRAIN', 2), 3);
rc('nachos', 'Cheesy Nachos', 1, ['BAKED', 'DAIRY', 'SPICE'], 'P O', 4, 1, one('MEAT', 2), 2);
// Tier 2 — three steps
rc('burger', 'Cheeseburger', 2, ['GRILLED', 'DAIRY', 'MEAT'], 'P H S', 6, 3, evo('SPICE', 'baconburger'), 3);
rc('pizza', 'Margherita Pizza', 2, ['BAKED', 'DAIRY', 'VEG'], 'P O S', 6, 3, one('MEAT', 3), 3);
rc('noodles', 'Spicy Noodles', 2, ['BOILED', 'GRAIN', 'SPICE'], 'P H S', 6, 3, scale('SPICE', 2, 3), 3);
rc('fishtacos', 'Fish Tacos', 2, ['GRILLED', 'FISH'], 'P H S', 6, 3, one('COLD', 3), 3);
rc('roastchicken', 'Roast Chicken', 2, ['BAKED', 'MEAT'], 'P O S', 6, 4, scale('BAKED', 3, 3), 3);
rc('lasagna', 'Lasagna', 2, ['BAKED', 'DAIRY', 'GRAIN'], 'P H O', 7, 4, evo('MEAT', 'meatlasagna'), 2);
rc('poke', 'Poke Bowl', 2, ['COLD', 'FISH', 'GRAIN'], 'P C S', 6, 3, scale('FISH', 2, 3), 3);
rc('stirfry', 'Beef Stir-fry', 2, ['FRIED', 'MEAT', 'VEG'], 'P H S', 6, 3, one('SPICE', 3), 3);
rc('risotto', 'Mushroom Risotto', 2, ['BOILED', 'GRAIN', 'VEG'], 'P H S', 6, 3, evo('DAIRY', 'parmrisotto'), 2);
rc('caesar', 'Caesar Salad', 2, ['COLD', 'DAIRY', 'VEG'], 'P C S', 5, 3, scale('DAIRY', 3, 2), 3);
rc('fishchips', 'Fish & Chips', 2, ['FRIED', 'FISH', 'VEG'], 'P H S', 6, 3, scale('FRIED', 3, 3), 3);
rc('chili', 'Chili Bowl', 2, ['BOILED', 'MEAT', 'SPICE'], 'P H S', 6, 3, one('GRAIN', 3), 3);
rc('curry', 'Veggie Curry', 2, ['BOILED', 'VEG', 'SPICE'], 'P H S', 6, 3, one('DAIRY', 0, 1), 3);
rc('pulledpork', 'Pulled Pork Sandwich', 2, ['BAKED', 'MEAT', 'GRAIN'], 'P O S', 6, 4, one('SPICE', 3), 2);
rc('sundayroast', 'Sunday Roast', 2, ['BAKED', 'MEAT', 'VEG'], 'P O S', 7, 5, one('DAIRY', 3), 2, true);
rc('seafoodplatter', 'Seafood Platter', 2, ['COLD', 'FISH'], 'P C S', 7, 5, scale('COLD', 3, 2), 2, true);
// Tier 3 — long premium chains, Tempo combos
rc('steak', 'Signature Steak', 3, ['GRILLED', 'MEAT'], 'P H S', 4, 7, tempo('slot'), 2, true);
rc('wellington', 'Beef Wellington', 3, ['BAKED', 'MEAT'], 'H P O', 5, 9, tempo('extra'), 1, true);
rc('lobster', 'Lobster Thermidor', 3, ['BOILED', 'FISH', 'DAIRY'], 'P H +Dairy O', 5, 8, tempo('slot'), 1, true);
rc('duck', "Duck à l'Orange", 3, ['BAKED', 'MEAT'], 'P H O S', 5, 8, tempo('extra'), 1);
rc('omakase', 'Sushi Omakase', 3, ['COLD', 'FISH', 'GRAIN'], 'P C P S', 5, 8, tempo('extra'), 1);
rc('truffle', 'Truffle Pasta', 3, ['BOILED', 'GRAIN', 'DAIRY'], 'P H +Dairy S', 5, 7, tempo('slot'), 1, true);
rc('lamb', 'Rack of Lamb', 3, ['GRILLED', 'MEAT', 'SPICE'], 'P H +Spice S', 5, 8, tempo('extra'), 1);
rc('souffle', 'Cheese Soufflé', 3, ['BAKED', 'DAIRY'], 'P P O', 4, 7, tempo('extra'), 1);
rc('paella', 'Seafood Paella', 3, ['BOILED', 'FISH', 'GRAIN', 'SPICE'], 'P H +Spice S', 5, 7, tempo('slot'), 1, true);
// Evolution deck — evolved forms (cost +1 ingredient)
ev('cheesefries', 'fries', 'Cheese Fries', 1, ['FRIED', 'VEG', 'DAIRY'], 'P H +Dairy', 6, 1);
ev('bisque', 'tomatosoup', 'Tomato Bisque', 1, ['BOILED', 'VEG', 'GRAIN'], 'P H +Dairy', 5, 2);
ev('buffalo', 'wings', 'Buffalo Wings', 1, ['FRIED', 'MEAT', 'SPICE'], 'P H +Spice', 6, 2);
ev('baconburger', 'burger', 'Bacon Burger', 2, ['GRILLED', 'DAIRY', 'MEAT'], 'P H +Meat S', 7, 4);
ev('meatlasagna', 'lasagna', 'Meat Lasagna', 2, ['BAKED', 'DAIRY', 'GRAIN', 'MEAT'], 'P H +Meat O', 9, 5);
ev('parmrisotto', 'risotto', 'Parmesan Risotto', 2, ['BOILED', 'GRAIN', 'VEG', 'DAIRY'], 'P H +Dairy S', 8, 4);

// Signatures — prestige dishes (reqs = minimum station levels; also need Fridge or Freezer)
const SIGS = [
  { id: 'tomahawk', name: 'Tomahawk Feast', arch: 'Grill Master', tags: ['GRILLED', 'MEAT'], chain: 'P H H +Spice S'.split(' '), money: 8, vp: 15, req: { heat: 3, pass: 2 } },
  { id: 'patisserie', name: "Pâtissier's Masterpiece", arch: 'Baker', tags: ['BAKED', 'DAIRY'], chain: 'P H O +Dairy S'.split(' '), money: 8, vp: 15, req: { oven: 3, heat: 2 } },
  { id: 'imperial', name: 'Imperial Omakase', arch: 'Fish Master', tags: ['COLD', 'FISH'], chain: 'P C P C S'.split(' '), money: 8, vp: 15, req: { cold: 3, prep: 2 } },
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

function comboText(c) {
  if (!c) return '';
  if (c.t === 'evo') { const e = R[c.to]; return `Serve after any ${cap(c.trig)} dish → permanently upgrade to ${e.name} ($${e.money}/${e.vp}).`; }
  if (c.t === 'one') return `If you've served a ${cap(c.cond)} dish: gain ${c.money ? '$' + c.money : ''}${c.vp ? c.vp + ' VP' : ''} (once).`;
  if (c.t === 'scale') return `+1 VP per ${c.per} ${cap(c.tag)} dishes served, max +${c.max}.`;
  if (c.t === 'tempo') return c.fx === 'extra' ? 'Tempo: +1 Cook action next turn.' : 'Tempo: +1 personal-queue slot next Shift.';
  return '';
}
// Where a player stands on a recipe's combo, mirroring serve(). Pure; for display.
// state: 'done' (claimed / upgraded / maxed), 'active' (pays on the next serve), 'ready' (condition met,
// fires on the next serve), 'pending' (condition not met yet), 'always' (Tempo), 'off' (no combo applies).
function comboStatus(G, p, baseId) {
  const rec = R[baseId], c = rec && rec.combo;
  if (!c) return { state: 'off', text: '' };
  const n = t => p.served[t] || 0;
  if (c.t === 'evo') {
    if (p.evolved[baseId]) return { state: 'done', text: `Upgraded to ${R[c.to].name}` };
    return n(c.trig) > 0 ? { state: 'ready', text: `${cap(c.trig)} served: your next serve upgrades it` }
      : { state: 'pending', text: `Serve a ${cap(c.trig)} dish first` };
  }
  if (p.evolved[baseId]) return { state: 'off', text: 'No combo on your upgraded version' };
  if (c.t === 'one') {
    const gain = c.money ? '$' + c.money : '+' + c.vp + ' VP';
    if (p.once[baseId]) return { state: 'done', text: `Claimed (${gain})` };
    return n(c.cond) > 0 ? { state: 'ready', text: `${cap(c.cond)} served: ${gain} on your next serve` }
      : { state: 'pending', text: `Serve a ${cap(c.cond)} dish first` };
  }
  if (c.t === 'scale') {
    const after = n(c.tag) + (formOf(p, baseId).tags.includes(c.tag) ? 1 : 0); // serve() counts this dish too
    const b = Math.min(c.max, Math.floor(after / c.per));
    if (b >= c.max) return { state: 'done', text: `Maxed: +${b} VP per serve (${n(c.tag)} ${cap(c.tag)} served)` };
    if (b > 0) return { state: 'active', text: `+${b} VP on your next serve (${n(c.tag)} ${cap(c.tag)} served)` };
    const need = c.per - after;
    return { state: 'pending', text: `${n(c.tag)} ${cap(c.tag)} served: serve ${need} more ${cap(c.tag)} dish${need > 1 ? 'es' : ''} before this pays +1 VP` };
  }
  if (c.t === 'tempo') return { state: 'always', text: 'Triggers every time you serve it' };
  return { state: 'off', text: '' };
}
function stepLabel(code) { return code[0] === '+' ? code : SNAME[CODE[code]]; }

// ───────────────────────── helpers
function mulberry(a) { return function () { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }
function shuffle(G, a) { for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(G.rng() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; }
function log(G, msg, cls, pid) { G.log.push({ msg, cls: cls || '', pid: pid == null ? -1 : pid, shift: G.shift }); if (G.log.length > 400) G.log.shift(); }
function gate(st, tier) { if (st === 'heat') return tier; if (st === 'oven' || st === 'cold') return Math.max(1, tier - 1); return 1; }
function depth(p) { const m = p.workers.markets; return (m >= 3 ? 3 : m >= 2 ? 2 : 1) + p.slotBonus; }
function wip(p) { return p.dishes.reduce((a, d) => a + d.steps.filter(s => s.comp).length, 0); }
function stored(p, where) { let n = 0; for (const d of p.dishes) for (const s of d.steps) if (s.comp && s.comp.store === where) n++; return n; }
function formOf(p, baseId) { return R[p.evolved[baseId] || baseId]; }
function shelfFor(dish, code) {
  if (code[0] === '+') return CFG.SHELF.X;
  if (code === 'P' && dish.tags.includes('FISH')) return CFG.SHELF.FISH_P;
  return CFG.SHELF[code];
}

// ───────────────────────── setup
function newGame(opts) {
  const G = { rng: opts.seed != null ? mulberry(opts.seed) : Math.random, players: [], shift: 0, round: 1, turnPos: 0, order: [], first: 0,
    queue: [], piles: { 1: [], 2: [], 3: [] }, events: [], evPile: [], fx: {}, sigs: [], bellRung: false, over: false, phase: 'assign', log: [], uid: 1, result: null, minRounds: 1 };
  opts.players.forEach((pl, i) => G.players.push({
    id: i, name: pl.name, ai: !!pl.ai, money: CFG.START_MONEY, orderVP: 0, comboVP: 0, eventVP: 0, sigVP: 0,
    total: 4, pendingHire: 0, workers: { cooks: 3, markets: 1 }, assigned: false,
    st: { prep: 1, heat: 1, pass: 1, oven: 0, cold: 0 }, fridge: false, freezer: false,
    dishes: [], ready: [], pq: [], served: {}, servedList: [], once: {}, evolved: {}, spoiled: 0, delivered: 0, unpaid: 0,
    actionsLeft: 0, used: {}, claimed: false, extraNext: 0, slotNext: 0, slotBonus: 0, shiftDeliveries: 0, claims: [], sigDone: null,
  }));
  G.first = opts.first || 0;
  G.sigs = shuffle(G, SIGS.slice()).slice(0, G.players.length + 1).map(s => Object.assign({}, s, { claimedBy: null }));
  G.evPile = [];
  fillQueue(G);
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
    return { uid: G.uid++, id: p.splice(i, 1)[0] };
  }
  return { uid: G.uid++, id: p.pop() };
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
function queueAdvance(G, times) { // conveyor: oldest card leaves the back; if it's a Dinner the rush passes and the bell rings
  for (let i = 0; i < times; i++) {
    const gone = G.queue.pop();
    if (gone && R[gone.id].bell && !G.bellRung) { G.bellRung = true; log(G, `🔔 The rush passed: ${R[gone.id].name} aged off the queue. The bell rings!`, 'bell'); }
    fillQueue(G);
  }
}

// ───────────────────────── shifts & turns
function startShift(G) {
  G.shift++; G.round = 1; G.bellRung = false;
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
  G.players.forEach(p => { p.assigned = false; p.slotBonus = p.slotNext; p.slotNext = 0; p.shiftDeliveries = 0; if (p.ai) assignWorkers(G, p, aiMarkets(G, p), true); });
  G.phase = 'assign';
  checkAssigned(G);
}
function assignWorkers(G, p, markets, silent) {
  markets = Math.max(0, Math.min(p.total - 1, markets));
  p.workers = { cooks: p.total - markets, markets }; p.assigned = true;
  if (!silent) log(G, `${p.name}: ${p.workers.cooks} Cook${p.workers.cooks > 1 ? 's' : ''}, ${markets} Marketer${markets === 1 ? '' : 's'}.`, '', p.id);
  checkAssigned(G);
}
function checkAssigned(G) {
  if (G.phase === 'assign' && G.players.every(p => p.assigned)) { G.phase = 'turn'; G.turnPos = 0; beginTurn(G); }
}
function cur(G) { return G.players[G.order[G.turnPos]]; }

function beginTurn(G) {
  const p = cur(G);
  p.used = {}; p.claimed = false; p.actionsLeft = p.workers.cooks + p.extraNext; p.extraNext = 0;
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
    const wage = p.workers.cooks * CFG.WAGE_COOK + p.workers.markets * CFG.WAGE_MKT;
    if (p.money >= wage) { p.money -= wage; log(G, `${p.name} pays $${wage} in wages.`, '', p.id); }
    else { const short = wage - p.money; p.money = 0; p.unpaid += short; log(G, `${p.name} can't cover wages: $${short} short (−${short} VP).`, 'bad', p.id); }
    p.total += p.pendingHire; p.pendingHire = 0;
  }
  queueAdvance(G, 2);
  if (G.shift >= CFG.MAX_SHIFTS) { endGame(G, 'shifts'); return; }
  G.first = (G.first + 1) % G.players.length;
  startShift(G);
}

// ───────────────────────── cooking
function newDish(G, p, base) {
  const f = formOf(p, base);
  return { uid: G.uid++, rid: f.id, base: f.base, name: f.name, tier: f.tier, tags: f.tags, sig: false, steps: f.chain.map(code => ({ code, comp: null })) };
}
function checkCook(G, p, dish, isNew) {
  const no = reason => ({ ok: false, reason });
  if (G.phase !== 'turn' || cur(G) !== p) return no('Not your turn');
  const idx = dish.steps.findIndex(s => !s.comp);
  if (idx < 0) return no('Dish is complete');
  if (p.actionsLeft <= 0) return no('No Cook actions left');
  if (isNew && p.dishes.length >= CFG.MAXDISH) return no(`Max ${CFG.MAXDISH} dishes in progress`);
  // Rule: a new dish must match one of your reserved orders or an order in the shared queue (display).
  if (isNew && !dish.sig && !p.pq.some(c => c.id === dish.base) && !G.queue.some(c => c.id === dish.base)) return no('No reserved or open order for this dish');
  const code = dish.steps[idx].code;
  if (idx > 0 && dish.steps[idx - 1].comp.bake) return no('Still baking — ready next turn');
  if (idx === dish.steps.length - 1 && dish.steps.some(s => s.comp && s.comp.store === 'freezer')) return no('Thaw frozen components first');
  if (code[0] === '+') {
    const cost = G.fx.farmers ? 0 : 1;
    if (p.money < cost) return no('Need $1 for the ingredient');
    return { ok: true, idx, code, cost, st: null };
  }
  const st = CODE[code], lvl = p.st[st];
  if (lvl < 1) return no(`Build the ${SNAME[st]} station first`);
  if (!dish.sig) { const need = gate(st, dish.tier); if (lvl < need) return no(`Needs ${SNAME[st]} level ${need}`); }
  if ((p.used[st] || 0) >= lvl) return no(`${SNAME[st]} is busy (level ${lvl} = ${lvl} cook${lvl > 1 ? 's' : ''}/turn)`);
  return { ok: true, idx, code, cost: 0, st };
}
function cook(G, p, dish) {
  const isNew = !p.dishes.includes(dish);
  const c = checkCook(G, p, dish, isNew);
  if (!c.ok) return c;
  p.actionsLeft--; if (c.st) p.used[c.st] = (p.used[c.st] || 0) + 1;
  p.money -= c.cost;
  const sh = shelfFor(dish, c.code);
  dish.steps[c.idx].comp = { fresh: sh, max: sh, store: null, bake: c.code === 'O', tick: 0 };
  if (isNew) p.dishes.push(dish);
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
  if (where === null) { if (c.store === 'freezer') return 'Thaw costs a Cook action'; c.store = null; return null; }
  if (c.bake) return 'Still baking';
  if (c.store === 'freezer' && where !== 'freezer') return 'Thaw costs a Cook action'; // no free freezer→fridge→out route around thaw()
  if (where === 'fridge') { if (!p.fridge) return 'Buy a Fridge first'; if (stored(p, 'fridge') >= CFG.FRIDGE_SLOTS && c.store !== 'fridge') return 'Fridge is full'; }
  if (where === 'freezer') { if (!p.freezer) return 'Buy a Freezer first'; if (stored(p, 'freezer') >= CFG.FREEZER_SLOTS && c.store !== 'freezer') return 'Freezer is full'; }
  c.store = where; c.tick = 0; return null;
}
function thaw(G, p, dish, idx) {
  if (G.phase !== 'turn' || cur(G) !== p) return 'Not your turn';
  const c = dish.steps[idx].comp; if (!c || c.store !== 'freezer') return 'Not frozen';
  if (p.actionsLeft <= 0) return 'No Cook actions left';
  p.actionsLeft--; c.store = null; log(G, `${p.name} thaws a component of ${dish.name}.`, 'cook', p.id); return null;
}

// ───────────────────────── kitchen actions
function buildInfo(p, target) {
  if (target === 'fridge') return p.fridge ? { ok: false, reason: 'Already built' } : { ok: true, cost: CFG.FRIDGE_COST };
  if (target === 'freezer') return p.freezer ? { ok: false, reason: 'Already built' } : { ok: true, cost: CFG.FREEZER_COST };
  if (target === 'hire') return p.total + p.pendingHire >= CFG.MAX_WORKERS ? { ok: false, reason: `Max ${CFG.MAX_WORKERS} workers` } : { ok: true, cost: CFG.HIRE_COST };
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
  else if (target === 'hire') { p.pendingHire++; log(G, `${p.name} hires a new worker (starts next Shift).`, 'build', p.id); }
  else { p.st[target] = b.level; log(G, `${p.name} ${b.level === 1 ? 'builds' : 'upgrades'} ${SNAME[target]} to level ${b.level}.`, 'build', p.id);
    if (b.level === 3) claimEvent(G, p, 'scout'); }
  return null;
}

// ───────────────────────── orders
function reserve(G, p, qi) {
  if (G.phase !== 'turn' || cur(G) !== p) return 'Not your turn';
  const card = G.queue[qi]; if (!card) return 'No such order';
  if (p.workers.markets < 1) return 'Needs a Marketer';
  if (p.claimed) return 'Already reserved an order this turn';
  if (p.pq.length >= depth(p)) return `Personal queue full (${depth(p)})`;
  if (R[card.id].tier === 3 && p.workers.markets < 3) return 'Reserving Tier-3 needs 3 Marketers';
  p.claimed = true; p.pq.push(card); queueRemove(G, qi);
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
  p.money += money; p.orderVP += vp; p.delivered++; p.shiftDeliveries++;
  p.servedList.push({ uid: dish.uid, rid: form.id, base: rec.id, name: form.name, tier: rec.tier, tags: form.tags, money, vp, shift: G.shift }); // display only
  // combos fire off the Served Log as it stood before this dish; scaling counts this dish too
  const before = Object.assign({}, p.served);
  form.tags.forEach(t => p.served[t] = (p.served[t] || 0) + 1);
  const c = rec.combo;
  if (c && !form.evolved) {
    if (c.t === 'evo' && (before[c.trig] || 0) > 0 && !p.evolved[rec.id]) { p.evolved[rec.id] = c.to; notes.push(`Menu upgraded → ${R[c.to].name}!`); }
    if (c.t === 'one' && !p.once[rec.id] && (before[c.cond] || 0) > 0) { p.once[rec.id] = true; p.money += c.money; p.comboVP += c.vp; notes.push(`Combo: ${c.money ? '+$' + c.money : '+' + c.vp + ' VP'}`); }
    if (c.t === 'scale') { const b = Math.min(c.max, Math.floor((p.served[c.tag] || 0) / c.per)); if (b > 0) { p.comboVP += b; notes.push(`Combo: +${b} VP`); } }
    if (c.t === 'tempo') { if (c.fx === 'extra') p.extraNext++; else p.slotNext++; notes.push(c.fx === 'extra' ? 'Tempo: +1 action next turn' : 'Tempo: +1 queue slot next Shift'); }
  }
  log(G, `💰 ${p.name} serves ${dish.name}: +$${money}, +${vp} VP${notes.length ? ' (' + notes.join('; ') + ')' : ''}.`, 'good', p.id);
  if (rec.tier === 3) claimEvent(G, p, 'critic');
  if (form.tags.includes('COLD')) claimEvent(G, p, 'blogger');
  claimEvent(G, p, 'caterer');
  if (rec.bell && !G.bellRung) { G.bellRung = true; log(G, `🔔 ${p.name} serves a Dinner — the bell rings! The Shift ends after this round.`, 'bell', p.id); }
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
  if (p.dishes.length >= CFG.MAXDISH) return 'Too many dishes in progress';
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
function aiMarkets(G, p) { return p.total >= 5 ? 2 : 1; }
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

function aiStep(G, p) {
  if (G.phase !== 'turn' || cur(G) !== p) return null;
  // 1. serve whatever we can
  let bestServe = null;
  for (const d of p.ready) { const o = bestOrderFor(G, p, d.base); if (o && (!bestServe || o.v > bestServe.o.v)) bestServe = { d, o }; }
  if (bestServe) { const r = serve(G, p, bestServe.d.uid, bestServe.o.src, bestServe.o.idx); if (r.ok) return 'serve'; }
  // 2. reserve a good order we are about to cook
  if (p.workers.markets >= 1 && !p.claimed && p.pq.length < depth(p)) {
    let pick = null;
    G.queue.forEach((c, i) => {
      const rec = R[c.id]; if (rec.tier === 3 && p.workers.markets < 3) return;
      const have = p.ready.some(d => d.base === c.id) || p.dishes.some(d => d.base === c.id);
      const f = formOf(p, c.id);
      const feasible = f.chain.every(code => code[0] === '+' || (p.st[CODE[code]] >= Math.max(1, code === 'H' ? rec.tier : (code === 'O' || code === 'C') ? gate(CODE[code], rec.tier) : 1)));
      if (!have && !(feasible && rec.tier >= 2 && f.money + f.vp >= 9)) return;
      const v = f.money + 1.3 * f.vp + (have ? 6 : 0); if (!pick || v > pick.v) pick = { v, i };
    });
    if (pick && !(G.players.length > 1 && pick.v < 8)) { if (!reserve(G, p, pick.i)) return 'reserve'; }
  }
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
    if (p.dishes.length >= CFG.MAXDISH) break;
    const f = formOf(p, base);
    const mine = p.dishes.filter(d => d.base === base).length + p.ready.filter(d => d.base === base).length;
    if (ordersAvail(G, p, base) <= mine) continue;
    const o = bestOrderFor(G, p, base); if (!o) continue;
    const h = hypotheticalOk(G, p, base); if (!h.ok) continue;
    // full-chain feasibility: every station in the chain must be available at its gate level
    if (!f.chain.every(code => code[0] === '+' || (p.st[CODE[code]] >= (code === 'H' ? f.tier : (code === 'O' || code === 'C') ? gate(CODE[code], f.tier) : 1)))) continue;
    const steps = f.chain.length;
    if (queued + steps > p.actionsLeft + nextCooks) continue;
    if (G.fx.heatwave && (steps > p.actionsLeft || f.chain.includes('O'))) continue; // food spoils twice as fast: finish it now or not at all
    const extra = f.chain.filter(c => c[0] === '+').length;
    const stationLoad = {}; f.chain.forEach(code => { if (code[0] !== '+') { const s = CODE[code]; stationLoad[s] = (stationLoad[s] || 0) + 1; } });
    if (Object.entries(stationLoad).some(([s, n]) => n > p.st[s] * 2)) continue; // would take >2 turns on station capacity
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
      if ((mine > oppBest(G, p) + 2 || late) && p.workers.cooks >= 3 && p.actionsLeft >= 2 && p.dishes.length < CFG.MAXDISH) {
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
  if (!p.fridge && G.shift >= 2 && econ) tryBuild('fridge', 5.5);
  if (p.total + p.pendingHire < 5 && G.shift >= 2 && money >= 9) tryBuild('hire', 5);
  if (sigTarget && (econ || G.shift >= 4)) for (const [st, l] of Object.entries(sigTarget.req)) if (p.st[st] < l) tryBuild(st, 6.5 + (G.shift >= 4 ? 2 : 0));
  if (econ && G.shift >= 3) { if (p.st.heat < 3) tryBuild('heat', 4); if (p.st.oven >= 1 && p.st.oven < 2) tryBuild('oven', 3.5); }
  cands.sort((a, b) => b.sc - a.sc);
  for (const c of cands) { if (c.sc <= 0) break; const r = c.act(); if (r && r.ok) return 'act'; }
  // 4. free housekeeping: put expiring components in the fridge
  if (p.fridge && stored(p, 'fridge') < CFG.FRIDGE_SLOTS) {
    for (const d of p.dishes) for (let i = 0; i < d.steps.length; i++) { const c = d.steps[i].comp; if (c && !c.store && !c.bake && c.fresh <= (d.sig ? 2 : 1) && remainingSteps(d) > 0) { if (!storeComp(G, p, d, i, 'fridge')) return 'store'; } }
  }
  return null;
}

root.CO = { CFG, R, BASE, SIGS, EVENTS, CODE, SNAME, SICON, ING, newGame, assignWorkers, cur, beginTurn, endTurn, checkCook, cook, newDish, abandonDish, storeComp, thaw,
  buildInfo, build, reserve, serve, canServe, sigStatus, startSig, score, aiStep, aiMarkets, comboText, comboStatus, stepLabel, depth, wip, stored, formOf, gate, cap, shelfFor, endGame };
if (typeof module !== 'undefined') module.exports = root.CO;
})(typeof window !== 'undefined' ? window : globalThis);
