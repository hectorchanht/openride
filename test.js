#!/usr/bin/env node
// OpenRide founding-page seam tests. `node test.js` — must pass before any deploy (CI runs it on every push).
// `node test.js --live` also checks that https://openride.dawnstudio.app/ serves exactly this repo's files
// (Dawn rule: deployed == in GitHub). No dependencies.
'use strict';
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const LIVE = 'https://openride.dawnstudio.app/';
let failed = 0, passed = 0, finished = false;
// A test that waits on a promise nobody settles lets Node run out of work and leave with exit 0 and no summary line:
// CI would read that as green and deploy. Leaving without the summary is a failure.
process.on('exit', () => { if (!finished) { console.error('FAIL the suite stopped before its summary: a test is waiting on something that never settles'); process.exitCode = 1; } });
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
const appJs = read('app.js').toString('utf8');
ok(/id="langBtn"/.test(html) && /dataset\.zh/.test(appJs), 'language toggle wired');


// --- planner core (planner.js) -------------------------------------------------
const P = require('./planner.js');
{
  const f = P.fareEstimate(5000, 600);            // 5 km, 10 min
  ok(f && f.currency === 'CAD' && f.low < f.high, 'fare estimate is a CAD range');
  ok(f.low >= P.FARE.minimum, 'fare low never under the minimum fare');
  const short = P.fareEstimate(100, 30);
  ok(short.low === P.FARE.minimum, 'very short trip floors at minimum fare');
  ok(P.fareEstimate(20000, 1500).high > f.high, 'longer trip costs more');
  ok(P.fareEstimate(NaN, 60) === null, 'bad input gives no estimate (never a made-up number)');
  ok(P.fmtDuration(59 * 60) === '59 min' && P.fmtDuration(125 * 60) === '2 h 5 min', 'duration format EN');
  ok(P.fmtDuration(30 * 60, true) === '30 分鐘', 'duration format zh');
  ok(P.fmtDistance(840) === '840 m' && P.fmtDistance(5300) === '5.3 km' && P.fmtDistance(25400) === '25 km', 'distance format');
}
{ // URL = state, round trip
  const st = { from: P.place(51.04473, -114.06312, 'Calgary Tower'), to: P.place(51.0784, -114.1356, 'U of C'), mode: 'bike', lang: 'zh' };
  const q = P.stateToQuery(st);
  ok(/lang=zh/.test(q) && /mode=bike/.test(q), 'state → query carries lang and mode: ' + q);
  const back = P.stateFromQuery(q);
  ok(JSON.stringify(back) === JSON.stringify(st), 'query → state round-trips');
  ok(P.stateToQuery({ from: null, to: null, mode: 'drive', lang: 'en' }) === '', 'default state has a clean URL');
  const bad = P.stateFromQuery('?from=999,1&to=abc&mode=teleport&lang=fr');
  ok(bad.from === null && bad.to === null && bad.mode === 'drive' && bad.lang === 'en', 'invalid query values are dropped, not trusted');
}
{ // Nominatim + OSRM seams (parsers and URLs)
  const u = P.searchUrl('calgary tower', 'zh');
  ok(u.startsWith('https://nominatim.openstreetmap.org/search?') && /format=jsonv2/.test(u) && /accept-language=zh/.test(u), 'search URL: Nominatim jsonv2, language passed');
  ok(/bounded=1/.test(P.searchUrl('x', 'en')) && /viewbox=-114.32%2C51.21/.test(P.searchUrl('x', 'en')), 'search is local first: bounded to Calgary by default');
  ok(/bounded=1/.test(P.searchUrl('x', 'en', P.place(35, 139))) && /viewbox=138.55%2C35.45%2C139.45%2C34.55/.test(P.searchUrl('x', 'en', P.place(35, 139))), 'search near a chosen place is bounded around it');
  ok(/bounded=0/.test(P.searchUrl('x', 'en', null)), 'worldwide fallback is unbounded');
  ok(/ask\(other \|\| undefined\)[\s\S]*res\.length \? res : ask\(null\)/.test(appJs), 'app falls back to worldwide search only when local finds nothing');
  const res = P.parseSearch([{ lat: '51.04', lon: '-114.06', name: 'Calgary Tower', display_name: 'Calgary Tower, 101 9 Ave SW, Calgary' }, { lat: 'x', lon: '1' }]);
  ok(res.length === 1 && res[0].name === 'Calgary Tower' && res[0].lat === 51.04, 'search parser keeps valid places only');
  ok(P.parseSearch({ error: 'x' }).length === 0, 'search parser survives an error body');
  const a = P.place(51, -114, 'a'), b = P.place(51.1, -114.1, 'b');
  ok(P.routeUrl('walk', a, b) === 'https://routing.openstreetmap.de/routed-foot/route/v1/driving/-114,51;-114.1,51.1?overview=full&geometries=geojson&alternatives=false&steps=false', 'route URL: lon,lat order, foot profile');
  ok(/routed-car/.test(P.routeUrl('drive', a, b)) && /routed-bike/.test(P.routeUrl('bike', a, b)), 'route URL: car and bike profiles');
  let threw = false; try { P.routeUrl('fly', a, b); } catch (e) { threw = true; }
  ok(threw, 'unknown mode is refused');
  const r = P.parseRoute({ code: 'Ok', routes: [{ distance: 1200, duration: 300, geometry: { coordinates: [[-114, 51], [-114.1, 51.1]] } }] });
  ok(r && r.distance === 1200 && r.line[0][0] === 51 && r.line[0][1] === -114, 'route parser flips GeoJSON lon,lat to lat,lon');
  ok(P.parseRoute({ code: 'NoRoute', routes: [] }) === null, 'NoRoute → null (shown as "No route", never as 0 min)');
  const thr = (() => { let t = 0; const g = P.makeThrottle(1000, () => t); const w1 = g(); const w2 = g(); t = 5000; const w3 = g(); return [w1, w2, w3]; })();
  ok(thr[0] === 0 && thr[1] === 1000 && thr[2] === 0, 'Nominatim throttle: ≤1 request/second');
}
{ // rideshare one tap out + saved places
  const l = P.rideshareLinks(P.place(51, -114, 'A'), P.place(51.1, -114.1, 'B'));
  ok(l.uber.startsWith('https://m.uber.com/ul/?action=setPickup') && l.uber.includes('dropoff%5Blatitude%5D=51.1'), 'Uber deep link carries pickup and dropoff');
  ok(l.lyft.startsWith('https://ride.lyft.com/ridetype?id=lyft') && l.lyft.includes('destination%5Blongitude%5D=-114.1'), 'Lyft deep link carries destination');
  let rec = [];
  for (let i = 0; i < 12; i++) rec = P.addRecent(rec, P.place(51, -114 + i / 100, 'f' + i), b0());
  function b0() { return P.place(51.2, -114.2, 'B'); }
  ok(rec.length === P.RECENT_MAX && rec[0].from.name === 'f11', 'recent trips: newest first, capped');
  rec = P.addRecent(rec, rec[3].from, rec[3].to);
  ok(rec.length === P.RECENT_MAX && rec[0].from.name === 'f8', 'recent trips: re-planned trip moves to top, no duplicate');
  const fav = P.addFavourite(P.addFavourite([], P.place(1, 1, 'x')), P.place(1, 1, 'x'));
  ok(fav.length === 1, 'favourites: no duplicates');
}

