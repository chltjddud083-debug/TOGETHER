/* 동행부 앱 — shell(탭 전환·상단·하단 내비) + 홈 요약(심플 5카드) */
(function () {
  'use strict';
  var C = TG;
  var G = {};
  C.app = G;
  C.home = { attFilter: 'all', upOpen: false };

  G.boot = function () {
    /* 1225-81: 인앱 직행(intent://)이 원래 공유 링크의 쿼리·해시를 그대로 실어 보내도록
       부팅 직전 진입 URL을 붙잡아 둔다 — 로그인 후 G.deepLink 의 clearQuery 가 주소를 정리하기 전 값 */
    try {
      G._entryHref = String((typeof location !== 'undefined' && location.href) || '');
      G._entrySearch = String((typeof location !== 'undefined' && location.search) || '');
    } catch (eEnv) {}
    try {
      if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost' || location.hostname === '127.0.0.1')) {
        var sw = navigator.serviceWorker;
        var hadController = !!sw.controller;
        var swReloading = false;
        /* 이미 컨트롤러가 있던 상태에서 새 SW가 활성화(controllerchange)되면 1회만 안전하게 새로고침 */
        if (sw.addEventListener) {
          sw.addEventListener('controllerchange', function () {
            if (!hadController || swReloading) return;
            swReloading = true;
            try { location.reload(); } catch (e) {}
          });
        }
        /* updateViaCache: 'none' — GitHub Pages가 sw.js에 Cache-Control: max-age=600을 내려도
           브라우저 HTTP 캐시를 무시하고 매번 최신 sw.js를 확인한다 */
        sw.register('sw.js', { updateViaCache: 'none' }).then(function (reg) {
          G._swReg = reg;
          try {
            var up = reg && reg.update ? reg.update() : null;
            if (up && up.catch) up.catch(function () {});
          } catch (e) {}
        }).catch(function () {});
      }
    } catch (e) {}
    try {
      if (navigator.serviceWorker && navigator.serviceWorker.addEventListener) {
        navigator.serviceWorker.addEventListener('message', function (ev) {
          var d = ev && ev.data;
          if (d && d.type === 'TG_NAVIGATE') { try { G.deepLink(d.data || {}); } catch (e) {} }
        });
      }
    } catch (e) {}
    C.auth.boot();
    if (C.install && C.install.applyVisibility) C.install.applyVisibility();
    if (C.initScrollMemory) { try { C.initScrollMemory(); } catch (e) {} }
    G.inapp();
  };

  G.start = function () {
    if (C.install && C.install.applyVisibility) C.install.applyVisibility();
    var gate = document.getElementById('authGate'); if (gate) gate.style.display = 'none';
    var shell = document.getElementById('appShell'); if (shell) shell.style.display = 'block';
    /* 1225-80: 콜드 스타트(앱을 완전히 껐다 새로 켬)는 저장해 둔 마지막 화면을 복원하지 않고
       메인 탭 「홈」 + 각 탭의 첫 번째 서브탭 기본값으로 시작한다. 같은 탭 새로고침만 마지막 화면 복원. */
    var warm = C.isWarmSession ? C.isWarmSession() : true;
    if (warm) {
      C.restoreRoute(); // 새로고침/재접속 시 마지막으로 보던 탭·서브탭 복원 (권한 없으면 안전하게 폴백)
    } else {
      if (C.clearRoute) C.clearRoute();
      if (C.resetTabDefaults) C.resetTabDefaults();
      else if (C.resetSubtab) ['mission', 'fellowship', 'meeting', 'accounting', 'admin'].forEach(function (t) { C.resetSubtab(t); });
      C.ui.tab = 'home';
    }
    if (C.markSessionAlive) C.markSessionAlive();
    if (!C.ui.tab) C.ui.tab = 'home';
    G._started = true; /* 1225-95: 부팅 완료 표시 — 서버 재동기화 알림이 화면을 다시 그릴 수 있게 */
    G.render();
    G.animateView();
    if (C.resetGuard) C.resetGuard();
    if (C.pushGuard) C.pushGuard(); // 뒤로가기 가드 엔트리 (탭→홈, 홈 2번→종료)
    if (C.missions && C.missions.resumeTimer) { try { C.missions.resumeTimer(); } catch (e) {} }
    if (C.push && C.push.sync && C.auth && C.auth.me) { try { C.push.sync(C.auth.me()); } catch (e) {} }
    // 알림 클릭 딥링크 (?tab=mission&open=prayer 등) — 로그인 뒤 진입 시 해당 탭·팝업으로 바로 이동
    var dl = G.readQuery();
    if (dl) {
      /* 1223-22: 딥링크가 저장된 화면·팝업·스크롤보다 우선 — 옛 상태는 지우고 딥링크만 적용 */
      if (C.clearOpenSheet) C.clearOpenSheet();
      if (C.clearScroll) C.clearScroll();
      if (C.cancelScrollRestore) C.cancelScrollRestore();
      try { G.deepLink(dl); } catch (e) {}
    } else {
      /* 1223-22: 새로고침 전 열려 있던 안전한 조회 팝업 + 스크롤 위치 복원 */
      try { G.restoreOpenSheet(); } catch (e) {}
      if (C.restoreScroll) { try { C.restoreScroll(); } catch (e) {} }
      try {
        if (window.requestAnimationFrame) window.requestAnimationFrame(function () { if (C.applyScrollRestore) { try { C.applyScrollRestore(); } catch (e) {} } });
        setTimeout(function () { if (C.finishScrollRestore) { try { C.finishScrollRestore(); } catch (e) {} } }, 1500);
      } catch (e) {}
    }
  };

  /* 1223-22: 같은 탭 새로고침 직후 열려 있던 안전한 조회 팝업 복원
     (미션 시트 mcheyne/prayer/piece/thanks/weekly · 일정 날짜 팝업 evDaySheet) — 편집·추가 폼·확인창은 제외 */
  G.restoreOpenSheet = function () {
    var s = (C.loadOpenSheet ? C.loadOpenSheet() : null);
    if (!s || typeof s !== 'object') return false;
    if (s.kind === 'mission' && C.missions) {
      var k = String(s.key || '');
      if (C.SAFE_SHEETS.indexOf(k) < 0) return false;
      if (C.missions.sheetKey || C.$('missionSheet')) return false;
      if (k === 'weekly') { C.missions.openWeeklyStatusSheet(); return true; }
      if (k === 'mcheyne') {
        if (C.isYmd(s.date)) C.missions.mcDate = s.date;
        if (/^\d{4}-(0[1-9]|1[0-2])$/.test(String(s.month || ''))) C.missions.mcMonth = s.month;
      }
      C.missions.openMission(k);
      return true;
    }
    if (s.kind === 'evDay' && C.events) {
      if (C.ui.tab !== 'fellowship' || C.ui.fellowshipType !== 'events') return false;
      var day = String(s.day || '');
      if (!C.isYmd(day)) return false;
      var focusId = String(s.focusId || '');
      if (C.$('evDaySheet') && C.events.day) return false;
      /* 일정이 사라졌으면 빈 날짜 추가 폼이 열리지 않도록 목록이 있을 때만 복원 */
      var list = C.events._dayList ? C.events._dayList(day, focusId) : [];
      if (!list || !list.length) return false;
      C.events.openDay(day, focusId);
      return true;
    }
    return false;
  };

  /* ---------------- 알림 · 공유 딥링크: ?tab=…&subtab=…&open=…&date=…&session=…&event=…&fellow=… ---------------- */
  G.DEEP_KEYS = ['tab', 'subtab', 'open', 'date', 'session', 'event', 'fellow'];
  G.pendingEvent = '';
  G.pendingFellow = '';
  G.readQuery = function () {
    try {
      if (!window.URLSearchParams || !location.search) return null;
      var q = new URLSearchParams(location.search), out = {}, any = false;
      for (var i = 0; i < G.DEEP_KEYS.length; i++) {
        var k = G.DEEP_KEYS[i], v = q.get(k);
        if (v != null && v !== '') { out[k] = v; any = true; }
      }
      return any ? out : null;
    } catch (e) { return null; }
  };
  G.clearQuery = function () {
    try {
      if (location.search && window.history && history.replaceState) {
        history.replaceState(history.state, '', location.pathname + (location.hash || ''));
      }
    } catch (e) {}
  };
  G.deepLink = function (data) {
    data = data || {};
    var me = C.auth && C.auth.me && C.auth.me();
    if (!me) return false;
    /* 1223-22: 딥링크 쿼리를 먼저 정리 — 이후 pushState로 쌓이는 가드·팝업 히스토리에도 쿼리 URL이 남지 않아
       팝업을 닫고 뒤로가기 했을 때 쿼리 URL로 돌아가 새로고침 시 딥링크가 재적용되는 문제를 막는다 */
    G.clearQuery();
    /* 1225-79: 일정카드 공유 링크 (?event=<id>) → 교제록 › 일정 탭으로 이동해 해당 일정 카드 펼침 */
    if (data.event) {
      G.pendingFellow = '';
      G.pendingEvent = String(data.event);
      G.openEventDeepLink(G.pendingEvent);
      return true;
    }
    /* 1225-91: 교제록 카드 공유 링크 (?tab=fellowship&subtab=<type>&fellow=<id>) → 해당 교제록 서브탭·카드 펼침·스크롤 */
    if (data.fellow) {
      G.pendingEvent = '';
      G.pendingFellow = String(data.fellow);
      G.openFellowDeepLink(G.pendingFellow, data.subtab || '');
      return true;
    }
    var tab = data.tab;
    var tabs = ['home', 'mission', 'fellowship', 'meeting', 'accounting', 'admin'];
    if (tabs.indexOf(tab) < 0) tab = null;
    if (!tab && data.open && ['mcheyne', 'prayer', 'piece', 'thanks'].indexOf(data.open) >= 0) tab = 'mission';
    if (data.subtab) {
      if (tab === 'mission' && ['mine', 'all', 'config'].indexOf(data.subtab) >= 0) C.ui.mView = data.subtab;
      else if (tab === 'fellowship' && ['events', 'monthly', 'dept', 'officer', 'visit'].indexOf(data.subtab) >= 0) C.ui.fellowshipType = data.subtab;
      else if (tab === 'meeting' && ['check', 'stats'].indexOf(data.subtab) >= 0) C.ui.aView = data.subtab;
      else if (tab === 'admin' && ['me', 'users', 'history', 'backup', 'rules'].indexOf(data.subtab) >= 0) C.ui.adView = data.subtab;
      else if (tab === 'accounting' && ['ledger', 'dues'].indexOf(data.subtab) >= 0) C.ui.accView = data.subtab;
    }
    if (tab === 'meeting' && data.date && C.attendance && C.attendance.openDate) {
      C.attendance.openDate(data.date, data.session || null);
    } else if (tab === 'mission' && data.open && C.missions) {
      C.ui.mView = data.subtab && ['mine', 'all', 'config'].indexOf(data.subtab) >= 0 ? data.subtab : 'mine';
      G.go('mission');
      if (C.missions.openMission) C.missions.openMission(String(data.open));
    } else if (tab) {
      G.go(tab);
    }
    if (tab === 'meeting' && data.open === 'members' && C.attendance && C.attendance.openMembers) C.attendance.openMembers();
    return true;
  };

  /* 1225-79: ?event=<id> — 로그인 후 데이터 로드 완료 시점에 해당 일정 카드를 연다.
     캐시에 아직 없고 서버 로드 전이면 pendingEvent 로 기다렸다가 db.load 뒤 resumeDeepLink 에서 다시 시도. */
  G.openEventDeepLink = function (id) {
    id = String(id || '');
    if (!id) return false;
    var raw = (C.data && C.data.together_events) ? C.data.together_events[id] : null;
    var exists = !!raw && typeof raw === 'object' && !Array.isArray(raw) && typeof raw.title === 'string' && C.isYmd(raw.start);
    if (!exists) {
      if (!C.dataLoaded) return false;
      G.pendingEvent = '';
      C.ui.tab = 'fellowship'; C.ui.fellowshipType = 'events';
      if (C.saveRoute) C.saveRoute();
      G.go('fellowship');
      C.toast('일정을 찾을 수 없습니다. 삭제되었거나 잘못된 링크입니다.', 'info');
      return false;
    }
    G.pendingEvent = '';
    var okOpen = (C.events && C.events.openCardFromAnywhere) ? C.events.openCardFromAnywhere(id) : false;
    return !!okOpen;
  };
  /* 1225-91: ?fellow=<id> — 로그인·데이터 로드 완료 후 해당 교제록 카드(dept/officer/visit)를 펼쳐 스크롤한다.
     캐시에 없고 서버 로드 전이면 pendingFellow 로 기다렸다가 db.load 뒤 resumeDeepLink 에서 다시 시도. */
  G.openFellowDeepLink = function (id, subtab) {
    id = String(id || '');
    if (!id) return false;
    var raw = (C.data && C.data.together_fellowship) ? C.data.together_fellowship[id] : null;
    var exists = !!raw && typeof raw === 'object' && !Array.isArray(raw) && ['dept', 'officer', 'visit'].indexOf(raw.type) >= 0;
    if (!exists) {
      if (!C.dataLoaded) return false;
      G.pendingFellow = '';
      C.ui.tab = 'fellowship';
      if (['dept', 'officer', 'visit'].indexOf(subtab) >= 0) C.ui.fellowshipType = subtab;
      if (C.saveRoute) C.saveRoute();
      G.go('fellowship');
      C.toast('교제록을 찾을 수 없습니다. 삭제되었거나 잘못된 링크입니다.', 'info');
      return false;
    }
    G.pendingFellow = '';
    var okOpen = (C.fellowship && C.fellowship.goToCard) ? C.fellowship.goToCard(id) : false;
    return !!okOpen;
  };
  G.resumeDeepLink = function () {
    if (!C.auth || !C.auth.me || !C.auth.me()) return false;
    if (G.pendingEvent) return G.openEventDeepLink(G.pendingEvent);
    if (G.pendingFellow) return G.openFellowDeepLink(G.pendingFellow);
    return false;
  };

  /* 1225-81: 인앱 브라우저(카톡·카카오스토리·네이버·다음·인스타·페북·밴드·라인·텔레그램·틱톡·스냅챗·왓츠앱·X·링크드인·핀터레스트·일반 웹뷰)에서 공유 링크를 열면
     설치된 웹앱(PWA/WebAPK)으로 최대한 바로 열리게 한다.
     - Android: 현재 쿼리를 그대로 보존하고 해시는 쿼리(h=…)로 옮긴 intent://(package 미지정 — Android OS 가 설치된 WebAPK 를 먼저 매칭,
       원래 주소 전체는 S.browser_fallback_url 로 폴백)로 자동 이동을 한 번 시도하고, 자동 이동이 막혀도 바로 누를 수 있는
       「앱으로 열기」 앵커 버튼을 띄운다. 카톡은 눌러도 안 넘어가면 잠시 뒤 「카톡 밖으로 열기」(kakaotalk://web/openExternal)로 바꿔 준다.
     - iOS: intent:// 미지원 — 에러 없이 가벼운 안내만(카톡은 「카톡 밖에서 열기」 버튼 1개).
     - 설치된 앱(standalone) · 일반 브라우저 · iframe · ?nointent=1(또는 ?inapp=off) 에서는 배너도 자동 이동도 없다.
     같은 링크에서 같은 세션에 자동 이동은 한 번만(무한 루프 방지). */
  G.INAPP_AUTO_KEY = 'tg_inapp_auto';
  G.INAPP_AUTO_GUARD_MS = 120000;
  G.inappInfo = function (env) {
    env = env || {};
    var ua = String(env.ua != null ? env.ua : ((typeof navigator !== 'undefined' && navigator.userAgent) || ''));
    var kind = (C.link && C.link.detectInapp) ? C.link.detectInapp(ua) : '';
    if (!kind) return { show: false, reason: 'browser', kind: '' };
    var standalone = env.standalone != null ? !!env.standalone : !!(C.link && C.link.isStandalone && C.link.isStandalone());
    if (standalone) return { show: false, reason: 'standalone', kind: kind };
    var embedded = env.embedded != null ? !!env.embedded : (function () { try { return !!(typeof window !== 'undefined' && window.top && window.self && window.top !== window.self); } catch (e) { return true; } })();
    if (embedded) return { show: false, reason: 'embedded', kind: kind };
    var search = String(env.search != null ? env.search : (G._entrySearch != null ? G._entrySearch : ((typeof location !== 'undefined' && location.search) || '')));
    if (C.link && C.link.isDisabled && C.link.isDisabled(search)) return { show: false, reason: 'disabled', kind: kind };
    var href = String(env.href != null ? env.href : (G._entryHref || ((typeof location !== 'undefined' && location.href) || '')));
    var android = env.android != null ? !!env.android : !!(C.link && C.link.isAndroid ? C.link.isAndroid(ua) : /Android/i.test(ua));
    var info = { show: true, kind: kind, android: android, href: href, intentUrl: '', extUrl: '', auto: false };
    if (android) {
      info.intentUrl = (C.link && C.link.intentUrl) ? C.link.intentUrl(href) : '';
      info.auto = !!info.intentUrl;
    }
    info.extUrl = (C.link && C.link.extUrl) ? C.link.extUrl(kind, href) : '';
    return info;
  };
  /* 자동 이동은 이 한 곳으로 — 테스트에서는 이 함수를 바꿔 끼운다 */
  G.inappGo = function (url) {
    try { window.location.replace(url); return; } catch (e) {}
    try { window.location.href = url; } catch (e2) {}
  };
  G.inappAutoTried = function (href) {
    var last = null;
    try { last = C.ssGet(G.INAPP_AUTO_KEY, null); } catch (e) {}
    if (!last || typeof last !== 'object') return false;
    if (last.href !== href) return false;
    return (Date.now() - (Number(last.at) || 0)) < G.INAPP_AUTO_GUARD_MS;
  };
  G.inapp = function (env) {
    try {
      var info = G.inappInfo(env);
      if (!info.show) return info;
      if (document.getElementById('tgInappBar')) return info;
      var bar = document.createElement('div');
      bar.id = 'tgInappBar';
      bar.setAttribute('role', 'region');
      bar.setAttribute('aria-label', '앱에서 열기 안내');
      bar.setAttribute('data-inapp-kind', info.kind);
      bar.setAttribute('data-inapp-android', info.android ? '1' : '0');
      bar.style.cssText = 'position:fixed;top:0;left:0;right:0;z-index:2147483000;box-sizing:border-box;display:flex;align-items:center;gap:8px;' +
        'padding:calc(7px + env(safe-area-inset-top)) 10px 7px;background:#fff;border-bottom:1px solid #dbeafe;box-shadow:0 2px 10px rgba(15,23,42,.14);color:#0f172a;-webkit-text-size-adjust:100%';
      var txt = document.createElement('div');
      txt.style.cssText = 'flex:1 1 auto;min-width:0;line-height:1.25';
      var t1 = document.createElement('div');
      t1.style.cssText = 'font-size:13.5px;font-weight:800;color:#1d4ed8;white-space:nowrap;overflow:hidden;text-overflow:ellipsis';
      t1.textContent = '📲 앱에서 바로 열기';
      var t2 = document.createElement('div');
      t2.style.cssText = 'font-size:11px;color:#475569;margin-top:1px';
      t2.textContent = info.android
        ? (info.auto ? '안 열리면 「앱으로 열기」를 눌러 주세요' : '안 열리면 ⋯ → 다른 브라우저로 열기')
        : (info.kind === 'kakao' ? '카톡 밖으로 열거나 오른쪽 위 ⋯ → Safari' : '오른쪽 위 ⋯ → Safari로 열기');
      txt.appendChild(t1); txt.appendChild(t2); bar.appendChild(txt);
      if (info.android || info.extUrl) {
        var a = document.createElement('a');
        a.id = 'tgInappOpen';
        a.setAttribute('role', 'button');
        a.setAttribute('data-step', '1');
        a.href = info.android ? (info.intentUrl || info.href) : info.extUrl;
        a.textContent = info.android ? '앱으로 열기' : '카톡 밖에서 열기';
        a.style.cssText = 'flex:0 0 auto;display:inline-block;box-sizing:border-box;text-decoration:none;text-align:center;border:0;border-radius:8px;' +
          'background:#1d4ed8;color:#fff;font:inherit;font-size:12.5px;font-weight:700;padding:7px 10px;cursor:pointer;white-space:nowrap;line-height:1.2';
        a.addEventListener('click', function () {
          if (info.android && info.kind === 'kakao' && info.extUrl && a.getAttribute('data-step') === '1') {
            setTimeout(function () {
              if (document.visibilityState === 'hidden') return;
              a.textContent = '카톡 밖으로 열기';
              a.setAttribute('data-step', '2');
              a.setAttribute('href', info.extUrl);
              t2.textContent = '안 열리면 한 번 더 눌러 주세요';
            }, 1800);
          }
        });
        bar.appendChild(a);
      }
      var x = document.createElement('button');
      x.type = 'button'; x.id = 'tgInappClose'; x.setAttribute('aria-label', '앱에서 열기 안내 닫기'); x.textContent = '✕';
      x.style.cssText = 'flex:0 0 auto;border:0;background:transparent;color:#94a3b8;font-size:17px;line-height:1;padding:4px 2px 4px 6px;cursor:pointer';
      x.onclick = function (ev) {
        if (ev && ev.preventDefault) ev.preventDefault();
        if (bar.parentNode) bar.parentNode.removeChild(bar);
        try { C.ssSet(G.INAPP_AUTO_KEY, { href: info.href, at: Date.now(), closed: true }); } catch (e1) {}
      };
      bar.appendChild(x);
      if (document.body) document.body.appendChild(bar);
      /* Android: 자동으로 한 번 intent:// 로 넘겨 본다(같은 링크·같은 세션에서 한 번만) */
      if (info.android && info.auto && info.intentUrl) {
        bar.setAttribute('data-inapp-auto', '1');
        if (!G.inappAutoTried(info.href)) {
          try { C.ssSet(G.INAPP_AUTO_KEY, { href: info.href, at: Date.now(), closed: false, auto: true }); } catch (e2) {}
          G.inappGo(info.intentUrl);
        }
      }
      return info;
    } catch (e) { return null; }
  };

  /* 탭 전환 시 콘텐츠 페이드+미세 슬라이드 인 (transform/opacity GPU 가속) */
  G.animateView = function () {
    var root = C.$('app'); if (!root || !root.classList) return;
    root.classList.remove('view-enter');
    try { void root.offsetWidth; } catch (e) {}
    root.classList.add('view-enter');
  };

  G.go = function (tab) {
    var changed = C.ui.tab !== tab;
    if (changed && C.attendance && C.attendance.relockDates) { try { C.attendance.relockDates(); } catch (eRL) {} }
    C.ui.tab = tab;
    C.saveRoute();
    C.closeModal();
    if (C.missions && C.missions.closeMission) { try { C.missions.closeMission(true); } catch (e) {} }
    G.render();
    if (changed) G.animateView();
    if (!C._layers || !C._layers.length) { if (C.ensureGuard) C.ensureGuard(); }
    /* 1223-22: 다른 탭으로 직접 이동 → 이전 스크롤 복원 취소·최상단 이동(새 탭 위치 0 저장) */
    if (C.cancelScrollRestore) C.cancelScrollRestore();
    try { window.scrollTo(0, 0); } catch (e) {}
    if (C.saveScrollNow) { try { C.saveScrollNow(); } catch (e) {} }
  };

  /* 1225-80: 하단 고정 탭 클릭 — 다른 탭에서 이동해 오든, 이미 활성 탭에서 같은 아이콘을 다시 누르든
     항상 그 메인 탭 안의 첫 번째 서브탭으로 이동하고 열려 있던 모달·시트를 닫은 뒤 화면 상단으로 부드럽게 스크롤한다.
     (딥링크 ?tab=…&subtab=… / ?event=… 는 G.deepLink → G.go 로 직접 이동해 이 초기화를 거치지 않는다) */
  G.navTab = function (tab) {
    if (['home', 'mission', 'fellowship', 'meeting', 'accounting', 'admin'].indexOf(tab) < 0) tab = 'home';
    if (tab === 'meeting' && C.attendance && C.attendance.relockDates) { try { C.attendance.relockDates(); } catch (eRL2) {} }
    if (C.resetSubtab) C.resetSubtab(tab);
    var same = C.ui.tab === tab;
    if (same) {
      C.closeModal();
      if (C.missions && C.missions.closeMission) { try { C.missions.closeMission(true); } catch (e) {} }
      if (C.events && C.events.closeDay) { try { C.events.closeDay(); } catch (e2) {} }
      if (C.cancelScrollRestore) C.cancelScrollRestore();
      C.saveRoute();
      G.render();
      G.animateView();
      if (!C._layers || !C._layers.length) { if (C.ensureGuard) C.ensureGuard(); }
    } else {
      G.go(tab);
    }
    try { window.scrollTo({ top: 0, behavior: 'smooth' }); }
    catch (e3) { try { window.scrollTo(0, 0); } catch (e4) {} }
    if (C.saveScrollNow) { try { C.saveScrollNow(); } catch (e5) {} }
  };

  G.render = function () {
    var me = C.auth.me();
    if (!me) { C.auth.renderGate('login'); return; }
    var who = C.$('whoami');
    if (who) who.innerHTML = '<b>' + C.esc(me.name || me.id) + '</b> ' + C.roleBadge(me.role || 'member');
    var fab = C.$('fabHome');
    if (fab) fab.style.display = (C.ui.tab === 'home') ? 'none' : 'flex';
    var navBtns = document.querySelectorAll('.bnav-btn');
    for (var i = 0; i < navBtns.length; i++) {
      navBtns[i].classList.toggle('active', navBtns[i].getAttribute('data-tab') === C.ui.tab);
    }
    var root = C.$('app');
    if (!root) return;
    var tab = C.ui.tab;
    /* 1223-17: 반응형 레이아웃용 현재 탭 표시 */
    root.setAttribute('data-tab', ['home', 'mission', 'fellowship', 'meeting', 'accounting', 'admin'].indexOf(tab) >= 0 ? tab : 'home');
    if (tab === 'home') C.home.render(root);
    else if (tab === 'fellowship') C.fellowship.render(root);
    else if (tab === 'mission') C.missions.render(root);
    else if (tab === 'meeting') C.attendance.render(root);
    else if (tab === 'accounting') C.accounting.render(root);
    else if (tab === 'admin') C.admin.render(root);
    else C.home.render(root);
    C._renderedVersion = C.dataVersion;
    /* 1225-95: 홈(미션 진행률·주간 현황)도 들어올 때마다 서버 최신값으로 갱신 (최소 4초 간격) */
    if (tab === 'home' && C.missions && C.missions.refreshFromServer) { try { C.missions.refreshFromServer('', 4000); } catch (eRF) {} }
  };

  /* 서버 동기화 후 조용한 재렌더 — 입력 중이거나 모달이 열려 있으면 건드리지 않음 */
  G.refresh = function () {
    var me = C.auth.me(); if (!me) return;
    if (document.body && document.body.classList && document.body.classList.contains('modal-open')) return;
    var ae = document.activeElement;
    if (ae && /^(INPUT|TEXTAREA|SELECT)$/.test(ae.tagName || '') && ae.type !== 'checkbox' && ae.type !== 'radio') return;
    G.render();
  };

  /* ======================= 홈 / 심플 5카드 대시보드 ======================= */
  G.homeStats = function (me, today) {
    var M = C.missions, A = C.attendance;
    var year = today.slice(0, 4);
    var cfg = M.cfg();
    var cy = M.cycleStatus(me.key);
    var dailyDefs = M.DEFS.filter(function (d) { return cfg[d.k].freq !== 'weekly'; });
    var weeklyDefs = M.DEFS.filter(function (d) { return cfg[d.k].freq === 'weekly'; });

    // 1. 부서원 연간 출석통계 (수·토·일 필터)
    var f = C.home.attFilter || 'all';
    var range = A.periodOf({ periodType: 'year', year: +year, month: 1, quarter: 1, half: 1 });
    var res = A.compute(range, f, A.members(false));
    var ov = res.overall;
    var attLabel = f === 'all' ? '전체 모임' : (A.session(f).label || '');
    // 2. 누적 벌금 (1225-65: 기준일~오늘 · 연도가 바뀌어도 이어서 합산)
    var repCum = M.report(M.fineCumRange());
    var mineCum = null; repCum.users.forEach(function (u) { if (u.key === me.key) mineCum = u; });
    // 5. 회계 현재 잔액
    var accYm = C.accounting ? C.accounting.todayYm() : (today.slice(0, 7));
    var accSum = C.accounting ? C.accounting.summary(accYm) : { balance: 0 };
    return {
      year: year, attFilter: f, attLabel: attLabel, att: ov, attRes: res,
      cy: cy, dailyDefs: dailyDefs, weeklyDefs: weeklyDefs,
      myFine: mineCum ? mineCum.totalFine : 0, allFine: repCum.totalFine, cumStart: repCum.startDate,
      accYm: accYm, accBalance: accSum.balance
    };
  };

  C.home.render = function (root) {
    var me = C.auth.me();
    if (!me) return;
    var today = C.today();
    var M = C.missions, A = C.attendance;
    var st = G.homeStats(me, today);

    // 1) 부서원 연간 출석통계
    var attFilters = [['all', '전체']].concat((A.SESSIONS || []).map(function (s) { return [s.k, s.short + '(' + s.label + ')']; }));
    var attBtns = attFilters.map(function (p) {
      return '<button type="button" class="home-att-btn' + (st.attFilter === p[0] ? ' active' : '') + '" data-sf="' + p[0] + '" onclick="event.stopPropagation();TG.home.setAttFilter(\'' + p[0] + '\')">' + C.esc(p[1]) + '</button>';
    }).join('');
    var attRateTxt = st.att.rate == null ? '—' : st.att.rate + '%';
    // 1223-18: 퍼센트 옆 한 줄 요약 — "14명 · 12회 · 154/176" (+ 제외일 있으면 " · 제외 N", 기록 없으면 " · 기록 없음")
    var attOv = st.att;
    var attMembersN = (st.attRes && st.attRes.members) ? st.attRes.members.length : 0;
    var attExclN = A.excludedList ? A.excludedList(st.attRes && st.attRes.range, st.attFilter).length : 0;
    var attMetaTxt = attMembersN + '명';
    if (!attOv.meetings) attMetaTxt += ' · 기록 없음';
    else attMetaTxt += ' · ' + attOv.meetings + '회 · ' + (attOv.present + attOv.late) + '/' + (attOv.present + attOv.late + attOv.absent);
    if (attExclN) attMetaTxt += ' · 제외 ' + attExclN;
    // 이번 주(월~일) 수·토·일 출석체크 바로가기 버튼
    var wkS = C.weekStart(today);
    var attQuick = '<div class="home-att-quick" id="homeAttQuick">' +
      [['wed', '수요말씀', 2], ['sat', '청년회교제', 5], ['sun', '주일말씀', 6]].map(function (q) {
        var d = C.addDays(wkS, q[2]);
        var md = (+d.slice(5, 7)) + '/' + (+d.slice(8, 10));
        var isToday = d === today;
        return '<button type="button" class="home-att-go' + (isToday ? ' today' : '') + '" id="homeAttGo_' + q[0] + '" data-sess="' + q[0] + '" data-date="' + d + '" aria-label="' + q[1] + ' 출석체크로 이동" onclick="event.stopPropagation();TG.home.goAttend(\'' + q[0] + '\')">' +
          '<span class="haq-name">' + q[1] + ' 체크</span>' +
          '<span class="haq-date">(' + md + ')' + (isToday ? ' <span class="haq-today">오늘</span>' : '') + '</span></button>';
      }).join('') + '</div>';
    // 홈 출석 카드: 미니 필터 + 큰 출석률 퍼센트만 (자세한 수치는 카드를 눌러 출석 통계에서)
    var attCard = '<div class="card home-card home-att" id="homeAttCard" role="button" tabindex="0" onclick="TG.home.goAttendanceStats()">' +
      '<div class="card-head"><div><div class="card-title">📊 부서원 연간 출석통계</div></div><span class="chev">›</span></div>' +
      '<div class="home-att-filters">' + attBtns + '</div>' +
      '<div class="home-stat-row home-att-simple"><div class="home-stat-big" id="homeAttRate">' + attRateTxt + '</div><span class="home-att-meta" id="homeAttMeta">' + attMetaTxt + '</span></div>' +
      attQuick +
      '</div>';

    // 2) 내 미션 진행률 (오늘/이번 주 + 4개 미션 항목 → 팝업)
    var mRow = function (d) {
      var ok = st.cy.status[d.k] === 'done';
      var mc56 = M.cfg()[d.k], weekly = mc56.freq === 'weekly', wt56 = mc56.weeklyTarget;
      var wi56 = st.cy.weeklyInfo ? st.cy.weeklyInfo[d.k] : null;
      var pillTxt = weekly ? (ok ? '이번 주 완료 ✓' : (wt56 > 1 ? '이번 주 ' + ((wi56 && wi56.count) || 0) + '/' + wt56 : '이번 주 진행 중')) : (ok ? '오늘 완료 ✓' : '오늘 미완료');
      return '<button type="button" class="mprog-row' + (ok ? ' ok' : '') + '" id="homeMission_' + d.k + '" data-mk="' + C.esc(d.k) + '" onclick="TG.home.goMission(\'' + d.k + '\')">' +
        '<span class="mprog-ico">' + d.icon + '</span>' +
        '<span class="mprog-name">' + d.name + ' <span class="muted small">' + (weekly ? '주 ' + wt56 + '회(월~일)' : '매일') + '</span></span>' +
        '<span class="pill ' + (ok ? 'ok' : 'todo') + '">' + pillTxt + '</span>' +
        '<span class="chev">›</span></button>';
    };
    var homeGroup = function (id, title, defs, doneN, totalN, note) {
      if (!defs.length) {
        return '<div class="prog-group empty" id="' + id + '"><div class="prog-group-head"><b>' + title + '</b><span class="muted small">없음</span></div>' +
          '<div class="foot-note">설정된 ' + title + '이 없습니다.</div></div>';
      }
      var pct = totalN ? Math.round(doneN / totalN * 100) : 0;
      return '<div class="prog-group" id="' + id + '">' +
        '<div class="prog-group-head"><b>' + title + '</b>' + (note ? '<span class="muted small">' + note + '</span>' : '') +
        '<span class="prog-count">' + doneN + '/' + totalN + '</span></div>' +
        '<div class="bar" style="margin-bottom:2px"><div class="bar-fill" style="width:' + pct + '%"></div></div>' +
        defs.map(mRow).join('') + '</div>';
    };
    var missionCard = '<div class="card" id="homeMissionCard">' +
      '<div class="card-head"><div><div class="card-title">🎯 내 미션 진행률</div><div class="card-sub">' + C.fmtDay(today, true) + ' · 달성 ' + st.cy.done + '/' + st.cy.total + '</div></div>' +
      '<button type="button" class="btn ghost small" id="homeWeeklyStatusBtn" onclick="TG.missions.openWeeklyStatusSheet()">주간 현황</button></div>' +
      homeGroup('homeTodayGroup', '오늘 미션', st.dailyDefs, st.cy.dailyDone, st.cy.dailyTotal, '매일') +
      homeGroup('homeWeekGroup', '이번 주 미션', st.weeklyDefs, st.cy.weeklyCount, st.cy.weeklyGoal, C.fmtShort(C.weekStart(today)) + ' ~ ' + C.fmtShort(C.weekEnd(today))) +
      '</div>';

    // 3) 누적 벌금
    var fineCard = '<div class="card home-card" id="homeFineCard" role="button" tabindex="0" onclick="TG.home.goFine()">' +
      '<div class="card-head"><div><div class="card-title">💰 누적 벌금</div><div class="card-sub">기준일 ' + C.esc(st.cumStart) + ' ~ 오늘 · 연도 구분 없이 누적</div></div><span class="chev">›</span></div>' +
      '<div class="fine-mini">' +
      '<div class="fine-mini-item"><div class="fine-mini-l">내 벌금</div><div class="fine-mini-v" id="homeMyFine">' + C.won(st.myFine) + '</div></div>' +
      '<div class="fine-mini-item"><div class="fine-mini-l">전체 벌금</div><div class="fine-mini-v accent" id="homeAllFine">' + C.won(st.allFine) + '</div></div>' +
      '</div></div>';

    // 4) 교제록 바로가기
    var fellowCard = '<div class="card" id="homeFellowshipCard">' +
      '<div class="card-head"><div><div class="card-title">📝 교제록 바로가기</div></div></div>' +
      '<div class="home-links">' +
      '<button type="button" class="home-link-btn" id="homeFellow_dept" onclick="TG.home.goFellowship(\'dept\')"><span class="hl-ico">⛪</span><span>부서<br>교제록</span></button>' +
      '<button type="button" class="home-link-btn" id="homeFellow_officer" onclick="TG.home.goFellowship(\'officer\')"><span class="hl-ico">👥</span><span>임원<br>교제록</span></button>' +
      '<button type="button" class="home-link-btn" id="homeFellow_visit" onclick="TG.home.goFellowship(\'visit\')"><span class="hl-ico">💌</span><span>심방<br>교제록</span></button>' +
      '</div></div>';

    // 5) 회계 현재 잔액
    var accLabel = C.accounting ? C.accounting.monthLabel(st.accYm) : st.accYm;
    var accCard = '<div class="card home-card home-acc" id="homeAccCard" role="button" tabindex="0" onclick="TG.home.goAccounting()">' +
      '<div class="card-head"><div><div class="card-title">💰 회계 현재 잔액</div><div class="card-sub">' + C.esc(accLabel) + ' · 전월 이월 포함</div></div><span class="chev">›</span></div>' +
      '<div class="home-acc-balance" id="homeAccBalance">' + C.won(st.accBalance) + '</div>' +
      '</div>';

    // 0) 다가오는 일정 (2주) — 1223-17: 기본 접힘 1줄 슬림 바 · 탭하면 펼쳐짐(최대 3건 + 더 보기)
    var Ev = C.events;
    var UP_MAX = 3;
    var upList = (Ev && Ev.upcoming) ? Ev.upcoming(today) : [];
    var upOpen = !!C.home.upOpen;
    var upRows = upList.slice(0, UP_MAX).map(function (ev) {
      var ty = Ev.typeOf(ev);
      var sb = Ev.statusBadge(ev, today);
      var en = Ev.endsOn(ev);
      var dt = (+ev.start.slice(5, 7)) + '/' + (+ev.start.slice(8, 10)) + '(' + C.DOW[C.dow(ev.start)] + ')' +
        ((en && en !== ev.start) ? '~' + (+en.slice(5, 7)) + '/' + (+en.slice(8, 10)) : '');
      /* 1223-19: 반복 일정 인스턴스는 회차 날짜를 붙여 DOM id를 겹치지 않게 한다(클릭은 원본 일정으로 이동) */
      var rowId = 'homeUpEv_' + C.esc(ev.id) + (ev._repeat ? '_' + String(ev._occ || '').replace(/-/g, '') : '');
      return '<button type="button" class="up-row" id="' + rowId + '" data-eid="' + C.esc(ev.id) + '" onclick="TG.events.openFromHome(\'' + Ev.jsq(ev.id) + '\')">' +
        '<i class="up-dot" style="background:' + C.esc(ty.color) + '" title="' + C.esc(ty.name) + '" aria-label="' + C.esc(ty.name) + '"></i>' +
        '<span class="up-date">' + dt + '</span>' +
        '<span class="up-title">' + C.esc(Ev.displayTitle ? Ev.displayTitle(ev) : (ev.title || '(제목 없음)')) + '</span>' +
        (sb ? '<span class="up-dd up-' + sb.cls + '">' + C.esc(sb.text) + '</span>' : '') +
        '</button>';
    }).join('');
    var upMore = upList.length > UP_MAX
      ? '<button type="button" class="up-more" id="homeUpMore" onclick="TG.home.goFellowship(\'events\')">+' + (upList.length - UP_MAX) + '건 더 보기 →</button>'
      : '';
    var upCard;
    if (!upList.length) {
      upCard = '<div class="card home-upcoming" id="homeUpcomingEvents" data-open="0">' +
        '<div class="up-sum up-static" id="homeUpEmpty"><span class="up-sum-title">📅 다가오는 일정 <span class="up-range">2주</span> · 없음</span></div>' +
        '</div>';
    } else {
      var near = upList[0];
      var nearSb = Ev.statusBadge(near, today);
      var nearEn = Ev.endsOn(near);
      var nearDt = (+near.start.slice(5, 7)) + '/' + (+near.start.slice(8, 10)) + '(' + C.DOW[C.dow(near.start)] + ')' +
        ((nearEn && nearEn !== near.start) ? '~' + (+nearEn.slice(5, 7)) + '/' + (+nearEn.slice(8, 10)) : '');
      /* 1225-91: 홈 상단 고정 카드 — 가장 가까운 다가오는 일정(오늘·내일 포함)은 접혀 있어도 항상 보인다 */
      var nearTy = Ev.typeOf(near);
      var nearPlace = String(near.place || '').trim();
      var pinHtml = '<div class="up-pin" id="homeUpPin" data-eid="' + C.esc(near.id) + '">' +
        '<button type="button" class="up-pin-main" id="homeUpPinBtn" aria-label="가장 가까운 일정 열기: ' + C.esc(Ev.displayTitle ? Ev.displayTitle(near) : (near.title || '')) + '" onclick="TG.events.openFromHome(\'' + Ev.jsq(near.id) + '\')">' +
          '<span class="up-pin-top"><span class="up-pin-badge">📌 가장 가까운 일정</span>' +
            '<span class="up-pin-type"><i class="up-dot" style="background:' + C.esc(nearTy.color) + '"></i>' + C.esc(nearTy.name) + '</span>' +
            (nearSb ? '<span class="up-dd up-' + nearSb.cls + '">' + C.esc(nearSb.text) + '</span>' : '') +
          '</span>' +
          '<span class="up-pin-title">' + C.esc(Ev.displayTitle ? Ev.displayTitle(near) : (near.title || '(제목 없음)')) + '</span>' +
          '<span class="up-pin-meta">📅 ' + C.fmtShort(near.start) + (nearEn && nearEn !== near.start ? ' ~ ' + C.fmtShort(nearEn) : '') + (near.time ? ' · ⏰ ' + C.esc(near.time) : '') + (nearPlace ? ' · 📍 ' + C.esc(nearPlace) : '') + '</span>' +
        '</button>' +
        '</div>';
      upCard = '<div class="card home-upcoming" id="homeUpcomingEvents" data-open="' + (upOpen ? '1' : '0') + '">' +
        pinHtml +
        '<button type="button" class="up-sum" id="homeUpSum" aria-expanded="' + (upOpen ? 'true' : 'false') + '" aria-controls="homeUpBody" onclick="TG.home.toggleUpcoming()">' +
          '<span class="up-sum-main">' +
            '<span class="up-sum-title">📅 다가오는 일정 <span class="up-range">2주</span> · ' + upList.length + '건</span>' +
            '<span class="up-preview">· ' + C.esc(Ev.displayTitle ? Ev.displayTitle(near) : (near.title || '(제목 없음)')) + ' ' + nearDt + (nearSb ? ' ' + C.esc(nearSb.text) : '') + '</span>' +
          '</span>' +
          '<span class="up-chev" aria-hidden="true">' + (upOpen ? '▴' : '▾') + '</span>' +
        '</button>' +
        '<div class="up-body" id="homeUpBody"' + (upOpen ? '' : ' hidden') + '>' +
          '<div class="up-list" id="homeUpList">' + upRows + '</div>' + upMore +
          '<div class="up-foot"><button type="button" class="up-more" id="homeUpAllBtn" onclick="TG.home.goFellowship(\'events\')">일정 →</button></div>' +
        '</div>' +
        '</div>';
    }

    root.innerHTML =
      '<section class="home-hero">' +
      '<div class="hero-motto">동행부 <span class="verse-ref">창 6:9</span></div>' +
      '<div class="hero-greet-row">' +
      '<div class="hero-greet">' + C.esc(me.name || me.id) + ' 님, 오늘도 함께 걸어요 🤝</div>' +
      '<div class="hero-slogan"><span>동행하자 주님과!</span><span>행복하자 끝까지!</span></div>' +
      '</div>' +
      '<div class="hero-date">' + C.fmtDay(today) + '</div>' +
      '</section>' +
      upCard + attCard + missionCard + fineCard + fellowCard + accCard;
  };

  /* 1223-17: 다가오는 일정(2주) 카드 접기/펼치기 */
  C.home.toggleUpcoming = function () {
    C.home.upOpen = !C.home.upOpen;
    if (C.saveRoute) C.saveRoute();
    var card = document.getElementById('homeUpcomingEvents'); if (!card) return;
    var body = document.getElementById('homeUpBody'), chev = card.querySelector('.up-chev'), sum = document.getElementById('homeUpSum');
    if (body) body.hidden = !C.home.upOpen;
    card.setAttribute('data-open', C.home.upOpen ? '1' : '0');
    if (chev) chev.textContent = C.home.upOpen ? '▴' : '▾';
    if (sum) sum.setAttribute('aria-expanded', C.home.upOpen ? 'true' : 'false');
  };

  C.home.setAttFilter = function (f) {
    if (['all', 'wed', 'sat', 'sun'].indexOf(f) < 0) f = 'all';
    C.home.attFilter = f;
    if (C.saveRoute) C.saveRoute();
    if (C.ui.tab === 'home' && C.$('app')) C.home.render(C.$('app'));
  };
  C.home.viewState = function () { return { attFilter: C.home.attFilter || 'all', upOpen: !!C.home.upOpen }; };
  C.home.restoreViewState = function (v) {
    if (!v || typeof v !== 'object') return false;
    if (['all', 'wed', 'sat', 'sun'].indexOf(v.attFilter) >= 0) C.home.attFilter = v.attFilter;
    C.home.upOpen = !!v.upOpen;
    return true;
  };
  C.home.goAttendanceStats = function () {
    C.ui.aView = 'stats';
    C.saveRoute();
    G.go('meeting');
  };
  /* 이번 주(월~일) 수·토·일 출석체크 날짜로 바로 이동 */
  C.home.goAttend = function (session) {
    var off = { wed: 2, sat: 5, sun: 6 };
    if (off[session] === undefined) return;
    var date = C.addDays(C.weekStart(C.today()), off[session]);
    if (C.attendance && C.attendance.openDate) C.attendance.openDate(date, session);
  };
  C.home.goFine = function () {
    if (C.missions && C.missions.setView) { C.ui.mView = 'all'; }
    G.go('mission');
    if (C.missions && C.missions.setView) C.missions.setView('all');
  };
  C.home.goFellowship = function (type) {
    if (['events', 'monthly', 'dept', 'officer', 'visit'].indexOf(type) >= 0) C.ui.fellowshipType = type;
    C.saveRoute();
    G.go('fellowship');
  };
  C.home.goAccounting = function () { G.go('accounting'); };

  /* 1223-15: 홈의 미션 항목 클릭 → 미션 탭으로 전환하지 않고 홈 화면 위에 미션 팝업 시트만 연다.
     뒤로가기/닫기 시 팝업만 닫히고 홈 그대로 (홈 진행률은 낙관적 데이터 갱신으로 즉시 반영).
     홈이 아닌 다른 화면에서 호출된 경우에만 미션 탭으로 이동한 뒤 팝업을 연다. */
  C.home.goMission = function (k) {
    if (!k || !C.missions || !C.missions.openMission) { C.ui.mView = 'mine'; G.go('mission'); return; }
    if (C.ui.tab !== 'home') { C.ui.mView = 'mine'; G.go('mission'); }
    if (k === 'mcheyne' && C.missions) C.missions.mcDate = C.today();
    C.missions.openMission(k);
  };
  /* 우하단 플로팅 홈 버튼 — 어느 탭에서든 가벼운 햅틱과 함께 홈으로 이동 */
  G.fabHome = function () {
    if (C.ui.tab === 'home') return;
    G.go('home');
  };
  /* 1223-14: 우하단 ↑ 맨 위 · ↓ 맨 아래 빠른 이동 (부드러운 스크롤) */
  G.fabTop = function () {
    try { window.scrollTo({ top: 0, behavior: 'smooth' }); }
    catch (e) { try { window.scrollTo(0, 0); } catch (e2) {} }
  };
  G.fabBottom = function () {
    var h = 0;
    try {
      var de = document.documentElement, bd = document.body;
      h = Math.max(de ? (de.scrollHeight || 0) : 0, bd ? (bd.scrollHeight || 0) : 0);
    } catch (e) { h = 0; }
    try { window.scrollTo({ top: h, behavior: 'smooth' }); }
    catch (e) { try { window.scrollTo(0, h); } catch (e2) {} }
  };
  /* 1225-57: 우하단 ↻ 새로고침 버튼 — 서비스워커 최신 확인(registration.update() 가능 시) 후 페이지를 새로고침.
     1223-22 화면 상태 복원(sessionStorage)은 그대로 동작하고, 저장은 pagehide/beforeunload가 맡는다.
     햅틱은 전역 pointerdown tap 1틱(1223-13)에 맡겨 두 번 울리지 않게 하고, 버튼은 잠깐 회전시킨다. */
  G.fabRefresh = function () {
    var btn = C.$('fabRefresh');
    if (btn && btn.classList) btn.classList.add('spinning');
    var done = false;
    var timer = null;
    var reloadNow = function () {
      if (done) return;
      done = true;
      try { location.reload(); } catch (e) {}
    };
    /* update()가 응답하지 않아도 새로고침이 멈추지 않게 안전장치 */
    try { timer = setTimeout(reloadNow, 1400); } catch (e) {}
    var finish = function () {
      if (timer) { try { clearTimeout(timer); } catch (e) {} }
      /* 회전 피드백을 잠깐 보여주고 새로고침 (새 SW의 controllerchange 리로드가 먼저 오면 그쪽이 처리) */
      try { setTimeout(reloadNow, 240); } catch (e) { reloadNow(); }
    };
    var checkUpdate = function (reg) {
      try {
        if (reg && reg.update) {
          var p = null;
          try { p = reg.update(); } catch (e) { p = null; }
          if (p && p.then) { p.then(finish, finish); return; }
        }
      } catch (e) {}
      finish();
    };
    try {
      var sw = navigator.serviceWorker;
      if (sw) {
        if (G._swReg) { checkUpdate(G._swReg); return; }
        if (sw.getRegistration) {
          var gp = sw.getRegistration();
          if (gp && gp.then) { gp.then(checkUpdate, finish); return; }
        }
      }
    } catch (e) {}
    finish();
  };
})();
