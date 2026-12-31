/* 동행부 앱 — admin: 내 정보 · 회원 승인/역할/삭제 · JSON 백업·복원 · together_* 보안 규칙 안내 */
(function () {
  'use strict';
  var C = TG;
  var D = {};
  C.admin = D;

  D.RULES_SNIPPET =
    '  "together_users": { ".read": true, ".write": true },\n' +
    '  "together_members": { ".read": true, ".write": true },\n' +
    '  "together_fellowship": { ".read": true, ".write": true },\n' +
    '  "together_events": { ".read": true, ".write": true },\n' +
    '  "together_mission_config": { ".read": true, ".write": true },\n' +
    '  "together_mission_piece": { ".read": true, ".write": true },\n' +
    '  "together_mission_mcheyne": { ".read": true, ".write": true },\n' +
    '  "together_mission_thanks": { ".read": true, ".write": true },\n' +
    '  "together_mission_prayer": { ".read": true, ".write": true },\n' +
    '  "together_attendance": { ".read": true, ".write": true },\n' +
    '  "together_accounting": { ".read": true, ".write": true },\n' +
    '  "together_meta": { ".read": true, ".write": true },\n' +
    '  "together_edit_locks": { ".read": true, ".write": true },\n' +
    '  "together_edit_backups": { ".read": true, ".write": true },\n' +
    '  "together_change_log": { ".read": true, ".write": true }';

  D.setView = function (v) {
    if ((v === 'rules' || v === 'history') && !C.auth.isAdmin()) {
      C.toast('오너·관리자만 열 수 있습니다.', 'info');
      v = 'me';
    }
    if (v === 'history') { D._historyLoaded = false; D._historyError = null; }
    C.ui.adView = v; C.saveRoute(); D.render(C.$('app'));
  };

  D.render = function (root) {
    if (!root) return;
    var me = C.auth.me(); if (!me) return;
    var isAdmin = C.auth.isAdmin();
    var v = C.ui.adView || 'me';
    /* 보안 규칙은 오너·관리자만 — 직접 상태로 들어와도 차단하고 내 정보로 되돌림 */
    if ((v === 'rules' || v === 'history') && !isAdmin) {
      C.ui.adView = 'me'; v = 'me';
      C.toast('오너·관리자만 열 수 있습니다.', 'info');
    }
    var tabs = [['me', '👤 내 정보'], ['users', '🛡️ 회원 관리']];
    if (isAdmin) tabs.push(['history', '📜 변경 이력']);
    tabs.push(['backup', '💾 백업·복원']);
    if (isAdmin) tabs.push(['rules', '🔐 보안 규칙']);
    var seg = '<div class="seg ad-seg">' + tabs.map(function (t) {
      return '<button class="seg-btn' + (v === t[0] ? ' active' : '') + '" data-ad="' + t[0] + '" onclick="TG.admin.setView(\'' + t[0] + '\')">' + t[1] + '</button>';
    }).join('') + '</div>';
    var body = v === 'users' ? D.renderUsers() : (v === 'history' ? D.renderHistory() : (v === 'backup' ? D.renderBackup() : (v === 'rules' ? D.renderRules() : D.renderMe())));
    root.innerHTML = '<div class="page" data-ad="' + v + '">' + seg + body + '</div>';
    if (v === 'history' && isAdmin && !D._historyLoaded && !D._historyLoading) {
      try { D.loadHistory(); } catch (e0) {}
    }
    /* 1225-98: 자동 백업 목록은 작은 색인(_daily_index)만 읽어서 보여 준다 */
    if (v === 'backup' && isAdmin && !D._autoBkLoaded && !D._autoBkLoading) {
      try { D.loadAutoBackups(); } catch (e1) {}
    }
  };

  /* ---------------- 내 정보 ---------------- */
  D.renderMe = function () {
    var me = C.auth.me(); if (!me) return '';
    var rec = (C.data.together_users || {})[me.key] || {};
    return '<div class="card">' +
      '<div class="card-head"><div><div class="card-title">👤 내 계정</div><div class="card-sub">' + C.roleBadge(rec.role || me.role || 'member') + ' ' + (rec.status === 'pending' ? '<span class="pill todo">승인 대기</span>' : '<span class="pill ok">승인됨</span>') + '</div></div></div>' +
      '<div class="kv"><span>아이디</span><b>' + C.esc(rec.id || me.id || '') + '</b></div>' +
      '<div class="kv"><span>이름</span><b>' + C.esc(rec.name || me.name || '') + '</b></div>' +
      '<div class="kv"><span>가입일</span><b>' + C.tsFmt(rec.createdAt) + '</b></div>' +
      '<div class="kv"><span>최근 접속</span><b>' + C.tsFmt(rec.lastSeenAt) + '</b></div>' +
      '</div>' +
      D.renderNotifPrefsCard(me) +
      '<div class="card">' +
      '<div class="card-title" style="margin-bottom:8px">✏️ 이름 변경</div>' +
      '<div class="field-with-btn"><input class="input" id="meName" type="text" value="' + C.esc(rec.name || me.name || '') + '" maxlength="20" placeholder="이름">' +
      '<button type="button" class="btn primary" id="meNameBtn" onclick="TG.admin.saveName()">저장</button></div>' +
      '</div>' +
      '<div class="card">' +
      '<div class="card-title" style="margin-bottom:8px">🔑 비밀번호 변경</div>' +
      '<label class="flabel" for="meCurPw">현재 비밀번호</label><input class="input" id="meCurPw" type="password" autocomplete="current-password">' +
      '<label class="flabel" for="meNewPw">새 비밀번호</label><input class="input" id="meNewPw" type="password" autocomplete="new-password" placeholder="4자 이상">' +
      '<label class="flabel" for="meNewPw2">새 비밀번호 확인</label><input class="input" id="meNewPw2" type="password" autocomplete="new-password">' +
      '<div class="btn-row"><button type="button" class="btn primary" id="mePwBtn" onclick="TG.admin.savePw()">비밀번호 변경</button></div>' +
      '</div>' +
      '<div class="btn-row"><button type="button" class="btn ghost" id="logoutBtn2" onclick="TG.auth.logout()">🚪 로그아웃</button></div>';
  };
  D.saveName = async function () {
    try { await C.auth.changeName(C.val('meName')); C.app.render(); } catch (e) { if (!e.code) C.toast(e.message || '오류', 'error'); var b = C.$('meNameBtn'); if (b) b.disabled = false; }
  };

  /* ---------------- 개인별 출석체크 알림 설정 (together_users/<userKey>/notifPrefs) ---------------- */
  D.renderNotifPrefsCard = function (me) {
    var p = C.notifPrefs(me.key);
    var row = function (k, dayLabel) {
      var x = p[k];
      return '<div class="notif-row" data-nk="' + k + '">' +
        '<label class="notif-day"><input type="checkbox" id="notif_' + k + '_on"' + (x.on ? ' checked' : '') + '> ' + dayLabel +
        ' <span class="muted small">(' + C.esc(x.label) + ')</span></label>' +
        '<input class="input notif-time" id="notif_' + k + '_time" type="time" value="' + C.esc(x.time) + '" aria-label="' + dayLabel + ' ' + C.esc(x.label) + ' 알림 시간">' +
        '</div>';
    };
    return '<div class="card" id="notifPrefsCard">' +
      '<div class="card-head"><div><div class="card-title">🔔 출석체크 알림 설정</div>' +
      '<div class="card-sub">개인 계정별 설정 · 기본값 수 19:00 · 토 18:30 · 일 10:30</div></div>' +
      '<label class="notif-all"><input type="checkbox" id="notif_enabled"' + (p.enabled ? ' checked' : '') + '> 전체</label></div>' +
      row('wed', '수요일') + row('sat', '토요일') + row('sun', '주일') +
      '<div class="btn-row"><button type="button" class="btn primary" id="notifPrefsSaveBtn" onclick="TG.admin.saveNotifPrefs()">알림 설정 저장</button></div>' +
      '<div class="btn-row"><button type="button" class="btn" id="notifPushBtn" onclick="TG.push.enableFromCard()">' +
        ((window.TG.push && TG.push.permission() === 'granted') ? '🔔 폰 알림 켜짐 (다시 등록)' : '🔔 폰 알림 받기') + '</button></div>' +
      '<div class="foot-note" id="notifPushHint">요일·시간만 저장해서는 알림이 오지 않아요. 「폰 알림 받기」를 눌러 허용까지 해야 설정하신 요일·시간에 폰 상단바로 알림이 와요. 크롬으로 홈 화면에 앱을 추가한 뒤 여는 게 가장 확실해요.</div>' +
      '</div>';
  };
  D.readNotifPrefsFromInputs = function () {
    var d = C.NOTIF_DEFAULTS;
    var t = function (k) { var v = C.val('notif_' + k + '_time'); return C.validHm(v) ? v : d[k].time; };
    return {
      enabled: C.checked('notif_enabled'),
      wed: { on: C.checked('notif_wed_on'), time: t('wed'), label: d.wed.label },
      sat: { on: C.checked('notif_sat_on'), time: t('sat'), label: d.sat.label },
      sun: { on: C.checked('notif_sun_on'), time: t('sun'), label: d.sun.label }
    };
  };
  D.saveNotifPrefs = async function () {
    var me = C.auth.me(); if (!me) return false;
    var prefs = D.readNotifPrefsFromInputs();
    var pr = C.db.patch('together_users/' + me.key, { notifPrefs: prefs });
    C.toast('알림 설정이 저장되었습니다.', 'success');
    try { await pr; return true; }
    catch (e) { if (!e.code) C.toast(e.message || '오류', 'error'); return false; }
  };
  D.savePw = async function () {
    var b = C.$('mePwBtn'); if (b) b.disabled = true;
    try { await C.auth.changePassword(C.val('meCurPw'), C.val('meNewPw'), C.val('meNewPw2')); C.render(C.$('app')); }
    catch (e) { if (!e.code) C.toast(e.message || '오류', 'error'); if (b) b.disabled = false; }
  };

  /* ---------------- 회원 관리 ---------------- */
  D.renderUsers = function () {
    var me = C.auth.me();
    if (!C.auth.isAdmin()) return '<div class="card"><div class="empty">회원 관리는 오너/관리자만 볼 수 있습니다. 🔒</div></div>';
    var users = C.data.together_users || {};
    var list = [];
    for (var k in users) { var u = users[k]; if (!u || u.deletedAt) continue; list.push(Object.assign({ key: k }, u)); }
    var ord = { owner: 0, admin: 1, officer: 2, member: 3 };
    list.sort(function (a, b) {
      var pa = a.status === 'pending' ? 0 : 1, pb = b.status === 'pending' ? 0 : 1;
      return (pa - pb) || (ord[a.role] - ord[b.role]) || String(a.name || '').localeCompare(String(b.name || ''), 'ko');
    });
    var pending = list.filter(function (u) { return u.status === 'pending'; }).length;
    var cards = list.map(function (u) {
      var mine = u.key === me.key;
      var manageable = C.auth.canManage(u);
      var statusPill = u.role === 'owner' && u.status !== 'pending' ? '<span class="pill ok">승인됨</span>' : (u.status === 'pending' ? '<span class="pill todo">승인 대기</span>' : '<span class="pill ok">승인됨</span>');
      var roleSel;
      if (mine || u.role === 'owner' || !manageable) {
        roleSel = C.roleBadge(u.role);
      } else {
        var opts = (me.role === 'owner') ? ['admin', 'officer', 'member'] : ['officer', 'member'];
        roleSel = '<select class="input sm role-sel" data-role-for="' + C.esc(u.key) + '" onchange="TG.admin.changeRole(\'' + C.esc(u.key) + '\',this.value)">' +
          opts.map(function (r) { return '<option value="' + r + '"' + (u.role === r ? ' selected' : '') + '>' + C.ROLE_ICON[r] + ' ' + C.roleName(r) + '</option>'; }).join('') + '</select>';
      }
      var missionOn = C.missions ? C.missions.isParticipant(u.key) : false;
      var missionRow = u.status === 'pending' ? '' :
        '<div class="user-mission"><span class="muted small">🎯 미션 참여</span>' +
        '<button type="button" class="mini-btn mission-toggle' + (missionOn ? ' ok' : '') + '" data-mission="' + C.esc(u.key) + '" onclick="TG.admin.toggleMission(\'' + C.esc(u.key) + '\')">' + (missionOn ? '참여 중 ✓' : '미참여') + '</button></div>';
      return '<div class="card user-card" data-user="' + C.esc(u.key) + '">' +
        '<div class="user-head"><div><b>' + C.esc(u.name || u.id) + '</b> <span class="muted small">@' + C.esc(u.id || '') + '</span> ' + statusPill +
        '<div class="muted small">가입 ' + C.tsFmt(u.createdAt) + '</div>' +
        (function () {
          var seen = C.lastSeenInfo(u.lastSeenAt);
          return '<div class="user-last-seen' + (seen.none ? ' none' : '') + '" title="' + C.esc(seen.full) + '" aria-label="' + C.esc(seen.full) + '">' + C.esc(seen.none ? seen.short : ('최근 접속 ' + seen.short)) + '</div>';
        })() + '</div>' +
        '<div class="user-role">' + roleSel + '</div></div>' +
        missionRow +
        (manageable ? '<div class="user-acts">' +
          (u.status === 'pending' ? '<button type="button" class="btn primary small approve-btn" data-approve="' + C.esc(u.key) + '" onclick="TG.admin.approve(\'' + C.esc(u.key) + '\')">✅ 승인</button>' : '') +
          '<button type="button" class="btn ghost small" data-reset="' + C.esc(u.key) + '" onclick="TG.admin.resetPw(\'' + C.esc(u.key) + '\')">🔑 비밀번호 초기화</button>' +
          '<button type="button" class="btn ghost small danger" data-del="' + C.esc(u.key) + '" onclick="TG.admin.confirmDelete(\'' + C.esc(u.key) + '\')">🗑 계정 삭제</button>' +
          '</div>' : (mine ? '<div class="muted small">내 계정은 여기서 역할을 바꿀 수 없습니다.</div>' : (u.role === 'owner' ? '<div class="muted small">🔒 오너 계정은 다른 사람이 변경할 수 없습니다.</div>' : '<div class="muted small">🔒 관리자는 오너·관리자 계정을 변경할 수 없습니다.</div>'))) +
        '</div>';
    }).join('');
    return '<div class="card"><div class="card-head"><div><div class="card-title">🛡️ 회원 관리</div><div class="card-sub">총 ' + list.length + '명 · 승인 대기 ' + pending + '명 · 역할: 오너/관리자/임원/부서원</div></div></div>' +
      '<div class="foot-note">승인 후 로그인할 수 있습니다 · 임원 이상은 미션·출석 관리 권한을 갖고 벌금 집계 대상이 됩니다 · 부서원은 열람 중심입니다.</div></div>' +
      (cards || '<div class="empty">회원이 없습니다.</div>');
  };

  D.approve = async function (key) {
    try { await C.db.patch('together_users/' + key, { status: 'approved', approvedAt: Date.now(), approvedBy: (C.auth.me() || {}).name || '' }); C.toast('승인되었습니다.', 'success'); D.render(C.$('app')); } catch (e) {}
  };
  D.changeRole = async function (key, role) {
    if (['admin', 'officer', 'member'].indexOf(role) < 0) return;
    var tgt = (C.data.together_users || {})[key];
    if (!tgt || !C.auth.canManage(Object.assign({ key: key }, tgt)) || tgt.role === 'owner') { C.toast('이 계정의 역할은 변경할 수 없습니다.', 'info'); D.render(C.$('app')); return; }
    if (C.auth.role() !== 'owner' && role === 'admin') { C.toast('관리자 지정은 오너만 할 수 있습니다.', 'info'); D.render(C.$('app')); return; }
    try { await C.db.patch('together_users/' + key, { role: role, roleChangedAt: Date.now() }); C.toast('역할이 ' + C.roleName(role) + '(으)로 변경되었습니다.', 'success'); D.render(C.$('app')); } catch (e) { D.render(C.$('app')); }
  };
  D.toggleMission = async function (key) {
    if (!C.missions) return;
    var on = !C.missions.isParticipant(key);
    var ok = await C.missions.setParticipant(key, on);
    if (ok) D.render(C.$('app'));
  };
  D.resetPw = function (key) {
    var u = (C.data.together_users || {})[key]; if (!u) return;
    var html = '<p class="confirm-msg"><b>' + C.esc(u.name || u.id) + '</b> 님의 새 비밀번호를 입력하세요.</p>' +
      '<label class="flabel" for="resetPwVal">새 비밀번호</label><input class="input" id="resetPwVal" type="text" autocomplete="off" placeholder="4자 이상">' +
      '<div class="modal-actions"><button type="button" class="btn ghost" onclick="TG.closeModal()">취소</button><button type="button" class="btn primary" id="resetPwBtn" onclick="TG.admin.doResetPw(\'' + C.esc(key) + '\')">초기화</button></div>';
    C.modal('🔑 비밀번호 초기화', html);
  };
  D.doResetPw = async function (key) {
    var np = C.val('resetPwVal');
    if (!np || np.length < 4) { C.toast('4자 이상 입력하세요.', 'error'); return; }
    var b = C.$('resetPwBtn'); if (b) b.disabled = true;
    try {
      var salt = C.newSalt(); var hash = await C.sha256(salt + np);
      await C.db.patch('together_users/' + key, { salt: salt, hash: hash, pwResetAt: Date.now() });
      C.closeModal(); C.toast('비밀번호가 초기화되었습니다. 새 비밀번호를 본인에게 알려 주세요.', 'success');
    } catch (e) { if (!e.code) C.toast(e.message || '오류', 'error'); if (b) b.disabled = false; }
  };
  D.confirmDelete = function (key) {
    var u = (C.data.together_users || {})[key]; if (!u) return;
    C.confirmBox('「' + (u.name || u.id) + '」 계정을 삭제할까요? 되돌릴 수 없습니다.', async function () {
      try { await C.db.del('together_users/' + key); C.toast('계정이 삭제되었습니다.'); D.render(C.$('app')); } catch (e) {}
    });
  };

  /* ---------------- 1225-75: 변경 이력 뷰 · 항목별 부분 되돌리기 ----------------
     together_change_log/<scope>/<recordId>/<entryId> 를 오너·관리자만 읽어 최신순으로 보여 준다.
     되돌리기는 그 레코드의 그 필드 하나만 평탄 multi-path PATCH 로 이전 값으로 되돌리고,
     같은 슬롯에 action:'revert' 이력을 새로 남긴다. 사진·인원·다른 항목은 건드리지 않는다. */
  D._historyData = null;
  D._historyLoaded = false;
  D._historyLoading = false;
  D._historyError = null;
  D._historyScope = 'all';
  D._historyQuery = '';
  D.HISTORY_SCOPES = [['all', '전체'], ['fellowship', '교제록'], ['monthly', '월간교제'], ['event', '일정'], ['member', '부서원'], ['accounting', '회계']];
  D.HISTORY_ACTIONS = {
    create: { label: '추가', cls: 'act-create' }, update: { label: '수정', cls: 'act-update' },
    delete: { label: '삭제', cls: 'act-delete' }, revert: { label: '되돌림', cls: 'act-revert' }
  };
  D._historyTime = function (ts) { return C.tsFmt(ts).replace(/\./g, '-'); };
  D._historyValueText = function (scope, field, v) {
    if (v == null || v === '') return '';
    if (Array.isArray(v)) {
      if (!v.length) return '';
      if (field === 'pray') return v.map(function (p) { return Array.isArray(p) ? ((p[0] || '') + (p[0] && p[1] ? ' — ' : '') + (p[1] || '')) : String(p); }).filter(Boolean).join('\n');
      if (field === 'checklist') return v.map(function (x) { return (x && x.done ? '✓ ' : '□ ') + String((x && x.text) || ''); }).join('\n');
      if (field === 'duesTypeHistory') return v.map(function (h) { return (h && h.effectiveDate ? h.effectiveDate + ' · ' : '') + (h && h.type === 'nonworker' ? '대학생' : '청년'); }).join('\n');
      if (v.every(function (x) { return typeof x !== 'object'; })) return v.join(', ');
      try { return v.map(function (x) { return JSON.stringify(x); }).join('\n'); } catch (e) { return String(v); }
    }
    if (typeof v === 'boolean') return v ? '예' : '아니오';
    if (scope === 'accounting' && field === 'amount') return C.won(Number(v) || 0);
    if (typeof v === 'object') { try { return JSON.stringify(v); } catch (e) { return String(v); } }
    if (field === 'gender') return v === 'b' ? '형제' : (v === 's' ? '자매' : String(v));
    if (field === 'type' && scope === 'accounting') return v === 'expense' ? '지출' : '수입';
    if (field === 'active') return v ? '활성' : '비활성';
    /* 1225-92: 교제록 본문이 리치 HTML 이면 변경 이력에는 태그 없이 깔끔한 평문으로 보여 준다 */
    if (scope === 'fellowship' && field === 'body' && C.rich && C.rich.isRich(v)) return C.rich.toText(v);
    return String(v);
  };
  D._historyEntries = function () {
    var data = D._historyData || {}, out = [];
    Object.keys(data).forEach(function (scope) {
      var byId = data[scope]; if (!byId || typeof byId !== 'object') return;
      Object.keys(byId).forEach(function (recordId) {
        var entries = byId[recordId]; if (!entries || typeof entries !== 'object') return;
        Object.keys(entries).forEach(function (entryId) {
          var e = entries[entryId];
          if (!e || typeof e !== 'object' || !e.action || !Array.isArray(e.diffs)) return;
          out.push({ scope: scope, recordId: recordId, entryId: entryId, entry: e });
        });
      });
    });
    out.sort(function (a, b) {
      var ta = Number(a.entry.at || 0), tb = Number(b.entry.at || 0);
      if (tb !== ta) return tb - ta;
      return String(b.entryId).localeCompare(String(a.entryId));
    });
    return out;
  };
  D._historyFiltered = function () {
    var scope = D._historyScope || 'all', q = String(D._historyQuery || '').trim().toLowerCase();
    return D._historyEntries().filter(function (row) {
      var e = row.entry, m = C.history.SCOPES[row.scope] || {};
      if (scope !== 'all' && row.scope !== scope) return false;
      if (!q) return true;
      var hay = [row.scope, m.label || '', e.title || '', e.by || '', (D.HISTORY_ACTIONS[e.action] || {}).label || '', row.recordId].join(' ');
      (e.diffs || []).forEach(function (d) {
        hay += ' ' + (d.label || '') + ' ' + (d.field || '') + ' ' + D._historyValueText(row.scope, d.field, d.before) + ' ' + D._historyValueText(row.scope, d.field, d.after);
      });
      return hay.toLowerCase().indexOf(q) >= 0;
    });
  };
  D.historyListHtml = function () {
    var rows = D._historyFiltered();
    if (!rows.length) return '<div class="card"><div class="empty">' + (String(D._historyQuery || '').trim() || (D._historyScope && D._historyScope !== 'all') ? '조건에 맞는 변경 이력이 없습니다.' : '아직 기록된 변경 이력이 없습니다.') + '</div></div>';
    return rows.map(function (row) {
      var e = row.entry, m = C.history.SCOPES[row.scope] || { label: row.scope };
      var act = D.HISTORY_ACTIONS[e.action] || { label: e.action, cls: 'act-update' };
      var canRevertAction = (e.action === 'update' || e.action === 'revert');
      var diffsHtml = (e.diffs || []).map(function (d) {
        var beforeTxt = D._historyValueText(row.scope, d.field, d.before);
        var afterTxt = D._historyValueText(row.scope, d.field, d.after);
        var canRevert = canRevertAction && !d.truncated;
        var btn = canRevert
          ? '<button type="button" class="mini-btn clog-rev" data-scope="' + C.esc(row.scope) + '" data-record="' + C.esc(row.recordId) + '" data-entry="' + C.esc(row.entryId) + '" data-field="' + C.esc(d.field) + '" onclick="TG.admin.revertFromBtn(this)">↩ 이 항목만 되돌리기</button>'
          : '';
        var ba = '<div class="clog-ba">';
        if (beforeTxt) ba += '<div class="clog-before"><span class="clog-mark" aria-hidden="true">−</span><span class="clog-before-txt">' + C.esc(beforeTxt) + '</span></div>';
        if (afterTxt) ba += '<div class="clog-after"><span class="clog-mark" aria-hidden="true">+</span><span class="clog-after-txt">' + C.esc(afterTxt) + '</span></div>';
        if (!beforeTxt && !afterTxt) ba += '<div class="clog-empty">(빈 값)</div>';
        else if (e.action === 'delete' && !afterTxt) ba += '<div class="clog-after"><span class="clog-empty">삭제됨</span></div>';
        ba += '</div>';
        return '<div class="clog-diff" data-field="' + C.esc(d.field) + '">' +
          '<div class="clog-field"><b>' + C.esc(d.label || d.field) + '</b>' + (d.truncated ? '<span class="clog-trunc">긴 내용은 일부만 표시</span>' : '') + btn + '</div>' + ba + '</div>';
      }).join('');
      return '<div class="card clog-entry" data-scope="' + C.esc(row.scope) + '" data-record="' + C.esc(row.recordId) + '" data-entry="' + C.esc(row.entryId) + '">' +
        '<div class="clog-top"><span class="clog-badge ' + act.cls + '">' + C.esc(act.label) + '</span>' +
        '<span class="clog-scope">' + C.esc(m.label || row.scope) + '</span>' +
        '<b class="clog-title">' + C.esc(e.title || row.recordId) + '</b></div>' +
        '<div class="clog-meta">' + C.esc(D._historyTime(e.at)) + ' · ' + C.esc(e.by || '사용자') + '</div>' +
        '<div class="clog-diffs">' + (diffsHtml || '<div class="clog-empty">변경된 내용이 없습니다.</div>') + '</div></div>';
    }).join('');
  };
  D.applyHistoryList = function () {
    if (!D._historyLoaded) return false;
    var box = C.$('clogList'); if (!box) return false;
    box.innerHTML = D.historyListHtml();
    var cnt = C.$('clogCount'); if (cnt) cnt.textContent = D._historyFiltered().length + '건';
    return true;
  };
  D.renderHistory = function () {
    if (!C.auth.isAdmin()) return '<div class="card"><div class="empty">변경 이력은 오너·관리자만 볼 수 있습니다. 🔒</div></div>';
    var curScope = D._historyScope || 'all';
    var chips = D.HISTORY_SCOPES.map(function (s) {
      var on = curScope === s[0];
      return '<button type="button" class="chip clog-chip' + (on ? ' active' : '') + '" data-clog-scope="' + s[0] + '" aria-pressed="' + (on ? 'true' : 'false') + '" onclick="TG.admin.setHistoryScope(\'' + s[0] + '\')">' + s[1] + '</button>';
    }).join('');
    var err = '';
    if (D._historyError) {
      var msg = (D._historyError.status === 401 || D._historyError.status === 403 || D._historyError.code === 'DB_AUTH')
        ? '변경 이력 경로 권한이 필요합니다. 「🔐 보안 규칙」의 <code>together_change_log</code> 규칙을 Firebase 콘솔에 추가해 주세요.'
        : '변경 이력을 불러오지 못했습니다.';
      err = '<div class="notice clog-err" id="clogError">' + msg + '</div>';
    }
    var list = D._historyLoaded ? D.historyListHtml() : '<div class="card"><div class="empty clog-loading">변경 이력을 불러오는 중…</div></div>';
    var count = D._historyLoaded ? D._historyFiltered().length + '건' : '';
    return '<div class="card clog-head">' +
      '<div class="card-head"><div><div class="card-title">📜 변경 이력</div>' +
      '<div class="card-sub">내용이 바뀐 문장·항목을 전→후로 보관 · 레코드마다 최근 50건 자동 유지 · 항목별로 되돌릴 수 있어요</div></div>' +
      '<button type="button" class="mini-btn clog-reload" id="clogReloadBtn" onclick="TG.admin.reloadHistory()">↻ 새로고침</button></div>' +
      '<div class="chip-row clog-filters" id="clogFilters" role="group" aria-label="변경 이력 영역">' + chips + '</div>' +
      '<div class="clog-search-row"><input class="input clog-search" id="clogSearch" type="search" value="' + C.esc(D._historyQuery || '') + '" placeholder="제목·작성자·바뀐 내용 검색" aria-label="변경 이력 검색" oninput="TG.admin.setHistoryQuery(this.value)">' +
      '<span class="muted small clog-count" id="clogCount">' + count + '</span></div>' +
      '</div>' + err + '<div class="clog-list" id="clogList">' + list + '</div>';
  };
  D.loadHistory = function (force) {
    if (D._historyLoading) return D._historyLoading;
    if (D._historyLoaded && !force) return Promise.resolve();
    D._historyLoading = (async function () {
      try {
        var v = await C.api(C.history.PATH, 'GET');
        D._historyData = (v && typeof v === 'object') ? v : {};
        D._historyLoaded = true; D._historyError = null;
      } catch (e) {
        D._historyError = e; D._historyData = D._historyData || {}; D._historyLoaded = true;
      } finally {
        D._historyLoading = false;
        if (C.ui && C.ui.tab === 'admin' && C.ui.adView === 'history') {
          if (!D.applyHistoryList()) { try { D.render(C.$('app')); } catch (e1) {} }
        }
      }
    })();
    return D._historyLoading;
  };
  D.reloadHistory = function () { D._historyLoaded = false; D._historyError = null; return D.loadHistory(true); };
  D.setHistoryScope = function (scope) {
    D._historyScope = (D.HISTORY_SCOPES.some(function (s) { return s[0] === scope; })) ? scope : 'all';
    var box = C.$('clogFilters');
    if (box) Array.prototype.forEach.call(box.querySelectorAll('.clog-chip'), function (b) {
      var on = b.getAttribute('data-clog-scope') === D._historyScope;
      b.classList.toggle('active', on); b.setAttribute('aria-pressed', on ? 'true' : 'false');
    });
    D.applyHistoryList();
  };
  D.setHistoryQuery = function (v) { D._historyQuery = String(v == null ? '' : v); D.applyHistoryList(); };
  D._findHistoryEntry = function (scope, recordId, entryId) {
    var byId = (D._historyData || {})[scope]; if (!byId) return null;
    var entries = byId[recordId]; if (!entries) return null;
    return entries[entryId] || null;
  };
  D.revertFromBtn = function (btn) {
    if (!btn) return Promise.resolve(false);
    return D.revertField(btn.getAttribute('data-scope'), btn.getAttribute('data-record'), btn.getAttribute('data-entry'), btn.getAttribute('data-field'));
  };
  D.revertField = function (scope, recordId, entryId, field) {
    if (!C.auth.isAdmin()) { C.toast('되돌리기는 오너·관리자만 할 수 있습니다.', 'info'); return Promise.resolve(false); }
    var meta = C.history.SCOPES[scope];
    var entry = D._findHistoryEntry(scope, recordId, entryId);
    if (!meta || !entry) { C.toast('변경 이력을 찾을 수 없습니다.', 'error'); return Promise.resolve(false); }
    if (entry.action !== 'update' && entry.action !== 'revert') { C.toast('수정 이력의 항목만 되돌릴 수 있습니다.', 'info'); return Promise.resolve(false); }
    var diff = null;
    (entry.diffs || []).forEach(function (d) { if (!diff && d && d.field === field) diff = d; });
    if (!diff || diff.truncated) { C.toast('이 항목은 되돌릴 수 없습니다.', 'info'); return Promise.resolve(false); }
    var label = diff.label || field;
    var target = (diff.before === undefined) ? null : diff.before;
    var msg = '"' + label + '"만 이전 값으로 되돌릴까요? 다른 항목·사진·인원은 그대로 유지됩니다.';
    return new Promise(function (resolve) {
      C.confirmBox(msg, async function () {
        try {
          var curRec = C.history.currentRecord(scope, recordId);
          if (!curRec) { C.toast('이미 삭제된 기록이라 되돌릴 수 없습니다.', 'info'); resolve(false); return; }
          var curVal = C.clone(curRec[field]);
          var me = C.auth.me() || {};
          var now = Date.now();
          var flat = {};
          flat[recordId + '/' + field] = (target === undefined ? null : target);
          /* 내용 필드 하나만 되돌린다 — 같은 레코드의 updatedAt/updatedBy 메타만 함께 갱신, 사진·인원·다른 항목 불변 */
          flat[recordId + '/updatedAt'] = now;
          flat[recordId + '/updatedBy'] = me.name || me.id || '';
          await C.db.patch(meta.base, flat);
          var from = {}; from[field] = curVal;
          var to = {}; to[field] = target;
          await C.history.log(scope, recordId, 'revert', entry.title || '', from, to, { at: now });
          D._historyLoaded = false;
          await D.loadHistory(true);
          C.toast('「' + label + '」 항목을 이전 값으로 되돌렸습니다.', 'success');
          resolve(true);
        } catch (e) {
          if (!e || !e.code) C.toast((e && e.message) || '되돌리지 못했습니다.', 'error');
          resolve(false);
        }
      });
    });
  };

  /* ---------------- 백업 / 복원 ---------------- */
  D.buildBackup = async function () {
    var out = { app: 'together', version: C.VERSION, exportedAt: new Date().toISOString(), exportedBy: (C.auth.me() || {}).name || '', data: {} };
    var results = await Promise.all(C.PATHS.map(function (p) {
      return C.api(p, 'GET').then(function (v) { return { p: p, v: v }; }, function (e) { return { p: p, err: e }; });
    }));
    results.forEach(function (r) { if (r.err) throw r.err; out.data[r.p] = r.v; });
    return out;
  };
  /* ---------------- 1225-98: 자동 백업 카드 (하루 1번 · 최근 30일 유지 · 복원) ---------------- */
  D._autoBkData = null;
  D._autoBkLoaded = false;
  D._autoBkLoading = false;
  D._autoBkError = null;
  D.lastAutoBackupDownload = null;
  D.lastAutoBackupRestore = null;
  D.autoBackupCountsText = function (counts) {
    counts = counts || {};
    var n = function (k) { return Number(counts[k]) || 0; };
    var mission = n('together_mission_mcheyne') + n('together_mission_prayer') + n('together_mission_piece') + n('together_mission_thanks');
    return '부서원 ' + n('together_members') + ' · 일정 ' + n('together_events') + ' · 교제록 ' + n('together_fellowship') +
      ' · 출석 ' + n('together_attendance') + ' · 회계 ' + n('together_accounting') + ' · 미션 ' + mission;
  };
  D.autoBackupKb = function (bytes) {
    var kb = (Number(bytes) || 0) / 1024;
    if (kb >= 100) return Math.round(kb) + ' KB';
    return (Math.round(kb * 10) / 10) + ' KB';
  };
  D.autoBackupStatusText = function () {
    if (!D._autoBkLoaded) return D._autoBkError ? '자동 백업 목록을 불러오지 못했습니다.' : '자동 백업 목록을 불러오는 중…';
    var idx = D._autoBkData || {}, dates = Object.keys(idx).filter(function (d) { return C.isYmd(d) && idx[d]; });
    var today = C.today(), total = 0;
    dates.forEach(function (d) { total += Number(idx[d].sizeBytes) || 0; });
    return (idx[today] ? '오늘(' + today + ') 자동 백업 있음' : '오늘(' + today + ') 자동 백업 없음') +
      ' · 최근 30일 ' + dates.length + '개 · 합계 ' + D.autoBackupKb(total);
  };
  D.autoBackupRowsHtml = function () {
    if (D._autoBkError) return '<div class="notice auto-bk-err" id="autoBkError">자동 백업 목록을 불러오지 못했습니다. 잠시 뒤 「↻ 새로고침」을 눌러 주세요.</div>';
    var idx = D._autoBkData || {};
    var dates = Object.keys(idx).filter(function (d) { return C.isYmd(d) && idx[d] && typeof idx[d] === 'object'; }).sort().reverse();
    if (!dates.length) return '<div class="empty auto-bk-empty">저장된 자동 백업이 없습니다. 「지금 백업」을 누르면 오늘 날짜로 저장됩니다.</div>';
    var today = C.today();
    return dates.map(function (d) {
      var m = idx[d];
      return '<div class="auto-bk-row" data-date="' + C.esc(d) + '">' +
        '<div class="auto-bk-main">' +
          '<div class="auto-bk-date"><b>' + C.esc(d) + '</b>' + (d === today ? ' <span class="pill ok">오늘</span>' : '') + '</div>' +
          '<div class="auto-bk-meta">' + D.autoBackupKb(m.sizeBytes) + ' · ' + C.esc(C.tsFmt(m.createdAt)) + (m.by ? ' · ' + C.esc(m.by) : '') + '</div>' +
          '<div class="auto-bk-counts">' + C.esc(D.autoBackupCountsText(m.counts)) + '</div>' +
        '</div>' +
        '<div class="auto-bk-acts">' +
          '<button type="button" class="mini-btn auto-bk-json" id="autoBkJson_' + C.esc(d) + '" data-date="' + C.esc(d) + '" onclick="TG.admin.autoBackupDownload(\'' + C.esc(d) + '\')">⬇ JSON</button>' +
          '<button type="button" class="mini-btn danger auto-bk-restore" id="autoBkRestore_' + C.esc(d) + '" data-date="' + C.esc(d) + '" onclick="TG.admin.autoBackupRestore(\'' + C.esc(d) + '\')">♻️ 복원</button>' +
        '</div></div>';
    }).join('');
  };
  D.renderAutoBackupCard = function () {
    var loading = !D._autoBkLoaded;
    return '<div class="card" id="autoBackupCard">' +
      '<div class="card-head"><div><div class="card-title">💾 자동 백업</div>' +
      '<div class="card-sub">텍스트 데이터(JSON)만 저장 · 최근 30일 자동 유지</div></div>' +
      '<button type="button" class="mini-btn" id="autoBkReloadBtn" onclick="TG.admin.reloadAutoBackups()">↻ 새로고침</button></div>' +
      '<div class="auto-bk-status" id="autoBkStatus">' + C.esc(D.autoBackupStatusText()) + '</div>' +
      '<div class="btn-row"><button type="button" class="btn primary" id="autoBkNowBtn" onclick="TG.admin.autoBackupNow()">💾 지금 백업</button></div>' +
      '<div class="auto-bk-list" id="autoBkList">' + (loading && !D._autoBkError ? '<div class="empty auto-bk-loading">자동 백업 목록을 불러오는 중…</div>' : D.autoBackupRowsHtml()) + '</div>' +
      '<div class="foot-note">오너·관리자·임원이 앱을 열면 하루 1번 오늘 날짜로 자동 저장됩니다 · 30일이 지난 백업은 자동으로 지워집니다 · 회원 계정·비밀번호와 교제록 단체사진은 저장하지 않습니다.</div>' +
      '</div>';
  };
  D.applyAutoBackupList = function () {
    if (!D._autoBkLoaded) return;
    if (!(C.ui && C.ui.tab === 'admin' && C.ui.adView === 'backup')) return;
    var list = C.$('autoBkList'), st = C.$('autoBkStatus');
    if (list) list.innerHTML = D.autoBackupRowsHtml();
    if (st) st.textContent = D.autoBackupStatusText();
  };
  D.loadAutoBackups = function (force) {
    if (D._autoBkLoading) return D._autoBkLoading;
    if (D._autoBkLoaded && !force) return Promise.resolve(D._autoBkData);
    D._autoBkError = null;
    D._autoBkLoading = (async function () {
      try {
        var v = await C.api(C.autoBackup.INDEX_PATH, 'GET');
        D._autoBkData = (v && typeof v === 'object') ? v : {};
        D._autoBkLoaded = true; D._autoBkError = null;
      } catch (e) {
        D._autoBkError = e; D._autoBkData = D._autoBkData || {}; D._autoBkLoaded = true;
      } finally {
        D._autoBkLoading = false;
        D.applyAutoBackupList();
      }
      return D._autoBkData;
    })();
    return D._autoBkLoading;
  };
  D.reloadAutoBackups = function () { D._autoBkLoaded = false; D._autoBkError = null; return D.loadAutoBackups(true); };
  D.onAutoBackupChanged = function () {
    D._autoBkLoaded = false; D._autoBkError = null;
    if (C.ui && C.ui.tab === 'admin' && C.ui.adView === 'backup') { try { D.loadAutoBackups(true); } catch (e) {} }
  };
  D.autoBackupNow = async function () {
    if (!C.auth.isAdmin()) { C.toast('자동 백업은 오너·관리자만 저장할 수 있습니다.', 'info'); return false; }
    var btn = C.$('autoBkNowBtn'); if (btn) btn.disabled = true;
    try {
      var res = await C.autoBackup.runNow();
      if (res && res.ok) {
        C.toast('오늘(' + res.date + ') 자동 백업을 저장했습니다.', 'success');
        D._autoBkLoaded = false; D._autoBkError = null;
        await D.loadAutoBackups(true);
        return true;
      }
      C.toast('자동 백업을 저장하지 못했습니다.', 'error');
      return false;
    } finally { var b2 = C.$('autoBkNowBtn'); if (b2) b2.disabled = false; }
  };
  D.autoBackupDownload = async function (date) {
    if (!C.auth.isAdmin()) { C.toast('자동 백업은 오너·관리자만 받을 수 있습니다.', 'info'); return null; }
    if (!C.isYmd(date)) return null;
    try {
      var snap = await C.autoBackup.fetchSnapshot(date);
      var text = JSON.stringify(snap, null, 2);
      var name = 'together-auto-backup-' + date.replace(/-/g, '') + '.json';
      try {
        var blob = new Blob([text], { type: 'application/json' });
        var url = URL.createObjectURL(blob);
        var a = document.createElement('a'); a.href = url; a.download = name;
        document.body.appendChild(a); a.click(); a.remove();
        setTimeout(function () { try { URL.revokeObjectURL(url); } catch (e) {} }, 3000);
      } catch (e) {}
      D.lastAutoBackupDownload = { date: date, name: name, length: text.length };
      C.toast('자동 백업(' + name + ')을 내려받았습니다.', 'success');
      return snap;
    } catch (e) {
      C.toast('백업 파일을 만들지 못했습니다.', 'error');
      return null;
    }
  };
  /* 복원은 인앱 확인 팝업 1회 뒤에만 — 취소하면 아무것도 바꾸지 않는다 */
  D.autoBackupRestore = function (date) {
    if (!C.auth.isAdmin()) { C.toast('복원은 오너·관리자만 할 수 있습니다.', 'info'); return false; }
    if (!C.isYmd(date)) return false;
    var msg = date + ' 자동 백업으로 복원할까요? 함께 쓰는 데이터(부서원·일정·교제록·출석·회계·미션·기타)가 이 백업 내용으로 덮어써지고, 백업 뒤에 새로 적은 내용은 사라집니다. 되돌릴 수 없습니다.';
    C.confirmBox(msg, async function () {
      var btn = C.$('autoBkRestore_' + date); if (btn) btn.disabled = true;
      try {
        var r = await C.autoBackup.restore(date);
        D.lastAutoBackupRestore = { date: date, keys: (r && r.keys) || [] };
        C.toast(date + ' 자동 백업으로 복원했습니다.', 'success');
        D._autoBkLoaded = false; D._autoBkError = null;
        if (C.app && C.app.render) C.app.render();
        await D.loadAutoBackups(true);
        return true;
      } catch (e) {
        C.toast((e && e.message) || '복원하지 못했습니다.', 'error');
        return false;
      } finally { var b2 = C.$('autoBkRestore_' + date); if (b2) b2.disabled = false; }
    }, { title: '♻️ 자동 백업 복원', ok: '복원', okClass: 'btn danger' });
    return true;
  };

  /* ---------------- 백업 / 복원 ---------------- */
  D.renderBackup = function () {
    if (!C.auth.isAdmin()) return '<div class="card"><div class="empty">백업·복원은 오너/관리자만 할 수 있습니다. 🔒</div></div>';
    return D.renderAutoBackupCard() +
      '<div class="card">' +
      '<div class="card-title" style="margin-bottom:6px">💾 데이터 백업 (JSON 다운로드)</div>' +
      '<div class="card-sub">함께 쓰는 모든 데이터(<code>together_*</code> 11개 경로)를 JSON 한 파일로 내려받습니다.</div>' +
      '<div class="btn-row"><button type="button" class="btn primary" id="backupBtn" onclick="TG.admin.exportBackup()">⬇️ 백업 다운로드</button></div>' +
      '</div>' +
      '<div class="card">' +
      '<div class="card-title" style="margin-bottom:6px">♻️ 데이터 복원 (JSON 업로드)</div>' +
      '<div class="notice">복원하면 이 앱의 <code>together_*</code> 경로가 백업 파일 내용으로 <b>덮어써집니다</b>. 기존 <code>church_*</code> 데이터는 절대 건드리지 않습니다.</div>' +
      '<input class="input" id="restoreFile" type="file" accept=".json,application/json" onchange="TG.admin.restoreFile(this)">' +
      '<div class="foot-note">백업 파일을 고르면 복원 전에 한 번 더 확인합니다.</div>' +
      '</div>';
  };
  D.exportBackup = async function () {
    try {
      var data = await D.buildBackup();
      var text = JSON.stringify(data, null, 2);
      var t = C.today();
      var name = 'together-backup-' + t.replace(/-/g, '') + '.json';
      try {
        var blob = new Blob([text], { type: 'application/json' });
        var url = URL.createObjectURL(blob);
        var a = document.createElement('a'); a.href = url; a.download = name;
        document.body.appendChild(a); a.click(); a.remove();
        setTimeout(function () { try { URL.revokeObjectURL(url); } catch (e) {} }, 3000);
      } catch (e) {}
      D.lastBackup = text;
      C.toast('백업 파일(' + name + ')을 만들었습니다.', 'success');
      return data;
    } catch (e) { C.handleDbError(e); C.toast('백업에 실패했습니다.', 'error'); }
  };
  D.restoreFile = function (input) {
    var file = input && input.files && input.files[0]; if (!file) return;
    var reader = new FileReader();
    reader.onload = function () {
      var parsed;
      try { parsed = JSON.parse(String(reader.result || '')); } catch (e) { C.toast('JSON 파일을 읽을 수 없습니다.', 'error'); input.value = ''; return; }
      D.confirmRestore(parsed, input);
    };
    reader.readAsText(file);
  };
  D.confirmRestore = function (parsed, input) {
    var data = parsed && parsed.data ? parsed.data : parsed;
    var keys = Object.keys(data || {}).filter(function (k) { return k.indexOf('together_') === 0 && C.PATHS.indexOf(k) >= 0; });
    if (!keys.length) { C.toast('복원할 together_* 데이터가 없습니다.', 'error'); if (input) input.value = ''; return; }
    C.confirmBox('백업(' + keys.length + '개 경로)으로 현재 together_* 데이터를 덮어쓸까요?', async function () {
      try {
        for (var i = 0; i < keys.length; i++) {
          await C.db.set(keys[i], data[keys[i]] == null ? null : data[keys[i]]);
        }
        await C.db.load();
        C.toast('복원이 완료되었습니다.', 'success');
        D.render(C.$('app'));
      } catch (e) { if (!e.code) C.toast(e.message || '복원 실패', 'error'); }
      if (input) input.value = '';
    });
  };

  /* ---------------- 보안 규칙 안내 ---------------- */
  D.renderRules = function () {
    if (!C.auth.isAdmin()) return '<div class="card"><div class="empty">보안 규칙은 오너·관리자만 볼 수 있습니다. 🔒</div></div>';
    return '<div class="card">' +
      '<div class="card-title" style="margin-bottom:6px">🔐 Firebase 보안 규칙 (<code>together_*</code> 추가)</div>' +
      '<div class="card-sub">실데이터 저장이 401로 막히면 Firebase 콘솔 → Realtime Database → <b>규칙</b>에서 기존 <code>rules { ... }</code> 안에 아래 항목을 그대로 추가하고 <b>게시</b>하세요. 기존 <code>church_*</code> 규칙은 건드리지 않습니다.</div>' +
      '<pre class="rules-pre" id="rulesPre">' + C.esc(D.RULES_SNIPPET) + '</pre>' +
      '<div class="btn-row"><button type="button" class="btn primary small" id="copyRulesBtn" onclick="TG.admin.copyRules()">📋 규칙 복사</button></div>' +
      '<details class="rules-example"><summary>전체 예시 (기존 규칙에 붙이는 모양)</summary><pre class="rules-pre">' + C.esc('{\n  "rules": {\n    ".read": false,\n    ".write": false,\n    // ... 기존 church_* 규칙 그대로 ...\n' + D.RULES_SNIPPET + '\n  }\n}') + '</pre></details>' +
      '<div class="foot-note">앱 로그인은 아이디+비밀번호(솔트+SHA-256)로 관리하지만, Firebase 규칙상 <code>together_*</code> 경로는 링크를 아는 사람이 접근할 수 있습니다. 주민번호·비밀번호·카드번호 같은 민감정보는 저장하지 마세요(정산 입금 계좌는 미션 설정에서 관리하며 모든 참여자에게 표시됩니다).</div>' +
      '</div>' +
      '<div class="card"><div class="card-title" style="margin-bottom:6px">🧪 연결 확인</div>' +
      '<div class="kv"><span>데이터베이스</span><b class="small2">' + C.esc(C.FB.replace('https://', '')) + '</b></div>' +
      '<div class="kv"><span>저장 경로</span><b class="small2">together_users · together_members · together_fellowship · together_events · together_mission_* · together_attendance · together_accounting · together_meta · together_change_log</b></div>' +
      '<div class="btn-row"><button type="button" class="btn ghost small" onclick="TG.admin.testDb()">🔄 읽기/쓰기 연결 테스트</button></div>' +
      '</div>';
  };
  D.copyRules = function () {
    var text = D.RULES_SNIPPET;
    try {
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(text).then(function () { C.toast('규칙이 복사되었습니다.', 'success'); }, function () { D.copyFallback(text); });
        return;
      }
    } catch (e) {}
    D.copyFallback(text);
  };
  D.copyFallback = function (text) {
    try {
      var ta = document.createElement('textarea'); ta.value = text; document.body.appendChild(ta); ta.select(); document.execCommand('copy'); ta.remove();
      C.toast('규칙이 복사되었습니다.', 'success');
    } catch (e) { C.toast('복사가 안 되면 규칙을 길게 눌러 선택해 복사하세요.', 'info'); }
  };
  D.testDb = async function () {
    try {
      await C.db.set('together_meta/healthCheck', { at: Date.now(), by: (C.auth.me() || {}).name || '' });
      C.toast('연결 정상 — together_meta에 테스트 값을 저장했습니다.', 'success');
    } catch (e) { /* 배너로 안내 */ }
  };
})();
