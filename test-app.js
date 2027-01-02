// app.js behaviour tests (coverage burn 2026-12-09) — runs the real app.js + planner.js against a tiny fake DOM,
// fake fetch and fake storage. No dependencies. Called from test.js: require('./test-app.js')(ok, known).
'use strict';
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const SRC = { app: fs.readFileSync(path.join(__dirname, 'app.js'), 'utf8'), planner: fs.readFileSync(path.join(__dirname, 'planner.js'), 'utf8') };
const unesc = s => s.replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');
const flush = async (n = 30) => { for (let i = 0; i < n; i++) await new Promise(r => setImmediate(r)); };

/* ---------- fake DOM: just what app.js touches ---------- */
class El {
  constructor(tag, attrs) {
    this.tag = tag; this.attrs = Object.assign({}, attrs || {}); this.dataset = {}; this.listeners = {}; this.kids = [];
    this.value = ''; this.hidden = false; this.disabled = false; this.textContent = ''; this._html = '';
    const cls = new Set((this.attrs.class || '').split(/\s+/).filter(Boolean));
    this.classList = { contains: c => cls.has(c), add: c => cls.add(c), remove: c => cls.delete(c), toggle: (c, on) => (on ? cls.add(c) : cls.delete(c)) };
    Object.keys(this.attrs).forEach(k => { if (k.startsWith('data-')) this.dataset[k.slice(5).replace(/-(\w)/g, (m, c) => c.toUpperCase())] = unesc(this.attrs[k]); });
  }
  get innerHTML() { return this._html; }
  set innerHTML(h) {
    this._html = h; this.kids = [];
    const re = /<([a-z]+)((?:\s+[\w-]+(?:="[^"]*")?)*)\s*\/?>/g; let m;
    while ((m = re.exec(h))) {
      const attrs = {}; (m[2].match(/[\w-]+(?:="[^"]*")?/g) || []).forEach(a => { const i = a.indexOf('='); if (i < 0) attrs[a] = ''; else attrs[a.slice(0, i)] = a.slice(i + 2, -1); });
      this.kids.push(new El(m[1], attrs));
    }
  }
  matches(sel) {
    if (sel[0] === '.') return this.classList.contains(sel.slice(1));
    const d = /^\[data-([\w-]+)\]$/.exec(sel); if (d) return d[1].replace(/-(\w)/g, (x, c) => c.toUpperCase()) in this.dataset;
    return this.tag === sel;
  }
  querySelectorAll(sel) { return this.kids.filter(k => k.matches(sel)); }
  querySelector(sel) { return this.querySelectorAll(sel)[0] || null; }
  addEventListener(t, f) { (this.listeners[t] = this.listeners[t] || []).push(f); }
  dispatch(t, ev) { ev = Object.assign({ target: this, preventDefault() {}, stopPropagation() {} }, ev || {}); (this.listeners[t] || []).forEach(f => f.call(this, ev)); }
  click() { this.dispatch('click'); }
  setAttribute(k, v) { this.attrs[k] = String(v); }
  getAttribute(k) { return k in this.attrs ? this.attrs[k] : null; }
  focus() {} scrollIntoView() {}
}

const IDS = ['langBtn', 'plan', 'planForm', 'fromQ', 'locBtn', 'fromResults', 'swapBtn', 'toQ', 'toResults', 'saved', 'planMsg',
  'planBtn', 'out', 'modes', 'fare', 'saveRow', 'saveHome', 'saveWork', 'saveFav', 'map', 'recent'];

const osrm = (distance, duration) => ({ code: 'Ok', routes: [{ distance, duration, geometry: { coordinates: [[-114, 51], [-114.1, 51.1]] } }] });
const ROUTES = { 'routed-car': osrm(5000, 600), 'routed-foot': osrm(4800, 3600), 'routed-bike': osrm(4900, 1200) };
const defaultRoutes = url => { const p = Object.keys(ROUTES).find(k => url.includes('/' + k + '/')); return p ? { status: 200, body: ROUTES[p] } : null; };

/* Boot the real app. respond(url) → {status, body} | 'hold' (stays pending until released) | 'throw'. */
function boot(opts) {
  opts = opts || {};
  const el = {}; IDS.forEach(id => { el[id] = new El('div', { id }); });
  el.out.hidden = true; el.fare.hidden = true; el.saveRow.hidden = true;
  ['saveHome', 'saveWork', 'saveFav'].forEach(id => { const l = new El('span', { 'data-en': id, 'data-zh': id + '-zh' }); l.textContent = id; el[id].kids = [l]; });
  const store = Object.assign({}, opts.storage || {});
  const urls = [], tracks = [], fetches = [];
  const respond = opts.respond || (() => null);
  const fetch = url => new Promise((resolve, reject) => {
    const f = { url, resolve: (status, body) => resolve({ ok: status < 400, status, json: async () => body }), reject: () => reject(new Error('net')) };
    fetches.push(f);
    const r = respond(url) || defaultRoutes(url);
    if (r === 'hold') return;
    if (r === 'throw' || !r) return f.reject();
    f.resolve(r.status, r.body);
  });
  const geo = opts.geo;
  const win = {
    document: { getElementById: id => el[id] || null, querySelectorAll: sel => ['saveHome', 'saveWork', 'saveFav'].map(id => el[id].kids[0]).concat(opts.labels || []).filter(k => k.matches(sel)), documentElement: {} },
    location: { search: opts.search || '', pathname: '/', hash: '', protocol: opts.protocol || 'http:' },
    history: { replaceState: (a, b, u) => urls.push(u) },
    localStorage: opts.storageThrows
      ? { getItem: () => { throw new Error('SecurityError'); }, setItem: () => { throw new Error('QuotaExceededError'); } }
      : { getItem: k => (k in store ? store[k] : null), setItem: (k, v) => { store[k] = v; } },
    navigator: Object.assign(geo ? { geolocation: geo } : {}, opts.serviceWorker ? { serviceWorker: opts.serviceWorker } : {}),
    fetch, setTimeout: (f, ms) => { if (opts.waits) opts.waits.push(ms || 0); setImmediate(f); }, URLSearchParams, Promise, JSON, Math, String, Array, Object, Error, isFinite,
    DA: { track: (e, p) => tracks.push([e, p]) }
  };
  if (opts.L) win.L = opts.L;
  win.window = win; win.self = win;
  const ctx = vm.createContext(win);
  vm.runInContext(SRC.planner, ctx);
  let bootError = null;
  try { vm.runInContext(SRC.app, ctx); } catch (e) { bootError = e; }
  return { el, store, urls, tracks, fetches, bootError, url: () => urls[urls.length - 1], P: win.OpenRide, doc: win.document };
}
const Q = '?from=51,-114&fn=Tower&to=51.1,-114.1&tn=U%20of%20C';

module.exports = async function (ok, known) {
  { // boot from a shared link plans all three modes, shows the fare, remembers the trip
    const a = boot({ search: Q });
    ok(!a.bootError, 'app boots from a shared link' + (a.bootError ? ': ' + a.bootError.message : ''));
    ok(a.el.fromQ.value === 'Tower' && a.el.toQ.value === 'U of C', 'shared link fills both fields');
    ok(a.fetches.length === 3 && a.fetches.every(f => f.url.startsWith('https://routing.openstreetmap.de/')), 'shared link routes all 3 modes at once');
    ok(!a.el.out.hidden && a.el.planBtn.disabled, 'results open, plan button busy while routing');
    await flush();
    ok(!a.el.planBtn.disabled && a.el.planBtn.getAttribute('aria-busy') === 'false', 'plan button released after routing');
    const m = a.el.modes.innerHTML;
    ok(m.includes('10 min') && m.includes('1 h') && m.includes('20 min') && m.includes('5.0 km'), 'each mode shows its own time and distance');
    ok(/mode-drive sel/.test(m) && /aria-pressed="true"/.test(m), 'drive is the selected mode by default');
    const est = a.P.fareEstimate(5000, 600);
    ok(!a.el.fare.hidden && a.el.fare.innerHTML.includes('CA$' + est.low + '–' + est.high), 'fare card shows the drive-based estimate CA$' + est.low + '–' + est.high);
    ok(/m\.uber\.com/.test(a.el.fare.innerHTML) && /ride\.lyft\.com/.test(a.el.fare.innerHTML) && !a.el.saveRow.hidden, 'fare card links out to Uber and Lyft; save row shown');
    const rec = JSON.parse(a.store['openride-recent'] || '[]');
    ok(rec.length === 1 && rec[0].from.name === 'Tower' && rec[0].to.name === 'U of C', 'planned trip saved to recent trips');
    ok(/class="trip"/.test(a.el.recent.innerHTML) && a.el.recent.innerHTML.includes('Tower'), 'recent list re-rendered with the new trip');
    ok(a.tracks.some(t => t[0] === 'plan_route' && t[1].ok_modes === 3), 'plan_route tracked with 3 working modes');
    // pick a mode
    a.el.modes.querySelectorAll('.modebtn').find(b => b.dataset.m === 'walk').click();
    ok(/mode=walk/.test(a.url()) && /mode-walk sel/.test(a.el.modes.innerHTML), 'choosing walk updates selection and URL');
    // language switch re-renders results and URL
    a.el.langBtn.click();
    ok(/lang=zh/.test(a.url()) && a.el.langBtn.textContent === 'EN' && a.el.modes.innerHTML.includes('分鐘'), 'language switch: URL, toggle label and results in 繁中');
    ok(a.el.saveHome.kids[0].textContent === 'saveHome-zh', 'language switch swaps data-en/data-zh labels');
  }
  { // one mode fails → "No route" + Retry; retry recovers just that mode
    let bikeDown = true;
    const a = boot({ search: Q, respond: u => (u.includes('routed-bike') && bikeDown ? { status: 503, body: {} } : null) });
    await flush();
    const m = a.el.modes.innerHTML;
    ok(m.includes('No route') && /class="link retry" data-m="bike"/.test(m), 'failed mode shows "No route" with Retry (never 0 min)');
    ok(m.includes('10 min') && !a.el.fare.hidden, 'other modes and fare still shown when one fails');
    ok(a.tracks.some(t => t[0] === 'plan_route' && t[1].ok_modes === 2), 'plan_route counts only working modes');
    known(!/<li class="mode mode-bike[^]*?<button[^>]*modebtn[^]*?<button[^]*?<\/li>/.test(m),
      'app.js renderRoutes nests the Retry <button> inside the mode <button> (invalid HTML: browsers split it out, so the e.target "retry" guard is dead and layout differs)');
    bikeDown = false;
    const n = a.fetches.length;
    a.el.modes.querySelector('.retry').click();
    ok(a.fetches.length === n + 1 && a.fetches[n].url.includes('routed-bike'), 'Retry refetches only the failed mode');
    await flush();
    ok(a.el.modes.innerHTML.includes('20 min') && !a.el.modes.innerHTML.includes('No route'), 'Retry fills the mode in');
  }
  { // route server unreachable for every mode: no fare, no crash
    const a = boot({ search: Q, respond: u => (u.includes('routing') ? 'throw' : null) });
    await flush();
    ok((a.el.modes.innerHTML.match(/No route/g) || []).length === 3 && a.el.fare.hidden, 'all routes down: three "No route", fare hidden');
    ok(!a.el.planBtn.disabled, 'all routes down: plan button released');
  }
  { // race: a newer plan replaces an older one still in flight
    let hold = true;
    const a = boot({ search: Q, respond: u => (hold && u.includes('routing') ? 'hold' : null) });
    const first = a.fetches.slice();
    hold = false; a.el.swapBtn.click();              // swap → new plan (answers at once)
    ok(a.el.fromQ.value === 'U of C' && a.el.toQ.value === 'Tower' && /fn=U\+of\+C/.test(a.url()), 'swap exchanges fields and URL');
    hold = true;                                      // hold the swapped plan too, then let the old one land
    a.fetches.length = 0;
    a.el.swapBtn.click(); a.el.swapBtn.click();       // back and forth: a third plan, held
    const third = a.fetches.slice();
    first.forEach(f => f.resolve(200, osrm(99000, 99000)));
    await flush();
    ok(!a.el.modes.innerHTML.includes('27 h'), 'late answer of a replaced plan is ignored');
    known(a.el.planBtn.disabled, 'app.js plan(): an older plan finishing re-enables the plan button while a newer plan is still routing (busy(btn,false) runs before the "replaced" check)');
    third.forEach(f => f.resolve(200, osrm(1000, 120)));
    await flush();
    ok(a.el.modes.innerHTML.includes('2 min') && !a.el.planBtn.disabled, 'newest plan shows and releases the button');
    const rec = JSON.parse(a.store['openride-recent']);
    ok(rec.length === 1 && rec[0].from.name === 'U of C' && rec[0].to.name === 'Tower', 'recent trips: only the plan that finished current is saved (got ' + rec.length + ')');
  }
  { // typed search: local first, worldwide fallback, then both ends, then plan
    const a = boot({ respond: u => {
      if (!u.includes('nominatim')) return null;
      if (/q=Banff/.test(u)) return /bounded=1/.test(u) ? { status: 200, body: [] } : { status: 200, body: [{ lat: '51.17', lon: '-115.57', name: 'Banff' }] };
      if (/q=Tower/.test(u)) return { status: 200, body: [{ lat: '51.04', lon: '-114.06', name: 'Tower' }] };
      return { status: 200, body: [] };
    } });
    a.el.planForm.dispatch('submit');
    ok(a.el.planMsg.textContent === 'Set a start and a destination first.' && !a.el.planBtn.disabled, 'plan with empty fields asks for both and releases the button');
    a.el.fromQ.value = 'Tower'; a.el.toQ.value = 'Banff';
    a.el.planForm.dispatch('submit');
    ok(a.el.planBtn.disabled && /<li class="sk">/.test(a.el.fromResults.innerHTML), 'searching shows a skeleton and a busy button');
    await flush();
    const nom = a.fetches.filter(f => f.url.includes('nominatim')).map(f => f.url);
    ok(nom.length === 3 && /q=Tower/.test(nom[0]) && /q=Banff/.test(nom[1]) && /q=Banff/.test(nom[2]), 'start searched before destination (3 Nominatim calls: ' + nom.length + ')');
    ok(/bounded=1/.test(nom[1]) && /viewbox=-114\.51/.test(nom[1]) && /bounded=0/.test(nom[2]), 'destination searched near the start first, worldwide only after nothing local');
    ok(a.el.toQ.value === 'Banff' && /to=51\.17%2C-115\.57/.test(a.url()), 'single match is taken and written to the URL');
    ok(a.fetches.filter(f => f.url.includes('routing')).length === 3 && !a.el.planBtn.disabled, 'both ends found → all modes routed');
    // editing a field drops the settled place
    a.el.toQ.value = 'Banf'; a.el.toQ.dispatch('input');
    ok(!/to=/.test(a.url()), 'editing a found place clears it from the URL');
    // Enter in a field searches that field
    const n = a.fetches.length; a.el.toQ.value = 'Tower'; a.el.toQ.dispatch('keydown', { key: 'Enter' });
    await flush();
    ok(a.fetches.length > n && a.el.toQ.value === 'Tower', 'Enter in a field searches it');
  }
  { // several matches: escaped pick list; the pick continues the plan
    const a = boot({ respond: u => {
      if (!u.includes('nominatim')) return null;
      if (/q=Main/.test(u)) return { status: 200, body: [{ lat: '51', lon: '-114', name: '<img src=x onerror=alert(1)>', display_name: 'A "St"' }, { lat: '51.2', lon: '-114.2', name: 'Main B' }] };
      return { status: 200, body: [{ lat: '51.1', lon: '-114.1', name: 'Dest' }] };
    } });
    a.el.fromQ.value = 'Main'; a.el.toQ.value = 'Dest';
    a.el.planForm.dispatch('submit');
    await flush();
    const l = a.el.fromResults.innerHTML;
    ok(l.includes('Choose a place') && (l.match(/class="pick"/g) || []).length === 2, 'several matches → pick list');
    ok(!l.includes('<img') && l.includes('&lt;img src=x onerror=alert(1)&gt;') && l.includes('A &quot;St&quot;'), 'place names from Nominatim are HTML-escaped in the pick list');
    ok(!a.fetches.some(f => /q=Dest/.test(f.url)) && !a.el.planBtn.disabled, 'destination waits for the pick; button not left busy');
    a.el.fromResults.querySelectorAll('.pick')[1].click();
    await flush();
    ok(a.el.fromQ.value === 'Main B' && a.fetches.some(f => /q=Dest/.test(f.url)) && a.fetches.filter(f => f.url.includes('routing')).length === 3, 'the pick sets the start, searches the destination and plans');
  }
  { // search failures are explained, never silent
    const a = boot({ respond: u => (u.includes('nominatim') ? (/q=down/.test(u) ? { status: 500, body: {} } : { status: 200, body: [] }) : null) });
    a.el.fromQ.value = 'down'; a.el.fromQ.dispatch('keydown', { key: 'Enter' }); await flush();
    ok(a.el.fromResults.innerHTML.includes('not answering') && !a.el.fromResults.hidden, 'Nominatim error → "not answering" message');
    a.el.fromQ.value = '<b>zz'; a.el.fromQ.dispatch('keydown', { key: 'Enter' }); await flush();
    ok(a.el.fromResults.innerHTML.includes('No place found for “&lt;b&gt;zz”'), 'no match → escaped "No place found" message');
  }
  { // saved places: save, chip, chip fills the empty end
    const a = boot({ search: Q });
    await flush();
    a.el.saveHome.click();
    ok(JSON.parse(a.store['openride-home']).name === 'U of C' && a.el.saveHome.kids[0].textContent === 'Saved', 'Set as Home stores the destination and confirms');
    a.el.saveFav.click(); a.el.saveFav.click();
    ok(JSON.parse(a.store['openride-favs']).length === 1, 'saving the same destination twice keeps one favourite');
    ok(/c-home/.test(a.el.saved.innerHTML) && /c-fav/.test(a.el.saved.innerHTML) && !a.el.saved.hidden, 'home and favourite chips shown');
    const b = boot({ storage: { 'openride-home': a.store['openride-home'], 'openride-work': JSON.stringify({ lat: 51.05, lon: -114.07, name: 'Work "HQ"' }) } });
    ok(!b.el.saved.hidden && b.el.saved.querySelectorAll('.chip').length === 2, 'chips render from storage on boot');
    b.el.saved.querySelector('.c-work').click();
    ok(b.el.fromQ.value === 'Work "HQ"' && /from=51\.05/.test(b.url()), 'a chip with both fields empty fills the start (quotes survive)');
    b.el.saved.querySelector('.c-home').click();
    ok(b.el.toQ.value === 'U of C' && b.fetches.filter(f => f.url.includes('routing')).length === 3, 'a second chip fills the destination and plans');
  }
  { // recent trips: one tap re-plans
    const trip = { from: { lat: 51, lon: -114, name: '' }, to: { lat: 51.1, lon: -114.1, name: 'B' } };
    const a = boot({ storage: { 'openride-recent': JSON.stringify([trip]) } });
    ok(a.el.recent.innerHTML.includes('51,-114') && a.el.recent.innerHTML.includes('>B<'), 'recent trip without a name shows its coordinates');
    a.el.recent.querySelector('.trip').click();
    ok(a.fetches.filter(f => f.url.includes('routing')).length === 3 && /to=51\.1/.test(a.url()), 'tapping a recent trip re-plans it');
    const e = boot();
    ok(e.el.recent.innerHTML.includes('Trips you plan appear here'), 'no recent trips → explanatory empty state');
  }
  { // corrupt storage must not kill the app (lsGet already guards bad JSON; the shape is not guarded)
    const a = boot({ storage: { 'openride-recent': '[null]' } });
    known(!a.bootError, 'app.js renderRecent crashes boot on a recent list holding a null entry (' + (a.bootError && a.bootError.message) + ')');
    const b = boot({ storage: { 'openride-favs': '{"a":1}' } });
    known(!b.bootError, 'app.js renderSaved crashes boot when stored favourites are not an array (' + (b.bootError && b.bootError.message) + ')');
    const c = boot({ storage: { 'openride-recent': '{bad json', 'openride-favs': 'nul' } });
    ok(!c.bootError, 'unparseable storage is ignored at boot');
  }
  { // my location
    let ask = null;
    const geo = { getCurrentPosition: (ok2, err) => { ask = { ok2, err }; } };
    const a = boot({ geo, search: '?to=51.1,-114.1&tn=B' });
    a.el.locBtn.click();
    ok(a.el.locBtn.disabled && a.el.locBtn.classList.contains('busy'), 'My location: button busy with spinner while locating');
    ask.ok2({ coords: { latitude: 51.0123456, longitude: -114.0123456 } });
    ok(!a.el.locBtn.disabled && a.el.fromQ.value === 'My location' && /from=51\.01235%2C-114\.01235/.test(a.url()), 'location fix fills the start (rounded) and releases the button');
    ok(a.fetches.filter(f => f.url.includes('routing')).length === 3, 'location fix with a destination plans at once');
    a.el.locBtn.click(); ask.err({});
    ok(!a.el.locBtn.disabled && a.el.fromResults.innerHTML.includes('Location unavailable'), 'location refused → message, button released');
    const b = boot();
    b.el.locBtn.click();
    ok(b.el.fromResults.innerHTML.includes('Location unavailable'), 'no geolocation API → message');
  }
  ok(boot().el.map.innerHTML.includes('Map unavailable'), 'no Leaflet → planner still boots, map says it is off');

  // --- coverage burn 2026-12-14 (b): map drawing, analytics events, save edge cases, swap, SW registration ---
  { // map with Leaflet: markers at both ends, the selected mode's line drawn in [lat, lon] order
    const log = [];
    const mk = (kind, ll, o) => ({ kind, ll, o, addTo(g) { g.items.push(this); return this; }, getBounds() { return ll; } });
    const L = {
      map: (id, o) => { const m = { id, setView(c, z) { log.push(['view', c, z]); return m; }, fitBounds(b) { log.push(['fit', b]); } }; L.m = m; return m; },
      tileLayer: (url) => { log.push(['tiles', url]); return { addTo() { return this; } }; },
      layerGroup: () => { const g = { items: [], clears: 0, clearLayers() { g.items = []; g.clears++; }, addTo() { return g; } }; L.g = g; return g; },
      circleMarker: (ll, o) => mk('marker', ll, o),
      polyline: (ll, o) => mk('line', ll, o)
    };
    let walkLine = [[-114.2, 51.2], [-114.3, 51.3]];
    const a = boot({ search: Q, L, respond: u => (u.includes('routed-foot') ? { status: 200, body: { code: 'Ok', routes: [{ distance: 4800, duration: 3600, geometry: { coordinates: walkLine } }] } } : null) });
    ok(!a.bootError && L.m && L.m.id === 'map' && !a.el.map.innerHTML.includes('Map unavailable'), 'Leaflet present → map built in #map');
    ok(log.some(x => x[0] === 'tiles' && x[1] === 'https://tile.openstreetmap.org/{z}/{x}/{y}.png'), 'map uses OpenStreetMap tiles');
    ok(log.some(x => x[0] === 'view' && Math.abs(x[1][0] - 51.04) < 0.1 && Math.abs(x[1][1] + 114.07) < 0.1), 'map opens on Calgary');
    const markers = () => L.g.items.filter(i => i.kind === 'marker').map(i => i.ll.join());
    ok(markers().join('|') === '51,-114|51.1,-114.1', 'plan drops start and destination markers at [lat, lon] (got ' + markers().join('|') + ')');
    await flush();
    const lines = () => L.g.items.filter(i => i.kind === 'line');
    ok(lines().length === 1 && lines()[0].ll.map(c => c.join()).join('|') === '51,-114|51.1,-114.1', 'drive route drawn with OSRM [lon,lat] flipped to [lat,lon]');
    ok(log.filter(x => x[0] === 'fit').pop()[1] === lines()[0].ll, 'map zooms to the drawn route');
    a.el.modes.querySelectorAll('.modebtn').find(b => b.dataset.m === 'walk').click();
    ok(lines().length === 1 && lines()[0].ll[0].join() === '51.2,-114.2' && markers().length === 2, 'choosing walk redraws: one line (the walk route), markers kept');
    ok(a.tracks.some(t => t[0] === 'mode_select' && t[1].mode === 'walk'), 'mode choice tracked (mode_select walk)');
    const b = boot({ search: Q + '&mode=bike', L, respond: u => (u.includes('routed-bike') ? { status: 503, body: {} } : null) });
    await flush();
    ok(L.g.items.filter(i => i.kind === 'line').length === 0 && L.g.items.filter(i => i.kind === 'marker').length === 2, 'selected mode failed → markers only, no stale line');
  }
  { // analytics events the app sends carry no place data
    const a = boot({ search: Q });
    await flush();
    a.el.fare.querySelectorAll('.out').find(x => x.dataset.p === 'lyft').click();
    ok(a.tracks.some(t => t[0] === 'rideshare_out' && t[1].provider === 'lyft'), 'rideshare link click tracked with the provider');
    a.el.langBtn.click();
    ok(a.tracks.some(t => t[0] === 'lang_switch' && t[1].lang === 'zh'), 'language switch tracked');
    a.el.saveWork.click();
    ok(JSON.parse(a.store['openride-work']).name === 'U of C' && a.tracks.some(t => t[0] === 'save_place' && t[1].kind === 'work'), 'Set as Work stores the destination; save_place kind=work');
    ok(/c-work/.test(a.el.saved.innerHTML), 'work chip shown after saving');
    ok(!/51\.|Tower|U of C/.test(JSON.stringify(a.tracks)), 'no tracked event carries coordinates or place names');
  }
  { // "Saved" confirmation reverts; saving with no destination does nothing
    const a = boot({ search: Q });
    await flush();
    a.el.saveFav.click();
    ok(a.el.saveFav.kids[0].textContent === 'Saved', 'save shows "Saved"');
    await flush();
    ok(a.el.saveFav.kids[0].textContent === 'saveFav', '"Saved" reverts to the button label afterwards');
    const b = boot({ search: '?from=51,-114&fn=A' });
    b.el.saveHome.click(); b.el.saveFav.click();
    ok(!('openride-home' in b.store) && !('openride-favs' in b.store) && b.el.saveHome.kids[0].textContent === 'saveHome', 'no destination → nothing saved, no "Saved" shown');
  }
  { // swap with only one end set: fields and URL swap, no routing
    const a = boot({ search: '?from=51,-114&fn=A' });
    a.el.toQ.value = 'typed';
    a.el.swapBtn.click();
    ok(a.el.fromQ.value === 'typed' && a.el.toQ.value === 'A' && /to=51%2C-114/.test(a.url()) && !/from=/.test(a.url()), 'swap with one end: fields and URL swap');
    ok(a.fetches.length === 0 && a.el.out.hidden, 'swap with one end: nothing routed');
  }
  { // recent trip tap is tracked
    const trip = { from: { lat: 51, lon: -114, name: 'A' }, to: { lat: 51.1, lon: -114.1, name: 'B' } };
    const a = boot({ storage: { 'openride-recent': JSON.stringify([trip]) } });
    a.el.recent.querySelector('.trip').click();
    ok(a.el.fromQ.value === 'A' && a.el.toQ.value === 'B' && a.tracks.some(t => t[0] === 'replan_recent'), 'recent trip tap fills both fields and is tracked');
  }
  { // service worker registered only over https
    const reg = [];
    const sw = { register: u => { reg.push(u); return Promise.reject(new Error('blocked')); } };
    const a = boot({ protocol: 'https:', serviceWorker: sw });
    await flush();
    ok(!a.bootError && reg.join() === '/sw.js', 'https → registers /sw.js; a failed registration is swallowed');
    boot({ protocol: 'http:', serviceWorker: sw });
    ok(reg.length === 1, 'http (local dev) → no service worker');
  }
  // --- coverage burn 2026-12-14 (c): deep-link state, HTTP errors, Nominatim pacing, broken storage, stale-state taps ---
  const tryClick = b => { try { b.click(); return null; } catch (e) { return e; } };
  const modeBtn = (a, m) => a.el.modes.querySelectorAll('.modebtn').find(b => b.dataset.m === m);
  { // shared link in 繁中 with a mode: page, results and messages all follow the link
    const a = boot({ search: Q + '&mode=bike&lang=zh' });
    await flush();
    ok(!a.bootError && a.doc.documentElement.lang === 'zh-Hant' && a.el.langBtn.textContent === 'EN', 'zh link: <html lang="zh-Hant">, toggle offers EN');
    ok(/mode-bike sel/.test(a.el.modes.innerHTML) && !/mode-drive sel/.test(a.el.modes.innerHTML), 'mode=bike in the link selects bike');
    ok(a.el.modes.innerHTML.includes('20 分鐘') && a.el.modes.innerHTML.includes('單車'), 'zh link: times and mode names in 繁中');
    ok(a.el.fare.innerHTML.includes('叫車（估算）') && a.el.fare.innerHTML.includes('CA$11–17'), 'zh link: fare card in 繁中, still drive-based CA$11–17 while bike is shown');
    ok(a.el.saveHome.kids[0].textContent === 'saveHome-zh', 'zh link: data-zh labels applied at boot');
    ok(/mode=bike/.test(a.url()) && /lang=zh/.test(a.url()), 'URL keeps mode and lang after planning');
  }
  { // coordinates-only link: fields show the coordinates, never blank
    const a = boot({ search: '?from=51,-114&to=51.1,-114.1' });
    await flush();
    ok(a.el.fromQ.value === '51, -114' && a.el.toQ.value === '51.1, -114.1', 'link without names shows coordinates in the fields');
    ok(a.fetches.filter(f => f.url.includes('routing')).length === 3, 'link without names still plans');
    ok(a.el.recent.innerHTML.includes('51,-114') && a.el.recent.innerHTML.includes('51.1,-114.1'), 'recent trip without names lists coordinates');
  }
  { // OSRM answers HTTP 5xx (not a network error): same "No route", never 0 min
    const a = boot({ search: Q, respond: u => (u.includes('routed-car') ? { status: 503, body: { message: 'busy' } } : null) });
    await flush();
    const m = a.el.modes.innerHTML;
    ok(/mode-drive[^]*?No route/.test(m) && /class="link retry" data-m="drive"/.test(m) && !/[^\d]0 min/.test(m), 'OSRM 503 → drive "No route" with Retry');
    ok(a.el.fare.hidden, 'drive route missing → no fare card (never priced from a walk/bike route)');
    ok(m.includes('1 h') && m.includes('20 min'), 'walk and bike still shown when drive fails');
  }
  { // fare follows the drive route only, whatever mode is shown
    const a = boot({ search: Q });
    await flush();
    const before = a.el.fare.innerHTML;
    modeBtn(a, 'walk').click();
    ok(a.el.fare.innerHTML === before && !a.el.fare.hidden, 'switching to walk keeps the drive-based fare unchanged');
  }
  { // Nominatim usage policy: searches in the app are paced at most one per second
    const waits = [];
    const a = boot({ waits, respond: u => (u.includes('nominatim') ? { status: 200, body: [] } : null) });
    a.el.fromQ.value = 'nowhere'; a.el.fromQ.dispatch('keydown', { key: 'Enter' });
    await flush();
    const nom = a.fetches.filter(f => f.url.includes('nominatim'));
    ok(nom.length === 2, 'no local match → one local + one worldwide search (got ' + nom.length + ')');
    ok(waits.length >= 2 && waits[0] === 0 && waits[1] >= 1000, 'second Nominatim call waits ≥1 s after the first (waits ' + waits.join(',') + ')');
    a.el.toQ.value = 'elsewhere'; a.el.toQ.dispatch('keydown', { key: 'Enter' });
    await flush();
    ok(waits[2] >= 1000, 'a search right after another is held back ≥1 s too (wait ' + waits[2] + ')');
  }
  { // Nominatim rate-limit (HTTP 429) is explained, not silent
    const a = boot({ respond: u => (u.includes('nominatim') ? { status: 429, body: {} } : null) });
    a.el.fromQ.value = 'Tower'; a.el.fromQ.dispatch('keydown', { key: 'Enter' });
    await flush();
    ok(a.el.fromResults.innerHTML.includes('not answering') && !a.el.fromResults.innerHTML.includes('class="sk"'), 'Nominatim 429 → "not answering", skeleton removed');
  }
  { // re-plan with unchanged fields: no new place search, routes fetched again
    const a = boot({ search: Q });
    await flush();
    const n = a.fetches.length;
    a.el.planForm.dispatch('submit');
    await flush();
    const added = a.fetches.slice(n);
    ok(!added.some(f => f.url.includes('nominatim')) && added.filter(f => f.url.includes('routing')).length === 3, 'Plan again with the same places: no Nominatim call, 3 routes refetched');
    ok(!a.el.planBtn.disabled, 'plan button released after re-plan');
  }
  { // pick list on the destination continues straight to the plan; start already set → no extra search
    const a = boot({ search: '?from=51,-114&fn=Tower', respond: u => (u.includes('nominatim') ? { status: 200, body: [{ lat: '51.1', lon: '-114.1', name: 'D1' }, { lat: '51.2', lon: '-114.2', name: 'D2' }] } : null) });
    a.el.toQ.value = 'D'; a.el.toQ.dispatch('keydown', { key: 'Enter' });
    await flush();
    ok((a.el.toResults.innerHTML.match(/class="pick"/g) || []).length === 2, 'destination with several matches → pick list');
    a.el.toResults.querySelectorAll('.pick')[1].click();
    await flush();
    ok(a.el.toQ.value === 'D2' && a.el.toResults.hidden && a.fetches.filter(f => f.url.includes('nominatim')).length === 1, 'destination pick closes the list without another search');
    ok(a.fetches.filter(f => f.url.includes('routing')).length === 3 && /tn=D2/.test(a.url()), 'destination pick plans and writes the URL');
  }
  { // chips: start already chosen → chip fills the destination; typed-but-unsearched start → chip fills the destination
    const home = JSON.stringify({ lat: 51.1, lon: -114.1, name: 'Home' });
    const a = boot({ search: '?from=51,-114&fn=Tower', storage: { 'openride-home': home } });
    a.el.saved.querySelectorAll('.chip')[0].click();
    await flush();
    ok(a.el.fromQ.value === 'Tower' && a.el.toQ.value === 'Home' && a.fetches.filter(f => f.url.includes('routing')).length === 3, 'start set → Home chip becomes the destination and plans');
    const b = boot({ storage: { 'openride-home': home } });
    b.el.fromQ.value = 'typed start';
    b.el.saved.querySelectorAll('.chip')[0].click();
    ok(b.el.fromQ.value === 'typed start' && b.el.toQ.value === 'Home' && b.fetches.length === 0, 'typed start kept; chip fills the destination; nothing routed yet');
  }
  { // storage blocked (Safari private mode, quota full): the planner still works end to end
    const a = boot({ search: Q, storageThrows: true });
    await flush();
    ok(!a.bootError, 'boot survives storage that throws on read');
    ok(a.el.modes.innerHTML.includes('10 min') && !a.el.fare.hidden && !a.el.planBtn.disabled, 'plan completes when storage throws on write');
    const err = tryClick(a.el.saveFav);
    ok(!err && a.el.saveFav.kids[0].textContent === 'Saved', 'Save destination with blocked storage does not crash' + (err ? ': ' + err.message : ''));
  }
  { // taps after the user starts editing a planned field (st.to cleared by the input handler)
    const a = boot({ search: Q });
    await flush();
    a.el.toQ.value = 'U of'; a.el.toQ.dispatch('input');
    ok(!/to=/.test(a.url()), 'editing the destination clears it from the URL');
    const e1 = tryClick(modeBtn(a, 'walk'));
    known(!e1, 'app.js: after editing the destination, tapping a mode throws (renderFare → rideshareLinks(st.from, null): ' + (e1 && e1.message) + ')');
    const b = boot({ search: Q });
    await flush();
    b.el.toQ.value = 'U of'; b.el.toQ.dispatch('input');
    const e2 = tryClick(b.el.langBtn);
    known(!e2 && /lang=zh/.test(b.url()), 'app.js: after editing the destination, the language switch throws before writing lang to the URL (' + (e2 && e2.message) + ')');
    const c = boot({ search: Q, respond: u => (u.includes('routed-car') ? 'throw' : null) });
    await flush();
    c.el.toQ.value = 'U of'; c.el.toQ.dispatch('input');
    const retry = c.el.modes.querySelectorAll('.retry')[0];
    const e3 = retry ? tryClick(retry) : new Error('no Retry button');
    const stuck = /mode-drive[^]*?sk-line/.test(c.el.modes.innerHTML.split('mode-walk')[0]);
    known(!e3, 'app.js: after editing the destination, Retry throws (routeUrl(mode, from, null): ' + (e3 && e3.message) + ')' + (stuck ? ' and leaves drive stuck on the loading skeleton' : ''));
  }

  /* ---------- coverage burn 2026-12-14 (d) ---------- */
  { // rideshare hand-off: awkward place names survive the trip into the Uber link; Lyft gets coordinates only
    const FN = 'Tom & Jerry\'s "Café" #1', TN = '卡加利塔 <Tower>';
    const a = boot({ search: '?from=51,-114&fn=' + encodeURIComponent(FN) + '&to=51.1,-114.1&tn=' + encodeURIComponent(TN) });
    await flush();
    const hrefs = {}; (a.el.fare.innerHTML.match(/data-p="(\w+)" href="([^"]*)"/g) || []).forEach(s => { const m = /data-p="(\w+)" href="([^"]*)"/.exec(s); hrefs[m[1]] = unesc(m[2]); });
    ok(!!hrefs.uber && !!hrefs.lyft, 'fare card: both hand-off hrefs are well-formed attributes (quotes in names do not break them)');
    const u = new URL(hrefs.uber || 'https://x/'), l = new URL(hrefs.lyft || 'https://x/');
    ok(u.searchParams.get('pickup[nickname]') === FN && u.searchParams.get('dropoff[nickname]') === TN, 'Uber link carries both place names exactly (& " # 中文 < >)');
    ok(u.searchParams.get('pickup[latitude]') === '51' && u.searchParams.get('dropoff[longitude]') === '-114.1', 'Uber link carries the exact coordinates');
    ok(l.searchParams.get('destination[latitude]') === '51.1' && !hrefs.lyft.includes('nickname'), 'Lyft link carries coordinates, no place names');
    ok(!/<Tower>/.test(a.el.fare.innerHTML) && /target="_blank" rel="noopener"/.test(a.el.fare.innerHTML), 'fare card: names never raw HTML; hand-off opens a new tab with rel=noopener');
  }
  { // screen readers: each mode button names the mode and whether it is the one on the map, in both languages
    const a = boot({ search: Q });
    await flush();
    const label = (b, m) => unesc(b.el.modes.querySelectorAll('.modebtn').find(x => x.dataset.m === m).getAttribute('aria-label'));
    ok(label(a, 'drive') === 'Drive, shown on map' && label(a, 'walk') === 'Walk, Show on map', 'mode buttons: aria-label says which mode is on the map (EN)');
    const pressed = m => a.el.modes.querySelectorAll('.modebtn').find(x => x.dataset.m === m).getAttribute('aria-pressed');
    ok(pressed('drive') === 'true' && pressed('bike') === 'false', 'mode buttons: aria-pressed true only on the selected mode');
    a.el.langBtn.click();
    ok(label(a, 'drive') === '駕駛, 地圖顯示緊' && label(a, 'bike') === '單車, 喺地圖顯示', 'mode buttons: aria-label in 繁中 after the language switch');
  }
  { // local search hit → no worldwide request; worldwide fallback failing → "not answering", nothing routed
    const a = boot({ search: '?from=51,-114&fn=Tower', respond: u => (u.includes('nominatim') ? { status: 200, body: [{ lat: '51.1', lon: '-114.1', name: 'Local' }] } : null) });
    a.el.toQ.value = 'Local'; a.el.planForm.dispatch('submit');
    await flush();
    const nom = a.fetches.filter(f => f.url.includes('nominatim'));
    ok(nom.length === 1 && /bounded=1/.test(nom[0].url), 'a local match ends the search: one bounded Nominatim call, no worldwide request');
    ok(a.fetches.filter(f => f.url.includes('routing')).length === 3, 'a local match plans the trip');
    const b = boot({ search: '?from=51,-114&fn=Tower', respond: u => (u.includes('nominatim') ? (/bounded=0/.test(u) ? { status: 502, body: {} } : { status: 200, body: [] }) : null) });
    b.el.toQ.value = 'Far away'; b.el.planForm.dispatch('submit');
    await flush();
    ok(b.fetches.filter(f => f.url.includes('nominatim')).length === 2 && /not answering/.test(b.el.toResults.innerHTML), 'worldwide fallback failing → "not answering" message');
    ok(!b.fetches.some(f => f.url.includes('routing')) && !b.el.planBtn.disabled && !/to=/.test(b.url()), 'worldwide fallback failing → nothing routed, button released, no destination in URL');
  }
  { // recent trips through the app: re-planning a trip moves it to the top (no duplicate); the list stays capped
    const trip = (i) => ({ from: { lat: 50 + i / 100, lon: -114, name: 'F' + i }, to: { lat: 51, lon: -113, name: 'T' + i } });
    const old = []; for (let i = 0; i < 9; i++) old.push(trip(i));
    old[5] = { from: { lat: 51, lon: -114, name: 'Tower' }, to: { lat: 51.1, lon: -114.1, name: 'U of C' } };
    const a = boot({ search: Q, storage: { 'openride-recent': JSON.stringify(old) } });
    await flush();
    const rec = JSON.parse(a.store['openride-recent']);
    ok(rec.length === 8, 'recent trips capped at 8 after a plan (got ' + rec.length + ')');
    ok(rec[0].from.name === 'Tower' && rec.filter(t => t.from.name === 'Tower').length === 1, 'a re-planned trip moves to the top, never listed twice');
    ok(rec[1].from.name === 'F0' && !rec.some(t => t.from.name === 'F8'), 'older trips keep their order; the oldest drops off');
    ok((a.el.recent.innerHTML.match(/class="trip"/g) || []).length === 8, 'recent list shows the 8 kept trips');
  }
  { // language switch before any plan: no results rendered, URL and empty state in 繁中
    const a = boot();
    let err = null; try { a.el.langBtn.click(); } catch (e) { err = e; }
    ok(!err && /lang=zh/.test(a.url()), 'language switch before planning works and writes lang=zh' + (err ? ': ' + err.message : ''));
    ok(a.el.out.hidden && a.el.modes.innerHTML === '' && !a.fetches.length, 'language switch before planning: no results shown, nothing fetched');
    ok(a.el.recent.innerHTML.includes('規劃過') && a.el.langBtn.textContent === 'EN', 'language switch before planning: empty recent list and toggle in 繁中');
    a.el.langBtn.click();
    ok(!/lang=/.test(a.url()) && a.el.recent.innerHTML.includes('Trips you plan'), 'switching back to English drops lang from the URL');
  }
  { // choosing a mode while routes are still loading: choice sticks, fare still comes from drive
    const a = boot({ search: Q, respond: u => (u.includes('routing') ? 'hold' : null) });
    a.el.modes.querySelectorAll('.modebtn').find(b => b.dataset.m === 'bike').click();
    ok(/mode=bike/.test(a.url()) && /mode-bike sel/.test(a.el.modes.innerHTML) && (a.el.modes.innerHTML.match(/sk-line/g) || []).length === 3, 'mode chosen while loading: selected, all three still on skeletons');
    a.fetches.forEach(f => { const p = Object.keys(ROUTES).find(k => f.url.includes('/' + k + '/')); f.resolve(200, ROUTES[p]); });
    await flush();
    const est = a.P.fareEstimate(5000, 600);
    ok(/mode-bike sel/.test(a.el.modes.innerHTML) && a.el.fare.innerHTML.includes('CA$' + est.low + '–' + est.high), 'routes arriving keep the chosen mode; fare is the drive estimate');
    ok(!a.el.planBtn.disabled && /mode=bike/.test(a.url()), 'plan button released; URL keeps mode=bike');
  }

  /* ---------- coverage burn 2026-12-21 (e): stale answers, edits mid-routing, unnamed places, retry → fare, wording parity ---------- */
  const count = (a, s) => a.fetches.filter(f => f.url.includes(s)).length;
  const noms = u => u.includes('nominatim');
  { // a slow place search must not overwrite what the user typed since
    const a = boot({ respond: u => (noms(u) ? 'hold' : null) });
    a.el.fromQ.value = 'Tower'; a.el.fromQ.dispatch('keydown', { key: 'Enter' });
    await flush();
    a.el.fromQ.value = 'Airport'; a.el.fromQ.dispatch('input');
    a.fetches[0].resolve(200, [{ lat: '51.04', lon: '-114.06', name: 'Tower' }]);
    await flush();
    known(a.el.fromQ.value === 'Airport', 'app.js search(): a late answer for an old query overwrites newer typing (typed "Airport", field became "' + a.el.fromQ.value + '")');
  }
  { // editing an end while its routes are loading: nothing half-planned is saved, the button comes back
    const a = boot({ search: Q, respond: u => (u.includes('routing') ? 'hold' : null) });
    a.el.toQ.value = 'U of'; a.el.toQ.dispatch('input');
    a.fetches.forEach(f => f.resolve(200, osrm(5000, 600)));
    await flush();
    ok(!('openride-recent' in a.store) && !a.tracks.some(t => t[0] === 'plan_route'), 'end edited while routing: the abandoned trip is not saved or tracked');
    ok(!a.el.planBtn.disabled && a.el.fare.hidden, 'end edited while routing: plan button released, no fare shown');
    known(a.el.out.hidden || !a.el.modes.innerHTML.includes('sk-line'), 'app.js routeMode(): editing an end while routing leaves the results on loading skeletons for good (answers dropped, nothing re-rendered)');
  }
  { // places without a name (coordinates-only link): Plan again needs no place search
    const a = boot({ search: '?from=51,-114&to=51.1,-114.1', respond: u => (noms(u) ? { status: 200, body: [] } : null) });
    await flush();
    a.el.planForm.dispatch('submit');
    await flush();
    known(count(a, 'nominatim') === 0 && count(a, 'routing') === 6, 'app.js search(): Plan on a coordinates-only link geocodes the text "51, -114" instead of using the known point (' + count(a, 'nominatim') + ' Nominatim calls, ' + (count(a, 'routing') - 3) + ' routes)');
    const trip = { from: { lat: 51, lon: -114, name: '' }, to: { lat: 51.1, lon: -114.1, name: '' } };
    const b = boot({ storage: { 'openride-recent': JSON.stringify([trip]) } });
    b.el.recent.querySelector('.trip').click();
    await flush();
    known(b.el.fromQ.value !== '' && b.el.toQ.value !== '', 'app.js setPlace(): tapping a recent trip without names plans it but leaves both fields blank (Plan then says "Set a start and a destination first.")');
  }
  { // Save tapped twice while "Saved" is showing
    const a = boot({ search: Q });
    await flush();
    a.el.saveFav.click(); a.el.saveFav.click();
    await flush();
    known(a.el.saveFav.kids[0].textContent === 'saveFav', 'app.js saveAs(): a second tap within 1.4 s leaves the button reading "Saved" for good (got "' + a.el.saveFav.kids[0].textContent + '")');
  }
  { // Retry on drive brings the fare and hand-off back; a second failure offers Retry again
    let down = true;
    const a = boot({ search: Q, respond: u => (u.includes('routed-car') && down ? { status: 503, body: {} } : null) });
    await flush();
    a.el.modes.querySelector('.retry').click();
    ok(/sk-line/.test(a.el.modes.innerHTML) && !/class="link retry"/.test(a.el.modes.innerHTML), 'Retry shows a skeleton in place of "No route"');
    await flush();
    ok(a.el.modes.innerHTML.includes('No route') && a.el.fare.hidden, 'Retry failing again: "No route" with Retry, still no fare');
    down = false;
    a.el.modes.querySelector('.retry').click();
    await flush();
    ok(!a.el.fare.hidden && a.el.fare.innerHTML.includes('CA$11–17') && !a.el.saveRow.hidden, 'Retry on drive succeeding brings back the fare, hand-off links and save row');
  }
  { // a new trip whose drive route fails must not keep the previous trip's fare
    let down = false;
    const a = boot({ search: Q, respond: u => (u.includes('routed-car') && down ? { status: 503, body: {} } : null) });
    await flush();
    ok(!a.el.fare.hidden, 'first trip shows a fare');
    down = true; a.el.swapBtn.click();
    ok(a.el.fare.hidden, 'a new plan hides the old fare at once');
    await flush();
    ok(a.el.fare.hidden, 'new trip without a drive route never shows the old fare');
  }
  { // route server answers 200 with "NoRoute" (e.g. across an ocean) or an unreadable body
    const a = boot({ search: Q, respond: u => (u.includes('routed-foot') ? { status: 200, body: { code: 'NoRoute', routes: [] } } : u.includes('routed-bike') ? { status: 200, body: null } : null) });
    await flush();
    ok((a.el.modes.innerHTML.match(/No route/g) || []).length === 2 && a.el.modes.innerHTML.includes('10 min'), 'OSRM 200 with NoRoute / empty body → "No route" for that mode only');
  }
  { // Enter on the destination with no start yet: place settled, nothing routed; other keys do nothing
    const a = boot({ respond: u => (noms(u) ? { status: 200, body: [{ lat: '51.1', lon: '-114.1', name: 'Dest' }] } : null) });
    a.el.toQ.value = 'Dest'; a.el.toQ.dispatch('keydown', { key: 't' });
    await flush();
    ok(a.fetches.length === 0, 'typing never searches (no per-keystroke Nominatim calls)');
    let prevented = false;
    a.el.toQ.dispatch('keydown', { key: 'Enter', preventDefault() { prevented = true; } });
    await flush();
    ok(prevented && /to=51\.1/.test(a.url()) && count(a, 'routing') === 0 && a.el.out.hidden, 'Enter on the destination alone settles it without submitting or routing');
    a.el.fromQ.value = '   '; a.el.planForm.dispatch('submit');
    ok(a.el.planMsg.textContent === 'Set a start and a destination first.' && a.fetches.length === 1, 'a start of only spaces counts as empty');
  }
  { // messages follow the language: 繁中 errors, search language, location name
    let ask = null;
    const a = boot({ search: '?lang=zh', geo: { getCurrentPosition: (y, n, o) => { ask = { y, n, o }; } }, respond: u => (noms(u) ? { status: 200, body: [] } : null) });
    a.el.planForm.dispatch('submit');
    ok(a.el.planMsg.textContent.includes('請先設定'), 'empty plan message in 繁中');
    a.el.toQ.value = 'xyz'; a.el.toQ.dispatch('keydown', { key: 'Enter' });
    await flush();
    ok(a.el.toResults.innerHTML.includes('搵唔到「xyz」') && a.fetches.every(f => /accept-language=zh-Hant/.test(f.url)), 'no-match message and Nominatim language in 繁中');
    a.el.locBtn.click();
    ok(ask.o.timeout > 0 && ask.o.timeout <= 30000, 'location request has a timeout (the busy button always comes back)');
    ask.y({ coords: { latitude: 51, longitude: -114 } });
    ok(a.el.fromQ.value === '我的位置' && count(a, 'routing') === 0, 'location fix named in 繁中; no destination → nothing routed');
  }
  { // every message exists in both languages (a missing key would print "undefined")
    const src = (/var T = (\{[\s\S]*?\n {2}\});/.exec(SRC.app) || [])[1];
    const T = vm.runInNewContext('(' + src + ')');
    ok(Object.keys(T.en).sort().join() === Object.keys(T.zh).sort().join(), 'EN and 繁中 message tables have the same keys');
    const used = new Set([...SRC.app.matchAll(/\bt\('(\w+)'\)/g)].map(m => m[1]).concat(['drive', 'walk', 'bike']));
    ok(used.size > 10 && [...used].every(k => T.en[k] && T.zh[k]), 'every message app.js uses is defined in both languages');
  }
  // --- coverage burn 2026-12-21 (f): gaps found by mutating app.js and seeing which changes no test noticed ---
  { // Plan must never submit the form for real (a page reload would drop the typed trip)
    const a = boot();
    let stopped = 0;
    a.el.planForm.dispatch('submit', { preventDefault: () => { stopped++; } });
    ok(stopped === 1, 'Plan with empty fields does not reload the page');
    const b = boot({ search: Q });
    b.el.planForm.dispatch('submit', { preventDefault: () => { stopped++; } });
    await flush();
    ok(stopped === 2, 'Plan with both ends set does not reload the page');
  }
  { // language switch reaches placeholders and screen-reader labels, and comes back
    const ph = new El('input', { 'data-en-ph': 'Start', 'data-zh-ph': '起點' });
    const aria = new El('button', { 'data-en-aria': 'Swap', 'data-zh-aria': '對調' });
    const a = boot({ labels: [ph, aria] });
    ok(ph.placeholder === 'Start' && aria.getAttribute('aria-label') === 'Swap', 'placeholders and aria-labels in English at boot');
    a.el.langBtn.click();
    ok(ph.placeholder === '起點' && aria.getAttribute('aria-label') === '對調', 'language switch: placeholders and aria-labels in 繁中');
    a.el.langBtn.click();
    ok(ph.placeholder === 'Start' && aria.getAttribute('aria-label') === 'Swap' && a.doc.documentElement.lang === 'en', 'switching back restores English');
  }
  { // Enter on the destination with the start settled plans the trip
    const a = boot({ search: '?from=51,-114&fn=Tower', respond: u => (noms(u) ? { status: 200, body: [{ lat: '51.1', lon: '-114.1', name: 'Zoo' }] } : null) });
    a.el.toQ.value = 'Zoo'; a.el.toQ.dispatch('keydown', { key: 'Enter' });
    await flush();
    ok(count(a, 'routing') === 3 && !a.el.out.hidden, 'Enter on the destination, start already set → all 3 modes routed');
  }
  { // picking a start when the destination is already settled: no second place search
    const a = boot({ search: '?to=51.1,-114.1&tn=Zoo', respond: u => (noms(u) ? { status: 200, body: [{ lat: '51', lon: '-114', name: 'Main A' }, { lat: '51.2', lon: '-114.2', name: 'Main B' }] } : null) });
    a.el.fromQ.value = 'Main'; a.el.fromQ.dispatch('keydown', { key: 'Enter' });
    await flush();
    a.el.fromResults.querySelectorAll('.pick')[1].click();
    ok(count(a, 'routing') === 3, 'picked start + settled destination → routed at once, without waiting on a search');
    await flush();
    ok(a.fetches.filter(f => noms(f.url)).length === 1 && a.el.fromQ.value === 'Main B', 'picked start + settled destination → destination not searched again');
    ok(a.el.fromResults.hidden && a.el.fromResults.innerHTML === '', 'pick list closes after the pick');
  }
  { // location request options: precise fix, bounded wait, a recent fix may be reused
    let o = null;
    const a = boot({ geo: { getCurrentPosition: (y, n, opt) => { o = opt; } } });
    a.el.locBtn.click();
    ok(o.enableHighAccuracy === true && o.maximumAge <= 60000, 'location request asks for a precise fix, at most 1 minute old');
  }
  { // the selected mode is drawn as soon as it answers, not when the slowest mode does
    const lines = [];
    const g = { clearLayers() { lines.length = 0; }, addTo() { return g; } };
    const m = { setView() { return m; }, fitBounds() {} };
    let mapOpts = null, tileOpts = null;
    const L = { map: (id, o) => { mapOpts = o; return m; }, tileLayer: (u, o) => { tileOpts = o; return { addTo() {} }; }, layerGroup: () => g,
      circleMarker: () => ({ addTo() {} }), polyline: ll => ({ addTo() { lines.push(ll); return this; }, getBounds: () => ll }) };
    const a = boot({ search: Q, L, respond: u => (/routed-(foot|bike)/.test(u) ? 'hold' : null) });
    await flush();
    ok(lines.length === 1, 'drive line on the map while walk and bike are still loading');
    ok(a.el.modes.innerHTML.includes('10 min') && a.el.planBtn.disabled, 'drive time shown while walk and bike are still loading');
    ok(mapOpts.attributionControl === true && /openstreetmap\.org\/copyright/.test(tileOpts.attribution), 'map credits OpenStreetMap (required by the tile and data licence)');
    ok(tileOpts.maxZoom === 19, 'map never asks for tiles past zoom 19 (OpenStreetMap serves none)');
  }
  { // Retry sits inside the mode button: its tap must not also reach that button
    const a = boot({ search: Q, respond: u => (u.includes('routed-bike') ? 'throw' : null) });
    await flush();
    let stopped = 0;
    a.el.modes.querySelector('.retry').dispatch('click', { stopPropagation: () => { stopped++; } });
    ok(stopped === 1, 'Retry tap does not bubble into choosing the mode');
    await flush();
  }
  { // while a search runs: the skeleton list is visible and the button says busy to screen readers
    const a = boot({ respond: u => (noms(u) ? 'hold' : null) });
    a.el.fromResults.hidden = true;
    a.el.fromQ.value = 'Tower'; a.el.toQ.value = 'Zoo';
    a.el.planForm.dispatch('submit');
    ok(a.el.fromResults.hidden === false && a.el.planBtn.getAttribute('aria-busy') === 'true', 'searching: skeleton list visible, Plan button aria-busy');
  }
  { // saved-places row: hidden while empty, shown from the first saved place
    const a = boot({ search: Q });
    ok(a.el.saved.hidden === true, 'nothing saved → saved-places row hidden');
    await flush();
    a.el.saveWork.click();
    ok(a.el.saved.hidden === false && a.el.saved.innerHTML.includes('c-work'), 'first saved place → row appears');
  }
  // --- coverage burn 2026-12-28 (g): shared-link names as HTML, a second trip after a first, map fit while loading, small promises ---
  { // a shared link is written by someone else: its place names must reach every list as text, never as HTML
    const evil = '<img src=x onerror=alert(1)>';
    const a = boot({ search: '?from=51,-114&fn=' + encodeURIComponent(evil) + '&to=51.1,-114.1&tn=' + encodeURIComponent(evil) });
    await flush();
    a.el.saveFav.click();
    ok(a.el.recent.innerHTML.split('&lt;img src=x').length === 3 && !a.el.recent.innerHTML.includes('<img'), 'shared-link names are escaped in recent trips (both ends)');
    ok(a.el.saved.innerHTML.includes('&lt;img src=x') && !a.el.saved.innerHTML.includes('<img'), 'shared-link name is escaped in the saved-place chip');
    ok(!a.el.fare.innerHTML.includes('<img') && !a.el.modes.innerHTML.includes('<img'), 'shared-link names never reach the fare card or modes as HTML');
    a.el.saved.querySelector('.c-fav').click();
    ok(a.el.toQ.value === evil, 'the saved chip still gives the real name back');
  }
  { // a second trip while the first is on screen: old times and the old fare go away at once
    let hold = false;
    const trip = { from: { lat: 50, lon: -113, name: 'C' }, to: { lat: 50.1, lon: -113.1, name: 'D' } };
    const a = boot({ search: Q, storage: { 'openride-recent': JSON.stringify([trip]) }, respond: u => (hold && u.includes('routing') ? 'hold' : null) });
    await flush();
    ok(a.el.modes.innerHTML.includes('10 min') && !a.el.fare.hidden, 'first trip on screen');
    a.el.planMsg.textContent = 'Set a start and a destination first.';
    let scrolled = 0; a.el.plan.scrollIntoView = () => { scrolled++; };
    const html = []; const set = Object.getOwnPropertyDescriptor(El.prototype, 'innerHTML').set;
    Object.defineProperty(a.el.modes, 'innerHTML', { get() { return this._html; }, set(h) { html.push(h); set.call(this, h); } });
    hold = true;
    a.el.recent.querySelectorAll('.trip').find(b => b.dataset.i === '1').click();
    ok(html.length > 0 && html.every(h => !/\d min|km</.test(h)), 'new trip: no mode ever shows the previous trip\'s time while loading');
    ok(a.el.fare.hidden, 'new trip: the previous fare is hidden while loading');
    ok(a.el.planMsg.textContent === '', 'planning clears an old "set a start and a destination" message');
    ok(scrolled === 1, 'tapping a recent trip scrolls back up to the planner');
  }
  { // map: the view fits both ends while routes load
    const fits = [], items = [];
    const g = { clearLayers() { items.length = 0; }, addTo() { return g; } };
    const mk = (kind, ll) => ({ ll, addTo() { items.push(kind); return this; }, getBounds: () => ll });
    const L = { map: () => { const m = { setView: () => m, fitBounds: b => fits.push(JSON.stringify(b)) }; return m; }, tileLayer: () => ({ addTo() {} }), layerGroup: () => g, circleMarker: ll => mk('marker', ll), polyline: ll => mk('line', ll) };
    const a = boot({ search: Q, L, respond: u => (u.includes('routing') ? 'hold' : null) });
    ok(!a.bootError && fits.join() === '[[51,-114],[51.1,-114.1]]' && items.join() === 'marker,marker', 'routes loading: map already fits start and destination (got ' + fits.join() + ')');
  }
  { // message lists: hidden in the page, so every message must open its list; errors are styled as errors
    const a = boot();
    a.el.fromResults.hidden = true;
    a.el.locBtn.click();
    ok(a.el.fromResults.hidden === false && /class="msg err" role="status"/.test(a.el.fromResults.innerHTML), 'location message opens the list, styled as an error and announced');
  }
  { // place search: counted, and the pick list takes the keyboard focus
    const a = boot({ respond: u => (noms(u) ? { status: 200, body: [{ lat: '51', lon: '-114', name: 'One' }, { lat: '51.2', lon: '-114', name: 'Two' }] } : null) });
    const focused = [], was = El.prototype.focus;
    El.prototype.focus = function () { focused.push(this); };
    try {
      a.el.fromQ.value = 'Main'; a.el.fromQ.dispatch('keydown', { key: 'Enter' });
      await flush();
    } finally { El.prototype.focus = was; }
    ok(focused.length === 1 && focused[0].dataset.i === '0', 'pick list: keyboard focus moves to the first match');
    const ev = a.tracks.filter(t => t[0] === 'place_search');
    ok(ev.length === 1 && JSON.stringify(ev[0][1]) === '{"results":2}', 'place_search tracked with the result count only');
  }

  // --- coverage gap pass 2026-12-29: seams found by deleting lines (.planning/audits/coverage-2026-12-29.md) ---
  { // the fare is always labelled as an estimate: the page, README and STATUS all promise it
    const a = boot({ search: Q });
    await flush();
    ok(a.el.fare.innerHTML.includes('Rideshare, estimated') && /class="note">Formula estimate, not a quote/.test(a.el.fare.innerHTML), 'fare card says "estimated" and "not a quote"');
    a.el.langBtn.click();
    ok(/class="note">公式估算，唔係報價/.test(a.el.fare.innerHTML), 'fare card says it is not a quote in 繁中 too');
    const li = a.el.modes.innerHTML.split('<li ').slice(1);
    ok(li.length === 3 && li.every(x => /<span class="mi"><svg viewBox="[^"]+" aria-hidden="true">/.test(x)) && new Set(li.map(x => /<svg[^]*?<\/svg>/.exec(x)[0])).size === 3, 'each mode has its own icon, hidden from screen readers');
    ok(!/undefined|NaN|\bnull\b/.test(['modes', 'fare', 'recent', 'saved'].map(k => a.el[k].innerHTML).join()), 'no "undefined", "NaN" or "null" on screen');
  }
  { // an empty field is never sent to Nominatim
    const a = boot({ respond: u => (noms(u) ? { status: 200, body: [] } : null) });
    a.el.fromQ.value = '  '; a.el.fromQ.dispatch('keydown', { key: 'Enter' });
    await flush();
    ok(a.fetches.length === 0, 'Enter in an empty field searches nothing');
    a.el.fromQ.value = 'Tower'; a.el.toQ.value = '';
    a.el.planForm.dispatch('submit');
    await flush();
    ok(a.fetches.length === 0 && a.el.planMsg.textContent === 'Set a start and a destination first.' && !a.el.planBtn.disabled, 'Plan with one end empty asks for it and searches nothing');
  }
  { // a server that accepts the request and never answers (the harness runs every timer at once, so a timeout would have fired)
    const a = boot({ search: Q, respond: u => (u.includes('routing') ? 'hold' : null) });
    await flush();
    known(!a.el.planBtn.disabled && !a.el.modes.innerHTML.includes('sk-line'), 'app.js routeMode(): no time limit on the route request, so a server that never answers leaves skeletons, a busy Plan button and no Retry until the browser itself gives up');
    const b = boot({ respond: u => (noms(u) ? 'hold' : null) });
    b.el.fromQ.value = 'Tower'; b.el.toQ.value = 'Zoo'; b.el.planForm.dispatch('submit');
    await flush();
    known(!b.el.planBtn.disabled && !b.el.fromResults.innerHTML.includes('class="sk"'), 'app.js search(): no time limit on the place search, so a server that never answers leaves the skeleton list and a busy Plan button until the browser itself gives up');
  }
};
