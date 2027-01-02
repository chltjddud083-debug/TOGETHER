/* 동행부 앱 서비스워커 — HTML/CSS/JS/manifest는 네트워크 우선, 이미지·데이터는 캐시 우선 (버전 관리: CACHE 이름을 올리면 갱신) */
var CACHE = 'together-v1225-106';
var ASSETS = [
  './', 'index.html', 'styles.css', 'mcheyne-data.js', 'core.js', 'bible-viewer.js', 'auth.js',
  'fellowship-poster.js', 'fellowship.js', 'events.js', 'missions.js', 'attendance.js', 'accounting.js', 'admin.js', 'push.js', 'app.js',
  'manifest.webmanifest', 'icon-192.png', 'icon-512.png', 'badge-handshake.svg'
];
self.addEventListener('install', function (e) {
  e.waitUntil(caches.open(CACHE).then(function (c) { return c.addAll(ASSETS); }).then(function () { return self.skipWaiting(); }));
});
self.addEventListener('activate', function (e) {
  e.waitUntil(caches.keys().then(function (keys) {
    return Promise.all(keys.filter(function (k) { return k.indexOf('together-') === 0 && k !== CACHE; }).map(function (k) { return caches.delete(k); }));
  }).then(function () { return self.clients.claim(); }));
});
/* 네트워크 우선 대상: 페이지 이동(navigate) · HTML · CSS · JS · manifest */
function tgNetworkFirst(req, url) {
  if (req && req.mode === 'navigate') return true;
  var p = String((url && url.pathname) || '').toLowerCase();
  if (p === '/' || p.charAt(p.length - 1) === '/') return true;
  return /\.(html|css|js|webmanifest)$/.test(p);
}

self.addEventListener('fetch', function (e) {
  if (e.request.method !== 'GET') return;
  var url;
  try { url = new URL(e.request.url); } catch (err) { return; }
  if (url.origin !== self.location.origin) return; // Firebase 등 외부 요청은 그대로
  if (!tgNetworkFirst(e.request, url)) {
    /* 이미지·아이콘·정적 데이터: 캐시 우선 (빠른 로딩·오프라인) */
    e.respondWith(caches.open(CACHE).then(function (cache) {
      return cache.match(e.request, { ignoreSearch: true }).then(function (cached) {
        if (cached) return cached;
        return fetch(e.request).then(function (res) {
          if (res && res.ok) {
            return Promise.resolve(cache.put(e.request, res.clone())).then(function () { return res; }, function () { return res; });
          }
          return res;
        }).catch(function () { return Response.error(); });
      });
    }));
    return;
  }
  /* HTML/CSS/JS/manifest: 네트워크 우선 → 최신 응답 반환·캐시 갱신, 오프라인·실패 시 캐시 폴백 */
  e.respondWith(caches.open(CACHE).then(function (cache) {
    return fetch(e.request, { cache: 'no-store' }).then(function (res) {
      if (res && res.ok) {
        return Promise.resolve(cache.put(e.request, res.clone())).then(function () { return res; }, function () { return res; });
      }
      return cache.match(e.request, { ignoreSearch: true }).then(function (cached) { return cached || res; });
    }).catch(function () {
      return cache.match(e.request, { ignoreSearch: true }).then(function (cached) {
        return cached || Response.error();
      });
    });
  }));
});

/* ---------------- 폰 푸시 수신 → 상단바 알림 ----------------
   발송 쪽(tools/send-push.mjs)이 data(title/body/tab/url)로 보낸다. */
self.addEventListener('push', function (e) {
  var d = {};
  try { d = e.data ? e.data.json() : {}; } catch (err) {
    try { d = { data: { body: e.data ? e.data.text() : '' } }; } catch (err2) { d = {}; }
  }
  var data = d.data || d.notification || d || {};
  var title = data.title || '동행부 알림';
  var body = data.body || '';
  e.waitUntil(self.registration.showNotification(title, {
    body: body, icon: new URL('icon-512.png', self.registration.scope).href, badge: new URL('badge-handshake.svg', self.registration.scope).href,
    vibrate: [120, 60, 120],
    data: { tab: data.tab || '', subtab: data.subtab || '', open: data.open || '', date: data.date || '', session: data.session || '', url: data.url || '' }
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
