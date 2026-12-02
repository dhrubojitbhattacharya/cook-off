#!/usr/bin/env node
// Build: inline src/style.css, src/engine.js and src/ui.js into one self-contained
// index.html at the repo root (served by GitHub Pages). No dependencies, no network.
'use strict';
const fs = require('fs');
const path = require('path');

const root = path.join(__dirname, '..');
const read = f => fs.readFileSync(path.join(root, 'src', f), 'utf8');

const css = read('style.css');
const engine = read('engine.js');
const ui = read('ui.js');

// An inline <script> ends at the first "</script", so refuse to build if a source contains one.
for (const [name, src] of [['engine.js', engine], ['ui.js', ui]]) {
  if (/<\/script/i.test(src)) throw new Error(`src/${name} contains "</script" and cannot be inlined`);
}

// Plain concatenation (not String.replace) so "$" sequences in the sources are left untouched.
const html = '<!DOCTYPE html>\n'
  + '<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">\n'
  + '<title>COOK OFF — The Chef\'s Game</title><style>' + css + '</style></head>\n'
  + '<body><div id="app"></div><div id="modal"></div><div class="toast" id="toast" style="display:none"></div>\n'
  + '<script>' + engine + '</script><script>' + ui + '</script></body></html>';

const out = path.join(root, 'index.html');
fs.writeFileSync(out, html);
console.log(`Wrote ${path.relative(process.cwd(), out) || 'index.html'} (${Buffer.byteLength(html)} bytes)`);
