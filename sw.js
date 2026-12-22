/* 동행부 앱 서비스워커 — 정적 셸 캐시 (버전 관리: CACHE 이름을 올리면 갱신) */
var CACHE = 'together-v1223-09';
var ASSETS = [
  './', 'index.html', 'styles.css', 'mcheyne-data.js', 'core.js', 'bible-viewer.js', 'auth.js',
  'fellowship.js', 'missions.js', 'attendance.js', 'accounting.js', 'admin.js', 'app.js',
  'manifest.webmanifest', 'icon-192.png', 'icon-512.png'
];
self.addEventListener('install', function (e) {
  e.waitUntil(caches.open(CACHE).then(function (c) { return c.addAll(ASSETS); }).then(function () { return self.skipWaiting(); }));
});
self.addEventListener('activate', function (e) {
  e.waitUntil(caches.keys().then(function (keys) {
    return Promise.all(keys.filter(function (k) { return k.indexOf('together-') === 0 && k !== CACHE; }).map(function (k) { return caches.delete(k); }));
  }).then(function () { return self.clients.claim(); }));
});
self.addEventListener('fetch', function (e) {
  if (e.request.method !== 'GET') return;
  var url;
  try { url = new URL(e.request.url); } catch (err) { return; }
  if (url.origin !== self.location.origin) return; // Firebase 등 외부 요청은 그대로
  e.respondWith(caches.open(CACHE).then(function (cache) {
    return cache.match(e.request, { ignoreSearch: true }).then(function (cached) {
      var net = fetch(e.request).then(function (res) {
        if (res && res.ok) cache.put(e.request, res.clone());
        return res;
      }).catch(function () { return cached || Response.error(); });
      return cached || net;
    });
  }));
});
