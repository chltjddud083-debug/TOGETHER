/* 동행부 앱 — auth: 아이디/비밀번호 로그인·회원가입·세션 (together_users) */
(function () {
  'use strict';
  var C = TG;
  var A = {};
  C.auth = A;
  var LKEY = 'together_session';

  A.session = function () {
    try { var s = localStorage.getItem(LKEY); if (s) return JSON.parse(s); } catch (e) {}
    try { var t = sessionStorage.getItem(LKEY); if (t) return JSON.parse(t); } catch (e) {}
    return null;
  };
  A.saveSession = function (sess, keep) {
    var str = JSON.stringify(sess);
    try {
      if (keep) { localStorage.setItem(LKEY, str); sessionStorage.removeItem(LKEY); }
      else { sessionStorage.setItem(LKEY, str); localStorage.removeItem(LKEY); }
    } catch (e) { try { localStorage.setItem(LKEY, str); } catch (e2) {} }
  };
  A.clearSession = function () { try { localStorage.removeItem(LKEY); } catch (e) {} try { sessionStorage.removeItem(LKEY); } catch (e) {} };

  A.me = function () {
    var s = A.session(); if (!s || !s.key) return null;
    var u = C.data.together_users && C.data.together_users[s.key];
    if (u && !u.deletedAt) return Object.assign({ key: s.key }, u);
    return Object.assign({ key: s.key }, s);
  };
  A.role = function () { var m = A.me(); return m ? (m.role || 'member') : null; };
  A.isOwner = function () { return A.role() === 'owner'; };
  A.isAdmin = function () { var r = A.role(); return r === 'owner' || r === 'admin'; };
  A.isOfficer = function () { var r = A.role(); return r === 'owner' || r === 'admin' || r === 'officer'; };

  /* 오너/관리자만 다른 회원을 관리할 수 있다. admin은 오너·다른 관리자를 건드리지 못한다. */
  A.canManage = function (target) {
    var me = A.me(), t = target && target.key ? target : { key: target && target.key, role: target && target.role };
    if (!me || !t || me.key === t.key) return false;
    if (me.role === 'owner') return true;
    if (me.role === 'admin') return t.role !== 'owner' && t.role !== 'admin';
    return false;
  };

  /* ---------------- 최근 접속 시각 기록 (together_users/<key>/lastSeenAt, epoch ms) ----------------
     로그인 직후(force) · 앱 재진입/세션 복원(boot) · 화면을 다시 열 때(visibilitychange) 기록한다.
     같은 탭(세션)에서 15분 안에 이미 보낸 기록은 건너뛰어 쓰기를 줄이고, 로그아웃하면 이 기록을 지워
     다시 로그인할 때 곧바로 새로 기록되게 한다. 실패는 조용히 무시(오류 토스트 없음 · UI 블로킹 0). */
  A.SEEN_KEY = 'together_last_seen';
  A.SEEN_GAP_MS = 15 * 60 * 1000;
  A._seenMeta = function () { try { return JSON.parse(sessionStorage.getItem(A.SEEN_KEY) || 'null'); } catch (e) { return null; } };
  A._seenSaveMeta = function (m) { try { if (m) sessionStorage.setItem(A.SEEN_KEY, JSON.stringify(m)); else sessionStorage.removeItem(A.SEEN_KEY); } catch (e) {} };
  A.recordLastSeen = function (force, key) {
    key = key || (A.me() && A.me().key);
    if (!key) return false;
    var now = Date.now(), m = A._seenMeta();
    if (!force && m && m.key === key && (now - (m.ts || 0)) < A.SEEN_GAP_MS) return false;
    A._seenSaveMeta({ key: key, ts: now });
    var prev = null, touched = false;
    try {
      var u = C.data.together_users && C.data.together_users[key];
      if (u) { prev = u.lastSeenAt; u.lastSeenAt = now; touched = true; }
    } catch (e) {}
    try { if (C.ui && C.ui.tab === 'admin' && C.ui.adView === 'users' && C.requestRender) C.requestRender(C.refreshUI); } catch (e) {}
    var req;
    try { req = C.api('together_users/' + key, 'PATCH', { lastSeenAt: now }); } catch (e) { req = Promise.reject(e); }
    return Promise.resolve(req).then(function () { return true; }, function () {
      var cur = A._seenMeta();
      if (cur && cur.key === key && cur.ts === now) {
        A._seenSaveMeta(null);
        if (touched) { try { var u2 = C.data.together_users && C.data.together_users[key]; if (u2 && u2.lastSeenAt === now) u2.lastSeenAt = prev; } catch (e) {} }
      }
      return false;
    });
  };

  function setMsg(txt, ok) {
    var m = document.getElementById('authMsg');
    if (!m) return;
    m.textContent = txt || '';
    m.className = 'gate-msg' + (ok ? ' ok' : '');
  }

  /* 첫 오너 존재 여부 — 없을 때만 로그인 화면에 Firebase 보안 규칙 안내를 보여 줄다 */
  var LOWNER = 'together_has_owner';
  function hasOwnerIn(users) {
    if (!users || typeof users !== 'object') return false;
    for (var k in users) { var u = users[k]; if (u && !u.deletedAt && u.role === 'owner') return true; }
    return false;
  }
  A.noteOwnerExists = function () {
    var ok = hasOwnerIn(C.data && C.data.together_users);
    if (ok) { try { localStorage.setItem(LOWNER, '1'); } catch (e) {} }
    return ok;
  };
  A.hasOwner = function () {
    try { if (localStorage.getItem(LOWNER) === '1') return true; } catch (e) {}
    if (hasOwnerIn(C.data && C.data.together_users)) { try { localStorage.setItem(LOWNER, '1'); } catch (e2) {} return true; }
    try {
      var cache = C.lsGet('together_cache', {});
      if (cache && hasOwnerIn(cache.together_users)) return true;
    } catch (e3) {}
    return false;
  };

  A.renderGate = function (mode, msg) {
    var gate = document.getElementById('authGate'); if (!gate) return;
    var appRoot = document.getElementById('appShell');
    if (appRoot) appRoot.style.display = 'none';
    gate.style.display = 'flex';
    gate.innerHTML =
      '<div class="gate-card">' +
      '<div class="gate-hero">' +
      '<div class="gate-logo"><img src="icon-192.png" alt="동행부"></div>' +
      '<h1>동행부 <span class="verse-ref">창 6:9</span></h1>' +
      '<div class="gate-church">광양교회 청년회</div>' +
      '</div>' +
      '<div class="gate-tabs">' +
      '<button type="button" class="gate-tab' + (mode !== 'signup' ? ' active' : '') + '" onclick="TG.auth.renderGate(\'login\')">로그인</button>' +
      '<button type="button" class="gate-tab' + (mode === 'signup' ? ' active' : '') + '" onclick="TG.auth.renderGate(\'signup\')">회원가입</button>' +
      '</div>' +
      '<div class="gate-form">' +
      (mode === 'signup' ? A.signupFormHtml() : A.loginFormHtml()) +
      '<div class="gate-msg" id="authMsg"></div>' +
      '</div>' +
      '<div class="gate-install">' + (C.install ? C.install.gateHtml('installBtnGate') : '') + '</div>' +
      '<details class="gate-help"><summary>처음 사용하시나요?</summary>' +
      '<p>· 첫 번째 가입자는 자동으로 <b>오너</b>가 되어 모두를 관리할 수 있습니다.</p>' +
      '<p>· 이후 가입자는 오너/관리자가 <b>승인</b>하면 로그인할 수 있고, 역할은 오너/관리자가 <b>임원·부서원·관리자</b>로 바꿔 줄 수 있습니다.</p>' +
      '</details>' +
      '</div>';
    if (msg) setMsg(msg, false);
    var first = gate.querySelector('input'); if (first) setTimeout(function () { first.focus(); }, 40);
  };

  A.loginFormHtml = function () {
    return '' +
      '<label class="flabel" for="loginId">아이디</label>' +
      '<input class="input" id="loginId" type="text" autocomplete="username" placeholder="아이디" onkeydown="if(event.key===\'Enter\')TG.auth.doLogin()">' +
      '<label class="flabel" for="loginPw">비밀번호</label>' +
      '<input class="input" id="loginPw" type="password" autocomplete="current-password" placeholder="비밀번호" onkeydown="if(event.key===\'Enter\')TG.auth.doLogin()">' +
      '<label class="keep-line"><input type="checkbox" id="loginKeep" checked> 이 기기에서 로그인 유지</label>' +
      '<button type="button" class="btn primary block" id="btnLogin" onclick="TG.auth.doLogin()">로그인</button>';
  };
  A.signupFormHtml = function () {
    return '' +
      '<label class="flabel" for="signupId">아이디 (로그인에 사용)</label>' +
      '<input class="input" id="signupId" type="text" autocomplete="username" placeholder="영문·숫자·한글 2~20자">' +
      '<label class="flabel" for="signupName">이름</label>' +
      '<input class="input" id="signupName" type="text" placeholder="이름">' +
      '<label class="flabel" for="signupPw">비밀번호</label>' +
      '<input class="input" id="signupPw" type="password" autocomplete="new-password" placeholder="4자 이상">' +
      '<label class="flabel" for="signupPw2">비밀번호 확인</label>' +
      '<input class="input" id="signupPw2" type="password" autocomplete="new-password" placeholder="비밀번호 다시 입력" onkeydown="if(event.key===\'Enter\')TG.auth.doSignup()">' +
      '<button type="button" class="btn primary block" id="btnSignup" onclick="TG.auth.doSignup()">가입하기</button>';
  };

  A.doLogin = async function () {
    var id = C.val('loginId'), pw = C.val('loginPw'), keep = C.checked('loginKeep');
    var btn = C.$('btnLogin');
    if (btn) btn.disabled = true;
    setMsg('');
    try {
      await A.login(id, pw, keep);
    } catch (e) {
      setMsg(e.message || String(e), false);
      if (btn) btn.disabled = false;
    }
  };

  A.login = async function (id, pw, keep) {
    id = String(id || '').trim();
    if (!id || !pw) throw new Error('아이디와 비밀번호를 입력하세요.');
    var key = C.ukey(id);
    var rec;
    try { rec = await C.db.get('together_users/' + key); }
    catch (e) {
      C.handleDbError(e);
      throw new Error(e.code === 'DB_AUTH' ? '데이터베이스 접근 권한이 없습니다 (401). 관리 탭의 보안 규칙 안내를 확인해 주세요.' : e.message);
    }
    if (!rec || rec.deletedAt) throw new Error('아이디 또는 비밀번호가 올바르지 않습니다.');
    var h = await C.sha256((rec.salt || '') + pw);
    if (h !== rec.hash) throw new Error('아이디 또는 비밀번호가 올바르지 않습니다.');
    if (rec.status === 'rejected') throw new Error('가입이 거절된 계정입니다. 관리자에게 문의하세요.');
    if (rec.status === 'pending') throw new Error('승인 대기 중입니다. 오너/관리자가 승인하면 로그인할 수 있습니다.');
    A.saveSession({ key: key, id: rec.id || id, name: rec.name, role: rec.role, keep: !!keep }, !!keep);
    await C.db.load();
    A.noteOwnerExists();
    var u = C.data.together_users && C.data.together_users[key];
    if (u) A.recordLastSeen(true, key); /* 로그인 직후 강제 기록 (15분 가드 무시) */
    C.app.start();
    A.checkAutoBackup();
    /* 1225-102: 로그인 완료 직후 오프라인 기도 대기 큐·밀린 자정 마무리를 자동 재전송 */
    try { if (C.missions && C.missions.prOnLogin) C.missions.prOnLogin(); } catch (eQ) {}
  };

  A.doSignup = async function () {
    var id = C.val('signupId'), name = C.val('signupName'), pw = C.val('signupPw'), pw2 = C.val('signupPw2');
    var btn = C.$('btnSignup');
    if (btn) btn.disabled = true;
    setMsg('');
    try {
      var r = await A.signup(id, name, pw, pw2);
      if (r.firstOwner) {
        C.toast('오너 계정이 만들어졌습니다. 환영합니다!', 'success');
        await A.login(id, pw, true);
      } else {
        A.renderGate('login', '가입 신청이 완료되었습니다! 오너/관리자가 승인하면 로그인할 수 있습니다.');
        C.toast('가입 신청 완료 — 승인을 기다려 주세요.', 'success');
      }
    } catch (e) {
      setMsg(e.message || String(e), false);
      if (btn) btn.disabled = false;
    }
  };

  A.signup = async function (id, name, pw, pw2) {
    id = String(id || '').trim(); name = String(name || '').trim();
    if (id.length < 2 || id.length > 20) throw new Error('아이디는 2~20자로 입력하세요.');
    if (!/^[A-Za-z0-9_.가-힣]+$/.test(id)) throw new Error('아이디는 영문·숫자·한글·밑줄만 쓸 수 있습니다 (공백 불가).');
    if (!name) throw new Error('이름을 입력하세요.');
    if (name.length > 20) throw new Error('이름은 20자 이내로 입력하세요.');
    if (!pw || pw.length < 4) throw new Error('비밀번호는 4자 이상이어야 합니다.');
    if (pw !== pw2) throw new Error('비밀번호 확인이 일치하지 않습니다.');
    var key = C.ukey(id);
    var users;
    try { users = (await C.db.get('together_users')) || {}; }
    catch (e) {
      C.handleDbError(e);
      throw new Error(e.code === 'DB_AUTH' ? '데이터베이스 접근 권한이 없습니다 (401).' : e.message);
    }
    var k, hasOwner = false, count = 0;
    for (k in users) {
      var u = users[k]; if (!u || u.deletedAt) continue;
      count++;
      if ((u.id || u.username || '').toLowerCase() === id.toLowerCase()) throw new Error('이미 사용 중인 아이디입니다.');
      if (u.role === 'owner') hasOwner = true;
    }
    if (users[key]) throw new Error('이미 사용 중인 아이디입니다.');
    var role = hasOwner ? 'member' : 'owner';
    var status = hasOwner ? 'pending' : 'approved';
    var salt = C.newSalt();
    var hash = await C.sha256(salt + pw);
    var rec = { id: id, username: id, name: name, salt: salt, hash: hash, role: role, status: status, createdAt: Date.now() };
    try { await C.db.set('together_users/' + key, rec); }
    catch (e) { throw new Error(e.code === 'DB_AUTH' ? '데이터베이스 접근 권한이 없습니다 (401).' : e.message); }
    if (!hasOwner) { try { localStorage.setItem(LOWNER, '1'); } catch (e) {} }
    return { key: key, rec: rec, firstOwner: !hasOwner };
  };

  /* 로그아웃은 확인 팝업을 거쳐야 한다 (취소하면 그대로 머문다) */
  A.logout = function () {
    if (C.confirmBox) { C.confirmBox('로그아웃하시겠어요?', function () { A._doLogout(); }); return; }
    A._doLogout();
  };

  A._doLogout = function () {
    A.clearSession();
    A._seenSaveMeta(null);
    /* 1223-15: 회계 장부 편집 모드는 로그아웃 시 해제 */
    if (C.accounting && C.accounting.state) { C.accounting.state.ledgerEdit = false; C.accounting.state.ledgerEditBy = ''; }
    /* 1225-86: 다음 로그인은 일정 달력 기본 펼침 상태로 시작 */
    try { if (C.events && C.events.resetViewDefaults) C.events.resetViewDefaults(); } catch (e) {}
    C.closeModal();
    C.ui = { tab: 'home', fellowshipType: 'events', mView: 'mine', aView: 'check' };
    if (C.clearRoute) C.clearRoute();
    A.renderGate('login');
  };

  A.changeName = async function (newName) {
    newName = String(newName || '').trim();
    if (!newName) throw new Error('이름을 입력하세요.');
    if (newName.length > 20) throw new Error('이름은 20자 이내로 입력하세요.');
    var me = A.me(); if (!me) throw new Error('로그인이 필요합니다.');
    await C.db.patch('together_users/' + me.key, { name: newName });
    var s = A.session(); if (s) { s.name = newName; A.saveSession(s, !!s.keep); }
    C.toast('이름이 변경되었습니다.', 'success');
  };

  A.changePassword = async function (curPw, newPw, newPw2) {
    var me = A.me(); if (!me) throw new Error('로그인이 필요합니다.');
    var rec = C.data.together_users[me.key];
    if (!rec) throw new Error('계정 정보를 찾을 수 없습니다.');
    var h = await C.sha256((rec.salt || '') + curPw);
    if (h !== rec.hash) throw new Error('현재 비밀번호가 올바르지 않습니다.');
    if (!newPw || newPw.length < 4) throw new Error('새 비밀번호는 4자 이상이어야 합니다.');
    if (newPw !== newPw2) throw new Error('새 비밀번호 확인이 일치하지 않습니다.');
    var salt = C.newSalt();
    var nh = await C.sha256(salt + newPw);
    await C.db.patch('together_users/' + me.key, { salt: salt, hash: nh });
    C.toast('비밀번호가 변경되었습니다.', 'success');
  };

  /* 1225-98: 오너·관리자·임원이 앱을 열면 하루 1번 조용히 자동 백업 (오늘 날짜 칸이 없을 때만 · 실패해도 앱 사용 방해 없음) */
  A.checkAutoBackup = function () {
    try {
      if (C.autoBackup && C.autoBackup.dailyCheck) {
        var p = C.autoBackup.dailyCheck();
        if (p && p.catch) p.catch(function () {});
      }
    } catch (e) {}
  };

  /* 앱 부팅: 캐시로 즉시 화면 표시 후 서버 데이터는 조용히 동기화 (로딩 화면·문구 없음) */
  A.boot = async function () {
    var s = A.session();
    if (!s) { A.renderGate('login'); return; }
    C.applyCache();
    A.noteOwnerExists();
    var cached = C.data.together_users && C.data.together_users[s.key];
    if (cached && cached.deletedAt) { A.clearSession(); A.renderGate('login', '삭제된 계정입니다.'); return; }
    if (cached && cached.status === 'pending') { A.renderGate('login', '승인 대기 중입니다. 오너/관리자의 승인을 기다려 주세요.'); return; }
    // 로딩 화면 없이 캐시(또는 세션 정보)로 즉시 렌더
    C.app.start();
    try { await C.db.load(); } catch (e) {}
    A.noteOwnerExists();
    var u = C.data.together_users && C.data.together_users[s.key];
    if (!u) {
      if (!C.dataLoaded) {
        // 네트워크/권한 문제로 확인 불가 — 로그인 화면에 안내
        A.renderGate('login', '데이터를 불러오지 못했습니다. 연결을 확인하거나 보안 규칙을 추가해 주세요.');
        return;
      }
      A.clearSession();
      A.renderGate('login', '계정 정보를 찾을 수 없습니다. 다시 로그인해 주세요.');
      return;
    }
    if (u.deletedAt) { A.clearSession(); A.renderGate('login', '삭제된 계정입니다.'); return; }
    if (u.status === 'pending') { A.renderGate('login', '승인 대기 중입니다. 오너/관리자의 승인을 기다려 주세요.'); return; }
    // 서버에서 받아온 최신 데이터로 현재 화면을 조용히 갱신
    A.recordLastSeen(false);
    if (C.app && C.app.refresh) C.app.refresh();
    /* 1225-79: 캐시에 없어서 미뤄 둔 공유 딥링크(?event=<id>)는 서버 로드 뒤 다시 연다 */
    if (C.app && C.app.resumeDeepLink) { try { C.app.resumeDeepLink(); } catch (eDL) {} }
    /* 1223-22: 첫 데이터 렌더까지 끝난 뒤 복원 대기 중이던 스크롤 위치를 한 번 더 보정하고 저장 재개 */
    if (C.finishScrollRestore) { try { C.finishScrollRestore(); } catch (e) {} }
    /* 1225-98: 서버 최신 데이터로 불러온 뒤 오늘 자동 백업이 없으면 조용히 1회 생성 */
    A.checkAutoBackup();
    /* 1225-102: 앱 재진입(boot) 직후에도 오프라인 기도 대기 큐·밀린 자정 마무리를 자동 재전송 */
    try { if (C.missions && C.missions.prOnLogin) C.missions.prOnLogin(); } catch (eQ) {}
  };

  /* 화면을 다시 열 때(백그라운드 → 앞으로)도 최근 접속 갱신 — 15분 가드로 중복 쓰기 생략
     1225-95: 포그라운드 복귀·페이지 복원(pageshow)·네트워크 복구(online) 시 서버 데이터를 다시 읽어
     옛 localStorage 캐시(예: 12/23 스냅샷)가 고착되지 않게 한다 (GET만·조용히·실패 시 기존 데이터 유지) */
  try {
    if (typeof document !== 'undefined' && document.addEventListener) {
      document.addEventListener('visibilitychange', function () {
        if (document.visibilityState === 'visible' && A.session()) {
          A.recordLastSeen(false);
          if (C.foregroundRefresh) { try { C.foregroundRefresh(); } catch (eFR) {} }
          /* 1225-98: 자정을 넘긴 뒤 다시 열었을 때도 그날 백업이 없으면 1회 생성 */
          A.checkAutoBackup();
        }
      });
    }
    if (typeof window !== 'undefined' && window.addEventListener) {
      window.addEventListener('pageshow', function (ev) {
        if (A.session() && C.foregroundRefresh) { try { C.foregroundRefresh(); } catch (ePS) {} }
      });
      window.addEventListener('online', function () {
        if (A.session() && C.foregroundRefresh) { try { C.foregroundRefresh(); } catch (eON) {} }
      });
    }
  } catch (e) {}
})();
