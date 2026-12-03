#!/usr/bin/env node
// Card catalogue converter: data/cards.csv -> src/cards.js (window.CO_CARDS / module.exports).
// The CSV is the source of truth; combo effects are parsed from the printed combo text.
// Text the engine can't (fully) run is kept and flagged with `missing`, never dropped.
// Usage: node scripts/cards.js [--report]   (also run by scripts/build.js)
'use strict';
const fs = require('fs');
const path = require('path');

const root = path.join(__dirname, '..');
const CSV = path.join(root, 'data', 'cards.csv');
const OUT = path.join(root, 'src', 'cards.js');

// ── tiny RFC-4180 CSV reader (quoted fields, "" escapes, commas/newlines in quotes)
function parseCSV(text) {
  const rows = []; let row = [], f = '', q = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) { if (c === '"') { if (text[i + 1] === '"') { f += '"'; i++; } else q = false; } else f += c; continue; }
    if (c === '"') q = true;
    else if (c === ',') { row.push(f); f = ''; }
    else if (c === '\n' || c === '\r') { if (c === '\r' && text[i + 1] === '\n') i++; row.push(f); rows.push(row); row = []; f = ''; }
    else f += c;
  }
  if (f !== '' || row.length) { row.push(f); rows.push(row); }
  const [head, ...body] = rows.filter(r => r.some(x => x.trim() !== ''));
  return body.map(r => Object.fromEntries(head.map((h, i) => [h.trim(), (r[i] || '').trim()])));
}

const STEP = { Prep: 'P', Heat: 'H', Pass: 'S', Oven: 'O', Cold: 'C' };
const STATION = { Prep: 'prep', Heat: 'heat', Pass: 'pass', Oven: 'oven', Cold: 'cold' };
// words used in combo text -> tags on cards
const TAGWORD = { dairy: 'DAIRY', spiced: 'SPICED', spice: 'SPICED', sweet: 'SWEET', baked: 'BAKED', veg: 'VEG', cold: 'COLD', grilled: 'GRILLED',
  soup: 'SOUP', fried: 'FRIED', breakfast: 'BREAKFAST', grain: 'GRAIN', seafood: 'SEAFOOD', fish: 'SEAFOOD', meat: 'MEAT' };
// extra-ingredient steps ("+1 Spice") also add the matching tag to the evolved dish
const INGTAG = { Spice: 'SPICED', Dairy: 'DAIRY', Meat: 'MEAT', Fish: 'SEAFOOD', Veg: 'VEG', Grain: 'GRAIN' };
const slug = s => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/&/g, 'and').replace(/[^a-z0-9]+/g, '');
const tagOf = w => { const t = TAGWORD[w.toLowerCase()]; if (!t) throw new Error(`Unknown tag word "${w}"`); return t; };

// Parse one combo. Returns { combo, evolved? } where combo.missing lists any part the engine doesn't run.
function parseCombo(row, base) {
  const type = row.combo_type.toUpperCase(), text = row.combo_text;
  let m;
  if (type === 'EVOLUTION') {
    m = text.match(/Once (?:you've )?served (?:a |any )?(\w+) dish,? (?:\w[\w' ]* )?evolve to ([^($]+?) \(\$(\d+)\/(\d+)\)(?:[;,]? *(?:evolved version costs )?\+1 (\w+))?/i);
    if (!m) return { combo: { t: 'text', kind: type, missing: text } };
    const [, trig, ename, money, vp, ing] = m;
    const chain = base.chain.concat(ing ? ['+' + ing] : []);
    const tags = base.tags.concat(ing && INGTAG[ing] && !base.tags.includes(INGTAG[ing]) ? [INGTAG[ing]] : []);
    const evolved = { name: ename.trim(), tier: base.tier, tags, chain, money: +money, vp: +vp, gate: base.gate };
    return { combo: { t: 'evo', trig: tagOf(trig) }, evolved };
  }
  if (type === 'ONE-SHOT') {
    // "draw (the) top (Recipe) card; may swap it into / add it to the public board"
    if (/draw (?:the )?top (?:Recipe )?card/i.test(text) && /public board/i.test(text)) return { combo: { t: 'one', cond: null, min: 0, money: 0, vp: 0, draw: 1 } };
    m = text.match(/(\d+) free (\w+)( next Dinner)?/i);
    if (m && !/if you've served/i.test(text)) {
      const money = (text.match(/\$(\d+)/) || [0, 0])[1];
      const ing = m[2][0].toUpperCase() + m[2].slice(1).toLowerCase();
      return { combo: { t: 'one', cond: null, min: 0, money: +money, vp: 0, free: { ing, n: +m[1], dinner: !!m[3] } } };
    }
    // "gain $N if you've served (a|any) [N+] X (dish|dishes)" / "if you've served a X dish, gain $N"
    m = text.match(/gain \$(\d+) if you've served (?:a |any )?(?:(\d+)\+ )?(\w+)/i) || text.match(/if you've served (?:a |any )?(?:(\d+)\+ )?(\w+) dish, gain \$(\d+)/i);
    if (m) {
      const [money, min, cond] = /^if/i.test(m[0]) ? [m[3], m[1], m[2]] : [m[1], m[2], m[3]];
      return { combo: { t: 'one', cond: tagOf(cond), min: +(min || 1), money: +money, vp: 0 } };
    }
    // unconditional money, possibly with an effect this build doesn't run yet ("gain $2 and refresh a public Order")
    m = text.match(/gain (?:[^$]*?)\$(\d+)/i);
    let rest = text.replace(/^When served, /i, '').replace(/gain \$\d+ and /i, '').replace(/ and \$\d+/i, '').replace(/\.$/, '').trim();
    if (/^\d/.test(rest)) rest = 'gain ' + rest;
    const refresh = /refresh (?:one|a) public Order/i.test(text) ? 1 : 0;
    if (refresh) rest = rest.replace(/,?\s*(?:and )?refresh (?:one|a) public Order/i, '').trim();
    if (m) return { combo: Object.assign({ t: 'one', cond: null, min: 0, money: +m[1], vp: 0 }, refresh ? { refresh } : {}, rest ? { missing: rest } : {}) };
    return { combo: { t: 'text', kind: type, missing: text } };
  }
  if (type === 'SCALING') {
    m = text.match(/\+1 VP per (\d+) (\w+)(?: dishes)? served \(max \+(\d+)\)/i);
    if (m) return { combo: { t: 'scale', unit: 'vp', tag: tagOf(m[2]), per: +m[1], max: +m[3] } };
    m = text.match(/\+\$1 per (\w+)(?: dish| dishes)? served \(max \+\$(\d+)\)/i);
    if (m) return { combo: { t: 'scale', unit: 'money', tag: tagOf(m[1]), per: 1, max: +m[2] } };
    return { combo: { t: 'text', kind: type, missing: text } };
  }
  if (type === 'TEMPO') {
    const fx = [];
    if (/extra Cook action this turn/i.test(text)) fx.push('action');
    if (/4th (?:personal-)?queue slot/i.test(text)) fx.push('slot');
    if (/claim 2 Orders this turn/i.test(text)) fx.push('claim2');
    if (/refresh the entire public board/i.test(text)) fx.push('board');
    const peek = (text.match(/peek (?:the )?top (\d+)/i) || [])[1];
    if (peek && !fx.length) fx.push('peek');
    if (/from the discard/i.test(text)) fx.push('discard');
    if (!fx.length) return { combo: { t: 'text', kind: type, missing: text } };
    return { combo: Object.assign({ t: 'tempo', fx: fx[0] }, peek ? { peek: +peek } : {}) };
  }
  throw new Error(`${row.name}: unknown combo type "${row.combo_type}"`);
}

