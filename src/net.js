/* COOK OFF — online PvP transport (browser only). Two players connect over WebRTC with PeerJS.
 * The host's peer id is PREFIX + a random 4-digit code; the guest connects to it with the same code.
 * The host is the sequencer: it applies its own moves at once and the guest's moves in arrival order, logs them,
 * and broadcasts each one with a state checksum. Both browsers apply the same moves in the same order.
 * If the guest reconnects (same code), the host sends the full move log and the guest replays it.
 *
 * Messages: guest→host {t:'join', name} {t:'req', id, a}
 *           host→guest {t:'start', seed, first, names, log} {t:'act', pid, a, h, id} {t:'rej', id, err} {t:'full'}
 * Pairing server: PeerJS's free public server by default. For testing or self-hosting, add
 *   ?peerhost=HOST&peerport=PORT&peerpath=/PATH&peersecure=0  to the page URL.
 */
(function (root) {
'use strict';
const PREFIX = 'cookoff-pvp-v1-';
const NET = { role: null, code: null, peer: null, conn: null, start: null, log: [], reqId: 0, h: null };

function peerOptions() {
  const o = { debug: 0 };
  try {
    const q = new URLSearchParams(root.location.search);
    if (q.get('peerhost')) {
      o.host = q.get('peerhost'); o.port = +(q.get('peerport') || 443); o.path = q.get('peerpath') || '/';
      o.secure = q.get('peersecure') !== '0';
      if (!o.secure) o.config = { iceServers: [] }; // local testing: no STUN needed
    }
  } catch (e) { /* no location (tests) */ }
  return o;
}
const newCode = () => String(1000 + Math.floor(Math.random() * 9000));
function status(kind, text) { if (NET.h && NET.h.onStatus) NET.h.onStatus(kind, text); }
function send(msg) { if (NET.conn && NET.conn.open) NET.conn.send(msg); }

// ── host
function host(name, handlers, tries) {
  leave(); NET.h = handlers; NET.role = 'host'; NET.code = newCode(); NET.name = name;
  if (typeof root.Peer !== 'function') { status('error', 'Online play could not load (PeerJS missing).'); return; }
  const peer = NET.peer = new root.Peer(PREFIX + NET.code, peerOptions());
  peer.on('open', () => status('waiting', NET.code));
  peer.on('error', e => {
    if (e.type === 'unavailable-id' && (tries || 0) < 5) { host(name, handlers, (tries || 0) + 1); return; } // code taken: pick another
    if (e.type === 'peer-unavailable') return; // not relevant to the host
    status('error', 'Connection problem: ' + (e.type || e.message || e));
  });
  peer.on('disconnected', () => { if (NET.peer === peer && !peer.destroyed) peer.reconnect(); }); // lost the pairing server, not the guest
  peer.on('connection', c => {
    if (NET.conn && NET.conn.open) { c.on('open', () => { c.send({ t: 'full' }); setTimeout(() => c.close(), 300); }); return; }
    NET.conn = c;
    c.on('data', m => hostData(m));
    c.on('close', () => { if (NET.conn === c) { NET.conn = null; status('disconnected', 'Your opponent disconnected. They can rejoin with code ' + NET.code + '.'); } });
  });
}
function hostData(m) {
  if (!m || typeof m !== 'object') return;
  if (m.t === 'join') {
    const first = !NET.start;
    if (first) NET.start = { seed: Math.floor(Math.random() * 2 ** 31), first: Math.floor(Math.random() * 2), names: [NET.name, String(m.name || 'Guest').slice(0, 14)] };
    send(Object.assign({ t: 'start', log: NET.log }, NET.start));
    if (first) NET.h.onStart(Object.assign({ me: 0, log: [] }, NET.start));
    status('connected', NET.start.names[1] + (first ? ' joined.' : ' rejoined.'));
  } else if (m.t === 'req') NET.h.onRequest(m.a, m.id);
}
// host: record a move that was applied locally and send it to the guest (id = the guest's request id, if any)
function commit(pid, a, hash, id) { NET.log.push({ pid, a }); send({ t: 'act', pid, a, h: hash, id }); }
function reject(id, err) { send({ t: 'rej', id, err }); }
// host: start a fresh game with the same guest (rematch)
function rematch() {
  if (NET.role !== 'host' || !NET.start) return;
  NET.start = Object.assign({}, NET.start, { seed: Math.floor(Math.random() * 2 ** 31), first: 1 - NET.start.first }); NET.log = [];
  send(Object.assign({ t: 'start', log: [] }, NET.start));
  NET.h.onStart(Object.assign({ me: 0, log: [] }, NET.start));
}

// ── guest
function join(code, name, handlers) {
  leave(); NET.h = handlers; NET.role = 'guest'; NET.code = code; NET.name = name;
  if (typeof root.Peer !== 'function') { status('error', 'Online play could not load (PeerJS missing).'); return; }
  const peer = NET.peer = new root.Peer(peerOptions());
  const timer = setTimeout(() => { if (!NET.conn || !NET.conn.open) status('error', 'Could not reach game ' + code + '. Check the code and that the host is waiting.'); }, 15000);
  peer.on('open', () => {
    const c = NET.conn = peer.connect(PREFIX + code, { reliable: true });
    c.on('open', () => { clearTimeout(timer); c.send({ t: 'join', name }); status('connected', 'Connected to game ' + code + '.'); });
    c.on('data', m => {
      if (!m || typeof m !== 'object') return;
      if (m.t === 'start') NET.h.onStart({ seed: m.seed, first: m.first, names: m.names, me: 1, log: m.log || [] });
      else if (m.t === 'act') NET.h.onAct(m.pid, m.a, m.h, m.id);
      else if (m.t === 'rej') NET.h.onReject(m.id, m.err);
      else if (m.t === 'full') status('error', 'Game ' + code + ' already has two players.');
    });
    c.on('close', () => { if (NET.conn === c) status('disconnected', 'Connection to the host was lost.'); });
  });
  peer.on('error', e => { clearTimeout(timer); status('error', e.type === 'peer-unavailable' ? 'No game found with code ' + code + '.' : 'Connection problem: ' + (e.type || e.message || e)); });
}
// guest: ask the host to apply a move; returns the request id
function request(a) { const id = ++NET.reqId; send({ t: 'req', id, a }); return id; }

function leave() {
  if (NET.peer) { try { NET.peer.destroy(); } catch (e) { /* already gone */ } }
  Object.assign(NET, { role: null, code: null, peer: null, conn: null, start: null, log: [], h: null });
}

root.COOKOFF_NET = Object.assign(NET, { host, join, commit, reject, request, rematch, leave });
})(typeof window !== 'undefined' ? window : globalThis);
