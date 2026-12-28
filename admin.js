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
    '  "together_edit_backups": { ".read": true, ".write": true }';

  D.setView = function (v) {
    if (v === 'rules' && !C.auth.isAdmin()) {
      C.toast('오너·관리자만 열 수 있습니다.', 'info');
      v = 'me';
    }
    C.ui.adView = v; C.saveRoute(); D.render(C.$('app'));
  };

  D.render = function (root) {
    if (!root) return;
    var me = C.auth.me(); if (!me) return;
    var isAdmin = C.auth.isAdmin();
    var v = C.ui.adView || 'me';
    /* 보안 규칙은 오너·관리자만 — 직접 상태로 들어와도 차단하고 내 정보로 되돌림 */
    if (v === 'rules' && !isAdmin) {
      C.ui.adView = 'me'; v = 'me';
      C.toast('오너·관리자만 열 수 있습니다.', 'info');
    }
    var tabs = [['me', '👤 내 정보'], ['users', '🛡️ 회원 관리'], ['backup', '💾 백업·복원']];
    if (isAdmin) tabs.push(['rules', '🔐 보안 규칙']);
    var seg = '<div class="seg ad-seg">' + tabs.map(function (t) {
      return '<button class="seg-btn' + (v === t[0] ? ' active' : '') + '" data-ad="' + t[0] + '" onclick="TG.admin.setView(\'' + t[0] + '\')">' + t[1] + '</button>';
    }).join('') + '</div>';
    var body = v === 'users' ? D.renderUsers() : (v === 'backup' ? D.renderBackup() : (v === 'rules' ? D.renderRules() : D.renderMe()));
    root.innerHTML = '<div class="page" data-ad="' + v + '">' + seg + body + '</div>';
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

  /* ---------------- 백업 / 복원 ---------------- */
  D.buildBackup = async function () {
    var out = { app: 'together', version: C.VERSION, exportedAt: new Date().toISOString(), exportedBy: (C.auth.me() || {}).name || '', data: {} };
    var results = await Promise.all(C.PATHS.map(function (p) {
      return C.api(p, 'GET').then(function (v) { return { p: p, v: v }; }, function (e) { return { p: p, err: e }; });
    }));
    results.forEach(function (r) { if (r.err) throw r.err; out.data[r.p] = r.v; });
    return out;
  };
  D.renderBackup = function () {
    if (!C.auth.isAdmin()) return '<div class="card"><div class="empty">백업·복원은 오너/관리자만 할 수 있습니다. 🔒</div></div>';
    return '<div class="card">' +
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
      '<div class="foot-note">앱 로그인은 아이디+비밀번호(솔트+SHA-256)로 관리하지만, Firebase 규칙상 <code>together_*</code> 경로는 링크를 아는 사람이 접근할 수 있습니다. 주민번호·계좌번호 같은 민감정보는 저장하지 마세요.</div>' +
      '</div>' +
      '<div class="card"><div class="card-title" style="margin-bottom:6px">🧪 연결 확인</div>' +
      '<div class="kv"><span>데이터베이스</span><b class="small2">' + C.esc(C.FB.replace('https://', '')) + '</b></div>' +
      '<div class="kv"><span>저장 경로</span><b class="small2">together_users · together_members · together_fellowship · together_events · together_mission_* · together_attendance · together_accounting · together_meta</b></div>' +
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
