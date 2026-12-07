/* OpenRide service worker — the app shell works offline; live data never comes from cache.
 * Bump VERSION whenever a shell file changes (test.js checks every SHELL file exists). */
'use strict';
var VERSION = 'openride-shell-v1';
var SHELL = ['/', '/index.html', '/app.js', '/planner.js', '/manifest.webmanifest', '/favicon.svg', '/icons/icon-192.png', '/icons/icon-512.png'];
var CDN = 'https://unpkg.com/leaflet@1.9.4/';

self.addEventListener('install', function (e) {
  e.waitUntil(caches.open(VERSION).then(function (c) { return c.addAll(SHELL); }).then(function () { return self.skipWaiting(); }));
});
self.addEventListener('activate', function (e) {
  e.waitUntil(caches.keys().then(function (keys) {
    return Promise.all(keys.filter(function (k) { return k !== VERSION; }).map(function (k) { return caches.delete(k); }));
  }).then(function () { return self.clients.claim(); }));
});
self.addEventListener('fetch', function (e) {
  var req = e.request;
  if (req.method !== 'GET') return;
  var url = new URL(req.url);
  // Same-origin shell: network first (deployed == in GitHub stays true online), cache when offline.
  if (url.origin === self.location.origin) {
    e.respondWith(fetch(req).then(function (res) {
      if (res.ok) { var copy = res.clone(); caches.open(VERSION).then(function (c) { c.put(req, copy); }); }
      return res;
    }).catch(function () {
      return caches.match(req, { ignoreSearch: true }).then(function (hit) { return hit || caches.match('/'); });
    }));
    return;
  }
  // Pinned Leaflet build (SRI-checked by the page): cache first.
  if (req.url.indexOf(CDN) === 0) {
    e.respondWith(caches.match(req).then(function (hit) {
      return hit || fetch(req).then(function (res) {
        if (res.ok || res.type === 'opaque') { var copy = res.clone(); caches.open(VERSION).then(function (c) { c.put(req, copy); }); }
        return res;
      });
    }));
  }
  // Everything else (Nominatim, OSRM, map tiles, analytics) goes straight to the network.
});
