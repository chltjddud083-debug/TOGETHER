/* 동행부 앱 — attendance: 부서원 관리 · 토/주/수 출석체크 · 통계 · 분기별 개근상 (출석부) */
(function () {
  'use strict';
  var C = TG;
  var A = {};
  C.attendance = A;

  /* 출석 순서·명칭: 수(수요말씀) → 토(청년회교제) → 일(주일말씀) */
  A.SESSIONS = [
    { k: 'wed', label: '수요말씀', short: '수', name: '수요말씀', dow: 3 },
    { k: 'sat', label: '청년회교제', short: '토', name: '청년회교제', dow: 6 },
    { k: 'sun', label: '주일말씀', short: '일', name: '주일말씀', dow: 0 }
  ];
  A.session = function (k) { for (var i = 0; i < A.SESSIONS.length; i++) if (A.SESSIONS[i].k === k) return A.SESSIONS[i]; return A.SESSIONS[0]; };
  A.STATUS_LABEL = { present: '출석', late: '지각', absent: '결석' };

  function p2(n) { return (n < 10 ? '0' : '') + n; }

  /* ---------------- 1225-104: 비모임 요일(월·화·목·금) 보정 — 날짜 ↔ 모임 정합성 ----------------
     출석 모임은 수(수요말씀)·토(청년회교제)·일(주일말씀)뿐이다.
     월·화·목·금에 출석부에 들어오면 그 날짜의 모임이 없는데 예전에는 오늘 날짜 그대로 + '수요말씀'으로 열려
     잠금이 풀리고 엉뚱한 날짜(예: 금요일)에 출석이 저장됐다.
     → 가장 가까운 직전 모임일로 보정한다: 목·금 → 이번 주 수요일(wed) · 월·화 → 지난 주 일요일(sun).
     → checkDate와 checkSession이 어긋난 상태(잘못 저장된 경로 복원 포함)도 normalizeCheck가 항상 바로잡는다. */
  A.resolveMeetingDate = function (date) {
    if (!C.isYmd(date)) return null;
    for (var i = 0; i <= 6; i++) {
      var d = i ? C.addDays(date, -i) : date;
      var k = A.defaultSessionFor(d);
      if (k) return { date: d, session: k };
    }
    return null;
  };
  A.normalizeCheck = function () {
    if (!A.state) A.initState();
    var st = A.state;
    var k = A.isSessionKey(st.checkSession) ? st.checkSession : '';
    if (!C.isYmd(st.checkDate)) {
      var r0 = A.resolveMeetingDate(C.today()) || { date: C.today(), session: 'wed' };
      st.checkDate = r0.date; st.checkSession = r0.session;
      return st;
    }
    if (!k) {
      var r1 = A.resolveMeetingDate(st.checkDate);
      if (r1) { st.checkDate = r1.date; st.checkSession = r1.session; }
      else st.checkSession = 'wed';
      return st;
    }
    var eff = A.sessionDateInWeek(st.checkDate, k);
    if (eff && eff !== st.checkDate) st.checkDate = eff;
    st.checkSession = k;
    return st;
  };

  A.state = null;
  A.initState = function () {
    if (A.state) return;
    var t = C.today(), d = C.parseYmd(t);
    var first = A.resolveMeetingDate(t) || { date: t, session: 'wed' };
    A.state = {
      checkDate: first.date,
      checkSession: first.session,
      stats: { periodType: 'month', year: d.getFullYear(), month: d.getMonth() + 1, quarter: Math.floor(d.getMonth() / 3) + 1, half: d.getMonth() < 6 ? 1 : 2, session: 'all', search: '' },
      award: { year: d.getFullYear(), quarter: Math.floor(d.getMonth() / 3) + 1, mode: 'quarter' },
      exclPanel: false,
      unlocked: {},
      exp: null
    };
  };

  /* ---------------- 1225-91: 출석체크 날짜 잠금 · 1225-93: 당일만 열림 ----------------
     · 미래 날짜(오늘 이후): 잠김 — 그 날짜가 되면(자정이 지나면) 자동으로 풀린다 (C.today() 기준으로 매번 계산)
     · 오늘(당일)만 잠금 없이 바로 체크
     · 하루 지난 날짜(어제 이전): 잠김 — 🔒 잠금 풀기 버튼을 누르면 그 날짜 편집 가능 (화면을 새로 들어오면 다시 잠김) */
  A.LOCK_FREE_DAYS = 0;
  A.dateLockReason = function (date, today) {
    var dv = C.isYmd(date) ? date : '';
    if (!dv) return '';
    var t = C.isYmd(today) ? today : C.today();
    var diff = C.diffDays(t, dv);   /* >0 미래 · 0 오늘 · <0 과거 */
    if (diff > 0) return 'future';
    if (diff < -A.LOCK_FREE_DAYS) return 'old';
    return '';
  };
  A.isDateUnlocked = function (date) { return !!(A.state && A.state.unlocked && A.state.unlocked[date]); };
  A.isDateLocked = function (date) {
    var dv = C.isYmd(date) ? date : (A.state ? A.state.checkDate : C.today());
    var reason = A.dateLockReason(dv);
    if (!reason) return false;
    if (reason === 'old' && A.isDateUnlocked(dv)) return false;
    return true;
  };
  /* 1225-106: 출석일 제외(_excluded)된 날짜·모임은 날짜 잠금을 풀었더라도 항상 잠김 —
     🔒 잠금 풀기(unlockDate)로는 열리지 않고, 출석일 제외를 해제(clearExcluded)해야만 다시 열린다. */
  A.isCheckLocked = function () {
    if (!A.state) return false;
    A.normalizeCheck();
    if (A.isExcluded(A.state.checkDate, A.state.checkSession)) return true;
    return A.isDateLocked(A.state.checkDate);
  };
  /* 현재 날짜의 잠금 상태: ''(자유) · 'excluded'(출석일 제외 — 최우선) · 'future' · 'old' · 'unlocked'(오래된 날짜지만 잠금을 품) */
  A.checkLockKind = function () {
    if (!A.state) return '';
    A.normalizeCheck();
    /* 1225-106: 출석일 제외가 날짜 잠금보다 우선 — 제외일은 'excluded' 잠금으로 표시 */
    if (A.isExcluded(A.state.checkDate, A.state.checkSession)) return 'excluded';
    var r = A.dateLockReason(A.state.checkDate);
    if (!r) return '';
    if (r === 'old' && A.isDateUnlocked(A.state.checkDate)) return 'unlocked';
    return r;
  };
  A.lockToastText = function () {
    var k = A.checkLockKind();
    if (k === 'excluded') return '출석일에서 제외된 날이라 출석을 체크할 수 없습니다. 제외를 해제하면 다시 열립니다.';
    if (k === 'future') return '아직 오지 않은 날짜라 출석을 체크할 수 없습니다. 그 날짜가 되면 자동으로 열립니다.';
    if (k === 'old') return '하루 지난 날짜는 잠겨 있습니다. 🔒 잠금 풀기를 눌러 주세요.';
    return '이 날짜는 잠겨 있습니다.';
  };
  A.relockDates = function () { if (A.state) A.state.unlocked = {}; };
  A.unlockDate = function (date) {
    if (!C.auth.isOfficer()) { C.toast('잠금 풀기는 임원 이상만 할 수 있습니다.', 'info'); return false; }
    A.initState();
    A.normalizeCheck();
    var dv = C.isYmd(date) ? date : A.state.checkDate;
    /* 1225-106: 출석일 제외된 날짜·모임은 날짜 잠금을 풀어도 열리지 않는다 — 제외를 먼저 해제해야 한다 */
    var sk = (dv === A.state.checkDate) ? A.state.checkSession : (A.defaultSessionFor(dv) || A.state.checkSession);
    if (A.isExcluded(dv, sk)) { C.toast('출석일에서 제외된 날은 잠금을 풀 수 없습니다. 제외를 해제한 뒤 다시 시도해 주세요.', 'info'); return false; }
    if (A.dateLockReason(dv) !== 'old') { C.toast('이 날짜는 잠금 풀기가 필요하지 않습니다.', 'info'); return false; }
    if (!A.state.unlocked) A.state.unlocked = {};
    A.state.unlocked[dv] = true;
    C.toast('잠금을 풀었어요. 이 날짜의 출석을 수정할 수 있습니다.', 'success');
    if (C.$ && C.$('app')) A.render(C.$('app'));
    return true;
  };
  A.relockDate = function (date) {
    A.initState();
    var dv = C.isYmd(date) ? date : A.state.checkDate;
    if (A.state.unlocked) delete A.state.unlocked[dv];
    C.toast('날짜를 다시 잠갔습니다.', 'info');
    if (C.$ && C.$('app')) A.render(C.$('app'));
    return true;
  };

  A.defaultSessionFor = function (date) {
    var w = C.dow(date);
    for (var i = 0; i < A.SESSIONS.length; i++) if (A.SESSIONS[i].dow === w) return A.SESSIONS[i].k;
    return null;
  };

  /* ---------------- 부서원 ---------------- */
  /* 형제(b)/자매(s) 표시: 이름 뒤에 b / s 를 붙인다 (미지정은 이름 그대로) */
  A.displayName = function (m) {
    if (!m) return '';
    var nm = String(m.name || '');
    if (!nm) return '';
    if (m.gender === 'b') return nm + 'b';
    if (m.gender === 's') return nm + 's';
    return nm;
  };
  A.memberDisplayName = function (id) { var m = (C.data.together_members || {})[id]; return m ? A.displayName(m) : ''; };
  /* 이름 글자색 구분: b(형제) 파랑 · s(자매) 분홍. 구분값이 비어 있으면 이름 끝 b/s 표시로 판정 */
  A.nameCls = function (m) {
    if (!m) return '';
    if (m.gender === 'b' || m.gender === 's') return ' person-' + m.gender;
    var nm = String(m.displayName || m.name || '');
    var suf = /[가-힣]\s*\(?([bBsS])\)?\s*$/.exec(nm);
    return suf ? ' person-' + suf[1].toLowerCase() : '';
  };
  A.isLongAbsent = function (m) { return !!(m && m.longAbsent === true); };

  /* ---------------- 회비 신분(청년/대학생, 내부값 worker/nonworker) · 전환일 이력 (1223-13 · 1225-77 표시명 변경) ---------------- */
  A.duesTypeLabel = function (t) { return t === 'nonworker' ? '대학생' : '청년'; };
  A.duesTypeOf = function (m) { return (m && m.duesType === 'nonworker') ? 'nonworker' : 'worker'; };
  /* duesTypeHistory 정규화: [{ type:'worker'|'nonworker', effectiveDate:'YYYY-MM-DD' }] 오름차순 */
  A.duesHistory = function (m) {
    var h = (m && Array.isArray(m.duesTypeHistory)) ? m.duesTypeHistory : [];
    var out = [];
    for (var i = 0; i < h.length; i++) {
      var e = h[i]; if (!e) continue;
      var d = C.isYmd(e.effectiveDate) ? e.effectiveDate : '';
      if (!d) continue;
      out.push({ type: e.type === 'nonworker' ? 'nonworker' : 'worker', effectiveDate: d });
    }
    out.sort(function (a, b) { return a.effectiveDate.localeCompare(b.effectiveDate); });
    return out;
  };
  /* 해당 연-월(YYYY-MM)에 적용할 신분: effectiveDate의 연-월 <= 그 연-월인 가장 최근 이력.
     이전 이력이 없으면 첫 이력 또는 member.duesType || 'worker' */
  A.duesTypeAt = function (m, year, month) {
    var y = Number(year), mo = Number(month);
    if (!isFinite(y) || !isFinite(mo)) return A.duesTypeOf(m);
    var ym = y + '-' + p2(mo);
    var hist = A.duesHistory(m);
    if (!hist.length) return A.duesTypeOf(m);
    var pick = null;
    for (var i = 0; i < hist.length; i++) { if (hist[i].effectiveDate.slice(0, 7) <= ym) pick = hist[i]; }
    if (!pick) pick = hist[0];
    return pick.type;
  };
  A.duesRecentSince = function (m) {
    var hist = A.duesHistory(m);
    return hist.length ? hist[hist.length - 1].effectiveDate : '';
  };
  /* 전화·문자·카톡 바로 연결 (숫자만 추출) */
  A.phoneDigits = function (p) { return String(p == null ? '' : p).replace(/[^0-9]/g, ''); };
  A.copyPhoneFallback = function (text) {
    var ta;
    try {
      ta = document.createElement('textarea');
      ta.value = text; ta.setAttribute('readonly', '');
      ta.style.position = 'fixed'; ta.style.top = '-1000px'; ta.style.left = '-1000px'; ta.style.opacity = '0';
      (document.body || document.documentElement).appendChild(ta);
      try { ta.focus(); ta.select(); if (ta.setSelectionRange) ta.setSelectionRange(0, text.length); } catch (e) {}
      var ok = false;
      try { ok = !!(document.execCommand && document.execCommand('copy')); } catch (e2) { ok = false; }
      if (ta.parentNode) ta.parentNode.removeChild(ta);
      return ok;
    } catch (e) { if (ta && ta.parentNode) ta.parentNode.removeChild(ta); return false; }
  };
  A.copyPhone = function (text) {
    return new Promise(function (resolve) {
      var done = false;
      function fin(ok) { if (done) return; done = true; resolve(!!ok); }
      try {
        if (window.navigator && navigator.clipboard && navigator.clipboard.writeText) {
          var pr = navigator.clipboard.writeText(text);
          if (pr && pr.then) { pr.then(function () { fin(true); }, function () { fin(A.copyPhoneFallback(text)); }); return; }
          fin(true); return;
        }
      } catch (e) {}
      fin(A.copyPhoneFallback(text));
    });
  };
  /* 앱 스킴(kakaotalk:// 등)은 숨은 iframe 으로 조용히 열기 시도 (페이지 이탈 없음) */
  A.launchAppUrl = function (url) {
    try {
      var ifr = document.createElement('iframe');
      ifr.setAttribute('aria-hidden', 'true');
      ifr.style.position = 'fixed'; ifr.style.width = '0'; ifr.style.height = '0'; ifr.style.border = '0'; ifr.style.opacity = '0';
      ifr.src = String(url);
      (document.body || document.documentElement).appendChild(ifr);
      setTimeout(function () { try { if (ifr.parentNode) ifr.parentNode.removeChild(ifr); } catch (e) {} }, 900);
      return true;
    } catch (e) { return false; }
  };
  A.openKakao = function (id) {
    var m = (C.data.together_members || {})[id]; if (!m) return Promise.resolve(false);
    var digits = A.phoneDigits(m.phone); if (!digits) return Promise.resolve(false);
    var target = (m.kakaoUrl && /^[a-z][a-z0-9+.-]*:/i.test(String(m.kakaoUrl))) ? String(m.kakaoUrl) : 'kakaotalk://';
    return A.copyPhone(digits).then(function (ok) {
      if (ok) C.toast('번호를 복사했어요! 카톡에서 친구 검색으로 열어 주세요.', 'success');
      else C.toast('번호는 복사되지 않았어요. 번호를 길게 눌러 복사해 주세요.', 'info');
      setTimeout(function () { A.launchAppUrl(target); }, 0);
      return ok;
    });
  };

  /* 공통 정렬: order 오름차순(없는 기존 항목은 뒤로) · 동률이면 이름순 */
  function orderNum(m) {
    var n = m && m.order != null ? Number(m.order) : NaN;
    return isFinite(n) && n > 0 ? n : Infinity;
  }
  A.compareOrder = function (a, b) {
    var oa = orderNum(a), ob = orderNum(b);
    if (oa !== ob) return oa - ob;
    return String((a && a.name) || '').localeCompare(String((b && b.name) || ''), 'ko') || ((a && a.createdAt) || 0) - ((b && b.createdAt) || 0);
  };
  A.sortByOrder = function (list) { return (list || []).slice().sort(A.compareOrder); };
  A.nextOrder = function () {
    var src = C.data.together_members || {}, mx = 0;
    for (var k in src) { var n = src[k] ? Number(src[k].order) : NaN; if (isFinite(n) && n > mx) mx = n; }
    return mx + 1;
  };

  A.members = function (includeInactive) {
    var src = C.data.together_members || {}, out = [];
    for (var k in src) {
      var m = src[k]; if (!m) continue;
      var active = m.active !== false;
      if (!active && !includeInactive) continue;
      out.push(Object.assign({ id: k, active: active }, m));
    }
    out.sort(A.compareOrder);
    return out;
  };
  /* 출석률·통계 대상: 활성 부서원 중 장기결석 제외 */
  A.rosterMembers = function () { return A.members(false).filter(function (m) { return !A.isLongAbsent(m); }); };
  /* 장기결석 부서원: active 여부와 무관하게 longAbsent===true 이면 포함(라이브 데이터가 active:false+longAbsent:true 여도 표시) */
  A.longAbsentMembers = function () {
    var src = C.data.together_members || {}, out = [];
    for (var k in src) { var m = src[k]; if (m && m.longAbsent === true) out.push(Object.assign({ id: k, active: m.active !== false }, m)); }
    out.sort(A.compareOrder);
    return out;
  };
  A.memberName = function (id) { var m = (C.data.together_members || {})[id]; return m ? m.name : ''; };

  /* ---------------- 출석 데이터 ---------------- */
  A.attVal = function (date, session, memberId) {
    var v = ((((C.data.together_attendance || {})[date] || {})[session]) || {})[memberId];
    if (v === true || v === 'present') return 'present';
    if (v === 'late') return 'late';
    if (v === 'absent') return 'absent';
    return null;
  };
  A.sessionRecord = function (date, session) {
    var rec = (((C.data.together_attendance || {})[date] || {})[session]) || {};
    return rec && typeof rec === 'object' ? rec : {};
  };
  A.hasMarks = function (date, session) {
    if (!A.isDateKey(date)) return false;
    var rec = A.sessionRecord(date, session);
    for (var k in rec) { var v = rec[k]; if (v === true || v === 'late' || v === 'absent' || v === 'present') return true; }
    return false;
  };

  /* ---------------- 1223-15: 출석일 제외 (_excluded/<date>_<session>) ----------------
     together_attendance/_excluded/<date>_<session> = { excluded:true, reason, date, session, at, by }
     기존 together_attendance 하위 노드만 사용(새 Firebase 루트 없음).
     날짜 키(/^\d{4}-\d{2}-\d{2}$/)만 실제 출석 날짜로 취급해 _excluded 키를 오인하지 않는다. */
  A.EXCL_QUICK = ['동계 수련회', '추석 연휴', '교회 행사'];
  A.isDateKey = function (d) { return /^\d{4}-\d{2}-\d{2}$/.test(String(d || '')); };
  A.isSessionKey = function (k) { return k === 'wed' || k === 'sat' || k === 'sun'; };
  A.exclKey = function (date, session) { return String(date) + '_' + String(session); };
  A.exclPath = function (date, session) { return 'together_attendance/_excluded/' + A.exclKey(date, session); };
  A.excludedRoot = function () {
    var r = (C.data.together_attendance || {})._excluded;
    return (r && typeof r === 'object') ? r : {};
  };
  A.excludedInfo = function (date, session) {
    if (!A.isDateKey(date) || !A.isSessionKey(session)) return null;
    var rec = A.excludedRoot()[A.exclKey(date, session)];
    if (!rec || typeof rec !== 'object' || rec.excluded === false) return null;
    return { date: date, session: session, reason: String(rec.reason || ''), at: Number(rec.at) || 0, by: String(rec.by || '') };
  };
  A.isExcluded = function (date, session) { return !!A.excludedInfo(date, session); };
  A.excludedList = function (range, sessionFilter) {
    var root = A.excludedRoot(), out = [], order = A.SESSIONS.map(function (s) { return s.k; });
    for (var k in root) {
      var rec = root[k]; if (!rec || typeof rec !== 'object' || rec.excluded === false) continue;
      var date = A.isDateKey(rec.date) ? rec.date : (A.isDateKey(String(k).slice(0, 10)) ? String(k).slice(0, 10) : '');
      var sess = A.isSessionKey(rec.session) ? rec.session : String(k).split('_')[1];
      if (!A.isDateKey(date) || !A.isSessionKey(sess)) continue;
      if (range && (date < range.from || date > range.to)) continue;
      if (sessionFilter && sessionFilter !== 'all' && sess !== sessionFilter) continue;
      out.push({ date: date, session: sess, reason: String(rec.reason || ''), at: Number(rec.at) || 0, by: String(rec.by || '') });
    }
    out.sort(function (a, b) { return a.date.localeCompare(b.date) || (order.indexOf(a.session) - order.indexOf(b.session)); });
    return out;
  };
  A.setExcluded = async function (date, session, reason) {
    if (!C.auth.isOfficer()) { C.toast('출석일 제외 설정은 임원 이상만 할 수 있습니다.', 'info'); return false; }
    if (!A.isDateKey(date) || !A.isSessionKey(session)) return false;
    var r = String(reason == null ? '' : reason).trim().slice(0, 60);
    var me = C.auth.me() || {};
    try {
      await C.db.set(A.exclPath(date, session), { excluded: true, reason: r, date: date, session: session, at: Date.now(), by: me.key || '' });
      if (A.state) A.state.exclPanel = false;
      C.toast('출석일에서 제외했습니다.' + (r ? ' (사유: ' + r + ')' : ''), 'success');
      if (C.ui.tab === 'meeting' && C.ui.aView !== 'stats') A.render(C.$('app'));
      return true;
    } catch (e) { if (!e.code) C.toast(e.message || '오류', 'error'); return false; }
  };
  A.clearExcluded = async function (date, session) {
    if (!C.auth.isOfficer()) { C.toast('출석일 제외 해제는 임원 이상만 할 수 있습니다.', 'info'); return false; }
    if (!A.isDateKey(date) || !A.isSessionKey(session)) return false;
    try {
      await C.db.del(A.exclPath(date, session));
      /* 마지막 제외일이면 빈 _excluded 노드도 함께 정리 */
      var root = (C.data.together_attendance || {})._excluded;
      if (root && typeof root === 'object' && Object.keys(root).length === 0) await C.db.del('together_attendance/_excluded');
      C.toast('출석일 제외를 해제했습니다.', 'success');
      if (C.ui.tab === 'meeting' && C.ui.aView !== 'stats' && !(A.detail && A.detail.day)) A.render(C.$('app'));
      return true;
    } catch (e) { if (!e.code) C.toast(e.message || '오류', 'error'); return false; }
  };
  A.toggleExclPanel = function () {
    if (!C.auth.isOfficer()) { C.toast('출석일 제외 설정은 임원 이상만 할 수 있습니다.', 'info'); return; }
    A.state.exclPanel = !A.state.exclPanel;
    A.render(C.$('app'));
  };
  A.pickExclReason = function (q) {
    var el = C.$('attExclReason'); if (el) el.value = String(q || '');
    try {
      var chips = document.querySelectorAll('#attExclPanel [data-exclq]');
      for (var i = 0; i < chips.length; i++) chips[i].classList.toggle('active', chips[i].getAttribute('data-exclq') === String(q || ''));
    } catch (e) {}
  };
  A.saveExclFromCheck = function () {
    var el = C.$('attExclReason');
    A.normalizeCheck();
    return A.setExcluded(A.state.checkDate, A.state.checkSession, el ? el.value : '');
  };
  A.clearExcludedFromCheck = function () { return A.clearExcluded(A.state.checkDate, A.state.checkSession); };
  A.dayClearExcluded = function () {
    if (!A.detail || !A.detail.day) return false;
    return A.clearExcluded(A.detail.day.date, A.detail.day.session);
  };

  /* 지각·결석 사유 — 같은 세션 노드의 _reasons/<memberId> 에 저장 (출석 값과 충돌 없음) */
  A.attReason = function (date, session, memberId) {
    var rec = A.sessionRecord(date, session);
    var rs = rec && rec._reasons;
    if (!rs || typeof rs !== 'object') return '';
    var v = rs[memberId];
    if (typeof v === 'string') return v;
    return (v && typeof v === 'object' && v.reason) ? String(v.reason) : '';
  };

  /* ---------------- 화면 (출석부: 출석체크 / 출석 통계 · 개근상) ---------------- */
  A.setView = function (v) { C.ui.aView = v === 'stats' ? 'stats' : 'check'; if (C.ui.aView === 'check') A.relockDates(); C.saveRoute(); A.render(C.$('app')); };
  A.render = function (root) {
    if (!root) return;
    A.initState();
    A.normalizeCheck();
    var v = C.ui.aView === 'stats' ? 'stats' : 'check';
    var seg = '<div class="seg a-seg">' +
      '<button class="seg-btn' + (v === 'check' ? ' active' : '') + '" data-av="check" onclick="TG.attendance.setView(\'check\')">✅ 출석체크</button>' +
      '<button class="seg-btn' + (v === 'stats' ? ' active' : '') + '" data-av="stats" onclick="TG.attendance.setView(\'stats\')">📊 출석 통계</button>' +
      '</div>';
    var body = v === 'stats' ? A.renderStats() : A.renderCheck();
    root.innerHTML = '<div class="page" data-av="' + v + '">' + seg + body + '</div>';
  };

  /* 1225-54: 구원생일 M/D 표시 · 부서원별 심방 횟수(심방교제록 visit 기반, 매 렌더마다 계산) */
  A.birthMd = function (m) {
    var b = String((m && m.birth) || '').trim();
    if (!b) return '';
    var mt = b.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/);
    if (mt) return (+mt[2]) + '/' + (+mt[3]);
    return b;
  };
  /* 1225-96: ❤️ 심방 횟수는 실제로 작성된 심방교제록(together_fellowship · type==='visit')만 센다.
     1225-94에서 넣은 together_events(일정 폼 ❤️ 심방 부서원 체크) 합산은 제거 —
     일정은 계획일 뿐이라 체크만으로는 ❤️가 뜨지 않고, 심방교제록이 저장되면 그때 1회가 늘어난다.
     (일정 → 제목 괄호(b/s) → 심방교제록 대상자 자동 체크 흐름은 events.js·fellowship.js에서 그대로 유지) */
  A.visitCount = function (m) {
    if (!m) return 0;
    var target = A.displayName(m), plain = String(m.name || '').trim();
    var fel = (C.data && C.data.together_fellowship) || {};
    function hitName(s) { s = String(s || '').trim(); return !!s && (s === target || s === plain); }
    var n = 0, F = C.fellowship;
    for (var k in fel) {
      var e = fel[k]; if (!e || e.type !== 'visit') continue;
      /* 교제록 카드에 보이는 심방 대상자(F.visitPersonNames — 연결 일정에 체크된 부서원 폴백 포함) 기준 */
      var names = (F && F.visitPersonNames) ? F.visitPersonNames(e) : [];
      if (!names.length) names = (Array.isArray(e.people) ? e.people : []);
      if (!names.length && (typeof e.names === 'string' || typeof e.names2 === 'string')) {
        names = (String(e.names || '') + ' ' + String(e.names2 || '')).split(/[\s,，、;]+/);
      }
      if (names.some(hitName)) n++;
    }
    return n;
  };
  /* 출석체크 한 줄 (일반·장기결석 공통) — 이름 뒤 b/s 표시 */
  A.attRowHtml = function (m, isLong) {
    var st = A.state;
    var v = A.attVal(st.checkDate, st.checkSession, m.id);
    var locked = A.isCheckLocked();
    var dis = locked ? ' disabled aria-disabled="true"' : '';
    var btn = function (status, label, cls) {
      return '<button type="button" class="att-btn ' + cls + (v === status ? ' on' : '') + '" data-m="' + C.esc(m.id) + '" data-s="' + status + '"' + dis + ' onclick="TG.attendance.mark(this.getAttribute(\'data-m\'),this.getAttribute(\'data-s\'))">' + label + '</button>';
    };
    var reason = (v === 'late' || v === 'absent') ? A.attReason(st.checkDate, st.checkSession, m.id) : '';
    /* 1225-106: 잠긴 날짜(제외일 포함)에는 사유 입력칸·저장 버튼도 함께 비활성 */
    var reasonRow = (v === 'late' || v === 'absent') ? '<div class="att-reason-row" data-mid="' + C.esc(m.id) + '">' +
      '<input class="input att-reason" id="attReason_' + C.esc(m.id) + '" data-mid="' + C.esc(m.id) + '" type="text" maxlength="80" placeholder="사유 입력 (예: 야근, 감기, 개인 사정)" value="' + C.esc(reason) + '"' + dis + ' onblur="TG.attendance.saveReason(this.getAttribute(\'data-mid\'), this.value)" onkeydown="if(event.key===\'Enter\'){event.preventDefault();this.blur();}">' +
      '<button type="button" class="mini-btn att-reason-save" data-mid="' + C.esc(m.id) + '"' + dis + ' onclick="TG.attendance.saveReasonFromBtn(this.getAttribute(\'data-mid\'))">저장</button>' +
      '</div>' : '';
    var noteTxt = String(m.note || '').trim();
    var noteIco = noteTxt ? ' <span class="att-note-ico" title="참고사항: ' + C.esc(noteTxt) + '" aria-label="참고사항 있음">📝</span>' : '';
    /* 1225-54: 구원생일(🎂 M/D) · 심방 횟수(❤️ N회) — 값이 있을 때만 */
    var bMd = A.birthMd(m);
    var birthBadge = bMd ? ' <span class="att-badge att-birth" title="구원생일 ' + C.esc(m.birth) + '" aria-label="구원생일 ' + C.esc(bMd) + '">🎂 ' + C.esc(bMd) + '</span>' : '';
    var vc = A.visitCount(m);
    var visitBadge = vc ? ' <span class="att-badge att-visit" title="심방 ' + vc + '회" aria-label="심방 ' + vc + '회">❤️ ' + vc + '회</span>' : '';
    /* 1225-79: 구역 배지 */
    var dNameAtt = (C.events && C.events.normDistrict) ? C.events.normDistrict(m.district) : String(m.district || '').trim();
    var districtBadge = dNameAtt ? ' <span class="att-badge att-district" title="구역 ' + C.esc(dNameAtt) + '" aria-label="구역 ' + C.esc(dNameAtt) + '">🏘️ ' + C.esc(dNameAtt) + '</span>' : '';
    return '<div class="att-row' + (v ? ' marked' : '') + (isLong ? ' long-absent' : '') + '" data-mid="' + C.esc(m.id) + '">' +
      '<div class="att-name"><button type="button" class="att-name-open' + A.nameCls(m) + '" id="attName_' + C.esc(m.id) + '" data-mid="' + C.esc(m.id) + '" aria-label="' + C.esc(A.displayName(m)) + ' 참고사항 열기" onclick="TG.attendance.openMemberNote(\'' + C.esc(m.id) + '\')"><b>' + C.esc(A.displayName(m)) + '</b></button>' + noteIco +
      birthBadge + visitBadge + districtBadge +
      (m.role ? ' <span class="muted small">' + C.esc(m.role) + '</span>' : '') +
      (isLong ? ' <span class="pill la-badge">장기결석</span>' : '') +
      (isLong && m.longAbsentReason ? '<div class="la-reason">사유: ' + C.esc(m.longAbsentReason) + '</div>' : '') +
      (m.phone ? '<div class="muted small">' + C.esc(m.phone) + '</div>' : '') + '</div>' +
      '<div class="att-btns">' + btn('present', '출석', 'present') + btn('late', '지각', 'late') + btn('absent', '결석', 'absent') + '</div>' +
      '</div>' + reasonRow;
  };

  A.renderCheck = function () {
    var st = A.state;
    var can = C.auth.isOfficer();
    var lockKind = A.checkLockKind();
    var lockedNow = A.isCheckLocked();
    var members = A.rosterMembers();
    var longList = A.longAbsentMembers();
    var inactive = A.members(true).filter(function (m) { return m.active === false && !A.isLongAbsent(m); }).length;
    var counts = { present: 0, late: 0, absent: 0, none: 0 };
    members.forEach(function (m) {
      var v = A.attVal(st.checkDate, st.checkSession, m.id);
      if (v) counts[v]++; else counts.none++;
    });
    var sessBtns = A.SESSIONS.map(function (s) {
      var n = 0; var rec = A.sessionRecord(st.checkDate, s.k);
      for (var k in rec) { if (k === '_reasons') continue; if (rec[k]) n++; }
      return '<button type="button" class="seg-btn sess-btn' + (st.checkSession === s.k ? ' active' : '') + '" data-sess="' + s.k + '" onclick="TG.attendance.setCheckSession(\'' + s.k + '\')">' + s.name + (n ? ' <span class="sess-n">' + n + '</span>' : '') + '</button>';
    }).join('');

    var rows = members.length ? members.map(function (m) { return A.attRowHtml(m, false); }).join('') : '<div class="empty">등록된 부서원이 없습니다.<br>아래 <b>부서원 관리</b>에서 부서원을 먼저 추가해 주세요.</div>';
    var longHtml = longList.length ? '<div class="card att-list att-long" id="attLongAbsent">' +
      '<div class="att-long-title">장기결석 (' + longList.length + '명) <span class="muted small">출석률·통계에서 제외 · 해제하면 다시 포함</span></div>' +
      longList.map(function (m) { return A.attRowHtml(m, true); }).join('') +
      '</div>' : '';

    /* 1223-15: 출석일 제외 배너·토글·사유 입력칸 · 1223-16: 제외 버튼을 모임 버튼 줄 위로 이동 */
    var exclInfo = A.excludedInfo(st.checkDate, st.checkSession);
    /* 1225-106: 제외일 = 출석체크 잠김 — 별도 잠금 배너 없이 이 배너에 함께 안내한다(제외 설정/해제 버튼은 잠기지 않음) */
    var exclBanner = exclInfo ? '<div class="att-excl-banner" id="attExclBanner">🚫 출석일 제외됨' +
      (exclInfo.reason ? ' (사유: ' + C.esc(exclInfo.reason) + ')' : ' (사유 없음)') +
      '<span class="att-excl-lock"> · 🔒 출석체크 잠김 · ' + (can ? '제외를 해제하면 다시 열립니다' : '임원 이상이 제외를 해제하면 다시 열립니다') + '</span>' +
      '<span class="muted small"> · 출석률·개근상 계산에서 제외</span></div>' : '';
    var exclRow = '', exclPanel = '';
    if (can) {
      exclRow = '<div class="att-excl-row" id="attExclRow">' +
        '<button type="button" class="btn ghost small att-excl-toggle' + (exclInfo ? ' on' : '') + '" id="attExclToggleBtn" aria-expanded="' + (A.state.exclPanel ? 'true' : 'false') + '" aria-label="출석일 제외" onclick="TG.attendance.toggleExclPanel()"><span class="att-excl-full">🚫 출석일 제외</span><span class="att-excl-short">🚫 제외</span></button>' +
        (exclInfo ? '<button type="button" class="btn ghost small danger att-excl-clear" id="attExclClearBtn" aria-label="제외 해제" onclick="TG.attendance.clearExcludedFromCheck()">해제</button>' : '') +
        '</div>';
      if (A.state.exclPanel) {
        var curR = exclInfo ? exclInfo.reason : (A.state.exclReasonDraft || '');
        exclPanel = '<div class="att-excl-panel" id="attExclPanel">' +
          '<div class="chip-row att-excl-chips">' + A.EXCL_QUICK.map(function (q) {
            return '<button type="button" class="chip' + (curR === q ? ' active' : '') + '" data-exclq="' + C.esc(q) + '" onclick="TG.attendance.pickExclReason(\'' + C.esc(q) + '\')">' + C.esc(q) + '</button>';
          }).join('') + '</div>' +
          '<div class="field-with-btn"><input class="input" id="attExclReason" type="text" maxlength="60" placeholder="제외 사유 (예: 동계 수련회, 추석 연휴, 교회 행사)" value="' + C.esc(exclInfo ? exclInfo.reason : '') + '"><button type="button" class="btn primary small" id="attExclSaveBtn" onclick="TG.attendance.saveExclFromCheck()">저장</button></div>' +
          '<div class="muted small">제외한 날짜·모임은 출석률·개근상·통계 분모에서 빠집니다.</div>' +
          '</div>';
      }
    }
    /* 1223-18: 날짜+요일 한 덩어리 피커 · ◀ ▶ · 🚫 출석일 제외를 딱 한 줄(flex nowrap)로 통합 */
    var dowW = C.dow(st.checkDate);
    var dateRow = '<div class="att-date-row" id="attDateRow">' +
      '<button type="button" class="btn ghost small att-date-nav" id="attDatePrev" aria-label="이전 수·토·일" onclick="TG.attendance.stepCheckDate(-1)">◀</button>' +
      '<label class="att-date-pick" id="attDatePick" for="attDate">' +
        '<span class="att-date-txt" id="attDateText">' + st.checkDate + '</span>' +
        '<span class="att-dow-badge' + (dowW === 0 ? ' sun' : (dowW === 6 ? ' sat' : '')) + '" id="attDateDow">(' + C.DOW[dowW] + ')</span>' +
        '<input class="att-date-native" id="attDate" type="date" value="' + st.checkDate + '" aria-label="출석 날짜 선택" onchange="TG.attendance.setCheckDate(this.value)">' +
      '</label>' +
      '<button type="button" class="btn ghost small att-date-nav" id="attDateNext" aria-label="다음 수·토·일" onclick="TG.attendance.stepCheckDate(1)">▶</button>' +
      exclRow +
      '</div>';

    /* 1225-91: 날짜 잠금 배너 — 미래 날짜(자정 지나면 자동 해제) · 오래된 날짜(잠금 풀기 버튼) · 풀린 상태
       1225-106: 'excluded'(출석일 제외)는 위 #attExclBanner 에서 안내하므로 lockBanner 를 따로 띄우지 않는다 */
    var lockBanner = '';
    if (lockKind === 'future') {
      lockBanner = '<div class="att-lock-banner future" id="attLockBanner" role="status"><span class="att-lock-tx">🔒 <b>아직 오지 않은 날짜</b>입니다 — ' + C.esc(st.checkDate) + '가 되면 자정이 지나면 자동으로 체크할 수 있어요.</span></div>';
    } else if (lockKind === 'old') {
      lockBanner = '<div class="att-lock-banner old" id="attLockBanner" role="status"><span class="att-lock-tx">🔒 <b>하루 지난 날짜</b>라 잠겨 있습니다 — 수정하려면 잠금을 풀어 주세요.</span>' +
        (can ? '<button type="button" class="btn primary small att-unlock-btn" id="attUnlockBtn" onclick="TG.attendance.unlockDate()">🔒 잠금 풀기</button>' : '<span class="muted small">임원 이상만 풀 수 있습니다</span>') + '</div>';
    } else if (lockKind === 'unlocked') {
      lockBanner = '<div class="att-lock-banner unlocked" id="attLockBanner" role="status"><span class="att-lock-tx">🔓 잠금을 풀었습니다 — 이 날짜의 출석을 지금 수정할 수 있어요.</span>' +
        '<button type="button" class="btn ghost small att-relock-btn" id="attRelockBtn" onclick="TG.attendance.relockDate()">🔒 다시 잠그기</button></div>';
    }

    return '<div class="card att-top' + (lockedNow ? ' att-date-locked' : '') + '">' +
      '<div class="card-head"><div><div class="card-title">✅ 출석체크</div><div class="card-sub">' + C.fmtDay(st.checkDate) + ' · ' + A.session(st.checkSession).label + (lockedNow ? ' · 🔒 잠김' : '') + '</div></div>' +
      '<button type="button" class="btn ghost small" id="openMembersBtn" onclick="TG.attendance.openMembers()">👥 부서원 관리' + (inactive ? ' (' + inactive + ' 비활성)' : '') + '</button></div>' +
      '<div class="att-controls">' +
      dateRow +
      '</div>' +
      '<div class="seg sess-seg">' + sessBtns + '</div>' +
      lockBanner + exclPanel + exclBanner +
      '<div class="att-summary"><span class="pill ok">출석 ' + counts.present + '</span><span class="pill late">지각 ' + counts.late + '</span><span class="pill absent">결석 ' + counts.absent + '</span><span class="pill todo">미체크 ' + counts.none + '</span>' +
      '<div class="att-summary-acts"><button type="button" class="btn ghost small" id="copyAttBtn" onclick="TG.attendance.copyAttendanceStatus()">📋 카톡 복사</button>' +
      (can ? '<button type="button" class="btn ghost small" id="allPresentBtn"' + (lockedNow ? ' disabled aria-disabled="true"' : '') + ' onclick="TG.attendance.allPresent()">전체 출석</button>' +
        '<button type="button" class="btn ghost small" id="resetAttBtn"' + (lockedNow ? ' disabled aria-disabled="true"' : '') + ' onclick="TG.attendance.resetSession()">초기화</button>' : '<span class="muted small">🔒 임원 이상 체크 가능</span>') +
      '</div></div>' +
      '</div>' +
      '<div class="card att-list" id="attMainList">' + rows + '</div>' + longHtml +
      '<div class="foot-note">이름을 누르면 <b>부서원 정보·참고사항(메모)</b> 팝업이 열립니다 · 수정은 <b>수정하기</b>를 눌러 한 번에 저장합니다 · 이름 옆 버튼을 한 번 누르면 바로 저장됩니다 · 지각·결석을 누르면 사유 입력칸이 열리고 자동 저장됩니다 · 날짜를 바꾸면 요일에 맞는 모임(수·토·일)이 자동 선택됩니다 · 임원 이상은 <b>🚫 출석일 제외</b>로 수련회·연휴 등을 출석률 계산에서 뺄 수 있습니다 · <b>날짜 잠금</b>: 오늘(당일)만 바로 체크, 아직 오지 않은 날짜는 자정이 지나면 열리고, 하루 지난 날짜는 <b>🔒 잠금 풀기</b> 후 수정합니다</div>';
  };

  /* 1223-16: 날짜 ↔ 모임 버튼 양방향 호환
     - 날짜 변경: 수(3)→wed · 토(6)→sat · 일(0)→sun 이면 모임 버튼 자동 일치, 다른 요일이면 기존 모임 유지
     - 모임 버튼(수·토·일): 지금 날짜가 속한 주(월~일)의 해당 요일 날짜로 자동 이동 */
  A.setCheckDate = function (v) {
    if (!C.isYmd(v)) return;
    A.initState();
    A.state.checkDate = v;
    A.relockDates();
    var def = A.defaultSessionFor(v);
    if (def) { A.state.checkSession = def; }
    else {
      /* 1225-104: 비모임 요일(월·화·목·금)을 직접 골라도 모임 탭과 날짜가 어긋나 잠금이 풀리지 않게 직전 모임일로 보정 */
      var r = A.resolveMeetingDate(v);
      if (r) { A.state.checkDate = r.date; A.state.checkSession = r.session; }
    }
    A.normalizeCheck();
    if (C.saveRoute) C.saveRoute();
    A.render(C.$('app'));
  };
  A.SESSION_OFFSET = { wed: 2, sat: 5, sun: 6 };
  A.sessionDateInWeek = function (date, k) {
    if (A.SESSION_OFFSET[k] === undefined) return null;
    var base = C.isYmd(date) ? date : C.today();
    return C.addDays(C.weekStart(base), A.SESSION_OFFSET[k]);
  };
  A.setCheckSession = function (k) {
    if (A.SESSION_OFFSET[k] === undefined) return;
    A.initState();
    var target = A.sessionDateInWeek(A.state.checkDate, k);
    if (target) A.state.checkDate = target;
    A.state.checkSession = k;
    A.normalizeCheck();
    A.relockDates();
    if (C.saveRoute) C.saveRoute();
    A.render(C.$('app'));
  };
  /* ◀ ▶ : 직전/다음 수·토·일 날짜로 이동 + 요일에 맞는 모임 자동 전환 */
  A.stepCheckDate = function (dir) {
    var d = C.isYmd(A.state.checkDate) ? A.state.checkDate : C.today();
    var step = (Number(dir) < 0) ? -1 : 1;
    for (var i = 0; i < 7; i++) {
      d = C.addDays(d, step);
      var k = A.defaultSessionFor(d);
      if (k) { A.state.checkDate = d; A.state.checkSession = k; break; }
    }
    if (C.saveRoute) C.saveRoute();
    A.relockDates();
    A.render(C.$('app'));
  };
  /* 1225-104: 외부(홈·딥링크·미체크 행)에서 지정한 날짜·모임을 checkDate·checkSession에 반영하고 정합성 보정 */
  A.setCheckTarget = function (dateStr, session) {
    A.initState();
    var sk = (session === 'wed' || session === 'sat' || session === 'sun') ? session : '';
    if (C.isYmd(dateStr)) A.state.checkDate = dateStr;
    if (sk) {
      A.state.checkSession = sk;
      var t = A.sessionDateInWeek(A.state.checkDate, sk);
      if (t) A.state.checkDate = t;
    } else if (C.isYmd(dateStr)) {
      var r = A.resolveMeetingDate(dateStr);
      if (r) { A.state.checkDate = r.date; A.state.checkSession = r.session; }
    }
    return A.normalizeCheck();
  };
  /* 홈 등 외부에서 특정 날짜·모임(수/토/일) 출석체크로 바로 이동 */
  A.openDate = function (dateStr, session) {
    A.relockDates();
    A.setCheckTarget(dateStr, session);
    C.ui.aView = 'check';
    if (C.saveRoute) C.saveRoute();
    if (C.app && C.app.go) C.app.go('meeting');
    else A.render(C.$('app'));
  };
  /* 1225-85: 출석 통계의 미체크 행에서 해당 날짜·모임 출석체크 화면으로 바로 이동 */
  A.goToCheck = function (date, session) {
    A.relockDates();
    A.setCheckTarget(date, session);
    C.ui.aView = 'check';
    if (C.saveRoute) C.saveRoute();
    A.render(C.$('app'));
    try { window.scrollTo({ top: 0, behavior: 'smooth' }); }
    catch (e) { try { window.scrollTo(0, 0); } catch (e2) {} }
    return true;
  };

  A.mark = async function (memberId, status) {
    if (!C.auth.isOfficer()) { C.toast('출석체크는 임원 이상만 할 수 있습니다.', 'info'); return; }
    A.normalizeCheck();
    if (A.isCheckLocked()) { C.toast(A.lockToastText(), 'info'); return; }
    try {
      var st = A.state; var cur = A.attVal(st.checkDate, st.checkSession, memberId);
      var base = 'together_attendance/' + st.checkDate + '/' + st.checkSession;
      var sub = base + '/' + memberId;
      if (cur === status) await C.db.del(sub);
      else await C.db.set(sub, status === 'present' ? true : status);
      if (status === 'present' || cur === status) {
        var hasR = A.attReason(st.checkDate, st.checkSession, memberId);
        if (hasR) { try { await C.db.del(base + '/_reasons/' + memberId); } catch (e2) {} }
      }
      A.render(C.$('app'));
    } catch (e) { if (!e.code) C.toast(e.message || '오류', 'error'); }
  };
  A.saveReason = async function (memberId, value) {
    A.normalizeCheck();
    if (A.isCheckLocked()) { C.toast(A.lockToastText(), 'info'); return false; }
    try {
      var st = A.state; var v = A.attVal(st.checkDate, st.checkSession, memberId);
      if (v !== 'late' && v !== 'absent') return false;
      var reason = String(value == null ? '' : value).trim().slice(0, 80);
      var cur = A.attReason(st.checkDate, st.checkSession, memberId);
      if (reason === cur) return true;
      var sub = 'together_attendance/' + st.checkDate + '/' + st.checkSession + '/_reasons/' + memberId;
      if (!reason) { if (cur) await C.db.del(sub); return true; }
      await C.db.set(sub, reason);
      return true;
    } catch (e) { if (!e.code) C.toast(e.message || '오류', 'error'); return false; }
  };
  A.saveReasonFromBtn = function (memberId) {
    A.normalizeCheck();
    if (A.isCheckLocked()) { C.toast(A.lockToastText(), 'info'); return false; }
    var el = C.$('attReason_' + memberId);
    if (el) return A.saveReason(memberId, el.value);
  };
  A.allPresent = async function () {
    if (!C.auth.isOfficer()) { C.toast('출석체크는 임원 이상만 할 수 있습니다.', 'info'); return; }
    A.normalizeCheck();
    if (A.isCheckLocked()) { C.toast(A.lockToastText(), 'info'); return; }
    try {
      var st = A.state; var map = {};
      A.rosterMembers().forEach(function (m) { map[m.id] = true; });
      if (!Object.keys(map).length) { C.toast('부서원이 없습니다.', 'info'); return; }
      await C.db.set('together_attendance/' + st.checkDate + '/' + st.checkSession, map);
      C.toast('전체 출석으로 저장했습니다.', 'success');
      A.render(C.$('app'));
    } catch (e) { if (!e.code) C.toast(e.message || '오류', 'error'); }
  };
  /* 출석 전체 해제(초기화) — 그 날짜·모임의 체크 상태와 사유(_reasons)를 모두 비운다 */
  A.resetSession = function () {
    if (!C.auth.isOfficer()) { C.toast('출석체크는 임원 이상만 할 수 있습니다.', 'info'); return; }
    A.normalizeCheck();
    if (A.isCheckLocked()) { C.toast(A.lockToastText(), 'info'); return; }
    var st = A.state;
    C.confirmBox('이 날짜·모임의 출석 기록과 사유를 모두 초기화할까요? (' + C.fmtDay(st.checkDate) + ' · ' + A.session(st.checkSession).label + ')', async function () {
      try {
        await C.db.del('together_attendance/' + st.checkDate + '/' + st.checkSession);
        C.toast('출석 기록을 초기화했습니다.', 'success');
        A.render(C.$('app'));
      } catch (e) { if (!e.code) C.toast(e.message || '오류', 'error'); }
    });
  };

  /* 출석체크 현 상황을 카톡에 붙여넣을 텍스트로 만든다 (전화번호는 넣지 않음) */
  A.attendanceCopyText = function () {
    A.initState();
    A.normalizeCheck();
    var st = A.state;
    var groups = { present: [], late: [], absent: [], none: [] };
    A.rosterMembers().forEach(function (m) {
      var v = A.attVal(st.checkDate, st.checkSession, m.id) || 'none';
      var name = A.displayName(m);
      var reason = (v === 'late' || v === 'absent') ? A.attReason(st.checkDate, st.checkSession, m.id) : '';
      groups[v].push(name + (reason ? ' (' + reason + ')' : ''));
    });
    var line = function (icon, label, list) {
      return icon + ' ' + label + ' (' + list.length + '명)' + (list.length ? ': ' + list.join(', ') : '');
    };
    var lines = [
      '[동행부 출석 현황]',
      C.fmtDay(st.checkDate) + ' · ' + A.session(st.checkSession).label,
      '출석 ' + groups.present.length + '명 · 지각 ' + groups.late.length + '명 · 결석 ' + groups.absent.length + '명 · 미체크 ' + groups.none.length + '명'
    ];
    var exclInfo = A.excludedInfo(st.checkDate, st.checkSession);
    if (exclInfo) lines.push('🚫 출석일 제외' + (exclInfo.reason ? ' (사유: ' + exclInfo.reason + ')' : ''));
    lines.push('', line('✅', '출석', groups.present), line('⏰', '지각', groups.late), line('❌', '결석', groups.absent), line('⬜', '미체크', groups.none));
    var longList = A.longAbsentMembers();
    if (longList.length) {
      lines.push(line('🕊️', '장기결석', longList.map(function (m) {
        var v = A.attVal(st.checkDate, st.checkSession, m.id);
        return A.displayName(m) + (v ? ' (' + A.STATUS_LABEL[v] + ')' : '');
      })));
    }
    return lines.join('\n');
  };
  A.copyAttendanceStatus = function () {
    return A.copyPhone(A.attendanceCopyText()).then(function (ok) {
      if (ok) C.toast('출석 현황을 복사했어요! 카톡에 붙여넣어 주세요.', 'success');
      else C.toast('복사되지 않았어요. 다시 눌러 주세요.', 'info');
      return ok;
    });
  };

  /* ---------------- 1223-14: 부서원 이름 탭 → 참고사항(메모) 팝업 시트 ----------------
     저장: together_members/<memberId>/note (문자열, 빈 문자열이면 경로 삭제) · 임원 이상만 작성, 일반 부서원은 열람 전용 */
  A._noteMemberId = null;
  A.memberEditCtx = null;
  A._releaseMemberLock = function (id) {
    if (!C.editGuard) return;
    if (id) { try { C.editGuard.release('member:' + id); } catch (e) {} }
    else if (A.memberEditCtx && A.memberEditCtx.ref) { try { C.editGuard.release(A.memberEditCtx.ref); } catch (e) {} }
    A.memberEditCtx = null;
  };
  A.memberSummaryHtml = function (m) {
    var type = A.duesTypeOf(m);
    var status = A.isLongAbsent(m) ? ('장기결석' + (m.longAbsentReason ? ' · ' + m.longAbsentReason : '')) : (m.active === false ? '비활성' : '활성');
    /* 1225-79: 구역 */
    var dName = (C.events && C.events.normDistrict) ? C.events.normDistrict(m.district) : String(m.district || '').trim();
    return '<div class="member-summary" id="memberSummary">' +
      '<div><span class="ms-k">이름</span><span class="ms-v">' + C.esc(A.displayName(m)) + '</span></div>' +
      '<div><span class="ms-k">구역</span><span class="ms-v" id="memberSummaryDistrict">' + (dName ? C.esc(dName) : '—') + '</span></div>' +
      '<div><span class="ms-k">직분 / 기수</span><span class="ms-v">' + C.esc(m.role || '—') + '</span></div>' +
      '<div><span class="ms-k">연락처</span><span class="ms-v">' + C.esc(m.phone || '—') + '</span></div>' +
      '<div><span class="ms-k">구원생일</span><span class="ms-v">' + C.esc(m.birth ? A.birthMd(m) : '—') + '</span></div>' +
      '<div><span class="ms-k">회비 신분</span><span class="ms-v">' + C.esc(A.duesTypeLabel(type)) + '</span></div>' +
      '<div><span class="ms-k">상태</span><span class="ms-v">' + C.esc(status) + '</span></div>' +
      '</div>';
  };
  /* 1225-79: 부서원 정보 창 — 그 부서원의 구역모임 일정(다가오는 일정 우선 · 최근 지난 일정 포함) · 탭하면 일정 카드로 이동 */
  A.memberDistrictEventsHtml = function (m) {
    var E = C.events;
    if (!E || !E.districtEvents) return '';
    var d = E.normDistrict(m && m.district);
    if (!d) return '<div class="member-district-evs" id="memberDistrictEvents" data-district=""><div class="mdev-head"><span class="mdev-tag">🏘️ 구역모임 일정</span></div><div class="foot-note">구역이 지정되지 않아 구역모임 일정이 없습니다. 수정하기에서 구역을 지정해 주세요.</div></div>';
    var res = E.districtEvents(d);
    var today = C.today();
    var up = res.upcoming.slice(0, 5), past = res.past.slice(0, 3);
    var rows = up.concat(past).map(function (it) {
      var ev = it.ev, dv = it.dv, sb = E.statusBadge(dv, today);
      var en = E.endsOn(dv);
      var dateTxt = C.fmtShort(dv.start) + (en && en !== dv.start ? ' ~ ' + C.fmtShort(en) : '');
      return '<button type="button" class="mdev-item' + (sb && sb.cls === 'past' ? ' past' : '') + '" id="memberDistrictEv_' + C.esc(ev.id) + '" data-eid="' + C.esc(ev.id) + '" onclick="TG.events.openCardFromAnywhere(\'' + E.jsq(ev.id) + '\')">' +
        '<span class="mdev-date">📅 ' + C.esc(dateTxt) + (dv.time ? ' · ' + C.esc(dv.time) : '') + '</span>' +
        '<span class="mdev-title">' + C.esc(E.displayTitle(ev)) + '</span>' +
        (sb ? '<span class="mdev-badge ' + sb.cls + '">' + C.esc(sb.text) + '</span>' : '') +
        '</button>';
    }).join('');
    return '<div class="member-district-evs" id="memberDistrictEvents" data-district="' + C.esc(d) + '">' +
      '<div class="mdev-head"><span class="mdev-tag">🏘️ ' + C.esc(d) + ' 구역모임</span><span class="mdev-count">다가오는 ' + res.upcoming.length + '건' + (res.past.length ? ' · 지난 ' + res.past.length + '건' : '') + '</span></div>' +
      (rows || '<div class="foot-note">등록된 ' + C.esc(d) + ' 구역모임 일정이 아직 없습니다.</div>') +
      '</div>';
  };
  A._memberContactHtml = function (m) {
    var pd = A.phoneDigits(m.phone);
    return pd ? '<div class="member-note-contact" id="memberNoteContact">' +
      '<a class="mini-btn contact-btn" data-contact="call" href="tel:' + pd + '" aria-label="' + C.esc(A.displayName(m)) + ' 전화 걸기">📞 전화</a>' +
      '<a class="mini-btn contact-btn" data-contact="sms" href="sms:' + pd + '" aria-label="' + C.esc(A.displayName(m)) + ' 문자 보내기">💬 문자</a>' +
      '</div>' : '';
  };
  /* 1225-73: 부서원 정보/메모는 먼저 읽기 전용으로 열고, 수정하기 → 한 창에서 정보+메모를 함께 수정한다. */
  A.openMemberNote = function (id) {
    var m = (C.data.together_members || {})[id]; if (!m) return;
    A._noteMemberId = id;
    var can = C.auth.isOfficer();
    var type = A.duesTypeOf(m);
    var note = String(m.note || '');
    var body = '<div id="memberNoteModal" class="member-note" data-mid="' + C.esc(id) + '">' +
      '<div class="member-note-top"><b class="mn-name" id="memberNoteName">' + C.esc(A.displayName(m)) + '</b>' +
      ' <span class="dues-chip dues-' + type + '" id="memberNoteType" data-dues-type="' + type + '">' + C.esc(A.duesTypeLabel(type)) + '</span></div>' +
      A._memberContactHtml(m) +
      A.memberSummaryHtml(m) +
      A.memberDistrictEventsHtml(m) +
      '<label class="flabel">참고사항 / 메모</label>' +
      '<div class="member-note-ro" id="memberNoteReadonly">' + (note ? C.esc(note) : '') + '</div>' +
      '<div class="member-note-actions">' +
        (can ? '<button type="button" class="btn primary small" id="memberNoteEditBtn" data-eg-ref="member:' + C.esc(id) + '" data-eg-label="수정하기">수정하기</button>' : '') +
        '<button type="button" class="btn ghost small" id="memberNoteCloseBtn" onclick="TG.closeModal()">닫기</button>' +
      '</div>' +
      (can ? '' : '<div class="muted small">🔒 부서원 정보·메모 수정은 임원 이상만 할 수 있습니다.</div>') +
      '<div class="member-note-msg" id="memberNoteMsg"></div>' +
      '</div>';
    C.modal('📝 ' + A.displayName(m) + ' 부서원 정보', body, { onClose: function () { A._releaseMemberLock(id); A._noteMemberId = null; } });
    var eb = C.$('memberNoteEditBtn');
    if (eb) eb.setAttribute('onclick', 'TG.attendance.startEditMember(\'' + String(id).replace(/'/g, "\\'") + '\',\'note\')');
    if (C.editGuard) C.editGuard.scan(C.$('modalRoot'));
  };
  A._setNoteMsg = function (txt) {
    var el = C.$('memberNoteMsg'); if (el) el.textContent = txt || '';
  };
  /* 0ms 낙관적 저장 — 빈 문자열이면 경로 삭제 */
  A.saveMemberNote = function (id, value) {
    id = id || A._noteMemberId;
    if (!C.auth.isOfficer()) { C.toast('참고사항 작성·수정은 임원 이상만 할 수 있습니다.', 'info'); return false; }
    if (!A.memberEditCtx || A.memberEditCtx.id !== id) { C.toast('먼저 수정하기를 눌러 주세요.', 'info'); return false; }
    var m = (C.data.together_members || {})[id]; if (!m) return false;
    var text = String(value == null ? '' : value).trim().slice(0, 300);
    var cur = String(m.note || '');
    if (text === cur) { A._setNoteMsg(text ? '저장됨 ✓' : ''); return true; }
    try {
      var p = text ? C.db.set('together_members/' + id + '/note', text) : C.db.del('together_members/' + id + '/note');
      if (p && p.catch) p.catch(function () {});
      A._setNoteMsg(text ? '저장됨 ✓' : '지워짐');
      return true;
    } catch (e) { if (!e.code) C.toast(e.message || '오류', 'error'); return false; }
  };
  A.saveMemberNoteBtn = function () {
    var el = C.$('memberNoteInput'); if (!el || !A._noteMemberId) return;
    A.saveMemberNote(A._noteMemberId, el.value);
  };
  A.clearMemberNoteBtn = function () {
    if (!A._noteMemberId) return;
    var el = C.$('memberNoteInput'); if (el) el.value = '';
    A.saveMemberNote(A._noteMemberId, '');
  };

  /* ---------------- 부서원 관리 모달 ---------------- */
  A.openMembers = function () {
    A.initState();
    var can = C.auth.isOfficer();
    /* 1225-53: 저장 전 임시 순서가 있으면 그 순서로 보여 준다 */
    A._normPendingOrder();
    var dirty = A.hasPendingOrder();
    var all = A.orderedMembers(true);
    var laN = all.filter(A.isLongAbsent).length;
    var activeN = all.filter(function (m) { return m.active !== false && !A.isLongAbsent(m); }).length;
    /* 1225-79: 구역 필터 — 전체 + 부서원이 가진 구역(동적) + 미지정 */
    var normD = function (m) { return (C.events && C.events.normDistrict) ? C.events.normDistrict(m && m.district) : String((m && m.district) || '').trim(); };
    var distCounts = {}, noDist = 0;
    all.forEach(function (m) { var d = normD(m); if (d) distCounts[d] = (distCounts[d] || 0) + 1; else noDist++; });
    var distKeys = Object.keys(distCounts).sort(function (a, b) { return (parseInt(a, 10) || 0) - (parseInt(b, 10) || 0) || a.localeCompare(b, 'ko'); });
    var curFilter = A._memberDistrictFilter || 'all';
    if (curFilter !== 'all' && curFilter !== 'none' && !distCounts[curFilter]) curFilter = 'all';
    A._memberDistrictFilter = curFilter;
    var shown = all.filter(function (m) {
      if (curFilter === 'all') return true;
      var d = normD(m);
      if (curFilter === 'none') return !d;
      return d === curFilter;
    });
    var distChips = '<div class="chip-row member-district-filter" id="memberDistrictFilter">' +
      '<button type="button" class="chip' + (curFilter === 'all' ? ' active' : '') + '" data-district="all" aria-pressed="' + (curFilter === 'all') + '" onclick="TG.attendance.setMemberDistrictFilter(\'all\')">전체 ' + all.length + '</button>' +
      distKeys.map(function (d) {
        return '<button type="button" class="chip' + (curFilter === d ? ' active' : '') + '" data-district="' + C.esc(d) + '" aria-pressed="' + (curFilter === d) + '" onclick="TG.attendance.setMemberDistrictFilter(\'' + C.esc(d) + '\')">' + C.esc(d) + ' <span class="mdf-n">' + distCounts[d] + '</span></button>';
      }).join('') +
      (noDist ? '<button type="button" class="chip' + (curFilter === 'none' ? ' active' : '') + '" data-district="none" aria-pressed="' + (curFilter === 'none') + '" onclick="TG.attendance.setMemberDistrictFilter(\'none\')">미지정 ' + noDist + '</button>' : '') +
      '</div>';
    var rows = shown.length ? shown.map(function (m) {
      var la = A.isLongAbsent(m);
      var pd = A.phoneDigits(m.phone);
      var dName = normD(m);
      var contact = pd ? '<div class="member-contact" data-mid="' + C.esc(m.id) + '">' +
        '<a class="mini-btn contact-btn contact-call" data-contact="call" href="tel:' + pd + '" aria-label="' + C.esc(A.displayName(m)) + ' 전화 걸기">📞 전화</a>' +
        '<a class="mini-btn contact-btn contact-sms" data-contact="sms" href="sms:' + pd + '" aria-label="' + C.esc(A.displayName(m)) + ' 문자 보내기">💬 문자</a>' +
        '</div>' : '';
      return '<div class="member-row' + (la ? ' long-absent' : '') + '" data-mid="' + C.esc(m.id) + '">' +
        (can ? '<span class="drag-handle" title="끌어서 순서 변경" aria-label="순서 변경 손잡이" data-drag="' + C.esc(m.id) + '">≡</span>' : '') +
        '<div class="member-main"><b>' + C.esc(A.displayName(m)) + '</b> ' + (m.role ? '<span class="muted small">' + C.esc(m.role) + '</span>' : '') +
        ' <span class="dues-chip dues-' + A.duesTypeOf(m) + '" data-dues-type="' + A.duesTypeOf(m) + '">' + A.duesTypeLabel(A.duesTypeOf(m)) + '</span>' +
        (dName ? ' <span class="district-badge" data-district="' + C.esc(dName) + '" title="구역 ' + C.esc(dName) + '">🏘️ ' + C.esc(dName) + '</span>' : '') +
        (A.duesRecentSince(m) ? ' <span class="muted small dues-since">' + C.esc(A.duesRecentSince(m)) + '부터</span>' : '') +
        (la ? ' <span class="pill la-badge">장기결석</span>' : '') + (m.active ? '' : ' <span class="pill todo">비활성</span>') +
        (la && m.longAbsentReason ? '<div class="la-reason">사유: ' + C.esc(m.longAbsentReason) + '</div>' : '') +
        '<div class="muted small">' + [m.phone, m.birth ? '🎂 구원생일 ' + A.birthMd(m) : '', m.note ? '📝 ' + m.note : ''].filter(Boolean).map(C.esc).join(' · ') + '</div>' +
        contact + '</div>' +
        '<div class="entry-acts"><button type="button" class="mini-btn" id="memberInfoBtn_' + C.esc(m.id) + '" onclick="TG.attendance.openMemberInfo(\'' + C.esc(m.id) + '\')">상세</button>' +
        (can ? '<button type="button" class="mini-btn' + (la ? ' ok' : '') + '" data-la-toggle="' + C.esc(m.id) + '" onclick="TG.attendance.toggleLongAbsent(\'' + C.esc(m.id) + '\')">' + (la ? '장기결석 해제' : '장기결석') + '</button>' : '') +
        '<button type="button" class="mini-btn ' + (m.active ? '' : 'ok') + '" onclick="TG.attendance.toggleMember(\'' + C.esc(m.id) + '\')">' + (m.active ? '⏸ 비활성' : '▶ 활성') + '</button>' +
        '<button type="button" class="mini-btn danger" onclick="TG.attendance.deleteMember(\'' + C.esc(m.id) + '\')">🗑</button></div></div>';
    }).join('') : ('<div class="empty">' + (all.length ? '이 구역에 해당하는 부서원이 없습니다.' : '등록된 부서원이 없습니다.') + '</div>');
    var html = '<div class="member-tools"><button type="button" class="btn primary small" id="addMemberBtn" onclick="TG.attendance.openMemberForm()">➕ 부서원 추가</button>' +
      '<span class="muted small">총 ' + all.length + '명 · 출석 대상 ' + activeN + '명' + (laN ? ' · 장기결석 ' + laN + '명' : '') + '</span></div>' +
      distChips +
      /* 1225-53: 순서를 옮기는 동안에는 저장하지 않고, 바뀐 순서가 있을 때만 이 저장 바가 보인다 */
      '<div class="member-order-bar" id="memberOrderBar" role="status"' + (dirty ? '' : ' hidden') + '>' +
        '<span class="mob-msg">↕ 변경된 순서가 있어요</span>' +
        '<span class="mob-acts">' +
          '<button type="button" class="btn small ghost" id="memberOrderCancel" onclick="TG.attendance.cancelOrder()">취소</button>' +
          '<button type="button" class="btn small primary" id="memberOrderSave" onclick="TG.attendance.saveOrder()">순서 저장</button>' +
        '</span>' +
      '</div>' +
      '<div class="member-list" id="memberList">' + rows + '</div>' +
      '<div class="foot-note">≡ 손잡이를 위아래로 끌어 순서를 바꾸고, 다 옮긴 뒤 「순서 저장」을 누르면 한 번에 저장됩니다 · 장기결석은 출석률·통계·개근상에서 제외되고, 해제하면 다시 포함됩니다 · 비활성은 모든 목록에서 제외됩니다(기존 출석 기록은 보존).</div>';
    C.modal('👥 부서원 관리', html, { wide: true });
    A.bindMemberDrag();
  };
  /* 1225-79: 부서원 관리 목록 구역 필터 */
  A._memberDistrictFilter = 'all';
  A.setMemberDistrictFilter = function (d) {
    A._memberDistrictFilter = String(d == null || d === '' ? 'all' : d);
    A.openMembers();
  };

  /* ---------------- 1225-53: 부서원 순서 — 드래그 중에는 로컬 임시 순서만, 「순서 저장」 때 한 번에 저장 ---------------- */
  A._pendingOrder = null;   /* 저장 전 임시 순서(부서원 id 배열) — 저장/취소 전까지 유지 */
  A.savedOrderIds = function () {
    return A.members(true).map(function (m) { return m.id; });
  };
  A.sameOrder = function (a, b) {
    if (!Array.isArray(a) || !Array.isArray(b) || a.length !== b.length) return false;
    for (var i = 0; i < a.length; i++) { if (a[i] !== b[i]) return false; }
    return true;
  };
  A.hasPendingOrder = function () {
    return Array.isArray(A._pendingOrder) && A._pendingOrder.length > 0 && !A.sameOrder(A._pendingOrder, A.savedOrderIds());
  };
  /* 저장된 순서 + 임시 순서를 합쳐 현재 목록(모든 부서원 포함)을 임시 순서대로 정렬 */
  A.orderedMembers = function (includeInactive) {
    var all = A.members(includeInactive !== false);
    if (!Array.isArray(A._pendingOrder) || !A._pendingOrder.length) return all;
    var rank = {}; A._pendingOrder.forEach(function (id, i) { rank[id] = i; });
    return all.slice().sort(function (a, b) {
      var ra = rank[a.id] == null ? Infinity : rank[a.id], rb = rank[b.id] == null ? Infinity : rank[b.id];
      if (ra !== rb) return ra - rb;
      return A.compareOrder(a, b);
    });
  };
  /* 임시 순서를 실제 부서원 id 목록에 맞춘다(삭제된 id 제거 · 새 부서원은 끝에) — 저장된 순서와 같아지면 비운다 */
  A._normPendingOrder = function () {
    if (!Array.isArray(A._pendingOrder) || !A._pendingOrder.length) { A._pendingOrder = null; return null; }
    var saved = A.savedOrderIds(), has = {};
    saved.forEach(function (id) { has[id] = 1; });
    var seen = {}, out = [];
    A._pendingOrder.forEach(function (id) { if (has[id] && !seen[id]) { seen[id] = 1; out.push(id); } });
    saved.forEach(function (id) { if (!seen[id]) { seen[id] = 1; out.push(id); } });
    A._pendingOrder = A.sameOrder(out, saved) ? null : out;
    return A._pendingOrder;
  };
  /* 드래그로 순서를 바꿨을 때: Firebase 쓰기 없이 임시 순서만 기억 */
  A.stageOrder = function (ids) {
    if (!C.auth.isOfficer()) return false;
    var saved = A.savedOrderIds();
    var list = (ids || []).filter(function (id, i, arr) { return id && arr.indexOf(id) === i; });
    A._pendingOrder = A.sameOrder(list, saved) ? null : list;
    A.refreshOrderBar();
    return !!A._pendingOrder;
  };
  A.refreshOrderBar = function () {
    var bar = C.$('memberOrderBar'); if (!bar) return;
    var dirty = A.hasPendingOrder();
    bar.hidden = !dirty;
    var rows = document.querySelectorAll ? document.querySelectorAll('#memberList .member-row') : [];
    Array.prototype.forEach.call(rows, function (r) { r.classList.toggle('order-pending', dirty); });
  };
  A.cancelOrder = function () {
    if (!A._pendingOrder) return false;
    A._pendingOrder = null;
    A.openMembers();
    C.toast('원래 순서로 되돌렸어요.', 'info');
    return true;
  };
  A.saveOrder = async function () {
    if (!A._pendingOrder) return 0;
    var ids = A._pendingOrder.slice();
    try {
      var n = await A.applyOrder(ids);
      A._pendingOrder = null;
      if (n) C.toast('부서원 순서를 저장했습니다.', 'success');
      A.openMembers();
      if (C.ui.tab === 'meeting') A.render(C.$('app'));
      return n;
    } catch (e) { return 0; }
  };
  A.memberRowIds = function (list) {
    var rows = list ? list.querySelectorAll('.member-row') : [];
    var ids = [];
    for (var i = 0; i < rows.length; i++) { var id = rows[i].getAttribute('data-mid'); if (id) ids.push(id); }
    return ids;
  };
  /* 여러 부서원의 order 를 한 번의 multi-path PATCH(단일 요청)로 일괄 저장한다 */
  A.applyOrder = async function (ids) {
    if (!C.auth.isOfficer()) { C.toast('부서원 관리는 임원 이상만 할 수 있습니다.', 'info'); return 0; }
    var src = C.data.together_members || {}, patch = {}, changed = 0, now = Date.now();
    for (var i = 0; i < (ids || []).length; i++) {
      var id = ids[i], m = src[id]; if (!m) continue;
      var next = i + 1;
      /* 1225-55 긴급: PATCH는 얕게 덮어쓴다 → 'id/필드' 평탄한 multi-path 키로 보낸다(부서원 기존 필드 보존) */
      if (Number(m.order) !== next) { patch[id + '/order'] = next; patch[id + '/updatedAt'] = now; changed++; }
    }
    if (!changed) return 0;
    await C.db.patch('together_members', patch);
    return changed;
  };
  A.bindMemberDrag = function () {
    var list = C.$('memberList'); if (!list) return;
    var handles = list.querySelectorAll('.drag-handle');
    for (var i = 0; i < handles.length; i++) {
      (function (h) {
        if (h._tgDrag) return;
        h._tgDrag = true;
        h.addEventListener('pointerdown', function (ev) { A.dragStart(ev, h); });
      })(handles[i]);
    }
  };
  A.dragStart = function (ev, handle) {
    if (!C.auth.isOfficer()) return;
    var list = C.$('memberList'); if (!list) return;
    var row = handle && handle.closest ? handle.closest('.member-row') : null;
    if (!row || !list.contains(row)) return;
    try { ev.preventDefault(); } catch (e) {}
    try { if (handle.setPointerCapture && ev.pointerId != null) handle.setPointerCapture(ev.pointerId); } catch (e) {}
    var startY = Number(ev.clientY) || 0, started = false;
    var startIds = A.memberRowIds(list).join(',');
    row.classList.add('drag-lift');
    function onMove(e) {
      var y = Number(e.clientY) || 0;
      if (!started && Math.abs(y - startY) < 4) return;
      if (!started) { started = true; row.classList.add('dragging'); list.classList.add('drag-active'); }
      try { e.preventDefault(); } catch (err) {}
      var rows = Array.prototype.slice.call(list.querySelectorAll('.member-row'));
      var target = null;
      for (var i = 0; i < rows.length; i++) {
        if (rows[i] === row) continue;
        var r = rows[i].getBoundingClientRect();
        var mid = r.top + r.height / 2;
        if (y < mid) { target = rows[i]; break; }
      }
      if (target) { if (row.nextElementSibling !== target) list.insertBefore(row, target); }
      else { if (list.lastElementChild !== row) list.appendChild(row); }
    }
    function onEnd() {
      document.removeEventListener('pointermove', onMove, false);
      document.removeEventListener('pointerup', onEnd, false);
      document.removeEventListener('pointercancel', onEnd, false);
      row.classList.remove('drag-lift'); row.classList.remove('dragging'); list.classList.remove('drag-active');
      var endIds = A.memberRowIds(list);
      if (started && endIds.join(',') !== startIds) {
        /* 1225-53: 순서만 바꿈 → Firebase 에 쓰지 않고 임시 순서로 기억(저장 바 표시). 다 옮긴 뒤 「순서 저장」을 눌러야 저장된다 */
        A.stageOrder(endIds);
      }
    }
    document.addEventListener('pointermove', onMove, { passive: false });
    document.addEventListener('pointerup', onEnd, false);
    document.addEventListener('pointercancel', onEnd, false);
  };

  A.openMemberForm = function (id, opts) {
    if (!C.auth.isOfficer()) { C.toast('부서원 관리는 임원 이상만 할 수 있습니다.', 'info'); return; }
    opts = opts || {};
    if (!id) { A._renderMemberEditForm(null, opts); return; }
    var m = (C.data.together_members || {})[id]; if (!m) { C.toast('부서원을 찾을 수 없습니다.', 'error'); return; }
    if (opts.readOnly) { A._renderMemberReadOnly(id, opts); return; }
    A._renderMemberEditForm(id, opts);
  };
  /* 1225-74: 부서원 관리 「상세」 → 읽기 전용 부서원 정보 창. (출석 상세 달력용 openMemberDetail 과 이름을 분리해 중복 정의로 덮어쓰이지 않게 한다) */
  A.openMemberInfo = function (id) { A.openMemberForm(id, { readOnly: true }); };
  A._renderMemberReadOnly = function (id, opts) {
    var m = (C.data.together_members || {})[id]; if (!m) return;
    var can = C.auth.isOfficer();
    var type = A.duesTypeOf(m);
    var note = String(m.note || '');
    var body = '<div id="memberDetailModal" class="member-note" data-mid="' + C.esc(id) + '">' +
      '<div class="member-note-top"><b class="mn-name" id="memberDetailName">' + C.esc(A.displayName(m)) + '</b>' +
      ' <span class="dues-chip dues-' + type + '" id="memberDetailType" data-dues-type="' + type + '">' + C.esc(A.duesTypeLabel(type)) + '</span></div>' +
      A._memberContactHtml(m) + A.memberSummaryHtml(m) +
      A.memberDistrictEventsHtml(m) +
      '<label class="flabel">참고사항 / 메모</label>' +
      '<div class="member-note-ro" id="memberDetailNote">' + (note ? C.esc(note) : '') + '</div>' +
      '<div class="member-note-actions">' +
        (can ? '<button type="button" class="btn primary small" id="memberDetailEditBtn" data-eg-ref="member:' + C.esc(id) + '" data-eg-label="수정하기">수정하기</button>' : '') +
        '<button type="button" class="btn ghost small" onclick="TG.attendance.openMembers()">← 목록으로</button>' +
        '<button type="button" class="btn ghost small" onclick="TG.closeModal()">닫기</button>' +
      '</div>' +
      (can ? '' : '<div class="muted small">🔒 부서원 정보·메모 수정은 임원 이상만 할 수 있습니다.</div>') +
      '<div class="member-note-msg" id="memberNoteMsg"></div>' +
      '</div>';
    C.modal('👤 ' + A.displayName(m) + ' 부서원 정보', body, { wide: true, onClose: function () { A._releaseMemberLock(id); } });
    var eb = C.$('memberDetailEditBtn');
    if (eb) eb.setAttribute('onclick', 'TG.attendance.startEditMember(\'' + String(id).replace(/'/g, "\\'") + '\',\'detail\')');
    if (C.editGuard) C.editGuard.scan(C.$('modalRoot'));
  };
  A._applyLockedMemberForm = function (ref, lock) {
    if (typeof document === 'undefined' || !document.querySelector) return;
    var box = document.querySelector('#modalRoot .modal-box'); if (!box) return;
    var body = box.querySelector('.modal-body');
    if (body && !C.$('egLockBanner')) {
      var b = document.createElement('div'); b.id = 'egLockBanner'; b.className = 'eg-lock-banner';
      b.textContent = C.editGuard.lockLabel(lock || { by: '다른 사용자' });
      body.insertBefore(b, body.firstChild);
    }
    Array.prototype.forEach.call(box.querySelectorAll('input, textarea, select, button'), function (el) {
      if (el.classList.contains('modal-x') || el.id === 'mfCancelBtn') return;
      el.disabled = true;
    });
    var sb = C.$('mfSaveBtn'); if (sb) sb.disabled = true;
  };
  A.startEditMember = async function (id, from) {
    if (!C.auth.isOfficer()) { C.toast('부서원 관리는 임원 이상만 할 수 있습니다.', 'info'); return false; }
    var m = (C.data.together_members || {})[id]; if (!m) { C.toast('부서원을 찾을 수 없습니다.', 'error'); return false; }
    var ref = 'member:' + id;
    var res = C.editGuard.isHeld(ref) ? { ok: true } : await C.editGuard.acquire(ref, { baseUpdatedAt: Number(m.updatedAt || 0) });
    if (!res || !res.ok) {
      if (res && res.lock) { C.editGuard.markLocked(ref, res.lock); C.toast(C.editGuard.lockLabel(res.lock), 'info'); }
      else C.toast('수정 잠금을 얻지 못했습니다. 잠시 후 다시 시도해 주세요.', 'error');
      return false;
    }
    A.memberEditCtx = { id: id, ref: ref, baseUpdatedAt: Number(m.updatedAt || 0), from: from || 'detail', prevRecord: C.clone(m) };
    A._renderMemberEditForm(id, { from: from || 'detail' });
    return true;
  };
  A.cancelMemberEdit = function () {
    var ctx = A.memberEditCtx;
    if (!ctx) { try { C.closeModal(); } catch (e) {} return; }
    var id = ctx.id, from = ctx.from;
    A._releaseMemberLock(id);
    if (from === 'note') A.openMemberNote(id);
    else if (from === 'detail') A.openMemberInfo(id);
    else A.openMembers();
  };
  A._renderMemberEditForm = function (id, opts) {
    opts = opts || {};
    var m = id ? (C.data.together_members || {})[id] : null;
    var users = C.data.together_users || {};
    var userOpts = '<option value="">— 연결 안 함 —</option>';
    for (var k in users) {
      var u = users[k]; if (!u || u.deletedAt || u.status === 'pending') continue;
      userOpts += '<option value="' + C.esc(k) + '"' + (m && m.userKey === k ? ' selected' : '') + '>' + C.esc((u.name || u.id) + ' (' + (u.id || '') + ')') + '</option>';
    }
    var g = m && m.gender ? m.gender : '';
    var la = !!(m && m.longAbsent === true);
    var dtCur = m ? A.duesTypeOf(m) : 'worker';
    var dtHist = m ? A.duesHistory(m) : [];
    A._mfDuesOrig = m ? A.duesTypeOf(m) : null;
    var dtEffShow = !m;
    if (id && (!A.memberEditCtx || A.memberEditCtx.id !== id)) {
      var r0 = 'member:' + id, b0 = Number((m && m.updatedAt) || 0);
      A.memberEditCtx = { id: id, ref: r0, baseUpdatedAt: b0, from: opts.from || 'detail', prevRecord: C.clone(m) };
      if (C.editGuard && !C.editGuard.isHeld(r0)) {
        C.editGuard.acquire(r0, { baseUpdatedAt: b0 }).then(function (res) { if (!res || !res.ok) A._applyLockedMemberForm(r0, res && res.lock); });
      }
    }
    var html = '<div class="form-grid">' +
      '<label class="cfg-lab">이름 *<input class="input" id="mfName" type="text" value="' + C.esc(m ? m.name || '' : '') + '" placeholder="이름"></label>' +
      '<label class="cfg-lab">직분 / 기수<input class="input" id="mfRole" type="text" value="' + C.esc(m ? m.role || '' : '') + '" placeholder="예: 임원 / 2기"></label>' +
      '<label class="cfg-lab">연락처<input class="input" id="mfPhone" type="tel" value="' + C.esc(m ? m.phone || '' : '') + '" placeholder="010-0000-0000"></label>' +
      '<label class="cfg-lab">구원생일<input class="input" id="mfBirth" type="date" aria-label="구원생일" value="' + C.esc(m ? m.birth || '' : '') + '"></label>' +
      '<label class="cfg-lab">구역 (선택)<input class="input" id="mfDistrict" type="text" list="mfDistrictList" autocomplete="off" placeholder="예: 32구역" value="' + C.esc(m ? (m.district || '') : '') + '"></label>' +
      '</div>' +
      '<datalist id="mfDistrictList">' + ((C.events && C.events.DISTRICTS) ? C.events.DISTRICTS : []).map(function (d) { return '<option value="' + C.esc(d) + '"></option>'; }).join('') + '</datalist>' +
      '<div class="cfg-lab">형제 / 자매 <span class="muted small">이름 뒤에 붙는 표시</span></div>' +
      '<div class="gender-pick" id="mfGenderPick" role="radiogroup" aria-label="형제·자매 구분">' +
      '<label class="gender-opt' + (g === 'b' ? ' on' : '') + '"><input type="radio" name="mfGender" id="mfGenderB" value="b"' + (g === 'b' ? ' checked' : '') + ' onclick="TG.attendance.pickGender(\'b\')"> 형제 <b>b</b></label>' +
      '<label class="gender-opt' + (g === 's' ? ' on' : '') + '"><input type="radio" name="mfGender" id="mfGenderS" value="s"' + (g === 's' ? ' checked' : '') + ' onclick="TG.attendance.pickGender(\'s\')"> 자매 <b>s</b></label>' +
      '<button type="button" class="mini-btn gender-clear" id="mfGenderNone" onclick="TG.attendance.pickGender(\'\')">지정 안 함</button>' +
      '</div>' +
      '<div class="cfg-lab">회비 신분 <span class="muted small">월 회비 단가(청년·대학생)가 달라집니다</span></div>' +
      '<div class="gender-pick dues-pick" id="mfDuesPick" role="radiogroup" aria-label="회비 신분">' +
      '<label class="gender-opt' + (dtCur === 'worker' ? ' on' : '') + '"><input type="radio" name="mfDuesType" id="mfDuesWorker" value="worker"' + (dtCur === 'worker' ? ' checked' : '') + ' onclick="TG.attendance.pickDuesType(\'worker\')"> 청년</label>' +
      '<label class="gender-opt' + (dtCur === 'nonworker' ? ' on' : '') + '"><input type="radio" name="mfDuesType" id="mfDuesNonworker" value="nonworker"' + (dtCur === 'nonworker' ? ' checked' : '') + ' onclick="TG.attendance.pickDuesType(\'nonworker\')"> 대학생</label>' +
      '</div>' +
      '<div class="dues-hist-note" id="mfDuesHist"' + (dtHist.length ? '' : ' style="display:none"') + '>' + (dtHist.length ? '전환 이력: ' + dtHist.map(function (h) { return h.effectiveDate + ' ' + A.duesTypeLabel(h.type); }).join(' → ') : '') + '</div>' +
      '<label class="cfg-lab la-field" id="mfDuesEffRow" for="mfDuesEffective"' + (dtEffShow ? '' : ' style="display:none"') + '>적용 시작일 (전환일) <span class="muted small">이 날짜가 속한 달부터 새 신분 회비 적용</span><input class="input" id="mfDuesEffective" type="date" value="' + C.esc(C.today()) + '"></label>' +
      '<label class="flabel" for="mfNote">메모</label><textarea class="input textarea" id="mfNote" rows="2" placeholder="메모">' + C.esc(m ? m.note || '' : '') + '</textarea>' +
      '<label class="flabel" for="mfUser">연결 계정 (선택)</label><select class="input" id="mfUser">' + userOpts + '</select>' +
      '<label class="keep-line"><input type="checkbox" id="mfActive"' + (!m || m.active !== false ? ' checked' : '') + '> 활성 (출석체크·통계에 포함)</label>' +
      '<label class="keep-line"><input type="checkbox" id="mfLongAbsent" onchange="TG.attendance.toggleLongAbsentField(this.checked)"' + (la ? ' checked' : '') + '> 장기결석 (출석률·통계·개근상에서 제외)</label>' +
      '<label class="cfg-lab la-field" id="mfLongAbsentRow" for="mfLongAbsentReason"' + (la ? '' : ' style="display:none"') + '>장기결석 사유' +
      '<input class="input" id="mfLongAbsentReason" type="text" maxlength="60" placeholder="예: 군복무, 학업, 타지 근무, 개인 사정" value="' + C.esc(m ? m.longAbsentReason || '' : '') + '"></label>' +
      '<div class="modal-actions">' +
        (id
          ? '<button type="button" class="btn ghost" id="mfCancelBtn" onclick="TG.attendance.cancelMemberEdit()">취소</button>'
          : '<button type="button" class="btn ghost" onclick="TG.attendance.openMembers()">← 목록으로</button>') +
        '<button type="button" class="btn primary" id="mfSaveBtn" onclick="TG.attendance.saveMember(\'' + (id ? C.esc(id) : '') + '\')">' + (id ? '수정 완료' : '추가') + '</button></div>';
    C.modal(id ? '✏️ 부서원 수정' : '➕ 부서원 추가', html, { wide: true, onClose: function () { if (id) A._releaseMemberLock(id); } });
    if (C.editGuard) C.editGuard.scan(C.$('modalRoot'));
  };

  A.pickGender = function (g) {
    var b = C.$('mfGenderB'), s = C.$('mfGenderS');
    if (b) { b.checked = (g === 'b'); var lb = b.closest ? b.closest('.gender-opt') : null; if (lb) lb.classList.toggle('on', g === 'b'); }
    if (s) { s.checked = (g === 's'); var ls = s.closest ? s.closest('.gender-opt') : null; if (ls) ls.classList.toggle('on', g === 's'); }
  };
  A.memberGenderValue = function () {
    var b = C.$('mfGenderB'), s = C.$('mfGenderS');
    if (b && b.checked) return 'b';
    if (s && s.checked) return 's';
    return '';
  };
  A.toggleLongAbsentField = function (on) {
    var row = C.$('mfLongAbsentRow');
    if (row) row.style.display = on ? '' : 'none';
    if (on) { var inp = C.$('mfLongAbsentReason'); if (inp) { try { inp.focus(); } catch (e) {} } }
  };
  A.pickDuesType = function (t) {
    var w = C.$('mfDuesWorker'), n = C.$('mfDuesNonworker');
    if (w) { w.checked = (t === 'worker'); var lw = w.closest ? w.closest('.gender-opt') : null; if (lw) lw.classList.toggle('on', t === 'worker'); }
    if (n) { n.checked = (t === 'nonworker'); var ln = n.closest ? n.closest('.gender-opt') : null; if (ln) ln.classList.toggle('on', t === 'nonworker'); }
    var row = C.$('mfDuesEffRow');
    if (row) row.style.display = (A._mfDuesOrig == null || A._mfDuesOrig !== t) ? '' : 'none';
  };
  A.duesTypeValue = function () {
    var n = C.$('mfDuesNonworker');
    return (n && n.checked) ? 'nonworker' : 'worker';
  };

  A.saveMember = async function (id, force) {
    try {
      var name = C.val('mfName');
      if (!name) throw new Error('이름을 입력하세요.');
      var la = C.checked('mfLongAbsent');
      var prevM = id ? C.clone((C.data.together_members || {})[id] || null) : null;
      var me = C.auth.me(); if (!me) throw new Error('로그인이 필요합니다.');
      var ref = id ? ('member:' + id) : null;
      var ctx = A.memberEditCtx && A.memberEditCtx.id === id ? A.memberEditCtx : null;
      if (id) {
        var base = ctx ? ctx.baseUpdatedAt : Number((prevM && prevM.updatedAt) || 0);
        var lr = C.editGuard.isHeld(ref) ? { ok: true } : await C.editGuard.acquire(ref, { baseUpdatedAt: base });
        if (!lr || !lr.ok) {
          A._applyLockedMemberForm(ref, lr && lr.lock);
          if (lr && lr.lock) C.toast(C.editGuard.lockLabel(lr.lock), 'info');
          else { if (!(lr && lr.code)) C.toast('수정 잠금을 얻지 못했습니다. 잠시 후 다시 시도해 주세요.', 'error'); var b0 = C.$('mfSaveBtn'); if (b0) b0.disabled = false; }
          return;
        }
        if (!force) {
          var cf = await C.editGuard.checkConflict(ref, base);
          if (cf.conflict) {
            var choice = await C.editGuard.promptConflict();
            if (choice === 'cancel') { var b1 = C.$('mfSaveBtn'); if (b1) b1.disabled = false; return; }
            if (choice === 'reload') {
              var fromR = ctx ? ctx.from : 'detail';
              A._releaseMemberLock(id); A.memberEditCtx = null;
              try { await C.db.load(); } catch (e0) {}
              if (fromR === 'note') A.openMemberNote(id); else if (fromR === 'manage') A.openMembers(); else A.openMemberInfo(id);
              C.toast('최신 내용을 불러왔습니다.', 'info'); return;
            }
            if (cf.remote) prevM = C.clone(cf.remote);
          }
        }
      }
      var prevType = prevM ? A.duesTypeOf(prevM) : '';
      var newType = A.duesTypeValue();
      var hist = prevM ? A.duesHistory(prevM) : [];
      if (!prevM) {
        var eff0 = C.val('mfDuesEffective');
        if (!C.isYmd(eff0)) eff0 = C.today();
        hist = [{ type: newType, effectiveDate: eff0 }];
      } else if (newType !== prevType) {
        var eff = C.val('mfDuesEffective');
        if (!C.isYmd(eff)) throw new Error('전환일을 선택하세요.');
        hist = hist.filter(function (h) { return h.effectiveDate !== eff; });
        hist.push({ type: newType, effectiveDate: eff });
        hist.sort(function (a, b) { return a.effectiveDate.localeCompare(b.effectiveDate); });
      }
      var rec = {
        name: name, role: C.val('mfRole'), phone: C.val('mfPhone'), birth: C.val('mfBirth'),
        district: (C.events && C.events.normDistrict) ? C.events.normDistrict(C.val('mfDistrict')) : C.val('mfDistrict'),
        note: C.val('mfNote'), userKey: C.val('mfUser'), gender: A.memberGenderValue(),
        duesType: newType, duesTypeHistory: hist,
        longAbsent: la, longAbsentReason: la ? C.val('mfLongAbsentReason').slice(0, 60) : '',
        active: la ? true : C.checked('mfActive'), updatedAt: Date.now()
      };
      var btn = C.$('mfSaveBtn'); if (btn) btn.disabled = true;
      if (id) {
        if (prevM) await C.editGuard.saveBackup(ref, prevM, me);
        await C.db.patch('together_members/' + id, rec);
        if (C.history) await C.history.log('member', id, 'update', name, prevM, Object.assign({}, prevM || {}, rec));
      } else {
        rec.createdAt = Date.now(); rec.order = A.nextOrder();
        var mkey = await C.db.post('together_members', rec);
        if (mkey && C.history) await C.history.log('member', mkey, 'create', name, null, rec);
      }
      C.toast(id ? '부서원 정보가 수정되었습니다.' : '부서원이 추가되었습니다.', 'success');
      if (id) {
        var from = ctx ? ctx.from : 'detail';
        A._releaseMemberLock(id); A.memberEditCtx = null;
        if (from === 'note') A.openMemberNote(id);
        else if (from === 'detail') A.openMemberInfo(id);
        else A.openMembers();
      } else A.openMembers();
      if (C.ui.tab === 'meeting') A.render(C.$('app'));
    } catch (e) {
      if (!e.code) C.toast(e.message || '오류', 'error');
      var b = C.$('mfSaveBtn'); if (b) b.disabled = false;
    }
  };
  A.toggleMember = async function (id) {
    var m = (C.data.together_members || {})[id]; if (!m) return;
    try { await C.db.patch('together_members/' + id, { active: m.active === false, updatedAt: Date.now() }); A.openMembers(); if (C.ui.tab === 'meeting') A.render(C.$('app')); } catch (e) {}
  };
  /* 장기결석 바로 토글 — 등록하면 통계에서 빠지고, 해제하면 즉시 출석률·통계에 다시 포함 */
  A.toggleLongAbsent = async function (id) {
    if (!C.auth.isOfficer()) { C.toast('부서원 관리는 임원 이상만 할 수 있습니다.', 'info'); return; }
    var m = (C.data.together_members || {})[id]; if (!m) return;
    var on = !(m.longAbsent === true);
    try {
      await C.db.patch('together_members/' + id, { longAbsent: on, longAbsentReason: on ? (m.longAbsentReason || '') : '', active: true, updatedAt: Date.now() });
      C.toast(on ? (A.displayName(m) + ' 님을 장기결석으로 등록했습니다.') : (A.displayName(m) + ' 님의 장기결석을 해제했습니다.'), 'success');
      A.openMembers();
      if (C.ui.tab === 'meeting') A.render(C.$('app'));
    } catch (e) {}
  };
  A.deleteMember = function (id) {
    var m = (C.data.together_members || {})[id]; if (!m) return;
    C.confirmBox('「' + m.name + '」 부서원을 삭제할까요? (기존 출석 기록은 남지만 명단에서 사라집니다)', async function () {
      try {
        await C.db.del('together_members/' + id);
        if (C.history) await C.history.log('member', id, 'delete', m.name || '', m, null);
        C.toast('삭제되었습니다.'); A.openMembers(); if (C.ui.tab === 'meeting') A.render(C.$('app'));
      } catch (e) {}
    });
  };

  /* ---------------- 통계 계산 ---------------- */
  A.years = function () {
    var set = {}, t = C.today();
    set[+t.slice(0, 4)] = 1;
    var att = C.data.together_attendance || {};
    for (var d in att) { if (!A.isDateKey(d)) continue; var y = +String(d).slice(0, 4); if (y) set[y] = 1; }
    return Object.keys(set).map(Number).sort(function (a, b) { return b - a; });
  };

  A.periodOf = function (st) {
    var y = st.year, m = st.month, q = st.quarter, h = st.half;
    var from, to, label;
    if (st.periodType === 'quarter') {
      var sm = (q - 1) * 3 + 1;
      from = y + '-' + p2(sm) + '-01'; to = C.monthEnd(y + '-' + p2(sm + 2) + '-01'); label = y + '년 ' + q + '분기';
    } else if (st.periodType === 'half') {
      var sm2 = h === 2 ? 7 : 1;
      from = y + '-' + p2(sm2) + '-01'; to = C.monthEnd(y + '-' + p2(sm2 + 5) + '-01'); label = y + '년 ' + (h === 2 ? '하반기' : '상반기');
    } else if (st.periodType === 'year') {
      from = y + '-01-01'; to = y + '-12-31'; label = y + '년 연별';
    } else {
      from = y + '-' + p2(m) + '-01'; to = C.monthEnd(from); label = y + '년 ' + m + '월';
    }
    return { from: from, to: to, label: label };
  };

  A.compute = function (range, sessionFilter, memberList) {
    var members = (memberList || A.members(false)).filter(function (m) { return !A.isLongAbsent(m); });
    /* 장기결석 부서원은 기록이 남아 있어도 합계·평균에서 제외 */
    var longIds = {};
    var srcM = C.data.together_members || {};
    for (var lid in srcM) { if (srcM[lid] && srcM[lid].longAbsent === true) longIds[lid] = true; }
    var sessions = A.SESSIONS.filter(function (s) { return sessionFilter === 'all' || sessionFilter === s.k; });
    var att = C.data.together_attendance || {};
    var meetings = [];
    Object.keys(att).filter(function (d) { return A.isDateKey(d) && d >= range.from && d <= range.to; }).sort().forEach(function (date) {
      sessions.forEach(function (s) {
        if (A.isExcluded(date, s.k)) return; /* 1223-15: 제외일은 통계 분모에서 제외 */
        if (!A.hasMarks(date, s.k)) return;
        var rec = A.sessionRecord(date, s.k);
        var c = { present: 0, late: 0, absent: 0 };
        for (var k in rec) {
          if (k === '_reasons' || longIds[k]) continue;
          var v = rec[k];
          if (v === true || v === 'present') c.present++;
          else if (v === 'late') c.late++;
          else if (v === 'absent') c.absent++;
        }
        /* 1225-85: 미체크(none) 인원 — 출석·지각·결석 어느 값도 없는 통계 대상 부서원. 기존 rate·present·late·absent 계산식은 그대로 둔다. */
        var unchkNames = [];
        for (var mi = 0; mi < members.length; mi++) {
          if (!A.attVal(date, s.k, members[mi].id)) unchkNames.push(A.displayName(members[mi]));
        }
        meetings.push({ date: date, session: s.k, counts: c, total: c.present + c.late + c.absent, attend: c.present + c.late, rate: c.present + c.late + c.absent ? Math.round((c.present + c.late) / (c.present + c.late + c.absent) * 100) : 0, unchecked: unchkNames.length, uncheckedNames: unchkNames });
      });
    });
    var tot = { present: 0, late: 0, absent: 0 };
    meetings.forEach(function (m) { tot.present += m.counts.present; tot.late += m.counts.late; tot.absent += m.counts.absent; });
    var totAll = tot.present + tot.late + tot.absent;
    /* 1225-85: 모임별 미체크 목록(날짜·모임·미체크 인원수·이름 목록) — 미체크가 있는 모임만 */
    var unchkMeetings = meetings.filter(function (m) { return m.unchecked > 0; }).map(function (m) {
      return { date: m.date, session: m.session, count: m.unchecked, names: m.uncheckedNames.slice() };
    });
    var unchkTotal = unchkMeetings.reduce(function (a, m) { return a + m.count; }, 0);
    var overall = {
      meetings: meetings.length,
      present: tot.present, late: tot.late, absent: tot.absent,
      rate: totAll ? Math.round((tot.present + tot.late) / totAll * 100) : null,
      avg: meetings.length ? Math.round((tot.present + tot.late) / meetings.length * 10) / 10 : null,
      maxAttend: meetings.reduce(function (mx, m) { return Math.max(mx, m.attend); }, 0),
      unchecked: unchkTotal,
      uncheckedMeetings: unchkMeetings.length
    };
    var per = members.map(function (mem) {
      var row = { id: mem.id, name: mem.name, displayName: A.displayName(mem), gender: mem.gender || '', order: mem.order == null ? null : Number(mem.order), role: mem.role || '', sessions: {}, total: { present: 0, late: 0, absent: 0, total: 0, rate: null } };
      A.SESSIONS.forEach(function (s) { row.sessions[s.k] = { present: 0, late: 0, absent: 0, total: 0, rate: null }; });
      meetings.forEach(function (mt) {
        var v = A.attVal(mt.date, mt.session, mem.id);
        var st = row.sessions[mt.session];
        st.total++;
        if (v === 'present') { st.present++; row.total.present++; }
        else if (v === 'late') { st.late++; row.total.late++; }
        else { st.absent++; row.total.absent++; } // 결석 또는 미체크 = 결석
        row.total.total++;
      });
      A.SESSIONS.forEach(function (s) {
        var st = row.sessions[s.k];
        st.rate = st.total ? Math.round((st.present + st.late) / st.total * 100) : null;
      });
      row.total.rate = row.total.total ? Math.round((row.total.present + row.total.late) / row.total.total * 100) : null;
      return row;
    });
    per.sort(function (a, b) {
      var ra = a.total.rate == null ? -1 : a.total.rate, rb = b.total.rate == null ? -1 : b.total.rate;
      return (rb - ra) || String(a.name).localeCompare(String(b.name), 'ko');
    });
    return { range: range, sessionFilter: sessionFilter, sessions: sessions, members: per, meetings: meetings, overall: overall, uncheckedTotal: unchkTotal, uncheckedMeetings: unchkMeetings, unchecked: { total: unchkTotal, meetings: unchkMeetings } };
  };

  /* 기간(from~to)의 개근상 계산 — 분기별/연별 공통 (장기결석자는 rosterMembers에서 제외) */
  A.awardsIn = function (year, from, to, mode, quarter) {
    var members = A.rosterMembers();
    var recDates = { sat: [], sun: [], wed: [] }, allKeys = [];
    var att = C.data.together_attendance || {};
    Object.keys(att).filter(function (d) { return A.isDateKey(d) && d >= from && d <= to; }).sort().forEach(function (date) {
      A.SESSIONS.forEach(function (s) {
        if (A.isExcluded(date, s.k)) return; /* 1223-15: 제외일은 개근상 분모에서 제외 */
        if (!A.hasMarks(date, s.k)) return;
        recDates[s.k].push(date);
        allKeys.push({ date: date, session: s.k });
      });
    });
    var out = { year: year, quarter: quarter == null ? null : quarter, mode: mode || 'quarter', from: from, to: to, counts: { sat: recDates.sat.length, sun: recDates.sun.length, wed: recDates.wed.length, all: allKeys.length }, winners: { sat: null, sun: null, wed: null, all: null } };
    ['wed', 'sat', 'sun'].forEach(function (k) {
      if (!recDates[k].length) { out.winners[k] = null; return; }
      out.winners[k] = members.filter(function (m) { return recDates[k].every(function (d) { return A.attVal(d, k, m.id) === 'present'; }); });
    });
    if (allKeys.length) out.winners.all = members.filter(function (m) { return allKeys.every(function (x) { return A.attVal(x.date, x.session, m.id) === 'present'; }); });
    out.memberCount = members.length;
    return out;
  };
  A.awards = function (year, quarter) {
    var sm = (quarter - 1) * 3 + 1;
    var from = year + '-' + p2(sm) + '-01', to = C.monthEnd(year + '-' + p2(sm + 2) + '-01');
    return A.awardsIn(year, from, to, 'quarter', quarter);
  };
  /* 연별 개근상: 선택 연도 1/1~12/31 전체 기록 기준 */
  A.awardsYear = function (year) {
    return A.awardsIn(year, year + '-01-01', year + '-12-31', 'year', null);
  };
  A.awardCurrent = function () {
    var q = A.state.award || {};
    var mode = q.mode === 'year' ? 'year' : 'quarter';
    var aw = mode === 'year' ? A.awardsYear(q.year) : A.awards(q.year, q.quarter);
    aw.mode = mode;
    return aw;
  };

  /* ---------------- 통계 화면 ---------------- */
  A.setStat = function (k, v) {
    var st = A.state.stats;
    if (k === 'year') st.year = +v;
    else if (k === 'month') st.month = +v;
    else if (k === 'quarter') st.quarter = +v;
    else if (k === 'half') st.half = +v;
    else if (k === 'periodType') st.periodType = v;
    else if (k === 'session') st.session = v;
    if (C.saveRoute) C.saveRoute();
    A.render(C.$('app'));
  };
  A.setAward = function (k, v) {
    if (k === 'mode') A.state.award.mode = v === 'year' ? 'year' : 'quarter';
    else A.state.award[k] = +v;
    if (C.saveRoute) C.saveRoute();
    A.render(C.$('app'));
  };
  A.setAwardMode = function (m) { A.setAward('mode', m === 'year' ? 'year' : 'quarter'); };
  A.setMemberSearch = function (v) {
    A.state.stats.search = v;
    if (C.saveRoute) C.saveRoute();
    var wrap = C.$('statMembersWrap'); if (wrap) wrap.innerHTML = A.membersTableHtml();
  };
  /* 1223-22: 출석부 화면 상태 — 출석 날짜·모임 + 통계 기간/연도/세부기간/모임 필터·검색 + 개근상·엑셀 기간 */
  A.viewState = function () {
    if (!A.state) A.initState();
    A.normalizeCheck();
    var st = A.state, ss = st.stats || {}, aw = st.award || {}, ex = st.exp || null;
    return {
      date: st.checkDate, session: st.checkSession,
      mode: ss.periodType, year: ss.year, month: ss.month, quarter: ss.quarter, half: ss.half,
      sessionFilter: ss.session, search: ss.search || '', expOpen: !!ss.expOpen,
      awardYear: aw.year, awardQuarter: aw.quarter, awardMode: aw.mode,
      exp: (ex && typeof ex === 'object') ? { start: ex.start, end: ex.end, session: ex.session } : null
    };
  };
  A.restoreViewState = function (v) {
    if (!v || typeof v !== 'object') return false;
    A.initState();
    var st = A.state, ss = st.stats, aw = st.award;
    var hasSessV = (v.session === 'wed' || v.session === 'sat' || v.session === 'sun');
    if (C.isYmd(v.date)) {
      st.checkDate = v.date;
      var defV = A.defaultSessionFor(v.date);
      if (hasSessV) st.checkSession = v.session;
      else if (defV) st.checkSession = defV;
      else {
        /* 1225-104: 모임이 없는 날짜(비모임 요일)만 넘어오면 직전 모임일·모임으로 보정 */
        var rV = A.resolveMeetingDate(v.date);
        if (rV) { st.checkDate = rV.date; st.checkSession = rV.session; }
      }
    } else if (hasSessV) st.checkSession = v.session;
    /* 1225-104: 예전 잘못 저장된 비모임 요일·모임 불일치 상태도 모임 날짜로 보정해 복원 */
    A.normalizeCheck();
    if (['month', 'quarter', 'half', 'year'].indexOf(v.mode) >= 0) ss.periodType = v.mode;
    var y = Number(v.year); if (isFinite(y) && y >= 2000 && y <= 2100) ss.year = y;
    var mo = Number(v.month); if (isFinite(mo) && mo >= 1 && mo <= 12) ss.month = mo;
    var qu = Number(v.quarter); if (isFinite(qu) && qu >= 1 && qu <= 4) ss.quarter = qu;
    var ha = Number(v.half); if (ha === 1 || ha === 2) ss.half = ha;
    if (v.sessionFilter === 'all' || v.sessionFilter === 'wed' || v.sessionFilter === 'sat' || v.sessionFilter === 'sun') ss.session = v.sessionFilter;
    if (typeof v.search === 'string') ss.search = v.search.slice(0, 60);
    if (v.expOpen !== undefined) ss.expOpen = !!v.expOpen;
    var ay = Number(v.awardYear); if (isFinite(ay) && ay >= 2000 && ay <= 2100) aw.year = ay;
    var aq = Number(v.awardQuarter); if (isFinite(aq) && aq >= 1 && aq <= 4) aw.quarter = aq;
    if (v.awardMode === 'year' || v.awardMode === 'quarter') aw.mode = v.awardMode;
    if (v.exp && typeof v.exp === 'object') {
      var e = A.expState();
      if (A.isDateKey(v.exp.start)) e.start = v.exp.start;
      if (A.isDateKey(v.exp.end)) e.end = v.exp.end;
      if (v.exp.session === 'all' || v.exp.session === 'wed' || v.exp.session === 'sat' || v.exp.session === 'sun') e.session = v.exp.session;
    }
    return true;
  };
  /* 장기결석 제외 안내 한 줄 (통계 하단) */
  A.longAbsentNoteHtml = function () {
    var list = A.longAbsentMembers();
    if (!list.length) return '';
    var parts = list.map(function (m) {
      return A.displayName(m) + (m.longAbsentReason ? ' (사유: ' + m.longAbsentReason + ')' : '');
    });
    return '<div class="foot-note att-long-note" id="statLongNote">장기결석 제외: ' + C.esc(parts.join(', ')) + '</div>';
  };

  A.renderStats = function () {
    var st = A.state.stats;
    var range = A.periodOf(st);
    var res = A.compute(range, st.session, A.members(false));
    var years = A.years();
    var yearSel = '<select class="input sm" id="statYear" onchange="TG.attendance.setStat(\'year\',this.value)">' + years.map(function (y) { return '<option value="' + y + '"' + (y === st.year ? ' selected' : '') + '>' + y + '년</option>'; }).join('') + '</select>';
    var periodSel = '';
    if (st.periodType === 'month') {
      periodSel = '<select class="input sm" id="statMonth" onchange="TG.attendance.setStat(\'month\',this.value)">' + Array.from({ length: 12 }, function (_, i) { return i + 1; }).map(function (m) { return '<option value="' + m + '"' + (m === st.month ? ' selected' : '') + '>' + m + '월</option>'; }).join('') + '</select>';
    } else if (st.periodType === 'quarter') {
      periodSel = '<select class="input sm" id="statQuarter" onchange="TG.attendance.setStat(\'quarter\',this.value)">' + [1, 2, 3, 4].map(function (q) { return '<option value="' + q + '"' + (q === st.quarter ? ' selected' : '') + '>' + q + '분기</option>'; }).join('') + '</select>';
    } else if (st.periodType === 'half') {
      periodSel = '<select class="input sm" id="statHalf" onchange="TG.attendance.setStat(\'half\',this.value)"><option value="1"' + (st.half === 1 ? ' selected' : '') + '>상반기</option><option value="2"' + (st.half === 2 ? ' selected' : '') + '>하반기</option></select>';
    }
    var pTypeSeg = '<div class="seg ptype-seg">' +
      [['month', '월별'], ['quarter', '분기별'], ['half', '반기별'], ['year', '연별']].map(function (p) {
        return '<button type="button" class="seg-btn' + (st.periodType === p[0] ? ' active' : '') + '" data-pt="' + p[0] + '" onclick="TG.attendance.setStat(\'periodType\',\'' + p[0] + '\')">' + p[1] + '</button>';
      }).join('') + '</div>';
    /* 1223-18: 모바일은 짧은 라벨(전체/수/토/일), 넓은 화면은 전체 라벨 */
    var sFilter = '<div class="chip-row stat-sf-row">' +
      [['all', '전체', '전체']].concat(A.SESSIONS.map(function (s) { return [s.k, s.label, s.short]; })).map(function (s) {
        return '<button type="button" class="chip' + (st.session === s[0] ? ' active' : '') + '" data-sf="' + s[0] + '" onclick="TG.attendance.setStat(\'session\',\'' + s[0] + '\')"><span class="sf-full">' + s[1] + '</span><span class="sf-short">' + s[2] + '</span></button>';
      }).join('') + '</div>';

    var ov = res.overall;
    var summary = '<div class="card stat-summary">' +
      '<div class="card-head"><div><div class="card-title">📊 출석 통계</div><div class="card-sub">' + range.label + ' · ' + (st.session === 'all' ? '전체 모임' : A.session(st.session).label) + '</div></div></div>' +
      '<div class="stat-tiles">' +
      '<div class="stat-tile"><div class="stat-l">전체 출석률</div><div class="stat-v" id="statRate">' + (ov.rate == null ? '—' : ov.rate + '%') + '</div></div>' +
      '<div class="stat-tile"><div class="stat-l">평균 출석 인원</div><div class="stat-v" id="statAvg">' + (ov.avg == null ? '—' : ov.avg + '명') + '</div></div>' +
      '<div class="stat-tile"><div class="stat-l">기록된 모임</div><div class="stat-v" id="statMeetings">' + ov.meetings + '회</div></div>' +
      '<div class="stat-tile"><div class="stat-l">출석/지각/결석</div><div class="stat-v small2">' + ov.present + ' / ' + ov.late + ' / ' + ov.absent + '</div></div>' +
      '</div>' +
      '<div class="foot-note">출석률 = (출석+지각) ÷ (출석+지각+결석) · 지각은 출석에 포함 · 미체크는 결석으로 계산</div>' +
      '</div>';

    /* 1225-85: 미체크 확인 카드 — 기간 안에 미체크가 1건 이상일 때만 요약 카드 바로 아래에 표시. 행/버튼을 누르면 그 날짜·모임 출석체크로 바로 이동 */
    var unchkHtml = '';
    var unList = (res.uncheckedMeetings || []).slice().reverse();
    if (unList.length) {
      var unRows = unList.map(function (u, i) {
        var names = u.names || [];
        var prev = names.length > 6 ? names.slice(0, 6).join(' · ') + ' · 외 ' + (names.length - 6) + '명' : names.join(' · ');
        return '<button type="button" class="stat-unchecked-row" id="statUncheckedRow' + i + '" data-date="' + u.date + '" data-sess="' + u.session + '" onclick="TG.attendance.goToCheck(\'' + u.date + '\',\'' + u.session + '\')" aria-label="' + C.fmtShort(u.date) + ' ' + A.session(u.session).label + ' 미체크 ' + u.count + '명 — 출석체크로 이동">' +
          '<span class="su-head"><b class="su-date">' + C.fmtShort(u.date) + '</b><span class="su-sess">' + A.session(u.session).label + '</span><span class="su-cnt">미체크 ' + u.count + '명</span></span>' +
          '<span class="su-names">' + C.esc(prev) + '</span>' +
          '<span class="su-go">체크하러 가기 →</span>' +
        '</button>';
      }).join('');
      unchkHtml = '<div class="card stat-unchecked-card" id="statUncheckedCard" role="region" aria-label="미체크 확인">' +
        '<div class="card-head"><div><div class="card-title">⚠️ 미체크 확인 <span class="su-total">' + unList.length + '개 모임 · ' + res.uncheckedTotal + '명</span></div>' +
        '<div class="card-sub">누르면 해당 날짜·모임의 출석체크 화면으로 바로 이동합니다</div></div></div>' +
        '<div class="stat-unchecked-list">' + unRows + '</div>' +
        '</div>';
    }

    // 모임별 추이 차트
    var chartHtml = '';
    if (res.meetings.length) {
      var max = Math.max(1, ov.maxAttend);
      chartHtml = '<div class="card"><div class="card-title" style="margin-bottom:8px">📈 모임별 출석 인원 추이</div>' +
        '<div class="barchart" id="attChart">' + res.meetings.map(function (m) {
          var h = Math.round(m.attend / max * 100);
          return '<div class="bar-col" title="' + C.fmtShort(m.date) + ' ' + A.session(m.session).name + ' — 출석 ' + m.attend + '명">' +
            '<div class="bar-num">' + m.attend + '</div>' +
            '<div class="bar-v" style="height:' + Math.max(4, h) + '%"></div>' +
            '<div class="bar-x">' + (m.date.slice(5, 7)) + '/' + (m.date.slice(8, 10)) + '<br>' + A.session(m.session).short + '</div></div>';
        }).join('') + '</div>' +
        '<div class="table-wrap mt8"><table class="tbl att-meet-tbl"><thead><tr><th>날짜</th><th>모임</th><th>출석</th><th>지각</th><th>결석</th><th>출석률</th></tr></thead><tbody>' +
        res.meetings.slice().reverse().map(function (m) {
          var un = m.unchecked || 0;
          if (un) {
            /* 1225-85: 미체크가 있는 모임은 배지를 붙이고 행을 누르면 그 날짜·모임 출석체크로 바로 이동 */
            return '<tr class="meet-row clickable has-unchecked" data-date="' + m.date + '" data-sess="' + m.session + '" onclick="TG.attendance.goToCheck(\'' + m.date + '\',\'' + m.session + '\')" title="눌러서 출석체크로 이동"><td>' + C.fmtShort(m.date) + '</td><td>' + A.session(m.session).short + ' <span class="unchk-badge">미체크 ' + un + '</span></td><td>' + m.counts.present + '</td><td>' + m.counts.late + '</td><td>' + m.counts.absent + '</td><td>' + m.rate + '%</td></tr>';
          }
          return '<tr class="meet-row"><td>' + C.fmtShort(m.date) + '</td><td>' + A.session(m.session).short + '</td><td>' + m.counts.present + '</td><td>' + m.counts.late + '</td><td>' + m.counts.absent + '</td><td>' + m.rate + '%</td></tr>';
        }).join('') + '</tbody></table></div></div>';
    } else {
      chartHtml = '<div class="card"><div class="card-title" style="margin-bottom:6px">📈 모임별 출석 인원 추이</div><div class="empty">이 기간에는 기록된 출석이 없습니다.</div></div>';
    }

    // 개인별 통계 · 개근상(분기별 / 연별)
    var q = A.state.award;
    var awMode = q.mode === 'year' ? 'year' : 'quarter';
    var awards = A.awardCurrent();
    var awardYears = A.years();
    var winHtml = function (key, label, cls) {
      var w = awards.winners[key];
      if (w == null) return '<div class="award-row"><span class="award-cat ' + cls + '">' + label + '</span><span class="muted small">기록 없음</span></div>';
      return '<div class="award-row"><span class="award-cat ' + cls + '">' + label + '</span>' +
        (w.length ? w.map(function (m) { return '<span class="award-badge">🏆 ' + C.esc(A.displayName(m)) + '</span>'; }).join('') : '<span class="muted small">해당 없음</span>') + '</div>';
    };
    var laN = A.longAbsentMembers().length;
    var modeSeg = '<div class="seg mini award-mode-seg" id="awardModeSeg">' +
      [['quarter', '분기별'], ['year', '연별']].map(function (x) {
        return '<button type="button" class="seg-btn' + (awMode === x[0] ? ' active' : '') + '" data-am="' + x[0] + '" onclick="TG.attendance.setAwardMode(\'' + x[0] + '\')">' + x[1] + '</button>';
      }).join('') + '</div>';
    var qChips = awMode === 'quarter' ? '<div class="chip-row">' + [1, 2, 3, 4].map(function (qq) { return '<button type="button" class="chip' + (qq === q.quarter ? ' active' : '') + '" data-aq="' + qq + '" onclick="TG.attendance.setAward(\'quarter\',' + qq + ')">' + qq + '분기</button>'; }).join('') + '</div>' : '';
    var awardInfo = awMode === 'year'
      ? q.year + '년 연간 (' + awards.from + ' ~ ' + awards.to + ') · 출석 대상 ' + awards.memberCount + '명 기준' + (laN ? ' · 장기결석 ' + laN + '명 제외' : '')
      : q.year + '년 ' + q.quarter + '분기 (' + awards.from + ' ~ ' + awards.to + ') · 출석 대상 ' + awards.memberCount + '명 기준' + (laN ? ' · 장기결석 ' + laN + '명 제외' : '');
    var awardRows = (awMode === 'year' && awards.counts.all === 0)
      ? '<div class="empty" id="awardEmpty">아직 기록이 없습니다</div>'
      : winHtml('wed', '수요말씀 개근 (' + awards.counts.wed + '일)', 'wed') +
        winHtml('sat', '청년회교제 개근 (' + awards.counts.sat + '일)', 'sat') +
        winHtml('sun', '주일말씀 개근 (' + awards.counts.sun + '일)', 'sun') +
        winHtml('all', '전체(수+토+일) 개근 (' + awards.counts.all + '모임)', 'all');
    var awardHtml = '<div class="card award-card" id="awardCard" role="region" aria-label="' + (awMode === 'year' ? '연간 개근상' : '분기별 개근상') + '">' +
      '<div class="card-head"><div><div class="card-title">' + (awMode === 'year' ? '🏆 연간' : '🏆 분기별') + '</div><div class="card-sub">' + (awMode === 'year' ? '선택한 연도에 기록된 모든 출첵 날짜에 <b>모두 출석</b>(지각·결석 제외)한 부서원' : '선택한 분기에 기록된 모든 출첵 날짜에 <b>모두 출석</b>(지각·결석 제외)한 부서원') + '</div></div></div>' +
      '<div class="award-controls"><select class="input sm" id="awardYear" onchange="TG.attendance.setAward(\'year\',this.value)">' + awardYears.map(function (y) { return '<option value="' + y + '"' + (y === q.year ? ' selected' : '') + '>' + y + '년</option>'; }).join('') + '</select>' +
      modeSeg + qChips + '</div>' +
      '<div class="muted small" style="margin:4px 0 8px" id="awardInfo">' + awardInfo + '</div>' +
      awardRows +
      '</div>';

    /* 1223-18: 엑셀 추출 카드는 통계·개근상·부서원 표 전부 아래(맨 밑)로 이동 · 기본 접힘 */
    /* 1223-18: 연도/기간 선택과 모임 필터를 한 줄로 병합 */
    return '<div class="stat-controls card">' + pTypeSeg +
      '<div class="stat-picker-row" id="statPickerRow"><div class="stat-picker">' + yearSel + periodSel + '</div>' + sFilter + '</div></div>' +
      summary + unchkHtml + A.longAbsentNoteHtml() + chartHtml +
      '<div class="card"><div class="card-head"><div><div class="card-title">👤 개인별 출석 통계</div><div class="card-sub">부서원 순서 · 이름을 누르면 날짜별 상세 이력</div></div>' +
      '<input class="input sm" id="statSearch" type="search" placeholder="🔍 이름 검색" value="' + C.esc(st.search) + '" oninput="TG.attendance.setMemberSearch(this.value)"></div>' +
      '<div id="statMembersWrap">' + A.membersTableHtml() + '</div></div>' +
      awardHtml +
      A.exportCardHtml();
  };

  A.membersTableHtml = function () {
    var st = A.state.stats;
    var range = A.periodOf(st);
    var res = A.compute(range, st.session, A.members(false));
    var q = String(st.search || '').trim().toLowerCase();
    var list = res.members.filter(function (m) { return !q || String(m.name).toLowerCase().indexOf(q) >= 0 || String(m.role || '').toLowerCase().indexOf(q) >= 0; });
    if (!res.members.length) return '<div class="empty">출석 대상 부서원이 없습니다. 부서원 관리에서 추가해 주세요.</div>';
    if (!list.length) return '<div class="empty">검색 결과가 없습니다.</div>';
    list = A.sortByOrder(list);
    var cols = st.session === 'all' ? A.SESSIONS : A.SESSIONS.filter(function (s) { return s.k === st.session; });
    var head = '<tr><th>이름</th>' + cols.map(function (s) { return '<th>' + s.short + ' 출석</th><th>' + s.short + ' 결석</th>'; }).join('') + '<th>출석률</th></tr>';
    var body = list.map(function (m) {
      return '<tr data-member="' + C.esc(m.id) + '">' +
        '<td><button type="button" class="linklike member-link' + A.nameCls(m) + '" onclick="TG.attendance.openMemberDetail(\'' + C.esc(m.id) + '\')">' + C.esc(m.displayName || m.name) + '</button>' + (m.role ? ' <span class="muted small">' + C.esc(m.role) + '</span>' : '') + '</td>' +
        cols.map(function (s) {
          var x = m.sessions[s.k];
          return '<td>' + x.present + (x.late ? '<span class="muted small">+' + x.late + '</span>' : '') + '</td><td>' + x.absent + '</td>';
        }).join('') +
        '<td><b>' + (m.total.rate == null ? '—' : m.total.rate + '%') + '</b></td></tr>';
    }).join('');
    return '<div class="table-wrap"><table class="tbl mem-tbl" id="statMembersTbl"><thead>' + head + '</thead><tbody id="statMembersBody">' + body + '</tbody></table></div>' +
      '<div class="foot-note">표는 옆으로 밀어서 볼 수 있습니다 · 출석 칸의 작은 숫자(+)는 지각 횟수 · 결석에는 미체크 포함</div>';
  };

  /* ---------------- 1223-15: 출석 통계 엑셀(.xls) 추출 · 기간 선택 · 미리보기 · 개인 상세 동일 표 ---------------- */
  A.lastCheckedDate = function () {
    var att = C.data.together_attendance || {}, last = '';
    Object.keys(att).filter(A.isDateKey).forEach(function (d) {
      if (d <= last) return;
      for (var i = 0; i < A.SESSIONS.length; i++) { if (A.hasMarks(d, A.SESSIONS[i].k)) { last = d; return; } }
    });
    return last;
  };
  A.defaultExpRange = function () {
    var year = C.today().slice(0, 4);
    var start = year + '-01-01';
    var last = A.lastCheckedDate();
    var end = (last && last >= start) ? last : C.today();
    return { start: start, end: end };
  };
  A.expState = function () {
    if (!A.state.exp || typeof A.state.exp !== 'object') { var d = A.defaultExpRange(); A.state.exp = { start: d.start, end: d.end, session: 'all' }; }
    var e = A.state.exp;
    if (!A.isDateKey(e.start)) e.start = A.defaultExpRange().start;
    if (!A.isDateKey(e.end)) e.end = A.defaultExpRange().end;
    if (!A.isSessionKey(e.session) && e.session !== 'all') e.session = 'all';
    return e;
  };
  A.setExp = function (k, v) {
    var e = A.expState();
    if (k === 'start' || k === 'end') { if (A.isDateKey(v)) e[k] = v; }
    else if (k === 'session') e.session = (v === 'wed' || v === 'sat' || v === 'sun') ? v : 'all';
    if (C.saveRoute) C.saveRoute();
    A.render(C.$('app'));
  };
  A.setExpQuick = function (kind) {
    var t = C.today(), y = t.slice(0, 4), m = +t.slice(5, 7), e = A.expState();
    if (kind === 'year') { e.start = y + '-01-01'; e.end = A.defaultExpRange().end; }
    else if (kind === 'quarter') { var sm = Math.floor((m - 1) / 3) * 3 + 1; e.start = y + '-' + p2(sm) + '-01'; e.end = t; }
    else if (kind === 'month') { e.start = y + '-' + p2(m) + '-01'; e.end = t; }
    if (C.saveRoute) C.saveRoute();
    A.render(C.$('app'));
  };
  /* 1223-18: 엑셀 추출 카드 기본 접힘 — 한 줄 바(▾) 탭하면 기간·모임 필터·미리보기 펼침(▴) */
  A.toggleExportPanel = function () {
    var st = A.state && A.state.stats; if (!st) return;
    st.expOpen = !st.expOpen;
    if (C.saveRoute) C.saveRoute();
    A.render(C.$('app'));
  };
  A.exportCardHtml = function () {
    var e = A.expState();
    var expOpen = !!(A.state && A.state.stats && A.state.stats.expOpen);
    var quick = [['year', '올해~현재 체크일'], ['quarter', '이번 분기'], ['month', '이번 달']];
    var chips = [['all', '전체']].concat(A.SESSIONS.map(function (s) { return [s.k, s.label]; }));
    return '<div class="card att-export-card" id="attExportCard" data-open="' + (expOpen ? '1' : '0') + '">' +
      '<button type="button" class="att-exp-sum" id="attExportToggle" aria-expanded="' + (expOpen ? 'true' : 'false') + '" aria-controls="attExportBody" onclick="TG.attendance.toggleExportPanel()">' +
        '<span class="att-exp-sum-title">📊 엑셀 추출 · 미리보기</span>' +
        '<span class="att-exp-chev" aria-hidden="true">' + (expOpen ? '▴' : '▾') + '</span>' +
      '</button>' +
      '<div class="att-exp-body" id="attExportBody"' + (expOpen ? '' : ' hidden') + '>' +
      '<div class="card-sub" style="margin-bottom:6px">기간과 모임을 정해 엑셀(.xls)로 내려받거나 표를 미리 봅니다</div>' +
      '<div class="att-exp-dates">' +
        '<label class="att-exp-lab" for="attExpStart">시작일<input class="input sm" id="attExpStart" type="date" value="' + e.start + '" onchange="TG.attendance.setExp(\'start\',this.value)"></label>' +
        '<span class="muted small">~</span>' +
        '<label class="att-exp-lab" for="attExpEnd">종료일<input class="input sm" id="attExpEnd" type="date" value="' + e.end + '" onchange="TG.attendance.setExp(\'end\',this.value)"></label>' +
      '</div>' +
      '<div class="chip-row att-exp-quick">' + quick.map(function (q) {
        return '<button type="button" class="chip" id="attExpQuick_' + q[0] + '" data-eq="' + q[0] + '" onclick="TG.attendance.setExpQuick(\'' + q[0] + '\')">' + q[1] + '</button>';
      }).join('') + '</div>' +
      '<div class="chip-row att-exp-sessions">' + chips.map(function (c) {
        return '<button type="button" class="chip' + (e.session === c[0] ? ' active' : '') + '" data-exs="' + c[0] + '" onclick="TG.attendance.setExp(\'session\',\'' + c[0] + '\')">' + c[1] + '</button>';
      }).join('') + '</div>' +
      '<div class="att-exp-actions"><button type="button" class="btn primary small" id="attExportPreviewBtn" onclick="TG.attendance.openExportPreview()">📊 미리보기</button>' +
        '<span class="muted small">현재 체크된 기록까지 날짜 열로 표시 · 제외일은 분모 제외</span></div>' +
      '</div>' +
      '</div>';
  };
  /* 엑셀·미리보기 공통 열: 범위 안의 기록된 모임(및 제외일) — 날짜순 · 수→토→일 */
  A.exportColumns = function (range, sessionFilter) {
    var att = C.data.together_attendance || {};
    var flt = (sessionFilter === 'wed' || sessionFilter === 'sat' || sessionFilter === 'sun') ? sessionFilter : 'all';
    var sessions = A.SESSIONS.filter(function (s) { return flt === 'all' || flt === s.k; });
    var cols = [];
    if (!range || !A.isDateKey(range.from) || !A.isDateKey(range.to)) return cols;
    Object.keys(att).filter(A.isDateKey).filter(function (d) { return d >= range.from && d <= range.to; }).sort().forEach(function (date) {
      sessions.forEach(function (s) {
        var ex = A.excludedInfo(date, s.k);
        if (!ex && !A.hasMarks(date, s.k)) return;
        cols.push({
          date: date, session: s.k, excluded: !!ex, reason: ex ? ex.reason : '',
          label: date.slice(5, 7) + '/' + date.slice(8, 10) + '(' + C.DOW[C.dow(date)] + ')'
        });
      });
    });
    return cols;
  };
  A.exportData = function (range, sessionFilter, opts) {
    opts = opts || {};
    var cols = A.exportColumns(range, sessionFilter);
    var all = C.data.together_members || {};
    var members;
    if (opts.memberIds && opts.memberIds.length) {
      members = opts.memberIds.filter(function (id) { return !!all[id]; }).map(function (id) { return Object.assign({ id: id }, all[id]); });
    } else {
      members = A.sortByOrder(A.rosterMembers()).concat(A.sortByOrder(A.longAbsentMembers()));
    }
    var rows = members.map(function (m) {
      var la = A.isLongAbsent(m);
      var attended = 0, total = 0, cells = [];
      cols.forEach(function (c) {
        if (c.excluded) { cells.push({ text: '제외', cls: 'excl' }); return; }
        var v = A.attVal(c.date, c.session, m.id);
        if (v === 'present' || v === 'late') { attended++; total++; cells.push({ text: 'O', cls: 'o' }); }
        else if (v === 'absent') { total++; cells.push({ text: 'X', cls: 'x' }); }
        else { total++; cells.push({ text: '-', cls: 'none' }); }
      });
      var rate = total ? Math.round(attended / total * 100) : null;
      return { id: m.id, name: A.displayName(m), longAbsent: la, attended: la ? null : attended, total: la ? null : total, rate: la ? null : rate, rawAttended: attended, rawTotal: total, cells: cells };
    });
    var exclCols = cols.filter(function (c) { return c.excluded; });
    return { range: range, sessionFilter: (sessionFilter === 'wed' || sessionFilter === 'sat' || sessionFilter === 'sun') ? sessionFilter : 'all', columns: cols, exclColumns: exclCols, rows: rows };
  };
  A.exportSessionLabel = function (f) { return (!f || f === 'all') ? '전체 모임' : A.session(f).label; };
  A.exportTableHtml = function (data, opts) {
    opts = opts || {};
    var tid = opts.id || 'attExportTbl';
    var head = '<tr><th class="att-x-name">이름</th><th class="att-x-count">출석/전체</th><th class="att-x-rate">출석률</th>' +
      data.columns.map(function (c) {
        return '<th class="att-x-date' + (c.excluded ? ' att-x-excl-th' : '') + '" title="' + C.esc(c.date + ' ' + A.session(c.session).label + (c.excluded ? ' · 제외' + (c.reason ? ': ' + c.reason : '') : '')) + '">' +
          C.esc(c.label) + (c.excluded ? ' <span class="att-x-excl-tag">제외</span>' : '') + '</th>';
      }).join('') + '</tr>';
    var body = data.rows.map(function (r) {
      return '<tr data-mid="' + C.esc(r.id) + '"' + (r.longAbsent ? ' class="att-x-la-row"' : '') + '>' +
        '<th class="att-x-name" scope="row"><span class="att-x-nm">' + C.esc(r.name) + '</span>' + (r.longAbsent ? ' <span class="att-x-la">장기결석</span>' : '') + '</th>' +
        '<td class="att-x-count">' + (r.longAbsent ? '제외' : r.attended + '/' + r.total) + '</td>' +
        '<td class="att-x-rate">' + (r.longAbsent ? '제외' : (r.rate == null ? '—' : r.rate + '%')) + '</td>' +
        r.cells.map(function (c, i) {
          return '<td class="att-x-cell att-x-' + c.cls + (data.columns[i] && data.columns[i].excluded ? ' att-x-excl-cell' : '') + '">' + c.text + '</td>';
        }).join('') + '</tr>';
    }).join('');
    if (!data.rows.length) body = '<tr><td class="att-x-empty" colspan="' + (3 + data.columns.length) + '">출석 대상 부서원이 없습니다.</td></tr>';
    return '<table class="att-x-tbl' + (opts.cls ? ' ' + opts.cls : '') + '" id="' + tid + '"><thead>' + head + '</thead><tbody>' + body + '</tbody></table>';
  };
  A.exportExclTableHtml = function (data, opts) {
    opts = opts || {};
    var ex = data.exclColumns || [];
    var tid = opts.id || 'attExportExclTbl';
    if (!ex.length) return '<div class="att-x-noexcl muted small" id="' + tid + 'Empty">이 기간에 제외된 출석일이 없습니다.</div>';
    return '<div class="att-x-excl-wrap"><div class="sub-title">🚫 제외일 · 사유</div>' +
      '<table class="att-x-excl-tbl" id="' + tid + '"><thead><tr><th>날짜</th><th>모임</th><th>사유</th></tr></thead><tbody>' +
      ex.map(function (c) {
        return '<tr><td>' + c.date + ' (' + C.DOW[C.dow(c.date)] + ')</td><td>' + A.session(c.session).label + '</td><td>' + (c.reason ? C.esc(c.reason) : '—') + '</td></tr>';
      }).join('') + '</tbody></table></div>';
  };
  A.exportSummaryText = function (data) {
    var cols = data.columns || [], exN = cols.filter(function (c) { return c.excluded; }).length;
    return '기간 ' + data.range.from + ' ~ ' + data.range.to + ' · ' + A.exportSessionLabel(data.sessionFilter) +
      ' · 기록된 모임 ' + (cols.length - exN) + '회' + (exN ? ' (제외 ' + exN + '회)' : '') + ' · 출석 대상 ' + data.rows.filter(function (r) { return !r.longAbsent; }).length + '명';
  };
  A.exportXlsName = function (start, end) { return '동행부_출석통계_' + start + '_' + end + '.xls'; };
  A.exportXls = function (range, sessionFilter, opts) {
    var data = A.exportData(range, sessionFilter, opts);
    var outDate = C.today().replace(/-/g, '.');
    var style = '' +
      'body{font-family:"Malgun Gothic","맑은 고딕",sans-serif;font-size:10.5pt;color:#111;}' +
      'table{border-collapse:collapse;}' +
      '.att-x-doc-title{font-size:16pt;font-weight:bold;text-align:center;padding:4px 0 2px;}' +
      '.att-x-meta{font-size:9pt;color:#333;text-align:right;padding:0 0 6px;}' +
      '.att-x-tbl td,.att-x-tbl th,.att-x-excl-tbl td,.att-x-excl-tbl th{border:1px solid #999;padding:3px 5px;vertical-align:middle;font-size:10pt;}' +
      '.att-x-tbl thead th,.att-x-excl-tbl thead th{background:#e5e7eb;font-weight:bold;text-align:center;}' +
      '.att-x-tbl th.att-x-name{background:#f3f4f6;font-weight:bold;text-align:left;white-space:nowrap;}' +
      '.att-x-count,.att-x-rate{text-align:center;white-space:nowrap;font-weight:bold;}' +
      '.att-x-date{text-align:center;white-space:nowrap;font-size:9pt;}' +
      '.att-x-o{color:#15803d;font-weight:bold;text-align:center;}' +
      '.att-x-x{color:#dc2626;font-weight:bold;text-align:center;}' +
      '.att-x-none{color:#64748b;text-align:center;}' +
      '.att-x-excl-cell,.att-x-excl-th{background:#f1f5f9;color:#64748b;text-align:center;font-size:8.5pt;}' +
      '.att-x-excl-tag{font-size:8pt;color:#64748b;}' +
      '.att-x-la{font-size:8pt;color:#64748b;}' +
      '.att-x-excl-tbl{width:100%;margin-top:8px;}' +
      '.att-x-noexcl{padding:6px 0;color:#666;font-size:9pt;}' +
      '@page{size:A4 landscape;margin:8mm 10mm;}';
    var pageSetup = '<!--[if gte mso 9]><xml><x:ExcelWorkbook><x:ExcelWorksheets><x:ExcelWorksheet><x:Name>출석통계</x:Name>' +
      '<x:WorksheetOptions><x:PageSetup><x:Layout x:Orientation="Landscape"/><x:PageMargins x:Bottom="0.3" x:Left="0.3" x:Right="0.3" x:Top="0.3"/></x:PageSetup>' +
      '<x:Print><x:ValidPrinterInfo/><x:PaperSizeIndex>9</x:PaperSizeIndex><x:FitWidth>1</x:FitWidth><x:FitHeight>0</x:FitHeight></x:Print>' +
      '<x:FitToPage/><x:DisplayGridlines/></x:WorksheetOptions></x:ExcelWorksheet></x:ExcelWorksheets></x:ExcelWorkbook></xml><![endif]-->';
    var title = '광양교회 청년회 동행부 출석통계 · ' + range.from + ' ~ ' + range.to;
    return '\uFEFF<!DOCTYPE html><html lang="ko" xmlns:o="urn:schemas-microsoft-com:office:office" xmlns:x="urn:schemas-microsoft-com:office:excel" xmlns="http://www.w3.org/TR/REC-html40"><head>' +
      '<meta charset="utf-8"><meta http-equiv="Content-Type" content="application/vnd.ms-excel; charset=utf-8">' +
      '<title>' + C.esc(title) + '</title>' + pageSetup + '<style>' + style + '</style></head><body>' +
      '<div class="att-x-doc-title">' + C.esc(title) + '</div>' +
      '<div class="att-x-meta">' + C.esc(A.exportSummaryText(data)) + ' · 출력일: ' + outDate + '</div>' +
      A.exportTableHtml(data, { id: 'attExportXlsTbl' }) +
      A.exportExclTableHtml(data, { id: 'attExportXlsExclTbl' }) +
      '</body></html>';
  };
  A.downloadExport = function () {
    var e = A.expState();
    var range = { from: e.start, to: e.end };
    var html = A.exportXls(range, e.session);
    var name = A.exportXlsName(e.start, e.end);
    try {
      var blob = new Blob([html], { type: 'application/vnd.ms-excel;charset=utf-8' });
      var U = window.URL || window.webkitURL;
      var url = U.createObjectURL(blob);
      var a = document.createElement('a');
      a.href = url; a.download = name; a.style.display = 'none';
      (document.body || document.documentElement).appendChild(a);
      a.click();
      if (a.parentNode) a.parentNode.removeChild(a);
      setTimeout(function () { try { U.revokeObjectURL(url); } catch (e2) {} }, 2000);
      A.lastExport = { name: name, xls: html, mime: 'application/vnd.ms-excel;charset=utf-8', start: e.start, end: e.end, session: e.session };
      C.toast('출석 통계 엑셀(XLS)을 저장했어요. (' + e.start + ' ~ ' + e.end + ')', 'success');
      return true;
    } catch (err) {
      C.toast('엑셀 저장을 준비하지 못했습니다.', 'error');
      return false;
    }
  };
  A.openExportPreview = function () {
    var e = A.expState();
    var range = { from: e.start, to: e.end };
    var data = A.exportData(range, e.session);
    var body = '<div id="attExportPreview">' +
      '<div class="att-x-bar">' +
        '<button type="button" class="btn primary small" id="attExportDownloadBtn" onclick="TG.attendance.downloadExport()">📥 엑셀(.xls) 다운로드</button>' +
        '<button type="button" class="btn ghost small" id="attExportCloseBtn" onclick="TG.closeModal()">✕ 닫기</button>' +
      '</div>' +
      '<div class="att-x-summary" id="attExportSummary">' + C.esc(A.exportSummaryText(data)) + '</div>' +
      (e.start > e.end ? '<div class="notice att-x-warn">시작일이 종료일보다 늦습니다. 기간을 다시 선택해 주세요.</div>' : '') +
      '<div class="table-wrap att-x-wrap" id="attExportWrap">' + A.exportTableHtml(data) + '</div>' +
      '<div class="foot-note">표는 옆으로 밀어서 날짜별로 볼 수 있습니다 · O = 출석(지각 포함) · X = 결석 · - = 미체크(분모 포함) · 제외 = 출석률·개근상 분모에서 제외</div>' +
      A.exportExclTableHtml(data) +
      '</div>';
    C.modal('📊 출석 통계 미리보기', body, { wide: true });
    return data;
  };

  /* ---------------- 개인 출석 달력 · 날짜 확인/수정 팝업 ---------------- */
  A.detail = null; /* { memberId, year, month, filter:'all|wed|sat|sun', view:'year|month', day:{ date, session }|null } */

  /* 월별 달력 셀 계산: 기록된 모임(또는 상태 기록)이 있는 날짜에 해당 부서원 상태 배지 */
  A.monthCells = function (memberId, year, month, filter) {
    var flt = (filter === 'wed' || filter === 'sat' || filter === 'sun') ? filter : 'all';
    var first = new Date(year, month - 1, 1);
    var daysInMonth = new Date(year, month, 0).getDate();
    var startDow = first.getDay();
    var cells = [];
    for (var i = 0; i < startDow; i++) cells.push({ pad: true });
    for (var d = 1; d <= daysInMonth; d++) {
      var date = year + '-' + p2(month) + '-' + p2(d);
      var marks = [];
      A.SESSIONS.forEach(function (s) {
        if (flt !== 'all' && flt !== s.k) return;
        var v = A.attVal(date, s.k, memberId);
        var ex = A.excludedInfo(date, s.k);
        if (!ex && !A.hasMarks(date, s.k) && !v) return;
        if (ex) marks.push({ session: s.k, label: s.label, short: s.short, status: 'excluded', reason: ex.reason });
        else marks.push({ session: s.k, label: s.label, short: s.short, status: v || 'none' });
      });
      cells.push({ pad: false, date: date, day: d, dow: (startDow + d - 1) % 7, marks: marks });
    }
    return cells;
  };

  /* 연간 달력(1223-12): 1~12월 각 월에서 선택 필터의 모임 요일(수·토·일) 날짜 + 실제 출석 기록이 있는 날짜만 모은다.
     모든 날(1~31)이 아니라 해당 날짜만 — 각 날짜에 모임별 상태(출석/지각/결석/미체크) 배지를 단다. */
  A.yearMonths = function (memberId, year, filter) {
    var flt = (filter === 'wed' || filter === 'sat' || filter === 'sun') ? filter : 'all';
    var out = [];
    for (var mo = 1; mo <= 12; mo++) {
      var daysInMonth = new Date(year, mo, 0).getDate();
      var dates = [];
      for (var d = 1; d <= daysInMonth; d++) {
        var date = year + '-' + p2(mo) + '-' + p2(d);
        var dow = C.dow(date);
        var marks = [];
        A.SESSIONS.forEach(function (s) {
          if (flt !== 'all' && flt !== s.k) return;
          var v = A.attVal(date, s.k, memberId);
          var ex = A.excludedInfo(date, s.k);
          if (!ex && !v && !A.hasMarks(date, s.k) && dow !== s.dow) return;
          if (ex) marks.push({ session: s.k, label: s.label, short: s.short, status: 'excluded', reason: ex.reason });
          else marks.push({ session: s.k, label: s.label, short: s.short, status: v || 'none' });
        });
        if (marks.length) dates.push({ date: date, day: d, dow: dow, marks: marks });
      }
      out.push({ month: mo, dates: dates });
    }
    return out;
  };

  /* 그 날짜에 가능한 모임: 기록/상태가 있는 모임 + 요일 자동 매칭(수·토·일) — 수→토→일 순 */
  A.daySessions = function (date, memberId) {
    var found = [];
    A.SESSIONS.forEach(function (s) { if (A.hasMarks(date, s.k) || A.attVal(date, s.k, memberId) || A.isExcluded(date, s.k)) found.push(s.k); });
    var def = A.defaultSessionFor(date);
    if (def && found.indexOf(def) < 0) found.push(def);
    return A.SESSIONS.map(function (s) { return s.k; }).filter(function (k) { return found.indexOf(k) >= 0; });
  };

  A.detailBodyHtml = function () {
    var de = A.detail; if (!de) return '';
    var memberId = de.memberId;
    var m = (C.data.together_members || {})[memberId]; if (!m) return '<div class="empty">부서원 정보를 찾을 수 없습니다.</div>';
    var st = A.state.stats;
    var range = A.periodOf(st);
    var res = A.compute(range, st.session, A.members(false));
    var me = null; res.members.forEach(function (x) { if (x.id === memberId) me = x; });
    var flt = (de.filter === 'wed' || de.filter === 'sat' || de.filter === 'sun') ? de.filter : 'all';
    var flabel = flt === 'all' ? '전체 모임' : A.session(flt).label;
    var filterSeg = '<div class="seg att-cal-filter" id="attCalFilter">' +
      [['all', '전체'], ['wed', '수'], ['sat', '토'], ['sun', '일']].map(function (x) {
        var s = x[0] === 'all' ? null : A.session(x[0]);
        return '<button type="button" class="seg-btn' + (flt === x[0] ? ' active' : '') + '" data-df="' + x[0] + '" title="' + (s ? s.label : '전체 모임') + '" aria-label="' + (s ? s.short + ' ' + s.label : '전체') + '" onclick="TG.attendance.detailSetFilter(\'' + x[0] + '\')">' + x[1] + '</button>';
      }).join('') + '</div>';
    var view = de.view === 'month' ? 'month' : 'year';
    var modeSeg = '<div class="seg mini att-cal-mode" id="attCalModeSeg">' +
      [['year', '연간'], ['month', '월별']].map(function (x) {
        return '<button type="button" class="seg-btn' + (view === x[0] ? ' active' : '') + '" data-dm="' + x[0] + '" aria-pressed="' + (view === x[0]) + '" onclick="TG.attendance.detailSetMode(\'' + x[0] + '\')">' + x[1] + '</button>';
      }).join('') + '</div>';
    var today = C.today();
    var symOf = function (st) { return st === 'present' ? '○' : (st === 'late' ? '△' : (st === 'absent' ? '✕' : (st === 'excluded' ? '제외' : '–'))); };
    var statusLbl = function (st) { return st === 'none' ? '미체크' : (st === 'excluded' ? '제외' : A.STATUS_LABEL[st]); };
    var marksHtml = function (marks, multi) {
      return marks.map(function (mk) {
        var tip = mk.label + ' · ' + statusLbl(mk.status) + (mk.status === 'excluded' && mk.reason ? ' (사유: ' + mk.reason + ')' : '');
        var one = '<span class="att-cal-mark ' + mk.status + '" data-sess="' + mk.session + '" title="' + C.esc(tip) + '">' + symOf(mk.status) + '</span>';
        return multi ? '<span class="att-y-m"><span class="att-y-ms">' + mk.short + '</span>' + one + '</span>' : one;
      }).join('');
    };
    var legend = '<div class="att-cal-legend"><span class="att-cal-mark present">○</span> 출석 <span class="att-cal-mark late">△</span> 지각 <span class="att-cal-mark absent">✕</span> 결석 <span class="att-cal-mark none">–</span> 미체크 <span class="att-cal-mark excluded">제외</span> 제외</div>';
    var calBody;
    if (view === 'month') {
      var cells = A.monthCells(memberId, de.year, de.month, flt);
      var grid = '<div class="att-cal-grid" id="attCalGrid">' +
        ['일', '월', '화', '수', '목', '금', '토'].map(function (w, i) { return '<div class="att-cal-w' + (i === 0 ? ' sun' : (i === 6 ? ' sat' : '')) + '">' + w + '</div>'; }).join('') +
        cells.map(function (c) {
          if (c.pad) return '<div class="att-cal-day pad" aria-hidden="true"></div>';
          var marks = c.marks || [];
          var cls = 'att-cal-day';
          if (c.date === today) cls += ' today';
          if (c.dow === 0) cls += ' sun'; else if (c.dow === 6) cls += ' sat';
          if (marks.length === 1) cls += ' st-' + marks[0].status;
          var aria = de.month + '월 ' + c.day + '일 ' + C.DOW[c.dow] + '요일' + (marks.length ? ' ' + marks.map(function (mk) { return mk.label + ' ' + statusLbl(mk.status); }).join(', ') : '');
          return '<button type="button" class="' + cls + '" data-date="' + c.date + '" aria-label="' + C.esc(aria) + '" onclick="TG.attendance.openDayEdit(\'' + c.date + '\')">' +
            '<span class="att-cal-d">' + c.day + '</span>' +
            '<span class="att-cal-marks">' + marksHtml(marks, false) + '</span>' +
            '</button>';
        }).join('') + '</div>';
      calBody = '<div class="att-cal-head"><button type="button" class="icon-btn att-cal-nav" id="attCalPrev" aria-label="이전 달" onclick="TG.attendance.detailMoveMonth(-1)">◀</button>' +
        '<div class="att-cal-label" id="attCalLabel">' + de.year + '년 ' + de.month + '월 <span class="muted small">· ' + flabel + '</span></div>' +
        '<button type="button" class="icon-btn att-cal-nav" id="attCalNext" aria-label="다음 달" onclick="TG.attendance.detailMoveMonth(1)">▶</button></div>' +
        grid + legend;
    } else {
      var months = A.yearMonths(memberId, de.year, flt);
      var yearGrid = '<div class="att-year-grid" id="attYearGrid">' + months.map(function (mm) {
        var chips = mm.dates.map(function (c) {
          var marks = c.marks;
          var cls = 'att-y-chip';
          if (c.date === today) cls += ' today';
          if (c.dow === 0) cls += ' sun'; else if (c.dow === 6) cls += ' sat';
          if (marks.length === 1) cls += ' st-' + marks[0].status;
          var aria = mm.month + '월 ' + c.day + '일 ' + C.DOW[c.dow] + '요일 ' + marks.map(function (mk) { return mk.label + ' ' + statusLbl(mk.status); }).join(', ');
          return '<button type="button" class="' + cls + '" data-date="' + c.date + '" aria-label="' + C.esc(aria) + '" onclick="TG.attendance.openDayEdit(\'' + c.date + '\')">' +
            '<span class="att-y-date">' + p2(mm.month) + '/' + p2(c.day) + '</span>' +
            '<span class="att-y-marks">' + marksHtml(marks, marks.length > 1) + '</span>' +
            '</button>';
        }).join('');
        return '<section class="att-y-month" data-month="' + mm.month + '">' +
          '<div class="att-y-mhead"><span class="att-y-mname">' + mm.month + '월</span><span class="muted small att-y-mcount">' + mm.dates.length + '개</span></div>' +
          (chips ? '<div class="att-y-chips">' + chips + '</div>' : '<div class="att-y-empty">해당 모임 없음</div>') + '</section>';
      }).join('') + '</div>';
      calBody = '<div class="att-cal-head"><button type="button" class="icon-btn att-cal-nav" id="attCalPrev" aria-label="이전 해" onclick="TG.attendance.detailMoveYear(-1)">◀</button>' +
        '<div class="att-cal-label" id="attCalLabel">' + de.year + '년 <span class="muted small">· ' + flabel + '</span></div>' +
        '<button type="button" class="icon-btn att-cal-nav" id="attCalNext" aria-label="다음 해" onclick="TG.attendance.detailMoveYear(1)">▶</button></div>' +
        yearGrid + legend;
    }
    var calHtml = '<div class="att-cal-card" id="attCalCard">' +
      '<div class="att-cal-top"><div class="att-cal-titlerow"><div class="sub-title">🗓 ' + C.esc(A.displayName(m)) + ' 출석 달력</div>' + modeSeg + '</div>' + filterSeg + '</div>' +
      calBody + '</div>';
    var histMeetings = res.meetings.slice().filter(function (mt) { return flt === 'all' || mt.session === flt; }).sort(function (a, b) { return b.date.localeCompare(a.date) || a.session.localeCompare(b.session); });
    var rows = histMeetings.map(function (mt) {
      var v = A.attVal(mt.date, mt.session, memberId) || 'absent';
      var lbl = A.attVal(mt.date, mt.session, memberId) ? A.STATUS_LABEL[v] : '결석(미체크)';
      var cls = v === 'present' ? 'ok' : (v === 'late' ? 'late' : 'absent');
      var rsn = A.attReason(mt.date, mt.session, memberId);
      return '<tr><td>' + C.fmtShort(mt.date) + '</td><td>' + A.session(mt.session).label + '</td><td><span class="pill ' + cls + '">' + lbl + '</span></td>' +
        '<td class="att-reason-cell">' + (rsn ? C.esc(rsn) : '<span class="muted small">—</span>') + '</td></tr>';
    }).join('');
    var histHtml = '<div class="att-hist" id="attDetailHist"><div class="sub-title">📋 지각·결석 사유 이력 <span class="muted small">' + range.label + ' · ' + flabel + '</span></div>' +
      (rows ? '<div class="table-wrap"><table class="tbl att-detail-tbl" id="attDetailTbl"><thead><tr><th>날짜</th><th>모임</th><th>나의 상태</th><th>사유</th></tr></thead><tbody>' + rows + '</tbody></table></div>' : '<div class="empty">기록된 모임이 없습니다.</div>') + '</div>';
    var tiles = '<div class="detail-sum"><div class="stat-tiles">' +
      '<div class="stat-tile"><div class="stat-l">출석</div><div class="stat-v">' + (me ? me.total.present : 0) + '</div></div>' +
      '<div class="stat-tile"><div class="stat-l">지각</div><div class="stat-v">' + (me ? me.total.late : 0) + '</div></div>' +
      '<div class="stat-tile"><div class="stat-l">결석(미체크 포함)</div><div class="stat-v">' + (me ? me.total.absent : 0) + '</div></div>' +
      '<div class="stat-tile"><div class="stat-l">출석률</div><div class="stat-v">' + (me && me.total.rate != null ? me.total.rate + '%' : '—') + '</div></div>' +
      '</div></div>';
    var dRange = { from: de.year + '-01-01', to: de.year + '-12-31' };
    var dData = A.exportData(dRange, flt, { memberIds: [memberId] });
    var detailExportHtml = '<div class="att-detail-export" id="attDetailExport">' +
      '<div class="sub-title">📊 ' + de.year + '년 출석 표 <span class="muted small">' + flabel + ' · O 출석(지각 포함) / X 결석 / - 미체크 / 제외</span></div>' +
      '<div class="table-wrap att-x-wrap">' + A.exportTableHtml(dData, { id: 'attDetailExportTbl' }) + '</div>' +
      '<div class="foot-note">개인별 출석 통계와 같은 형식의 표입니다 · 종이 옆으로 밀어 날짜별로 볼 수 있습니다</div>' +
      A.exportExclTableHtml(dData, { id: 'attDetailExportExclTbl' }) +
      '</div>';
    return tiles +
      '<div class="muted small" style="margin:8px 0">' + C.esc(A.displayName(m)) + ' · ' + range.label + ' · 기록된 모임 ' + res.meetings.length + '회</div>' +
      detailExportHtml + calHtml + histHtml;
  };

  A.refreshDetail = function (sub) {
    if (!A.detail) return;
    var host = C.$('attDetailBody');
    if (host) {
      var sc = null;
      try { sc = host.closest ? host.closest('.modal-body') : null; } catch (e) {}
      var top = sc ? sc.scrollTop : 0;
      host.innerHTML = A.detailBodyHtml();
      if (sc) sc.scrollTop = top;
    }
    if (A.detail.day && C.$('attDayBody')) {
      var skip = false;
      try { var ae = document.activeElement; if (ae && ae.id === 'attDayReason' && String(sub || '').indexOf('_reasons') >= 0) skip = true; } catch (e) {}
      if (!skip) A.refreshDayBody();
    }
  };

  A.openMemberDetail = function (memberId) {
    var m = (C.data.together_members || {})[memberId]; if (!m) return;
    var st = A.state.stats;
    var d = C.parseYmd(C.today());
    var y = st.year || d.getFullYear();
    var mo = st.month || (d.getMonth() + 1);
    A.detail = { memberId: memberId, year: y, month: mo, filter: 'all', view: 'year', day: null };
    C.modal('👤 ' + A.displayName(m) + ' 출석 상세', '<div id="attDetailBody">' + A.detailBodyHtml() + '</div>', {
      wide: true,
      onClose: function () {
        var l = C._hasLayer && C._hasLayer('att:day') ? C.dropLayer('att:day') : null;
        if (l && C._releaseHistory) C._releaseHistory(l);
        A._closeDayEditNow();
        A.detail = null;
      }
    });
  };

  A.detailMoveMonth = function (delta) {
    if (!A.detail) return;
    var mo = A.detail.month + (Number(delta) || 0), y = A.detail.year;
    while (mo < 1) { mo += 12; y--; }
    while (mo > 12) { mo -= 12; y++; }
    A.detail.year = y; A.detail.month = mo;
    A.refreshDetail();
  };
  A.detailMoveYear = function (delta) {
    if (!A.detail) return;
    A.detail.year = (Number(A.detail.year) || C.parseYmd(C.today()).getFullYear()) + (Number(delta) || 0);
    A.refreshDetail();
  };
  /* 연간 ↔ 월별 전환 (기본 연간) */
  A.detailSetMode = function (v) {
    if (!A.detail) return;
    A.detail.view = v === 'month' ? 'month' : 'year';
    A.refreshDetail();
  };
  A.detailSetFilter = function (f) {
    if (!A.detail) return;
    A.detail.filter = (f === 'wed' || f === 'sat' || f === 'sun') ? f : 'all';
    A.refreshDetail();
  };

  /* ---------- 날짜 칸 탭 → 두 번째 레이어(출석 확인·수정 시트) ---------- */
  A.dayRoot = function (create) {
    var r = C.$('attDayRoot');
    if (!r && create) { r = document.createElement('div'); r.id = 'attDayRoot'; (document.body || document.documentElement).appendChild(r); }
    return r;
  };
  A.openDayEdit = function (date) {
    if (!A.detail || !C.isYmd(date)) return;
    var memberId = A.detail.memberId;
    var cands = A.daySessions(date, memberId);
    var sess = null;
    if (cands.length) {
      if (A.detail.filter !== 'all' && cands.indexOf(A.detail.filter) >= 0) sess = A.detail.filter;
      else { var def = A.defaultSessionFor(date); sess = (def && cands.indexOf(def) >= 0) ? def : cands[0]; }
    }
    /* 이미 날짜 팝업이 열려 있으면 히스토리를 더 쌓지 않고 같은 레이어 내용만 교체 */
    if (A.detail.day && C.$('attDayBody')) {
      A.detail.day = { date: date, session: sess };
      A.refreshDayBody();
      return;
    }
    A.detail.day = { date: date, session: sess };
    var root = A.dayRoot(true);
    root.innerHTML = '<div class="sheet-bg att-day-bg modal-enter" id="attDayEdit" onclick="if(event.target===this)TG.attendance.closeDayEdit()">' +
      '<div class="sheet-box att-day-box modal-enter" role="dialog" aria-modal="true" aria-label="출석 확인·수정">' +
      '<div class="sheet-head"><div class="sheet-title" id="attDayTitle">출석 확인 · 수정</div><button type="button" class="icon-btn sheet-close" id="attDayCloseBtn" aria-label="닫기" onclick="TG.attendance.closeDayEdit()">✕</button></div>' +
      '<div class="sheet-body" id="attDayBody">' + A.dayEditBodyHtml() + '</div>' +
      '</div></div>';
    try { document.body.classList.add('sheet-open'); } catch (e) {}
    C.pushLayer({ id: 'att:day', close: function () { A._closeDayEditNow(); } });
  };
  A.refreshDayBody = function () {
    var b = C.$('attDayBody');
    if (b && A.detail && A.detail.day) b.innerHTML = A.dayEditBodyHtml();
  };
  A.closeDayEdit = function () {
    if (!A.detail || !A.detail.day) return;
    var layer = C.dropLayer ? C.dropLayer('att:day') : null;
    if (layer && C._releaseHistory) C._releaseHistory(layer);
    A._closeDayEditNow();
  };
  A._closeDayEditNow = function () {
    var root = C.$('attDayRoot');
    if (root) root.innerHTML = '';
    if (A.detail) A.detail.day = null;
    try { document.body.classList.remove('sheet-open'); } catch (e) {}
  };
  A.dayPickSession = function (k) {
    if (!A.detail || !A.detail.day) return;
    if (k !== 'wed' && k !== 'sat' && k !== 'sun') return;
    A.detail.day.session = k;
    A.refreshDayBody();
  };

  A.dayEditBodyHtml = function () {
    if (!A.detail || !A.detail.day) return '';
    var de = A.detail.day, memberId = A.detail.memberId;
    var m = (C.data.together_members || {})[memberId] || { name: '' };
    var date = de.date, sess = de.session;
    var cands = A.daySessions(date, memberId);
    var top = '<div class="att-day-who"><b>' + C.esc(A.displayName(m)) + '</b><span class="muted small">' + C.fmtDay(date) + '</span></div>';
    if (!cands.length) return top + '<div class="empty">이 날짜에는 모임이 없습니다.<br><span class="muted small">모임은 수요말씀(수)·청년회교제(토)·주일말씀(일)에 기록됩니다.</span></div>';
    if (!sess || cands.indexOf(sess) < 0) sess = cands[0];
    var sessHtml;
    if (cands.length > 1) {
      sessHtml = '<div class="chip-row att-day-sessions" id="attDaySessions">' + cands.map(function (k) {
        var s = A.session(k);
        return '<button type="button" class="chip' + (k === sess ? ' active' : '') + '" data-dsess="' + k + '" onclick="TG.attendance.dayPickSession(\'' + k + '\')">' + s.short + ' ' + s.label + '</button>';
      }).join('') + '</div>';
    } else {
      var s1 = A.session(sess);
      sessHtml = '<div class="att-day-sess-line"><span class="pill">' + s1.short + ' ' + s1.label + '</span></div>';
    }
    var v = A.attVal(date, sess, memberId);
    var can = C.auth.isOfficer();
    var exclInfo = A.excludedInfo(date, sess);
    var statusLbl = exclInfo ? '제외' : (v ? A.STATUS_LABEL[v] : '미체크');
    var cls = exclInfo ? 'excluded' : (v === 'present' ? 'ok' : (v === 'late' ? 'late' : (v === 'absent' ? 'absent' : 'todo')));
    var cur = '<div class="att-day-current" id="attDayCurrent"><span class="muted small">' + (exclInfo ? '이 날짜·모임' : '현재 상태') + '</span> <span class="pill ' + cls + '" id="attDayStatusPill">' + statusLbl + '</span></div>';
    var reason = (v === 'late' || v === 'absent') ? A.attReason(date, sess, memberId) : '';
    var editHtml;
    if (exclInfo) {
      editHtml = '<div class="att-day-excl" id="attDayExcl">🚫 출석일 제외됨' + (exclInfo.reason ? ' (사유: ' + C.esc(exclInfo.reason) + ')' : ' (사유 없음)') + '<span class="muted small"> · 출석률·개근상 분모에서 빠짐</span></div>' +
        (can
          ? '<div class="att-day-excl-act"><button type="button" class="btn ghost small danger" id="attDayExclClearBtn" onclick="TG.attendance.dayClearExcluded()">제외 해제</button></div>'
          : '<div class="muted small">🔒 제외 해제는 임원 이상만 할 수 있습니다.</div>');
    } else if (can) {
      var btn = function (st, label) {
        return '<button type="button" class="att-btn ' + st + ((v === st || (st === 'none' && !v)) ? ' on' : '') + '" data-dstatus="' + st + '" onclick="TG.attendance.daySetStatus(\'' + st + '\')">' + label + '</button>';
      };
      editHtml = '<div class="att-day-btns" id="attDayBtns">' + btn('present', '출석') + btn('late', '지각') + btn('absent', '결석') + btn('none', '미체크(삭제)') + '</div>' +
        ((v === 'late' || v === 'absent')
          ? '<div class="att-day-reason"><label class="flabel" for="attDayReason">사유</label><div class="field-with-btn"><input class="input" id="attDayReason" type="text" maxlength="80" placeholder="사유 입력 (예: 야근, 감기, 개인 사정)" value="' + C.esc(reason) + '" onblur="TG.attendance.daySaveReason(this.value)" onkeydown="if(event.key===\'Enter\'){event.preventDefault();this.blur();}"><button type="button" class="btn ghost small" id="attDayReasonSave" onclick="TG.attendance.daySaveReasonFromBtn()">저장</button></div></div>'
          : '<div class="muted small att-day-hint">지각·결석을 선택하면 사유를 입력할 수 있습니다.</div>');
    } else {
      editHtml = '<div class="att-day-ro"><div class="muted small">사유</div><div>' + (reason ? C.esc(reason) : '<span class="muted small">—</span>') + '</div><div class="muted small" style="margin-top:6px">🔒 출석 수정은 임원 이상만 할 수 있습니다.</div></div>';
    }
    var foot = '<div class="att-day-foot"><button type="button" class="linklike" id="attDayOpenCheck" onclick="TG.attendance.openDayInCheck()">전체 출석체크로 열기 →</button></div>';
    return top + sessHtml + cur + editHtml + foot;
  };

  A.daySetStatus = async function (status) {
    if (!C.auth.isOfficer()) { C.toast('출석체크는 임원 이상만 할 수 있습니다.', 'info'); return; }
    if (!A.detail || !A.detail.day) return;
    var de = A.detail.day, memberId = A.detail.memberId, date = de.date, sess = de.session;
    if (!sess || !C.isYmd(date)) return;
    /* 1225-106: 개인 달력 날짜 팝업에서도 출석일 제외된 날짜·모임은 출석 변경 차단 */
    if (A.isExcluded(date, sess)) { C.toast('출석일에서 제외된 날이라 출석을 체크할 수 없습니다. 제외를 해제하면 다시 열립니다.', 'info'); return; }
    var base = 'together_attendance/' + date + '/' + sess;
    var sub = base + '/' + memberId;
    var cur = A.attVal(date, sess, memberId);
    var hasReason = !!A.attReason(date, sess, memberId);
    try {
      if (status === 'none') {
        if (!cur && !hasReason) return;
        if (cur) await C.db.del(sub);
        if (hasReason) { try { await C.db.del(base + '/_reasons/' + memberId); } catch (e2) {} }
      } else if (status === 'present') {
        await C.db.set(sub, true);
        if (hasReason) { try { await C.db.del(base + '/_reasons/' + memberId); } catch (e2) {} }
      } else if (status === 'late' || status === 'absent') {
        await C.db.set(sub, status);
      } else return;
      A.refreshDetail();
    } catch (e) { if (!e.code) C.toast(e.message || '오류', 'error'); }
  };
  A.daySaveReason = async function (value) {
    if (!C.auth.isOfficer()) return false;
    if (!A.detail || !A.detail.day) return false;
    var de = A.detail.day, memberId = A.detail.memberId, date = de.date, sess = de.session;
    if (!sess) return false;
    /* 1225-106: 개인 달력 날짜 팝업에서도 출석일 제외된 날짜·모임은 사유 저장 차단 */
    if (A.isExcluded(date, sess)) { C.toast('출석일에서 제외된 날이라 출석을 체크할 수 없습니다. 제외를 해제하면 다시 열립니다.', 'info'); return false; }
    var v = A.attVal(date, sess, memberId);
    if (v !== 'late' && v !== 'absent') return false;
    try {
      var reason = String(value == null ? '' : value).trim().slice(0, 80);
      var curR = A.attReason(date, sess, memberId);
      if (reason === curR) return true;
      var sub = 'together_attendance/' + date + '/' + sess + '/_reasons/' + memberId;
      if (!reason) { if (curR) await C.db.del(sub); return true; }
      await C.db.set(sub, reason);
      return true;
    } catch (e) { if (!e.code) C.toast(e.message || '오류', 'error'); return false; }
  };
  A.daySaveReasonFromBtn = function () {
    var el = C.$('attDayReason'); if (el) return A.daySaveReason(el.value);
  };
  A.openDayInCheck = function () {
    if (!A.detail || !A.detail.day) return;
    var date = A.detail.day.date, sess = A.detail.day.session;
    A.closeDayEdit();
    C.closeModal();
    A.openDate(date, sess);
  };

  /* 낙관적 데이터 반영 직후(0ms): 부서원 관리 모달 · 개인 출석 달력/날짜 팝업도 같은 프레임에 갱신 */
  if (C.onDataHooks && C.onDataHooks.push) {
    C.onDataHooks.push(function (sub) {
      sub = String(sub || '');
      if (sub.indexOf('together_members') === 0) {
        if (C.$('memberList') && C.$('addMemberBtn')) { try { A.openMembers(); } catch (e) {} }
        return;
      }
      if (sub.indexOf('together_attendance') === 0 && A.detail && C.$('attDetailBody')) {
        try { A.refreshDetail(sub); } catch (e) {}
      }
    });
  }
})();
