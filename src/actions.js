/* COOK OFF — player actions as plain, serialisable objects. DOM-free; browser (window.CO) and Node.
 * Every move a human makes goes through applyAction(G, pid, action). Online PvP sends these objects between
 * browsers and both apply them in the same order, so the two games stay identical (the engine's randomness is
 * seeded). Objects are referred to by stable ids (dish uid, queue index, card uid), never by reference.
 *
 *   { t: 'newdish', b: baseId, token? }   start a dish (first step), optionally with a 🎟️ token
 *   { t: 'cook', d: dishUid, token? }     cook a dish's next step
 *   { t: 'build', x: target }             station / fridge / freezer / hireCook / hireMarketer
 *   { t: 'store', d, i, w }               w = 'fridge' | 'freezer' | null (take out)
 *   { t: 'thaw', d, i }    { t: 'scrap', d }    { t: 'reserve', i }    { t: 'serve', src, i }
 *   { t: 'sig', id }       { t: 'end' }
 *   { t: 'refresh', i }    { t: 'refreshskip' }
 *   { t: 'peek', tier, order }   { t: 'draw', tier }   { t: 'place', i|null }   { t: 'take', u }   { t: 'deckskip' }
 */
(function (root) {
'use strict';
const CO = root.CO || (typeof require === 'function' ? require('./engine.js') : null);

function applyAction(G, pid, a) {
  const p = G.players[pid];
  if (!p || !a || typeof a.t !== 'string') return { err: 'Bad action' };
  if (G.over) return { err: 'The game is over' };
  if (G.phase !== 'turn' || CO.cur(G) !== p) return { err: 'Not your turn' };
  const dish = () => p.dishes.find(x => x.uid === a.d);
  const e = msg => (msg ? { err: msg } : { ok: true });
  switch (a.t) {
    case 'newdish': { if (!CO.R[a.b]) return { err: 'No such recipe' }; const r = CO.cook(G, p, CO.newDish(G, p, a.b), !!a.token); return r.ok ? { ok: true } : { err: r.reason }; }
    case 'cook': { const d = dish(); if (!d) return { err: 'No such dish' }; const r = CO.cook(G, p, d, !!a.token); return r.ok ? { ok: true } : { err: r.reason }; }
    case 'build': return e(CO.build(G, p, a.x));
    case 'store': { const d = dish(); if (!d) return { err: 'No such dish' }; return e(CO.storeComp(G, p, d, a.i, a.w || null)); }
    case 'thaw': { const d = dish(); if (!d) return { err: 'No such dish' }; return e(CO.thaw(G, p, d, a.i)); }
    case 'scrap': { const d = dish(); if (!d) return { err: 'No such dish' }; CO.abandonDish(G, p, d); return { ok: true }; }
    case 'reserve': return e(CO.reserve(G, p, a.i));
    case 'serve': {
      const card = a.src === 'pq' ? p.pq[a.i] : G.queue[a.i]; if (!card) return { err: 'No such order' };
      const d = p.ready.find(x => x.base === card.id); if (!d) return { err: 'No plated dish for that order' };
      const r = CO.serve(G, p, d.uid, a.src, a.i); return r.err ? { err: r.err } : { ok: true, res: r };
    }
    case 'sig': return e(CO.startSig(G, p, a.id));
    case 'end': CO.endTurn(G); return { ok: true };
    case 'refresh': return e(CO.refreshOrder(G, p, a.i));
    case 'refreshskip': CO.skipRefresh(G, p); return { ok: true };
    case 'peek': return e(CO.resolvePeek(G, p, a.tier, a.order));
    case 'draw': return e(CO.drawForPlace(G, p, a.tier));
    case 'place': return e(CO.placeDrawn(G, p, a.i == null ? null : a.i));
    case 'take': return e(CO.takeFromDiscard(G, p, a.u));
    case 'deckskip': CO.skipPending(G, p); return { ok: true };
  }
  return { err: 'Unknown action ' + a.t };
}

// Short checksum of the game state, sent with every online move so a desync is caught immediately.
function stateHash(G) {
  const parts = [G.shift, G.round, G.turnPos, G.uid, G.over ? 1 : 0, G.queue.map(c => c.uid).join('.'), G.discard.length,
    ...G.players.map(p => [p.money, p.orderVP, p.comboVP, p.eventVP, p.delivered, p.spoiled, p.actionsLeft, p.tokens.length,
      p.dishes.map(d => d.uid + ':' + d.steps.map(s => s.comp ? s.comp.fresh + (s.comp.store || '') : '-').join('')).join('|'),
      p.ready.map(d => d.uid).join('.'), p.pq.map(c => c.uid).join('.'), p.workers.cooks, p.workers.markets].join(','))].join(';');
  let h = 5381; for (let i = 0; i < parts.length; i++) h = ((h * 33) ^ parts.charCodeAt(i)) >>> 0;
  return h.toString(36);
}

Object.assign(CO, { applyAction, stateHash });
if (typeof module !== 'undefined') module.exports = CO;
})(typeof window !== 'undefined' ? window : globalThis);
