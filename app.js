/* OpenRide app — DOM layer over planner.js (window.OpenRide). No build, no dependencies
 * beyond Leaflet for the map (optional: the planner works without it). */
(function () {
  'use strict';
  var O = window.OpenRide;
  var $ = function (id) { return document.getElementById(id); };
  var LS = { home: 'openride-home', work: 'openride-work', favs: 'openride-favs', recent: 'openride-recent' };

  var T = {
    en: {
      drive: 'Drive', walk: 'Walk', bike: 'Bike',
      searching: 'Searching…', pick: 'Choose a place',
      noPlace: function (q) { return 'No place found for “' + q + '”. Try a street address or a landmark name.'; },
      searchFail: 'Place search is not answering right now (OpenStreetMap Nominatim). Try again in a moment.',
      needBoth: 'Set a start and a destination first.',
      routeFail: 'No route', retry: 'Retry',
      fareTitle: 'Rideshare, estimated',
      fareNote: 'Formula estimate, not a quote — calibrated for Calgary; real prices move with demand.',
      openUber: 'Open in Uber', openLyft: 'Open in Lyft',
      setHome: 'Set as Home', setWork: 'Set as Work', save: 'Save destination', saved: 'Saved',
      home: 'Home', work: 'Work', myLoc: 'My location', locFail: 'Location unavailable — type a start instead.',
      recentEmpty: 'Trips you plan appear here, one tap to plan again.',
      mapOff: 'Map unavailable — routes and times still work.',
      shown: 'shown on map', choose: 'Show on map'
    },
    zh: {
      drive: '駕駛', walk: '步行', bike: '單車',
      searching: '搜尋中…', pick: '揀一個地點',
      noPlace: function (q) { return '搵唔到「' + q + '」。試吓輸入街道地址或地標名。'; },
      searchFail: '地點搜尋暫時冇回應（OpenStreetMap Nominatim），請稍後再試。',
      needBoth: '請先設定起點同目的地。',
      routeFail: '冇路線', retry: '再試',
      fareTitle: '叫車（估算）',
      fareNote: '公式估算，唔係報價 — 以 Calgary 校準；實際價錢隨需求浮動。',
      openUber: '用 Uber 開', openLyft: '用 Lyft 開',
      setHome: '設為屋企', setWork: '設為公司', save: '收藏目的地', saved: '已收藏',
      home: '屋企', work: '公司', myLoc: '我的位置', locFail: '攞唔到位置 — 請直接輸入起點。',
      recentEmpty: '規劃過嘅行程會喺度出現，一㩒再規劃。',
      mapOff: '地圖暫時用唔到 — 路線同時間照用得。',
      shown: '地圖顯示緊', choose: '喺地圖顯示'
    }
  };

  var st = O.stateFromQuery(location.search);
  var routes = {};          // mode -> {distance,duration,line} | 'fail' | 'loading'
  var map = null, layer = null;
  var throttle = O.makeThrottle(1100);
  var t = function (k) { return T[st.lang][k]; };

  function lsGet(k, d) { try { var v = JSON.parse(localStorage.getItem(k)); return v == null ? d : v; } catch (e) { return d; } }
  function lsSet(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) {} }
  function track(ev, p) { if (window.DA) window.DA.track(ev, p || {}); }
  function esc(s) { return String(s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  var ICON = {
    drive: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 16V11l2-5h10l2 5v5M5 16h14M5 16v2M19 16v2M3 11h18"/><circle cx="8" cy="13.5" r=".6"/><circle cx="16" cy="13.5" r=".6"/></svg>',
    walk: '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="13" cy="4.5" r="1.6"/><path d="M10 21l2-6 3 3v3M12 15l-1-5 3-2 2 4h3M11 10l-3 2-1 3"/></svg>',
    bike: '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="6" cy="16" r="3.5"/><circle cx="18" cy="16" r="3.5"/><path d="M6 16l4-7h5l3 7M10 9l3 7h-1M14 6h2"/></svg>'
  };

  /* ---------- URL = state ---------- */
  function syncUrl() {
    history.replaceState(null, '', location.pathname + O.stateToQuery(st) + location.hash);
  }

  /* ---------- language ---------- */
  function applyLang() {
    var zh = st.lang === 'zh';
    document.documentElement.lang = zh ? 'zh-Hant' : 'en';
    $('langBtn').textContent = zh ? 'EN' : '繁中';
    document.querySelectorAll('[data-en]').forEach(function (e) { e.textContent = zh ? e.dataset.zh : e.dataset.en; });
    document.querySelectorAll('[data-en-ph]').forEach(function (e) { e.placeholder = zh ? e.dataset.zhPh : e.dataset.enPh; });
    document.querySelectorAll('[data-en-aria]').forEach(function (e) { e.setAttribute('aria-label', zh ? e.dataset.zhAria : e.dataset.enAria); });
    renderSaved(); renderRecent(); renderRoutes();
  }
  $('langBtn').addEventListener('click', function () {
    st.lang = st.lang === 'zh' ? 'en' : 'zh';
    applyLang(); syncUrl(); track('lang_switch', { lang: st.lang });
  });

  /* ---------- busy buttons: disabled + spinner in place ---------- */
  function busy(btn, on) { btn.disabled = on; btn.classList.toggle('busy', on); btn.setAttribute('aria-busy', on ? 'true' : 'false'); }

  /* ---------- place fields ---------- */
  var fields = { from: { input: $('fromQ'), list: $('fromResults') }, to: { input: $('toQ'), list: $('toResults') } };
  function setPlace(which, p) {
    st[which] = p;
    fields[which].input.value = p ? p.name : '';
    fields[which].list.innerHTML = '';
    fields[which].list.hidden = true;
    syncUrl();
  }
  function listMsg(which, html, cls) {
    var l = fields[which].list;
    l.innerHTML = '<li class="msg ' + (cls || '') + '" role="status">' + html + '</li>';
    l.hidden = false;
  }
  function search(which) {
    var f = fields[which], q = f.input.value.trim();
    if (!q) return Promise.resolve(null);
    if (st[which] && st[which].name === q) return Promise.resolve(st[which]);
    f.list.hidden = false;
    f.list.innerHTML = '<li class="sk"></li><li class="sk"></li><li class="sk"></li>';
    var other = st[which === 'from' ? 'to' : 'from'];
    function ask(near) {
      var wait = throttle();
      return new Promise(function (r) { setTimeout(r, wait); })
        .then(function () { return fetch(O.searchUrl(q, st.lang, near), { headers: { Accept: 'application/json' } }); })
        .then(function (r) { if (!r.ok) throw new Error('HTTP ' + r.status); return r.json(); })
        .then(O.parseSearch);
    }
    // Local first (near the other end, else Calgary); worldwide only if nothing local matches.
    return ask(other || undefined)
      .then(function (res) { return res.length ? res : ask(null); })
      .then(function (res) {
        track('place_search', { results: res.length });
        if (!res.length) { listMsg(which, esc(t('noPlace')(q)), 'err'); return null; }
        if (res.length === 1) { setPlace(which, res[0]); return res[0]; }
        f.list.innerHTML = '<li class="msg">' + esc(t('pick')) + '</li>' + res.map(function (p, i) {
          return '<li><button type="button" class="pick" data-i="' + i + '"><b>' + esc(p.name) + '</b><small>' + esc(p.detail) + '</small></button></li>';
        }).join('');
        // The user picks; the pick itself continues the plan (no button stays busy waiting on a person).
        f.list.querySelectorAll('.pick').forEach(function (b) {
          b.addEventListener('click', function () {
            setPlace(which, res[+b.dataset.i]);
            if (which === 'from' && !st.to && fields.to.input.value.trim()) search('to').then(function (p) { if (p) maybePlan(); });
            else maybePlan();
          });
        });
        f.list.querySelector('.pick').focus();
        return null;
      })
      .catch(function () { listMsg(which, esc(t('searchFail')), 'err'); return null; });
  }
  ['from', 'to'].forEach(function (w) {
    fields[w].input.addEventListener('input', function () {
      if (st[w] && st[w].name !== fields[w].input.value) { st[w] = null; syncUrl(); }
    });
    fields[w].input.addEventListener('keydown', function (e) {
      if (e.key === 'Enter') { e.preventDefault(); search(w).then(function (p) { if (p) maybePlan(); }); }
    });
  });

  $('swapBtn').addEventListener('click', function () {
    var a = st.from, b = st.to, av = fields.from.input.value, bv = fields.to.input.value;
    st.from = b; st.to = a; fields.from.input.value = bv; fields.to.input.value = av;
    syncUrl(); if (st.from && st.to) plan();
  });

  $('locBtn').addEventListener('click', function () {
    var btn = $('locBtn');
    if (!navigator.geolocation) { listMsg('from', esc(t('locFail')), 'err'); return; }
    busy(btn, true);
    navigator.geolocation.getCurrentPosition(function (pos) {
      busy(btn, false);
      setPlace('from', O.place(pos.coords.latitude, pos.coords.longitude, t('myLoc')));
      maybePlan();
    }, function () { busy(btn, false); listMsg('from', esc(t('locFail')), 'err'); }, { enableHighAccuracy: true, timeout: 12000, maximumAge: 60000 });
  });

  /* ---------- planning ---------- */
  function maybePlan() { if (st.from && st.to) plan(); }
  $('planForm').addEventListener('submit', function (e) {
    e.preventDefault();
    var btn = $('planBtn');
    busy(btn, true);
    if (!fields.from.input.value.trim() || !fields.to.input.value.trim()) { busy(btn, false); $('planMsg').textContent = t('needBoth'); return; }
    // Search the start first; only search the destination once the start is settled
    // (a start with several matches waits for the user's pick, which then continues).
    search('from').then(function (p) { return p ? search('to') : null; }).then(function () {
      busy(btn, false);
      maybePlan();
    });
  });

  function routeMode(mode) {
    routes[mode] = 'loading'; renderRoutes();
    var from = st.from, to = st.to;
    return fetch(O.routeUrl(mode, from, to))
      .then(function (r) { if (!r.ok) throw new Error('HTTP ' + r.status); return r.json(); })
      .then(function (json) { return O.parseRoute(json); })
      .catch(function () { return null; })
      .then(function (r) {
        if (st.from !== from || st.to !== to) return;   // a newer plan replaced this one
        routes[mode] = r || 'fail';
        renderRoutes(); if (mode === st.mode) drawRoute();
      });
  }
  function plan() {
    $('planMsg').textContent = '';
    routes = {};
    $('out').hidden = false;
    var btn = $('planBtn'); busy(btn, true);
    var from = st.from, to = st.to;
    Promise.all(O.MODES.map(routeMode)).then(function () {
      busy(btn, false);
      if (st.from !== from || st.to !== to) return;
      lsSet(LS.recent, O.addRecent(lsGet(LS.recent, []), from, to));
      renderRecent();
      track('plan_route', { ok_modes: O.MODES.filter(function (m) { return routes[m] && routes[m].line; }).length });
    });
    drawMarkers(); syncUrl();
  }

  function renderRoutes() {
    var box = $('modes');
    if (!box || $('out').hidden) return;
    box.innerHTML = O.MODES.map(function (m) {
      var r = routes[m], sel = m === st.mode;
      var body;
      if (r === 'loading' || r === undefined) body = '<span class="sk sk-line"></span>';
      else if (r === 'fail') body = '<span class="fail">' + esc(t('routeFail')) + '</span> <button type="button" class="link retry" data-m="' + m + '">' + esc(t('retry')) + '</button>';
      else body = '<b class="dur">' + esc(O.fmtDuration(r.duration, st.lang === 'zh')) + '</b><span class="dist">' + esc(O.fmtDistance(r.distance)) + '</span>';
      return '<li class="mode mode-' + m + (sel ? ' sel' : '') + '"><button type="button" class="modebtn" data-m="' + m + '" aria-pressed="' + sel + '" aria-label="' + esc(t(m) + (sel ? ', ' + t('shown') : ', ' + t('choose'))) + '">' +
        '<span class="mi">' + ICON[m] + '</span><span class="mn">' + esc(t(m)) + '</span><span class="mv">' + body + '</span></button></li>';
    }).join('');
    box.querySelectorAll('.modebtn').forEach(function (b) {
      b.addEventListener('click', function (e) {
        if (e.target.classList.contains('retry')) return;
        st.mode = b.dataset.m; syncUrl(); renderRoutes(); drawRoute(); track('mode_select', { mode: st.mode });
      });
    });
    box.querySelectorAll('.retry').forEach(function (b) {
      b.addEventListener('click', function (e) { e.stopPropagation(); routeMode(b.dataset.m); });
    });
    renderFare();
  }

  function renderFare() {
    var f = $('fare'), d = routes.drive;
    if (!d || !d.line) { f.hidden = true; return; }
    var est = O.fareEstimate(d.distance, d.duration), links = O.rideshareLinks(st.from, st.to);
    f.hidden = false;
    f.innerHTML = '<div class="fare-h"><span>' + esc(t('fareTitle')) + '</span><b>CA$' + est.low + '–' + est.high + '</b></div>' +
      '<p class="note">' + esc(t('fareNote')) + '</p>' +
      '<div class="outs"><a class="out" data-p="uber" href="' + esc(links.uber) + '" target="_blank" rel="noopener">' + esc(t('openUber')) + '</a>' +
      '<a class="out" data-p="lyft" href="' + esc(links.lyft) + '" target="_blank" rel="noopener">' + esc(t('openLyft')) + '</a></div>';
    f.querySelectorAll('.out').forEach(function (a) { a.addEventListener('click', function () { track('rideshare_out', { provider: a.dataset.p }); }); });
    $('saveRow').hidden = false;
  }

  /* ---------- saved places + recents ---------- */
  function chip(label, p, cls) {
    return '<button type="button" class="chip ' + (cls || '') + '" data-p="' + esc(JSON.stringify(p)) + '">' + esc(label) + '</button>';
  }
  function renderSaved() {
    var home = lsGet(LS.home, null), work = lsGet(LS.work, null), favs = lsGet(LS.favs, []);
    var html = '';
    if (home) html += chip(t('home'), home, 'c-home');
    if (work) html += chip(t('work'), work, 'c-work');
    favs.forEach(function (p) { html += chip(p.name, p, 'c-fav'); });
    var box = $('saved');
    box.innerHTML = html; box.hidden = !html;
    box.querySelectorAll('.chip').forEach(function (b) {
      b.addEventListener('click', function () {
        var p = JSON.parse(b.dataset.p);
        setPlace(st.from ? 'to' : (fields.from.input.value.trim() ? 'to' : 'from'), p);
        maybePlan();
      });
    });
  }
  function renderRecent() {
    var list = lsGet(LS.recent, []), box = $('recent');
    if (!list.length) { box.innerHTML = '<li class="empty">' + esc(t('recentEmpty')) + '</li>'; return; }
    box.innerHTML = list.map(function (trip, i) {
      return '<li><button type="button" class="trip" data-i="' + i + '"><span>' + esc(trip.from.name || (trip.from.lat + ',' + trip.from.lon)) + '</span><span class="arrow" aria-hidden="true">→</span><span>' + esc(trip.to.name || (trip.to.lat + ',' + trip.to.lon)) + '</span></button></li>';
    }).join('');
    box.querySelectorAll('.trip').forEach(function (b) {
      b.addEventListener('click', function () {
        var trip = list[+b.dataset.i];
        setPlace('from', trip.from); setPlace('to', trip.to); plan(); track('replan_recent', {});
        $('plan').scrollIntoView({ behavior: 'smooth', block: 'start' });
      });
    });
  }
  function saveAs(key, btn) {
    if (!st.to) return;
    if (key === LS.favs) lsSet(LS.favs, O.addFavourite(lsGet(LS.favs, []), st.to));
    else lsSet(key, st.to);
    renderSaved(); track('save_place', { kind: key.replace('openride-', '') });
    var lbl = btn.querySelector('[data-en]'); var old = lbl.textContent;
    lbl.textContent = t('saved'); setTimeout(function () { lbl.textContent = old; }, 1400);
  }
  $('saveHome').addEventListener('click', function () { saveAs(LS.home, this); });
  $('saveWork').addEventListener('click', function () { saveAs(LS.work, this); });
  $('saveFav').addEventListener('click', function () { saveAs(LS.favs, this); });

  /* ---------- map (Leaflet + OpenStreetMap tiles; optional) ---------- */
  function initMap() {
    if (!window.L) { $('map').innerHTML = '<p class="mapoff">' + esc(t('mapOff')) + '</p>'; return; }
    map = L.map('map', { zoomControl: true, attributionControl: true }).setView([51.0447, -114.0719], 11);
    L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
      maxZoom: 19, attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors · routes OSRM / FOSSGIS'
    }).addTo(map);
    layer = L.layerGroup().addTo(map);
  }
  function drawMarkers() {
    if (!map || !st.from || !st.to) return;
    layer.clearLayers();
    L.circleMarker([st.from.lat, st.from.lon], { radius: 7, color: '#0b0b10', weight: 2, fillColor: '#f2f0ea', fillOpacity: 1 }).addTo(layer);
    L.circleMarker([st.to.lat, st.to.lon], { radius: 8, color: '#0b0b10', weight: 2, fillColor: '#f0a13a', fillOpacity: 1 }).addTo(layer);
    map.fitBounds([[st.from.lat, st.from.lon], [st.to.lat, st.to.lon]], { padding: [36, 36] });
  }
  function drawRoute() {
    if (!map) return;
    drawMarkers();
    var r = routes[st.mode];
    if (r && r.line && r.line.length) {
      var line = L.polyline(r.line, { color: '#f0a13a', weight: 5, opacity: .95 }).addTo(layer);
      map.fitBounds(line.getBounds(), { padding: [36, 36] });
    }
  }

  /* ---------- boot ---------- */
  initMap();
  if (st.from) fields.from.input.value = st.from.name || (st.from.lat + ', ' + st.from.lon);
  if (st.to) fields.to.input.value = st.to.name || (st.to.lat + ', ' + st.to.lon);
  applyLang();
  if (st.from && st.to) plan();

  if ('serviceWorker' in navigator && location.protocol === 'https:') {
    navigator.serviceWorker.register('/sw.js').catch(function () {});
  }
})();
