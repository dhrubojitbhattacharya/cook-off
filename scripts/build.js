#!/usr/bin/env node
// Build: regenerate src/cards.js from data/cards.csv, then inline src/style.css, src/cards.js,
// src/engine.js and src/ui.js into one self-contained
// index.html at the repo root (served by GitHub Pages). No dependencies, no network.
'use strict';
const fs = require('fs');
const path = require('path');

const root = path.join(__dirname, '..');

// 1. card catalogue: data/cards.csv -> src/cards.js
const { convert } = require('./cards.js');
const { recipes, report } = convert();
console.log(`Cards: ${recipes.length} recipes (${report.full.length} full combos, ${report.partial.length} partial, ${report.none.length} not in this build)`);
const read = f => fs.readFileSync(path.join(root, 'src', f), 'utf8');

const css = read('style.css');
const cards = read('cards.js');
const engine = read('engine.js');
const actions = read('actions.js');
const net = read('net.js');
const ui = read('ui.js');
// PeerJS (MIT, vendor/PEERJS-LICENSE) for online PvP; inlined so the page loads nothing else
const peerjs = '/*! PeerJS 1.5.4 | MIT License | https://github.com/peers/peerjs */\n' + fs.readFileSync(path.join(root, 'vendor', 'peerjs.min.js'), 'utf8');

// 2. card illustrations: data/art/<card-id>.webp -> window.CO_ART (data URIs, so index.html stays one offline file)
const artDir = path.join(root, 'data', 'art');
const art = {};
if (fs.existsSync(artDir)) for (const f of fs.readdirSync(artDir).sort()) {
  if (f.endsWith('.webp')) art[f.slice(0, -5)] = 'data:image/webp;base64,' + fs.readFileSync(path.join(artDir, f)).toString('base64');
}
const missingArt = recipes.filter(r => !art[r.id]).map(r => r.id);
console.log(`Art: ${Object.keys(art).length} illustrations${missingArt.length ? ` (no art for: ${missingArt.join(', ')})` : ''}`);
const artJs = 'window.CO_ART = ' + JSON.stringify(art).replace(/","/g, '",\n"') + ';';

// An inline <script> ends at the first "</script", so refuse to build if a source contains one.
for (const [name, src] of [['cards.js', cards], ['engine.js', engine], ['actions.js', actions], ['peerjs.min.js', peerjs], ['net.js', net], ['ui.js', ui]]) {
  if (/<\/script/i.test(src)) throw new Error(`src/${name} contains "</script" and cannot be inlined`);
}

// Plain concatenation (not String.replace) so "$" sequences in the sources are left untouched.
const html = '<!DOCTYPE html>\n'
  + '<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">\n'
  + '<title>COOK OFF — The Chef\'s Game</title><style>' + css + '</style></head>\n'
  + '<body><div id="app"></div><div id="modal"></div><div class="toast" id="toast" style="display:none"></div>\n'
  + '<script>' + cards + '</script><script>' + artJs + '</script><script>' + engine + '</script><script>' + actions + '</script>'
  + '<script>' + peerjs + '</script><script>' + net + '</script><script>' + ui + '</script></body></html>';

const out = path.join(root, 'index.html');
fs.writeFileSync(out, html);
console.log(`Wrote ${path.relative(process.cwd(), out) || 'index.html'} (${Buffer.byteLength(html)} bytes)`);
