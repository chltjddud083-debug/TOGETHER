/* 동행부 폰 푸시 알림 (FCM 웹 푸시)
   - 출석체크 알림 설정 카드의 「폰 알림 받기」 버튼으로 허용하면 FCM 토큰을 받아
     together_users/<key>/fcmTokens/<토큰해시> 에 저장한다.
   - 설정한 요일·시간 발송은 GitHub Actions(tools/send-push.mjs)가 한다.
   - Firebase 프로젝트는 교회학교와 같은 프로젝트를 쓴다(공개 구성 값). */
(function () {
  'use strict';
  var C = window.TG;
  if (!C) return;
  var P = {};
  C.push = P;
  var CFG = {
    apiKey: 'AIzaSyDTjsV1y_fkb5Hisvv5wv1NqAWp5876uqI',
    projectId: 'churchschool-7aad6',
    messagingSenderId: '437775893145',
    appId: '1:437775893145:web:83f42ad17d3295532f6e08'
  };
  var VAPID = 'BHfgPaOhLlQQkZx87_8TJ24wEXi3_hsK_fdNQj_VITno5nov_16bQVu7PkZV-jf9g-4kfZxtSzLMabcAQHQGV6Q';
  var SDK = 'https://www.gstatic.com/firebasejs/10.14.1/';

  function supported() {
    return 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
  }
  P.supported = supported;
  P.permission = function () {
    return ('Notification' in window) ? Notification.permission : 'unsupported';
  };
  function loadScript(src) {
    return new Promise(function (res, rej) {
      var s = document.createElement('script');
      s.src = src; s.onload = res; s.onerror = rej;
      document.head.appendChild(s);
    });
  }
  /* 앱이 켜져 있을 때(포그라운드) 온 알림은 서비스워커가 아니라 onMessage로 온다.
     받는 코드가 없으면 상단바에 아무것도 안 뜬다 — 직접 알림으로 보여준다. */
  var fgAttached = false;
  function attachForeground(messaging) {
    if (fgAttached || !messaging || typeof messaging.onMessage !== 'function') return;
    fgAttached = true;
    try {
      messaging.onMessage(function (payload) {
        var d = (payload && (payload.data || payload.notification)) || {};
        var title = d.title || '동행부 알림';
        var body = d.body || '';
        var data = { tab: d.tab || 'meeting', subtab: d.subtab || '', open: d.open || '', date: d.date || '', session: d.session || '', url: d.url || ('./index.html?tab=' + (d.tab || 'meeting')) };
        if ('serviceWorker' in navigator && navigator.serviceWorker.ready) {
          navigator.serviceWorker.ready.then(function (reg) {
            return reg.showNotification(title, {
              body: body, icon: new URL('icon-512.png', window.location.href).href, badge: new URL('badge-handshake.svg', window.location.href).href,
              vibrate: [120, 60, 120], data: data
            });
          }).catch(function () { if (C.toast) C.toast(title + (body ? ' — ' + body : ''), 'success'); });
        } else if (C.toast) C.toast(title + (body ? ' — ' + body : ''), 'success');
      });
    } catch (e) { fgAttached = false; }
  }
  P.attachForeground = attachForeground;
  var sdkReady = null;
  function loadSdk() {
    if (!sdkReady) {
      sdkReady = loadScript(SDK + 'firebase-app-compat.js')
        .then(function () { return loadScript(SDK + 'firebase-messaging-compat.js'); })
        .then(function () {
          if (!window.firebase.apps.length) window.firebase.initializeApp(CFG);
          var messaging = window.firebase.messaging();
          attachForeground(messaging);
          return messaging;
        });
      sdkReady.catch(function () { sdkReady = null; });
    }
    return sdkReady;
  }
  function tokenKey(tok) {
    var h = 0;
    for (var i = 0; i < tok.length; i++) { h = ((h << 5) - h + tok.charCodeAt(i)) | 0; }
    return 't' + (h >>> 0).toString(36) + '_' + tok.length;
  }
  P.tokenKey = tokenKey;
  function saveToken(me, tok) {
    var body = {};
    body[tokenKey(tok)] = { token: tok, at: Date.now(), ua: String(navigator.userAgent || '').slice(0, 120) };
    return C.db.patch('together_users/' + me.key + '/fcmTokens', body);
  }
  var DENIED_MSG = '알림이 차단돼 있어요. 주소창 자물쇠(또는 ⋮ 메뉴) → 사이트 설정 → 알림을 「허용」으로 바꾸고 다시 눌러 주세요.';
  function withTimeout(p, ms, msg) {
    return new Promise(function (res, rej) {
      var done = false;
      var t = setTimeout(function () { if (!done) { done = true; rej(new Error(msg)); } }, ms);
      Promise.resolve(p).then(function (v) { if (!done) { done = true; clearTimeout(t); res(v); } },
        function (e) { if (!done) { done = true; clearTimeout(t); rej(e); } });
    });
  }
  /* 삼성 인터넷 등 일부 브라우저는 콜백 방식이거나 응답이 없을 수 있어 양쪽 다 처리한다 */
  function askPermission() {
    if (Notification.permission === 'denied') return Promise.reject(new Error(DENIED_MSG));
    if (Notification.permission === 'granted') return Promise.resolve('granted');
    var p = new Promise(function (res, rej) {
      var settled = false;
      function done(v) { if (!settled) { settled = true; res(v || Notification.permission); } }
      try {
        var r = Notification.requestPermission(done);
        if (r && typeof r.then === 'function') r.then(done, function (e) { if (!settled) { settled = true; rej(e); } });
      } catch (e) { if (!settled) { settled = true; rej(e); } }
    });
    return withTimeout(p, 20000,
      '알림 허용 창이 뜨지 않았어요. 주소창 자물쇠(또는 ⋮ 메뉴) → 사이트 설정 → 알림을 「허용」으로 바꾸고 다시 눌러 주세요. 크롬으로 열어도 돼요.');
  }
  P.register = function (me, onStage) {
    if (!me || !me.key) return Promise.reject(new Error('로그인이 필요합니다.'));
    if (!supported()) return Promise.reject(new Error('이 기기·브라우저에서는 폰 알림을 쓸 수 없어요. 크롬으로 열어 홈 화면에 앱을 추가한 뒤 다시 시도해 주세요. (아이폰은 홈 화면 추가가 필요해요)'));
    function stage(s) { if (onStage) onStage(s); }
    stage('perm');
    return askPermission().then(function (perm) {
      if (perm === 'denied') throw new Error(DENIED_MSG);
      if (perm !== 'granted') throw new Error('알림 허용이 취소됐어요. 다시 눌러 「허용」을 선택해 주세요.');
      stage('sdk');
      return Promise.all([
        withTimeout(loadSdk(), 20000, '알림 기능 불러오기가 늦어지고 있어요. 인터넷 연결을 확인하고 다시 눌러 주세요.'),
        withTimeout(navigator.serviceWorker.ready, 20000, '앱 준비가 늦어지고 있어요. 새로고침 후 다시 눌러 주세요.')
      ]);
    }).then(function (r) {
      stage('token');
      return withTimeout(r[0].getToken({ vapidKey: VAPID, serviceWorkerRegistration: r[1] }), 20000,
        '알림 토큰 발급이 늦어지고 있어요. 다시 눌러 주세요.');
    }).then(function (tok) {
      if (!tok) throw new Error('알림 토큰을 받지 못했어요. 다시 시도해 주세요.');
      stage('save');
      return withTimeout(saveToken(me, tok), 20000, '알림 정보 저장이 늦어지고 있어요. 다시 눌러 주세요.');
    });
  };

  /* 이미 허용한 기기는 로그인 후 조용히 토큰을 갱신한다 */
  var synced = false;
  P.sync = function (me) {
    if (synced || !me || !me.key || !supported()) return;
    if (Notification.permission !== 'granted') return;
    synced = true;
    P.register(me).catch(function () { synced = false; });
  };

  /* 알림 설정 카드의 「폰 알림 받기」 버튼 동작 */
  P.enableFromCard = function () {
    var me = C.auth && C.auth.me && C.auth.me();
    var btn = document.getElementById('notifPushBtn');
    var hint = document.getElementById('notifPushHint');
    function setHint(msg, color) { if (hint) { hint.textContent = msg; hint.style.color = color || ''; } }
    if (btn) btn.disabled = true;
    setHint('알림 허용 창에서 「허용」을 눌러 주세요...');
    P.register(me, function (s) {
      setHint(s === 'perm' ? '알림 허용 창에서 「허용」을 눌러 주세요...'
        : s === 'sdk' ? '알림 기능을 준비하고 있어요...'
        : s === 'token' ? '알림 토큰을 받고 있어요...' : '알림 정보를 저장하고 있어요...');
    }).then(function () {
      if (btn) { btn.disabled = false; btn.textContent = '🔔 폰 알림 켜짐 (다시 등록)'; }
      setHint('켜졌어요. 설정하신 요일·시간에 출석체크 알림이 폰 상단바로 와요.', '#15803d');
      C.toast('폰 알림이 켜졌습니다.', 'success');
    }).catch(function (e) {
      if (btn) btn.disabled = false;
      setHint(e && e.message ? e.message : '알림 등록에 실패했어요. 다시 시도해 주세요.', '#b91c1c');
    });
  };
})();
