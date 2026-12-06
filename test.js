#!/usr/bin/env node
// OpenRide founding-page seam tests. `node test.js` — must pass before any deploy (CI runs it on every push).
// `node test.js --live` also checks that https://openride.dawnstudio.app/ serves exactly this repo's files
// (Dawn rule: deployed == in GitHub). No dependencies.
'use strict';
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const LIVE = 'https://openride.dawnstudio.app/';
let failed = 0, passed = 0;
function ok(cond, name) { if (cond) passed++; else { failed++; console.error('FAIL ' + name); } }
const read = f => fs.readFileSync(path.join(__dirname, f));
const html = read('index.html').toString('utf8');
const unesc = s => s.replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');

// --- link media card (GOLD rule 2026-11-20) -----------------------------------
[
  'property="og:title"', 'property="og:description"', 'property="og:type"',
  'property="og:url" content="' + LIVE + '"',
  'property="og:image" content="' + LIVE + 'og.png"',
  'property="og:image:width" content="1200"', 'property="og:image:height" content="630"',
  'property="og:image:alt"', 'name="twitter:card" content="summary_large_image"',
  'name="twitter:image" content="' + LIVE + 'og.png"',
  'rel="canonical" href="' + LIVE + '"'
].forEach(t => ok(html.includes(t), 'media card tag present: ' + t));
const png = read('og.png');
ok(png.slice(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])), 'og.png is a PNG');
ok(png.readUInt32BE(16) === 1200 && png.readUInt32BE(20) === 630, 'og.png is 1200x630');
ok(/<svg[\s>]/.test(read('favicon.svg').toString('utf8')), 'favicon.svg is an SVG');

// --- founding page: END GOAL / ROADMAP / STATUS, both languages ---------------
['END GOAL', 'ROADMAP', 'STATUS'].forEach(h =>
  ok(new RegExp('<h2 data-en="' + h + '" data-zh="[^"]+">' + h + '</h2>').test(html), 'section present with zh: ' + h));
const bi = [...html.matchAll(/<(\w+)[^>]*?\sdata-en="([^"]*)"(?:\s+data-zh="([^"]*)")?[^>]*>([^<]*)</g)];
ok(bi.length >= 8, 'bilingual elements found (' + bi.length + ')');
bi.forEach(m => {
  ok(m[3] !== undefined && m[3].trim() !== '', 'zh text present for: ' + m[2].slice(0, 40));
  ok(unesc(m[4]) === unesc(m[2]), 'visible default text equals data-en for: ' + m[2].slice(0, 40));
});
ok(/id="langBtn"/.test(html) && /dataset\.zh/.test(html), 'language toggle wired');

// --- status never drifts: pill, STATUS section and README agree ----------------
const pill = /<span class="status" data-en="([^"]*)"/.exec(html);
ok(!!pill, 'status pill present');
const statusPara = /<h2 data-en="STATUS"[^>]*>STATUS<\/h2>\s*<p data-en="([^"]*)"/.exec(html);
ok(!!statusPara, 'STATUS paragraph present');
if (pill && statusPara) {
  const pillDate = (/\d{4}-\d{2}-\d{2}/.exec(pill[1]) || [])[0];
  ok(!!pillDate && statusPara[1].includes(pillDate), 'STATUS paragraph carries the pill date ' + pillDate);
  const readme = read('README.md').toString('utf8');
  const rStatus = (/^Status: (.*)$/m.exec(readme) || [])[1] || '';
  ok(rStatus.startsWith(unesc(pill[1]).replace(/^Status: /, '')), 'README Status line starts with the page pill: "' + rStatus + '"');
  ok(readme.includes('Live: ' + LIVE), 'README names the live URL');
}

// --- deployed == in GitHub ----------------------------------------------------
async function live() {
  const md5 = b => crypto.createHash('md5').update(b).digest('hex');
  for (const [f, url] of [['index.html', LIVE], ['og.png', LIVE + 'og.png'], ['favicon.svg', LIVE + 'favicon.svg']]) {
    try {
      const r = await fetch(url, { cache: 'no-store' });
      const body = Buffer.from(await r.arrayBuffer());
      ok(r.status === 200, 'live ' + url + ' is 200 (got ' + r.status + ')');
      ok(md5(body) === md5(read(f)), 'live ' + url + ' matches repo ' + f + ' (live ' + md5(body) + ', repo ' + md5(read(f)) + ')');
    } catch (e) { ok(false, 'live ' + url + ' reachable: ' + e.message); }
  }
}

(async () => {
  if (process.argv.includes('--live')) await live();
  console.log((failed ? 'FAILED' : 'ok') + ' — ' + passed + ' passed, ' + failed + ' failed');
  process.exit(failed ? 1 : 0);
})();
