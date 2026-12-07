/* OpenRide planner core — pure logic, no DOM. Loaded by the page (window.OpenRide)
 * and by `node test.js` (module.exports). Free, open data only:
 *   geocoding  — Nominatim (OpenStreetMap), on explicit search only, ≤1 request/second
 *   routing    — OSRM on the FOSSGIS servers (routing.openstreetmap.de): car / foot / bike
 * No API keys, no per-call cost. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.OpenRide = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  var NOMINATIM = 'https://nominatim.openstreetmap.org/search';
  var OSRM = 'https://routing.openstreetmap.de';
  var MODES = ['drive', 'walk', 'bike'];
  var PROFILE = { drive: 'routed-car', walk: 'routed-foot', bike: 'routed-bike' };
  // Calgary-first: searches are biased (not limited) to the Calgary area.
  var CALGARY_VIEWBOX = '-114.32,51.21,-113.86,50.84';

  /* ---------- rideshare fare estimate (formula, labelled — never a quote) ----------
   * Calgary-calibrated approximation of a standard rideshare fare (CAD):
   * booking fee + base + per-km + per-minute, floored at a minimum fare.
   * Real prices move with demand; the range (low ×0.9 … high ×1.35) says so. */
  var FARE = { currency: 'CAD', booking: 2.75, base: 2.5, perKm: 0.81, perMin: 0.3, minimum: 7.5, low: 0.9, high: 1.35 };

  function fareEstimate(distanceM, durationS) {
    if (!(distanceM >= 0) || !(durationS >= 0)) return null;
    var raw = FARE.booking + FARE.base + FARE.perKm * (distanceM / 1000) + FARE.perMin * (durationS / 60);
    var mid = Math.max(FARE.minimum, raw);
    return {
      currency: FARE.currency,
      low: Math.max(FARE.minimum, Math.floor(mid * FARE.low)),
      high: Math.ceil(mid * FARE.high)
    };
  }

  /* ---------- formatting ---------- */
  function fmtDuration(s, zh) {
    var m = Math.max(1, Math.round(s / 60));
    if (m < 60) return zh ? m + ' 分鐘' : m + ' min';
    var h = Math.floor(m / 60), r = m % 60;
    if (zh) return h + ' 小時' + (r ? ' ' + r + ' 分' : '');
    return h + ' h' + (r ? ' ' + r + ' min' : '');
  }
  function fmtDistance(m) {
    if (m < 1000) return Math.round(m / 10) * 10 + ' m';
    return (m < 10000 ? (m / 1000).toFixed(1) : Math.round(m / 1000)) + ' km';
  }

  /* ---------- places ---------- */
  function round5(n) { return Math.round(n * 1e5) / 1e5; }
  function validPlace(p) {
    return !!p && isFinite(p.lat) && isFinite(p.lon) && Math.abs(p.lat) <= 90 && Math.abs(p.lon) <= 180;
  }
  function place(lat, lon, name) {
    return { lat: round5(+lat), lon: round5(+lon), name: String(name || '').slice(0, 120) };
  }

  /* ---------- URL = state ----------
   * ?from=lat,lon&fn=label&to=lat,lon&tn=label&mode=walk&lang=zh */
  function parseLatLon(s) {
    var m = /^\s*(-?\d+(?:\.\d+)?)\s*,\s*(-?\d+(?:\.\d+)?)\s*$/.exec(s || '');
    if (!m) return null;
    var p = place(m[1], m[2], '');
    return validPlace(p) ? p : null;
  }
  function stateFromQuery(search) {
    var q = new URLSearchParams(search || '');
    var st = { from: null, to: null, mode: 'drive', lang: q.get('lang') === 'zh' ? 'zh' : 'en' };
    var f = parseLatLon(q.get('from')), t = parseLatLon(q.get('to'));
    if (f) { f.name = (q.get('fn') || '').slice(0, 120); st.from = f; }
    if (t) { t.name = (q.get('tn') || '').slice(0, 120); st.to = t; }
    if (MODES.indexOf(q.get('mode')) >= 0) st.mode = q.get('mode');
    return st;
  }
  function stateToQuery(st) {
    var q = new URLSearchParams();
    if (st.from && validPlace(st.from)) { q.set('from', st.from.lat + ',' + st.from.lon); if (st.from.name) q.set('fn', st.from.name); }
    if (st.to && validPlace(st.to)) { q.set('to', st.to.lat + ',' + st.to.lon); if (st.to.name) q.set('tn', st.to.name); }
    if (st.mode && st.mode !== 'drive') q.set('mode', st.mode);
    if (st.lang === 'zh') q.set('lang', 'zh');
    var s = q.toString();
    return s ? '?' + s : '';
  }

  /* ---------- Nominatim ---------- */
  // Local first: search inside a box (around a place already chosen, else Calgary) with bounded=1;
  // the caller falls back to a worldwide search (near = null) only when the local search finds nothing.
  function viewboxAround(p) {
    if (!p || !validPlace(p)) return CALGARY_VIEWBOX;
    var d = 0.45;
    return [round5(p.lon - d), round5(p.lat + d), round5(p.lon + d), round5(p.lat - d)].join(',');
  }
  function searchUrl(query, lang, near) {
    var q = new URLSearchParams({
      q: query, format: 'jsonv2', limit: '6', addressdetails: '0',
      viewbox: near === null ? CALGARY_VIEWBOX : viewboxAround(near), bounded: near === null ? '0' : '1',
      'accept-language': lang === 'zh' ? 'zh-Hant,zh,en' : 'en'
    });
    return NOMINATIM + '?' + q.toString();
  }
  function parseSearch(json) {
    if (!Array.isArray(json)) return [];
    return json.map(function (r) {
      var full = String(r.display_name || '');
      var p = place(r.lat, r.lon, r.name || full.split(',')[0]);
      p.detail = full;
      return p;
    }).filter(validPlace);
  }
  // Nominatim usage policy: at most one request per second, no per-keystroke autocomplete.
  function makeThrottle(minGapMs, now) {
    var last = -Infinity;
    now = now || function () { return Date.now(); };
    return function waitMs() {
      var t = now(), wait = Math.max(0, last + minGapMs - t);
      last = t + wait;
      return wait;
    };
  }

  /* ---------- OSRM ---------- */
  function routeUrl(mode, from, to) {
    if (!PROFILE[mode]) throw new Error('unknown mode ' + mode);
    return OSRM + '/' + PROFILE[mode] + '/route/v1/driving/' +
      from.lon + ',' + from.lat + ';' + to.lon + ',' + to.lat +
      '?overview=full&geometries=geojson&alternatives=false&steps=false';
  }
  function parseRoute(json) {
    if (!json || json.code !== 'Ok' || !json.routes || !json.routes.length) return null;
    var r = json.routes[0];
    if (!(r.distance >= 0) || !(r.duration >= 0)) return null;
    var coords = (r.geometry && r.geometry.coordinates) || [];
    return { distance: r.distance, duration: r.duration, line: coords.map(function (c) { return [c[1], c[0]]; }) };
  }

  /* ---------- one tap out to rideshare ---------- */
  function rideshareLinks(from, to) {
    var u = new URLSearchParams();
    u.set('action', 'setPickup');
    u.set('pickup[latitude]', from.lat); u.set('pickup[longitude]', from.lon);
    if (from.name) u.set('pickup[nickname]', from.name);
    u.set('dropoff[latitude]', to.lat); u.set('dropoff[longitude]', to.lon);
    if (to.name) u.set('dropoff[nickname]', to.name);
    var l = new URLSearchParams();
    l.set('id', 'lyft');
    l.set('pickup[latitude]', from.lat); l.set('pickup[longitude]', from.lon);
    l.set('destination[latitude]', to.lat); l.set('destination[longitude]', to.lon);
    return {
      uber: 'https://m.uber.com/ul/?' + u.toString(),
      lyft: 'https://ride.lyft.com/ridetype?' + l.toString()
    };
  }

  /* ---------- saved places + recent trips (localStorage shape) ---------- */
  var RECENT_MAX = 8;
  function addRecent(list, from, to) {
    var key = function (t) { return t.from.lat + ',' + t.from.lon + '>' + t.to.lat + ',' + t.to.lon; };
    var trip = { from: from, to: to };
    var out = [trip].concat((list || []).filter(function (t) { return t && t.from && t.to && key(t) !== key(trip); }));
    return out.slice(0, RECENT_MAX);
  }
  function addFavourite(list, p) {
    var out = (list || []).filter(function (f) { return f && !(f.lat === p.lat && f.lon === p.lon); });
    out.unshift(p);
    return out.slice(0, 12);
  }

  return {
    MODES: MODES, FARE: FARE, RECENT_MAX: RECENT_MAX,
    fareEstimate: fareEstimate, fmtDuration: fmtDuration, fmtDistance: fmtDistance,
    place: place, validPlace: validPlace,
    stateFromQuery: stateFromQuery, stateToQuery: stateToQuery,
    searchUrl: searchUrl, parseSearch: parseSearch, makeThrottle: makeThrottle,
    routeUrl: routeUrl, parseRoute: parseRoute, rideshareLinks: rideshareLinks,
    addRecent: addRecent, addFavourite: addFavourite
  };
});
