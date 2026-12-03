/* COOK OFF — UI */
(function () {
'use strict';
const CO = window.CO, R = CO.R, CFG = CO.CFG;
const $ = s => document.querySelector(s);
const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
let G = null, ui = { modal: null, aiRunning: false, toastT: null, lastSpoiled: 0, setup: { ai: 1, name: 'Chef', mode: 'ai', code: '' }, me: 0, net: null };
const NET = window.COOKOFF_NET;
const AINAMES = ['Chef Marco', 'Chef Priya', 'Chef Yuki'];
const H = () => G.players[ui.me];

// ───────── small renderers
const tag = t => `<span class="tag t-${t}">${CO.cap(t)}</span>`;
const stepChip = c => `<span class="stp">${c[0] === '+' ? '＋' + c.slice(1) : CO.SICON[CO.CODE[c]] + ' ' + CO.SNAME[CO.CODE[c]]}</span>`;
const chain = ch => `<span class="chain">${ch.map(stepChip).join('<i>→</i>')}</span>`;
const pips = (n, on, used) => `<span class="pips">${Array.from({ length: n }, (_, i) => `<span class="pip ${i < used ? 'used' : (i < on ? 'on' : '')}"></span>`).join('')}</span>`;

const CST_ICON = { done: '✓', active: '✓', ready: '◷', pending: '○', always: '↻', off: '–' };
const CST_TIP = { done: 'Combo done for you', active: 'Combo is active: it pays out when you serve this', ready: 'Condition met: it fires the next time you serve this',
  pending: 'Not triggered yet', always: 'Tempo combos trigger on every serve', off: 'No combo applies' };
function comboChip(base) {
  if (!G) return '';
  const st = CO.comboStatus(G, H(), base);
  if (!st.text) return '';
  const miss = st.missing ? `<span class="cst miss" data-tip="This part of the printed combo isn't in this web build yet: ${esc(st.missing)}">⚠ Not in this build yet${st.state === 'off' ? '' : ': ' + esc(st.missing)}</span>` : '';
  return st.state === 'off' && st.missing ? miss : `<span class="cst ${st.state}" data-tip="${esc(CST_TIP[st.state])}">${CST_ICON[st.state]} ${esc(st.text)}</span>${miss}`;
}
// Card illustration from window.CO_ART (inlined by the build); '' if a card has none
function art(id, cls) {
  const A = window.CO_ART || {}, r = R[id], src = A[id] || (r && A[r.base]);
  return src ? `<img class="art ${cls || ''}" src="${src}" alt="" draggable="false">` : '';
}
function miniCard(id, extra, cls) {
  const r = R[id];
  return `<div class="mi t${r.tier} ${cls || ''}"><div class="row" style="justify-content:space-between;flex-wrap:nowrap">${art(id, 'mi-art')}<span class="nm" style="flex:1">${esc(r.name)}</span><span>T${r.tier}${r.bell ? ' 🔔' : ''}</span></div>
    <div class="tags">${r.tags.map(tag).join('')}</div><div><b>$${r.money} · ⭐${r.vp}</b></div>${extra || ''}</div>`;
}
function orderCard(card, i, src) {
  const r = R[card.id], me = H(), mine = CO.formOf(me, card.id);
  const dish = me.ready.find(d => d.base === card.id);
  const myTurn = G.phase === 'turn' && CO.cur(G) === me;
  let acts = '';
  if (dish) {
    const why = myTurn ? CO.canServe(G, me, dish, src, i) : 'Not your turn';
    const tv = mine.vp + (r.tier === 1 ? 1 : 0);
    acts += `<button class="btn sm sage ${why ? 'dis' : ''}" data-act="serve" data-src="${src}" data-i="${i}" data-why="${esc(why || '')}" data-tip="Serve your plated ${esc(dish.name)} to this order: about $${mine.money} and ⭐${tv}, plus any combo.">Serve ${esc(dish.name)}</button>`;
  }
  if (src === 'queue') {
    let why = !myTurn ? 'Not your turn' : me.workers.markets < 1 ? 'Reserving needs a Marketer' : me.claimed ? 'Already reserved this turn' : me.pq.length >= CO.depth(me) ? `Reserved queue full (${CO.depth(me)})` : (r.tier === 3 && me.workers.markets < 3) ? 'Tier-3 needs 3 Marketers' : '';
    acts += `<button class="btn sm ${why ? 'dis' : ''}" data-act="reserve" data-i="${i}" data-why="${esc(why)}" data-tip="Move this order into your reserved queue so other chefs can't take it. One reserve per turn; needs a Marketer.">Reserve</button>`;
  }
  const old = src === 'queue' && i >= CFG.QSIZE - 2;
  return `<div class="ord t${r.tier} ${r.bell ? 'bell' : ''} ${old ? 'old' : ''}" data-card="${card.id}">
    ${old ? '<span class="leaving">leaving</span>' : ''}
    <div class="meta"><span>TIER ${r.tier}</span><span>${r.bell ? '🔔 DINNER' : ''}</span></div>
    ${art(card.id, 'ord-art')}
    <div class="nm">${esc(r.name)}</div>
    <div class="tags">${r.tags.map(tag).join('')}</div>
    ${chain(r.chain)}
    <div class="rew"><span>$${r.money}</span><span>⭐${r.vp}</span></div>
    <div class="cmb">${esc(CO.comboText(r.combo, r))}${comboChip(card.id)}${mine.evolved ? `<br><b>Yours: ${esc(mine.name)} $${mine.money}/${mine.vp}</b>` : ''}</div>
    <div class="acts">${acts}</div></div>`;
}

function dishHTML(d) {
  const me = H(), myTurn = G.phase === 'turn' && CO.cur(G) === me;
  const nextIdx = d.steps.findIndex(s => !s.comp);
  let ordNote = '';
  if (!d.sig) {
    const inQ = G.queue.some(c => c.id === d.base) && me.workers.markets >= 1, inPq = me.pq.some(c => c.id === d.base);
    ordNote = (inQ || inPq) ? `<span class="ordtag ok">${inPq ? 'reserved ✓' : 'order open ✓'}</span>` : `<span class="ordtag no">no open order</span>`;
  } else ordNote = '<span class="ordtag ok">⭐ Signature</span>';
  const steps = d.steps.map((s, i) => {
    const ic = s.code[0] === '+' ? '＋' : CO.SICON[CO.CODE[s.code]];
    const lbl = CO.stepLabel(s.code);
    if (s.comp) {
      const c = s.comp, cls = c.fresh <= 1 ? 'low' : c.fresh === 2 ? 'mid' : '';
      const fr = `<span class="fresh ${cls}">${Array.from({ length: c.max }, (_, k) => `<b class="${k < c.fresh ? 'on' : ''}"></b>`).join('')}</span>`;
      let ctl = '';
      if (c.bake) ctl = '<span class="mini">♨ baking</span>';
      else if (c.store === 'freezer') ctl = `<button class="mini" data-act="thaw" data-d="${d.uid}" data-i="${i}" data-tip="Thaw this component (free) so the dish can be finished.">❄️ thaw</button>`;
      else if (c.store === 'fridge') ctl = `<button class="mini" data-act="store" data-d="${d.uid}" data-i="${i}" data-w="out" data-tip="Take this component out of the Fridge (free).">🧊 in fridge ✕</button>`;
      else {
        if (me.fridge) ctl += `<button class="mini" data-act="store" data-d="${d.uid}" data-i="${i}" data-w="fridge" data-tip="Put in the Fridge (free): ages half as fast.">🧊</button>`;
        if (me.freezer) ctl += `<button class="mini" data-act="store" data-d="${d.uid}" data-i="${i}" data-w="freezer" data-tip="Put in the Freezer (free): stops ageing. Thaw it (free) before the dish's last step.">❄️</button>`;
      }
      return `<div class="step done"><span>${ic}</span><span class="lbl">${esc(lbl)}</span>${fr}${ctl}</div>`;
    }
    if (i === nextIdx) {
      const chk = CO.checkCook(G, me, d, false);
      const why = !myTurn ? 'Not your turn' : (chk.ok ? '' : chk.reason);
      return `<div class="step next"><span>${ic}</span><span class="lbl">${esc(lbl)}</span><button class="btn sm ${why ? 'dis' : 'pri'}" data-act="cook" data-d="${d.uid}" data-why="${esc(why)}" data-tip="Spend 1 Cook action on the ${esc(lbl)} step${chk.cost ? ' (the extra ingredient costs $' + chk.cost + ')' : ''}.">Cook${chk.cost ? ' $' + chk.cost : ''}</button>${tokenBtn(d, false)}</div>`;
    }
    return `<div class="step"><span>${ic}</span><span class="lbl">${esc(lbl)}</span></div>`;
  }).join('');
  const worked = myTurn && d.workedTurn === G.turnNo;
  return `<div class="dish ${d.sig ? 'sig' : ''} ${worked ? 'worked' : ''}" data-card="${d.sig ? d.sigId : d.rid}">${worked ? '<span class="workedtag" data-tip="One cook per dish per turn: this dish can be worked again next turn.">✓ worked this turn</span>' : ''}<div class="hd">${d.sig ? '' : art(d.rid, 'dish-art')}<div style="flex:1"><div class="nm">${esc(d.name)}</div><div class="tags">${d.tags.map(tag).join('')}</div></div>${ordNote}</div>
    <div class="steps">${steps}</div>
    <div style="text-align:right;margin-top:5px"><button class="mini" data-act="scrap" data-d="${d.uid}" data-tip="Throw this dish away. Each cooked component counts as waste (−1 VP). Tap twice to confirm.">scrap dish</button></div></div>`;
}

function stationTile(st) {
  const me = H(), lvl = me.st[st], b = CO.buildInfo(me, st), myTurn = G.phase === 'turn' && CO.cur(G) === me;
  const why = !myTurn ? 'Not your turn' : !b.ok ? b.reason : me.actionsLeft < 1 ? 'No Cook actions left' : me.money < b.cost ? `Need $${b.cost}` : '';
  const used = me.used[st] || 0;
  return `<div class="stn ${lvl ? '' : 'off'}"><div class="ic">${CO.SICON[st]}</div><div class="nm">${CO.SNAME[st]}</div>
    <div class="lv">${[1, 2, 3].map(l => `<b class="${l <= lvl ? 'on' : ''}"></b>`).join('')}</div>
    <div class="use">${lvl ? `${used}/${lvl} used` : 'not built'}</div>
    ${b.ok ? `<button class="btn sm ${why ? 'dis' : ''}" style="margin-top:4px" data-act="build" data-t="${st}" data-why="${esc(why)}" data-tip="${lvl ? 'Upgrade' : 'Build'} ${CO.SNAME[st]} to level ${b.level} for $${b.cost} (1 Cook action). Level = how many cooks can use it per turn${st === 'heat' ? '; some cards print a gate such as Heat L3' : ''}.">${lvl ? '⬆ L' + b.level : 'Build'} $${b.cost}</button>` : ''}</div>`;
}
const EXTRA_TIPS = {
  fridge: c => `Buy a Fridge for $${c} (1 Cook action): ${CFG.FRIDGE_SLOTS} slots where components age at half speed. Also counts for Signatures.`,
  freezer: c => `Buy a Freezer for $${c} (1 Cook action): ${CFG.FREEZER_SLOTS} slots where components stop ageing. Thawing is free.`,
  hireCook: c => `Hire a Cook for $${c} (1 Cook action). They start next Shift; wages $${CFG.WAGE_COOK} per Shift.`,
  hireMarketer: c => `Hire a Marketer for $${c} (1 Cook action). Permanent: they start next Shift and stay a Marketer; wages $${CFG.WAGE_MKT} per Shift.`,
};
function extraTile(kind, icon, name, sub, built, cost) {
  const me = H(), myTurn = G.phase === 'turn' && CO.cur(G) === me;
  const b = CO.buildInfo(me, kind);
  const why = !myTurn ? 'Not your turn' : !b.ok ? b.reason : me.actionsLeft < 1 ? 'No Cook actions left' : me.money < b.cost ? `Need $${b.cost}` : '';
  return `<div class="stn ${built ? '' : 'off'}"><div class="ic">${icon}</div><div class="nm">${name}</div><div class="use">${sub}</div>
    ${b.ok ? `<button class="btn sm ${why ? 'dis' : ''}" style="margin-top:4px" data-act="build" data-t="${kind}" data-why="${esc(why)}" data-tip="${esc(EXTRA_TIPS[kind](b.cost))}">${kind.startsWith('hire') ? 'Hire' : 'Buy'} $${b.cost}</button>` : ''}</div>`;
}

function sigCard(s) {
  const me = H(), miss = CO.sigStatus(G, me, s), myTurn = G.phase === 'turn' && CO.cur(G) === me;
  const reqs = Object.entries(s.req).map(([st, l]) => `<span class="req ${me.st[st] >= l ? 'ok' : 'no'}">${CO.SICON[st]} ${CO.SNAME[st]} L${l}</span>`).join('') + `<span class="req ${me.fridge || me.freezer ? 'ok' : 'no'}">🧊 Fridge/Freezer</span>`;
  const mine = me.dishes.some(d => d.sigId === s.id);
  let btn = '';
  if (s.claimedBy != null) btn = `<div class="muted"><b>Claimed by ${esc(G.players[s.claimedBy].name)}</b></div>`;
  else if (mine) btn = '<div class="muted"><b>You are cooking this!</b></div>';
  else { const why = !myTurn ? 'Not your turn' : me.sigDone ? 'One Signature per player' : me.dishes.some(d => d.sig) ? 'Already cooking a Signature' : miss.length ? 'Needs ' + miss.join(', ') : ''; btn = `<button class="btn sm ${why ? 'dis' : 'pri'}" data-act="sig" data-id="${s.id}" data-why="${esc(why)}" data-tip="Start cooking ${esc(s.name)}. Plating it ends the game at once, so start when you're ahead.">Start cooking</button>`; }
  return `<div class="sig ${s.claimedBy != null ? 'taken' : ''}" data-card="${s.id}"><div class="row" style="justify-content:space-between"><b>${esc(s.name)}</b><b>⭐${s.vp} · $${s.money}</b></div>
    <div class="muted" style="font-size:11px">${esc(s.arch)} archetype</div>${chain(s.chain)}<div>${reqs}</div><div style="margin-top:5px">${btn}</div></div>`;
}

function oppCard(p) {
  const sc = CO.score(G, p), act = G.phase === 'turn' && CO.cur(G) === p;
  return `<div class="opp ${act ? 'act' : ''}" data-player="${p.id}"><div class="l1"><span>${esc(p.name)} ${act ? '<span class="thinking">👨‍🍳</span>' : ''}</span><span>⭐${sc.total} · $${p.money} · 📈$${p.income}</span></div>
    <div class="l2">${Object.entries(p.st).filter(([, l]) => l).map(([s, l]) => CO.SICON[s] + l).join(' ')} ${p.fridge ? '🧊' : ''}${p.freezer ? '❄️' : ''} · ${p.workers.cooks}C/${p.workers.markets}M</div>
    <div class="l2">Served ${p.delivered} · T1 ${p.servedList.filter(s => s.tier === 1).length} · T2 ${p.servedList.filter(s => s.tier === 2).length} · T3 ${p.servedList.filter(s => s.tier === 3 && !s.sig).length}</div>
    <div class="l2">${p.dishes.length} cooking · ${p.ready.length} plated · ${p.pq.length} reserved${p.sigDone ? ' · ⭐ Signature' : (p.dishes.some(d => d.sig) ? ' · <b>cooking Signature!</b>' : '')}</div></div>`;
}

function reservedPanel() {
  const me = H(), slots = CO.depth(me), free = Math.max(0, slots - me.pq.length);
  const empty = Array.from({ length: free }, () => `<div class="ord slot"><span>Empty slot</span><small>${me.workers.markets < 1 ? 'Needs a Marketer' : 'Reserve from the queue'}</small></div>`).join('');
  return `<section class="panel"><h2>Reserved orders <span class="count">${me.pq.length}/${slots}</span><span class="r">Safe from other chefs</span></h2>
    <div class="rail">${me.pq.map((c, i) => orderCard(c, i, 'pq')).join('')}${empty}</div>
    <p class="hint">A Marketer can reserve one order per turn. Slots: 1 Marketer = 1, 2 = 2, 3+ = 3.</p></section>`;
}

// Served dishes, one stack per dish: repeats pile up behind the top card.
function servedParts(p) {
  const list = p.servedList || [], stacks = new Map();
  list.forEach((s, i) => { const st = stacks.get(s.rid) || { s, n: 0, money: 0, vp: 0, last: 0 }; st.n++; st.money += s.money; st.vp += s.vp; st.last = i; stacks.set(s.rid, st); });
  const ordered = [...stacks.values()].sort((a, b) => (!!b.s.sig - !!a.s.sig) || (b.s.tier - a.s.tier) || (b.last - a.last));
  const tiers = [1, 2, 3].map(t => `<span class="tc t${t}"><b>${list.filter(s => s.tier === t && !s.sig).length}</b>T${t}</span>`).join('');
  const tags = Object.entries(p.served).sort((a, b) => b[1] - a[1]).map(([t, n]) => `<span class="logtag">${tag(t)}<b>×${n}</b></span>`).join('');
  const upg = Object.entries(p.evolved).map(([b, e]) => `${esc(R[b].name)} → <b>${esc(R[e].name)}</b>`).join(', ');
  const cards = ordered.map(({ s, n, money, vp }) => `<div class="plate t${s.tier} ${s.sig ? 'sig' : ''} ${n > 1 ? 'stk' : ''} ${n > 2 ? 'stk3' : ''}" data-card="${s.rid}">
      ${n > 1 ? `<span class="cnt">×${n}</span>` : ''}
      ${s.sig ? '' : art(s.rid, 'plate-art')}
      <div class="meta">${s.sig ? '⭐ SIGNATURE' : 'TIER ' + s.tier}</div>
      <div class="nm">${esc(s.name)}</div>
      <div class="tags">${s.tags.map(tag).join('')}</div>
      <div class="earn"><span>$${money}</span><span>⭐${vp}</span></div></div>`).join('');
  return { list, tiers, tags, upg, cards };
}
function servedPanel(p) {
  const { list, tiers, tags, upg, cards } = servedParts(p);
  return `<section class="panel"><h2>Served dishes <span class="count">${list.length}</span><span class="r tiers">${tiers}</span></h2>
    ${list.length ? `<div class="plates">${cards}</div>` : '<div class="plates-empty">Dishes you serve stack up here.</div>'}
    ${tags ? `<div class="sublabel">Served log <span class="muted">· combos count these</span></div><div class="taglog">${tags}</div>` : ''}
    ${upg ? `<div class="upg">🔧 Menu upgrades: ${upg}</div>` : ''}</section>`;
}

// ───────── online PvP
function netBanner() {
  if (!ui.net) return '';
  const n = ui.net, opp = G.players[1 - ui.me];
  if (n.kind === 'disconnected') return `<div class="netbar bad" role="status">⚠️ ${esc(n.text)}${n.role === 'guest' ? ' <button class="btn sm" data-act="pvpreconnect">Reconnect</button>' : ''}</div>`;
  if (n.kind === 'desync') return `<div class="netbar bad" role="status">⚠️ ${esc(n.text)}</div>`;
  return `<div class="netbar" role="status">🌐 Online game <b>${esc(n.code || '')}</b> · you vs ${esc(opp ? opp.name : '…')}${n.pending ? ' · <span class="thinking">sending…</span>' : ''}</div>`;
}
// Every move goes through here. vs AI and host: apply now (host also sends it). Guest: ask the host, apply on its echo.
const doneCbs = {};
function doAction(a, onDone) {
  if (ui.net && ui.net.role === 'guest') {
    if (ui.net.kind !== 'connected') { toast('Not connected to the host'); return; }
    const id = NET.request(a); doneCbs[id] = onDone || null; ui.net.pending = (ui.net.pending || 0) + 1; render(); return;
  }
  const r = CO.applyAction(G, ui.me, a);
  if (!r.ok) { toast(r.err); return; }
  if (ui.net) NET.commit(ui.me, a, CO.stateHash(G));
  if (onDone) onDone(r);
  flow();
}
const netHandlers = {
  onStatus(kind, text) {
    if (!ui.net) return;
    if (kind === 'waiting') { ui.net.code = text; text = 'Waiting for your opponent to join…'; }
    Object.assign(ui.net, { kind, text });
    if (ui.net.kind === 'connected' && G) toast(text);
    if (!G) { ui.modal = 'lobby'; renderModal(); } else render();
  },
  onStart(st) { // both sides build the same game from the same seed, then replay any moves already made
    G = CO.newGame({ seed: st.seed, first: st.first, players: st.names.map(name => ({ name, ai: false })) });
    ui.me = st.me; Object.assign(ui.net, { kind: 'connected', text: '', code: NET.code, pending: 0 });
    for (const m of st.log) CO.applyAction(G, m.pid, m.a);
    ui.modal = null; ui.viewedOver = false; ui.lastSpoiled = H().spoiled; ui.aiRunning = false; ui.bellShift = G.lastBell ? G.lastBell.shift : 0; ui.bellPrev = null;
    flow();
  },
  onRequest(a, id) { // host: the guest's move
    const r = CO.applyAction(G, 1 - ui.me, a);
    if (!r.ok) { NET.reject(id, r.err); return; }
    NET.commit(1 - ui.me, a, CO.stateHash(G), id); flow();
  },
  onAct(pid, a, hash, id) { // guest: a move confirmed by the host (the host's own, or ours echoed back)
    const r = CO.applyAction(G, pid, a);
    if (pid === ui.me && id != null) { ui.net.pending = Math.max(0, (ui.net.pending || 1) - 1); const cb = doneCbs[id]; delete doneCbs[id]; if (r.ok && cb) cb(r); }
    if (!r.ok || CO.stateHash(G) !== hash) Object.assign(ui.net, { kind: 'desync', text: 'The two games have drifted apart. Reconnect to resync.' });
    flow();
  },
  onReject(id, err) { delete doneCbs[id]; ui.net.pending = Math.max(0, (ui.net.pending || 1) - 1); toast(err); render(); },
};
function leaveNet() { if (ui.net) { NET.leave(); ui.net = null; } ui.me = 0; }

// ───────── the Dinner bell
function bellTurnsLeft() {
  // players still to act this round (the current player included if mid-turn); with Slow Night the Shift runs to round minRounds
  const left = G.order.slice(G.turnPos).map(i => G.players[i].name);
  return left;
}
function bellSummary() {
  const b = G.lastBell || {};
  const who = b.aged ? `${esc(b.dish)} aged off the order queue — the rush has passed.` : b.pid != null ? `<b>${esc(G.players[b.pid].name)}</b> served a Dinner: ${esc(b.dish)}.` : '';
  const slow = G.round < G.minRounds ? ` (Slow Night: the Shift runs until the end of round ${G.minRounds}.)` : '';
  return { who, slow };
}
function bellBanner() {
  if (!G.bellRung || G.over) return '';
  const left = bellTurnsLeft(), { who, slow } = bellSummary();
  return `<div class="bellbar" role="status"><span class="bellicon">🔔</span><div><b>${G.round < G.minRounds ? 'Dinner bell rung' : 'Last round!'}</b> The Shift ends when this round finishes.${slow}
    <small>${who} Still to play this round: ${left.length ? left.map(esc).join(', ') : 'none'}.</small></div></div>`;
}
// "🎟️ Free" button: do this dish's next step with a token instead of a Cook action
function tokenBtn(d, isNew) {
  const me = H(); if (!me.tokens.length) return '';
  const myTurn = G.phase === 'turn' && CO.cur(G) === me;
  const chk = CO.checkCook(G, me, d, isNew, true), why = !myTurn ? 'Not your turn' : (chk.ok ? '' : chk.reason);
  return `<button class="btn sm ${why ? 'dis' : 'sage'}" data-act="${isNew ? 'newdishtoken' : 'cooktoken'}" ${isNew ? `data-b="${d.base}"` : `data-d="${d.uid}"`} data-why="${esc(why)}" data-tip="Use a 🎟️ token instead of a Cook action: this step is done for free (no Cook, no station slot, no ingredient cost). Still counts as this dish's cook this turn.">🎟️ Free</button>`;
}
function tokenPill(p) {
  if (!p.tokens.length) return '';
  return `<span class="pill" data-tip="Free-step tokens: each one does the next step of any dish you choose instead of a Cook action (use the 🎟️ Free button on a dish).">🎟️ ${p.tokens.length} free step${p.tokens.length === 1 ? '' : 's'}</span>`;
}

// ───────── main render
function render() {
  if (!G) return;
  const me = H(), cp = G.phase === 'turn' ? CO.cur(G) : null, myTurn = cp === me;
  const sc = CO.score(G, me);
  const evs = G.events.map(e => `<div class="ev ${e.kind} ${e.claimedBy != null ? 'done' : ''}"><b>${e.kind === 'claim' ? '🎯' : '🌦️'} ${esc(e.name)}${e.claimedBy != null ? ' — ' + esc(G.players[e.claimedBy].name) : ''}</b>${esc(e.text)}</div>`).join('');
  const readyHTML = me.ready.length ? me.ready.map(d => { const has = G.queue.some(c => c.id === d.base) || me.pq.some(c => c.id === d.base); return `<span class="rdy ${has ? '' : 'nomatch'}">🍽️ ${esc(d.name)}${has ? '' : ' (no order)'}</span>`; }).join('') : '<span class="muted">Nothing plated yet.</span>';
  $('#app').innerHTML = `<div class="checker"></div><div class="wrap">
  <div class="top"><div class="logo">COOK OFF<small>THE CHEF'S GAME</small></div>
    <span class="pill">Shift ${G.shift}/${CFG.MAX_SHIFTS}</span><span class="pill">Round ${G.round}</span>
    <span class="pill ${G.bellRung ? 'bell' : ''}">${G.bellRung ? '🔔 LAST ROUND — Shift ends after this round' : CO.bellLocked(G) ? '🔕 Bell locked this round' : '🔔 Bell quiet'}</span>
    <span class="spacer"></span><button class="btn sm" data-act="rules">Rules</button><button class="btn sm" data-act="newgame">New game</button></div>
  ${netBanner()}
  ${bellBanner()}
  ${evs ? `<div class="events">${evs}</div>` : ''}
  <section class="panel"><h2>Order queue <span class="r">Newest ← → oldest (leaves soon)</span></h2>
    <div class="deckbar"><span class="pill" data-tip="Order deck: one pile per tier. New orders are drawn from these.">🂠 Deck · T1 ${G.piles[1].length} · T2 ${G.piles[2].length} · T3 ${G.piles[3].length}</span><button class="pill" data-act="discardview" data-tip="Orders that left the board unserved: aged off, refreshed away or swapped out.">🗑️ Discard ${G.discard.length}</button></div>
    <div class="rail">${G.queue.map((c, i) => orderCard(c, i, 'queue')).join('')}</div>
  </section>
  <div class="grid"><div class="col">
    <section class="panel steel"><h2>Your kitchen <span class="r">${esc(me.name)}</span></h2>
      <div class="kbar"><span class="money">💵 $${me.money}</span><span class="pill">⭐ ${sc.total} pts</span>
        <span class="pill" title="Cook actions left this turn">Cooks ${pips(me.workers.cooks, myTurn ? Math.min(me.actionsLeft, me.workers.cooks) : 0, myTurn ? Math.max(0, me.workers.cooks - me.actionsLeft) : 0)}${myTurn && me.actionsLeft > me.workers.cooks ? ' +' + (me.actionsLeft - me.workers.cooks) : ''}</span>
        <span class="pill">🧑‍💼 ${me.workers.markets} Marketer${me.workers.markets === 1 ? '' : 's'}</span><span class="pill">👥 ${me.total}${me.pendingHire ? ' (+' + me.pendingHire + ' next Shift)' : ''}</span><span class="pill" data-tip="Income: +$${CFG.INCOME_PER_SERVE} per Shift for every dish you've served, paid at Cleanup before wages.">📈 +$${me.income}/Shift</span>${tokenPill(me)}</div>
      <div class="scoreline">Orders ${sc.orders} · Combos ${sc.combos} · Events ${sc.events} · Money÷3 ${sc.money} · Waste ${sc.spoiled + sc.unsold + sc.wip + sc.unpaid}</div>
      <div class="stations">${['prep', 'heat', 'pass', 'oven', 'cold'].map(stationTile).join('')}
        ${extraTile('fridge', '🧊', 'Fridge', me.fridge ? `${CO.stored(me, 'fridge')}/${CFG.FRIDGE_SLOTS} slots · ages ½ speed` : 'not built', me.fridge)}
        ${extraTile('freezer', '❄️', 'Freezer', me.freezer ? `${CO.stored(me, 'freezer')}/${CFG.FREEZER_SLOTS} slots · no ageing` : 'not built', me.freezer)}
        ${extraTile('hireCook', '🧑‍🍳', 'Hire Cook', `${me.workers.cooks} Cooks${me.pendingCooks ? ' (+' + me.pendingCooks + ')' : ''} · ${me.total + me.pendingHire}/${CFG.MAX_WORKERS} staff`, true)}
        ${extraTile('hireMarketer', '🧑‍💼', 'Hire Marketer', `${me.workers.markets} Marketer${me.workers.markets === 1 ? '' : 's'}${me.pendingMarkets ? ' (+' + me.pendingMarkets + ')' : ''} · permanent`, true)}</div>
      <div class="sec"><div class="sechd"><h3>Dishes in progress <span class="count" data-tip="One dish in progress per Cook">${me.dishes.length}/${CO.maxDishes(me)}</span></h3><button class="btn sm pri ${myTurn ? '' : 'dis'}" data-act="menu" data-why="Not your turn">＋ Start a dish</button></div>
        <div class="dishes">${me.dishes.length ? me.dishes.map(dishHTML).join('') : '<div class="muted">Nothing cooking. Start a dish for one of your reserved orders or an order in the queue — each step is one Cook action, and unfinished components lose freshness every turn.</div>'}</div></div>
      <div class="sec"><div class="sechd"><h3>Plated &amp; ready to serve</h3></div><div class="ready">${readyHTML}</div></div>
    </section>
    ${reservedPanel()}
    ${servedPanel(me)}
  </div>
  <div class="col">
    <div class="panel"><h2>Signatures <span class="r">first claim ends the game</span></h2>${G.sigs.map(sigCard).join('')}</div>
    <div class="panel"><h2>Opponents</h2>${G.players.filter(p => p.id !== ui.me).map(oppCard).join('')}</div>
    <div class="panel"><h2>Kitchen log</h2><div class="log" id="log">${G.log.slice(-60).map(l => `<div class="${l.cls} ${l.pid === ui.me ? 'me' : ''}">${esc(l.msg)}</div>`).join('')}</div></div>
  </div></div></div>
  <div class="bar"><div class="info">${G.over ? 'Game over' : myTurn ? `Your turn — ${me.actionsLeft} Cook action${me.actionsLeft === 1 ? '' : 's'} left` : cp ? `<span class="thinking">👨‍🍳</span> ${esc(cp.name)} is cooking…` : ''}<small>${G.bellRung && !G.over ? '🔔 Last round of the Shift. ' : ''}${myTurn ? 'Cook, build, reserve, serve — then end your turn.' : 'Watch the log. You act when it\'s your turn.'}</small></div>
    <button class="btn pri ${myTurn ? '' : 'dis'}" data-act="end" data-why="Not your turn">End turn ▸</button></div>`;
  const lg = $('#log'); if (lg) lg.scrollTop = lg.scrollHeight;
  const lb = G.lastBell; // one popup per bell, even when the bell ended the Shift before we could render it ringing
  if (lb && !G.over && ui.bellShift !== lb.shift) { ui.bellShift = lb.shift; if (ui.modal !== 'over') { ui.bellPrev = ui.modal; ui.modal = 'bell'; } }
  hideTip(); addTips($('#app'));
  renderModal(); restoreTip(); pvCheck();
}

// ───────── modals
function renderModal() {
  const M = $('#modal');
  hideTip();
  if (!ui.modal) { M.innerHTML = ''; return; }
  let h = '';
  const me = G && H();
  if (ui.modal === 'setup') {
    h = `<div class="card"><h2>👨‍🍳 COOK OFF</h2><p class="muted">The Chef's Game — a web edition of rulebook v0.6. Run your kitchen, read the rush, plate your Signature.</p>
      <h3>Your name</h3><input type="text" id="nm" value="${esc(ui.setup.name)}" maxlength="14">
      <h3>Mode</h3><div class="seg"><button data-act="setmode" data-m="ai" class="${ui.setup.mode === 'ai' ? 'on' : ''}">vs AI</button><button data-act="setmode" data-m="pvp" class="${ui.setup.mode === 'pvp' ? 'on' : ''}">Online PvP</button></div>
      ${ui.setup.mode === 'ai' ? `<h3>AI opponents</h3><div class="seg" id="aiSeg">${[1, 2, 3].map(n => `<button data-act="setai" data-n="${n}" class="${ui.setup.ai === n ? 'on' : ''}">${n}</button>`).join('')}</div>
      <p class="muted" style="font-size:12px;margin-top:6px">1 AI = quick duel · 3 AIs = full 4-chef table (the rulebook's 3–4 players).</p>
      <div class="row" style="margin-top:14px"><button class="btn pri" data-act="start">Start cooking ▸</button><button class="btn" data-act="rules">How to play</button></div>`
      : `<p class="muted" style="font-size:12px;margin-top:6px">Play a friend on another device. One of you hosts and gets a 4-digit code; the other enters it to join.</p>
      <div class="pvpgrid"><div class="pvpbox"><h3>Host a game</h3><p class="muted" style="font-size:12px">You'll get a code to share.</p><button class="btn pri" data-act="pvphost">Host ▸</button></div>
        <div class="pvpbox"><h3>Join a game</h3><input type="text" id="pvpcode" inputmode="numeric" maxlength="4" placeholder="4-digit code" value="${esc(ui.setup.code)}" aria-label="Game code"><button class="btn pri" data-act="pvpjoin" style="margin-top:8px">Join ▸</button></div></div>
      <div class="row" style="margin-top:14px"><button class="btn" data-act="rules">How to play</button></div>`}</div>`;
  } else if (ui.modal === 'lobby') {
    const n = ui.net || {};
    h = `<div class="card lobby"><h2>${n.role === 'host' ? '🍳 Hosting a game' : '🔌 Joining a game'}</h2>
      ${n.role === 'host' && n.code ? `<p>Share this code with your opponent:</p><div class="bigcode" aria-label="Game code">${esc(n.code)}</div>` : ''}
      <p class="${n.kind === 'error' ? 'why' : 'muted'}">${n.kind === 'error' ? '⚠️ ' : n.kind === 'waiting' || n.kind === 'connecting' ? '<span class="thinking">⏳</span> ' : ''}${esc(n.text || '')}</p>
      <div class="row" style="justify-content:flex-end;margin-top:12px"><button class="btn" data-act="pvpcancel">${n.kind === 'error' ? 'Back' : 'Cancel'}</button></div></div>`;
  } else if (ui.modal === 'menu') {
    // Where could this dish go? Reserved orders first, then the shared queue, then everything else.
    const inProg = base => me.dishes.filter(d => d.base === base).length + me.ready.filter(d => d.base === base).length;
    const items = CO.BASE.map(id => CO.formOf(me, id)).map(f => {
      const base = f.base, d = CO.newDish(G, me, base), chk = CO.checkCook(G, me, d, true);
      const pq = me.pq.filter(c => c.id === base).length;
      const qi = G.queue.map((c, i) => c.id === base ? i : -1).filter(i => i >= 0);
      const walkIn = me.workers.markets >= 1;
      const src = pq ? 'pq' : (qi.length ? 'queue' : 'none');
      return { f, base, chk, pq, qi, walkIn, src, busy: inProg(base) };
    });
    const order = (a, b) => (b.chk.ok - a.chk.ok) || (b.f.tier - a.f.tier) || a.f.name.localeCompare(b.f.name);
    const srcBadge = it => {
      const parts = [];
      if (it.pq) parts.push(`<span class="src pq" data-tip="This dish fills ${it.pq > 1 ? it.pq + ' of your reserved orders' : 'one of your reserved orders'}. Only you can serve it.">📌 Reserved${it.pq > 1 ? ' ×' + it.pq : ''}</span>`);
      if (it.qi.length) {
        const slots = it.qi.map(i => i + 1).join(', '), leaving = it.qi.some(i => i >= CFG.QSIZE - 2);
        parts.push(it.walkIn
          ? `<span class="src q" data-tip="Open in the shared order queue (slot ${slots} of ${CFG.QSIZE}). Any chef can take it.${leaving ? ' It leaves the queue soon.' : ''}">🧾 Queue · slot ${slots}${leaving ? ' · leaving soon' : ''}</span>`
          : `<span class="src off" data-tip="It's in the shared queue (slot ${slots}), but serving or reserving it needs a Marketer.">🧾 Queue · slot ${slots} · needs a Marketer</span>`);
      }
      if (!parts.length) parts.push('<span class="src none" data-tip="No order for this dish right now. You could only serve it if one shows up.">No open order</span>');
      if (it.busy) parts.push(`<span class="src busy" data-tip="You already have this dish cooking or plated.">🍳 ${it.busy} already on the go</span>`);
      return `<div class="srcs">${parts.join('')}</div>`;
    };
    const card = it => { const { f, base, chk } = it; return `<div class="mi ${it.src}" data-card="${f.id}"><div class="row" style="justify-content:space-between;flex-wrap:nowrap">${art(f.id, 'mi-art')}<span class="nm" style="flex:1">${esc(f.name)}</span><span>T${f.tier}${R[base].bell ? ' 🔔' : ''}</span></div>
        ${srcBadge(it)}
        <div class="tags">${f.tags.map(tag).join('')}</div>${chain(f.chain)}<div><b>$${f.money} · ⭐${f.vp}</b></div>
        <div class="muted" style="font-size:10px">${esc(CO.comboText(R[base].combo, R[base]))}</div>${comboChip(base)}
        ${chk.ok ? '' : `<div class="why">${esc(chk.reason)}</div>`}
        <button class="btn sm ${chk.ok ? 'pri' : 'dis'}" data-act="newdish" data-b="${base}" data-why="${esc(chk.reason || '')}" data-tip="Start ${esc(f.name)}: cook its first step (1 Cook action).">Cook first step</button>${tokenBtn(CO.newDish(G, me, base), true)}</div>`; };
    const group = (title, note, list) => list.length ? `<h3 class="mgrp">${title} <span class="count">${list.length}</span><span class="muted">${note}</span></h3><div class="menu">${list.sort(order).map(card).join('')}</div>` : '';
    const rq = items.filter(i => i.src === 'pq'), qq = items.filter(i => i.src === 'queue'), nn = items.filter(i => i.src === 'none');
    h = `<div class="card wide"><div class="row" style="justify-content:space-between"><h2>Start a dish</h2><button class="btn sm" data-act="close">Close</button></div>
      <p class="muted" style="font-size:12px">You can only start a dish that is on one of your reserved orders or in the order queue. Starting it cooks its first step (1 Cook action). Each card shows which order it would fill. Evolved forms show your upgraded version.</p>
      ${group('📌 For your reserved orders', 'only you can serve these', rq)}
      ${rq.length ? '' : `<p class="mgrp-empty">No reserved orders${me.workers.markets < 1 ? ' (reserving needs a Marketer)' : ' yet. Reserve one from the order queue to keep it safe'}.</p>`}
      ${group('🧾 Open in the order queue', me.workers.markets >= 1 ? 'any chef can take these' : 'you need a Marketer to serve these', qq)}
      ${nn.length ? `<p class="mgrp-empty">${nn.length} other dish${nn.length === 1 ? '' : 'es'} can't be started: you may only start a dish that is on one of your reserved orders or in the order queue.</p>` : ''}</div>`;
  } else if (ui.modal === 'rules') {
    h = `<div class="card wide"><div class="row" style="justify-content:space-between"><h2>How to play</h2><button class="btn sm" data-act="close">Close</button></div>
      <p><b>Goal:</b> most points. Points = order VP + combo VP + event VP + Signature VP + (leftover $ ÷ 3) − 1 per spoiled, wasted or unsold component.</p>
      <h3>Your turn</h3><ul><li><b>Components age:</b> every unfinished component loses 1 freshness at the start of your turn. At 0 it spoils and that step must be redone.</li>
      <li><b>Staff:</b> you start with 3 Cooks and 1 Marketer. Hiring adds a Cook or a Marketer (joins next Shift). Marketers are permanent; Cooks are re-allotted to dishes every turn.</li>
      <li><b>Cook actions</b> (one per Cook): cook the next step of a dish, build/upgrade a station, buy a Fridge/Freezer, or hire. <b>One cook per dish per turn:</b> each dish can take at most one step per turn, and you can have one dish in progress per Cook. Station level = how many cooks can use it per turn. A card's <b>station gate</b> says what it needs: "start" means any built station; "Heat L3" needs Heat level 3.</li>
      <li><b>Starting a dish:</b> you may only start a dish that matches one of your reserved orders or an order in the shared queue.</li>
      <li><b>Marketers</b> reserve one order per turn into your safe queue and let you serve walk-in orders from the shared queue.</li>
      <li><b>Serve</b> a plated dish to a matching order for money + VP. Combos fire off your Served Log.</li>
      <li><b>Ingredients</b> are free, except extra "＋Dairy / ＋Meat…" steps which cost $1. Some combos give 🎟️ free-step tokens ("free Dairy next Dinner"…): a token does the next step of any dish you choose instead of a Cook action.</li></ul>
      <h3>Deck &amp; discard</h3><ul><li>New orders come from three tier piles (🂠). Orders that leave the board unserved go to the discard pile (🗑️). Some combos let you <b>peek</b> at and reorder a pile's top cards, <b>draw</b> a card and swap it onto the board, or <b>take</b> a recipe back from the discard into your reserved orders. Resolve them right after serving; unused ones are lost at the end of your turn.</li></ul>
      <h3>Shifts &amp; the bell</h3><ul><li>Serving a <b>Dinner 🔔</b> rings the bell. The Shift ends when the current round finishes. If a Dinner reaches the end of the queue it auto-rings.</li>
      <li><b>Cleanup:</b> extra spoilage, collect income (+$${CFG.INCOME_PER_SERVE} per Shift for every dish you've served so far), pay wages, queue refresh, new hires join, first player rotates.</li>
      <li>The bell can't ring in the game's first round, so everyone gets a first turn.</li></ul>
      <h3>Freshness &amp; storage</h3><ul><li>🧊 Fridge: components age at half speed. ❄️ Freezer: no ageing; thaw (free) before the dish's last step. ♨ Oven: load now, ready next turn.</li></ul>
      <h3>Combos &amp; evolution</h3><ul><li><b>Evolution:</b> serve the dish after its trigger category is in your log to permanently upgrade it. <b>One-shot</b>, <b>Scaling</b> and <b>Tempo</b> (T3 only) as printed on each card.</li></ul>
      <h3>The end</h3><ul><li>The first <b>Signature</b> plated ends the game instantly. Claim only when you're ahead! Each needs two high-level stations and cold storage.</li>
      <li>House rule for this web build: the game also ends after Shift ${CFG.MAX_SHIFTS}.</li></ul>
      <p class="muted" style="font-size:12px">Card set: the ${CO.BASE.length}-recipe catalogue. Combos marked ⚠ have printed effects this web build doesn't run yet. The queue also advances one slot each round so the Dinner backstop works.</p></div>`;
  } else if (ui.modal === 'bell') {
    const { who, slow } = bellSummary(), left = bellTurnsLeft(), ended = G.lastBell && G.lastBell.shift !== G.shift;
    h = ended ? `<div class="card bellcard"><div class="bigbell">🔔</div><h2>The Dinner bell rang!</h2>
      <p>${who}</p>
      <p><b>It rang at the end of a round, so Shift ${G.lastBell.shift} is over.</b> Cleanup is done: income collected, wages paid. Shift ${G.shift} starts now.</p>`
    : `<div class="card bellcard"><div class="bigbell">🔔</div><h2>The Dinner bell rings!</h2>
      <p>${who}</p>
      <p><b>Shift ${G.shift} ends when this round finishes.</b>${slow}</p>
      <p class="muted">Still to play this round: ${left.length ? left.map(esc).join(', ') : 'nobody'}. Plate and serve what you can; unfinished components age again at Cleanup, then wages are paid.</p>`;
    h += `
      <div class="row" style="justify-content:flex-end;margin-top:12px"><button class="btn pri" data-act="bellok">Got it ▸</button></div></div>`;
  } else if (ui.modal === 'deck') {
    const e = me.pending[0];
    if (!e) { ui.modal = null; M.innerHTML = ''; return; }
    const skip = `<button class="btn" data-act="deckskip" data-tip="Don't use this effect (it is lost).">Skip</button>`;
    const tierBtns = (act, cur) => [1, 2, 3].map(t => `<button class="${cur === t ? 'on' : ''}" data-act="${act}" data-t="${t}">Tier ${t} <small>(${G.piles[t].length})</small></button>`).join('');
    if (e.kind === 'peek') {
      const t = ui.peekTier || 2;
      if (!ui.peekOrder || ui.peekOrderTier !== t) { ui.peekOrder = CO.deckTop(G, t, e.n); ui.peekOrderTier = t; }
      h = `<div class="card wide"><h2>🔍 Peek at the top ${e.n} orders</h2>
        <p class="muted" style="font-size:12px">Choose a pile, then put its top ${e.n} cards in the order you want. The first card is drawn next.</p>
        <div class="seg">${tierBtns('peektier', t)}</div>
        <div class="peeklist">${ui.peekOrder.map((id, i) => miniCard(id, `<div class="row"><span class="muted">${i === 0 ? 'top — drawn next' : '#' + (i + 1)}</span><span class="spacer"></span>
          <button class="mini" data-act="peekmove" data-i="${i}" data-d="-1" ${i === 0 ? 'disabled' : ''} aria-label="Move up">▲</button><button class="mini" data-act="peekmove" data-i="${i}" data-d="1" ${i === ui.peekOrder.length - 1 ? 'disabled' : ''} aria-label="Move down">▼</button></div>`)).join('')}</div>
        <div class="row" style="justify-content:flex-end;margin-top:12px">${skip}<button class="btn pri" data-act="peekdone">Done ✓</button></div></div>`;
    } else if (e.kind === 'draw') {
      if (!me.drawn) h = `<div class="card"><h2>🃏 Draw an order</h2><p class="muted" style="font-size:12px">Draw the top card of a pile. You can then swap it onto the board or discard it.</p>
        <div class="seg">${tierBtns('drawtier', 0)}</div><div class="row" style="justify-content:flex-end;margin-top:12px">${skip}</div></div>`;
      else h = `<div class="card wide"><h2>🃏 You drew ${esc(R[me.drawn.id].name)}</h2>
        <div style="max-width:260px">${miniCard(me.drawn.id, '', 'hot')}</div>
        <p class="muted" style="font-size:12px;margin-top:10px">Swap it onto the board (the order it replaces goes to the discard), or discard it.</p>
        <div class="menu">${G.queue.map((c, i) => miniCard(c.id, `<button class="btn sm pri" data-act="placedrawn" data-i="${i}">Swap in here</button>`)).join('')}</div>
        <div class="row" style="justify-content:flex-end;margin-top:12px"><button class="btn" data-act="placedrawn" data-i="">Discard it</button></div></div>`;
    } else if (e.kind === 'discard') {
      const list = G.discard.slice().reverse();
      h = `<div class="card wide"><h2>♻️ Take a recipe from the discard</h2>
        <p class="muted" style="font-size:12px">Pick any discarded order. It goes into your reserved orders${me.pq.length >= CO.depth(me) ? ' (even though they are full)' : ''}.</p>
        ${list.length ? `<div class="menu">${list.map(c => miniCard(c.id, `<button class="btn sm pri" data-act="takediscard" data-u="${c.uid}">Take</button>`)).join('')}</div>` : '<p class="mgrp-empty">The discard pile is empty.</p>'}
        <div class="row" style="justify-content:flex-end;margin-top:12px">${skip}</div></div>`;
    }
  } else if (ui.modal === 'discardview') {
    const list = G.discard.slice().reverse();
    h = `<div class="card wide"><div class="row" style="justify-content:space-between"><h2>🗑️ Discard pile (${list.length})</h2><button class="btn sm" data-act="close">Close</button></div>
      <p class="muted" style="font-size:12px">Orders that left the board unserved, newest first. Some Tier-3 combos let you take one back.</p>
      ${list.length ? `<div class="menu">${list.map(c => miniCard(c.id)).join('')}</div>` : '<p class="mgrp-empty">Nothing discarded yet.</p>'}</div>`;
  } else if (ui.modal === 'refresh') {
    if (!(me.refreshes > 0)) { ui.modal = null; M.innerHTML = ''; return; }
    h = `<div class="card wide"><h2>♻️ Refresh an order</h2>
      <p class="muted" style="font-size:12px">Pick one public order to discard; a new order of the same tier takes its place. Use it now or lose it at the end of your turn.</p>
      <div class="menu">${G.queue.map((c, i) => { const r = R[c.id]; return `<div class="mi t${r.tier}"><div class="row" style="justify-content:space-between;flex-wrap:nowrap">${art(c.id, 'mi-art')}<span class="nm" style="flex:1">${esc(r.name)}</span><span>T${r.tier}${r.bell ? ' 🔔' : ''}</span></div>
        <div class="tags">${r.tags.map(tag).join('')}</div><div><b>$${r.money} · ⭐${r.vp}</b> <span class="muted">slot ${i + 1}${i >= CFG.QSIZE - 2 ? ' · leaving soon' : ''}</span></div>
        <button class="btn sm pri" data-act="refreshpick" data-i="${i}" data-tip="Discard ${esc(r.name)} and draw a new Tier-${r.tier} order in its place.">♻️ Replace</button></div>`; }).join('')}</div>
      <div class="row" style="justify-content:flex-end;margin-top:12px"><button class="btn" data-act="refreshskip" data-tip="Keep the board as it is (the refresh is lost).">Keep the board</button></div></div>`;
  } else if (ui.modal === 'over') {
    const res = G.result, win = res.rows[0].p;
    h = `<div class="card wide"><h2>${win.id === ui.me ? '🏆 You win!' : '🍽️ ' + esc(win.name) + ' wins'}</h2>
      <p>${res.reason === 'signature' ? `<b>${esc(G.players[res.by].name)}</b> plated a Signature and ended the game.` : `Shift ${CFG.MAX_SHIFTS} ended with no Signature claimed.`}</p>
      <table class="sc"><tr><th>Chef</th><th>Orders</th><th>Combos</th><th>Events</th><th>Sig</th><th>$÷3</th><th>Waste</th><th>Total</th></tr>
      ${res.rows.map((r, i) => `<tr class="${i === 0 ? 'win' : ''}"><td>${esc(r.p.name)}</td><td>${r.s.orders}</td><td>${r.s.combos}</td><td>${r.s.events}</td><td>${r.s.sig}</td><td>${r.s.money}</td><td>${r.s.spoiled + r.s.unsold + r.s.wip + r.s.unpaid}</td><td>${r.s.total}</td></tr>`).join('')}</table>
      <div class="row" style="justify-content:flex-end"><button class="btn" data-act="close">View table</button>${ui.net ? (ui.net.role === 'host' ? '<button class="btn pri" data-act="rematch">Rematch ▸</button><button class="btn" data-act="newgame">Leave</button>' : '<span class="muted">The host can start a rematch.</span><button class="btn" data-act="newgame">Leave</button>') : '<button class="btn pri" data-act="newgame">Play again</button>'}</div></div>`;
  }
  M.innerHTML = `<div class="modal">${h}</div>`;
  addTips(M); pvCheck();
}

// ───────── tooltips (hover / keyboard focus; touch keeps using toasts)
const TIPS = {
  rules: 'Rules summary', newgame: 'Abandon this game and set up a new one',
  setai: el => `Play against ${el.dataset.n} AI chef${el.dataset.n > 1 ? 's' : ''}`, start: 'Start the game',
  close: 'Close',
  menu: 'Pick a dish and cook its first step (1 Cook action)',
  end: "Finish your turn. Unused Cook actions are lost.",
};
function addTips(root) {
  root.querySelectorAll('[data-act]').forEach(el => {
    const g = TIPS[el.dataset.act];
    let t = el.dataset.tip || (typeof g === 'function' ? g(el) : g) || '';
    const why = el.classList.contains('dis') && el.dataset.why;
    if (why && why !== t) t = t ? `${t}\nNot now: ${why}` : why;
    if (!t) return;
    el.dataset.tipText = t;
    if (el.textContent.trim().length <= 2 && !el.getAttribute('aria-label')) el.setAttribute('aria-label', t);
  });
}
const tipEl = document.createElement('div'); tipEl.className = 'tip'; tipEl.setAttribute('role', 'tooltip');
let tipT = null, tipFor = null;
function showTip(el) {
  if (!document.body.contains(tipEl)) document.body.appendChild(tipEl);
  tipFor = el; tipEl.textContent = el.dataset.tipText; tipEl.style.display = 'block';
  const r = el.getBoundingClientRect(), w = tipEl.offsetWidth, h = tipEl.offsetHeight, m = 8;
  let x = Math.max(m, Math.min(window.innerWidth - w - m, r.left + r.width / 2 - w / 2));
  let y = r.top - h - m; if (y < m) y = r.bottom + m;
  tipEl.style.left = x + 'px'; tipEl.style.top = y + 'px';
}
function hideTip() { clearTimeout(tipT); tipT = null; tipFor = null; tipEl.style.display = 'none'; }
// Re-renders replace the hovered button, so put the tip back if the pointer is still over one.
let ptr = null;
function restoreTip() {
  if (!ptr) return;
  const t = document.elementFromPoint(ptr.x, ptr.y), el = t && t.closest('[data-tip-text]');
  if (el) showTip(el);
}
document.addEventListener('pointermove', e => { ptr = e.pointerType === 'touch' ? null : { x: e.clientX, y: e.clientY }; }, { passive: true });
document.addEventListener('pointerover', e => {
  if (e.pointerType === 'touch') return;
  const el = e.target.closest('[data-tip-text]'); if (el === tipFor) return;
  hideTip(); if (el) tipT = setTimeout(() => showTip(el), 250);
});
document.addEventListener('pointerout', e => { if (tipFor || tipT) { const to = e.relatedTarget && e.relatedTarget.closest && e.relatedTarget.closest('[data-tip-text]'); if (!to) hideTip(); } });
document.addEventListener('focusin', e => { const el = e.target.closest('[data-tip-text]'); if (el) showTip(el); });
document.addEventListener('focusout', hideTip);
window.addEventListener('scroll', e => { const t = e.target === document ? document.documentElement : e.target; if (tipFor && t.contains && t.contains(tipFor)) hideTip(); }, true); // ignore e.g. the log auto-scrolling

// ───────── big card preview (hover a recipe card for 1s; not on touch)
function whereOpen(base) {
  const me = H(), out = [];
  const pq = me.pq.filter(c => c.id === base).length;
  if (pq) out.push(`<span class="src pq">📌 Reserved${pq > 1 ? ' ×' + pq : ''}</span>`);
  const qi = G.queue.map((c, i) => c.id === base ? i + 1 : 0).filter(Boolean);
  if (qi.length) out.push(`<span class="src q">🧾 Queue · slot ${qi.join(', ')}</span>`);
  return out.length ? out.join('') : '<span class="src none">No open order</span>';
}
function playerPreviewHTML(pid) {
  const p = G.players[pid]; if (!p) return '';
  const { list, tiers, tags, upg, cards } = servedParts(p), sc = CO.score(G, p);
  return `<div class="pv-band"></div><div class="pv-body">
    <div class="pv-meta">SERVED DISHES · ⭐${sc.total} · $${p.money}</div>
    <div class="pv-nm">${esc(p.name)}</div>
    <div class="tiers">${tiers}<span class="count">${list.length} served</span></div>
    ${list.length ? `<div class="plates">${cards}</div>` : '<div class="plates-empty">Nothing served yet.</div>'}
    ${tags ? `<div class="pv-sec">Served log</div><div class="taglog">${tags}</div>` : ''}
    ${upg ? `<div class="upg">🔧 ${upg}</div>` : ''}
    <div class="pv-sec">Income</div><div class="l2">+$${p.income} per Shift</div><div class="pv-sec">Staff</div><div class="l2">${p.workers.cooks} Cooks · ${p.workers.markets} Marketer${p.workers.markets === 1 ? '' : 's'}${p.pendingHire ? ` (+${p.pendingHire} next Shift)` : ''}</div></div>`;
}
function previewHTML(id) {
  const me = H();
  const sig = G.sigs.find(x => x.id === id);
  if (sig) {
    const reqs = Object.entries(sig.req).map(([st, l]) => `<span class="req ${me.st[st] >= l ? 'ok' : 'no'}">${CO.SICON[st]} ${CO.SNAME[st]} L${l}</span>`).join('') + `<span class="req ${me.fridge || me.freezer ? 'ok' : 'no'}">🧊 Fridge/Freezer</span>`;
    return `<div class="pv-band sig"></div><div class="pv-body"><div class="pv-meta">⭐ SIGNATURE · ${esc(sig.arch)}</div><div class="pv-nm">${esc(sig.name)}</div>
      <div class="tags">${sig.tags.map(tag).join('')}</div>
      <div class="pv-sec">Steps</div>${chain(sig.chain)}
      <div class="pv-rew"><span>$${sig.money}</span><span>⭐${sig.vp}</span></div>
      <div class="pv-sec">Requires</div><div>${reqs}</div>
      <p class="pv-note">Plating it ends the game at once. One Signature per player.${sig.claimedBy != null ? ` <b>Claimed by ${esc(G.players[sig.claimedBy].name)}.</b>` : ''}</p></div>`;
  }
  const r = R[id]; if (!r) return '';
  const base = R[r.base], mine = CO.formOf(me, r.base);
  const stations = [...new Set(r.chain.filter(c => c[0] !== '+').map(c => CO.CODE[c]))];
  const gates = stations.map(st => { const need = CO.needLevel(r, st); return `<span class="req ${me.st[st] >= need ? 'ok' : 'no'}">${CO.SICON[st]} ${CO.SNAME[st]} L${need}</span>`; }).join('');
  const extras = r.chain.filter(c => c[0] === '+').length;
  const c = base.combo;
  let evo = '';
  if (c && c.t === 'evo') { const e = R[c.to]; evo = `<div class="pv-sec">Evolves into</div><div class="pv-evo"><b>${esc(e.name)}</b> · $${e.money} · ⭐${e.vp}<br>${chain(e.chain)}</div>`; }
  return `<div class="pv-band t${r.tier}"></div><div class="pv-body">${art(id, 'pv-art')}
    <div class="pv-meta">TIER ${r.tier}${base.bell ? ' · 🔔 DINNER' : ''}${r.evolved ? ' · EVOLVED' : ''}</div>
    <div class="pv-nm">${esc(r.name)}</div>
    <div class="tags">${r.tags.map(tag).join('')}</div>
    <div class="pv-sec">Steps <span class="muted">· ${r.chain.length} Cook action${r.chain.length > 1 ? 's' : ''}${extras ? ` · $${extras} for extra ingredient${extras > 1 ? 's' : ''}` : ''}</span></div>${chain(r.chain)}
    <div class="pv-rew"><span>$${r.money}</span><span>⭐${r.vp}</span>${r.tier === 1 ? '<small>+1 VP Tier-1 bonus</small>' : ''}</div>
    ${c ? `<div class="pv-sec">Combo</div><p class="pv-combo">${esc(CO.comboText(c, base))}</p>${comboChip(r.base)}` : ''}
    ${evo}
    ${mine.id !== r.id ? `<p class="pv-note">Your menu is upgraded: you cook <b>${esc(mine.name)}</b> ($${mine.money} · ⭐${mine.vp}).</p>` : ''}
    ${r.evolved ? `<p class="pv-note">Upgraded from ${esc(base.name)}; it fills ${esc(base.name)} orders.</p>` : ''}
    <div class="pv-sec">Station levels needed</div><div>${gates}</div>
    <div class="pv-sec">Orders</div><div class="srcs">${whereOpen(r.base)}</div>
  </div>`;
}
const pvEl = document.createElement('div'); pvEl.className = 'pv'; pvEl.setAttribute('aria-hidden', 'true');
const pv = { id: null, t: null, shown: false };
function hidePv() { clearTimeout(pv.t); pv.t = null; pv.id = null; pv.shown = false; pvEl.style.display = 'none'; }
function placePv(el) {
  const r = el.getBoundingClientRect(), w = pvEl.offsetWidth, h = pvEl.offsetHeight, m = 12, W = window.innerWidth, Hh = window.innerHeight;
  let x = r.right + m; if (x + w > W - m) x = r.left - w - m; if (x < m) x = Math.max(m, Math.min(W - w - m, r.left + r.width / 2 - w / 2));
  let y = Math.max(m, Math.min(Hh - h - m, r.top + r.height / 2 - h / 2));
  pvEl.style.left = x + 'px'; pvEl.style.top = y + 'px';
}
function showPv(el) {
  const isP = el.dataset.player != null;
  const html = G && (isP ? playerPreviewHTML(+el.dataset.player) : previewHTML(el.dataset.card)); if (!html) return;
  if (!document.body.contains(pvEl)) document.body.appendChild(pvEl);
  pvEl.classList.toggle('wide', isP);
  pvEl.innerHTML = html; pvEl.style.display = 'block'; pv.shown = true; placePv(el);
}
// Called on pointer move, scroll and after every render: the card under the pointer decides.
function pvCheck() {
  if (!ptr || !G) { hidePv(); return; }
  const keyOf = e => e ? (e.dataset.player != null ? 'p' + e.dataset.player : 'c' + e.dataset.card) : null;
  const t = document.elementFromPoint(ptr.x, ptr.y), el = t && t.closest('[data-card],[data-player]');
  const id = keyOf(el);
  if (id !== pv.id) { hidePv(); pv.id = id; if (el) pv.t = setTimeout(() => { const now = document.elementFromPoint(ptr.x, ptr.y); const e2 = now && now.closest('[data-card],[data-player]'); if (e2 && keyOf(e2) === pv.id) showPv(e2); }, el.dataset.player != null ? 500 : 1000); }
  else if (pv.shown && el) placePv(el);
}
document.addEventListener('pointermove', e => { if (e.pointerType === 'touch') return; pvCheck(); }, { passive: true });
document.documentElement.addEventListener('pointerleave', () => { ptr = null; hidePv(); });
document.addEventListener('pointerdown', hidePv);
window.addEventListener('scroll', () => { if (pv.id) pvCheck(); }, true);

function toast(msg) { let t = $('#toast'); t.textContent = msg; t.style.display = 'block'; clearTimeout(ui.toastT); ui.toastT = setTimeout(() => t.style.display = 'none', 2200); }

// ───────── flow
function flow() {
  render();
  if (!G) return;
  const me = H();
  if (me.spoiled > ui.lastSpoiled) { toast(`🤢 ${me.spoiled - ui.lastSpoiled} component${me.spoiled - ui.lastSpoiled > 1 ? 's' : ''} spoiled!`); }
  ui.lastSpoiled = me.spoiled;
  if (G.over) { if (ui.modal !== 'over' && !ui.viewedOver) { ui.modal = 'over'; ui.viewedOver = true; renderModal(); } return; }
  const p = CO.cur(G);
  if (p.ai && !ui.aiRunning) runAI(p);
}
function runAI(p) {
  ui.aiRunning = true;
  const step = () => {
    if (G.over || G.phase !== 'turn' || CO.cur(G) !== p) { ui.aiRunning = false; flow(); return; }
    if (ui.modal === 'bell') { setTimeout(step, 300); return; } // pause the AI until the bell popup is dismissed
    const r = CO.aiStep(G, p);
    render();
    if (r) setTimeout(step, 420);
    else { const fin = () => { if (ui.modal === 'bell') { setTimeout(fin, 300); return; } if (G.over) { ui.aiRunning = false; flow(); return; } CO.endTurn(G); ui.aiRunning = false; flow(); }; setTimeout(fin, 380); }
  };
  setTimeout(step, 450);
}
function startGame() {
  const players = [{ name: ui.setup.name || 'Chef', ai: false }];
  for (let i = 0; i < ui.setup.ai; i++) players.push({ name: AINAMES[i], ai: true });
  G = CO.newGame({ players, first: Math.floor(Math.random() * players.length) });
  ui.modal = null; ui.viewedOver = false; ui.lastSpoiled = 0; ui.aiRunning = false; ui.bellShift = 0; ui.bellPrev = null;
  flow();
}

function deckNextModal() { ui.modal = H().pending.length ? 'deck' : null; ui.peekOrder = null; }
function twoTap(key, msg) { const now = Date.now(); if (ui.tt && ui.tt.k === key && now - ui.tt.t < 3500) { ui.tt = null; return true; } ui.tt = { k: key, t: now }; toast(msg); return false; }
// ───────── events
document.addEventListener('click', e => {
  const t = e.target.closest('[data-act]'); if (!t) return;
  const a = t.dataset.act;
  if (t.classList.contains('dis') && t.dataset.why) { toast(t.dataset.why); return; }
  const me = G && H(), err = x => { if (x) toast(typeof x === 'string' ? x : x.reason || x.err); };
  switch (a) {
    case 'setmode': ui.setup.mode = t.dataset.m; ui.setup.name = ($('#nm') || {}).value || ui.setup.name; renderModal(); return;
    case 'pvphost': ui.setup.name = ($('#nm') || {}).value || 'Chef'; leaveNet(); ui.net = { role: 'host', kind: 'connecting', text: 'Getting a game code…' }; ui.modal = 'lobby'; renderModal(); NET.host(ui.setup.name, netHandlers); return;
    case 'pvpjoin': { ui.setup.name = ($('#nm') || {}).value || 'Chef'; const code = (($('#pvpcode') || {}).value || '').trim(); ui.setup.code = code;
      if (!/^\d{4}$/.test(code)) { toast('Enter the 4-digit code from the host'); return; }
      leaveNet(); ui.net = { role: 'guest', code, kind: 'connecting', text: 'Connecting to game ' + code + '…' }; ui.modal = 'lobby'; renderModal(); NET.join(code, ui.setup.name, netHandlers); return; }
    case 'pvpcancel': leaveNet(); G = null; ui.modal = 'setup'; $('#app').innerHTML = ''; renderModal(); return;
    case 'pvpreconnect': { const code = ui.net.code; Object.assign(ui.net, { kind: 'connecting', text: 'Reconnecting…' }); render(); NET.join(code, H().name, netHandlers); ui.net.role = 'guest'; ui.net.code = code; return; }
    case 'rematch': NET.rematch(); return;
    case 'setai': ui.setup.ai = +t.dataset.n; ui.setup.name = ($('#nm') || {}).value || ui.setup.name; renderModal(); return;
    case 'start': ui.setup.name = ($('#nm') || {}).value || 'Chef'; startGame(); return;
    case 'rules': ui.prev = ui.modal === 'rules' ? ui.prev : ui.modal; ui.modal = 'rules'; renderModal(); return;
    case 'bellok': ui.modal = ui.bellPrev || null; ui.bellPrev = null; renderModal(); flow(); return;
    case 'close': ui.modal = (ui.modal === 'rules' && ui.prev) ? ui.prev : null; ui.prev = null; renderModal(); return;
    case 'newgame': leaveNet(); G = null; ui.modal = 'setup'; $('#app').innerHTML = ''; renderModal(); return;
  }
  if (!G) return;
  switch (a) {
    case 'menu': ui.modal = 'menu'; renderModal(); return;
    case 'newdish': doAction({ t: 'newdish', b: t.dataset.b }, () => { ui.modal = null; }); return;
    case 'newdishtoken': doAction({ t: 'newdish', b: t.dataset.b, token: true }, () => { ui.modal = null; }); return;
    case 'cooktoken': doAction({ t: 'cook', d: +t.dataset.d, token: true }); return;
    case 'refreshpick': doAction({ t: 'refresh', i: +t.dataset.i }, () => { ui.modal = H().pending.length ? 'deck' : null; toast('Order refreshed'); }); return;
    case 'refreshskip': doAction({ t: 'refreshskip' }, () => { ui.modal = H().pending.length ? 'deck' : null; }); return;
    case 'peektier': ui.peekTier = +t.dataset.t; renderModal(); return;
    case 'peekmove': { const i = +t.dataset.i, j = i + +t.dataset.d, o = ui.peekOrder; if (j >= 0 && j < o.length) [o[i], o[j]] = [o[j], o[i]]; renderModal(); return; }
    case 'peekdone': doAction({ t: 'peek', tier: ui.peekTier || 2, order: ui.peekOrder.slice() }, () => { toast('Deck reordered'); deckNextModal(); }); return;
    case 'drawtier': doAction({ t: 'draw', tier: +t.dataset.t }); return;
    case 'placedrawn': doAction({ t: 'place', i: t.dataset.i === '' ? null : +t.dataset.i }, deckNextModal); return;
    case 'takediscard': doAction({ t: 'take', u: +t.dataset.u }, () => { toast('Added to your reserved orders'); deckNextModal(); }); return;
    case 'deckskip': doAction({ t: 'deckskip' }, deckNextModal); return;
    case 'discardview': ui.modal = 'discardview'; renderModal(); return;
    case 'cook': doAction({ t: 'cook', d: +t.dataset.d }); return;
    case 'build': doAction({ t: 'build', x: t.dataset.t }); return;
    case 'store': doAction({ t: 'store', d: +t.dataset.d, i: +t.dataset.i, w: t.dataset.w === 'out' ? null : t.dataset.w }); return;
    case 'thaw': doAction({ t: 'thaw', d: +t.dataset.d, i: +t.dataset.i }); return;
    case 'scrap': { const d = me.dishes.find(x => x.uid == t.dataset.d); if (d && twoTap('scrap' + d.uid, `Tap again to scrap ${d.name} (its components count as waste)`)) doAction({ t: 'scrap', d: d.uid }); else flow(); return; }
    case 'reserve': doAction({ t: 'reserve', i: +t.dataset.i }); return;
    case 'serve': doAction({ t: 'serve', src: t.dataset.src, i: +t.dataset.i }, r => { const x = r.res; toast(`+$${x.money}  +${x.vp} VP${x.notes.length ? ' · ' + x.notes[0] : ''}`); const m = H(); if (m.refreshes > 0) ui.modal = 'refresh'; else if (m.pending.length) { ui.modal = 'deck'; ui.peekOrder = null; } }); return;
    case 'sig': doAction({ t: 'sig', id: t.dataset.id }, () => toast('Signature started — cook its steps; keep components fresh!')); return;
    case 'end': if (G.phase === 'turn' && CO.cur(G) === me) { if (me.actionsLeft > 0 && !twoTap('end', `${me.actionsLeft} Cook action${me.actionsLeft > 1 ? 's' : ''} left — tap End turn again to confirm`)) return; doAction({ t: 'end' }); } return;
  }
});
window.addEventListener('load', () => { ui.modal = 'setup'; renderModal(); });
})();
