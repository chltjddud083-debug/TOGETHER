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

  A.state = null;
  A.initState = function () {
    if (A.state) return;
    var t = C.today(), d = C.parseYmd(t);
    A.state = {
      checkDate: t,
      checkSession: A.defaultSessionFor(t) || 'wed',
      stats: { periodType: 'month', year: d.getFullYear(), month: d.getMonth() + 1, quarter: Math.floor(d.getMonth() / 3) + 1, half: d.getMonth() < 6 ? 1 : 2, session: 'all', search: '' },
      award: { year: d.getFullYear(), quarter: Math.floor(d.getMonth() / 3) + 1 }
    };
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
  A.isLongAbsent = function (m) { return !!(m && m.longAbsent === true); };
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
    C.haptic('check');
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
    var rec = A.sessionRecord(date, session);
    for (var k in rec) { var v = rec[k]; if (v === true || v === 'late' || v === 'absent' || v === 'present') return true; }
    return false;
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
  A.setView = function (v) { C.ui.aView = v === 'stats' ? 'stats' : 'check'; C.saveRoute(); C.haptic('tap'); A.render(C.$('app')); };
  A.render = function (root) {
    if (!root) return;
    A.initState();
    var v = C.ui.aView === 'stats' ? 'stats' : 'check';
    var seg = '<div class="seg a-seg">' +
      '<button class="seg-btn' + (v === 'check' ? ' active' : '') + '" data-av="check" onclick="TG.attendance.setView(\'check\')">✅ 출석체크</button>' +
      '<button class="seg-btn' + (v === 'stats' ? ' active' : '') + '" data-av="stats" onclick="TG.attendance.setView(\'stats\')">📊 출석 통계 · 개근상</button>' +
      '</div>';
    var body = v === 'stats' ? A.renderStats() : A.renderCheck();
    root.innerHTML = '<div class="page">' + seg + body + '</div>';
  };

  /* 출석체크 한 줄 (일반·장기결석 공통) — 이름 뒤 b/s 표시 */
  A.attRowHtml = function (m, isLong) {
    var st = A.state;
    var v = A.attVal(st.checkDate, st.checkSession, m.id);
    var btn = function (status, label, cls) {
      return '<button type="button" class="att-btn ' + cls + (v === status ? ' on' : '') + '" data-m="' + C.esc(m.id) + '" data-s="' + status + '" onclick="TG.attendance.mark(this.getAttribute(\'data-m\'),this.getAttribute(\'data-s\'))">' + label + '</button>';
    };
    var reason = (v === 'late' || v === 'absent') ? A.attReason(st.checkDate, st.checkSession, m.id) : '';
    var reasonRow = (v === 'late' || v === 'absent') ? '<div class="att-reason-row" data-mid="' + C.esc(m.id) + '">' +
      '<input class="input att-reason" id="attReason_' + C.esc(m.id) + '" data-mid="' + C.esc(m.id) + '" type="text" maxlength="80" placeholder="사유 입력 (예: 야근, 감기, 개인 사정)" value="' + C.esc(reason) + '" onblur="TG.attendance.saveReason(this.getAttribute(\'data-mid\'), this.value)" onkeydown="if(event.key===\'Enter\'){event.preventDefault();this.blur();}">' +
      '<button type="button" class="mini-btn att-reason-save" data-mid="' + C.esc(m.id) + '" onclick="TG.attendance.saveReasonFromBtn(this.getAttribute(\'data-mid\'))">저장</button>' +
      '</div>' : '';
    return '<div class="att-row' + (v ? ' marked' : '') + (isLong ? ' long-absent' : '') + '" data-mid="' + C.esc(m.id) + '">' +
      '<div class="att-name"><b>' + C.esc(A.displayName(m)) + '</b>' + (m.role ? ' <span class="muted small">' + C.esc(m.role) + '</span>' : '') +
      (isLong ? ' <span class="pill la-badge">장기결석</span>' : '') +
      (isLong && m.longAbsentReason ? '<div class="la-reason">사유: ' + C.esc(m.longAbsentReason) + '</div>' : '') +
      (m.phone ? '<div class="muted small">' + C.esc(m.phone) + '</div>' : '') + '</div>' +
      '<div class="att-btns">' + btn('present', '출석', 'present') + btn('late', '지각', 'late') + btn('absent', '결석', 'absent') + '</div>' +
      '</div>' + reasonRow;
  };

  A.renderCheck = function () {
    var st = A.state;
    var can = C.auth.isOfficer();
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

    return '<div class="card att-top">' +
      '<div class="card-head"><div><div class="card-title">✅ 출석체크</div><div class="card-sub">' + C.fmtDay(st.checkDate) + ' · ' + A.session(st.checkSession).label + '</div></div>' +
      '<button type="button" class="btn ghost small" id="openMembersBtn" onclick="TG.attendance.openMembers()">👥 부서원 관리' + (inactive ? ' (' + inactive + ' 비활성)' : '') + '</button></div>' +
      '<div class="att-controls">' +
      '<input class="input date-input" id="attDate" type="date" value="' + st.checkDate + '" onchange="TG.attendance.setCheckDate(this.value)">' +
      '<div class="seg sess-seg">' + sessBtns + '</div>' +
      '</div>' +
      '<div class="att-summary"><span class="pill ok">출석 ' + counts.present + '</span><span class="pill late">지각 ' + counts.late + '</span><span class="pill absent">결석 ' + counts.absent + '</span><span class="pill todo">미체크 ' + counts.none + '</span>' +
      (can ? '<div class="att-summary-acts"><button type="button" class="btn ghost small" id="allPresentBtn" onclick="TG.attendance.allPresent()">전체 출석</button>' +
        '<button type="button" class="btn ghost small" id="resetAttBtn" onclick="TG.attendance.resetSession()">초기화</button></div>' : '<span class="muted small">🔒 임원 이상 체크 가능</span>') +
      '</div>' +
      '</div>' +
      '<div class="card att-list" id="attMainList">' + rows + '</div>' + longHtml +
      '<div class="foot-note">이름 옆 버튼을 한 번 누르면 바로 저장됩니다 · 지각·결석을 누르면 사유 입력칸이 열리고 자동 저장됩니다 · 날짜를 바꾸면 요일에 맞는 모임(수·토·일)이 자동 선택됩니다</div>';
  };

  A.setCheckDate = function (v) {
    if (!C.isYmd(v)) return;
    A.state.checkDate = v;
    var def = A.defaultSessionFor(v); if (def) A.state.checkSession = def;
    A.render(C.$('app'));
  };
  A.setCheckSession = function (k) { A.state.checkSession = k; A.render(C.$('app')); };
  /* 홈 등 외부에서 특정 날짜·모임(수/토/일) 출석체크로 바로 이동 */
  A.openDate = function (dateStr, session) {
    A.initState();
    if (C.isYmd(dateStr)) A.state.checkDate = dateStr;
    var k = (session === 'wed' || session === 'sat' || session === 'sun') ? session : A.defaultSessionFor(A.state.checkDate);
    if (k) A.state.checkSession = k;
    C.ui.aView = 'check';
    if (C.saveRoute) C.saveRoute();
    if (C.app && C.app.go) C.app.go('meeting');
    else A.render(C.$('app'));
  };

  A.mark = async function (memberId, status) {
    if (!C.auth.isOfficer()) { C.toast('출석체크는 임원 이상만 할 수 있습니다.', 'info'); return; }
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
      C.haptic(status === 'present' ? 'success' : 'check');
      A.render(C.$('app'));
    } catch (e) { if (!e.code) C.toast(e.message || '오류', 'error'); }
  };
  A.saveReason = async function (memberId, value) {
    try {
      var st = A.state; var v = A.attVal(st.checkDate, st.checkSession, memberId);
      if (v !== 'late' && v !== 'absent') return false;
      var reason = String(value == null ? '' : value).trim().slice(0, 80);
      var cur = A.attReason(st.checkDate, st.checkSession, memberId);
      if (reason === cur) return true;
      var sub = 'together_attendance/' + st.checkDate + '/' + st.checkSession + '/_reasons/' + memberId;
      if (!reason) { if (cur) await C.db.del(sub); return true; }
      await C.db.set(sub, reason);
      C.haptic('check');
      return true;
    } catch (e) { if (!e.code) C.toast(e.message || '오류', 'error'); return false; }
  };
  A.saveReasonFromBtn = function (memberId) {
    var el = C.$('attReason_' + memberId);
    if (el) return A.saveReason(memberId, el.value);
  };
  A.allPresent = async function () {
    if (!C.auth.isOfficer()) { C.toast('출석체크는 임원 이상만 할 수 있습니다.', 'info'); return; }
    try {
      var st = A.state; var map = {};
      A.rosterMembers().forEach(function (m) { map[m.id] = true; });
      if (!Object.keys(map).length) { C.toast('부서원이 없습니다.', 'info'); return; }
      await C.db.set('together_attendance/' + st.checkDate + '/' + st.checkSession, map);
      C.haptic('success');
      C.toast('전체 출석으로 저장했습니다.', 'success');
      A.render(C.$('app'));
    } catch (e) { if (!e.code) C.toast(e.message || '오류', 'error'); }
  };
  /* 출석 전체 해제(초기화) — 그 날짜·모임의 체크 상태와 사유(_reasons)를 모두 비운다 */
  A.resetSession = function () {
    if (!C.auth.isOfficer()) { C.toast('출석체크는 임원 이상만 할 수 있습니다.', 'info'); return; }
    var st = A.state;
    C.confirmBox('이 날짜·모임의 출석 기록과 사유를 모두 초기화할까요? (' + C.fmtDay(st.checkDate) + ' · ' + A.session(st.checkSession).label + ')', async function () {
      try {
        await C.db.del('together_attendance/' + st.checkDate + '/' + st.checkSession);
        C.haptic('success');
        C.toast('출석 기록을 초기화했습니다.', 'success');
        A.render(C.$('app'));
      } catch (e) { if (!e.code) C.toast(e.message || '오류', 'error'); }
    });
  };

  /* ---------------- 부서원 관리 모달 ---------------- */
  A.openMembers = function () {
    A.initState();
    var can = C.auth.isOfficer();
    var all = A.members(true);
    var laN = all.filter(A.isLongAbsent).length;
    var activeN = all.filter(function (m) { return m.active !== false && !A.isLongAbsent(m); }).length;
    var rows = all.length ? all.map(function (m) {
      var la = A.isLongAbsent(m);
      var pd = A.phoneDigits(m.phone);
      var contact = pd ? '<div class="member-contact" data-mid="' + C.esc(m.id) + '">' +
        '<a class="mini-btn contact-btn contact-call" data-contact="call" href="tel:' + pd + '" aria-label="' + C.esc(A.displayName(m)) + ' 전화 걸기">📞 전화</a>' +
        '<a class="mini-btn contact-btn contact-sms" data-contact="sms" href="sms:' + pd + '" aria-label="' + C.esc(A.displayName(m)) + ' 문자 보내기">💬 문자</a>' +
        '<button type="button" class="mini-btn contact-btn contact-kakao" data-contact="kakao" onclick="TG.attendance.openKakao(\'' + C.esc(m.id) + '\')" aria-label="' + C.esc(A.displayName(m)) + ' 카톡 열기">💛 카톡</button>' +
        '</div>' : '';
      return '<div class="member-row' + (la ? ' long-absent' : '') + '" data-mid="' + C.esc(m.id) + '">' +
        (can ? '<span class="drag-handle" title="끌어서 순서 변경" aria-label="순서 변경 손잡이" data-drag="' + C.esc(m.id) + '">≡</span>' : '') +
        '<div class="member-main"><b>' + C.esc(A.displayName(m)) + '</b> ' + (m.role ? '<span class="muted small">' + C.esc(m.role) + '</span>' : '') +
        (la ? ' <span class="pill la-badge">장기결석</span>' : '') + (m.active ? '' : ' <span class="pill todo">비활성</span>') +
        (la && m.longAbsentReason ? '<div class="la-reason">사유: ' + C.esc(m.longAbsentReason) + '</div>' : '') +
        '<div class="muted small">' + [m.phone, m.birth ? '🎂 ' + m.birth : '', m.note ? '📝 ' + m.note : ''].filter(Boolean).map(C.esc).join(' · ') + '</div>' +
        contact + '</div>' +
        '<div class="entry-acts"><button type="button" class="mini-btn" onclick="TG.attendance.openMemberForm(\'' + C.esc(m.id) + '\')">✏️ 수정</button>' +
        (can ? '<button type="button" class="mini-btn' + (la ? ' ok' : '') + '" data-la-toggle="' + C.esc(m.id) + '" onclick="TG.attendance.toggleLongAbsent(\'' + C.esc(m.id) + '\')">' + (la ? '장기결석 해제' : '장기결석') + '</button>' : '') +
        '<button type="button" class="mini-btn ' + (m.active ? '' : 'ok') + '" onclick="TG.attendance.toggleMember(\'' + C.esc(m.id) + '\')">' + (m.active ? '⏸ 비활성' : '▶ 활성') + '</button>' +
        '<button type="button" class="mini-btn danger" onclick="TG.attendance.deleteMember(\'' + C.esc(m.id) + '\')">🗑</button></div></div>';
    }).join('') : '<div class="empty">등록된 부서원이 없습니다.</div>';
    var html = '<div class="member-tools"><button type="button" class="btn primary small" id="addMemberBtn" onclick="TG.attendance.openMemberForm()">➕ 부서원 추가</button>' +
      '<span class="muted small">총 ' + all.length + '명 · 출석 대상 ' + activeN + '명' + (laN ? ' · 장기결석 ' + laN + '명' : '') + '</span></div>' +
      '<div class="member-list" id="memberList">' + rows + '</div>' +
      '<div class="foot-note">≡ 손잡이를 위아래로 끌어 순서를 바꿀 수 있습니다 · 장기결석은 출석률·통계·개근상에서 제외되고, 해제하면 다시 포함됩니다 · 비활성은 모든 목록에서 제외됩니다(기존 출석 기록은 보존).</div>';
    C.modal('👥 부서원 관리', html, { wide: true });
    A.bindMemberDrag();
  };

  /* ---------------- 드래그 앤 드롭 순서 변경 (마우스 Pointer + 모바일 터치) ---------------- */
  A.memberRowIds = function (list) {
    var rows = list ? list.querySelectorAll('.member-row') : [];
    var ids = [];
    for (var i = 0; i < rows.length; i++) { var id = rows[i].getAttribute('data-mid'); if (id) ids.push(id); }
    return ids;
  };
  A.applyOrder = async function (ids) {
    if (!C.auth.isOfficer()) { C.toast('부서원 관리는 임원 이상만 할 수 있습니다.', 'info'); return 0; }
    var src = C.data.together_members || {}, changed = [];
    for (var i = 0; i < (ids || []).length; i++) {
      var id = ids[i], m = src[id]; if (!m) continue;
      var next = i + 1;
      if (Number(m.order) !== next) changed.push({ id: id, order: next });
    }
    for (var j = 0; j < changed.length; j++) {
      await C.db.patch('together_members/' + changed[j].id, { order: changed[j].order, updatedAt: Date.now() });
    }
    return changed.length;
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
        C.haptic('check');
        A.applyOrder(endIds).then(function (n) {
          if (n) C.toast('부서원 순서를 저장했습니다.', 'success');
          A.openMembers();
          if (C.ui.tab === 'meeting') A.render(C.$('app'));
        }, function () { A.openMembers(); });
      }
    }
    document.addEventListener('pointermove', onMove, { passive: false });
    document.addEventListener('pointerup', onEnd, false);
    document.addEventListener('pointercancel', onEnd, false);
  };

  A.openMemberForm = function (id) {
    if (!C.auth.isOfficer()) { C.toast('부서원 관리는 임원 이상만 할 수 있습니다.', 'info'); return; }
    var m = id ? (C.data.together_members || {})[id] : null;
    var users = C.data.together_users || {};
    var opts = '<option value="">— 연결 안 함 —</option>';
    for (var k in users) {
      var u = users[k]; if (!u || u.deletedAt || u.status === 'pending') continue;
      opts += '<option value="' + C.esc(k) + '"' + (m && m.userKey === k ? ' selected' : '') + '>' + C.esc((u.name || u.id) + ' (' + (u.id || '') + ')') + '</option>';
    }
    var g = m && m.gender ? m.gender : '';
    var la = !!(m && m.longAbsent === true);
    var html = '<div class="form-grid">' +
      '<label class="cfg-lab">이름 *<input class="input" id="mfName" type="text" value="' + C.esc(m ? m.name || '' : '') + '" placeholder="이름"></label>' +
      '<label class="cfg-lab">직분 / 기수<input class="input" id="mfRole" type="text" value="' + C.esc(m ? m.role || '' : '') + '" placeholder="예: 임원 / 2기"></label>' +
      '<label class="cfg-lab">연락처<input class="input" id="mfPhone" type="tel" value="' + C.esc(m ? m.phone || '' : '') + '" placeholder="010-0000-0000"></label>' +
      '<label class="cfg-lab">생일<input class="input" id="mfBirth" type="date" value="' + C.esc(m ? m.birth || '' : '') + '"></label>' +
      '</div>' +
      '<div class="cfg-lab">형제 / 자매 <span class="muted small">이름 뒤에 붙는 표시</span></div>' +
      '<div class="gender-pick" id="mfGenderPick" role="radiogroup" aria-label="형제·자매 구분">' +
      '<label class="gender-opt' + (g === 'b' ? ' on' : '') + '"><input type="radio" name="mfGender" id="mfGenderB" value="b"' + (g === 'b' ? ' checked' : '') + ' onclick="TG.attendance.pickGender(\'b\')"> 형제 <b>b</b></label>' +
      '<label class="gender-opt' + (g === 's' ? ' on' : '') + '"><input type="radio" name="mfGender" id="mfGenderS" value="s"' + (g === 's' ? ' checked' : '') + ' onclick="TG.attendance.pickGender(\'s\')"> 자매 <b>s</b></label>' +
      '<button type="button" class="mini-btn gender-clear" id="mfGenderNone" onclick="TG.attendance.pickGender(\'\')">지정 안 함</button>' +
      '</div>' +
      '<label class="flabel" for="mfNote">메모</label><textarea class="input textarea" id="mfNote" rows="2" placeholder="메모">' + C.esc(m ? m.note || '' : '') + '</textarea>' +
      '<label class="flabel" for="mfUser">연결 계정 (선택)</label><select class="input" id="mfUser">' + opts + '</select>' +
      '<label class="keep-line"><input type="checkbox" id="mfActive"' + (!m || m.active !== false ? ' checked' : '') + '> 활성 (출석체크·통계에 포함)</label>' +
      '<label class="keep-line"><input type="checkbox" id="mfLongAbsent" onchange="TG.attendance.toggleLongAbsentField(this.checked)"' + (la ? ' checked' : '') + '> 장기결석 (출석률·통계·개근상에서 제외)</label>' +
      '<label class="cfg-lab la-field" id="mfLongAbsentRow" for="mfLongAbsentReason"' + (la ? '' : ' style="display:none"') + '>장기결석 사유' +
      '<input class="input" id="mfLongAbsentReason" type="text" maxlength="60" placeholder="예: 군복무, 학업, 타지 근무, 개인 사정" value="' + C.esc(m ? m.longAbsentReason || '' : '') + '"></label>' +
      '<div class="modal-actions"><button type="button" class="btn ghost" onclick="TG.attendance.openMembers()">← 목록으로</button><button type="button" class="btn primary" id="mfSaveBtn" onclick="TG.attendance.saveMember(\'' + (id ? C.esc(id) : '') + '\')">' + (id ? '수정 저장' : '추가') + '</button></div>';
    C.modal(id ? '✏️ 부서원 수정' : '➕ 부서원 추가', html, { wide: true });
  };

  A.pickGender = function (g) {
    var b = C.$('mfGenderB'), s = C.$('mfGenderS');
    if (b) { b.checked = (g === 'b'); var lb = b.closest ? b.closest('.gender-opt') : null; if (lb) lb.classList.toggle('on', g === 'b'); }
    if (s) { s.checked = (g === 's'); var ls = s.closest ? s.closest('.gender-opt') : null; if (ls) ls.classList.toggle('on', g === 's'); }
    C.haptic('toggle');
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

  A.saveMember = async function (id) {
    try {
      var name = C.val('mfName');
      if (!name) throw new Error('이름을 입력하세요.');
      var la = C.checked('mfLongAbsent');
      var rec = {
        name: name, role: C.val('mfRole'), phone: C.val('mfPhone'), birth: C.val('mfBirth'),
        note: C.val('mfNote'), userKey: C.val('mfUser'), gender: A.memberGenderValue(),
        longAbsent: la, longAbsentReason: la ? C.val('mfLongAbsentReason').slice(0, 60) : '',
        active: la ? true : C.checked('mfActive'), updatedAt: Date.now()
      };
      var btn = C.$('mfSaveBtn'); if (btn) btn.disabled = true;
      if (id) await C.db.patch('together_members/' + id, rec);
      else { rec.createdAt = Date.now(); rec.order = A.nextOrder(); await C.db.post('together_members', rec); }
      C.toast(id ? '부서원 정보가 수정되었습니다.' : '부서원이 추가되었습니다.', 'success');
      A.openMembers();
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
      C.haptic('toggle');
      C.toast(on ? (A.displayName(m) + ' 님을 장기결석으로 등록했습니다.') : (A.displayName(m) + ' 님의 장기결석을 해제했습니다.'), 'success');
      A.openMembers();
      if (C.ui.tab === 'meeting') A.render(C.$('app'));
    } catch (e) {}
  };
  A.deleteMember = function (id) {
    var m = (C.data.together_members || {})[id]; if (!m) return;
    C.confirmBox('「' + m.name + '」 부서원을 삭제할까요? (기존 출석 기록은 남지만 명단에서 사라집니다)', async function () {
      try { await C.db.del('together_members/' + id); C.toast('삭제되었습니다.'); A.openMembers(); if (C.ui.tab === 'meeting') A.render(C.$('app')); } catch (e) {}
    });
  };

  /* ---------------- 통계 계산 ---------------- */
  A.years = function () {
    var set = {}, t = C.today();
    set[+t.slice(0, 4)] = 1;
    var att = C.data.together_attendance || {};
    for (var d in att) { var y = +String(d).slice(0, 4); if (y) set[y] = 1; }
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
    Object.keys(att).filter(function (d) { return d >= range.from && d <= range.to; }).sort().forEach(function (date) {
      sessions.forEach(function (s) {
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
        meetings.push({ date: date, session: s.k, counts: c, total: c.present + c.late + c.absent, attend: c.present + c.late, rate: c.present + c.late + c.absent ? Math.round((c.present + c.late) / (c.present + c.late + c.absent) * 100) : 0 });
      });
    });
    var tot = { present: 0, late: 0, absent: 0 };
    meetings.forEach(function (m) { tot.present += m.counts.present; tot.late += m.counts.late; tot.absent += m.counts.absent; });
    var totAll = tot.present + tot.late + tot.absent;
    var overall = {
      meetings: meetings.length,
      present: tot.present, late: tot.late, absent: tot.absent,
      rate: totAll ? Math.round((tot.present + tot.late) / totAll * 100) : null,
      avg: meetings.length ? Math.round((tot.present + tot.late) / meetings.length * 10) / 10 : null,
      maxAttend: meetings.reduce(function (mx, m) { return Math.max(mx, m.attend); }, 0)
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
    return { range: range, sessionFilter: sessionFilter, sessions: sessions, members: per, meetings: meetings, overall: overall };
  };

  A.awards = function (year, quarter) {
    var sm = (quarter - 1) * 3 + 1;
    var from = year + '-' + p2(sm) + '-01', to = C.monthEnd(year + '-' + p2(sm + 2) + '-01');
    var members = A.rosterMembers();
    var recDates = { sat: [], sun: [], wed: [] }, allKeys = [];
    var att = C.data.together_attendance || {};
    Object.keys(att).filter(function (d) { return d >= from && d <= to; }).sort().forEach(function (date) {
      A.SESSIONS.forEach(function (s) {
        if (!A.hasMarks(date, s.k)) return;
        recDates[s.k].push(date);
        allKeys.push({ date: date, session: s.k });
      });
    });
    var out = { year: year, quarter: quarter, from: from, to: to, counts: { sat: recDates.sat.length, sun: recDates.sun.length, wed: recDates.wed.length, all: allKeys.length }, winners: { sat: null, sun: null, wed: null, all: null } };
    ['wed', 'sat', 'sun'].forEach(function (k) {
      if (!recDates[k].length) { out.winners[k] = null; return; }
      out.winners[k] = members.filter(function (m) { return recDates[k].every(function (d) { return A.attVal(d, k, m.id) === 'present'; }); });
    });
    if (allKeys.length) out.winners.all = members.filter(function (m) { return allKeys.every(function (x) { return A.attVal(x.date, x.session, m.id) === 'present'; }); });
    out.memberCount = members.length;
    return out;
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
    A.render(C.$('app'));
  };
  A.setAward = function (k, v) { A.state.award[k] = +v; A.render(C.$('app')); };
  A.setMemberSearch = function (v) {
    A.state.stats.search = v;
    var wrap = C.$('statMembersWrap'); if (wrap) wrap.innerHTML = A.membersTableHtml();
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
    var sFilter = '<div class="chip-row">' +
      [['all', '전체']].concat(A.SESSIONS.map(function (s) { return [s.k, s.label]; })).map(function (s) {
        return '<button type="button" class="chip' + (st.session === s[0] ? ' active' : '') + '" data-sf="' + s[0] + '" onclick="TG.attendance.setStat(\'session\',\'' + s[0] + '\')">' + s[1] + '</button>';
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
          return '<tr><td>' + C.fmtShort(m.date) + '</td><td>' + A.session(m.session).short + '</td><td>' + m.counts.present + '</td><td>' + m.counts.late + '</td><td>' + m.counts.absent + '</td><td>' + m.rate + '%</td></tr>';
        }).join('') + '</tbody></table></div></div>';
    } else {
      chartHtml = '<div class="card"><div class="card-title" style="margin-bottom:6px">📈 모임별 출석 인원 추이</div><div class="empty">이 기간에는 기록된 출석이 없습니다.</div></div>';
    }

    // 개인별 통계
    var awards = A.awards(A.state.award.year, A.state.award.quarter);
    var awardYears = A.years();
    var q = A.state.award;
    var winHtml = function (key, label, cls) {
      var w = awards.winners[key];
      if (w == null) return '<div class="award-row"><span class="award-cat ' + cls + '">' + label + '</span><span class="muted small">기록 없음</span></div>';
      return '<div class="award-row"><span class="award-cat ' + cls + '">' + label + '</span>' +
        (w.length ? w.map(function (m) { return '<span class="award-badge">🏆 ' + C.esc(A.displayName(m)) + '</span>'; }).join('') : '<span class="muted small">해당 없음</span>') + '</div>';
    };
    var laN = A.longAbsentMembers().length;
    var awardHtml = '<div class="card award-card" id="awardCard">' +
      '<div class="card-head"><div><div class="card-title">🏆 분기별 개근상</div><div class="card-sub">선택한 분기에 기록된 모든 출첵 날짜에 <b>모두 출석</b>(지각·결석 제외)한 부서원</div></div></div>' +
      '<div class="award-controls"><select class="input sm" id="awardYear" onchange="TG.attendance.setAward(\'year\',this.value)">' + awardYears.map(function (y) { return '<option value="' + y + '"' + (y === q.year ? ' selected' : '') + '>' + y + '년</option>'; }).join('') + '</select>' +
      '<div class="chip-row">' + [1, 2, 3, 4].map(function (qq) { return '<button type="button" class="chip' + (qq === q.quarter ? ' active' : '') + '" data-aq="' + qq + '" onclick="TG.attendance.setAward(\'quarter\',' + qq + ')">' + qq + '분기</button>'; }).join('') + '</div></div>' +
      '<div class="muted small" style="margin:4px 0 8px">' + q.year + '년 ' + q.quarter + '분기 (' + awards.from + ' ~ ' + awards.to + ') · 출석 대상 ' + awards.memberCount + '명 기준' + (laN ? ' · 장기결석 ' + laN + '명 제외' : '') + '</div>' +
      winHtml('wed', '수요말씀 개근 (' + awards.counts.wed + '일)', 'wed') +
      winHtml('sat', '청년회교제 개근 (' + awards.counts.sat + '일)', 'sat') +
      winHtml('sun', '주일말씀 개근 (' + awards.counts.sun + '일)', 'sun') +
      winHtml('all', '전체(수+토+일) 개근 (' + awards.counts.all + '모임)', 'all') +
      '</div>';

    return '<div class="stat-controls card">' + pTypeSeg +
      '<div class="stat-picker">' + yearSel + periodSel + '</div>' + sFilter + '</div>' +
      summary + A.longAbsentNoteHtml() + chartHtml +
      '<div class="card"><div class="card-head"><div><div class="card-title">👤 개인별 출석 통계</div><div class="card-sub">부서원 순서 · 이름을 누르면 날짜별 상세 이력</div></div>' +
      '<input class="input sm" id="statSearch" type="search" placeholder="🔍 이름 검색" value="' + C.esc(st.search) + '" oninput="TG.attendance.setMemberSearch(this.value)"></div>' +
      '<div id="statMembersWrap">' + A.membersTableHtml() + '</div></div>' +
      awardHtml;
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
        '<td><button type="button" class="linklike member-link" onclick="TG.attendance.openMemberDetail(\'' + C.esc(m.id) + '\')">' + C.esc(m.displayName || m.name) + '</button>' + (m.role ? ' <span class="muted small">' + C.esc(m.role) + '</span>' : '') + '</td>' +
        cols.map(function (s) {
          var x = m.sessions[s.k];
          return '<td>' + x.present + (x.late ? '<span class="muted small">+' + x.late + '</span>' : '') + '</td><td>' + x.absent + '</td>';
        }).join('') +
        '<td><b>' + (m.total.rate == null ? '—' : m.total.rate + '%') + '</b></td></tr>';
    }).join('');
    return '<div class="table-wrap"><table class="tbl mem-tbl" id="statMembersTbl"><thead>' + head + '</thead><tbody id="statMembersBody">' + body + '</tbody></table></div>' +
      '<div class="foot-note">표는 옆으로 밀어서 볼 수 있습니다 · 출석 칸의 작은 숫자(+)는 지각 횟수 · 결석에는 미체크 포함</div>';
  };

  A.openMemberDetail = function (memberId) {
    var m = (C.data.together_members || {})[memberId]; if (!m) return;
    var st = A.state.stats;
    var range = A.periodOf(st);
    var res = A.compute(range, st.session, A.members(false));
    var me = null; res.members.forEach(function (x) { if (x.id === memberId) me = x; });
    var rows = res.meetings.slice().sort(function (a, b) { return b.date.localeCompare(a.date) || a.session.localeCompare(b.session); }).map(function (mt) {
      var v = A.attVal(mt.date, mt.session, memberId) || 'absent';
      var lbl = A.attVal(mt.date, mt.session, memberId) ? A.STATUS_LABEL[v] : '결석(미체크)';
      var cls = v === 'present' ? 'ok' : (v === 'late' ? 'late' : 'absent');
      var rsn = A.attReason(mt.date, mt.session, memberId);
      return '<tr><td>' + C.fmtShort(mt.date) + '</td><td>' + A.session(mt.session).label + '</td><td><span class="pill ' + cls + '">' + lbl + '</span></td>' +
        '<td class="att-reason-cell">' + (rsn ? C.esc(rsn) : '<span class="muted small">—</span>') + '</td></tr>';
    }).join('');
    var html = '<div class="detail-sum">' +
      '<div class="stat-tiles">' +
      '<div class="stat-tile"><div class="stat-l">출석</div><div class="stat-v">' + (me ? me.total.present : 0) + '</div></div>' +
      '<div class="stat-tile"><div class="stat-l">지각</div><div class="stat-v">' + (me ? me.total.late : 0) + '</div></div>' +
      '<div class="stat-tile"><div class="stat-l">결석(미체크 포함)</div><div class="stat-v">' + (me ? me.total.absent : 0) + '</div></div>' +
      '<div class="stat-tile"><div class="stat-l">출석률</div><div class="stat-v">' + (me && me.total.rate != null ? me.total.rate + '%' : '—') + '</div></div>' +
      '</div></div>' +
      '<div class="muted small" style="margin:8px 0">' + C.esc(A.displayName(m)) + ' · ' + range.label + ' · 기록된 모임 ' + res.meetings.length + '회</div>' +
      (rows ? '<div class="table-wrap"><table class="tbl att-detail-tbl" id="attDetailTbl"><thead><tr><th>날짜</th><th>모임</th><th>나의 상태</th><th>사유</th></tr></thead><tbody>' + rows + '</tbody></table></div>' : '<div class="empty">기록된 모임이 없습니다.</div>');
    C.modal('👤 ' + A.displayName(m) + ' 출석 상세', html, { wide: true });
  };

  /* 낙관적 데이터 반영 직후(0ms) 열려 있는 부서원 관리 모달도 같은 프레임에 갱신 */
  if (C.onDataHooks && C.onDataHooks.push) {
    C.onDataHooks.push(function (sub) {
      sub = String(sub || '');
      if (sub.indexOf('together_members') !== 0) return;
      if (C.$('memberList') && C.$('addMemberBtn')) { try { A.openMembers(); } catch (e) {} }
    });
  }
})();