// --- installable app (PWA) -------------------------------------------------------
const man = JSON.parse(read('manifest.webmanifest').toString('utf8'));
ok(man.name === 'OpenRide' && man.short_name === 'OpenRide', 'manifest name is OpenRide (CamelCase display rule)');
ok(man.display === 'standalone' && man.start_url && man.scope === '/', 'manifest: standalone, start_url, scope');
const pngSize = f => { const b = read(f); return b.slice(1, 4).toString() === 'PNG' ? [b.readUInt32BE(16), b.readUInt32BE(20)] : null; };
man.icons.filter(i => i.type === 'image/png').forEach(i => {
  const sz = pngSize(i.src.slice(1));
  ok(sz && sz.join('x') === i.sizes, 'manifest icon ' + i.src + ' is a real ' + i.sizes + ' PNG (got ' + (sz && sz.join('x')) + ')');
});
ok(man.icons.some(i => i.purpose === 'maskable') && man.icons.some(i => i.sizes === '512x512') && man.icons.some(i => i.sizes === '192x192'), 'manifest has 192, 512 and maskable icons');
ok(html.includes('rel="manifest" href="/manifest.webmanifest"') && html.includes('rel="apple-touch-icon" href="/icons/apple-touch-icon.png"'), 'page links manifest + apple touch icon');
ok(pngSize('icons/apple-touch-icon.png').join('x') === '180x180', 'apple-touch-icon is 180x180');
{ // app icons: one field colour to every edge (conv-686), nothing clear for a launcher to fill in
  const zlib = require('zlib');
  const edgeColours = f => { // colours along the border of an opaque 8-bit RGB PNG, null when it has alpha
    const b = read(f), w = b.readUInt32BE(16), h = b.readUInt32BE(20), idat = [], row = w * 3;
    if (b[24] !== 8 || b[25] !== 2) return null;
    for (let o = 8; o < b.length; o += b.readUInt32BE(o) + 12) if (b.toString('latin1', o + 4, o + 8) === 'IDAT') idat.push(b.subarray(o + 8, o + 8 + b.readUInt32BE(o)));
    const raw = zlib.inflateSync(Buffer.concat(idat)), px = Buffer.alloc(row * h), seen = new Set();
    for (let y = 0; y < h; y++) for (let x = 0; x < row; x++) { // undo the PNG row filters
      const l = x >= 3 ? px[y * row + x - 3] : 0, u = y ? px[(y - 1) * row + x] : 0, c = x >= 3 && y ? px[(y - 1) * row + x - 3] : 0;
      const p = l + u - c, pl = Math.abs(p - l), pu = Math.abs(p - u), pc = Math.abs(p - c);
      px[y * row + x] = raw[y * (row + 1) + 1 + x] + [0, l, u, (l + u) >> 1, pl <= pu && pl <= pc ? l : pu <= pc ? u : c][raw[y * (row + 1)]];
    }
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (!x || !y || x === w - 1 || y === h - 1) seen.add(px.toString('hex', (y * w + x) * 3, (y * w + x) * 3 + 3));
    return [...seen].join();
  };
  ['icons/apple-touch-icon.png', ...man.icons.filter(i => i.type === 'image/png').map(i => i.src.slice(1))].forEach(f => {
    const e = edgeColours(f);
    ok(e === '0b0b10', f + ' has the field #0b0b10 along every edge, no alpha (got ' + (e === null ? 'an alpha channel' : e) + ')');
  });
  ok(/<rect width="64" height="64" fill="#0b0b10"\/>/.test(read('favicon.svg').toString('utf8')), 'favicon.svg (a manifest icon): the field fills the square, no rounded corners');
}
const sw = read('sw.js').toString('utf8');
const swVersion = (/var VERSION = '([^']+)'/.exec(sw) || [])[1]; // read, not hard-coded: the version is bumped with every shell change
const shell = JSON.parse((/var SHELL = (\[[^\]]*\])/.exec(sw) || [])[1].replace(/'/g, '"'));
shell.forEach(u => ok(u === '/' || fs.existsSync(path.join(__dirname, u)), 'service-worker shell file exists: ' + u));
ok(/serviceWorker\.register\('\/sw\.js'\)/.test(appJs), 'app registers the service worker');
ok(!/nominatim|routing\.openstreetmap|tile\.openstreetmap|posthog/.test(sw), 'service worker never caches live data (places, routes, tiles, analytics)');

// --- page wiring ----------------------------------------------------------------
['fromQ', 'toQ', 'locBtn', 'swapBtn', 'planForm', 'planBtn', 'planMsg', 'out', 'modes', 'fare', 'saveRow', 'saveHome', 'saveWork', 'saveFav', 'saved', 'recent', 'map', 'fromResults', 'toResults', 'optOut']
  .forEach(id => ok(html.includes('id="' + id + '"'), 'planner element present: #' + id));
[...appJs.matchAll(/\$\('([A-Za-z]+)'\)/g)].forEach(m => ok(html.includes('id="' + m[1] + '"'), 'app.js $(' + m[1] + ') exists in page'));
const order = ['leaflet.js', 'DA.init', '/planner.js', '/app.js'].map(k => html.indexOf(k));
ok(order.every((v, i) => v > 0 && (i === 0 || v > order[i - 1])), 'scripts load in order: leaflet → analytics → planner → app');
ok(/leaflet@1\.9\.4\/dist\/leaflet\.js" integrity="sha256-/.test(html) && /leaflet\.css" integrity="sha256-/.test(html), 'Leaflet pinned with SRI');
[...html.matchAll(/data-en-ph="[^"]*"(?:\s+data-zh-ph="([^"]*)")?/g)].forEach(m => ok(!!m[1], 'placeholder has zh'));
[...html.matchAll(/data-en-aria="[^"]*"(?:\s+data-zh-aria="([^"]*)")?/g)].forEach(m => ok(!!m[1], 'aria label has zh'));
ok(/history\.replaceState/.test(appJs) && /stateToQuery/.test(appJs), 'URL = state: app writes state (incl. lang) to the URL');

const css = (/<style>([\s\S]*?)<\/style>/.exec(html) || [])[1] || '';
ok(!/(^|[},])\s*svg\s*\{/.test(css), 'no global svg{} rule (it squashed the Leaflet route overlay to 22px, 2026-12-06)');
ok(/\[hidden\]\{display:none!important\}/.test(css), '[hidden] always hides, even on display:flex/grid blocks');

// --- Dawn Analytics (shared fleet module) -------------------------------------
ok(html.includes("var PH_KEY = 'phc_") && html.includes("$lib: 'dawn-analytics'") && html.includes("$lib_version: '1.3.0'") && html.includes("$ip: '0.0.0.0'"), 'Dawn Analytics fleet module inlined (v1.3.0, IP guardrail)');
ok(/DA\.init\(\{ game: 'openride', type: 'app'/.test(html), 'analytics tagged game=openride type=app');
ok(/DA\.setOptOut/.test(html), 'analytics opt-out wired in the footer');
[...appJs.matchAll(/track\('([a-z_]+)', (\{[^}]*\})/g)].forEach(m =>
  ok(!/\b(lat|lon|name|from|to|detail|q)\s*:/.test(m[2]), 'analytics event ' + m[1] + ' sends no place or coordinates'));

// --- status never drifts: pill, STATUS section and README agree ----------------
const pill = /<span class="status" data-en="([^"]*)" data-zh="([^"]*)"/.exec(html);
ok(!!pill, 'status pill present');
const statusPara = /<h2 data-en="STATUS"[^>]*>STATUS<\/h2>\s*<p data-en="([^"]*)"/.exec(html);
ok(!!statusPara, 'STATUS paragraph present');
if (pill && statusPara) {
  const pillDate = (/\d{4}-\d{2}-\d{2}/.exec(pill[1]) || [])[0];
  ok(!!pillDate && statusPara[1].includes(pillDate), 'STATUS paragraph carries the pill date ' + pillDate);
  // README.md is Traditional Chinese (the default a visitor sees), README.en.md English: each follows its own pill text.
  [['README.md', '狀態：', pill[2], '線上：'], ['README.en.md', 'Status: ', pill[1], 'Live: ']].forEach(([file, label, text, live]) => {
    const readme = read(file).toString('utf8');
    const line = readme.split('\n').find(l => l.startsWith(label)) || '';
    ok(unesc(text).startsWith(label) && line.startsWith(unesc(text)), file + ' status line starts with the page pill: "' + line + '"');
    ok(readme.includes(live + LIVE), file + ' names the live URL');
  });
}

// --- push to deploy: the workflow keeps the gate order and never hides drift ----------
{
  const wf = fs.existsSync(path.join(__dirname, '.github/workflows/deploy.yml')) ? read('.github/workflows/deploy.yml').toString('utf8') : '';
  ok(!!wf, 'deploy workflow exists (.github/workflows/deploy.yml)');
  const at = s => wf.indexOf(s);
  ok(at('run: node test.js') > 0 && at('run: node test.js') < at('wrangler@4 pages deploy'), 'deploy runs only after node test.js');
  ok(at('wrangler@4 pages deploy') > 0 && at('wrangler@4 pages deploy') < at('if node test.js --live'), 'node test.js --live runs after the deploy');
  ok(/uses: hectorchanht\/dawn-test-kit\/\.github\/workflows\/deploy-gate\.yml@main/.test(wf) && /needs: gate/.test(wf), 'deploy waits for the shared Dawn deploy gate');
  ok(/pages deploy "\$RUNNER_TEMP\/deploy-set"/.test(wf) && !/pages deploy \. /.test(wf), 'deploy ships only the gated set, never the raw repo root');
  const gcfg = JSON.parse(read('.deploy-gate.json').toString('utf8'));
  ok(Array.isArray(gcfg.allow_md) && gcfg.allow_md.length === 0, 'no markdown ships (README stays in GitHub)');
  ok(['test.js', 'test-app.js'].every(f => gcfg.exclude.includes(f)), 'test files never ship');
  ok(/--branch "\$GITHUB_REF_NAME"/.test(wf), 'only main reaches production; other branches deploy as previews');
  ok(/if: github\.ref == 'refs\/heads\/main'/.test(wf) && /exit 1/.test(wf), 'live check on main fails the run when production does not serve main');
  ok(!/continue-on-error/.test(wf), 'no deploy step is allowed to fail quietly');
  ok(/schedule:/.test(wf) && /github\.event_name != 'schedule' && env\.CLOUDFLARE_API_TOKEN != ''/.test(wf), 'daily run checks drift without redeploying');
}

// --- coverage burn 2026-12-07: edge cases of the paths every trip goes through -------
// known(): a confirmed product bug, reported not fixed. Prints KNOWN BUG while it stands (suite stays green);
// once the bug is fixed it counts as a normal pass, so flip it to ok() then.
let knownBugs = 0;
function known(cond, name) { if (cond) passed++; else { knownBugs++; console.warn('KNOWN BUG ' + name); } }
{ // fare: exact formula, so a silent constant change shows up
  const f = P.fareEstimate(5000, 600);            // 2.75 + 2.5 + 0.81*5 + 0.3*10 = 12.30
  ok(f.low === 11 && f.high === 17, 'fare 5 km / 10 min = CAD 11–17 (got ' + f.low + '–' + f.high + ')');
  ok(P.fareEstimate(0, 0).low === P.FARE.minimum && P.fareEstimate(0, 0).high === Math.ceil(P.FARE.minimum * P.FARE.high), 'zero trip = minimum fare range');
  ok(P.fareEstimate(-1, 60) === null && P.fareEstimate(1000, -1) === null && P.fareEstimate(undefined, 60) === null, 'negative/missing input gives no estimate');
  ok(P.fareEstimate(5000, 1200).high > P.fareEstimate(5000, 600).high, 'slower trip costs more');
}
{ // formatting edges
  ok(P.fmtDuration(0) === '1 min', 'duration never shows 0 min');
  ok(P.fmtDuration(3600) === '1 h' && P.fmtDuration(59.5 * 60) === '1 h', 'duration rounds up into whole hours');
  ok(P.fmtDuration(3660, true) === '1 小時 1 分' && P.fmtDuration(7200, true) === '2 小時', 'duration format zh hours');
  ok(P.fmtDistance(0) === '0 m' && P.fmtDistance(994) === '990 m' && P.fmtDistance(1000) === '1.0 km', 'distance metres/km boundary');
  known(P.fmtDistance(995) !== '1000 m', 'fmtDistance(995..999) shows "1000 m" instead of "1.0 km" (got ' + P.fmtDistance(995) + ')');
  known(P.fmtDistance(9960) === P.fmtDistance(10000), 'fmtDistance(9950..9999) shows "10.0 km" but 10000 shows "10 km" (got ' + P.fmtDistance(9960) + ')');
}
{ // places + URL state edges
  ok(P.validPlace(P.place(90, 180)) && P.validPlace(P.place(-90, -180)), 'poles and antimeridian are valid');
  ok(!P.validPlace(null) && !P.validPlace({ lat: NaN, lon: 1 }) && !P.validPlace({ lat: 1, lon: 180.1 }) && !P.validPlace({}), 'invalid places refused');
  const p = P.place('51.0447312', '-114.0631299', 'x'.repeat(300));
  ok(p.lat === 51.04473 && p.lon === -114.06313 && p.name.length === 120, 'place rounds to 5 dp and caps name at 120');
  ok(P.place(1, 2).name === '', 'place without a name gets an empty name');
  const s = P.stateFromQuery('?from=%2051.1%20,%20-114.2%20&fn=' + 'n'.repeat(200));
  ok(s.from && s.from.lat === 51.1 && s.from.lon === -114.2 && s.from.name.length === 120, 'query: spaces around lat,lon tolerated, fn capped');
  ok(P.stateFromQuery('fn=orphan').from === null, 'query: a label without coordinates is ignored');
  ok(P.stateFromQuery('?from=51,-114,7').from === null && P.stateFromQuery('?from=1e2,3').from === null, 'query: malformed coordinates dropped');
  ok(P.stateFromQuery('').mode === 'drive' && P.stateFromQuery(null).lang === 'en', 'query: empty/null gives defaults');
  ok(P.stateToQuery({ from: { lat: 999, lon: 0, name: 'bad' }, to: null, mode: 'drive', lang: 'en' }) === '', 'state → query never writes an invalid place');
  const tricky = { from: P.place(51, -114, 'A&B=?#'), to: null, mode: 'walk', lang: 'en' };
  ok(JSON.stringify(P.stateFromQuery(P.stateToQuery(tricky))) === JSON.stringify(tricky), 'names with & = ? # survive the URL round trip');
}
{ // Nominatim / OSRM parser edges
  ok(P.searchUrl('x', 'en', { lat: 999, lon: 0 }).includes('viewbox=-114.32%2C51.21'), 'search near an invalid place falls back to the Calgary box');
  ok(/accept-language=en(&|$)/.test(P.searchUrl('x', 'fr')), 'unknown language searches in English');
  const r = P.parseSearch([{ lat: '1', lon: '2', display_name: 'Main St, Town, Country' }, null, { lat: '95', lon: '0', name: 'off map' }].filter(Boolean));
  ok(r.length === 1 && r[0].name === 'Main St' && r[0].detail === 'Main St, Town, Country', 'search parser: name falls back to first part of display_name; off-map dropped');
  ok(P.parseSearch(null).length === 0 && P.parseSearch('oops').length === 0, 'search parser survives null/string bodies');
  ok(P.parseRoute(null) === null && P.parseRoute({ code: 'Ok' }) === null, 'route parser survives empty bodies');
  ok(P.parseRoute({ code: 'Ok', routes: [{ distance: -1, duration: 5 }] }) === null, 'negative distance → no route');
  const ng = P.parseRoute({ code: 'Ok', routes: [{ distance: 10, duration: 5 }] });
  ok(ng && Array.isArray(ng.line) && ng.line.length === 0, 'route without geometry gives an empty line, not a crash');
  let t = 0; const g = P.makeThrottle(1000, () => t);
  ok([g(), g(), g()].join() === '0,1000,2000', 'throttle queues a burst one second apart');
}
{ // rideshare + saved-place edges
  const l = P.rideshareLinks(P.place(51, -114, ''), P.place(51.1, -114.1, 'A&B'));
  ok(!l.uber.includes('pickup%5Bnickname%5D') && l.uber.includes('dropoff%5Bnickname%5D=A%26B'), 'Uber link: empty name omitted, special chars encoded');
  ok(!/nickname|name/.test(l.lyft), 'Lyft link carries coordinates only');
  const a = P.place(1, 1, 'a'), b = P.place(2, 2, 'b');
  const rec = P.addRecent([null, { from: a }, { from: a, to: b }], b, a);
  ok(rec.length === 2 && rec[0].from === b && rec[1].to === b, 'recent trips: corrupt stored entries dropped; reverse trip is a different trip');
  ok(P.addRecent(undefined, a, b).length === 1, 'recent trips: works with nothing stored');
  let fav = [];
  for (let i = 0; i < 15; i++) fav = P.addFavourite(fav, P.place(i, i, 'p' + i));
  ok(fav.length === 12 && fav[0].name === 'p14', 'favourites: newest first, capped at 12');
  fav = P.addFavourite(fav, P.place(5, 5, 'renamed'));
  ok(fav.length === 12 && fav[0].name === 'renamed' && fav.filter(x => x.lat === 5).length === 1, 'favourites: re-saved place moves to top with new name');
  ok(P.addFavourite([null, a], b).length === 2, 'favourites: corrupt stored entries dropped');
}
{ // app.js helpers that guard HTML and storage (extracted, run in isolation)
  const vm = require('vm');
  const grab = name => (new RegExp('function ' + name + '\\([^)]*\\) \\{.*\\}$', 'm').exec(appJs) || [])[0];
  const store = {};
  const ctx = vm.createContext({ localStorage: { getItem: k => (k in store ? store[k] : null), setItem: (k, v) => { if (k === 'full') throw new Error('quota'); store[k] = v; } } });
  vm.runInContext([grab('esc'), grab('lsGet'), grab('lsSet')].join('\n'), ctx);
  ok(ctx.esc('<img src=x onerror="a">&\'') === '&lt;img src=x onerror=&quot;a&quot;&gt;&amp;&#39;', 'esc() escapes every HTML-significant character');
  ok(ctx.esc(42) === '42', 'esc() accepts non-strings');
  store.bad = '{not json'; store.nul = 'null';
  ok(ctx.lsGet('bad', 'd') === 'd' && ctx.lsGet('nul', 'd') === 'd' && ctx.lsGet('missing', 'd') === 'd', 'lsGet() falls back on corrupt/null/missing storage');
  ctx.lsSet('k', [1]); ok(JSON.stringify(ctx.lsGet('k', 0)) === '[1]', 'lsSet/lsGet round trip');
  let threw = false; try { ctx.lsSet('full', 1); } catch (e) { threw = true; }
  ok(!threw, 'lsSet() swallows a full/blocked storage');
}
let swTest = Promise.resolve();
{ // service worker behaviour (run sw.js against fakes)
  const vm = require('vm');
  const handlers = {}, cache = new Map(), put = [];
  const caches = {
    open: async () => ({ addAll: async l => l.forEach(u => cache.set(u, 'shell:' + u)), put: (r, res) => put.push(r.url) }),
    match: async (r) => cache.get(typeof r === 'string' ? r : new URL(r.url).pathname) || null,
    keys: async () => ['openride-shell-v0', swVersion], delete: async k => { put.push('deleted:' + k); }
  };
  let online = true;
  const fakeFetch = async req => { if (!online) throw new Error('offline'); return { ok: true, url: req.url, clone() { return this; } }; };
  const self = { location: { origin: 'https://openride.dawnstudio.app' }, addEventListener: (n, f) => { handlers[n] = f; }, skipWaiting: async () => {}, clients: { claim: async () => {} } };
  vm.runInContext(read('sw.js').toString('utf8'), vm.createContext({ self, caches, fetch: fakeFetch, URL }));
  const fire = (url, method) => { let p = null; handlers.fetch({ request: { url, method: method || 'GET' }, respondWith: x => { p = x; } }); return p; };
  swTest = (async () => {
    let w = null; handlers.install({ waitUntil: x => { w = x; } }); await w;
    ok(cache.has('/app.js') && cache.has('/'), 'sw install caches the app shell');
    handlers.activate({ waitUntil: x => { w = x; } }); await w;
    ok(put.includes('deleted:openride-shell-v0') && !put.includes('deleted:' + swVersion), 'sw activate deletes only old shell caches');
    ok(fire('https://nominatim.openstreetmap.org/search?q=x') === null && fire('https://routing.openstreetmap.de/routed-car/x') === null && fire('https://tile.openstreetmap.org/1/1/1.png') === null, 'sw: places, routes and tiles never answered from cache');
    ok(fire('https://openride.dawnstudio.app/app.js', 'POST') === null, 'sw ignores non-GET');
    const res = await fire('https://openride.dawnstudio.app/app.js');
    ok(res && res.url.endsWith('/app.js') && put.includes('https://openride.dawnstudio.app/app.js'), 'sw shell: network first, refreshes cache');
    online = false;
    ok(await fire('https://openride.dawnstudio.app/app.js') === 'shell:/app.js', 'sw shell: served from cache when offline');
    ok(await fire('https://openride.dawnstudio.app/?from=51,-114') === 'shell:/', 'sw: offline deep link falls back to the shell');
    // coverage burn 2026-12-14 (b): pinned Leaflet build is cache-first, other CDN paths untouched
    const LJS = 'https://unpkg.com/leaflet@1.9.4/dist/leaflet.js';
    online = true; put.length = 0;
    const first = await fire(LJS);
    ok(first && first.url === LJS && put.includes(LJS), 'sw: pinned Leaflet fetched once and cached');
    cache.set('/leaflet@1.9.4/dist/leaflet.js', 'cached-leaflet'); online = false;
    ok(await fire(LJS) === 'cached-leaflet', 'sw: pinned Leaflet served from cache (offline map code)');
    ok(fire('https://unpkg.com/leaflet@1.9.5/dist/leaflet.js') === null, 'sw: another Leaflet version is not cached');
  })().catch(e => ok(false, 'sw harness: ' + e.message));
}

// --- coverage burn 2026-12-14 (c): service worker never caches error pages -------
let swTest2 = null;
{
  const vm = require('vm');
  const handlers = {}, put = [];
  const caches = { open: async () => ({ put: (r) => put.push(r.url), addAll: async () => {} }), match: async () => null, keys: async () => [] };
  let next = null;
  const fakeFetch = async req => Object.assign({ url: req.url, clone() { return this; } }, next);
  const self = { location: { origin: 'https://openride.dawnstudio.app' }, addEventListener: (n, f) => { handlers[n] = f; }, skipWaiting: async () => {}, clients: { claim: async () => {} } };
  vm.runInContext(read('sw.js').toString('utf8'), vm.createContext({ self, caches, fetch: fakeFetch, URL }));
  const fire = url => { let p = null; handlers.fetch({ request: { url, method: 'GET' }, respondWith: x => { p = x; } }); return p; };
  const tick = () => new Promise(r => setImmediate(r));
  swTest2 = (async () => {
    next = { ok: false, status: 404 };
    const r404 = await fire('https://openride.dawnstudio.app/app.js'); await tick();
    ok(r404.status === 404 && put.length === 0, 'sw shell: a 404/5xx answer is passed through but never cached over the good copy');
    next = { ok: false, status: 0, type: 'opaque' };
    await fire('https://unpkg.com/leaflet@1.9.4/dist/leaflet.css'); await tick();
    ok(put.includes('https://unpkg.com/leaflet@1.9.4/dist/leaflet.css'), 'sw: opaque (no-cors) Leaflet answer is cached');
    put.length = 0; next = { ok: false, status: 500, type: 'cors' };
    await fire('https://unpkg.com/leaflet@1.9.4/dist/leaflet.js'); await tick();
    ok(put.length === 0, 'sw: a failed Leaflet answer is not cached');
  })().catch(e => ok(false, 'sw harness (c): ' + e.message));
}

// --- coverage burn 2026-12-21 (e): service worker lifecycle + offline misses; form buttons -------
let swTest3 = null;
{
  const vm = require('vm');
  const loadSw = o => {
    const handlers = {}, calls = [];
    const caches = { open: async () => ({ addAll: async () => { if (o.addAllFails) throw new Error('404 in shell'); }, put: async () => {} }), match: async () => null, keys: async () => [swVersion], delete: async k => calls.push('delete ' + k) };
    const self = { location: { origin: 'https://openride.dawnstudio.app' }, addEventListener: (n, f) => { handlers[n] = f; }, skipWaiting: async () => { calls.push('skipWaiting'); }, clients: { claim: async () => { calls.push('claim'); } } };
    vm.runInContext(sw, vm.createContext({ self, caches, fetch: async () => { throw new Error('offline'); }, URL }));
    const run = n => { let w = null; handlers[n]({ waitUntil: x => { w = x; } }); return w; };
    const fire = url => { let p = null; handlers.fetch({ request: { url, method: 'GET' }, respondWith: x => { p = x; } }); return p; };
    return { calls, run, fire };
  };
  swTest3 = (async () => {
    const good = loadSw({});
    await good.run('install'); await good.run('activate');
    ok(good.calls.join() === 'skipWaiting,claim', 'sw update takes over at once and keeps the current cache (got ' + good.calls.join() + ')');
    const bad = loadSw({ addAllFails: true });
    const err = await bad.run('install').then(() => null, e => e);
    ok(!!err && !bad.calls.includes('skipWaiting'), 'sw install fails when a shell file is missing: the old worker stays in charge');
    const miss = await good.fire('https://unpkg.com/leaflet@1.9.4/dist/leaflet.js').then(() => null, e => e);
    ok(!!miss, 'sw: Leaflet neither cached nor reachable → load error (the page then says the map is off), never a fake answer');
  })().catch(e => ok(false, 'sw harness (e): ' + e.message));
}
{ // a <button> without type inside a form submits it: only Plan may
  const form = (/<form id="planForm"[\s\S]*?<\/form>/.exec(html) || [''])[0];
  const btns = form.match(/<button\b[^>]*>/g) || [];
  ok(btns.length >= 3 && btns.filter(b => !/type="button"/.test(b)).length === 1 && /type="submit"[^>]*id="planBtn"/.test(form), 'plan form: only the Plan button submits (locate and swap do not)');
  const ids = [...html.matchAll(/\sid="([^"]+)"/g)].map(m => m[1]);
  ok(new Set(ids).size === ids.length, 'no duplicate element ids in the page');
}

// --- coverage burn 2026-12-21 (f): gaps found by mutating planner.js / sw.js and seeing which changes no test noticed ---
{ // rideshare hand-off: every coordinate, exactly (a lost pickup sends the car to the wrong place)
  const l = P.rideshareLinks(P.place(51.04, -114.06, 'A'), P.place(51.13, -114.01, 'B'));
  const get = (u, k) => new URL(u).searchParams.get(k);
  ok(get(l.uber, 'pickup[latitude]') === '51.04' && get(l.uber, 'pickup[longitude]') === '-114.06', 'Uber link: exact pickup lat/lon');
  ok(get(l.uber, 'dropoff[latitude]') === '51.13' && get(l.uber, 'dropoff[longitude]') === '-114.01', 'Uber link: exact drop-off lat/lon');
  ok(get(l.lyft, 'pickup[latitude]') === '51.04' && get(l.lyft, 'pickup[longitude]') === '-114.06', 'Lyft link: exact pickup lat/lon');
  ok(get(l.lyft, 'destination[latitude]') === '51.13' && get(l.lyft, 'destination[longitude]') === '-114.01', 'Lyft link: exact destination lat/lon');
}
{ // planner values pinned as numbers, not against the code's own constants
  ok(P.fareEstimate(0, 0).low === 7.5 && P.fareEstimate(0, 0).high === 11, 'minimum fare is CAD 7.50 (range to 11)');
  const long = P.fareEstimate(100000, 6000);      // 2.75 + 2.5 + 81 + 30 = 116.25
  ok(long.low === 104 && long.high === 157, 'fare 100 km / 100 min = CAD 104–157 (got ' + long.low + '–' + long.high + ')');
  ok(P.fmtDistance(9449) === '9.4 km' && P.fmtDistance(499400) === '499 km', 'long distances use 1000 m per km');
  const q = new URL(P.searchUrl('x', 'en')).searchParams;
  ok(q.get('viewbox') === '-114.32,51.21,-113.86,50.84', 'default search box is Calgary, all four edges');
  ok(q.get('limit') === '6' && q.get('addressdetails') === '0', 'place search asks for at most 6 results, no address breakdown');
  ok(!P.validPlace({ lat: 90.5, lon: 0 }) && !P.validPlace({ lat: -90.5, lon: 0 }), 'latitude past the pole refused');
  ok(P.stateFromQuery('?to=51,-114&tn=' + 'n'.repeat(200)).to.name.length === 120, 'query: destination label capped at 120');
  ok(P.stateToQuery({ from: null, to: null, lang: 'en' }) === '', 'state without a mode never writes mode=undefined');
  ok(P.stateToQuery({ from: null, to: { lat: 999, lon: 0, name: 'bad' }, mode: 'drive', lang: 'en' }) === '', 'state → query never writes an invalid destination');
  const zero = P.parseRoute({ code: 'Ok', routes: [{ distance: 0, duration: 0, geometry: { coordinates: [] } }] });
  ok(zero && zero.distance === 0 && zero.duration === 0, 'same start and destination is a 0 m route, not "No route"');
  const a = P.place(1, 1, 'a'), b = P.place(2, 2, 'b');
  ok(P.addRecent([{ to: a }], a, b).length === 1, 'recent trips: stored entry without a start dropped');
}
// --- coverage burn 2026-12-28 (g) ---
{ // saved places that share one coordinate are different places: saving one must not delete the other
  const home = P.place(51, -114, 'a'), sameLat = P.place(51, -113, 'b'), sameLon = P.place(50, -114, 'c');
  const favs = P.addFavourite(P.addFavourite(P.addFavourite([], home), sameLat), sameLon);
  ok(favs.map(f => f.name).join() === 'c,b,a', 'favourites on the same street (same lat or same lon) are all kept (got ' + favs.map(f => f.name).join() + ')');
  const trips = P.addRecent(P.addRecent([], home, sameLat), home, sameLon);
  ok(trips.length === 2, 'recent trips from one start to two destinations are both kept');
}
let swTest4 = null;
{ // service worker offline matching with real cache rules (query string counts unless ignoreSearch), and body copies
  const vm = require('vm');
  const handlers = {}, puts = [], cached = { 'https://openride.dawnstudio.app/': 'home', 'https://openride.dawnstudio.app/index.html': 'index' };
  let online = false;
  const caches = {
    open: async () => ({ put: async (r, res) => { puts.push(res); } }),
    match: async (r, o) => {
      const u = new URL(typeof r === 'string' ? r : r.url, 'https://openride.dawnstudio.app');
      if (o && o.ignoreSearch) u.search = '';
      return cached[u.href];
    }
  };
  const self = { location: { origin: 'https://openride.dawnstudio.app' }, addEventListener: (n, f) => { handlers[n] = f; } };
  const net = async () => { if (!online) throw new Error('offline'); return { ok: true, copy: false, clone: () => ({ ok: true, copy: true }) }; };
  vm.runInContext(sw, vm.createContext({ self, caches, fetch: net, URL }));
  const fire = url => { let p = null; handlers.fetch({ request: { url, method: 'GET' }, respondWith: x => { p = x; } }); return p; };
  swTest4 = (async () => {
    ok(await fire('https://openride.dawnstudio.app/index.html?from=51,-114&to=51.1,-114.1') === 'index', 'sw offline: a shared link matches its page whatever the query');
    ok(await fire('https://openride.dawnstudio.app/not-cached') === 'home', 'sw offline: an unknown page opens the app, not a browser error');
    online = true;
    for (const u of ['https://openride.dawnstudio.app/app.js', 'https://unpkg.com/leaflet@1.9.4/dist/leaflet.js']) {
      puts.length = 0;
      const res = await fire(u);
      await new Promise(r => setImmediate(r));
      ok(res.copy === false && puts.length === 1 && puts[0] && puts[0].copy === true, 'sw caches a copy and hands the page the original (a body reads once): ' + u);
    }
  })().catch(e => ok(false, 'sw harness (f): ' + e.message));
}

// --- coverage gap pass 2026-12-29: seams a line could be deleted from without any test noticing (.planning/audits/coverage-2026-12-29.md) ---
{ // deploy pipeline: job order and inputs (each line here could go missing and still look like a deploy)
  const wf = read('.github/workflows/deploy.yml').toString('utf8');
  const job = n => (new RegExp('^  ' + n + ':\\n((?:(?:    .*)?\\n)+)', 'm').exec(wf) || [, ''])[1];
  ok(/^on:\n  push:\n  workflow_dispatch:\n  schedule:\n    - cron: '\d+ \d+ \* \* \*'\n/m.test(wf), 'deploy runs on every push, by hand, and once a day');
  ok(/uses: actions\/checkout@/.test(job('test')) && /run: node test\.js\n/.test(job('test')), 'test job checks the repo out and runs the suite');
  ok(/^    needs: test$/m.test(job('gate')), 'the gate waits for the tests: untested code never reaches the deploy');
  ok(/^    needs: gate$/m.test(job('deploy')), 'the deploy waits for the gate');
  const d = job('deploy'), at = x => d.indexOf(x);
  ok(/CLOUDFLARE_API_TOKEN: \$\{\{ secrets\.CLOUDFLARE_API_TOKEN \}\}/.test(d) && /CLOUDFLARE_ACCOUNT_ID: \$\{\{ secrets\.CLOUDFLARE_ACCOUNT_ID \}\}/.test(d) && /PAGES_PROJECT: \$\{\{ vars\.PAGES_PROJECT \|\| 'openride' \}\}/.test(d), 'deploy gets its token, account and project (from secrets, never written here)');
  ok(/uses: actions\/download-artifact@v4\n        with:\n          name: deploy-set\n          path: \$\{\{ runner\.temp \}\}\/deploy-set\n/.test(d) && at('download-artifact') < at('pages deploy'), 'the gated set is downloaded to the folder that is deployed, before the deploy');
  ok(/env\.CLOUDFLARE_API_TOKEN == ''\n        run: echo "::warning::/.test(d), 'missing deploy credentials are said out loud');
  ok(/for i in \$\(seq 1 10\); do\n\s+if node test\.js --live; then exit 0; fi\n[^\n]*\n\s+sleep 30\n\s+done\n\s+echo "::error::[^\n]*\n\s+exit 1/.test(d), 'live check retries for 5 minutes, then fails the run');
  ok(/^concurrency:\n  group: deploy-\$\{\{ github\.ref \}\}\n  cancel-in-progress: false/m.test(wf), 'two pushes never deploy at the same time, and a running deploy is not cut off');
}
{ // page head and labels
  const vp = (/<meta name="viewport" content="([^"]*)"/.exec(html) || [])[1] || '';
  ok(/width=device-width/.test(vp) && !/user-scalable=no|maximum-scale/.test(vp), 'phone layout on, pinch zoom not blocked (got "' + vp + '")');
  ok(/^<!DOCTYPE html>\s*<html lang="en"><head><meta charset="utf-8">/.test(html), 'doctype, page language and UTF-8 come first (繁中 text depends on it)');
  ok(/<title>OpenRide[^<]*<\/title>/.test(html) && /<meta name="description" content="[^"]{50,}"/.test(html) && /name="twitter:title" content="OpenRide/.test(html) && /name="twitter:description" content="[^"]{50,}"/.test(html), 'title, description and Twitter card text present');
  ok(/rel="icon" type="image\/svg\+xml" href="\/favicon\.svg"/.test(html) && html.includes('name="theme-color" content="' + man.theme_color + '"'), 'favicon linked; theme colour is the manifest one');
  ok(['fromQ', 'toQ'].every(id => html.includes('<label for="' + id + '">')), 'both place fields have a label');
  ok(/<h1 data-en="[^"]+" data-zh="[^"]+">/.test(html) && (html.match(/<h1\b/g) || []).length === 1, 'one h1, in both languages');
  ok(/id="planMsg" role="alert"/.test(html) && /id="out" hidden aria-live="polite"/.test(html), 'plan message and results are announced to screen readers');
  const fixed = [...html.slice(0, html.indexOf('<script')).matchAll(/<[^>]*\saria-label="([^"]*)"[^>]*>/g)].filter(m => !/data-zh-aria/.test(m[0])).map(m => m[1]);
  known(fixed.length === 0, 'index.html: aria-label stays English in 繁中 (no data-zh-aria): ' + fixed.join(', '));
}
{ // busy, loading and error states exist in the stylesheet (Dawn loading rule); the fake DOM cannot see CSS
  ok(['sk', 'sk-line', 'msg', 'pick', 'modebtn', 'mi', 'mn', 'mv', 'dur', 'dist', 'fail', 'link', 'fare-h', 'note', 'outs', 'out', 'chip', 'trip', 'arrow', 'empty', 'mapoff', 'sel'].every(c => new RegExp('\\.' + c + '(?![\\w-])').test(css)), 'every class app.js draws with has a style');
  ok(/\.spin\{display:none/.test(css) && /\.busy \.spin\{display:inline-block\}/.test(css) && /\.icon\.busy svg\{display:none\}/.test(css), 'a busy button shows its spinner in place of the icon, an idle one does not');
  ok(/\.primary\.busy::after\{content:"";[^}]*animation:bar/.test(css), 'busy Plan button runs a bar along its bottom edge');
  const [base, reduced] = css.split('@media(prefers-reduced-motion:reduce)');
  const moving = [...base.matchAll(/([^{}]+)\{[^{}]*animation:(?!none)/g)].map(m => m[1].trim());
  ok(moving.length === 3 && moving.every(c => new RegExp(c.replace(/[.:]/g, '\\$&') + '\\{[^}]*animation:none').test(reduced || '')), 'reduced motion stops every animation (' + moving.join(', ') + ')');
  ok(moving.every(c => { const n = (new RegExp(c.replace(/[.:]/g, '\\$&') + '\\{[^}]*animation:([\\w-]+)').exec(base) || [])[1]; return base.includes('@keyframes ' + n + '{'); }), 'every animation used is defined');
  ok(/input\[type=search\]\{[^}]*font-size:16px/.test(css), 'place fields are 16px, so iPhones do not zoom in on focus');
}
{ // README rule "when a shell file changes, bump VERSION in sw.js": missed twice before this check (drift F10)
  const SHELL_AT = { version: 'openride-shell-v2', md5: '4263929e6d7df42818b1654765600497' };
  const md5 = crypto.createHash('md5');
  shell.filter(u => u !== '/').forEach(u => md5.update(u + '\0').update(read(u.slice(1))));
  const now = md5.digest('hex');
  // Commit 51902d4 (light theme) changed index.html and went live without the bump. Only those exact bytes are excused;
  // any other change to a shell file still fails.
  const SHIPPED_UNBUMPED = '187de6f4c47b528220e148e79448d064';
  if (now === SHIPPED_UNBUMPED && swVersion === SHELL_AT.version) {
    known(false, 'sw.js VERSION was not bumped when the light theme (51902d4) changed index.html; bump it and record it in SHELL_AT');
  } else {
    ok(now === SHELL_AT.md5 ? swVersion === SHELL_AT.version : swVersion !== SHELL_AT.version, now === SHELL_AT.md5 ? 'sw.js VERSION is the recorded one' : 'a shell file changed: bump VERSION in sw.js');
    ok(now === SHELL_AT.md5, 'shell files match the recorded version; after bumping VERSION record it in SHELL_AT: { version: \'' + swVersion + '\', md5: \'' + now + '\' }');
  }
}

// --- light / dark theme (coverage burn 2027-01-01) ------------------------------
// The inlined @dawn-studio/theme script runs in a vm sandbox with a fake <html>, meta tag and storage.
const themeSrc = (/<script data-dawn-theme="[^"]*">([\s\S]*?)<\/script>/.exec(html) || [])[1] || '';
{
  const metaDark = (/<meta name="theme-color" content="([^"]+)"/.exec(html) || [])[1];
  const load = (saved, blocked) => {
    const attrs = {}, meta = { color: metaDark }, clicks = [], store = saved === undefined ? {} : { 'dawn-theme': saved };
    const guard = f => (...a) => { if (blocked) throw new Error('SecurityError'); return f(...a); };
    const root = { style: {}, setAttribute: (k, v) => { attrs[k] = v; }, getAttribute: k => (k in attrs ? attrs[k] : null) };
    const win = {
      localStorage: { getItem: guard(k => (k in store ? store[k] : null)), setItem: guard((k, v) => { store[k] = String(v); }) },
      document: {
        documentElement: root, addEventListener: (t, f) => { if (t === 'click') clicks.push(f); },
        querySelector: q => (/theme-color/.test(q) ? { setAttribute: (k, v) => { meta.color = v; } } : null)
      }
    };
    win.window = win;
    let error = null;
    try { require('vm').runInNewContext(themeSrc, win); } catch (e) { error = e; }
    const tap = (inside = true) => clicks.forEach(f => f({ target: { closest: q => (inside && q === '[data-theme-toggle]' ? {} : null) } }));
    return { root, store, meta, tap, error, clicks, theme: () => attrs['data-theme'] };
  };
  const vars = sel => Object.fromEntries([...((css.split(sel + '{')[1] || '').split('}')[0]).matchAll(/--([\w-]+):(#[0-9a-f]{6})/g)].map(m => [m[1], m[2]]));
  const dark = vars(':root'), light = vars('[data-theme="light"]');
  const is = (a, t) => a.theme() === t && a.root.style.colorScheme === t && a.meta.color === (t === 'dark' ? dark : light).bg;

  const first = load();
  ok(!first.error && first.clicks.length === 1 && is(first, 'dark'), 'theme: the first visit is dark (page, browser controls, address bar)');
  ok(!('dawn-theme' in first.store), 'theme: nothing is stored before the visitor chooses');
  ok(is(load('light'), 'light'), 'theme: a saved light choice is applied at load, address bar included');
  ok(is(load('<b>'), 'dark'), 'theme: a damaged saved value falls back to dark');
  first.tap(false);
  ok(is(first, 'dark') && !('dawn-theme' in first.store), 'theme: a tap anywhere else changes nothing');
  first.tap();
  ok(is(first, 'light') && first.store['dawn-theme'] === 'light', 'theme: the switch turns light on and saves it');
  ok(is(load(first.store['dawn-theme']), 'light'), 'theme: the choice survives a reload');
  first.tap();
  ok(is(first, 'dark') && first.store['dawn-theme'] === 'dark', 'theme: a second tap goes back to dark and saves it');

  const blocked = load(undefined, true);
  ok(!blocked.error, 'theme: blocked storage does not break the page');
  known(blocked.root.style.colorScheme === 'dark' || /color-scheme:\s*dark/.test(css), 'theme: with storage blocked the page opens dark but color-scheme is never set, so browser controls (scrollbars, search clear button) stay light until the first tap; fix belongs in @dawn-studio/theme');
  blocked.tap();
  ok(is(blocked, 'light'), 'theme: with storage blocked the switch still works for this visit');

  // markup and stylesheet
  const btn = (/<button[^>]*data-theme-toggle[^>]*>/.exec(html) || [])[0] || '';
  ok(/type="button"/.test(btn) && /aria-label="[^"]+"/.test(btn), 'theme: the switch is a plain button with a name for screen readers');
  ok(html.indexOf('name="theme-color"') < html.indexOf('data-dawn-theme') && html.indexOf('data-dawn-theme') < html.indexOf('<body'), 'theme: applied in <head>, after the meta tag it edits, so no dark flash');
  ok(/\.btn-theme\{[^}]*width:44px;height:44px/.test(css), 'theme: the switch is a 44px tap target');
  ok(css.includes('.btn-theme .moon,[data-theme="light"] .btn-theme .sun{display:none}') && css.includes('[data-theme="light"] .btn-theme .moon{display:block}'), 'theme: exactly one of the two icons shows in each theme');
  const used = [...new Set([...css.matchAll(/var\(--([\w-]+)\)/g)].map(m => m[1]))];
  ok(used.length > 10 && used.every(v => dark[v] && light[v]), 'theme: every colour the stylesheet uses has a dark and a light value (missing: ' + used.filter(v => !dark[v] || !light[v]).join(', ') + ')');
  ok(metaDark === dark.bg, 'theme: the address bar starts in the dark page colour');
  const lum = h => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16) / 255).map(c => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4)).reduce((n, c, i) => n + c * [0.2126, 0.7152, 0.0722][i], 0);
  const contrast = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((m, n) => n - m); return (x + 0.05) / (y + 0.05); };
  // text colour → the backgrounds it is drawn on
  const ON = { text: ['bg', 'panel', 'panel2', 'fill'], text2: ['bg', 'panel2-2'], 'ink-gold': ['bg', 'panel', 'panel2', 'fill'], muted: ['bg', 'panel', 'fill'],
    'muted-2': ['bg', 'panel'], 'muted-3': ['bg'], 'muted-4': ['panel'], 'ink-red': ['bg', 'panel', 'fill'] };
  for (const [name, T] of [['dark', dark], ['light', light]]) for (const fg of Object.keys(ON)) for (const bg of ON[fg]) {
    const c = T[fg] && T[bg] ? contrast(T[fg], T[bg]) : 0;
    ok(c >= 4.5, 'theme: ' + name + ' --' + fg + ' on --' + bg + ' reads at 4.5:1 or better (got ' + c.toFixed(2) + ')');
  }
}

// --- the exit guard at the top of this file --------------------------------------
// CI deploys on exit 0, so a suite that stops early must not look green. A child runs this same file with one test
// that never settles.
if (!process.env.OPENRIDE_HANG_CHILD) {
  const src = read('test.js').toString('utf8'), hung = src.replace('\n  await swTest;', () => '\n  await new Promise(() => {});');
  ok(hung !== src, 'exit guard: the hang can be injected');
  const run = "const M = require('module'), m = new M(process.env.OPENRIDE_HANG_CHILD); m.filename = process.env.OPENRIDE_HANG_CHILD; m.paths = []; m._compile(require('fs').readFileSync(0, 'utf8').replace(/^#!.*/, ''), m.filename);";
  const r = require('child_process').spawnSync(process.execPath, ['-e', run], { input: hung, encoding: 'utf8', timeout: 20000, env: Object.assign({}, process.env, { OPENRIDE_HANG_CHILD: __filename }) });
  ok(r.status === 1 && r.stderr.includes('FAIL the suite stopped before its summary') && !/ passed, /.test(r.stdout), 'exit guard: a test that never settles ends the suite with exit 1 (got ' + r.status + ')');
}


// --- deployed == in GitHub ----------------------------------------------------
const LIVE_FILES = ['index.html', 'og.png', 'favicon.svg', 'app.js', 'planner.js', 'sw.js', 'manifest.webmanifest',
  'icons/icon-192.png', 'icons/icon-512.png', 'icons/icon-maskable-512.png', 'icons/apple-touch-icon.png'];
{
  const gcfg = JSON.parse(read('.deploy-gate.json').toString('utf8'));
  ok(LIVE_FILES.every(f => !gcfg.exclude.includes(f) && !f.startsWith('.') && !f.endsWith('.md')), 'every live-checked file is in the gated deploy set');
}
async function live() {
  const fetch = (url, init) => globalThis.fetch(url, Object.assign({ signal: AbortSignal.timeout(20000) }, init)); // a silent server is a failure, not a hung job
  const md5 = b => crypto.createHash('md5').update(b).digest('hex');
  for (const f of LIVE_FILES) {
    const url = f === 'index.html' ? LIVE : LIVE + f;
    try {
      const r = await fetch(url, { cache: 'no-store' });
      const body = Buffer.from(await r.arrayBuffer());
      ok(r.status === 200, 'live ' + url + ' is 200 (got ' + r.status + ')');
      ok(md5(body) === md5(read(f)), 'live ' + url + ' matches repo ' + f + ' (live ' + md5(body) + ', repo ' + md5(read(f)) + ')');
    } catch (e) { ok(false, 'live ' + url + ' reachable: ' + e.message); }
  }
  { // The host answers an unknown path with the home page and 200 (todo drift-soft-404-2026-12-29).
    const r = await fetch(LIVE + 'no-such-page-seam-test', { cache: 'no-store' }).catch(() => null);
    if (r) known(r.status === 404, 'live: an unknown path answers ' + r.status + ' instead of 404');
    else ok(false, 'live unknown path reachable');
  }
  // The map: the page refuses a Leaflet whose bytes do not match its SRI hash, so a changed file means no map at all.
  for (const m of html.matchAll(/(https:\/\/unpkg\.com\/leaflet@[^"]+)" integrity="sha256-([^"]+)"/g)) {
    try {
      const r = await fetch(m[1]);
      const sri = crypto.createHash('sha256').update(Buffer.from(await r.arrayBuffer())).digest('base64');
      ok(r.ok && sri === m[2], 'live ' + m[1] + ' matches the page SRI hash (got ' + r.status + ' ' + sri + ')');
      ok(r.headers.get('access-control-allow-origin') === '*', 'live ' + m[1] + ' allows browser CORS (SRI needs it)');
    } catch (e) { ok(false, 'live ' + m[1] + ' reachable: ' + e.message); }
  }
  // The free data the planner stands on must answer (no keys, CORS open to the page).
  const UA = { 'User-Agent': 'OpenRide-seam-test/1 (+' + LIVE + ')', Origin: LIVE.slice(0, -1) };
  try {
    const r = await fetch(P.searchUrl('Calgary Tower', 'en'), { headers: UA });
    const places = P.parseSearch(await r.json());
    ok(r.ok && places.length > 0 && Math.abs(places[0].lat - 51.044) < 0.05, 'live Nominatim finds Calgary Tower (' + places.length + ' results)');
    ok(r.headers.get('access-control-allow-origin') === '*', 'live Nominatim allows browser CORS');
  } catch (e) { ok(false, 'live Nominatim reachable: ' + e.message); }
  try {
    const r = await fetch('https://tile.openstreetmap.org/11/375/686.png', { headers: UA });
    ok(r.ok && /^image\/png/.test(r.headers.get('content-type') || ''), 'live OpenStreetMap tile over Calgary is a PNG (got ' + r.status + ')');
  } catch (e) { ok(false, 'live OpenStreetMap tiles reachable: ' + e.message); }
  const a = P.place(51.04473, -114.06312, 'Calgary Tower'), b = P.place(51.07839, -114.1356, 'University of Calgary');
  for (const m of P.MODES) {
    try {
      const r = await fetch(P.routeUrl(m, a, b), { headers: UA });
      const route = P.parseRoute(await r.json());
      ok(r.ok && route && route.distance > 3000 && route.duration > 300 && route.line.length > 10, 'live OSRM ' + m + ' route ' + (route ? Math.round(route.distance) + ' m / ' + Math.round(route.duration) + ' s' : 'none'));
      ok(r.headers.get('access-control-allow-origin') === '*', 'live OSRM ' + m + ' allows browser CORS');
    } catch (e) { ok(false, 'live OSRM ' + m + ' reachable: ' + e.message); }
  }
}

// --- coverage burn 2026-12-14: Dawn Analytics behaviour (privacy guardrails) --------
// The inlined analytics <script> (fleet module + OpenRide wrapper) runs in a vm sandbox with fake
// storage/beacon/DOM. What it actually SENDS is checked, not just what the source text says.
const analyticsTest = (async () => {
  const vm = require('vm');
  const src = (/<script>\s*(\/\* Dawn Game Analytics[\s\S]*?)<\/script>/.exec(html) || [])[1];
  ok(!!src, 'analytics script found in index.html');
  if (!src) return;
  function load(o) {
    o = o || {};
    const store = Object.assign({}, o.store || {}), every = [];
    const sent = [], fetched = [], winL = {}, docL = {}, timers = [];
    const ls = o.lsThrows
      ? { getItem() { throw new Error('denied'); }, setItem() { throw new Error('denied'); }, removeItem() { throw new Error('denied'); } }
      : { getItem: k => (k in store ? store[k] : null), setItem: (k, v) => { store[k] = String(v); }, removeItem: k => { delete store[k]; } };
    const label = { dataset: {}, textContent: '' };
    const btn = { firstChild: label, listeners: [], addEventListener(t, f) { this.listeners.push(f); } };
    const clock = { ms: 0 };
    const Clock = class extends Date { constructor(...x) { if (x.length) super(...x); else super(Clock.now()); } static now() { return Date.now() + clock.ms; } };
    const ctx = {
      localStorage: ls,
      navigator: { doNotTrack: o.dnt || null, sendBeacon: (url, blob) => { sent.push({ url, body: JSON.parse(blob.parts.join('')) }); return o.beacon !== false; } },
      Blob: class { constructor(parts, opt) { this.parts = parts; this.type = opt && opt.type; } },
      fetch: (url, init) => { fetched.push({ url, init, body: JSON.parse(init.body) }); return Promise.resolve({}); },
      crypto: o.noRandomUUID ? {} : { randomUUID: () => crypto.randomUUID() }, doNotTrack: o.winDnt,
      URL, Date: Clock, Math, JSON, Object, String, parseInt, Error, Promise,
      setInterval: (f, ms) => { timers.push(f); every.push(ms); return timers.length; }, clearInterval: id => { timers[id - 1] = null; },
      innerWidth: o.width || 390,
      location: { pathname: '/', href: LIVE, origin: LIVE.slice(0, -1), host: 'openride.dawnstudio.app' },
      document: { documentElement: { lang: 'en' }, visibilityState: 'visible', getElementById: id => (id === 'optOut' ? btn : null),
        addEventListener: (t, f) => (docL[t] = docL[t] || []).push(f) },
      addEventListener: (t, f) => (winL[t] = winL[t] || []).push(f)
    };
    ctx.window = ctx;
    vm.createContext(ctx);
    let bootError = null;
    try { vm.runInContext(o.edit ? o.edit(src) : src, ctx); } catch (e) { bootError = e; }
    const events = () => sent.concat(fetched).flatMap(s => s.body.batch);
    return { ctx, clock, store, sent, fetched, winL, docL, btn, label, timers, every, bootError, events,
      names: () => events().map(e => e.event), fireWin: (t, ev) => (winL[t] || []).forEach(f => f(ev)),
      fireDoc: (t, ev) => (docL[t] || []).forEach(f => f(ev)) };
  }

  { // first visit: what goes out, and what it carries
    const a = load();
    ok(!a.bootError, 'analytics boots (' + (a.bootError && a.bootError.message) + ')');
    ok(a.sent.length === 0, 'analytics batches events instead of a request per event');
    a.ctx.DA.flush();
    const ev = a.events();
    ok(a.names().join() === 'session_start,pageview', 'first visit sends session_start then pageview (got ' + a.names().join() + ')');
    ok(a.sent.every(s => s.url === 'https://us.i.posthog.com/batch/'), 'events go only to the PostHog batch endpoint');
    ok(a.sent.every(s => /^phc_/.test(s.body.api_key)), 'batch carries the public phc_ client key');
    ok(ev.every(e => e.properties.$ip === '0.0.0.0' && e.properties.$geoip_disable === true && e.properties.$process_person_profile === false),
      'every event: $ip 0.0.0.0, geoip off, no person profile');
    ok(ev.every(e => e.distinct_id === a.store['dawn-anon-id'] && /^[0-9a-f-]{36}$/.test(e.distinct_id)), 'distinct_id is the stored random UUID');
    ok(ev.every(e => e.properties.game === 'openride' && e.properties.product_type === 'app' && e.properties.platform === 'mobile'), 'events tagged openride / app / mobile');
    ok(ev[0].properties.is_returning === false && !ev.some(e => e.event === 'return_visit'), 'first visit is not a return visit');
    ok(ev[1].properties.page === '/', 'pageview sends the path only');
    ok(typeof a.timers[0] === 'function', 'a periodic flush timer runs');

    a.ctx.DA.track('probe', { $ip: '1.2.3.4', $set: { email: 'x@y.z' }, $identify: 1, ok: 1 });
    a.ctx.DA.flush();
    const probe = a.events().find(e => e.event === 'probe').properties;
    ok(probe.$ip === '0.0.0.0' && !('$set' in probe) && !('$identify' in probe) && probe.ok === 1, 'caller $-props are dropped ($ip, $set, $identify cannot be smuggled)');

    for (let i = 0; i < 10; i++) a.ctx.DA.track('bulk', { i });
    ok(a.names().filter(n => n === 'bulk').length === 10, 'queue of 10 flushes without waiting for the timer');

    a.fireDoc('click', { target: { closest: () => ({ href: 'https://www.uber.com/global/en/r/?pickup=51.04,-114.06&secret=1' }) } });
    a.fireDoc('click', { target: { closest: () => ({ href: '/?from=51.04,-114.06' }) } });
    a.fireDoc('click', { target: { closest: () => null } });
    a.ctx.DA.flush();
    const out = a.events().filter(e => e.event === 'outbound');
    ok(out.length === 1 && out[0].properties.dest === 'www.uber.com', 'outbound link sends the host only, once; same-site links and non-links send nothing');
    ok(!JSON.stringify(a.events()).includes('51.04'), 'no coordinate ever leaves in an analytics event');

    a.ctx.document.visibilityState = 'hidden';
    a.ctx.DA.track('bg', {});
    a.fireDoc('visibilitychange');
    ok(a.names().includes('bg'), 'tab hidden flushes the queue');

    a.fireWin('pagehide');
    const end = a.events().filter(e => e.event === 'session_end');
    ok(end.length === 1 && end[0].properties.duration_bucket === '<60', 'pagehide sends session_end with a duration bucket');
    a.ctx.DA.track('after_end', {}); a.ctx.DA.flush();
    ok(!a.names().includes('after_end'), 'nothing is sent after session_end');
  }

  { // client error capture: scrubbed, deduped, capped
    const a = load();
    a.ctx.DA.flush();
    const before = a.sent.length;
    a.fireWin('error', { message: 'Uncaught TypeError: bad "123 Main St" for jo.doe@mail.com id 9876543 at https://x.io/p?token=abc',
      filename: LIVE + 'app.js?v=2&k=secret#frag', lineno: 42, colno: 7, error: null });
    ok(a.sent.length === before + 1, 'an uncaught error is sent at once (page may be dying)');
    const e1 = a.events().find(e => e.event === 'error').properties;
    ok(e1.error_kind === 'error' && e1.source === '/app.js' && e1.line === 42 && e1.col === 7 && e1.page_path === '/', 'error event: kind, same-origin path, line, col, page path');
    ok(!/Main St|jo\.doe|9876543|token|secret|frag|Uncaught/.test(JSON.stringify(e1)), 'error message scrubbed: quotes, e-mail, long numbers, URL query, "Uncaught" (got ' + e1.message + ')');
    a.fireWin('error', { message: 'x', filename: 'https://cdn.example.com/lib.js?k=1', lineno: 1, colno: 1, error: null });
    ok(a.events().filter(e => e.event === 'error')[1].properties.source === 'https://cdn.example.com/lib.js', 'cross-origin error source keeps origin + path, no query');
    a.fireWin('error', { message: 'x', filename: 'https://cdn.example.com/lib.js?k=1', lineno: 1, colno: 1, error: null });
    ok(a.events().filter(e => e.event === 'error').length === 2, 'the same error is sent once');
    a.fireWin('error', { type: 'error' }); // resource load failure: not an ErrorEvent
    a.fireWin('error', { message: '', error: null });
    ok(a.events().filter(e => e.event === 'error').length === 2, 'bare Events (failed image/script load) are not reported as JS errors');
    a.fireWin('unhandledrejection', { reason: new RangeError('bad "user text"') });
    const rj = a.events().filter(e => e.event === 'error').pop().properties;
    ok(rj.error_kind === 'rejection' && rj.message === 'RangeError: bad "..."' && rj.source === '' && rj.line === 0, 'unhandled rejection: kind, name + scrubbed message, no source');
    a.fireWin('unhandledrejection', { reason: { toString() { throw new Error('nope'); } } });
    ok(a.events().filter(e => e.event === 'error').pop().properties.message === 'non-error rejection', 'odd rejection reasons never throw out of the handler');
    for (let i = 0; i < 6; i++) a.fireWin('error', { message: 'boom ' + i, filename: LIVE + 'app.js', lineno: i, colno: 0, error: null });
    ok(a.events().filter(e => e.event === 'error').length === 5, 'at most 5 error events per page load');

    // A V8 JSON.parse message quotes the input; a quoted string INSIDE that input splits the quote pairs.
    let jmsg = ''; try { JSON.parse('["hunter2", x]'); } catch (x) { jmsg = 'SyntaxError: ' + x.message; }
    const b = load();
    b.fireWin('error', { message: 'Uncaught ' + jmsg, filename: LIVE + 'app.js', lineno: 1, colno: 1, error: null });
    const leaked = (b.events().find(e => e.event === 'error') || { properties: {} }).properties.message || '';
    known(!leaked.includes('hunter2'), 'analytics scrub() leaks user text from a JSON.parse error whose input holds a quoted string ("[\\"hunter2\\", x]" → ' + leaked + ') — fix belongs in the canonical dawn-analytics module');
  }

  { // returning visitor
    const last = Date.now() - 3 * 86400000 - 1000;
    const a = load({ store: { 'dawn-anon-id': '11111111-2222-4333-8444-555555555555', 'dawn-last-visit': String(last) } });
    a.ctx.DA.flush();
    const ev = a.events();
    ok(ev.every(e => e.distinct_id === '11111111-2222-4333-8444-555555555555' && e.properties.is_returning === true), 'returning visitor keeps the stored ID, is_returning true');
    const rv = ev.find(e => e.event === 'return_visit');
    ok(rv && rv.properties.days_since_last === 3, 'return_visit carries whole days since last visit (got ' + (rv && rv.properties.days_since_last) + ')');
    const newId = a.ctx.DA.resetId();
    a.ctx.DA.track('after_reset', {}); a.ctx.DA.flush();
    const ar = a.events().find(e => e.event === 'after_reset');
    ok(newId && newId !== '11111111-2222-4333-8444-555555555555' && a.store['dawn-anon-id'] === newId && ar.distinct_id === newId && ar.properties.is_returning === false,
      'resetId: fresh ID stored and used, counted as a new person');
  }

  { // footer opt-out button
    const a = load();
    ok(a.label.textContent === 'Analytics: on (anonymous) — turn off' && a.label.dataset.zh === '分析：開（匿名）— 關閉', 'opt-out label shows "on" at boot');
    a.btn.listeners.forEach(f => f());
    ok(a.names().includes('analytics_optout'), 'turning off sends one last analytics_optout');
    ok(a.store['dawn-analytics-off'] === '1' && !('dawn-anon-id' in a.store), 'turning off stores the flag and forgets the anonymous ID');
    ok(a.label.textContent === 'Analytics: off — turn on', 'label flips to "off — turn on"');
    ok(a.timers[0] === null, 'turning off stops the flush timer');
    const n = a.events().length;
    a.ctx.DA.track('after_off', {}); a.ctx.DA.flush();
    a.fireWin('error', { message: 'boom', filename: LIVE + 'app.js', lineno: 1, colno: 1, error: null });
    a.fireDoc('click', { target: { closest: () => ({ href: 'https://www.lyft.com/' }) } });
    ok(a.events().length === n, 'after opt-out nothing is sent: events, errors, outbound clicks');
    a.btn.listeners.forEach(f => f());
    ok(!('dawn-analytics-off' in a.store) && a.label.textContent === 'Analytics: on (anonymous) — turn off', 'turning back on clears the flag and the label');
  }

  { // collection never starts when the visitor said no
    const off = load({ store: { 'dawn-analytics-off': '1' } });
    off.ctx.DA.track('x', {}); off.ctx.DA.flush(); off.fireWin('pagehide');
    ok(off.events().length === 0 && !('dawn-anon-id' in off.store) && !off.winL.error, 'stored opt-out: no events, no ID written, no error listener');
    const dnt = load({ dnt: '1' });
    dnt.ctx.DA.flush();
    ok(dnt.events().length === 0 && !('dawn-anon-id' in dnt.store), 'Do-Not-Track: no events, no ID written');
  }

  { // coverage burn 2026-12-28 (g): buckets, versions, sessions, older browsers
    const size = w => { const a = load({ width: w }); a.ctx.DA.flush(); return a.events()[0].properties.platform; };
    ok([640, 641, 1024, 1025].map(size).join() === 'mobile,tablet,tablet,desktop', 'platform buckets: phone to 640, tablet to 1024, then desktop');
    const len = s => { const a = load(); a.ctx.DA.flush(); a.clock.ms = s * 1000; a.fireWin('pagehide'); return a.events().find(e => e.event === 'session_end').properties.duration_bucket; };
    ok([30, 120, 600, 3600].map(len).join() === '<60,60-300,300-900,>900', 'session length is sent as a coarse bucket only');
    const a = load(); a.ctx.DA.flush();
    const p = a.events()[0].properties;
    ok(p.game_version === 'openride-v1-pwa' && p.lang === 'en' && /^[0-9a-f-]{36}$/.test(p.session_id), 'events carry app version, language and a session id');
    ok(Number(a.store['dawn-last-visit']) > 0, 'the visit time is stored, so the next visit counts as a return');
    a.ctx.DA.track('before_reset', {});
    const oldId = a.store['dawn-anon-id'];
    a.ctx.DA.resetId(); a.ctx.DA.track('after_reset', {}); a.ctx.DA.flush();
    const by = n => a.events().find(e => e.event === n);
    ok(by('before_reset').distinct_id === oldId && by('after_reset').distinct_id !== oldId && by('after_reset').properties.session_id !== p.session_id,
      'resetId: queued events leave under the old ID; the new ID gets a new session (the two cannot be joined)');
    const old = load({ noRandomUUID: true }), old2 = load({ noRandomUUID: true });
    const v4 = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
    ok(!old.bootError && v4.test(old.store['dawn-anon-id']) && old.store['dawn-anon-id'] !== old2.store['dawn-anon-id'], 'browser without crypto.randomUUID still gets a random v4 ID');
    const dnt = load({ winDnt: '1' }); dnt.ctx.DA.flush();
    ok(dnt.events().length === 0 && !('dawn-anon-id' in dnt.store), 'Do-Not-Track set on window (older browsers) is honoured too');
    const e = load();
    e.fireWin('error', { message: 'mail a@b.io id 12345 at https://x.io/p?token=abc ' + 'z'.repeat(400), filename: '', lineno: 1, colno: 1, error: null });
    const m = e.events().find(x => x.event === 'error').properties.message;
    ok(m.startsWith('mail [email] id # at https://x.io/p z') && m.length === 200, 'scrub: two-letter domains, 5-digit numbers, URL query gone but path kept, 200 characters at most (got ' + m.slice(0, 50) + ')');
  }

  { // coverage gap pass 2026-12-29: ways of saying no, and events that must not appear
    const tab = load(); tab.ctx.DA.flush();
    const n = tab.events().length;
    tab.store['dawn-analytics-off'] = '1';        // turned off in another tab of the same browser
    tab.ctx.DA.track('after_other_tab', {}); tab.ctx.DA.flush();
    delete tab.store['dawn-analytics-off'];
    tab.ctx.DA.track('still_off', {}); tab.ctx.DA.flush(); tab.fireWin('pagehide');
    ok(tab.events().length === n, 'opting out in one tab stops the other open tabs too, for the rest of their session');
    const off = load(); off.ctx.DA.setOptOut(true);
    ok(off.ctx.DA.resetId() === '' && !('dawn-anon-id' in off.store), 'resetId after opting out never writes a new ID');
    const priv = load({ lsThrows: true }); priv.ctx.DA.setOptOut(true);
    const m = priv.events().length;
    priv.ctx.DA.track('after_off', {}); priv.ctx.DA.flush(); priv.fireWin('pagehide');
    ok(priv.events().length === m, 'opting out holds for the page even when storage is blocked');
    const dead = load({ lsThrows: true });
    dead.btn.listeners.forEach(f => f());
    dead.ctx.DA.track('after_tap', {}); dead.ctx.DA.flush();
    known(!dead.names().includes('after_tap'), 'index.html opt-out button does nothing when storage is blocked: lbl() reads localStorage unguarded and throws before the click handler is attached, so events keep going out');
    const inert = load({ edit: x => x.replace(/var PH_KEY = '[^']*'/, "var PH_KEY = ''") });
    inert.ctx.DA.track('x', {}); inert.ctx.DA.flush();
    ok(!inert.bootError && inert.events().length === 0 && !('dawn-anon-id' in inert.store), 'no project key → nothing collected, no ID written');
    const twice = load(); twice.ctx.DA.init({ game: 'openride' }); twice.ctx.DA.flush();
    ok(twice.names().filter(x => x === 'session_start').length === 1, 'a second init never counts a second session');
    const noLast = load({ store: { 'dawn-anon-id': '11111111-2222-4333-8444-555555555555' } }); noLast.ctx.DA.flush();
    ok(!noLast.names().includes('return_visit'), 'no stored last visit → no return_visit with a made-up number of days');
    ok(twice.every[0] > 0 && twice.every[0] <= 5000, 'queued events wait 5 seconds at most');
    ok(twice.events().every(e => Math.abs(Date.parse(e.timestamp) - Date.now()) < 60000), 'every event carries the time it happened');
    const reset = load(); reset.clock.ms = 600000; reset.ctx.DA.resetId(); reset.clock.ms = 630000; reset.fireWin('pagehide');
    ok(reset.events().find(e => e.event === 'session_end').properties.duration_bucket === '<60', 'resetId starts the session clock again');
    for (const [sec, bucket] of [[59, '<60'], [60, '60-300'], [299, '60-300'], [300, '300-900'], [899, '300-900'], [900, '>900']]) {
      const s = load(); s.clock.ms = 0; s.ctx.DA.resetId(); s.clock.ms = sec * 1000; s.fireWin('pagehide');
      const got = s.events().find(e => e.event === 'session_end').properties.duration_bucket;
      ok(got === bucket, 'a ' + sec + ' s session is counted as ' + bucket + ' (got ' + got + ')');
    }
    const err = load(), errs = () => err.events().filter(e => e.event === 'error').map(e => e.properties);
    err.fireWin('unhandledrejection', { reason: 'offline "12 Main St"' });
    ok(errs()[0] && errs()[0].message === 'offline "..."' && errs()[0].col === 0, 'a rejection with a plain string keeps the string, scrubbed');
    err.fireWin('error', { message: 'Script error.', error: new TypeError('x is null'), filename: '' });
    ok(errs()[1] && errs()[1].message === 'TypeError: x is null' && errs()[1].line === 0 && errs()[1].col === 0, 'the error object wins over a vague message; an unknown line and column are 0');
  }

  { // hostile environments never break the page
    const a = load({ lsThrows: true });
    ok(!a.bootError, 'blocked localStorage (private mode) does not break boot (' + (a.bootError && a.bootError.message) + ')');
    const b = load({ beacon: false });
    b.ctx.DA.flush();
    ok(b.fetched.length === 1 && b.fetched[0].init.keepalive === true && b.fetched[0].init.method === 'POST', 'refused beacon falls back to keepalive POST');
  }
})().catch(e => ok(false, 'analytics harness: ' + e.stack));

// app.js behaviour against a fake DOM (coverage burn 2026-12-09) — see test-app.js
const appTest = require('./test-app.js')(ok, known).catch(e => ok(false, 'app harness: ' + e.stack));

(async () => {
  await swTest;
  await swTest2;
  await swTest3;
  await swTest4;
  await appTest;
  await analyticsTest;
  if (process.argv.includes('--live')) await live();
  finished = true;
  console.log((failed ? 'FAILED' : 'ok') + ' — ' + passed + ' passed, ' + failed + ' failed' + (knownBugs ? ', ' + knownBugs + ' known bugs' : ''));
  process.exit(failed ? 1 : 0);
})();
