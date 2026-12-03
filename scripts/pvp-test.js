// PvP lockstep test (no network): two players make random legal moves of every kind; each move is applied to
// game A, then "sent" to game B, and the state checksums must match after every move. Finally the full move
// log is replayed into a fresh game C (what a re-joining guest does). Exits 1 on any mismatch.
// Usage: node scripts/pvp-test.js [games=60]
const CO = require('../src/actions.js');
const N = +process.argv[2] || 60;
let moves = 0, failures = 0, finished = 0;
function rnd(seed) { let a = seed >>> 0; return () => { a = (a + 0x6D2B79F5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
function candidates(G, p, r) {
  const pick = a => a[Math.floor(r() * a.length)];
  const out = [];
  if (p.refreshes > 0) return [{ t: 'refresh', i: Math.floor(r() * G.queue.length) }, { t: 'refreshskip' }];
  const pe = p.pending[0];
  if (pe) {
    if (pe.kind === 'peek') { const tier = 1 + Math.floor(r() * 3), o = CO.deckTop(G, tier, pe.n); for (let i = o.length - 1; i > 0; i--) { const j = Math.floor(r() * (i + 1)); [o[i], o[j]] = [o[j], o[i]]; } return [{ t: 'peek', tier, order: o }, { t: 'deckskip' }]; }
    if (pe.kind === 'draw') return p.drawn ? [{ t: 'place', i: r() < 0.3 ? null : Math.floor(r() * G.queue.length) }] : [{ t: 'draw', tier: 1 + Math.floor(r() * 3) }, { t: 'deckskip' }];
    if (pe.kind === 'discard') return G.discard.length ? [{ t: 'take', u: pick(G.discard).uid }, { t: 'deckskip' }] : [{ t: 'deckskip' }];
  }
  G.queue.forEach((c, i) => { if (p.ready.some(d => d.base === c.id)) out.push({ t: 'serve', src: 'queue', i }, { t: 'serve', src: 'queue', i }); });
  p.pq.forEach((c, i) => { if (p.ready.some(d => d.base === c.id)) out.push({ t: 'serve', src: 'pq', i }, { t: 'serve', src: 'pq', i }); });
  for (const d of p.dishes) { out.push({ t: 'cook', d: d.uid }, { t: 'cook', d: d.uid }); if (p.tokens.length) out.push({ t: 'cook', d: d.uid, token: true });
    d.steps.forEach((s, i) => { if (s.comp) out.push({ t: 'store', d: d.uid, i, w: pick(['fridge', 'freezer', null]) }, { t: 'thaw', d: d.uid, i }); }); }
  if (p.dishes.length && r() < 0.05) out.push({ t: 'scrap', d: pick(p.dishes).uid });
  const bases = G.queue.map(c => c.id).concat(p.pq.map(c => c.id));
  for (let k = 0; k < 3 && bases.length; k++) out.push({ t: 'newdish', b: pick(bases), token: p.tokens.length > 0 && r() < 0.3 });
  out.push({ t: 'reserve', i: Math.floor(r() * G.queue.length) });
  out.push({ t: 'build', x: pick(['prep', 'heat', 'pass', 'oven', 'cold', 'fridge', 'freezer', 'hireCook', 'hireMarketer']) });
  G.sigs.forEach(s => out.push({ t: 'sig', id: s.id }));
  out.push({ t: 'end' });
  return out;
}
for (let s = 1; s <= N; s++) {
  const r = rnd(s * 7919);
  const opts = { seed: 1000 + s, players: [{ name: 'Host' }, { name: 'Guest' }], first: s % 2 };
  const A = CO.newGame(opts), B = CO.newGame(opts), log = [];
  let guard = 0;
  while (!A.over && guard++ < 6000) {
    const pid = A.players.indexOf(CO.cur(A));
    const cands = candidates(A, A.players[pid], r);
    const a = JSON.parse(JSON.stringify(cands[Math.floor(r() * cands.length)])); // as if sent over the wire
    const ra = CO.applyAction(A, pid, a);
    if (!ra.ok) continue; // the host rejects illegal moves; nothing is sent
    log.push({ pid, a }); moves++;
    const rb = CO.applyAction(B, pid, JSON.parse(JSON.stringify(a)));
    if (!rb.ok || CO.stateHash(A) !== CO.stateHash(B)) { failures++; console.log(`seed ${s}: desync after move ${log.length} ${JSON.stringify(a)}: ${rb.err || 'hash differs'}`); break; }
  }
  if (A.over) finished++;
  const C = CO.newGame(opts);
  for (const m of log) CO.applyAction(C, m.pid, m.a);
  if (CO.stateHash(C) !== CO.stateHash(A)) { failures++; console.log(`seed ${s}: replay of ${log.length} moves does not reproduce the game`); }
}
console.log(JSON.stringify({ games: N, finished, moves, failures }));
if (failures) process.exit(1);
