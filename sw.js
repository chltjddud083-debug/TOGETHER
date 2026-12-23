/* 동행부 앱 서비스워커 — 정적 셸 캐시 (버전 관리: CACHE 이름을 올리면 갱신) */
var CACHE = 'together-v1223-19';
var ASSETS = [
  './', 'index.html', 'styles.css', 'mcheyne-data.js', 'core.js', 'bible-viewer.js', 'auth.js',
  'fellowship.js', 'events.js', 'missions.js', 'attendance.js', 'accounting.js', 'admin.js', 'app.js',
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

/* ---------------- 알림 클릭 → 앱 관련 탭·팝업 바로 열기 ----------------
   notification.data = { tab, subtab, open, date, session, url } 범용 구조.
   이미 열린 TOGETHER 창이 있으면 focus + postMessage(TG_NAVIGATE), 없으면 딥링크 URL로 새 창. */
function tgDeepLinkUrl(scope, data) {
  data = data || {};
  var base = scope || './';
  if (data.url) {
    try { return new URL(String(data.url), base).href; } catch (e) { return String(data.url); }
  }
  var keys = ['tab', 'subtab', 'open', 'date', 'session'];
  var qs = [];
  for (var i = 0; i < keys.length; i++) {
    var k = keys[i], v = data[k];
    if (v === undefined || v === null || v === '') continue;
    qs.push(encodeURIComponent(k) + '=' + encodeURIComponent(String(v)));
  }
  return base + (qs.length ? '?' + qs.join('&') : '');
}

self.addEventListener('notificationclick', function (event) {
  try { event.notification.close(); } catch (err) {}
  var work = (function () {
    var n = event.notification || {};
    var data = n.data || {};
    var scope = (self.registration && self.registration.scope) || './';
    var target = tgDeepLinkUrl(scope, data);
    return self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(function (list) {
      var found = null;
      for (var i = 0; i < (list || []).length; i++) {
        var c = list[i];
        if (c && c.url && c.url.indexOf(scope) === 0) { found = c; break; }
      }
      if (found) {
        try { found.postMessage({ type: 'TG_NAVIGATE', data: data }); } catch (err) {}
        try { if (found.focus) return found.focus(); } catch (err2) {}
        return found;
      }
      if (self.clients.openWindow) return self.clients.openWindow(target);
      return null;
    });
  })();
  try { event.waitUntil(work); } catch (err) {}
});