function convert() {
  const rows = parseCSV(fs.readFileSync(CSV, 'utf8'));
  const recipes = [], ids = new Set(), report = { full: [], partial: [], none: [] };
  for (const row of rows) {
    const chain = row.chain.split('|').map(s => { if (!STEP[s]) throw new Error(`${row.name}: unknown step "${s}"`); return STEP[s]; });
    const gate = {};
    if (row.gate && row.gate.toLowerCase() !== 'start') {
      for (const g of row.gate.split(/[|;,]/)) { const m = g.trim().match(/^(\w+) L(\d)$/); if (!m || !STATION[m[1]]) throw new Error(`${row.name}: bad gate "${row.gate}"`); gate[STATION[m[1]]] = +m[2]; }
    }
    const r = { id: slug(row.name), name: row.name, tier: +row.tier, tags: row.tags.split('|').map(t => t.trim().toUpperCase()), chain,
      money: +row.money, vp: +row.vp, gate, bell: row.bell === '1' || /^true$/i.test(row.bell), copies: +row.copies, comboKind: row.combo_type.toUpperCase(), comboText: row.combo_text };
    if (ids.has(r.id)) throw new Error(`Duplicate card id ${r.id}`);
    ids.add(r.id);
    const { combo, evolved } = parseCombo(row, r);
    if (evolved) { let id = slug(evolved.name); if (ids.has(id) || rows.some(x => slug(x.name) === id)) id += 'evo'; ids.add(id); combo.to = id; r.evolvesTo = Object.assign({ id }, evolved); }
    r.combo = combo;
    (combo.t === 'text' ? report.none : combo.missing ? report.partial : report.full).push(r);
    recipes.push(r);
  }
  const js = '/* GENERATED by scripts/cards.js from data/cards.csv. Do not edit; edit the CSV and run `npm run build`. */\n'
    + '(function (root) {\nconst CARDS = ' + JSON.stringify({ recipes }, null, 0).replace(/\},\{"id"/g, '},\n{"id"') + ';\n'
    + "root.CO_CARDS = CARDS;\nif (typeof module !== 'undefined') module.exports = CARDS;\n})(typeof window !== 'undefined' ? window : globalThis);\n";
  fs.writeFileSync(OUT, js);
  return { recipes, report };
}

if (require.main === module) {
  const { recipes, report } = convert();
  console.log(`Wrote src/cards.js: ${recipes.length} recipes, ${recipes.reduce((a, r) => a + r.copies, 0)} copies. Combos: ${report.full.length} full, ${report.partial.length} partial, ${report.none.length} not in this build.`);
  if (process.argv.includes('--report')) {
    for (const [k, list] of [['partial', report.partial], ['not in this build', report.none]]) {
      console.log(`\n${k}:`); list.forEach(r => console.log(`  ${r.name} [${r.comboKind}] missing: ${r.combo.missing}`));
    }
  }
}
module.exports = { convert, parseCSV };
