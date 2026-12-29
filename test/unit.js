/* 동행부 앱 단위 테스트 (jsdom + 가짜 Firebase) — usage: node test/unit.js */
const fs = require('fs');
const path = require('path');
const { JSDOM } = require('/workspace/uilab/node_modules/jsdom');

const ROOT = path.join(__dirname, '..');
const HTML = '<!DOCTYPE html><html lang="ko"><head><meta charset="utf-8"></head><body>' +
  '<div id="banner" style="display:none"></div><div id="boot" style="display:none"></div>' +
  '<div id="authGate" style="display:none"></div>' +
  '<div id="appShell" style="display:none"><span id="whoami"></span><button id="installBtnTop" class="icon-btn install-top-btn" title="앱으로 설치" aria-label="앱으로 설치">📲</button><main id="app"></main><nav id="bnav"></nav><button type="button" id="fabHome" class="fab-home" style="display:none" aria-label="홈으로 이동" onclick="TG.app.fabHome()">🏠</button></div>' +
  '<div id="modalRoot"></div><div id="toastRoot"></div></body></html>';

let pass = 0, fail = 0; const fails = [];
function ok(cond, msg) { if (cond) pass++; else { fail++; fails.push(msg); console.log('  ✗ ' + msg); } }
function eq(a, b, msg) { ok(JSON.stringify(a) === JSON.stringify(b), msg + ' → got ' + JSON.stringify(a) + ' / want ' + JSON.stringify(b)); }
function has(str, sub, msg) { ok(String(str).indexOf(sub) >= 0, msg + ' (…' + sub + '… 없음)'); }
const flush = async (n) => { for (let i = 0; i < (n || 8); i++) await new Promise(r => setTimeout(r, 0)); };

function makeFirebase() {
  const db = {}; const log = []; let seq = 0;
  function get(p) { let cur = db; for (const s of p.split('/').filter(Boolean)) { if (cur == null || typeof cur !== 'object') return null; cur = cur[s]; } return cur === undefined ? null : JSON.parse(JSON.stringify(cur)); }
  function set(p, v) { const seg = p.split('/').filter(Boolean); let cur = db; for (let i = 0; i < seg.length - 1; i++) { if (cur[seg[i]] == null || typeof cur[seg[i]] !== 'object') cur[seg[i]] = {}; cur = cur[seg[i]]; } if (v == null) delete cur[seg[seg.length - 1]]; else cur[seg[seg.length - 1]] = JSON.parse(JSON.stringify(v)); }
  function fetchMock(url, opt) {
    const u = String(url); const m = (opt && opt.method) || 'GET';
    if (u.indexOf('firebaseio.com/') < 0) {
      const ext = fetchMock.ext || {};
      const hit = Object.keys(ext).find(k => u.indexOf(k) >= 0);
      if (!hit) return Promise.resolve({ ok: false, status: 0, json: () => Promise.resolve(null) });
      const v = typeof ext[hit] === 'function' ? ext[hit](u, opt) : ext[hit];
      return Promise.resolve(v === null ? { ok: false, status: 404, json: () => Promise.resolve(null) } : { ok: true, status: 200, json: () => Promise.resolve(v) });
    }
    const tail = u.split('.firebaseio.com/')[1] || u; const p = tail.split('.json')[0];
    log.push({ m, p });
    let body = null;
    if (m === 'GET') body = get(p);
    else if (m === 'PUT') { const v = opt.body ? JSON.parse(opt.body) : null; set(p, v); body = v; }
    /* 1225-55: 실제 Firebase RTDB PATCH와 동일하게 얕은(shallow) multi-path 덮어쓰기 — 값이 객체면 그 경로를 통째로 교체한다(과거 mock의 깊은 병합은 덮어쓰기 버그를 가렸다) */
    else if (m === 'PATCH') { const v = JSON.parse(opt.body); for (const k of Object.keys(v)) set(p + '/' + k, v[k]); body = get(p); }
    else if (m === 'DELETE') { set(p, null); body = null; }
    else if (m === 'POST') { const v = JSON.parse(opt.body); const key = 'p' + String(++seq).padStart(3, '0'); set(p + '/' + key, v); body = { name: key }; }
    return Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve(JSON.parse(JSON.stringify(body))) });
  }
  fetchMock.ext = {};
  return { db, log, fetchMock, get, set, seq: () => seq };
}

(async () => {
  const dom = new JSDOM(HTML, { url: 'https://together.test/', runScripts: 'outside-only', pretendToBeVisual: true });
  const win = dom.window;
  const doc = win.document;
  const fb = makeFirebase();
  win.fetch = fb.fetchMock;
  for (const f of ['mcheyne-data.js', 'core.js', 'bible-viewer.js', 'auth.js', 'fellowship-poster.js', 'fellowship.js', 'events.js', 'missions.js', 'attendance.js', 'accounting.js', 'admin.js', 'app.js']) {
    win.eval(fs.readFileSync(path.join(ROOT, f), 'utf8'));
  }
  const C = win.TG, M = C.missions, F = C.fellowship, A = C.attendance, D = C.admin, Auth = C.auth;
  const realToday = C.today;
  C.today = () => '2026-12-22'; // 화요일로 고정

  function setInputs(map) {
    for (const k of Object.keys(map)) {
      let el = doc.getElementById(k);
      if (!el) {
        el = doc.createElement('input'); el.id = k;
        if (k === 'mfActive') el.type = 'checkbox';
        doc.body.appendChild(el);
      }
      if (el.type === 'checkbox') el.checked = !!map[k]; else el.value = map[k];
    }
  }
  /* 1225-63: 일정 연동 없이는 새 교제록을 열 수 없다 — 기존 테스트가 빈 새 기록 폼을 열 때는
     제목이 빈(자동 제목 유지) 일정을 하나 만들어 연결한 상태로 연다 */
  let newEv63Seq = 0;
  async function openNew63(type, evTitle, evDate) {
    const key = await C.db.post('together_events', { title: evTitle || '', typeId: 'together', start: evDate || '2026-12-22', end: '', time: '', place: '', note: '', checklist: [] });
    await flush(4);
    F.openForm(type, null, { eventId: key });
    await flush(4);
    return key;
  }

  async function expectFail(fn, sub, msg) {
    try { await fn(); ok(false, msg + ' (실패해야 하는데 성공)'); }
    catch (e) { ok(String(e.message || e).indexOf(sub) >= 0, msg + ' — ' + (e.message || e)); }
  }

  /* ============ 1. 맥체인 365일 데이터 ============ */
  console.log('1) 맥체인 데이터');
  const MC = win.MCHEYNE;
  eq(MC.days.length, 365, '맥체인 365일');
  ok(MC.days.every(d => d.length === 4 && d.every(x => typeof x === 'string' && x.trim().length > 2)), '모든 날 4본문·비어있지 않음');
  eq(MC.days[0], ['창세기 1', '마태복음 1', '에스라 1', '사도행전 1'], '1월 1일 창1/마1/스1/행1');
  eq(MC.days[364], ['역대하 36', '요한계시록 22', '말라기 4', '요한복음 21'], '12월 31일 대하36/계22/말4/요21');
  eq(MC.days[0].map(C.abbrRef), ['창 1', '마 1', '스 1', '행 1'], '약어 1/1');
  eq(MC.days[364].map(C.abbrRef), ['대하 36', '계 22', '말 4', '요 21'], '약어 12/31');
  eq(MC.days[8], ['창세기 9-10', '마태복음 9', '에스라 9', '사도행전 9'], '1/9 창세기 9-10');
  eq(MC.days[64][3], '고린도후서 5', '3/6 고린도후서 5 (공식 PDF 오식 교정)');
  eq(MC.days[130][2], '이사야 9:8-21, 10:1-4', '5/11 이사야 9:8-21, 10:1-4');
  eq(MC.days[219][2], '예레미야 36, 45', '8/8 예레미야 36, 45');
  eq(MC.days[358][2], '스가랴 12, 13:1', '12/25 스가랴 12, 13:1');
  const bookSet = new Set(); MC.days.forEach(d => d.forEach(r => bookSet.add(r.match(/^[가-힣]+/)[0])));
  eq(bookSet.size, 66, '성경 66권 모두 등장');
  eq(M.dayIndex('2026-01-01'), 0, '2026-01-01 → 1일차');
  eq(M.dayIndex('2026-12-31'), 364, '2026-12-31 → 365일차');
  eq(M.dayIndex('2026-03-01'), 59, '3/1 → 60번째');
  eq(M.dayIndex('2028-02-29'), undefined, '윤년 2/29 → 읽기표 없음');
  eq(M.refsOf('2026-02-29'), null, '2/29 본문 없음');
  eq(M.refsOf('2026-12-22').map(C.abbrRef), ['대하 26', '계 13', '슥 9', '요 12'], '12/22 본문');

  /* ============ 2. 코어 유틸/해시 ============ */
  console.log('2) 코어 유틸·SHA-256');
  eq(C.sha256sync('abc'), 'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad', 'SHA-256("abc")');
  eq(C.sha256sync(''), 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855', 'SHA-256("")');
  eq(await C.sha256('abc'), C.sha256sync('abc'), '비동기 sha256 = 동기 fallback');
  eq(C.sha256sync('한글🙏').length, 64, '유니코드 해시 64자');
  ok(C.newSalt() !== C.newSalt(), '랜덤 salt');
  eq(C.ukey('Choe').length, 22, 'ukey 길이');
  eq(C.ukey('choe'), C.ukey('choe'), 'ukey 결정적');
  ok(C.ukey('a') !== C.ukey('b'), 'ukey 구분');
  eq(C.fmtDay('2026-12-22'), '2026년 12월 22일 (화)', 'fmtDay');
  eq(C.weekStart('2026-12-22'), '2026-12-21', 'weekStart 월요일');
  eq(C.weekEnd('2026-12-22'), '2026-12-27', 'weekEnd 일요일');
  eq(C.monthStart('2026-12-22'), '2026-12-01', 'monthStart');
  eq(C.monthEnd('2026-02-10'), '2026-02-28', 'monthEnd');
  eq(C.addDays('2026-12-31', 1), '2027-01-01', 'addDays 연도 넘김');
  eq(C.dow('2026-12-22'), 2, '2026-12-22 화요일');
  eq(C.diffDays('2026-12-01', '2026-12-21'), 20, 'diffDays');
  eq(C.esc('<a href="x">&\'</a>'), '&lt;a href=&quot;x&quot;&gt;&amp;&#39;&lt;/a&gt;', 'esc');
  eq(C.won(1234567), '1,234,567원', 'won');

  /* ============ 3. 계정·로그인·권한 ============ */
  console.log('3) 계정·로그인·권한');
  eq(Auth.session(), null, '초기 세션 없음');
  Auth.renderGate('login');
  ok(doc.getElementById('authGate').innerHTML.indexOf('Firebase') < 0 && doc.getElementById('authGate').innerHTML.indexOf('보안 규칙') < 0, '로그인 화면 Firebase 안내·보안 규칙 영역 없음');
  has(doc.getElementById('authGate').innerHTML, 'icon-192.png', '로그인 화면 로고 = 새 앱 아이콘');
  const r1 = await Auth.signup('choe', '최성영', '1234', '1234');
  ok(r1.firstOwner === true, '첫 가입자 오너');
  const ownerKey = C.ukey('choe');
  eq(ownerKey, r1.key, 'ownerKey = ukey(choe)');
  eq(fb.db.together_users[ownerKey].role, 'owner', 'DB owner 역할');
  eq(fb.db.together_users[ownerKey].status, 'approved', 'owner 승인 상태');
  ok(fb.db.together_users[ownerKey].salt && fb.db.together_users[ownerKey].hash && fb.db.together_users[ownerKey].hash !== '1234', 'salt+hash 저장(평문 아님)');
  eq(fb.db.together_users[ownerKey].hash, C.sha256sync(fb.db.together_users[ownerKey].salt + '1234'), '해시 = sha256(salt+pw)');
  await expectFail(() => Auth.signup('choe', '중복', '1234', '1234'), '이미 사용 중', '중복 아이디 가입 차단');
  await expectFail(() => Auth.signup('x', '짧음', '1234', '1234'), '2~20자', '아이디 길이 검증');
  await expectFail(() => Auth.signup('kim', '김임원', 'abcd', 'abce'), '일치하지', '비밀번호 확인 검증');
  await expectFail(() => Auth.login('choe', 'wrong', true), '올바르지 않습니다', '틀린 비밀번호 로그인 실패');
  await Auth.login('choe', '1234', true);
  eq(Auth.session().key, ownerKey, 'owner 로그인 세션 저장');
  ok(Auth.session().keep === true, '로그인 유지 플래그');
  ok(win.localStorage.getItem('together_session') !== null, 'localStorage에 세션 유지');
  eq(Auth.me().role, 'owner', 'me() owner');
  ok(Auth.isOwner() && Auth.isAdmin() && Auth.isOfficer(), 'owner 권한 플래그');
  Auth.logout();
  eq(Auth.session(), null, '로그아웃 후 세션 없음');

  // 두 번째 가입자 → member, pending
  const r2 = await Auth.signup('kim', '김임원', 'abcd', 'abcd');
  ok(r2.firstOwner === false, '두 번째 가입자는 오너 아님');
  const kimKey = r2.key;
  eq(fb.db.together_users[kimKey].role, 'member', '가입 기본 역할 member');
  eq(fb.db.together_users[kimKey].status, 'pending', '가입 기본 상태 pending');
  await expectFail(() => Auth.login('kim', 'abcd', true), '승인 대기', '승인 전 로그인 차단');
  await Auth.login('choe', '1234', true);
  await D.approve(kimKey);
  eq(fb.db.together_users[kimKey].status, 'approved', '오너 승인 후 approved');
  Auth.logout();
  await Auth.login('kim', 'abcd', true);
  eq(Auth.me().role, 'member', 'kim 로그인 member');
  ok(!Auth.isOfficer(), 'member는 임원 아님');
  ok(!Auth.isAdmin(), 'member는 관리자 아님');
  Auth.logout();

  await Auth.login('choe', '1234', true);
  await D.changeRole(kimKey, 'officer');
  eq(fb.db.together_users[kimKey].role, 'officer', '역할 변경 → officer');
  ok(Auth.canManage({ key: kimKey, role: 'officer' }), '오너는 임원 관리 가능');
  // 세 번째 가입자 park: 승인 후 member로 두고 권한 확인
  const r3 = await Auth.signup('park', '박부서원', 'pass', 'pass');
  const parkKey = r3.key;
  await D.approve(parkKey);
  eq(fb.db.together_users[parkKey].status, 'approved', 'park 승인');
  await D.changeRole(kimKey, 'officer');
  // owner 본인 역할 변경 시도 차단
  await D.changeRole(ownerKey, 'member');
  eq(fb.db.together_users[ownerKey].role, 'owner', '오너 본인 역할 변경 불가');
  // 비밀번호 변경 (owner)
  await expectFail(() => Auth.changePassword('wrong', '5678', '5678'), '현재 비밀번호', '현재 비밀번호 확인');
  await Auth.changePassword('1234', '5678', '5678');
  Auth.logout();
  await expectFail(() => Auth.login('choe', '1234', true), '올바르지 않습니다', '옛 비밀번호 로그인 불가');
  await Auth.login('choe', '5678', true);
  eq(Auth.me().role, 'owner', '새 비밀번호 로그인');
  // 이름 변경 (owner)
  await Auth.changeName('최성영목사님');
  eq(fb.db.together_users[ownerKey].name, '최성영목사님', '이름 변경 저장');
  eq(Auth.session().name, '최성영목사님', '세션 이름 갱신');
  await Auth.changeName('최성영');
  // 관리자 비밀번호 초기화 (park)
  D.resetPw(parkKey);
  setInputs({ resetPwVal: 'zzzz' });
  await D.doResetPw(parkKey);
  Auth.logout();
  await Auth.login('park', 'zzzz', true);
  eq(Auth.me().key, parkKey, '초기화된 비밀번호로 로그인');
  // member는 관리 불가
  ok(!Auth.canManage({ key: ownerKey, role: 'owner' }), 'member는 오너 관리 불가');
  await D.changeRole(ownerKey, 'member'); // 권한 가드로 무시
  eq(fb.db.together_users[ownerKey].role, 'owner', 'member의 역할 변경 시도 무시');
  await D.changeRole(kimKey, 'member');
  eq(fb.db.together_users[kimKey].role, 'officer', 'member의 다른 계정 역할 변경 무시');
  Auth.logout();
  await Auth.login('choe', '5678', true);
  // admin 계정 하나 만들고 admin은 admin/owner 못 건드리는지
  await Auth.signup('admin1', '한관리', 'admn', 'admn');
  const adminKey = C.ukey('admin1');
  await D.approve(adminKey);
  await D.changeRole(adminKey, 'admin');
  eq(fb.db.together_users[adminKey].role, 'admin', '오너가 관리자 지정');
  Auth.logout();
  await Auth.login('admin1', 'admn', true);
  ok(Auth.isAdmin() && !Auth.isOwner(), '관리자 로그인');
  await D.changeRole(ownerKey, 'member');
  eq(fb.db.together_users[ownerKey].role, 'owner', '관리자는 오너 변경 불가');
  await D.changeRole(kimKey, 'member');
  eq(fb.db.together_users[kimKey].role, 'member', '관리자는 임원을 부서원으로 변경 가능');
  await D.changeRole(parkKey, 'admin');
  eq(fb.db.together_users[parkKey].role, 'member', '관리자는 다른 사람을 관리자로 지정 불가(오너만)');
  ok(Auth.canManage({ key: parkKey, role: 'member' }), '관리자는 부서원 관리 가능');
  Auth.logout();
  await Auth.login('choe', '5678', true);
  await D.changeRole(kimKey, 'officer');
  eq(fb.db.together_users[kimKey].role, 'officer', '오너가 임원 역할 복원');
  await D.changeRole(adminKey, 'member');
  eq(fb.db.together_users[adminKey].role, 'member', '오너가 관리자1을 부서원으로 변경');
  eq(Object.keys(fb.db.together_users).length, 4, '가입 계정 4명');

  /* ============ 4. 임원 미션 & 벌금 ============ */
  console.log('4) 미션·벌금 계산');
  let cfg0 = M.cfg();
  eq([cfg0.piece.freq, cfg0.mcheyne.freq, cfg0.thanks.freq, cfg0.prayer.freq], ['daily', 'daily', 'weekly', 'daily'], '기본 주기(감사일기만 주1회)');
  eq([cfg0.piece.fine, cfg0.mcheyne.fine, cfg0.thanks.fine, cfg0.prayer.fine], [1000, 1000, 1000, 1000], '기본 벌금 1,000원');
  eq(cfg0.startDate, '2026-12-22', '설정 전 기본 기준일=오늘');
  // 설정 저장 (DOM 입력)
  setInputs({ cfgStart: '2026-12-01', cfgLink: 'https://example.com/piece', cfgFreq_piece: 'daily', cfgFine_piece: '1000', cfgFreq_mcheyne: 'daily', cfgFine_mcheyne: '1000', cfgFreq_thanks: 'weekly', cfgFine_thanks: '1000', cfgFreq_prayer: 'daily', cfgFine_prayer: '1000' });
  await M.saveConfig();
  let cfg = M.cfg();
  eq(cfg.startDate, '2026-12-01', '설정 저장 startDate');
  eq(cfg.pieceDefaultLink, 'https://example.com/piece', '설정 저장 기본 링크');
  eq(fb.db.together_mission_config.startDate, '2026-12-01', 'DB에 저장');
  // 잘못된 벌금 검증
  setInputs({ cfgStart: '2026-12-01', cfgLink: '', cfgFreq_piece: 'daily', cfgFine_piece: '-5', cfgFreq_mcheyne: 'daily', cfgFine_mcheyne: '1000', cfgFreq_thanks: 'weekly', cfgFine_thanks: '1000', cfgFreq_prayer: 'daily', cfgFine_prayer: '1000' });
  await M.saveConfig();
  eq(M.cfg().piece.fine, 1000, '음수 벌금 저장 거부');

  // 시드: 조각말씀(owner 12-01, 12-03), 맥체인(owner 12-20, 12-21, 오늘 12-22), 감사(owner 12-07 · kim 12-21=오늘), 기도(owner 12-21)
  await C.db.post('together_mission_piece', { userKey: ownerKey, date: '2026-12-01', text: '묵상1', link: '', createdAt: 1000 });
  await C.db.post('together_mission_piece', { userKey: ownerKey, date: '2026-12-03', text: '묵상3', link: '', createdAt: 2000 });
  /* 12-20·12-21은 '그날 제시간 완료'로 시드(completedAt=그날 10시, late:false) — 1223-08 자정 마감 규칙 반영 */
  for (const d of ['2026-12-20', '2026-12-21']) {
    const ts = new Date(+d.slice(0, 4), +d.slice(5, 7) - 1, +d.slice(8, 10), 10, 0, 0).getTime();
    const mm = {}; for (let i = 0; i < 4; i++) mm[i] = { completedAt: ts, late: false };
    await C.db.set('together_mission_mcheyne/' + ownerKey + '/' + d, { 0: true, 1: true, 2: true, 3: true, _meta: mm });
  }
  for (let i = 0; i < 4; i++) await M.toggleMcheyne('2026-12-22', i);
  ok(M.mcheyneDayDone(ownerKey, '2026-12-20'), '맥체인 4본문 체크 → 그날 성공');
  eq(M.mcheyneState(ownerKey, '2026-12-22'), [true, true, true, true], '맥체인 4개 상태');
  eq(M.mcProgress(ownerKey).done, 3, '맥체인 완료 일수 3일');
  await M.toggleMcheyne('2026-12-22', 3); // 하나 해제
  ok(!M.mcheyneDayDone(ownerKey, '2026-12-22'), '3/4는 성공 아님');
  await M.toggleMcheyne('2026-12-22', 3); // 다시 체크
  ok(M.mcheyneDayDone(ownerKey, '2026-12-22'), '다시 4/4 성공');
  await C.db.post('together_mission_thanks', { userKey: ownerKey, date: '2026-12-07', title: '감사', text: '내용', createdAt: 3000 });
  await C.db.post('together_mission_thanks', { userKey: kimKey, date: '2026-12-21', title: '감사2', text: '내용', createdAt: 3100 });
  await C.db.post('together_mission_prayer/' + ownerKey + '/2026-12-21', { sec: 600, completedAt: 5000 });

  // 조각말씀/감사일기 UI 저장
  M.editingPiece = null; M.editingThanks = null;
  setInputs({ pieceText: '오늘의 묵상', pieceLink: 'https://bible.example/1' });
  await M.savePiece();
  const todayPiece = Object.values(fb.db.together_mission_piece).filter(x => x.date === '2026-12-22' && x.userKey === ownerKey);
  eq(todayPiece.length, 1, '오늘 조각말씀 등록');
  eq(todayPiece[0].text, '오늘의 묵상', '묵상 텍스트 저장');
  eq(todayPiece[0].authorKey, undefined, '묵상에 작성자 userKey');
  eq(todayPiece[0].userKey, ownerKey, '묵상 userKey');
  eq(M.isDone(ownerKey, '2026-12-22').piece, true, '오늘 조각말씀 성공 기록');
  setInputs({ thanksTitle: '', thanksText: '' });
  await M.saveThanks(); // 비어있으면 실패해야 함
  eq(Object.values(fb.db.together_mission_thanks).filter(x => x.date === '2026-12-22').length, 0, '빈 감사일기 저장 거부');
  setInputs({ thanksTitle: '오늘의 감사', thanksText: '함께해 주셔서' });
  await M.saveThanks();
  eq(Object.values(fb.db.together_mission_thanks).filter(x => x.date === '2026-12-22' && x.userKey === ownerKey).length, 1, '오늘 감사일기 등록');
  eq(M.isDone(ownerKey, '2026-12-22').thanks, true, '오늘 감사일기 성공 기록');
  // 테스트가 body에 주입한 임시 입력 요소 정리 (이후 실제 미션 팝업의 #pieceText 등과 id 충돌 방지)
  ['pieceText', 'pieceLink', 'thanksTitle', 'thanksText'].forEach(id => { const el = doc.getElementById(id); if (el && el.parentNode === doc.body) el.parentNode.removeChild(el); });

  // 이번 달 보고서 (2026-12-01 ~ 12-31, 오늘 12-22, evalEnd 12-21 → 21일)
  const rep = M.report(M.periodRange('month'));
  eq(rep.period.from, '2026-12-01', '이번 달 from');
  eq(rep.evalEnd, '2026-12-21', '평가 종료일 = 어제');
  eq(rep.users.map(u => u.id), ['choe', 'kim'], '벌금 대상 = 승인된 임원 이상만 (member 제외)');
  const ro = rep.users.find(u => u.key === ownerKey), rk = rep.users.find(u => u.key === kimKey);
  eq([ro.missions.piece.ok, ro.missions.piece.fail, ro.missions.piece.fine], [2, 19, 19000], 'owner 조각말씀 2성공/19실패/19,000원');
  eq([ro.missions.mcheyne.ok, ro.missions.mcheyne.fail, ro.missions.mcheyne.fine], [2, 19, 19000], 'owner 맥체인 2/19/19,000원');
  eq([ro.missions.mcheyne.inProgress, ro.missions.mcheyne.inProgressOk], [true, true], 'owner 맥체인 오늘 진행중·완료');
  eq([ro.missions.thanks.ok, ro.missions.thanks.fail, ro.missions.thanks.fine], [1, 2, 2000], 'owner 감사(주1회) 1성공/2실패/2,000원');
  eq([ro.missions.prayer.ok, ro.missions.prayer.fail, ro.missions.prayer.fine], [1, 20, 20000], 'owner 기도 1/20/20,000원');
  eq(ro.totalFine, 60000, 'owner 총 벌금 60,000원');
  eq([rk.missions.piece.ok, rk.missions.piece.fail, rk.missions.piece.fine], [0, 21, 21000], 'kim 조각말씀 21실패');
  eq([rk.missions.thanks.ok, rk.missions.thanks.fail, rk.missions.thanks.fine], [0, 3, 3000], 'kim 감사 3실패(오늘 완료는 진행중)');
  eq([rk.missions.thanks.inProgress, rk.missions.thanks.inProgressOk], [true, true], 'kim 감사 오늘 완료 → 진행중');
  eq([rk.missions.mcheyne.ok, rk.missions.mcheyne.fail], [0, 21], 'kim 맥체인 21실패');
  eq(rk.totalFine, 21000 + 21000 + 3000 + 21000, 'kim 총 벌금 66,000원');
  eq(rep.totalFine, 126000, '전체 합산 벌금 126,000원');
  eq(rep.totalOk + rep.totalFail, (21 * 3 + 3) * 2, '평가 버킷 수 = 132 (매일 63 + 주1회 3, ×2명)');
  eq(rep.buckets.piece.buckets.length, 21, '매일 미션 버킷 21일');
  eq(rep.buckets.thanks.buckets.length, 3, '주1회 미션 버킷 3주');

  // 이번 주 (12-21 ~ 12-27)
  const repW = M.report(M.periodRange('week'));
  eq(repW.period.from, '2026-12-21', '이번 주 from 월요일');
  const roW = repW.users.find(u => u.key === ownerKey), rkW = repW.users.find(u => u.key === kimKey);
  eq(repW.buckets.piece.buckets.length, 1, '이번 주 매일 미션 평가일 = 어제 하루');
  eq(repW.buckets.thanks.buckets.length, 0, '이번 주 주1회 미션은 평가 0주(진행 중)');
  eq(roW.totalFine, 1000, 'owner 이번 주 벌금 = 조각말씀 어제분 1,000원');
  eq(rkW.totalFine, 3000, 'kim 이번 주 벌금 3,000원');
  eq(repW.totalFine, 4000, '이번 주 전체 4,000원');

  // 월별 선택 / 전체 누적
  const repNov = M.report(M.periodRange('pick', '2026-11'));
  eq([repNov.period.from, repNov.period.to], ['2026-11-01', '2026-11-30'], '월별 선택 범위');
  eq(repNov.totalFine, 0, '기준일 이전(11월)은 벌금 0');
  const repAll = M.report(M.periodRange('all'));
  eq(repAll.totalFine, 126000, '전체 누적 = 기준일 이후 합계');

  // 주기 토글: 맥체인 weekly → 주1회 모드
  setInputs({ cfgStart: '2026-12-01', cfgLink: 'https://example.com/piece', cfgFreq_piece: 'daily', cfgFine_piece: '1000', cfgFreq_mcheyne: 'weekly', cfgFine_mcheyne: '1500', cfgFreq_thanks: 'weekly', cfgFine_thanks: '1000', cfgFreq_prayer: 'daily', cfgFine_prayer: '1000' });
  await M.saveConfig();
  const repWk = M.report(M.periodRange('month'));
  const roWk = repWk.users.find(u => u.key === ownerKey), rkWk = repWk.users.find(u => u.key === kimKey);
  eq(M.cfg().mcheyne.freq, 'weekly', '맥체인 주기 weekly 전환');
  eq(repWk.buckets.mcheyne.buckets.length, 3, '맥체인 주1회 버킷 3주');
  eq([roWk.missions.mcheyne.ok, roWk.missions.mcheyne.fail, roWk.missions.mcheyne.fine], [1, 2, 3000], '맥체인 주1회: owner 12-20 포함 주 1성공, 2실패×1,500=3,000원');
  eq(rkWk.missions.mcheyne.fine, 4500, '맥체인 주1회: kim 3실패×1,500=4,500원');
  // 시작 기준일 변경 → 이전 미부과
  setInputs({ cfgStart: '2026-12-15', cfgLink: '', cfgFreq_piece: 'daily', cfgFine_piece: '1000', cfgFreq_mcheyne: 'daily', cfgFine_mcheyne: '1000', cfgFreq_thanks: 'weekly', cfgFine_thanks: '1000', cfgFreq_prayer: 'daily', cfgFine_prayer: '1000' });
  await M.saveConfig();
  const repS = M.report(M.periodRange('month'));
  eq(repS.buckets.piece.buckets.length, 7, '기준일 12-15 변경 → 매일 버킷 7일(12-15~12-21)');
  eq(repS.users.find(u => u.key === ownerKey).missions.piece.ok, 0, '기준일 이후 owner 조각말씀 0성공');
  eq(repS.users.find(u => u.key === ownerKey).missions.piece.fine, 7000, '기준일 이후 owner 조각말씀 7,000원');
  // 원복
  setInputs({ cfgStart: '2026-12-01', cfgLink: 'https://example.com/piece', cfgFreq_piece: 'daily', cfgFine_piece: '1000', cfgFreq_mcheyne: 'daily', cfgFine_mcheyne: '1000', cfgFreq_thanks: 'weekly', cfgFine_thanks: '1000', cfgFreq_prayer: 'daily', cfgFine_prayer: '1000' });
  await M.saveConfig();
  eq(M.cfg().mcheyne.freq, 'daily', '맥체인 daily 원복');

  /* ============ 5. 기도 10분 타이머 (1225-74: 00:00부터 스톱워치 · 10분 달성 후에도 계속 · 하루 누적) ============ */
  console.log('5) 기도 타이머');
  C.lsDel('together_timer_' + ownerKey);
  let ts = M.prState();
  ok(ts.date === '2026-12-22' && ts.elapsedSec === 0 && !ts.running && ts.startedAt === 0 && !ts.autoSaved, '1225-74: 초기 상태 = 오늘 날짜 · 00:00 · 정지');
  M.prStart();
  ts = M.prState();
  ok(ts.running && ts.startedAt > 0 && ts.elapsedSec === 0, '타이머 시작 → running · startedAt 기록 (00:00부터 증가)');
  ok(M.prElapsedMs() >= 0 && M.prElapsedMs() < 2000, '시작 직후 경과 ≈ 0초 (차감 없음)');
  // 일시정지: 경과 초를 elapsedSec에 누적
  C.lsSet('together_timer_' + ownerKey, { date: '2026-12-22', elapsedSec: 120, running: true, startedAt: Date.now() - 1000, autoSaved: false });
  M.prPause();
  ts = M.prState();
  ok(!ts.running && ts.elapsedSec >= 120.9 && ts.elapsedSec < 122, '일시정지 → 누적 초 보존');
  M.prStart();
  ts = M.prState();
  ok(ts.running && ts.elapsedSec >= 120.9, '재시작 → 이전 누적에서 이어서');
  // 자정 넘김 등 24시간 초과 비정상 값 안전 처리
  C.lsSet('together_timer_' + ownerKey, { date: '2026-12-22', elapsedSec: 0, running: true, startedAt: Date.now() - 90000000, autoSaved: false });
  ts = M.prState();
  ok(!ts.running && ts.elapsedSec === 86400, '실행 누적 24시간 초과 → 안전하게 정지·상한');
  // 초기화 2단계 확인
  C.lsSet('together_timer_' + ownerKey, { date: '2026-12-22', elapsedSec: 300, running: false, startedAt: 0, autoSaved: false });
  M.prReset(); await flush(2);
  ok(!!doc.getElementById('prResetOk') && doc.getElementById('modalRoot').textContent.indexOf('오늘 누적 기도 시간(05:00)을 00:00으로 초기화할까요?') >= 0, '초기화 → 확인 모달 문구');
  M.prResetCancel(); await flush(4);
  ts = M.prState();
  ok(ts.elapsedSec === 300, '초기화 취소 → 누적 시간 유지');
  M.prReset(); await flush(2); doc.getElementById('prResetOk').click(); await flush(4);
  ts = M.prState();
  ok(ts.elapsedSec === 0 && !ts.running, '초기화 확인 → 00:00 정지');
  // 10분 도달 → 자동 완료 기록 1회 + 계속 running
  const beforePrayN = Object.keys(((fb.db.together_mission_prayer[ownerKey] || {})['2026-12-22']) || {}).length;
  C.lsSet('together_timer_' + ownerKey, { date: '2026-12-22', elapsedSec: 0, running: true, startedAt: Date.now() - 600000, autoSaved: false });
  M.prTick();
  await flush(14);
  const afterPray = (fb.db.together_mission_prayer[ownerKey] || {})['2026-12-22'] || {};
  eq(Object.keys(afterPray).length, beforePrayN + 1, '10분(600초) 도달 → 자동 기록 1건 추가');
  const rec = Object.values(afterPray).pop();
  eq(rec.sec, 600, '완료 기록 sec=600');
  ok(rec.completedAt > 0, '완료 시각 저장');
  ts = M.prState();
  ok(ts.running === true && ts.autoSaved === true, '1225-74: 10분 달성 후에도 running 유지·autoSaved 기록 (멈추지 않음)');
  eq(M.isDone(ownerKey, '2026-12-22').prayer, true, '오늘 기도 미션 성공');
  M.prPause();
  C.lsDel('together_timer_' + ownerKey);

  /* ============ 6. 교제록 ============ */
  console.log('6) 교제록 CRUD·검색');
  // 부서원 필요(참여자 풀)
  setInputs({ mfName: '김임원', mfRole: '임원', mfPhone: '010-1', mfBirth: '', mfNote: '', mfUser: kimKey, mfActive: true });
  await A.saveMember('');
  setInputs({ mfName: '박부서원', mfRole: '2기', mfPhone: '010-2', mfBirth: '', mfNote: '', mfUser: parkKey, mfActive: true });
  await A.saveMember('');
  eq(A.members(false).length, 2, '부서원 2명 등록');
  await openNew63('officer');
  ok(F.form && F.form.type === 'officer', '임원교제 폼 열림');
  /* 1225-53: 임원교제는 수동 제목 입력칸 대신 3종 선택 — 고른 종류가 제목이 된다 */
  ok(!doc.getElementById('fTitle') && !!doc.getElementById('fOffTypes'), '1225-53: 임원교제 폼은 제목 입력칸 없이 3종 선택');
  eq(Array.from(doc.querySelectorAll('#fOffTypes .f-offtype')).map(b => b.getAttribute('data-ot')), ['동행부 임원교제', '청년전체 임원교제', '부서장 임원교제'], '1225-53: 임원교제 3종 선택 버튼');
  eq(F.form.officerType, '동행부 임원교제', '1225-53: 기본 임원교제 종류 = 동행부 임원교제');
  F.setOfficerType('청년전체 임원교제');
  eq(F.form.officerType, '청년전체 임원교제', '1225-53: 종류 선택 → 폼 상태 반영');
  F.togglePerson('김임원');
  F.addPerson(); // 입력 없음 → 무시
  setInputs({ fDate: '2026-12-20', fPlace: '청년부실', fBody: '나눔 내용\n기도제목' });
  await F.saveForm();
  let fo = Object.entries(fb.db.together_fellowship).filter(([, v]) => v.type === 'officer');
  eq(fo.length, 1, '임원교제록 작성');
  const foId = fo[0][0];
  eq(fo[0][1].title, '청년전체 임원교제', '1225-53: 선택한 임원교제 종류가 제목(title)이 된다');
  eq(fo[0][1].officerType, '청년전체 임원교제', '1225-53: officerType 저장');
  eq(fo[0][1].people, ['김임원'], '참여자 저장');
  eq(fo[0][1].author, '최성영', '작성자 자동 기록');
  eq(fo[0][1].authorKey, ownerKey, '작성자 key 기록');
  // 수정
  F.openForm('officer', foId);
  eq(F.form.officerType, '청년전체 임원교제', '1225-53: 수정 폼은 저장된 임원교제 종류로 시작');
  F.setOfficerType('부서장 임원교제');
  setInputs({ fDate: '2026-12-20', fPlace: '청년부실', fBody: '수정 본문' });
  await F.saveForm();
  eq(fb.db.together_fellowship[foId].title, '부서장 임원교제', '임원교제록 수정: 종류 = 제목');
  eq(fb.db.together_fellowship[foId].officerType, '부서장 임원교제', '1225-53: 수정 시 officerType 갱신');
  ok(fb.db.together_fellowship[foId].updatedAt > 0, '수정 시각 기록');
  // 검색/날짜 필터
  F.state.officer.q = '부서장'; eq(F.filtered('officer').length, 1, '검색 일치');
  F.state.officer.q = '없는말'; eq(F.filtered('officer').length, 0, '검색 불일치');
  F.state.officer.q = ''; F.state.officer.from = '2026-12-21'; eq(F.filtered('officer').length, 0, '시작일 필터');
  F.state.officer.from = ''; F.state.officer.to = '2026-12-19'; eq(F.filtered('officer').length, 0, '종료일 필터');
  F.state.officer.to = ''; eq(F.filtered('officer').length, 1, '필터 해제');
  // 심방
  await openNew63('visit');
  setInputs({ fDate: '2026-12-18', fTitle: '김성도 가정 심방', fPlace: '가정', fBody: '평안한 시간' });
  await F.saveForm();
  eq(Object.values(fb.db.together_fellowship).filter(v => v.type === 'visit').length, 1, '심방 교제록 작성');
  // 부서 (1225-49: 부서 교제록은 별도 폼 모달 없이 통합 포스터 화면 하나로 연다)
  await openNew63('dept'); await flush(4);
  ok(!!doc.querySelector('.fp-ov') && !!doc.getElementById('fpPoster') && !doc.querySelector('#modalRoot .modal-box'), '부서 교제록 새 기록 → 통합 포스터 화면 바로 열림(폼 모달 없음)');
  ok(!doc.querySelector('.fp-type') && doc.getElementById('fpPKind').textContent === '동행부 부서별교제', '부서 교제록: 전체교제/부서별교제 선택 없음 · 부서별교제 고정');
  setInputs({ fpDate: '2026-12-19', fpContent: '함께 식사' });
  doc.getElementById('fpDbSave').onclick(); await flush(30);
  eq(Object.values(fb.db.together_fellowship).filter(v => v.type === 'dept').length, 1, '부서 교제록 작성');
  // 삭제 (confirm 클릭)
  F.confirmDelete('officer', foId);
  ok(doc.getElementById('confirmOk'), '삭제 확인 모달');
  doc.getElementById('confirmOk').click();
  await flush(12);
  ok(!fb.db.together_fellowship[foId], '임원교제록 삭제');
  eq(Object.values(fb.db.together_fellowship).filter(v => v.type === 'officer').length, 0, '삭제 후 0건');
  // member는 작성 불가
  Auth.logout(); await Auth.login('park', 'zzzz', true);
  F.form = null;
  F.openForm('officer');
  eq(F.form, null, '부서원(member)은 교제록 작성 불가');
  Auth.logout(); await Auth.login('choe', '5678', true);

  /* ============ 7. 부서원·출석·통계·개근상 ============ */
  console.log('7) 출석·통계·개근상');
  A.initState();
  // 부서원 추가/비활성/삭제
  setInputs({ mfName: '임시', mfRole: '', mfPhone: '', mfBirth: '', mfNote: '', mfUser: '', mfActive: true });
  await A.saveMember('');
  let tmp = A.members(true).find(m => m.name === '임시'); ok(!!tmp, '부서원 추가');
  await A.toggleMember(tmp.id);
  ok(!A.members(false).some(m => m.name === '임시'), '비활성 → 목록 제외');
  ok(A.members(true).some(m => m.name === '임시'), '비활성 포함 목록엔 존재');
  A.deleteMember(tmp.id);
  doc.getElementById('confirmOk').click(); await flush(12);
  ok(!A.members(true).some(m => m.name === '임시'), '부서원 삭제');
  // 이름으로 3명 id 정리
  const mem = A.members(false);
  eq(mem.length, 2, '부서원 2명 유지');
  const mKim = A.members(true).find(m => m.name === '김임원');
  const mPark = A.members(true).find(m => m.name === '박부서원');
  const mAdd = await C.db.post('together_members', { name: '이지각', role: '3기', phone: '', birth: '', note: '', userKey: '', active: true, createdAt: Date.now() });
  const mLee = A.members(true).find(m => m.name === '이지각');
  eq(A.members(false).length, 3, '부서원 3명');

  // 출석체크: 토요일 자동 선택
  A.state.checkDate = '2026-12-19'; A.state.checkSession = A.defaultSessionFor('2026-12-19');
  eq(A.state.checkSession, 'sat', '토요일 → 부서모임 자동 선택');
  eq(A.defaultSessionFor('2026-12-20'), 'sun', '주일 자동 선택');
  eq(A.defaultSessionFor('2026-12-16'), 'wed', '수요일 자동 선택');
  await A.mark(mKim.id, 'present');
  eq(A.attVal('2026-12-19', 'sat', mKim.id), 'present', '터치 한번 출석 저장');
  eq(fb.db.together_attendance['2026-12-19'].sat[mKim.id], true, '저장 형식 present=true');
  await A.mark(mKim.id, 'present');
  eq(A.attVal('2026-12-19', 'sat', mKim.id), null, '같은 버튼 다시 누르면 해제');
  await A.mark(mKim.id, 'late'); eq(fb.db.together_attendance['2026-12-19'].sat[mKim.id], 'late', '지각 저장');
  await A.mark(mKim.id, 'absent'); eq(fb.db.together_attendance['2026-12-19'].sat[mKim.id], 'absent', '결석 저장');
  await A.mark(mKim.id, 'present');
  // 전체 출석
  A.state.checkDate = '2026-12-20'; A.state.checkSession = 'sun';
  await A.allPresent();
  eq([mKim.id, mPark.id, mLee.id].map(id => A.attVal('2026-12-20', 'sun', id)), ['present', 'present', 'present'], '전체 출석 저장');
  // 비임원은 출석체크 불가
  Auth.logout(); await Auth.login('park', 'zzzz', true);
  await A.mark(mKim.id, 'late');
  eq(A.attVal('2026-12-20', 'sun', mKim.id), 'present', '부서원(member)은 출석체크 불가');
  Auth.logout(); await Auth.login('choe', '5678', true);

  // 통계용 데이터 구성 (Q4 2026)
  const AT = {
    '2026-12-05': { sat: { [mKim.id]: true, [mLee.id]: true, [mPark.id]: true } },
    '2026-12-12': { sat: { [mKim.id]: true, [mLee.id]: 'late', [mPark.id]: true } },
    '2026-12-19': { sat: { [mKim.id]: true, [mLee.id]: true, [mPark.id]: true } },
    '2026-12-06': { sun: { [mKim.id]: true, [mLee.id]: true, [mPark.id]: true } },
    '2026-12-13': { sun: { [mKim.id]: true, [mLee.id]: true, [mPark.id]: 'absent' } },
    '2026-12-20': { sun: { [mKim.id]: true, [mLee.id]: true, [mPark.id]: 'absent' } },
    '2026-12-09': { wed: { [mKim.id]: true, [mLee.id]: true, [mPark.id]: 'late' } },
    '2026-12-16': { wed: { [mKim.id]: true, [mLee.id]: 'absent', [mPark.id]: true } }
  };
  await C.db.set('together_attendance', AT);
  // 기간 범위
  eq(A.periodOf({ periodType: 'month', year: 2026, month: 12 }).from, '2026-12-01', '월별 범위 from');
  eq(A.periodOf({ periodType: 'quarter', year: 2026, quarter: 4 }).from, '2026-10-01', '4분기 from');
  eq(A.periodOf({ periodType: 'quarter', year: 2026, quarter: 4 }).to, '2026-12-31', '4분기 to');
  eq(A.periodOf({ periodType: 'half', year: 2026, half: 1 }).to, '2026-06-30', '상반기 to');
  eq(A.periodOf({ periodType: 'half', year: 2026, half: 2 }).from, '2026-07-01', '하반기 from');
  eq(A.periodOf({ periodType: 'year', year: 2026 }).to, '2026-12-31', '연별 to');
  // Q4 전체 통계
  const q4 = A.periodOf({ periodType: 'quarter', year: 2026, quarter: 4 });
  const res = A.compute(q4, 'all', A.members(false));
  eq(res.meetings.length, 8, '기록된 모임 8회');
  eq([res.overall.present, res.overall.late, res.overall.absent], [19, 2, 3], '전체 출석19/지각2/결석3');
  eq(res.overall.rate, 88, '전체 출석률 88%');
  eq(res.overall.avg, 2.6, '평균 출석 인원 2.6명');
  eq(res.overall.maxAttend, 3, '최대 출석 3명');
  const byName = n => res.members.find(x => x.name === n);
  eq([byName('김임원').total.present, byName('김임원').total.late, byName('김임원').total.absent, byName('김임원').total.rate], [8, 0, 0, 100], '김임원 8출석 100%');
  eq([byName('이지각').total.present, byName('이지각').total.late, byName('이지각').total.absent, byName('이지각').total.rate], [6, 1, 1, 88], '이지각 6/1/1 88%');
  eq([byName('박부서원').total.present, byName('박부서원').total.late, byName('박부서원').total.absent, byName('박부서원').total.rate], [5, 1, 2, 75], '박부서원 5/1/2 75%');
  eq(res.members.map(x => x.name), ['김임원', '이지각', '박부서원'], '개인별 출석률 내림차순 정렬');
  // 토요일 필터
  const resSat = A.compute(q4, 'sat', A.members(false));
  eq(resSat.meetings.length, 3, '토요일 모임 3회');
  const satLee = resSat.members.find(x => x.name === '이지각');
  eq([satLee.sessions.sat.present, satLee.sessions.sat.late, satLee.sessions.sat.absent, satLee.sessions.sat.rate], [2, 1, 0, 100], '이지각 토요일 2출석·1지각·100%');
  // 월별 12월
  const dec = A.compute(A.periodOf({ periodType: 'month', year: 2026, month: 12 }), 'all', A.members(false));
  eq(dec.meetings.length, 8, '12월 모임 8회');
  // 11월: 기록 없음
  const nov = A.compute(A.periodOf({ periodType: 'month', year: 2026, month: 11 }), 'all', A.members(false));
  eq([nov.meetings.length, nov.overall.rate, nov.overall.avg], [0, null, null], '11월 기록 없음 → null');
  // 개근상 Q4
  const aw = A.awards(2026, 4);
  eq([aw.counts.sat, aw.counts.sun, aw.counts.wed, aw.counts.all], [3, 3, 2, 8], '4분기 기록 날짜 수');
  eq(aw.winners.sat.map(x => x.name).sort(), ['김임원', '박부서원'].sort(), '토요일 개근 = 김임원·박부서원 (이지각은 지각 1회)');
  eq(aw.winners.sun.map(x => x.name).sort(), ['김임원', '이지각'].sort(), '주일 개근 = 김임원·이지각');
  eq(aw.winners.wed.map(x => x.name), ['김임원'], '수요일 개근 = 김임원');
  eq(aw.winners.all.map(x => x.name), ['김임원'], '전체 개근 = 김임원');
  const aw1 = A.awards(2026, 1);
  eq([aw1.winners.sat, aw1.winners.sun, aw1.winners.wed, aw1.winners.all], [null, null, null, null], '1분기 기록 없음 → null');
  eq(aw1.counts.all, 0, '1분기 기록 0');
  // 통계 화면 렌더
  C.ui.tab = 'meeting'; C.ui.aView = 'stats';
  A.state.stats = { periodType: 'quarter', year: 2026, quarter: 4, month: 12, half: 2, session: 'all', search: '' };
  A.render(doc.getElementById('app'));
  const appHtml = doc.getElementById('app').innerHTML;
  has(appHtml, '88%', '통계 화면 전체 출석률');
  has(appHtml, '2.6명', '통계 화면 평균 출석');
  has(appHtml, '분기별 개근상', '개근상 섹션');
  has(appHtml, '김임원', '개근상 배지/개인별 표');
  has(appHtml, 'award-badge', '개근상 배지');
  // 개인 검색
  A.setMemberSearch('지각');
  const bodyHtml = doc.getElementById('statMembersBody').innerHTML;
  has(bodyHtml, '이지각', '개인별 검색 일치');
  ok(bodyHtml.indexOf('박부서원') < 0, '개인별 검색 불일치 제외');
  A.setMemberSearch('');
  // 개인 상세 모달
  A.openMemberDetail(mLee.id);
  has(doc.getElementById('modalRoot').innerHTML, '지각', '개인 상세 이력 모달');
  C.closeModal();
  // 출석체크 화면 렌더
  C.ui.aView = 'check'; A.state.checkDate = '2026-12-19'; A.state.checkSession = 'sat';
  A.render(doc.getElementById('app'));
  has(doc.getElementById('app').innerHTML, '부서원 관리', '출석체크 화면');
  A.openMembers();
  has(doc.getElementById('modalRoot').innerHTML, '이지각', '부서원 관리 모달');
  C.closeModal();
  // 부서 교제록 화면 (교제록 탭 dept — 서브탭 5개: 일정·부서교제·임원교제·심방교제·월간교제)
  C.ui.tab = 'fellowship'; C.ui.fellowshipType = 'dept';
  F.render(doc.getElementById('app'));
  has(doc.getElementById('app').innerHTML, '부서교제', '부서교제 섹션');
  has(doc.getElementById('app').innerHTML, '함께 식사', '부서 교제록 목록');
  const fh = doc.getElementById('app').innerHTML;
  ok(fh.indexOf('data-ft="events"') >= 0 && fh.indexOf('data-ft="monthly"') >= 0 && fh.indexOf('data-ft="dept"') >= 0 && fh.indexOf('data-ft="officer"') >= 0 && fh.indexOf('data-ft="visit"') >= 0, '교제록 5개 서브탭(일정·부서교제·임원교제·심방교제·월간교제)');
  ok(fh.indexOf('data-ft="events"') < fh.indexOf('data-ft="dept"') && fh.indexOf('data-ft="dept"') < fh.indexOf('data-ft="officer"') && fh.indexOf('data-ft="officer"') < fh.indexOf('data-ft="visit"') && fh.indexOf('data-ft="visit"') < fh.indexOf('data-ft="monthly"'), '교제록 서브탭 순서: 일정→부서교제→임원교제→심방교제→월간교제(마지막)');
  eq(Array.from(doc.querySelectorAll('#app .f-seg .seg-btn')).map(b => b.textContent.replace(/\s+/g, '')), ['📅일정', '👥부서교제', '🤝임원교제', '❤️심방교제', '📋월간교제'], '교제록 서브탭 라벨: 이모지 1개씩 · 록 제거 · 월간교제 마지막');
  has(fh, '일정', '일정 서브탭 라벨');
  has(fh, '월간교제', '월간교제 서브탭 라벨');
  has(fh, '임원교제', '임원교제 라벨');
  has(fh, '심방교제', '심방교제 라벨');
  // 출석부 탭은 출석체크·통계 2개 서브탭만 (부서 교제록 중복 제거)
  C.ui.tab = 'meeting'; C.ui.aView = 'dept';
  A.render(doc.getElementById('app'));
  eq(doc.querySelectorAll('#app .a-seg .seg-btn').length, 2, '출석부 서브탭 2개');
  ok(doc.getElementById('app').innerHTML.indexOf('data-av="dept"') < 0, '출석부에 부서 교제록 서브탭 없음');
  has(doc.getElementById('app').innerHTML, '✅ 출석체크', '출석부 출석체크 서브탭');
  has(doc.getElementById('app').innerHTML, '📊 출석 통계', '출석부 통계 서브탭');
  ok(doc.getElementById('app').querySelector('.a-seg').textContent.indexOf('개근상') < 0, '출석부 서브탭에 개근상 문구 없음(1223-18)');
  C.ui.aView = 'check';
  C.ui.tab = 'meeting';

  /* ============ 8. 홈·미션 화면 렌더 & 관리/백업 ============ */
  console.log('8) 화면 렌더·백업·보안 규칙');
  C.ui.tab = 'home'; C.app.render();
  ok(doc.getElementById('app').innerHTML.indexOf('오늘의 맥체인') < 0, '홈 맥체인 카드 삭제');
  has(doc.getElementById('app').innerHTML, 'id="homeAttCard"', '홈 부서원 연간 출석통계 카드');
  has(doc.getElementById('app').innerHTML, 'id="homeFineCard"', '홈 연간 누적 벌금 카드');
  has(doc.getElementById('app').innerHTML, 'id="homeFellowshipCard"', '홈 교제록 바로가기 카드');
  has(doc.getElementById('app').innerHTML, 'id="homeAccCard"', '홈 회계 현재 잔액 카드');
  has(doc.getElementById('app').innerHTML, 'homeTodayGroup', '홈 진행률 오늘 미션 그룹');
  has(doc.getElementById('app').innerHTML, 'homeWeekGroup', '홈 진행률 이번 주 미션 그룹');
  has(doc.getElementById('app').innerHTML, '동행부', '홈 표어');
  C.ui.tab = 'mission'; C.ui.mView = 'mine'; M.mcDate = '2026-12-22'; M.mcMonth = '2026-12';
  M.render(doc.getElementById('app'));
  let mh = doc.getElementById('app').innerHTML;
  has(mh, '조각말씀 나누기', '미션 내 미션 조각말씀');
  has(mh, '① 성경읽기', '미션 내 미션 맥체인');
  has(mh, '감사일기', '미션 내 미션 감사일기');
  has(mh, '② 기도 10분', '미션 내 기도 타이머');
  ok(mh.indexOf('prTimer') < 0 && mh.indexOf('pieceText') < 0 && mh.indexOf('calendar') < 0, '내 미션 첫 화면: 긴 타이머·입력폼·달력 없음 (팝업으로)');
  M.openMission('mcheyne');
  has(doc.getElementById('sheetRoot').innerHTML, '대하 26', '12/22 맥체인 풀 구절 표시 (팝업)');
  ok(doc.getElementById('sheetRoot').innerHTML.indexOf('mc-abbr') < 0, '맥체인 중복 약어 줄 제거(풀 구절 한 줄만)');
  has(doc.getElementById('sheetRoot').innerHTML, 'id="mcCheckAllBtn"', '맥체인 전체 체크 버튼');
  M.closeMission(true);
  C.ui.mView = 'all'; M.periodKind = 'thisweek'; M.feedKind = 'all';
  M.render(doc.getElementById('app'));
  mh = doc.getElementById('app').innerHTML;
  has(mh, '주간 총 정산금', '전체 현황 주간 총 정산금');
  has(mh, '4,000원', '이번 주 총 정산금');
  has(mh, '주간 정산표', '전체 현황 주간 정산표');
  has(mh, '최근 수행 요약', '최근 수행 요약 피드');
  has(mh, '진행 중', '진행 중 표시');
  C.ui.mView = 'config';
  M.render(doc.getElementById('app'));
  mh = doc.getElementById('app').innerHTML;
  has(mh, '시작 기준일', '미션 설정 화면');
  eq(doc.getElementById('cfgStart').value, '2026-12-01', '설정 기준일 값 표시');

  // 관리: 내 정보·회원 관리·백업·규칙
  C.ui.tab = 'admin'; C.ui.adView = 'me'; D.render(doc.getElementById('app'));
  has(doc.getElementById('app').innerHTML, '비밀번호 변경', '관리 내 정보');
  C.ui.adView = 'users'; D.render(doc.getElementById('app'));
  has(doc.getElementById('app').innerHTML, '회원 관리', '관리 회원 관리');
  has(doc.getElementById('app').innerHTML, '박부서원', '회원 목록');
  // 백업
  const backup = await D.buildBackup();
  eq(Object.keys(backup.data).sort(), C.PATHS.slice().sort(), '백업에 together_* 12개 경로');
  ok(backup.data.together_users && backup.data.together_attendance && backup.data.together_fellowship, '백업에 데이터 포함');
  ok(C.PATHS.every(p => p.indexOf('together_') === 0), '경로 모두 together_*');
  // 복원: church_* 키는 무시
  D.confirmRestore({ data: { church_users: { evil: 1 }, together_meta: { restored: true, byTest: 1 }, evil_path: 1 } });
  doc.getElementById('confirmOk').click();
  await flush(16);
  eq(fb.db.together_meta.restored, true, '백업 복원 together_meta 반영');
  ok(fb.db.church_users === undefined, '복원이 church_*를 건드리지 않음');
  eq(Object.keys(fb.db.together_fellowship).length, 2, '복원 후 기존 together 데이터 유지(백업 파일에 포함분)');
  // 규칙 안내
  C.ui.adView = 'rules'; D.render(doc.getElementById('app'));
  const rh = doc.getElementById('app').innerHTML;
  C.PATHS.forEach(p => has(D.RULES_SNIPPET, p, '규칙 스니펫 ' + p));
  ok(D.RULES_SNIPPET.indexOf('church_') < 0, '규칙 스니펫에 church_ 없음');
  has(rh, 'copyRulesBtn', '규칙 복사 버튼');
  // 저장 요청이 모두 together_* 경로만 건드렸는지
  const badPaths = fb.log.filter(x => x.p.indexOf('together_') !== 0);
  eq(badPaths.length, 0, '모든 Firebase 요청이 together_* 경로만 사용 (church_ 접근 0건)');
  ok(fb.log.length > 30, '요청 로그 기록(' + fb.log.length + ')');

  /* ============ 9. 1223-03 개선: 오너 전용 설정·참여자 지정·순서·모아보기·설치·주기 ============ */
  console.log('9) 1223-03 개선 사항');
  const idxHtml = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
  const swJs = fs.readFileSync(path.join(ROOT, 'sw.js'), 'utf8');
  has(idxHtml, '1223-22', 'index.html 캐시 버전 1223-22');
  ok(idxHtml.indexOf('1223-07') < 0, 'index.html 1223-07 잔존 0');
  has(swJs, 'together-v1223-22', 'sw.js CACHE 1223-22');
  eq(C.VERSION, '1223-22', 'core VERSION 1223-22');
  ok(swJs.indexOf('1223-07') < 0, 'sw.js 1223-07 잔존 0');

  // (1) 오너 전용 미션 설정
  C.ui.tab = 'mission'; C.ui.mView = 'config'; M.render(doc.getElementById('app'));
  has(doc.getElementById('app').innerHTML, 'data-view="config"', '오너: 미션 설정 세그먼트 버튼 표시');
  ok(!!doc.getElementById('cfgSaveBtn'), '오너: 미션 설정 저장 버튼 표시');
  ok(!doc.getElementById('configReadonlyNote'), '오너: 읽기 전용 안내 없음');
  ok(!!doc.getElementById('participantsCard') && !!doc.getElementById('partSaveBtn'), '오너: 미션 참여자 지정 카드·저장 버튼');
  eq(doc.querySelector('#app #cfgStart').value, '2026-12-01', '오너 설정 기준일 값 표시');
  C.ui.tab = 'admin'; C.ui.adView = 'me'; D.render(doc.getElementById('app'));
  has(doc.getElementById('app').innerHTML, 'data-ad="rules"', '오너: 보안 규칙 서브탭 표시');
  D.setView('rules');
  ok(!!doc.getElementById('rulesPre'), '오너: 보안 규칙 열람 가능');

  // (4) 순서(1223-05): 진행률 → 성경(맥체인) → 기도 → 조각말씀 → 감사일기 (전체 참가자 현황은 전체 현황 탭으로 이동)
  C.ui.mView = 'mine'; M.render(doc.getElementById('app'));
  mh = doc.getElementById('app').innerHTML;
  const order = ['missionProgress', 'mcheyneCard', 'prayerCard', 'pieceCard', 'thanksCard'];
  const pos = order.map(x => mh.indexOf('id="' + x + '"'));
  ok(pos.every((p, i) => p >= 0 && (i === 0 || p > pos[i - 1])), '내 미션 순서: 진행률→성경→기도→조각말씀→감사일기 (' + pos.join(',') + ')');
  ok(mh.indexOf('id="participantOverview"') < 0, '내 미션 탭에는 전체 참가자 현황 없음');
  has(mh, '① 성경읽기', '성경읽기 ① 제목');
  has(mh, '② 기도 10분', '기도 ② 제목');
  has(mh, '③ 조각말씀 나누기', '조각말씀 ③ 제목');
  has(mh, '④ 감사일기', '감사일기 ④ 제목');
  has(mh, '월~일', '주 1회 월~일 안내');
  has(mh, '오늘', '진행률 오늘 바');
  has(mh, '이번 주', '진행률 이번 주 바');
  // 주 1회 판정: 월~일 (2026-12-22 화요일 기준 이번 주 12-21~12-27)
  eq(C.weekStart('2026-12-22'), '2026-12-21', '주간 시작 월요일');
  eq(C.weekEnd('2026-12-22'), '2026-12-27', '주간 종료 일요일');
  eq(M.cycleStatus(kimKey).status.thanks, 'done', 'kim 감사일기(주1회) 이번 주(월~일) 완료 O');
  eq(M.cycleStatus(kimKey).status.mcheyne, 'todo', 'kim 맥체인 오늘 미완료 X');
  eq(M.cycleStatus(parkKey).status.thanks, 'doing', 'park 감사일기(주1회) 이번 주 진행 중');
  eq(M.cycleStatus(ownerKey).done, 4, 'owner 현재 주기 4/4');

  // (4-2) 1223-07: 중복 전체 참가자 현황표 삭제 · 주차 정산/전체 누적만 · 총 정산금 최상단
  C.ui.mView = 'all'; M.periodKind = 'month'; M.feedKind = 'all'; M.render(doc.getElementById('app'));
  const allHtml = doc.getElementById('app').innerHTML;
  ok(allHtml.indexOf('id="participantOverview"') < 0, '전체 현황 탭에서 중복 참가자 현황표 제거');
  const pBtns = Array.from(doc.querySelectorAll('#app .m-period-seg .seg-btn')).map(b => b.getAttribute('data-period') + ':' + b.textContent);
  eq(pBtns, ['weekpick:주차 정산', 'cum:누적'], '기간 선택: 주차 정산·누적 2개만');
  ok(allHtml.indexOf('data-period="thisweek"') < 0 && allHtml.indexOf('data-period="lastweek"') < 0, '이번 주/지난주 버튼 제거');
  ok(allHtml.indexOf('id="totalFineCard"') >= 0 && allHtml.indexOf('id="totalFineCard"') < allHtml.indexOf('id="weekSettleCard"'), '총 정산금 카드가 정산표보다 위(주차 선택 바로 아래)');
  has(allHtml, '주간 총 정산금', '주간 총 정산금 라벨');
  has(allHtml, '참여자 2명', '전체 합산 카드 참여자 수');
  C.ui.mView = 'mine'; M.render(doc.getElementById('app'));

  // (4-3) 조각말씀·감사일기 전체 모아보기 (팝업 시트 안)
  await C.db.post('together_mission_piece', { userKey: kimKey, date: '2026-12-21', text: '김임원의 묵상입니다', link: 'https://kim.example/1', createdAt: 4000 });
  M.allPieceShown = 5; M.allThanksShown = 5;
  M.openMission('piece');
  mh = doc.getElementById('sheetRoot').innerHTML;
  const allPieceHtml = mh.slice(mh.indexOf('id="allPieceList"'), mh.indexOf('id="allThanksList"') > 0 ? mh.indexOf('id="allThanksList"') : mh.length);
  has(allPieceHtml, '김임원의 묵상입니다', '다른 참가자 조각말씀 표시');
  has(allPieceHtml, '김임원', '조각말씀 작성자 이름');
  has(allPieceHtml, 'https://kim.example/1', '조각말씀 링크 표시');
  has(allPieceHtml, '오늘의 묵상', '내 조각말씀도 전체 목록에 표시');
  M.closeMission(true);
  M.openMission('thanks');
  mh = doc.getElementById('sheetRoot').innerHTML;
  const allThanksHtml = mh.slice(mh.indexOf('id="allThanksList"'));
  has(allThanksHtml, '감사2', '다른 참가자 감사일기 표시');
  has(allThanksHtml, '김임원', '감사일기 작성자 이름');
  has(allThanksHtml, '오늘의 감사', '내 감사일기도 전체 목록에 표시');
  M.closeMission(true);
  // 더 보기: 8건 중 5건 → 더 보기 → 8건
  for (let i = 0; i < 4; i++) await C.db.post('together_mission_piece', { userKey: kimKey, date: '2026-12-' + (10 + i), text: '묵상추가' + i, link: '', createdAt: 4100 + i });
  M.allPieceShown = 5; M.openMission('piece');
  mh = doc.getElementById('sheetRoot').innerHTML;
  eq(M.allEntries('piece').length, 8, '전체 조각말씀 8건');
  ok(!!doc.getElementById('morePieceBtn'), '5건 초과 → 더 보기 버튼');
  ok(mh.indexOf('묵상추가0') < 0, '더 보기 전에는 오래된 글 감춤');
  M.morePiece();
  mh = doc.getElementById('sheetRoot').innerHTML;
  ok(!doc.getElementById('morePieceBtn'), '더 보기 후 버튼 없음');
  has(mh, '묵상추가0', '더 보기 후 오래된 글 표시');
  M.closeMission(true);
  // 수정/삭제 권한: 본인 글 또는 오너
  ok(M.canEditEntry({ userKey: ownerKey }) && M.canEditEntry({ userKey: kimKey }), '오너는 모든 글 수정 가능');

  // (2) 앱 설치: 헤더 작은 아이콘 · 브라우저 전용(설치된 앱에서는 숨김)
  has(C.install.btnHtml('', 'tbtn'), '앱으로 설치', '설치 버튼 HTML');
  has(C.install.iconHtml('tIcon'), '앱으로 설치', '작은 설치 아이콘 HTML');
  has(C.install.iconHtml('tIcon'), 'aria-label="앱으로 설치"', '작은 설치 아이콘 aria-label');
  has(idxHtml, 'id="installBtnTop"', '헤더 상단 설치 아이콘 #installBtnTop');
  has(idxHtml, 'class="icon-btn install-top-btn" id="installBtnTop"', '헤더 설치 아이콘 버튼');
  has(idxHtml, 'title="앱으로 설치"', '헤더 설치 아이콘 title');
  const cssTxt = fs.readFileSync(path.join(ROOT, 'styles.css'), 'utf8');
  has(cssTxt, 'display-mode: standalone', 'standalone 미디어쿼리로 설치 버튼 숨김');
  has(cssTxt, 'html.installed-app .install-top-btn', 'installed-app 클래스로 설치 버튼 숨김');
  Auth.renderGate('login');
  has(doc.getElementById('authGate').innerHTML, 'installBtnGate', '로그인 화면 설치 버튼');
  has(doc.getElementById('authGate').innerHTML, '앱으로 설치', '로그인 화면 설치 버튼 문구');
  C.app.start();
  C.ui.tab = 'home'; C.app.render();
  ok(doc.getElementById('app').innerHTML.indexOf('installBtnHome') < 0, '홈 큰 설치 버튼 제거');
  ok(doc.getElementById('app').innerHTML.indexOf('homeInstall') < 0, '홈 설치 카드 제거');
  ok(doc.getElementById('app').innerHTML.indexOf('오늘의 맥체인') < 0, '홈 맥체인 카드 삭제 유지');
  has(doc.getElementById('app').innerHTML, 'homeMission_mcheyne', '홈 미션 항목 링크(성경)');
  has(doc.getElementById('app').innerHTML, 'homeMission_prayer', '홈 미션 항목 링크(기도)');
  has(doc.getElementById('app').innerHTML, 'homeMission_piece', '홈 미션 항목 링크(조각말씀)');
  has(doc.getElementById('app').innerHTML, 'homeMission_thanks', '홈 미션 항목 링크(감사일기)');
  // 1223-15: 홈에서 미션 항목 누르면 미션 탭으로 이동하지 않고 홈 위에 해당 미션 팝업만 바로 열림
  C.ui.tab = 'home'; C.app.render();
  C.home.goMission('piece');
  eq(C.ui.tab, 'home', '홈 미션 클릭 → 홈 유지(미션 탭 전환 없음)');
  ok(!!doc.getElementById('homeMissionCard'), '홈 미션 클릭 → 홈 화면 유지');
  ok(!!doc.getElementById('sheetBody') && !!doc.getElementById('pieceText'), '홈 조각말씀 클릭 → 조각말씀 팝업 열림');
  M.closeMission(true);
  ok(C.ui.tab === 'home' && !!doc.getElementById('homeMissionCard'), '팝업 닫기 후 홈 화면 유지');
  C.ui.tab = 'home'; C.home.goMission('prayer');
  ok(C.ui.tab === 'home' && !!doc.getElementById('prTimer'), '홈 기도 클릭 → 홈 유지 + 기도 팝업 열림');
  M.closeMission(true);
  C.ui.tab = 'home'; C.home.goMission('thanks');
  ok(C.ui.tab === 'home' && !!doc.getElementById('thanksText'), '홈 감사일기 클릭 → 홈 유지 + 감사일기 팝업 열림');
  M.closeMission(true);
  C.ui.tab = 'home'; C.home.goMission('mcheyne');
  ok(C.ui.tab === 'home' && doc.getElementById('mcDateInput').value === '2026-12-22', '홈 성경읽기 클릭 → 홈 유지 + 오늘 맥체인 팝업');
  M.closeMission(true);
  C.ui.tab = 'admin'; C.ui.adView = 'me'; D.render(doc.getElementById('app'));
  ok(doc.getElementById('app').innerHTML.indexOf('installBtnAdmin') < 0, '관리(내 정보) 화면 큰 설치 버튼 제거');
  ok(doc.getElementById('app').innerHTML.indexOf('installCard') < 0, '관리 화면 설치 카드 제거');
  // beforeinstallprompt 캡처 → 탭 한 번으로 prompt()
  let prompted = 0;
  const bip = new win.Event('beforeinstallprompt');
  bip.prompt = () => { prompted++; };
  bip.userChoice = Promise.resolve({ outcome: 'accepted' });
  win.dispatchEvent(bip);
  ok(C.install.deferred === bip, 'beforeinstallprompt 이벤트 캡처');
  await C.install.prompt();
  eq(prompted, 1, '설치 버튼 → prompt() 실행');
  ok(C.install.deferred === null, 'prompt 후 deferred 비움');
  // 프롬프트가 없는 환경 → 브라우저별 안내 모달
  C.install.showGuide();
  has(doc.getElementById('modalRoot').innerHTML, '홈 화면에 추가', '프롬프트 없을 때 설치 안내 모달');
  C.closeModal();
  eq(C.install.detect('Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 Version/17.0 Mobile/15E148 Safari/604.1'), 'ios', 'iOS Safari 감지');
  eq(C.install.detect('Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 Chrome/120.0 Mobile Safari/537.36'), 'chrome', 'Android Chrome 감지');
  eq(C.install.detect('Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 Chrome/120.0 Mobile Safari/537.36; KAKAOTALK 10.0'), 'inapp', '카카오톡 인앱 감지');
  has(C.install.guideHtml('ios'), '공유', 'iOS 안내 공유');
  has(C.install.guideHtml('inapp'), '크롬으로 열기', '인앱 안내 크롬으로 열기');
  has(C.install.guideHtml('chrome'), '앱 설치', '크롬 안내 앱 설치');
  // appinstalled → 설치된 앱: 헤더·로그인·모든 설치 버튼 숨김
  win.dispatchEvent(new win.Event('appinstalled'));
  ok(C.install.isInstalled(), 'appinstalled → 설치됨 상태');
  eq(C.install.btnHtml(), '', '설치 후 큰 설치 버튼 숨김');
  eq(C.install.iconHtml('x'), '', '설치 후 헤더 설치 아이콘 숨김');
  eq(C.install.gateHtml('x'), '', '설치 후 로그인 설치 링크 숨김');
  eq(doc.getElementById('installBtnTop').style.display, 'none', 'appinstalled 후 헤더 아이콘 display:none');
  ok(doc.documentElement.classList.contains('installed-app'), 'appinstalled 후 html.installed-app 클래스');
  // 브라우저로 돌아오면 다시 표시
  C.install.installed = false; C.install.applyVisibility();
  eq(doc.getElementById('installBtnTop').style.display, '', '브라우저: 헤더 설치 아이콘 표시');
  ok(!doc.documentElement.classList.contains('installed-app'), '브라우저: installed-app 클래스 없음');
  // standalone (홈 화면 앱으로 실행) → 설치 버튼 완전히 숨김
  Object.defineProperty(win.navigator, 'standalone', { value: true, configurable: true });
  ok(C.install.isStandalone(), 'navigator.standalone === true → standalone');
  eq(C.install.btnHtml(), '', 'standalone 앱에서는 큰 설치 버튼 없음');
  eq(C.install.iconHtml('x'), '', 'standalone 앱에서는 헤더 설치 아이콘 없음');
  C.install.applyVisibility();
  eq(doc.getElementById('installBtnTop').style.display, 'none', 'standalone: 헤더 아이콘 display:none');
  Object.defineProperty(win.navigator, 'standalone', { value: false, configurable: true });
  C.install.applyVisibility();
  eq(doc.getElementById('installBtnTop').style.display, '', 'standalone 해제 후 헤더 아이콘 표시');

  // (1-b) 비오너(officer): 미션 설정 탭 자체가 숨김 · 직접 호출·상태 지정도 차단
  Auth.logout(); await Auth.login('kim', 'abcd', true);
  ok(Auth.hasOwner(), '오너 생성 후 hasOwner true');
  Auth.renderGate('login');
  ok(doc.getElementById('authGate').innerHTML.indexOf('Firebase') < 0 && doc.getElementById('authGate').innerHTML.indexOf('보안 규칙') < 0, '오너 생성 후에도 로그인 화면 Firebase 안내 없음');
  C.ui.tab = 'mission'; C.ui.mView = 'mine'; M.render(doc.getElementById('app'));
  let nonOwnerHtml = doc.getElementById('app').innerHTML;
  ok(nonOwnerHtml.indexOf('data-view="config"') < 0, '임원: 미션 설정 세그먼트 버튼 없음');
  has(nonOwnerHtml, 'data-view="mine"', '임원: 내 미션 탭은 표시');
  has(nonOwnerHtml, 'data-view="all"', '임원: 전체 현황 탭은 표시');
  // 직접 상태 지정 → 내 미션으로 되돌리고 차단 토스트
  doc.getElementById('toastRoot').innerHTML = '';
  C.ui.mView = 'config'; M.render(doc.getElementById('app'));
  eq(C.ui.mView, 'mine', '임원: config 직접 상태 → 내 미션으로 되돌림');
  ok(!doc.querySelector('#app #cfgStart') && !doc.querySelector('#app #cfgSaveBtn'), '임원: 미션 설정 화면 미노출');
  has(doc.getElementById('toastRoot').textContent, '오너·관리자만 열 수 있습니다.', '임원: 미션 설정 차단 토스트');
  // 직접 호출 setView('config') → 차단
  doc.getElementById('toastRoot').innerHTML = '';
  M.setView('config');
  eq(C.ui.mView, 'mine', '임원: setView(config) → 내 미션');
  has(doc.getElementById('toastRoot').textContent, '오너·관리자만 열 수 있습니다.', '임원: setView 차단 토스트');
  ok(!doc.querySelector('#app #cfgStart'), '임원: setView 후에도 설정 화면 미노출');
  // 규칙·참여자 변경 API도 그대로 차단
  setInputs({ cfgStart: '2026-12-10', cfgLink: '', cfgFreq_mcheyne: 'daily', cfgFine_mcheyne: '1000', cfgFreq_prayer: 'daily', cfgFine_prayer: '1000', cfgFreq_piece: 'daily', cfgFine_piece: '1000', cfgFreq_thanks: 'weekly', cfgFine_thanks: '1000' });
  await M.saveConfig();
  eq(M.cfg().startDate, '2026-12-01', '임원(officer)의 설정 변경 차단');
  eq(await M.setParticipant(parkKey, true), false, 'officer는 참여자 지정 불가');
  eq(M.hasParticipantsSet(), false, 'officer 시도 후 participants 미설정 유지');
  eq(await M.saveParticipants(), false, 'officer는 참여자 저장 불가');
  // 관리 탭: 보안 규칙 서브탭 숨김 + 직접 호출 차단
  C.ui.tab = 'admin'; C.ui.adView = 'me'; D.render(doc.getElementById('app'));
  ok(doc.getElementById('app').innerHTML.indexOf('data-ad="rules"') < 0, '임원: 보안 규칙 서브탭 없음');
  C.ui.adView = 'rules'; D.render(doc.getElementById('app'));
  eq(C.ui.adView, 'me', '임원: rules 직접 상태 → 내 정보로 되돌림');
  ok(!doc.getElementById('rulesPre'), '임원: 보안 규칙 내용 미노출');
  D.setView('rules');
  eq(C.ui.adView, 'me', '임원: setView(rules) → 내 정보');
  ok(!doc.getElementById('rulesPre'), '임원: setView(rules) 후에도 미노출');
  // 비오너(officer)는 남의 글 수정 버튼 없음(본인 글 1건만)
  C.ui.mView = 'mine'; M.render(doc.getElementById('app'));
  M.openMission('piece');
  nonOwnerHtml = doc.getElementById('sheetRoot').innerHTML;
  eq(nonOwnerHtml.split('editPiece(').length - 1, 5, 'officer: 남의 조각말씀 수정 버튼 없음(본인 5건만)');
  ok(!M.canEditEntry({ userKey: ownerKey }), '비오너는 남의 글 수정 불가');
  ok(M.canEditEntry({ userKey: kimKey }), '본인 글은 수정 가능');
  M.editPiece(Object.keys(fb.db.together_mission_piece).find(k => fb.db.together_mission_piece[k].userKey === ownerKey));
  eq(M.editingPiece, null, '비오너가 남의 글 editPiece 호출 시 무시');
  M.closeMission(true);

  // (5) 관리자: 미션 설정 탭 열람 가능(규칙은 읽기 전용) · 보안 규칙 열람 가능 · 참여자 지정 가능
  Auth.logout(); await Auth.login('choe', '5678', true);
  await D.changeRole(adminKey, 'admin');
  Auth.logout(); await Auth.login('admin1', 'admn', true);
  C.ui.tab = 'mission'; C.ui.mView = 'mine'; M.render(doc.getElementById('app'));
  has(doc.getElementById('app').innerHTML, 'data-view="config"', '관리자: 미션 설정 세그먼트 버튼 표시');
  M.setView('config');
  eq(C.ui.mView, 'config', '관리자: setView(config) 정상 열림');
  let adminHtml = doc.getElementById('app').innerHTML;
  ok(!doc.querySelector('#app #cfgSaveBtn'), '관리자: 규칙 설정 저장 버튼 없음(오너 전용)');
  eq(doc.querySelector('#app #cfgStart').disabled, true, '관리자: 규칙 입력 disabled');
  has(adminHtml, '오너가 정한 공통 미션 기준입니다. 변경은 오너만 가능합니다.', '관리자도 규칙은 읽기 전용 안내');
  ok(!!doc.querySelector('#app #partSaveBtn'), '관리자: 참여자 저장 버튼 있음');
  eq(doc.querySelector('#app #part_' + parkKey).disabled, false, '관리자: 참여자 체크박스 편집 가능');
  // 관리 탭: 보안 규칙 서브탭 표시·열람 가능
  C.ui.tab = 'admin'; C.ui.adView = 'me'; D.render(doc.getElementById('app'));
  has(doc.getElementById('app').innerHTML, 'data-ad="rules"', '관리자: 보안 규칙 서브탭 표시');
  D.setView('rules');
  ok(!!doc.getElementById('rulesPre'), '관리자: 보안 규칙 열람 가능');
  // 미션 설정으로 돌아와 규칙 변경 차단 확인
  C.ui.tab = 'mission'; C.ui.mView = 'config'; M.render(doc.getElementById('app'));
  setInputs({ cfgStart: '2026-12-11', cfgLink: '', cfgFreq_mcheyne: 'daily', cfgFine_mcheyne: '1000', cfgFreq_prayer: 'daily', cfgFine_prayer: '1000', cfgFreq_piece: 'daily', cfgFine_piece: '1000', cfgFreq_thanks: 'weekly', cfgFine_thanks: '1000' });
  await M.saveConfig();
  eq(M.cfg().startDate, '2026-12-01', '관리자도 규칙 변경 차단');
  // 관리자가 member(park)를 미션 참여자로 추가
  ok(await M.setParticipant(parkKey, true), '관리자: member 미션 참여자 추가');
  ok(M.isParticipant(parkKey), 'park 참여자 true');
  ok(M.isParticipant(ownerKey) && M.isParticipant(kimKey) && M.isParticipant(adminKey), '기본 참여자(오너·관리자·임원) 유지');
  let repP = M.report(M.periodRange('month'));
  ok(repP.users.some(u => u.key === parkKey), '참여자 추가 → 벌금 report에 member(park) 포함');
  eq(repP.users.length, 4, '참여자 4명(오너·관리자·임원·부서원)');
  ok(fb.db.together_mission_config.participants[parkKey] === true, 'participants 맵에 park:true 저장');
  // 제외하면 현황·벌금에서 빠짐
  ok(await M.setParticipant(parkKey, false), '관리자: member 참여 제외');
  repP = M.report(M.periodRange('month'));
  ok(!repP.users.some(u => u.key === parkKey), '제외 후 report에서 park 빠짐');
  eq(repP.users.length, 3, '참여자 3명');
  // 관리 → 회원 관리 미션 참여 토글 버튼
  C.ui.tab = 'admin'; C.ui.adView = 'users'; D.render(doc.getElementById('app'));
  has(doc.getElementById('app').innerHTML, 'data-mission="' + parkKey + '"', '회원 관리: 미션 참여 토글 버튼');
  has(doc.getElementById('app').innerHTML, 'mission-toggle', '회원 관리: 미션 참여 토글 스타일');
  await D.toggleMission(parkKey);
  ok(M.isParticipant(parkKey), '회원 관리 토글 → park 참여');
  await D.toggleMission(parkKey);
  ok(!M.isParticipant(parkKey), '회원 관리 토글 → park 제외');
  await M.setParticipant(kimKey, false);
  ok(!M.report(M.periodRange('month')).users.some(u => u.key === kimKey), '참여 제외 시 벌금 집계에서 빠짐');
  await M.setParticipant(kimKey, true);
  ok(M.report(M.periodRange('month')).users.some(u => u.key === kimKey), '다시 포함 시 벌금 집계 복귀');

  // 오너: 규칙 저장이 participants를 보존, 체크박스 저장
  Auth.logout(); await Auth.login('choe', '5678', true);
  ok(M.hasParticipantsSet(), 'participants 설정 유지');
  await M.setParticipant(parkKey, true);
  setInputs({ cfgStart: '2026-12-01', cfgLink: 'https://example.com/piece', cfgFreq_mcheyne: 'daily', cfgFine_mcheyne: '1000', cfgFreq_prayer: 'daily', cfgFine_prayer: '1000', cfgFreq_piece: 'daily', cfgFine_piece: '1000', cfgFreq_thanks: 'weekly', cfgFine_thanks: '1000' });
  await M.saveConfig();
  ok(M.hasParticipantsSet() && M.isParticipant(parkKey), '규칙 저장 후에도 참여자 명단 보존');
  eq(M.cfg().startDate, '2026-12-01', '오너 규칙 저장');
  C.ui.tab = 'mission'; C.ui.mView = 'config'; M.render(doc.getElementById('app'));
  doc.querySelector('#app #part_' + parkKey).checked = false;
  ok(await M.saveParticipants(), '오너: 체크박스 참여자 저장');
  ok(!M.isParticipant(parkKey), '체크 해제 저장 → park 제외');
  ok(M.isParticipant(ownerKey) && M.isParticipant(kimKey), '나머지 체크 계정 유지');

  // 비참여자 화면: 안내 배너 + 전체 현황·모아보기 열람 가능, 현황표·벌금에서는 제외
  Auth.logout(); await Auth.login('park', 'zzzz', true);
  C.ui.tab = 'mission'; C.ui.mView = 'mine'; M.render(doc.getElementById('app'));
  const parkHtml = doc.getElementById('app').innerHTML;
  has(parkHtml, '현재 미션 참여 대상이 아닙니다', '비참여자 내 미션 안내 배너');
  ok(parkHtml.indexOf('id="participantOverview"') < 0, '내 미션 탭에서 전체 참가자 현황 제거');
  M.openMission('piece');
  const parkPiece = doc.getElementById('sheetRoot').innerHTML;
  has(parkPiece, 'id="allPieceList"', '비참여자도 조각말씀 모아보기 열람');
  has(parkPiece, '김임원의 묵상입니다', '비참여자도 다른 참가자 글 열람');
  M.closeMission(true);
  M.openMission('thanks');
  has(doc.getElementById('sheetRoot').innerHTML, 'id="allThanksList"', '비참여자도 감사일기 모아보기 열람');
  M.closeMission(true);
  ok(!M.report(M.periodRange('month')).users.some(u => u.key === parkKey), '비참여자는 벌금 집계 제외');
  C.ui.mView = 'all'; M.render(doc.getElementById('app'));
  const parkAll = doc.getElementById('app').innerHTML;
  ok(parkAll.indexOf('id="participantOverview"') < 0, '전체 현황 탭에도 중복 참가자 현황표 없음');
  ok(!parkAll.includes('data-user="' + parkKey + '"'), '비참여자는 전체 현황 탭에 없음');
  // member(park): 미션 설정 버튼·보안 규칙 서브탭 없음 + 직접 호출 차단
  C.ui.mView = 'mine'; M.render(doc.getElementById('app'));
  ok(doc.getElementById('app').innerHTML.indexOf('data-view="config"') < 0, '부서원: 미션 설정 버튼 없음');
  M.setView('config');
  eq(C.ui.mView, 'mine', '부서원: setView(config) 차단');
  C.ui.tab = 'admin'; C.ui.adView = 'me'; D.render(doc.getElementById('app'));
  ok(doc.getElementById('app').innerHTML.indexOf('data-ad="rules"') < 0, '부서원: 보안 규칙 서브탭 없음');
  C.ui.adView = 'rules'; D.render(doc.getElementById('app'));
  eq(C.ui.adView, 'me', '부서원: rules 직접 상태 차단');
  ok(!doc.getElementById('rulesPre'), '부서원: 보안 규칙 내용 미노출');

  /* ============ 10. 1223-04 개선: 진행률 분리·헤더 설치 아이콘·교제록 3탭·출석부·주간 정산 ============ */
  console.log('10) 1223-04 개선 사항');
  Auth.logout(); await Auth.login('choe', '5678', true);

  // (4) 하단 탭 순서: 홈 · 미션 · 교제록 · 출석부 · 관리
  const navM = idxHtml.match(/<nav class="bnav"[\s\S]*?<\/nav>/);
  const navHtml = navM ? navM[0] : '';
  const tabOrder = ['home', 'mission', 'fellowship', 'meeting', 'admin'].map(t => navHtml.indexOf('data-tab="' + t + '"'));
  ok(tabOrder.every((p, i) => p >= 0 && (i === 0 || p > tabOrder[i - 1])), '하단 탭 순서: 홈→미션→교제록→출석부→관리 (' + tabOrder.join(',') + ')');
  has(navHtml, '<span>일정·교제</span>', '3번째 탭 이름 일정·교제 (1225-80 변경)');
  has(navHtml, '<span>출석부</span>', '4번째 탭 이름 출석부');
  ok(navHtml.indexOf('<span>모임</span>') < 0 && navHtml.indexOf('<span>교제</span>') < 0, '기존 탭 이름(교제·모임) 잔존 없음');
  C.ui.tab = 'fellowship'; C.ui.fellowshipType = 'officer'; C.app.render();
  has(doc.getElementById('app').innerHTML, '임원교제', '교제록 탭 렌더');
  C.ui.tab = 'meeting'; C.ui.aView = 'check'; C.app.render();
  has(doc.getElementById('app').innerHTML, '출석체크', '출석부 탭 렌더');
  // 홈 최근 교제록(부서) 클릭 → 교제록 탭 dept 서브탭으로 이동
  C.ui.tab = 'home'; C.app.render();
  const homeRecentHtml = doc.getElementById('app').innerHTML;
  ok(homeRecentHtml.indexOf("TG.home.goFellowship('dept')") >= 0 && homeRecentHtml.indexOf("TG.home.goFellowship('officer')") >= 0 && homeRecentHtml.indexOf("TG.home.goFellowship('visit')") >= 0, '홈 교제록 바로가기 3개 버튼 연결');

  // (1) 미션 진행률 분리: 오늘 미션 / 이번 주 미션
  C.ui.tab = 'mission'; C.ui.mView = 'mine'; M.render(doc.getElementById('app'));
  mh = doc.getElementById('app').innerHTML;
  has(mh, 'id="todayProgressGroup"', '진행률 오늘 미션 그룹');
  has(mh, 'id="weekProgressGroup"', '진행률 이번 주 미션 그룹');
  has(mh, '오늘 미션', '오늘 미션 라벨');
  has(mh, '이번 주 미션', '이번 주 미션 라벨');
  const todayGroup = mh.slice(mh.indexOf('id="todayProgressGroup"'), mh.indexOf('id="weekProgressGroup"'));
  const weekGroup = mh.slice(mh.indexOf('id="weekProgressGroup"'), mh.indexOf('id="mcheyneCard"'));
  has(todayGroup, '3/3', '오늘 미션 완료 수 3/3');
  has(weekGroup, '1/1', '이번 주 미션 완료 수 1/1');
  ok(todayGroup.indexOf('prog-chip') < 0 && weekGroup.indexOf('prog-chip') < 0, '진행률 카드에 중복 미션 칩 없음(중복 제거)');
  ok(mh.indexOf('data-k="mcheyne"') >= 0 && mh.indexOf('data-k="prayer"') >= 0 && mh.indexOf('data-k="piece"') >= 0 && mh.indexOf('data-k="thanks"') >= 0, '4개 미션 요약 카드 모두 표시');
  ok(mh.indexOf("onclick=\"TG.missions.openMission('piece')\"") >= 0, '요약 카드 클릭 → 해당 미션 팝업');
  ok(mh.indexOf('완료 ✓') >= 0, '요약 카드 완료 ✓ 표시');
  C.ui.mView = 'mine'; C.ui.tab = 'mission'; M.goCard('prayer');
  ok(!!doc.getElementById('prTimer'), 'goCard → 기도 팝업 열림');
  M.closeMission(true);
  // 빈 그룹 처리: 모두 매일 미션으로 바꾸면 이번 주 그룹은 '없음'
  setInputs({ cfgStart: '2026-12-01', cfgLink: 'https://example.com/piece', cfgFreq_piece: 'daily', cfgFine_piece: '1000', cfgFreq_mcheyne: 'daily', cfgFine_mcheyne: '1000', cfgFreq_thanks: 'daily', cfgFine_thanks: '1000', cfgFreq_prayer: 'daily', cfgFine_prayer: '1000' });
  await M.saveConfig();
  mh = doc.getElementById('app').innerHTML;
  const weekEmpty = mh.slice(mh.indexOf('id="weekProgressGroup"'), mh.indexOf('id="mcheyneCard"'));
  has(weekEmpty, '없음', '주 1회 미션이 없으면 이번 주 그룹 없음 안내');
  // 원복 (감사일기 주 1회)
  setInputs({ cfgStart: '2026-12-01', cfgLink: 'https://example.com/piece', cfgFreq_piece: 'daily', cfgFine_piece: '1000', cfgFreq_mcheyne: 'daily', cfgFine_mcheyne: '1000', cfgFreq_thanks: 'weekly', cfgFine_thanks: '1000', cfgFreq_prayer: 'daily', cfgFine_prayer: '1000' });
  await M.saveConfig();
  eq(M.cfg().thanks.freq, 'weekly', '감사일기 주 1회 원복');

  // (5) 주 단위(월~일) 통일 정산
  eq(M.periodRange('thisweek').from, '2026-12-21', '이번 주(진행 중) from 월요일');
  eq(M.periodRange('thisweek').to, '2026-12-27', '이번 주 to 일요일');
  eq(M.periodRange('lastweek').from, '2026-12-14', '지난주 from');
  eq(M.periodRange('lastweek').to, '2026-12-20', '지난주 to');
  eq(M.periodRange('weekpick', '2026-12-10').from, '2026-12-07', '주차 선택 → 그 주 월요일');
  eq(M.periodRange('weekpick', '2026-12-10').to, '2026-12-13', '주차 선택 → 그 주 일요일');
  eq(M.weeksList(), ['2026-12-21', '2026-12-14', '2026-12-07', '2026-11-30'], '주차 목록(기준일 12-01부터 최신순)');
  const repThisW = M.report(M.periodRange('thisweek'));
  eq(repThisW.totalFine, 6000, '이번 주 총 정산 6,000원(cho·admin1·kim)');
  const repLastW = M.report(M.periodRange('lastweek'));
  eq(repLastW.totalFine, 65000, '지난주 총 정산 65,000원');
  eq(repLastW.users.find(u => u.key === ownerKey).totalFine, 21000, '지난주 choe 21,000원');
  C.ui.tab = 'mission'; C.ui.mView = 'all'; M.periodKind = 'thisweek'; M.feedKind = 'all';
  M.render(doc.getElementById('app'));
  mh = doc.getElementById('app').innerHTML;
  has(mh, 'id="weekSettleCard"', '주간 정산표 카드');
  has(mh, 'id="weekSettleTbl"', '주간 정산표 테이블');
  has(mh, '일별 미션', '정산표 일별 미션 열');
  has(mh, '주별 미션', '정산표 주별 미션 열');
  has(mh, '주간 합계', '정산표 주간 합계 열');
  has(mh, 'id="weekTotalFine"', '정산표 하단 전체 합계');
  has(mh, '주간 총 정산금', '주간 총 정산금 라벨');
  has(mh, '6,000원', '이번 주 전체 합계 6,000원');
  has(mh, 'id="weekDailyTotal"', '일별 미션 합계 셀');
  has(mh, 'id="weekWeeklyTotal"', '주별 미션 합계 셀');
  has(mh, 'id="weekHistoryCard"', '누적 주차별 정산 내역');
  has(mh, 'id="weekHistTbl"', '주차별 정산 내역 테이블');
  has(mh, 'data-week="2026-12-14"', '주차별 내역: 지난주 행');
  has(mh, '65,000원', '주차별 내역: 지난주 합계 65,000원');
  has(mh, 'data-week="2026-11-30"', '주차별 내역: 첫 주(기준일 주) 행');
  // 이전 주로 이동 (지난주)
  M.stepWeek(-1);
  mh = doc.getElementById('app').innerHTML;
  has(mh, '65,000원', '지난주 주차 총 정산금 65,000원');
  has(mh, '21,000원', '지난주 choe 정산 21,000원');
  has(mh, '지난주', '지난주 라벨');
  // 주차 선택 + ◀ ▶ / 드롭다운
  M.periodWeek = null;
  M.setPeriod('weekpick');
  mh = doc.getElementById('app').innerHTML;
  has(mh, 'id="weekSelect"', '주차 선택 드롭다운');
  has(mh, 'id="weekPrev"', '이전 주 버튼');
  has(mh, 'id="weekNext"', '다음 주 버튼');
  eq(M.periodWeek, '2026-12-21', '주차 선택 초기값 = 이번 주');
  M.stepWeek(-1);
  eq(M.periodWeek, '2026-12-14', '이전 주 → 12/14 주');
  M.stepWeek(1);
  eq(M.periodWeek, '2026-12-21', '다음 주 → 12/21 주');
  M.setWeek('2026-12-02');
  eq(M.periodWeek, '2026-11-30', '드롭다운 주 선택 → 그 주 월요일');
  M.stepWeek(-1);
  eq(M.periodWeek, '2026-11-30', '첫 주 이전으로는 못 감');
  M.stepWeek(1); M.stepWeek(1); M.stepWeek(1);
  eq(M.periodWeek, '2026-12-21', '마지막(이번) 주 이후로는 못 감');
  // 전체 누적
  M.setPeriod('all');
  mh = doc.getElementById('app').innerHTML;
  has(mh, '누적 정산표', '누적 정산표');
  has(mh, '187,000원', '누적 총 정산금 187,000원');
  // 홈 누적 벌금(내 벌금·전체 벌금) + 5개 카드 요약
  C.ui.tab = 'home'; C.app.render();
  const repCumT = M.report(M.fineCumRange());
  const myCumT = repCumT.users.find(u => u.key === ownerKey);
  has(doc.getElementById('app').innerHTML, '누적 벌금', '홈 누적 벌금 카드');
  eq(doc.getElementById('homeMyFine').textContent, C.won(myCumT ? myCumT.totalFine : 0), '홈 내 누적 벌금');
  eq(doc.getElementById('homeAllFine').textContent, C.won(repCumT.totalFine), '홈 전체 누적 벌금');
  // (7) 기도 타이머 1225-74: 소리·진동 제거 · 10분 달성 시 자동 완료 1회 · 타이머는 계속
  let vibCalls = 0, acNews = 0;
  Object.defineProperty(win.navigator, 'vibrate', { value: function () { vibCalls++; return true; }, configurable: true });
  win.AudioContext = function () { acNews++; return { state: 'running', currentTime: 0, resume() { return Promise.resolve(); }, createBuffer() { return {}; }, createBufferSource() { return { connect() {}, start() {} }; }, createOscillator() { return {}; }, createGain() { return {}; } }; };
  win.webkitAudioContext = win.AudioContext;
  const fakeNotifs = [];
  let notifReq = 0;
  win.Notification = function (title, opts) { fakeNotifs.push({ title, opts }); };
  win.Notification.permission = 'default';
  win.Notification.requestPermission = function () { notifReq++; return Promise.resolve('granted'); };
  C.lsDel('together_timer_' + ownerKey);
  M.prResetDo();
  M.prStart();
  eq(notifReq, 1, 'prStart: 알림 권한 default → requestPermission 요청(조용히)');
  eq(acNews + vibCalls, 0, 'prStart: AudioContext·vibrate 호출 0회');
  eq(M.unlockAudio, undefined, '1225-74: unlockAudio 제거');
  eq(M.vibrate, undefined, '1225-74: vibrate 제거');
  M.prPause();
  // 600초 도달 → 자동 완료 저장 1회 + 계속 실행 (오늘 기록은 비웠다가 복원)
  const snapPray10 = fb.get('together_mission_prayer/' + ownerKey + '/2026-12-22');
  await C.db.set('together_mission_prayer/' + ownerKey + '/2026-12-22', null); await flush(4);
  win.Notification.permission = 'granted';
  const beforePosts = fb.log.filter(l => l.m === 'POST' && l.p.indexOf('together_mission_prayer/' + ownerKey) >= 0).length;
  C.lsSet('together_timer_' + ownerKey, { date: '2026-12-22', elapsedSec: 0, running: true, startedAt: Date.now() - 601000, autoSaved: false });
  M.prTick(); await flush(14);
  const afterPosts = fb.log.filter(l => l.m === 'POST' && l.p.indexOf('together_mission_prayer/' + ownerKey) >= 0).length;
  eq(afterPosts - beforePosts, 1, '1225-74: 10분 도달 → 자동 완료 저장 정확히 1회');
  ok(M.prState().running === true, '1225-74: 완료 처리 후에도 타이머 계속 실행');
  eq(vibCalls + acNews, 0, '완료 처리 중 navigator.vibrate·AudioContext 호출 0회');
  ok(fakeNotifs.length >= 1 && !('vibrate' in fakeNotifs[fakeNotifs.length - 1].opts), '완료 브라우저 알림에 vibrate 옵션 없음');
  eq(fakeNotifs[fakeNotifs.length - 1].opts.tag, 'together-prayer-done', '알림 tag');
  ok(!doc.getElementById('prayerAlarm'), '1225-74: 소리·진동 알람 모달 없음');
  // 750초 → 중복 저장 0회
  C.lsSet('together_timer_' + ownerKey, { date: '2026-12-22', elapsedSec: 0, running: true, startedAt: Date.now() - 750000, autoSaved: true });
  M.prTick(); await flush(10);
  eq(fb.log.filter(l => l.m === 'POST' && l.p.indexOf('together_mission_prayer/' + ownerKey) >= 0).length - beforePosts, 1, '1225-74: 750초(12:30)에도 중복 완료 저장 0회');
  M.prPause();
  C.lsDel('together_timer_' + ownerKey);
  if (snapPray10) await C.db.set('together_mission_prayer/' + ownerKey + '/2026-12-22', snapPray10); await flush(4);
  delete win.Notification;

  // 1223-04 잔존 0
  const coreTxt = fs.readFileSync(path.join(ROOT, 'core.js'), 'utf8');
  ok(idxHtml.indexOf('1223-04') < 0 && swJs.indexOf('1223-04') < 0 && coreTxt.indexOf('1223-04') < 0, '1223-04 잔존 0 (index/sw/core)');

  /* ============ 11. 1223-05: 회계 탭(수입·지출 2단 장부·이월/누적·PDF) + UX 다듬기 ============ */
  console.log('11) 1223-05 회계·UX 개선');
  const Acc = C.accounting;
  ok(!!Acc, 'TG.accounting 모듈 로드');
  ok(C.PATHS.indexOf('together_accounting') >= 0 && C.PATHS.indexOf('together_events') >= 0 && C.PATHS.length === 12, 'together_accounting·together_events 경로 추가(총 12개)');
  has(cssTxt, '.acc-ledger', '회계 CSS 클래스');
  // index.html: 6개 하단 탭(홈·미션·교제록·출석부·회계·관리) + accounting.js 로드 + 로딩 문구 없음
  const navHtml6 = (idxHtml.match(/<nav class="bnav"[\s\S]*?<\/nav>/) || [''])[0];
  eq((navHtml6.match(/class="bnav-btn"/g) || []).length, 6, '하단 탭 6개');
  const tabOrder6 = ['home', 'mission', 'fellowship', 'meeting', 'accounting', 'admin'].map(t => navHtml6.indexOf('data-tab="' + t + '"'));
  ok(tabOrder6.every((p, i) => p >= 0 && (i === 0 || p > tabOrder6[i - 1])), '하단 탭 순서: 홈→미션→교제록→출석부→회계→관리 (' + tabOrder6.join(',') + ')');
  has(navHtml6, '<span>회계</span>', '5번째 탭 이름 회계');
  has(idxHtml, 'accounting.js?v=1223-22', 'index.html accounting.js 로드');
  has(swJs, 'accounting.js', 'sw.js 캐시 자산에 accounting.js');
  ok(idxHtml.indexOf('id="boot"') < 0 && idxHtml.indexOf('불러오는 중') < 0, 'index.html 로딩 오버레이·불러오는 중 문구 제거');
  has(cssTxt, '.bnav-btn', '하단 탭 CSS');
  has(cssTxt, 'flex: 1 1 0', '하단 탭 flex:1 1 0 컴팩트');
  ok(cssTxt.indexOf('grid-template-columns: repeat(5, 1fr)') < 0, '하단 탭 5열 그리드 제거');
  // 규칙 스니펫·백업 경로 안내에 together_accounting 포함
  has(D.RULES_SNIPPET, 'together_accounting', '보안 규칙 스니펫에 together_accounting');

  /* ---- 회계: 달별 수입·지출 CRUD + 이월/누적 계산 ---- */
  await C.db.set('together_accounting', {});
  Acc.state.month = '2026-12';
  C.ui.tab = 'accounting'; C.app.render();
  let ah = doc.getElementById('app').innerHTML;
  has(ah, 'id="accPrev"', '회계 이전 달 버튼');
  has(ah, 'id="accMonth"', '회계 월 선택 input[type=month]');
  has(ah, 'id="accNext"', '회계 다음 달 버튼');
  has(ah, 'id="accPrintBtn"', '회계 PDF 뽑기 버튼');
  ok(!doc.getElementById('accAddIncome') && !doc.getElementById('accAddExpense'), '오너: 장부 기본 보기 전용(+ 수입/+ 지출 숨김)');
  ok(!!doc.getElementById('accEditBtn') && doc.getElementById('accEditBtn').textContent.indexOf('수정') >= 0, '오너: ✏️ 수정 버튼 표시');
  ok(Acc.startLedgerEdit() === true && !!doc.getElementById('accEditDoneBtn') && doc.getElementById('accEditDoneBtn').textContent.indexOf('완료(보기 모드)') >= 0, '오너: ✏️ 수정 → 편집 모드 + ✅ 완료(보기 모드) 버튼');
  ah = doc.getElementById('app').innerHTML;
  has(ah, 'id="accAddIncome"', '오너(편집 모드): + 수입 추가 버튼');
  has(ah, 'id="accAddExpense"', '오너(편집 모드): + 지출 추가 버튼');
  has(ah, 'id="accIncomeCol"', '왼쪽 수입 열');
  has(ah, 'id="accExpenseCol"', '오른쪽 지출 열');
  ok(ah.indexOf('id="accIncomeCol"') < ah.indexOf('id="accExpenseCol"'), '수입 열이 지출 열보다 왼쪽');
  eq(doc.getElementById('accMonth').value, '2026-12', '기준 월 기본값 = 이번 달');
  eq(doc.getElementById('accLabel').textContent, '2026년 12월', '월 라벨');
  for (const id of ['accMonthIncome', 'accMonthExpense', 'accMonthNet', 'accPrevCarry', 'accCumIncome', 'accCumExpense', 'accBalance']) ok(!!doc.getElementById(id), '요약 카드 ' + id);

  async function addAcc(type, date, title, amount, memo) {
    Acc.openForm(type);
    setInputs({ accDate: date, accTitle: title, accAmount: amount, accMemo: memo || '' });
    await Acc.saveForm();
  }
  await addAcc('income', '2026-11-05', '11월 주일 헌금', '100,000', '11월 1주차');
  eq(Acc.state.month, '2026-11', '저장 후 그 달로 이동');
  await addAcc('expense', '2026-11-20', '11월 간식비', '30,000', '');
  await addAcc('income', '2026-12-20', '12월 주일 헌금', '200,000', '');
  await addAcc('income', '2026-12-22', '12월 회비', '50,000', '');
  await addAcc('expense', '2026-12-15', '12월 활동비', '80,000', '문구류');
  await addAcc('income', '2027-01-03', '1월 헌금 예정', '999,999', '');
  eq(Object.keys(fb.db.together_accounting).length, 6, '수입·지출 6건 저장(together_accounting)');

  // 레코드 구조
  const decIncomeRec = Object.values(fb.db.together_accounting).find(r => r.title === '12월 주일 헌금');
  ok(!!decIncomeRec, '수입 레코드 존재');
  eq(decIncomeRec.type, 'income', '레코드 type=income');
  eq(decIncomeRec.date, '2026-12-20', '레코드 date');
  eq(decIncomeRec.amount, 200000, '레코드 amount 숫자');
  ok(typeof decIncomeRec.amount === 'number', 'amount 숫자 타입');
  ok(decIncomeRec.id && decIncomeRec.id === Object.keys(fb.db.together_accounting).find(k => fb.db.together_accounting[k].title === '12월 주일 헌금'), '레코드 id = 노드 키');
  ok(decIncomeRec.authorKey === ownerKey && decIncomeRec.authorName === '최성영', '작성자 authorKey·authorName');
  ok(decIncomeRec.createdAt > 0 && decIncomeRec.updatedAt > 0, 'createdAt·updatedAt');
  ok('memo' in decIncomeRec, 'memo 필드 포함');
  const expRec = Object.values(fb.db.together_accounting).find(r => r.title === '12월 활동비');
  eq(expRec.type, 'expense', '지출 레코드 type=expense');
  eq(expRec.memo, '문구류', '메모 저장');

  // 월별 집계: 2026-11 / 2026-12 / 2027-01
  const s11 = Acc.summary('2026-11');
  eq([s11.prevCarry, s11.monthIncome, s11.monthExpense, s11.monthNet, s11.cumIncome, s11.cumExpense, s11.balance], [0, 100000, 30000, 70000, 100000, 30000, 70000], '11월 요약');
  const s12 = Acc.summary('2026-12');
  eq([s12.prevCarry, s12.monthIncome, s12.monthExpense, s12.monthNet, s12.cumIncome, s12.cumExpense, s12.balance], [70000, 250000, 80000, 170000, 350000, 110000, 240000], '12월 요약(전월 이월 70,000 · 누적 수입 350,000 · 누적 지출 110,000 · 현재 잔액 240,000)');
  const s01 = Acc.summary('2027-01');
  eq([s01.prevCarry, s01.monthIncome, s01.monthExpense, s01.monthNet, s01.balance], [240000, 999999, 0, 999999, 1239999], '다음 해 1월 요약(이월 240,000 + 수입)');
  const list12 = Acc.listMonth('2026-12');
  eq(list12.income.length, 2, '12월 수입 2건');
  eq(list12.expense.length, 1, '12월 지출 1건');
  ok(list12.income[0].date <= list12.income[1].date, '월 목록 날짜순');

  // 화면: 12월 선택
  Acc.setMonth('2026-12');
  eq(doc.getElementById('accLabel').textContent, '2026년 12월', '월 전환 2026-12');
  eq(doc.getElementById('accMonthIncome').textContent, '250,000원', '화면 당월 수입 합계');
  eq(doc.getElementById('accMonthExpense').textContent, '80,000원', '화면 당월 지출 합계');
  eq(doc.getElementById('accMonthNet').textContent, '170,000원', '화면 당월 수지');
  eq(doc.getElementById('accPrevCarry').textContent, '70,000원', '화면 전월 이월 잔액');
  eq(doc.getElementById('accCumIncome').textContent, '350,000원', '화면 누적 수입');
  eq(doc.getElementById('accCumExpense').textContent, '110,000원', '화면 누적 지출');
  eq(doc.getElementById('accBalance').textContent, '240,000원', '화면 현재 잔액(이월 포함)');
  eq(doc.getElementById('accIncomeTotal').textContent, '250,000원', '왼쪽 수입 열 하단 합계');
  eq(doc.getElementById('accExpenseTotal').textContent, '80,000원', '오른쪽 지출 열 하단 합계');
  eq(doc.querySelectorAll('#accIncomeList .acc-row').length, 2, '수입 열 2줄');
  eq(doc.querySelectorAll('#accExpenseList .acc-row').length, 1, '지출 열 1줄');
  has(doc.getElementById('accIncomeList').innerHTML, '12/20', '수입 줄 MM/DD 날짜');
  has(doc.getElementById('accIncomeList').innerHTML, '+200,000원', '수입 줄 금액');
  has(doc.getElementById('accExpenseList').innerHTML, '−80,000원', '지출 줄 금액');
  // 월 이동 버튼
  Acc.stepMonth(-1); eq(Acc.state.month, '2026-11', '◀ 이전 달');
  eq(doc.getElementById('accLabel').textContent, '2026년 11월', '이전 달 라벨');
  eq(doc.getElementById('accPrevCarry').textContent, '0원', '11월 전월 이월 0');
  Acc.stepMonth(-1); eq(Acc.state.month, '2026-10', '이전 달 2');
  Acc.stepMonth(1); Acc.stepMonth(1); eq(Acc.state.month, '2026-12', '다음 달 복귀');
  Acc.setMonth('2026-01'); Acc.stepMonth(-1); eq(Acc.state.month, '2025-12', '연도 경계 이전 달');
  Acc.setMonth('2026-13'); eq(Acc.state.month, '2025-12', '잘못된 월 무시');
  Acc.setMonth('2026-12');

  // 수정
  const incId = decIncomeRec.id;
  Acc.openForm('income', incId);
  eq(doc.getElementById('accTitle').value, '12월 주일 헌금', '수정 모달 제목 값');
  eq(doc.getElementById('accAmount').value, '200,000', '수정 모달 금액 쉼표 표시');
  eq(doc.getElementById('accDate').value, '2026-12-20', '수정 모달 날짜');
  ok(!!doc.getElementById('accDelBtn'), '수정 모달에 삭제 버튼');
  ok(!!doc.getElementById('accTypeIncome').classList.contains('on'), '수정 모달 구분=수입');
  Acc.setFormType('expense');
  ok(!!doc.getElementById('accTypeExpense').classList.contains('on') && !doc.getElementById('accTypeIncome').classList.contains('on'), '구분 토글 지출');
  Acc.setFormType('income');
  setInputs({ accTitle: '12월 주일 헌금(수정)', accAmount: '220,000', accMemo: '수정 메모' });
  await Acc.saveForm();
  eq(fb.db.together_accounting[incId].amount, 220000, '수정 금액 저장');
  eq(fb.db.together_accounting[incId].title, '12월 주일 헌금(수정)', '수정 제목 저장');
  eq(fb.db.together_accounting[incId].memo, '수정 메모', '수정 메모 저장');
  ok(fb.db.together_accounting[incId].updatedAt >= fb.db.together_accounting[incId].createdAt, 'updatedAt 갱신');
  eq(Acc.summary('2026-12').monthIncome, 270000, '수정 후 12월 수입 270,000');
  eq(Acc.summary('2026-12').balance, 260000, '수정 후 현재 잔액 260,000');
  // 삭제(확인 포함)
  await addAcc('income', '2026-12-21', '삭제 테스트', '10,000', '');
  eq(Object.keys(fb.db.together_accounting).length, 7, '삭제 전 7건');
  const delId = Object.keys(fb.db.together_accounting).find(k => fb.db.together_accounting[k].title === '삭제 테스트');
  Acc.confirmDelete(delId);
  ok(!!doc.getElementById('confirmOk'), '삭제 확인 모달');
  has(doc.getElementById('modalRoot').innerHTML, '삭제하면 되돌릴 수 없습니다', '삭제 확인 문구');
  doc.getElementById('confirmOk').click();
  await flush(12);
  ok(!fb.db.together_accounting[delId], '삭제 확인 후 레코드 제거');
  eq(Object.keys(fb.db.together_accounting).length, 6, '삭제 후 6건');

  // 금액 입력: 쉼표 자동 포맷 · 검증
  const amtEl = doc.getElementById('accAmount') || (() => { const el = doc.createElement('input'); el.id = 'accAmount'; doc.body.appendChild(el); return el; })();
  amtEl.value = '1234567'; Acc.fmtAmountInput(amtEl);
  eq(amtEl.value, '1,234,567', '금액 쉼표 포맷');
  Acc.openForm('expense');
  setInputs({ accDate: '2026-12-23', accTitle: '', accAmount: '5000', accMemo: '' });
  const beforeCount = Object.keys(fb.db.together_accounting).length;
  await Acc.saveForm();
  eq(Object.keys(fb.db.together_accounting).length, beforeCount, '내역명 없으면 저장 차단');
  setInputs({ accTitle: '금액 0 테스트', accAmount: '0' });
  await Acc.saveForm();
  eq(Object.keys(fb.db.together_accounting).length, beforeCount, '금액 0이면 저장 차단');
  C.closeModal(); Acc.form = null;

  // 권한: 임원(officer kim) 작성 허용 · 관리자(admin1) 작성 허용 · 부서원(park) 열람 전용·차단
  Auth.logout(); await Auth.login('kim', 'abcd', true);
  Acc.state.month = '2026-12'; C.ui.tab = 'accounting'; C.app.render();
  ok(Auth.isOfficer() && Acc.canEdit(), '임원: 회계 수정 권한');
  ok(!doc.getElementById('accAddIncome') && !!doc.getElementById('accEditBtn') && !doc.getElementById('accReadonly'), '임원: 장부 기본 보기 전용(✏️ 수정 버튼 · 열람 전용 표시 없음)');
  Acc.startLedgerEdit();
  ok(!!doc.getElementById('accAddIncome') && !!doc.getElementById('accAddExpense'), '임원: ✏️ 수정 후 + 수입/+ 지출 버튼 표시');
  Acc.openForm('expense');
  setInputs({ accDate: '2026-12-23', accTitle: '임원 지출', accAmount: '5,000', accMemo: '' });
  await Acc.saveForm();
  const kimRecId = Object.keys(fb.db.together_accounting).find(k => fb.db.together_accounting[k].title === '임원 지출');
  ok(!!kimRecId && fb.db.together_accounting[kimRecId].authorName === '김임원', '임원(officer): 지출 작성 성공');
  Acc.confirmDelete(kimRecId); doc.getElementById('confirmOk').click(); await flush(12);
  ok(!fb.db.together_accounting[kimRecId], '임원(officer): 삭제 성공');
  Auth.logout(); await Auth.login('admin1', 'admn', true);
  ok(Auth.isAdmin() && Acc.canEdit(), '관리자: 회계 수정 권한');
  C.ui.tab = 'accounting'; Acc.render(doc.getElementById('app'));
  ok(!doc.getElementById('accAddIncome') && !!doc.getElementById('accEditBtn'), '관리자: 장부 기본 보기 전용(✏️ 수정)');
  Acc.startLedgerEdit();
  ok(!!doc.getElementById('accAddIncome'), '관리자: ✏️ 수정 후 + 수입 버튼 표시');
  Acc.openForm('income');
  setInputs({ accDate: '2026-12-23', accTitle: '관리자 수입', accAmount: '1,000', accMemo: '' });
  await Acc.saveForm();
  const admRecId = Object.keys(fb.db.together_accounting).find(k => fb.db.together_accounting[k].title === '관리자 수입');
  ok(!!admRecId, '관리자(admin): 수입 작성 성공');
  Acc.confirmDelete(admRecId); doc.getElementById('confirmOk').click(); await flush(12);
  ok(!fb.db.together_accounting[admRecId], '관리자(admin): 삭제 성공');

  Auth.logout(); await Auth.login('park', 'zzzz', true);
  Acc.state.month = '2026-12'; C.ui.tab = 'accounting'; C.app.render();
  ok(!Acc.canEdit(), '부서원(member): 수정 권한 없음');
  let ph = doc.getElementById('app').innerHTML;
  ok(!doc.getElementById('accAddIncome') && !doc.getElementById('accAddExpense'), '부서원: + 수입/+ 지출 버튼 없음');
  ok(!!doc.getElementById('accReadonly') && !doc.getElementById('accEditBtn'), '부서원: 열람 전용 표시(✏️ 수정 없음)');
  ok(!!doc.getElementById('accPrintBtn'), '부서원: PDF 뽑기 버튼은 사용 가능');
  eq(doc.querySelectorAll('#accIncomeList .acc-row').length, 2, '부서원: 수입 장부 열람');
  ok(ph.indexOf('data-edit=') < 0 && ph.indexOf('accDelBtn') < 0, '부서원: 수정·삭제 버튼 없음');
  // 내역 탭 → 메모 보기(수정 모달 아님)
  Acc.rowClick(incId);
  has(doc.getElementById('modalRoot').innerHTML, '수입 내역', '부서원: 내역 탭 → 보기 모달');
  ok(!doc.getElementById('accSaveBtn'), '부서원: 보기 모달에 저장 버튼 없음');
  C.closeModal();
  // 부서원 직접 호출 차단
  const cntBefore = Object.keys(fb.db.together_accounting).length;
  Acc.openForm('income');
  eq(Acc.form, null, '부서원: openForm 차단');
  Acc.form = { id: null, type: 'income' };
  setInputs({ accDate: '2026-12-23', accTitle: '부서원 몰래 입력', accAmount: '1000', accMemo: '' });
  await Acc.saveForm();
  eq(Object.keys(fb.db.together_accounting).length, cntBefore, '부서원: saveForm 직접 호출 차단');
  Acc.form = null;
  Acc.confirmDelete(incId);
  ok(!!fb.db.together_accounting[incId], '부서원: confirmDelete 직접 호출 차단');
  has(doc.getElementById('toastRoot').textContent, '오너·관리자·임원만', '부서원 차단 안내 토스트');

  // 오너 복귀
  Auth.logout(); await Auth.login('choe', '5678', true);
  Acc.state.month = '2026-12'; C.ui.tab = 'accounting'; C.app.render();

  // 백업/복원: together_accounting 포함
  const bk2 = await D.buildBackup();
  ok(bk2.data.together_accounting && Object.keys(bk2.data.together_accounting).length === 6, '백업에 together_accounting 6건 포함');
  const snapAcc = JSON.parse(JSON.stringify(fb.db.together_accounting));
  D.confirmRestore({ data: { together_accounting: snapAcc } });
  doc.getElementById('confirmOk').click();
  await flush(16);
  eq(Object.keys(fb.db.together_accounting).length, 6, '백업 복원에 together_accounting 반영');
  C.ui.tab = 'accounting'; Acc.state.month = '2026-12'; C.app.render();
  has(doc.getElementById('app').innerHTML, 'id="accBalance"', '복원 후 회계 화면 렌더');

  // PDF(인쇄): window.print 호출 + 안내 토스트 + 전용 인쇄 영역 + @media print CSS
  let printCalls = 0;
  const origPrint = win.print;
  win.print = function () { printCalls++; };
  doc.getElementById('toastRoot').innerHTML = '';
  Acc.print();
  eq(printCalls, 0, 'PDF 뽑기 → 즉시 인쇄하지 않고 미리보기 모달 먼저');
  ok(!!doc.getElementById('accPdfPreview') && !!doc.getElementById('accPdfPaper') && !!doc.getElementById('accPdfRotateBtn') && !!doc.getElementById('accPdfPrintBtn'), '가로 A4 미리보기 모달(#accPdfPreview) + 회전·인쇄·닫기 버튼');
  eq(doc.getElementById('accPdfPaper').getAttribute('data-ratio'), '297:210', '미리보기 A4 가로 비율 297:210');
  has(doc.getElementById('accPdfPreview').textContent, '↻ 가로 회전 보기', '가로 회전 보기 버튼');
  Acc.togglePdfRotate();
  ok(doc.getElementById('accPdfPreview').classList.contains('rotated') && (doc.getElementById('accPdfPaper').style.transform || '').indexOf('rotate(90deg)') >= 0, '가로 회전 보기 토글 → rotate(90deg)');
  Acc.togglePdfRotate();
  ok(!doc.getElementById('accPdfPreview').classList.contains('rotated') && (doc.getElementById('accPdfPaper').style.transform || '').indexOf('rotate(90deg)') < 0, '다시 탭 → 세로(원래) 보기');
  Acc.doPrint();
  eq(printCalls, 1, '인쇄 / PDF 저장 → window.print() 호출');
  has(doc.getElementById('toastRoot').textContent, 'PDF로 저장', 'PDF 저장 안내 토스트');
  C.closeModal();
  win.print = origPrint;
  const printHtml = doc.getElementById('accPrintArea').innerHTML;
  has(printHtml, '광양교회 청년회 동행부 회계장부 · 2026년 12월', 'PDF 전용 헤더(부제 포함)');
  has(printHtml, '출력일:', 'PDF 출력일');
  has(printHtml, '작성자: 최성영', 'PDF 작성자 안내');
  has(printHtml, 'id="accPrintIncomeTbl"', 'PDF 왼쪽 수입 표');
  has(printHtml, 'id="accPrintExpenseTbl"', 'PDF 오른쪽 지출 표');
  has(printHtml, 'id="accPrintSummary"', 'PDF 하단 요약표');
  has(printHtml, '전월 이월 잔액', 'PDF 요약표 이월 잔액');
  has(printHtml, '누적 수입', 'PDF 요약표 누적 수입');
  has(printHtml, '누적 지출', 'PDF 요약표 누적 지출');
  has(printHtml, '현재 잔액 (이월 포함)', 'PDF 요약표 현재 잔액');
  has(printHtml, '270,000원', 'PDF에 수정 반영된 당월 수입 합계');
  has(printHtml, '260,000원', 'PDF에 수정 반영된 현재 잔액');
  has(cssTxt, '@media print', 'CSS @media print');
  has(cssTxt, '.acc-print-area { display: none; }', '화면에서는 인쇄 영역 숨김');
  has(cssTxt, '.acc-print-area { display: block !important; }', '인쇄에서는 인쇄 영역만 표시');
  has(cssTxt, '.acc-screen { display: none !important; }', '인쇄에서 화면 UI 숨김');
  has(cssTxt, '@page { size: A4 landscape', 'A4 가로 인쇄');
  has(cssTxt, '.ap-tbl col.ap-c-date, .ap-tbl .ap-c-date { width: 48px !important; }', '인쇄 날짜 열 좁게(48px colgroup)');
  has(cssTxt, '.ap-tbl .ap-date { width: 48px; white-space: nowrap;', '인쇄 날짜 셀 48px·nowrap');

  // 함께 쓰는 Firebase 경로는 together_* 뿐 (church_ 접근 0)
  ok(fb.log.filter(x => x.p.indexOf('together_accounting') === 0).length > 0, 'together_accounting 경로 요청 기록');
  eq(fb.log.filter(x => x.p.indexOf('together_') !== 0).length, 0, '회계 포함 모든 Firebase 요청이 together_*만 사용');

  /* ---- UX 다듬기(1223-05): 캐시 즉시 렌더 · 홈 버튼 제거 · 전체 참가자 현황 위치 ---- */
  // 1) 새로고침: 캐시로 즉시 렌더(서버 응답 전) · '불러오는 중' 문구 없음
  ok(typeof C.applyCache === 'function', 'C.applyCache 존재');
  C.data = {};
  const origFetch = win.fetch;
  win.fetch = function (url, opt) { return new Promise(resolve => setTimeout(() => resolve(origFetch(url, opt)), 5)); };
  doc.getElementById('appShell').style.display = 'none';
  const bootP = Auth.boot();
  ok(doc.getElementById('appShell').style.display === 'block', '부팅: 서버 응답 전 캐시로 즉시 앱 표시');
  ok(doc.body.textContent.indexOf('불러오는 중') < 0, '부팅 중 불러오는 중 문구 없음');
  eq(doc.getElementById('accBalance').textContent, '260,000원', '캐시 데이터로 즉시 렌더한 회계 잔액');
  await bootP;
  win.fetch = origFetch;
  ok(!!Auth.me() && Auth.me().key === ownerKey, '백그라운드 동기화 후 로그인 유지');

  // 2) 홈: 별도 기도 타이머/미션 하러가기 버튼 제거 + 4개 미션 항목 터치로 해당 카드 이동
  C.ui.tab = 'home'; C.app.render();
  const homeH = doc.getElementById('app').innerHTML;
  ok(homeH.indexOf('미션 하러 가기') < 0 && homeH.indexOf('⏱ 기도 10분 타이머') < 0, '홈 별도 기도 타이머·미션 하러가기 버튼 제거');
  ok(homeH.indexOf('TG.home.goMission(\'mcheyne\')') >= 0 && homeH.indexOf('TG.home.goMission(\'prayer\')') >= 0 && homeH.indexOf('TG.home.goMission(\'piece\')') >= 0 && homeH.indexOf('TG.home.goMission(\'thanks\')') >= 0, '홈 4개 미션 항목 모두 goMission 연결');
  for (const [k, cardId] of [['mcheyne', 'mcheyneCard'], ['prayer', 'prayerCard'], ['piece', 'pieceCard'], ['thanks', 'thanksCard']]) {
    C.ui.tab = 'home'; C.app.render();
    C.home.goMission(k);
    ok(C.ui.tab === 'home' && !!doc.getElementById('homeMissionCard') && M.sheetKey === k && !!doc.getElementById('sheetBody'), '홈 ' + k + ' 항목 → 홈 유지 + 해당 미션 팝업(미션 탭 전환 없음)');
    M.closeMission(true);
  }
  // 3) 전체 참가자 현황: 1223-07에서 중복 표 제거 — 어느 탭에도 없음
  C.ui.tab = 'mission'; C.ui.mView = 'mine'; M.render(doc.getElementById('app'));
  ok(doc.getElementById('app').innerHTML.indexOf('id="participantOverview"') < 0, '내 미션: 전체 참가자 현황 없음');
  C.ui.mView = 'all'; M.render(doc.getElementById('app'));
  ok(doc.getElementById('app').innerHTML.indexOf('id="participantOverview"') < 0, '전체 현황·벌금 탭: 중복 참가자 현황표 제거');
  C.ui.mView = 'mine';

  /* ============ 12. 1223-06: 미션 팝업 시트·중복 정리·스마트 뒤로가기·전환/속도 최적화 ============ */
  console.log('12) 1223-06 미션 팝업·최적화');
  const sleep = (ms) => new Promise(r => setTimeout(r, ms));
  await flush(20);
  if (C._ignorePop) C._ignorePop = 0; // 이전 모달 닫힘의 비동기 popstate 정리
  ok(idxHtml.indexOf('1223-05') < 0 && swJs.indexOf('1223-05') < 0 && coreTxt.indexOf('1223-05') < 0, '1223-05 잔존 0 (index/sw/core)');
  has(idxHtml, 'id="sheetRoot"', 'index.html 미션 시트 루트 #sheetRoot');
  // CSS: 전환·터치·접근성·최적화
  has(cssTxt, '#app.view-enter', '탭 전환 .view-enter CSS');
  has(cssTxt, '.modal-bg.modal-enter', '모달·시트 등장 .modal-enter CSS');
  has(cssTxt, '.modal-box.modal-leave', '모달·시트 퇴장 .modal-leave CSS');
  has(cssTxt, 'prefers-reduced-motion', 'prefers-reduced-motion 존중');
  has(cssTxt, 'touch-action: manipulation', '터치 touch-action: manipulation');
  has(cssTxt, 'contain: layout style', 'contain: layout style 최적화');
  has(cssTxt, '.sheet-box', '미션 팝업 시트 CSS');
  has(cssTxt, '.mission-sum', '미션 요약 카드 CSS');

  C.ui.tab = 'mission'; C.ui.mView = 'mine';
  M.render(doc.getElementById('app'));
  mh = doc.getElementById('app').innerHTML;
  // (1) 내 미션 첫 화면: 진행률 + 4개 요약 카드만 (긴 본문 없음)
  ok(!!doc.getElementById('missionProgress') && doc.querySelectorAll('#missionSums .mission-sum').length === 4, '내 미션: 진행률 + 4개 요약 카드');
  const sumOrder = Array.from(doc.querySelectorAll('#missionSums .mission-sum')).map(e => e.getAttribute('data-k'));
  eq(sumOrder, ['mcheyne', 'prayer', 'piece', 'thanks'], '요약 카드 순서: 성경읽기→기도→조각말씀→감사일기');
  ok(mh.indexOf('prTimer') < 0 && mh.indexOf('pieceText') < 0 && mh.indexOf('thanksText') < 0 && mh.indexOf('calendar') < 0 && mh.indexOf('cal-cell') < 0, '내 미션 첫 화면에 타이머·입력폼·달력 없음');
  has(doc.getElementById('mcheyneCard').textContent, '완료 ✓', '요약 카드 상태: 완료 ✓');
  has(doc.getElementById('mcheyneCard').textContent, '/4', '맥체인 요약 2/4');
  has(doc.getElementById('pieceCard').textContent, '오늘', '조각말씀 요약: 오늘 글 수');
  has(doc.getElementById('pieceCard').textContent, '이번 주', '조각말씀 요약: 이번 주 글 수');
  ok(doc.getElementById('pieceCard').textContent.indexOf('오늘') >= 0 && doc.getElementById('pieceCard').textContent.indexOf('건') >= 0, '조각말씀 요약: 글 수 + 최신 한 줄');

  // (2) 팝업 열기/닫기 + 등장/퇴장 클래스 + history.pushState
  M.openMission('mcheyne');
  ok(!!doc.getElementById('missionSheet') && M.sheetKey === 'mcheyne', '미션 카드 → 팝업 시트 열림');
  has(doc.getElementById('missionSheet').className, 'modal-enter', '팝업 등장 .modal-enter 클래스');
  ok(!!doc.getElementById('sheetCloseBtn') && !!doc.getElementById('mcDateInput') && doc.querySelectorAll('.mc-read').length === 4, '성경읽기 팝업: 날짜·4본문 체크');
  ok(win.history.state && win.history.state.tgModal === 'mission:mcheyne', '팝업 열기 → history.pushState({tgModal})');
  ok(doc.body.classList.contains('sheet-open'), '팝업 열림 → body.sheet-open');
  has(doc.getElementById('sheetTitle').innerHTML, '성경읽기', '팝업 헤더 제목 「성경읽기」');
  has(doc.getElementById('sheetTitle').innerHTML, '맥체인 + 오늘의 성경', '팝업 헤더 부제 「맥체인 + 오늘의 성경」');
  ok(doc.getElementById('sheetBody').innerHTML.indexOf('card-title') < 0, '팝업 본문에 중복 제목 없음');
  ok(!doc.querySelector('.calendar'), '달력은 팝업 열 때 기본 미생성(지연 렌더)');
  M.toggleCal();
  ok(!!doc.querySelector('.calendar .cal-cell'), '월별 달력 버튼 → 그때 생성');
  M.toggleCal();
  ok(!doc.querySelector('.calendar'), '달력 접기');
  M.requestCloseSheet();
  ok(M.sheetKey === null, '✕ 닫기(비작성) → 시트 닫힘 상태');
  const leaving = doc.getElementById('missionSheet');
  ok(!!leaving && leaving.className.indexOf('modal-leave') >= 0, '퇴장 .modal-leave 애니메이션 클래스');
  await sleep(230); await flush(12);
  ok(!doc.getElementById('missionSheet'), '퇴장 애니메이션 뒤 DOM 제거');
  ok(!doc.body.classList.contains('sheet-open'), '닫힘 → body.sheet-open 제거');

  // (3) 스마트 뒤로가기(popstate): 비작성 = 확인 없이 즉시 닫힘
  if (C._ignorePop) C._ignorePop = 0;
  M.openMission('thanks');
  ok(M.sheetKey === 'thanks' && !!doc.getElementById('thanksText'), '감사일기 팝업 열림');
  ok(win.history.state && win.history.state.tgModal === 'mission:thanks', '감사일기 팝업 히스토리 상태');
  win.history.back();
  await flush(14);
  ok(M.sheetKey === null && !doc.getElementById('missionSheet'), '뒤로가기(비작성) → 확인 없이 즉시 닫힘');
  // 일반 모달도 뒤로가기로 즉시 닫힘
  C.modal('테스트 모달', '<p>내용</p>');
  ok(!!doc.getElementById('modalRoot').innerHTML && win.history.state.tgModal === 'modal', '일반 모달 열기 → 히스토리 상태');
  win.history.back();
  await flush(14);
  ok(!doc.getElementById('modalRoot').innerHTML, '뒤로가기 → 일반 모달 즉시 닫힘');

  // 작성 중(dirty): 뒤로가기·✕ 모두 “작성 중인 내용을 닫을까요?” 확인 한 번
  M.openMission('piece');
  doc.getElementById('pieceText').value = '작성 중인 묵상';
  ok(M.sheetDirty(), '조각말씀 입력 → dirty 감지');
  win.history.back();
  await flush(14);
  ok(M.sheetKey === 'piece' && !!doc.getElementById('missionSheet'), '뒤로가기(dirty) → 팝업 유지');
  const cf = doc.getElementById('sheetConfirm');
  ok(!!cf && cf.hidden === false && cf.textContent.indexOf('작성 중인 내용을 닫을까요?') >= 0, '작성 중 확인창 표시(계속 작성/닫기)');
  ok(win.history.state && win.history.state.tgModal === 'mission:piece', '계속 작성 대비 히스토리 복구(pushState)');
  M.staySheet();
  ok(cf.hidden === true && M.sheetKey === 'piece', '계속 작성 → 확인창 닫힘·팝업 유지');
  eq(doc.getElementById('pieceText').value, '작성 중인 묵상', '계속 작성 → 입력 내용 보존');
  M.requestCloseSheet();
  ok(M.sheetKey === 'piece' && cf.hidden === false, '✕ 닫기(dirty) → 확인창 표시');
  M.discardSheet();
  ok(M.sheetKey === null, '닫기 선택 → 팝업 닫힘');
  await sleep(230); await flush(14);
  ok(!doc.getElementById('missionSheet'), 'dirty 닫기 후 시트 제거');
  // 수정 모드: 변경 전 dirty 아님 · 변경 후 dirty · 취소 시 해제
  M.openMission('piece');
  const pidEdit = Object.keys(fb.db.together_mission_piece).find(k => fb.db.together_mission_piece[k].userKey === ownerKey);
  M.editPiece(pidEdit);
  ok(M.editingPiece === pidEdit && !M.sheetDirty(), '수정 모드 진입(변경 전) → dirty 아님');
  doc.getElementById('pieceText').value += ' 수정';
  ok(M.sheetDirty(), '수정 중 변경 → dirty');
  M.cancelEditPiece();
  ok(M.editingPiece === null && !M.sheetDirty(), '수정 취소 → dirty 해제');
  M.closeMission(true);
  await flush(12);

  // (4) 기도 타이머(1225-74 스톱워치): 팝업 닫힌 상태에서도 요약 카드에 누적 시간 실시간 갱신·틱은 전체 재렌더 없음
  if (C._ignorePop) C._ignorePop = 0;
  C.lsDel('together_timer_' + ownerKey);
  M.prResetDo();
  M.openMission('prayer');
  ok(!!doc.getElementById('prTimer') && !!doc.getElementById('prStartBtn'), '기도 팝업 열림');
  ok(doc.getElementById('prTimer').textContent === '00:00', '기도 스톱워치 00:00 시작 표시');
  M.prStart();
  M.requestCloseSheet();
  await sleep(230); await flush(12);
  ok(M.sheetKey === null && !doc.getElementById('prTimer'), '기도 팝업 닫힘');
  ok(!!doc.getElementById('missionPrayerTime'), '팝업 닫힘 → 요약 카드에 누적 시간 배지');
  const tk2 = Object.keys(win.localStorage).find(k => k.indexOf('together_timer_') === 0);
  const stT = JSON.parse(win.localStorage.getItem(tk2));
  stT.startedAt = Date.now() - 5000; win.localStorage.setItem(tk2, JSON.stringify(stT));
  const cardRef = doc.getElementById('prayerCard');
  M.prTick();
  const t2 = doc.getElementById('missionPrayerTime').textContent;
  ok(t2 === '00:05' || t2 === '00:04', '카드 누적 시간 배지 실시간 갱신 (' + t2 + ')');
  ok(doc.getElementById('prayerCard') === cardRef, '틱: 전체 탭 DOM 재렌더 없음(노드 동일)');
  // 팝업 닫힌 상태에서 600초 도달 → 자동 완료 표시 + 계속 실행
  stT.startedAt = Date.now() - 605000; win.localStorage.setItem(tk2, JSON.stringify(stT));
  M.prTick();
  await flush(20);
  ok(M.prayerDoneToday(ownerKey, '2026-12-22'), '1225-74: 팝업 닫힌 상태 600초 도달 → 자동 완료 기록 존재');
  ok(M.prState().running === true, '1225-74: 600초 도달 후에도 타이머 계속 실행');
  ok(M.sheetKey === null, '완료 시 팝업은 닫힌 채 유지');
  ok(doc.getElementById('prayerCard').textContent.indexOf('10분 달성! 계속 기도 중') >= 0, '완료 후 요약 카드 갱신(10분 달성! 계속 기도 중)');
  M.prPause();
  await flush(10);

  // (5) DB 쓰기 → 렌더 배치(프레임당 1회) · 이미 그린 데이터는 중복 render() 생략
  C.ui.tab = 'mission'; C.ui.mView = 'mine'; M.render(doc.getElementById('app'));
  let renderCount = 0;
  const origRenderM = M.render;
  M.render = function (r) { renderCount++; return origRenderM(r); };
  await C.db.post('together_mission_thanks', { userKey: ownerKey, date: '2026-12-22', title: '배치 테스트', text: '내용', createdAt: 9999 });
  await sleep(40);
  eq(renderCount, 1, 'DB 쓰기 후 배치 렌더 1회 (중복 없음)');
  C.flushRender();
  eq(renderCount, 1, '같은 데이터 재렌더 요청 → 중복 render() 생략');
  M.render = origRenderM;
  const batchKey = Object.keys(fb.db.together_mission_thanks).find(k => fb.db.together_mission_thanks[k].title === '배치 테스트');
  await C.db.del('together_mission_thanks/' + batchKey);
  await sleep(40);
  M.render(doc.getElementById('app'));

  // (6) 탭 전환 애니메이션 클래스 .view-enter
  C.ui.tab = 'home'; C.app.render();
  doc.getElementById('app').classList.remove('view-enter');
  C.app.go('mission');
  ok(doc.getElementById('app').classList.contains('view-enter'), '탭 전환 → #app.view-enter 애니메이션 클래스');
  C.ui.mView = 'mine'; M.closeMission(true);
  await flush(12);


  /* ============ 13. 1223-07: 18건 대규모 다듬기 ============ */
  console.log('13) 1223-07 개선 사항');
  // 캐시 버전
  has(idxHtml, '1223-22', 'index.html 1223-22');
  ok(idxHtml.indexOf('1223-08') < 0 && swJs.indexOf('1223-08') < 0 && coreTxt.indexOf('1223-08') < 0, '1223-08 잔존 0');
  ok(idxHtml.indexOf('1223-07') < 0 && swJs.indexOf('1223-07') < 0 && coreTxt.indexOf('1223-07') < 0, '1223-07 잔존 0');

  // (1) 새로고침 시 탭·서브탭 유지
  C.ui.tab = 'fellowship'; C.ui.fellowshipType = 'visit'; C.ui.mView = 'all'; C.ui.aView = 'stats'; C.ui.adView = 'users';
  C.saveRoute();
  C.ui = { tab: 'home', fellowshipType: 'officer', mView: 'mine', aView: 'check' };
  ok(C.restoreRoute(), '저장된 경로 복원 호출');
  eq([C.ui.tab, C.ui.fellowshipType, C.ui.mView, C.ui.aView, C.ui.adView], ['fellowship', 'visit', 'all', 'stats', 'users'], '탭·서브탭 모두 복원');
  // 권한 없는 화면은 안전하게 폴백 (부서원 세션으로 시뮬레이션)
  C.lsSet(C.ROUTE_KEY, { tab: 'mission', mView: 'config', fellowshipType: 'officer', aView: 'check', adView: 'rules' });
  const realRole = Auth.role;
  Auth.role = () => 'member';
  C.restoreRoute();
  eq([C.ui.mView, C.ui.adView], ['mine', 'me'], '권한 없는 config/rules → 안전한 기본 화면으로 폴백');
  Auth.role = realRole;
  // app.start()가 저장된 경로 복원
  C.ui = { tab: 'home', fellowshipType: 'officer', mView: 'mine', aView: 'check' };
  C.lsSet(C.ROUTE_KEY, { tab: 'meeting', mView: 'mine', fellowshipType: 'officer', aView: 'stats', adView: 'me' });
  C.app.start();
  eq([C.ui.tab, C.ui.aView], ['meeting', 'stats'], 'app.start → 새로고침 시 마지막 탭·서브탭 복원');
  // 로그아웃 시 경로 초기화
  const keepSessionU = C.ui; C.clearRoute(); eq(C.lsGet(C.ROUTE_KEY, null), null, '경로 키 삭제');

  // (2) 햅틱
  const hcalls = [];
  Object.defineProperty(win.navigator, 'vibrate', { value: function (p) { hcalls.push(p); return true; }, configurable: true });
  C._lastTouchHapticAt = 0; C._tapHapticAt = 0;
  C.haptic('tap'); C.haptic('toggle'); C.haptic('check'); C.haptic('success'); C.haptic('warn'); C.haptic();
  eq(JSON.stringify(hcalls), JSON.stringify([8, 14, 14, [18, 30, 22], [30, 40, 30], 8]), 'TG.haptic 패턴(tap=8ms/toggle/check/success/warn)');

  // (3~5) 전체 현황 · 벌금 단순화
  C.ui.tab = 'mission'; C.ui.mView = 'all'; M.periodKind = 'weekpick'; M.periodWeek = '2026-12-21'; M.feedKind = 'all'; M.render(doc.getElementById('app'));
  let allH2 = doc.getElementById('app').innerHTML;
  eq(Array.from(doc.querySelectorAll('#app .m-period-seg .seg-btn')).map(b => b.getAttribute('data-period')), ['weekpick', 'cum'], '기간 선택 2개(주차 정산·누적)');
  ok(allH2.indexOf('data-period="thisweek"') < 0 && allH2.indexOf('data-period="lastweek"') < 0, '이번 주/지난주 버튼 제거');
  has(allH2, 'id="weekSelect"', '주차 정산 기본: 주차 드롭다운');
  ok(allH2.indexOf('id="participantOverview"') < 0, '중복 참가자 현황표 제거');
  ok(allH2.indexOf('id="totalFineCard"') < allH2.indexOf('id="weekSettleCard"') && allH2.indexOf('id="totalFineCard"') < allH2.indexOf('id="weekHistoryCard"'), '총 정산금 카드가 맨 위(주차 선택 바로 아래)');
  M.setPeriod('all');
  allH2 = doc.getElementById('app').innerHTML;
  has(allH2, '누적 총 정산금', '누적 모드: 누적 총 정산금 라벨');
  M.setPeriod('weekpick');

  // (6) 로그인 화면 Firebase 안내 제거
  Auth.renderGate('login');
  const gateH = doc.getElementById('authGate').innerHTML;
  ok(gateH.indexOf('Firebase') < 0 && gateH.indexOf('보안 규칙') < 0 && gateH.indexOf('rules-pre') < 0, '로그인 화면 Firebase 보안 규칙 안내 완전 제거');
  // 관리 탭 보안 규칙은 유지
  C.ui.tab = 'admin'; C.ui.adView = 'rules'; D.render(doc.getElementById('app'));
  ok(!!doc.getElementById('rulesPre'), '관리 → 보안 규칙 메뉴는 유지');

  // (7) 성경읽기 전체 체크 / 해제
  C.ui.tab = 'mission'; C.ui.mView = 'mine'; M.render(doc.getElementById('app'));
  M.mcDate = '2026-12-10'; M.mcMonth = '2026-12';
  M.openMission('mcheyne');
  has(doc.getElementById('mcCheckAllBtn').textContent, '전체 체크', '4본문 미완료 → ✓ 전체 체크 버튼');
  await M.mcSetAll(true);
  const mcRec = fb.db.together_mission_mcheyne[ownerKey]['2026-12-10'];
  ok(mcRec && mcRec[0] === true && mcRec[1] === true && mcRec[2] === true && mcRec[3] === true, '전체 체크 → 4본문 한 번에 DB 반영');
  eq(M.mcheyneState(ownerKey, '2026-12-10'), [true, true, true, true], '전체 체크 후 상태 4/4');
  has(doc.getElementById('mcCheckAllBtn').textContent, '전체 해제', '4본문 완료 → ↺ 전체 해제 버튼');
  await M.mcSetAll(false);
  ok(!fb.db.together_mission_mcheyne[ownerKey]['2026-12-10'], '전체 해제 → 날짜 노드 삭제');
  eq(M.mcheyneState(ownerKey, '2026-12-10'), [false, false, false, false], '전체 해제 후 0/4');
  M.closeMission(true);

  // (8) 기도 완료 취소
  await C.db.post('together_mission_prayer/' + ownerKey + '/' + '2026-12-22', { sec: 600, completedAt: Date.now() });
  const prKeys = Object.keys(fb.db.together_mission_prayer[ownerKey]['2026-12-22']);
  ok(prKeys.length >= 1, '기도 완료 기록 존재');
  M.openMission('prayer');
  ok(!!doc.querySelector('#sheetBody .pr-cancel'), '기도 완료 목록 각 항목에 취소 버튼');
  const cancelKey = prKeys[0];
  M.cancelPrayer('2026-12-22', cancelKey);
  ok(!!doc.getElementById('confirmOk') && doc.getElementById('modalRoot').textContent.indexOf('이 기도 완료 기록을 취소할까요?') >= 0, '기도 취소 확인 모달 문구');
  doc.getElementById('confirmOk').click();
  await flush(20);
  ok(!fb.db.together_mission_prayer[ownerKey]['2026-12-22'][cancelKey], '기도 취소 → DB에서 완료 기록 삭제');
  ok(!!M.sheetKey === true || M.sheetKey === 'prayer', '기도 팝업 유지');
  M.closeMission(true);
  if (C._ignorePop) C._ignorePop = 0;

  // (9) 악수 아이콘
  const ic512 = fs.readFileSync(path.join(ROOT, 'icon-512.png'));
  const ic192 = fs.readFileSync(path.join(ROOT, 'icon-192.png'));
  ok(ic512.slice(0, 8).toString('hex') === '89504e470d0a1a0a' && ic512.readUInt32BE(16) === 512 && ic512.readUInt32BE(20) === 512, 'icon-512.png 512×512 PNG');
  ok(ic192.readUInt32BE(16) === 192 && ic192.readUInt32BE(20) === 192, 'icon-192.png 192×192 PNG');
  has(idxHtml, '<img class="brand-mark" src="icon-192.png"', 'index.html 상단 로고 = 새 아이콘');
  has(idxHtml, 'rel="icon" type="image/png" href="icon-192.png"', 'index.html 파비콘 = 새 아이콘');
  has(idxHtml, 'rel="apple-touch-icon" href="icon-192.png"', 'index.html apple-touch-icon = 새 아이콘');
  const manTxt = fs.readFileSync(path.join(ROOT, 'manifest.webmanifest'), 'utf8');
  has(manTxt, 'icon-192.png', 'manifest icon-192'); has(manTxt, 'icon-512.png', 'manifest icon-512');

  // (10) 교제록 참석자 터치 칩 다중 선택
  C.ui.tab = 'fellowship'; C.ui.fellowshipType = 'officer'; F.render(doc.getElementById('app'));
  await openNew63('officer');
  let pbox = doc.getElementById('fPeopleBox').innerHTML;
  has(pbox, 'data-p="최성영"', '임원 교제록: 승인된 임원 계정 칩(오너)');
  has(pbox, 'data-p="김임원"', '임원 교제록: 승인된 임원 계정 칩(임원)');
  ok(pbox.indexOf('data-p="김출석"') < 0, '임원 교제록: 부서원 칩은 나오지 않음');
  has(pbox, 'id="fPeopleAll"', '전체 선택 버튼'); has(pbox, 'id="fPeopleNone"', '전체 해제 버튼');
  F.setAllPeople(true);
  eq(F.form.people.slice().sort().join(','), F.officerPool().slice().sort().join(','), '전체 선택 → 승인된 임원 다중 선택 (' + F.officerPool().join(',') + ')');
  ok(F.officerPool().indexOf('최성영') >= 0 && F.officerPool().indexOf('김임원') >= 0, '승인된 오너·임원 포함');
  F.togglePerson('김임원');
  ok(F.form.people.indexOf('김임원') < 0 && F.form.people.indexOf('최성영') >= 0, '칩 탭 한 번으로 참석 해제(다중 선택 유지)');
  F.togglePerson('김임원');
  ok(F.form.people.indexOf('김임원') >= 0, '칩 다시 탭 → 참석');
  F.setAllPeople(false); eq(F.form.people.length, 0, '전체 해제');
  C.closeModal();
  // 부서 교제록·심방 교제록: 출석부 부서원 현황 연동 (1225-49: 부서 교제록은 통합 포스터 화면의 부서원 칩)
  await openNew63('dept'); await flush(4);
  let fchips = doc.getElementById('fpChips') ? doc.getElementById('fpChips').innerHTML : '';
  has(fchips, 'data-p="박부서원"', '부서 교제록: 부서원 칩(박부서원)');
  has(fchips, 'data-p="이지각"', '부서 교제록: 부서원 칩(이지각)');
  ok(!!doc.getElementById('fpChipAll') && !!doc.getElementById('fpChipNone'), '부서 교제록 칩 전체 선택/해제 버튼');
  doc.getElementById('fpChipAll').click(); await flush(2);
  const nsAll = F.nameState(doc.getElementById('fpNames').value, doc.getElementById('fpNames2').value);
  ok(nsAll.b.length + nsAll.s.length === A.members(false).length, '부서 교제록 전체 선택 = 활성 부서원 수');
  ok(nsAll.b.concat(nsAll.s).indexOf('최성영') < 0, '부서 교제록에 부서원 아닌 계정(최성영)은 제외');
  doc.getElementById('fpClose').click(); await flush(12); if (C._ignorePop) C._ignorePop = 0;
  // 기존 자유 텍스트 참석자 복원
  const oldDeptKey = await C.db.post('together_fellowship', { type: 'dept', date: '2026-12-19', title: '자유텍스트 교제', people: ['박부서원', '외부인'], body: '', createdAt: 12345 });
  F.openForm('dept', oldDeptKey); await flush(4);
  const nsOldDept = F.nameState(doc.getElementById('fpNames').value, doc.getElementById('fpNames2').value);
  ok(nsOldDept.b.indexOf('외부인') >= 0 && nsOldDept.b.indexOf('박부서원') >= 0, '기존 참석자 → 표시 이름(박부서원)·자유 텍스트(외부인) 복원');
  ok(doc.querySelector('#fpChips [data-p="박부서원"]').classList.contains('on'), '기존 참석자 칩 선택 상태 복원');
  doc.getElementById('fpClose').click(); await flush(12); if (C._ignorePop) C._ignorePop = 0;
  await openNew63('visit');
  has(doc.getElementById('fPeopleBox').innerHTML, 'data-p="이지각"', '심방 교제록: 부서원 칩 연동');
  C.closeModal();

  // (11) 출석 순서·명칭: 수(수요말씀) → 토(청년회교제) → 일(주일말씀)
  eq(A.SESSIONS.map(s => s.short), ['수', '토', '일'], '출석 순서: 수→토→일');
  eq(A.SESSIONS.map(s => s.label), ['수요말씀', '청년회교제', '주일말씀'], '출석 명칭: 수요말씀·청년회교제·주일말씀');
  eq(A.defaultSessionFor('2026-12-19'), 'sat', '토요일 → 청년회교제 자동');
  eq(A.defaultSessionFor('2026-12-20'), 'sun', '주일 → 주일말씀 자동');
  eq(A.defaultSessionFor('2026-12-16'), 'wed', '수요일 → 수요말씀 자동');
  C.ui.tab = 'meeting'; C.ui.aView = 'stats';
  A.state.stats = { periodType: 'quarter', year: 2026, quarter: 4, month: 12, half: 2, session: 'all', search: '' };
  A.render(doc.getElementById('app'));
  eq(Array.from(doc.querySelectorAll('#app .stat-controls .chip-row .chip')).map(c => c.querySelector('.sf-full').textContent), ['전체', '수요말씀', '청년회교제', '주일말씀'], '통계 모임 필터 순서·명칭');
  eq(Array.from(doc.querySelectorAll('#statMembersTbl thead th')).map(t => t.textContent), ['이름', '수 출석', '수 결석', '토 출석', '토 결석', '일 출석', '일 결석', '출석률'], '통계 개인표 컬럼 순서: 수→토→일');
  const awTxt = doc.getElementById('awardCard').textContent;
  ok(awTxt.indexOf('수요말씀 개근') >= 0 && awTxt.indexOf('수요말씀 개근') < awTxt.indexOf('청년회교제 개근') && awTxt.indexOf('청년회교제 개근') < awTxt.indexOf('주일말씀 개근'), '개근상 순서: 수요말씀→청년회교제→주일말씀');
  C.ui.aView = 'check'; A.render(doc.getElementById('app'));
  eq(Array.from(doc.querySelectorAll('#app .sess-seg .sess-btn')).map(b => b.getAttribute('data-sess')), ['wed', 'sat', 'sun'], '출석체크 모임 버튼 순서: 수→토→일');
  has(doc.querySelector('#app .sess-seg').textContent, '수요말씀', '출석체크 버튼 라벨 수요말씀');
  has(doc.querySelector('#app .sess-seg').textContent, '청년회교제', '출석체크 버튼 라벨 청년회교제');
  has(doc.querySelector('#app .sess-seg').textContent, '주일말씀', '출석체크 버튼 라벨 주일말씀');

  // (12) 지각·결석 사유 입력 · 통계 이력
  A.state.checkDate = '2026-12-19'; A.state.checkSession = 'sat';
  const mem0 = A.members(false)[0];
  await A.mark(mem0.id, 'late');
  ok(A.attVal('2026-12-19', 'sat', mem0.id) === 'late', '지각 저장');
  ok(!!doc.getElementById('attReason_' + mem0.id), '지각 체크 → 사유 입력칸 표시');
  has(doc.getElementById('attReason_' + mem0.id).getAttribute('placeholder'), '사유 입력', '사유 입력 placeholder');
  await A.saveReason(mem0.id, '야근');
  eq(A.attReason('2026-12-19', 'sat', mem0.id), '야근', '사유 저장 → attReason');
  eq(fb.db.together_attendance['2026-12-19'].sat._reasons[mem0.id], '야근', '사유 DB _reasons 경로 저장');
  ok(A.attVal('2026-12-19', 'sat', mem0.id) === 'late', '사유 저장이 출석 상태에 영향 없음');
  // 통계 상세 이력에 사유 표시
  A.state.stats = { periodType: 'quarter', year: 2026, quarter: 4, month: 12, half: 2, session: 'all', search: '' };
  A.openMemberDetail(mem0.id);
  const mdetail = doc.getElementById('modalRoot').innerHTML;
  has(mdetail, '사유', '출석 상세 모달 사유 열');
  has(mdetail, '야근', '출석 상세 이력에 지각·결석 사유 표시');
  C.closeModal(); await flush(6);
  if (C._ignorePop) C._ignorePop = 0;
  // 출석으로 바꾸면 사유 삭제
  await A.mark(mem0.id, 'present');
  eq(A.attReason('2026-12-19', 'sat', mem0.id), '', '출석으로 변경 → 사유 삭제');
  ok(!doc.getElementById('attReason_' + mem0.id), '출석으로 변경 → 사유 입력칸 숨김');
  // 결석 사유도 입력 가능
  await A.mark(mem0.id, 'absent');
  await A.saveReason(mem0.id, '감기');
  eq(A.attReason('2026-12-19', 'sat', mem0.id), '감기', '결석 사유 저장');
  await A.saveReason(mem0.id, '');
  eq(A.attReason('2026-12-19', 'sat', mem0.id), '', '빈 사유 저장 → 삭제');
  await A.mark(mem0.id, 'absent'); // 해제(원복)
  ok(A.attVal('2026-12-19', 'sat', mem0.id) === null, '같은 상태 다시 누르면 해제');

  // (13) 회계 PDF A4 가로 + 좁은 날짜 열
  has(cssTxt, '@page { size: A4 landscape', '회계 PDF @page A4 landscape');
  has(cssTxt, 'margin: 8mm 10mm', '회계 PDF 가로 여백 8mm 10mm');
  has(cssTxt, '.ap-tbl .ap-date { width: 48px; white-space: nowrap;', '회계 PDF 날짜 열 좁게(48px·nowrap)');
  C.ui.tab = 'accounting'; Acc.state.month = '2026-12'; Acc.render(doc.getElementById('app'));
  has(doc.getElementById('accPrintArea').innerHTML, '12/20', 'PDF 날짜 MM/DD 표시');

  // (14) 좌우 스와이프로 세부 탭 이동
  eq(C.SUBTAB_ORDER('fellowship'), ['events', 'dept', 'officer', 'visit', 'monthly'], '스와이프 순서: 교제록(일정→부서→임원→심방→월간)');
  eq(C.SUBTAB_ORDER('meeting'), ['check', 'stats'], '스와이프 순서: 출석부');
  C.ui.tab = 'fellowship'; C.ui.fellowshipType = 'dept'; F.render(doc.getElementById('app'));
  ok(C.swipeSubtab(1) && C.ui.fellowshipType === 'officer', '왼쪽으로 스와이프 → 다음 서브탭(임원)');
  ok(C.swipeSubtab(-1) && C.ui.fellowshipType === 'dept', '오른쪽으로 스와이프 → 이전 서브탭(부서)');
  ok(C.swipeSubtab(-1) && C.ui.fellowshipType === 'events', '한 번 더 오른쪽 스와이프 → 일정');
  ok(C.swipeSubtab(1) && C.swipeSubtab(1) && C.swipeSubtab(1) && C.swipeSubtab(1) && C.ui.fellowshipType === 'monthly', '왼쪽으로 계속 스와이프 → 월간교제(맨 마지막)');
  // 실제 touch 이벤트 경로
  C.ui.tab = 'fellowship'; C.ui.fellowshipType = 'dept'; F.render(doc.getElementById('app'));
  try {
    const ts = new win.Event('touchstart', { bubbles: true }); ts.touches = [{ clientX: 320, clientY: 300 }];
    doc.getElementById('app').dispatchEvent(ts);
    const te = new win.Event('touchend', { bubbles: true }); te.changedTouches = [{ clientX: 200, clientY: 306 }];
    doc.getElementById('app').dispatchEvent(te);
    eq(C.ui.fellowshipType, 'officer', '터치 스와이프(왼쪽 120px) → 임원 교제록');
  } catch (e) { ok(false, '터치 스와이프 이벤트 처리 실패: ' + e.message); }
  // .seg 영역에서 시작한 스와이프는 무시
  C.ui.fellowshipType = 'dept'; F.render(doc.getElementById('app'));
  try {
    const seg = doc.querySelector('#app .seg');
    const ts2 = new win.Event('touchstart', { bubbles: true }); ts2.touches = [{ clientX: 320, clientY: 300 }];
    seg.dispatchEvent(ts2);
    const te2 = new win.Event('touchend', { bubbles: true }); te2.changedTouches = [{ clientX: 200, clientY: 304 }];
    seg.dispatchEvent(te2);
    eq(C.ui.fellowshipType, 'dept', '.seg 버튼 영역 스와이프는 무시');
  } catch (e) {}
  C.ui.tab = 'meeting'; C.ui.aView = 'check'; A.render(doc.getElementById('app'));
  ok(C.swipeSubtab(1) && C.ui.aView === 'stats', '출석부 스와이프 → 통계');
  C.ui.tab = 'mission'; C.ui.mView = 'mine'; M.render(doc.getElementById('app'));
  ok(C.swipeSubtab(1) && C.ui.mView === 'all', '미션 스와이프 → 전체 현황·벌금');
  C.ui.tab = 'admin'; C.ui.adView = 'me'; D.render(doc.getElementById('app'));
  ok(C.swipeSubtab(1) && C.ui.adView === 'users', '관리 스와이프 → 회원 관리');

  // (15) 홈 화면 심플 5카드 + 맥체인 삭제
  C.ui.tab = 'home'; C.app.render();
  const homeNow = doc.getElementById('app').innerHTML;
  const hCards = ['homeAttCard', 'homeMissionCard', 'homeFineCard', 'homeFellowshipCard', 'homeAccCard'].map(id => homeNow.indexOf('id="' + id + '"'));
  ok(hCards.every((p, i) => p >= 0 && (i === 0 || p > hCards[i - 1])), '홈 5개 카드 순서: 출석통계→미션→벌금→교제록→회계');
  ok(homeNow.indexOf('오늘의 맥체인') < 0 && homeNow.indexOf('home-mc') < 0, '홈 맥체인 카드 완전 삭제');
  const attBtnsH = Array.from(doc.querySelectorAll('#homeAttCard .home-att-btn')).map(b => b.textContent);
  eq(attBtnsH, ['전체', '수(수요말씀)', '토(청년회교제)', '일(주일말씀)'], '홈 출석통계 필터: 전체·수·토·일');
  ok(!!doc.getElementById('homeAttRate') && !doc.getElementById('homeAttSub') && doc.getElementById('homeAttCard').textContent.indexOf('기록 모임') < 0, '홈 출석통계: 큰 출석률 퍼센트만(상세 부제 제거)');
  eq(doc.getElementById('homeAttRate').textContent, (A.compute(A.periodOf({ periodType: 'year', year: 2026, month: 1, quarter: 1, half: 1 }), 'all', A.members(false)).overall.rate || 0) + '%', '홈 출석통계 올해 전체 출석률');
  C.home.setAttFilter('sat');
  eq(C.home.attFilter, 'sat', '홈 출석 필터 토요일 전환');
  has(doc.getElementById('homeAttCard').textContent, '청년회교제', '홈 출석 필터 표시 청년회교제');
  C.home.setAttFilter('all');
  ok(!!doc.getElementById('homeMission_piece') && !!doc.getElementById('homeMission_prayer') && !!doc.getElementById('homeMission_thanks') && !!doc.getElementById('homeMission_mcheyne'), '홈 미션 4개 항목');
  C.home.goAttendanceStats(); eq([C.ui.tab, C.ui.aView], ['meeting', 'stats'], '홈 출석통계 카드 → 출석부 통계');
  C.home.goFine(); eq([C.ui.tab, C.ui.mView], ['mission', 'all'], '홈 연간 벌금 카드 → 미션 전체 현황');
  C.home.goFellowship('visit'); eq([C.ui.tab, C.ui.fellowshipType], ['fellowship', 'visit'], '홈 심방 교제록 → 교제록 심방 탭');
  C.home.goAccounting(); eq(C.ui.tab, 'accounting', '홈 회계 잔액 카드 → 회계 탭');

  // (16) 조각말씀 링크 제목 자동
  M._titleCache = {};
  fb.fetchMock.ext = {
    'noembed.com': (u) => {
      if (u.indexOf('youtube.com%2Fwatch%3Fv%3Dabc123') >= 0) return { title: '유튜브 찬양 영상' };
      if (u.indexOf('blog.naver.com') >= 0) return { title: '네이버 블로그 글' };
      return { error: 'no matching providers found' };
    },
    'api.allorigins.win': { contents: '<html><head><meta property="og:title" content="오그 제목 &amp; 부제"></head></html>' }
  };
  eq(await M.fetchLinkTitle('https://youtu.be/abc123'), '유튜브 찬양 영상', 'YouTube youtu.be → 표준 watch URL 정규화 후 noembed 제목');
  eq(await M.fetchLinkTitle('https://blog.naver.com/x/1'), '네이버 블로그 글', '일반 링크 → noembed 제목');
  fb.fetchMock.ext['noembed.com'] = { error: 'no support' };
  M._titleCache = {};
  eq(await M.fetchLinkTitle('https://custom.example/page'), '오그 제목 & 부제', 'noembed 실패 → HTML og:title 폴백');
  fb.fetchMock.ext = {};
  M._titleCache = {};
  eq(await M.fetchLinkTitle('https://fail.example/x'), '', '모든 조회 실패 → 빈 값(저장 막지 않음)');
  // 링크 입력 → 자동 조회해 미리보기·제목칸 채움
  fb.fetchMock.ext = { 'noembed.com': { title: '자동 제목 예시' } };
  M._titleCache = {};
  C.ui.tab = 'mission'; C.ui.mView = 'mine'; M.render(doc.getElementById('app'));
  M.openMission('piece');
  doc.getElementById('pieceLink').value = 'https://example.com/sermon';
  await M.runPieceTitleFetch();
  await flush(4);
  eq(doc.getElementById('pieceLinkTitle').value, '자동 제목 예시', '링크 입력 → 제목 입력칸 자동 채움');
  has(doc.getElementById('pieceLinkPreview').textContent, '자동 제목 예시', '링크 제목 미리보기 칩');
  // 저장 시 비어 있으면 한 번 더 조회해 linkTitle 저장
  doc.getElementById('pieceText').value = '링크 제목 테스트 묵상';
  doc.getElementById('pieceLinkTitle').value = '';
  await M.savePiece(); await flush(6);
  const titledPiece = Object.values(fb.db.together_mission_piece).find(r => r.text === '링크 제목 테스트 묵상');
  ok(!!titledPiece && titledPiece.linkTitle === '자동 제목 예시', '조각말씀 레코드에 linkTitle 저장');
  has(doc.getElementById('allPieceList').innerHTML, '자동 제목 예시', '모아보기 목록에 링크 제목 표시');
  ok(doc.getElementById('allPieceList').innerHTML.indexOf('🔗 자동 제목 예시') >= 0, '모아보기 링크 라벨 = 🔗 제목');
  // 최근 수행 요약(전체 현황)에도 제목 표시
  C.ui.tab = 'mission'; C.ui.mView = 'all'; M.periodKind = 'weekpick'; M.periodWeek = '2026-12-21'; M.feedKind = 'all'; M.render(doc.getElementById('app'));
  has(doc.getElementById('app').innerHTML, '자동 제목 예시', '전체 현황 최근 수행 요약에 링크 제목 표시');
  // 제목 조회 실패해도 저장은 절대 막히지 않는다
  fb.fetchMock.ext = {}; M._titleCache = {};
  C.ui.tab = 'mission'; C.ui.mView = 'mine'; M.render(doc.getElementById('app'));
  M.openMission('piece');
  doc.getElementById('pieceText').value = '제목 실패해도 저장';
  doc.getElementById('pieceLink').value = 'https://no-title.example/x';
  doc.getElementById('pieceLinkTitle').value = '';
  await M.savePiece(); await flush(6);
  ok(Object.values(fb.db.together_mission_piece).some(r => r.text === '제목 실패해도 저장' && r.linkTitle === ''), '제목 조회 실패해도 묵상 저장 완료(linkTitle 빈 값)');
  eq(M.linkLabel('https://no-title.example/x', ''), 'no-title.example', '제목 없으면 호스트명 표시 폴백');
  M.closeMission(true);
  await sleep(230); await flush(10);

  // (17) 모아보기 이름 필터·단어 검색 (부분 갱신 · 한글 입력 유지)
  fb.fetchMock.ext = { 'noembed.com': { title: '검색용 제목표' } };
  M._titleCache = {};
  await C.db.post('together_mission_piece', { userKey: kimKey, date: '2026-12-20', text: '특별한 검색단어가 든 묵상', link: 'https://example.com/kim2', linkTitle: '검색용 제목표', createdAt: 5000 });
  C.ui.tab = 'mission'; C.ui.mView = 'mine'; M.render(doc.getElementById('app'));
  M.allPieceShown = 5; M.allThanksShown = 5;
  M.openMission('piece');
  ok(!!doc.getElementById('allPieceFilter') && !!doc.getElementById('allPieceWho') && !!doc.getElementById('allPieceQ'), '조각말씀 모아보기 필터 바(작성자 select + 검색 input)');
  const whoOpts = Array.from(doc.querySelectorAll('#allPieceWho option')).map(o => o.textContent);
  ok(whoOpts.length >= 3 && whoOpts[0].indexOf('전체') >= 0, '작성자 필터 옵션: 전체 + 작성자 목록 (' + whoOpts.join(',') + ')');
  const qInput = doc.getElementById('allPieceQ');
  qInput.focus();
  M.setAllFilter('piece', 'q', '검색단어');
  ok(doc.getElementById('allPieceQ') === qInput && doc.activeElement === qInput, '검색 입력칸 노드·포커스 유지(부분 갱신)');
  let lst = doc.getElementById('allPieceList').innerHTML;
  has(lst, '특별한 검색단어가 든 묵상', '단어 검색 → 일치 글 표시');
  ok(lst.indexOf('김임원의 묵상입니다') < 0, '단어 검색 → 불일치 글 제외');
  // linkTitle 검색
  M.setAllFilter('piece', 'q', '검색용 제목표');
  lst = doc.getElementById('allPieceList').innerHTML;
  has(lst, '특별한 검색단어가 든 묵상', 'linkTitle로도 검색됨');
  // 작성자 필터
  M.setAllFilter('piece', 'q', '');
  M.setAllFilter('piece', 'who', kimKey);
  lst = doc.getElementById('allPieceList').innerHTML;
  has(lst, '특별한 검색단어가 든 묵상', '작성자 필터 → 김임원 글');
  ok(lst.indexOf('링크 제목 테스트 묵상') < 0, '작성자 필터 → 다른 작성자 글 제외');
  // 0건 + 필터 초기화
  M.setAllFilter('piece', 'who', '');
  M.setAllFilter('piece', 'q', '절대없는단어zzz');
  lst = doc.getElementById('allPieceList').innerHTML;
  has(lst, '조건에 맞는 글이 없습니다.', '검색 결과 0건 안내');
  ok(!!doc.getElementById('allResetPiece'), '0건 → 필터 초기화 버튼');
  M.resetAllFilter('piece');
  has(doc.getElementById('allPieceList').innerHTML, '김임원의 묵상입니다', '필터 초기화 → 전체 목록 복귀');
  // 감사일기도 필터 바
  M.closeMission(true); await sleep(230); await flush(8);
  M.openMission('thanks');
  ok(!!doc.getElementById('allThanksFilter') && !!doc.getElementById('allThanksWho') && !!doc.getElementById('allThanksQ'), '감사일기 모아보기 필터 바');
  M.setAllFilter('thanks', 'q', '절대없는단어zzz');
  has(doc.getElementById('allThanksList').innerHTML, '조건에 맞는 글이 없습니다.', '감사일기 검색 0건 안내');
  M.resetAllFilter('thanks');
  M.closeMission(true); await flush(8);

  /* ============ 14. 1223-08: 개역한글 뷰어·자정 마감/지각·1독 도넛·기도 연간 누적·홈 출첵·회계 엑셀·뒤로가기 ============ */
  console.log('14) 1223-08 개선 사항');
  await flush(20);
  if (C._ignorePop) C._ignorePop = 0;
  if (C.missions.sheetKey) C.missions.closeMission(true);
  if (C.modal) { try { C.closeModal(); } catch (e) {} }
  await sleep(220); await flush(14);
  if (C._ignorePop) C._ignorePop = 0;

  const B = C.bible;
  const krvDir = path.join(ROOT, 'data/krv');
  fb.fetchMock.ext = Object.assign({}, fb.fetchMock.ext, {
    'data/krv/': (u) => { const mm = /data\/krv\/(\d+)\.json/.exec(String(u)); return mm ? JSON.parse(fs.readFileSync(path.join(krvDir, mm[1] + '.json'), 'utf8')) : null; }
  });
  has(idxHtml, 'bible-viewer.js?v=1223-22', 'index.html bible-viewer.js 로드(1223-22)');
  has(swJs, 'bible-viewer.js', 'sw.js 캐시 자산에 bible-viewer.js');
  ok(swJs.indexOf('data/krv') < 0, 'sw.js 프리캐시에 성경 JSON 미포함(런타임 캐시만)');

  // (1) 개역한글 데이터·파싱·책번호·복수 장 범위
  const krv01 = JSON.parse(fs.readFileSync(path.join(krvDir, '01.json'), 'utf8'));
  const krv43 = JSON.parse(fs.readFileSync(path.join(krvDir, '43.json'), 'utf8'));
  eq(krv01.chapters.length, 50, '개역한글 창세기 50장');
  eq(krv01.chapters[0][0], '태초에 하나님이 천지를 창조하시니라', '개역한글 창세기 1:1 검증');
  eq(krv43.chapters[0][0], '태초에 말씀이 계시니라 이 말씀이 하나님과 함께 계셨으니 이 말씀은 곧 하나님이시니라', '개역한글 요한복음 1:1 검증');
  let krvChTotal = 0;
  for (let i = 1; i <= 66; i++) { const j = JSON.parse(fs.readFileSync(path.join(krvDir, ('0' + i).slice(-2) + '.json'), 'utf8')); krvChTotal += j.chapters.length; }
  eq(krvChTotal, 1189, '개역한글 66권 총 1,189장');
  const pr1 = B.parseRef('창세기 1');
  eq([pr1.bookIndex, pr1.chapters, pr1.title], [1, [1], '창세기 1장'], 'parseRef 창세기 1 → 책번호 1·1장');
  const pr2 = B.parseRef('역대하 27-28');
  eq([pr2.bookIndex, pr2.chapters, pr2.title], [14, [27, 28], '역대하 27–28장'], 'parseRef 역대하 27-28 → 복수 장 범위');
  const pr3 = B.parseRef('이사야 9:8-21, 10:1-4');
  eq([pr3.bookIndex, pr3.chapters, pr3.segments.length, pr3.title], [23, [9, 10], 2, '이사야 9:8–21, 10:1–4'], 'parseRef 절 범위(이사야 9:8-21, 10:1-4)');
  const pr4 = B.parseRef('예레미야 36, 45');
  eq([pr4.chapters, pr4.title], [[36, 45], '예레미야 36, 45장'], 'parseRef 쉼표 장(예레미야 36, 45)');
  eq(B.parseRef('요한이서 1').bookIndex, 63, '책번호 매핑: 요한이서 = 63');
  eq(B.parseRef('요한계시록 22').bookIndex, 66, '책번호 매핑: 요한계시록 = 66');
  eq(B.chapterKeysOfRef('역대하 27-28'), ['14:27', '14:28'], 'chapterKeysOfRef 복수 장');
  const allKeys = new Set();
  MC.days.forEach(d => d.forEach(r => B.chapterKeysOfRef(r).forEach(k => allKeys.add(k))));
  eq(allKeys.size, 1189, '맥체인 365일 구절 → 1,189장 전체 커버리지');
  eq(B.parseRef('없는책 1'), null, '알 수 없는 책 → null');
  B._bookCache = {}; B._pending = {};
  const bk1 = await B.loadBook(1);
  eq(bk1.chapters[0][0], krv01.chapters[0][0], 'loadBook(1) → data/krv/01.json lazy 로드');
  ok((await B.loadBook(1)) === bk1, 'loadBook 메모리 캐시 재사용');
  B._bookCache[23] = JSON.parse(fs.readFileSync(path.join(krvDir, '23.json'), 'utf8'));
  const ph23 = B.versesHtml(B.parseRef('이사야 9:8-21, 10:1-4'), B._bookCache[23]);
  ok(ph23.indexOf('data-ch="9"') >= 0 && ph23.indexOf('data-ch="10"') >= 0 && ph23.indexOf('data-v="8"') >= 0 && ph23.indexOf('data-v="7"') < 0 && ph23.indexOf('data-v="4"') >= 0, '부분 절 범위 파싱 → 해당 절만 표시(9:8–21, 10:1–4)');

  // (2) 1독 달성 원형 그래프 · 남은 장수
  C.data.together_mission_mcheyne['u_krvtest'] = {
    '2026-01-01': { 0: true, 1: true, 2: true, 3: true },
    '2026-01-09': { 0: true, 1: true, 2: true, 3: true }
  };
  const bsT = M.bibleStats('u_krvtest');
  eq([bsT.read, bsT.remaining, bsT.daysDone, bsT.total], [9, 1180, 2, 1189], '1독 도넛: 1/1(4장)+1/9(5장) = 9장·남은 1,180장·완료 2일');
  eq(bsT.pctText, '0.8%', '1독 달성률 9/1189 = 0.8%');
  delete C.data.together_mission_mcheyne['u_krvtest'];
  const bsE = M.bibleStats('u_nobody');
  eq([bsE.read, bsE.remaining, bsE.pctText, bsE.daysDone], [0, 1189, '0.0%', 0], '1독 도넛: 기록 없음 → 0장·남은 1,189장·0.0%');
  C.ui.tab = 'mission'; C.ui.mView = 'mine'; M.mcDate = '2026-12-22'; M.mcMonth = '2026-12';
  M.render(doc.getElementById('app'));
  M.openMission('mcheyne');
  ok(!!doc.getElementById('mcDonutCard') && !!doc.getElementById('mcDonutFill') && !!doc.getElementById('mcDonutPct'), '맥체인 팝업 상단 성경 1독 도넛 카드·SVG');
  has(doc.getElementById('mcDonutRead').textContent, M.bibleStats(ownerKey).read.toLocaleString('ko-KR') + ' / 1,189장', '도넛 읽은 장수 / 1,189장');
  has(doc.getElementById('mcDonutRemain').textContent, M.bibleStats(ownerKey).remaining.toLocaleString('ko-KR') + '장', '도넛 남은 장수');
  has(doc.getElementById('mcDonutDays').textContent, M.bibleStats(ownerKey).daysDone + ' / 365일', '도넛 완료 일수 / 365일');
  const dFill = doc.getElementById('mcDonutFill');
  ok(parseFloat(dFill.getAttribute('stroke-dasharray')) > 0 && parseFloat(dFill.getAttribute('stroke-dashoffset')) >= 0, '도넛 stroke-dasharray/dashoffset 설정');
  ok(!!doc.getElementById('mcChk0') && !!doc.getElementById('mcOpen0') && doc.querySelectorAll('.mc-read-row').length === 4, '본문 줄 = 왼쪽 ✓ 체크 버튼 + 본문 영역 열기 버튼');

  // (3) 개역한글 본문 팝업(시트) · 글자 크기 · 하단 읽음 체크 · 뒤로가기 레이어
  B.openFromMcheyne('2026-12-22', 0);
  await flush(12);
  ok(!!doc.getElementById('bibleViewer') && B.isOpen(), '구절 열기 → 개역한글 본문 팝업 열림');
  has(doc.getElementById('bibleTitle').textContent, '역대하 26장', '본문 팝업 제목(책+장)');
  const krv14 = JSON.parse(fs.readFileSync(path.join(krvDir, '14.json'), 'utf8'));
  has(doc.getElementById('bibleBody').textContent, krv14.chapters[25][0], '개역한글 역대하 26:1 실제 본문 표시');
  ok(win.history.state && win.history.state.tgModal === 'bible', '본문 팝업 열림 → history.pushState(bible)');
  const fs0 = parseFloat(doc.getElementById('bibleBody').style.fontSize);
  B.font(1); ok(parseFloat(doc.getElementById('bibleBody').style.fontSize) === fs0 + 1, 'A+ 글자 크기 +1');
  B.font(-1); ok(parseFloat(doc.getElementById('bibleBody').style.fontSize) === fs0, 'A- 글자 크기 -1');
  const slotBefore = M.mcheyneState(ownerKey, '2026-12-22')[0];
  eq(doc.getElementById('bibleCheckBtn').textContent, slotBefore ? '읽음 완료 ✓' : '✓ 이 구절 읽음 체크', '하단 읽음 체크 버튼 초기 라벨');
  /* 1223-10: 읽음 완료(true)로 전환하면 본문 팝업이 자동으로 닫혀 맥체인 팝업으로 복귀 */
  if (slotBefore) {
    await B.toggleRead(); await flush(10);
    ok(M.mcheyneState(ownerKey, '2026-12-22')[0] === false, '하단 읽음 체크 버튼 → 해당 구절 DB 토글(해제)');
    eq(doc.getElementById('bibleCheckBtn').textContent, '✓ 이 구절 읽음 체크', '읽음 체크 버튼 라벨 전환');
    ok(B.isOpen() && !!doc.getElementById('bibleViewer'), '읽음 해제는 본문 팝업 유지');
    await B.toggleRead(); await flush(10);
    ok(M.mcheyneState(ownerKey, '2026-12-22')[0] === true, '하단 읽음 체크 버튼 → 해당 구절 DB 토글(완료)');
    ok(!B.isOpen(), '읽음 완료 전환 → 본문 팝업 자동 닫힘');
  } else {
    await B.toggleRead(); await flush(10);
    ok(M.mcheyneState(ownerKey, '2026-12-22')[0] === true, '하단 읽음 체크 버튼 → 해당 구절 DB 토글');
    ok(!B.isOpen(), '읽음 완료 전환 → 본문 팝업 자동 닫힘');
  }
  await sleep(220); await flush(16); if (C._ignorePop) C._ignorePop = 0;
  ok(!doc.getElementById('bibleViewer'), '자동 닫힘 후 본문 팝업 DOM 제거');
  ok(M.sheetKey === 'mcheyne' && !!doc.getElementById('missionSheet'), '읽음 완료 후 맥체인 팝업 유지');
  ok(win.history.state && win.history.state.tgModal === 'mission:mcheyne', '히스토리 상태 = 맥체인 팝업');
  B.openFromMcheyne('2026-12-22', 0); await flush(12);
  win.history.back(); await flush(16);
  ok(!doc.getElementById('bibleViewer') && !B.isOpen(), '뒤로가기 → 본문 팝업만 닫힘');
  ok(M.sheetKey === 'mcheyne' && !!doc.getElementById('missionSheet'), '뒤로가기 후 맥체인 팝업 유지');
  ok(win.history.state && win.history.state.tgModal === 'mission:mcheyne', '히스토리 상태 = 맥체인 팝업');
  M.closeMission(true); await sleep(220); await flush(14); if (C._ignorePop) C._ignorePop = 0;

  // (4) 자정(23:59) 마감 · 지각 체크(진도 반영 vs 벌금 유지) · 주간 마감 · 과거 데이터 호환
  eq([M.isLateFor('mcheyne', '2026-12-21'), M.isLateFor('mcheyne', '2026-12-22')], [true, false], '매일 미션: 어제 날짜 체크는 지각·오늘은 정상');
  C.data.together_mission_config.mcheyne.freq = 'weekly';
  eq([M.isLateFor('mcheyne', '2026-12-16'), M.isLateFor('mcheyne', '2026-12-21')], [true, false], '주 1회 미션: 지난 주(일요일 자정 지남)는 지각·이번 주는 정상');
  C.data.together_mission_config.mcheyne.freq = 'daily';
  C.data.together_mission_mcheyne['u_late'] = {
    '2026-12-18': { 0: true, 1: true, 2: true, 3: { done: true, completedAt: 2, late: true } },
    '2026-12-19': { 0: true, 1: true, 2: true, 3: true },
    '2026-12-17': { 0: { done: true, completedAt: 1, late: false }, 1: { done: true, completedAt: 2, late: false }, 2: { done: true, completedAt: 3, late: false }, 3: { done: true, completedAt: 4, late: false } }
  };
  ok(M.mcheyneDayDone('u_late', '2026-12-18') && !M.mcheyneDayOnTime('u_late', '2026-12-18'), '일부 지각(4/4) → 진도는 완료지만 벌금은 실패');
  ok(M.mcheyneDayOnTime('u_late', '2026-12-19'), '과거 boolean true 자료 → 정상 완료(소급 피해 없음)');
  ok(M.mcheyneDayOnTime('u_late', '2026-12-17'), '슬롯 객체 late:false → 정상 완료');
  const otd = M.onTimeDatesWith('mcheyne', 'u_late');
  ok(!otd['2026-12-18'] && !!otd['2026-12-19'] && !!otd['2026-12-17'], '벌금용 onTimeDates: 지각일 제외·과거 호환일 포함');
  ok(!!M.datesWith('mcheyne', 'u_late')['2026-12-18'], '진도용 datesWith: 지각일도 포함');
  delete C.data.together_mission_mcheyne['u_late'];
  // 보고서 벌금: 지각 4/4는 실패 유지, 제시간 4/4는 성공
  const repW0 = M.report(M.periodRange('weekpick', '2026-12-07'));
  const rowW0 = repW0.users.find(u => u.key === ownerKey);
  const ok0 = rowW0.missions.mcheyne.ok, fine0 = rowW0.missions.mcheyne.fine;
  await C.db.set('together_mission_mcheyne/' + ownerKey + '/2026-12-09', { 0: true, 1: true, 2: true, 3: true, _meta: { 0: { completedAt: Date.now(), late: true }, 1: { completedAt: Date.now(), late: true }, 2: { completedAt: Date.now(), late: true }, 3: { completedAt: Date.now(), late: true } } });
  const rowWL = M.report(M.periodRange('weekpick', '2026-12-07')).users.find(u => u.key === ownerKey);
  eq([rowWL.missions.mcheyne.ok, rowWL.missions.mcheyne.fine], [ok0, fine0], '지각 4/4 체크 → 기록은 남지만 벌금 실패 유지');
  ok(M.mcheyneDayDone(ownerKey, '2026-12-09') && M.isDone(ownerKey, '2026-12-09').mcheyne === true, '지각 체크 → 진도·읽음 상태에는 반영');
  const ts1209 = new Date(2026, 11, 9, 10, 0, 0).getTime();
  await C.db.set('together_mission_mcheyne/' + ownerKey + '/2026-12-09/_meta', { 0: { completedAt: ts1209, late: false }, 1: { completedAt: ts1209, late: false }, 2: { completedAt: ts1209, late: false }, 3: { completedAt: ts1209, late: false } });
  const rowWO = M.report(M.periodRange('weekpick', '2026-12-07')).users.find(u => u.key === ownerKey);
  eq(rowWO.missions.mcheyne.ok, ok0 + 1, '제시간 4/4로 바꾸면 성공(벌금 면제)으로 판정');
  await C.db.del('together_mission_mcheyne/' + ownerKey + '/2026-12-09');
  ok(M.prayerRecLate('2026-12-17', { sec: 600, completedAt: Date.now() }) && !M.prayerRecLate('2026-12-17', { sec: 600, completedAt: Date.now(), late: false }) && !M.prayerRecLate('2026-12-17', { sec: 600, completedAt: 5000 }), '기도: completedAt 날짜가 지나면 지각·late:false/과거 자료 호환');
  ok(M.entryLate('piece', { date: '2026-12-18', createdAt: new Date(2026, 11, 19, 9, 0, 0).getTime() }) && !M.entryLate('piece', { date: '2026-12-18', createdAt: 1000 }), '조각말씀·감사일기: createdAt이 date보다 늦으면 지각·과거 자료 호환');
  // UI: 지난 날짜 체크 토스트·지각 배지·안내 문구
  M.mcDate = '2026-12-10'; M.mcMonth = '2026-12';
  M.openMission('mcheyne');
  ok(!!doc.getElementById('mcLateNote'), '지난 날짜 선택 시 자정 마감 안내 표시');
  await M.mcToggle(0); await flush(6);
  has(doc.getElementById('toastRoot').textContent, '자정 이후 지각 체크', '지난 날짜 체크 → 지각 토스트');
  ok(M.mcheyneSlotInfo(ownerKey, '2026-12-10', 0).late === true, '지난 날짜 체크 슬롯에 late:true 기록');
  ok(!!doc.querySelector('.mc-read-row[data-idx="0"] .late-badge'), '지각된 구절 줄에 주황 지각 배지');
  await M.mcSetAll(true); await flush(6);
  has(doc.getElementById('toastRoot').textContent, '자정 이후 지각 체크', '지난 날짜 전체 체크 → 지각 토스트');
  ok(M.mcheyneDayDone(ownerKey, '2026-12-10') && !M.onTimeDatesWith('mcheyne', ownerKey)['2026-12-10'], '지난 날 전체 체크 → 진도 4/4·벌금은 실패');
  await M.mcSetAll(false); await flush(6);
  M.closeMission(true); await sleep(220); await flush(14); if (C._ignorePop) C._ignorePop = 0;
  C.ui.tab = 'mission'; C.ui.mView = 'all'; M.periodKind = 'weekpick'; M.periodWeek = '2026-12-21'; M.render(doc.getElementById('app'));
  has(doc.getElementById('weekSettleCard').textContent, '자정(23:59) 마감', '주간 정산표에 자정 마감 안내 1줄');
  has(doc.getElementById('app').textContent, '지난 날 뒤늦은 체크는 진도만 반영, 벌금은 부과', '정산 기준에 지각 체크 안내');

  // (5) 기도 10분 — 연간 누적(완료 횟수·총 누적 시간) 즉시 갱신
  eq([M.fmtPrayerTotal(0), M.fmtPrayerTotal(3), M.fmtPrayerTotal(6), M.fmtPrayerTotal(14)], ['0분', '30분', '1시간', '2시간 20분'], '기도 누적 시간 포맷');
  C.ui.tab = 'mission'; C.ui.mView = 'mine'; M.render(doc.getElementById('app'));
  M.openMission('prayer'); await flush(6);
  ok(!!doc.getElementById('prayerYearCard'), '기도 타이머 팝업에 연간 누적 카드');
  has(doc.getElementById('prayerYearCard').textContent, '2026년 기도 누적', 'YYYY년 기도 누적 라벨');
  const ys0 = M.prayerYearStats(ownerKey, '2026');
  eq(doc.getElementById('prayerYearCount').textContent, ys0.count + '회', '기도 연간 인정 횟수 표시');
  eq(doc.getElementById('prayerYearTime').textContent, M.fmtPrayerTotal(ys0.count), '기도 연간 누적 시간 표시');
  has(doc.getElementById('prayerYearRecords').textContent, '기도 완료 기록 ' + ys0.records + '건', '1225-56: 기도 완료 기록 건수 표시');
  await C.db.post('together_mission_prayer/' + ownerKey + '/2025-12-31', { sec: 600, completedAt: 5000 });
  eq(M.prayerYearStats(ownerKey, '2026').count, ys0.count, '다른 해(2025) 기도 기록은 2026 누적에서 제외');
  if (C._ignorePop) C._ignorePop = 0;
  await C.db.post('together_mission_prayer/' + ownerKey + '/2026-12-22', { sec: 600, completedAt: Date.now(), late: false }); await flush(8);
  if (M.sheetKey === 'prayer') M.renderSheetBody(); await flush(4);
  ok(M.prayerYearStats(ownerKey, '2026').count === ys0.count, '1225-56: 같은 날 기도 추가 완료 → 인정 횟수는 그대로(하루 1회)');
  ok(M.prayerYearStats(ownerKey, '2026').records === ys0.records + 1, '1225-56: 기도 완료 기록은 1건 추가로 보존');
  eq(doc.getElementById('prayerYearCount').textContent, ys0.count + '회', '기도 완료 후 팝업 연간 인정 횟수 즉시 갱신');
  eq(doc.getElementById('prayerYearTime').textContent, M.fmtPrayerTotal(ys0.count), '기도 완료 후 팝업 누적 시간 즉시 갱신');
  eq(doc.getElementById('prayerYearRecords').textContent, '기도 완료 기록 ' + (ys0.records + 1) + '건 · 하루에 여러 번 완료해도 인정은 1회', '기도 완료 후 기록 건수 즉시 갱신');
  await flush(6); if (C._ignorePop) C._ignorePop = 0;
  const todayPrayKeys = Object.keys(((C.data.together_mission_prayer || {})[ownerKey] || {})['2026-12-22'] || {});
  const lastPK = todayPrayKeys[todayPrayKeys.length - 1];
  M.cancelPrayer('2026-12-22', lastPK);
  ok(!!doc.getElementById('confirmOk'), '기도 완료 취소 확인 모달');
  doc.getElementById('confirmOk').click(); await flush(20);
  ok(M.prayerYearStats(ownerKey, '2026').records === ys0.records, '1225-56: 기도 완료 취소 → 기록 건수 -1');
  ok(M.prayerYearStats(ownerKey, '2026').count === ys0.count, '기도 완료 취소 → 연간 인정 횟수 유지(하루 1회)');
  eq(doc.getElementById('prayerYearCount').textContent, ys0.count + '회', '기도 취소 후 팝업 연간 횟수 즉시 갱신');
  await C.db.del('together_mission_prayer/' + ownerKey + '/2025-12-31');
  M.closeMission(true); await sleep(220); await flush(14); if (C._ignorePop) C._ignorePop = 0;

  // (6) 홈 이번 주 수·토·일 출석체크 바로가기
  C.today = () => '2026-12-22'; // 화요일
  C.ui.tab = 'home'; C.app.render();
  ok(!!doc.getElementById('homeAttQuick'), '홈 출석통계 카드에 이번 주 출첵 바로가기 3버튼');
  eq(['wed', 'sat', 'sun'].map(k => doc.getElementById('homeAttGo_' + k).getAttribute('data-date')), ['2026-12-23', '2026-12-26', '2026-12-27'], '이번 주 수(12/23)·토(12/26)·일(12/27) 날짜 계산');
  has(doc.getElementById('homeAttGo_wed').textContent, '수요말씀 체크', '수요말씀 체크 버튼');
  has(doc.getElementById('homeAttGo_wed').textContent, '12/23', '수요말씀 버튼 날짜(M/D)');
  has(doc.getElementById('homeAttGo_sat').textContent, '청년회교제 체크', '청년회교제 체크 버튼');
  has(doc.getElementById('homeAttGo_sun').textContent, '주일말씀 체크', '주일말씀 체크 버튼');
  ok(doc.getElementById('homeAttGo_wed').getAttribute('onclick').indexOf('event.stopPropagation()') >= 0, '카드 클릭 이벤트 전파 방지');
  C.today = () => '2026-12-23'; C.app.render();
  ok(doc.getElementById('homeAttGo_wed').classList.contains('today') && !doc.getElementById('homeAttGo_sat').classList.contains('today'), '오늘 요일 버튼만 강조');
  C.today = () => '2026-12-22'; C.app.render();
  C.home.goAttend('wed'); await flush(8);
  eq([C.ui.tab, C.ui.aView, A.state.checkDate, A.state.checkSession], ['meeting', 'check', '2026-12-23', 'wed'], '수요말씀 버튼 → 출석부 출석체크 이번 주 수요일');
  eq(doc.getElementById('attDate').value, '2026-12-23', '출석체크 날짜 입력 = 이번 주 수요일');
  ok(doc.querySelector('.sess-btn[data-sess="wed"]').classList.contains('active'), '수요말씀 모임 탭 선택');
  C.home.goAttend('sat'); await flush(8);
  eq([A.state.checkDate, A.state.checkSession], ['2026-12-26', 'sat'], '청년회교제 버튼 → 출석부 출석체크 이번 주 토요일');
  eq(doc.getElementById('attDate').value, '2026-12-26', '출석체크 날짜 = 이번 주 토요일');
  C.home.goAttend('sun'); await flush(8);
  eq([A.state.checkDate, A.state.checkSession], ['2026-12-27', 'sun'], '주일말씀 버튼 → 출석부 출석체크 이번 주 일요일');
  eq(doc.getElementById('attDate').value, '2026-12-27', '출석체크 날짜 = 이번 주 일요일');
  ok(doc.querySelector('.sess-btn[data-sess="sun"]').classList.contains('active'), '주일말씀 모임 탭 선택');
  if (C._ignorePop) C._ignorePop = 0;

  // (7) 1223-10: 회계 엑셀(XLS) 추출 — PDF와 동일한 2단 표 + 요약표 HTML .xls
  C.ui.tab = 'accounting'; C.accounting.state.month = '2026-12'; C.accounting.render(doc.getElementById('app'));
  ok(!!doc.getElementById('acctExcelBtn') && doc.getElementById('acctExcelBtn').textContent.indexOf('엑셀') >= 0, '회계 툴바에 📊 엑셀 버튼');
  const sXls = C.accounting.summary('2026-12');
  const xls = C.accounting.xls('2026-12');
  eq(xls.charCodeAt(0), 0xFEFF, 'XLS 맨 앞 UTF-8 BOM(\uFEFF)');
  eq(C.accounting.xlsName('2026-12'), '동행부_회계장부_2026-12.xls', 'XLS 파일명 .xls');
  has(xls, 'charset="utf-8"', 'XLS HTML meta charset utf-8');
  has(xls, 'application/vnd.ms-excel', 'XLS MIME 메타');
  has(xls, '광양교회 청년회 동행부 회계장부 · 2026년 12월', 'XLS 상단 병합 제목');
  has(xls, '출력일:', 'XLS 출력일');
  has(xls, '단위: 원', 'XLS 단위 원');
  has(xls, '>수입</th>', 'XLS 2단 헤더: 수입');
  has(xls, '>지출</th>', 'XLS 2단 헤더: 지출');
  has(xls, '<th>날짜</th><th>내역</th><th>금액</th><th>비고</th><th>날짜</th><th>내역</th><th>금액</th><th>비고</th>', 'XLS 좌우 4열 헤더(날짜·내역·금액·비고)');
  has(xls, 'id="xlsLedger"', 'XLS 장부 표');
  has(xls, 'id="xlsSummary"', 'XLS 요약표');
  has(xls, '당월 수입 합계', 'XLS 당월 수입 합계 행');
  has(xls, '당월 지출 합계', 'XLS 당월 지출 합계 행');
  has(xls, C.accounting.num(sXls.monthIncome), 'XLS 당월 수입 합계 숫자(천단위)');
  has(xls, '>당월 수지 (수입 − 지출)<', 'XLS 당월 수지');
  has(xls, '>전월 이월 잔액<', 'XLS 전월 이월 잔액');
  has(xls, '>누적 수입<', 'XLS 누적 수입');
  has(xls, '>누적 지출<', 'XLS 누적 지출');
  has(xls, '>현재 잔액 (이월 포함)<', 'XLS 현재 잔액');
  has(xls, '>' + C.accounting.num(sXls.balance) + '<', 'XLS 현재 잔액 숫자');
  has(xls, 'text-align:right', 'XLS 숫자 우측 정렬 스타일');
  has(xls, 'width:48px', 'XLS 날짜 열 좁게(48px)');
  has(xls, 'background:#dcfce7', 'XLS 수입 헤더 초록 배경');
  has(xls, 'background:#fee2e2', 'XLS 지출 헤더 빨강 배경');
  has(xls, '<x:Layout x:Orientation="Landscape"/>', 'XLS PageSetup 가로(Landscape)');
  has(xls, '<x:FitToPage/>', 'XLS FitToPage');
  has(xls, '<x:FitWidth>1</x:FitWidth><x:FitHeight>1</x:FitHeight>', 'XLS 1×1 페이지 맞춤');
  has(xls, 'colspan="4">당월 수지 (수입 − 지출)<', 'XLS 요약표 8열 전체 폭(colspan=4+4)');
  await C.db.set('together_accounting/zzcsv', { type: 'expense', date: '2026-12-05', title: '간식, "특별" <테스트>', amount: 1234, memo: '줄1\n줄2', createdAt: 1 });
  const xls2 = C.accounting.xls('2026-12');
  has(xls2, '간식, &quot;특별&quot; &lt;테스트&gt;', 'XLS HTML 이스케이프');
  has(xls2, '줄1\n줄2', 'XLS 메모 줄바꿈 보존');
  await C.db.del('together_accounting/zzcsv');
  let dl = null;
  const origCreate = win.URL.createObjectURL, origRevoke = win.URL.revokeObjectURL, origClick = win.HTMLAnchorElement.prototype.click;
  win.URL.createObjectURL = () => 'blob:test';
  win.URL.revokeObjectURL = () => {};
  win.HTMLAnchorElement.prototype.click = function () { dl = { download: this.download, href: this.href }; };
  const exOk = C.accounting.exportExcel();
  win.URL.createObjectURL = origCreate; win.URL.revokeObjectURL = origRevoke; win.HTMLAnchorElement.prototype.click = origClick;
  ok(exOk && !!dl && dl.download === '동행부_회계장부_2026-12.xls', '엑셀 내보내기 → .xls 다운로드 링크(a.download)');
  has(doc.getElementById('toastRoot').textContent, '2026년 12월 회계장부 엑셀(XLS)을 저장했어요.', '엑셀 저장 완료 토스트(XLS)');
  ok(C.accounting.lastExport && C.accounting.lastExport.xls.charCodeAt(0) === 0xFEFF && C.accounting.lastExport.mime === 'application/vnd.ms-excel;charset=utf-8', 'lastExport에 XLS·MIME 보관');

  // (8) 뒤로가기: 모달만 닫힘 → 다른 탭은 홈 → 홈 1번 토스트·2번 종료
  C.lsDel(C.ROUTE_KEY);
  C.ui.tab = 'home'; C.app.start(); await flush(6);
  ok(!!(win.history.state && win.history.state.tgGuard), '앱 시작 → 뒤로가기 가드 히스토리 엔트리');
  C.app.go('mission'); await flush(4);
  C.modal('뒤로 테스트', '<p>내용</p>');
  ok(win.history.state && win.history.state.tgModal === 'modal', '모달 열림 → 히스토리 상태 modal');
  win.history.back(); await flush(16);
  ok(!doc.getElementById('modalRoot').innerHTML && C.ui.tab === 'mission' && doc.getElementById('bibleViewer') === null, '뒤로가기 1순위: 열린 모달만 닫힘(탭 유지)');
  ok(win.history.state && win.history.state.tgGuard, '모달 닫힘 후 가드 상태 복귀');
  doc.getElementById('app').classList.remove('view-enter');
  win.history.back(); await flush(16);
  eq(C.ui.tab, 'home', '팝업 없음 + 다른 탭에서 뒤로가기 → 메인 홈 이동');
  ok(doc.getElementById('app').classList.contains('view-enter'), '홈 이동 → .view-enter 애니메이션');
  ok(win.history.state && win.history.state.tgGuard, '홈 이동 후 가드 엔트리 유지');
  win.history.back(); await flush(16);
  has(doc.getElementById('toastRoot').textContent, '뒤로가기를 한 번 더 누르면 종료됩니다.', '홈 첫 번째 뒤로가기 → 종료 안내 토스트');
  eq(C.ui.tab, 'home', '홈 첫 번째 뒤로가기 → 앱 유지');
  ok(C._guard.armed === true && !!(win.history.state && win.history.state.tgGuard), '홈 첫 번째 뒤로가기 → 가드 재-push·2.5초 무장');
  let passBacks = 0;
  const realHistBack = win.history.back;
  win.history.back = function () {
    passBacks++;
    /* 1번째는 테스트가 누른 뒤로가기(실제 popstate 유발) · 2번째는 핸들러의 종료 통과(실브라우저에선 페이지 이탈 → jsdom 재-popstate 방지) */
    if (passBacks === 1) return realHistBack.apply(win.history, arguments);
    return undefined;
  };
  win.history.back(); await flush(16);
  win.history.back = realHistBack;
  eq(passBacks, 2, '홈 두 번째 뒤로가기(2.5초 내) → 핸들러가 history.back()으로 종료 통과');
  ok(C._guard.armed === false, '두 번째 뒤로가기 → 무장 해제');
  C.pushGuard();
  C._guard.armed = true; C._guard.at = Date.now() - 3000; C._guard.timer = 0;
  C._onPopState();
  ok(C._guard.armed === true, '2.5초 지나면 초기화 → 다시 첫 번째 뒤로가기로 처리');
  C.resetGuard();
  C.ui.tab = 'home'; C.app.start(); await flush(6);

  /* ============ 15. 1223-09: 형제(b)/자매(s) · 장기결석 · 순서 드래그 · 출석 초기화 · 주간 현황 · 플로팅 홈 · YouTube 제목 ============ */
  console.log('15) 1223-09 개선 사항');
  await flush(20);
  if (C._ignorePop) C._ignorePop = 0;
  if (C.modal) { try { C.closeModal(); } catch (e) {} }
  if (M.sheetKey) M.closeMission(true);
  await sleep(220); await flush(14);
  if (C._ignorePop) C._ignorePop = 0;

  // (1) displayName(b/s) · 공통 order 정렬
  eq([A.displayName({ name: '최성영', gender: 'b' }), A.displayName({ name: '선가영', gender: 's' }), A.displayName({ name: '김출석' }), A.displayName(null)], ['최성영b', '선가영s', '김출석', ''], 'displayName: 형제 b · 자매 s · 미지정 그대로');
  eq(A.sortByOrder([{ name: '김다', order: 3 }, { name: '김가', order: 1 }, { name: '김나' }, { name: '김라', order: 2 }]).map(x => x.name), ['김가', '김라', '김다', '김나'], 'sortByOrder: order 오름차순 · 없는 항목은 뒤로');
  eq(A.sortByOrder([{ name: '박', order: 2 }, { name: '김', order: 2 }, { name: '나' }, { name: '가' }]).map(x => x.name), ['김', '박', '가', '나'], 'sortByOrder: 동률·미지정은 이름순');

  // 테스트용 부서원 정리: 성별·순서 부여 + 장기결석자 추가
  await C.db.patch('together_members/' + mKim.id, { gender: 'b', order: 2 });
  await C.db.patch('together_members/' + mPark.id, { gender: 's', order: 1 });
  await C.db.patch('together_members/' + mLee.id, { gender: 'b', order: 3 });
  const mLA = await C.db.post('together_members', { name: '위건오', gender: 'b', role: '', phone: '', birth: '', note: '', userKey: '', active: true, longAbsent: true, longAbsentReason: '군복무', order: 4, createdAt: Date.now() });
  const mLook = id => A.members(true).find(m => m.id === id);
  eq(A.members(true).map(m => m.name), ['박부서원', '김임원', '이지각', '위건오'], 'members(true): order 1..4 순');
  ok(A.displayName(mLook(mLA)) === '위건오b' && A.isLongAbsent(mLook(mLA)), '장기결석·형제 b 표시');
  eq(A.rosterMembers().map(m => m.name), ['박부서원', '김임원', '이지각'], 'rosterMembers: 장기결석 제외');
  eq(A.longAbsentMembers().map(m => m.id), [mLA], 'longAbsentMembers: 장기결석 목록');

  // (2) 부서원 폼: 형제(b)/자매(s) · 장기결석 · 사유 · order 자동 부여
  C.ui.tab = 'meeting'; C.ui.aView = 'check';
  A.openMemberForm();
  const formHtml = doc.getElementById('modalRoot').innerHTML;
  has(formHtml, 'mfGenderB', '부서원 폼: 형제(b) 선택 라디오');
  has(formHtml, 'mfGenderS', '부서원 폼: 자매(s) 선택 라디오');
  has(formHtml, 'mfLongAbsent', '부서원 폼: 장기결석 체크박스');
  has(formHtml, 'mfLongAbsentReason', '부서원 폼: 장기결석 사유 입력칸');
  ok(doc.getElementById('mfLongAbsentRow').style.display === 'none', '장기결석 미체크 → 사유칸 숨김');
  doc.getElementById('mfName').value = '서주완';
  doc.getElementById('mfGenderB').checked = true;
  doc.getElementById('mfLongAbsent').checked = true;
  A.toggleLongAbsentField(true);
  ok(doc.getElementById('mfLongAbsentRow').style.display !== 'none', '장기결석 체크 → 사유칸 표시');
  doc.getElementById('mfLongAbsentReason').value = '학업';
  doc.getElementById('mfActive').checked = true;
  await A.saveMember(''); await flush(10);
  const mSJW = A.members(true).find(m => m.name === '서주완');
  ok(!!mSJW && mSJW.gender === 'b' && mSJW.longAbsent === true && mSJW.longAbsentReason === '학업' && mSJW.order === 5 && mSJW.active === true, '부서원 추가: 형제 b·장기결석·사유·order 5 저장');
  A.openMemberForm(mSJW.id);
  ok(doc.getElementById('mfGenderB').checked && doc.getElementById('mfLongAbsent').checked && doc.getElementById('mfLongAbsentReason').value === '학업', '수정 폼: 형제 b·장기결석·사유 미리 채워짐');
  C.closeModal(); await flush(8); if (C._ignorePop) C._ignorePop = 0;

  // (3) 장기결석 출석률·통계·개근상·홈에서 제외 · 해제하면 즉시 복귀
  const ATT2 = {
    '2026-12-05': { sat: { [mPark.id]: true, [mKim.id]: true, [mLee.id]: true, [mSJW.id]: true } },
    '2026-12-12': { sat: { [mPark.id]: true, [mKim.id]: 'late', [mLee.id]: true, [mSJW.id]: 'absent' } },
    '2026-12-19': { sat: { [mPark.id]: true, [mKim.id]: true, [mLee.id]: true, [mSJW.id]: true } }
  };
  await C.db.set('together_attendance', ATT2);
  const q4r = A.periodOf({ periodType: 'quarter', year: 2026, quarter: 4 });
  const c1 = A.compute(q4r, 'all', A.members(false));
  eq(c1.meetings.length, 3, '장기결석 제외 통계: 기록된 모임 3회');
  eq([c1.overall.present, c1.overall.late, c1.overall.absent, c1.overall.rate], [8, 1, 0, 100], '장기결석자 기록(출석·결석)은 합계에서 제외 → 8/1/0 100%');
  eq(c1.members.length, 3, '개인별 통계에서 장기결석자 2명 제외(3명)');
  ok(!c1.members.some(m => m.name === '서주완' || m.name === '위건오'), '장기결석자 개인 행 없음');
  eq(c1.members.find(m => m.id === mKim.id).displayName, '김임원b', '통계 행 표시 이름 김임원b');
  const aw2 = A.awards(2026, 4);
  eq(aw2.memberCount, 3, '개근상 대상: 출석 대상 3명');
  ok(aw2.winners.sat.map(x => x.id).sort().join(',') === [mPark.id, mLee.id].sort().join(','), '토 개근: 박부서원·이지각 (김임원 지각 1회 · 장기결석 제외)');
  ok(!aw2.winners.sat.some(x => x.name === '서주완' || x.name === '위건오'), '개근상에 장기결석자 미포함');

  C.ui.tab = 'meeting'; C.ui.aView = 'stats';
  A.state.stats = { periodType: 'quarter', year: 2026, quarter: 4, month: 12, half: 2, session: 'all', search: '' };
  A.state.award = { year: 2026, quarter: 4 };
  A.render(doc.getElementById('app'));
  has(doc.getElementById('statLongNote').textContent, '장기결석 제외: ', '통계 하단 장기결석 제외 안내');
  has(doc.getElementById('statLongNote').textContent, '위건오b', '제외 안내에 위건오b');
  has(doc.getElementById('statLongNote').textContent, '사유: 군복무', '제외 안내에 사유');
  has(doc.getElementById('statLongNote').textContent, '서주완b', '제외 안내에 서주완b');
  eq(doc.getElementById('statRate').textContent, '100%', '통계 화면 전체 출석률 100%');
  const statNames = Array.from(doc.querySelectorAll('#statMembersTbl tbody .member-link')).map(e => e.textContent);
  eq(statNames, ['박부서원s', '김임원b', '이지각b'], '개인별 표: order 순 · b/s 표시 · 장기결석 제외');
  has(doc.getElementById('awardCard').textContent, '출석 대상 3명 기준', '개근상 기준: 출석 대상 3명');
  has(doc.getElementById('awardCard').textContent, '장기결석 2명 제외', '개근상 기준: 장기결석 2명 제외');
  has(doc.getElementById('awardCard').textContent, '🏆 박부서원s', '개근상 배지 b/s 표시');

  C.ui.tab = 'home'; C.app.render();
  eq(doc.getElementById('homeAttRate').textContent, '100%', '홈 연간 출석통계: 장기결석 제외 100%');
  ok(!doc.getElementById('homeAttSub') && doc.getElementById('homeAttRate').textContent === '100%' && doc.getElementById('homeAttCard').textContent.indexOf('장기결석') < 0, '홈 출석통계 카드 간결: 장기결석 상세 문구 없이 100%');

  C.ui.tab = 'meeting'; C.ui.aView = 'check';
  A.state.checkDate = '2026-12-19'; A.state.checkSession = 'sat';
  A.render(doc.getElementById('app'));
  eq(Array.from(doc.querySelectorAll('#attMainList .att-row .att-name b')).map(e => e.textContent), ['박부서원s', '김임원b', '이지각b'], '출석체크 일반 목록: order 순 b/s 표시');
  ok(!!doc.getElementById('attLongAbsent'), '출석체크: 장기결석 별도 구역');
  has(doc.getElementById('attLongAbsent').textContent, '장기결석 (2명)', '장기결석 (2명) 제목');
  eq(Array.from(doc.querySelectorAll('#attLongAbsent .att-row .att-name b')).map(e => e.textContent), ['위건오b', '서주완b'], '장기결석 구역에 위건오b·서주완b');
  has(doc.getElementById('attLongAbsent').textContent, '사유: 군복무', '장기결석 구역 사유 표시');
  ok(Array.from(doc.querySelectorAll('#attLongAbsent .att-row')).every(r => r.classList.contains('long-absent')), '장기결석 행 연한 회색 클래스');
  ok(!!doc.getElementById('resetAttBtn') && !!doc.getElementById('allPresentBtn'), '출석체크: 전체 출석 옆 초기화 버튼');
  has(doc.querySelector('.att-summary').textContent, '미체크 0', '출석 요약은 일반 부서원 기준(장기결석 미체크 미포함)');

  // 전체 출석은 장기결석자를 제외한다
  A.state.checkDate = '2026-12-20'; A.state.checkSession = 'sun';
  await A.allPresent(); await flush(8);
  ok(A.attVal('2026-12-20', 'sun', mKim.id) === 'present' && A.attVal('2026-12-20', 'sun', mSJW.id) === null, '전체 출석 → 일반 부서원만, 장기결석자는 미체크 유지');
  await C.db.del('together_attendance/2026-12-20/sun'); await flush(6);
  A.state.checkDate = '2026-12-19'; A.state.checkSession = 'sat';
  A.render(doc.getElementById('app'));

  // 장기결석 해제 → 즉시 통계 복귀 (통계 화면을 보고 있는 상태에서)
  C.ui.aView = 'stats'; A.render(doc.getElementById('app'));
  await A.toggleLongAbsent(mSJW.id); await flush(10);
  const sjwNow = (C.data.together_members || {})[mSJW.id];
  ok(sjwNow.longAbsent === false && sjwNow.longAbsentReason === '' && sjwNow.active === true, '장기결석 해제 → longAbsent:false·사유 비움·활성');
  const c2 = A.compute(q4r, 'all', A.members(false));
  eq([c2.members.length, c2.overall.present, c2.overall.late, c2.overall.absent, c2.overall.rate], [4, 10, 1, 1, 92], '장기결석 해제 → 즉시 통계에 복귀(4명·10/1/1 92%)');
  ok(c2.members.some(m => m.name === '서주완'), '복귀한 서주완 개인 행 포함');
  eq(doc.getElementById('statRate').textContent, '92%', '해제 즉시 통계 화면 92% 갱신');
  ok(doc.getElementById('statLongNote').textContent.indexOf('서주완') < 0, '해제 즉시 제외 안내에서 서주완 빠짐');
  // 다시 등록 → 다시 제외
  await A.toggleLongAbsent(mSJW.id); await flush(10);
  const c3 = A.compute(q4r, 'all', A.members(false));
  eq([c3.members.length, c3.overall.present, c3.overall.absent, c3.overall.rate], [3, 8, 0, 100], '장기결석 재등록 → 다시 제외(3명·100%)');
  eq(doc.getElementById('statRate').textContent, '100%', '재등록 즉시 통계 화면 100% 원복');
  C.closeModal(); await flush(8); if (C._ignorePop) C._ignorePop = 0;
  // 라이브 데이터(active:false + longAbsent:true) 호환
  await C.db.patch('together_members/' + mLA, { active: false });
  ok(A.longAbsentMembers().some(m => m.id === mLA), 'active:false + longAbsent:true 도 장기결석 목록에 표시(라이브 데이터 호환)');
  ok(!A.rosterMembers().some(m => m.id === mLA), 'active:false 장기결석은 출석 대상 아님');
  await C.db.patch('together_members/' + mLA, { active: true });

  // (4) 출석 초기화 — 확인 모달 → 상태·사유 삭제
  C.ui.tab = 'meeting'; C.ui.aView = 'check';
  A.state.checkDate = '2026-12-19'; A.state.checkSession = 'sat';
  await A.mark(mKim.id, 'late'); await A.saveReason(mKim.id, '야근'); A.render(doc.getElementById('app'));
  eq(A.attVal('2026-12-19', 'sat', mKim.id), 'late', '초기화 전 지각 상태');
  eq(A.attReason('2026-12-19', 'sat', mKim.id), '야근', '초기화 전 사유');
  A.resetSession();
  has(doc.getElementById('modalRoot').textContent, '이 날짜·모임의 출석 기록과 사유를 모두 초기화할까요?', '초기화 확인 모달 문구');
  doc.getElementById('confirmOk').click(); await flush(16);
  eq(A.attVal('2026-12-19', 'sat', mKim.id), null, '초기화 → 출석 상태 삭제');
  eq(A.attReason('2026-12-19', 'sat', mKim.id), '', '초기화 → 사유 삭제');
  ok(!(fb.db.together_attendance['2026-12-19'] || {}).sat, '초기화 → DB 세션 노드 삭제');
  has(doc.getElementById('toastRoot').textContent, '초기화', '초기화 완료 토스트');
  // 비임원은 초기화·전체 출석 버튼 숨김
  Auth.logout(); await Auth.login('park', 'zzzz', true);
  A.render(doc.getElementById('app'));
  ok(!doc.getElementById('resetAttBtn') && !doc.getElementById('allPresentBtn'), '부서원(member)에게는 초기화·전체 출석 버튼 숨김');
  A.resetSession();
  has(doc.getElementById('toastRoot').textContent, '임원 이상', '비임원 초기화 차단');
  Auth.logout(); await Auth.login('choe', '5678', true);
  C.ui.tab = 'meeting'; C.ui.aView = 'check'; A.state.checkDate = '2026-12-19'; A.state.checkSession = 'sat';
  A.render(doc.getElementById('app'));

  // (5) 순서 드래그: order 저장 · 목록 재정렬
  A.openMembers();
  const hRows = Array.from(doc.querySelectorAll('#memberList .member-row'));
  ok(hRows.length === 5 && hRows.every(r => !!r.querySelector('.drag-handle')), '부서원 관리: 각 줄 ≡ 드래그 핸들(5명)');
  eq(hRows.map(r => r.querySelector('.member-main b').textContent), ['박부서원s', '김임원b', '이지각b', '위건오b', '서주완b'], '부서원 관리: order 순 · b/s 표시');
  C.closeModal(); await flush(8); if (C._ignorePop) C._ignorePop = 0;
  const orderIds = [mSJW.id, mPark.id, mKim.id, mLee.id, mLA];
  const nChanged = await A.applyOrder(orderIds); await flush(8);
  eq(nChanged, 5, 'applyOrder: 5명 order 재부여');
  eq(orderIds.map(id => A.members(true).find(m => m.id === id).order), [1, 2, 3, 4, 5], 'applyOrder → order 1..5 저장');
  eq(A.members(true).map(m => m.name), ['서주완', '박부서원', '김임원', '이지각', '위건오'], 'order 변경 → 부서원 목록 재정렬');
  eq(A.rosterMembers().map(m => m.name), ['박부서원', '김임원', '이지각'], '출석 대상은 장기결석 제외 후 order 순');
  A.render(doc.getElementById('app'));
  eq(Array.from(doc.querySelectorAll('#attMainList .att-row .att-name b')).map(e => e.textContent), ['박부서원s', '김임원b', '이지각b'], '출석체크 줄도 order 순');

  // (6) 교제록 참석자 칩·목록 b/s · 기존 자유 텍스트 호환
  eq(F.peoplePool(), ['박부서원s', '김임원b', '이지각b'], '교제록 부서원 칩 풀: order 순 · b/s · 장기결석 제외');
  C.ui.tab = 'fellowship'; C.ui.fellowshipType = 'dept'; F.render(doc.getElementById('app'));
  await openNew63('dept'); await flush(4);
  const fp = doc.getElementById('fpChips').innerHTML;
  has(fp, 'data-p="박부서원s"', '부서 교제록 칩: 박부서원s');
  has(fp, 'data-p="김임원b"', '부서 교제록 칩: 김임원b');
  ok(fp.indexOf('data-p="서주완') < 0 && fp.indexOf('data-p="위건오') < 0, '장기결석자는 교제록 참석자 칩에서 제외');
  doc.getElementById('fpClose').click(); await flush(12); if (C._ignorePop) C._ignorePop = 0;
  const oldFk = await C.db.post('together_fellowship', { type: 'dept', date: '2026-12-19', title: '기존 교제', people: ['김임원', '외부인'], body: '', createdAt: 1 });
  F.openForm('dept', oldFk); await flush(4);
  const nsOld11 = F.nameState(doc.getElementById('fpNames').value, doc.getElementById('fpNames2').value);
  ok(nsOld11.b.concat(nsOld11.s).indexOf('김임원b') >= 0 && nsOld11.b.concat(nsOld11.s).indexOf('외부인') >= 0, '기존 이름 참석자 → 표시 이름(김임원b)으로 복원 · 자유 텍스트 유지');
  ok(doc.querySelector('#fpChips [data-p="김임원b"]').classList.contains('on'), '기존 참석자 칩 선택 상태 복원(김임원b)');
  doc.getElementById('fpClose').click(); await flush(12); if (C._ignorePop) C._ignorePop = 0;
  F.state.dept.q = ''; F.state.dept.from = ''; F.state.dept.to = '';
  F.render(doc.getElementById('app'));
  const chipTxt = Array.from(doc.querySelectorAll('#app .fcard .fp-pv-static .fp-nm')).map(e => e.textContent).join(' ');
  ok(chipTxt.indexOf('김임원b') >= 0 && chipTxt.indexOf('외부인') >= 0, '목록 카드 포스터: 김임원b 표시 · 기존 자유 텍스트(외부인) 그대로');
  await C.db.del('together_fellowship/' + oldFk); await flush(4);

  // (7) 홈 미션 카드: 미션 → 제거 · 주간 현황 버튼 → 팝업 시트
  C.ui.tab = 'home'; C.app.render();
  const homeHtml9 = doc.getElementById('app').innerHTML;
  ok(!!doc.getElementById('homeWeeklyStatusBtn') && doc.getElementById('homeWeeklyStatusBtn').textContent === '주간 현황', '홈 미션 카드: 주간 현황 버튼 #homeWeeklyStatusBtn');
  ok(homeHtml9.indexOf('미션 →') < 0 && homeHtml9.indexOf("goMission('')") < 0, '홈 미션 카드: 미션 → 바로가기 버튼 제거');
  ok(!!doc.getElementById('homeMission_mcheyne') && !!doc.getElementById('homeMission_prayer') && !!doc.getElementById('homeMission_piece') && !!doc.getElementById('homeMission_thanks'), '홈 미션 4개 개별 항목은 그대로 유지');
  // 이번 주(12/21~27) 기존 미션 기록을 비우고 시나리오 재구성
  const wkKeys = ['2026-12-21', '2026-12-22', '2026-12-23', '2026-12-24', '2026-12-25', '2026-12-26', '2026-12-27'];
  for (const uk of Object.keys(C.data.together_mission_mcheyne || {})) {
    for (const d of wkKeys) { if (C.data.together_mission_mcheyne[uk] && C.data.together_mission_mcheyne[uk][d]) await C.db.del('together_mission_mcheyne/' + uk + '/' + d); }
  }
  for (const uk of Object.keys(C.data.together_mission_prayer || {})) {
    for (const d of wkKeys) { if (C.data.together_mission_prayer[uk] && C.data.together_mission_prayer[uk][d]) await C.db.del('together_mission_prayer/' + uk + '/' + d); }
  }
  for (const id of Object.keys(C.data.together_mission_piece || {})) { const e = C.data.together_mission_piece[id]; if (e && wkKeys.indexOf(e.date) >= 0) await C.db.del('together_mission_piece/' + id); }
  for (const id of Object.keys(C.data.together_mission_thanks || {})) { const e = C.data.together_mission_thanks[id]; if (e && wkKeys.indexOf(e.date) >= 0) await C.db.del('together_mission_thanks/' + id); }
  await C.db.set('together_mission_config/participants', { [ownerKey]: true, [kimKey]: true });
  await C.db.set('together_mission_config/mcheyne', { freq: 'daily', fine: 1000 });
  await C.db.set('together_mission_config/prayer', { freq: 'daily', fine: 1000 });
  await C.db.set('together_mission_config/piece', { freq: 'daily', fine: 1000 });
  await C.db.set('together_mission_config/thanks', { freq: 'weekly', fine: 1000 });
  await C.db.set('together_mission_config/startDate', '2026-12-01');
  C.today = () => '2026-12-22';
  await C.db.set('together_mission_mcheyne/' + ownerKey + '/2026-12-21', { 0: true, 1: true, 2: true, 3: true });
  await C.db.post('together_mission_piece', { userKey: ownerKey, date: '2026-12-22', text: '오늘 묵상', link: '', linkTitle: '', createdAt: 1000 });
  await C.db.post('together_mission_thanks', { userKey: ownerKey, date: '2026-12-21', title: '감사', text: '감사합니다', createdAt: 1000 });
  const wsData = M.weeklyStatus();
  eq([wsData.weekStart, wsData.weekEnd, wsData.today], ['2026-12-21', '2026-12-27', '2026-12-22'], 'weeklyStatus 기간: 이번 주 월~일');
  eq(wsData.days, ['2026-12-21', '2026-12-22'], 'weeklyStatus 일수: 이번 주 월~화 2일');
  eq(wsData.users.map(u => u.name), ['최성영', '김임원'], 'weeklyStatus 참가자 목록');
  const wsOwner = wsData.users.find(u => u.key === ownerKey), wsKim = wsData.users.find(u => u.key === kimKey);
  eq([wsOwner.cells.mcheyne.text, wsOwner.cells.piece.text, wsOwner.cells.prayer.text, wsOwner.cells.thanks.text], ['1/2', '1/2', '0/2', 'O'], '주간 현황 셀: 성경 1/2 · 말씀 1/2 · 기도 0/2 · 감사 O');
  eq([wsKim.cells.mcheyne.text, wsKim.cells.thanks.text], ['0/2', '진행 중'], '주간 현황 셀: 미완료 0/2 · 주 1회 진행 중');
  C.ui.tab = 'home'; C.app.render();
  if (C._ignorePop) C._ignorePop = 0;
  M.openWeeklyStatusSheet();
  ok(M.sheetKey === 'weekly' && !!doc.getElementById('missionSheet'), '주간 현황 버튼 → 팝업 시트 열림(#missionSheet)');
  ok(win.history.state && win.history.state.tgModal === 'mission:weekly', '주간 현황 시트 → history.pushState(mission:weekly)');
  ok(!!doc.getElementById('weeklyStatusTbl') && !!doc.getElementById('weeklyGoAllBtn'), '주간 현황 표·전체 정산 보기 버튼');
  eq(Array.from(doc.querySelectorAll('#weeklyStatusTbl thead th')).map(t => t.textContent), ['이름', '성경', '기도', '말씀', '감사'], '주간 현황 표 헤더: 이름·성경·기도·말씀·감사');
  eq(doc.querySelectorAll('#weeklyStatusTbl tbody tr').length, 2, '주간 현황 표: 참가자 2명 행');
  has(doc.getElementById('weeklyStatusTbl').textContent, '최성영', '주간 현황 표에 참가자 이름');
  has(doc.getElementById('weeklyStatusTbl').textContent, '1/2', '주간 현황 표에 완료 일수(1/2)');
  has(doc.getElementById('weeklyStatusTbl').textContent, '진행 중', '주간 현황 표에 진행 중');
  win.history.back(); await flush(20);
  ok(!doc.getElementById('missionSheet') && M.sheetKey === null && C.ui.tab === 'home', '뒤로가기 → 주간 현황 시트만 닫힘(홈 유지)');
  if (C._ignorePop) C._ignorePop = 0;
  M.openWeeklyStatusSheet();
  has(doc.getElementById('weeklyGoAllBtn').getAttribute('onclick'), 'viewAllFromWeekly', '전체 정산 보기 버튼 → viewAllFromWeekly');
  M.viewAllFromWeekly(); await flush(12);
  eq([C.ui.tab, C.ui.mView, M.sheetKey], ['mission', 'all', null], '전체 정산 보기 → 미션 탭 전체 현황·벌금 이동');
  if (C._ignorePop) C._ignorePop = 0;

  // (8) 우하단 플로팅 홈 버튼 (#fabHome)
  has(idxHtml, 'id="fabHome"', 'index.html 플로팅 홈 버튼');
  has(idxHtml, 'aria-label="홈으로 이동"', '플로팅 홈 버튼 aria-label="홈으로 이동"');
  has(idxHtml, 'TG.app.fabHome()', '플로팅 홈 버튼 클릭 → TG.app.fabHome()');
  has(cssTxt, '#fabHome', 'styles.css 플로팅 홈 스타일');
  has(cssTxt, 'body.modal-open #fabHome, body.sheet-open #fabHome', '모달·시트 열리면 플로팅 홈 숨김');
  C.ui.tab = 'home'; C.app.render();
  eq(doc.getElementById('fabHome').style.display, 'none', '홈 탭 → 플로팅 홈 숨김');
  C.app.go('mission'); await flush(6);
  eq(doc.getElementById('fabHome').style.display, 'flex', '미션 탭 → 플로팅 홈 표시');
  C.app.go('accounting'); await flush(6);
  eq(doc.getElementById('fabHome').style.display, 'flex', '회계 탭 → 플로팅 홈 표시');
  C.app.fabHome(); await flush(8);
  eq(C.ui.tab, 'home', '플로팅 홈 클릭 → 홈으로 이동');
  eq(doc.getElementById('fabHome').style.display, 'none', '홈 이동 후 플로팅 홈 숨김');
  if (C._ignorePop) C._ignorePop = 0;

  // (9) YouTube 링크 제목: URL 정규화 · noembed 1순위 · allorigins 폴백 · 실패 placeholder
  eq(M.youtubeWatchUrl('https://www.youtube.com/live/_S-AF-ZWDEk?si=7umnXyZAJxyg-XJA'), 'https://www.youtube.com/watch?v=_S-AF-ZWDEk', 'YouTube /live/<id>?si= → watch 정규화');
  eq(M.youtubeWatchUrl('https://www.youtube.com/shorts/abc123XYZ_-?feature=share'), 'https://www.youtube.com/watch?v=abc123XYZ_-', 'YouTube /shorts/<id> → watch 정규화');
  eq(M.youtubeWatchUrl('https://www.youtube.com/embed/abc123XYZ_-'), 'https://www.youtube.com/watch?v=abc123XYZ_-', 'YouTube /embed/<id> → watch 정규화');
  eq(M.youtubeWatchUrl('https://youtu.be/abc123XYZ_-?si=xyz'), 'https://www.youtube.com/watch?v=abc123XYZ_-', 'youtu.be/<id>?si= → watch 정규화');
  eq(M.youtubeWatchUrl('https://www.youtube.com/watch?v=abc123XYZ_-&si=xyz&t=10'), 'https://www.youtube.com/watch?v=abc123XYZ_-', 'watch?v=<id>&si= → 표준 watch 정규화');
  eq(M.youtubeWatchUrl('https://blog.naver.com/x/1'), '', 'YouTube 아닌 URL → 빈 값');
  M._titleCache = {};
  const fetchLog = [];
  const origFetchMock = win.fetch;
  win.fetch = (u, opt) => { fetchLog.push(String(u)); return origFetchMock(u, opt); };
  const normLive = encodeURIComponent('https://www.youtube.com/watch?v=_S-AF-ZWDEk');
  fb.fetchMock.ext = {
    ['noembed.com/embed?url=' + normLive]: { title: '수요 기도회 라이브' },
    'api.allorigins.win': { contents: '<html><head><meta property="og:title" content="오리진 폴백 제목"></head></html>' }
  };
  eq(await M.fetchLinkTitle('https://www.youtube.com/live/_S-AF-ZWDEk?si=7umnXyZAJxyg-XJA'), '수요 기도회 라이브', 'YouTube /live URL → 정규화 watch URL로 noembed 제목 조회');
  ok(fetchLog.some(u => u.indexOf('noembed.com/embed?url=' + normLive) >= 0), 'noembed 호출 URL = 정규화된 watch URL(?si= 제거)');
  ok(!fetchLog.some(u => u.indexOf('youtube.com/oembed') >= 0), 'CORS 없는 youtube.com/oembed 호출 없음');
  M._titleCache = {};
  fb.fetchMock.ext = {
    'noembed.com': { error: 'no matching providers found' },
    'api.allorigins.win': { contents: '<html><head><meta property="og:title" content="오리진 폴백 제목"></head></html>' }
  };
  eq(await M.fetchLinkTitle('https://www.youtube.com/shorts/abc123XYZ_-'), '오리진 폴백 제목', 'YouTube shorts → noembed 실패(error) 시 allorigins 폴백');
  M._titleCache = {};
  fb.fetchMock.ext = { 'noembed.com': { error: 'no matching providers found' } };
  C.ui.tab = 'mission'; C.ui.mView = 'mine'; M.render(doc.getElementById('app'));
  M.openMission('piece');
  doc.getElementById('pieceLink').value = 'https://www.youtube.com/live/_S-AF-ZWDEk?si=7umnXyZAJxyg-XJA';
  eq(doc.getElementById('pieceLinkTitle').placeholder, M.TITLE_PH, '제목 입력칸 기본 placeholder');
  await M.runPieceTitleFetch(); await flush(6);
  eq(doc.getElementById('pieceLinkTitle').value, '', '제목 조회 실패 → 빈 값 유지(저장 막지 않음)');
  has(doc.getElementById('pieceLinkTitle').placeholder, '자동 조회 안 됨', '실패 시 placeholder "자동 조회 안 됨 · 직접 입력 가능" 안내');
  fb.fetchMock.ext = { 'noembed.com': { title: '라이브 제목 복구' } };
  M._titleCache = {};
  await M.runPieceTitleFetch(); await flush(6);
  eq(doc.getElementById('pieceLinkTitle').value, '라이브 제목 복구', '조회 성공 → 제목 입력칸 자동 채움');
  eq(doc.getElementById('pieceLinkTitle').placeholder, M.TITLE_PH, '성공 시 placeholder 원복');
  M.closeMission(true); await flush(12); if (C._ignorePop) C._ignorePop = 0;
  win.fetch = origFetchMock; fb.fetchMock.ext = {};

  /* ============ 30.5. 1225-48 → 1225-50: 교제록 포스터 통합(부서 교제록) + 부서원 칩 + 월간교제록 · 카드/서브탭 정리 ============ */
  console.log('30.5) 1225-50 부서 교제록 포스터·카드 UX · 서브탭 정리 · 월간교제록');
  {
    const TP = win.TGPoster;
    const cssP = fs.readFileSync(path.join(ROOT, 'styles.css'), 'utf8');
    const idxP = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
    const swP = fs.readFileSync(path.join(ROOT, 'sw.js'), 'utf8');
    ok(!!TP && typeof TP.open === 'function', 'TGPoster 모듈 로드(window.TGPoster.open)');
    eq(TP.DESIGNS.map(d => d[0]).join(','), 'clipboard,minimal,pastel,dark', '디자인 타입 4종');
    eq(TP.THEMES.map(t => t[0]).join(','), '노랑,하늘,연두,분홍,보라,주황', '포스터 색상 프리셋 6종');
    eq(TP.THEMES[1], ['하늘', '#C4E2F7', '#92C6EA', '#3C94D6'], '하늘 프리셋 색 세트(참고 페이지 동일)');
    eq(TP.splitNames('김하늘, 이서준\n박지우  김하늘'), ['김하늘', '이서준', '박지우'], '이름 구분(쉼표·줄바꿈·띄어쓰기·중복 제거)');
    eq(TP.mix('#000000', 0.65), '#a6a6a6', 'mix: 직접 고른 색 + 흰색 65% → --y');
    has(cssP, '.fp-pv[data-design="dark"] .fp-pill { color: #14213a;', '모던다크 날짜 뱃지 어두운 글씨색(#14213a) 대비 규칙 유지');
    has(cssP, '.fp-pv[data-design="pastel"] { background: linear-gradient(160deg,#FDF3E3,#FDE8EF 55%,#E6F0FD); }', '파스텔 그라데이션 배경');
    has(cssP, '.fp-ov [hidden] { display: none !important; }', '포스터 내부 hidden 강제 숨김');
    has(idxP, 'fellowship-poster.js?v=1225-80"></script>\n<script src="fellowship.js?v=1225-80', 'index.html: fellowship-poster.js → fellowship.js 순서 · 1225-52');
    has(idxP, 'styles.css?v=1225-80', 'index.html: styles.css?v=1225-80');
    has(swP, "var CACHE = 'together-v1225-80'", 'sw.js CACHE 1225-54');
    has(swP, "'fellowship-poster.js'", 'sw.js 프리캐시 목록에 fellowship-poster.js');
    eq(C.VERSION, '1225-80', 'core VERSION 1225-54');
    has(cssP, '@page fmportrait { size: A4 portrait; margin: 10mm; }', '월간교제록 @page A4 portrait · 여백 10mm');
    has(cssP, 'body:has(#fmSheet) .fm-toolbar, body:has(#fmSheet) .fm-noprint { display: none !important; }', '월간교제록 인쇄 시 버튼·도구 숨김');
    has(cssP, '.f-seg5 .seg-btn', '교제록 5개 서브탭 스타일');
    has(cssP, '.fp-foot', '통합 화면 하단 고정 저장 바 스타일');
    has(cssP, '.fp-chips', '통합 화면 부서원 칩 스타일');

    /* 준비: 예전 교제록 · 새 형식 교제록 · 예전 meetType 전체교제 글 · 제목=유형 글 · 임원/심방 글 */
    const meP = C.auth.me();
    await C.db.set('together_fellowship/pf_old', {
      type: 'dept', date: '2026-12-16', title: '12월 부서 교제', people: ['김임원b', '박부서원s'], place: '청년부실',
      body: '나눔 본문', author: '최성영', authorKey: meP.key, createdAt: 100
    });
    await C.db.set('together_fellowship/pf_new', {
      type: 'dept', date: '2026-12-23', title: '성탄 교제', org: '동행부', meetType: '부서별교제', deptName: '찬양부',
      speaker: '김목사', topic: '평화의 왕', design: 'dark', theme: '#3C94D6',
      names: '김임원b, 박부서원s', names2: '선가영s', cap: '단체사진 설명', people: ['김임원b', '박부서원s', '선가영s'],
      body: '은혜 시간', pray: [['김임원b', '건강'], ['', '평안']], author: '최성영', authorKey: meP.key, createdAt: 200
    });
    await C.db.set('together_fellowship/pf_legacy', {
      type: 'dept', date: '2026-12-10', title: '예전 전체교제 글', org: '동행부', meetType: '전체교제', deptName: '찬양부',
      names: '김임원b', names2: '', people: ['김임원b'], body: '예전 본문', author: '최성영', authorKey: meP.key, createdAt: 50
    });
    await C.db.set('together_fellowship/pf_dup', {
      type: 'dept', date: '2026-12-24', title: '동행부 부서별교제', org: '동행부', meetType: '부서별교제', deptName: '동행부',
      speaker: '이목사', topic: '감사', names: '김임원b', names2: '박부서원s', people: ['김임원b', '박부서원s'], place: '2층', body: '본문',
      cap: '교제 후 사진', author: '최성영', authorKey: meP.key, createdAt: 220
    });
    await C.db.set('together_fellowship/pf_off', {
      type: 'officer', date: '2026-12-21', title: '12월 임원 교제', people: ['김임원b', '박부서원s'], place: '청년부실', body: '임원 나눔', author: '최성영', authorKey: meP.key, createdAt: 150
    });
    await C.db.set('together_fellowship/pf_visit', {
      type: 'visit', date: '2026-12-18', title: '김성도 가정 심방', people: ['박부서원s'], place: '가정', body: '평안한 시간', author: '최성영', authorKey: meP.key, createdAt: 160
    });

    /* 포스터 값 ↔ 교제록 필드 — 부서 교제록은 부서별교제 고정 */
    const pe = F.posterEntry('dept', C.data.together_fellowship.pf_old, null);
    eq(pe.names, '김임원b', '예전 교제록 people(b) → 형제 명단 자동 분류');
    eq(pe.names2, '박부서원s', '예전 교제록 people(s) → 자매 명단 자동 분류');
    eq(pe.org, '동행부', '부서교록 부서 이름 기본값 = 동행부 (deptName/meetingName/org 비어 있을 때)');
    eq(pe.title, '12월 부서 교제', '제목(카드 표시) = 교제록 제목');
    eq(pe.content, '나눔 본문', '교제 내용 = 교제록 body');
    eq([pe.type, pe.deptName], ['부서별교제', '동행부'], '부서 교제록 posterEntry: 부서별교제 고정 · 부서 이름 기본 동행부');
    eq(F.posterEntry('dept', C.data.together_fellowship.pf_legacy, null).type, '부서별교제', '예전 meetType 전체교제 데이터 → 부서별교제로 자연스럽게 호환');
    eq(F.posterEntry('officer', C.data.together_fellowship.pf_off, null).type, '전체교제', '임원 교제록 포스터 유형은 기존 그대로(전체교제 기본)');
    eq(F.posterEntry('officer', null, null).org, '동행부 임원', '임원 교제록 새 포스터 기본 모임 이름 = 동행부 임원');
    eq(F.posterEntry('dept', null, null).org, '동행부', '부서 교제록 새 포스터 기본 모임 이름 = 동행부');
    const peSaved = F.posterEntry('dept', C.data.together_fellowship.pf_new, null);
    eq([peSaved.names, peSaved.names2], ['김임원b, 박부서원s', '선가영s'], '저장된 names/names2 가 있으면 그 값 우선');
    eq([peSaved.deptName, peSaved.org], ['찬양부', '찬양부'], '저장된 deptName 우선 혜환 → 부서 이름·포스터 큰 제목으로 연동');
    eq([F.posterEntry('dept', { title: 'x', meetingName: '청년부' }, null).deptName, F.posterEntry('dept', { title: 'x', meetingName: '청년부' }, null).org], ['청년부', '청년부'], 'meetingName 있으면 우선 혜환');
    eq([F.posterEntry('dept', { title: 'x' }, null).deptName, F.posterEntry('dept', { title: 'x' }, null).org], ['동행부', '동행부'], '부서 이름 비어 있으면 기본값 동행부');
    eq(F.deptAutoTitle('동행부'), '동행부 부서별교제', '제목 기본값 자동 = 부서 이름 + 부서별교제');
    eq(F.nameState('김임원b, 박부서원s', '박부서원s 선가영s'), { b: ['김임원b', '박부서원s'], s: ['선가영s'] }, '이름 합치기: 형제·자매 사이 중복 제거');

    /* 카드 메타 — 중복 문구 없이 */
    eq(F.entryXmeta(C.data.together_fellowship.pf_new), '찬양부 부서별교제 · 강사 김목사 · 말씀 평화의 왕', '카드 메타: 교제 유형·강사·말씀 주제');
    eq(F.cardXmeta(C.data.together_fellowship.pf_dup), '강사 이목사 · 말씀 감사', '카드 메타: 제목과 같은 문구(동행부 부서별교제)는 중복 제거');
    has(F.entryPrayHtml(C.data.together_fellowship.pf_new), '🙏 김임원b — 건강', '카드 기도 부탁 표시');
    F.state.dept.q = '평화의 왕'; ok(F.filtered('dept').some(e => e.id === 'pf_new'), '검색: 포스터 말씀 주제로 찾기');
    F.state.dept.q = '평안'; ok(F.filtered('dept').some(e => e.id === 'pf_new'), '검색: 기도 부탁 내용으로 찾기');
    F.state.dept.q = ''; F.refreshList('dept');
    /* 1225-50: 부서 교제록 카드 — 🖼 포스터 버튼 없이 펼치면 완성된 정적 포스터만 + 한 줄 아이콘 */
    const cardHtml = F.listHtml('dept');
    ok(cardHtml.indexOf('fp-pv-static') >= 0 && cardHtml.indexOf('fp-card-bt') < 0 && cardHtml.indexOf('🖼 포스터') < 0, '부서 교제록 카드: 완성된 포스터 미리보기 · 🖼 포스터 버튼 없음');
    ok(cardHtml.indexOf('fp-xmeta') < 0 && cardHtml.indexOf('fp-xpray') < 0 && cardHtml.indexOf('fcard-meta') < 0 && cardHtml.indexOf('fcard-body') < 0, '카드 펼침에 중복 텍스트 메타·본문 없음(포스터만)');
    ok(cardHtml.indexOf('fPosterImg_pf_new') >= 0 && cardHtml.indexOf('fCardPoster_pf_new') >= 0 && cardHtml.indexOf('fcard-acts-single') >= 0 && cardHtml.indexOf('TG.fellowship.saveCardPoster') >= 0, '카드 펼침: 이미지 저장 버튼 · 한 줄 아이콘 줄');
    ok(cardHtml.indexOf("TG.fellowship.startEdit('dept','pf_new')") >= 0 && cardHtml.indexOf('data-eg-ref="fellowship:pf_new"') >= 0 && cardHtml.indexOf('>수정하기</button>') >= 0, '1225-74: 카드 수정하기 → 잠금 후 통합 수정 화면');
    has(cardHtml, 'data-static="1"', '카드 속 포스터는 정적 포스터 DOM');
    const stNew = F.deptCardDetailHtml(C.data.together_fellowship.pf_new, { canEdit: true, officer: true });
    has(stNew, '찬양부 부서별교제', '카드 포스터: 저장된 부서 이름 부서별교제');
    has(stNew, '강사 김목사', '카드 포스터: 강사');
    has(stNew, '평화의 왕', '카드 포스터: 말씀 주제');
    has(stNew, '은혜 시간', '카드 포스터: 교제 내용');
    has(stNew, '건강', '카드 포스터: 기도 부탁');
    has(stNew, '총 3명', '카드 포스터: 참석 인원');
    has(stNew, 'data-design="dark"', '카드 포스터: 저장된 디자인 dark');
    has(stNew, '--am: #3C94D6', '카드 포스터: 저장된 색 하늘');
    ok(stNew.indexOf('fpPOrg') < 0 && stNew.indexOf('id="fpPoster"') < 0, '카드 정적 포스터는 모달 포스터 id 와 겹치지 않음');
    const dupStart = cardHtml.indexOf('data-id="pf_dup"');
    const dupEnd = cardHtml.indexOf('data-id="', dupStart + 10);
    const dupCard = cardHtml.slice(dupStart, dupEnd < 0 ? undefined : dupEnd);
    ok(dupCard.indexOf('강사 이목사') >= 0 && dupCard.indexOf('fp-topic">감사') >= 0, '카드 포스터에 강사·말씀 주제 반영');
    has(cssP, '.fcard-acts-single .entry-acts { flex: 1 1 auto; display: flex; flex-wrap: nowrap;', '카드 아이콘 줄 한 줄(nowrap) 스타일');

    const setI = (id, v) => { const e = doc.getElementById(id); e.value = v; e.dispatchEvent(new win.Event('input', { bubbles: true })); };
    const clickE = (e) => { e.dispatchEvent(new win.MouseEvent('click', { bubbles: true })); };
    const sleepMs = (ms) => new Promise(r => setTimeout(r, ms));
    const closeFp = async () => { const b = doc.getElementById('fpClose'); if (b) b.click(); await flush(12); await sleepMs(20); await flush(4); if (C._ignorePop) C._ignorePop = 0; };
    if (C._ignorePop) C._ignorePop = 0;

    /* ---------- 통합 화면 ①: 부서 교제록 + 새 기록 → 단일 포스터 화면 바로 열림 ---------- */
    C.ui.tab = 'fellowship'; C.ui.fellowshipType = 'dept'; F.render(doc.getElementById('app'));
    await openNew63('dept'); await flush(4);
    ok(!!doc.querySelector('.fp-ov') && !!doc.getElementById('fpPoster'), '+ 새 기록 → 통합 포스터 화면 바로 열림');
    ok(!doc.querySelector('#modalRoot .modal-box'), '+ 새 기록 → 기존 폼 모달 없음(단일 화면)');
    ok(!doc.getElementById('fPeopleBox') && !doc.getElementById('fTitle'), '통합 화면에 옛 폼 필드(fPeopleBox·fTitle) 없음');
    eq(C.topLayer() && C.topLayer().id, 'fposter', '통합 화면 레이어 fposter — 뒤로가기면 화면만 닫힘');
    ok(!doc.querySelector('.fp-type') && !doc.querySelector('.fp-seg-btn[data-val="전체교제"]') && !doc.querySelector('.fp-seg-btn[data-val="부서별교제"]'), '전체교제/부서별교제 선택 버튼 없음(부서별교제 고정)');
    eq(doc.getElementById('fpPKind').textContent, '동행부 부서별교제', '부서별교제 고정 · 부서 이름 기본 동행부');
    ok(!doc.getElementById('fpDeptName') && !doc.getElementById('fpDeptW'), '통합 화면: 별도 부서 이름 입력칸 없음');
    eq(doc.getElementById('fpOrg').value, '동행부', '부서 이름 기본값 = 동행부');
    eq(doc.getElementById('fpOrg').closest('.fp-l').querySelector('.fp-lt').textContent, '부서 이름', '입력칸 라벨 = 부서 이름 (모임 이름 → 부서 이름)');
    eq(doc.getElementById('fpPOrg').textContent, '동행부', '포스터 큰 제목 = 부서 이름(동행부)');
    ok(!doc.getElementById('fpTitle') && !doc.getElementById('fpPlace') && !doc.getElementById('fpOffBox') && !doc.getElementById('fpGrpRecord'), '1225-62: 통합 화면에 제목(카드 표시)·장소 입력칸·포스터 미반영 박스 없음');
    eq(doc.querySelectorAll('#fpDate').length, 1, '날짜 칸은 1개(중복 없음)');
    eq(doc.querySelectorAll('#fpContent').length, 1, '교제 내용 1칸(중복 없음)');
    eq(doc.querySelectorAll('#fpNames').length + doc.querySelectorAll('#fpNames2').length, 2, '참석자 1섹션(형제·자매 2칸)');
    eq(doc.querySelectorAll('.fp-fs .fp-fst').length, 7, '섹션 7개(모임 정보·디자인·색상·참석자·단체사진·교제 내용·기도 부탁) — 중복 섹션 없음');
    const chipEls = Array.from(doc.querySelectorAll('#fpChips .fp-chip'));
    eq(chipEls.map(b => b.getAttribute('data-p')), ['박부서원s', '김임원b', '이지각b'], '부서원 칩 = 활성 부서원(order 순, 장기결석 제외)');
    ok(!!doc.getElementById('fpChipAll') && !!doc.getElementById('fpChipNone'), '칩 전체 선택/해제 버튼');
    ok(!!doc.querySelector('.fp-foot #fpSaveImg') && !!doc.querySelector('.fp-foot #fpDbSave'), '하단 고정 바: 포스터 이미지로 저장 + 💾 저장');
    eq(doc.getElementById('fpDbSave').textContent, '💾 저장', '저장 버튼 라벨 = 💾 저장');
    eq(doc.getElementById('fpSaveImg').textContent, '포스터 이미지로 저장', '이미지 저장 버튼 라벨');

    /* ---------- 참석자: 부서원 칩 ↔ 형제/자매 명단 양방향 실시간 연동 ---------- */
    clickE(chipEls[1]); await flush(2); /* 김임원b */
    eq(doc.getElementById('fpNames').value, '김임원b', '칩 탭(형제) → 형제 명단에 추가');
    eq(doc.getElementById('fpNames2').value, '', '자매 명단은 그대로');
    eq(doc.getElementById('fpPL1').textContent, '형제 : 김임원b', '포스터 미리보기 형제 반영');
    eq(doc.getElementById('fpPN').textContent, '총 1명', '칩 탭 → 총 인원 1명');
    eq(doc.getElementById('fpCnt').textContent, '1명', '참석자 칸 인원 1명');
    ok(chipEls[1].classList.contains('on') && chipEls[1].getAttribute('aria-pressed') === 'true', '칩 선택 표시 on·aria-pressed');
    eq(doc.getElementById('fpChipCount').textContent, '1명 선택', '칩 도구 인원 표시');
    clickE(chipEls[0]); await flush(2); /* 박부서원s */
    eq(doc.getElementById('fpNames2').value, '박부서원s', '칩 탭(자매) → 자매 명단에 추가');
    eq(doc.getElementById('fpPL2').textContent, '자매 : 박부서원s', '포스터 미리보기 자매 반영');
    eq(doc.getElementById('fpPN').textContent, '총 2명', '칩 2명 → 총 인원 2명');
    clickE(chipEls[1]); await flush(2); /* 김임원b 해제 */
    eq(doc.getElementById('fpNames').value, '', '칩 다시 탭 → 형제 명단에서 제거');
    ok(!chipEls[1].classList.contains('on') && chipEls[1].getAttribute('aria-pressed') === 'false', '칩 해제 표시 off');
    eq(doc.getElementById('fpPN').textContent, '총 1명', '칩 해제 → 총 인원 즉시 반영');
    /* 손님(외부인) 이름 직접 입력 → 미리보기·총 인원·칩 동기화 */
    setI('fpNames2', '박부서원s, 이유진s'); await flush(2);
    eq(doc.getElementById('fpPL2').textContent, '자매 : 박부서원s, 이유진s', '외부인 직접 입력 → 미리보기 반영');
    eq(doc.getElementById('fpPN').textContent, '총 2명', '외부인 포함 총 2명');
    ok(chipEls[0].classList.contains('on'), '명단에 입력한 부서원 이름 → 칩 자동 선택(on)');
    /* 형제·자매에 같은 이름이 겹치면 한 번만 */
    setI('fpNames', '박부서원s, 외부인'); await flush(2);
    eq(doc.getElementById('fpPL1').textContent, '형제 : 박부서원s, 외부인', '형제 칸에 박부서원s 입력 → 형제로 표시');
    eq(doc.getElementById('fpPL2').textContent, '자매 : 이유진s', '자매 칸과 겹치는 박부서원s는 중복 제거');
    eq(doc.getElementById('fpPN').textContent, '총 3명', '중복 제거 후 총 3명');
    /* 명단에서 이름 삭제 → 칩 해제·인원 감소 */
    setI('fpNames', '외부인'); setI('fpNames2', '이유진s'); await flush(2);
    ok(!chipEls[0].classList.contains('on'), '명단에서 박부서원s 삭제 → 칩 해제');
    eq(doc.getElementById('fpPN').textContent, '총 2명', '삭제 후 총 2명(외부인·이유진s)');
    /* 전체 선택/전체 해제: 부서원만 넣고 빼며 손님 이름은 유지 */
    clickE(doc.getElementById('fpChipAll')); await flush(2);
    eq(doc.getElementById('fpNames').value, '외부인, 김임원b, 이지각b', '전체 선택 → 부서원(형제) 추가 · 손님 이름 유지');
    eq(doc.getElementById('fpNames2').value, '이유진s, 박부서원s', '전체 선택 → 부서원(자매) 추가');
    eq(doc.getElementById('fpPN').textContent, '총 5명', '전체 선택 후 총 5명');
    clickE(doc.getElementById('fpChipNone')); await flush(2);
    eq([doc.getElementById('fpNames').value, doc.getElementById('fpNames2').value], ['외부인', '이유진s'], '전체 해제 → 부서원만 빼고 손님 이름 유지');
    ok(chipEls.every(b => !b.classList.contains('on')), '전체 해제 → 모든 칩 해제');

    /* ---------- 통합 화면에서 새 기록 저장 (제목 자동 · people/names/names2 일치) ---------- */
    setI('fpDate', '2026-12-27'); setI('fpOrg', '동행부');
    setI('fpSpeaker', '이목사'); setI('fpTopic', '감사함으로'); setI('fpContent', '폰 통합 화면에서 적은 내용');
    setI('fpNames', '외부인'); setI('fpNames2', '이유진s'); await flush(1);
    clickE(chipEls[1]); await flush(1); /* 김임원b 형제 칩 선택 */
    setI('fpCap', '단체사진 설명'); await flush(1);
    clickE(doc.querySelector('.fp-design .fp-seg-btn[data-val="pastel"]')); await flush(1);
    clickE(doc.querySelector('.fp-swbtn[aria-label="하늘"]')); await flush(1);
    ok(!doc.getElementById('fpTitle') && !doc.getElementById('fpPlace'), '1225-62: 제목·장소 입력칸 제거');
    ok(!doc.getElementById('fpPWord').hidden && doc.getElementById('fpPSpk').textContent === '강사 이목사' && doc.getElementById('fpPTopic').textContent === '감사함으로', '강사·말씀 주제 → 미리보기 오늘의 말씀 반영');
    eq(doc.getElementById('fpNames').value, '외부인, 김임원b', '손님+칩 선택 형제 명단');
    clickE(doc.getElementById('fpAddPray')); await flush(1);
    eq(doc.querySelectorAll('.fp-pr').length, 2, '통합 화면 + 기도 부탁 추가 → 행 2개');
    const praw = doc.querySelectorAll('.fp-pr');
    const pn0 = praw[0].querySelector('.fp-pn'), pq0 = praw[0].querySelector('.fp-pq');
    pn0.value = '김임원b'; pn0.dispatchEvent(new win.Event('input', { bubbles: true }));
    pq0.value = '아이들 건강'; pq0.dispatchEvent(new win.Event('input', { bubbles: true })); await flush(1);
    eq(doc.querySelectorAll('#fpPPrayList li')[0].textContent, '김임원b — 아이들 건강', '기도 부탁 미리보기 반영');
    clickE(praw[1].querySelector('.fp-prdel')); await flush(1);
    eq(doc.querySelectorAll('.fp-pr').length, 1, '기도 부탁 행 삭제');
    doc.getElementById('fpDbSave').onclick(); await flush(30); await sleepMs(30); await flush(20);
    const recNew = Object.entries(fb.db.together_fellowship).find(([, v]) => v.body === '폰 통합 화면에서 적은 내용');
    ok(!!recNew, '통합 화면에서 새 부서 교제록 저장');
    const rn = recNew ? recNew[1] : {};
    eq([rn.type, rn.meetType, rn.deptName, rn.org, rn.title], ['dept', '부서별교제', '동행부', '동행부', '동행부 부서별교제'], '저장: 부서별교제·부서 이름(한 칸)·제목 자동(부서 이름 + 부서별교제)');
    eq(rn.meetingName, '동행부', '저장: 부서 이름 하나가 meetingName 한에도 같이 연동');
    eq([rn.date, rn.place, rn.speaker, rn.topic], ['2026-12-27', '', '이목사', '감사함으로'], '저장: 날짜·장소(미연결 빈값)·강사·말씀 주제');
    eq([rn.names, rn.names2, rn.people], ['외부인, 김임원b', '이유진s', ['외부인', '김임원b', '이유진s']], '저장: names·names2·people 서로 일치');
    eq([rn.design, rn.theme, rn.cap, rn.body], ['pastel', '#3C94D6', '단체사진 설명', '폰 통합 화면에서 적은 내용'], '저장: 디자인·색상·사진 설명·교제 내용');
    eq(rn.pray, [['김임원b', '아이들 건강']], '저장: 기도 부탁');
    ok(rn.authorKey === meP.key && rn.createdAt > 0 && rn.photo === undefined && JSON.stringify(rn).indexOf('data:image') < 0, '저장: 작성자 기록 · 사진(base64) 미저장');
    ok(!doc.querySelector('.fp-ov') && C.topLayer() === null, '저장 후 통합 화면 닫힘 · 레이어 해제');
    await flush(6);
    F.render(doc.getElementById('app'));
    const listNow = F.listHtml('dept');
    const newCard = listNow.slice(listNow.indexOf('data-id="' + recNew[0] + '"'));
    ok(newCard.indexOf('동행부 부서별교제') >= 0 && newCard.indexOf('강사 이목사') >= 0 && newCard.indexOf('감사함으로') >= 0 && newCard.indexOf('총 3명') >= 0 && newCard.indexOf('아이들 건강') >= 0 && newCard.indexOf('data-design="pastel"') >= 0, '저장 직후 카드 정적 포스터: 제목·강사·말씀·기도·인원·디자인 반영');
    ok(newCard.indexOf('fp-card-bt') < 0 && newCard.indexOf('fcard-meta') < 0, '저장 직후 카드에도 포스터 버튼·중복 메타 없음');

    /* ---------- 통합 화면 ②: 기존 카드 ✏️ 수정 → 같은 통합 화면 · 저장값 복원 ---------- */
    F.openForm('dept', 'pf_new'); await flush(4);
    ok(!!doc.querySelector('.fp-ov') && !doc.querySelector('#modalRoot .modal-box'), '기존 카드 ✏️ 수정 → 같은 통합 화면');
    ok(!doc.getElementById('fpTitle') && !doc.getElementById('fpPlace'), '1225-62: 수정 화면에도 제목·장소 입력칸 없음');
    eq(doc.getElementById('fpOrg').value, '찬양부', '수정: 부서 이름(deptName 우선 우호환) 복원');
    eq(doc.getElementById('fpPKind').textContent, '찬양부 부서별교제', '수정: 저장된 부서 이름 유지');
    eq(doc.getElementById('fpPOrg').textContent, '찬양부', '수정: 포스터 큰 제목도 부서 이름 그대로');
    eq(doc.getElementById('fpPDate').textContent, '26.12.23 (수)', '수정: 날짜 pill 복원');
    eq([doc.getElementById('fpNames').value, doc.getElementById('fpNames2').value], ['김임원b, 박부서원s', '선가영s'], '수정: 형제·자매 명단 복원');
    ok(doc.querySelector('#fpChips [data-p="김임원b"]').classList.contains('on') && doc.querySelector('#fpChips [data-p="박부서원s"]').classList.contains('on'), '수정: 부서원 칩 선택 상태 복원');
    ok(!doc.querySelector('#fpChips [data-p="이지각b"]').classList.contains('on'), '수정: 명단에 없는 부서원 칩은 해제');
    eq(doc.getElementById('fpPoster').getAttribute('data-design'), 'dark', '수정: 저장 디자인 dark 복원');
    eq(doc.getElementById('fpPoster').style.getPropertyValue('--am'), '#3C94D6', '수정: 저장 색상 하늘 복원');
    eq(doc.querySelectorAll('#fpPPrayList li').length, 2, '수정: 기도 부탁 2줄 복원');
    eq(doc.getElementById('fpSpeaker').value, '김목사', '수정: 강사 복원');
    eq(doc.getElementById('fpTopic').value, '평화의 왕', '수정: 말씀 주제 복원');
    eq(doc.getElementById('fpCap').value, '단체사진 설명', '수정: 사진 설명 복원');
    ok(doc.getElementById('fpDbSave').textContent === '수정 완료' && doc.getElementById('fpClose').textContent === '취소' && !doc.getElementById('fpSaveImg').closest('.fp-pvcol'), '1225-74: 수정 모드 — 수정 완료/취소 버튼이 하단·상단에 표시');
    /* 칩 해제 후 저장 → people/names/names2/카드 즉시 갱신 */
    clickE(doc.querySelector('#fpChips [data-p="박부서원s"]')); await flush(1);
    doc.getElementById('fpDbSave').onclick(); await flush(30); await sleepMs(30); await flush(20);
    const svNew = fb.db.together_fellowship.pf_new;
    eq(svNew.title, '찬양부 부서별교제', '1225-62: 수정 저장: 미연결 → 기본 제목(부서 이름 + 부서별교제)');
    eq([svNew.names, svNew.names2, svNew.people], ['김임원b', '선가영s', ['김임원b', '선가영s']], '수정 저장: 칩 해제 → names/names2/people 일치 (박부서원s 빠짐)');
    eq([svNew.org, svNew.deptName, svNew.meetType, svNew.speaker, svNew.topic], ['찬양부', '찬양부', '부서별교제', '김목사', '평화의 왕'], '수정 저장: 부서 이름(단일 입력)이 org·deptName 에 함께 저장 · 나머지 필드 유지');
    ok(!doc.querySelector('.fp-ov') && C.topLayer() === null, '수정 저장 후 통합 화면 닫힘');

    /* ---------- 예전 데이터 호환 · 예전 카드 🖼 포스터 → 통합 화면 ---------- */
    F.openPoster('pf_legacy'); await flush(4);
    ok(!!doc.querySelector('.fp-ov') && doc.getElementById('fpPKind').textContent === '찬양부 부서별교제' && doc.getElementById('fpPDate').textContent === '26.12.10 (목)', '예전 전체교제 데이터 → 오류 없이 부서별교제로 호환');
    ok(!doc.querySelector('.fp-seg-btn[data-val="전체교제"]'), '예전 데이터를 열어도 전체교제 선택 버튼 없음');
    await closeFp();
    F.openPoster('pf_old'); await flush(4);
    ok(!!doc.querySelector('.fp-ov') && doc.getElementById('fpPKind').textContent === '동행부 부서별교제', '예전 교제록 카드 🖼 포스터 → 통합 화면(부서별교제 고정)');
    eq(doc.getElementById('fpPL1').textContent, '형제 : 김임원b', '예전 교제록 people(b) → 형제 명단');
    eq(doc.getElementById('fpPL2').textContent, '자매 : 박부서원s', '예전 교제록 people(s) → 자매 명단');
    eq(doc.getElementById('fpPN').textContent, '총 2명', '예전 교제록 총 2명');
    eq(doc.getElementById('fpPContentText').textContent, '나눔 본문', '예전 교제록 본문(body) 표시');
    ok(doc.getElementById('fpPWord').hidden && doc.getElementById('fpPPhoto').hidden && doc.getElementById('fpPPray').hidden, '값 없는 섹션(말씀·사진·기도 부탁) 숨김');
    eq(doc.querySelector('.fp-design .fp-seg-btn[aria-checked="true"]').getAttribute('data-val'), 'clipboard', '기본 디자인 = 클립보드');
    eq(doc.querySelector('.fp-swbtn[aria-checked="true"]').getAttribute('aria-label'), '노랑', '기본 색상 = 노랑');
    ok(doc.querySelectorAll('#fpRoster option').length >= 2, '기도 부탁 이름 datalist 자동완성(부서원)');
    ok(!!doc.getElementById('fpPhoto') && doc.getElementById('fpPhoto').type === 'file' && doc.getElementById('fpPhoto').multiple && doc.getElementById('fpPhoto').accept === 'image/*', '단체사진 파일 입력(이미지·여러 장, 최대 4장)');
    ok(!!doc.getElementById('fpColor') && doc.getElementById('fpColor').type === 'color', '색상 직접 고르기 input[type=color]');
    await closeFp();

    /* ---------- 임원·심방 교제록은 기존 흐름 그대로 ---------- */
    await openNew63('officer'); await flush(4);
    ok(!!doc.querySelector('#modalRoot .modal-box') && !doc.querySelector('.fp-ov') && !!doc.getElementById('fPeopleBox'), '임원 교제록은 기존 작성 폼 모달 유지');
    C.closeModal(); await flush(6); if (C._ignorePop) C._ignorePop = 0;
    /* 1225-53: 포스터는 부서교제록(dept) 전용 — 임원교제·심방교제에서는 포스터 화면이 열리지 않는다 */
    F.openPoster('pf_off'); await flush(4);
    ok(!doc.querySelector('.fp-ov') && !doc.getElementById('fpPoster'), '임원 교제록: 포스터 화면 열리지 않음(부서교제록 전용)');
    has(doc.getElementById('toastRoot').textContent, '부서교제록에서만', '임원 교제록 포스터 → 부서교제록 전용 안내');
    F.openPoster('pf_visit'); await flush(4);
    ok(!doc.querySelector('.fp-ov') && !doc.getElementById('fpPoster'), '심방 교제록: 포스터 화면 열리지 않음(부서교제록 전용)');
    has(doc.getElementById('toastRoot').textContent, '부서교제록에서만', '심방 교제록 포스터 → 부서교제록 전용 안내');

    /* ---------- 일반 부서원: 부서 교제록 통합 화면·월간교제록 열람 전용 ---------- */
    Auth._doLogout(); await Auth.login('park', 'zzzz', true);
    F.openPoster('pf_new'); await flush(4);
    ok(!!doc.querySelector('.fp-ov'), '일반 부서원도 부서 교제록 통합 화면 열기 가능');
    ok(!doc.getElementById('fpDbSave') && !!doc.querySelector('.fp-rohint'), '일반 부서원 → 💾 저장 버튼 없음(보기 전용 안내)');
    ok(!!doc.getElementById('fpSaveImg'), '보기 전용에서도 포스터 이미지 저장 버튼 있음');
    await closeFp();
    C.ui.tab = 'fellowship'; C.ui.fellowshipType = 'monthly'; F.setMonthlyYm('2026-10'); await flush(2); F.render(doc.getElementById('app'));
    ok(!!doc.getElementById('fmSheet') && !doc.getElementById('fmSave') && !!doc.getElementById('fmRo') && !doc.getElementById('fmReload'), '부서원: 월간교제록 열람 전용(저장·다시 불러오기 버튼 없음)');
    ok(doc.getElementById('fmPrevDept').disabled === true && doc.getElementById('fmPrevVisit').disabled === true && doc.getElementById('fmCurDept').disabled === true && doc.getElementById('fmCurVisit').disabled === true && doc.getElementById('fmCurOfficer').disabled === true && doc.querySelector('.fm-note-in').disabled === true, '부서원: 월간교제록 5개 입력칸·특이사항 비활성');
    Auth._doLogout(); await Auth.login('choe', '5678', true);

    /* ---------- 월간교제록: 일정 옆 탭 · 전월/당월 자동 집계 · 주차 달력 · 저장/복원 ---------- */
    await C.db.set('together_fellowship/fm_sep_dept', { type: 'dept', date: '2026-09-12', title: '생활교제', people: ['김임원b'], body: '식사하고 나눔', createdAt: 10 });
    await C.db.set('together_fellowship/fm_sep_dept2', { type: 'dept', date: '2026-09-26', title: '주제교제', topic: '한 해를 돌아보며', people: ['김임원b'], body: '', createdAt: 11 });
    await C.db.set('together_fellowship/fm_sep_visit', { type: 'visit', date: '2026-09-05', title: '가정 심방', people: ['박부서원s'], body: '', createdAt: 12 });
    await C.db.set('together_fellowship/fm_oct_dept', { type: 'dept', date: '2026-10-10', title: '주제교제', topic: '나에게 27년은 어떤 한 해가 되길 원하는가?', people: ['김임원b'], body: '', createdAt: 13 });
    await C.db.set('together_fellowship/fm_oct_visit', { type: 'visit', date: '2026-10-17', title: '심방', people: ['박부서원s', '이지각b'], body: '', createdAt: 14 });
    await C.db.set('together_fellowship/fm_oct_off', { type: 'officer', date: '2026-10-06', title: '10월 임원 교제', people: ['김임원b'], body: '', createdAt: 15 });
    await C.db.set('together_events/fm_ev1', { title: '10월 동행부 기도회', typeId: 'together', start: '2026-10-15', end: '', place: '청년부실', author: '최성영', createdAt: 20 });
    await C.db.set('together_events/fm_ev2', { title: '10월 임원교제', typeId: 'together', start: '2026-10-20', end: '', place: '', author: '최성영', createdAt: 21 });
    await C.db.set('together_events/fm_ev3', { title: '교회 전체 행사', typeId: 'church', start: '2026-10-11', end: '', place: '', author: '최성영', createdAt: 22 });
    /* 1225-50: 동행부 태그 + '심방' 단어 일정(제목·내용) · 같은 날짜·제목 심방 교제록과 중복 · 지난 달(9월) 심방 일정 */
    await C.db.set('together_events/fm_ev4', { title: '부서심방', typeId: 'together', start: '2026-10-24', end: '', place: '', author: '최성영', createdAt: 23 });
    await C.db.set('together_events/fm_ev5', { title: '가정 방문', note: '이지각b 심방', typeId: 'together', start: '2026-10-31', end: '', place: '', author: '최성영', createdAt: 24 });
    await C.db.set('together_events/fm_ev6', { title: '교회 심방', typeId: 'church', start: '2026-10-28', end: '', place: '', author: '최성영', createdAt: 25 });
    await C.db.set('together_events/fm_ev7', { title: '부서심방', typeId: 'together', start: '2026-10-17', end: '', place: '', author: '최성영', createdAt: 26 });
    await C.db.set('together_events/fm_ev8', { title: '9월 부서심방', typeId: 'together', start: '2026-09-19', end: '', place: '', author: '최성영', createdAt: 27 });

    C.ui.tab = 'fellowship'; C.ui.fellowshipType = 'monthly'; F.setMonthlyYm('2026-10'); await flush(2); F.render(doc.getElementById('app')); await flush(2);
    ok(!!doc.getElementById('fmCard') && !!doc.getElementById('fmSheet'), '월간교제록 탭 → 월간 정리 화면 렌더');
    eq(doc.querySelector('.f-seg .seg-btn.active').getAttribute('data-ft'), 'monthly', '서브탭 활성 = monthly');
    eq(Array.from(doc.querySelectorAll('.f-seg .seg-btn')).map(b => b.getAttribute('data-ft')).join(','), 'events,dept,officer,visit,monthly', '서브탭 순서: 일정 | 부서교제 | 임원교제 | 심방교제 | 월간교제(맨 마지막)');
    eq(doc.getElementById('fmYm').textContent, '2026년 10월', '월 표시 2026년 10월');
    ok(!!doc.getElementById('fmPrev') && !!doc.getElementById('fmNext') && !!doc.getElementById('fmPrint') && !!doc.getElementById('fmEditBtn') && !doc.getElementById('fmSave'), '월 이동 ◀▶ + 인쇄/PDF 저장 + 수정하기 버튼(기본 읽기 전용)');
    ok(doc.getElementById('fmPrevDept').disabled === true && doc.querySelector('.fm-note-in').disabled === true, '1225-74: 월간교제록 기본 읽기 전용(입력칸 비활성)');
    await F.startMonthlyEdit(); await flush(4);
    ok(!!doc.getElementById('fmSave') && doc.getElementById('fmSave').textContent === '수정 완료' && !!doc.getElementById('fmCancel') && doc.getElementById('fmPrevDept').disabled === false && doc.querySelector('.fm-note-in').disabled === false, '1225-74: 수정하기 → 전체 입력칸 잠금 해제 + 수정 완료/취소');
    /* 1225-50: 맨 위 제목 — 파란 배지 엔동행부 하나 + 회색 바 「N월 교제/심방 월간 정리」(동행부 중복 제거) */
    eq(doc.getElementById('fmBadge').textContent, '동행부', '상단 파란 배지 = 동행부 하나');
    eq(doc.getElementById('fmTitlebar').textContent, '10월 교제/심방 월간 정리', '상단 회색 바 제목 = 10월 교제/심방 월간 정리 (동행부 중복 없이 월 표기)');
    ok(doc.getElementById('fmTitlebar').textContent.indexOf('동행부') < 0, '제목 바에 동행부 중복 없음');
    has(doc.getElementById('fmSheet').textContent, '○ 지난 달 내용(교제 및 심방 내용)', '지난 달 섹션 제목');
    has(doc.getElementById('fmSheet').textContent, '○ 이번 달 내용 및 계획(교제 내용 및 심방, 임원교제 계획 수립)', '이번 달 섹션 제목');
    has(doc.getElementById('fmSheet').textContent, '○ 10월 일정', '10월 일정 섹션 제목');
    has(doc.getElementById('fmSheet').textContent, '○ 특이사항 및 건의사항', '특이사항 섹션 제목');

    const md = F.monthlyData('2026-10');
    eq(md.prevYm, '2026-09', '전월 = 2026-09');
    eq(md.prevDeptLines, [], '1225-61: 일정 미연동 부서교제록은 월간 제외 — 9월 부서교제 일정 없음 → 빈 목록');
    eq(md.curDeptLines, [], '1225-61: 일정 미연동 부서교제록은 월간 제외 — 10월 부서교제 일정 없음 → 빈 목록');
    ok(!doc.getElementById('fmPrevDeptAuto') && !doc.getElementById('fmCurDeptAuto') && !doc.getElementById('fmPrevVisitAuto') && !doc.getElementById('fmCurVisitAuto') && !doc.getElementById('fmCurOfficerAuto'), '1225-51: 읽기 전용 자동 목록 DOM 없음(단일 textarea)');
    eq([doc.getElementById('fmPrevDept').tagName, doc.getElementById('fmPrevDept').className], ['TEXTAREA', 'fm-ta'], '지난 달 부서교제 = 수정 가능한 textarea(fm-ta)');
    eq([doc.getElementById('fmCurDept').tagName, doc.getElementById('fmCurDept').className], ['TEXTAREA', 'fm-ta'], '이번 달 부서교제 = 수정 가능한 textarea(fm-ta)');
    eq([doc.getElementById('fmPrevVisit').className, doc.getElementById('fmCurVisit').className, doc.getElementById('fmCurOfficer').className], ['fm-ta', 'fm-ta', 'fm-ta'], '1225-51: 부서심방(전월·당월)·임원교제도 같은 textarea(fm-ta)');
    eq(doc.getElementById('fmPrevDept').value, '', '1225-61: 일정 미연동 부서교제록은 월간 textarea에도 미포함');
    eq(doc.getElementById('fmCurDept').value, '', '1225-61: 일정 미연동 부서교제록은 월간 textarea에도 미포함');
    eq([md.prevVisitCount, md.prevVisitLines], [1, ['9/19 (토) 9월 부서심방']], '1225-61: 전월 부서심방 = 달력 심방 일정만(미연동 심방 기록 9/5 제외)');
    eq([md.curVisitCount, md.curVisitLines], [3, ['10/17 (토) 부서심방', '10/24 (토) 부서심방', '10/31 (토) 가정 방문']], '1225-61: 이번 달 부서심방 = 달력 심방 일정만(미연동 심방 기록의 이름 제외)');
    eq(md.curOfficerLines, ['10/20 (화) 10월 임원교제'], '1225-61 정정: 이번 달 임원교제 계획 = 달력의 임원교제 일정만 (임원교제록 기록은 끌어오지 않음)');
    ok(md.days['2026-10-15'] && md.days['2026-10-15'][0].kind === 'event' && md.days['2026-10-15'][0].text === '10월 동행부 기도회', '달력: 동행부 일정 표시');
    ok(!md.days['2026-10-11'], '달력: 동행부 외(교회) 일정은 표시하지 않음');
    ok(!md.days['2026-10-28'], '달력: 교회 분류의 심방 일정은 표시하지 않음(동행부 태그만)');
    ok(md.days['2026-10-20'][0].kind === 'officer' && md.days['2026-10-20'][0].text === '임원교제', '달력: 임원교제 일정(파랑)');
    ok(!md.days['2026-10-06'], '1225-61 정정: 달력 — 임원교제록만 있는 날짜(10/6)는 월간 달력 칸에 표시하지 않음(달력 일정만)');
    ok(md.days['2026-10-17'].length === 1 && md.days['2026-10-17'][0].kind === 'visit' && md.days['2026-10-17'][0].text === '부서심방', '1225-61: 달력: 미연동 심방 기록은 빼고 달력 일정만(부서심방)');
    ok(md.days['2026-10-24'] && md.days['2026-10-24'][0].kind === 'visit' && md.days['2026-10-24'][0].text === '부서심방', '달력: 동행부 태그 + 제목에 심방 단어 → 부서심방(visit 빨강)');
    ok(md.days['2026-10-31'] && md.days['2026-10-31'][0].kind === 'visit' && md.days['2026-10-31'][0].text === '가정 방문', '달력: 동행부 태그 + 내용(note)에 심방 단어 → 부서심방(visit 빨강)');
    ok(!md.days['2026-10-10'], '1225-61: 일정 미연동 부서교제록은 월간 달력에도 표시하지 않음');
    eq(md.weeks.map(w => w.label), ['1주차', '2주차', '3주차', '4주차', '5주차'], '2026-10 주차 5행(1~5주차)');
    ok(md.weeks.every(w => w.cells.length === 7), '각 주차 7칸(일~토)');
    eq(md.weeks[0].cells.map(c => c.day), ['', '', '', '', 1, 2, 3], '1주차: 10/1(목)부터 · 달 시작 전 칸은 빈칸');
    eq(md.weeks[4].cells.map(c => c.day), [25, 26, 27, 28, 29, 30, 31], '5주차: 25~31일');
    eq(md.weeks[4].cells[6].date, '2026-10-31', '토요일 칸 날짜 2026-10-31');
    eq(Array.from(doc.querySelectorAll('#fmCal thead th')).map(th => th.textContent).join(','), '주차,일,월,화,수,목,금,토', '달력 헤더: 주차 | 일 월 화 수 목 금 토');
    eq(doc.querySelectorAll('#fmCal tbody tr').length, 5, '달력 행 5개(5주차)');
    has(doc.getElementById('fmPrevVisit').value, '- 9/19 (토) 9월 부서심방', '지난 달 부서심방 textarea 자동 줄: 날짜 + 제목');
    has(doc.getElementById('fmCurVisitSub').textContent, '2) 부서심방 계획: 3회 계획(심방 일정 표시)', '부서심방 계획 개수 표시(3회 계획 · 집계와 일치)');
    has(doc.getElementById('fmPrevVisitSub').textContent, '2) 부서심방: 1회 진행', '지난 달 부서심방 회수 표시(1회 진행 · 집계와 일치)');
    has(doc.getElementById('fmCurVisit').value, '- 10/24 (토) 부서심방', '이번 달 부서심방 계획 textarea 자동 줄: 날짜 + 제목');
    ok(doc.getElementById('fmCurOfficer').value.indexOf('- 10/6') < 0, '1225-61 정정: 임원교제 계획 textarea — 임원교제록만 있는 10/6 줄을 끌어오지 않음');
    has(doc.getElementById('fmCurOfficer').value, '- 10/20 (화) 10월 임원교제', '임원교제 계획 textarea 자동 줄(동행부 임원 일정)');
    eq([doc.getElementById('fmPrevVisit').value, doc.getElementById('fmCurVisit').value], ['- 9/19 (토) 9월 부서심방', '- 10/17 (토) 부서심방\n- 10/24 (토) 부서심방\n- 10/31 (토) 가정 방문'], '1225-61: 전월·당월 부서심방 textarea = 달력 심방 일정만 자동 채움');
    const calOff = doc.querySelector('#fmCal td[data-date="2026-10-20"] .fm-it-officer');
    ok(!!calOff && calOff.textContent === '임원교제', '달력 칸: 임원교제(파랑 클래스)');
    const calVisit = doc.querySelector('#fmCal td[data-date="2026-10-17"] .fm-it-visit');
    ok(!!calVisit && calVisit.textContent === '부서심방', '1225-61: 달력 칸: 심방 일정(빨강 클래스)');
    const calVisitEv = doc.querySelector('#fmCal td[data-date="2026-10-24"] .fm-it-visit');
    ok(!!calVisitEv && calVisitEv.textContent === '부서심방', '달력 칸: 동행부 심방 일정도 visit(빨강) 클래스');
    const calVisitNote = doc.querySelector('#fmCal td[data-date="2026-10-31"] .fm-it-visit');
    ok(!!calVisitNote && calVisitNote.textContent === '가정 방문', '달력 칸: 내용에 심방 단어 일정도 visit(빨강) 클래스');
    ok(!!doc.querySelector('#fmCal td[data-date="2026-10-15"] .fm-it-event'), '달력 칸: 동행부 일정');
    has(cssP, '.fm-it-officer { color: #1d4ed8; font-weight: 800; }', '임원교제 파란색 굵게');
    has(cssP, '.fm-it-visit { color: #dc2626; font-weight: 800; }', '부서심방 빨간색(#dc2626) 굵게');
    has(cssP, '#fmSheet .fm-it-visit { color: #dc2626 !important;');
    has(cssP, '.fm-ta { display: block; width: 100%;', '1225-51: 통일 textarea(fm-ta) 스타일');
    has(cssP, '#fmSheet .fm-ta { border: 0 !important; background: transparent !important;', '인쇄 시 부서교제 내용 입력칸 테두리 제거');

    /* 월 이동 */
    F.shiftMonthly(-1); await flush(2);
    eq([F.monthlyYmGet(), doc.getElementById('fmYm').textContent], ['2026-09', '2026년 9월'], '◀ 이전 달 → 2026년 9월');
    eq(doc.getElementById('fmTitlebar').textContent, '9월 교제/심방 월간 정리', '월 이동 시 제목 바도 9월 교제/심방 월간 정리');
    has(doc.getElementById('fmSheet').textContent, '○ 9월 일정', '월 이동 시 달력 제목·내용 갱신');
    F.shiftMonthly(1); await flush(2);
    eq([F.monthlyYmGet(), doc.getElementById('fmYm').textContent], ['2026-10', '2026년 10월'], '▶ 다음 달 → 2026년 10월로 복귀');

    /* 특이사항 줄 추가/삭제 · 보충 텍스트 저장 → together_meta/monthly_fellowship/2026-10 */
    eq(doc.querySelectorAll('.fm-note-in').length, 2, '특이사항 기본 2줄(1) 2))');
    setI('fmNote0', '10월 교제 참석률 좋음');
    setI('fmNote1', '심방 일정 조정 필요');
    F.fmAddNote(); await flush(1);
    eq(doc.querySelectorAll('.fm-note-in').length, 3, '+ 줄 추가 → 3줄');
    setI('fmNote2', '11월 계획 논의');
    F.fmDelNote(2); await flush(1);
    eq(doc.querySelectorAll('.fm-note-in').length, 2, '줄 삭제 → 2줄');
    setI('fmPrevDept', '9월 부서교제 보충 메모');
    setI('fmPrevVisit', '9월 심방 보충');
    setI('fmCurDept', '10월 부서교제 보충');
    setI('fmCurVisit', '10월 심방 보충: 10/24 이지각b');
    setI('fmCurOfficer', '임원교제 10/27 추가 예정');
    await F.saveMonthly(); await flush(16);
    const fmMeta = ((fb.db.together_meta || {}).monthly_fellowship || {})['2026-10'] || {};
    eq([fmMeta.prevDept, fmMeta.prevVisit, fmMeta.curDept], ['9월 부서교제 보충 메모', '9월 심방 보충', '10월 부서교제 보충'], '저장: together_meta/monthly_fellowship/2026-10 보충 텍스트(전월/당월)');
    eq([fmMeta.curVisit, fmMeta.curOfficer, fmMeta.notes], ['10월 심방 보충: 10/24 이지각b', '임원교제 10/27 추가 예정', '10월 교제 참석률 좋음\n심방 일정 조정 필요'], '저장: 당월 심방·임원교제·특이사항(줄바꿈)');
    ok(fmMeta.updatedAt > 0 && fmMeta.updatedBy === '최성영', '저장: updatedAt·updatedBy');
    has(doc.getElementById('toastRoot').textContent, '월간교제록이 저장되었습니다', '저장 토스트');
    /* 저장 후 다시 열어도 값 복원 */
    F.render(doc.getElementById('app')); await flush(2);
    eq([doc.getElementById('fmPrevDept').value, doc.getElementById('fmCurDept').value, doc.getElementById('fmCurVisit').value, doc.getElementById('fmCurOfficer').value], ['9월 부서교제 보충 메모', '10월 부서교제 보충', '10월 심방 보충: 10/24 이지각b', '임원교제 10/27 추가 예정'], '복원: 저장한 부서교제 내용(직접 입력)·보충 텍스트');
    eq(Array.from(doc.querySelectorAll('.fm-note-in')).map(el => el.value), ['10월 교제 참석률 좋음', '심방 일정 조정 필요'], '복원: 특이사항 2줄');
    /* 인쇄: window.print 호출 */
    const printOrig = win.print; let printed = 0; win.print = function () { printed++; };
    F.printMonthly(); win.print = printOrig;
    eq(printed, 1, '🖨 인쇄 / PDF 저장 → window.print() 호출');
    /* 새로고침 시 월간교제록 서브탭 유지 */
    C.lsSet(C.ROUTE_KEY, { tab: 'fellowship', fellowshipType: 'monthly', mView: 'mine', aView: 'check' });
    C.ui.fellowshipType = 'events'; C.restoreRoute();
    eq(C.ui.fellowshipType, 'monthly', '새로고침 시 월간교제록 서브탭 유지(restoreRoute에 monthly 포함)');

    /* 정리: 이 절에서 만든 기록·일정·메타 삭제 */
    for (const k of ['pf_old', 'pf_new', 'pf_legacy', 'pf_dup', 'pf_off', 'pf_visit', 'fm_sep_dept', 'fm_sep_dept2', 'fm_sep_visit', 'fm_oct_dept', 'fm_oct_visit', 'fm_oct_off']) await C.db.del('together_fellowship/' + k);
    if (recNew) await C.db.del('together_fellowship/' + recNew[0]);
    for (const k of ['fm_ev1', 'fm_ev2', 'fm_ev3', 'fm_ev4', 'fm_ev5', 'fm_ev6', 'fm_ev7', 'fm_ev8']) await C.db.del('together_events/' + k);
    await C.db.del('together_meta/monthly_fellowship'); await flush(4);
    F.monthlyYm = '';
    C.ui.tab = 'home'; C.ui.fellowshipType = 'events';
    F.state.dept.q = ''; F.state.dept.from = ''; F.state.dept.to = '';
  }

  /* ============ 30.6. 1225-50: 단체사진 Firebase 저장(강한 압축) · 부서교제록 출석부 참석자 자동 연동 ============ */
  console.log('30.6) 1225-50 단체사진 Firebase 저장 · 부서 교제록 출석부 자동 연동');
  {
    const TP6 = win.TGPoster;
    const css6 = fs.readFileSync(path.join(ROOT, 'styles.css'), 'utf8');
    const setI = (id, v) => { const e = doc.getElementById(id); e.value = v; e.dispatchEvent(new win.Event('input', { bubbles: true })); };
    const clickE = (e) => { e.dispatchEvent(new win.MouseEvent('click', { bubbles: true })); };
    const sleep6 = (ms) => new Promise(r => setTimeout(r, ms));
    const close6 = async () => { const b = doc.getElementById('fpClose'); if (b) b.click(); await flush(12); await sleep6(20); await flush(4); if (C._ignorePop) C._ignorePop = 0; };
    if (C._ignorePop) C._ignorePop = 0;

    /* --- 단체사진: 강한 압축 · 안내 문구 · Firebase photos 배열 저장/복원 --- */
    eq(TP6.PHOTO, { maxSide: 800, quality: 0.65, oneMax: 160000, totalMax: 640000, fallbackSide: 640, fallbackQ: 0.45 }, '사진 강한 압축 설정(긴 변 800px·JPEG 0.65·1장 ~120KB·4장 합계 480KB 안전 상한)');
    ok(typeof TP6.fitPhotos === 'function' && typeof TP6.shrinkDataUrl === 'function', '사진 재압축 도우미(fitPhotos·shrinkDataUrl) 공개');
    has(css6, '.fp-attrow', '출석부 연동 안내 줄 스타일');
    const me6 = C.auth.me();
    const PH1 = 'data:image/jpeg;base64,/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAA==';
    const PH2 = 'data:image/jpeg;base64,/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAB==';
    await C.db.set('together_fellowship/pf_ph', { type: 'dept', date: '2026-12-26', title: '사진 있는 교제', org: '동행부', deptName: '동행부', meetType: '부서별교제', names: '김임원b', names2: '박부서원s', people: ['김임원b', '박부서원s'], body: '사진과 함께', cap: '단체사진 설명', photos: [PH1, PH2], design: 'pastel', theme: '#3C94D6', author: '최성영', authorKey: me6.key, createdAt: 300 });
    await C.db.set('together_fellowship/pf_noph', { type: 'dept', date: '2026-12-25', title: '사진 없는 옛 글', org: '동행부', deptName: '동행부', meetType: '부서별교제', people: ['김임원b'], body: '옛 글', author: '최성영', authorKey: me6.key, createdAt: 290 });
    await flush(4);
    eq(F.posterEntry('dept', C.data.together_fellowship.pf_ph, null).photos, [PH1, PH2], 'posterEntry: 저장된 photos 배열 그대로');
    eq(F.posterEntry('dept', C.data.together_fellowship.pf_noph, null).photos, [], 'photos 없는 옛 글 → 빈 배열(하위 호환)');
    const hPh = F.deptCardDetailHtml(C.data.together_fellowship.pf_ph, { canEdit: true, officer: true });
    ok(hPh.indexOf('<img') >= 0 && hPh.split(PH1).length > 1 && hPh.split(PH2).length > 1 && hPh.indexOf('단체사진 설명') >= 0, '카드 포스터: 저장된 단체사진 <img> 2장·사진 설명 그대로 복원');
    const hNo = F.deptCardDetailHtml(C.data.together_fellowship.pf_noph, { canEdit: true, officer: true });
    ok(hNo.indexOf('<img') < 0 && hNo.indexOf('단체사진') < 0, '옛 글(photos 없음): 사진 섹션 없이 오류 없이 포스터 표시');

    C.ui.tab = 'fellowship'; C.ui.fellowshipType = 'dept'; F.render(doc.getElementById('app'));
    F.openPoster('pf_ph'); await flush(4);
    eq(doc.querySelectorAll('#fpPPics img').length, 2, '수정 화면 포스터에 저장된 사진 2장 복원');
    eq(doc.getElementById('fpPhotoName').textContent, '2장 선택됨', '저장된 사진 2장 선택됨 표시');
    eq(doc.getElementById('fpPhotoClear').hidden, false, '저장된 사진 → 사진 지우기 버튼 표시');
    eq(doc.getElementById('fpPhotoHint').textContent, '사진은 작게 압축해 함께 저장돼요 (최대 4장)', '단체사진 안내 문구 교체');
    ok(doc.getElementById('fpPhotoHint').textContent.indexOf('서버에는 저장되지 않아요') < 0 && doc.getElementById('fpPhotoHint').textContent.indexOf('이 기기에서만') < 0, '기기에서만 쓰이고 저장 안 된다는 옛 안내 문구 제거');
    doc.getElementById('fpDbSave').onclick(); await flush(30); await sleep6(30); await flush(20);
    eq((fb.db.together_fellowship.pf_ph || {}).photos, [PH1, PH2], '저장 → together_fellowship/<id>/photos 배열에 사진 data URL 저장');
    ok(!doc.querySelector('.fp-ov'), '사진 포함 저장 후 통합 화면 닫힘');
    F.openPoster('pf_ph'); await flush(4);
    clickE(doc.getElementById('fpPhotoClear')); await flush(2);
    eq(doc.querySelectorAll('#fpPPics img').length, 0, '사진 지우기 → 포스터에서 사진 사라짐');
    eq(doc.getElementById('fpPhotoName').textContent, '', '사진 지우기 → 장수 표시 제거');
    doc.getElementById('fpDbSave').onclick(); await flush(30); await sleep6(30); await flush(20);
    ok(Array.isArray(fb.db.together_fellowship.pf_ph.photos) && fb.db.together_fellowship.pf_ph.photos.length === 0, '사진 지우고 저장 → photos 빈 배열로 반영');
    F.openPoster('pf_noph'); await flush(4);
    ok(!!doc.querySelector('.fp-ov') && doc.querySelectorAll('#fpPPics img').length === 0 && doc.getElementById('fpPPhoto').hidden === true && doc.getElementById('fpPhotoClear').hidden === true, 'photos 없는 옛 글: 오류 없이 열리고 사진 섹션 숨김');
    await close6();

    /* --- 출석부 자동 연동: 같은 날짜 출석자(출석·지각)만 · 결석·미체크 제외 --- */
    const mem6 = {}; Object.entries(fb.db.together_members || {}).forEach(([k, m]) => { if (m && m.name) mem6[m.name] = k; });
    ok(!!mem6['김임원'] && !!mem6['박부서원'] && !!mem6['이지각'], '준비: 부서원 3명(김임원·박부서원·이지각)');
    /* 2026-12-22(오늘 고정): 김임원 출석(true) · 박부서원 지각 · 이지각 결석 / 2026-12-19(토): 박부서원 출석 · 김임원 결석 */
    await C.db.set('together_attendance/2026-12-22/sat', { [mem6['김임원']]: true, [mem6['박부서원']]: 'late', [mem6['이지각']]: 'absent' });
    await C.db.set('together_attendance/2026-12-19/sat', { [mem6['박부서원']]: 'present', [mem6['김임원']]: 'absent' });
    await flush(4);
    const att22 = F.attendanceFor('2026-12-22');
    ok(att22.hasMarks && att22.names.length === 2 && att22.names.indexOf('김임원b') >= 0 && att22.names.indexOf('박부서원s') >= 0 && att22.names.indexOf('이지각b') < 0, '출석부 조회: 출석·지각 참석자만, 결석 제외');
    eq(F.attendanceFor('2026-12-03'), { date: '2026-12-03', names: [], hasMarks: false }, '출석 기록 없는 날짜 → hasMarks false');

    /* 새 기록: 기본 날짜(2026-12-22) 출석자 자동 등록 */
    await openNew63('dept'); await flush(4);
    eq(doc.getElementById('fpDate').value, '2026-12-22', '새 부서 교제록 기본 날짜 = 오늘(2026-12-22)');
    eq([doc.getElementById('fpNames').value, doc.getElementById('fpNames2').value], ['김임원b', '박부서원s'], '기본 날짜 출석부 참석자(김임원b·박부서원s) 자동 등록 · 결석 이지각b 제외');
    ok(doc.querySelector('#fpChips [data-p="김임원b"]').classList.contains('on') && doc.querySelector('#fpChips [data-p="박부서원s"]').classList.contains('on') && !doc.querySelector('#fpChips [data-p="이지각b"]').classList.contains('on'), '출석자 칩 자동 선택 · 결석자 칩은 해제');
    eq(doc.getElementById('fpPN').textContent, '총 2명', '포스터 미리보기 총 2명 자동 반영');
    eq(doc.getElementById('fpAttMsg').textContent, '2026-12-22 출석부에서 2명 불러옴', '출석부 연동 안내 문구');
    ok(!!doc.getElementById('fpAttLoad'), '출석부 불러오기 버튼 있음');

    /* 날짜 변경: 바꾼 날짜 출석자로 재연동 */
    setI('fpDate', '2026-12-19'); await flush(2);
    eq([doc.getElementById('fpNames').value, doc.getElementById('fpNames2').value], ['', '박부서원s'], '날짜 변경 → 12/19 출석부 참석자(박부서원s)만 재연동(김임원b 결석 제외)');
    eq(doc.getElementById('fpAttMsg').textContent, '2026-12-19 출석부에서 1명 불러옴', '날짜 변경 후 안내 문구 갱신');
    ok(!doc.querySelector('#fpChips [data-p="김임원b"]').classList.contains('on') && doc.querySelector('#fpChips [data-p="박부서원s"]').classList.contains('on'), '날짜 변경 후 칩 상태도 출석자만');

    /* 손님 이름 유지 + 날짜 변경 재연동 */
    setI('fpNames', '외부인, 김임원b'); await flush(1);
    eq(doc.getElementById('fpPN').textContent, '총 3명', '손님 직접 입력 + 수동 참석자 추가 그대로 가능');
    setI('fpDate', '2026-12-22'); await flush(2);
    eq([doc.getElementById('fpNames').value, doc.getElementById('fpNames2').value], ['외부인, 김임원b', '박부서원s'], '날짜 변경 시 손님 이름은 유지하고 부서원만 출석자로 교체');
    eq(doc.getElementById('fpAttMsg').textContent, '2026-12-22 출석부에서 2명 불러옴', '재연동 안내 문구');

    /* 출석 기록 없는 날짜: 안내 문구만, 명단 유지 */
    setI('fpDate', '2026-12-03'); await flush(2);
    eq(doc.getElementById('fpAttMsg').textContent, '해당 날짜 출석 기록이 없어요', '출석 기록 없는 날짜 → 안내 문구');
    eq([doc.getElementById('fpNames').value, doc.getElementById('fpNames2').value], ['외부인, 김임원b', '박부서원s'], '출석 기록 없으면 명단은 그대로 유지');
    await close6();

    /* 기존 저장 글: 열자마자 덮어쓰지 않음 · 출석부 불러오기 버튼/날짜 변경 때만 연동 */
    await C.db.set('together_fellowship/pf_att_old', { type: 'dept', date: '2026-12-22', title: '저장된 교제', org: '동행부', deptName: '동행부', meetType: '부서별교제', people: ['이지각b'], body: '기존 글', author: '최성영', authorKey: me6.key, createdAt: 310 });
    await flush(4);
    F.openPoster('pf_att_old'); await flush(4);
    eq([doc.getElementById('fpNames').value, doc.getElementById('fpNames2').value], ['이지각b', ''], '기존 글 열면 저장된 참석자 그대로(출석부로 덮어쓰지 않음)');
    eq(doc.getElementById('fpAttMsg').textContent, '', '기존 글 열자마자 자동 연동 안내 없음');
    clickE(doc.getElementById('fpAttLoad')); await flush(2);
    eq(doc.getElementById('fpAttMsg').textContent, '2026-12-22 출석부에서 2명 불러옴', '출석부 불러오기 버튼 → 안내 문구');
    eq([doc.getElementById('fpNames').value, doc.getElementById('fpNames2').value], ['김임원b', '박부서원s'], '출석부 불러오기 → 그 날짜 출석자로 교체');
    ok(doc.querySelector('#fpChips [data-p="김임원b"]').classList.contains('on') && !doc.querySelector('#fpChips [data-p="이지각b"]').classList.contains('on'), '출석부 불러오기 후 칩도 출석자만 선택');
    await close6();

    /* 정리 */
    for (const k of ['pf_ph', 'pf_noph', 'pf_att_old']) await C.db.del('together_fellowship/' + k);
    await C.db.del('together_attendance/2026-12-22/sat');
    await C.db.del('together_attendance/2026-12-19/sat');
    await flush(4);
    C.ui.tab = 'home'; C.ui.fellowshipType = 'events';
  }


  /* ============ 30.7. 1225-51: 월간교제 3종 자동 채움 → 수정 가능한 textarea · 다시 불러오기 · 회수 연동 ============ */
  console.log('30.7) 1225-51 월간교제 자동 채움(부서교제·임원교제·심방) → 수정 가능한 textarea');
  {
    const css51 = fs.readFileSync(path.join(ROOT, 'styles.css'), 'utf8');
    const idx51 = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
    const sw51 = fs.readFileSync(path.join(ROOT, 'sw.js'), 'utf8');
    const setI = (id, v) => { const e = doc.getElementById(id); e.value = v; e.dispatchEvent(new win.Event('input', { bubbles: true })); };

    /* 캐시 1225-51 */
    has(idx51, 'fellowship.js?v=1225-80', 'index.html: fellowship.js?v=1225-80');
    has(idx51, 'styles.css?v=1225-80', 'index.html: styles.css?v=1225-80');
    has(sw51, "var CACHE = 'together-v1225-80'", 'sw.js CACHE 1225-54');
    eq(C.VERSION, '1225-80', 'core VERSION 1225-54');

    /* 데이터(2027-02·2027-03 — 다른 절이 쓰지 않는 달): 2월 부서교제 기록+일정 / 3월 부서교제 일정+중복 기록 · 기도회(제외) · 임원 일정(임원 단어) · 심방 */
    await C.db.set('together_fellowship/fm51_n_dept', { type: 'dept', date: '2027-02-13', title: '2월 생활교제', people: ['김임원b'], body: '나눔', createdAt: 10 });
    await C.db.set('together_events/fm51_ev_n_dept', { title: '2월 부서별교제', typeId: 'together', start: '2027-02-20', end: '', place: '청년부실', author: '최성영', createdAt: 11 });
    await C.db.set('together_events/fm51_ev_dept', { title: '3월 부서교제', typeId: 'together', start: '2027-03-19', end: '', place: '청년부실', author: '최성영', createdAt: 12 });
    await C.db.set('together_fellowship/fm51_c_dept_dup', { type: 'dept', date: '2027-03-19', title: '부서교제', people: ['김임원b'], body: '', createdAt: 13 });
    await C.db.set('together_events/fm51_ev_pray', { title: '3월 동행부 기도회', typeId: 'together', start: '2027-03-13', end: '', place: '', author: '최성영', createdAt: 14 });
    await C.db.set('together_events/fm51_ev_off', { title: '3월 임원 모임', typeId: 'together', start: '2027-03-09', end: '', place: '', author: '최성영', createdAt: 15 });
    await C.db.set('together_fellowship/fm51_c_off', { type: 'officer', date: '2027-03-21', title: '3월 임원 교제', people: ['김임원b'], body: '', createdAt: 16 });
    await C.db.set('together_events/fm51_ev_off2', { title: '3월 임원교제', typeId: 'together', start: '2027-03-21', end: '', place: '', author: '최성영', createdAt: 17 });
    await C.db.set('together_events/fm51_ev_visit', { title: '부서심방', typeId: 'together', start: '2027-03-11', end: '', place: '', author: '최성영', createdAt: 18 });
    await C.db.set('together_fellowship/fm51_c_visit', { type: 'visit', date: '2027-03-20', title: '심방', people: ['선가영s'], body: '', createdAt: 19 });
    await flush(4);

    const md51 = F.monthlyData('2027-03');
    eq(md51.prevDeptLines, ['2/20 (토) 2월 부서별교제'], '1225-61: 전월 부서교제 = 달력 부서교제 일정만(미연동 기록 2/13 제외)');
    eq(md51.curDeptLines, ['3/19 (금) 3월 부서교제'], '1225-51: 이번 달 부서교제 = 동행부 교제 일정 + 부서 교제록 같은 날 같은 모임 합침(중복 0) · 기도회는 제외');
    eq(md51.curOfficerLines, ['3/9 (화) 3월 임원 모임', '3/21 (일) 3월 임원교제'], '1225-61 정정: 이번 달 임원교제 = 달력의 동행부 임원 일정만 (임원교제록 기록 제외 · 같은 날 임원교제 일정 1건만)');
    eq(md51.curVisitLines, ['3/11 (목) 부서심방'], '1225-61: 부서심방 = 달력 심방 일정만(미연동 심방 기록 3/20 제외)');
    eq(md51.prevVisitLines, [], '1225-51: 전월 심방 없음 → 빈 목록');

    C.ui.tab = 'fellowship'; C.ui.fellowshipType = 'monthly'; F.setMonthlyYm('2027-03'); await flush(2); F.render(doc.getElementById('app')); await flush(2);
    eq(doc.getElementById('fmPrevDept').value, '- 2/20 (토) 2월 부서별교제', '1225-61: 지난 달 부서교제 textarea 자동 채움(달력 일정만)');
    eq(doc.getElementById('fmPrevVisit').value, '', '1225-51: 지난 달 부서심방 textarea — 끌어올 일정·기록 없으면 빈칸');
    eq(doc.getElementById('fmCurDept').value, '- 3/19 (금) 3월 부서교제', '1225-51: 이번 달 부서교제 textarea 자동 채움(중복 합침)');
    eq(doc.getElementById('fmCurVisit').value, '- 3/11 (목) 부서심방', '1225-61: 이번 달 부서심방 textarea 자동 채움(달력 일정만)');
    eq(doc.getElementById('fmCurOfficer').value, '- 3/9 (화) 3월 임원 모임\n- 3/21 (일) 3월 임원교제', '1225-61 정정: 이번 달 임원교제 textarea 자동 채움 — 달력 임원 일정만');
    eq([doc.getElementById('fmReload'), doc.getElementById('fmPrevDept').disabled, doc.getElementById('fmCurOfficer').disabled], [null, true, true], '1225-74: 월간교제록 열람 기본 — 수정 전에는 다시 불러오기·입력 비활성');
    await F.startMonthlyEdit(); await flush(4);
    eq([doc.getElementById('fmPrevDept').disabled, doc.getElementById('fmCurOfficer').disabled], [false, false], '1225-74: 수정하기 후 5개 칸 모두 수정 가능');
    ok(!!doc.getElementById('fmReload') && doc.getElementById('fmReload').textContent.indexOf('달력에서 다시 불러오기') >= 0, '1225-51 → 1225-74: 수정하기 후 「↻ 달력에서 다시 불러오기」 버튼 활성');
    eq(doc.getElementById('fmPrevVisitSub').textContent, '2) 부서심방: 0회 진행', '1225-51: 빈 부서심방 textarea → 0회 진행');
    eq(doc.getElementById('fmCurVisitSub').textContent, '2) 부서심방 계획: 1회 계획(심방 일정 표시)', '1225-61: 부서심방 계획 회수 = textarea 줄 수(1줄 → 1회)');

    /* 달력 표시 */
    ok(md51.days['2027-03-19'].length === 1 && md51.days['2027-03-19'][0].kind === 'dept' && md51.days['2027-03-19'][0].text === '부서교제', '1225-51: 달력 — 부서교제 일정·교제록 합쳐 dept(기존 색) 하나');
    ok(md51.days['2027-03-09'][0].kind === 'officer' && md51.days['2027-03-09'][0].text === '임원교제', '1225-51: 달력 — 임원 포함 동행부 일정 → officer(파랑)');
    ok(md51.days['2027-03-21'].length === 1 && md51.days['2027-03-13'][0].kind === 'event' && md51.days['2027-03-13'][0].text === '3월 동행부 기도회', '1225-51: 달력 — 임원교제록·일정 중복 합침 · 교제 무관 기도회는 일반 일정(event)으로 제외');
    has(css51, '.fm-it-dept { color: #9a3412; font-weight: 800; }', '1225-51: 부서교제 색 유지(#9a3412)');
    has(css51, '.fm-it-officer { color: #1d4ed8; font-weight: 800; }', '1225-51: 임원교제 파랑(#1d4ed8)');
    has(css51, '.fm-it-visit { color: #dc2626; font-weight: 800; }', '1225-51: 부서심방 빨강(#dc2626)');

    /* 회수 실시간 연동 — 빈 줄은 세지 않음 */
    setI('fmCurVisit', '- 3/11 (목) 부서심방\n\n   \n- 3/20 (토) 선가영s\n- 3/24 (수) 박인혜s'); F.fmInput(doc.getElementById('fmCurVisit')); await flush(1);
    eq(doc.getElementById('fmCurVisitN').textContent, '3', '1225-51: 부서심방 textarea 입력 → 빈 줄 제외 3줄 → 회수 3 실시간 반영');
    has(doc.getElementById('fmCurVisitSub').textContent, '2) 부서심방 계획: 3회 계획', '1225-51: 회수 표기 갱신(3회 계획)');
    setI('fmPrevVisit', '- 2/7 (일) 2월 부서심방'); F.fmInput(doc.getElementById('fmPrevVisit')); await flush(1);
    eq(doc.getElementById('fmPrevVisitSub').textContent, '2) 부서심방: 1회 진행', '1225-51: 지난 달 부서심방 회수도 textarea 줄 수와 연동(1회 진행)');

    /* 직접 수정·저장 → 재진입 시 수정본 유지(달력이 바뀌어도 덮어쓰지 않음) */
    setI('fmCurDept', '- 3/19 (금) 3월 부서교제 — 은혜 나눔\n- 3/26 (금) 송별 교제');
    setI('fmCurVisit', '- 3/11 (목) 부서심방\n- 3/20 (토) 선가영s\n- 3/24 (수) 박인혜s');
    setI('fmCurOfficer', '- 3/21 (일) 임원교제 (장소 추후)');
    setI('fmPrevDept', '- 2월 부서교제: 생활교제·부서별교제');
    await flush(1);
    await F.saveMonthly(); await flush(16);
    const meta51 = ((fb.db.together_meta || {}).monthly_fellowship || {})['2027-03'] || {};
    eq([meta51.prevDept, meta51.curDept, meta51.curVisit, meta51.curOfficer], ['- 2월 부서교제: 생활교제·부서별교제', '- 3/19 (금) 3월 부서교제 — 은혜 나눔\n- 3/26 (금) 송별 교제', '- 3/11 (목) 부서심방\n- 3/20 (토) 선가영s\n- 3/24 (수) 박인혜s', '- 3/21 (일) 임원교제 (장소 추후)'], '1225-51: 저장 → 수정한 5개 칸 텍스트가 together_meta/monthly_fellowship/2027-03에 저장');
    /* 달력에 새 부서교제 일정이 추가돼도 저장한 수정본 유지 */
    await C.db.set('together_events/fm51_ev_dept2', { title: '봄맞이 부서교제', typeId: 'together', start: '2027-03-27', end: '', place: '', author: '최성영', createdAt: 20 }); await flush(4);
    F.render(doc.getElementById('app')); await flush(2);
    eq(doc.getElementById('fmCurDept').value, '- 3/19 (금) 3월 부서교제 — 은혜 나눔\n- 3/26 (금) 송별 교제', '1225-51: 저장값이 있으면 다시 열어도 달력 자동 줄로 덮어쓰지 않음');
    eq(doc.getElementById('fmCurVisit').value, '- 3/11 (목) 부서심방\n- 3/20 (토) 선가영s\n- 3/24 (수) 박인혜s', '1225-51: 재진입 시 수정본 유지(부서심방)');
    eq(doc.getElementById('fmCurOfficer').value, '- 3/21 (일) 임원교제 (장소 추후)', '1225-51: 재진입 시 수정본 유지(임원교제)');
    /* 저장값이 있어도 새로고침(다른 세션) 가정 → DB에서 다시 읽어도 저장본 유지 */
    await C.db.load(); await flush(8); C.ui.tab = 'fellowship'; C.ui.fellowshipType = 'monthly'; F.render(doc.getElementById('app')); await flush(2);
    eq([doc.getElementById('fmPrevDept').value, doc.getElementById('fmCurDept').value], ['- 2월 부서교제: 생활교제·부서별교제', '- 3/19 (금) 3월 부서교제 — 은혜 나눔\n- 3/26 (금) 송별 교제'], '1225-51: DB에서 다시 불러와도 저장한 수정본 유지');

    /* ↻ 달력에서 다시 불러오기 → 적어 둔 글이 있으면 confirm 후 덮어씀 (다시 수정하기로 잠금 해제) */
    await F.startMonthlyEdit(); await flush(4);
    const rl1 = F.reloadMonthly(); await flush(2);
    eq(rl1, 'confirm', '1225-51: 다시 불러오기 — 적어 둔 글이 있으면 덮어쓰기 확인');
    ok(!!doc.getElementById('confirmOk') && doc.getElementById('modalRoot').textContent.indexOf('덮어써집니다') >= 0, '1225-51: 덮어쓰기 확인 모달 문구');
    eq(doc.getElementById('fmCurDept').value, '- 3/19 (금) 3월 부서교제 — 은혜 나눔\n- 3/26 (금) 송별 교제', '1225-51: 확인 전에는 아직 덮어쓰지 않음');
    doc.getElementById('confirmOk').click(); await flush(4);
    eq(doc.getElementById('fmCurDept').value, '- 3/19 (금) 3월 부서교제\n- 3/27 (토) 봄맞이 부서교제', '1225-51: 다시 불러오기 확인 → 최신 달력·교제록 기준 5개 칸 재채움(새 일정 포함)');
    eq(doc.getElementById('fmCurOfficer').value, '- 3/9 (화) 3월 임원 모임\n- 3/21 (일) 3월 임원교제', '1225-61 정정: 다시 불러오기 → 임원교제 칸도 달력 임원 일정 줄로 재채움');
    eq(doc.getElementById('fmCurVisit').value, '- 3/11 (목) 부서심방', '1225-61: 다시 불러오기 → 부서심방 칸도 달력 일정 줄로 재채움');
    eq(doc.getElementById('fmCurVisitN').textContent, '1', '1225-61: 다시 불러오기 후 회수 표기도 1회로 갱신');
    has(doc.getElementById('toastRoot').textContent, '달력·교제록에서 다시 불러왔습니다', '1225-51: 다시 불러오기 토스트');
    /* 빈 칸이면 confirm 없이 바로 채움 */
    for (const id of ['fmPrevDept', 'fmPrevVisit', 'fmCurDept', 'fmCurVisit', 'fmCurOfficer']) { doc.getElementById(id).value = ''; }
    const rl2 = F.reloadMonthly(); await flush(2);
    eq(rl2, true, '1225-51: 빈 칸이면 확인 없이 바로 다시 불러오기');
    eq(doc.getElementById('fmPrevDept').value, '- 2/20 (토) 2월 부서별교제', '1225-61: 빈 칸 다시 불러오기 → 지난 달 부서교제 재채움(달력 일정만)');
    eq(doc.getElementById('fmCurVisit').value, '- 3/11 (목) 부서심방', '1225-61: 빈 칸 다시 불러오기 → 부서심방 재채움(달력 일정만)');
    eq([doc.getElementById('fmCurVisitN').textContent, doc.getElementById('fmPrevVisitN').textContent], ['1', '0'], '1225-61: 빈 칸 다시 불러오기 → 회수 표기도 자동 줄 수로 갱신');

    /* 인쇄 CSS: 테두리 제거 · 높이 자동 확장 · 모든 줄 표시 */
    has(css51, '#fmSheet .fm-ta { border: 0 !important; background: transparent !important;', '1225-51: 인쇄 시 월간교제 textarea 테두리/배경 제거');
    has(css51, 'height: auto !important; overflow: hidden !important; font-size: 9.5pt !important; line-height: 1.42; resize: none; field-sizing: content;', '1225-51: 인쇄 시 textarea height auto·overflow hidden');
    has(css51, 'field-sizing: content;', '1225-51: 인쇄 시 내용 높이만큼 자동 확장(field-sizing: content)');

    /* 정리 */
    await F.cancelMonthlyEdit(); await flush(4);
    for (const k of ['fm51_n_dept', 'fm51_c_dept_dup', 'fm51_c_off', 'fm51_c_visit']) await C.db.del('together_fellowship/' + k);
    for (const k of ['fm51_ev_n_dept', 'fm51_ev_dept', 'fm51_ev_pray', 'fm51_ev_off', 'fm51_ev_off2', 'fm51_ev_visit', 'fm51_ev_dept2']) await C.db.del('together_events/' + k);
    await C.db.del('together_meta/monthly_fellowship'); await flush(4);
    F.monthlyYm = ''; C.ui.tab = 'home'; C.ui.fellowshipType = 'events';
  }

  /* ============ 30.8. 1225-52: 접힌 일정 카드 요약에 체크리스트 바로 표시 ============ */
  console.log('30.8) 1225-52 접힌 일정 카드 요약에 체크리스트 바로 표시');
  {
    const E52 = C.events;
    const css52 = fs.readFileSync(path.join(ROOT, 'styles.css'), 'utf8');
    const idx52 = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
    const sw52 = fs.readFileSync(path.join(ROOT, 'sw.js'), 'utf8');

    /* 캐시 1225-53 */
    has(idx52, 'styles.css?v=1225-80', 'index.html: styles.css?v=1225-80');
    has(idx52, 'events.js?v=1225-80', 'index.html: events.js?v=1225-80');
    has(sw52, "var CACHE = 'together-v1225-80'", 'sw.js CACHE 1225-54');
    eq(C.VERSION, '1225-80', 'core VERSION 1225-54');

    /* 카드 HTML: 체크리스트 있는 일정 → 접힌 요약(.ev-card-sum) 안에 바로 표시 */
    const evChk = { id: 'e_52_chk', title: '겨울 수련회 준비', typeId: 'youth', start: '2027-01-09', end: '', time: '18:00', place: '본당', note: '', author: '최성영', checklist: [{ text: '차량 준비', done: true }, { text: '식사 준비', done: false }, { text: '기도제목 나누기', done: false }] };
    const evNo = { id: 'e_52_no', title: '정기 모임', typeId: 'together', start: '2027-01-10', end: '', time: '', place: '', note: '', author: '최성영', checklist: [] };
    const box52 = doc.createElement('div');
    box52.innerHTML = E52.cardHtml(evChk, '2026-12-22', true) + E52.cardHtml(evNo, '2026-12-22', true);
    const cardChk = box52.querySelector('#ev-card-e_52_chk');
    const cardNo = box52.querySelector('#ev-card-e_52_no');
    const sumChk = cardChk.querySelector('.ev-card-sum .ev-card-sum-chk');
    ok(!!sumChk, '체크리스트 있는 카드: 접힌 요약(.ev-card-sum)에 .ev-card-sum-chk 표시');
    const titleEl = cardChk.querySelector('.ev-card-sum .ev-card-title');
    ok(!!sumChk && !!titleEl && titleEl.nextElementSibling === sumChk, '요약 체크리스트는 .ev-card-title 바로 뒤(아래)에 위치');
    ok(!!sumChk && sumChk.parentNode === cardChk.querySelector('.ev-card-sum-main'), '요약 체크리스트는 .ev-card-sum-main 안(버튼 안 span 구조)');
    eq(sumChk ? sumChk.querySelector('.ev-card-sum-chk-head').textContent : '', '✅ 준비 체크리스트 1/3', '헤더: ✅ 준비 체크리스트 1/3 (done/total)');
    eq(sumChk ? Array.from(sumChk.querySelectorAll('.ev-card-sum-chk-item')).map(x => x.textContent) : [], ['☑ 차량 준비', '☐ 식사 준비', '☐ 기도제목 나누기'], '항목: ☑/☐ + 텍스트');
    eq(sumChk ? Array.from(sumChk.querySelectorAll('.ev-card-sum-chk-item')).map(x => x.classList.contains('done')) : [], [true, false, false], '완료 항목에만 done(취소선·연한 색)');
    ok(!!sumChk && sumChk.querySelectorAll('input, button, label').length === 0, '요약 체크리스트는 읽기 전용(상호작용 input·button 없음)');
    ok(!cardNo.querySelector('.ev-card-sum-chk') && cardNo.querySelector('.ev-card-sum').textContent.indexOf('준비 체크리스트') < 0, '체크리스트 없는 카드: 요약에 체크리스트 미표시');
    /* 펼친 상세의 기존 체크리스트는 그대로(중복은 CSS로 숨김) */
    ok(cardChk.querySelectorAll('.ev-card-detail .ev-chk-box').length === 3, '펼친 상세: 기존 상호작용 체크리스트(체크박스 3개) 그대로 유지');
    ok(cardChk.querySelector('.ev-card-sum').querySelectorAll('.ev-chk').length === 0, '접힌 요약에는 상세 .ev-chk를 넣지 않음(체크리스트만 추가)');
    /* 기존 요소 불변: 날짜·시간·제목 */
    has(cardChk.querySelector('.ev-card-sum').textContent, '📅 01/09 (토)', '요약 기존 날짜 표시 유지');
    has(cardChk.querySelector('.ev-card-sum').textContent, '⏰ 18:00', '요약 기존 시간 표시 유지');
    has(cardChk.querySelector('.ev-card-sum').textContent, '겨울 수련회 준비', '요약 기존 제목 유지');
    /* CSS: 펼침(.open) 시 요약 체크리스트 숨김 · 스타일 */
    has(css52, '.ev-card.open .ev-card-sum-chk { display: none; }', 'CSS: 카드 펼침(.open) 시 요약 체크리스트 숨김(상세와 중복 없음)');
    has(css52, '.ev-card-sum-chk { display: block;', 'CSS: .ev-card-sum-chk 블록 스타일');
    has(css52, '.ev-card-sum-chk-item.done { color: #94a3b8; text-decoration: line-through; }', 'CSS: 완료 항목 취소선·연한 색(#94a3b8)');
  }

  /* ============ 30.9. 1225-53: 임원교제 3종·유형별 번호·분류 필터 · 포스터 부서교제 전용 · 참석자 중복 수정 · 부서원 순서 일괄 저장 ============ */
  console.log('30.9) 1225-53 임원교제 3종·유형별 번호·분류 필터·포스터 정리·이름 중복·순서 저장');
  {
    const css53 = fs.readFileSync(path.join(ROOT, 'styles.css'), 'utf8');
    const idx53 = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
    const sw53 = fs.readFileSync(path.join(ROOT, 'sw.js'), 'utf8');
    has(idx53, 'fellowship.js?v=1225-80', 'index.html: fellowship.js?v=1225-80');
    has(idx53, 'attendance.js?v=1225-80', 'index.html: attendance.js?v=1225-80');
    has(idx53, 'styles.css?v=1225-80', 'index.html: styles.css?v=1225-80');
    has(sw53, "var CACHE = 'together-v1225-80'", 'sw.js CACHE 1225-54');
    eq(C.VERSION, '1225-80', 'core VERSION 1225-54');
    has(css53, '.member-order-bar[hidden] { display: none !important; }', 'CSS: 부서원 순서 저장 바 hidden 숨김');
    has(css53, '.f-offfilters', 'CSS: 임원교제 분류 필터 칩');

    if (!C.auth.me() || C.auth.me().id !== 'choe') { try { Auth._doLogout(); } catch (err) {} await Auth.login('choe', '5678', true); }
    const me53 = C.auth.me();
    for (const k of ['off53_b1', 'off53_b2', 'off53_b3', 'off53_c1', 'off53_v1', 'off53_dup']) { try { await C.db.del('together_fellowship/' + k); } catch (err) {} }
    await C.db.set('together_fellowship/off53_b1', { type: 'officer', date: '2027-05-01', title: '부서장 임원교제', officerType: '부서장 임원교제', people: ['김임원b'], body: '첫 부서장 모임', author: '최성영', authorKey: me53.key, createdAt: 1001 });
    await C.db.set('together_fellowship/off53_b2', { type: 'officer', date: '2027-05-15', title: '부서장 임원교제', officerType: '부서장 임원교제', people: ['김임원b', '박부서원s'], body: '둘째 부서장 모임', author: '최성영', authorKey: me53.key, createdAt: 1002 });
    await C.db.set('together_fellowship/off53_c1', { type: 'officer', date: '2027-05-10', title: '청년전체 임원교제', officerType: '청년전체 임원교제', people: [], body: '청년 전체 모임', author: '최성영', authorKey: me53.key, createdAt: 1003 });
    await C.db.set('together_fellowship/off53_v1', { type: 'visit', date: '2027-05-11', title: '김성도 가정 심방', people: ['박부서원s'], body: '심방 내용', author: '최성영', authorKey: me53.key, createdAt: 1004 });
    await flush(4);
    if (C._ignorePop) C._ignorePop = 0;

    /* ---------- ① 포스터는 부서교제록(dept)에만 — 임원교제·심방교제에는 포스터 UI 없음 ---------- */
    C.ui.tab = 'fellowship'; C.ui.fellowshipType = 'officer'; F.state.officer = { q: '', from: '', to: '', kind: '' }; F.render(doc.getElementById('app'));
    const offHtml53 = F.listHtml('officer');
    ok(offHtml53.indexOf('fp-card-bt') < 0 && offHtml53.indexOf('openPoster') < 0 && offHtml53.indexOf('🖼') < 0 && offHtml53.indexOf('포스터') < 0, '① 임원교제 카드: 포스터 버튼·포스터 진입 없음');
    await openNew63('officer'); await flush(2);
    ok(!doc.querySelector('#modalRoot #fPosterBtn') && !doc.querySelector('#modalRoot .fp-ov'), '① 임원교제 폼: 🖼 포스터 버튼 없음(포스터 편집기 안 열림)');
    has(doc.querySelector('#modalRoot .modal-actions') ? doc.querySelector('#modalRoot .modal-actions').textContent : '', '저장', '① 임원교제 폼: 취소·저장 버튼만');
    C.closeModal(); await flush(6); if (C._ignorePop) C._ignorePop = 0;
    C.ui.fellowshipType = 'visit'; F.state.visit = { q: '', from: '', to: '' }; F.render(doc.getElementById('app'));
    const visHtml53 = F.listHtml('visit');
    ok(visHtml53.indexOf('fp-card-bt') < 0 && visHtml53.indexOf('openPoster') < 0 && visHtml53.indexOf('🖼') < 0 && visHtml53.indexOf('포스터') < 0, '① 심방교제 카드: 포스터 버튼·포스터 진입 없음');
    await openNew63('visit'); await flush(2);
    ok(!doc.querySelector('#modalRoot #fPosterBtn') && !doc.querySelector('#modalRoot .fp-ov'), '① 심방교제 폼: 🖼 포스터 버튼 없음');
    C.closeModal(); await flush(6); if (C._ignorePop) C._ignorePop = 0;
    /* 직접 호출도 막힌다: 임원/심방 포스터 열기·비통합 TGPoster.open 차단 */
    F.openPoster('off53_b1'); await flush(2);
    ok(!doc.querySelector('.fp-ov'), '① 임원교제록 openPoster 직접 호출 → 포스터 열리지 않음');
    F.openPoster('off53_v1'); await flush(2);
    ok(!doc.querySelector('.fp-ov'), '① 심방교제록 openPoster 직접 호출 → 포스터 열리지 않음');
    win.TGPoster.open({ entry: { date: '2026-12-22', title: 'x' } });
    ok(!doc.querySelector('.fp-ov'), '① TGPoster.open: unifiedDept 아니면 열리지 않음(부서교제 전용)');
    /* 부서교제록 포스터는 그대로 유지 */
    C.ui.fellowshipType = 'dept'; F.render(doc.getElementById('app'));
    const deptHtml53 = F.listHtml('dept');
    ok(deptHtml53.indexOf('fp-pv-static') >= 0 && deptHtml53.indexOf('fPosterImg_') >= 0 && deptHtml53.indexOf('fp-card-bt') < 0, '① 부서교제록 카드: 완성된 포스터 미리보기·이미지 저장 그대로 유지');
    await openNew63('dept'); await flush(4);
    ok(!!doc.querySelector('.fp-ov') && !!doc.getElementById('fpPoster') && !!doc.getElementById('fpSaveImg') && !!doc.getElementById('fpDbSave'), '① 부서교제록 통합 포스터 화면 정상 열림(이미지 저장·저장 버튼 유지)');
    doc.getElementById('fpClose').click(); await flush(12); await new Promise(r => setTimeout(r, 20)); await flush(4); if (C._ignorePop) C._ignorePop = 0;

    /* ---------- ② 임원교제 참석 체크 후 이름 이중 표시 버그 수정 ---------- */
    const memG53 = A.members(true).filter(m => m.gender);
    const mA53 = memG53[0], mB53 = memG53[1];
    const dA53 = A.displayName(mA53), dB53 = A.displayName(mB53);
    ok(dA53 !== mA53.name && dB53 !== mB53.name, '② 준비: 접미사 있는 부서원 — ' + dA53 + ' / ' + dB53);
    /* 저장된 이름(접미사 b/s) + 계정 이름(접미사 없음)이 섞여 중복 저장된 기존 기록 */
    await C.db.set('together_fellowship/off53_dup', { type: 'officer', date: '2027-05-20', title: '동행부 임원교제', officerType: '동행부 임원교제', people: [dA53, mA53.name, dB53, dB53], body: '중복 이름 기록', author: '최성영', authorKey: me53.key, createdAt: 1005 });
    await flush(4);
    C.ui.fellowshipType = 'officer'; F.state.officer = { q: '', from: '', to: '', kind: '' }; F.render(doc.getElementById('app'));
    const dupBox53 = doc.createElement('div'); dupBox53.innerHTML = F.listHtml('officer');
    const dupCard53 = dupBox53.querySelector('.fcard[data-id="off53_dup"]');
    ok(!!dupCard53 && dupCard53.querySelectorAll('.person-chip').length === 2, '② 카드: 중복 저장된 참석자 이름이 1번씩만 보임(2명)');
    has(dupCard53 ? dupCard53.textContent : '', '총 2명', '② 카드: 총 인원 2명(중복 제거)');
    F.openForm('officer', 'off53_dup'); await flush(2);
    let chip53 = Array.from(doc.querySelectorAll('#fPeopleBox .person-toggle')).map(b => b.getAttribute('data-p'));
    eq(chip53.length, new Set(chip53).size, '② 수정 폼: 참석자 칩 이름 중복 0');
    eq(chip53.filter(n => n === dA53).length, 1, '② 수정 폼: ' + dA53 + ' 칩 1개(계정 이름·저장 이름이 합쳐져 중복 없음)');
    eq(Array.from(doc.querySelectorAll('#fPeopleBox .person-toggle.on')).map(b => (b.textContent || '').replace('✓ ', '').trim()).sort(), [dA53, dB53].sort(), '② 수정 폼: 저장된 참석자 2명만 선택 상태');
    /* 참석 체크(토글) 후에도 이름은 하나만 */
    const pickOff53 = F.officerPool().find(n => n !== dA53 && n !== dB53) || '새임원';
    if (pickOff53 === '새임원') { doc.getElementById('fPeopleAdd').value = '새임원'; F.addPerson(); }
    F.togglePerson(pickOff53); await flush(2);
    const onAfter53 = Array.from(doc.querySelectorAll('#fPeopleBox .person-toggle.on')).map(b => b.getAttribute('data-p'));
    eq(onAfter53.filter(n => n === pickOff53).length, 1, '② 참석 체크 후: ' + pickOff53 + ' 1명만 선택');
    eq(onAfter53.length, new Set(onAfter53).size, '② 참석 체크 후: 선택된 이름 중복 0');
    eq(F.form.people.length, new Set(F.form.people).size, '② 폼 상태 people 중복 0');
    /* 같은 사람을 다시 체크하면 해제되고 다시 체크해도 1개 */
    F.togglePerson(pickOff53); eq(F.form.people.indexOf(pickOff53) < 0, true, '② 다시 누르면 해제');
    F.togglePerson(pickOff53); eq(F.form.people.filter(n => n === pickOff53).length, 1, '② 다시 체크해도 1개');
    setInputs({ fDate: '2027-05-20' });
    await F.saveForm(); await flush(6);
    const dupSaved53 = fb.db.together_fellowship.off53_dup;
    eq(dupSaved53.people.length, new Set(dupSaved53.people).size, '② 저장 people: 이름 중복 0');
    eq(dupSaved53.people.slice().sort(), [dA53, dB53, pickOff53].sort(), '② 저장 people: 참석한 3명만(표준 이름)');
    F.openForm('officer', 'off53_dup'); await flush(2);
    chip53 = Array.from(doc.querySelectorAll('#fPeopleBox .person-toggle')).map(b => b.getAttribute('data-p'));
    eq(chip53.length, new Set(chip53).size, '② 저장 후 수정 폼을 다시 열어도 칩 중복 0');
    eq(Array.from(doc.querySelectorAll('#fPeopleBox .person-toggle.on')).length, 3, '② 저장 후 다시 열면 참석자 3명 선택');
    C.closeModal(); await flush(6); if (C._ignorePop) C._ignorePop = 0;

    /* ---------- ③ 임원교제 3종 선택 → 제목 자동 설정 + 기존 기록 호환 ---------- */
    eq(F.OFFICER_TYPES, ['동행부 임원교제', '청년전체 임원교제', '부서장 임원교제'], '③ 임원교제 3종 목록');
    eq(F.officerTypeOf({ title: '12월 임원 교제' }), '동행부 임원교제', '③ 호환: 제목에 키워드 없으면 동행부 임원교제');
    eq(F.officerTypeOf({ title: '청년회 전체 임원 모임' }), '청년전체 임원교제', '③ 호환: 제목에 청년 전체 임원 → 청년전체 임원교제');
    eq(F.officerTypeOf({ title: '부서장 모임' }), '부서장 임원교제', '③ 호환: 제목에 부서장 → 부서장 임원교제');
    eq(F.officerTypeOf({ title: '동행부 임원교제' }), '동행부 임원교제', '③ 호환: 제목 = 동행부 임원교제');
    eq(F.officerTypeOf({ officerType: '부서장 임원교제', title: 'x' }), '부서장 임원교제', '③ officerType 있으면 그 값 우선');
    await openNew63('officer'); await flush(2);
    ok(!doc.getElementById('fTitle'), '③ 임원교제 폼: 기존 수동 제목 입력칸(fTitle) 제거');
    eq(Array.from(doc.querySelectorAll('#fOffTypes .chip')).map(b => b.textContent.trim()), ['동행부 임원교제', '청년전체 임원교제', '부서장 임원교제'], '③ 임원교제 폼: 3종 선택 칩');
    eq(doc.getElementById('fOffType_0').classList.contains('active'), true, '③ 기본 선택 = 동행부 임원교제');
    has(doc.getElementById('fOffType_2').getAttribute('onclick'), 'TG.fellowship.setOfficerType', '③ 종류 칩 onclick → setOfficerType');
    F.setOfficerType(doc.getElementById('fOffType_2').getAttribute('data-ot')); await flush(2);
    eq(F.form.officerType, '부서장 임원교제', '③ 3종 중 부서장 임원교제 선택 → 상태 반영');
    eq(doc.getElementById('fOffType_2').classList.contains('active') && !doc.getElementById('fOffType_0').classList.contains('active'), true, '③ 선택 칩 active 이동');
    setInputs({ fDate: '2027-05-22', fPlace: '청년부실', fBody: '부서장 모임 나눔' });
    await F.saveForm(); await flush(6);
    const newOff53 = Object.entries(fb.db.together_fellowship).filter(([, v]) => v.type === 'officer' && v.date === '2027-05-22');
    eq(newOff53.length, 1, '③ 임원교제 새 기록 저장');
    const off53NewId = newOff53[0][0];
    eq(newOff53[0][1].title, '부서장 임원교제', '③ 선택한 종류가 제목(title)으로 저장');
    eq(newOff53[0][1].officerType, '부서장 임원교제', '③ officerType도 함께 저장');
    /* 한 번 더: 다른 종류로 새 기록 */
    await openNew63('officer'); await flush(2);
    F.setOfficerType(doc.getElementById('fOffType_1').getAttribute('data-ot')); await flush(2);
    setInputs({ fDate: '2027-05-23', fBody: '전체 임원 나눔' });
    await F.saveForm(); await flush(6);
    const off53New2 = Object.entries(fb.db.together_fellowship).filter(([, v]) => v.type === 'officer' && v.date === '2027-05-23');
    eq(off53New2.length && off53New2[0][1].title, '청년전체 임원교제', '③ 청년전체 임원교제 선택 → 제목도 청년전체 임원교제');
    const off53New2Id = off53New2.length ? off53New2[0][0] : '';

    /* ---------- ④ 유형별 독립 번호(#1, #2…) ---------- */
    await C.db.set('together_fellowship/off53_b3', { type: 'officer', date: '2027-04-01', title: '부서장 임원교제', officerType: '부서장 임원교제', people: [], body: '더 이른 부서장 모임', author: '최성영', authorKey: me53.key, createdAt: 1000 });
    await flush(4);
    const numMap53 = F.officerNumberMap();
    eq(numMap53.off53_b3, 1, '④ 부서장 임원교제: 가장 오래된 기록 = #1');
    eq(numMap53.off53_b1, 2, '④ 부서장 임원교제: 다음 기록 = #2');
    eq(numMap53.off53_b2, 3, '④ 부서장 임원교제: 최신 = #3');
    eq(numMap53[off53NewId], 4, '④ 부서장 임원교제: 새로 저장한 05-22 기록 = #4');
    eq(numMap53.off53_c1, 1, '④ 청년전체 임원교제: 별도 번호 #1 (부서장 #1과 독립)');
    eq(numMap53[off53New2Id], 2, '④ 청년전체 임원교제: 다음 기록 = #2');
    ok(numMap53.off53_v1 === undefined, '④ 심방교제는 임원교제 유형별 번호에 섞이지 않음');
    eq(numMap53.off53_dup, F.entries('officer').filter(e => F.officerTypeOf(e) === '동행부 임원교제').sort((a, b) => String(a.date).localeCompare(String(b.date)) || (a.createdAt || 0) - (b.createdAt || 0) || String(a.id).localeCompare(String(b.id))).findIndex(e => e.id === 'off53_dup') + 1, '④ 동행부 임원교제 번호는 동행부 유형 안에서만 매겨진다');
    C.ui.fellowshipType = 'officer'; F.state.officer = { q: '', from: '', to: '', kind: '' }; F.render(doc.getElementById('app'));
    const listHtml53 = F.listHtml('officer');
    const box53 = doc.createElement('div'); box53.innerHTML = listHtml53;
    const cardB2 = box53.querySelector('.fcard[data-id="off53_b2"]');
    const cardC1 = box53.querySelector('.fcard[data-id="off53_c1"]');
    const cardB3 = box53.querySelector('.fcard[data-id="off53_b3"]');
    eq(cardB2.querySelector('.fcard-title').textContent.replace(/\s+/g, ' ').trim(), '3번 부서장 임원교제', '1225-63: 카드 제목: 3번 부서장 임원교제(번호가 제목 앞)');
    eq(cardC1.querySelector('.fcard-title').textContent.replace(/\s+/g, ' ').trim(), '1번 청년전체 임원교제', '1225-63: 카드 제목: 1번 청년전체 임원교제(번호가 제목 앞)');
    eq(cardB3.querySelector('.fcard-title').textContent.replace(/\s+/g, ' ').trim(), '1번 부서장 임원교제', '1225-63: 카드 제목: 1번 부서장 임원교제(번호가 제목 앞)');
    ok(!!cardB2.querySelector('#fOffNo_off53_b2') && cardB2.querySelector('#fOffNo_off53_b2').textContent === '3번', '1225-62: 유형별 번호 뱃지(3번 — # 표기 제거)');
    /* 검색·필터 중에도 유형별 번호는 그대로 유지된다 */
    F.state.officer.q = '둘째'; await flush(2);
    const filtHtml53 = F.listHtml('officer');
    ok(filtHtml53.indexOf('off53_b2') >= 0 && filtHtml53.indexOf('fOffNo_off53_b2">3번') >= 0 && filtHtml53.indexOf('off53_b3') < 0, '1225-62: 검색해서 1건만 보여도 번호 유지(3번)');
    F.state.officer.q = '';

    /* ---------- ⑤ 분류 필터 칩·건수 ---------- */
    F.state.officer = { q: '', from: '', to: '', kind: '' }; F.render(doc.getElementById('app'));
    const counts53 = F.officerCounts();
    const bCount53 = F.entries('officer').filter(e => F.officerTypeOf(e) === '부서장 임원교제').length;
    const cCount53 = F.entries('officer').filter(e => F.officerTypeOf(e) === '청년전체 임원교제').length;
    const dCount53 = F.entries('officer').filter(e => F.officerTypeOf(e) === '동행부 임원교제').length;
    eq(counts53.byType['부서장 임원교제'], bCount53, '⑤ 필터 건수: 부서장 임원교제 ' + bCount53 + '건');
    eq(counts53.byType['청년전체 임원교제'], cCount53, '⑤ 필터 건수: 청년전체 임원교제 ' + cCount53 + '건');
    eq(counts53.byType['동행부 임원교제'], dCount53, '⑤ 필터 건수: 동행부 임원교제 ' + dCount53 + '건');
    eq(counts53.total, bCount53 + cCount53 + dCount53, '⑤ 필터 전체 = 3종 합계');
    const kindsBox = doc.getElementById('fOffKinds');
    ok(!!kindsBox && kindsBox.querySelectorAll('.f-offfilter').length === 4, '⑤ 임원교제 분류 필터 칩 4개(전체 + 3종)');
    eq(Array.from(kindsBox.querySelectorAll('.f-offfilter')).map(b => b.textContent.replace(/\s+/g, ' ').trim()), ['전체 ' + counts53.total, '동행부 임원교제 ' + dCount53, '청년전체 임원교제 ' + cCount53, '부서장 임원교제 ' + bCount53], '⑤ 필터 칩 라벨·건수 표시');
    eq(kindsBox.querySelector('.f-offfilter.active').getAttribute('data-okind'), '', '⑤ 기본 필터 = 전체');
    const chipB53 = kindsBox.querySelector('.f-offfilter[data-okind="부서장 임원교제"]');
    has(chipB53.getAttribute('onclick'), 'TG.fellowship.setOfficerKind', '⑤ 필터 칩 onclick → setOfficerKind');
    F.setOfficerKind(chipB53.getAttribute('data-okind')); await flush(2);
    eq(F.state.officer.kind, '부서장 임원교제', '⑤ 부서장 임원교제 필터 선택 → 상태 반영');
    eq(F.filtered('officer').map(e => e.id).sort(), ['off53_b1', 'off53_b2', 'off53_b3', off53NewId].sort(), '⑤ 부서장 필터: 해당 유형 기록만 표시');
    eq(doc.querySelector('#fOffKinds .f-offfilter.active').getAttribute('data-okind'), '부서장 임원교제', '⑤ 선택한 필터 칩 active');
    has(doc.querySelector('#fList_officer') ? doc.querySelector('#fList_officer').textContent : '', '부서장 임원교제', '⑤ 목록에 부서장 임원교제 카드');
    ok(doc.querySelector('#fList_officer') && doc.querySelector('#fList_officer').textContent.indexOf('청년전체 임원교제') < 0, '⑤ 부서장 필터 목록에 다른 유형 없음');
    has(doc.querySelector('[data-ftype="officer"] .card-sub') ? doc.querySelector('[data-ftype="officer"] .card-sub').textContent : '', '· ' + bCount53 + '건', '⑤ 헤더 건수도 필터 반영(' + bCount53 + '건)');
    F.setOfficerKind('청년전체 임원교제'); await flush(2);
    eq(F.filtered('officer').map(e => e.id).sort(), ['off53_c1', off53New2Id].sort(), '⑤ 청년전체 필터: 해당 유형 기록만');
    /* 검색 + 분류 함께 */
    F.state.officer.q = '부서장'; F.refreshList('officer'); await flush(2);
    eq(F.filtered('officer').length, 0, '⑤ 청년전체 필터 + 부서장 검색 = 0건');
    has(doc.querySelector('#fList_officer') ? doc.querySelector('#fList_officer').textContent : '', '검색·분류 조건에 맞는 기록이 없습니다', '⑤ 조건에 맞는 기록 없음 안내');
    F.state.officer.q = '';
    F.setOfficerKind(''); await flush(2);
    eq(F.filtered('officer').length, counts53.total, '⑤ 전체 필터: 모든 임원교제 표시');
    eq(F.state.officer.kind, '', '⑤ 전체 필터 상태');

    /* ---------- ⑥ 부서원 순서 이동: 이동 중 저장 0회 · 「순서 저장」 1회 일괄 · 취소 원복 ---------- */
    A._pendingOrder = null;
    C.ui.tab = 'meeting'; C.ui.aView = 'check';
    A.openMembers(); await flush(4);
    const savedIds53 = A.memberRowIds(doc.getElementById('memberList'));
    ok(savedIds53.length >= 3, '⑥ 준비: 부서원 목록 ' + savedIds53.length + '명');
    ok(doc.getElementById('memberOrderBar') && doc.getElementById('memberOrderBar').hidden, '⑥ 변경 없으면 순서 저장 바 숨김');
    const logStart53 = fb.log.length;
    const ordersBefore53 = savedIds53.map(id => fb.db.together_members[id].order);
    /* 1차 이동(로컬) */
    const movedA53 = [savedIds53[2], savedIds53[0], savedIds53[1]].concat(savedIds53.slice(3));
    A.stageOrder(movedA53); await flush(2);
    ok(A.hasPendingOrder(), '⑥ 순서 이동 → 미저장 변경 표시');
    eq(doc.getElementById('memberOrderBar').hidden, false, '⑥ 변경 생김 → 순서 저장 바 표시');
    has(doc.getElementById('memberOrderBar').textContent, '변경된 순서가 있어요', '⑥ 저장 바 문구');
    ok(!!doc.getElementById('memberOrderSave') && !!doc.getElementById('memberOrderCancel'), '⑥ 저장 바에 취소·순서 저장 버튼');
    eq(fb.log.slice(logStart53).length, 0, '⑥ 이동 직후 Firebase 쓰기 0회');
    eq(savedIds53.map(id => fb.db.together_members[id].order), ordersBefore53, '⑥ 이동 직후 Firebase order 그대로(아직 저장 안 함)');
    /* 2차 이동(또 다른 순서) → 여전히 쓰기 0회 */
    const movedB53 = [savedIds53[1], savedIds53[2], savedIds53[0]].concat(savedIds53.slice(3));
    A.stageOrder(movedB53); await flush(2);
    eq(fb.log.slice(logStart53).length, 0, '⑥ 여러 번 이동해도 Firebase 쓰기 0회(계속 0)');
    /* 목록을 다시 열어도 임시 순서 유지(저장 전까지 사라지지 않음) */
    A.openMembers(); await flush(4);
    eq(A.memberRowIds(doc.getElementById('memberList')), movedB53, '⑥ 다시 열어도 임시 순서 유지');
    eq(doc.getElementById('memberOrderBar').hidden, false, '⑥ 다시 열어도 저장 바 표시');
    eq(fb.log.slice(logStart53).length, 0, '⑥ 다시 열어도 Firebase 쓰기 0회');
    /* 취소 → 원래 저장된 순서로 원복 */
    has(doc.getElementById('memberOrderCancel').getAttribute('onclick'), 'TG.attendance.cancelOrder', '⑥ 취소 버튼 onclick → cancelOrder');
    A.cancelOrder(); await flush(8);
    ok(!A.hasPendingOrder() && A._pendingOrder === null, '⑥ 취소 → 임시 순서 비움');
    eq(A.memberRowIds(doc.getElementById('memberList')), savedIds53, '⑥ 취소 → 원래 저장된 순서로 원복');
    eq(doc.getElementById('memberOrderBar').hidden, true, '⑥ 취소 후 저장 바 숨김');
    eq(fb.log.slice(logStart53).length, 0, '⑥ 취소 → Firebase 쓰기 0회');
    /* 다시 이동 후 「순서 저장」 → 한 번의 multi-path PATCH로 일괄 저장 */
    A.stageOrder(movedA53); await flush(2);
    has(doc.getElementById('memberOrderSave').getAttribute('onclick'), 'TG.attendance.saveOrder', '⑥ 순서 저장 버튼 onclick → saveOrder');
    const logBeforeSave53 = fb.log.length;
    await A.saveOrder();
    await flush(30); await new Promise(r => setTimeout(r, 20)); await flush(10);
    const writeLogs53 = fb.log.slice(logBeforeSave53).filter(l => l.m === 'PATCH' || l.m === 'PUT' || l.m === 'POST' || l.m === 'DELETE');
    eq(writeLogs53.length, 1, '⑥ 순서 저장 클릭 → Firebase 쓰기 1회(일괄 저장)');
    eq(writeLogs53[0].m + ' ' + writeLogs53[0].p, 'PATCH together_members', '⑥ 한 번의 multi-path PATCH(together_members)');
    eq(movedA53.map(id => fb.db.together_members[id].order), movedA53.map((_, i) => i + 1), '⑥ 저장 → order 1..N 반영');
    ok(!A.hasPendingOrder() && A._pendingOrder === null, '⑥ 저장 성공 → 임시 순서 비움');
    eq(doc.getElementById('memberOrderBar').hidden, true, '⑥ 저장 후 저장 바 숨김');
    has(doc.getElementById('toastRoot').textContent, '부서원 순서를 저장했습니다', '⑥ 저장 성공 토스트');
    eq(A.memberRowIds(doc.getElementById('memberList')), movedA53, '⑥ 저장 후 목록도 이동한 순서');
    eq(A.members(false).map(m => m.id), movedA53.filter(id => fb.db.together_members[id] && fb.db.together_members[id].active !== false), '⑥ 부서원 목록 정렬도 저장된 order 순');
    /* 직접 호출(applyOrder)도 단일 요청 */
    const changedBefore53 = savedIds53.filter((id, i) => Number(fb.db.together_members[id].order) !== i + 1).length;
    const logApply53 = fb.log.length;
    const nApply53 = await A.applyOrder(savedIds53); await flush(6);
    eq(nApply53, changedBefore53, '⑥ applyOrder: order 가 바뀐 인원 수만 반환(' + changedBefore53 + '명)');
    eq(fb.log.slice(logApply53).filter(l => l.m === 'PATCH').length, 1, '⑥ applyOrder: PATCH 1회로 일괄');
    eq(savedIds53.map(id => fb.db.together_members[id].order), savedIds53.map((_, i) => i + 1), '⑥ applyOrder → order 1..N 저장');
    C.closeModal(); await flush(8); if (C._ignorePop) C._ignorePop = 0;
    A._pendingOrder = null;

    /* 정리 */
    for (const k of ['off53_b1', 'off53_b2', 'off53_b3', 'off53_c1', 'off53_v1', 'off53_dup', off53NewId, off53New2Id]) { try { await C.db.del('together_fellowship/' + k); } catch (err) {} }
    C.ui.tab = 'home'; C.ui.fellowshipType = 'events';
    await flush(4);
  }

  /* ============ 30.10. 1225-54: 임원교제 태그 설정 · 부서교제 내용 자동 연동 · 월간 달력 우선 병합 · 심방 밴드 복사 · 임원/심방 사진 · 출석부 구원생일·심방 배지 ============ */
  console.log('30.10) 1225-54 임원교제 태그 설정·부서교제 내용 연동·월간 병합·심방 복사·사진·출석부 배지');
  {
    const css54 = fs.readFileSync(path.join(ROOT, 'styles.css'), 'utf8');
    const idx54 = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
    const sw54 = fs.readFileSync(path.join(ROOT, 'sw.js'), 'utf8');
    has(idx54, 'fellowship.js?v=1225-80', 'index.html: fellowship.js?v=1225-80');
    has(idx54, 'styles.css?v=1225-80', 'index.html: styles.css?v=1225-80');
    has(idx54, 'attendance.js?v=1225-80', 'index.html: attendance.js?v=1225-80');
    has(sw54, "var CACHE = 'together-v1225-80'", 'sw.js CACHE 1225-54');
    eq(C.VERSION, '1225-80', 'core VERSION 1225-54');
    has(css54, '.off-dot', 'CSS: 임원교제 태그 색상 점');
    has(css54, '.f-photo-grid', 'CSS: 임원/심방 사진 썸네일 그리드');
    has(css54, '.att-badge.att-birth', 'CSS: 출석부 구원생일 배지');

    if (!C.auth.me() || C.auth.me().id !== 'choe') { try { Auth._doLogout(); } catch (err) {} await Auth.login('choe', '5678', true); }
    const me54 = C.auth.me();
    const TP54 = win.TGPoster;
    const sleep54 = (ms) => new Promise(r => setTimeout(r, ms));
    const setI54 = (id, v) => { const e = doc.getElementById(id); e.value = v; e.dispatchEvent(new win.Event('input', { bubbles: true })); };
    const clickE54 = (e) => e.dispatchEvent(new win.MouseEvent('click', { bubbles: true }));
    const DOW54 = ['일', '월', '화', '수', '목', '금', '토'];
    const md54 = (d) => { const p = d.split('-').map(Number); return p[1] + '/' + p[2] + ' (' + DOW54[new Date(p[0], p[1] - 1, p[2]).getDay()] + ')'; };
    const full54 = (d) => { const p = d.split('-').map(Number); return p[0] + '년 ' + p[1] + '월 ' + p[2] + '일 (' + DOW54[new Date(p[0], p[1] - 1, p[2]).getDay()] + ')'; };
    const closeFp54 = async () => { const b = doc.getElementById('fpClose'); if (b) b.click(); await flush(12); await sleep54(20); await flush(4); if (C._ignorePop) C._ignorePop = 0; };
    if (C._ignorePop) C._ignorePop = 0;

    /* ---------- ① 임원교제 태그(종류) 이름·색상 직접 설정 ---------- */
    await C.db.del('together_meta/officer_types'); await flush(4);
    for (const k of ['ot54_a', 'ot54_b', 'ot54_c', 'ot54_d', 'ot54_dept_old', 'ot54_dept_auto']) { try { await C.db.del('together_fellowship/' + k); } catch (err) {} }
    await C.db.set('together_fellowship/ot54_a', { type: 'officer', date: '2027-08-01', title: '부서장 임원교제', officerType: '부서장 임원교제', people: ['김임원b'], body: 'a', author: '최성영', authorKey: me54.key, createdAt: 1 });
    await C.db.set('together_fellowship/ot54_b', { type: 'officer', date: '2027-08-08', title: '부서장 임원교제', officerType: '부서장 임원교제', people: ['김임원b'], body: 'b', author: '최성영', authorKey: me54.key, createdAt: 2 });
    await C.db.set('together_fellowship/ot54_c', { type: 'officer', date: '2027-08-03', title: '동행부 임원교제', people: [], body: 'c', author: '최성영', authorKey: me54.key, createdAt: 3 });
    await C.db.set('together_fellowship/ot54_d', { type: 'officer', date: '2027-08-10', title: '12월 임원 교제', people: [], body: 'd', author: '최성영', authorKey: me54.key, createdAt: 4 });
    await flush(4);
    eq(F.officerTypes().map(t => [t.id, t.name, t.color]), [['dept_off', '동행부 임원교제', '#2563eb'], ['all_off', '청년전체 임원교제', '#059669'], ['head_off', '부서장 임원교제', '#7c3aed']], '임원교제 태그 기본 3종(id·이름·색상)');
    eq(F.officerTypeRecord(C.data.together_fellowship.ot54_a).id, 'head_off', '기존 기록(이름만) → head_off 매칭');
    eq(F.officerTypeIdOf(C.data.together_fellowship.ot54_d), 'dept_off', '키워드 없는 예전 기록 → 기본(dept_off)');
    C.ui.tab = 'fellowship'; C.ui.fellowshipType = 'officer'; F.state.officer = { q: '', from: '', to: '', kind: '' }; F.render(doc.getElementById('app')); await flush(2);
    ok(!!doc.getElementById('fOffTypesBtn') && doc.getElementById('fOffTypesBtn').textContent.indexOf('종류 설정') >= 0 && doc.getElementById('fOffTypesBtn').getAttribute('onclick').indexOf('openOfficerTypes') >= 0, '임원교제 화면에 ⚙ 종류 설정 버튼');
    F.openOfficerTypes(); await flush(2);
    ok(!!doc.getElementById('offTypesModal') && !!doc.getElementById('offTypesBody'), '임원교제 태그 설정 모달 열림');
    eq(doc.querySelectorAll('#offTypesBody .off-type-row').length, 3, '설정 모달: 기본 태그 3행');
    eq(doc.getElementById('offTypeName_2').value, '부서장 임원교제', '설정 모달: 태그 이름 입력칸');
    eq([doc.getElementById('offTypeColor_2').type, doc.getElementById('offTypeColor_2').value], ['color', '#7c3aed'], '설정 모달: input[type=color] 색상 피커');
    eq(doc.querySelectorAll('#offTypeSw_2 .off-swatch').length, F.OFFICER_COLOR_PRESETS.length, '설정 모달: 프리셋 색상 팔레트');
    ok(!!doc.getElementById('offTypeAddBtn') && doc.getElementById('offTypeAddBtn').textContent.indexOf('태그 추가') >= 0 && !!doc.getElementById('offTypesSave'), '+ 태그 추가 · 저장 버튼');
    /* 이름·색상 변경 + 태그 추가 + 삭제 */
    F.setOfficerTypeDraftName(2, '팀장 임원교제');
    F.setOfficerTypeDraftColor(2, '#dc2626'); await flush(1);
    eq(F._offDraft[2].color, '#dc2626', '색상 변경 → 초안 반영');
    ok(doc.getElementById('offTypeSw_2').querySelector('.off-swatch[data-color="#dc2626"]').classList.contains('on'), '색상 팔레트 선택 표시 on');
    F.addOfficerTypeDraft(); await flush(1);
    eq(F._offDraft.length, 4, '+ 태그 추가 → 4개');
    F.setOfficerTypeDraftName(3, '기도 임원모임');
    F.setOfficerTypeDraftColor(3, '#0891b2');
    F.addOfficerTypeDraft(); await flush(1);
    eq(F._offDraft.length, 5, '태그 한 번 더 추가 → 5개');
    F.setOfficerTypeDraftName(4, '임시 태그');
    F.deleteOfficerTypeDraft(4); await flush(1);
    eq(F._offDraft.length, 4, '태그 삭제 → 4개');
    eq(await F.saveOfficerTypes(), true, '태그 설정 저장 성공'); await flush(8);
    const otMeta54 = fb.db.together_meta.officer_types;
    eq(otMeta54.length, 4, 'together_meta/officer_types 에 4개 태그 저장');
    eq([otMeta54[2].id, otMeta54[2].name, otMeta54[2].color], ['head_off', '팀장 임원교제', '#dc2626'], '이름·색상 변경 저장');
    const newTag54 = otMeta54[3];
    eq([newTag54.name, newTag54.color], ['기도 임원모임', '#0891b2'], '새 태그 이름·색상 저장');
    ok(newTag54.id && newTag54.id !== 'dept_off' && newTag54.id !== 'head_off', '새 태그 id 생성');
    ok(!doc.getElementById('offTypesModal') && !doc.querySelector('#modalRoot .modal-box'), '저장 후 설정 모달 닫힘');
    has(doc.getElementById('toastRoot').textContent, '임원교제 태그를 저장했습니다', '태그 저장 토스트');
    eq([fb.db.together_fellowship.ot54_a.officerType, fb.db.together_fellowship.ot54_a.officerTypeId], ['팀장 임원교제', 'head_off'], '이름 변경 → 기존 기록 officerType/officerTypeId 보정');
    eq([fb.db.together_fellowship.ot54_c.officerType, fb.db.together_fellowship.ot54_c.officerTypeId], ['동행부 임원교제', 'dept_off'], '기존 기록에 officerTypeId 보정');
    eq(F.officerTypeOf(fb.db.together_fellowship.ot54_a), '팀장 임원교제', '기존 기록 → 새 태그 이름으로 분류');
    const num54 = F.officerNumberMap();
    eq([num54.ot54_a, num54.ot54_b, num54.ot54_c, num54.ot54_d], [1, 2, 1, 2], '이름 변경 후에도 유형별 번호 유지(팀장 #1·#2 / 동행부 #1·#2)');
    /* 필터 칩·카드·작성 폼에 즉시 반영 */
    F.render(doc.getElementById('app')); await flush(2);
    const chips54 = Array.from(doc.querySelectorAll('#fOffKinds .f-offfilter'));
    eq(chips54.map(b => b.getAttribute('data-okind')), ['', '동행부 임원교제', '청년전체 임원교제', '팀장 임원교제', '기도 임원모임'], '필터 칩: 설정한 태그 이름 반영');
    eq(chips54[3].textContent.replace(/\s+/g, ' ').trim(), '팀장 임원교제 ' + F.officerCounts().byType['팀장 임원교제'], '필터 칩 라벨·건수');
    ok(!!chips54[3].querySelector('.off-dot') && chips54[3].getAttribute('style').indexOf('#dc2626') >= 0, '필터 칩에 태그 색상 점');
    const list54 = F.listHtml('officer');
    ok(list54.indexOf('팀장 임원교제') >= 0 && list54.indexOf('border-left-color:#dc2626') >= 0 && list54.indexOf('background:#dc2626') >= 0, '카드 제목·왼쪽 띠에 태그 색상 반영');
    ok(list54.indexOf('<span class="entry-no off-no" id="fOffNo_ot54_a">1번</span> <i class="off-dot" style="background:#dc2626" aria-hidden="true"></i>팀장 임원교제') >= 0, '1225-63: 카드 제목: [1번] 태그점 태그이름 — 번호가 제목 앞');
    await openNew63('officer'); await flush(2);
    eq(Array.from(doc.querySelectorAll('#fOffTypes .f-offtype')).map(b => b.textContent.trim()), ['동행부 임원교제', '청년전체 임원교제', '팀장 임원교제', '기도 임원모임'], '작성 폼: 설정한 태그 선택 칩');
    ok(doc.getElementById('fOffType_2').getAttribute('style').indexOf('#dc2626') >= 0 && !!doc.querySelector('#fOffType_2 .off-dot'), '작성 폼 칩에 태그 색상');
    F.setOfficerType('기도 임원모임');
    eq(F.form.officerType, '기도 임원모임', '새 태그 선택 → 폼 상태');
    setInputs({ fDate: '2027-08-20', fPlace: '청년부실', fBody: '새 태그 나눔' });
    await F.saveForm(); await flush(8);
    const savedNew54 = Object.entries(fb.db.together_fellowship).find(([, v]) => v.type === 'officer' && v.date === '2027-08-20');
    ok(!!savedNew54, '새 태그로 임원교제 기록 저장');
    eq([savedNew54[1].title, savedNew54[1].officerType, savedNew54[1].officerTypeId], ['기도 임원모임', '기도 임원모임', newTag54.id], '저장: 새 태그 이름·id');
    /* 태그 삭제 → 그 태그 기록은 기본 태그로 안전 표시 */
    F.openOfficerTypes(); await flush(2);
    F.deleteOfficerTypeDraft(3); await flush(1);
    eq(F._offDraft.length, 3, '태그 삭제 초안 3개');
    eq(await F.saveOfficerTypes(), true, '태그 삭제 저장'); await flush(8);
    eq(fb.db.together_meta.officer_types.length, 3, '삭제 후 태그 3개');
    eq([fb.db.together_fellowship[savedNew54[0]].officerType, fb.db.together_fellowship[savedNew54[0]].officerTypeId], ['동행부 임원교제', 'dept_off'], '삭제된 태그 기록 → 기본 태그로 안전 보정');
    eq(F.officerTypeOf(fb.db.together_fellowship[savedNew54[0]]), '동행부 임원교제', '삭제된 태그 기록 표시 = 기본 태그');
    /* 빈 이름·중복 이름 거부 */
    F.openOfficerTypes(); await flush(2);
    F.setOfficerTypeDraftName(0, '');
    eq(await F.saveOfficerTypes(), false, '빈 태그 이름 → 저장 거부');
    has(doc.getElementById('toastRoot').textContent, '태그 이름을 입력하세요', '빈 이름 안내');
    F.setOfficerTypeDraftName(0, '동행부 임원교제'); F.setOfficerTypeDraftName(1, '동행부 임원교제');
    eq(await F.saveOfficerTypes(), false, '중복 태그 이름 → 저장 거부');
    C.closeModal(); await flush(6); if (C._ignorePop) C._ignorePop = 0;
    /* 마지막 하나 남으면 삭제 불가 */
    F.openOfficerTypes(); await flush(2);
    F.deleteOfficerTypeDraft(2); F.deleteOfficerTypeDraft(1); await flush(1);
    eq(F._offDraft.length, 1, '태그 2개 삭제 → 1개');
    F.deleteOfficerTypeDraft(0); await flush(1);
    eq(F._offDraft.length, 1, '마지막 태그는 삭제되지 않음(최소 1개)');
    has(doc.getElementById('toastRoot').textContent, '하나', '마지막 태그 삭제 안내');
    C.closeModal(); await flush(6); if (C._ignorePop) C._ignorePop = 0;
    /* 권한: 일반 부서원은 태그 설정 불가 */
    Auth._doLogout(); await Auth.login('park', 'zzzz', true);
    F.openOfficerTypes(); await flush(2);
    ok(!doc.querySelector('#offTypesModal') && !doc.querySelector('#modalRoot .modal-box'), '일반 부서원은 태그 설정 모달 열 수 없음');
    has(doc.getElementById('toastRoot').textContent, '임원 이상만', '부서원 태그 설정 안내');
    Auth._doLogout(); await Auth.login('choe', '5678', true);

    /* ---------- ② 부서교제 포스터: 교제 내용 첫 줄 자동 연동 + 디자인·색상 위치 ---------- */
    C.ui.tab = 'fellowship'; C.ui.fellowshipType = 'dept'; F.render(doc.getElementById('app')); await flush(2);
    await openNew63('dept'); await flush(4);
    ok(!!doc.querySelector('.fp-ov') && !!doc.getElementById('fpContent'), '부서교제 새 기록 포스터 열림');
    eq(doc.getElementById('fpContent').value, full54('2026-12-22') + ' 동행부 부서별교제', '새 기록: 교제 내용 첫 줄 자동 = 날짜·요일·기본 제목');
    ok(!!doc.getElementById('fpContentAutoBtn') && doc.getElementById('fpContentAutoBtn').textContent.indexOf('날짜·제목 넣기') >= 0, '↻ 날짜·제목 넣기 버튼');
    has(doc.getElementById('fpContentHint').textContent, '날짜·요일·제목', '교제 내용 자동 안내 문구');
    setI54('fpDate', '2026-12-27'); await flush(1);
    eq(doc.getElementById('fpContent').value, full54('2026-12-27') + ' 동행부 부서별교제', '날짜 변경 → 첫 줄 날짜·요일 갱신');
    setI54('fpOrg', '송년부'); await flush(1);
    eq(doc.getElementById('fpContent').value, full54('2026-12-27') + ' 송년부 부서별교제', '1225-62: 부서 이름 변경 → 첫 줄 제목 갱신');
    setI54('fpContent', full54('2026-12-27') + ' 송년부 부서별교제\n오늘 나눔한 은혜'); await flush(1);
    setI54('fpDate', '2026-12-28'); await flush(1);
    eq(doc.getElementById('fpContent').value, full54('2026-12-28') + ' 송년부 부서별교제\n오늘 나눔한 은혜', '날짜 변경: 첫 줄만 갱신 · 아래 본문 보존');
    has(doc.getElementById('fpPContentText').textContent, full54('2026-12-28') + ' 송년부 부서별교제', '포스터 미리보기 교제 내용에 자동 첫 줄 반영');
    has(doc.getElementById('fpPContentText').textContent, '오늘 나눔한 은혜', '포스터 미리보기 본문 반영');
    /* 직접 고친 첫 줄은 날짜·제목을 바꿔도 덮어쓰지 않음 */
    setI54('fpContent', '직접 쓴 교제 내용\n둘째 줄'); await flush(1);
    setI54('fpDate', '2026-12-29'); setI54('fpOrg', '다른부'); await flush(1);
    eq(doc.getElementById('fpContent').value, '직접 쓴 교제 내용\n둘째 줄', '직접 고친 교제 내용은 날짜·제목 변경에 덮어쓰지 않음');
    clickE54(doc.getElementById('fpContentAutoBtn')); await flush(1);
    eq(doc.getElementById('fpContent').value, full54('2026-12-29') + ' 다른부 부서별교제\n직접 쓴 교제 내용\n둘째 줄', '↻ 날짜·제목 넣기: 기존 본문 지우지 않고 맨 위에 추가');
    doc.getElementById('fpDbSave').onclick(); await flush(30); await sleep54(30); await flush(20);
    const recAuto54 = Object.entries(fb.db.together_fellowship).find(([, v]) => v.type === 'dept' && v.date === '2026-12-29' && String(v.body || '').indexOf(full54('2026-12-29') + ' 다른부 부서별교제') === 0);
    ok(!!recAuto54, '저장된 body 첫 줄에 날짜·요일·제목 반영');
    eq(recAuto54 ? recAuto54[1].body : '', full54('2026-12-29') + ' 다른부 부서별교제\n직접 쓴 교제 내용\n둘째 줄', '저장 body = 자동 첫 줄 + 본문');
    /* 기존 글: 본문 보존 · 자동 줄이 있던 글은 첫 줄만 추적 */
    await C.db.set('together_fellowship/ot54_dept_old', { type: 'dept', date: '2026-11-10', title: '예전 교제', org: '동행부', deptName: '동행부', meetType: '부서별교제', people: [], body: '예전에 적은 본문', author: '최성영', authorKey: me54.key, createdAt: 10 });
    await C.db.set('together_fellowship/ot54_dept_auto', { type: 'dept', date: '2026-11-17', title: '자동 줄 교제', org: '동행부', deptName: '동행부', meetType: '부서별교제', people: [], body: full54('2026-11-17') + ' 동행부 부서별교제\n본문 유지', author: '최성영', authorKey: me54.key, createdAt: 11 });
    await flush(2);
    F.openPoster('ot54_dept_old'); await flush(4);
    eq(doc.getElementById('fpContent').value, '예전에 적은 본문', '기존 글 열기: 저장된 본문 그대로(자동 줄 덮어쓰기 없음)');
    setI54('fpOrg', '찬양부'); await flush(1);
    eq(doc.getElementById('fpContent').value, '예전에 적은 본문', '기존 글 부서 이름 변경에도 본문 보존');
    await closeFp54();
    F.openPoster('ot54_dept_auto'); await flush(4);
    setI54('fpDate', '2026-11-18'); await flush(1);
    eq(doc.getElementById('fpContent').value, full54('2026-11-18') + ' 동행부 부서별교제\n본문 유지', '자동 첫 줄이 있던 기존 글: 날짜 변경 시 첫 줄만 갱신·본문 보존');
    await closeFp54();

    /* 디자인·색상 섹션이 미리보기 바로 위에 있는지 (DOM 위치) */
    await openNew63('dept'); await flush(4);
    const pvCol54 = doc.querySelector('.fp-pvcol');
    const kids54 = pvCol54 ? Array.from(pvCol54.children) : [];
    const iDesign54 = kids54.findIndex(el => !!el.querySelector('.fp-design'));
    const iColor54 = kids54.findIndex(el => !!el.querySelector('.fp-sw'));
    const iPoster54 = kids54.findIndex(el => el.id === 'fpPoster');
    ok(iDesign54 >= 0 && iColor54 >= 0 && iPoster54 >= 0 && iDesign54 < iPoster54 && iColor54 < iPoster54, '디자인·색상 섹션이 미리보기(#fpPoster) 위에 위치');
    ok(kids54[iDesign54] && kids54[iDesign54].querySelector('.fp-fst').textContent === '디자인 타입' && kids54[iColor54].querySelector('.fp-fst').textContent === '포스터 색상', '미리보기 위 섹션 순서 = 디자인 타입 → 포스터 색상');
    ok(!doc.querySelector('.fp-form .fp-design') && !doc.querySelector('.fp-form .fp-swbtn'), '디자인·색상 섹션이 왼쪽 폼 영역에서 빠짐');
    eq(doc.querySelectorAll('.fp-fs').length, 7, '섹션 7개 유지');
    await closeFp54();

    /* ---------- ③ 월간교제 부서교제 내용: 달력 우선 + 교제록 내용 붙임 ---------- */
    const ev54a = 'fm54_ev_match', ev54b = 'fm54_ev_title', ev54c = 'fm54_ev_only';
    for (const k of ['fm54_rec_match', 'fm54_rec_title', 'fm54_rec_only', 'fm54_rec_topic', 'fm54_rec_headonly']) { try { await C.db.del('together_fellowship/' + k); } catch (err) {} }
    for (const k of [ev54a, ev54b, ev54c]) { try { await C.db.del('together_events/' + k); } catch (err) {} }
    await C.db.set('together_events/' + ev54a, { title: '동행부 교제의 밤', typeId: 'together', start: '2027-06-05', end: '', fellowshipNote: '말씀 후 은혜 나눔', author: '최성영', createdAt: 1 });
    await C.db.set('together_fellowship/fm54_rec_match', { type: 'dept', date: '2027-06-05', title: '6월 부서별교제', eventId: ev54a, people: [], body: full54('2027-06-05') + ' 6월 부서별교제\n말씀 후 은혜 나눔', author: '최성영', createdAt: 2 });
    await C.db.set('together_events/' + ev54b, { title: '6월 부서교제', typeId: 'together', start: '2027-06-11', end: '', author: '최성영', createdAt: 3 });
    await C.db.set('together_fellowship/fm54_rec_title', { type: 'dept', date: '2027-06-11', title: '6월 부서교제', people: [], body: '', author: '최성영', createdAt: 4 });
    await C.db.set('together_events/' + ev54c, { title: '전반기 부서교제', typeId: 'together', start: '2027-06-13', end: '', author: '최성영', createdAt: 5 });
    await C.db.set('together_fellowship/fm54_rec_only', { type: 'dept', date: '2027-06-19', title: '성령강림 교제', people: [], body: full54('2027-06-19') + ' 성령강림 교제\n서로 축복 기도', author: '최성영', createdAt: 6 });
    await C.db.set('together_fellowship/fm54_rec_topic', { type: 'dept', date: '2027-06-26', title: '주제교제', topic: '감사', people: [], body: full54('2027-06-26') + ' 주제교제\n본문', author: '최성영', createdAt: 7 });
    await flush(4);
    const md54m = F.monthlyData('2027-06');
    eq(md54m.curDeptLines, [
      md54('2027-06-05') + ' 동행부 교제의 밤\n  말씀 후 은혜 나눔',
      md54('2027-06-11') + ' 6월 부서교제',
      md54('2027-06-13') + ' 전반기 부서교제'
    ], '1225-74: 월간 부서교제 내용: 달력 일정만(미연동 기록 6/19·6/26 제외) · 제목 줄 + 교제 내용(일정 fellowshipNote)은 아랫줄 2칸 들여쓰기');
    ok(md54m.curDeptLines[0].indexOf(full54('2027-06-05')) < 0 && md54m.curDeptLines[0].indexOf('6월 부서별교제') < 0, '달력+교제록 매칭: 달력 제목 우선 · 교제록 제목·자동 첫 줄 중복 0');
    eq(F.deptBodyText({ title: 't', body: full54('2027-06-05') + ' t\n내용만' }), '내용만', 'deptBodyText: 자동 첫 줄(날짜·요일·제목) 제거 후 실제 내용만');
    await C.db.set('together_fellowship/fm54_rec_headonly', { type: 'dept', date: '2027-06-13', title: '전반기 부서교제', people: [], body: full54('2027-06-13') + ' 전반기 부서교제', author: '최성영', createdAt: 8 });
    await flush(4);
    const md54m2 = F.monthlyData('2027-06');
    eq(md54m2.curDeptLines[2], md54('2027-06-13') + ' 전반기 부서교제', '달력+교제록(내용 없음·자동 첫 줄뿐) → 달력 제목만');
    F.monthlyYm = '2027-06'; C.ui.tab = 'fellowship'; C.ui.fellowshipType = 'monthly'; F.render(doc.getElementById('app')); await flush(2);
    eq(doc.getElementById('fmCurDept').value, md54m2.curDeptLines.map(l => '- ' + l).join('\n'), '월간교제 「1) 부서교제 내용」 textarea 에 날짜·요일·제목·내용 연동');

    /* ---------- ④ 심방교제 밴드용 복사 (한글 서수) ---------- */
    eq([1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map(F.korOrdinal), ['첫번째', '두번째', '세번째', '네번째', '다섯번째', '여섯번째', '일곱번째', '여덟번째', '아홉번째', '열번째'], '한글 서수 1~10');
    eq([11, 12, 13, 14, 15, 16, 17, 18, 19, 20].map(F.korOrdinal), ['열한번째', '열두번째', '열세번째', '열네번째', '열다섯번째', '열여섯번째', '열일곱번째', '열여덟번째', '열아홉번째', '스무번째'], '한글 서수 11~20');
    eq([21, 25, 30, 40, 50, 99].map(F.korOrdinal), ['스물한번째', '스물다섯번째', '서른번째', '마흔번째', '쉰번째', '아흔아홉번째'], '한글 서수 21~99');
    eq(F.korOrdinal(100), '100번째', '한글 서수 100 이상 → 숫자번째');
    for (const k of ['v54_a', 'v54_b', 'v54_c', 'v54_d', 'v54_e']) { try { await C.db.del('together_fellowship/' + k); } catch (err) {} }
    await C.db.set('together_fellowship/v54_a', { type: 'visit', date: '2027-07-01', title: '김성도 가정 심방', place: '김성도 자가', people: ['김임원b', '박부서원s'], body: '평안한 시간 나눔', author: '최성영', authorKey: me54.key, createdAt: 1 });
    await C.db.set('together_fellowship/v54_c', { type: 'visit', date: '2027-07-03', title: '두번째 심방 박부서원s', place: '카페', people: ['박부서원s'], body: '격려', author: '최성영', authorKey: me54.key, createdAt: 2 });
    await C.db.set('together_fellowship/v54_b', { type: 'visit', date: '2027-07-08', title: '이지각b 심방', place: '', people: [], body: '', author: '최성영', authorKey: me54.key, createdAt: 3 });
    await C.db.set('together_fellowship/v54_d', { type: 'visit', date: '2027-07-10', title: '김임원b 심방', place: '', people: ['김임원b'], body: '기도', author: '최성영', authorKey: me54.key, createdAt: 4 });
    await flush(4);
    const vnum54 = F.visitNumberMap();
    const vBase54 = vnum54.v54_a - 1;
    eq([vnum54.v54_a, vnum54.v54_c, vnum54.v54_b, vnum54.v54_d], [vBase54 + 1, vBase54 + 2, vBase54 + 3, vBase54 + 4], '심방 번호: 날짜 오름차순 연속 증가(' + (vBase54 + 1) + '…)');
    eq(F.visitCopyText(C.data.together_fellowship.v54_a, vnum54.v54_a), F.korOrdinal(vnum54.v54_a) + ' 심방 김성도 가정 심방\n일시 : ' + full54('2027-07-01') + '\n장소 : 김성도 자가\n참석자 : 김임원b, 박부서원s\n교제내용 :\n평안한 시간 나눔', '심방 복사 양식: 첫 줄 {한글 서수} 심방 {누구} + 일시·장소·참석자·교제내용');
    eq(F.visitCopyText(C.data.together_fellowship.v54_b, vnum54.v54_b), F.korOrdinal(vnum54.v54_b) + ' 심방 이지각b 심방\n일시 : ' + full54('2027-07-08') + '\n장소 : -\n참석자 : -\n교제내용 : -', '심방 복사 양식: 빈 장소·참석자·내용 → -');
    eq(F.visitCopyText(C.data.together_fellowship.v54_c, vnum54.v54_c), '두번째 심방 박부서원s\n일시 : ' + full54('2027-07-03') + '\n장소 : 카페\n참석자 : 박부서원s\n교제내용 :\n격려', '제목에 이미 「두번째 심방」이 있으면 번호 중복 없이 그대로');
    eq(F.visitCopyText({ date: '2027-07-09', title: '심방', place: '', people: [], body: '', time: '19:00' }, 20).split('\n')[1], '일시 : ' + full54('2027-07-09') + ' 19:00', '시간이 있으면 일시 뒤에 시간 표시');
    eq(F.visitCopyText({ date: '2027-07-09', title: '', place: '', people: ['박부서원s', '박부서원'], body: '' }, 10), '열번째 심방\n일시 : ' + full54('2027-07-09') + '\n장소 : -\n참석자 : 박부서원s\n교제내용 : -', '제목 없음 · 참석자 중복 제거');
    C.ui.tab = 'fellowship'; C.ui.fellowshipType = 'visit'; F.state.visit = { q: '', from: '', to: '' }; F.render(doc.getElementById('app')); await flush(2);
    const hVisit54 = F.listHtml('visit');
    ok(hVisit54.indexOf('fVisitCopy_v54_a') >= 0 && hVisit54.indexOf('📋 복사') >= 0 && hVisit54.indexOf('TG.fellowship.copyVisit') >= 0, '심방교제 카드 하단에 📋 복사 버튼');
    const origCopy54 = C.bible && C.bible.copyText;
    let copied54 = '';
    if (C.bible) C.bible.copyText = (t) => { copied54 = t; return Promise.resolve(true); };
    const okCopy54 = await F.copyVisit('v54_a'); await flush(2);
    eq(okCopy54, true, 'copyVisit 성공');
    ok(copied54.indexOf(F.korOrdinal(vnum54.v54_a) + ' 심방 김성도 가정 심방') === 0 && copied54.indexOf('교제내용 :\n평안한 시간 나눔') >= 0, 'copyVisit → 클립보드에 밴드용 정리 텍스트');
    has(doc.getElementById('toastRoot').textContent, '밴드용으로 복사되었습니다', '복사 성공 토스트');
    if (C.bible) C.bible.copyText = origCopy54;

    /* ---------- ⑤ 임원교제·심방교제 사진 첨부(최대 4장 · 압축 · Firebase 저장 · 카드 썸네일) ---------- */
    const PH54a = 'data:image/jpeg;base64,/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAA==';
    const PH54b = 'data:image/jpeg;base64,/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAB==';
    const PH54c = 'data:image/jpeg;base64,/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAC==';
    await openNew63('officer'); await flush(2);
    ok(!!doc.getElementById('fPhotos') && doc.getElementById('fPhotos').type === 'file' && doc.getElementById('fPhotos').accept === 'image/*' && doc.getElementById('fPhotos').multiple, '임원교제 폼: 사진 파일 입력(이미지·여러 장)');
    eq(doc.getElementById('fPhotoNote').textContent, '사진은 작게 압축해 함께 저장돼요 (최대 4장)', '임원교제 폼: 사진 안내 문구');
    eq(doc.querySelectorAll('#fPhotoRow .f-photo-edit').length, 0, '임원교제 폼: 처음 사진 0장');
    F.setFormPhotos([PH54a, PH54b]); await flush(1);
    eq(doc.querySelectorAll('#fPhotoRow .f-photo-edit').length, 2, '사진 2장 썸네일 표시');
    eq(Array.from(doc.querySelectorAll('#fPhotoRow .f-photo-edit img')).map(im => im.getAttribute('src')), [PH54a, PH54b], '썸네일 img src = 저장할 data URL');
    ok(!!doc.getElementById('fPhotoDel_0') && doc.getElementById('fPhotoDel_0').getAttribute('onclick').indexOf('removePhoto(0)') >= 0, '사진 개별 삭제 버튼');
    F.removePhoto(0); await flush(1);
    eq(doc.querySelectorAll('#fPhotoRow .f-photo-edit').length, 1, '사진 개별 삭제 → 1장');
    const origShrink54 = TP54.shrinkDataUrl, origFit54 = TP54.fitPhotos;
    const shrinkCalls54 = [];
    TP54.shrinkDataUrl = (u, s, q) => { shrinkCalls54.push([s, q]); return Promise.resolve(u); };
    TP54.fitPhotos = (a) => Promise.resolve(a.slice(0, 4));
    const afterAdd54 = await F.addPhotosData([PH54a, PH54b, PH54c, PH54a, PH54b]); await flush(2);
    eq(afterAdd54.length, 4, '사진 추가 → 최대 4장까지만');
    eq(shrinkCalls54.slice(0, 3), [[800, 0.65], [800, 0.65], [800, 0.65]], '사진 압축: 긴 변 800px · JPEG 품질 0.65');
    eq(doc.querySelectorAll('#fPhotoRow .f-photo-edit').length, 4, '4장 썸네일 표시');
    ok(!!doc.getElementById('fPhotoMax'), '4장 모두 선택되면 안내 표시');
    eq((await F.addPhotosData([PH54b])).length, 4, '이미 4장이면 더 추가되지 않음');
    TP54.shrinkDataUrl = origShrink54; TP54.fitPhotos = origFit54;
    F.setOfficerType('동행부 임원교제');
    setInputs({ fDate: '2027-08-25', fPlace: '청년부실', fBody: '사진 있는 임원교제' });
    await F.saveForm(); await flush(8);
    const offPhoto54 = Object.entries(fb.db.together_fellowship).find(([, v]) => v.type === 'officer' && v.date === '2027-08-25');
    ok(!!offPhoto54 && Array.isArray(offPhoto54[1].photos) && offPhoto54[1].photos.length === 4, '임원교제 저장 → photos 배열 4장 저장');
    F.open[offPhoto54[0]] = true;
    const cardPhoto54 = F.listHtml('officer');
    ok(cardPhoto54.indexOf('f-photo-grid') >= 0 && cardPhoto54.indexOf('f-photo-th') >= 0 && cardPhoto54.indexOf('openPhotoView') >= 0, '임원교제 카드: 저장된 사진 썸네일 그리드 표시');
    F.openForm('officer', offPhoto54[0]); await flush(2);
    eq(doc.querySelectorAll('#fPhotoRow .f-photo-edit').length, 4, '임원교제 수정 폼: 저장된 사진 4장 복원');
    F.removePhoto(1); await flush(1);
    await F.saveForm(); await flush(8);
    eq(fb.db.together_fellowship[offPhoto54[0]].photos.length, 3, '사진 한 장 삭제 후 저장 → 3장');
    F.openPhotoView(offPhoto54[0], 0); await flush(2);
    ok(!!doc.getElementById('fPhotoBig') && doc.getElementById('fPhotoBig').getAttribute('src') === fb.db.together_fellowship[offPhoto54[0]].photos[0], '사진 크게 보기: 원본 이미지 표시');
    eq(doc.getElementById('fPhotoLbN').textContent, '1 / 3', '사진 크게 보기: 1 / 3 표시');
    ok(!!doc.getElementById('fPhotoNext') && doc.getElementById('fPhotoNext').getAttribute('onclick').indexOf("openPhotoView('" + offPhoto54[0] + "',1)") >= 0, '사진 크게 보기: 다음 사진 버튼');
    C.closeModal(); await flush(6); if (C._ignorePop) C._ignorePop = 0;
    /* 심방교제 폼 */
    await openNew63('visit'); await flush(2);
    ok(!!doc.getElementById('fPhotos') && doc.getElementById('fPhotoNote').textContent === '사진은 작게 압축해 함께 저장돼요 (최대 4장)', '심방교제 폼: 사진 첨부 칸·안내 문구');
    F.setFormPhotos([PH54a, PH54b]); await flush(1);
    eq(doc.querySelectorAll('#fPhotoRow .f-photo-edit').length, 2, '심방교제 폼: 사진 2장 썸네일');
    setInputs({ fDate: '2027-07-15', fTitle: '사진 있는 심방', fPlace: '가정', fBody: '사진과 함께한 심방' });
    await F.saveForm(); await flush(8);
    const visPhoto54 = Object.entries(fb.db.together_fellowship).find(([, v]) => v.type === 'visit' && v.date === '2027-07-15');
    ok(!!visPhoto54 && JSON.stringify(visPhoto54[1].photos) === JSON.stringify([PH54a, PH54b]), '심방교제 저장 → photos 배열 저장(같은 경로 together_fellowship/<id>/photos)');
    F.open[visPhoto54[0]] = true;
    const cardVisitPhoto54 = F.listHtml('visit');
    ok(cardVisitPhoto54.indexOf('f-photo-grid') >= 0 && cardVisitPhoto54.indexOf(PH54a) >= 0 && cardVisitPhoto54.indexOf('openPhotoView') >= 0, '심방교제 카드: 사진 썸네일 그리드 표시');
    F.openForm('visit', visPhoto54[0]); await flush(2);
    eq(doc.querySelectorAll('#fPhotoRow .f-photo-edit').length, 2, '심방교제 수정 폼: 저장된 사진 복원');
    F.removePhoto(0); await flush(1);
    eq(doc.querySelectorAll('#fPhotoRow .f-photo-edit').length, 1, '심방교제 폼: 사진 삭제 → 1장');
    await F.saveForm(); await flush(8);
    eq(fb.db.together_fellowship[visPhoto54[0]].photos.length, 1, '심방교제 사진 삭제 저장 → 1장');

    /* ---------- ⑥ 출석부: 이름 옆 구원생일·심방 횟수 배지 · 생일 → 구원생일 명칭 ---------- */
    const mem54 = A.members(true);
    const mKim54 = mem54.find(m => m.name === '김임원');
    const mPark54 = mem54.find(m => m.name === '박부서원');
    const mLee54 = mem54.find(m => m.name === '이지각');
    ok(!!mKim54 && !!mPark54 && !!mLee54, '준비: 부서원 김임원·박부서원·이지각');
    const oldBirth54 = fb.db.together_members[mKim54.id].birth || '';
    await C.db.patch('together_members/' + mKim54.id, { birth: '1996-03-04' }); await flush(4);
    C.ui.tab = 'meeting'; C.ui.aView = 'check'; A.state.checkDate = '2026-12-22'; A.state.checkSession = 'wed'; A.render(doc.getElementById('app')); await flush(2);
    const rowKim54 = doc.querySelector('#attMainList .att-row[data-mid="' + mKim54.id + '"]');
    ok(!!rowKim54 && !!rowKim54.querySelector('.att-birth'), '출석부 이름 옆 구원생일 배지');
    eq(rowKim54.querySelector('.att-birth').textContent.trim(), '🎂 3/4', '구원생일 배지 내용: 🎂 M/D');
    has(rowKim54.querySelector('.att-birth').getAttribute('title'), '구원생일', '구원생일 배지 툴팁');
    eq(rowKim54.querySelector('.att-visit') ? rowKim54.querySelector('.att-visit').textContent.trim() : '', '❤️ 2회', '심방 횟수 배지: ❤️ 2회 (v54_a·v54_d)');
    const rowLee54 = doc.querySelector('#attMainList .att-row[data-mid="' + mLee54.id + '"]');
    ok(!!rowLee54 && !rowLee54.querySelector('.att-visit') && !rowLee54.querySelector('.att-birth'), '심방 0회·구원생일 없음 → 배지 생략');
    eq(A.visitCount(mKim54), 2, 'visitCount: 김임원b 심방 2회');
    eq(A.visitCount(mLee54), 0, 'visitCount: 이지각b 0회');
    /* 심방 기록 추가·삭제 → 출석부 다시 그리면 심방 횟수 자동 갱신 */
    await C.db.set('together_fellowship/v54_e', { type: 'visit', date: '2027-07-12', title: '추가 심방', place: '', people: ['이지각b'], body: '', author: '최성영', authorKey: me54.key, createdAt: 9 }); await flush(4);
    A.render(doc.getElementById('app')); await flush(2);
    eq(doc.querySelector('#attMainList .att-row[data-mid="' + mLee54.id + '"] .att-visit') ? doc.querySelector('#attMainList .att-row[data-mid="' + mLee54.id + '"] .att-visit').textContent.trim() : '', '❤️ 1회', '심방 기록 추가 → 출석부 심방 횟수 자동 갱신');
    await C.db.del('together_fellowship/v54_e'); await flush(4);
    A.render(doc.getElementById('app')); await flush(2);
    ok(!doc.querySelector('#attMainList .att-row[data-mid="' + mLee54.id + '"] .att-visit'), '심방 기록 삭제 → 배지 사라짐');
    /* 부서원 관리 폼 라벨: 생일 → 구원생일 (필드 mfBirth/birth 그대로) */
    A.openMemberForm(mKim54.id); await flush(2);
    const mfb54 = doc.querySelector('#modalRoot #mfBirth');
    const lbl54 = mfb54 ? mfb54.closest('.cfg-lab') : null;
    has(lbl54 ? lbl54.textContent : '', '구원생일', '부서원 관리 폼 라벨 = 구원생일');
    ok(!!lbl54 && lbl54.textContent.replace(/구원생일/g, '').indexOf('생일') < 0, '생일 단독 표기 없음(구원생일만)');
    eq(mfb54 ? mfb54.value : '', '1996-03-04', '구원생일 input 값 = 기존 birth 필드 그대로');
    C.closeModal(); await flush(6); if (C._ignorePop) C._ignorePop = 0;
    A.openMembers(); await flush(4);
    has(doc.getElementById('memberList') ? doc.getElementById('memberList').textContent : '', '구원생일 3/4', '부서원 관리 목록에도 구원생일 표기');
    C.closeModal(); await flush(6); if (C._ignorePop) C._ignorePop = 0;

    /* 정리 */
    await C.db.patch('together_members/' + mKim54.id, { birth: oldBirth54 }); await flush(2);
    const id54s = (recAuto54 ? [recAuto54[0]] : []).concat(savedNew54 ? [savedNew54[0]] : []).concat(offPhoto54 ? [offPhoto54[0]] : []).concat(visPhoto54 ? [visPhoto54[0]] : []);
    for (const k of ['ot54_a', 'ot54_b', 'ot54_c', 'ot54_d', 'ot54_dept_old', 'ot54_dept_auto', 'fm54_rec_match', 'fm54_rec_title', 'fm54_rec_only', 'fm54_rec_topic', 'fm54_rec_headonly', 'v54_a', 'v54_b', 'v54_c', 'v54_d'].concat(id54s)) { try { await C.db.del('together_fellowship/' + k); } catch (err) {} }
    for (const k of [ev54a, ev54b, ev54c]) { try { await C.db.del('together_events/' + k); } catch (err) {} }
    await C.db.del('together_meta/officer_types'); await flush(4);
    F.state.officer = { q: '', from: '', to: '', kind: '' };
    F.state.visit = { q: '', from: '', to: '' };
    C.ui.tab = 'home'; C.ui.fellowshipType = 'events'; C.ui.aView = 'check';
    await flush(4);
  }

  /* ============ 30.11. 1225-55 긴급: PATCH 얕은 덮어쓰기 버그 수정 — 평탄한 multi-path 키 · 껍데기 레코드 안전 ============ */
  console.log('30.11) 1225-55 긴급 PATCH 덮어쓰기 수정 — saveOfficerTypes·applyOrder 평탄 키 · 껍데기 레코드 안전');
  {
    const idx55 = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
    const sw55 = fs.readFileSync(path.join(ROOT, 'sw.js'), 'utf8');
    const fel55 = fs.readFileSync(path.join(ROOT, 'fellowship.js'), 'utf8');
    const att55 = fs.readFileSync(path.join(ROOT, 'attendance.js'), 'utf8');
    const core55 = fs.readFileSync(path.join(ROOT, 'core.js'), 'utf8');
    /* ---------- ① 버전 1225-55 ---------- */
    has(idx55, 'fellowship.js?v=1225-80', '1225-55: index.html fellowship.js?v=1225-80');
    has(idx55, 'attendance.js?v=1225-80', '1225-55: index.html attendance.js?v=1225-80');
    has(sw55, "var CACHE = 'together-v1225-80'", '1225-55: sw.js CACHE together-v1225-80');
    eq(C.VERSION, '1225-80', '1225-55: core VERSION');
    /* ---------- ② 정적 감사: PATCH 페이로드에 중첩 객체 패턴 제거 ---------- */
    has(fel55, "patches[e.id + '/officerTypeId'] = target.id;", '1225-55: saveOfficerTypes 평탄 키 e.id/officerTypeId');
    has(fel55, "patches[e.id + '/officerType'] = target.name;", '1225-55: saveOfficerTypes 평탄 키 e.id/officerType');
    ok(fel55.indexOf('patches[e.id] = patch') < 0, '1225-55: saveOfficerTypes 중첩 객체 patches[e.id] = patch 제거');
    has(att55, "patch[id + '/order'] = next;", '1225-55: applyOrder 평탄 키 id/order');
    has(att55, "patch[id + '/updatedAt'] = now;", '1225-55: applyOrder 평탄 키 id/updatedAt');
    ok(att55.indexOf('patch[id] = { order') < 0, '1225-55: applyOrder 중첩 객체 patch[id] = { order } 제거');
    has(core55, 'function applyPatch(base, segs, patch)', '1225-55: core 로컬 미러 PATCH 가 multi-path 키(/)를 해석');
    /* 저장소 전체 C.db.patch 호출의 두 번째 인자가 평탄한 객체 리터럴인지 검사 — 중첩 객체 리터럴 값이 있으면 실패 */
    const jsFiles55 = ['accounting.js', 'admin.js', 'app.js', 'attendance.js', 'auth.js', 'core.js', 'events.js', 'fellowship-poster.js', 'fellowship.js', 'missions.js', 'push.js'];
    const nested55 = [];
    for (const f of jsFiles55) {
      const src = fs.readFileSync(path.join(ROOT, f), 'utf8');
      let i = 0;
      while ((i = src.indexOf('C.db.patch(', i)) >= 0) {
        let j = i + 'C.db.patch('.length, depth = 1;
        while (j < src.length && depth > 0) { const ch = src[j]; if (ch === '(') depth++; else if (ch === ')') depth--; j++; }
        const call = src.slice(i, j); i = j;
        /* 3번째 인자(페이로드)가 객체 리터럴이면 깊이 1의 프로퍼티 값에 '{' 가 있으면 중첩 */
        const argStart = call.indexOf(',', call.indexOf(',')); // 두 번째 인자 시작(두 콤마 사이는 문자열에 없다고 가정 — 경로는 문자열 리터럴)
        const rest = call.slice(argStart + 1);
        const lit = rest.trim().charAt(0) === '{' ? rest.trim() : '';
        if (!lit) continue;
        let d = 0, inStr = null, nested = false;
        for (let k = 0; k < lit.length; k++) {
          const c = lit[k];
          if (inStr) { if (c === '\\') { k++; continue; } if (c === inStr) inStr = null; continue; }
          if (c === "'" || c === '"' || c === '`') { inStr = c; continue; }
          if (c === '{' || c === '[' || c === '(') { d++; continue; }
          if (c === '}' || c === ']' || c === ')') { d--; continue; }
          if (c === ':' && d === 1) {
            let m = k + 1; while (m < lit.length && /\s/.test(lit[m])) m++;
            if (lit[m] === '{') nested = true;
          }
        }
        if (nested) nested55.push(f + ': ' + call.replace(/\s+/g, ' ').slice(0, 90));
      }
    }
    eq(nested55, [], '1225-55: 전체 소스 C.db.patch 객체 리터럴 페이로드에 중첩 객체 없음 (중첩이면 PATCH 가 자식을 통째로 덮어씀)');

    /* ---------- ③ mock PATCH 가 실제 Firebase RTDB처럼 얕게 덮어쓴다 ---------- */
    await C.db.set('together_fellowship/sh55_shallow', { type: 'officer', date: '2027-09-01', title: 't', body: 'b', people: ['김임원b'], photos: [], createdAt: 55 }); await flush(2);
    await C.db.patch('together_fellowship', { 'sh55_shallow/officerType': '동행부' }); await flush(4);
    eq([fb.db.together_fellowship.sh55_shallow.type, fb.db.together_fellowship.sh55_shallow.date, fb.db.together_fellowship.sh55_shallow.title, fb.db.together_fellowship.sh55_shallow.body, fb.db.together_fellowship.sh55_shallow.createdAt], ['officer', '2027-09-01', 't', 'b', 55], '1225-55: multi-path 평탄 키 PATCH → 기존 필드 100% 보존');
    await C.db.set('together_fellowship/sh55_bug', { type: 'officer', date: '2027-09-01', title: 't', createdAt: 56 }); await flush(2);
    await C.db.patch('together_fellowship', { sh55_bug: { officerType: '동행부' } }); await flush(4);
    eq(Object.keys(fb.db.together_fellowship.sh55_bug), ['officerType'], '1225-55: mock PATCH 중첩 객체 → 자식 통째로 덮어씀(실제 RTDB와 동일 · 옛 버그 재현 확인)');
    await C.db.del('together_fellowship/sh55_shallow'); await C.db.del('together_fellowship/sh55_bug'); await flush(2);

    /* ---------- ④ saveOfficerTypes — 평탄 페이로드 · 기존 필드 100% 보존 · 껍데기 레코드 안전 ---------- */
    if (!C.auth.me() || C.auth.me().id !== 'choe') { try { Auth._doLogout(); } catch (err) {} await Auth.login('choe', '5678', true); }
    const me55 = C.auth.me();
    await C.db.del('together_meta/officer_types'); await flush(2);
    for (const k of ['sh55_a', 'sh55_b', 'sh55_shell']) { try { await C.db.del('together_fellowship/' + k); } catch (err) {} }
    await C.db.set('together_fellowship/sh55_a', { type: 'officer', date: '2027-09-05', title: '동행부 임원교제', body: '본문 A', place: '청년부실', people: ['김임원b', '박부서원s'], photos: ['data:image/jpeg;base64,AAA'], author: '최성영', authorKey: me55.key, createdAt: 101, eventId: 'ev55_a', officerType: '동행부 임원교제' });
    await C.db.set('together_fellowship/sh55_b', { type: 'officer', date: '2027-09-12', title: '청년전체 임원교제', body: '본문 B', place: '', people: ['이지각b'], photos: [], author: '최성영', authorKey: me55.key, createdAt: 102, officerType: '청년전체 임원교제', officerTypeId: 'all_off' });
    /* 1225-54 버그로 남은 껍데기 레코드 모양 — type·date·title·body·people 등이 없고 officerType 만 */
    await C.db.set('together_fellowship/sh55_shell', { officerType: '동행부' });
    await flush(4);
    const before55a = JSON.parse(JSON.stringify(fb.db.together_fellowship.sh55_a));
    const before55b = JSON.parse(JSON.stringify(fb.db.together_fellowship.sh55_b));
    F.openOfficerTypes(); await flush(2);
    F.setOfficerTypeDraftName(0, '동행부'); F.setOfficerTypeDraftName(1, '청년전체'); await flush(1);
    const realFetch55 = win.fetch;
    let sentPatch55 = null;
    win.fetch = (u, opt) => {
      if (String(u).indexOf('firebaseio.com') >= 0 && ((opt && opt.method) || 'GET') === 'PATCH' && String(u).indexOf('together_fellowship') >= 0) sentPatch55 = JSON.parse(opt.body);
      return realFetch55(u, opt);
    };
    const omLog55 = fb.log.length;
    eq(await F.saveOfficerTypes(), true, '1225-55: 임원교제 태그 이름 변경 저장 성공'); await flush(10);
    win.fetch = realFetch55;
    eq(fb.log.slice(omLog55).filter(l => l.m === 'PATCH').map(l => l.p), ['together_fellowship'], '1225-55: together_fellowship PATCH 1회');
    ok(!!sentPatch55, '1225-55: together_fellowship PATCH 페이로드 캡처');
    const keys55 = Object.keys(sentPatch55 || {}).sort();
    eq(keys55, ['sh55_a/officerType', 'sh55_a/officerTypeId', 'sh55_b/officerType'].sort(), '1225-55: PATCH 키 = 전부 e.id/필드 평탄 multi-path 키(중첩 없음)');
    ok(keys55.every(k => typeof sentPatch55[k] === 'string'), '1225-55: PATCH 값은 전부 문자열 — 중첩 객체 0개');
    const after55a = fb.db.together_fellowship.sh55_a, after55b = fb.db.together_fellowship.sh55_b;
    eq(Object.keys(after55a).sort(), Object.keys(before55a).concat(['officerTypeId']).sort(), '1225-55: sh55_a — officerTypeId 만 추가되고 기존 키 전부 그대로');
    eq([after55a.type, after55a.date, after55a.title, after55a.body, after55a.place, after55a.people, after55a.photos, after55a.createdAt, after55a.author, after55a.authorKey, after55a.eventId],
      [before55a.type, before55a.date, before55a.title, before55a.body, before55a.place, before55a.people, before55a.photos, before55a.createdAt, before55a.author, before55a.authorKey, before55a.eventId], '1225-55: sh55_a 기존 필드(type·date·title·body·place·people·photos·createdAt·author·eventId) 100% 보존');
    eq([after55a.officerType, after55a.officerTypeId], ['동행부', 'dept_off'], '1225-55: sh55_a 새 태그 이름·id 반영');
    eq([after55b.type, after55b.date, after55b.title, after55b.body, after55b.people, after55b.photos, after55b.createdAt, after55b.officerType, after55b.officerTypeId],
      [before55b.type, before55b.date, before55b.title, before55b.body, before55b.people, before55b.photos, before55b.createdAt, '청년전체', 'all_off'], '1225-55: sh55_b 기존 필드 100% 보존 + officerType 만 변경');
    eq(Object.keys(after55b).sort(), Object.keys(before55b).sort(), '1225-55: sh55_b 키 집합 변화 없음');
    /* 로컬 미러도 즉시 반영 — '/' 키가 문자 그대로 최상위에 박히지 않는다 */
    eq([C.data.together_fellowship.sh55_a.officerType, C.data.together_fellowship.sh55_a.officerTypeId, C.data.together_fellowship.sh55_b.officerType], ['동행부', 'dept_off', '청년전체'], '1225-55: 로컬 미러 즉시 반영(officerType·officerTypeId)');
    ok(!Object.prototype.hasOwnProperty.call(C.data.together_fellowship, 'sh55_a/officerType') && !Object.prototype.hasOwnProperty.call(C.data.together_fellowship, 'sh55_a/officerTypeId'), '1225-55: 로컬 미러에 "id/필드" 리터럴 키 없음');
    /* 껍데기 레코드: DB 그대로 · 목록/렌더/집계에서 안전하게 무시 */
    eq(fb.db.together_fellowship.sh55_shell, { officerType: '동행부' }, '1225-55: 껍데기 레코드는 DB에서 수정·삭제하지 않음');
    eq(F.entries('officer').map(e => e.id).sort(), ['sh55_a', 'sh55_b'], '1225-55: 껍데기 레코드는 entries(officer)에서 제외');
    ok(['dept', 'officer', 'visit'].every(t => !F.entries(t).some(e => e.id === 'sh55_shell')), '1225-55: 껍데기 레코드는 어느 교제록 목록에도 안 나옴');
    C.ui.tab = 'fellowship'; C.ui.fellowshipType = 'officer'; F.state.officer = { q: '', from: '', to: '', kind: '' };
    let renderErr55 = null; try { F.render(doc.getElementById('app')); } catch (err) { renderErr55 = err; }
    ok(!renderErr55, '1225-55: 껍데기 레코드가 있어도 임원교제 화면 렌더 정상');
    let listErr55 = null, listHtml55 = ''; try { listHtml55 = F.listHtml('officer'); } catch (err) { listErr55 = err; }
    ok(!listErr55 && listHtml55.indexOf('sh55_shell') < 0 && listHtml55.indexOf('sh55_a') >= 0, '1225-55: 껍데기 레코드는 목록 카드에 안 나오고 정상 기록만 표시');
    let aggErr55 = null; try { F.orderMap('officer'); F.officerNumberMap(); F._fmByYm(F.entries('officer'), '2027-09'); F.officerCounts(); } catch (err) { aggErr55 = err; }
    ok(!aggErr55, '1225-55: 껍데기 레코드가 있어도 번호·집계·월간 필터 함수 안전');
    eq(C.events.linkedFellowship({ id: 'ev55_none', fellowshipId: 'sh55_shell', title: 'x', start: '2027-09-01' }), null, '1225-55: 일정에 껍데기가 연결돼도 linkedFellowship 은 null(무시)');
    ok(!C.events.unlinkedFellowships().some(f => f.id === 'sh55_shell'), '1225-55: 연결 선택 목록에도 껍데기 레코드 없음');
    eq(A.visitCount({ name: '동행부', gender: '' }), 0, '1225-55: 심방 횟수 집계도 껍데기 무시');

    /* ---------- ⑤ applyOrder — 부서원 순서 저장도 평탄 키 · 기존 필드 보존 ---------- */
    const memIds55 = A.members(true).map(m => m.id);
    ok(memIds55.length >= 2, '1225-55: applyOrder 테스트용 부서원 2명 이상');
    const memSnap55 = JSON.parse(JSON.stringify(fb.db.together_members));
    const rev55 = memIds55.slice().reverse();
    let sentOrder55 = null;
    win.fetch = (u, opt) => {
      if (String(u).indexOf('firebaseio.com') >= 0 && ((opt && opt.method) || 'GET') === 'PATCH' && String(u).indexOf('together_members') >= 0) sentOrder55 = JSON.parse(opt.body);
      return realFetch55(u, opt);
    };
    const nOrd55 = await A.applyOrder(rev55); await flush(8);
    win.fetch = realFetch55;
    ok(nOrd55 > 0, '1225-55: applyOrder 변경 인원 반환(' + nOrd55 + '명)');
    const okeys55 = Object.keys(sentOrder55 || {});
    ok(okeys55.length > 0 && okeys55.every(k => /^[^/]+\/(order|updatedAt)$/.test(k)), '1225-55: applyOrder PATCH 키 = 전부 id/order·id/updatedAt 평탄 키');
    ok(okeys55.filter(k => k.endsWith('/order')).every(k => typeof sentOrder55[k] === 'number'), '1225-55: applyOrder PATCH order 값은 전부 숫자(중첩 객체 없음)');
    const m0after55 = fb.db.together_members[memIds55[0]], m0before55 = memSnap55[memIds55[0]];
    eq([m0after55.name, m0after55.gender, m0after55.role, m0after55.phone, m0after55.birth, m0after55.duesType, m0after55.active, m0after55.createdAt],
      [m0before55.name, m0before55.gender, m0before55.role, m0before55.phone, m0before55.birth, m0before55.duesType, m0before55.active, m0before55.createdAt], '1225-55: applyOrder 후에도 부서원 기존 필드(name·gender·role·phone·birth·duesType·active·createdAt) 100% 보존');
    eq(memIds55.map(id => fb.db.together_members[id].order), memIds55.map((_, i) => memIds55.length - i), '1225-55: applyOrder → 뒤집은 순서 1..N 반영');
    /* 원래 순서·updatedAt 복원 */
    const restore55 = {};
    memIds55.forEach(id => { const o = memSnap55[id]; if (o && o.order !== undefined) restore55[id + '/order'] = o.order; if (o && o.updatedAt !== undefined) restore55[id + '/updatedAt'] = o.updatedAt; });
    await C.db.patch('together_members', restore55); await flush(6);
    eq(memIds55.map(id => fb.db.together_members[id].order), memIds55.map(id => memSnap55[id].order), '1225-55: 부서원 order 원복');

    /* 정리 */
    for (const k of ['sh55_a', 'sh55_b', 'sh55_shell']) { try { await C.db.del('together_fellowship/' + k); } catch (err) {} }
    await C.db.del('together_meta/officer_types'); await flush(4);
    F.state.officer = { q: '', from: '', to: '', kind: '' };
    C.ui.tab = 'home'; C.ui.fellowshipType = 'events';
    await flush(4);
  }

  /* ============ 30.12. 1225-56: 미션 주 목표(주 1~7회) · 조각/기도/감사 일 1회 인정 · 맥체인 내일 자정 잠금 ============ */
  console.log('30.12) 1225-56 미션 주 목표·일 1회 인정·맥체인 자정 잠금');
  {
    const idx56 = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
    const sw56 = fs.readFileSync(path.join(ROOT, 'sw.js'), 'utf8');
    const mis56 = fs.readFileSync(path.join(ROOT, 'missions.js'), 'utf8');
    const bv56 = fs.readFileSync(path.join(ROOT, 'bible-viewer.js'), 'utf8');
    has(idx56, 'missions.js?v=1225-80', '1225-56: index.html missions.js?v=1225-80');
    has(sw56, "var CACHE = 'together-v1225-80'", '1225-56: sw.js CACHE together-v1225-80');
    eq(C.VERSION, '1225-80', '1225-56: core VERSION 1225-56');
    ok(mis56.indexOf('toISOString') < 0, '1225-56: missions.js 는 날짜 비교에 UTC toISOString 미사용');
    has(mis56, 'M.isMcFuture = function', '1225-56: 맥체인 미래 날짜 잠금 판정 함수');
    has(mis56, 'weeklyTarget', '1225-56: 미션 설정 weeklyTarget 저장');
    has(bv56, 'M.isMcFuture', '1225-56: 성경 뷰어 읽음 체크 버튼도 미래 날짜 잠금');

    const snap56 = JSON.parse(JSON.stringify(fb.db));
    const prevToday56 = C.today;
    const restoreKeys56 = ['together_mission_config', 'together_mission_piece', 'together_mission_thanks', 'together_mission_prayer', 'together_mission_mcheyne'];
    const removeDummy56 = () => {
      ['cfgStart', 'cfgLink', 'cfgFreq_piece', 'cfgFine_piece', 'cfgFreq_mcheyne', 'cfgFine_mcheyne', 'cfgFreq_thanks', 'cfgFine_thanks', 'cfgFreq_prayer', 'cfgFine_prayer'].forEach(id => { const el = doc.getElementById(id); if (el && el.parentNode === doc.body) el.parentNode.removeChild(el); });
    };
    const delRange56 = async (kind, ukey, from, to) => {
      if (kind === 'piece' || kind === 'thanks') {
        const col = kind === 'piece' ? C.data.together_mission_piece : C.data.together_mission_thanks;
        for (const id of Object.keys(col || {})) { const e = col[id]; if (e && e.userKey === ukey && e.date >= from && e.date <= to) await C.db.del((kind === 'piece' ? 'together_mission_piece/' : 'together_mission_thanks/') + id); }
      } else {
        const root56 = kind === 'prayer' ? 'together_mission_prayer' : 'together_mission_mcheyne';
        const mine56 = (C.data[root56] || {})[ukey] || {};
        for (const d of C.rangeDays(from, to)) { if (mine56[d]) await C.db.del(root56 + '/' + ukey + '/' + d); }
      }
    };
    try {
      C.today = () => '2026-12-22';
      if (!C.auth.me() || C.auth.me().id !== 'choe') { try { Auth._doLogout(); } catch (err) {} await Auth.login('choe', '5678', true); }
      if (M.sheetKey) M.closeMission(true);

      /* ---------- ① 주 목표 횟수(주 1~7회) 설정·저장·집계 ---------- */
      removeDummy56();
      C.ui.tab = 'mission'; C.ui.mView = 'config'; M.render(doc.getElementById('app')); await flush(2);
      const sel56 = doc.getElementById('cfgFreq_piece');
      ok(!!sel56 && sel56.tagName === 'SELECT', '1225-56: 미션 설정에 주 목표 선택칸(cfgFreq_piece)');
      eq(Array.from(sel56.options).filter(o => !o.hidden).map(o => o.textContent), ['주 1회', '주 2회', '주 3회', '주 4회', '주 5회', '주 6회', '매일 (주 7회)'], '1225-56: 주 목표 선택지 1~6회 + 매일(주 7회)');
      has(doc.getElementById('app').textContent, '주 목표', '1225-56: 설정 라벨 주 목표');
      setInputs({ cfgStart: '2026-12-01', cfgLink: '', cfgFreq_piece: '2', cfgFine_piece: '1000', cfgFreq_mcheyne: 'daily', cfgFine_mcheyne: '1000', cfgFreq_thanks: '1', cfgFine_thanks: '1000', cfgFreq_prayer: 'daily', cfgFine_prayer: '1000' });
      const logBefore56 = fb.log.length;
      await M.saveConfig(); await flush(8);
      const c56 = M.cfg();
      eq([c56.piece.freq, c56.piece.weeklyTarget, c56.thanks.freq, c56.thanks.weeklyTarget, c56.mcheyne.freq, c56.mcheyne.weeklyTarget, c56.prayer.weeklyTarget], ['weekly', 2, 'weekly', 1, 'daily', 7, 7], '1225-56: 주 목표 저장 — 조각 주2회·감사 주1회·매일=주7회');
      eq([fb.db.together_mission_config.piece.weeklyTarget, fb.db.together_mission_config.piece.freq, fb.db.together_mission_config.thanks.weeklyTarget, fb.db.together_mission_config.mcheyne.weeklyTarget], [2, 'weekly', 1, 7], '1225-56: together_mission_config/<미션>/weeklyTarget 저장');
      eq(fb.log.slice(logBefore56).filter(l => l.m === 'PATCH' && l.p.indexOf('together_mission_config') >= 0), [], '1225-56: 설정 저장은 PATCH 중첩 없이 PUT(set) 1회');
      ok(fb.log.slice(logBefore56).some(l => l.m === 'PUT' && l.p === 'together_mission_config'), '1225-56: together_mission_config PUT 저장');
      ok(M.freqLabel('weekly', 2) === '주 2회' && M.freqLabel('weekly', 1) === '주 1회' && M.freqLabel('daily', 7) === '매일', '1225-56: 문구 주 N회 반영');
      has(doc.getElementById('app').textContent, '주 2회', '1225-56: 설정 화면에 저장된 주 2회 표시');

      /* 조각말씀: 같은 날 2건 작성 → 인정 1회, 다른 날 1건 더 → 주 2회 달성 */
      await delRange56('piece', ownerKey, '2026-12-07', '2026-12-27');
      await delRange56('thanks', ownerKey, '2026-12-07', '2026-12-27');
      await delRange56('prayer', ownerKey, '2026-12-07', '2026-12-27');
      await C.db.post('together_mission_piece', { userKey: ownerKey, date: '2026-12-21', text: '1225-56 묵상 A', link: '', createdAt: 1000 });
      await C.db.post('together_mission_piece', { userKey: ownerKey, date: '2026-12-21', text: '1225-56 묵상 B', link: '', createdAt: 1001 });
      await flush(4);
      eq([M.allEntries('piece').filter(e => e.userKey === ownerKey && e.date === '2026-12-21').length, M.acceptedDays('piece', ownerKey, '2026-12-21', '2026-12-21')], [2, 1], '1225-56: 조각말씀 같은 날 2건 보존 · 인정은 1회');
      let cy56 = M.cycleStatus(ownerKey);
      eq([cy56.status.piece, cy56.weeklyInfo.piece.count, cy56.weeklyInfo.piece.target, cy56.weeklyCount, cy56.weeklyGoal], ['doing', 1, 2, 1, 3], '1225-56: 주 2회 중 1일 완료 → 진행 중(주간 합계 1/3: 조각 2회+감사 1회)');
      eq(M.weeklyStatus().users.find(u => u.key === ownerKey).cells.piece.text, '1/2', '1225-56: 주간 현황표 주 2회 셀 1/2');
      M.setView('mine'); await flush(4);
      has(doc.getElementById('missionProgress').textContent, '1/3', '1225-56: 진행률 주간 목표 합계 1/3');
      has(doc.getElementById('pieceCard').textContent, '주 2회', '1225-56: 조각말씀 카드 주 2회 배지');
      has(doc.getElementById('pieceCard').textContent, '주 2회 중 1회', '1225-56: 조각말씀 카드 주 2회 중 1회');
      await C.db.post('together_mission_piece', { userKey: ownerKey, date: '2026-12-22', text: '1225-56 묵상 C', link: '', createdAt: 1002 });
      await flush(4);
      cy56 = M.cycleStatus(ownerKey);
      eq([cy56.status.piece, cy56.weeklyInfo.piece.count, cy56.weeklyInfo.piece.done, cy56.weeklyCount, cy56.weeklyGoal], ['done', 2, true, 2, 3], '1225-56: 주 2회(12-21·12-22) 달성 → 완료');
      eq(M.weeklyStatus().users.find(u => u.key === ownerKey).cells.piece.text, 'O', '1225-56: 주간 현황표 주 2회 달성 O');
      await C.db.post('together_mission_piece', { userKey: ownerKey, date: '2026-12-22', text: '1225-56 묵상 D', link: '', createdAt: 1003 });
      await flush(4);
      eq([M.allEntries('piece').filter(e => e.userKey === ownerKey && e.date === '2026-12-22').length, M.acceptedDays('piece', ownerKey, '2026-12-22', '2026-12-22'), M.cycleStatus(ownerKey).weeklyInfo.piece.count], [2, 1, 2], '1225-56: 같은 날 추가 작성해도 주간 인정 횟수 증가 0');
      const dupPiece56 = M.allListHtml('piece');
      has(dupPiece56, '오늘 이미 인정됨 (추가 작성)', '1225-56: 조각말씀 중복 날짜 안내 배지');
      has(dupPiece56, '1225-56 묵상 C', '1225-56: 조각말씀 첫 글 보존');
      has(dupPiece56, '1225-56 묵상 D', '1225-56: 조각말씀 추가 글도 보존·표시');
      M.render(doc.getElementById('app')); await flush(2);
      has(doc.getElementById('pieceCard').textContent, '오늘 1회 인정 (작성 2건)', '1225-56: 요약 카드 오늘 1회 인정(작성 2건)');

      /* 감사일기: 같은 날 2건 → 인정 1회 */
      await C.db.post('together_mission_thanks', { userKey: ownerKey, date: '2026-12-22', title: '1225-56 감사1', text: '첫 감사', createdAt: 2000 });
      await C.db.post('together_mission_thanks', { userKey: ownerKey, date: '2026-12-22', title: '1225-56 감사2', text: '추가 감사', createdAt: 2001 });
      await flush(4);
      eq([M.allEntries('thanks').filter(e => e.userKey === ownerKey && e.date === '2026-12-22').length, M.acceptedDays('thanks', ownerKey, '2026-12-22', '2026-12-22'), M.cycleStatus(ownerKey).weeklyInfo.thanks.count], [2, 1, 1], '1225-56: 감사일기 같은 날 2건 보존 · 인정 1회');
      const tHtml56 = M.allListHtml('thanks');
      has(tHtml56, '오늘 이미 인정됨 (추가 작성)', '1225-56: 감사일기 중복 날짜 안내');
      ok(tHtml56.indexOf('1225-56 감사1') >= 0 && tHtml56.indexOf('1225-56 감사2') >= 0, '1225-56: 감사일기 두 글 모두 보존·표시');

      /* 기도: 같은 날 2회 완료 → 인정 1회 · 연간 누적은 인정 일수, 기록은 모두 보존 */
      await C.db.del('together_mission_prayer/' + ownerKey + '/2026-11-30');
      const pBefore56 = M.prayerYearStats(ownerKey, '2026');
      await C.db.post('together_mission_prayer/' + ownerKey + '/2026-11-30', { sec: 600, completedAt: new Date(2026, 10, 30, 9, 0, 0).getTime(), late: false });
      const pAfterOne56 = M.prayerYearStats(ownerKey, '2026');
      await C.db.post('together_mission_prayer/' + ownerKey + '/2026-11-30', { sec: 600, completedAt: new Date(2026, 10, 30, 21, 0, 0).getTime(), late: false });
      const pAfterTwo56 = M.prayerYearStats(ownerKey, '2026');
      eq([pAfterOne56.count - pBefore56.count, pAfterTwo56.count - pBefore56.count, pAfterTwo56.records - pBefore56.records], [1, 1, 2], '1225-56: 기도 같은 날 2회 → 인정 1일 · 기록 2건 보존');
      await C.db.post('together_mission_prayer/' + ownerKey + '/2026-12-22', { sec: 600, completedAt: new Date(2026, 11, 22, 7, 0, 0).getTime(), late: false });
      await C.db.post('together_mission_prayer/' + ownerKey + '/2026-12-22', { sec: 600, completedAt: new Date(2026, 11, 22, 20, 0, 0).getTime(), late: false });
      await flush(4);
      eq([M.acceptedDays('prayer', ownerKey, '2026-12-22', '2026-12-22'), M.cycleStatus(ownerKey).status.prayer], [1, 'done'], '1225-56: 기도 같은 날 2회 완료 → 인정 1회 · 오늘 완료');
      if (M.sheetKey) M.closeMission(true);
      M.openMission('prayer'); await flush(6);
      const prToday56 = doc.getElementById('prayerTodayLog');
      has(prToday56.querySelector('.sub-title').textContent, '오늘 완료 2회 · 인정 1회', '1225-56: 기도 팝업 오늘 완료 2회·인정 1회');
      eq(prToday56.querySelectorAll('.pr-rec').length, 2, '1225-56: 기도 완료 기록 2건 모두 표시');
      ok(prToday56.querySelectorAll('.dup-day-badge').length >= 1, '1225-56: 기도 추가 완료 기록에 인정 1회 배지');
      has(doc.getElementById('prayerYearRecords').textContent, '하루에 여러 번 완료해도 인정은 1회', '1225-56: 기도 연간 카드 하루 1회 안내');
      M.closeMission(true);

      /* 주간 정산 보고서: 주 2회 목표 — 부족 횟수만큼 벌금, 충족 시 0원 */
      await delRange56('piece', ownerKey, '2026-12-07', '2026-12-20');
      await C.db.post('together_mission_piece', { userKey: ownerKey, date: '2026-12-08', text: 'w1', link: '', createdAt: 3000 });
      await C.db.post('together_mission_piece', { userKey: ownerKey, date: '2026-12-08', text: 'w1b', link: '', createdAt: 3001 });
      await C.db.post('together_mission_piece', { userKey: ownerKey, date: '2026-12-15', text: 'w2a', link: '', createdAt: 3002 });
      await C.db.post('together_mission_piece', { userKey: ownerKey, date: '2026-12-17', text: 'w2b', link: '', createdAt: 3003 });
      await flush(4);
      const rowW1 = M.report(M.periodRange('weekpick', '2026-12-07')).users.find(u => u.key === ownerKey).missions.piece;
      const rowW2 = M.report(M.periodRange('weekpick', '2026-12-14')).users.find(u => u.key === ownerKey).missions.piece;
      eq([rowW1.freq, rowW1.weeklyTarget, rowW1.ok, rowW1.fail, rowW1.fine], ['weekly', 2, 1, 1, 1000], '1225-56: 주 2회 목표 주간 — 1일만 완료 → 1회 부족 벌금 1,000원');
      eq([rowW2.ok, rowW2.fail, rowW2.fine], [2, 0, 0], '1225-56: 주 2회 목표 주간 — 2일 완료 → 성공·벌금 0');
      C.ui.tab = 'mission'; C.ui.mView = 'all'; M.periodKind = 'weekpick'; M.periodWeek = '2026-12-07'; M.render(doc.getElementById('app')); await flush(2);
      const allHtml56 = doc.getElementById('app').textContent;
      has(allHtml56, '주 2회', '1225-56: 정산 화면 미션 행 주 2회 표시');
      has(allHtml56, '목표 횟수(주 N회)', '1225-56: 정산 기준 주 N회 목표 안내');
      has(allHtml56, '하루에 여러 번 기록해도 인정은 1일 1회', '1225-56: 정산 기준 일 1회 인정 안내');

      /* 7회 선택 → 매일(daily) 모드 */
      C.ui.mView = 'mine'; M.render(doc.getElementById('app')); await flush(2);
      setInputs({ cfgStart: '2026-12-01', cfgLink: '', cfgFreq_piece: '2', cfgFine_piece: '1000', cfgFreq_mcheyne: '7', cfgFine_mcheyne: '1000', cfgFreq_thanks: '1', cfgFine_thanks: '1000', cfgFreq_prayer: 'daily', cfgFine_prayer: '1000' });
      await M.saveConfig(); await flush(8);
      eq([M.cfg().mcheyne.freq, M.cfg().mcheyne.weeklyTarget], ['daily', 7], '1225-56: 주 목표 7회 선택 → 매일(daily) 모드');
      removeDummy56();

      /* ---------- ③ 맥체인 다음 날(미래) 미리 체크 잠금 ---------- */
      await C.db.del('together_mission_config/mcheynePeriod'); await flush(2);
      await delRange56('mcheyne', ownerKey, '2026-12-20', '2026-12-28');
      let futureErr56 = null;
      const logM56 = fb.log.length;
      try { await M.toggleMcheyne('2026-12-23', 0); } catch (e) { futureErr56 = e; }
      ok(!!futureErr56 && futureErr56.message.indexOf('내일(00:00 이후)부터 체크할 수 있어요') >= 0, '1225-56: toggleMcheyne 미래 날짜(2026-12-23) 차단');
      eq(M.mcheyneState(ownerKey, '2026-12-23'), [false, false, false, false], '1225-56: 미래 날짜 체크 시도 후 상태 변화 없음');
      eq(fb.log.slice(logM56).filter(l => /together_mission_mcheyne/.test(l.p) && l.m !== 'GET'), [], '1225-56: 미래 날짜 차단 시 DB 쓰기 0');
      if (M.sheetKey) M.closeMission(true);
      M.mcDate = '2026-12-23'; M.mcMonth = '2026-12'; M.mcCalOpen = false;
      M.openMission('mcheyne'); await flush(4);
      eq(doc.querySelectorAll('.mc-row-toggle[disabled]').length, 4, '1225-56: 내일(2026-12-23) 맥체인 체크 버튼 4개 모두 disabled');
      ok(!!doc.getElementById('mcFutureNote') && doc.getElementById('mcFutureNote').textContent.indexOf('내일(00:00 이후)부터 체크할 수 있어요') >= 0, '1225-56: 미래 날짜 잠금 안내 문구');
      ok(doc.getElementById('mcCheckAllBtn').disabled === true && doc.getElementById('mcCheckAllBtn').textContent.indexOf('🔒') >= 0, '1225-56: 내일 전체 체크 버튼 잠김(🔒·disabled)');
      ok(doc.querySelectorAll('.mc-read-row.locked').length === 4, '1225-56: 미래 날짜 잠금 스타일(.locked)');
      doc.getElementById('toastRoot').innerHTML = '';
      await M.mcToggle(0); await flush(2);
      has(doc.getElementById('toastRoot').textContent, '내일(00:00 이후)부터 체크할 수 있어요', '1225-56: mcToggle 미래 날짜 → 안내 토스트');
      eq(M.mcheyneState(ownerKey, '2026-12-23')[0], false, '1225-56: mcToggle 차단 후 미체크 유지');
      doc.getElementById('toastRoot').innerHTML = '';
      eq(await M.mcSetAll(true), false, '1225-56: mcSetAll 미래 날짜 차단(false)');
      has(doc.getElementById('toastRoot').textContent, '내일(00:00 이후)부터 체크할 수 있어요', '1225-56: mcSetAll 미래 날짜 → 안내 토스트');
      eq(M.mcheyneState(ownerKey, '2026-12-23'), [false, false, false, false], '1225-56: 전체 체크 차단 후 미체크 유지');
      doc.getElementById('toastRoot').innerHTML = '';
      eq(await M.mcToggleAt('2026-12-23', 1), false, '1225-56: mcToggleAt 미래 날짜 차단(false)');
      eq(fb.log.slice(logM56).filter(l => /together_mission_mcheyne/.test(l.p) && l.m !== 'GET'), [], '1225-56: 핸들러 우회 시도 모두 DB 쓰기 0');

      /* 오늘·과거는 정상 체크/해제 */
      M.mcDate = '2026-12-22'; M.renderSheetBody(); await flush(2);
      eq(doc.querySelectorAll('.mc-row-toggle[disabled]').length, 0, '1225-56: 오늘(2026-12-22) 체크 버튼 활성');
      ok(!doc.getElementById('mcFutureNote'), '1225-56: 오늘은 잠금 안내 없음');
      await M.mcToggle(0); await flush(6);
      eq(M.mcheyneState(ownerKey, '2026-12-22')[0], true, '1225-56: 오늘 날짜 체크 가능');
      await M.mcToggle(0); await flush(6);
      eq(M.mcheyneState(ownerKey, '2026-12-22')[0], false, '1225-56: 오늘 날짜 해제 가능');
      M.mcDate = '2026-12-21'; M.renderSheetBody(); await flush(2);
      eq(doc.querySelectorAll('.mc-row-toggle[disabled]').length, 0, '1225-56: 지난 날짜(2026-12-21) 체크 버튼 활성');
      await M.mcToggle(0); await flush(6);
      eq(M.mcheyneState(ownerKey, '2026-12-21')[0], true, '1225-56: 지난 날짜 체크 가능');
      await M.mcToggle(0); await flush(6);
      eq(M.mcheyneState(ownerKey, '2026-12-21')[0], false, '1225-56: 지난 날짜 해제 가능');

      /* KST 자정 경계 — 같은 날짜라도 오늘이 12-23 이 되면 잠금 해제 */
      eq([C.ymd(new Date(2026, 11, 22, 0, 0, 0)), C.ymd(new Date(2026, 11, 22, 23, 59, 59))], ['2026-12-22', '2026-12-22'], '1225-56: 로컬 자정 경계 날짜(UTC 변환 없음)');
      eq([M.isMcFuture('2026-12-22'), M.isMcFuture('2026-12-23'), M.isMcFuture('2026-12-21')], [false, true, false], '1225-56: 미래 판정(오늘=허용·내일=잠금·어제=허용)');
      M.mcDate = '2026-12-23'; C.today = () => '2026-12-23'; M.renderSheetBody(); await flush(2);
      ok(!doc.getElementById('mcFutureNote') && doc.querySelectorAll('.mc-row-toggle[disabled]').length === 0, '1225-56: 자정(00:00) 지나 12-23 이 되면 잠금 해제');
      await M.mcToggle(0); await flush(6);
      eq(M.mcheyneState(ownerKey, '2026-12-23')[0], true, '1225-56: 00:00 이후 어제의 내일이 오늘이 되어 체크 가능');
      await M.mcToggle(0); await flush(6);
      eq(M.mcheyneState(ownerKey, '2026-12-23')[0], false, '1225-56: 00:00 이후 체크 해제 가능');
      C.today = () => '2026-12-22';
      eq(M.isMcFuture('2026-12-23'), true, '1225-56: 다시 12-22 기준이면 12-23 잠금');

      /* 본문 뷰어(bible-viewer) 체크 버튼도 잠금 + 저장 차단 */
      M.mcDate = '2026-12-23'; M.renderSheetBody();
      const logB56 = fb.log.length;
      B.openFromMcheyne('2026-12-23', 0); await flush(14);
      const bBtn56 = doc.getElementById('bibleCheckBtn');
      ok(!!bBtn56 && bBtn56.disabled === true && bBtn56.textContent.indexOf('🔒') >= 0 && bBtn56.textContent.indexOf('내일(00:00 이후)부터 체크할 수 있어요') >= 0, '1225-56: 성경 뷰어 미래 날짜 체크 버튼 disabled·자물쇠');
      doc.getElementById('toastRoot').innerHTML = '';
      const bRes56 = await B.toggleRead(); await flush(4);
      eq([bRes56, M.mcheyneState(ownerKey, '2026-12-23')[0]], [false, false], '1225-56: 성경 뷰어 toggleRead 미래 날짜 차단');
      has(doc.getElementById('toastRoot').textContent, '내일(00:00 이후)부터 체크할 수 있어요', '1225-56: 성경 뷰어 미래 날짜 → 안내 토스트');
      eq(fb.log.slice(logB56).filter(l => /together_mission_mcheyne/.test(l.p) && l.m !== 'GET'), [], '1225-56: 성경 뷰어 차단 시 DB 쓰기 0');
      B.close(true); await flush(8);
      B.openFromMcheyne('2026-12-22', 0); await flush(14);
      const bBtnT56 = doc.getElementById('bibleCheckBtn');
      ok(!!bBtnT56 && bBtnT56.disabled === false && bBtnT56.textContent.indexOf('00:00') < 0 && bBtnT56.textContent.indexOf('이 구절 읽음 체크') >= 0, '1225-56: 성경 뷰어 오늘 날짜 체크 버튼 정상 활성');
      B.close(true); await flush(8);
      if (M.sheetKey) M.closeMission(true);
      await flush(4);
    } finally {
      try { if (win.TG && win.TG.bible && win.TG.bible.isOpen && win.TG.bible.isOpen()) win.TG.bible.close(true); } catch (e0) {}
      try { if (M.sheetKey) M.closeMission(true); } catch (e1) {}
      C.today = prevToday56;
      for (const k of restoreKeys56) {
        if (snap56[k] === undefined) { try { await C.db.del(k); } catch (e2) {} }
        else { try { await C.db.set(k, JSON.parse(JSON.stringify(snap56[k]))); } catch (e3) {} }
      }
      removeDummy56();
      M.mcDate = '2026-12-22'; M.mcMonth = '2026-12'; M.mcCalOpen = false;
      C.ui.tab = 'home'; C.ui.mView = 'mine';
      await flush(8);
    }
  }

  /* ============ 30.13. 1225-57: 우하단 ↻ 새로고침 버튼 (↑ → ↓ → ↻ → 🏠) ============ */
  console.log('30.13) 1225-57 ↻ 새로고침 버튼');
  {
    const idx57 = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
    const sw57 = fs.readFileSync(path.join(ROOT, 'sw.js'), 'utf8');
    const css57 = fs.readFileSync(path.join(ROOT, 'styles.css'), 'utf8');
    const app57 = fs.readFileSync(path.join(ROOT, 'app.js'), 'utf8');
    has(idx57, 'id="fabRefresh"', '1225-57: index.html ↻ 새로고침 버튼');
    has(idx57, 'class="fab-mini" id="fabRefresh" aria-label="새로고침" title="새로고침" onclick="TG.app.fabRefresh()">↻</button>', '1225-57: fabRefresh 속성·클릭 핸들러·글자 ↻');
    ok(idx57.indexOf('id="appShell"') < idx57.indexOf('id="fabBottom"') && idx57.indexOf('id="fabBottom"') < idx57.indexOf('id="fabRefresh"') && idx57.indexOf('id="fabRefresh"') < idx57.indexOf('id="fabTop"'), '1225-57: fabRefresh 는 #appShell 안(로그인 화면 숨김) · fabBottom 바로 아래 위치');
    has(css57, '#fabBottom, #fabTop, #fabRefresh { position: fixed;', '1225-57: styles.css ↻ 플로팅 스타일 재사용(원형·fixed)');
    has(css57, '#fabRefresh { bottom: calc(var(--bnav-h) + 10px + var(--fab-home) + var(--fab-gap) + env(safe-area-inset-bottom, 0px)); }', '1225-57: ↻ 는 🏠 바로 위');
    has(css57, 'body.modal-open #fabRefresh, body.sheet-open #fabRefresh', '1225-57: 모달·시트 열리면 ↻ 숨김');
    has(css57, 'body.fp-open #fabRefresh', '1225-57: 포스터 전체화면에서 ↻ 숨김');
    has(css57, 'body:has(#fmSheet) #fabRefresh', '1225-57: 월간교제록 인쇄에서 ↻ 숨김');
    has(css57, '#fabRefresh { display: none !important; } /* 1225-57: 인쇄에서 ↻ 숨김 */', '1225-57: 인쇄 미디어에서 ↻ 숨김');
    has(css57, '#fabRefresh.spinning { animation: tgFabSpin .6s linear infinite; }', '1225-57: 클릭 회전 피드백');
    has(css57, '.shell { padding-bottom: 228px; }', '1225-57: 4단 스택만큼 하단 여백 확보');
    has(sw57, "var CACHE = 'together-v1225-80'", '1225-57: sw.js CACHE');
    has(idx57, 'app.js?v=1225-80', '1225-57: index.html app.js?v=1225-80');
    eq(C.VERSION, '1225-80', '1225-57: core VERSION');
    has(app57, 'G.fabRefresh = function', '1225-57: app.js G.fabRefresh');
    has(app57, 'reg.update()', '1225-57: 서비스워커 최신 확인 registration.update()');
    has(app57, 'location.reload()', '1225-57: 페이지 새로고침 location.reload()');
    has(app57, "classList.add('spinning')", '1225-57: 클릭 시 회전 클래스');

    /* 동작: SW 등록 객체가 있으면 update() 호출, 없어도 예외 없이 새로고침 */
    const appEl57 = doc.getElementById('appShell');
    const fabBtn57 = doc.createElement('button'); fabBtn57.id = 'fabRefresh'; fabBtn57.className = 'fab-mini';
    appEl57.appendChild(fabBtn57);
    let upd57 = 0;
    const prevSW57 = Object.getOwnPropertyDescriptor(win.navigator, 'serviceWorker');
    const prevReg57 = C.app._swReg;
    try {
      Object.defineProperty(win.navigator, 'serviceWorker', { value: { getRegistration: () => Promise.resolve({ update: () => { upd57++; return Promise.resolve(); } }) }, configurable: true });
      C.app._swReg = null;
      C.app.fabRefresh();
      ok(fabBtn57.classList.contains('spinning'), '1225-57: fabRefresh → 버튼 .spinning 회전 시작');
      await flush(8); await sleep(40);
      eq(upd57, 1, '1225-57: fabRefresh → registration.update() 1회 호출');
      await sleep(420);
      Object.defineProperty(win.navigator, 'serviceWorker', { value: undefined, configurable: true });
      let noThrow57 = true;
      try { C.app.fabRefresh(); } catch (e) { noThrow57 = false; }
      ok(noThrow57, '1225-57: 서비스워커 미지원 환경에서도 예외 없이 새로고침 호출');
      await flush(8);
    } finally {
      await sleep(320);
      if (prevSW57) Object.defineProperty(win.navigator, 'serviceWorker', prevSW57); else { try { delete win.navigator.serviceWorker; } catch (e) {} }
      C.app._swReg = prevReg57;
      if (fabBtn57.parentNode) fabBtn57.parentNode.removeChild(fabBtn57);
    }
  }

  /* ============ 30.14. 1225-58: 일정 ↔ 교제록 3종 자동 등록·연동 ============ */
  console.log('30.14) 1225-58 일정 ↔ 교제록 3종 자동 등록·연동');
  {
    const E = C.events;
    const idx58 = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
    const sw58 = fs.readFileSync(path.join(ROOT, 'sw.js'), 'utf8');
    const css58 = fs.readFileSync(path.join(ROOT, 'styles.css'), 'utf8');
    const fel58 = fs.readFileSync(path.join(ROOT, 'fellowship.js'), 'utf8');
    const ev58 = fs.readFileSync(path.join(ROOT, 'events.js'), 'utf8');
    has(idx58, 'styles.css?v=1225-80', '1225-58: index.html styles.css?v=1225-80');
    has(idx58, 'events.js?v=1225-80', '1225-58: index.html events.js?v=1225-80');
    has(idx58, 'fellowship.js?v=1225-80', '1225-58: index.html fellowship.js?v=1225-80');
    has(sw58, "var CACHE = 'together-v1225-80'", '1225-58: sw.js CACHE');
    eq(C.VERSION, '1225-80', '1225-58: core VERSION');
    has(fel58, 'F.classifyEvent = function (ev)', '1225-58: fellowship.js 공용 분류기 F.classifyEvent');
    has(fel58, 'F.isDeptEvent = function (ev) { var c = F.classifyEvent(ev); return !!c && c.type === \'dept\'; };', '1225-58: isDeptEvent 가 공용 분류기 위임(월간교제 규칙과 단일 소스)');
    has(fel58, 'F.isOfficerEvent = function (ev) { var c = F.classifyEvent(ev); return !!c && c.type === \'officer\'; };', '1225-58: isOfficerEvent 가 공용 분류기 위임');
    has(fel58, 'F.isVisitEvent = function (ev) { var c = F.classifyEvent(ev); return !!c && c.type === \'visit\'; };', '1225-58: isVisitEvent 가 공용 분류기 위임');
    has(ev58, 'C.fellowship.classifyEvent(autoEv)', '1225-58: events.js 일정 저장 시 공용 분류기 사용');
    has(fel58, 'F.syncLinkedRecord = async function', '1225-58: F.syncLinkedRecord 수정 동기화');
    has(fel58, 'F.syncFromEvents = async function', '1225-58: F.syncFromEvents 달력 일정 불러오기');
    has(fel58, '📅 달력 일정 불러오기', '1225-58: 달력 일정 불러오기 버튼 문구');
    has(fel58, '📅 일정 연동', '1225-58: 카드 📅 일정 연동 배지');
    has(ev58, '📝 교제록 열기', '1225-58: 일정의 📝 교제록 열기 버튼');
    has(css58, '.f-linked-badge {', '1225-58: styles.css .f-linked-badge');
    has(css58, '.f-sync-btn {', '1225-58: styles.css .f-sync-btn');
    /* 기존 일정 패치 평탄 multi-path — 중첩 객체 페이로드 없음(정적 검사 재확인) */
    has(fel58, "patches[fid + '/date'] = ev.start || '';", '1225-58: 동기화는 평탄 multi-path 키 fid/date');
    has(fel58, "patches[fid + '/title'] = String(ev.title || '');", '1225-58: 동기화는 평탄 multi-path 키 fid/title');
    has(fel58, "patches[fid + '/place'] = String(ev.place || '');", '1225-58: 동기화는 평탄 multi-path 키 fid/place');
    ok(!/patches\[fid\]\s*=\s*\{/.test(fel58) && !/patches\[fid\]\s*=\s*\{/.test(ev58), '1225-58: 중첩 객체 patches[fid] = {…} 없음');

    /* ---------- 격리: 기존 일정·교제록·임원 태그 스냅샷 후 되돌린다 ---------- */
    if (!C.auth.me() || C.auth.me().id !== 'choe') { try { Auth._doLogout(); } catch (err) {} await Auth.login('choe', '5678', true); }
    const me58 = C.auth.me();
    const snap58 = {
      events: JSON.parse(JSON.stringify(fb.db.together_events || {})),
      fellowship: JSON.parse(JSON.stringify(fb.db.together_fellowship || {})),
      meta: JSON.parse(JSON.stringify(fb.db.together_meta || {}))
    };
    try { for (let i = win.localStorage.length - 1; i >= 0; i--) { const k = win.localStorage.key(i); if (k && k.indexOf('together_fellowship_draft_') === 0) win.localStorage.removeItem(k); } } catch (err) {}
    const types58 = [
      { id: 'church', name: '교회', color: '#2563eb', bg: '#dbeafe' },
      { id: 'youth', name: '청년회', color: '#16a34a', bg: '#dcfce7' },
      { id: 'together', name: '동행부', color: '#7c3aed', bg: '#ede9fe' },
      { id: 'nation', name: '전국', color: '#d97706', bg: '#fef3c7' }
    ];
    fb.db.together_events = { _types: JSON.parse(JSON.stringify(types58)) };
    fb.db.together_fellowship = {};
    if (!fb.db.together_meta || typeof fb.db.together_meta !== 'object') fb.db.together_meta = {};
    delete fb.db.together_meta.officer_types;
    C.data.together_events = JSON.parse(JSON.stringify(fb.db.together_events));
    C.data.together_fellowship = {};
    if (!C.data.together_meta || typeof C.data.together_meta !== 'object') C.data.together_meta = {};
    delete C.data.together_meta.officer_types;
    E.state = { q: '', typeId: 'all', typeIds: [], cal: false, ym: '' };
    E.form = null; E.day = null;
    C.ui.tab = 'fellowship'; C.ui.fellowshipType = 'events';
    await flush(4);

    const fRecs58 = () => Object.values(fb.db.together_fellowship || {});
    const fByEvent58 = (eid) => fRecs58().filter(r => r && r.eventId === eid);
    const evByTitle58 = (t) => Object.entries(fb.db.together_events || {}).filter(([k, v]) => k.charAt(0) !== '_' && v && v.title === t);
    const realFetch58 = win.fetch;

    /* ---------- ① 3종 분류 정확성(우선순위 · 일반 일정 제외 · 임원 종류 추론) ---------- */
    eq(F.classifyEvent({ typeId: 'together', title: '12월 부서교제' }), { type: 'dept' }, '1225-58: 분류 — 12월 부서교제 → dept');
    eq(F.classifyEvent({ typeId: 'together', title: '동행부 교제 나들이' }).type, 'dept', '1225-58: 분류 — 동행부 교제 나들이 → dept');
    eq(F.classifyEvent({ typeId: 'together', title: '12월 임원교제' }).type, 'officer', '1225-58: 분류 — 12월 임원교제 → officer');
    eq(F.classifyEvent({ typeId: 'together', title: '12월 임원교제' }).officerTypeId, 'dept_off', '1225-58: 임원 종류 추론 — 기본(동행부) = dept_off');
    eq(F.classifyEvent({ typeId: 'together', title: '청년전체 임원교제' }).officerTypeId, 'all_off', '1225-58: 임원 종류 추론 — 청년전체 → all_off');
    eq(F.classifyEvent({ typeId: 'together', title: '청년전체 임원교제' }).officerType, '청년전체 임원교제', '1225-58: 임원 종류 이름 — 청년전체 임원교제');
    eq(F.classifyEvent({ typeId: 'together', title: '부서장 임원교제' }).officerTypeId, 'head_off', '1225-58: 임원 종류 추론 — 부서장 → head_off');
    eq(F.classifyEvent({ typeId: 'together', title: '동행부 임원교제' }).officerTypeId, 'dept_off', '1225-58: 임원 종류 추론 — 동행부 → dept_off');
    eq(F.classifyEvent({ typeId: 'together', title: '김○○ 가정 심방' }).type, 'visit', '1225-58: 분류 — 심방 → visit');
    eq(F.classifyEvent({ typeId: 'together', title: '임원 심방' }).type, 'visit', '1225-58: 우선순위 — 심방 > 임원교제(dept 아님)');
    eq(F.classifyEvent({ typeId: 'together', title: '임원교제 겸 교제' }).type, 'officer', '1225-58: 우선순위 — 임원교제 > 부서교제');
    eq(F.classifyEvent({ typeId: 'together', title: '동행부 정기 모임' }), null, '1225-58: 분류 — 교제·심방·임원 없는 동행부 일반 일정 제외');
    eq(F.classifyEvent({ typeId: 'church', title: '주일 말씀 교제' }), null, '1225-58: 분류 — 교회 일정 제외');
    eq(F.classifyEvent({ typeId: 'youth', title: '청년회 임원교제' }), null, '1225-58: 분류 — 청년회 일정 제외');
    eq(F.classifyEvent({ typeId: 'nation', title: '전국 연합 심방 교제' }), null, '1225-58: 분류 — 전국 일정 제외');
    eq(F.classifyEvent({ typeId: 'together', title: '월간 모임', note: '심방 준비' }).type, 'visit', '1225-58: 분류 — 메모에 심방 → visit(기존 규칙)');
    ok(F.isVisitEvent({ typeId: 'together', title: '김○○ 심방' }) && !F.isDeptEvent({ typeId: 'together', title: '김○○ 심방' }), '1225-58: isVisitEvent/isDeptEvent 공용 분류기와 일치');
    ok(F.isOfficerEvent({ typeId: 'together', title: '12월 임원교제' }) && !F.isDeptEvent({ typeId: 'together', title: '12월 임원교제' }), '1225-58: isOfficerEvent 공용 분류기와 일치');

    /* ---------- ② 새 일정 저장 → 해당 교제록 자동 생성(eventId 연결 · 빈 본문/참석자/사진) ---------- */
    E.openForm();
    setInputs({ evTitle: '12월 4부서 교제', evType: 'together', evStart: '2027-01-08', evEnd: '', evPlace: '청년부실', evNote: '메모는 일정에만' });
    await E.saveForm(); await flush(10);
    const evDept58 = evByTitle58('12월 4부서 교제')[0];
    ok(!!evDept58, '1225-58: 새 동행부 부서교제 일정 저장');
    const evDeptId58 = evDept58[0];
    const deptRecs58 = fByEvent58(evDeptId58);
    eq(deptRecs58.length, 1, '1225-58: 일정 저장 → 부서 교제록 1건 자동 생성(중복 0)');
    const fidDept58 = Object.keys(fb.db.together_fellowship).filter(k => fb.db.together_fellowship[k].eventId === evDeptId58)[0];
    ok(!!fidDept58, '1225-58: 자동 생성 교제록에 eventId = 일정 id 연결');
    eq([deptRecs58[0].type, deptRecs58[0].date, deptRecs58[0].title, deptRecs58[0].place], ['dept', '2027-01-08', '12월 4부서 교제', '청년부실'], '1225-58: 자동 교제록 필드 — type/date/title/place');
    eq(deptRecs58[0].body, '2027년 1월 8일 (금) 12월 4부서 교제', '1225-58: 자동 교제록 본문 — 부서교제 포스터 형식(날짜·요일·제목, 교제내용 없으면 제목만)');
    eq([deptRecs58[0].people, deptRecs58[0].photos], [[], []], '1225-58: 자동 교제록 참석자·사진 빈 기본값');
    eq([deptRecs58[0].author, deptRecs58[0].authorKey], ['최성영', me58.key], '1225-58: 자동 교제록 작성자 기록');
    ok(deptRecs58[0].createdAt > 0, '1225-58: 자동 교제록 createdAt 기록');
    has(doc.getElementById('toastRoot').textContent, '부서 교제록에 자동 등록', '1225-58: 자동 등록 토스트');

    E.openForm();
    setInputs({ evTitle: '2027년 1월 청년전체 임원교제', evType: 'together', evStart: '2027-01-10', evEnd: '', evPlace: '2층 회의실', evNote: '' });
    await E.saveForm(); await flush(10);
    const evOffId58 = evByTitle58('2027년 1월 청년전체 임원교제')[0][0];
    const offRecs58 = fByEvent58(evOffId58);
    eq(offRecs58.length, 1, '1225-58: 임원교제 일정 저장 → 임원 교제록 1건 자동 생성');
    const fidOff58 = Object.keys(fb.db.together_fellowship).filter(k => fb.db.together_fellowship[k].eventId === evOffId58)[0];
    eq([offRecs58[0].type, offRecs58[0].officerTypeId, offRecs58[0].officerType], ['officer', 'all_off', '청년전체 임원교제'], '1225-58: 임원교제 자동 교제록 — type officer · officerTypeId/officerType 자동 추론');
    eq([offRecs58[0].body, offRecs58[0].people, offRecs58[0].photos], ['2027년 1월 청년전체 임원교제', [], []], '1225-58: 임원교제 자동 교제록 본문 = 제목(교제내용 없으면 제목만) · 참석자·사진 빈 기본값');

    E.openForm();
    setInputs({ evTitle: '박○○ 자매 심방', evType: 'together', evStart: '2027-01-12', evEnd: '', evPlace: '카페', evNote: '' });
    await E.saveForm(); await flush(10);
    const evVisitId58 = evByTitle58('박○○ 자매 심방')[0][0];
    const visitRecs58 = fByEvent58(evVisitId58);
    eq(visitRecs58.length, 1, '1225-58: 심방 일정 저장 → 심방 교제록 1건 자동 생성');
    const fidVisit58 = Object.keys(fb.db.together_fellowship).filter(k => fb.db.together_fellowship[k].eventId === evVisitId58)[0];
    eq([visitRecs58[0].type, visitRecs58[0].date, visitRecs58[0].title, visitRecs58[0].place], ['visit', '2027-01-12', '박○○ 자매 심방', '카페'], '1225-58: 심방 자동 교제록 필드');
    eq(visitRecs58[0].body, '박○○ 자매 심방', '1225-58: 심방 자동 교제록 본문 = 제목(교제내용 없으면 제목만)');

    const countBeforeExcl58 = fRecs58().length;
    E.openForm();
    setInputs({ evTitle: '신년 주일 말씀 교제', evType: 'church', evStart: '2027-01-17', evEnd: '', evPlace: '본당', evNote: '' });
    await E.saveForm(); await flush(8);
    E.openForm();
    setInputs({ evTitle: '청년회 임원교제', evType: 'youth', evStart: '2027-01-18', evEnd: '', evPlace: '', evNote: '' });
    await E.saveForm(); await flush(8);
    E.openForm();
    setInputs({ evTitle: '동행부 정기 모임', evType: 'together', evStart: '2027-01-19', evEnd: '', evPlace: '', evNote: '' });
    await E.saveForm(); await flush(8);
    eq(fRecs58().length, countBeforeExcl58, '1225-58: 교회·청년회·일반 동행부 일정은 교제록 자동 생성 0건');

    /* ---------- ③ 수정 동기화 — date·title·place·updatedAt·updatedBy 만 평탄 PATCH, body·people·photos 100% 보존 ---------- */
    await C.db.patch('together_fellowship', {
      [fidDept58 + '/body']: '은혜의 교제 나눔',
      [fidDept58 + '/people']: ['김형제b', '박자매s'],
      [fidDept58 + '/photos']: ['data:image/jpeg;base64,AAA'],
      [fidDept58 + '/topic']: '평화의 왕'
    }); await flush(4);
    const beforeDept58 = JSON.parse(JSON.stringify(fb.db.together_fellowship[fidDept58]));
    let sentF58 = [];
    win.fetch = (u, opt) => {
      if (String(u).indexOf('firebaseio.com') >= 0 && ((opt && opt.method) || 'GET') === 'PATCH' && String(u).indexOf('together_fellowship') >= 0) sentF58.push({ url: String(u), body: JSON.parse(opt.body) });
      return realFetch58(u, opt);
    };
    E.openForm(evDeptId58);
    setInputs({ evTitle: '12월 4부서 교제 (수정)', evStart: '2027-01-09', evPlace: '교회 2층' });
    await E.saveForm(); await flush(10);
    win.fetch = realFetch58;
    eq(sentF58.length, 1, '1225-58: 일정 수정 → together_fellowship PATCH 1회');
    const pkeys58 = Object.keys(sentF58[0].body).sort();
    eq(pkeys58, [fidDept58 + '/date', fidDept58 + '/place', fidDept58 + '/title', fidDept58 + '/updatedAt', fidDept58 + '/updatedBy'].sort(), '1225-58: 동기화 PATCH 키 = fid/date·title·place·updatedAt·updatedBy 평탄 multi-path 만');
    ok(pkeys58.every(k => typeof sentF58[0].body[k] !== 'object'), '1225-58: 동기화 PATCH 값 전부 원시값(중첩 객체 0)');
    const afterDept58 = fb.db.together_fellowship[fidDept58];
    eq([afterDept58.date, afterDept58.title, afterDept58.place, afterDept58.updatedBy], ['2027-01-09', '12월 4부서 교제 (수정)', '교회 2층', '최성영'], '1225-58: 수정 동기화 — date·title·place·updatedBy 반영');
    ok(afterDept58.updatedAt > 0, '1225-58: 수정 동기화 — updatedAt 반영');
    eq([afterDept58.body, afterDept58.people, afterDept58.photos, afterDept58.topic, afterDept58.createdAt, afterDept58.createdBy], [beforeDept58.body, beforeDept58.people, beforeDept58.photos, beforeDept58.topic, beforeDept58.createdAt, beforeDept58.createdBy], '1225-58: 수정 동기화 후 body·people·photos·topic·createdAt 100% 보존');
    eq(C.data.together_fellowship[fidDept58].title, '12월 4부서 교제 (수정)', '1225-58: 로컬 미러에도 동기화 반영');
    has(doc.getElementById('toastRoot').textContent, '동기화했습니다', '1225-58: 수정 동기화 토스트');
    ok(!Object.prototype.hasOwnProperty.call(C.data.together_fellowship, fidDept58 + '/title'), '1225-58: 로컬 미러에 "id/필드" 리터럴 키 없음');

    /* 임원교제 — 사용자가 수동 바꾼 officerType 은 덮어쓰지 않는다 */
    await C.db.patch('together_fellowship', {
      [fidOff58 + '/body']: '임원 나눔',
      [fidOff58 + '/officerType']: '부서장 임원교제',
      [fidOff58 + '/officerTypeId']: 'head_off'
    }); await flush(4);
    E.openForm(evOffId58);
    setInputs({ evTitle: '2027년 1월 청년전체 임원교제 (장소 변경)', evStart: '2027-01-11', evPlace: '3층' });
    await E.saveForm(); await flush(10);
    const afterOff58 = fb.db.together_fellowship[fidOff58];
    eq([afterOff58.officerType, afterOff58.officerTypeId, afterOff58.body], ['부서장 임원교제', 'head_off', '임원 나눔'], '1225-58: 임원교제 수정 동기화 — 수동 변경 officerType·body 보존');
    eq([afterOff58.date, afterOff58.title, afterOff58.place], ['2027-01-11', '2027년 1월 청년전체 임원교제 (장소 변경)', '3층'], '1225-58: 임원교제 수정 동기화 — date·title·place 반영');

    /* 분류 변경 — 빈 기록이면 type 전환 */
    E.openForm();
    setInputs({ evTitle: '임시 교제 일정', evType: 'together', evStart: '2027-01-20', evEnd: '', evPlace: '', evNote: '' });
    await E.saveForm(); await flush(10);
    const evSwitchId58 = evByTitle58('임시 교제 일정')[0][0];
    const fidSwitch58 = Object.keys(fb.db.together_fellowship).filter(k => fb.db.together_fellowship[k].eventId === evSwitchId58)[0];
    eq(fb.db.together_fellowship[fidSwitch58].type, 'dept', '1225-58: 분류 변경 준비 — 임시 교제 일정은 dept(빈 기록)');
    E.openForm(evSwitchId58);
    setInputs({ evTitle: '임시 심방 일정' });
    await E.saveForm(); await flush(10);
    eq([fb.db.together_fellowship[fidSwitch58].type, fb.db.together_fellowship[fidSwitch58].title], ['visit', '임시 심방 일정'], '1225-58: 빈 교제록 — 일정 분류가 바뀌면 type 도 visit 으로 전환 + 제목 동기화');
    eq(fb.db.together_fellowship[fidSwitch58].body, '2027년 1월 20일 (수) 임시 교제 일정', '1225-62: 임원·심방 동기화는 날짜·제목·장소만 — 본문 자동 갱신 없음');
    has(doc.getElementById('toastRoot').textContent, '심방 교제록으로 옮겼습니다', '1225-58: 종류 전환 토스트');

    /* 분류 변경 — 내용이 있는 기록은 종류 유지(내용 보존) */
    E.openForm(evDeptId58);
    setInputs({ evTitle: '12월 4부서 임원교제' });
    await E.saveForm(); await flush(10);
    const afterKeep58 = fb.db.together_fellowship[fidDept58];
    eq([afterKeep58.type, afterKeep58.body, afterKeep58.people, afterKeep58.photos], ['dept', '은혜의 교제 나눔', ['김형제b', '박자매s'], ['data:image/jpeg;base64,AAA']], '1225-58: 내용 있는 교제록은 분류가 바뀌어도 type 유지 · body·people·photos 100% 보존');
    has(doc.getElementById('toastRoot').textContent, '종류는 그대로 두었습니다', '1225-58: 종류 유지 안내 토스트');

    /* ---------- ④ 양방향 UI — 📅 일정 연동 배지 · 📝 교제록 열기 버튼 · 달력 일정 불러오기 버튼 ---------- */
    C.ui.tab = 'fellowship'; C.ui.fellowshipType = 'officer';
    F.state.officer = { q: '', from: '', to: '', kind: '' };
    F.render(doc.getElementById('app')); await flush(2);
    const listHtml58 = F.listHtml('officer');
    ok(listHtml58.indexOf('📅 일정 연동') >= 0 && listHtml58.indexOf('f-linked-badge') >= 0, '1225-58: 임원 교제록 카드에 📅 일정 연동 배지');
    ok(listHtml58.indexOf("event.stopPropagation();TG.fellowship.openEvent('" + fidOff58 + "')") >= 0, '1225-58: 배지 탭 → 해당 일정 카드로 이동(openEvent)');
    C.ui.fellowshipType = 'dept'; F.state.dept = { q: '', from: '', to: '' };
    F.render(doc.getElementById('app')); await flush(2);
    const deptHtml58 = F.listHtml('dept');
    ok(deptHtml58.indexOf('f-linked-badge') >= 0 && deptHtml58.indexOf('fSync_dept') < 0, '1225-58: 부서 교제록 카드에도 배지 표시');
    ok(doc.getElementById('fSync_dept') && doc.getElementById('fSync_dept').textContent.indexOf('📅 달력 일정 불러오기') >= 0, '1225-58: 부서 교제록 탭에 달력 일정 불러오기 버튼');
    C.ui.fellowshipType = 'officer'; F.render(doc.getElementById('app')); await flush(2);
    ok(!!doc.getElementById('fSync_officer'), '1225-58: 임원 교제록 탭에 달력 일정 불러오기 버튼');
    C.ui.fellowshipType = 'visit'; F.render(doc.getElementById('app')); await flush(2);
    ok(!!doc.getElementById('fSync_visit'), '1225-58: 심방 교제록 탭에 달력 일정 불러오기 버튼');
    const linkedEvObj58 = E.all().filter(e => e.id === evOffId58)[0];
    has(E.fellowshipBtnHtml(linkedEvObj58, true), '📝 교제록 열기', '1225-58: 연결된 일정 카드에 📝 교제록 열기 버튼');
    has(E.fellowshipBtnHtml(linkedEvObj58, true, true), '📝 교제록 열기', '1225-58: 달력 날짜 팝업의 연결 일정에도 📝 교제록 열기 버튼');
    has(E.fellowshipBtnHtml(linkedEvObj58, true), 'evFellowshipBtn_' + evOffId58, '1225-58: 연결 일정 카드 버튼 기존 id 유지');
    /* 일정 카드에서 📝 교제록 열기 → 해당 교제록 탭 + 카드 펼침 */
    C.ui.tab = 'fellowship'; C.ui.fellowshipType = 'events';
    E.openFellowship(evOffId58); await flush(6);
    eq([C.ui.fellowshipType, F.isCardOpen(fidOff58)], ['officer', true], '1225-58: 📝 교제록 열기 → 임원 교제록 탭 · 해당 카드 펼침');
    /* 배지의 openEvent → 일정 카드로 이동 */
    F.openEvent(fidOff58); await flush(6);
    eq([C.ui.fellowshipType, !!E.open[evOffId58]], ['events', true], '1225-58: 📅 일정 연동 배지 → 일정 탭 · 해당 일정 카드 펼침');
    /* 연결이 끊긴(지운 일정을 가리키는) 교제록도 안전하게 표시 — 남은 글은 그대로 · 배지 없음 */
    await C.db.post('together_fellowship', { type: 'officer', date: '2027-01-25', title: '지운 일정의 임원교제', officerTypeId: 'dept_off', officerType: '동행부 임원교제', body: '남은 글', people: [], photos: [], author: '최성영', authorKey: me58.key, createdAt: 510, eventId: 'ev58_missing_ev' }); await flush(6);
    const orphanFid58 = Object.keys(fb.db.together_fellowship).filter(k => fb.db.together_fellowship[k].title === '지운 일정의 임원교제')[0];
    ok(!!orphanFid58, '1225-58: 준비 — 지운 일정을 가리키는 eventId 를 가진 교제록');
    let brokenErr58 = null;
    try {
      C.ui.tab = 'fellowship'; C.ui.fellowshipType = 'officer'; F.state.officer = { q: '', from: '', to: '', kind: '' };
      F.render(doc.getElementById('app'));
    } catch (err) { brokenErr58 = err; }
    const orphanCard58 = doc.querySelector('.fcard[data-id="' + orphanFid58 + '"]');
    ok(!brokenErr58 && !!orphanCard58 && !orphanCard58.querySelector('.f-linked-badge') && orphanCard58.textContent.indexOf('동행부 임원교제') >= 0, '1225-58: 끊긴 eventId(지운 일정)여도 카드 표시 안전 · 연동 배지 없음');
    eq(F.linkedEvent(Object.assign({ id: orphanFid58 }, fb.db.together_fellowship[orphanFid58])), null, '1225-58: 끊긴 연결은 linkedEvent null');
    await C.db.del('together_fellowship/' + orphanFid58); await flush(4);

    /* ---------- ⑤ 기존 미연결 일정 「달력 일정 불러오기」 — 중복 미생성 · date+title 기록은 eventId 만 연결 ---------- */
    await C.db.post('together_events', { title: '기존 부서 교제 일정', typeId: 'together', start: '2027-02-05', end: '', time: '', place: '로비', note: '', checklist: [], author: '최성영', authorKey: me58.key, createdAt: 501 }); await flush(4);
    const oldEv58 = evByTitle58('기존 부서 교제 일정')[0][0];
    await C.db.post('together_fellowship', { type: 'dept', date: '2027-02-05', title: '기존 부서 교제 일정', place: '', body: '이미 써 둔 내용', people: ['이형제b'], photos: [], author: '최성영', authorKey: me58.key, createdAt: 502 }); await flush(4);
    const existingRec58 = Object.keys(fb.db.together_fellowship).filter(k => fb.db.together_fellowship[k].title === '기존 부서 교제 일정')[0];
    ok(!!existingRec58 && !fb.db.together_fellowship[existingRec58].eventId, '1225-58: 준비 — 같은 date+title 미연결 교제록(eventId 없음)');
    await C.db.post('together_events', { title: '새벽 기도회 심방', typeId: 'together', start: '2027-02-06', end: '', time: '', place: '교회', note: '', checklist: [], author: '최성영', authorKey: me58.key, createdAt: 503 }); await flush(4);
    const oldVisitEv58 = evByTitle58('새벽 기도회 심방')[0][0];
    await C.db.post('together_events', { title: '전국 연합 교제', typeId: 'nation', start: '2027-02-07', end: '', time: '', place: '', note: '', checklist: [], author: '최성영', authorKey: me58.key, createdAt: 504 }); await flush(4);
    const countBeforeSync58 = fRecs58().length;
    let syncErr58 = null, sync1 = null;
    try { sync1 = await F.syncFromEvents(); await flush(10); } catch (err) { syncErr58 = err; }
    ok(!syncErr58, '1225-58: 달력 일정 불러오기 실행 정상');
    ok(sync1 && sync1.created === 1 && sync1.linked === 1 && sync1.failed === 0, '1225-58: 1회차 — 새로 등록 1건(심방) · 기존 기록 연결 1건 · 실패 0 (got ' + JSON.stringify(sync1) + ')');
    eq(fRecs58().length, countBeforeSync58 + 1, '1225-58: 동일 date+title 교제록은 중복 생성하지 않음(전체 +1건만)');
    eq(fb.db.together_fellowship[existingRec58].eventId, oldEv58, '1225-58: 기존 date+title 기록은 새로 만들지 않고 eventId 만 연결');
    eq([fb.db.together_fellowship[existingRec58].body, fb.db.together_fellowship[existingRec58].people], ['이미 써 둔 내용', ['이형제b']], '1225-58: 기존 기록 내용 100% 보존');
    ok(fByEvent58(oldEv58).length === 1, '1225-58: 기존 일정에 연결된 교제록 정확히 1건(중복 0)');
    const syncedVisit58 = fByEvent58(oldVisitEv58);
    eq(syncedVisit58.length, 1, '1225-58: 미연결 심방 일정 → 심방 교제록 1건 생성');
    eq([syncedVisit58[0].type, syncedVisit58[0].date, syncedVisit58[0].title, syncedVisit58[0].body], ['visit', '2027-02-06', '새벽 기도회 심방', '새벽 기도회 심방'], '1225-58: 불러오기 자동 생성 기록 필드(본문 = 제목)');
    ok(!fRecs58().some(r => r.title === '전국 연합 교제'), '1225-58: 전국 일정은 불러오기 대상 아님');
    has(doc.getElementById('toastRoot').textContent, '달력 일정에서 교제록', '1225-58: 불러오기 결과 토스트');
    const countAfterSync58 = fRecs58().length;
    let sync2 = null;
    try { sync2 = await F.syncFromEvents(); await flush(10); } catch (err) {}
    ok(sync2 && sync2.created === 0 && sync2.linked === 0 && sync2.failed === 0, '1225-58: 2회차 불러오기 — 새 등록 0 · 연결 0(중복 없음)');
    eq(fRecs58().length, countAfterSync58, '1225-58: 2회차 후 교제록 수 변화 없음');

    /* ---------- ⑥ 일정 삭제 → 교제록 유지(데이터 손실 0) · 연결만 해제 ---------- */
    const beforeDel58 = JSON.parse(JSON.stringify(fb.db.together_fellowship[fidDept58]));
    E.confirmDelete(evDeptId58);
    ok(!!doc.getElementById('confirmOk'), '1225-58: 일정 삭제 확인 모달');
    doc.getElementById('confirmOk').click(); await flush(14);
    ok(!fb.db.together_events[evDeptId58], '1225-58: 일정은 삭제됨');
    const afterDel58 = fb.db.together_fellowship[fidDept58];
    ok(!!afterDel58, '1225-58: 일정 삭제 후 교제록 레코드 유지(삭제 안 됨)');
    eq([afterDel58.body, afterDel58.people, afterDel58.photos, afterDel58.title, afterDel58.date, afterDel58.type], [beforeDel58.body, beforeDel58.people, beforeDel58.photos, beforeDel58.title, beforeDel58.date, beforeDel58.type], '1225-58: 일정 삭제 후 교제록 내용·제목·날짜·종류 100% 보존');
    ok(!afterDel58.eventId, '1225-58: 일정 삭제 시 eventId 연결만 평탄 PATCH 로 해제');
    eq(F.linkedEvent(Object.assign({ id: fidDept58 }, afterDel58)), null, '1225-58: 삭제된 일정 연결은 linkedEvent null(안전)');
    has(doc.getElementById('toastRoot').textContent, '교제록은 그대로 유지', '1225-58: 삭제 후 교제록 유지 안내 토스트');
    C.ui.tab = 'fellowship'; C.ui.fellowshipType = 'dept'; F.state.dept = { q: '', from: '', to: '' };
    let afterDelErr58 = null;
    try { F.render(doc.getElementById('app')); } catch (err) { afterDelErr58 = err; }
    ok(!afterDelErr58 && F.listHtml('dept').indexOf(fidDept58) >= 0, '1225-58: 삭제 뒤에도 부서 교제록 카드 정상 표시');

    /* ---------- ⑦ 1225-58 추가(사용자 정정): 일정 제목+교제내용(fellowshipNote) 입력 → 교제록 자동 기본 기입 · 월간교제 일정 최우선 ---------- */
    has(ev58, 'id="evFellowshipNote"', '1225-58+: 일정 폼에 교제내용 입력칸(#evFellowshipNote)');
    has(ev58, 'id="evFellowshipNoteWrap"', '1225-62: 교제내용 칸은 부서교제(dept)일 때만 표시되는 래퍼(#evFellowshipNoteWrap)');
    has(ev58, '교제 내용 <span class="muted small">(부서교제록과 양방향 연동 · 달력엔 표시 안 됨)</span>', '1225-74: 교제 내용 라벨 — 부서교제록 양방향 연동·달력 미표시 안내');
    has(ev58, 'fellowshipNote: fellowshipNote', '1225-58+: 일정 저장 필드 fellowshipNote(기존 note 보존)');
    has(fel58, 'F.autoBodyForEvent = function (ev, type)', '1225-58+: F.autoBodyForEvent — 일정 제목+교제내용 자동 본문');
    has(fel58, 'F._fmCombineContent = function (evC, recC)', '1225-58+: 월간교제 일정 교제내용 우선 병합 헬퍼');
    has(fel58, "var content = String(ev.fellowshipNote == null ? '' : ev.fellowshipNote).replace(/\\r\\n?/g, '\\n').trim();", '1225-74: 월간 부서교제 항목 = 달력 일정 fellowshipNote 전문(여러 줄 유지)');
    ok(fel58.indexOf("F.linkedRecordForEvent(ev, 'dept')") < 0 && fel58.indexOf("F.linkedRecordForEvent(ev, 'officer')") < 0 && fel58.indexOf("F.linkedRecordForEvent(ev, 'visit')") < 0, '1225-62: 월간교제록 집계 함수 3개는 together_fellowship 을 직접 읽지 않음');
    E.openForm();
    const noteEl58 = doc.getElementById('evFellowshipNote');
    ok(!!noteEl58 && noteEl58.tagName === 'TEXTAREA' && doc.getElementById('evTitle') !== null, '1225-58+: 일정 폼에 교제내용 textarea 존재');
    ok(!!noteEl58 && (doc.getElementById('evTitle').compareDocumentPosition(noteEl58) & win.Node.DOCUMENT_POSITION_FOLLOWING) !== 0, '1225-58+: 교제내용 칸은 제목 바로 아래에 배치');
    ok(!!noteEl58 && noteEl58.getAttribute('placeholder').indexOf('부서교제록 교제 내용과 양방향 연동 (달력에는 표시되지 않음)') >= 0, '1225-74: 교제 내용 플레이스홀더 — 양방향 연동·달력 미표시 안내');
    ok(!!doc.getElementById('evNote'), '1225-58+: 기존 메모(note) 입력칸 보존');
    const noteWrap58 = doc.getElementById('evFellowshipNoteWrap');
    ok(!!noteWrap58 && noteWrap58.style.display === 'none', '1225-62: 머리말 없음 → 교제내용 칸 숨김');
    E.setPrefix('dept'); ok(noteWrap58.style.display !== 'none', '1225-62: 머리말 부서교제 → 교제내용 칸 표시');
    E.setPrefix('officer'); ok(noteWrap58.style.display === 'none', '1225-62: 임원교제 → 교제내용 칸 숨김');
    E.setPrefix('visit'); ok(noteWrap58.style.display === 'none', '1225-62: 부서심방 → 교제내용 칸 숨김');
    E.setPrefix(''); ok(noteWrap58.style.display === 'none', '1225-62: 없음 → 교제내용 칸 숨김');
    C.closeModal(); E.form = null;

    /* 제목 + 교제내용(부서교제만) → 교제록 자동 기입(부서=포스터 형식) */
    E.openForm();
    E.setPrefix('dept');
    setInputs({ evTitle: '12월 5부서 교제', evType: 'together', evStart: '2027-01-15', evEnd: '', evPlace: '청년부실', evNote: '메모는 일정용', evFellowshipNote: '평화의 왕 말씀 나눔' });
    await E.saveForm(); await flush(10);
    const evD2Id58 = evByTitle58('부서교제 (12월 5부서 교제)')[0][0];
    const fidD2_58 = Object.keys(fb.db.together_fellowship).filter(k => fb.db.together_fellowship[k].eventId === evD2Id58)[0];
    eq(fb.db.together_fellowship[fidD2_58].body, '2027년 1월 15일 (금) 부서교제 (12월 5부서 교제)\n평화의 왕 말씀 나눔', '1225-74: 새 부서교제 일정(제목+교제내용) → 포스터 형식 본문 자동 기입(괄호 제목)');
    eq([fb.db.together_events[evD2Id58].note, fb.db.together_events[evD2Id58].fellowshipNote], ['메모는 일정용', '평화의 왕 말씀 나눔'], '1225-58+: 기존 note 메모 보존 · fellowshipNote 별도 저장');

    E.openForm();
    setInputs({ evTitle: '2027년 2월 부서장 임원교제', evType: 'together', evStart: '2027-02-09', evEnd: '', evPlace: '', evNote: '', evFellowshipNote: '기도제목 나눔' });
    await E.saveForm(); await flush(10);
    const evO2Id58 = evByTitle58('2027년 2월 부서장 임원교제')[0][0];
    const fidO2_58 = Object.keys(fb.db.together_fellowship).filter(k => fb.db.together_fellowship[k].eventId === evO2Id58)[0];
    eq([fb.db.together_fellowship[fidO2_58].type, fb.db.together_fellowship[fidO2_58].officerTypeId], ['officer', 'head_off'], '1225-58+: 부서장 임원교제 → officer · head_off');
    eq([fb.db.together_events[evO2Id58].fellowshipNote || '', fb.db.together_fellowship[fidO2_58].body], ['', '2027년 2월 부서장 임원교제'], '1225-62: 임원교제 일정은 교제내용 숨김(저장 0) · 자동 교제록 본문 = 제목만');

    E.openForm();
    setInputs({ evTitle: '이성도 형제 심방', evType: 'together', evStart: '2027-02-11', evEnd: '', evPlace: '자택', evNote: '', evFellowshipNote: '격려와 기도' });
    await E.saveForm(); await flush(10);
    const evV2Id58 = evByTitle58('이성도 형제 심방')[0][0];
    const fidV2_58 = Object.keys(fb.db.together_fellowship).filter(k => fb.db.together_fellowship[k].eventId === evV2Id58)[0];
    eq([fb.db.together_events[evV2Id58].fellowshipNote || '', fb.db.together_fellowship[fidV2_58].body], ['', '이성도 형제 심방'], '1225-62: 심방 일정은 교제내용 숨김(저장 0) · 자동 교제록 본문 = 제목만');

    /* 수정: 자동 본문이면 새 제목+교제내용으로 갱신(평탄 PATCH에 body 포함) */
    sentF58 = [];
    win.fetch = (u, opt) => {
      if (String(u).indexOf('firebaseio.com') >= 0 && ((opt && opt.method) || 'GET') === 'PATCH' && String(u).indexOf('together_fellowship') >= 0) sentF58.push({ url: String(u), body: JSON.parse(opt.body) });
      return realFetch58(u, opt);
    };
    E.openForm(evD2Id58);
    setInputs({ evTitle: '12월 5부서 교제 (변경)', evStart: '2027-01-16', evFellowshipNote: '수정된 교제내용' });
    await E.saveForm(); await flush(10);
    win.fetch = realFetch58;
    const syncPatch58 = sentF58.filter(x => Object.keys(x.body).some(k => k.indexOf(fidD2_58 + '/') === 0));
    const pkeysD2_58 = syncPatch58.length ? Object.keys(syncPatch58[syncPatch58.length - 1].body).sort() : [];
    eq(pkeysD2_58, [fidD2_58 + '/body', fidD2_58 + '/date', fidD2_58 + '/place', fidD2_58 + '/title', fidD2_58 + '/updatedAt', fidD2_58 + '/updatedBy'].sort(), '1225-58+: 자동 본문 수정 동기화 — 평탄 PATCH 키에 body 포함(date·title·place·updatedAt·updatedBy·body)');
    eq(fb.db.together_fellowship[fidD2_58].body, '2027년 1월 16일 (토) 부서교제 (12월 5부서 교제 (변경))\n수정된 교제내용', '1225-74: 자동 본문이던 부서교제록 — 일정 수정 시 새 제목+교제내용으로 body 갱신(괄호 제목)');
    eq([fb.db.together_fellowship[fidD2_58].people, fb.db.together_fellowship[fidD2_58].photos], [[], []], '1225-58+: 자동 본문 갱신 시 people·photos 는 그대로');

    /* 1225-61: 일정 교제내용(fellowshipNote)이 바뀌면 직접 쓴 본문도 새 일정 기준으로 양방향 동기화 (people·photos 보존) */
    await C.db.patch('together_fellowship', { [fidD2_58 + '/body']: '직접 쓴 본문', [fidD2_58 + '/people']: ['김형제b'], [fidD2_58 + '/photos']: ['data:image/jpeg;base64,KEEP61'] }); await flush(4);
    sentF58 = [];
    win.fetch = (u, opt) => {
      if (String(u).indexOf('firebaseio.com') >= 0 && ((opt && opt.method) || 'GET') === 'PATCH' && String(u).indexOf('together_fellowship') >= 0) sentF58.push({ url: String(u), body: JSON.parse(opt.body) });
      return realFetch58(u, opt);
    };
    E.openForm(evD2Id58);
    setInputs({ evFellowshipNote: '일정에서 바꾼 교제내용' });
    await E.saveForm(); await flush(10);
    win.fetch = realFetch58;
    const pkeysCustom58 = sentF58.length ? Object.keys(sentF58[sentF58.length - 1].body) : [];
    ok(pkeysCustom58.indexOf(fidD2_58 + '/body') >= 0, '1225-61: 일정 교제내용 변경 → 직접 쓴 본문도 동기화 PATCH에 body 포함');
    eq([fb.db.together_fellowship[fidD2_58].body, fb.db.together_fellowship[fidD2_58].people, fb.db.together_fellowship[fidD2_58].photos], ['2027년 1월 16일 (토) 부서교제 (12월 5부서 교제 (변경))\n일정에서 바꾼 교제내용', ['김형제b'], ['data:image/jpeg;base64,KEEP61']], '1225-61: 일정 fellowshipNote 변경 → 연결 교제록 body 반영 · people·photos 보존');
    has(doc.getElementById('toastRoot').textContent, '제목·교제내용까지 동기화', '1225-61: 교제내용 동기화 안내 토스트');

    /* 1225-62: 임원교제·심방교제는 일정 교제내용이 바뀌어도 교제록 본문을 건드리지 않는다 */
    E.openForm(evO2Id58);
    setInputs({ evFellowshipNote: '임원 수정 기도제목' });
    await E.saveForm(); await flush(10);
    eq(fb.db.together_fellowship[fidO2_58].body, '2027년 2월 부서장 임원교제', '1225-62: 임원교제 — 일정 수정 시 본문을 덮어쓰지 않음');
    F.openForm('officer', fidO2_58); await flush(2);
    setInputs({ fBody: '임원교제록에서 고친 본문' });
    await F.saveForm(); await flush(10);
    eq(fb.db.together_events[evO2Id58].fellowshipNote || '', '', '1225-62: 임원교제록 저장 → 일정 fellowshipNote 를 건드리지 않음');
    eq(fb.db.together_fellowship[fidO2_58].body, '임원교제록에서 고친 본문', '1225-62: 임원교제록 저장 본문 반영');

    /* 교제록에서 새로 작성: 연결/선택한 일정이 있으면 제목 + 교제내용 기본값 자동 채움 */
    await C.db.post('together_events', { title: '미연결 심방 일정', typeId: 'together', start: '2027-03-20', end: '', time: '', place: '교회', note: '', fellowshipNote: '미리 적은 심방 내용', checklist: [], author: '최성영', authorKey: me58.key, createdAt: 601 }); await flush(4);
    const evUnlinked58 = evByTitle58('미연결 심방 일정')[0][0];
    E.openFellowship(evUnlinked58); await flush(4);
    ok(!!doc.getElementById('fBody') && doc.getElementById('fBody').value === '미연결 심방 일정\n미리 적은 심방 내용', '1225-58+: 일정 카드에서 교제록 새로 열기 → 분류(심방) + 제목+교제내용 기본값 자동 채움');
    eq([F.form && F.form.type, F.form && F.form.eventId], ['visit', evUnlinked58], '1225-58+: 일정 카드에서 연 교제록 — 분류 종류(visit) · eventId 연결');
    C.closeModal(); F.form = null; await flush(2);
    try { for (let i = win.localStorage.length - 1; i >= 0; i--) { const k = win.localStorage.key(i); if (k && k.indexOf('together_fellowship_draft_') === 0) win.localStorage.removeItem(k); } } catch (err) {}
    /* 1225-63: 일정 연동 없는 새 교제록 폼 직접 열기 차단 — 기존 일정은 「달력 일정 불러오기」·일정 카드에서 연다 */
    F.form = null;
    F.openForm('visit'); await flush(2);
    ok(F.form === null && !doc.getElementById('fBody') && doc.getElementById('toastRoot').textContent.indexOf('달력 일정 불러오기로 먼저 일정을 연결해 주세요.') >= 0, '1225-63: 일정 연동 없는 새 심방교제 폼 직접 열기 차단 + 안내 토스트');
    F.form = null; await flush(2);
    eq(F.autoBodyForEvent({ title: '부서교제', start: '2027-03-05', fellowshipNote: '' }, 'dept'), '2027년 3월 5일 (금) 부서교제', '1225-58+: 부서교제 교제내용 없으면 제목(포스터 헤더)만');
    eq(F.autoBodyForEvent({ title: '임원교제', start: '2027-03-05', fellowshipNote: '' }, 'officer'), '임원교제', '1225-58+: 임원교제 교제내용 없으면 제목만');
    eq(F.autoBodyForEvent({ title: 'A 심방', start: '2027-03-05', fellowshipNote: '나눔' }, 'visit'), 'A 심방\n나눔', '1225-58+: 심방교제 교제내용 있으면 제목\\n교제내용');

    /* 월간교제 — 1225-62: 달력 일정만. 부서교제 = 제목 + ev.fellowshipNote · 임원교제/부서심방 = 제목만 */
    E.openForm(); E.setPrefix('dept'); setInputs({ evTitle: '3월 부서교제', evType: 'together', evStart: '2027-03-05', evEnd: '', evPlace: '', evNote: '', evFellowshipNote: '평화의 나눔' }); await E.saveForm(); await flush(10);
    const evD3Id58 = evByTitle58('부서교제 (3월 부서교제)')[0][0];
    const fidD3_58 = Object.keys(fb.db.together_fellowship).filter(k => fb.db.together_fellowship[k].eventId === evD3Id58)[0];
    E.openForm(); setInputs({ evTitle: '3월 임원교제', evType: 'together', evStart: '2027-03-07', evEnd: '', evPlace: '', evNote: '', evFellowshipNote: '임원 기도제목' }); await E.saveForm(); await flush(10);
    const evO3Id58 = evByTitle58('3월 임원교제')[0][0];
    const fidO3_58 = Object.keys(fb.db.together_fellowship).filter(k => fb.db.together_fellowship[k].eventId === evO3Id58)[0];
    E.openForm(); setInputs({ evTitle: '박성도 심방', evType: 'together', evStart: '2027-03-09', evEnd: '', evPlace: '', evNote: '', evFellowshipNote: '격려의 시간' }); await E.saveForm(); await flush(10);
    const evV3Id58 = evByTitle58('박성도 심방')[0][0];
    const fidV3_58 = Object.keys(fb.db.together_fellowship).filter(k => fb.db.together_fellowship[k].eventId === evV3Id58)[0];
    eq(fb.db.together_fellowship[fidD3_58].body, '2027년 3월 5일 (금) 부서교제 (3월 부서교제)\n평화의 나눔', '1225-74: 3월 부서교제 자동 본문(괄호 제목)');
    eq([fb.db.together_events[evO3Id58].fellowshipNote || '', fb.db.together_events[evV3Id58].fellowshipNote || ''], ['', ''], '1225-62: 임원교제·부서심방 일정은 교제내용 숨김 → 저장 0');

    const mDept58 = F.fmDeptItems('2027-03').filter(x => x.title === '부서교제 (3월 부서교제)')[0];
    ok(!!mDept58 && mDept58.text === '부서교제 (3월 부서교제)' && mDept58.content === '평화의 나눔', '1225-74: 월간 부서교제 항목 — 제목 줄은 제목만 · content = 일정 교제 내용(' + (mDept58 && mDept58.text) + ')');
    const mo58 = F.fmOfficerItems('2027-03');
    const mOff58 = mo58.filter(x => x.title === '3월 임원교제')[0];
    ok(!!mOff58 && mOff58.text === '3월 임원교제' && mOff58.content === '', '1225-62: 월간 임원교제 — 일정 제목만(교제내용 없음)(' + (mOff58 && mOff58.text) + ')');
    const mv58 = F.fmVisitItems('2027-03');
    const mVis58 = mv58.filter(x => x.title === '박성도 심방')[0];
    ok(!!mVis58 && mVis58.text === '박성도 심방' && mVis58.content === '', '1225-62: 월간 부서심방 — 일정 제목만(교제내용 없음)(' + (mVis58 && mVis58.text) + ')');
    const month58 = F.monthlyData('2027-03');
    ok(month58.curDeptLines.indexOf(F._fmMd('2027-03-05') + ' 부서교제 (3월 부서교제)\n  평화의 나눔') >= 0, '1225-74: 월간교제록 부서교제 줄 = 제목 줄 + 아랫줄 2칸 들여쓰기 교제 내용');
    ok(month58.curOfficerLines.indexOf(F._fmMd('2027-03-07') + ' 3월 임원교제') >= 0 && month58.curOfficerLines.every(x => x.indexOf('임원 기도제목') < 0), '1225-62: 월간교제록 임원교제 줄 = 제목만');
    ok(month58.curVisitLines.indexOf(F._fmMd('2027-03-09') + ' 박성도 심방') >= 0 && month58.curVisitLines.every(x => x.indexOf('격려의 시간') < 0), '1225-62: 월간교제록 부서심방 줄 = 제목만');
    ok(month58.curDeptLines.every(x => x.indexOf('(평화의 나눔)') < 0 && x.indexOf('  평화의 나눔') >= 0), '1225-74: 월간교제록 제목 줄에 교제내용 괄호 없음 · 아랫줄 들여쓰기로만 표시');

    /* 1225-62: 월간 부서교제 내용은 교제록(body)이 아니라 달력 일정 fellowshipNote 만 읽는다 */
    await C.db.patch('together_fellowship', { [fidD3_58 + '/body']: '교제록에만 적은 내용' }); await flush(4);
    const mDept3_58 = F.fmDeptItems('2027-03').filter(x => x.title === '부서교제 (3월 부서교제)')[0];
    ok(!!mDept3_58 && mDept3_58.text === '부서교제 (3월 부서교제)' && mDept3_58.content === '평화의 나눔', '1225-74: 교제록 body 를 바꿔도 월간은 달력 일정 fellowshipNote 그대로(' + (mDept3_58 && mDept3_58.text) + ')');
    E.openForm(evD3Id58); setInputs({ evFellowshipNote: '새로운 일정 교제내용' }); await E.saveForm(); await flush(10);
    const mDept4_58 = F.fmDeptItems('2027-03').filter(x => x.title === '부서교제 (3월 부서교제)')[0];
    ok(!!mDept4_58 && mDept4_58.text === '부서교제 (3월 부서교제)' && mDept4_58.content === '새로운 일정 교제내용', '1225-74: 일정 교제내용을 바꾸면 월간교제록 즉시 반영(' + (mDept4_58 && mDept4_58.text) + ')');
    /* 달력 일정이 없는 교제록만으로는 월간 목록에 나오지 않는다 */
    const oldRecOnly58 = F.fmDeptItems('2027-03').filter(x => x.eventId && x.recId && x.eventId !== evD3Id58 && x.title === '12월 4부서 교제 (수정)');
    ok(oldRecOnly58.length === 0, '1225-62: 월간 목록은 달력 일정만 — 교제록 직접 조회 없음');

    /* 정리: 스냅샷 복원 */
    win.fetch = realFetch58;
    fb.db.together_events = JSON.parse(JSON.stringify(snap58.events));
    fb.db.together_fellowship = JSON.parse(JSON.stringify(snap58.fellowship));
    fb.db.together_meta = JSON.parse(JSON.stringify(snap58.meta));
    C.data.together_events = JSON.parse(JSON.stringify(snap58.events));
    C.data.together_fellowship = JSON.parse(JSON.stringify(snap58.fellowship));
    C.data.together_meta = JSON.parse(JSON.stringify(snap58.meta));
    E.state = { q: '', typeId: 'all', typeIds: [], cal: false, ym: '' };
    E.form = null; E.day = null;
    F.state = { events: { q: '', from: '', to: '' }, monthly: { q: '', from: '', to: '' }, officer: { q: '', from: '', to: '', kind: '' }, visit: { q: '', from: '', to: '' }, dept: { q: '', from: '', to: '' } };
    F.open = {}; F.form = null;
    C.ui.tab = 'home'; C.ui.fellowshipType = 'events';
    C.closeModal(); if (C._layers) C._layers = [];
    await flush(8);
  }

  /* ============ 30.15. 1225-61: 교제록 달력 일정 선택 불러오기(체크박스 모달) · 임원교제 월간은 달력 일정에서만 · 부서교제 포스터 반영 위치 배지 ============ */
  console.log('30.15) 1225-61 달력 일정 선택 불러오기 · 임원교제 월간 달력 전용 · 포스터 입력칸 반영 위치 배지');
  {
    const E = C.events;
    const idx59 = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
    const sw59 = fs.readFileSync(path.join(ROOT, 'sw.js'), 'utf8');
    const css59 = fs.readFileSync(path.join(ROOT, 'styles.css'), 'utf8');
    const fel59 = fs.readFileSync(path.join(ROOT, 'fellowship.js'), 'utf8');
    const pos59 = fs.readFileSync(path.join(ROOT, 'fellowship-poster.js'), 'utf8');
    has(idx59, 'styles.css?v=1225-80', '1225-61: index.html styles.css?v=1225-80');
    has(idx59, 'fellowship.js?v=1225-80', '1225-61: index.html fellowship.js?v=1225-80');
    has(idx59, 'fellowship-poster.js?v=1225-80', '1225-61: index.html fellowship-poster.js?v=1225-80');
    has(sw59, "var CACHE = 'together-v1225-80'", '1225-61: sw.js CACHE together-v1225-80');
    eq(C.VERSION, '1225-80', '1225-61: core VERSION 1225-61');
    has(fel59, 'F.syncCandidates = function (type)', '1225-61: F.syncCandidates 탭별 미연결 일정 후보');
    has(fel59, 'F.syncEventsToFellowship = async function (selectedIds, type)', '1225-61: F.syncEventsToFellowship 선택 ID 배열 공용 로직');
    has(fel59, 'F.openSyncPicker = function (type)', '1225-61: F.openSyncPicker 선택 모달');
    has(fel59, "onclick=\"TG.fellowship.openSyncPicker(\\'' + type + '\\')\"", '1225-61: 탭 버튼이 openSyncPicker(type) 호출');
    has(fel59, "C.modal('달력 일정 불러오기', F.syncPickerHtml()", '1225-61: 모달 제목 = 달력 일정 불러오기(종류 접미사 제거)');
    has(fel59, 'class="f-sync-bar"', '1225-61: 상단 헤더 바(전체·해제)');
    has(fel59, 'class="f-sync-txt"', '1225-61: 전체/해제 텍스트 버튼');
    has(fel59, 'id="fSyncPickAll" onclick="TG.fellowship.setAllSyncPick(true)">전체</button>', '1225-61: 모달 「전체」 버튼');
    has(fel59, 'id="fSyncPickNone" onclick="TG.fellowship.setAllSyncPick(false)">해제</button>', '1225-61: 모달 「해제」 버튼');
    has(fel59, 'class="f-sync-link">연결</span>', '1225-61: 기존 글 연결일 때만 작은 「연결」 표시');
    ok(fel59.indexOf('f-sync-badge') < 0 && fel59.indexOf('f-sync-info') < 0 && fel59.indexOf('아직 이 교제록에 연결되지 않은') < 0, '1225-61: 긴 설명문·새로 등록/기존 글 연결 배지 제거');
    has(fel59, "'>불러오기 (' + n + ')</button>'", '1225-61: 모달 「불러오기 (N)」 버튼');
    has(fel59, '불러올 새 일정이 없어요', '1225-61: 미연결 0건 안내 토스트');
    ok(fel59.indexOf("if (only && !only[ev.id]) continue;") >= 0, '1225-61: 선택하지 않은 일정은 전처리에서 건너뜀');
    has(css59, '.f-sync-row {', '1225-61: styles.css .f-sync-row');
    has(css59, '.f-sync-title { flex: 1 1 auto; min-width: 0;', '1225-61: styles.css 한 줄 제목');
    has(css59, 'text-overflow: ellipsis;', '1225-61: styles.css 제목 말줄임');
    has(css59, '.f-sync-link {', '1225-61: styles.css 작은 「연결」 표시');
    has(css59, '.f-sync-txt {', '1225-61: styles.css 전체/해제 텍스트 버튼');
    has(css59, '.f-sync-foot .btn[disabled]', '1225-61: 0건 선택 시 버튼 비활성 스타일');
    /* 임원교제 월간은 달력 일정에서만 — 임원교제록 기록 끌어오기 제거 */
    const offFn59 = fel59.slice(fel59.indexOf('F.fmOfficerItems = function'), fel59.indexOf('F.monthEvents = function'));
    ok(offFn59.indexOf("F.entries('officer')") < 0, '1225-61: F.fmOfficerItems 에서 F.entries(\'officer\') 기록 제거');
    ok(offFn59.indexOf('F.isOfficerEvent(ev)') >= 0 && offFn59.indexOf('F._fmMergeItems') >= 0, '1225-61: F.fmOfficerItems 는 달력 일정(isOfficerEvent)만 날짜순 반환');
    /* 포스터 입력칸 반영 위치 그룹·배지 */
    has(pos59, '🖼️ 포스터에 바로 반영되는 항목', '1225-61: 포스터 폼 그룹 1 헤더');
    ok(pos59.indexOf('📝 교제록에만 저장 (포스터 미반영)') < 0, '1225-62: 포스터 폼 그룹 2 헤더(교제록에만 저장) 제거');
    has(pos59, '포스터 상단 큰 제목', '1225-61: 배지 — 부서 이름 → 포스터 상단 큰 제목');
    has(pos59, '포스터 상단 날짜·요일', '1225-61: 배지 — 날짜 → 포스터 상단 날짜·요일');
    has(pos59, '포스터 오늘의 말씀', '1225-61: 배지 — 강사·말씀 주제 → 포스터 오늘의 말씀');
    has(pos59, '포스터 사진 아래 설명', '1225-61: 배지 — 사진 설명 → 포스터 사진 아래 설명');
    ok(pos59.indexOf('포스터 미반영') < 0, '1225-62: 포스터 미반영 배지 제거');
    has(css59, '.fp-grp-poster .fp-grph {', '1225-61: styles.css 포스터 반영 그룹 헤더');
    has(css59, '.fp-grp-off .fp-grph {', '1225-61: styles.css 교제록만 저장 그룹 헤더');
    has(css59, '.fp-map.off {', '1225-61: styles.css 포스터 미반영 배지');

    /* ---------- 격리: 스냅샷 후 복원 ---------- */
    if (!C.auth.me() || C.auth.me().id !== 'choe') { try { Auth._doLogout(); } catch (err) {} await Auth.login('choe', '5678', true); }
    const me59 = C.auth.me();
    const snap59 = {
      events: JSON.parse(JSON.stringify(fb.db.together_events || {})),
      fellowship: JSON.parse(JSON.stringify(fb.db.together_fellowship || {})),
      meta: JSON.parse(JSON.stringify(fb.db.together_meta || {}))
    };
    const types59 = [
      { id: 'church', name: '교회', color: '#2563eb', bg: '#dbeafe' },
      { id: 'youth', name: '청년회', color: '#16a34a', bg: '#dcfce7' },
      { id: 'together', name: '동행부', color: '#7c3aed', bg: '#ede9fe' },
      { id: 'nation', name: '전국', color: '#d97706', bg: '#fef3c7' }
    ];
    fb.db.together_events = { _types: JSON.parse(JSON.stringify(types59)) };
    fb.db.together_fellowship = {};
    if (!fb.db.together_meta || typeof fb.db.together_meta !== 'object') fb.db.together_meta = {};
    delete fb.db.together_meta.officer_types;
    C.data.together_events = JSON.parse(JSON.stringify(fb.db.together_events));
    C.data.together_fellowship = {};
    if (!C.data.together_meta || typeof C.data.together_meta !== 'object') C.data.together_meta = {};
    delete C.data.together_meta.officer_types;
    E.state = { q: '', typeId: 'all', typeIds: [], cal: false, ym: '' };
    E.form = null; E.day = null;
    C.ui.tab = 'fellowship'; C.ui.fellowshipType = 'events';
    await flush(4);

    const fRecs59 = () => Object.values(fb.db.together_fellowship || {});
    const fByEvent59 = (eid) => fRecs59().filter(r => r && r.eventId === eid);
    const ev59 = (t) => Object.entries(fb.db.together_events || {}).filter(([k, v]) => k.charAt(0) !== '_' && v && v.title === t);
    const mkEv59 = async (title, typeId, start, extra) => {
      await C.db.post('together_events', Object.assign({ title: title, typeId: typeId, start: start, end: '', time: '', place: '', note: '', checklist: [], author: '최성영', authorKey: me59.key, createdAt: 700 + Object.keys(fb.db.together_events || {}).length }, extra || {}));
      await flush(4);
      return ev59(title)[0][0];
    };
    const realFetch59 = win.fetch;

    /* 후보: 부서교제 탭 = dept 분류 미연결 일정만 날짜순 */
    const evA59 = await mkEv59('3월 부서교제', 'together', '2027-03-06', { place: '청년부실', fellowshipNote: '은혜 나눔' });
    const evB59 = await mkEv59('3월 봄나들이 교제', 'together', '2027-03-13', { place: '공원' });
    await C.db.post('together_fellowship', { type: 'dept', date: '2027-03-20', title: '3월 기존 교제', place: '', body: '직접 쓴 글', people: ['김형제b'], photos: ['data:image/jpeg;base64,ZZZ'], author: '최성영', authorKey: me59.key, createdAt: 710 }); await flush(4);
    const recOld59 = Object.keys(fb.db.together_fellowship).filter(k => fb.db.together_fellowship[k].title === '3월 기존 교제')[0];
    const evC59 = await mkEv59('3월 기존 교제', 'together', '2027-03-20', { place: '카페', fellowshipNote: '기존 글 있음' });
    const evOff59 = await mkEv59('3월 임원교제', 'together', '2027-03-07', {});
    const evVisit59 = await mkEv59('김성도 심방', 'together', '2027-03-09', {});
    const evChurch59 = await mkEv59('3월 교회 교제', 'church', '2027-03-21', {});
    const evPlain59 = await mkEv59('3월 기도회', 'together', '2027-03-22', {});
    const evLinked59 = await mkEv59('이미 연결된 교제', 'together', '2027-03-02', {});
    await C.db.post('together_fellowship', { type: 'dept', date: '2027-03-02', title: '이미 연결된 교제', body: '연결됨', people: [], photos: [], author: '최성영', createdAt: 711, eventId: evLinked59 }); await flush(4);

    const candDept59 = F.syncCandidates('dept');
    eq(candDept59.map(x => x.ev.id), [evA59, evB59, evC59], '1225-61: 후보(dept) — 현재 탭 분류 미연결 일정만 날짜순(이미 연결·타 분류·비교제 제외)');
    eq(candDept59.map(x => (x.match ? x.match.id : null)), [null, null, recOld59], '1225-61: 후보 배지 — 같은 date+title 기존 글이면 match(기존 글 연결), 없으면 null(새로 등록)');
    eq(F.syncCandidates('officer').map(x => x.ev.id), [evOff59], '1225-61: 후보(officer) — 임원교제 일정만');
    eq(F.syncCandidates('visit').map(x => x.ev.id), [evVisit59], '1225-61: 후보(visit) — 심방 일정만');
    ok(candDept59.every(x => x.ev.id !== evChurch59 && x.ev.id !== evPlain59 && x.ev.id !== evLinked59), '1225-61: 교회 일정·일반 일정·이미 연결된 일정은 후보 아님');

    /* 버튼 클릭 → 선택 모달(체크박스) */
    C.ui.tab = 'fellowship'; C.ui.fellowshipType = 'dept'; F.state.dept = { q: '', from: '', to: '' };
    F.render(doc.getElementById('app')); await flush(2);
    const syncBtn59 = doc.getElementById('fSync_dept');
    ok(!!syncBtn59 && syncBtn59.getAttribute('onclick') === "TG.fellowship.openSyncPicker('dept')", '1225-61: 부서교제 탭 버튼 onclick → openSyncPicker(\'dept\') (전체 불러오기 아님)');
    C.ui.fellowshipType = 'officer'; F.state.officer = { q: '', from: '', to: '', kind: '' }; F.render(doc.getElementById('app')); await flush(2);
    eq(doc.getElementById('fSync_officer').getAttribute('onclick'), "TG.fellowship.openSyncPicker('officer')", '1225-61: 임원교제 탭 버튼 → openSyncPicker(\'officer\')');
    C.ui.fellowshipType = 'visit'; F.state.visit = { q: '', from: '', to: '' }; F.render(doc.getElementById('app')); await flush(2);
    eq(doc.getElementById('fSync_visit').getAttribute('onclick'), "TG.fellowship.openSyncPicker('visit')", '1225-61: 심방교제 탭 버튼 → openSyncPicker(\'visit\')');
    C.ui.fellowshipType = 'dept'; F.render(doc.getElementById('app')); await flush(2);
    F.openSyncPicker('dept'); await flush(4);
    ok(!!doc.getElementById('fSyncPickModal') && !!doc.getElementById('fSyncPickList'), '1225-61: 📅 달력 일정 불러오기 클릭 → 선택 모달 열림');
    eq(doc.querySelector('#fSyncPickModal .modal-head h3').textContent.trim(), '달력 일정 불러오기', '1225-61: 모달 헤더 = 달력 일정 불러오기');
    ok(!doc.querySelector('#fSyncPickModal .f-sync-info') && !doc.querySelector('#fSyncPickModal .f-sync-badge'), '1225-61: 긴 설명문·새로 등록/기존 글 연결 배지 없음(심플)');
    eq(Array.from(doc.querySelectorAll('#fSyncPickModal .f-sync-bar .f-sync-txt')).map(b => b.textContent), ['전체', '해제'], '1225-61: 상단 우측 전체 / 해제 텍스트 버튼');
    eq(doc.querySelectorAll('#fSyncPickList .f-sync-chk').length, 3, '1225-61: 모달 체크박스 3개(현재 탭 분류 미연결 일정)');
    eq(Array.from(doc.querySelectorAll('#fSyncPickList .f-sync-row')).map(r => r.getAttribute('data-sync-eid')), [evA59, evB59, evC59], '1225-61: 모달 목록 날짜순');
    has(doc.getElementById('fSyncPickList').textContent, '3/6 (토)', '1225-61: 모달 행 날짜 (요일) 표시');
    has(doc.getElementById('fSyncPickList').textContent, '3월 부서교제', '1225-61: 모달 행 제목 표시');
    ok(doc.getElementById('fSyncPickList').textContent.indexOf('청년부실') < 0 && doc.querySelectorAll('#fSyncPickList .f-sync-title').length === 3 && doc.getElementById('fSyncPickList').textContent.indexOf('3월 부서교제 (은혜 나눔)') < 0 && doc.querySelector('#fSyncPickList .f-sync-title').textContent === '3월 부서교제', '1225-74: 불러오기 모달 — 제목만 표시(교제 내용 미노출) · 장소 부연 줄 없음');
    eq(Array.from(doc.querySelectorAll('#fSyncPickList .f-sync-link')).map(b => b.textContent), ['연결'], '1225-61: 기존 글 연결인 1건에만 작은 「연결」 표시');
    eq(doc.querySelectorAll('#fSyncPickList .f-sync-row')[2].querySelectorAll('.f-sync-link').length, 1, '1225-61: 「연결」 표시는 기존 글 연결 행(3/20)에만');
    eq(doc.getElementById('fSyncPickGo').disabled, true, '1225-61: 0건 선택 → 불러오기 버튼 비활성');
    eq(doc.getElementById('fSyncPickGo').textContent, '불러오기 (0)', '1225-61: 버튼 문구 불러오기 (0)');
    eq(doc.getElementById('fSyncPickAll').getAttribute('onclick'), 'TG.fellowship.setAllSyncPick(true)', '1225-61: 전체 버튼 핸들러');
    eq(doc.getElementById('fSyncPickNone').getAttribute('onclick'), 'TG.fellowship.setAllSyncPick(false)', '1225-61: 해제 버튼 핸들러');
    eq(doc.getElementById('fSyncPickGo').getAttribute('onclick'), 'TG.fellowship.runSyncPick()', '1225-61: 불러오기 버튼 핸들러');
    F.setAllSyncPick(true); await flush(2);
    eq([doc.getElementById('fSyncPickGo').disabled, doc.getElementById('fSyncPickGo').textContent], [false, '불러오기 (3)'], '1225-61: 전체 선택 → 3건 체크·불러오기 (3) 활성');
    ok(Array.from(doc.querySelectorAll('#fSyncPickList .f-sync-chk')).every(c => c.checked) && Array.from(doc.querySelectorAll('#fSyncPickList .f-sync-row')).every(r => r.classList.contains('on')), '1225-61: 전체 선택 → 체크박스 3개·행 강조 모두 켜짐');
    F.setAllSyncPick(false); await flush(2);
    eq([doc.getElementById('fSyncPickGo').textContent, doc.getElementById('fSyncPickGo').disabled], ['불러오기 (0)', true], '1225-61: 해제 → 0건·버튼 비활성');
    ok(Array.from(doc.querySelectorAll('#fSyncPickList .f-sync-chk')).every(c => !c.checked), '1225-61: 해제 → 체크박스 모두 꺼짐');
    const chkA59 = doc.getElementById('fSyncChk_' + evA59), chkC59 = doc.getElementById('fSyncChk_' + evC59);
    chkA59.checked = true; F.toggleSyncPick(evA59, true);
    chkC59.checked = true; F.toggleSyncPick(evC59, true); await flush(2);
    eq([doc.getElementById('fSyncPickGo').disabled, doc.getElementById('fSyncPickGo').textContent], [false, '불러오기 (2)'], '1225-61: 일부(2건)만 체크 → 불러오기 (2) 활성');
    ok(chkA59.checked && !doc.getElementById('fSyncChk_' + evB59).checked && chkC59.checked, '1225-61: 체크 상태 — evA·evC 만 선택(evB 미선택)');
    eq(doc.querySelector('.f-sync-row[data-sync-eid="' + evA59 + '"]').classList.contains('on'), true, '1225-61: 선택한 행 강조(.on)');

    /* 선택한 2건만 생성/연결 — 미선택 evB 는 전혀 건드리지 않음 */
    let sent59 = [];
    win.fetch = (u, opt) => {
      if (String(u).indexOf('firebaseio.com') >= 0 && ((opt && opt.method) || 'GET') === 'PATCH' && String(u).indexOf('together_fellowship') >= 0) sent59.push({ url: String(u), body: JSON.parse(opt.body) });
      return realFetch59(u, opt);
    };
    const countBefore59 = fRecs59().length;
    const runRes59 = await F.runSyncPick(); await flush(10);
    win.fetch = realFetch59;
    ok(runRes59.created === 1 && runRes59.linked === 1 && runRes59.failed === 0, '1225-61: 선택한 2건 불러오기 — 새로 등록 1(evA) · 기존 글 연결 1(evC) · 실패 0 (got ' + JSON.stringify(runRes59) + ')');
    eq(fRecs59().length, countBefore59 + 1, '1225-61: 교제록은 선택한 새 일정 1건만 추가(+1)');
    const newA59 = fByEvent59(evA59);
    eq(newA59.length, 1, '1225-61: 선택한 evA → 새 부서 교제록 1건 생성');
    eq([newA59[0] && newA59[0].type, newA59[0] && newA59[0].date, newA59[0] && newA59[0].title, newA59[0] && newA59[0].place, newA59[0] && newA59[0].body], ['dept', '2027-03-06', '3월 부서교제', '청년부실', '2027년 3월 6일 (토) 3월 부서교제\n은혜 나눔'], '1225-61: 새 기록 — autoBodyForEvent 본문·날짜·제목·장소(1225-58 규칙 그대로)');
    eq([newA59[0] && newA59[0].people, newA59[0] && newA59[0].photos, newA59[0] && newA59[0].author, newA59[0] && newA59[0].authorKey], [[], [], '최성영', me59.key], '1225-61: 새 기록 — people/photos 빈 기본값 · 작성자 기록');
    eq(fByEvent59(evB59).length + fRecs59().filter(r => r && r.title === '3월 봄나들이 교제').length, 0, '1225-61: 선택하지 않은 evB 는 교제록 생성 0건(전혀 건드리지 않음)');
    eq([fb.db.together_fellowship[recOld59].eventId, fb.db.together_fellowship[recOld59].body, fb.db.together_fellowship[recOld59].people, fb.db.together_fellowship[recOld59].photos], [evC59, '직접 쓴 글', ['김형제b'], ['data:image/jpeg;base64,ZZZ']], '1225-61: 기존 글 연결 — 중복 생성 없이 eventId 만 연결 · 기존 body/people/photos 100% 보존');
    eq(fRecs59().filter(r => r && r.title === '3월 기존 교제').length, 1, '1225-61: 기존 글 제목과 같은 교제록은 중복 생성 0건');
    const patch59 = sent59.filter(p => Object.keys(p.body).some(k => k.indexOf(recOld59 + '/') === 0));
    eq(patch59.length, 1, '1225-61: 기존 글 연결 — together_fellowship PATCH 1회');
    eq(Object.keys(patch59[0].body), [recOld59 + '/eventId'], '1225-61: 기존 글 연결 PATCH = 평탄 multi-path 키(recId/eventId)만');
    eq(patch59[0].body[recOld59 + '/eventId'], evC59, '1225-61: 기존 글 연결 PATCH 값 = eventId');
    has(doc.getElementById('toastRoot').textContent, '달력 일정에서 교제록', '1225-61: 불러오기 결과 토스트');
    has(doc.getElementById('toastRoot').textContent, '새로 등록 1건', '1225-61: 토스트 새로 등록 1건');
    has(doc.getElementById('toastRoot').textContent, '기존 기록 연결 1건', '1225-61: 토스트 기존 기록 연결 1건');
    ok(!doc.getElementById('fSyncPickModal') && F._syncPick === null, '1225-61: 불러오기 후 모달 닫힘·선택 상태 초기화');

    /* 남은 후보는 미선택 evB 1건뿐 — 다시 열어 체크 후 불러오기 */
    eq(F.syncCandidates('dept').map(x => x.ev.id), [evB59], '1225-61: 불러오기 후 남은 후보 = 미선택 evB 1건');
    F.openSyncPicker('dept'); await flush(3);
    eq(doc.querySelectorAll('#fSyncPickList .f-sync-chk').length, 1, '1225-61: 다시 연 모달에는 남은 1건만 표시');
    const chkB59 = doc.getElementById('fSyncChk_' + evB59);
    chkB59.checked = true; F.toggleSyncPick(evB59, true); await flush(2);
    await F.runSyncPick(); await flush(8);
    const newB59 = fByEvent59(evB59);
    eq([newB59.length, newB59[0] && newB59[0].body], [1, '2027년 3월 13일 (토) 3월 봄나들이 교제'], '1225-61: 남은 evB 선택 → 새 교제록 1건 생성');

    /* 미연결 0건 → 토스트 안내, 모달 안 열림 / 0건 선택 직접 실행 안내 */
    const toast59 = doc.getElementById('toastRoot'); toast59.innerHTML = '';
    F.openSyncPicker('dept'); await flush(2);
    /* 1225-63: 0건이면 토스트 대신 안내 모달(닫기 / 📅 일정 등록하러 가기) */
    ok(!!doc.getElementById('fSyncEmptyModal') && !doc.getElementById('fSyncPickModal') && (doc.getElementById('toastRoot').textContent || '').indexOf('불러올 새 일정이 없어요') < 0, '1225-63: 미연결 0건이면 안내 모달(빈 목록) — 토스트만 띄우지 않음');
    C.closeModal(); await flush(2);
    F._syncPick = { type: 'dept', items: F.syncCandidates('officer'), sel: {} };
    const zero59 = await F.runSyncPick(); await flush(2);
    ok(zero59.created === 0 && zero59.linked === 0 && doc.getElementById('toastRoot').textContent.indexOf('하나 이상 선택') >= 0, '1225-61: 0건 선택 직접 실행 → 아무것도 처리하지 않고 안내');
    F._syncPick = null;

    /* 선택 목록에 다른 분류 일정이 섞여도 탭 분류(type)만 처리 */
    const evNewDept59 = await mkEv59('3월 두번째 교제', 'together', '2027-03-27', {});
    const evNewOff59 = await mkEv59('3월 두번째 임원교제', 'together', '2027-03-28', {});
    const mix59 = await F.syncEventsToFellowship([evNewDept59, evNewOff59], 'dept'); await flush(6);
    eq([mix59.created, fByEvent59(evNewDept59).length, fByEvent59(evNewOff59).length], [1, 1, 0], '1225-61: 선택 배열에 다른 분류 일정이 섞여도 탭 분류(dept)가 아닌 일정은 처리 안 함');
    const mixOff59 = await F.syncEventsToFellowship([evNewOff59], 'officer'); await flush(6);
    eq([mixOff59.created, fByEvent59(evNewOff59).length], [1, 1], '1225-61: 임원교제 탭 선택 → 임원 교제록 생성');

    /* 임원교제록(기록)만 있고 달력에 없는 건 월간교제록에서 제외 · 달력 일정만 포함 */
    await C.db.set('together_fellowship/mo59_rec_only', { type: 'officer', date: '2027-06-10', title: '6월 임원교제록만', officerTypeId: 'dept_off', officerType: '동행부 임원교제', body: '기록만 있음', people: [], photos: [], author: '최성영', createdAt: 720 });
    await C.db.set('together_fellowship/mo59_rec_prev', { type: 'officer', date: '2027-05-10', title: '5월 임원교제록만', officerTypeId: 'dept_off', officerType: '동행부 임원교제', body: '지난달 기록만', people: [], photos: [], author: '최성영', createdAt: 721 });
    await C.db.set('together_events/mo59_ev_off', { title: '6월 임원교제', typeId: 'together', start: '2027-06-20', end: '', place: '', fellowshipNote: '달력 교제내용', author: '최성영', createdAt: 722 });
    await C.db.set('together_events/mo59_ev_plain', { title: '6월 임원 모임', typeId: 'together', start: '2027-06-13', end: '', place: '', author: '최성영', createdAt: 723 });
    await flush(4);
    const md59 = F.monthlyData('2027-06');
    eq(md59.curOfficerLines, ['6/13 (일) 6월 임원 모임', '6/20 (일) 6월 임원교제'], '1225-62: 월간 임원교제 curOfficerLines = 달력 임원교제 일정 제목만(fellowshipNote 붙이지 않음 · 임원교제록 기록 제외)');
    ok(md59.curOfficerLines.every(x => x.indexOf('임원교제록만') < 0), '1225-61: 임원교제록(officer)만 있는 6/10 은 월간교제록 curOfficers 에 포함되지 않음');
    eq(md59.prevOfficerLines, [], '1225-61: 전월 임원교제록만 있는 5/10 은 prevOfficers 에 포함되지 않음');
    ok(!md59.days['2027-06-10'], '1225-61: 달력 칸에도 임원교제록만 있는 날짜는 임원교제로 끌어오지 않음');
    ok(!!md59.days['2027-06-20'] && md59.days['2027-06-20'].some(x => x.kind === 'officer' && x.title === '6월 임원교제'), '1225-61: 달력 칸에는 달력 임원교제 일정(6/20)만 표시');
    ok(md59.curOfficerItems.length === 2 && md59.curOfficerItems.every(it => it.recId === null && !!it.eventId), '1225-61: curOfficerItems 전부 달력 일정(eventId·recId null)');
    const mo59 = F.fmOfficerItems('2027-06');
    eq(mo59.map(x => x.title), ['6월 임원 모임', '6월 임원교제'], '1225-61: F.fmOfficerItems — 달력 일정만 날짜순 반환');
    eq(F.fmOfficerItems('2027-05'), [], '1225-61: F.fmOfficerItems — 기록만 있는 달은 빈 목록');

    /* 1225-62: 부서교제 포스터 폼 — 포스터 미반영 박스 제거 · 반영 위치 배지 유지 */
    C.ui.tab = 'fellowship'; C.ui.fellowshipType = 'dept'; F.render(doc.getElementById('app')); await flush(2);
    await openNew63('dept'); await flush(4);
    ok(!!doc.querySelector('.fp-ov') && !!doc.getElementById('fpGrpPoster') && !doc.getElementById('fpGrpRecord') && !doc.getElementById('fpOffBox'), '1225-62: 부서교제 포스터 폼 — 포스터 반영 그룹만 남기고 「포스터 미반영」 그룹 제거');
    eq(doc.querySelector('#fpGrpPoster .fp-grpt').textContent, '🖼️ 포스터에 바로 반영되는 항목', '1225-62: 그룹 1 헤더 = 🖼️ 포스터에 바로 반영되는 항목');
    ok(doc.querySelector('.fp-form').textContent.indexOf('포스터 미반영') < 0, '1225-62: 폼에 「포스터 미반영」 문구 없음');
    ok(!doc.getElementById('fpTitle') && !doc.getElementById('fpPlace') && !doc.getElementById('fpTitleHint') && !doc.getElementById('fpPlaceHint'), '1225-62: 제목·장소 입력칸과 힌트 제거');
    ok(!!doc.getElementById('fpEventBox') && !!doc.getElementById('fpEventIn') && !doc.getElementById('fExistingEvent') && !doc.getElementById('fAlsoEvent') && !doc.getElementById('fEventType'), '1225-63: 새 부서교제 — 연결된 일정 한 줄만 · 선택 드롭다운·일정도 함께 등록·일정 종류 없음');
    const inPoster59 = ['fpOrg', 'fpDate', 'fpSpeaker', 'fpTopic', 'fpNames', 'fpNames2', 'fpPhoto', 'fpCap', 'fpContent', 'fpPrayRows'];
    ok(inPoster59.every(id => { const el = doc.getElementById(id); return !!el && !!el.closest('#fpGrpPoster'); }), '1225-62: 포스터에 그려지는 칸(부서 이름·날짜·강사·주제·참석자·사진·사진설명·교제내용·기도부탁)은 그룹 1에 배치');
    const badge59 = (id) => { const l = doc.getElementById(id).closest('.fp-l'); const b = l ? l.querySelector('.fp-map') : null; return b ? b.textContent : ''; };
    eq([badge59('fpOrg'), badge59('fpDate'), badge59('fpSpeaker'), badge59('fpTopic')], ['포스터 상단 큰 제목', '포스터 상단 날짜·요일', '포스터 오늘의 말씀', '포스터 오늘의 말씀'], '1225-61: 모임 정보 배지 — 부서 이름/날짜/강사/말씀 주제 실제 반영 위치');
    eq([badge59('fpNames'), badge59('fpNames2'), badge59('fpCap')], ['포스터 참석자', '포스터 참석자', '포스터 사진 아래 설명'], '1225-61: 참석자·사진 설명 배지');
    eq(doc.querySelectorAll('.fp-fs').length, 7, '1225-62: 섹션 .fp-fs 7개 유지');
    const secBadge59 = (name) => {
      const fsEl = Array.from(doc.querySelectorAll('.fp-fs')).find(f => { const t = f.querySelector('.fp-fst'); return t && t.textContent === name; });
      const b = fsEl ? fsEl.querySelector('.fp-fsh .fp-map') : null; return b ? b.textContent : '';
    };
    eq([secBadge59('모임 정보'), secBadge59('참석자'), secBadge59('단체사진'), secBadge59('교제 내용'), secBadge59('기도 부탁')], ['포스터 상단', '포스터 참석자', '포스터 단체사진', '포스터 교제 내용', '포스터 기도 부탁'], '1225-61: 각 섹션 헤더에 포스터 반영 위치 배지');
    eq([secBadge59('디자인 타입'), secBadge59('포스터 색상')], ['포스터 전체 디자인', '포스터 전체 색상'], '1225-61: 디자인·색상 섹션 배지');
    /* 실제 렌더링 대조: 강사·말씀 주제는 포스터에 반영, 부서 이름은 포스터 큰 제목 */
    doc.getElementById('fpSpeaker').value = '김목사'; doc.getElementById('fpSpeaker').dispatchEvent(new win.Event('input', { bubbles: true }));
    doc.getElementById('fpTopic').value = '평화의 왕'; doc.getElementById('fpTopic').dispatchEvent(new win.Event('input', { bubbles: true }));
    await flush(2);
    eq([doc.getElementById('fpPSpk').textContent, doc.getElementById('fpPTopic').textContent], ['강사 김목사', '평화의 왕'], '1225-61: 강사·말씀 주제 입력 → 포스터 오늘의 말씀 카드에 반영');
    eq(doc.getElementById('fpPOrg').textContent, '동행부', '1225-62: 포스터 큰 제목은 부서 이름 그대로');
    if (doc.getElementById('fpClose')) doc.getElementById('fpClose').click();
    await flush(8); if (C._ignorePop) C._ignorePop = 0;

    /* 정리: 스냅샷 복원 */
    win.fetch = realFetch59;
    fb.db.together_events = JSON.parse(JSON.stringify(snap59.events));
    fb.db.together_fellowship = JSON.parse(JSON.stringify(snap59.fellowship));
    fb.db.together_meta = JSON.parse(JSON.stringify(snap59.meta));
    C.data.together_events = JSON.parse(JSON.stringify(snap59.events));
    C.data.together_fellowship = JSON.parse(JSON.stringify(snap59.fellowship));
    C.data.together_meta = JSON.parse(JSON.stringify(snap59.meta));
    E.state = { q: '', typeId: 'all', typeIds: [], cal: false, ym: '' };
    E.form = null; E.day = null;
    F.state = { events: { q: '', from: '', to: '' }, monthly: { q: '', from: '', to: '' }, officer: { q: '', from: '', to: '', kind: '' }, visit: { q: '', from: '', to: '' }, dept: { q: '', from: '', to: '' } };
    F.open = {}; F.form = null; F._syncPick = null;
    C.ui.tab = 'home'; C.ui.fellowshipType = 'events';
    C.closeModal(); if (C._layers) C._layers = [];
    await flush(8);
  }

  /* ============ 30.16. 1225-61: 일정 머리말 칩(부서교제·임원교제·부서심방) + 달력 일정 불러오기 모달 단순화 ============ */
  console.log('30.16) 1225-61 일정 머리말 칩 선택·수정 왕복·태그 무관 연동 · 달력 일정 불러오기 모달 단순화');
  {
    const E = C.events;
    const idx60 = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
    const sw60 = fs.readFileSync(path.join(ROOT, 'sw.js'), 'utf8');
    const css60 = fs.readFileSync(path.join(ROOT, 'styles.css'), 'utf8');
    const fel60 = fs.readFileSync(path.join(ROOT, 'fellowship.js'), 'utf8');
    const ev60 = fs.readFileSync(path.join(ROOT, 'events.js'), 'utf8');
    has(idx60, 'styles.css?v=1225-80', '1225-61: index.html styles.css?v=1225-80');
    has(idx60, 'events.js?v=1225-80', '1225-61: index.html events.js?v=1225-80');
    has(idx60, 'fellowship.js?v=1225-80', '1225-61: index.html fellowship.js?v=1225-80');
    has(sw60, "var CACHE = 'together-v1225-80'", '1225-61: sw.js CACHE together-v1225-80');
    eq(C.VERSION, '1225-80', '1225-61: core VERSION 1225-61');
    has(ev60, 'id="evPrefixSeg"', '1225-61: 일정 폼 머리말 칩 세그먼트(#evPrefixSeg)');
    has(ev60, 'E.PREFIXES = [', '1225-61: E.PREFIXES 4종');
    has(ev60, "{ kind: '', label: '없음' }", '1225-61: 머리말 — 없음');
    has(ev60, "{ kind: 'dept', label: '부서교제' }", '1225-61: 머리말 — 부서교제');
    has(ev60, "{ kind: 'officer', label: '임원교제' }", '1225-61: 머리말 — 임원교제');
    has(ev60, "{ kind: 'visit', label: '부서심방' }", '1225-61: 머리말 — 부서심방');
    has(ev60, 'fellowshipKind: prefixKind', '1225-61: 일정 저장 시 fellowshipKind 함께 저장');
    has(ev60, 'E.setPrefix = function (kind)', '1225-61: E.setPrefix 머리말 칩 전환');
    has(ev60, 'E.updatePrefixPreview = function', '1225-61: 저장 제목 미리보기 갱신');
    has(fel60, 'F.EV_PREFIXES = [', '1225-61: fellowship.js 머리말 단어 목록');
    has(fel60, 'F.eventPrefixKind = function (ev)', '1225-61: F.eventPrefixKind');
    has(fel60, 'F.parseEventTitle = function (evOrTitle, kindArg)', '1225-74: F.parseEventTitle 수정 열기 파싱(객체·문자열 인자)');
    has(fel60, 'F.composeEventTitle = function (kind, extra)', '1225-61: F.composeEventTitle 제목 조합');
    has(fel60, 'var fk = F.eventPrefixKind(ev);', '1225-61: classifyEvent 최우선 fellowshipKind 분류');
    has(css60, '.ev-prefix-seg {', '1225-61: styles.css 머리말 세그먼트');
    has(css60, '.ev-prefix-preview {', '1225-61: styles.css 저장 제목 미리보기');
    has(css60, '.f-sync-bar {', '1225-61: styles.css 모달 상단 전체·해제 바');
    has(css60, '.f-sync-link {', '1225-61: styles.css 작은 연결 표시');

    /* 순수 함수 — 제목 조합·파싱 왕복 */
    eq(F.composeEventTitle('officer', '동계준비'), '임원교제 (동계준비)', '1225-74: 조합 — 임원교제 (동계준비) 괄호 형식');
    eq(F.composeEventTitle('visit', '김OO'), '부서심방 (김OO)', '1225-74: 조합 — 부서심방 (김OO) 괄호 형식');
    eq(F.composeEventTitle('dept', ''), '부서교제', '1225-61: 조합 — 추가글 비면 머리말만');
    eq(F.composeEventTitle('dept', '   '), '부서교제', '1225-61: 조합 — 공백 추가글은 머리말만');
    eq(F.composeEventTitle('', '청년회 겨울 수련회'), '청년회 겨울 수련회', '1225-61: 없음 — 입력 제목 그대로');
    eq(F.composeEventTitle('visit', '부서심방 김OO'), '부서심방 (김OO)', '1225-74: 추가글에 머리말을 또 적어도 중복 안 함(괄호 형식)');
    eq(F.parseEventTitle({ title: '임원교제 동계준비' }), { kind: 'officer', extra: '동계준비' }, '1225-61: 파싱 — 임원교제 동계준비');
    eq(F.parseEventTitle({ title: '부서심방 김OO' }), { kind: 'visit', extra: '김OO' }, '1225-61: 파싱 — 부서심방 김OO');
    eq(F.parseEventTitle({ title: '부서교제' }), { kind: 'dept', extra: '' }, '1225-61: 파싱 — 머리말만');
    eq(F.parseEventTitle({ title: '부서교제 (최)' }), { kind: 'dept', extra: '최' }, '1225-74: 파싱 — 부서교제 (최) → 추가글 최(괄호 제거)');
    eq(F.parseEventTitle({ title: '청년회 겨울 수련회' }), { kind: '', extra: '청년회 겨울 수련회' }, '1225-61: 파싱 — 일반 제목은 없음');
    eq(F.parseEventTitle({ title: '봄 나들이', fellowshipKind: 'officer' }), { kind: 'officer', extra: '봄 나들이' }, '1225-61: 파싱 — fellowshipKind 우선');
    eq(F.parseEventTitle({ title: '부서교제 봄 소풍', fellowshipPrefix: 'dept' }), { kind: 'dept', extra: '봄 소풍' }, '1225-61: 파싱 — fellowshipPrefix 필드 호환');

    /* ---------- 격리: 스냅샷 후 복원 ---------- */
    if (!C.auth.me() || C.auth.me().id !== 'choe') { try { Auth._doLogout(); } catch (err) {} await Auth.login('choe', '5678', true); }
    const me60 = C.auth.me();
    const snap60 = {
      events: JSON.parse(JSON.stringify(fb.db.together_events || {})),
      fellowship: JSON.parse(JSON.stringify(fb.db.together_fellowship || {})),
      meta: JSON.parse(JSON.stringify(fb.db.together_meta || {}))
    };
    const types60 = [
      { id: 'church', name: '교회', color: '#2563eb', bg: '#dbeafe' },
      { id: 'youth', name: '청년회', color: '#16a34a', bg: '#dcfce7' },
      { id: 'together', name: '동행부', color: '#7c3aed', bg: '#ede9fe' },
      { id: 'nation', name: '전국', color: '#d97706', bg: '#fef3c7' }
    ];
    fb.db.together_events = { _types: JSON.parse(JSON.stringify(types60)) };
    fb.db.together_fellowship = {};
    if (!fb.db.together_meta || typeof fb.db.together_meta !== 'object') fb.db.together_meta = {};
    delete fb.db.together_meta.officer_types;
    C.data.together_events = JSON.parse(JSON.stringify(fb.db.together_events));
    C.data.together_fellowship = {};
    if (!C.data.together_meta || typeof C.data.together_meta !== 'object') C.data.together_meta = {};
    delete C.data.together_meta.officer_types;
    E.state = { q: '', typeId: 'all', typeIds: [], cal: false, ym: '' };
    E.form = null; E.day = null;
    C.ui.tab = 'fellowship'; C.ui.fellowshipType = 'events';
    await flush(4);

    const fRecs60 = () => Object.values(fb.db.together_fellowship || {});
    const fByEvent60 = (eid) => fRecs60().filter(r => r && r.eventId === eid);
    const fKey60 = (eid) => Object.keys(fb.db.together_fellowship || {}).filter(k => fb.db.together_fellowship[k] && fb.db.together_fellowship[k].eventId === eid)[0];
    const findEv60 = (t) => Object.entries(fb.db.together_events || {}).filter(([k, v]) => k.charAt(0) !== '_' && v && v.title === t);
    const realFetch60 = win.fetch;

    /* ---------- ① 폼 열기 — 머리말 칩 4개(기본 = 없음) ---------- */
    E.openForm(); await flush(2);
    eq(Array.from(doc.querySelectorAll('#evPrefixSeg .seg-btn')).map(b => b.textContent), ['없음', '부서교제', '임원교제', '부서심방'], '1225-61: 일정 폼 머리말 칩 4개 — 없음·부서교제·임원교제·부서심방');
    eq(Array.from(doc.querySelectorAll('#evPrefixSeg .seg-btn')).map(b => b.getAttribute('data-pkind')), ['', 'dept', 'officer', 'visit'], '1225-61: 칩 data-pkind');
    eq([doc.querySelector('#evPrefixSeg .seg-btn.active').textContent, doc.getElementById('evPrefixPreview').style.display], ['없음', 'none'], '1225-61: 새 일정 기본 = 없음 · 미리보기 숨김');
    ok(doc.querySelectorAll('#evPrefixSeg .seg-btn')[0].getAttribute('aria-pressed') === 'true', '1225-61: 없음 칩 aria-pressed=true');
    ok(doc.getElementById('evTitle').compareDocumentPosition(doc.getElementById('evPrefixSeg')) & win.Node.DOCUMENT_POSITION_PRECEDING, '1225-61: 머리말 칩은 #evTitle 바로 위에 배치');

    /* ---------- ② 임원교제 + 추가글 → 제목 조합·교제록 자동 연동·월간 반영 ---------- */
    E.setPrefix('officer'); await flush(1);
    eq([doc.querySelector('#evPrefixSeg .seg-btn.active').textContent, doc.querySelector('#evPrefixSeg .seg-btn.active').getAttribute('data-pkind')], ['임원교제', 'officer'], '1225-61: 임원교제 칩 선택 → 활성 전환');
    setInputs({ evTitle: '동계준비' });
    E.updatePrefixPreview();
    eq(doc.getElementById('evPrefixPreview').style.display, '', '1225-61: 머리말 선택 시 저장 제목 미리보기 표시');
    has(doc.getElementById('evPrefixPreview').textContent, '저장 제목: 임원교제 (동계준비)', '1225-74: 미리보기 — 저장 제목: 임원교제 (동계준비)');
    has(doc.getElementById('evTitle').getAttribute('placeholder'), '추가글', '1225-61: 머리말 선택 시 추가글 플레이스홀더');
    setInputs({ evType: 'together', evStart: '2027-01-10', evEnd: '', evPlace: '2층 회의실', evNote: '', evFellowshipNote: '겨울 기도제목' });
    await E.saveForm(); await flush(10);
    const evOff60 = findEv60('임원교제 (동계준비)')[0];
    ok(!!evOff60, '1225-74: 저장 제목 = <머리말> (<추가글>) 「임원교제 (동계준비)」');
    eq([evOff60 && evOff60[1].fellowshipKind, evOff60 && evOff60[1].typeId], ['officer', 'together'], '1225-61: fellowshipKind=officer 저장 · 태그 together');
    const fidOff60Key = fKey60(evOff60[0]);
    ok(!!fidOff60Key, '1225-61: 임원교제 머리말 → 임원 교제록 자동 생성·연결(eventId)');
    eq([fb.db.together_fellowship[fidOff60Key].type, fb.db.together_fellowship[fidOff60Key].date, fb.db.together_fellowship[fidOff60Key].title, fb.db.together_fellowship[fidOff60Key].body], ['officer', '2027-01-10', '임원교제 (동계준비)', '임원교제 (동계준비)'], '1225-74: 자동 교제록 — type/date/title/본문=괄호 제목만(임원교제는 교제내용 숨김)');
    has(doc.getElementById('toastRoot').textContent, '임원 교제록에 자동 등록', '1225-61: 임원교제 자동 등록 토스트');
    const moHit60 = F.fmOfficerItems('2027-01').filter(x => x.title === '임원교제 (동계준비)')[0];
    ok(!!moHit60 && moHit60.text === '임원교제 (동계준비)', '1225-74: 월간교제록 임원교제 = 괄호 제목만');
    ok(F.monthlyData('2027-01').curOfficerLines.indexOf('1/10 (일) 임원교제 (동계준비)') >= 0, '1225-74: 월간교제록 줄에 괄호 머리말 제목만 반영(fellowshipNote 없음)');

    /* ---------- ③ 수정으로 열기 → 머리말 칩 자동 선택 + 추가글 칸 나눔(왕복) ---------- */
    E.openForm(evOff60[0]); await flush(2);
    eq([doc.querySelector('#evPrefixSeg .seg-btn.active').getAttribute('data-pkind'), doc.getElementById('evTitle').value], ['officer', '동계준비'], '1225-61: 수정 열기 — 임원교제 칩 자동 선택 · 추가글 칸 = 동계준비');
    has(doc.getElementById('evPrefixPreview').textContent, '저장 제목: 임원교제 (동계준비)', '1225-74: 수정 열기 미리보기 = 원래 제목 그대로(왕복)');
    setInputs({ evTitle: '봄 준비' }); E.updatePrefixPreview();
    has(doc.getElementById('evPrefixPreview').textContent, '저장 제목: 임원교제 (봄 준비)', '1225-74: 추가글 수정 → 미리보기 갱신');
    await E.saveForm(); await flush(10);
    const evOffEdit60 = findEv60('임원교제 (봄 준비)')[0];
    ok(!!evOffEdit60 && evOffEdit60[1].fellowshipKind === 'officer', '1225-74: 수정 저장 — 제목 「임원교제 (봄 준비)」 · fellowshipKind 유지');
    eq([fb.db.together_fellowship[fidOff60Key].title, fb.db.together_fellowship[fidOff60Key].body], ['임원교제 (봄 준비)', '임원교제 (동계준비)'], '1225-74: 임원교제 — 제목만 동기화 · 본문은 그대로');

    /* ---------- ④ 부서심방 + 추가글 / 부서교제 + 추가글 없음 ---------- */
    E.openForm(); await flush(2);
    E.setPrefix('visit');
    setInputs({ evTitle: '김OO', evType: 'together', evStart: '2027-01-12', evEnd: '', evPlace: '카페', evNote: '', evFellowshipNote: '격려의 시간' });
    await E.saveForm(); await flush(10);
    const evVisit60 = findEv60('부서심방 (김OO)')[0];
    ok(!!evVisit60 && evVisit60[1].fellowshipKind === 'visit', '1225-74: 부서심방 머리말 + 김OO → 「부서심방 (김OO)」 · fellowshipKind=visit');
    const fidVisit60Key = evVisit60 ? fKey60(evVisit60[0]) : '';
    eq([fidVisit60Key && fb.db.together_fellowship[fidVisit60Key].type, fidVisit60Key && fb.db.together_fellowship[fidVisit60Key].body], ['visit', '부서심방 (김OO)'], '1225-74: 부서심방 머리말 → 심방 교제록 자동 등록 · 본문=괄호 제목만');

    E.openForm(); await flush(2);
    E.setPrefix('dept');
    setInputs({ evTitle: '', evType: 'together', evStart: '2027-01-16', evEnd: '', evPlace: '', evNote: '', evFellowshipNote: '' });
    E.updatePrefixPreview();
    has(doc.getElementById('evPrefixPreview').textContent, '저장 제목: 부서교제', '1225-61: 추가글 비어도 미리보기 = 부서교제');
    await E.saveForm(); await flush(10);
    const evDept60 = findEv60('부서교제')[0];
    ok(!!evDept60 && evDept60[1].fellowshipKind === 'dept', '1225-61: 추가글 비면 머리말만 「부서교제」 저장 · fellowshipKind=dept');
    const fidDept60Key = evDept60 ? fKey60(evDept60[0]) : '';
    eq([fidDept60Key && fb.db.together_fellowship[fidDept60Key].type, fidDept60Key && fb.db.together_fellowship[fidDept60Key].body], ['dept', '2027년 1월 16일 (토) 부서교제'], '1225-61: 부서교제 머리말 → 부서 교제록 자동 등록(포스터 본문 형식)');

    /* ---------- ⑤ 기존(필드 없는) 머리말 제목 수정 열기 — 제목으로 칩 자동 선택 ---------- */
    await C.db.post('together_events', { title: '부서심방 박성도', typeId: 'together', start: '2027-02-01', end: '', place: '', note: '', checklist: [], author: '최성영', authorKey: me60.key, createdAt: 950 }); await flush(4);
    const evLegacy60 = findEv60('부서심방 박성도')[0];
    E.openForm(evLegacy60[0]); await flush(2);
    eq([doc.querySelector('#evPrefixSeg .seg-btn.active').getAttribute('data-pkind'), doc.getElementById('evTitle').value], ['visit', '박성도'], '1225-61: 기존 제목이 「부서심방 …」으로 시작 → 칩 visit 자동 선택 · 추가글 박성도');
    await E.saveForm(); await flush(10);
    eq(findEv60('부서심방 (박성도)')[0][1].fellowshipKind, 'visit', '1225-74: 기존 제목이 머리말로 시작 → 저장 시 fellowshipKind=visit 기록 · 괄호 형식 제목으로 저장');
    ok(F.syncCandidates('visit').some(x => x.ev.id === evLegacy60[0]), '1225-61: 기존 미연결 일정 → fellowshipKind=visit 으로 심방 분류되어 달력 일정 불러오기 후보에 포함');
    eq(fByEvent60(evLegacy60[0]).length, 0, '1225-61: 기존 미연결 일정 수정만으로는 중복 교제록 자동 생성 안 함');

    /* ---------- ⑥ 다른 태그(청년회)여도 fellowshipKind 명시 → 최우선 분류·연동·월간 반영 ---------- */
    eq(F.classifyEvent({ typeId: 'youth', title: '청년회 겨울모임', fellowshipKind: 'dept' }), { type: 'dept' }, '1225-61: 분류 — 청년회 태그라도 fellowshipKind=dept 최우선');
    eq(F.classifyEvent({ typeId: 'church', title: '주일 말씀 교제', fellowshipKind: 'officer' }).type, 'officer', '1225-61: 분류 — 교회 태그라도 fellowshipKind=officer 최우선');
    eq(F.classifyEvent({ typeId: 'nation', title: '전국 연합', fellowshipKind: 'visit' }), { type: 'visit' }, '1225-61: 분류 — 전국 태그라도 fellowshipKind=visit 최우선');
    eq(F.classifyEvent({ typeId: 'youth', title: '청년회 임원교제', fellowshipKind: 'dept' }), { type: 'dept' }, '1225-61: 분류 — fellowshipKind 가 제목 키워드(임원)보다 우선');
    eq(F.classifyEvent({ typeId: 'youth', title: '청년회 임원교제' }), null, '1225-61: 기존 — fellowshipKind 없는 청년회 일정은 그대로 제외(호환)');
    eq(F.classifyEvent({ typeId: 'together', title: '동행부 정기 모임', fellowshipKind: '' }), null, '1225-61: 없음(빈 값) — 기존 규칙으로 일반 일정 제외 유지');
    eq(F.classifyEvent({ typeId: 'together', title: '동행부 정기 모임' }), null, '1225-61: 기존 — fellowshipKind 없는 일반 동행부 일정 제외 유지');
    eq(F.classifyEvent({ typeId: 'together', title: '김○○ 심방' }).type, 'visit', '1225-61: 기존 — fellowshipKind 없어도 동행부+심방 키워드 규칙 유지');

    E.openForm(); await flush(2);
    E.setPrefix('dept');
    setInputs({ evTitle: '동계 준비', evType: 'youth', evStart: '2027-02-06', evEnd: '', evPlace: '', evNote: '', evFellowshipNote: '청년회와 함께' });
    await E.saveForm(); await flush(10);
    const evYouth60 = findEv60('부서교제 (동계 준비)')[0];
    ok(!!evYouth60 && evYouth60[1].typeId === 'youth' && evYouth60[1].fellowshipKind === 'dept', '1225-74: 청년회 태그 + 부서교제 머리말 → 「부서교제 (동계 준비)」 · fellowshipKind=dept 저장');
    const fidYouth60Key = evYouth60 ? fKey60(evYouth60[0]) : '';
    ok(!!fidYouth60Key && fb.db.together_fellowship[fidYouth60Key].type === 'dept', '1225-61: 청년회 태그여도 부서 교제록 자동 생성·연결');
    const fmFeb60 = F.fmDeptItems('2027-02').filter(x => x.title === '부서교제 (동계 준비)')[0];
    ok(!fmFeb60, '1225-63: 청년회 태그 일정은 fellowshipKind 가 있어도 월간교제록 부서교제에서 제외(동행부 태그만)');

    /* ---------- ⑦ 없음 — 제목 그대로 저장 · 일반 일정 제외 유지 ---------- */
    const beforeNone60 = fRecs60().length;
    E.openForm(); await flush(2);
    E.setPrefix('dept'); E.setPrefix('');
    eq(doc.querySelector('#evPrefixSeg .seg-btn.active').textContent, '없음', '1225-61: 없음 칩으로 되돌림');
    eq(doc.getElementById('evPrefixPreview').style.display, 'none', '1225-61: 없음이면 미리보기 숨김');
    setInputs({ evTitle: '2월 기도회', evType: 'together', evStart: '2027-02-13', evEnd: '', evPlace: '', evNote: '', evFellowshipNote: '' });
    await E.saveForm(); await flush(10);
    const evPlain60 = findEv60('2월 기도회')[0];
    ok(!!evPlain60 && evPlain60[1].fellowshipKind === '' && evPlain60[1].title === '2월 기도회', '1225-61: 없음 → 제목 그대로 저장 · fellowshipKind 빈 값(기존 필드 호환)');
    eq(fRecs60().length, beforeNone60, '1225-61: 없음 일반 일정은 교제록 자동 생성 0건');

    /* ---------- ⑧ 「📅 달력 일정 불러오기」 선택 모달 단순화 + 선택 ID만 불러오기 ---------- */
    const mkEv60 = async (title, typeId, start, extra) => {
      await C.db.post('together_events', Object.assign({ title: title, typeId: typeId, start: start, end: '', time: '', place: '', note: '', checklist: [], author: '최성영', authorKey: me60.key, createdAt: 900 + Object.keys(fb.db.together_events || {}).length }, extra || {}));
      await flush(4);
      return findEv60(title)[0][0];
    };
    const evA60 = await mkEv60('3월 부서교제', 'together', '2027-03-06', { place: '청년부실', fellowshipNote: '은혜 나눔' });
    const evB60 = await mkEv60('3월 봄나들이 교제', 'together', '2027-03-13', { place: '공원', note: '준비물 챙기기' });
    await C.db.post('together_fellowship', { type: 'dept', date: '2027-03-20', title: '3월 기존 교제', place: '', body: '직접 쓴 글', people: ['김형제b'], photos: ['data:image/jpeg;base64,ZZZ'], author: '최성영', authorKey: me60.key, createdAt: 910 }); await flush(4);
    const recOld60 = Object.keys(fb.db.together_fellowship).filter(k => fb.db.together_fellowship[k].title === '3월 기존 교제')[0];
    const evC60 = await mkEv60('3월 기존 교제', 'together', '2027-03-20', { place: '카페', fellowshipNote: '기존 글 있음' });

    C.ui.tab = 'fellowship'; C.ui.fellowshipType = 'dept';
    F.openSyncPicker('dept'); await flush(4);
    const pm60 = doc.getElementById('fSyncPickModal');
    ok(!!pm60 && !!doc.getElementById('fSyncPickList'), '1225-61: 📅 달력 일정 불러오기 → 단순화 선택 모달 열림');
    eq(pm60.querySelector('.modal-head h3').textContent.trim(), '달력 일정 불러오기', '1225-61: 모달 헤더 = 달력 일정 불러오기(간결)');
    eq(Array.from(pm60.querySelectorAll('.f-sync-bar .f-sync-txt')).map(b => b.textContent), ['전체', '해제'], '1225-61: 상단 우측 전체 / 해제 텍스트 버튼');
    ok(!pm60.querySelector('.f-sync-info') && !pm60.querySelector('.f-sync-badge') && !pm60.querySelector('.f-sync-sub'), '1225-61: 안내문·배지·부연 줄 없음(심플)');
    const rows60 = Array.from(doc.querySelectorAll('#fSyncPickList .f-sync-row'));
    eq(rows60.map(r => r.getAttribute('data-sync-eid')), [evA60, evB60, evC60], '1225-61: 목록 = 현재 탭 분류 미연결 일정 날짜순 3건');
    eq(rows60.map(r => [r.querySelector('.f-sync-date').textContent, r.querySelector('.f-sync-title').textContent]), [['3/6 (토)', '3월 부서교제'], ['3/13 (토)', '3월 봄나들이 교제'], ['3/20 (토)', '3월 기존 교제']], '1225-74: 각 행 = [체크박스] M/D (요일) 제목 한 줄(교제 내용 미노출)');
    ok(rows60.every(r => !!r.querySelector('input.f-sync-chk') && r.children.length === (r.querySelector('.f-sync-link') ? 4 : 3)), '1225-61: 행 구성 = 체크박스·날짜·제목(+연결)만');
    ok(rows60.every(r => r.textContent.indexOf('청년부실') < 0 && r.textContent.indexOf('공원') < 0 && r.textContent.indexOf('은혜 나눔') < 0) && rows60[0].querySelector('.f-sync-title').textContent === '3월 부서교제', '1225-74: 장소·교제 내용 미노출 · 제목만 표시');
    eq(rows60.map(r => r.querySelector('.f-sync-link') ? r.querySelector('.f-sync-link').textContent : ''), ['', '', '연결'], '1225-61: 기존 글 연결인 1건에만 작은 「연결」 표시');
    eq([doc.getElementById('fSyncPickGo').textContent, doc.getElementById('fSyncPickGo').disabled], ['불러오기 (0)', true], '1225-61: 하단 불러오기 (0) 비활성');
    has(pm60.querySelector('.f-sync-foot').textContent, '취소', '1225-61: 하단 취소 버튼');
    eq(Array.from(doc.querySelectorAll('#fSyncPickList .f-sync-chk')).filter(c => c.checked).length, 0, '1225-61: 처음엔 0건 선택');

    doc.getElementById('fSyncChk_' + evA60).checked = true; F.toggleSyncPick(evA60, true);
    doc.getElementById('fSyncChk_' + evC60).checked = true; F.toggleSyncPick(evC60, true); await flush(2);
    eq([doc.getElementById('fSyncPickGo').textContent, doc.getElementById('fSyncPickGo').disabled], ['불러오기 (2)', false], '1225-61: 2건 선택 → 불러오기 (2) 활성');
    F.setAllSyncPick(true); await flush(1);
    eq(doc.getElementById('fSyncPickGo').textContent, '불러오기 (3)', '1225-61: 전체 → 불러오기 (3)');
    F.setAllSyncPick(false); await flush(1);
    eq([doc.getElementById('fSyncPickGo').textContent, doc.getElementById('fSyncPickGo').disabled], ['불러오기 (0)', true], '1225-61: 해제 → 불러오기 (0) 비활성');
    doc.getElementById('fSyncChk_' + evA60).checked = true; F.toggleSyncPick(evA60, true);
    doc.getElementById('fSyncChk_' + evC60).checked = true; F.toggleSyncPick(evC60, true); await flush(2);

    let sent60 = [];
    win.fetch = (u, opt) => {
      if (String(u).indexOf('firebaseio.com') >= 0 && ((opt && opt.method) || 'GET') === 'PATCH' && String(u).indexOf('together_fellowship') >= 0) sent60.push({ url: String(u), body: JSON.parse(opt.body) });
      return realFetch60(u, opt);
    };
    const cntBefore60 = fRecs60().length;
    const run60 = await F.runSyncPick(); await flush(10);
    win.fetch = realFetch60;
    ok(run60.created === 1 && run60.linked === 1 && run60.failed === 0, '1225-61: 선택한 2건만 — 새로 등록 1(evA)·기존 글 연결 1(evC)·실패 0 (got ' + JSON.stringify(run60) + ')');
    eq(fRecs60().length, cntBefore60 + 1, '1225-61: 교제록은 선택한 새 일정 1건만 추가(+1)');
    const newA60 = fByEvent60(evA60)[0];
    eq([newA60 && newA60.type, newA60 && newA60.date, newA60 && newA60.title, newA60 && newA60.body], ['dept', '2027-03-06', '3월 부서교제', '2027년 3월 6일 (토) 3월 부서교제\n은혜 나눔'], '1225-61: 선택한 evA — 새 부서 교제록 생성(기존 규칙 그대로)');
    eq(fByEvent60(evB60).length + fRecs60().filter(r => r && r.title === '3월 봄나들이 교제').length, 0, '1225-61: 선택하지 않은 evB — 생성 0건(건드리지 않음)');
    eq([fb.db.together_fellowship[recOld60].eventId, fb.db.together_fellowship[recOld60].body, fb.db.together_fellowship[recOld60].people, fb.db.together_fellowship[recOld60].photos], [evC60, '직접 쓴 글', ['김형제b'], ['data:image/jpeg;base64,ZZZ']], '1225-61: 기존 글 — eventId만 연결 · body·people·photos 100% 보존');
    const flat60 = sent60.filter(p => Object.keys(p.body).some(k => k.indexOf(recOld60 + '/') === 0));
    eq(flat60.length, 1, '1225-61: 기존 글 연결 PATCH 1회');
    eq(Object.keys(flat60[0].body), [recOld60 + '/eventId'], '1225-61: 평탄 multi-path 키(recId/eventId) 1개만');
    ok(!doc.getElementById('fSyncPickModal') && F._syncPick === null, '1225-61: 불러오기 후 모달 닫힘·상태 초기화');
    eq(F.syncCandidates('dept').map(x => x.ev.id), [evB60], '1225-61: 미선택 evB만 후보로 남음');

    /* 정리: 스냅샷 복원 */
    win.fetch = realFetch60;
    fb.db.together_events = JSON.parse(JSON.stringify(snap60.events));
    fb.db.together_fellowship = JSON.parse(JSON.stringify(snap60.fellowship));
    fb.db.together_meta = JSON.parse(JSON.stringify(snap60.meta));
    C.data.together_events = JSON.parse(JSON.stringify(snap60.events));
    C.data.together_fellowship = JSON.parse(JSON.stringify(snap60.fellowship));
    C.data.together_meta = JSON.parse(JSON.stringify(snap60.meta));
    E.state = { q: '', typeId: 'all', typeIds: [], cal: false, ym: '' };
    E.form = null; E.day = null;
    F.state = { events: { q: '', from: '', to: '' }, monthly: { q: '', from: '', to: '' }, officer: { q: '', from: '', to: '', kind: '' }, visit: { q: '', from: '', to: '' }, dept: { q: '', from: '', to: '' } };
    F.open = {}; F.form = null; F._syncPick = null;
    C.ui.tab = 'home'; C.ui.fellowshipType = 'events';
    C.closeModal(); if (C._layers) C._layers = [];
    await flush(8);
  }

  /* ============ 30.17. 1225-61: 교제록 일정 연동 해제·교체 + 교제내용 양방향 연동 + 월간교제록 일정 우선 ============ */
  console.log('30.17) 1225-61 일정 연동 해제·교체 · 교제내용 양방향 연동 · 월간교제록 일정 우선');
  {
    const E = C.events;
    const idx61 = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
    const sw61 = fs.readFileSync(path.join(ROOT, 'sw.js'), 'utf8');
    const core61 = fs.readFileSync(path.join(ROOT, 'core.js'), 'utf8');
    const css61 = fs.readFileSync(path.join(ROOT, 'styles.css'), 'utf8');
    const fel61 = fs.readFileSync(path.join(ROOT, 'fellowship.js'), 'utf8');
    const pos61 = fs.readFileSync(path.join(ROOT, 'fellowship-poster.js'), 'utf8');
    const ev61Src = fs.readFileSync(path.join(ROOT, 'events.js'), 'utf8');
    has(idx61, 'styles.css?v=1225-80', '1225-61: index.html styles.css?v=1225-80');
    has(idx61, 'fellowship.js?v=1225-80', '1225-61: index.html fellowship.js?v=1225-80');
    has(sw61, "var CACHE = 'together-v1225-80'", '1225-61: sw.js CACHE together-v1225-80');
    eq(C.VERSION, '1225-80', '1225-61: core VERSION 1225-61');
    has(core61, "C.VERSION = '1225-80';", '1225-61: core.js VERSION');
    has(fel61, 'F.eventLinkBoxHtml = function (ctx)', '1225-61: F.eventLinkBoxHtml 연결 표시·교체·해제 공용 박스');
    has(fel61, 'F.eventLinkReplace = function ()', '1225-61: F.eventLinkReplace 교체 버튼');
    has(fel61, 'F.eventLinkUnlink = function ()', '1225-61: F.eventLinkUnlink 연동 해제 버튼');
    has(fel61, 'F.applyEventLinkPatch = async function', '1225-61: F.applyEventLinkPatch 평탄 multi-path 연결 PATCH');
    has(fel61, 'F.eventLinkLine = function (ev)', '1225-61: F.eventLinkLine 📅 M/D (요일) 제목');
    has(fel61, '연결된 일정 없음 (삭제됨)', '1225-61: 끊긴 연결 표시 문구');
    has(fel61, "fp[recId + '/eventId'] = newEventId || null;", '1225-61: 해제(null)·교체(newId) 평탄 키 recId/eventId');
    has(fel61, "if (oldEv && oldEv.fellowshipId === recId) ep[oldEventId + '/fellowshipId'] = null;", '1225-61: 교체 시 옛 일정 fellowshipId 만 null 로 정리');
    has(pos61, "evInner.id = 'fpEventIn'", '1225-61: 포스터 일정 연결 영역 id fpEventIn');
    has(pos61, 'opt.getEventId', '1225-61: 포스터 저장 시 연결 상태(해제·교체) 반영');
    has(css61, '.f-evlink {', '1225-61: styles.css .f-evlink');
    has(css61, '.f-evcur-acts .mini-btn {', '1225-61: styles.css 교체·연동 해제 버튼');
    const fmDept61Src = fel61.slice(fel61.indexOf('F.fmDeptItems = function'), fel61.indexOf('F._fmMergeDeptItems = function'));
    const fmVisit61Src = fel61.slice(fel61.indexOf('F.fmVisitItems = function'), fel61.indexOf('F._fmMergeItems = function'));
    const fmOff61Src = fel61.slice(fel61.indexOf('F.fmOfficerItems = function'), fel61.indexOf('F.monthEvents = function'));
    ok(fmDept61Src.indexOf("F.entries('dept')") < 0 && fmDept61Src.indexOf('F.isDeptEvent(ev)') >= 0 && fmDept61Src.indexOf('F.linkedRecordForEvent') < 0 && fmDept61Src.indexOf('ev.fellowshipNote') >= 0, '1225-62: fmDeptItems — 달력 부서교제 일정만 · 일정 fellowshipNote 만 사용(교제록 직접 조회 없음)');
    ok(fmVisit61Src.indexOf("F.entries('visit')") < 0 && fmVisit61Src.indexOf('F.isVisitEvent(ev)') >= 0 && fmVisit61Src.indexOf('F.linkedRecordForEvent') < 0 && fmVisit61Src.indexOf("content: ''") >= 0, '1225-62: fmVisitItems — 달력 심방 일정만 · 제목만(교제록 직접 조회 없음)');
    ok(fmOff61Src.indexOf("F.entries('officer')") < 0 && fmOff61Src.indexOf('F.isOfficerEvent(ev)') >= 0 && fmOff61Src.indexOf('F.linkedRecordForEvent') < 0 && fmOff61Src.indexOf("content: ''") >= 0, '1225-62: fmOfficerItems — 달력 임원 일정만 · 제목만(교제록 직접 조회 없음)');
    has(fel61, 'F.pureRecordContent = function (e, ev)', '1225-61: F.pureRecordContent 순수 교제내용(자동 첫 줄·제목 반복 제거)');
    has(fel61, 'F.syncRecordContentToEvent = async function', '1225-61: 교제록 → 일정 fellowshipNote 양방향 연동');
    has(fel61, "p[eventId + '/fellowshipNote'] = pure;", '1225-61: 교제록 저장 → 일정 PATCH 평탄 키 eventId/fellowshipNote');
    has(fel61, 'var noteChanged = !!prevEv && normB(prevEv.fellowshipNote) !== normB(ev.fellowshipNote);', '1225-61: 일정 fellowshipNote 변경 감지');
    has(fel61, "if (noteChanged || isAutoBody) {", '1225-61: fellowshipNote 변경 또는 자동 본문이면 연결 교제록 body 갱신');
    has(fel61, "patches[fid + '/body'] = nextAuto;", '1225-61: 일정 수정 → 교제록 body 평탄 multi-path PATCH');
    ok(ev61Src.indexOf("C.db.patch('together_fellowship/' + fellowshipId") < 0 && ev61Src.indexOf("C.db.patch(E.PATH + '/' + eid") < 0, '1225-61: events.js 연결 PATCH 도 평탄 multi-path 키만 사용');

    /* ---------- 격리: 스냅샷 후 복원 ---------- */
    if (!C.auth.me() || C.auth.me().id !== 'choe') { try { Auth._doLogout(); } catch (err) {} await Auth.login('choe', '5678', true); }
    const me61 = C.auth.me();
    const snap61 = {
      events: JSON.parse(JSON.stringify(fb.db.together_events || {})),
      fellowship: JSON.parse(JSON.stringify(fb.db.together_fellowship || {})),
      meta: JSON.parse(JSON.stringify(fb.db.together_meta || {}))
    };
    try { for (let i = win.localStorage.length - 1; i >= 0; i--) { const k = win.localStorage.key(i); if (k && k.indexOf('together_fellowship_draft_') === 0) win.localStorage.removeItem(k); } } catch (err) {}
    const types61 = [
      { id: 'church', name: '교회', color: '#2563eb', bg: '#dbeafe' },
      { id: 'youth', name: '청년회', color: '#16a34a', bg: '#dcfce7' },
      { id: 'together', name: '동행부', color: '#7c3aed', bg: '#ede9fe' },
      { id: 'nation', name: '전국', color: '#d97706', bg: '#fef3c7' }
    ];
    fb.db.together_events = { _types: JSON.parse(JSON.stringify(types61)) };
    fb.db.together_fellowship = {};
    if (!fb.db.together_meta || typeof fb.db.together_meta !== 'object') fb.db.together_meta = {};
    delete fb.db.together_meta.officer_types;
    delete fb.db.together_meta.monthly_fellowship;
    C.data.together_events = JSON.parse(JSON.stringify(fb.db.together_events));
    C.data.together_fellowship = {};
    C.data.together_meta = JSON.parse(JSON.stringify(fb.db.together_meta));
    E.state = { q: '', typeId: 'all', typeIds: [], cal: false, ym: '' };
    E.form = null; E.day = null;
    F.state = { events: { q: '', from: '', to: '' }, monthly: { q: '', from: '', to: '' }, officer: { q: '', from: '', to: '', kind: '' }, visit: { q: '', from: '', to: '' }, dept: { q: '', from: '', to: '' } };
    F.open = {}; F.form = null; F._posterLink = null;
    C.ui.tab = 'fellowship'; C.ui.fellowshipType = 'dept';
    await flush(4);

    const mkEv61 = async (id, o) => { await C.db.set('together_events/' + id, Object.assign({ typeId: 'together', end: '', time: '', place: '', note: '', checklist: [], author: '최성영', authorKey: me61.key, createdAt: 6100 }, o)); };
    const mkRec61 = async (id, o) => { await C.db.set('together_fellowship/' + id, Object.assign({ people: [], photos: [], author: '최성영', authorKey: me61.key, createdAt: 6200 }, o)); };
    await mkEv61('ev61_d1', { title: '3월 부서교제', start: '2027-03-06', place: '청년부실', fellowshipNote: '은혜 나눔', note: '일정 메모 원본', checklist: [{ text: '준비물', done: true }], fellowshipId: 'rec61_dept', createdAt: 6111 });
    await mkEv61('ev61_d2', { title: '4월 부서교제', start: '2027-04-10', place: '카페', fellowshipNote: '새 나눔', createdAt: 6112 });
    await mkEv61('ev61_d3', { title: '5월 부서교제', start: '2027-05-08', place: '공원', fellowshipNote: '다시 나눔', fellowshipId: 'rec61_dept2', createdAt: 6113 });
    await mkEv61('ev61_d4', { title: '6월 부서교제', start: '2027-06-05', place: '청년부실', fellowshipNote: '일정에 적은 내용', createdAt: 6114 });
    await mkEv61('ev61_dx', { title: '3월 다른 부서교제', start: '2027-03-13', fellowshipNote: '다른 일정 내용', fellowshipId: 'rec61_other', createdAt: 6115 });
    await mkEv61('ev61_o1', { title: '임원교제 3월', start: '2027-03-07', place: '2층 회의실', fellowshipNote: '임원 나눔', fellowshipId: 'rec61_off', createdAt: 6121 });
    await mkEv61('ev61_o3', { title: '임원교제 5월', start: '2027-05-09', place: '5층', fellowshipNote: '오월 나눔', createdAt: 6123 });
    await mkEv61('ev61_v1', { title: '부서심방 김성도', start: '2027-03-08', place: '자택', fellowshipNote: '격려의 시간', fellowshipId: 'rec61_visit', createdAt: 6131 });
    await mkEv61('ev61_v3', { title: '부서심방 이성도', start: '2027-05-10', place: '식당', fellowshipNote: '새 심방 나눔', createdAt: 6133 });
    await mkEv61('ev61_ch', { title: '교회 행사', typeId: 'church', start: '2027-03-09', createdAt: 6141 });
    await mkRec61('rec61_dept', { type: 'dept', date: '2027-03-06', title: '3월 부서교제', place: '청년부실', body: '2027년 3월 6일 (토) 3월 부서교제\n은혜 나눔', people: ['김형제b', '박자매s'], photos: ['data:image/jpeg;base64,DEPT61'], eventId: 'ev61_d1' });
    await mkRec61('rec61_dept2', { type: 'dept', date: '2027-05-08', title: '5월 부서교제', place: '공원', body: '2027년 5월 8일 (토) 5월 부서교제\n다시 나눔', people: ['정형제b'], photos: ['data:image/jpeg;base64,DEPT62'], eventId: 'ev61_d3' });
    await mkRec61('rec61_dept_empty', { type: 'dept', date: '2027-06-05', title: '6월 부서교제', body: '2027년 6월 5일 (토) 6월 부서교제', people: [], photos: [], eventId: 'ev61_d4' });
    await mkRec61('rec61_dangling', { type: 'dept', date: '2027-03-09', title: '끊긴 연결 교제록', body: '2027년 3월 9일 (화) 끊긴 연결 교제록\n남은 내용', people: ['이형제b'], photos: ['data:image/jpeg;base64,GONE61'], eventId: 'ev61_gone' });
    await mkRec61('rec61_other', { type: 'dept', date: '2027-03-13', title: '다른 부서교제록', body: '다른 글', people: [], photos: [], eventId: 'ev61_dx' });
    await mkRec61('rec61_unlinked_dept', { type: 'dept', date: '2027-03-20', title: '미연동 부서교제록', body: '미연동 부서 내용', people: [], photos: [] });
    await mkRec61('rec61_unlinked_dept2', { type: 'dept', date: '2027-06-12', title: '미연동 6월 부서교제록', body: '미연동 6월 내용', people: [], photos: [] });
    await mkRec61('rec61_off', { type: 'officer', date: '2027-03-07', title: '동행부 임원교제', officerType: '동행부 임원교제', officerTypeId: 'dept_off', place: '2층 회의실', body: '임원교제 3월\n임원 나눔', people: ['김회장b'], photos: ['data:image/jpeg;base64,OFF61'], eventId: 'ev61_o1' });
    await mkRec61('rec61_unlinked_off', { type: 'officer', date: '2027-03-21', title: '미연동 임원교제록', officerType: '동행부 임원교제', officerTypeId: 'dept_off', body: '미연동 임원 내용', people: [], photos: [] });
    await mkRec61('rec61_visit', { type: 'visit', date: '2027-03-08', title: '부서심방 김성도', place: '자택', body: '부서심방 김성도\n격려의 시간', people: ['김성도'], photos: ['data:image/jpeg;base64,VIS61'], eventId: 'ev61_v1' });
    await mkRec61('rec61_unlinked_visit', { type: 'visit', date: '2027-03-22', title: '미연동 심방교제록', people: ['최성도'], body: '미연동 심방 내용', photos: [] });
    await flush(4);

    /* ---------- ⓪ 월간교제록 — 달력 일정 우선 ONLY · 연결 교제록의 순수 교제내용 · 미연동 기록 제외 ---------- */
    const md61 = F.monthlyData('2027-03');
    eq(md61.curDeptLines, ['3/6 (토) 3월 부서교제\n  은혜 나눔', '3/13 (토) 3월 다른 부서교제\n  다른 일정 내용'], '1225-74: 월간 부서교제 = 달력 일정만 · 제목 줄 + 교제 내용 아랫줄 2칸 들여쓰기');
    ok(md61.curDeptLines.every(x => x.indexOf('미연동') < 0 && x.indexOf('2027년') < 0 && x.indexOf('끊긴 연결') < 0), '1225-61: 미연동·끊긴 부서교제록은 월간 제외 · 자동 첫 줄 없음');
    eq(md61.curOfficerLines, ['3/7 (일) 임원교제 (3월)'], '1225-74: 월간 임원교제 = 달력 일정 괄호 제목만(교제내용 없음 · 미연동 기록 제외)');
    eq(md61.curVisitLines, ['3/8 (월) 부서심방 (김성도)'], '1225-74: 월간 부서심방 = 달력 일정 괄호 제목만(교제내용 없음 · 미연동 기록 제외)');
    eq([md61.curDeptCount, md61.curOfficerCount, md61.curVisitCount], [2, 1, 1], '1225-61: 월간 회수 — 부서 2 · 임원 1 · 심방 1(미연동 기록 0)');
    ok(md61.days['2027-03-20'] === undefined && md61.days['2027-03-21'] === undefined && md61.days['2027-03-22'] === undefined, '1225-61: 미연동 교제록 날짜는 월간 달력 칸에도 표시하지 않음');
    const md61j = F.monthlyData('2027-06');
    eq(md61j.curDeptLines, ['6/5 (토) 6월 부서교제\n  일정에 적은 내용'], '1225-74: 월간 부서교제 = 제목 줄 + 교제 내용 아랫줄 들여쓰기 · 미연동 6월 기록 제외');

    /* ---------- ① 공용 헬퍼: 표시·상태·교체 후보 ---------- */
    eq(F.eventLinkLine({ id: 'x', title: '3월 부서교제', start: '2027-03-06' }), '📅 3/6 (토) 3월 부서교제', '1225-61: 연결 표시 = 📅 M/D (요일) 제목');
    eq(F.eventLinkLine(null), '연결된 일정 없음 (삭제됨)', '1225-61: 끊긴 연결 표시 = 연결된 일정 없음 (삭제됨)');
    eq(F.eventLinkStateOf('ev61_gone').status, 'dangling', '1225-61: 삭제된 일정을 가리키는 eventId → dangling');
    const grp61 = F.replaceEventGroups('dept', 'ev61_d1', 'rec61_dept');
    ok(grp61.same.some(x => x.id === 'ev61_d2') && !grp61.same.some(x => x.id === 'ev61_d1'), '1225-61: 교체 후보 — 같은 분류의 다른 일정 포함 · 현재 연결 일정 제외');
    ok(!grp61.same.concat(grp61.other).some(x => x.id === 'ev61_dx'), '1225-61: 교체 후보 — 다른 교제록에 연결된 일정 제외');
    ok(grp61.other.some(x => x.id === 'ev61_ch'), '1225-61: 교체 후보 — 전체 일정 그룹에 다른 분류 일정 포함');

    const sent61 = [];
    let realFetch61 = win.fetch;
    const capStart61 = () => { sent61.length = 0; win.fetch = (u, opt) => { const m = ((opt && opt.method) || 'GET'); if (String(u).indexOf('firebaseio.com') >= 0 && m === 'PATCH') sent61.push({ p: (String(u).split('.firebaseio.com/')[1] || '').split('.json')[0], body: JSON.parse(opt.body) }); return realFetch61(u, opt); }; };
    const capStop61 = () => { win.fetch = realFetch61; };
    const closeFp61 = async () => { const b = doc.getElementById('fpClose'); if (b && b.click) b.click(); await flush(8); await new Promise(r => setTimeout(r, 20)); await flush(4); if (C._ignorePop) C._ignorePop = 0; };
    const flatKeys61 = (obj) => Object.keys(obj);

    /* ---------- ② 부서교제 포스터 — 연결 표시 · 교체(ev61_d1 → ev61_d2) ---------- */
    F.openForm('dept', 'rec61_dept'); await flush(4);
    ok(!!doc.querySelector('.fp-ov') && !!doc.getElementById('fpEventIn'), '1225-61: 부서교제 수정 → 통합 포스터 + 일정 연결 영역');
    eq(doc.getElementById('fEvCurTxt').textContent, '📅 3/6 (토) 3월 부서교제', '1225-74: 부서교제 포스터 — 연결된 일정 표시(📅 M/D (요일) 제목만 · 교제 내용 미표시)');
    ok(!!doc.getElementById('fEvReplaceBtn') && doc.getElementById('fEvReplaceBtn').textContent === '교체' && !!doc.getElementById('fEvUnlinkBtn') && doc.getElementById('fEvUnlinkBtn').textContent === '연동 해제', '1225-61: 부서교제 포스터 — 교체·연동 해제 버튼');
    has(doc.getElementById('fEvReplaceBtn').getAttribute('onclick'), 'TG.fellowship.eventLinkReplace()', '1225-61: 교체 버튼 onclick → eventLinkReplace');
    has(doc.getElementById('fEvUnlinkBtn').getAttribute('onclick'), 'TG.fellowship.eventLinkUnlink()', '1225-61: 연동 해제 버튼 onclick → eventLinkUnlink');
    ok(!doc.getElementById('fExistingEvent'), '1225-61: 연결된 상태에서는 선택 드롭다운 숨김');
    F.eventLinkReplace(); await flush(2);
    const sel61d = doc.getElementById('fExistingEvent');
    ok(!!sel61d && (sel61d.getAttribute('onchange') || '').indexOf('TG.fellowship.pickExistingEvent(this.value)') >= 0, '1225-61: 부서교제 교체 클릭 → 일정 선택 드롭다운');
    ok(Array.from(sel61d.options).some(o => o.value === '' && o.textContent === '연결 안 함'), '1225-61: 드롭다운에 「연결 안 함」 옵션');
    ok(!Array.from(sel61d.options).some(o => o.value === 'ev61_d1' && !o.disabled) && Array.from(sel61d.options).some(o => o.value === 'ev61_d1' && o.disabled && o.textContent.indexOf('현재 연결') === 0), '1225-61: 드롭다운 후보에서 현재 연결 일정 제외(현재 연결은 disabled 표시)');
    ok(Array.from(sel61d.options).some(o => o.value === 'ev61_d2'), '1225-61: 드롭다운 후보에 같은 분류 다른 일정(ev61_d2) 포함');
    ok(!Array.from(sel61d.options).some(o => o.value === 'ev61_dx'), '1225-61: 다른 교제록 연결 일정(ev61_dx)은 후보 제외');
    sel61d.value = 'ev61_d2'; F.pickExistingEvent('ev61_d2'); await flush(2);
    eq(doc.getElementById('fEvCurTxt').textContent, '📅 4/10 (토) 4월 부서교제', '1225-74: 부서교제 교체 선택 → 표시가 새 일정으로 변경(교제 내용 미표시)');
    ok(!!doc.getElementById('fEvPendingHint') && doc.getElementById('fEvPendingHint').textContent.indexOf('교체') >= 0, '1225-61: 저장하면 교체된다는 안내');
    eq(doc.getElementById('fpDate').value, '2027-04-10', '1225-61: 교체 시 날짜는 새 일정 기준으로');
    ok(!doc.getElementById('fpPlace') && !doc.getElementById('fpTitle') && !doc.getElementById('fpGrpRecord'), '1225-62: 포스터 폼에 장소·제목 입력칸·포스터 미반영 그룹 없음');
    ok(doc.getElementById('fpContent').value.indexOf('은혜 나눔') >= 0 && doc.getElementById('fpContent').value === '2027년 4월 10일 (토) 4월 부서교제\n은혜 나눔', '1225-62: 교체 시 교제 내용 첫 줄 제목은 새 일정 제목 · 본문 보존(' + doc.getElementById('fpContent').value.replace(/\n/g, '\\n') + ')');
    ok(doc.getElementById('fpNames').value.indexOf('김형제b') >= 0 && doc.getElementById('fpNames2').value.indexOf('박자매s') >= 0, '1225-61: 교체해도 참석자 100% 보존');
    capStart61();
    doc.getElementById('fpDbSave').onclick(); await flush(30); await new Promise(r => setTimeout(r, 25)); await flush(20);
    capStop61();
    const r61_dept = fb.db.together_fellowship.rec61_dept;
    eq(r61_dept.eventId, 'ev61_d2', '1225-61: 부서교제 교체 저장 → eventId = 새 일정(ev61_d2)');
    const linkD61 = sent61.filter(x => x.p === 'together_fellowship' && Object.keys(x.body).some(k => k === 'rec61_dept/eventId'));
    eq(linkD61.length, 1, '1225-61: 부서교제 교체 — together_fellowship PATCH 1회');
    eq(linkD61[0].body['rec61_dept/eventId'], 'ev61_d2', '1225-61: 부서교제 교체 PATCH = 평탄 키 rec61_dept/eventId → 새 일정 id');
    ok(flatKeys61(linkD61[0].body).every(k => k.indexOf('/') > 0 && typeof linkD61[0].body[k] === 'string'), '1225-61: 연결 PATCH 키 전부 id/field 평탄 키(중첩 없음)');
    ok(sent61.filter(x => x.p === 'together_fellowship').every(x => flatKeys61(x.body).every(k => k.indexOf('/') > 0)), '1225-61: 부서교제 저장 PATCH 전부 평탄 multi-path 키');
    const evP61a = sent61.filter(x => x.p === 'together_events');
    ok(evP61a.some(x => x.body['ev61_d1/fellowshipId'] === null), '1225-61: 옛 일정 fellowshipId 만 null 로 정리');
    ok(evP61a.some(x => x.body['ev61_d2/fellowshipId'] === 'rec61_dept'), '1225-61: 새 일정 fellowshipId = 교제록 id');
    ok(evP61a.some(x => x.body['ev61_d2/fellowshipNote'] === '은혜 나눔'), '1225-61: 교제록 교제내용 → 새 일정 fellowshipNote 평탄 PATCH');
    eq([r61_dept.title, r61_dept.date, r61_dept.place], ['4월 부서교제', '2027-04-10', '카페'], '1225-62: 부서교제 교체 저장 — 제목·장소는 새 일정 자동 사용 · 날짜 새 일정 기준');
    eq([r61_dept.body, r61_dept.people, r61_dept.photos], ['2027년 4월 10일 (토) 4월 부서교제\n은혜 나눔', ['김형제b', '박자매s'], ['data:image/jpeg;base64,DEPT61']], '1225-62: 부서교제 교체 저장 — 교제내용·참석자·사진 100% 보존');
    const evD1After61 = fb.db.together_events.ev61_d1;
    eq([evD1After61.title, evD1After61.start, evD1After61.place, evD1After61.fellowshipNote, evD1After61.note, evD1After61.checklist], ['3월 부서교제', '2027-03-06', '청년부실', '은혜 나눔', '일정 메모 원본', [{ text: '준비물', done: true }]], '1225-61: 교체 후 옛 일정 원본(제목·날짜·장소·메모·교제내용·체크리스트) 100% 보존');
    eq([fb.db.together_events.ev61_d2.title, fb.db.together_events.ev61_d2.start, fb.db.together_events.ev61_d2.place], ['4월 부서교제', '2027-04-10', '카페'], '1225-61: 교체 후 새 일정 원본 100% 보존');
    ok(!doc.querySelector('.fp-ov'), '1225-61: 부서교제 교체 저장 후 포스터 닫힘');

    /* ---------- ③ 부서교제 포스터 ↔ 일정 교제내용 양방향 · 머리말 없는 일정은 교제내용 칸 숨김 ---------- */
    E.openForm('ev61_d2'); await flush(2);
    eq([doc.querySelector('#evPrefixSeg .seg-btn.active').getAttribute('data-pkind'), doc.getElementById('evFellowshipNoteWrap').style.display], ['', 'none'], '1225-62: 머리말 없음 일정 — 교제내용 칸 숨김');
    setInputs({ evFellowshipNote: '일정에서 고친 4월 나눔' });
    capStart61(); await E.saveForm(); await flush(10); capStop61();
    eq([fb.db.together_events.ev61_d2.fellowshipNote, fb.db.together_fellowship.rec61_dept.body], ['은혜 나눔', '2027년 4월 10일 (토) 4월 부서교제\n은혜 나눔'], '1225-62: 머리말 없는 일정 — 기존 교제내용 보존 · 교제록 본문 그대로');
    eq([fb.db.together_fellowship.rec61_dept.people, fb.db.together_fellowship.rec61_dept.photos], [['김형제b', '박자매s'], ['data:image/jpeg;base64,DEPT61']], '1225-61: 일정→교제록 동기화 — people·photos 보존');
    ok(sent61.filter(x => x.p === 'together_fellowship').every(x => flatKeys61(x.body).every(k => k.indexOf('/') > 0)), '1225-61: 일정→교제록 PATCH 평탄 키');
    eq([fb.db.together_events.ev61_d2.title, fb.db.together_events.ev61_d2.start, fb.db.together_events.ev61_d2.place, fb.db.together_events.ev61_d2.note], ['4월 부서교제', '2027-04-10', '카페', ''], '1225-61: 일정 원본(제목·날짜·장소·메모) 유지');
    F.openForm('dept', 'rec61_dept'); await flush(4);
    eq(doc.getElementById('fpContent').value, '2027년 4월 10일 (토) 4월 부서교제\n은혜 나눔', '1225-62: 포스터 교제 내용 칸에 저장된 본문 그대로');
    setInputs({ fpContent: '2027년 4월 10일 (토) 4월 부서교제\n포스터에서 고친 4월 나눔' }); await flush(2);
    capStart61();
    doc.getElementById('fpDbSave').onclick(); await flush(30); await new Promise(r => setTimeout(r, 25)); await flush(20);
    capStop61();
    const evPatchD61 = sent61.filter(x => x.p === 'together_events' && Object.keys(x.body).some(k => k === 'ev61_d2/fellowshipNote'));
    eq(evPatchD61.length, 1, '1225-61: 교제록 저장 → together_events fellowshipNote PATCH 1회');
    eq(evPatchD61[0].body['ev61_d2/fellowshipNote'], '포스터에서 고친 4월 나눔', '1225-61: 교제록 순수 교제내용 → 연결 일정 fellowshipNote 자동 반영(평탄 키)');
    ok(evPatchD61.every(x => Object.keys(x.body).every(k => k === 'ev61_d2/fellowshipNote')), '1225-61: 교제내용 연동 PATCH 는 fellowshipNote 만 — 일정 title·start·place·note 안 건드림');
    eq([fb.db.together_events.ev61_d2.title, fb.db.together_events.ev61_d2.start, fb.db.together_events.ev61_d2.place, fb.db.together_events.ev61_d2.note, fb.db.together_events.ev61_d2.typeId], ['4월 부서교제', '2027-04-10', '카페', '', 'together'], '1225-61: 교제내용 연동 후 일정 원본 100% 보존');
    eq([fb.db.together_fellowship.rec61_dept.people, fb.db.together_fellowship.rec61_dept.photos], [['김형제b', '박자매s'], ['data:image/jpeg;base64,DEPT61']], '1225-61: 교제록 저장 후 people·photos 보존');
    eq(sent61.filter(x => x.p === 'together_fellowship').length, 1, '1225-61: 교제록 저장 PATCH 1회 · 양방향 무한 루프 0');

    /* ---------- ④ 부서교제 포스터 — 「연결 안 함」 선택 저장 → 기존 eventId 정상 해제 ---------- */
    F.openForm('dept', 'rec61_dept'); await flush(4);
    eq(doc.getElementById('fEvCurTxt').textContent, '📅 4/10 (토) 4월 부서교제', '1225-74: 다시 연 부서교제 — 새 연결 일정 표시(교제 내용 미표시)');
    F.eventLinkReplace(); await flush(2);
    const sel61d2 = doc.getElementById('fExistingEvent');
    sel61d2.value = ''; F.pickExistingEvent(''); await flush(2);
    eq(doc.getElementById('fEvCurTxt').textContent, '연결 안 함', '1225-61: 「연결 안 함」 선택 → 연결 안 함 표시');
    ok(!!doc.getElementById('fEvPendingHint') && doc.getElementById('fEvPendingHint').textContent.indexOf('해제') >= 0, '1225-61: 저장하면 연동이 해제된다는 안내');
    capStart61();
    doc.getElementById('fpDbSave').onclick(); await flush(30); await new Promise(r => setTimeout(r, 25)); await flush(20);
    capStop61();
    const rDeptUn = fb.db.together_fellowship.rec61_dept;
    ok(!rDeptUn.eventId, '1225-61: 「연결 안 함」 저장 → 기존 eventId 해제(제거)');
    ok(!fb.db.together_events.ev61_d2.fellowshipId, '1225-61: 해제 시 연결 일정 fellowshipId 도 null');
    const unP61 = sent61.filter(x => x.p === 'together_fellowship' && Object.prototype.hasOwnProperty.call(x.body, 'rec61_dept/eventId'));
    eq(unP61.length, 1, '1225-61: 해제 together_fellowship PATCH 1회');
    eq(unP61[0].body['rec61_dept/eventId'], null, '1225-61: 해제 PATCH 평탄 키 rec61_dept/eventId = null');
    eq([rDeptUn.body, rDeptUn.people, rDeptUn.photos], ['2027년 4월 10일 (토) 4월 부서교제\n포스터에서 고친 4월 나눔', ['김형제b', '박자매s'], ['data:image/jpeg;base64,DEPT61']], '1225-61: 해제 후에도 본문·참석자·사진 100% 보존');
    eq([fb.db.together_events.ev61_d2.title, fb.db.together_events.ev61_d2.start, fb.db.together_events.ev61_d2.fellowshipNote], ['4월 부서교제', '2027-04-10', '포스터에서 고친 4월 나눔'], '1225-61: 해제 후에도 달력 일정 원본 유지');

    /* ---------- ⑤ 부서교제 포스터 — 「연동 해제」 버튼(rec61_dept2 ↔ ev61_d3) · 일정↔교제록 양방향 ---------- */
    const beforeD2_61 = JSON.parse(JSON.stringify(fb.db.together_fellowship.rec61_dept2));
    E.openForm('ev61_d3'); await flush(2);
    setInputs({ evFellowshipNote: '일정에서 고친 5월 나눔' });
    await E.saveForm(); await flush(10);
    eq([fb.db.together_fellowship.rec61_dept2.body, fb.db.together_events.ev61_d3.fellowshipNote], ['2027년 5월 8일 (토) 5월 부서교제\n다시 나눔', '다시 나눔'], '1225-62: 머리말 없는 부서교제 일정 — 교제내용 칸 숨김 · 일정 교제내용 보존');
    eq([fb.db.together_fellowship.rec61_dept2.people, fb.db.together_fellowship.rec61_dept2.photos], [beforeD2_61.people, beforeD2_61.photos], '1225-61: 부서교제 일정→교제록 동기화 — people·photos 보존');
    F.openForm('dept', 'rec61_dept2'); await flush(4);
    eq(doc.getElementById('fEvCurTxt').textContent, '📅 5/8 (토) 5월 부서교제', '1225-74: 부서교제 연결 표시(5/8 토 · 제목만)');
    setInputs({ fpContent: '2027년 5월 8일 (토) 5월 부서교제\n포스터에서 고친 5월 나눔' }); await flush(2);
    doc.getElementById('fpDbSave').onclick(); await flush(30); await new Promise(r => setTimeout(r, 25)); await flush(20);
    eq(fb.db.together_events.ev61_d3.fellowshipNote, '포스터에서 고친 5월 나눔', '1225-61: 부서교제록 저장 → 연결 일정 fellowshipNote 자동 반영');
    F.openForm('dept', 'rec61_dept2'); await flush(4);
    capStart61();
    F.eventLinkUnlink(); await flush(2);
    eq(doc.getElementById('fEvCurTxt').textContent, '연결 안 함', '1225-61: 부서교제 「연동 해제」 버튼 → 연결 안 함 표시');
    doc.getElementById('fpDbSave').onclick(); await flush(30); await new Promise(r => setTimeout(r, 25)); await flush(20);
    capStop61();
    const rD2Un = fb.db.together_fellowship.rec61_dept2;
    ok(!rD2Un.eventId && !fb.db.together_events.ev61_d3.fellowshipId, '1225-61: 부서교제 「연동 해제」 저장 → eventId·fellowshipId 해제');
    const unP62 = sent61.filter(x => x.p === 'together_fellowship' && Object.prototype.hasOwnProperty.call(x.body, 'rec61_dept2/eventId'));
    eq(unP62.length === 1 ? unP62[0].body['rec61_dept2/eventId'] : 'none', null, '1225-61: 부서교제 해제 PATCH 평탄 키 rec61_dept2/eventId = null');
    eq([rD2Un.body, rD2Un.people, rD2Un.photos], ['2027년 5월 8일 (토) 5월 부서교제\n포스터에서 고친 5월 나눔', beforeD2_61.people, beforeD2_61.photos], '1225-61: 부서교제 해제 — 본문·참석자·사진 100% 보존');
    eq([fb.db.together_events.ev61_d3.title, fb.db.together_events.ev61_d3.start, fb.db.together_events.ev61_d3.place, fb.db.together_events.ev61_d3.note], ['5월 부서교제', '2027-05-08', '공원', ''], '1225-61: 부서교제 해제 후 일정 원본 100% 보존');

    /* ---------- ⑥ 부서교제 포스터 — 끊긴 eventId 표시·해제 (rec61_dangling) ---------- */
    F.openForm('dept', 'rec61_dangling'); await flush(4);
    eq(doc.getElementById('fEvCurTxt').textContent, '연결된 일정 없음 (삭제됨)', '1225-61: 끊긴 eventId → 「연결된 일정 없음 (삭제됨)」 표시');
    ok(!!doc.getElementById('fEvReplaceBtn') && !!doc.getElementById('fEvUnlinkBtn'), '1225-61: 끊긴 연결도 교체·연동 해제 버튼 표시');
    eq(doc.getElementById('fEventLink').getAttribute('data-status'), 'dangling', '1225-61: 끊긴 연결 data-status=dangling');
    F.eventLinkUnlink(); await flush(2);
    doc.getElementById('fpDbSave').onclick(); await flush(30); await new Promise(r => setTimeout(r, 25)); await flush(20);
    const rDang61 = fb.db.together_fellowship.rec61_dangling;
    ok(!rDang61.eventId, '1225-61: 끊긴 eventId 해제 → eventId 제거');
    eq([rDang61.body, rDang61.people, rDang61.photos], ['2027년 3월 9일 (화) 끊긴 연결 교제록\n남은 내용', ['이형제b'], ['data:image/jpeg;base64,GONE61']], '1225-61: 끊긴 연결 해제 — 본문·참석자·사진 100% 보존');

    /* ---------- ⑦ 임원교제 폼 — 연결 표시·교체(ev61_o1 → ev61_o3) · 양방향 연동 · 「연결 안 함」 저장 ---------- */
    F.openForm('officer', 'rec61_off'); await flush(4);
    eq(doc.getElementById('fEvCurTxt').textContent, '📅 3/7 (일) 임원교제 (3월)', '1225-74: 임원교제 폼 — 연결된 일정 표시(📅 M/D (요일) 괄호 제목)');
    ok(!!doc.getElementById('fEvReplaceBtn') && doc.getElementById('fEvReplaceBtn').textContent === '교체' && !!doc.getElementById('fEvUnlinkBtn') && doc.getElementById('fEvUnlinkBtn').textContent === '연동 해제', '1225-61: 임원교제 폼 — 교체·연동 해제 버튼');
    ok(!doc.getElementById('fExistingEvent'), '1225-61: 임원교제 연결 상태에서는 선택 드롭다운 숨김');
    F.eventLinkReplace(); await flush(2);
    const sel61o = doc.getElementById('fExistingEvent');
    ok(!!sel61o && Array.from(sel61o.options).some(o => o.value === 'ev61_o3'), '1225-61: 임원교제 교체 드롭다운에 다른 임원 일정(ev61_o3)');
    sel61o.value = 'ev61_o3'; F.pickExistingEvent('ev61_o3'); await flush(2);
    eq(doc.getElementById('fEvCurTxt').textContent, '📅 5/9 (일) 임원교제 (5월)', '1225-74: 임원교제 교체 선택 → 새 일정 표시(괄호 포함)');
    eq([doc.getElementById('fDate').value, doc.getElementById('fPlace').value], ['2027-05-09', '5층'], '1225-61: 임원교제 교체 — 날짜·장소 새 일정 기준');
    eq(doc.getElementById('fBody').value, '임원교제 3월\n임원 나눔', '1225-61: 임원교제 교체 — 본문 100% 보존');
    capStart61();
    await F.saveForm(); await flush(10);
    capStop61();
    const rOff61 = fb.db.together_fellowship.rec61_off;
    eq(rOff61.eventId, 'ev61_o3', '1225-61: 임원교제 교체 저장 → eventId = ev61_o3');
    const linkO61 = sent61.filter(x => x.p === 'together_fellowship' && Object.prototype.hasOwnProperty.call(x.body, 'rec61_off/eventId'));
    eq(linkO61.length === 1 ? linkO61[0].body['rec61_off/eventId'] : 'none', 'ev61_o3', '1225-61: 임원교제 교체 PATCH 평탄 키 rec61_off/eventId = ev61_o3');
    ok(!fb.db.together_events.ev61_o1.fellowshipId && fb.db.together_events.ev61_o3.fellowshipId === 'rec61_off', '1225-61: 임원교제 교체 — 옛 일정 fellowshipId null · 새 일정 fellowshipId = rec61_off');
    eq([rOff61.body, rOff61.people, rOff61.photos], ['임원교제 3월\n임원 나눔', ['김회장b'], ['data:image/jpeg;base64,OFF61']], '1225-61: 임원교제 교체 — 본문·참석자·사진 100% 보존');
    eq([fb.db.together_events.ev61_o1.title, fb.db.together_events.ev61_o1.start, fb.db.together_events.ev61_o1.place, fb.db.together_events.ev61_o1.fellowshipNote], ['임원교제 3월', '2027-03-07', '2층 회의실', '임원 나눔'], '1225-61: 임원교제 교체 후 옛 일정 원본 100% 보존');

    /* 1225-62: 임원교제 — 일정 수정은 날짜·제목·장소만 동기화, 본문·fellowshipNote 는 건드리지 않는다 */
    E.openForm('ev61_o3'); await flush(2);
    eq([doc.querySelector('#evPrefixSeg .seg-btn.active').getAttribute('data-pkind'), doc.getElementById('evFellowshipNoteWrap').style.display], ['officer', 'none'], '1225-62: 임원교제 일정 폼 — 교제내용 칸 숨김');
    setInputs({ evFellowshipNote: '일정에서 고친 임원 나눔' });
    capStart61(); await E.saveForm(); await flush(10); capStop61();
    eq([fb.db.together_fellowship.rec61_off.body, fb.db.together_events.ev61_o3.fellowshipNote], ['임원교제 3월\n임원 나눔', '오월 나눔'], '1225-62: 임원 일정 수정 — 교제록 본문·일정 fellowshipNote 보존');
    ok(!sent61.some(x => x.p === 'together_fellowship' && Object.keys(x.body).some(k => k === 'rec61_off/body')), '1225-62: 임원 일정→교제록 body PATCH 없음');
    eq([fb.db.together_fellowship.rec61_off.people, fb.db.together_fellowship.rec61_off.photos], [['김회장b'], ['data:image/jpeg;base64,OFF61']], '1225-61: 임원 일정→교제록 동기화 — people·photos 보존');
    eq([fb.db.together_events.ev61_o3.title, fb.db.together_events.ev61_o3.start, fb.db.together_events.ev61_o3.place], ['임원교제 (5월)', '2027-05-09', '5층'], '1225-74: 임원 일정 — 수정 저장 시 괄호 제목 형식 · 날짜·장소 유지');

    /* 1225-62: 임원교제록 body 수정 → 일정 fellowshipNote 를 건드리지 않는다 */
    F.openForm('officer', 'rec61_off'); await flush(2);
    setInputs({ fBody: '임원교제 5월\n교제록에서 고친 임원 나눔' });
    capStart61(); await F.saveForm(); await flush(10); capStop61();
    ok(!sent61.some(x => x.p === 'together_events' && Object.prototype.hasOwnProperty.call(x.body, 'ev61_o3/fellowshipNote')), '1225-62: 임원교제록 저장 → 일정 fellowshipNote PATCH 없음');
    eq(fb.db.together_events.ev61_o3.fellowshipNote, '오월 나눔', '1225-62: 임원교제록 저장 후 일정 fellowshipNote 그대로');
    eq(fb.db.together_fellowship.rec61_off.body, '임원교제 5월\n교제록에서 고친 임원 나눔', '1225-62: 임원교제록 저장 본문 반영');
    eq([fb.db.together_events.ev61_o3.title, fb.db.together_events.ev61_o3.start, fb.db.together_events.ev61_o3.place, fb.db.together_events.ev61_o3.note, fb.db.together_events.ev61_o3.typeId], ['임원교제 (5월)', '2027-05-09', '5층', '', 'together'], '1225-74: 임원교제 연동 후 일정 보존(괄호 제목 형식)');
    eq([fb.db.together_fellowship.rec61_off.people, fb.db.together_fellowship.rec61_off.photos], [['김회장b'], ['data:image/jpeg;base64,OFF61']], '1225-61: 임원교제록 저장 후 people·photos 보존');
    eq(sent61.filter(x => x.p === 'together_fellowship').length, 1, '1225-61: 임원교제록 저장 PATCH 1회');

    /* 임원교제 — 「연결 안 함」 선택 저장 → 기존 eventId 해제 */
    F.openForm('officer', 'rec61_off'); await flush(2);
    F.eventLinkReplace(); await flush(2);
    doc.getElementById('fExistingEvent').value = ''; F.pickExistingEvent(''); await flush(2);
    eq(doc.getElementById('fEvCurTxt').textContent, '연결 안 함', '1225-61: 임원교제 「연결 안 함」 선택 → 연결 안 함 표시');
    capStart61(); await F.saveForm(); await flush(10); capStop61();
    ok(!fb.db.together_fellowship.rec61_off.eventId && !fb.db.together_events.ev61_o3.fellowshipId, '1225-61: 임원교제 「연결 안 함」 저장 → eventId·fellowshipId 해제');
    const unO61 = sent61.filter(x => x.p === 'together_fellowship' && Object.prototype.hasOwnProperty.call(x.body, 'rec61_off/eventId'));
    eq(unO61.length === 1 ? unO61[0].body['rec61_off/eventId'] : 'none', null, '1225-61: 임원교제 해제 PATCH 평탄 키 rec61_off/eventId = null');
    eq([fb.db.together_fellowship.rec61_off.body, fb.db.together_fellowship.rec61_off.people, fb.db.together_fellowship.rec61_off.photos], ['임원교제 5월\n교제록에서 고친 임원 나눔', ['김회장b'], ['data:image/jpeg;base64,OFF61']], '1225-61: 임원교제 해제 — 본문·참석자·사진 100% 보존');

    /* ---------- ⑧ 심방교제 폼 — 교체(ev61_v1 → ev61_v3) · 양방향 연동 · 「연동 해제」 버튼 · 끊긴 연결 ---------- */
    F.openForm('visit', 'rec61_visit'); await flush(4);
    eq(doc.getElementById('fEvCurTxt').textContent, '📅 3/8 (월) 부서심방 (김성도)', '1225-74: 심방교제 폼 — 연결된 일정 표시(괄호 제목)');
    ok(!!doc.getElementById('fEvReplaceBtn') && !!doc.getElementById('fEvUnlinkBtn'), '1225-61: 심방교제 폼 — 교체·연동 해제 버튼');
    F.eventLinkReplace(); await flush(2);
    const sel61v = doc.getElementById('fExistingEvent');
    ok(!!sel61v && Array.from(sel61v.options).some(o => o.value === 'ev61_v3'), '1225-61: 심방교제 교체 드롭다운에 다른 심방 일정(ev61_v3)');
    sel61v.value = 'ev61_v3'; F.pickExistingEvent('ev61_v3'); await flush(2);
    eq(doc.getElementById('fEvCurTxt').textContent, '📅 5/10 (월) 부서심방 (이성도)', '1225-74: 심방교제 교체 선택 → 새 일정 표시(괄호 제목)');
    eq([doc.getElementById('fDate').value, doc.getElementById('fPlace').value], ['2027-05-10', '식당'], '1225-61: 심방교제 교체 — 날짜·장소 새 일정 기준');
    eq([doc.getElementById('fTitle').value, doc.getElementById('fBody').value], ['부서심방 김성도', '부서심방 김성도\n격려의 시간'], '1225-61: 심방교제 교체 — 제목·본문 100% 보존');
    capStart61(); await F.saveForm(); await flush(10); capStop61();
    const rVis61 = fb.db.together_fellowship.rec61_visit;
    eq(rVis61.eventId, 'ev61_v3', '1225-61: 심방교제 교체 저장 → eventId = ev61_v3');
    ok(!fb.db.together_events.ev61_v1.fellowshipId && fb.db.together_events.ev61_v3.fellowshipId === 'rec61_visit', '1225-61: 심방교제 교체 — 옛 일정 fellowshipId null · 새 일정 fellowshipId = rec61_visit');
    eq([rVis61.body, rVis61.people, rVis61.photos], ['부서심방 김성도\n격려의 시간', ['김성도'], ['data:image/jpeg;base64,VIS61']], '1225-61: 심방교제 교체 — 본문·참석자·사진 100% 보존');
    eq([fb.db.together_events.ev61_v1.title, fb.db.together_events.ev61_v1.start, fb.db.together_events.ev61_v1.place, fb.db.together_events.ev61_v1.fellowshipNote], ['부서심방 김성도', '2027-03-08', '자택', '격려의 시간'], '1225-61: 심방교제 교체 후 옛 일정 원본 100% 보존');

    /* 1225-62: 심방 — 일정 수정은 날짜·제목·장소만 동기화, 본문·fellowshipNote 는 건드리지 않는다 */
    E.openForm('ev61_v3'); await flush(2);
    eq([doc.querySelector('#evPrefixSeg .seg-btn.active').getAttribute('data-pkind'), doc.getElementById('evFellowshipNoteWrap').style.display], ['visit', 'none'], '1225-62: 부서심방 일정 폼 — 교제내용 칸 숨김');
    setInputs({ evFellowshipNote: '일정에서 고친 심방 격려' });
    capStart61(); await E.saveForm(); await flush(10); capStop61();
    eq([fb.db.together_fellowship.rec61_visit.body, fb.db.together_events.ev61_v3.fellowshipNote], ['부서심방 김성도\n격려의 시간', '새 심방 나눔'], '1225-62: 심방 일정 수정 — 교제록 본문·일정 fellowshipNote 보존');
    ok(!sent61.some(x => x.p === 'together_fellowship' && Object.keys(x.body).some(k => k === 'rec61_visit/body')), '1225-62: 심방 일정→교제록 body PATCH 없음');
    eq([fb.db.together_fellowship.rec61_visit.people, fb.db.together_fellowship.rec61_visit.photos], [['김성도'], ['data:image/jpeg;base64,VIS61']], '1225-61: 심방 일정→교제록 동기화 — people·photos 보존');

    /* 1225-62: 심방교제록 body 수정 → 일정 fellowshipNote 를 건드리지 않는다 */
    F.openForm('visit', 'rec61_visit'); await flush(2);
    setInputs({ fBody: '부서심방 이성도\n교제록에서 고친 심방 격려' });
    capStart61(); await F.saveForm(); await flush(10); capStop61();
    ok(!sent61.some(x => x.p === 'together_events' && Object.prototype.hasOwnProperty.call(x.body, 'ev61_v3/fellowshipNote')), '1225-62: 심방교제록 저장 → 일정 fellowshipNote PATCH 없음');
    eq(fb.db.together_events.ev61_v3.fellowshipNote, '새 심방 나눔', '1225-62: 심방교제록 저장 후 일정 fellowshipNote 그대로');
    eq(fb.db.together_fellowship.rec61_visit.body, '부서심방 이성도\n교제록에서 고친 심방 격려', '1225-62: 심방교제록 저장 본문 반영');
    eq([fb.db.together_events.ev61_v3.title, fb.db.together_events.ev61_v3.start, fb.db.together_events.ev61_v3.place, fb.db.together_events.ev61_v3.note, fb.db.together_events.ev61_v3.typeId], ['부서심방 (이성도)', '2027-05-10', '식당', '', 'together'], '1225-74: 심방교제 연동 후 일정 보존(괄호 제목 형식)');
    eq([fb.db.together_fellowship.rec61_visit.people, fb.db.together_fellowship.rec61_visit.photos], [['김성도'], ['data:image/jpeg;base64,VIS61']], '1225-61: 심방교제록 저장 후 people·photos 보존');
    eq(sent61.filter(x => x.p === 'together_fellowship').length, 1, '1225-61: 심방교제록 저장 PATCH 1회');

    /* 심방 — 「연동 해제」 버튼 저장 → eventId 해제 */
    F.openForm('visit', 'rec61_visit'); await flush(2);
    capStart61();
    F.eventLinkUnlink(); await flush(2);
    eq(doc.getElementById('fEvCurTxt').textContent, '연결 안 함', '1225-61: 심방교제 「연동 해제」 버튼 → 연결 안 함 표시');
    await F.saveForm(); await flush(10);
    capStop61();
    ok(!fb.db.together_fellowship.rec61_visit.eventId && !fb.db.together_events.ev61_v3.fellowshipId, '1225-61: 심방교제 「연동 해제」 저장 → eventId·fellowshipId 해제');
    const unV61 = sent61.filter(x => x.p === 'together_fellowship' && Object.prototype.hasOwnProperty.call(x.body, 'rec61_visit/eventId'));
    eq(unV61.length === 1 ? unV61[0].body['rec61_visit/eventId'] : 'none', null, '1225-61: 심방교제 해제 PATCH 평탄 키 rec61_visit/eventId = null');
    eq([fb.db.together_fellowship.rec61_visit.body, fb.db.together_fellowship.rec61_visit.people, fb.db.together_fellowship.rec61_visit.photos], ['부서심방 이성도\n교제록에서 고친 심방 격려', ['김성도'], ['data:image/jpeg;base64,VIS61']], '1225-61: 심방교제 해제 — 본문·참석자·사진 100% 보존');

    /* 심방 — 끊긴 eventId 표시·해제 */
    await mkRec61('rec61_visit_dang', { type: 'visit', date: '2027-05-11', title: '끊긴 심방교제록', body: '끊긴 심방 본문', people: ['최성도'], photos: [], eventId: 'ev61_gone_v' }); await flush(4);
    F.openForm('visit', 'rec61_visit_dang'); await flush(2);
    eq(doc.getElementById('fEvCurTxt').textContent, '연결된 일정 없음 (삭제됨)', '1225-61: 심방교제 끊긴 eventId → 「연결된 일정 없음 (삭제됨)」 표시');
    F.eventLinkUnlink(); await flush(2);
    await F.saveForm(); await flush(10);
    ok(!fb.db.together_fellowship.rec61_visit_dang.eventId && fb.db.together_fellowship.rec61_visit_dang.body === '끊긴 심방 본문', '1225-61: 심방교제 끊긴 연결 해제 — eventId 제거 · 본문 보존');

    /* ---------- 정리: 스냅샷 복원 ---------- */
    capStop61();
    realFetch61 = win.fetch;
    win.fetch = realFetch61;
    fb.db.together_events = JSON.parse(JSON.stringify(snap61.events));
    fb.db.together_fellowship = JSON.parse(JSON.stringify(snap61.fellowship));
    fb.db.together_meta = JSON.parse(JSON.stringify(snap61.meta));
    C.data.together_events = JSON.parse(JSON.stringify(snap61.events));
    C.data.together_fellowship = JSON.parse(JSON.stringify(snap61.fellowship));
    C.data.together_meta = JSON.parse(JSON.stringify(snap61.meta));
    E.state = { q: '', typeId: 'all', typeIds: [], cal: false, ym: '' };
    E.form = null; E.day = null;
    F.state = { events: { q: '', from: '', to: '' }, monthly: { q: '', from: '', to: '' }, officer: { q: '', from: '', to: '', kind: '' }, visit: { q: '', from: '', to: '' }, dept: { q: '', from: '', to: '' } };
    F.open = {}; F.form = null; F._syncPick = null; F._posterLink = null;
    try { for (let i = win.localStorage.length - 1; i >= 0; i--) { const k = win.localStorage.key(i); if (k && k.indexOf('together_fellowship_draft_') === 0) win.localStorage.removeItem(k); } } catch (err) {}
    C.ui.tab = 'home'; C.ui.fellowshipType = 'events';
    C.closeModal(); if (C._layers) C._layers = [];
    await flush(8);
  }

  /* ============ 30.18. 1225-62: 포스터 미반영 정리 · 순번 1번 통일 · 회비 저장 고속화+고아 정리 · 월간 달력 일정만 · 부서교제만 내용 연동 · 일정 교제내용 부서교제 전용 ============ */
  console.log('30.18) 1225-62 포스터 정리·순번 통일·회비 고속 저장·월간 달력 전용·부서교제만 내용 연동');
  {
    const Acc = C.accounting;
    const E = C.events;
    const idx62 = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
    const sw62 = fs.readFileSync(path.join(ROOT, 'sw.js'), 'utf8');
    const core62 = fs.readFileSync(path.join(ROOT, 'core.js'), 'utf8');
    const fel62 = fs.readFileSync(path.join(ROOT, 'fellowship.js'), 'utf8');
    const pos62 = fs.readFileSync(path.join(ROOT, 'fellowship-poster.js'), 'utf8');
    const acc62 = fs.readFileSync(path.join(ROOT, 'accounting.js'), 'utf8');
    const ev62 = fs.readFileSync(path.join(ROOT, 'events.js'), 'utf8');
    has(idx62, 'styles.css?v=1225-80', '1225-62: index.html styles.css?v=1225-80');
    has(idx62, 'fellowship-poster.js?v=1225-80', '1225-62: index.html fellowship-poster.js?v=1225-80');
    has(idx62, 'fellowship.js?v=1225-80', '1225-62: index.html fellowship.js?v=1225-80');
    has(idx62, 'accounting.js?v=1225-80', '1225-62: index.html accounting.js?v=1225-80');
    has(sw62, "var CACHE = 'together-v1225-80'", '1225-62: sw.js CACHE together-v1225-80');
    eq(C.VERSION, '1225-80', '1225-62: core VERSION 1225-62');
    has(core62, "C.VERSION = '1225-80';", '1225-62: core.js VERSION');
    ok(pos62.indexOf('포스터 미반영') < 0 && pos62.indexOf('fpTitle') < 0 && pos62.indexOf('fpPlace') < 0 && pos62.indexOf('fAlsoEvent') < 0 && pos62.indexOf('fpGrpRecord') < 0, '1225-62: 포스터 폼 소스 — 제목·장소·포스터 미반영 섹션·일정도 함께 등록 제거');
    has(fel62, 'F.linkedRecordForEvent = function', '1225-62: 연결 교제록 헬퍼 정의는 유지(다른 기능 공용)');
    ok(acc62.indexOf("C.db.patch('together_accounting/duesPaid/' + year, duesPatch)") >= 0 && acc62.indexOf('await C.db.set(ops[i].path') < 0 && acc62.indexOf('await C.db.del(ops[i].path') < 0, '1225-62: saveDuesEdit — 순차 set/del 제거 · duesPaid/<year> 평탄 multi-path PATCH 1방');
    ok(acc62.indexOf("C.db.patch('together_accounting', flat)") >= 0 && acc62.indexOf('고아 정리') >= 0, '1225-62: syncDuesIncome — 평탄 multi-path PATCH 1방 + 고아 레코드 자동 정리');
    ok(ev62.indexOf('id="evFellowshipNoteWrap"') >= 0 && ev62.indexOf("kind === 'dept'") >= 0, '1225-62: events.js — 교제내용 칸 래퍼 · 부서교제일 때만 표시');
    has(fel62, 'F.fmDeptLine = function (it)', '1225-74: F.fmDeptLine — 월간 부서교제 줄: 제목 + 교제 내용 아랫줄 2칸 들여쓰기');
    has(fel62, "return '  ' + s;", '1225-74: F.fmDeptLine — 줄마다 앞칸 2칸 들여쓰기');

    /* ---------- 격리 스냅샷 ---------- */
    if (!C.auth.me() || C.auth.me().id !== 'choe') { try { Auth._doLogout(); } catch (err) {} await Auth.login('choe', '5678', true); }
    const me62 = C.auth.me();
    const snap62 = {
      events: JSON.parse(JSON.stringify(fb.db.together_events || {})),
      fellowship: JSON.parse(JSON.stringify(fb.db.together_fellowship || {})),
      members: JSON.parse(JSON.stringify(fb.db.together_members || {})),
      accounting: JSON.parse(JSON.stringify(fb.db.together_accounting || {})),
      meta: JSON.parse(JSON.stringify(fb.db.together_meta || {}))
    };
    const restore62 = () => {
      ['together_events', 'together_fellowship', 'together_members', 'together_accounting', 'together_meta'].forEach((k, i) => {
        const src = [snap62.events, snap62.fellowship, snap62.members, snap62.accounting, snap62.meta][i];
        fb.db[k] = JSON.parse(JSON.stringify(src));
        C.data[k] = JSON.parse(JSON.stringify(src));
      });
    };
    const realFetch62 = win.fetch;
    const types62 = [
      { id: 'church', name: '교회', color: '#2563eb', bg: '#dbeafe' },
      { id: 'youth', name: '청년회', color: '#16a34a', bg: '#dcfce7' },
      { id: 'together', name: '동행부', color: '#7c3aed', bg: '#ede9fe' },
      { id: 'nation', name: '전국', color: '#d97706', bg: '#fef3c7' }
    ];
    const fmt62 = (ymd, title) => { const p = ymd.split('-').map(Number); return p[0] + '년 ' + p[1] + '월 ' + p[2] + '일 (' + '일월화수목금토'[new Date(p[0], p[1] - 1, p[2]).getDay()] + ') ' + title; };
    const closeFp62 = async () => { const b = doc.getElementById('fpClose'); if (b && b.click) b.click(); await flush(8); await new Promise(r => setTimeout(r, 20)); await flush(4); if (C._ignorePop) C._ignorePop = 0; };
    const patchCap62 = () => { const arr = []; const start = win.fetch; win.fetch = (u, opt) => { const m = ((opt && opt.method) || 'GET'); const us = String(u); if (us.indexOf('firebaseio.com') >= 0 && m !== 'GET') arr.push({ m: m, p: (us.split('.firebaseio.com/')[1] || '').split('.json')[0], body: opt && opt.body ? JSON.parse(opt.body) : null }); return start(u, opt); }; return { arr: arr, stop: () => { win.fetch = start; } }; };
    try {
      await C.db.set('together_events', { _types: JSON.parse(JSON.stringify(types62)) });
      await C.db.set('together_fellowship', {});
      await C.db.set('together_members', {
        m62_a: { name: '김가', gender: 'b', role: '', active: true, order: 1, duesType: 'worker' },
        m62_b: { name: '김나', gender: 's', role: '', active: true, order: 2, duesType: 'worker', duesTypeHistory: [{ type: 'worker', effectiveDate: '2026-01-01' }, { type: 'nonworker', effectiveDate: '2026-03-01' }] },
        m62_c: { name: '김다', gender: 'b', role: '', active: true, order: 3, duesType: 'worker' }
      });
      await C.db.set('together_accounting', {});
      E.state = { q: '', typeId: 'all', typeIds: [], cal: false, ym: '' };
      E.form = null; E.day = null;
      F.state = { events: { q: '', from: '', to: '' }, monthly: { q: '', from: '', to: '' }, officer: { q: '', from: '', to: '', kind: '' }, visit: { q: '', from: '', to: '' }, dept: { q: '', from: '', to: '' } };
      F.open = {}; F.form = null; F._posterLink = null;
      await flush(2);

      /* ---------- ① 부서교제 포스터 폼 — 미반영 박스 제거 · 연결 일정 제목·장소 자동 ---------- */
      await C.db.set('together_events/ev62_d1', { title: '3월 부서교제', typeId: 'together', start: '2027-03-06', end: '', time: '', place: '청년부실', note: '', fellowshipNote: '은혜 나눔', checklist: [], author: '최성영', authorKey: me62.key, createdAt: 1, fellowshipId: 'rec62_dept' });
      await C.db.set('together_events/ev62_d2', { title: '4월 부서교제', typeId: 'together', start: '2027-04-10', end: '', time: '', place: '카페', note: '', fellowshipNote: '새 나눔', checklist: [], author: '최성영', authorKey: me62.key, createdAt: 2 });
      await C.db.set('together_fellowship/rec62_dept', { type: 'dept', date: '2027-03-06', title: '옛 제목', place: '옛 장소', body: fmt62('2027-03-06', '3월 부서교제') + '\n은혜 나눔', people: ['김형제b'], photos: [], author: '최성영', authorKey: me62.key, createdAt: 1, eventId: 'ev62_d1' });
      await flush(4);
      C.ui.tab = 'fellowship'; C.ui.fellowshipType = 'dept';
      await openNew63('dept'); await flush(4);
      ok(!!doc.querySelector('.fp-ov') && !doc.getElementById('fpTitle') && !doc.getElementById('fpPlace') && !doc.getElementById('fpGrpRecord') && !doc.getElementById('fpOffBox'), '1225-62: 빈 부서교제 포스터 — 제목·장소·포스터 미반영 박스 없음');
      ok(doc.querySelector('.fp-form').textContent.indexOf('포스터 미반영') < 0 && doc.querySelector('.fp-form').textContent.indexOf('교제록에만 저장') < 0, '1225-62: 폼에 「포스터 미반영」「교제록에만 저장」 문구 없음');
      ok(!!doc.getElementById('fpEventBox') && !doc.getElementById('fExistingEvent') && !doc.getElementById('fAlsoEvent') && !doc.getElementById('fEventType'), '1225-63: 새 부서교제 — 연결된 일정 한 줄만 표시(드롭다운·일정도 함께 등록·일정 종류 없음)');
      setInputs({ fpDate: '2027-03-20', fpOrg: '동행부', fpContent: '새 부서교제 내용' });
      doc.getElementById('fpDbSave').onclick(); await flush(30); await new Promise(r => setTimeout(r, 20)); await flush(20);
      const recNew62 = Object.entries(fb.db.together_fellowship).find(([, v]) => v.type === 'dept' && v.date === '2027-03-20');
      ok(!!recNew62 && recNew62[1].title === '동행부 부서별교제' && recNew62[1].place === '' && !!recNew62[1].eventId, '1225-63: 새 부서교제 저장 — 연결 일정(eventId) 필수 · 제목 없는 일정은 기본 제목 「동행부 부서별교제」');

      F.openForm('dept', 'rec62_dept'); await flush(4);
      ok(!!doc.getElementById('fpEventIn') && !!doc.getElementById('fEvCurTxt') && doc.getElementById('fEvCurTxt').textContent === '📅 3/6 (토) 3월 부서교제', '1225-74: 연결된 포스터 — 연동된 일정 한 줄만 표시(제목만 · 교제 내용 미표시)');
      ok(!!doc.getElementById('fEvReplaceBtn') && doc.getElementById('fEvReplaceBtn').textContent === '교체' && !!doc.getElementById('fEvUnlinkBtn') && doc.getElementById('fEvUnlinkBtn').textContent === '연동 해제', '1225-62: 연결 한 줄에 교체·연동 해제 버튼');
      ok(!doc.getElementById('fExistingEvent') && !doc.getElementById('fAlsoEvent') && !doc.getElementById('fEventType') && !doc.getElementById('fpTitle') && !doc.getElementById('fpPlace'), '1225-62: 연결된 포스터 — 드롭다운·일정도 함께 등록·제목·장소 입력칸 없음');
      doc.getElementById('fpDbSave').onclick(); await flush(30); await new Promise(r => setTimeout(r, 20)); await flush(20);
      const saved62a = fb.db.together_fellowship.rec62_dept;
      eq([saved62a.title, saved62a.place, saved62a.eventId], ['3월 부서교제', '청년부실', 'ev62_d1'], '1225-62: 저장 — 연결된 일정 제목·장소 자동 사용(기존 옛 제목·옛 장소 덮어씀)');

      F.openForm('dept', 'rec62_dept'); await flush(4);
      F.eventLinkReplace(); await flush(2);
      const sel62 = doc.getElementById('fExistingEvent');
      ok(!!sel62 && Array.from(sel62.options).some(o => o.value === 'ev62_d2'), '1225-62: 교체 클릭 → 교체 후보 드롭다운(ev62_d2)');
      sel62.value = 'ev62_d2'; F.pickExistingEvent('ev62_d2'); await flush(2);
      eq(doc.getElementById('fEvCurTxt').textContent, '📅 4/10 (토) 4월 부서교제', '1225-74: 교체 선택 → 표시가 새 일정으로(교제 내용 미표시)');
      eq(doc.getElementById('fpDate').value, '2027-04-10', '1225-62: 교체 시 날짜 새 일정 기준');
      doc.getElementById('fpDbSave').onclick(); await flush(30); await new Promise(r => setTimeout(r, 20)); await flush(20);
      const saved62b = fb.db.together_fellowship.rec62_dept;
      eq([saved62b.title, saved62b.place, saved62b.eventId], ['4월 부서교제', '카페', 'ev62_d2'], '1225-62: 교체 저장 — 새 일정 제목·장소 자동 사용 · eventId ev62_d2');
      ok(!fb.db.together_events.ev62_d1.fellowshipId && fb.db.together_events.ev62_d2.fellowshipId === 'rec62_dept', '1225-62: 교체 시 옛 일정 fellowshipId 정리 · 새 일정 연결');

      F.openForm('dept', 'rec62_dept'); await flush(4);
      F.eventLinkUnlink(); await flush(2);
      eq(doc.getElementById('fEvCurTxt').textContent, '연결 안 함', '1225-62: 연동 해제 버튼 → 연결 안 함 표시');
      doc.getElementById('fpDbSave').onclick(); await flush(30); await new Promise(r => setTimeout(r, 20)); await flush(20);
      const saved62c = fb.db.together_fellowship.rec62_dept;
      ok(!saved62c.eventId && !fb.db.together_events.ev62_d2.fellowshipId && saved62c.title === '동행부 부서별교제', '1225-62: 연동 해제 저장 — eventId 해제 · 미연결 기본 제목 「동행부 부서별교제」');
      F.openForm('dept', 'rec62_dept'); await flush(4);
      ok(!doc.getElementById('fpEventBox') && !doc.getElementById('fpEventIn'), '1225-62: 미연결 교제록 포스터 — 일정 연결 줄 자체 표시 안 함');
      await closeFp62();

      /* ---------- ② 교제록 순번 표기 1번 통일 (임원·심방) · 심방 복사 한글 서수 유지 ---------- */
      await C.db.set('together_fellowship/o62_1', { type: 'officer', date: '2027-01-02', title: '동행부 임원교제', officerType: '동행부 임원교제', officerTypeId: 'dept_off', body: 'a', people: [], photos: [], author: '최성영', authorKey: me62.key, createdAt: 2 });
      await C.db.set('together_fellowship/o62_2', { type: 'officer', date: '2027-01-01', title: '동행부 임원교제', officerType: '동행부 임원교제', officerTypeId: 'dept_off', body: 'b', people: [], photos: [], author: '최성영', authorKey: me62.key, createdAt: 3 });
      await C.db.set('together_fellowship/o62_3', { type: 'officer', date: '2027-01-03', title: '동행부 임원교제', officerType: '동행부 임원교제', officerTypeId: 'dept_off', body: 'c', people: [], photos: [], author: '최성영', authorKey: me62.key, createdAt: 1 });
      await C.db.set('together_fellowship/v62_1', { type: 'visit', date: '2027-02-02', title: '이성도', people: [], body: 'x', author: '최성영', authorKey: me62.key, createdAt: 5 });
      await C.db.set('together_fellowship/v62_2', { type: 'visit', date: '2027-02-01', title: '김성도', people: [], body: 'y', author: '최성영', authorKey: me62.key, createdAt: 9 });
      await C.db.set('together_fellowship/d62_1', { type: 'dept', date: '2027-01-04', title: '1월 부서교제', body: 'z', people: [], photos: [], author: '최성영', authorKey: me62.key, createdAt: 1 });
      await flush(4);
      const html62o = F.listHtml('officer');
      ok(html62o.indexOf('id="fOffNo_o62_2">1번</span>') >= 0 && html62o.indexOf('id="fOffNo_o62_1">2번</span>') >= 0 && html62o.indexOf('id="fOffNo_o62_3">3번</span>') >= 0 && html62o.indexOf('>#') < 0, '1225-62: 임원교제 카드 — 유형별 날짜순 「1번, 2번, 3번」 (# 표기 제거)');
      const html62v = F.listHtml('visit');
      ok(html62v.indexOf('id="fVisitNo_v62_2">1번</span> 김성도') >= 0 && html62v.indexOf('id="fVisitNo_v62_1">2번</span> 이성도') >= 0, '1225-62: 심방교제 카드 — 날짜순 「1번, 2번」(부서교제와 같은 배지)');
      const html62d = F.listHtml('dept');
      ok(html62d.indexOf('<span class="entry-no">1번</span> 1월 부서교제') >= 0, '1225-62: 부서교제 카드 순번 1번 유지');
      eq([F.visitCopyText(C.data.together_fellowship.v62_2, F.visitNumberMap().v62_2).split('\n')[0], F.visitCopyText(C.data.together_fellowship.v62_1, F.visitNumberMap().v62_1).split('\n')[0]], ['첫번째 심방 김성도', '두번째 심방 이성도'], '1225-62: 심방 밴드 복사 한글 서수(첫번째 심방…) 그대로 유지 · 카드 번호와 같은 날짜순');
      eq(F.korOrdinal(1), '첫번째', '1225-62: 한글 서수 1 = 첫번째 유지');

      /* ---------- ③ 회비 납입 현황 — 다중 체크 저장 = 평탄 PATCH 2방 (duesPaid 1 + 수입 1) · 고아 자동 정리 ---------- */
      C.ui.tab = 'accounting'; C.ui.accView = 'dues';
      Acc.state.month = '2026-12'; Acc.state.duesYear = 2026; Acc.duesEdit = null;
      await C.db.set('together_accounting/duesPaid/2026/m62_c/1', { paid: true, paidYm: '2026-12', amount: 10000, type: 'worker', paidAt: 1 });
      await C.db.set('together_accounting/duesPaid/2026/m62_c/2', { paid: true, paidYm: '2026-12', amount: 10000, type: 'worker', paidAt: 1 });
      await C.db.set('together_accounting/ai62_c', { id: 'ai62_c', type: 'income', date: '2026-12-01', ledgerYm: '2026-12', title: '이전 제목', amount: 20000, memo: '회비 납입 현황 자동 연동', authorKey: me62.key, authorName: '최성영', source: 'dues', duesRef: { year: '2026', memberId: 'm62_c', paidYm: '2026-12' }, createdAt: 1, updatedAt: 1 });
      await C.db.set('together_accounting/ai62_orphan', { id: 'ai62_orphan', type: 'income', date: '2025-03-01', ledgerYm: '2025-03', title: '2025 고아 회비', amount: 10000, memo: '회비 납입 현황 자동 연동', source: 'dues', duesRef: { year: '2025', memberId: 'm62_a', paidYm: '2025-03' }, createdAt: 2, updatedAt: 2 });
      await C.db.set('together_accounting/ai62_orphan2', { id: 'ai62_orphan2', type: 'income', date: '2026-11-01', ledgerYm: '2026-11', title: '2026 고아 회비', amount: 10000, memo: '회비 납입 현황 자동 연동', source: 'dues', duesRef: { year: '2026', memberId: 'm62_b', paidYm: '2026-11' }, createdAt: 3, updatedAt: 3 });
      await C.db.set('together_accounting/inc62_manual', { id: 'inc62_manual', type: 'income', date: '2026-12-05', ledgerYm: '2026-12', title: '수동 헌금', amount: 5000, memo: '', source: '', createdAt: 4 });
      await flush(4);
      Acc.startDuesEdit(); await flush(2);
      [1, 2, 3, 4, 5, 6, 7, 8].forEach(mo => Acc.toggleDuesCell('m62_a', mo));
      [1, 2, 3, 4].forEach(mo => Acc.toggleDuesCell('m62_b', mo));
      Acc.toggleDuesCell('m62_c', 2); /* 기존 체크 취소 */
      const cap62a = patchCap62();
      await Acc.saveDuesEdit(); await flush(40); await new Promise(r => setTimeout(r, 20)); await flush(20);
      cap62a.stop();
      const w62a = cap62a.arr;
      eq(w62a.map(x => x.m + ' ' + x.p), ['PATCH together_accounting/duesPaid/2026', 'PATCH together_accounting'], '1225-62: 회비 저장 — duesPaid 평탄 PATCH 1방 + 수입 평탄 PATCH 1방(총 2회 · 순차 set/del 0)');
      const dp62 = w62a[0].body;
      eq(Object.keys(dp62).length, 13, '1225-62: duesPaid PATCH — 12칸 추가 + 1칸 취소 = 13개 키 한 번에');
      ok(Object.keys(dp62).every(k => /^m62_[abc]\/\d+$/.test(k)), '1225-62: duesPaid PATCH 키 = mid/mo 평탄 키만');
      eq([dp62['m62_a/1'].paid, dp62['m62_a/1'].paidYm, dp62['m62_a/1'].amount, dp62['m62_a/1'].type, dp62['m62_a/8'].amount, dp62['m62_c/2']], [true, '2026-12', 10000, 'worker', 10000, null], '1225-62: duesPaid PATCH — 추가 값(단가·paidYm·paid) · 취소는 null');
      eq([dp62['m62_b/1'].amount, dp62['m62_b/1'].type, dp62['m62_b/3'].amount, dp62['m62_b/3'].type], [10000, 'worker', 5000, 'nonworker'], '1225-62: 전환일 이력 단가 유지 — m62_b 1·2월 청년(worker) 10,000 · 3·4월 대학생(nonworker) 5,000');
      const sp62 = w62a[1].body;
      ok(Object.keys(sp62).every(k => k.indexOf('/') > 0 || sp62[k] === null), '1225-62: 수입 PATCH 키 전부 id/field 평탄 키 · 삭제는 id: null');
      const duesNow62 = Object.entries(fb.db.together_accounting).filter(([, v]) => v && v.source === 'dues');
      eq(duesNow62.length, 3, '1225-62: 자동 회비 수입 3건(m62_a 새로 · m62_b 새로 · m62_c 갱신) · 고아 2건 삭제');
      const aInc62 = duesNow62.find(([, v]) => v.duesRef && v.duesRef.memberId === 'm62_a');
      eq([aInc62[1].title, aInc62[1].amount, aInc62[1].date, aInc62[1].ledgerYm, aInc62[1].duesRef], ['김가b 1-8월 회비 납입', 80000, '2026-12-01', '2026-12', { year: '2026', memberId: 'm62_a', paidYm: '2026-12' }], '1225-62: m62_a 자동 수입 — 1-8월 · 80,000원 · duesRef 동일');
      const bInc62 = duesNow62.find(([, v]) => v.duesRef && v.duesRef.memberId === 'm62_b');
      eq([bInc62[1].title, bInc62[1].amount], ['김나s 1-4월 회비 납입', 30000], '1225-62: m62_b 자동 수입 — 1-2월 청년 + 3-4월 대학생 = 30,000원');
      eq([fb.db.together_accounting.ai62_c.id, fb.db.together_accounting.ai62_c.title, fb.db.together_accounting.ai62_c.amount], ['ai62_c', '김다b 1월 회비 납입', 10000], '1225-62: m62_c 기존 자동 수입 — 같은 레코드 갱신(중복 생성 0) · 2월 취소로 1월만 10,000원');
      ok(!fb.db.together_accounting.ai62_orphan && !fb.db.together_accounting.ai62_orphan2, '1225-62: duesPaid 매칭 0건 고아 source:dues 레코드 2건 자동 삭제(다른 해·다른 paidYm 모두)');
      eq(sp62['ai62_orphan'], null, '1225-62: 고아 삭제는 평탄 키 id: null');
      eq(fb.db.together_accounting.ai62_orphan, undefined, '1225-62: 고아 레코드 실제 제거');
      ok(!!fb.db.together_accounting.inc62_manual, '1225-62: source:dues 아닌 수동 수입은 그대로 보존');
      eq(fb.db.together_accounting.duesPaid['2026'].m62_c['2'], undefined, '1225-62: 취소한 m62_c 2월 체크 제거');

      /* 두 번째 저장: m62_a 1~8월 전부 해제 → 자동 수입 삭제 · 또 2방 */
      Acc.startDuesEdit(); await flush(2);
      [1, 2, 3, 4, 5, 6, 7, 8].forEach(mo => Acc.toggleDuesCell('m62_a', mo));
      const cap62b = patchCap62();
      await Acc.saveDuesEdit(); await flush(40); await new Promise(r => setTimeout(r, 20)); await flush(20);
      cap62b.stop();
      eq(cap62b.arr.map(x => x.m + ' ' + x.p), ['PATCH together_accounting/duesPaid/2026', 'PATCH together_accounting'], '1225-62: 해제 저장도 평탄 PATCH 2방');
      ok(Object.values(fb.db.together_accounting).filter(v => v && v.source === 'dues').every(v => v.duesRef.memberId !== 'm62_a'), '1225-62: m62_a 납입 월 0개 → 자동 수입 삭제');
      eq(Object.values(fb.db.together_accounting).filter(v => v && v.source === 'dues').length, 2, '1225-62: 남은 자동 수입 m62_b·m62_c 2건');

      /* syncDuesIncome 직접 호출 — affected 비어 있어도 고아 정리 1방 */
      await C.db.set('together_accounting/ai62_orphan3', { id: 'ai62_orphan3', type: 'income', date: '2026-10-01', ledgerYm: '2026-10', title: '고아 하나 더', amount: 5000, memo: '회비 납입 현황 자동 연동', source: 'dues', duesRef: { year: '2026', memberId: 'm62_b', paidYm: '2026-10' }, createdAt: 5, updatedAt: 5 });
      await flush(2);
      const cap62c = patchCap62();
      await Acc.syncDuesIncome(2026, {}, Acc.duesConfig(), me62); await flush(20);
      cap62c.stop();
      eq(cap62c.arr.map(x => x.m + ' ' + x.p).length, 1, '1225-62: syncDuesIncome 직접 호출 — 평탄 PATCH 1방');
      eq(cap62c.arr[0].body, { ai62_orphan3: null }, '1225-62: affected 비어도 고아 source:dues 자동 삭제');
      ok(!fb.db.together_accounting.ai62_orphan3, '1225-62: 고아 레코드 삭제 확인');
      ok(!!fb.db.together_accounting.ai62_c && !!Object.values(fb.db.together_accounting).find(v => v && v.source === 'dues' && v.duesRef.memberId === 'm62_b'), '1225-62: 매칭되는 정상 자동 수입은 유지');

      /* ---------- ④ 월간교제록 — 달력 일정만(교제록 직접 조회 0) · 부서교제=제목 (일정 교제내용) · 임원·심방=제목만 ---------- */
      await C.db.set('together_events', { _types: JSON.parse(JSON.stringify(types62)) });
      await C.db.set('together_fellowship', {});
      await C.db.set('together_events/ev62_md1', { title: '3월 부서교제', typeId: 'together', start: '2027-03-06', end: '', time: '', place: '', note: '', fellowshipNote: '일정 나눔 62', checklist: [], author: '최성영', authorKey: me62.key, createdAt: 1, fellowshipId: 'rec62_md1' });
      await C.db.set('together_events/ev62_md2', { title: '4월 부서교제', typeId: 'together', start: '2027-04-10', end: '', time: '', place: '', note: '', fellowshipNote: '', checklist: [], author: '최성영', authorKey: me62.key, createdAt: 2, fellowshipId: 'rec62_md2' });
      await C.db.set('together_events/ev62_mo1', { title: '임원교제 3월', typeId: 'together', start: '2027-03-07', end: '', time: '', place: '', note: '', fellowshipNote: '임원 일정 내용', checklist: [], author: '최성영', authorKey: me62.key, createdAt: 3, fellowshipId: 'rec62_mo1' });
      await C.db.set('together_events/ev62_mv1', { title: '부서심방 김성도', typeId: 'together', start: '2027-03-08', end: '', time: '', place: '', note: '', fellowshipNote: '심방 일정 내용', checklist: [], author: '최성영', authorKey: me62.key, createdAt: 4, fellowshipId: 'rec62_mv1' });
      await C.db.set('together_fellowship/rec62_md1', { type: 'dept', date: '2027-03-06', title: '3월 부서교제', body: fmt62('2027-03-06', '3월 부서교제') + '\n교제록 본문 다른 내용', people: [], photos: [], author: '최성영', authorKey: me62.key, createdAt: 1, eventId: 'ev62_md1' });
      await C.db.set('together_fellowship/rec62_md2', { type: 'dept', date: '2027-04-10', title: '4월 부서교제', body: fmt62('2027-04-10', '4월 부서교제') + '\n교제록에만 있는 내용', people: [], photos: [], author: '최성영', authorKey: me62.key, createdAt: 2, eventId: 'ev62_md2' });
      await C.db.set('together_fellowship/rec62_mo1', { type: 'officer', date: '2027-03-07', title: '동행부 임원교제', officerType: '동행부 임원교제', officerTypeId: 'dept_off', body: '임원 교제록 긴 본문', people: [], photos: [], author: '최성영', authorKey: me62.key, createdAt: 3, eventId: 'ev62_mo1' });
      await C.db.set('together_fellowship/rec62_mv1', { type: 'visit', date: '2027-03-08', title: '부서심방 김성도', body: '심방 교제록 긴 본문', people: ['김성도'], photos: [], author: '최성영', authorKey: me62.key, createdAt: 4, eventId: 'ev62_mv1' });
      await C.db.set('together_fellowship/rec62_only', { type: 'dept', date: '2027-03-20', title: '일정 없는 부서교제', body: '일정 없는 교제록', people: [], photos: [], author: '최성영', authorKey: me62.key, createdAt: 5 });
      await flush(4);
      const md62 = F.monthlyData('2027-03');
      eq(md62.curDeptLines, ['3/6 (토) 3월 부서교제\n  일정 나눔 62'], '1225-74: 월간 부서교제 = 제목 줄 + 교제 내용 아랫줄 2칸 들여쓰기 — 교제록 본문 미사용');
      eq(md62.curOfficerLines, ['3/7 (일) 임원교제 (3월)'], '1225-74: 월간 임원교제 = 달력 일정 괄호 제목만');
      eq(md62.curVisitLines, ['3/8 (월) 부서심방 (김성도)'], '1225-74: 월간 부서심방 = 달력 일정 괄호 제목만');
      ok([].concat(md62.curDeptLines, md62.curOfficerLines, md62.curVisitLines).every(x => x.indexOf('교제록 본문') < 0 && x.indexOf('긴 본문') < 0 && x.indexOf('일정 없는') < 0) && md62.curOfficerLines.every(x => x.indexOf('일정 나눔 62') < 0) && md62.curVisitLines.every(x => x.indexOf('일정 나눔 62') < 0) && md62.curDeptLines.every(x => x.indexOf('일정 내용') < 0), '1225-62: 월간 줄 어디에도 교제록 본문·미연결 교제록 없음');
      const dItems62 = F.fmDeptItems('2027-03');
      eq([dItems62.length, dItems62[0].title, dItems62[0].text, dItems62[0].content, dItems62[0].recId], [1, '3월 부서교제', '3월 부서교제', '일정 나눔 62', null], '1225-74: fmDeptItems — 제목 줄은 제목만 · content = ev.fellowshipNote · recId 없음');
      const dApr62 = F.fmDeptItems('2027-04');
      eq([dApr62.length, dApr62[0].text, dApr62[0].content], [1, '4월 부서교제', '교제록에만 있는 내용'], '1225-74: fellowshipNote 빈 값 → eventId 로 연결된 dept 부서교제록 body 폴백은 pureRecordContent 로 자동 머리줄 제거');
      const oItems62 = F.fmOfficerItems('2027-03');
      eq([oItems62.length, oItems62[0].text, oItems62[0].content, oItems62[0].recId], [1, '임원교제 (3월)', '', null], '1225-74: fmOfficerItems — 괄호 제목만(content·recId 없음)');
      const vItems62 = F.fmVisitItems('2027-03');
      eq([vItems62.length, vItems62[0].text, vItems62[0].content, vItems62[0].recId], [1, '부서심방 (김성도)', '', null], '1225-74: fmVisitItems — 괄호 제목만(content·recId 없음)');
      const slice62 = (a, b) => fel62.slice(fel62.indexOf(a), fel62.indexOf(b));
      const dSrc62 = slice62('F.fmDeptItems = function', 'F._fmMergeDeptItems = function');
      const vSrc62 = slice62('F.fmVisitItems = function', 'F._fmMergeItems = function');
      const oSrc62 = slice62('F.fmOfficerItems = function', 'F.monthEvents = function');
      ok(dSrc62.indexOf('linkedRecordForEvent') < 0 && dSrc62.indexOf('pureRecordContent') >= 0 && dSrc62.indexOf('ev.fellowshipNote') >= 0, '1225-74: fmDeptItems 소스 — linkedRecordForEvent 없음 · 폴백은 pureRecordContent 로 자동 머리줄 제거 · 달력 일정 fellowshipNote 우선');
      ok(vSrc62.indexOf('linkedRecordForEvent') < 0 && vSrc62.indexOf('pureRecordContent') < 0 && vSrc62.indexOf('fellowshipNote') < 0, '1225-62: fmVisitItems 소스 — 함께록·fellowshipNote 모두 안 읽음');
      ok(oSrc62.indexOf('linkedRecordForEvent') < 0 && oSrc62.indexOf('pureRecordContent') < 0 && oSrc62.indexOf('fellowshipNote') < 0, '1225-62: fmOfficerItems 소스 — 교제록·fellowshipNote 모두 안 읽음');

      /* ---------- ⑤ 일정 ↔ 교제록 본문 양방향 연동은 부서교제만 · 일정 폼 교제내용 칸은 머리말 부서교제만 표시 ---------- */
      C.ui.tab = 'fellowship'; C.ui.fellowshipType = 'events';
      E.openForm(); await flush(2);
      const wrap62 = doc.getElementById('evFellowshipNoteWrap');
      ok(!!wrap62 && wrap62.style.display === 'none' && !!doc.getElementById('evFellowshipNote'), '1225-62: 일정 폼 — 기본(없음) 교제내용 칸 숨김(textarea 는 DOM 에 유지)');
      E.setPrefix('dept'); ok(wrap62.style.display !== 'none', '1225-62: 머리말 부서교제 → 교제내용 칸 표시');
      E.setPrefix('officer'); ok(wrap62.style.display === 'none', '1225-62: 머리말 임원교제 → 교제내용 칸 숨김');
      E.setPrefix('visit'); ok(wrap62.style.display === 'none', '1225-62: 머리말 부서심방 → 교제내용 칸 숨김');
      E.setPrefix(''); ok(wrap62.style.display === 'none', '1225-62: 머리말 없음 → 교제내용 칸 숨김');
      C.closeModal(); E.form = null; await flush(2);

      E.openForm(); await flush(2); E.setPrefix('dept');
      setInputs({ evTitle: '5월 부서교제', evType: 'together', evStart: '2027-05-08', evEnd: '', evPlace: '청년부실', evNote: '', evFellowshipNote: '부서 나눔 62' });
      await E.saveForm(); await flush(10);
      const ev62_dep = Object.entries(fb.db.together_events).find(([k, v]) => k.charAt(0) !== '_' && v && v.title === '부서교제 (5월 부서교제)');
      ok(!!ev62_dep && ev62_dep[1].fellowshipNote === '부서 나눔 62', '1225-62: 부서교제 머리말 일정 — 교제내용(fellowshipNote) 저장');
      const rec62_depId = Object.keys(fb.db.together_fellowship).find(k => fb.db.together_fellowship[k] && fb.db.together_fellowship[k].eventId === ev62_dep[0]);
      eq([fb.db.together_fellowship[rec62_depId].body], [fmt62('2027-05-08', '부서교제 (5월 부서교제)') + '\n부서 나눔 62'], '1225-74: 부서교제 자동 교제록 본문 = 날짜·괄호 제목 + 교제내용');
      E.openForm(ev62_dep[0]); await flush(2);
      ok(doc.getElementById('evFellowshipNoteWrap').style.display !== 'none' && doc.getElementById('evFellowshipNote').value === '부서 나눔 62', '1225-62: 부서교제 일정 수정 — 교제내용 칸 표시·값 복원');
      setInputs({ evFellowshipNote: '부서 나눔 수정 62' }); await E.saveForm(); await flush(10);
      eq(fb.db.together_fellowship[rec62_depId].body, fmt62('2027-05-08', '부서교제 (5월 부서교제)') + '\n부서 나눔 수정 62', '1225-74: 부서교제 일정 교제내용 수정 → 연결 교제록 본문 자동 갱신');
      F.openForm('dept', rec62_depId); await flush(4);
      setInputs({ fpContent: fmt62('2027-05-08', '부서교제 (5월 부서교제)') + '\n포스터 나눔 62' }); await flush(2);
      doc.getElementById('fpDbSave').onclick(); await flush(30); await new Promise(r => setTimeout(r, 20)); await flush(20);
      eq(fb.db.together_events[ev62_dep[0]].fellowshipNote, '포스터 나눔 62', '1225-62: 부서교제 포스터 저장 → 일정 fellowshipNote 양방향 반영');

      E.openForm(); await flush(2); E.setPrefix('officer');
      setInputs({ evTitle: '5월', evType: 'together', evStart: '2027-05-09', evEnd: '', evPlace: '2층', evNote: '', evFellowshipNote: '숨김 값' });
      await E.saveForm(); await flush(10);
      const ev62_off = Object.entries(fb.db.together_events).find(([k, v]) => k.charAt(0) !== '_' && v && v.title === '임원교제 (5월)');
      ok(!!ev62_off && (ev62_off[1].fellowshipNote || '') === '', '1225-62: 임원교제 일정 — 교제내용 칸 숨김이라 fellowshipNote 저장 안 됨');
      const rec62_offId = Object.keys(fb.db.together_fellowship).find(k => fb.db.together_fellowship[k] && fb.db.together_fellowship[k].eventId === ev62_off[0]);
      eq([fb.db.together_fellowship[rec62_offId].type, fb.db.together_fellowship[rec62_offId].body], ['officer', '임원교제 (5월)'], '1225-74: 임원교제 자동 교제록 — 본문은 괄호 제목만');
      F.openForm('officer', rec62_offId); await flush(2);
      setInputs({ fBody: '임원교제록 본문 62' });
      const cap62o = patchCap62();
      await F.saveForm(); await flush(10);
      cap62o.stop();
      ok(!cap62o.arr.some(x => x.p === 'together_events' && x.body && Object.prototype.hasOwnProperty.call(x.body, ev62_off[0] + '/fellowshipNote')), '1225-62: 임원교제록 저장 → 일정 fellowshipNote PATCH 없음');
      eq([fb.db.together_fellowship[rec62_offId].body, fb.db.together_events[ev62_off[0]].fellowshipNote || ''], ['임원교제록 본문 62', ''], '1225-62: 임원교제록 본문 저장 · 일정 fellowshipNote 그대로');
      await C.db.patch('together_events', { [ev62_off[0] + '/fellowshipNote']: '기존 값' }); await flush(2);
      E.openForm(ev62_off[0]); await flush(2);
      ok(doc.getElementById('evFellowshipNoteWrap').style.display === 'none', '1225-62: 임원교제 일정 수정 — 교제내용 칸 숨김');
      setInputs({ evTitle: '5월 수정', evFellowshipNote: '무시될 값' }); await E.saveForm(); await flush(10);
      eq([fb.db.together_events[ev62_off[0]].title, fb.db.together_events[ev62_off[0]].fellowshipNote, fb.db.together_fellowship[rec62_offId].body], ['임원교제 (5월 수정)', '기존 값', '임원교제록 본문 62'], '1225-74: 임원교제 일정 수정 — 괄호 제목 · 숨김 교제내용 보존 · 교제록 본문 덮어쓰지 않음');

      E.openForm(); await flush(2); E.setPrefix('visit');
      setInputs({ evTitle: '이성도', evType: 'together', evStart: '2027-05-10', evEnd: '', evPlace: '자택', evNote: '', evFellowshipNote: '숨김 심방' });
      await E.saveForm(); await flush(10);
      const ev62_vis = Object.entries(fb.db.together_events).find(([k, v]) => k.charAt(0) !== '_' && v && v.title === '부서심방 (이성도)');
      ok(!!ev62_vis && (ev62_vis[1].fellowshipNote || '') === '', '1225-62: 부서심방 일정 — 교제내용 저장 안 됨');
      const rec62_visId = Object.keys(fb.db.together_fellowship).find(k => fb.db.together_fellowship[k] && fb.db.together_fellowship[k].eventId === ev62_vis[0]);
      eq([fb.db.together_fellowship[rec62_visId].type, fb.db.together_fellowship[rec62_visId].body], ['visit', '부서심방 (이성도)'], '1225-74: 부서심방 자동 교제록 — 본문은 괄호 제목만');
      F.openForm('visit', rec62_visId); await flush(2);
      setInputs({ fBody: '심방교제록 본문 62' });
      const cap62v = patchCap62();
      await F.saveForm(); await flush(10);
      cap62v.stop();
      ok(!cap62v.arr.some(x => x.p === 'together_events' && x.body && Object.prototype.hasOwnProperty.call(x.body, ev62_vis[0] + '/fellowshipNote')), '1225-62: 심방교제록 저장 → 일정 fellowshipNote PATCH 없음');
      E.openForm(ev62_vis[0]); await flush(2);
      ok(doc.getElementById('evFellowshipNoteWrap').style.display === 'none', '1225-62: 부서심방 일정 수정 — 교제내용 칸 숨김');
      setInputs({ evTitle: '이성도 수정', evFellowshipNote: '무시될 심방' }); await E.saveForm(); await flush(10);
      eq([fb.db.together_events[ev62_vis[0]].title, fb.db.together_fellowship[rec62_visId].body, fb.db.together_events[ev62_vis[0]].fellowshipNote || ''], ['부서심방 (이성도 수정)', '심방교제록 본문 62', ''], '1225-74: 부서심방 일정 수정 — 괄호 제목 · 본문 덮어쓰지 않음 · fellowshipNote 변화 없음');
      has(fel62, 'var tp = String(type || rec.type || \'dept\');', '1225-62: syncRecordContentToEvent — 부서교제(dept)만 일정 fellowshipNote 기록');
    } finally {
      win.fetch = realFetch62;
      restore62();
      F.open = {}; F.form = null; F._posterLink = null; F._syncPick = null;
      E.state = { q: '', typeId: 'all', typeIds: [], cal: false, ym: '' };
      E.form = null; E.day = null;
      F.state = { events: { q: '', from: '', to: '' }, monthly: { q: '', from: '', to: '' }, officer: { q: '', from: '', to: '', kind: '' }, visit: { q: '', from: '', to: '' }, dept: { q: '', from: '', to: '' } };
      Acc.duesEdit = null;
      C.ui.tab = 'home'; C.ui.fellowshipType = 'events';
      try { C.closeModal(); } catch (err) {}
      if (C._layers) C._layers = [];
      if (C._ignorePop) C._ignorePop = 0;
      await flush(8);
    }
  }

  /* ============ 30.19. 1225-63: 일정 연동 필수화(새 기록 버튼 제거·달력 일정 불러오기만) + 빈 모달 「일정 등록하러 가기」 + 순번 배지 맨 앞·태그색 통일 + 월간 동행부 태그만 + 일정 교제내용 괄호 표시 ============ */
  console.log('30.19) 1225-63 일정 연동 필수화 · 빈 모달→일정 등록 · 순번 배지 앞+태그색 · 월간 동행부만 · 교제내용 괄호 표시');
  {
    const E = C.events;
    const idx63 = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
    const sw63 = fs.readFileSync(path.join(ROOT, 'sw.js'), 'utf8');
    const core63 = fs.readFileSync(path.join(ROOT, 'core.js'), 'utf8');
    const fel63 = fs.readFileSync(path.join(ROOT, 'fellowship.js'), 'utf8');
    const ev63 = fs.readFileSync(path.join(ROOT, 'events.js'), 'utf8');
    const app63 = fs.readFileSync(path.join(ROOT, 'app.js'), 'utf8');
    const css63 = fs.readFileSync(path.join(ROOT, 'styles.css'), 'utf8');
    has(idx63, 'styles.css?v=1225-80', '1225-63: index.html styles.css?v=1225-80');
    has(idx63, 'fellowship.js?v=1225-80', '1225-63: index.html fellowship.js?v=1225-80');
    has(idx63, 'events.js?v=1225-80', '1225-63: index.html events.js?v=1225-80');
    has(idx63, 'app.js?v=1225-80', '1225-63: index.html app.js?v=1225-80');
    has(sw63, "var CACHE = 'together-v1225-80'", '1225-63: sw.js CACHE together-v1225-80');
    has(core63, "C.VERSION = '1225-80';", '1225-63: core.js VERSION');
    eq(C.VERSION, '1225-80', '1225-63: core VERSION 1225-63');
    ok(fel63.indexOf('fNew_') < 0 && fel63.indexOf('➕ 새 기록</button>') < 0 && fel63.indexOf("openForm(\\'' + type + '\\')") < 0, '1225-63: fellowship.js — 「➕ 새 기록」 버튼 제거');
    has(fel63, "F.NO_EVENT_MSG = '달력 일정 불러오기로 먼저 일정을 연결해 주세요.'", '1225-63: 안내 문구 상수');
    has(fel63, "F.SYNC_EMPTY_MSG = '불러올 새 일정이 없어요. 달력에서 먼저 일정을 등록해 주세요.'", '1225-63: 0건 안내 문구');
    has(fel63, '일정 등록하러 가기', '1225-63: 「📅 일정 등록하러 가기」 버튼');
    has(fel63, 'F.goRegisterEventFromSync = function', '1225-63: goRegisterEventFromSync 헬퍼');
    has(ev63, 'E.displayTitle = function (ev)', '1225-63: E.displayTitle 표시 헬퍼');
    has(app63, 'Ev.displayTitle(ev)', '1225-63: 홈 다가오는 일정 — displayTitle 적용');
    has(app63, 'Ev.displayTitle(near)', '1225-63: 홈 미리보기 한 줄 — displayTitle 적용');
    has(css63, '.fcard.fcard-dept .entry-no { background: #dcfce7; color: #166534; border-color: #86efac; }', '1225-63: 순번 배지 — 부서교제 태그색(초록)');
    has(css63, '.fcard.fcard-visit .entry-no { background: #fce7f3; color: #9d174d; border-color: #f9a8d4; }', '1225-63: 순번 배지 — 심방교제 태그색(로즈)');
    has(css63, '.fcard.fcard-officer .entry-no { background: var(--no-bg, #e0e7ff); color: var(--no-fg, #3730a3); border-color: var(--no-bd, #a5b4fc); }', '1225-63: 순번 배지 — 임원교제 태그 색상 변수');
    has(css63, '.tag.t-dept { background: #dcfce7; color: #166534; }', '1225-63: 부서교제 .tag.t-dept 색과 배지 배경 일치');
    has(css63, '.tag.t-visit { background: #fce7f3; color: #9d174d; }', '1225-63: 심방교제 .tag.t-visit 색과 배지 배경 일치');

    /* ---------- 격리 스냅샷 ---------- */
    if (!C.auth.me() || C.auth.me().id !== 'choe') { try { Auth._doLogout(); } catch (err) {} await Auth.login('choe', '5678', true); }
    const me63 = C.auth.me();
    const snap63 = {
      events: JSON.parse(JSON.stringify(fb.db.together_events || {})),
      fellowship: JSON.parse(JSON.stringify(fb.db.together_fellowship || {})),
      meta: JSON.parse(JSON.stringify(fb.db.together_meta || {})),
      members: JSON.parse(JSON.stringify(fb.db.together_members || {}))
    };
    const restore63 = () => {
      ['together_events', 'together_fellowship', 'together_meta', 'together_members'].forEach((k, i) => {
        const src = [snap63.events, snap63.fellowship, snap63.meta, snap63.members][i];
        fb.db[k] = JSON.parse(JSON.stringify(src));
        C.data[k] = JSON.parse(JSON.stringify(src));
      });
    };
    const realFetch63 = win.fetch;
    const types63 = [
      { id: 'church', name: '교회', color: '#2563eb', bg: '#dbeafe' },
      { id: 'youth', name: '청년회', color: '#16a34a', bg: '#dcfce7' },
      { id: 'together', name: '동행부', color: '#7c3aed', bg: '#ede9fe' },
      { id: 'nation', name: '전국', color: '#d97706', bg: '#fef3c7' }
    ];
    const foTypes63 = [
      { id: 'dept_off', name: '동행부 임원교제', color: '#2563eb' },
      { id: 'all_off', name: '청년전체 임원교제', color: '#059669' },
      { id: 'head_off', name: '부서장 임원교제', color: '#7c3aed' }
    ];
    const mkEv63 = async (id, obj) => { await C.db.set('together_events/' + id, Object.assign({ typeId: 'together', end: '', time: '', place: '', note: '', checklist: [], author: '최성영', authorKey: me63.key, createdAt: 1 }, obj)); await flush(2); };
    const toast63 = () => String((doc.getElementById('toastRoot') || {}).textContent || '');
    try {
      await C.db.set('together_events', { _types: JSON.parse(JSON.stringify(types63)) });
      await C.db.set('together_fellowship', {});
      await C.db.set('together_meta', { officer_types: JSON.parse(JSON.stringify(foTypes63)) });
      await C.db.set('together_members', {});
      E.state = { q: '', typeId: 'all', typeIds: [], cal: false, ym: '' };
      E.form = null; E.day = null;
      F.state = { events: { q: '', from: '', to: '' }, monthly: { q: '', from: '', to: '' }, officer: { q: '', from: '', to: '', kind: '' }, visit: { q: '', from: '', to: '' }, dept: { q: '', from: '', to: '' } };
      F.open = {}; F.form = null; F._posterLink = null; F._syncPick = null;
      C.ui.tab = 'fellowship'; C.ui.fellowshipType = 'dept';
      await flush(4);

      /* ---------- ① 새 기록 버튼 제거 — 세 탭 모두 「📅 달력 일정 불러오기」만 ---------- */
      for (const tp of ['dept', 'officer', 'visit']) {
        C.ui.fellowshipType = tp; F.render(doc.getElementById('app')); await flush(2);
        const sec = doc.querySelector('.f-section[data-ftype="' + tp + '"]');
        ok(!!sec && !doc.getElementById('fNew_' + tp) && sec.textContent.indexOf('새 기록') < 0, '1225-63: ' + tp + ' 탭 — 「➕ 새 기록」 버튼 없음');
        ok(!!doc.getElementById('fSync_' + tp) && doc.getElementById('fSync_' + tp).textContent.trim() === '📅 달력 일정 불러오기', '1225-63: ' + tp + ' 탭 — 「📅 달력 일정 불러오기」 버튼만 있음');
        ok(!!doc.getElementById('fSyncEmpty_' + tp) && doc.getElementById('fSyncEmpty_' + tp).textContent.trim() === '📅 달력 일정 불러오기' && doc.querySelector('#fList_' + tp + ' .f-empty').textContent.indexOf('새 기록') < 0, '1225-63: ' + tp + ' 빈 목록 — 「📅 달력 일정 불러오기」만(새 기록 버튼 없음)');
      }
      const secDept63 = F.sectionHtml('dept');
      ok(secDept63.indexOf('fNew_') < 0 && secDept63.indexOf('fSync_dept') >= 0 && secDept63.indexOf('📅 달력 일정 불러오기') >= 0, '1225-63: sectionHtml(dept) — 새 기록 없이 달력 일정 불러오기만');
      ok(F.listHtml('dept').indexOf('fSyncEmpty_dept') >= 0 && F.listHtml('officer').indexOf('fSyncEmpty_officer') >= 0 && F.listHtml('visit').indexOf('fSyncEmpty_visit') >= 0, '1225-63: 빈 listHtml 세 탭 — fSyncEmpty 버튼만');
      Auth._doLogout(); await Auth.login('park', 'zzzz', true);
      const memberHtml63 = F.sectionHtml('dept');
      ok(memberHtml63.indexOf('🔒 열람 전용') >= 0 && memberHtml63.indexOf('fSync_') < 0 && F.listHtml('dept').indexOf('fSyncEmpty_') < 0, '1225-63: 일반 부서원 — 열람 전용 · 불러오기 버튼 없음');
      Auth._doLogout(); await Auth.login('choe', '5678', true); await flush(4);

      /* ---------- ② 미연결 일정 0건 → 안내 모달 + 「📅 일정 등록하러 가기」 → 일정 탭 + 머리말 칩 자동 선택 ---------- */
      const kindMap63 = { dept: ['dept', '부서교제'], officer: ['officer', '임원교제'], visit: ['visit', '부서심방'] };
      for (const tp of ['dept', 'officer', 'visit']) {
        C.ui.tab = 'fellowship'; C.ui.fellowshipType = tp; F.render(doc.getElementById('app')); await flush(2);
        eq(F.syncCandidates(tp).length, 0, '1225-63: 준비 — ' + tp + ' 미연결 일정 0건');
        doc.getElementById('toastRoot').innerHTML = '';
        F.openSyncPicker(tp); await flush(2);
        const em = doc.getElementById('fSyncEmptyModal');
        ok(!!em && !doc.getElementById('fSyncPickModal') && !doc.getElementById('fp-ov'), '1225-63: ' + tp + ' 0건 → 안내 모달 열림(토스트만으로 끝내지 않음)');
        eq(doc.getElementById('fSyncEmptyMsg').textContent.trim(), '불러올 새 일정이 없어요. 달력에서 먼저 일정을 등록해 주세요.', '1225-63: ' + tp + ' 0건 모달 안내 문구');
        ok(!!doc.getElementById('fSyncEmptyClose') && doc.getElementById('fSyncEmptyClose').textContent.trim() === '닫기', '1225-63: ' + tp + ' 0건 모달 — 닫기 버튼');
        ok(!!doc.getElementById('fSyncEmptyGo') && doc.getElementById('fSyncEmptyGo').textContent.indexOf('일정 등록하러 가기') >= 0, '1225-63: ' + tp + ' 0건 모달 — 📅 일정 등록하러 가기 버튼');
        ok(toast63().indexOf('불러올 새 일정이 없어요') < 0, '1225-63: ' + tp + ' 0건 — 토스트만 띄우지 않음');
        has(doc.getElementById('fSyncEmptyGo').getAttribute('onclick'), "TG.fellowship.goRegisterEventFromSync('" + tp + "')", '1225-63: ' + tp + ' 일정 등록하러 가기 버튼 onclick');
        F.goRegisterEventFromSync(tp); await flush(4);
        const km = kindMap63[tp];
        ok(!doc.getElementById('fSyncEmptyModal') && !!doc.getElementById('evFormModal'), '1225-63: ' + tp + ' 일정 등록하러 가기 → 모달 닫고 일정 추가 폼 열림');
        eq([C.ui.tab, C.ui.fellowshipType], ['fellowship', 'events'], '1225-63: ' + tp + ' 일정 등록하러 가기 → 교제록 › 일정 탭 이동');
        eq([E.form && E.form.prefixKind, E.form && E.form.id], [km[0], null], '1225-63: ' + tp + ' 일정 추가 폼 — 머리말 칩 ' + km[0] + ' 미리 선택');
        eq(doc.querySelector('#evPrefixSeg .seg-btn.active') ? doc.querySelector('#evPrefixSeg .seg-btn.active').textContent : '', km[1], '1225-63: ' + tp + ' 머리말 칩 활성 = ' + km[1]);
        eq(doc.getElementById('evFellowshipNoteWrap').style.display, tp === 'dept' ? '' : 'none', '1225-63: ' + tp + ' 교제내용 칸 — ' + (tp === 'dept' ? '표시' : '숨김'));
        C.closeModal(); await flush(4);
        eq(E.form, null, '1225-63: ' + tp + ' 일정 폼 닫힘');
      }
      /* 닫기 버튼 */
      C.ui.tab = 'fellowship'; C.ui.fellowshipType = 'dept'; F.render(doc.getElementById('app')); await flush(2);
      F.openSyncPicker('dept'); await flush(2);
      has(doc.getElementById('fSyncEmptyClose').getAttribute('onclick'), 'TG.closeModal()', '1225-63: 0건 모달 닫기 버튼 onclick');
      C.closeModal(); await flush(2);
      ok(!doc.getElementById('fSyncEmptyModal'), '1225-63: 0건 모달 닫기 버튼 → 모달 닫힘');

      /* 1건 이상일 때도 하단에 작은 「＋ 새 일정 등록」 링크 */
      await mkEv63('ev63_cand', { title: '3월 부서교제', start: '2027-03-06', fellowshipKind: 'dept' });
      C.ui.fellowshipType = 'dept';
      eq(F.syncCandidates('dept').length, 1, '1225-63: 준비 — 미연결 부서교제 일정 1건');
      F.openSyncPicker('dept'); await flush(2);
      ok(!!doc.getElementById('fSyncPickModal') && !!doc.getElementById('fSyncNewEv') && doc.getElementById('fSyncNewEv').textContent.indexOf('새 일정 등록') >= 0, '1225-63: 후보 1건 이상 모달 — 작은 「＋ 새 일정 등록」 링크');
      eq(Array.from(doc.querySelectorAll('.f-sync-bar .f-sync-txt')).map(b => b.textContent), ['전체', '해제'], '1225-63: 기존 전체/해제 버튼 유지');
      has(doc.getElementById('fSyncNewEv').getAttribute('onclick'), "TG.fellowship.goRegisterEventFromSync('dept')", '1225-63: 새 일정 등록 링크 onclick');
      F.goRegisterEventFromSync('dept'); await flush(4);
      ok(!!doc.getElementById('evFormModal') && E.form && E.form.prefixKind === 'dept' && C.ui.fellowshipType === 'events', '1225-63: 후보 모달의 새 일정 등록 → 일정 추가 폼(머리말 부서교제)');
      C.closeModal(); await flush(4);

      /* ---------- ③ 일정 연동 없는 새 기록 생성 차단(총·폼·포스터·저장) + 기존 기록 편집은 그대로 ---------- */
      doc.getElementById('toastRoot').innerHTML = '';
      F.form = null; F.openForm('officer'); await flush(2);
      ok(F.form === null && toast63().indexOf('달력 일정 불러오기로 먼저 일정을 연결해 주세요.') >= 0, '1225-63: F.openForm(officer) 직접 호출 — eventId 없으면 차단 + 안내 토스트');
      doc.getElementById('toastRoot').innerHTML = '';
      F.openForm('visit', null, { title: '심방 제목', date: '2027-02-01' }); await flush(2);
      ok(F.form === null && toast63().indexOf('달력 일정 불러오기로 먼저 일정을 연결해 주세요.') >= 0, '1225-63: F.openForm(visit, null, preset) — eventId 없으면 차단');
      doc.getElementById('toastRoot').innerHTML = '';
      F.openForm('officer', null, { eventId: 'ev63_없는일정' }); await flush(2);
      ok(F.form === null && toast63().indexOf('먼저 일정을 연결해 주세요') >= 0, '1225-63: 존재하지 않는 eventId — 차단');
      doc.getElementById('toastRoot').innerHTML = '';
      F.openForm('dept'); await flush(4);
      ok(!doc.querySelector('.fp-ov') && toast63().indexOf('달력 일정 불러오기로 먼저 일정을 연결해 주세요.') >= 0, '1225-63: F.openForm(dept) 직접 호출 — eventId 없으면 포스터 열지 않고 차단');
      doc.getElementById('toastRoot').innerHTML = '';
      F.openPoster({ type: 'dept' }); await flush(2);
      ok(!doc.querySelector('.fp-ov') && toast63().indexOf('먼저 일정을 연결해 주세요') >= 0, '1225-63: F.openPoster({type:dept}) 직접 호출 — eventId 없으면 차단');
      F.openPoster('없는기록id'); await flush(2);
      ok(!doc.querySelector('.fp-ov'), '1225-63: 없는 기록 id 열기 — 차단');

      /* 연결된 일정이 있으면 새 기록 작성 가능(임원) → 작성 중 연동 해제 후 저장은 차단 */
      await mkEv63('ev63_off_link', { title: '3월 임원 모임', start: '2027-03-07', fellowshipKind: 'officer' });
      await flush(2);
      F.form = null; F.openForm('officer', null, { eventId: 'ev63_off_link' }); await flush(2);
      ok(!!F.form && F.form.type === 'officer' && !F.form.id && F.form.eventId === 'ev63_off_link' && !!doc.querySelector('#modalRoot .modal-box') && !!doc.getElementById('fBody'), '1225-63: 연결된 일정(eventId)으로 새 임원교제 폼 열림');
      eq((doc.getElementById('fEvCurTxt') || {}).textContent, '📅 3/7 (일) 3월 임원 모임', '1225-63: 새 교제록 폼에도 연결된 일정 한 줄 표시');
      F.eventLinkUnlink(); await flush(2);
      eq(F.form.eventId, '', '1225-63: 작성 중 연동 해제 → 폼 eventId 비움');
      const fBefore63 = Object.keys(fb.db.together_fellowship || {}).length;
      doc.getElementById('toastRoot').innerHTML = '';
      setInputs({ fDate: '2027-03-07', fPlace: '청년부실', fBody: '연동 해제 후 저장 시도' });
      await F.saveForm(); await flush(6);
      ok(Object.keys(fb.db.together_fellowship || {}).length === fBefore63 && !!F.form && toast63().indexOf('달력 일정 불러오기로 먼저 일정을 연결해 주세요.') >= 0, '1225-63: 연동 해제한 새 교제록 저장 — 차단(기록 생성 0) + 안내');
      C.closeModal(); F.form = null; await flush(4);
      /* 연결 유지한 새 임원교제 저장은 정상 */
      F.openForm('officer', null, { eventId: 'ev63_off_link' }); await flush(2);
      setInputs({ fDate: '2027-03-07', fPlace: '청년부실', fBody: '연결된 새 임원교제' });
      await F.saveForm(); await flush(8);
      const newOff63 = Object.entries(fb.db.together_fellowship || {}).find(([, v]) => v && v.type === 'officer' && v.eventId === 'ev63_off_link');
      ok(!!newOff63 && newOff63[1].body === '연결된 새 임원교제' && fb.db.together_events.ev63_off_link.fellowshipId === newOff63[0], '1225-63: 연결된 일정으로 새 임원교제 저장 — eventId 연결 · 일정 fellowshipId 연결');
      /* 포스터 새 부서교제: 연동 해제 후 저장은 거부, 연결 유지 시 저장 */
      await mkEv63('ev63_dept_link', { title: '3월 부서교제', start: '2027-03-20', fellowshipKind: 'dept', fellowshipNote: '은혜 나눔' });
      F.openForm('dept', null, { eventId: 'ev63_dept_link' }); await flush(4);
      ok(!!doc.querySelector('.fp-ov') && !!doc.getElementById('fpEventIn'), '1225-63: 연결된 일정으로 새 부서교제 포스터 열림');
      let rej63 = null;
      try { await F.savePoster(null, 'dept', { date: '2027-03-20', org: '동행부', eventId: '' }, null, null); } catch (err) { rej63 = err; }
      ok(!!rej63 && String(rej63.message).indexOf('달력 일정 불러오기로 먼저 일정을 연결해 주세요.') >= 0 && !Object.values(fb.db.together_fellowship || {}).some(v => v && v.type === 'dept' && v.date === '2027-03-20'), '1225-63: 새 부서교제 저장 — eventId 없으면 거부(기록 0)');
      doc.getElementById('fpDbSave').onclick(); await flush(24); await new Promise(r => setTimeout(r, 20)); await flush(16);
      ok(!doc.querySelector('.fp-ov') && Object.values(fb.db.together_fellowship || {}).some(v => v && v.type === 'dept' && v.eventId === 'ev63_dept_link' && v.title === '3월 부서교제'), '1225-63: 연결된 새 부서교제 저장 — 연결 일정 제목 사용 · eventId 저장');
      await flush(4);

      /* 기존 기록 수정은 일정이 없어도 그대로 */
      const offEditKey63 = Object.keys(fb.db.together_fellowship).find(k => fb.db.together_fellowship[k].type === 'officer' && fb.db.together_fellowship[k].eventId === 'ev63_off_link');
      F.openForm('officer', offEditKey63); await flush(2);
      ok(!!F.form && F.form.id === offEditKey63 && !!doc.getElementById('evFormModal') === false && !!doc.getElementById('fBody'), '1225-63: 기존 임원교제 편집 폼 — 그대로 열림');
      setInputs({ fBody: '기존 기록 수정 본문' });
      await F.saveForm(); await flush(8);
      eq(fb.db.together_fellowship[offEditKey63].body, '기존 기록 수정 본문', '1225-63: 기존 임원교제 수정 저장 정상');
      await C.db.set('together_fellowship/off63_unlinked', { type: 'officer', date: '2027-01-05', title: '동행부 임원교제', officerType: '동행부 임원교제', officerTypeId: 'dept_off', body: '일정 없는 옛 기록', people: [], author: '최성영', authorKey: me63.key, createdAt: 1 });
      await C.db.set('together_fellowship/dept63_unlinked', { type: 'dept', date: '2027-01-10', title: '1월 부서교제', body: '일정 없는 옛 부서 기록', people: [], photos: [], author: '최성영', authorKey: me63.key, createdAt: 2 });
      await flush(4);
      F.form = null; F.openForm('officer', 'off63_unlinked'); await flush(2);
      ok(!!F.form && F.form.id === 'off63_unlinked', '1225-63: eventId 없는 기존 임원교제 편집 열림');
      await F.saveForm(); await flush(6);
      ok(fb.db.together_fellowship.off63_unlinked.updatedAt > 0 && !fb.db.together_fellowship.off63_unlinked.eventId, '1225-63: eventId 없는 기존 임원교제 수정 저장 — 그대로 가능 · eventId 없음 유지');
      F.openForm('dept', 'dept63_unlinked'); await flush(4);
      ok(!!doc.querySelector('.fp-ov'), '1225-63: eventId 없는 기존 부서교제 편집 포스터 열림');
      doc.getElementById('fpDbSave').onclick(); await flush(24); await new Promise(r => setTimeout(r, 20)); await flush(16);
      ok(fb.db.together_fellowship.dept63_unlinked.updatedAt > 0, '1225-63: eventId 없는 기존 부서교제 수정 저장 — 그대로 가능');
      ok(!doc.querySelector('.fp-ov'), '1225-63: 기존 부서교제 저장 후 포스터 닫힘');
      await flush(4);

      /* ---------- ④ 순번 배지 맨 앞 + 카드 태그색 통일 ---------- */
      await C.db.set('together_fellowship/o63_1', { type: 'officer', date: '2027-01-02', title: '동행부 임원교제', officerType: '동행부 임원교제', officerTypeId: 'dept_off', body: 'a', people: [], author: '최성영', authorKey: me63.key, createdAt: 2 });
      await C.db.set('together_fellowship/o63_2', { type: 'officer', date: '2027-01-03', title: '부서장 임원교제', officerType: '부서장 임원교제', officerTypeId: 'head_off', body: 'b', people: [], author: '최성영', authorKey: me63.key, createdAt: 3 });
      await C.db.set('together_fellowship/v63_1', { type: 'visit', date: '2027-02-01', title: '김성도', people: [], body: 'y', author: '최성영', authorKey: me63.key, createdAt: 9 });
      await C.db.set('together_fellowship/d63_1', { type: 'dept', date: '2027-01-04', title: '1월 부서교제', body: 'z', people: [], photos: [], author: '최성영', authorKey: me63.key, createdAt: 1 });
      await flush(4);
      const hOff63 = F.listHtml('officer');
      ok(hOff63.indexOf('<span class="entry-no off-no" id="fOffNo_o63_1">1번</span> <i class="off-dot" style="background:#2563eb" aria-hidden="true"></i>동행부 임원교제') >= 0, '1225-63: 임원교제 카드 — [1번] 배지가 제목 맨 앞(색 점 뒤 이름)');
      ok(hOff63.indexOf('id="fOffNo_o63_2">1번</span> <i class="off-dot" style="background:#7c3aed"') >= 0, '1225-63: 임원교제 카드 — 부서장 임원교제 [1번] 앞 배치(유형별 독립 번호)');
      const boxOff63 = doc.createElement('div'); boxOff63.innerHTML = hOff63;
      const cardOff63 = boxOff63.querySelector('.fcard[data-id="o63_1"]');
      const noOff63 = cardOff63.querySelector('.fcard-title .entry-no');
      const dotOff63 = cardOff63.querySelector('.fcard-title .off-dot');
      ok(!!noOff63 && !!dotOff63 && (noOff63.compareDocumentPosition(dotOff63) & win.Node.DOCUMENT_POSITION_FOLLOWING) !== 0 && cardOff63.querySelector('.fcard-title').textContent.trim().indexOf('1번') === 0, '1225-63: 임원교제 DOM — .entry-no 가 제목 텍스트·색 점보다 앞');
      ok(cardOff63.classList.contains('fcard-officer') && cardOff63.getAttribute('style').indexOf('--no-fg:#2563eb') >= 0 && cardOff63.getAttribute('style').indexOf('--no-bg:#') >= 0 && cardOff63.getAttribute('style').indexOf('--no-bd:#') >= 0 && cardOff63.getAttribute('style').indexOf('--offdot:#2563eb') >= 0, '1225-63: 임원교제 배지 색 변수 = 해당 officerType 색(#2563eb) + 틴트 배경/테두리');
      const cardOff63b = boxOff63.querySelector('.fcard[data-id="o63_2"]');
      ok(cardOff63b.getAttribute('style').indexOf('--no-fg:#7c3aed') >= 0 && cardOff63b.getAttribute('style').indexOf('--offdot:#7c3aed') >= 0, '1225-63: 임원교제 배지 색 — 태그마다 다른 색(부서장 #7c3aed) 자동 반영');
      const hVis63 = F.listHtml('visit');
      ok(hVis63.indexOf('<span class="entry-no" id="fVisitNo_v63_1">1번</span> 김성도') >= 0, '1225-63: 심방교제 카드 — [1번] 배지가 제목 맨 앞');
      const boxVis63 = doc.createElement('div'); boxVis63.innerHTML = hVis63;
      const cardVis63 = boxVis63.querySelector('.fcard[data-id="v63_1"]');
      ok(cardVis63.classList.contains('fcard-visit') && !!cardVis63.querySelector('.fcard-title .entry-no') && cardVis63.querySelector('.fcard-title').textContent.trim().indexOf('1번 김성도') === 0, '1225-63: 심방교제 DOM — .entry-no 가 제목 앞 · fcard-visit(로즈 배지색)');
      const hDept63 = F.listHtml('dept');
      ok(hDept63.indexOf('<span class="entry-no">1번</span> 1월 부서교제') >= 0, '1225-63: 부서교제 카드 — [1번] 제목 앞(그대로)');
      const boxDept63 = doc.createElement('div'); boxDept63.innerHTML = hDept63;
      ok(boxDept63.querySelector('.fcard[data-id="d63_1"]').classList.contains('fcard-dept'), '1225-63: 부서교제 카드 fcard-dept(초록 배지색)');

      /* ---------- ⑤ 월간교제록 — 전부 「동행부」 태그 일정만 ---------- */
      await mkEv63('m63_d_tg', { title: '5월 부서교제', start: '2027-05-01', fellowshipKind: 'dept', fellowshipNote: '은혜 나눔' });
      await mkEv63('m63_o_tg', { title: '5월 임원교제', start: '2027-05-02', fellowshipKind: 'officer' });
      await mkEv63('m63_v_tg', { title: '부서심방 이성도', start: '2027-05-03', fellowshipKind: 'visit' });
      await mkEv63('m63_plain_tg', { title: '5월 정기 모임', start: '2027-05-08' });
      await mkEv63('m63_d_youth', { typeId: 'youth', title: '청년회 부서교제', start: '2027-05-04', fellowshipKind: 'dept', fellowshipNote: '청년회 내용' });
      await mkEv63('m63_o_youth', { typeId: 'youth', title: '청년회 임원교제', start: '2027-05-05', fellowshipKind: 'officer' });
      await mkEv63('m63_v_youth', { typeId: 'youth', title: '청년회 부심방', start: '2027-05-06', fellowshipKind: 'visit' });
      await mkEv63('m63_o_church', { typeId: 'church', title: '교회 임원교제', start: '2027-05-07', fellowshipKind: 'officer' });
      await mkEv63('m63_d_nation', { typeId: 'nation', title: '전국 부서교제', start: '2027-05-09', fellowshipKind: 'dept' });
      eq(F.fmDeptItems('2027-05').map(x => x.title), ['5월 부서교제'], '1225-63: 월간 부서교제 — 동행부 태그만(청년회·교회·전국 제외)');
      eq(F.fmOfficerItems('2027-05').map(x => x.title), ['5월 임원교제'], '1225-63: 월간 부서임원교제 — 동행부 태그만(청년회·교회 제외)');
      eq(F.fmVisitItems('2027-05').map(x => x.title), ['부서심방 (이성도)'], '1225-74: 월간 부서심방 — 동행부 태그만(청년회 제외) · 괄호 형식');
      eq(F.fmDeptItems('2027-05')[0].text, '5월 부서교제', '1225-74: 월간 부서교제 항목 제목 줄 — 교제내용 괄호 없이 제목만');
      eq(F.fmDeptItems('2027-05')[0].content, '은혜 나눔', '1225-74: 월간 부서교제 항목 content — 교제 내용은 아랫줄로 따로 표시');
      const md63 = F.monthlyData('2027-05');
      const dayTitles63 = [];
      Object.keys(md63.days || {}).forEach(dt => (md63.days[dt] || []).forEach(it => dayTitles63.push(String(it.title || '') + '|' + String(it.text || ''))));
      ok(dayTitles63.every(s => s.indexOf('청년회') < 0 && s.indexOf('교회') < 0 && s.indexOf('전국') < 0), '1225-63: 월간 달력 칸 — 비-동행부 태그 일정 전부 제외(' + dayTitles63.length + '칸 항목)');
      ok(dayTitles63.some(s => s.indexOf('5월 정기 모임') >= 0) && dayTitles63.some(s => s.indexOf('부서교제') >= 0) && dayTitles63.some(s => s.indexOf('임원교제') >= 0) && dayTitles63.some(s => s.indexOf('부서심방') >= 0), '1225-63: 월간 달력 칸 — 동행부 일정만 표시(일반·부서교제·임원교제·심방)');
      eq(F.monthlyData('2027-05').curDeptCount + F.monthlyData('2027-05').curOfficerCount + F.monthlyData('2027-05').curVisitCount, 3, '1225-63: 월간 집계 3종 합 = 동행부 태그 일정 3건');

      /* ---------- ⑥ 일정 교제내용(fellowshipNote) 미노출 + 머리말 추가글 괄호 표시 전 화면 통일 (1225-74) ---------- */
      const evD63 = { id: 'x', typeId: 'together', title: '5월 부서교제', start: '2027-05-01', fellowshipKind: 'dept', fellowshipNote: '은혜 나눔' };
      eq(E.displayTitle(evD63), '5월 부서교제', '1225-74: displayTitle — 부서교제 일정이어도 교제 내용은 붙이지 않음');
      eq(evD63.title, '5월 부서교제', '1225-63: displayTitle — 원본 ev.title 은 수정하지 않음');
      eq(E.displayTitle({ typeId: 'together', title: '5월 부서교제', start: '2027-05-01', fellowshipKind: 'dept', fellowshipNote: '   ' }), '5월 부서교제', '1225-74: displayTitle — 교제내용 비면 제목만');
      eq(E.displayTitle({ typeId: 'together', title: '5월 임원교제', start: '2027-05-02', fellowshipKind: 'officer', fellowshipNote: '임원 메모' }), '5월 임원교제', '1225-74: displayTitle — 임원교제는 교제내용 숨김(제목만)');
      eq(E.displayTitle({ typeId: 'together', title: '부서심방 이성도', start: '2027-05-03', fellowshipKind: 'visit', fellowshipNote: '심방 메모' }), '부서심방 (이성도)', '1225-74: displayTitle — 부서심방은 괄호 제목만(교제내용 숨김)');
      eq(E.displayTitle({ typeId: 'together', title: '11월 부서교제', start: '2026-11-07', fellowshipNote: '기존 나눔' }), '11월 부서교제', '1225-74: displayTitle — 머리말 없는 기존 동행부 부서교제 일정도 교제내용 미표시');
      eq(E.displayTitle({ typeId: 'church', title: '주일 예배', start: '2027-05-02', fellowshipNote: '메모' }), '주일 예배', '1225-74: displayTitle — 다른 태그(교회) 일정은 괄호 없음');
      eq(E.displayTitle({ typeId: 'together', title: '5월 부서교제 (은혜 나눔)', start: '2027-05-01', fellowshipKind: 'dept', fellowshipNote: '은혜 나눔' }), '5월 부서교제 (은혜 나눔)', '1225-74: displayTitle — 제목 자체에 적은 괄호는 그대로(중복 안 함)');
      eq(E.displayTitle({ typeId: 'together', title: '', start: '2027-05-01', fellowshipKind: 'dept', fellowshipNote: '메모' }), '(제목 없음)', '1225-74: displayTitle — 제목 없음(교제내용 붙이지 않음)');
      /* 달력 칸 칩 · 일정 카드 · 날짜 상세 팝업 · 홈 다가오는 일정 */
      C.ui.tab = 'fellowship'; C.ui.fellowshipType = 'events';
      E.state = { q: '', typeId: 'all', typeIds: [], cal: true, ym: '2027-05' };
      F.render(doc.getElementById('app')); await flush(3);
      const bar63 = doc.querySelector('.ev-cal-bar[data-eid="m63_d_tg"]');
      ok(!!bar63 && bar63.textContent.trim() === '5월 부서교제', '1225-74: 달력 칸 칩 — 「5월 부서교제」 (교제내용 미노출) (' + (bar63 ? bar63.textContent.trim() : '없음') + ')');
      const barOff63 = doc.querySelector('.ev-cal-bar[data-eid="m63_o_tg"]');
      ok(!!barOff63 && barOff63.textContent.trim() === '5월 임원교제', '1225-63: 달력 칸 칩 — 임원교제는 괄호 없음');
      E.state.cal = false; E.state.q = '5월 부서교제'; F.render(doc.getElementById('app')); await flush(3);
      const cardT63 = doc.querySelector('.ev-card[data-id="m63_d_tg"] .ev-card-title');
      ok(!!cardT63 && cardT63.textContent.trim() === '5월 부서교제', '1225-74: 일정 카드 제목 — 「5월 부서교제」 (교제내용 미노출)');
      E.state.q = ''; F.render(doc.getElementById('app')); await flush(2);
      E.openDay('2027-05-01'); await flush(3);
      const dayT63 = doc.querySelector('.ev-day-item[data-eid="m63_d_tg"] .ev-day-title');
      ok(!!dayT63 && dayT63.textContent.trim() === '5월 부서교제', '1225-74: 달력 날짜 상세 팝업 — 「5월 부서교제」 (교제내용 미노출)');
      E.closeDay(); await flush(2);
      await mkEv63('ev63_up', { title: '12월 부서교제', start: '2026-12-24', fellowshipKind: 'dept', fellowshipNote: '감사 나눔' });
      C.ui.tab = 'home'; C.app.render(); await flush(3);
      const upT63 = doc.querySelector('#homeUpList .up-title');
      ok(!!upT63 && upT63.textContent.trim() === '12월 부서교제', '1225-74: 홈 다가오는 일정 — 「12월 부서교제」 (교제내용 미노출)');
      has(doc.querySelector('.up-preview') ? doc.querySelector('.up-preview').textContent : '', '12월 부서교제', '1225-74: 홈 다가오는 일정 미리보기 한 줄 — 제목만');
      ok((doc.querySelector('.up-preview') ? doc.querySelector('.up-preview').textContent : '').indexOf('감사 나눔') < 0, '1225-74: 홈 다가오는 일정 미리보기 — 교제내용 미노출');
      /* 편집 폼은 원래대로 제목·교제내용 분리 · DB 원본 그대로 */
      E.openForm('m63_d_tg'); await flush(2);
      eq([doc.getElementById('evTitle').value, doc.getElementById('evFellowshipNote').value, E.form.prefixKind], ['5월 부서교제', '은혜 나눔', 'dept'], '1225-63: 일정 편집 폼 — 제목·교제내용 분리 유지(괄호 없음)');
      C.closeModal(); await flush(2);
      eq([fb.db.together_events.m63_d_tg.title, fb.db.together_events.m63_d_tg.fellowshipNote], ['5월 부서교제', '은혜 나눔'], '1225-63: DB 원본 ev.title·fellowshipNote 그대로');
    } finally {
      win.fetch = realFetch63;
      restore63();
      F.open = {}; F.form = null; F._posterLink = null; F._syncPick = null;
      E.state = { q: '', typeId: 'all', typeIds: [], cal: false, ym: '' };
      E.form = null; E.day = null;
      F.state = { events: { q: '', from: '', to: '' }, monthly: { q: '', from: '', to: '' }, officer: { q: '', from: '', to: '', kind: '' }, visit: { q: '', from: '', to: '' }, dept: { q: '', from: '', to: '' } };
      C.ui.tab = 'home'; C.ui.fellowshipType = 'events';
      try { C.closeModal(); } catch (err) {}
      if (C._layers) C._layers = [];
      if (C._ignorePop) C._ignorePop = 0;
      try { while (doc.body.classList.contains('modal-open')) doc.body.classList.remove('modal-open'); } catch (err) {}
      await flush(8);
    }
  }

  /* ============ 30.20. 1225-74: 일정 머리말 추가글 괄호 형식 — compose/parse/displayTitle · 달력·일정카드·날짜팝업·홈·월간교제록·불러오기 모달·연동 박스 ============ */
  console.log('30.20) 1225-74 머리말 추가글 괄호 형식 — compose·parse·displayTitle · 달력·교제록·월간교제록 전 화면');
  {
    const E = C.events;
    const idx64 = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
    const sw64 = fs.readFileSync(path.join(ROOT, 'sw.js'), 'utf8');
    const core64 = fs.readFileSync(path.join(ROOT, 'core.js'), 'utf8');
    const fel64 = fs.readFileSync(path.join(ROOT, 'fellowship.js'), 'utf8');
    const ev64 = fs.readFileSync(path.join(ROOT, 'events.js'), 'utf8');
    const app64 = fs.readFileSync(path.join(ROOT, 'app.js'), 'utf8');
    has(idx64, 'styles.css?v=1225-80', '1225-74: index.html styles.css?v=1225-80');
    has(idx64, 'fellowship.js?v=1225-80', '1225-74: index.html fellowship.js?v=1225-80');
    has(idx64, 'events.js?v=1225-80', '1225-74: index.html events.js?v=1225-80');
    has(idx64, 'app.js?v=1225-80', '1225-74: index.html app.js?v=1225-80');
    has(sw64, "var CACHE = 'together-v1225-80'", '1225-74: sw.js CACHE together-v1225-80');
    has(core64, "C.VERSION = '1225-80';", '1225-74: core.js VERSION 1225-74');
    eq(C.VERSION, '1225-80', '1225-74: core VERSION 1225-74');
    has(ev64, 'E.displayTitle = function (ev)', '1225-74: E.displayTitle 표시 헬퍼');
    has(ev64, 'C.fellowship.parseEventTitle({ title: raw })', '1225-74: displayTitle — 제목 머리말을 parseEventTitle 로 정규화');
    has(fel64, 'F.stripEventExtraParens = function (s)', '1225-74: F.stripEventExtraParens — 추가글 바깥 괄호 1겹 제거');
    has(fel64, 'F.composeEventTitle = function (kind, extra)', '1225-74: F.composeEventTitle 괄호 형식 조합');
    has(fel64, 'F.parseEventTitle = function (evOrTitle, kindArg)', '1225-74: F.parseEventTitle 괄호·공백·붙여쓰기 파싱');
    has(fel64, 'F.eventPrefixTitle = function (evOrTitle)', '1225-74: F.eventPrefixTitle — 교제내용 제외 괄호 제목 정규화');
    has(fel64, 'F.eventDisplayTitle = function (ev)', '1225-74: F.eventDisplayTitle — 일정 제목 표시 대표 헬퍼');
    has(fel64, 'F.fmDeptLine = function (it)', '1225-74: F.fmDeptLine — 월간 부서교제 제목 줄 + 교제 내용 아랫줄 2칸 들여쓰기');
    has(fel64, '📅 ' + "' + F._fmMd(ev.start) + ' ' + F.eventDisplayTitle(ev)", '1225-74: 연동 박스 표시(eventLinkLine) — displayTitle 적용');
    has(fel64, "return range + ' · ' + F.eventDisplayTitle(ev);", '1225-74: eventLabel — displayTitle 적용');
    has(fel64, "'<span class=\"f-sync-title\">' + C.esc(F.eventDisplayTitle(ev)) + '</span>' +", '1225-74: 불러오기 모달 행 — displayTitle 적용');
    has(fel64, 'var title = F.eventPrefixTitle(ev);', '1225-74: 월간 부서심방·부서교제 — eventPrefixTitle 적용');
    has(fel64, 'var t = F.eventPrefixTitle(ev);', '1225-74: 월간 부서교제 — eventPrefixTitle 적용');
    has(fel64, 'var t = F.eventPrefixTitle(ev) || \'임원교제\';', '1225-74: 월간 임원교제 — eventPrefixTitle 적용');
    has(app64, 'Ev.displayTitle(ev)', '1225-74: 홈 다가오는 일정 — displayTitle 유지');
    has(app64, 'Ev.displayTitle(near)', '1225-74: 홈 미리보기 한 줄 — displayTitle 유지');

    /* ---------- ① composeEventTitle — 괄호 형식 3종(추가글 있음/없음/이미 괄호) ---------- */
    eq(F.composeEventTitle('dept', '동계준비'), '부서교제 (동계준비)', '1225-74: 조합 — 부서교제 (동계준비)');
    eq(F.composeEventTitle('officer', '동계준비'), '임원교제 (동계준비)', '1225-74: 조합 — 임원교제 (동계준비)');
    eq(F.composeEventTitle('visit', '김OO'), '부서심방 (김OO)', '1225-74: 조합 — 부서심방 (김OO)');
    eq(F.composeEventTitle('dept', ''), '부서교제', '1225-74: 추가글 없음 — 부서교제');
    eq(F.composeEventTitle('officer', '   '), '임원교제', '1225-74: 공백 추가글 — 임원교제');
    eq(F.composeEventTitle('visit', ''), '부서심방', '1225-74: 추가글 없음 — 부서심방');
    eq(F.composeEventTitle('dept', '(동계준비)'), '부서교제 (동계준비)', '1225-74: 이미 바깥 괄호 추가글 — 중복 ((…)) 없이 1겹');
    eq(F.composeEventTitle('officer', ' (동계준비) '), '임원교제 (동계준비)', '1225-74: 공백 둘러싼 괄호 추가글 — 1겹만');
    eq(F.composeEventTitle('visit', '（김OO）'), '부서심방 (김OO)', '1225-74: 전각 괄호 추가글 — 1겹만');
    eq(F.composeEventTitle('officer', '((동계준비))'), '임원교제 (동계준비)', '1225-74: 겹친 괄호 추가글 — 1겹으로 정리');
    eq(F.composeEventTitle('officer', '동계준비 (초안)'), '임원교제 (동계준비 (초안))', '1225-74: 안쪽 괄호는 보존');
    eq(F.composeEventTitle('dept', '부서교제 (동계준비)'), '부서교제 (동계준비)', '1225-74: 추가글에 머리말을 또 적어도 머리말 중복 없음');
    eq(F.composeEventTitle('visit', '부서심방 김OO'), '부서심방 (김OO)', '1225-74: 추가글에 머리말을 또 적어도 중복 없음(괄호 형식)');
    eq(F.composeEventTitle('officer', '임원교제'), '임원교제', '1225-74: 추가글이 머리말뿐이면 머리말만');
    eq(F.composeEventTitle('', '청년회 겨울 수련회'), '청년회 겨울 수련회', '1225-74: 없음 — 입력 제목 그대로');
    eq(F.composeEventTitle('dept', null), '부서교제', '1225-74: null 추가글 — 머리말만');

    /* ---------- ② parseEventTitle — 새 괄호·기존 공백·붙여쓴 형식 왕복 ---------- */
    eq(F.parseEventTitle({ title: '임원교제 (동계준비)' }), { kind: 'officer', extra: '동계준비' }, '1225-74: 파싱 — 임원교제 (동계준비) → 동계준비');
    eq(F.parseEventTitle({ title: '임원교제 동계준비' }), { kind: 'officer', extra: '동계준비' }, '1225-74: 파싱 — 임원교제 동계준비(기존 공백) → 동계준비');
    eq(F.parseEventTitle({ title: '임원교제(최)' }), { kind: 'officer', extra: '최' }, '1225-74: 파싱 — 임원교제(최)(붙여쓰기) → 최');
    eq(F.parseEventTitle({ title: '부서교제 (최)' }), { kind: 'dept', extra: '최' }, '1225-74: 파싱 — 부서교제 (최) → 최');
    eq(F.parseEventTitle({ title: '부서심방 (김OO)' }), { kind: 'visit', extra: '김OO' }, '1225-74: 파싱 — 부서심방 (김OO) → 김OO');
    eq(F.parseEventTitle({ title: '부서심방 김OO' }), { kind: 'visit', extra: '김OO' }, '1225-74: 파싱 — 부서심방 김OO(기존 공백) → 김OO');
    eq(F.parseEventTitle({ title: '부서심방(김OO)' }), { kind: 'visit', extra: '김OO' }, '1225-74: 파싱 — 부서심방(김OO)(붙여쓰기) → 김OO');
    eq(F.parseEventTitle({ title: '부서교제' }), { kind: 'dept', extra: '' }, '1225-74: 파싱 — 머리말만 → 추가글 빈 값');
    eq(F.parseEventTitle({ title: '부서교제 (동계준비)' }, 'dept'), { kind: 'dept', extra: '동계준비' }, '1225-74: 파싱 — 문자열 제목 + kind 인자');
    eq(F.parseEventTitle('부서심방 김OO', 'visit'), { kind: 'visit', extra: '김OO' }, '1225-74: 파싱 — (title, kind) 문자열 인자 공백 형식');
    eq(F.parseEventTitle({ title: '봄 나들이', fellowshipKind: 'officer' }), { kind: 'officer', extra: '봄 나들이' }, '1225-74: 파싱 — 머리말 없는 제목 + fellowshipKind');
    eq(F.parseEventTitle({ title: '부서교제 봄 소풍', fellowshipPrefix: 'dept' }), { kind: 'dept', extra: '봄 소풍' }, '1225-74: 파싱 — fellowshipPrefix 필드 호환');
    eq(F.parseEventTitle({ title: '청년회 겨울 수련회' }), { kind: '', extra: '청년회 겨울 수련회' }, '1225-74: 파싱 — 일반 제목은 머리말 없음');
    /* 왕복: compose → parse */
    eq(F.parseEventTitle({ title: F.composeEventTitle('officer', '(동계준비)') }), { kind: 'officer', extra: '동계준비' }, '1225-74: 왕복 — 임원교제 + (동계준비) → 파싱 동계준비');
    eq(F.parseEventTitle({ title: F.composeEventTitle('visit', '김OO') }), { kind: 'visit', extra: '김OO' }, '1225-74: 왕복 — 부서심방 (김OO) → 파싱 김OO');
    eq(F.parseEventTitle({ title: F.composeEventTitle('dept', '') }), { kind: 'dept', extra: '' }, '1225-74: 왕복 — 부서교제(추가글 없음) → 파싱 빈 값');

    /* ---------- ③ displayTitle — 기존 공백 형식 정규화 + 교제내용 괄호 중복 금지 ---------- */
    const dispRaw64 = { id: 'x', typeId: 'together', title: '임원교제 동계준비', start: '2027-01-10', fellowshipKind: 'officer' };
    eq(E.displayTitle(dispRaw64), '임원교제 (동계준비)', '1225-74: displayTitle — 공백 형식 임원교제 동계준비 → 임원교제 (동계준비)');
    eq(dispRaw64.title, '임원교제 동계준비', '1225-74: displayTitle — 원본 객체 title 불변');
    eq(E.displayTitle({ typeId: 'together', title: '부서심방 김OO', start: '2027-01-12', fellowshipKind: 'visit' }), '부서심방 (김OO)', '1225-74: displayTitle — 부서심방 김OO → 부서심방 (김OO)');
    eq(E.displayTitle({ typeId: 'together', title: '임원교제(최)', start: '2027-01-11', fellowshipKind: 'officer' }), '임원교제 (최)', '1225-74: displayTitle — 붙여쓴 임원교제(최) → 임원교제 (최)');
    eq(E.displayTitle({ typeId: 'together', title: '임원교제 (동계준비)', start: '2027-01-10', fellowshipKind: 'officer' }), '임원교제 (동계준비)', '1225-74: displayTitle — 이미 괄호 형식 → 그대로(중복 없음)');
    eq(E.displayTitle({ typeId: 'together', title: '부서교제 동계준비', start: '2027-01-16', fellowshipKind: 'dept', fellowshipNote: '은혜 나눔' }), '부서교제 (동계준비)', '1225-74: displayTitle — 부서교제 추가글 + 교제내용 → 교제내용 붙이지 않고 「부서교제 (추가글)」만');
    eq(E.displayTitle({ typeId: 'together', title: '부서교제 (동계준비)', start: '2027-01-16', fellowshipKind: 'dept', fellowshipNote: '동계준비' }), '부서교제 (동계준비)', '1225-74: displayTitle — 추가글과 교제내용 같아도 괄호 형식 그대로');
    eq(E.displayTitle({ typeId: 'together', title: '부서교제 동계준비', start: '2027-01-16', fellowshipKind: 'dept', fellowshipNote: '동계준비' }), '부서교제 (동계준비)', '1225-74: displayTitle — 공백 형식 추가글 정규화 · 교제내용 미붙임');
    eq(E.displayTitle({ typeId: 'together', title: '부서교제', start: '2027-01-16', fellowshipKind: 'dept', fellowshipNote: '은혜 나눔' }), '부서교제', '1225-74: displayTitle — 추가글 없음 + 교제내용 → 제목만(교제내용 미노출)');
    eq(E.displayTitle({ typeId: 'together', title: '5월 부서교제', start: '2027-05-01', fellowshipKind: 'dept', fellowshipNote: '은혜 나눔' }), '5월 부서교제', '1225-74: displayTitle — 머리말 아닌 제목은 그대로 · 교제내용 미노출');
    eq(E.displayTitle({ typeId: 'together', title: '임원교제 동계준비', start: '2027-01-10', fellowshipKind: 'officer', fellowshipNote: '임원 메모' }), '임원교제 (동계준비)', '1225-74: displayTitle — 임원교제는 교제내용 숨김(괄호 제목만)');
    eq(E.displayTitle({ typeId: 'together', title: '부서심방 김OO', start: '2027-01-12', fellowshipKind: 'visit', fellowshipNote: '심방 메모' }), '부서심방 (김OO)', '1225-74: displayTitle — 부서심방은 교제내용 숨김(괄호 제목만)');
    eq(E.displayTitle({ typeId: 'together', title: '', start: '2027-01-12', fellowshipKind: 'dept', fellowshipNote: '메모' }), '(제목 없음)', '1225-74: displayTitle — 제목 없음(교제내용 미노출)');

    /* ---------- 격리 스냅샷 ---------- */
    if (!C.auth.me() || C.auth.me().id !== 'choe') { try { Auth._doLogout(); } catch (err) {} await Auth.login('choe', '5678', true); }
    const me64 = C.auth.me();
    const snap64 = {
      events: JSON.parse(JSON.stringify(fb.db.together_events || {})),
      fellowship: JSON.parse(JSON.stringify(fb.db.together_fellowship || {})),
      meta: JSON.parse(JSON.stringify(fb.db.together_meta || {})),
      members: JSON.parse(JSON.stringify(fb.db.together_members || {}))
    };
    const restore64 = () => {
      ['together_events', 'together_fellowship', 'together_meta', 'together_members'].forEach((k, i) => {
        const src = [snap64.events, snap64.fellowship, snap64.meta, snap64.members][i];
        fb.db[k] = JSON.parse(JSON.stringify(src));
        C.data[k] = JSON.parse(JSON.stringify(src));
      });
    };
    const realFetch64 = win.fetch;
    const types64 = [
      { id: 'church', name: '교회', color: '#2563eb', bg: '#dbeafe' },
      { id: 'youth', name: '청년회', color: '#16a34a', bg: '#dcfce7' },
      { id: 'together', name: '동행부', color: '#7c3aed', bg: '#ede9fe' },
      { id: 'nation', name: '전국', color: '#d97706', bg: '#fef3c7' }
    ];
    const foTypes64 = [
      { id: 'dept_off', name: '동행부 임원교제', color: '#2563eb' },
      { id: 'all_off', name: '청년전체 임원교제', color: '#059669' },
      { id: 'head_off', name: '부서장 임원교제', color: '#7c3aed' }
    ];
    const mkEv64 = async (id, obj) => {
      await C.db.set('together_events/' + id, Object.assign({ typeId: 'together', end: '', time: '', place: '', note: '', checklist: [], author: '최성영', authorKey: me64.key, createdAt: 1 }, obj));
      await flush(2);
    };
    try {
      await C.db.set('together_events', { _types: JSON.parse(JSON.stringify(types64)) });
      await C.db.set('together_fellowship', {});
      await C.db.set('together_meta', { officer_types: JSON.parse(JSON.stringify(foTypes64)) });
      await C.db.set('together_members', {});
      E.state = { q: '', typeId: 'all', typeIds: [], cal: false, ym: '' };
      E.form = null; E.day = null;
      F.state = { events: { q: '', from: '', to: '' }, monthly: { q: '', from: '', to: '' }, officer: { q: '', from: '', to: '', kind: '' }, visit: { q: '', from: '', to: '' }, dept: { q: '', from: '', to: '' } };
      F.open = {}; F.form = null; F._posterLink = null; F._syncPick = null; F.monthlyYm = '';
      C.ui.tab = 'fellowship'; C.ui.fellowshipType = 'events';
      await flush(4);

      /* 기존 DB(공백 형식) 그대로 저장된 일정 픽스처 — 절대 수정하지 않는다 */
      await mkEv64('e64_off_old', { title: '임원교제 동계준비', start: '2027-01-10', fellowshipKind: 'officer' });
      await mkEv64('e64_vis_old', { title: '부서심방 김OO', start: '2027-01-12', fellowshipKind: 'visit' });
      await mkEv64('e64_dept_old', { title: '부서교제 동계준비', start: '2027-01-16', fellowshipKind: 'dept', fellowshipNote: '은혜 나눔' });
      await mkEv64('e64_dept_same', { title: '부서교제 동계준비', start: '2027-01-17', fellowshipKind: 'dept', fellowshipNote: '동계준비' });
      await mkEv64('e64_new', { title: '부서교제 (겨울 나들이)', start: '2027-01-19', fellowshipKind: 'dept' });
      await mkEv64('e64_paren_old', { title: '임원교제(최)', start: '2027-01-11', fellowshipKind: 'officer' });
      await mkEv64('e64_plain', { title: '동행부 정기 모임', start: '2027-01-20' });
      await mkEv64('e64_home', { title: '임원교제 동계수련회', start: '2026-12-24', fellowshipKind: 'officer' });
      await mkEv64('e64_home_dept', { title: '부서교제 송년모임', start: '2026-12-25', fellowshipKind: 'dept', fellowshipNote: '감사 나눔' });
      await mkEv64('e64_edit', { title: '부서교제 (봄 소풍)', start: '2027-01-22', fellowshipKind: 'dept' });
      await flush(4);
      const logStart64 = fb.log.length;

      /* ---------- ④ 달력 칸 칩 ---------- */
      C.ui.tab = 'fellowship'; C.ui.fellowshipType = 'events';
      E.state = { q: '', typeId: 'all', typeIds: [], cal: true, ym: '2027-01' };
      F.render(doc.getElementById('app')); await flush(3);
      const barOff64 = doc.querySelector('.ev-cal-bar[data-eid="e64_off_old"]');
      ok(!!barOff64 && barOff64.textContent.trim() === '임원교제 (동계준비)', '1225-74: 달력 칩 — 기존 공백 제목 임원교제 동계준비 → 「임원교제 (동계준비)」 (' + (barOff64 ? barOff64.textContent.trim() : '없음') + ')');
      const barVis64 = doc.querySelector('.ev-cal-bar[data-eid="e64_vis_old"]');
      ok(!!barVis64 && barVis64.textContent.trim() === '부서심방 (김OO)', '1225-74: 달력 칩 — 부서심방 김OO → 「부서심방 (김OO)」');
      const barDept64 = doc.querySelector('.ev-cal-bar[data-eid="e64_dept_old"]');
      ok(!!barDept64 && barDept64.textContent.trim() === '부서교제 (동계준비)', '1225-74: 달력 칩 — 부서교제 추가글 → 「부서교제 (동계준비)」 · 교제내용 미노출 (' + (barDept64 ? barDept64.textContent.trim() : '없음') + ')');
      const barParen64 = doc.querySelector('.ev-cal-bar[data-eid="e64_paren_old"]');
      ok(!!barParen64 && barParen64.textContent.trim() === '임원교제 (최)', '1225-74: 달력 칩 — 붙여쓴 임원교제(최) → 「임원교제 (최)」');
      const barSame64 = doc.querySelector('.ev-cal-bar[data-eid="e64_dept_same"]');
      ok(!!barSame64 && barSame64.textContent.trim() === '부서교제 (동계준비)', '1225-74: 달력 칩 — 추가글과 교제내용 같아도 괄호 제목만 표시');
      ok(barOff64 && barOff64.getAttribute('title').indexOf('임원교제 (동계준비)') >= 0, '1225-74: 달력 칩 title 속성도 괄호 형식');

      /* ---------- ⑤ 일정 카드 ---------- */
      E.state = { q: '', typeId: 'all', typeIds: [], cal: false, ym: '' };
      F.render(doc.getElementById('app')); await flush(3);
      const cardOff64 = doc.querySelector('.ev-card[data-id="e64_off_old"] .ev-card-title');
      ok(!!cardOff64 && cardOff64.textContent.trim() === '임원교제 (동계준비)', '1225-74: 일정 카드 — 「임원교제 (동계준비)」');
      const cardVis64 = doc.querySelector('.ev-card[data-id="e64_vis_old"] .ev-card-title');
      ok(!!cardVis64 && cardVis64.textContent.trim() === '부서심방 (김OO)', '1225-74: 일정 카드 — 「부서심방 (김OO)」');
      const cardDept64 = doc.querySelector('.ev-card[data-id="e64_dept_old"] .ev-card-title');
      ok(!!cardDept64 && cardDept64.textContent.trim() === '부서교제 (동계준비)', '1225-74: 일정 카드 — 「부서교제 (동계준비)」 (교제내용 미노출)');
      const cardPlain64 = doc.querySelector('.ev-card[data-id="e64_plain"] .ev-card-title');
      ok(!!cardPlain64 && cardPlain64.textContent.trim() === '동행부 정기 모임', '1225-74: 일정 카드 — 머리말 없는 일반 제목 그대로');

      /* ---------- ⑥ 날짜 상세 팝업 ---------- */
      E.openDay('2027-01-10'); await flush(3);
      const dayOff64 = doc.querySelector('.ev-day-item[data-eid="e64_off_old"] .ev-day-title');
      ok(!!dayOff64 && dayOff64.textContent.trim() === '임원교제 (동계준비)', '1225-74: 날짜 상세 팝업 — 「임원교제 (동계준비)」');
      E.closeDay(); await flush(2);
      E.openDay('2027-01-12'); await flush(3);
      const dayVis64 = doc.querySelector('.ev-day-item[data-eid="e64_vis_old"] .ev-day-title');
      ok(!!dayVis64 && dayVis64.textContent.trim() === '부서심방 (김OO)', '1225-74: 날짜 상세 팝업 — 「부서심방 (김OO)」');
      E.closeDay(); await flush(2);

      /* ---------- ⑦ 홈 다가오는 일정 ---------- */
      C.ui.tab = 'home'; C.app.render(); await flush(3);
      const upTitles64 = Array.from(doc.querySelectorAll('#homeUpList .up-title')).map(x => x.textContent.trim());
      ok(upTitles64.indexOf('임원교제 (동계수련회)') >= 0, '1225-74: 홈 다가오는 일정 — 「임원교제 (동계수련회)」 (' + upTitles64.join(' / ') + ')');
      ok(upTitles64.indexOf('부서교제 (송년모임)') >= 0, '1225-74: 홈 다가오는 일정 — 「부서교제 (송년모임)」 (교제내용 미노출) (' + upTitles64.join(' / ') + ')');
      ok(upTitles64.every(x => x.indexOf('감사 나눔') < 0), '1225-74: 홈 다가오는 일정 — 교제내용(감사 나눔) 미노출');
      has(doc.querySelector('.up-preview') ? doc.querySelector('.up-preview').textContent : '', '임원교제 (동계수련회)', '1225-74: 홈 미리보기 한 줄 — 「임원교제 (동계수련회)」');

      /* ---------- ⑧ 월간교제록(집계·줄·화면) ---------- */
      eq(F.fmOfficerItems('2027-01').map(x => x.title), ['임원교제 (동계준비)', '임원교제 (최)'], '1225-74: 월간 임원교제 — 괄호 제목으로 정규화');
      eq(F.fmOfficerItems('2027-01').map(x => x.text), ['임원교제 (동계준비)', '임원교제 (최)'], '1225-74: 월간 임원교제 줄 — 괄호 제목만');
      eq(F.fmVisitItems('2027-01').map(x => x.title), ['부서심방 (김OO)'], '1225-74: 월간 부서심방 — 부서심방 (김OO)');
      eq(F.fmVisitItems('2027-01').map(x => x.text), ['부서심방 (김OO)'], '1225-74: 월간 부서심방 줄 — 괄호 제목만');
      const fmDept64 = F.fmDeptItems('2027-01');
      eq(fmDept64.map(x => x.text), ['부서교제 (동계준비)', '부서교제 (동계준비)', '부서교제 (겨울 나들이)', '부서교제 (봄 소풍)'], '1225-74: 월간 부서교제 항목 제목 줄 — 괄호 제목만(교제내용 괄호 없음)');
      eq(fmDept64.map(x => x.content), ['은혜 나눔', '동계준비', '', ''], '1225-74: 월간 부서교제 항목 content — 일정 fellowshipNote(비면 빈 값)');
      eq(fmDept64[0].title, '부서교제 (동계준비)', '1225-74: 월간 부서교제 항목 제목 — 괄호 형식');
      eq(fmDept64[1].text.indexOf('(동계준비) (동계준비)') < 0, true, '1225-74: 월간 부서교제 제목 줄 — 추가글·교제내용 중복 괄호 없음');
      const md64 = F.monthlyData('2027-01');
      eq(md64.curOfficerLines, ['1/10 (일) 임원교제 (동계준비)', '1/11 (월) 임원교제 (최)'], '1225-74: 월간교제록 임원교제 줄 — 괄호 형식');
      eq(md64.curVisitLines, ['1/12 (화) 부서심방 (김OO)'], '1225-74: 월간교제록 부서심방 줄 — 괄호 형식');
      ok(md64.curDeptLines.indexOf('1/16 (토) 부서교제 (동계준비)\n  은혜 나눔') >= 0 && md64.curDeptLines.indexOf('1/17 (일) 부서교제 (동계준비)\n  동계준비') >= 0 && md64.curDeptLines.indexOf('1/19 (화) 부서교제 (겨울 나들이)') >= 0, '1225-74: 월간교제록 부서교제 줄 — 제목 줄 + 교제내용 아랫줄 2칸 들여쓰기(' + md64.curDeptLines.join(' / ') + ')');
      F.monthlyYm = '2027-01'; C.ui.tab = 'fellowship'; C.ui.fellowshipType = 'monthly';
      F.render(doc.getElementById('app')); await flush(3);
      has(doc.getElementById('fmCurOfficer').value, '1/10 (일) 임원교제 (동계준비)', '1225-74: 월간교제록 화면 임원교제 칸 — 괄호 표시');
      has(doc.getElementById('fmCurVisit').value, '1/12 (화) 부서심방 (김OO)', '1225-74: 월간교제록 화면 부서심방 칸 — 괄호 표시');
      has(doc.getElementById('fmCurDept').value, '1/16 (토) 부서교제 (동계준비)\n  은혜 나눔', '1225-74: 월간교제록 화면 부서교제 칸 — 제목 줄 + 교제내용 아랫줄 2칸 들여쓰기');
      const fmVisitCell64 = doc.querySelector('#fmCal td[data-date="2027-01-12"] .fm-it-visit');
      ok(!!fmVisitCell64 && fmVisitCell64.textContent.trim() === '부서심방 (김OO)', '1225-74: 월간 달력 칸 부서심방 — 「부서심방 (김OO)」');

      /* ---------- ⑨ 불러오기 모달(교제록 연계) ---------- */
      F.monthlyYm = ''; C.ui.tab = 'fellowship'; C.ui.fellowshipType = 'officer';
      F.openSyncPicker('officer'); await flush(3);
      const syncRowsOff64 = Array.from(doc.querySelectorAll('#fSyncPickList .f-sync-title')).map(x => x.textContent.trim());
      ok(!!doc.getElementById('fSyncPickModal') && syncRowsOff64.indexOf('임원교제 (동계준비)') >= 0 && syncRowsOff64.indexOf('임원교제 (최)') >= 0 && syncRowsOff64.indexOf('임원교제 (동계수련회)') >= 0, '1225-74: 불러오기 모달(임원교제) — 괄호 표시 (' + syncRowsOff64.join(' / ') + ')');
      C.closeModal(); F._syncPick = null; await flush(2);
      F.openSyncPicker('visit'); await flush(3);
      const syncRowsVis64 = Array.from(doc.querySelectorAll('#fSyncPickList .f-sync-title')).map(x => x.textContent.trim());
      ok(syncRowsVis64.indexOf('부서심방 (김OO)') >= 0, '1225-74: 불러오기 모달(부서심방) — 「부서심방 (김OO)」 (' + syncRowsVis64.join(' / ') + ')');
      C.closeModal(); F._syncPick = null; await flush(2);
      F.openSyncPicker('dept'); await flush(3);
      const syncRowsDept64 = Array.from(doc.querySelectorAll('#fSyncPickList .f-sync-title')).map(x => x.textContent.trim());
      ok(syncRowsDept64.indexOf('부서교제 (동계준비) (은혜 나눔)') < 0 && syncRowsDept64.indexOf('부서교제 (동계준비)') >= 0 && syncRowsDept64.indexOf('부서교제 (겨울 나들이)') >= 0, '1225-74: 불러오기 모달(부서교제) — 괄호 제목만 표시(교제내용 미노출) (' + syncRowsDept64.join(' / ') + ')');
      C.closeModal(); F._syncPick = null; await flush(2);

      /* ---------- ⑩ 교제록 연계 표시 — 📅 M/D 일정 제목 · 연동 박스 ---------- */
      const lvEv64 = Object.assign({ id: 'e64_off_old' }, fb.db.together_events.e64_off_old);
      eq(F.eventLinkLine(lvEv64), '📅 1/10 (일) 임원교제 (동계준비)', '1225-74: 연동 표시(eventLinkLine) — 📅 M/D (요일) 임원교제 (동계준비)');
      ok(F.eventLabel(lvEv64).indexOf('임원교제 (동계준비)') >= 0, '1225-74: eventLabel — 괄호 표시');
      eq(F.eventPickOptionHtml({ id: 'x', title: '부서심방 김OO', start: '2027-01-12' }), '<option value="x">1/12 (화) 부서심방 (김OO)</option>', '1225-74: 일정 선택 드롭다운 옵션 — 괄호 표시');
      await C.db.set('together_fellowship/r64_off', { type: 'officer', date: '2027-01-10', title: '동행부 임원교제', officerType: '동행부 임원교제', officerTypeId: 'dept_off', body: '임원교제 (동계준비)', people: [], photos: [], author: '최성영', authorKey: me64.key, createdAt: 1, eventId: 'e64_off_old' });
      await flush(4);
      F.openForm('officer', 'r64_off'); await flush(4);
      eq((doc.getElementById('fEvCurTxt') || {}).textContent, '📅 1/10 (일) 임원교제 (동계준비)', '1225-74: 연동 박스 — 현재 연결 일정 「📅 1/10 (일) 임원교제 (동계준비)」');
      const optsHtml64 = F.eventLinkOptionsHtml({ type: 'officer', pendingId: 'e64_off_old', recordId: 'r64_off' });
      has(optsHtml64, '현재 연결 · 1/10 (일) 임원교제 (동계준비)', '1225-74: 연동 드롭다운 현재 연결 옵션 — 괄호 표시');
      has(optsHtml64, '1/12 (화) 부서심방 (김OO)', '1225-74: 연동 드롭다운 다른 일정 후보 — 부서심방 (김OO)');
      C.closeModal(); F.form = null; await flush(3);

      /* ---------- ⑩b 교제록 카드·선택 목록 — 기록 제목도 머리말이면 괄호로 (원본 e.title 불변) ---------- */
      eq(F.recordDisplayTitle({ title: '부서심방 김OO' }), '부서심방 (김OO)', '1225-74: recordDisplayTitle — 부서심방 김OO → 부서심방 (김OO)');
      eq(F.recordDisplayTitle({ title: '부서교제 동계준비' }), '부서교제 (동계준비)', '1225-74: recordDisplayTitle — 부서교제 동계준비 → 부서교제 (동계준비)');
      eq(F.recordDisplayTitle({ title: '김성도' }), '김성도', '1225-74: recordDisplayTitle — 머리말 아닌 제목 그대로');
      await C.db.set('together_fellowship/r64_visit', { type: 'visit', date: '2027-01-12', title: '부서심방 김OO', body: '부서심방 김OO\n격려의 시간', people: ['김OO'], photos: [], author: '최성영', authorKey: me64.key, createdAt: 2, eventId: 'e64_vis_old' });
      await C.db.set('together_fellowship/r64_dept', { type: 'dept', date: '2027-01-16', title: '부서교제 동계준비', body: '2027년 1월 16일 (토) 부서교제 (동계준비)\n은혜 나눔', people: [], photos: [], author: '최성영', authorKey: me64.key, createdAt: 3, eventId: 'e64_dept_old' });
      await flush(4);
      const htmlVis64 = F.listHtml('visit');
      ok(htmlVis64.indexOf('부서심방 (김OO)') >= 0 && htmlVis64.indexOf('부서심방 김OO<') < 0, '1225-74: 심방교제 카드 제목 — 기존 공백 형식 기록도 「부서심방 (김OO)」로 표시');
      const htmlDept64 = F.listHtml('dept');
      ok(htmlDept64.indexOf('부서교제 (동계준비)') >= 0 && htmlDept64.indexOf('부서교제 동계준비<') < 0, '1225-74: 부서교제 카드 제목 — 기존 공백 형식 기록도 「부서교제 (동계준비)」로 표시');
      eq(E.fellowshipLabel({ type: 'visit', date: '2027-01-12', title: '부서심방 김OO' }), '2027-01-12 · 심방 교제록 · 부서심방 (김OO)', '1225-74: 교제록 선택 라벨 — 기록 제목도 괄호 표시');
      eq([fb.db.together_fellowship.r64_visit.title, fb.db.together_fellowship.r64_dept.title], ['부서심방 김OO', '부서교제 동계준비'], '1225-74: 교제록 기록 원본 title 그대로(표시만 정규화)');

      /* ---------- ⑪ DB 원본 불변(표시 정규화만 · 운영 DB write 0) ---------- */
      eq([fb.db.together_events.e64_off_old.title, fb.db.together_events.e64_vis_old.title, fb.db.together_events.e64_dept_old.title, fb.db.together_events.e64_dept_same.title, fb.db.together_events.e64_paren_old.title],
        ['임원교제 동계준비', '부서심방 김OO', '부서교제 동계준비', '부서교제 동계준비', '임원교제(최)'], '1225-74: 표시 정규화 후에도 기존 DB ev.title 원본 그대로');
      eq([C.data.together_events.e64_off_old.title, C.data.together_events.e64_vis_old.title], ['임원교제 동계준비', '부서심방 김OO'], '1225-74: 로컬 미러 ev.title 도 원본 그대로');
      const writes64 = fb.log.slice(logStart64).filter(x => x.m !== 'GET' && x.p === 'together_events');
      eq(writes64.length, 0, '1225-74: 표시·모달·연동 박스 확인 중 together_events 쓰기 0건');

      /* ---------- ⑫ 일정 폼 미리보기·저장·수정 열기(파싱 왕복) ---------- */
      E.openForm(); await flush(2);
      E.setPrefix('officer');
      setInputs({ evTitle: '동계준비' }); E.updatePrefixPreview();
      has(doc.getElementById('evPrefixPreview').textContent, '저장 제목: 임원교제 (동계준비)', '1225-74: 일정 폼 미리보기 — 저장 제목: 임원교제 (동계준비)');
      setInputs({ evTitle: '(동계준비)' }); E.updatePrefixPreview();
      eq(doc.getElementById('evPrefixPreview').textContent.replace(/\s+/g, ' ').trim(), '저장 제목: 임원교제 (동계준비)', '1225-74: 일정 폼 미리보기 — 괄호 적어도 중복 없이 한 겹');
      E.setPrefix('visit');
      setInputs({ evTitle: '김OO' }); E.updatePrefixPreview();
      has(doc.getElementById('evPrefixPreview').textContent, '저장 제목: 부서심방 (김OO)', '1225-74: 일정 폼 미리보기 — 저장 제목: 부서심방 (김OO)');
      E.setPrefix('dept');
      setInputs({ evTitle: '' }); E.updatePrefixPreview();
      has(doc.getElementById('evPrefixPreview').textContent, '저장 제목: 부서교제', '1225-74: 일정 폼 미리보기 — 추가글 비면 부서교제');
      /* 저장: 추가글에 괄호를 적어 넣어도 1겹만 */
      E.setPrefix('officer');
      setInputs({ evTitle: '(겨울 수련회)', evType: 'together', evStart: '2027-02-06', evEnd: '', evPlace: '청년부실', evNote: '', evFellowshipNote: '' });
      await E.saveForm(); await flush(10);
      const evNew64 = Object.entries(fb.db.together_events || {}).find(([k, v]) => k.charAt(0) !== '_' && v && v.title === '임원교제 (겨울 수련회)');
      ok(!!evNew64 && evNew64[1].fellowshipKind === 'officer', '1225-74: 저장 — 추가글 「(겨울 수련회)」 → 제목 「임원교제 (겨울 수련회)」 1겹 · fellowshipKind=officer');
      const recNew64 = Object.entries(fb.db.together_fellowship || {}).find(([, v]) => v && v.eventId === (evNew64 && evNew64[0]));
      ok(!!recNew64 && recNew64[1].title === '임원교제 (겨울 수련회)' && recNew64[1].body === '임원교제 (겨울 수련회)', '1225-74: 자동 교제록 제목·본문 — 「임원교제 (겨울 수련회)」');
      if (evNew64) {
        E.openForm(evNew64[0]); await flush(2);
        eq([doc.querySelector('#evPrefixSeg .seg-btn.active').getAttribute('data-pkind'), doc.getElementById('evTitle').value], ['officer', '겨울 수련회'], '1225-74: 새 괄호 제목 수정 열기 — 임원교제 칩 + 추가글 「겨울 수련회」');
        has(doc.getElementById('evPrefixPreview').textContent, '저장 제목: 임원교제 (겨울 수련회)', '1225-74: 수정 열기 미리보기 — 저장 제목: 임원교제 (겨울 수련회)');
        C.closeModal(); await flush(2);
      }
      /* 기존 공백 형식·붙여쓰기 형식 수정 열기 파싱 */
      E.openForm('e64_off_old'); await flush(2);
      eq([doc.querySelector('#evPrefixSeg .seg-btn.active').getAttribute('data-pkind'), doc.getElementById('evTitle').value], ['officer', '동계준비'], '1225-74: 수정 열기(기존 공백) — 임원교제 동계준비 → 임원교제 칩 + 「동계준비」');
      has(doc.getElementById('evPrefixPreview').textContent, '저장 제목: 임원교제 (동계준비)', '1225-74: 수정 열기(기존 공백) 미리보기 — 임원교제 (동계준비)');
      C.closeModal(); await flush(2);
      E.openForm('e64_vis_old'); await flush(2);
      eq([doc.querySelector('#evPrefixSeg .seg-btn.active').getAttribute('data-pkind'), doc.getElementById('evTitle').value], ['visit', '김OO'], '1225-74: 수정 열기(기존 공백) — 부서심방 김OO → 부서심방 칩 + 「김OO」');
      C.closeModal(); await flush(2);
      E.openForm('e64_paren_old'); await flush(2);
      eq([doc.querySelector('#evPrefixSeg .seg-btn.active').getAttribute('data-pkind'), doc.getElementById('evTitle').value], ['officer', '최'], '1225-74: 수정 열기(붙여쓰기) — 임원교제(최) → 임원교제 칩 + 「최」');
      C.closeModal(); await flush(2);
      E.openForm('e64_dept_same'); await flush(2);
      eq([doc.querySelector('#evPrefixSeg .seg-btn.active').getAttribute('data-pkind'), doc.getElementById('evTitle').value, doc.getElementById('evFellowshipNote').value], ['dept', '동계준비', '동계준비'], '1225-74: 수정 열기(괄호 머리말 + 같은 교제내용) — 칩 dept · 추가글·교제내용 각각 유지');
      has(doc.getElementById('evPrefixPreview').textContent, '저장 제목: 부서교제 (동계준비)', '1225-74: 수정 열기 미리보기 — 부서교제 (동계준비)');
      C.closeModal(); await flush(2);
      /* 기존 픽스처 DB 원본은 여전히 그대로 */
      eq([fb.db.together_events.e64_off_old.title, fb.db.together_events.e64_vis_old.title, fb.db.together_events.e64_paren_old.title], ['임원교제 동계준비', '부서심방 김OO', '임원교제(최)'], '1225-74: 수정 폼 열기·표시 후에도 DB 원본 ev.title 그대로');
    } finally {
      win.fetch = realFetch64;
      restore64();
      F.open = {}; F.form = null; F._posterLink = null; F._syncPick = null; F.monthlyYm = '';
      E.state = { q: '', typeId: 'all', typeIds: [], cal: false, ym: '' };
      E.form = null; E.day = null;
      F.state = { events: { q: '', from: '', to: '' }, monthly: { q: '', from: '', to: '' }, officer: { q: '', from: '', to: '', kind: '' }, visit: { q: '', from: '', to: '' }, dept: { q: '', from: '', to: '' } };
      C.ui.tab = 'home'; C.ui.fellowshipType = 'events';
      try { C.closeModal(); } catch (err) {}
      if (C._layers) C._layers = [];
      if (C._ignorePop) C._ignorePop = 0;
      try { while (doc.body.classList.contains('modal-open')) doc.body.classList.remove('modal-open'); } catch (err) {}
      await flush(8);
    }
  }

  /* ============ 30.21. 1225-74: 벌금현황 주차별 이동 · 시작일부터 연도가 바뀌어도 누적 벌금/정산 유지 ============ */
  console.log('30.21) 1225-74 벌금현황 주차 이동 · 연도 무관 누적 벌금·정산');
  {
    if (!C.auth.me() || C.auth.me().id !== 'choe') { try { Auth._doLogout(); } catch (err) {} await Auth.login('choe', '5678', true); }
    const ms65 = fs.readFileSync(path.join(ROOT, 'missions.js'), 'utf8');
    const css65 = fs.readFileSync(path.join(ROOT, 'styles.css'), 'utf8');
    has(ms65, 'M.fineCumRange = function', '1225-74: fineCumRange — 시작일~오늘 누적 범위');
    has(ms65, 'M.fineCumSummary = function', '1225-74: fineCumSummary — 연도 무관 누적 요약');
    has(ms65, 'M.fineSettleEntriesAll = function', '1225-74: fineSettleEntriesAll — 모든 연도 정산 합산');
    has(ms65, 'M.goCurrentWeek = function', '1225-74: goCurrentWeek 이번 주 버튼');
    has(ms65, '💰 누적 벌금 요약', '1225-74: 내 미션 카드 제목 누적 벌금 요약');
    has(css65, '.week-current-range', '1225-74: 주차 라벨 CSS');

    const todayBefore65 = C.today;
    const cfgSnap65 = fb.get('together_mission_config');
    const pieceSnap65 = fb.get('together_mission_piece') || {};
    const thanksSnap65 = fb.get('together_mission_thanks') || {};
    const prayerSnap65 = fb.get('together_mission_prayer') || {};
    const mchSnap65 = fb.get('together_mission_mcheyne') || {};
    const kindBefore65 = M.periodKind, weekBefore65 = M.periodWeek, feedBefore65 = M.feedKind;
    try {
      C.today = () => '2027-01-10'; // 일요일 — 2026년 12월 → 2027년 1월 연도 경계
      await C.db.set('together_mission_config', {
        startDate: '2026-12-21',
        participants: { [ownerKey]: true },
        piece: { freq: 'daily', fine: 1000, weeklyTarget: 7 },
        prayer: { freq: 'daily', fine: 1000, weeklyTarget: 7 },
        mcheyne: { freq: 'daily', fine: 1000, weeklyTarget: 7 },
        thanks: { freq: 'daily', fine: 1000, weeklyTarget: 7 },
        fineSettlements: {
          '2026': { [ownerKey]: { s65_26: { amount: 10000, date: '2026-12-30', createdAt: 100 } } },
          '2027': { [ownerKey]: { s65_27: { amount: 5000, date: '2027-01-02', createdAt: 200 } } }
        },
        finePaid: { '2026-12-28': { [ownerKey]: { paid: true, paidAt: 123, by: ownerKey } } }
      });
      await C.db.set('together_mission_piece', {});
      await C.db.set('together_mission_thanks', {});
      await C.db.set('together_mission_prayer', {});
      await C.db.set('together_mission_mcheyne', {});
      const okDays65 = ['2026-12-28', '2026-12-29', '2026-12-30', '2026-12-31', '2027-01-04', '2027-01-05'];
      for (const d65 of okDays65) {
        const ts65 = C.parseYmd(d65).getTime() + 12 * 3600000;
        await C.db.set('together_mission_piece/p65_' + d65, { userKey: ownerKey, date: d65, text: '묵상', link: '', createdAt: ts65, late: false });
        await C.db.set('together_mission_thanks/t65_' + d65, { userKey: ownerKey, date: d65, title: '감사', text: '감사합니다', createdAt: ts65, late: false });
        await C.db.set('together_mission_prayer/' + ownerKey + '/' + d65 + '/s1', { completedAt: ts65, late: false });
        await C.db.set('together_mission_mcheyne/' + ownerKey + '/' + d65, { 0: true, 1: true, 2: true, 3: true });
        /* 1225-74: okDays65 는 모두 오늘의 성경 기간(2026-12-28~2027-08-02) 안이라 오늘의 성경도 함께 체크해야 5본문 완료 */
        await C.db.set('together_mission_mcheyne/' + ownerKey + '/_todayBible/' + d65, true);
      }
      await flush(6);

      /* ---------- ① 누적 범위: 기준일~오늘, 연도 경계 없이 합산 ---------- */
      const cr65 = M.fineCumRange();
      eq([cr65.from, cr65.to, cr65.kind], ['2026-12-21', '2027-01-10', 'cum'], '1225-74: 누적 범위 = 시작일 2026-12-21 ~ 오늘 2027-01-10');
      eq([M.periodRange('all').from, M.periodRange('all').to, M.periodRange('all').kind], ['2026-12-21', '2027-01-10', 'cum'], '1225-74: periodRange(all)도 시작일~오늘 누적');
      const repCum65 = M.report(cr65);
      eq(repCum65.users.length, 1, '1225-74: 참여자 1명(격리 픽스처)');
      eq(repCum65.totalFine, 56000, '1225-74: 연도 경계 넘은 누적 벌금 56,000원 (2026 28,000 + 2027 28,000)');
      const roCum65 = repCum65.users[0];
      eq([roCum65.missions.piece.ok, roCum65.missions.piece.fail, roCum65.missions.piece.fine], [6, 14, 14000], '1225-74: 조각말씀 6일 성공·14일 실패·14,000원');
      eq([roCum65.missions.prayer.fail, roCum65.missions.mcheyne.fail, roCum65.missions.thanks.fail], [14, 14, 14], '1225-74: 기도·맥체인·감사일기 모두 14일 실패');
      const repY26_65 = M.report(M.fineYearRange(2026)), repY27_65 = M.report(M.fineYearRange(2027));
      eq([repY26_65.totalFine, repY27_65.totalFine], [28000, 28000], '1225-74: 2026년 28,000원 · 2027년 28,000원 (기존 연도 헬퍼 호환)');
      eq(repY26_65.totalFine + repY27_65.totalFine, repCum65.totalFine, '1225-74: 2026 + 2027 = 누적 합계(끊김 없음)');

      /* ---------- ② 본인 정산: 2026·2027 연도 버킷 모두 합산 · 미정산분 ---------- */
      const sm65 = M.fineCumSummary(ownerKey);
      eq([sm65.allFine, sm65.myFine, sm65.settled, sm65.remaining], [56000, 56000, 15000, 41000], '1225-74: 누적 요약 — 전체/내 벌금 56,000 · 정산 완료 15,000(2026 10,000+2027 5,000) · 미정산 41,000');
      eq([sm65.entries.length, sm65.entries[0].year, sm65.entries[0].amount, sm65.entries[1].year, sm65.entries[1].amount], [2, 2027, 5000, 2026, 10000], '1225-74: 정산 기록 모든 연도 합산·최신순');
      eq([M.fineSettledTotal(2026, ownerKey), M.fineSettledTotal(2027, ownerKey), M.fineSettleTotalsByUserAll()[ownerKey]], [10000, 5000, 15000], '1225-74: 연도별 정산 합계 + 전체 연도 합산 15,000원');
      const smY26_65 = M.fineYearSummary(2026, ownerKey);
      eq([smY26_65.allFine, smY26_65.myFine, smY26_65.settled, smY26_65.remaining], [28000, 28000, 10000, 18000], '1225-74: 기존 fineYearSummary 연도별 헬퍼도 그대로 동작');
      /* 예전 주차별 입금 완료(finePaid)도 연도 경계 넘어 누적 합산에 포함 */
      const fp65 = M.finePaidReport(repCum65, 'all');
      eq([fp65.kind, fp65.totalPaid, fp65.totalUnpaid], ['all', 12000, 44000], '1225-74: finePaid 2026-12-28 주 입금 12,000원 → 누적 미납 44,000원에 반영');

      /* ---------- ③ 내 미션 상단 누적 벌금 요약 카드 ---------- */
      C.ui.tab = 'mission'; C.ui.mView = 'mine'; M.periodKind = 'weekpick';
      M.render(doc.getElementById('app')); await flush(3);
      const card65 = doc.getElementById('myFineSummaryCard');
      ok(!!card65, '1225-74: 내 미션 누적 벌금 요약 카드');
      has(card65.textContent, '누적 벌금 요약', '1225-74: 카드 제목 「누적 벌금 요약」');
      has(card65.querySelector('.card-sub').textContent, '기준일 2026-12-21부터 누적', '1225-74: 부제 기준일 2026-12-21부터 누적');
      has(card65.querySelector('.card-sub').textContent, '연도가 바뀌어도 이어서 합산', '1225-74: 부제 연도가 바뀌어도 이어서 합산');
      ok(!doc.getElementById('myFineYearPrev') && !doc.getElementById('myFineYearNext'), '1225-74: 내 미션 카드 연도 ◀▶ 제거');
      eq([doc.getElementById('myFineAllTotal').textContent, doc.getElementById('myFineMine').textContent, doc.getElementById('myFineSettled').textContent, doc.getElementById('myFineRemain').textContent], ['56,000원', '56,000원', '15,000원', '41,000원'], '1225-74: 카드 4칸 — 전체 56,000 · 내 벌금 56,000 · 정산 15,000 · 미정산 41,000');
      const list65 = doc.getElementById('myFineList');
      has(list65.textContent, '5,000원', '1225-74: 정산 기록 목록 2027년 5,000원 표시');
      has(list65.textContent, '10,000원', '1225-74: 정산 기록 목록 2026년 10,000원 표시');
      eq(Array.from(list65.querySelectorAll('.my-fine-entry')).map(x => x.getAttribute('data-year')), ['2027', '2026'], '1225-74: 정산 기록에 연도 표시(2027·2026)');
      const del27_65 = list65.querySelector('.my-fine-entry[data-year="2027"] .my-fine-del');
      ok(!!del27_65 && del27_65.getAttribute('onclick').indexOf(",2027)") >= 0, '1225-74: 삭제 버튼이 해당 기록의 연도(2027) 경로를 사용');

      /* ---------- ④ 전체 현황 · 벌금 — 주차별 이동 ---------- */
      C.ui.tab = 'mission'; C.ui.mView = 'all'; M.periodKind = 'weekpick'; M.periodWeek = '2027-01-04'; M.feedKind = 'all';
      M.render(doc.getElementById('app')); await flush(3);
      eq(Array.from(doc.querySelectorAll('#app .m-period-seg .seg-btn')).map(b => b.getAttribute('data-period') + ':' + b.textContent), ['weekpick:주차 정산', 'cum:누적'], '1225-74: 기간 탭 = 주차 정산 · 누적');
      eq(doc.getElementById('weekRangeLabel').textContent, '2027년 1월 4일 (월) ~ 1월 10일 (일)', '1225-74: 이번 주 라벨 2027년 1월 4일 ~ 1월 10일');
      has(doc.getElementById('weekTagLabel').textContent, '이번 주', '1225-74: 이번 주 태그(진행 중)');
      ok(doc.getElementById('weekPrev').disabled === false && doc.getElementById('weekNext').disabled === true, '1225-74: 이번 주 — 이전 주 가능 · 다음 주(미래) 비활성');
      ok(!doc.getElementById('weekToday'), '1225-74: 이번 주를 볼 때는 이번 주 버튼 없음');
      eq(doc.getElementById('totalFine').textContent, '16,000원', '1225-74: 이번 주(2027-01-04) 총 정산금 16,000원');
      has(doc.getElementById('weekNavNote').textContent, '기준일 2026-12-21', '1225-74: 주차 이동 안내 — 기준일 시작 주부터');

      M.stepWeek(-1); await flush(2);
      eq(M.periodWeek, '2026-12-28', '1225-74: ◀ 이전 주 → 2026-12-28 주');
      eq(doc.getElementById('weekRangeLabel').textContent, '2026년 12월 28일 (월) ~ 2027년 1월 3일 (일)', '1225-74: 연도 걸친 주 라벨(2026-12-28 ~ 2027-01-03)');
      has(doc.getElementById('weekTagLabel').textContent, '지난주', '1225-74: 지난주 태그');
      eq(doc.getElementById('totalFine').textContent, '12,000원', '1225-74: 2026-12-28 주 총 정산금 12,000원(2027-01-01~03 실패분 포함)');
      ok(!!doc.getElementById('weekToday') && doc.getElementById('weekToday').textContent === '이번 주', '1225-74: 다른 주를 볼 때 「이번 주」 버튼 표시');
      ok(doc.getElementById('weekPrev').disabled === false && doc.getElementById('weekNext').disabled === false, '1225-74: 중간 주 — 이전·다음 주 모두 활성');

      M.stepWeek(-1); await flush(2);
      eq(M.periodWeek, '2026-12-21', '1225-74: ◀ 이전 주 → 2026-12-21 주(시작일 주)');
      eq(doc.getElementById('weekRangeLabel').textContent, '2026년 12월 21일 (월) ~ 12월 27일 (일)', '1225-74: 시작일 주 라벨 2026년 12월 21일 ~ 12월 27일');
      eq(doc.getElementById('totalFine').textContent, '28,000원', '1225-74: 2026-12-21 주 총 정산금 28,000원');
      eq(doc.getElementById('weekDailyTotal').textContent, '28,000원', '1225-74: 2026-12-21 주 일별 미션 합계 28,000원');
      ok(doc.getElementById('weekPrev').disabled === true && doc.getElementById('weekNext').disabled === false, '1225-74: 첫 주(기준일 주) — 이전 주 버튼 비활성 · 다음 주 활성');
      has(doc.getElementById('weekNavNote').textContent, '기준일 이전 날짜는 벌금 미부과', '1225-74: 첫 주 안내 — 기준일 이전 날짜 미부과');
      M.stepWeek(-1); await flush(1);
      eq(M.periodWeek, '2026-12-21', '1225-74: 기준일 이전 주로 더 가지 않음(2026-12-14 주 차단)');

      /* 다음 주 ▶ · 이번 주 버튼 · 미래 주 클램프 */
      M.goCurrentWeek(); await flush(2);
      eq([M.periodWeek, doc.getElementById('totalFine').textContent], ['2027-01-04', '16,000원'], '1225-74: 「이번 주」 버튼 → 2027-01-04 주 복귀');
      M.stepWeek(-1); M.stepWeek(1); await flush(1);
      eq(M.periodWeek, '2027-01-04', '1225-74: ▶ 다음 주 → 2027-01-04 주');
      M.setWeek('2027-01-12'); await flush(1);
      eq(M.periodWeek, '2027-01-04', '1225-74: 미래 날짜 선택 → 이번 주로 클램프(진행 전)');
      M.setWeek('2026-12-30'); await flush(1);
      eq(M.periodWeek, '2026-12-28', '1225-74: 드롭다운 날짜 2026-12-30 → 2026-12-28 주');
      has(doc.getElementById('weekRangeLabel').textContent, '2026년 12월 28일', '1225-74: 주차 선택 라벨 갱신');

      /* 선택 주 상태 유지 — 내 미션/다른 탭 다녀와도 그 주 유지 */
      M.setView('mine'); await flush(1);
      M.setView('all'); await flush(1);
      eq(M.periodWeek, '2026-12-28', '1225-74: 내 미션 다녀와도 선택 주(2026-12-28) 유지');
      has(doc.getElementById('weekRangeLabel').textContent, '2026년 12월 28일', '1225-74: 복귀 화면 주차 라벨도 2026-12-28 주');
      const route65 = C.lsGet(C.ROUTE_KEY, null);
      eq([route65.view.missions.periodKind, route65.view.missions.periodWeek], ['weekpick', '2026-12-28'], '1225-74: 라우트 상태에 선택 주 저장');

      /* ---------- ⑤ 누적 모드 탭 — 전체 기간 합산·연도 구분 없음 ---------- */
      M.setPeriod('cum'); await flush(2);
      ok(!!doc.querySelector('#app .m-period-seg [data-period="cum"].active'), '1225-74: 누적 탭 활성');
      ok(!doc.getElementById('weekSelect') && !doc.getElementById('weekPrev'), '1225-74: 누적 모드 — 주차 이동 버튼 없음');
      has(doc.getElementById('fineCumLabel').textContent, '기준일 2026-12-21 ~ 오늘(2027-01-10)', '1225-74: 누적 헤더 — 기준일 2026-12-21 ~ 오늘(2027-01-10)');
      eq(doc.getElementById('totalFine').textContent, '56,000원', '1225-74: 누적 총 정산금 56,000원');
      has(doc.getElementById('totalFineCard').textContent, '누적 총 정산금', '1225-74: 카드 라벨 누적 총 정산금');
      has(doc.getElementById('weekSettleCard').textContent, '누적 정산표', '1225-74: 누적 정산표');
      has(doc.getElementById('weekSettleCard').textContent, '연도 구분 없이 전 기간 합산', '1225-74: 누적 정산표 부제 — 연도 구분 없이 전 기간 합산');
      eq([doc.getElementById('totalFineSettled').textContent, doc.getElementById('totalFineRemain').textContent], ['15,000원', '41,000원'], '1225-74: 누적 모드 정산 완료 15,000 · 미정산 41,000');
      const row65 = doc.querySelector('.fine-card[data-user="' + ownerKey + '"] .fine-settle-row');
      ok(!!row65 && row65.textContent.indexOf('15,000원') >= 0 && row65.textContent.indexOf('41,000원') >= 0 && row65.textContent.indexOf('(누적)') >= 0, '1225-74: 참여자 카드 정산 완료·미정산분(누적) 표시');

      /* ---------- ⑥ 2027년에 정산 입력 → 2027 버킷 저장 + 누적 합산 · 연도 없이 삭제 조회 ---------- */
      M.openFineSettle(); await flush(2);
      has(doc.getElementById('fineSettleModal').textContent, '기준일 2026-12-21 ~ 오늘 누적', '1225-74: 정산 입력 팝업 — 기준일~오늘 누적 안내');
      setInputs({ fineSettleAmount: '4,000', fineSettleDate: '2027-01-05' });
      ok(M.saveFineSettle() === true, '1225-74: 2027년 정산 입력 저장');
      await flush(8);
      eq([M.fineSettledTotal(2027, ownerKey), M.fineCumSummary(ownerKey).settled, M.fineCumSummary(ownerKey).remaining], [9000, 19000, 37000], '1225-74: 2027년 버킷에 저장되고 누적 정산 19,000 · 미정산 37,000');
      const newEnt65 = M.fineSettleEntries(2027, ownerKey).find(e => e.amount === 4000);
      ok(!!newEnt65, '1225-74: 2027년 버킷에 4,000원 기록 존재');
      M.deleteFineSettlement(newEnt65.id, ownerKey); await flush(2);
      ok(!!doc.getElementById('confirmOk'), '1225-74: 연도 없이 삭제 호출 → 해당 연도(2027) 자동 조회 후 확인창');
      doc.getElementById('confirmOk').click(); await flush(10);
      eq([M.fineSettledTotal(2027, ownerKey), M.fineCumSummary(ownerKey).settled], [5000, 15000], '1225-74: 2027년 정산 기록만 삭제되어 누적 15,000원으로 복귀');
      if (C._ignorePop) C._ignorePop = 0;

      /* ---------- ⑦ 상태 복원 — 기존 year 저장값은 누적으로 해석 ---------- */
      M.restoreViewState({ periodKind: 'year', periodWeek: '2026-12-28', fineYear: 2025, feedKind: 'all', allFilter: { piece: { q: '', who: '' }, thanks: { q: '', who: '' } } });
      eq([M.periodKind, M.periodWeek], ['cum', '2026-12-28'], '1225-74: 예전 year 상태 복원 → 누적 모드');
      M.restoreViewState({ periodKind: 'weekpick', periodWeek: '2026-12-28', feedKind: 'all', allFilter: { piece: { q: '', who: '' }, thanks: { q: '', who: '' } } });
      eq(M.periodKind, 'weekpick', '1225-74: weekpick 상태 복원');
    } finally {
      C.today = todayBefore65;
      if (cfgSnap65 == null) await C.db.del('together_mission_config'); else await C.db.set('together_mission_config', cfgSnap65);
      await C.db.set('together_mission_piece', pieceSnap65);
      await C.db.set('together_mission_thanks', thanksSnap65);
      await C.db.set('together_mission_prayer', prayerSnap65);
      await C.db.set('together_mission_mcheyne', mchSnap65);
      M.periodKind = kindBefore65; M.periodWeek = weekBefore65; M.feedKind = feedBefore65;
      C.ui.tab = 'mission'; C.ui.mView = 'mine';
      try { C.closeModal(); } catch (err) {}
      if (C._layers) C._layers = [];
      if (C._ignorePop) C._ignorePop = 0;
      try { while (doc.body.classList.contains('modal-open')) doc.body.classList.remove('modal-open'); } catch (err) {}
      await flush(8);
    }
  }

  /* ============ 30.23. 1225-74: 일정 「교제 내용」 ↔ 부서교제록 「교제 내용」 양방향 연동 복원 · 달력 등 화면 미노출 · 월간 부서교제 아랫줄 2칸 들여쓰기 ============ */
  console.log('30.23) 1225-74 일정 교제 내용 양방향 연동 · 달력 등 미노출 · 월간 부서교제 아랫줄 들여쓰기');
  {
    const E = C.events;
    const idx67 = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
    const sw67 = fs.readFileSync(path.join(ROOT, 'sw.js'), 'utf8');
    const core67 = fs.readFileSync(path.join(ROOT, 'core.js'), 'utf8');
    const fel67 = fs.readFileSync(path.join(ROOT, 'fellowship.js'), 'utf8');
    const ev67 = fs.readFileSync(path.join(ROOT, 'events.js'), 'utf8');
    const pos67 = fs.readFileSync(path.join(ROOT, 'fellowship-poster.js'), 'utf8');
    const css67 = fs.readFileSync(path.join(ROOT, 'styles.css'), 'utf8');
    has(idx67, 'styles.css?v=1225-80', '1225-74: index.html styles.css?v=1225-80');
    has(idx67, 'fellowship-poster.js?v=1225-80', '1225-74: index.html fellowship-poster.js?v=1225-80');
    has(idx67, 'fellowship.js?v=1225-80', '1225-74: index.html fellowship.js?v=1225-80');
    has(idx67, 'events.js?v=1225-80', '1225-74: index.html events.js?v=1225-80');
    has(sw67, "var CACHE = 'together-v1225-80'", '1225-74: sw.js CACHE together-v1225-80');
    has(core67, "C.VERSION = '1225-80';", '1225-74: core.js VERSION 1225-74');
    eq(C.VERSION, '1225-80', '1225-74: core VERSION 1225-74');

    /* 정적 소스 확인 — 라벨 복원 · 교제 방식 제거 · 양방향 연동 함수 복원 · 월간 들여쓰기 헬퍼 */
    has(ev67, '교제 내용 <span class="muted small">(부서교제록과 양방향 연동 · 달력엔 표시 안 됨)</span>', '1225-74: 일정 폼 라벨 = 교제 내용(부서교제록과 양방향 연동 · 달력엔 표시 안 됨)');
    has(ev67, 'placeholder="부서교제록 교제 내용과 양방향 연동 (달력에는 표시되지 않음)"', '1225-74: 일정 폼 placeholder = 부서교제록 교제 내용과 양방향 연동 (달력에는 표시되지 않음)');
    ok(ev67.indexOf('>교제 방식 <') < 0 && ev67.indexOf('교제 방식 <span') < 0, '1225-74: events.js — 일정 폼 「교제 방식」 라벨 제거');
    ok(ev67.indexOf('예: 조별 나눔, 간증, 찬양교제 등') < 0, '1225-74: events.js — 교제 방식 플레이스홀더 제거');
    ok(pos67.indexOf('fpMethod') < 0 && pos67.indexOf('fpPMethod') < 0 && pos67.indexOf('교제 방식') < 0, '1225-74: fellowship-poster.js — 별도 「교제 방식」 입력칸(#fpMethod)·미리보기 제거');
    ok(fel67.indexOf('fpMethod') < 0 && fel67.indexOf('syncPosterMethodField') < 0, '1225-74: fellowship.js — 포스터 교제 방식 칸 연동 헬퍼 제거');
    ok(fel67.indexOf('syncMethodToEvent') < 0 && fel67.indexOf('F.eventMethod') < 0, '1225-74: fellowship.js — 교제 방식 분리 헬퍼(syncMethodToEvent·eventMethod) 제거');
    ok(css67.indexOf('.fp-method') < 0, '1225-74: styles.css — .fp-method 제거');
    has(fel67, 'F.syncRecordContentToEvent = async function (rec, eventId, type)', '1225-74: F.syncRecordContentToEvent 복원 — 부서교제록 교제 내용 → 연결 일정 fellowshipNote 평탄 PATCH');
    has(fel67, "p[eventId + '/fellowshipNote'] = pure;", '1225-74: syncRecordContentToEvent 평탄 키 eventId/fellowshipNote');
    has(fel67, "var noteChanged = !!prevEv && normB(prevEv.fellowshipNote) !== normB(ev.fellowshipNote);", '1225-74: 일정 교제 내용 변경 감지(noteChanged) 복원');
    has(fel67, "if (noteChanged || isAutoBody) {", '1225-74: 일정 교제 내용 변경 또는 자동 본문이면 연결 부서교제록 body 갱신');
    has(fel67, 'F.fmDeptLine = function (it)', '1225-74: F.fmDeptLine — 월간 부서교제 제목 줄 + 교제 내용 아랫줄 들여쓰기');
    has(fel67, "return '  ' + s;", '1225-74: F.fmDeptLine — 모든 줄 앞칸 2칸 들여쓰기');
    ok(ev67.indexOf('ev.fellowshipNote == null') < 0 && ev67.indexOf('var note = String(ev.fellowshipNote') < 0, '1225-74: events.js E.displayTitle — 교제 내용(fellowshipNote) 괄호 붙이기 제거');

    /* ---------- 격리 스냅샷 ---------- */
    if (!C.auth.me() || C.auth.me().id !== 'choe') { try { Auth._doLogout(); } catch (err) {} await Auth.login('choe', '5678', true); }
    const me67 = C.auth.me();
    const snap67 = {
      events: JSON.parse(JSON.stringify(fb.db.together_events || {})),
      fellowship: JSON.parse(JSON.stringify(fb.db.together_fellowship || {})),
      meta: JSON.parse(JSON.stringify(fb.db.together_meta || {})),
      members: JSON.parse(JSON.stringify(fb.db.together_members || {}))
    };
    const restore67 = () => {
      ['together_events', 'together_fellowship', 'together_meta', 'together_members'].forEach((k, i) => {
        const src = [snap67.events, snap67.fellowship, snap67.meta, snap67.members][i];
        fb.db[k] = JSON.parse(JSON.stringify(src));
        C.data[k] = JSON.parse(JSON.stringify(src));
      });
    };
    const realFetch67 = win.fetch;
    const types67 = [
      { id: 'church', name: '교회', color: '#2563eb', bg: '#dbeafe' },
      { id: 'youth', name: '청년회', color: '#16a34a', bg: '#dcfce7' },
      { id: 'together', name: '동행부', color: '#7c3aed', bg: '#ede9fe' }
    ];
    const closeFp67 = async () => { const b = doc.getElementById('fpClose'); if (b && b.click) b.click(); await flush(8); await new Promise(r => setTimeout(r, 20)); await flush(4); if (C._ignorePop) C._ignorePop = 0; };
    const cap67 = () => { const arr = []; const start = win.fetch; win.fetch = (u, opt) => { const m = ((opt && opt.method) || 'GET'); const us = String(u); if (us.indexOf('firebaseio.com') >= 0 && m !== 'GET') arr.push({ m: m, p: (us.split('.firebaseio.com/')[1] || '').split('.json')[0], body: opt && opt.body ? JSON.parse(opt.body) : null }); return start(u, opt); }; return { arr: arr, stop: () => { win.fetch = start; } }; };
    try {
      for (let i = win.localStorage.length - 1; i >= 0; i--) { const k = win.localStorage.key(i); if (k && k.indexOf('together_fellowship_draft_') === 0) win.localStorage.removeItem(k); }
      await C.db.set('together_events', { _types: JSON.parse(JSON.stringify(types67)) });
      await C.db.set('together_fellowship', {});
      await C.db.set('together_meta', {});
      await C.db.set('together_members', {});
      E.state = { q: '', typeId: 'all', typeIds: [], cal: false, ym: '' };
      E.form = null; E.day = null;
      F.state = { events: { q: '', from: '', to: '' }, monthly: { q: '', from: '', to: '' }, officer: { q: '', from: '', to: '', kind: '' }, visit: { q: '', from: '', to: '' }, dept: { q: '', from: '', to: '' } };
      F.open = {}; F.form = null; F._posterLink = null; F._syncPick = null;
      C.ui.tab = 'fellowship'; C.ui.fellowshipType = 'events';
      await flush(4);

      /* ---------- ① 일정 폼 — 「교제 내용」 라벨 복원 · 부서교제 머리말일 때만 표시 ---------- */
      E.openForm(); await flush(2);
      const wrap67 = doc.getElementById('evFellowshipNoteWrap');
      const lab67 = doc.querySelector('label[for="evFellowshipNote"]');
      ok(!!lab67 && lab67.textContent.indexOf('교제 내용') >= 0 && lab67.textContent.indexOf('교제 방식') < 0, '1225-74: 일정 폼 라벨 — 교제 내용(교제 방식 아님)');
      has(lab67 ? lab67.textContent : '', '부서교제록과 양방향 연동', '1225-74: 일정 폼 라벨 보조문구 — 부서교제록과 양방향 연동');
      eq(doc.getElementById('evFellowshipNote').getAttribute('placeholder'), '부서교제록 교제 내용과 양방향 연동 (달력에는 표시되지 않음)', '1225-74: 일정 폼 placeholder — 양방향 연동·달력 미표시 안내');
      const hint67 = doc.querySelector('#evFellowshipNoteWrap .ev-fnote-hint');
      ok(!!hint67 && hint67.textContent.indexOf('부서교제록 「교제 내용」') >= 0 && hint67.textContent.indexOf('달력') >= 0, '1225-74: 일정 폼 안내문 — 부서교제록 교제 내용 양방향·달력 미표시');
      ok(!!wrap67 && wrap67.style.display === 'none', '1225-74: 머리말 없음 — 교제 내용 칸 숨김');
      E.setPrefix('dept'); ok(wrap67.style.display !== 'none', '1225-74: 머리말 부서교제 — 교제 내용 칸 표시');
      E.setPrefix('officer'); ok(wrap67.style.display === 'none', '1225-74: 머리말 임원교제 — 교제 내용 칸 숨김');
      E.setPrefix('visit'); ok(wrap67.style.display === 'none', '1225-74: 머리말 부서심방 — 교제 내용 칸 숨김');
      E.setPrefix(''); ok(wrap67.style.display === 'none', '1225-74: 없음 — 교제 내용 칸 숨김');
      C.closeModal(); E.form = null; await flush(2);

      /* ---------- ② 새 부서교제 일정 저장 — fellowshipNote 저장 + 자동 부서교제록 body 기본값에 교제 내용 포함 ---------- */
      E.openForm(); await flush(2); E.setPrefix('dept');
      setInputs({ evTitle: '1월 정기모임', evType: 'together', evStart: '2027-01-23', evEnd: '', evPlace: '청년부실', evNote: '', evFellowshipNote: '첫째 줄 나눔\n둘째 줄 나눔' });
      await E.saveForm(); await flush(10);
      const ev67a = Object.entries(fb.db.together_events).find(([k, v]) => k.charAt(0) !== '_' && v && v.title === '부서교제 (1월 정기모임)');
      const rec67aId = ev67a ? Object.keys(fb.db.together_fellowship).find(k => fb.db.together_fellowship[k] && fb.db.together_fellowship[k].eventId === ev67a[0]) : '';
      ok(!!ev67a && !!rec67aId, '1225-74: 새 부서교제 일정 저장 → 부서 교제록 자동 생성·연결');
      eq([ev67a && fb.db.together_events[ev67a[0]].fellowshipNote, rec67aId && fb.db.together_fellowship[rec67aId].body], ['첫째 줄 나눔\n둘째 줄 나눔', '2027년 1월 23일 (토) 부서교제 (1월 정기모임)\n첫째 줄 나눔\n둘째 줄 나눔'], '1225-74: 새 부서교제 일정 — fellowshipNote 저장 · 자동 교제록 body 기본값에 교제 내용 포함');
      eq(F.autoBodyForEvent({ title: '부서교제', start: '2027-03-05', fellowshipNote: '나눔' }, 'dept'), '2027년 3월 5일 (금) 부서교제\n나눔', '1225-74: autoBodyForEvent(dept) — 헤더 + 교제 내용');
      eq(F.autoBodyForEvent({ title: '임원교제', start: '2027-03-05', fellowshipNote: '' }, 'officer'), '임원교제', '1225-74: autoBodyForEvent(officer) — 제목만');

      /* ---------- ③ 일정 수정 → 연결 부서교제록 body 평탄 PATCH(fid/body) 동기화 · 표시 제목은 교제 내용 미노출 ---------- */
      E.openForm(ev67a[0]); await flush(2);
      eq([doc.querySelector('#evPrefixSeg .seg-btn.active').getAttribute('data-pkind'), doc.getElementById('evFellowshipNote').value], ['dept', '첫째 줄 나눔\n둘째 줄 나눔'], '1225-74: 일정 수정 — 부서교제 칩 · 교제 내용 값 복원');
      setInputs({ evFellowshipNote: '일정에서 고친 나눔' });
      const c67a = cap67();
      await E.saveForm(); await flush(10);
      c67a.stop();
      eq(fb.db.together_events[ev67a[0]].fellowshipNote, '일정에서 고친 나눔', '1225-74: 일정 교제 내용 변경 저장 → fellowshipNote 반영');
      eq(fb.db.together_fellowship[rec67aId].body, '2027년 1월 23일 (토) 부서교제 (1월 정기모임)\n일정에서 고친 나눔', '1225-74: 일정 교제 내용 변경 → 연결 부서교제록 body 자동 동기화');
      const fpP67a = c67a.arr.filter(x => x.p === 'together_fellowship' && x.body && Object.prototype.hasOwnProperty.call(x.body, rec67aId + '/body'));
      ok(fpP67a.length === 1, '1225-74: 일정→교제록 동기화 PATCH 1회 · fid/body 포함');
      ok(fpP67a.length === 1 && Object.keys(fpP67a[0].body).every(k => k.indexOf('/') > 0), '1225-74: 일정→교제록 PATCH 전부 평탄 multi-path 키(id/field)');
      eq(E.displayTitle(fb.db.together_events[ev67a[0]]), '부서교제 (1월 정기모임)', '1225-74: E.displayTitle — 부서교제 (추가글)만 표시(교제 내용 미노출)');
      eq(E.displayTitle({ typeId: 'together', title: '부서교제 동계수련회', start: '2027-01-23', fellowshipKind: 'dept', fellowshipNote: '은혜 나눔' }), '부서교제 (동계수련회)', '1225-74: E.displayTitle — 머리말 추가글 괄호 정규화 유지(1225-64) · 교제 내용 미붙임');
      eq(E.displayTitle({ typeId: 'together', title: '임원교제 동계준비', start: '2027-01-23', fellowshipKind: 'officer', fellowshipNote: '임원 메모' }), '임원교제 (동계준비)', '1225-74: E.displayTitle — 임원교제 추가글 괄호 정규화 유지');
      eq(E.displayTitle({ typeId: 'together', title: '부서심방 김OO', start: '2027-01-23', fellowshipKind: 'visit', fellowshipNote: '심방 메모' }), '부서심방 (김OO)', '1225-74: E.displayTitle — 부서심방 추가글 괄호 정규화 유지');

      /* ---------- ④ 부서교제록 포스터 — #fpMethod 제거 · 교제 내용(#fpContent) ↔ 일정 fellowshipNote 평탄 PATCH ---------- */
      F.openForm('dept', rec67aId); await flush(4);
      ok(!!doc.querySelector('.fp-ov'), '1225-74: 부서교제록 포스터 열림');
      ok(!doc.getElementById('fpMethod') && !doc.getElementById('fpPMethod'), '1225-74: 포스터에 교제 방식 입력칸(#fpMethod)·미리보기(fpPMethod) 없음');
      ok(doc.querySelector('.fp-ov').textContent.indexOf('교제 방식') < 0, '1225-74: 포스터 화면에 「교제 방식」 문구 없음');
      eq(doc.getElementById('fpContent').value, '2027년 1월 23일 (토) 부서교제 (1월 정기모임)\n일정에서 고친 나눔', '1225-74: 포스터 교제 내용 칸 = 연결 일정과 동기화된 body');
      has(doc.getElementById('fpContent').value, '부서교제 (1월 정기모임)', '1225-74: 포스터 교제 내용 첫 줄 제목 — 연결 일정 제목(추가글 괄호 포함) 그대로');
      setInputs({ fpContent: '2027년 1월 23일 (토) 부서교제 (1월 정기모임)\n포스터에서 고친 나눔' }); await flush(2);
      const c67b = cap67();
      doc.getElementById('fpDbSave').onclick(); await flush(30); await new Promise(r => setTimeout(r, 25)); await flush(20);
      c67b.stop();
      eq(fb.db.together_fellowship[rec67aId].body, '2027년 1월 23일 (토) 부서교제 (1월 정기모임)\n포스터에서 고친 나눔', '1225-74: 부서교제록 교제 내용 저장 → body 반영');
      eq(fb.db.together_events[ev67a[0]].fellowshipNote, '포스터에서 고친 나눔', '1225-74: 부서교제록 교제 내용 저장 → 연결 일정 fellowshipNote 자동 동기화');
      const evP67b = c67b.arr.filter(x => x.p === 'together_events');
      eq(evP67b.length, 1, '1225-74: 교제록→일정 PATCH 1회');
      eq(Object.keys(evP67b[0].body), [ev67a[0] + '/fellowshipNote'], '1225-74: 교제록→일정 PATCH = 평탄 키 eventId/fellowshipNote 만');
      ok(c67b.arr.filter(x => x.m === 'PATCH').every(x => Object.keys(x.body).every(k => k.indexOf('/') > 0)), '1225-74: 포스터 저장 PATCH 전부 평탄 multi-path 키(id/field)');
      ok(!doc.querySelector('.fp-ov'), '1225-74: 저장 후 포스터 닫힘');
      if (C._ignorePop) C._ignorePop = 0;

      /* ---------- ⑤ 달력 칩·일정 카드·날짜 팝업·홈·불러오기 모달·연동 박스 — 교제 내용 미노출 ---------- */
      await C.db.set('together_events/ev67_home', { title: '부서교제 (연말 모임)', typeId: 'together', start: '2026-12-26', end: '', time: '', place: '청년부실', note: '', fellowshipNote: '감사 나눔', fellowshipKind: 'dept', checklist: [], author: '최성영', authorKey: me67.key, createdAt: 90 });
      await flush(2);
      C.ui.tab = 'fellowship'; C.ui.fellowshipType = 'events';
      E.state = { q: '', typeId: 'all', typeIds: [], cal: true, ym: '2027-01' };
      F.render(doc.getElementById('app')); await flush(3);
      const bar67 = doc.querySelector('.ev-cal-bar[data-eid="' + ev67a[0] + '"]');
      ok(!!bar67 && bar67.textContent.trim() === '부서교제 (1월 정기모임)', '1225-74: 달력 칸 칩 — 「부서교제 (1월 정기모임)」만 표시(교제 내용 미노출) (' + (bar67 ? bar67.textContent.trim() : '없음') + ')');
      E.state = { q: '', typeId: 'all', typeIds: [], cal: false, ym: '' };
      F.render(doc.getElementById('app')); await flush(3);
      const card67 = doc.querySelector('.ev-card[data-id="' + ev67a[0] + '"] .ev-card-title');
      ok(!!card67 && card67.textContent.trim() === '부서교제 (1월 정기모임)', '1225-74: 일정 카드 제목 — 「부서교제 (1월 정기모임)」만(교제 내용 미노출)');
      ok(!card67 || card67.textContent.indexOf('포스터에서 고친 나눔') < 0, '1225-74: 일정 카드 — 교제 내용 미노출');
      E.openDay('2027-01-23'); await flush(3);
      const day67 = doc.querySelector('.ev-day-item[data-eid="' + ev67a[0] + '"] .ev-day-title');
      ok(!!day67 && day67.textContent.trim() === '부서교제 (1월 정기모임)', '1225-74: 달력 날짜 상세 팝업 — 「부서교제 (1월 정기모임)」만(교제 내용 미노출)');
      E.closeDay(); await flush(2);
      C.ui.tab = 'home'; C.app.render(); await flush(3);
      const upTitles67 = Array.from(doc.querySelectorAll('#homeUpList .up-title')).map(x => x.textContent.trim());
      ok(upTitles67.indexOf('부서교제 (연말 모임)') >= 0, '1225-74: 홈 다가오는 일정 — 「부서교제 (연말 모임)」 (' + upTitles67.join(' / ') + ')');
      ok(upTitles67.every(x => x.indexOf('감사 나눔') < 0), '1225-74: 홈 다가오는 일정 — 교제 내용(감사 나눔) 미노출');
      const upPrev67 = doc.querySelector('.up-preview') ? doc.querySelector('.up-preview').textContent : '';
      ok(upPrev67.indexOf('부서교제 (연말 모임)') >= 0 && upPrev67.indexOf('감사 나눔') < 0, '1225-74: 홈 다가오는 일정 미리보기 한 줄 — 제목만(교제 내용 미노출)');
      C.ui.tab = 'fellowship'; C.ui.fellowshipType = 'dept';
      F.state.dept = { q: '', from: '', to: '' };
      F.openSyncPicker('dept'); await flush(3);
      const syncTitles67 = Array.from(doc.querySelectorAll('#fSyncPickList .f-sync-title')).map(x => x.textContent.trim());
      ok(syncTitles67.indexOf('부서교제 (연말 모임)') >= 0 && syncTitles67.every(x => x.indexOf('감사 나눔') < 0), '1225-74: 불러오기 모달 — 제목 한 줄만(교제 내용 미노출) (' + syncTitles67.join(' / ') + ')');
      C.closeModal(); F._syncPick = null; await flush(2);
      eq(F.eventLinkLine(Object.assign({ id: ev67a[0] }, fb.db.together_events[ev67a[0]])), '📅 1/23 (토) 부서교제 (1월 정기모임)', '1225-74: 연동 박스 표시 — 📅 M/D (요일) 제목만(교제 내용 미노출)');
      ok(F.eventLabel(Object.assign({ id: ev67a[0] }, fb.db.together_events[ev67a[0]])).indexOf('포스터에서 고친 나눔') < 0, '1225-74: 교제록 선택 라벨 — 교제 내용 미노출');

      /* ---------- ⑥ 월간교제록 — 부서교제 줄: 제목 줄 + 교제 내용 아랫줄 2칸 들여쓰기(단일 줄·여러 줄·빈 값) ---------- */
      await C.db.set('together_events/ev67_multi', { title: '부서교제 (동계수련회)', typeId: 'together', start: '2027-01-24', end: '', time: '', place: '', note: '', fellowshipNote: '첫 줄\n둘째 줄\n셋째 줄', fellowshipKind: 'dept', checklist: [], author: '최성영', authorKey: me67.key, createdAt: 91 });
      await C.db.set('together_events/ev67_empty', { title: '부서교제 (봄 소풍)', typeId: 'together', start: '2027-01-25', end: '', time: '', place: '', note: '', fellowshipNote: '   ', fellowshipKind: 'dept', checklist: [], author: '최성영', authorKey: me67.key, createdAt: 92 });
      await C.db.set('together_events/ev67_br', { title: '부서교제 (겨울 나들이)', typeId: 'together', start: '2027-01-26', end: '', time: '', place: '', note: '', fellowshipNote: '첫 줄\r\n\r\n둘째 줄  ', fellowshipKind: 'dept', checklist: [], author: '최성영', authorKey: me67.key, createdAt: 93 });
      await flush(4);
      const items67 = F.fmDeptItems('2027-01');
      const it67a = items67.filter(x => x.date === '2027-01-23')[0];
      const it67m = items67.filter(x => x.date === '2027-01-24')[0];
      const it67e = items67.filter(x => x.date === '2027-01-25')[0];
      const it67b = items67.filter(x => x.date === '2027-01-26')[0];
      ok(!!it67a && it67a.text === '부서교제 (1월 정기모임)' && it67a.content === '포스터에서 고친 나눔', '1225-74: fmDeptItems — 제목 줄은 제목만 · content = ev.fellowshipNote');
      eq(F.fmDeptLine(it67a), '1/23 (토) 부서교제 (1월 정기모임)\n  포스터에서 고친 나눔', '1225-74: 월간 부서교제 줄(단일 줄) — 제목 줄 + 아랫줄 2칸 들여쓰기');
      eq(F.fmDeptLine(it67m), '1/24 (일) 부서교제 (동계수련회)\n  첫 줄\n  둘째 줄\n  셋째 줄', '1225-74: 월간 부서교제 줄(여러 줄) — 모든 줄마다 앞칸 2칸 들여쓰기');
      eq(F.fmDeptLine(it67e), '1/25 (월) 부서교제 (봄 소풍)', '1225-74: 월간 부서교제 줄(빈 값) — 제목 한 줄만');
      eq(F.fmDeptLine(it67b), '1/26 (화) 부서교제 (겨울 나들이)\n  첫 줄\n  둘째 줄', '1225-74: 월간 부서교제 줄(CRLF·빈 줄·끝 공백 정리) — 빈 줄 제외 · 줄마다 2칸 들여쓰기');
      const md67 = F.monthlyData('2027-01');
      ok(md67.curDeptLines.indexOf('1/23 (토) 부서교제 (1월 정기모임)\n  포스터에서 고친 나눔') >= 0, '1225-74: monthlyData().curDeptLines — 제목 줄 + 아랫줄 들여쓰기 교제 내용');
      ok(md67.curDeptLines.indexOf('1/24 (일) 부서교제 (동계수련회)\n  첫 줄\n  둘째 줄\n  셋째 줄') >= 0, '1225-74: monthlyData().curDeptLines — 여러 줄 모두 들여쓰기');
      ok(md67.curDeptLines.indexOf('1/25 (월) 부서교제 (봄 소풍)') >= 0, '1225-74: monthlyData().curDeptLines — 교제 내용 빈 값이면 제목 한 줄만');
      ok(md67.curDeptLines.every(x => x.indexOf('(포스터에서 고친 나눔)') < 0 && x.indexOf('(첫 줄') < 0), '1225-74: 월간교제록 — 제목 줄 괄호로 교제 내용 붙이지 않음');
      C.ui.tab = 'fellowship'; C.ui.fellowshipType = 'monthly'; F.monthlyYm = '2027-01';
      F.render(doc.getElementById('app')); await flush(3);
      const fmCur67 = doc.getElementById('fmCurDept').value;
      has(fmCur67, '- 1/23 (토) 부서교제 (1월 정기모임)\n  포스터에서 고친 나눔', '1225-74: 월간교제록 화면 「부서교제 내용」 — 제목 줄 아래 2칸 들여쓰기 교제 내용');
      has(fmCur67, '- 1/24 (일) 부서교제 (동계수련회)\n  첫 줄\n  둘째 줄\n  셋째 줄', '1225-74: 월간교제록 화면 — 여러 줄 교제 내용 모두 들여쓰기');
      has(fmCur67, '- 1/25 (월) 부서교제 (봄 소풍)', '1225-74: 월간교제록 화면 — 빈 교제 내용은 제목 한 줄만');
      has(doc.getElementById('fmCurDept').getAttribute('placeholder'), '달력 일정에서 자동으로 채워집니다', '1225-74: 월간교제록 부서교제 placeholder 안내');
      F.monthlyYm = '';

      /* ---------- ⑦ 임원교제·심방교제 — 교제 내용 입력칸 숨김 · 미연동 유지 ---------- */
      C.ui.tab = 'fellowship'; C.ui.fellowshipType = 'events';
      E.openForm(); await flush(2); E.setPrefix('officer');
      setInputs({ evTitle: '2월', evType: 'together', evStart: '2027-02-07', evEnd: '', evPlace: '', evNote: '', evFellowshipNote: '무시될 값' });
      await E.saveForm(); await flush(10);
      const ev67o = Object.entries(fb.db.together_events).find(([k, v]) => k.charAt(0) !== '_' && v && v.title === '임원교제 (2월)');
      const rec67oId = ev67o ? Object.keys(fb.db.together_fellowship).find(k => fb.db.together_fellowship[k] && fb.db.together_fellowship[k].eventId === ev67o[0]) : '';
      eq([ev67o && (fb.db.together_events[ev67o[0]].fellowshipNote || ''), rec67oId && fb.db.together_fellowship[rec67oId].body], ['', '임원교제 (2월)'], '1225-74: 임원교제 일정 — 교제 내용 저장 안 됨 · 자동 교제록 본문은 제목만');
      const c67o = cap67();
      const syncO67 = await F.syncRecordContentToEvent({ type: 'officer', body: '임원교제록 본문\n임원 나눔' }, ev67o[0], 'officer'); await flush(4);
      c67o.stop();
      eq([syncO67, c67o.arr.length], [false, 0], '1225-74: 임원교제록 → 일정 연동 없음(syncRecordContentToEvent false · PATCH 0)');
      await C.db.set('together_events/ev67_visit', { title: '부서심방 (이성도)', typeId: 'together', start: '2027-02-09', end: '', time: '', place: '', note: '', fellowshipNote: '심방 메모', fellowshipKind: 'visit', checklist: [], author: '최성영', authorKey: me67.key, createdAt: 94 });
      await flush(2);
      const c67v = cap67();
      const syncV67 = await F.syncRecordContentToEvent({ type: 'visit', body: '부서심방 (이성도)\n심방 나눔' }, 'ev67_visit', 'visit'); await flush(4);
      c67v.stop();
      eq([syncV67, c67v.arr.length, fb.db.together_events.ev67_visit.fellowshipNote], [false, 0, '심방 메모'], '1225-74: 심방교제록 → 일정 연동 없음 · 기존 fellowshipNote 보존');

      /* ---------- ⑧ 달력 일정 불러오기 — 새 부서교제록 body 기본값에 ev.fellowshipNote 포함 ---------- */
      await C.db.set('together_events/ev67_imp', { title: '부서교제 (2월 모임)', typeId: 'together', start: '2027-02-06', end: '', time: '', place: '청년부실', note: '', fellowshipNote: '불러온 교제 내용', fellowshipKind: 'dept', checklist: [], author: '최성영', authorKey: me67.key, createdAt: 95 });
      await flush(2);
      const r67sync = await F.syncEventsToFellowship(['ev67_imp'], 'dept'); await flush(8);
      const rec67impId = Object.keys(fb.db.together_fellowship).find(k => fb.db.together_fellowship[k] && fb.db.together_fellowship[k].eventId === 'ev67_imp');
      ok(!!rec67impId && r67sync.created === 1, '1225-74: 달력 일정 불러오기 — 새 부서교제록 1건 생성');
      eq(fb.db.together_fellowship[rec67impId].body, '2027년 2월 6일 (토) 부서교제 (2월 모임)\n불러온 교제 내용', '1225-74: 불러온 부서교제록 body = 날짜·제목 헤더 + ev.fellowshipNote');
      eq(F.fmDeptLine(F.fmDeptItems('2027-02').filter(x => x.date === '2027-02-06')[0]), '2/6 (토) 부서교제 (2월 모임)\n  불러온 교제 내용', '1225-74: 불러온 일정도 월간교제록 — 제목 아래 2칸 들여쓰기 교제 내용');
    } finally {
      win.fetch = realFetch67;
      restore67();
      F.open = {}; F.form = null; F._posterLink = null; F._syncPick = null;
      F.monthlyYm = '';
      E.state = { q: '', typeId: 'all', typeIds: [], cal: false, ym: '' };
      E.form = null; E.day = null;
      F.state = { events: { q: '', from: '', to: '' }, monthly: { q: '', from: '', to: '' }, officer: { q: '', from: '', to: '', kind: '' }, visit: { q: '', from: '', to: '' }, dept: { q: '', from: '', to: '' } };
      C.ui.tab = 'home'; C.ui.fellowshipType = 'events';
      try { C.closeModal(); } catch (err) {}
      if (C._layers) C._layers = [];
      if (C._ignorePop) C._ignorePop = 0;
      try { while (doc.body.classList.contains('modal-open')) doc.body.classList.remove('modal-open'); } catch (err) {}
      try { for (let i = win.localStorage.length - 1; i >= 0; i--) { const k = win.localStorage.key(i); if (k && k.indexOf('together_fellowship_draft_') === 0) win.localStorage.removeItem(k); } } catch (err) {}
      await flush(8);
    }
  }

  /* ============ 30.24. 1225-74: 맥체인 상단 「오늘의 성경」 (광양교회 성경읽기 · 신약 하루 1장씩 218일 · 1독 연동) + 월간 부서교제 fellowshipNote 빈 값 → 연결 교제록 body 폴백 ============ */
  console.log('30.24) 1225-74 오늘의 성경 카드 · 218일 매핑 · 자정 잠금 · 1독 연동 · 월간 부서교제 body 폴백');
  {
    const ms68 = fs.readFileSync(path.join(ROOT, 'missions.js'), 'utf8');
    const bv68 = fs.readFileSync(path.join(ROOT, 'bible-viewer.js'), 'utf8');
    const css68 = fs.readFileSync(path.join(ROOT, 'styles.css'), 'utf8');
    const idx68 = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
    const sw68 = fs.readFileSync(path.join(ROOT, 'sw.js'), 'utf8');
    const fel68 = fs.readFileSync(path.join(ROOT, 'fellowship.js'), 'utf8');
    const mcd68 = fs.readFileSync(path.join(ROOT, 'mcheyne-data.js'), 'utf8');
    has(idx68, 'styles.css?v=1225-80', '1225-74: index.html styles.css?v=1225-80');
    has(idx68, 'missions.js?v=1225-80', '1225-74: index.html missions.js?v=1225-80');
    has(idx68, 'bible-viewer.js?v=1225-80', '1225-74: index.html bible-viewer.js?v=1225-80');
    has(idx68, 'mcheyne-data.js?v=1225-80', '1225-74: index.html mcheyne-data.js?v=1225-80');
    has(sw68, "var CACHE = 'together-v1225-80'", '1225-74: sw.js CACHE together-v1225-80');
    eq(C.VERSION, '1225-80', '1225-74: core VERSION');
    has(mcd68, 'todayBible: {', '1225-74: mcheyne-data.js — todayBible 별도 필드');
    has(ms68, 'M.todayBibleOf = function', '1225-74: missions.js — todayBibleOf 매핑 헬퍼');
    has(bv68, 'B.openTodayBible = function', '1225-74: bible-viewer.js — openTodayBible(책/장 바로 열기)');

    /* (1) 218일 매핑 — data/krv/41~66 실제 장 수 기준 */
    const TB = win.MCHEYNE.todayBible;
    eq([TB.start, TB.end, TB.totalDays, TB.days.length], ['2026-12-28', '2027-08-02', 218, 218], '1225-74: 오늘의 성경 기간 2026-12-28 ~ 2027-08-02 · 218일');
    eq(M.todayBibleOf('2026-12-28'), { date: '2026-12-28', bookNum: 41, bookName: '마가복음', chapter: 15, label: '마가복음 15장' }, '1225-74: 2026-12-28 → 마가복음 15장');
    eq([M.todayBibleOf('2026-12-29').bookName, M.todayBibleOf('2026-12-29').chapter, M.todayBibleOf('2026-12-29').label], ['마가복음', 16, '마가복음 16장'], '1225-74: 2026-12-29 → 마가복음 16장');
    eq([M.todayBibleOf('2026-12-30').bookName, M.todayBibleOf('2026-12-30').chapter, M.todayBibleOf('2026-12-30').label], ['누가복음', 1, '누가복음 1장'], '1225-74: 2026-12-30 → 누가복음 1장');
    eq([M.todayBibleOf('2027-08-02').bookName, M.todayBibleOf('2027-08-02').chapter, M.todayBibleOf('2027-08-02').label], ['요한계시록', 22, '요한계시록 22장'], '1225-74: 2027-08-02 → 요한계시록 22장');
    eq([M.todayBibleOf('2026-12-27'), M.todayBibleOf('2027-08-03'), M.todayBibleOf('2027-02-30'), M.todayBibleOf('')], [null, null, null, null], '1225-74: 범위 밖(2026-12-27·2027-08-03)은 null');
    let okKrv68 = true, okSeq68 = true, okParse68 = true;
    for (let n = 41; n <= 66; n++) {
      const bj = JSON.parse(fs.readFileSync(path.join(krvDir, String(n).padStart(2, '0') + '.json'), 'utf8'));
      const got = TB.days.filter(d => d.bookNum === n);
      const startCh = n === 41 ? 15 : 1;
      const want = [];
      for (let c = startCh; c <= bj.chapters.length; c++) want.push(c);
      if (JSON.stringify(got.map(d => d.chapter)) !== JSON.stringify(want)) okKrv68 = false;
      if (got.some(d => d.label !== d.bookName + ' ' + d.chapter + '장')) okKrv68 = false;
    }
    ok(okKrv68, '1225-74: 218일 = data/krv 41~66 실제 장 수 · 마가복음 15장→요한계시록 22장 · label 형식');
    for (let i = 0; i < TB.days.length; i++) if (TB.days[i].date !== C.addDays('2026-12-28', i)) okSeq68 = false;
    ok(okSeq68 && TB.days[217].date === '2027-08-02', '1225-74: 날짜 하루씩 연속 218일 (2026-12-28 ~ 2027-08-02)');
    for (const d of TB.days) { const p = C.bible.parseRef(d.bookName + ' ' + d.chapter); if (!p || p.bookIndex !== d.bookNum || p.chapters.length !== 1 || p.chapters[0] !== d.chapter) okParse68 = false; }
    ok(okParse68, '1225-74: 모든 항목이 bible-viewer parseRef 와 호환(책번호·장 일치)');
    eq(C.bible.chapterKeysOfRef(M.todayBibleOf('2026-12-28').bookName + ' ' + M.todayBibleOf('2026-12-28').chapter), ['41:15'], '1225-74: 1독 장 키 = 41:15 (마가복음 15장)');

    /* (2) 카드 렌더링 — 1 역대하 33장 바로 위 · 배지 라벨 오늘의 성경 · 구분 스타일 클래스 */
    const prevToday68 = C.today;
    const snapMc68 = fb.get('together_mission_mcheyne') || {};
    const oldMcDate68 = M.mcDate, oldMcMonth68 = M.mcMonth;
    const prevExt68 = fb.fetchMock.ext;
    try {
      /* 이 절차 전에 fetchMock.ext 가 비워져 있어 미캐시 책 JSON 을 읽도록 data/krv/ 로더를 다시 연결 */
      fb.fetchMock.ext = Object.assign({}, prevExt68, { 'data/krv/': (u) => { const mm = /data\/krv\/(\d+)\.json/.exec(String(u)); return mm ? JSON.parse(fs.readFileSync(path.join(krvDir, mm[1] + '.json'), 'utf8')) : null; } });
      C.today = () => '2026-12-28';
      await C.db.set('together_mission_mcheyne', {});
      await flush(4);
      C.ui.tab = 'mission'; C.ui.mView = 'mine'; M.mcDate = '2026-12-28'; M.mcMonth = '2026-12'; M.mcCalOpen = false;
      M.render(doc.getElementById('app'));
      if (M.sheetKey) M.closeMission(true);
      M.openMission('mcheyne'); await flush(8);
      const rows68 = Array.from(doc.querySelectorAll('.mc-reads .mc-read'));
      eq(rows68.length, 5, '1225-74: 맥체인 팝업 카드 줄 = 오늘의 성경 1 + 맥체인 4본문');
      ok(rows68[0].id === 'mcTodayBibleRow' && rows68[0].classList.contains('mc-today-bible') && rows68[1].getAttribute('data-idx') === '0', '1225-74: 오늘의 성경 카드가 「1 역대하 33장」 바로 위(첫 칸)');
      const tbRow68 = doc.getElementById('mcTodayBibleRow');
      has(tbRow68.textContent, '오늘의 성경', '1225-74: 배지 라벨 「오늘의 성경」');
      ok(!!tbRow68.querySelector('.mc-tb-badge') && tbRow68.querySelector('.mc-tb-badge').textContent === '오늘의 성경', '1225-74: 구분 배지 클래스 .mc-tb-badge · 라벨 오늘의 성경');
      has(tbRow68.textContent, '마가복음 15장', '1225-74: 2026-12-28 카드 본문 = 마가복음 15장');
      has(doc.querySelector('.mc-read-row[data-idx="0"]').textContent, '역대하 33장', '1225-74: 오늘의 성경 바로 아래 첫 맥체인 카드 = 1 역대하 33장');
      ok(!!doc.getElementById('mcTodayBibleChk') && !doc.getElementById('mcTodayBibleChk').disabled && doc.getElementById('mcTodayBibleChk').getAttribute('onclick').indexOf("TG.missions.toggleTodayBible('2026-12-28')") >= 0, '1225-74: 카드 본문 클릭 = toggleTodayBible(2026-12-28)');
      ok(!!doc.getElementById('mcTodayBibleOpen') && doc.getElementById('mcTodayBibleOpen').getAttribute('onclick').indexOf('stopPropagation') >= 0 && doc.getElementById('mcTodayBibleOpen').getAttribute('onclick').indexOf("TG.bible.openTodayBible('2026-12-28')") >= 0, '1225-74: 📖 말씀 버튼 = stopPropagation + openTodayBible(2026-12-28)');
      has(css68, '.mc-today-bible { display: flex;', '1225-74: 구분 스타일 CSS .mc-today-bible (행 카드 flex)');
      has(css68, '.mc-today-bible .mc-chk.mc-tb-badge {', '1225-74: 구분 스타일 CSS 배지 .mc-tb-badge');
      has(css68, 'background: #0f766e;', '1225-74: 에메랄드/틸 #0f766e 구분 색감');
      /* 범위 밖 날짜는 카드 숨김 */
      M.mcDate = '2026-12-27'; M.renderSheetBody(); await flush(2);
      ok(!doc.getElementById('mcTodayBibleRow') && doc.querySelectorAll('.mc-read-row').length === 4, '1225-74: 2026-12-27(시작 전) 오늘의 성경 카드 숨김 · 맥체인 4본문만');
      M.mcDate = '2027-08-03'; M.mcMonth = '2027-08'; M.renderSheetBody(); await flush(2);
      ok(!doc.getElementById('mcTodayBibleRow'), '1225-74: 2027-08-03(종료 후) 오늘의 성경 카드 숨김');

      /* (3) 자정 잠금 — date > today 이면 비활성 + 토스트 안내 */
      M.mcDate = '2026-12-29'; M.mcMonth = '2026-12'; M.renderSheetBody(); await flush(2);
      const tbNext68 = doc.getElementById('mcTodayBibleRow');
      ok(!!tbNext68 && tbNext68.classList.contains('mc-tb-locked') && !!doc.getElementById('mcTodayBibleChk').disabled, '1225-74: 내일(2026-12-29) 카드 잠금(.mc-tb-locked · disabled)');
      has(tbNext68.textContent, '마가복음 16장', '1225-74: 2026-12-29 카드 = 마가복음 16장');
      has(tbNext68.textContent, '내일(00:00 이후)부터 체크', '1225-74: 자정 잠금 안내 문구');
      const logTB68 = fb.log.length;
      doc.getElementById('toastRoot').innerHTML = '';
      const resFuture68 = await M.toggleTodayBible('2026-12-29'); await flush(2);
      eq(resFuture68, false, '1225-74: 미래 날짜 toggleTodayBible 차단(false)');
      has(doc.getElementById('toastRoot').textContent, '내일(00:00 이후)부터 체크할 수 있어요', '1225-74: 미래 날짜 탭 → 안내 토스트');
      let thrownFuture68 = null;
      try { await M.toggleTodayBibleAt('2026-12-29'); } catch (e) { thrownFuture68 = e; }
      ok(!!thrownFuture68 && thrownFuture68.future === true, '1225-74: toggleTodayBibleAt 미래 날짜 예외(future)');
      eq(M.todayBibleState(ownerKey, '2026-12-29'), false, '1225-74: 미래 날짜 차단 후 미체크 유지');
      eq(fb.log.slice(logTB68).filter(l => /together_mission_mcheyne/.test(l.p) && l.m !== 'GET'), [], '1225-74: 미래 날짜 차단 시 DB 쓰기 0');
      C.today = () => '2026-12-29'; M.mcDate = '2026-12-29'; M.renderSheetBody(); await flush(2);
      ok(!doc.getElementById('mcTodayBibleChk').disabled && !doc.getElementById('mcTodayBibleRow').classList.contains('mc-tb-locked'), '1225-74: 자정 지나 2026-12-29 이 되면 잠금 해제');
      C.today = () => '2026-12-28';

      /* (4) 1독 달성률 연동 — 1225-74부터 체크한 본문 장 수를 누적 합산(중복 장도 +1, 1,189장 상한 없음) · 해제 반영 · 맥체인 4본문/완료 일수 비간섭 */
      M.mcDate = '2026-12-28'; M.mcMonth = '2026-12'; M.renderSheetBody(); await flush(2);
      const bs0 = M.bibleStats(ownerKey);
      eq([bs0.read, bs0.remaining, bs0.daysDone], [0, 1189, 0], '1225-74: 1독 기준선 0장·남은 1,189장·완료 0일');
      await M.toggleTodayBible('2026-12-28'); await flush(8); M.renderSheetBody(); await flush(2);
      eq(M.todayBibleState(ownerKey, '2026-12-28'), true, '1225-74: 오늘의 성경 카드 체크 → _todayBible/2026-12-28 상태 true');
      const tbRec74a = fb.db.together_mission_mcheyne[ownerKey]._todayBible['2026-12-28'];
      ok(tbRec74a && tbRec74a.done === true && typeof tbRec74a.completedAt === 'number' && tbRec74a.completedAt > 0 && tbRec74a.late === false, '1225-74: 새 체크는 { done:true, completedAt, late:false } 객체로 저장 — 제때 체크 정상');
      eq(fb.db.together_mission_mcheyne[ownerKey]['2026-12-28'], undefined, '1225-74: 맥체인 4본문 날짜 노드와 분리 저장(슬롯 0~3 미기록)');
      const bs1 = M.bibleStats(ownerKey);
      eq([bs1.read, bs1.remaining], [1, 1188], '1225-74: 미체크 장(마가복음 15장) 체크 → 1독 읽은 장수 +1 (1 / 1,189장)');
      eq([bs1.daysDone, M.mcProgress(ownerKey).done, M.mcProgress(ownerKey).readings, M.mcheyneState(ownerKey, '2026-12-28').some(Boolean)], [0, 0, 0, false], '1225-74: 맥체인 완료 일수·읽은 본문·4본문 슬롯 비간섭');
      has(doc.getElementById('mcDonutRead').textContent, '1 / 1,189장', '1225-74: 도넛 읽은 장수 1 / 1,189장');
      has(doc.getElementById('mcDonutDays').textContent, '0 / 365일', '1225-74: 도넛 완료 일수 0 / 365일 유지');
      ok(doc.getElementById('mcTodayBibleRow').classList.contains('done') && doc.getElementById('mcTodayBibleChk').textContent.indexOf('✓ 오늘의 성경') >= 0, '1225-74: 체크 후 카드 done · ✓ 오늘의 성경 배지');
      ok(!M.datesWith('mcheyne', ownerKey)['2026-12-28'] && !M.onTimeDatesWith('mcheyne', ownerKey)['2026-12-28'] && !M.mcheyneDayDone(ownerKey, '2026-12-28'), '1225-74: 오늘의 성경은 맥체인 성공 날짜·벌금 면제 집합에 포함되지 않음');
      await M.toggleTodayBible('2026-12-28'); await flush(8); M.renderSheetBody(); await flush(2);
      eq([M.todayBibleState(ownerKey, '2026-12-28'), M.bibleStats(ownerKey).read], [false, 0], '1225-74: 해제 → 체크 삭제 · 1독 읽은 장수 0 원복');
      eq(fb.db.together_mission_mcheyne[ownerKey]._todayBible && fb.db.together_mission_mcheyne[ownerKey]._todayBible['2026-12-28'], undefined, '1225-74: 해제 → _todayBible/2026-12-28 삭제');
      /* 중복 체크 장 +0: 맥체인 표에서 이미 마가복음 15장을 읽은 날을 체크한 상태 */
      const mcDayIdx68 = MC.days.findIndex(d => d.indexOf('마가복음 15') >= 0);
      const mcDayYmd68 = C.addDays('2026-01-01', mcDayIdx68);
      const mcSlot68 = MC.days[mcDayIdx68].indexOf('마가복음 15');
      eq(M.refsOf(mcDayYmd68)[mcSlot68], '마가복음 15', '1225-74: 준비 — 마가복음 15장이 들어 있는 맥체인 날짜(' + mcDayYmd68 + ')');
      await C.db.set('together_mission_mcheyne/' + ownerKey + '/' + mcDayYmd68 + '/' + mcSlot68, true); await flush(4);
      eq(M.bibleStats(ownerKey).read, 1, '1225-74: 맥체인으로 이미 읽은 마가복음 15장 → 1독 1장');
      await M.toggleTodayBible('2026-12-28'); await flush(8); M.renderSheetBody(); await flush(2);
      eq([M.todayBibleState(ownerKey, '2026-12-28'), M.bibleStats(ownerKey).read, M.bibleStats(ownerKey).uniqueRead, M.bibleStats(ownerKey).daysDone], [true, 2, 1, 0], '1225-74: 이미 맥체인으로 읽은 장도 오늘의 성경 체크 시 누적 +1 (2장 · 고유 장 1장 유지 · 완료 일수 0)');
      /* 전체 체크(4본문) ↔ 오늘의 성경 분리 */
      await M.mcSetAll(true); await flush(6);
      eq([M.todayBibleState(ownerKey, '2026-12-28'), M.bibleStats(ownerKey).read, M.bibleStats(ownerKey).uniqueRead, M.bibleStats(ownerKey).daysDone], [true, 6, 5, 1], '1225-74: 맥체인 전체 체크(4본문) → 누적 1+1+4=6장 · 고유 5장 · 완료 일수 1 · 오늘의 성경 체크 유지');
      await M.mcSetAll(false); await flush(6);
      /* 1225-74: 전체 해제는 맥체인 4본문과 _todayBible[ymd] 를 함께 해제한다 */
      eq([M.todayBibleState(ownerKey, '2026-12-28'), M.bibleStats(ownerKey).read, M.bibleStats(ownerKey).daysDone], [false, 1, 0], '1225-74→69: 전체 해제 → 날짜 노드·오늘의 성경 함께 빠지고 다른 날 맥체인 마가복음 15장은 보존');
      await M.toggleTodayBible('2026-12-28'); await flush(8);
      eq([M.todayBibleState(ownerKey, '2026-12-28'), M.bibleStats(ownerKey).read, M.bibleStats(ownerKey).uniqueRead], [true, 2, 1], '1225-74: 오늘의 성경 다시 체크 → 누적 2장 (맥체인 마가복음 15 + 오늘의 성경 마가복음 15) · 고유 장 1장 유지');
      await M.toggleTodayBible('2026-12-28'); await flush(8);
      await C.db.del('together_mission_mcheyne/' + ownerKey + '/' + mcDayYmd68 + '/' + mcSlot68); await flush(4);
      eq(M.bibleStats(ownerKey).read, 0, '1225-74: 맥체인 슬롯 해제 → 1독 0장');

      /* (5) 📖 말씀 → 개역한글 뷰어 해당 책/장 */
      if (B.isOpen()) B.close(true);
      await flush(6); if (C._ignorePop) C._ignorePop = 0;
      B.openTodayBible('2026-12-28'); await flush(14);
      ok(B.isOpen() && !!doc.getElementById('bibleViewer'), '1225-74: 오늘의 성경 「📖 말씀」 → 개역한글 뷰어 열림');
      has(doc.getElementById('bibleTitle').textContent, '마가복음 15장', '1225-74: 뷰어 제목 = 마가복음 15장');
      has(doc.getElementById('bibleTitle').textContent, '오늘의 성경', '1225-74: 뷰어 부제 = 오늘의 성경');
      const krv41 = JSON.parse(fs.readFileSync(path.join(krvDir, '41.json'), 'utf8'));
      has(doc.getElementById('bibleBody').textContent, krv41.chapters[14][0], '1225-74: 마가복음 15:1 실제 개역한글 본문 표시');
      ok(doc.getElementById('bibleCheckBtn').hidden === false && doc.getElementById('bibleFootCloseBtn').hidden === true && doc.getElementById('bibleCheckBtn').textContent === '✓ 이 구절 읽음 체크', '1225-80: 오늘의 성경 보기 — 맥체인과 동일하게 읽음 체크 버튼 표시 · 닫기 버튼 숨김 (1225-68 숨김 → 1225-80 변경)');
      B.close(true); await flush(12); if (C._ignorePop) C._ignorePop = 0;
      B.openFromMcheyne('2026-12-28', 0); await flush(14);
      ok(doc.getElementById('bibleCheckBtn').hidden === false && doc.getElementById('bibleFootCloseBtn').hidden === true, '1225-74: 기존 맥체인 뷰어는 읽음 체크 버튼 그대로 표시');
      B.close(true); await flush(12); if (C._ignorePop) C._ignorePop = 0;

      /* (6) 월간교제록 — fellowshipNote 가 빈 값이면 연결된 dept 부서교제록 body 폴백 */
      await C.db.set('together_events/ev68_fb', { title: '부서교제 (자기소개)', typeId: 'together', start: '2027-07-03', end: '', time: '', place: '', note: '', fellowshipNote: '', fellowshipKind: 'dept', checklist: [], author: '최성영', authorKey: ownerKey, createdAt: 968 });
      await C.db.set('together_fellowship/rec68_fb', { type: 'dept', date: '2027-07-03', title: '부서교제 (자기소개)', body: '2027년 7월 3일 (토) 부서교제 (자기소개)\n1. 부서 소개\n2. 마음가짐 나눔', people: [], photos: [], author: '최성영', authorKey: ownerKey, createdAt: 969, eventId: 'ev68_fb' });
      await flush(4);
      eq(F.fmDeptLine(F.fmDeptItems('2027-07').filter(x => x.date === '2027-07-03')[0]), '7/3 (토) 부서교제 (자기소개)\n  1. 부서 소개\n  2. 마음가짐 나눔', '1225-74: 월간교제록 부서교제 — fellowshipNote 빈 값이면 연결 부서교제록 body 폴백 · 자동 머리줄(pureRecordContent) 제거로 중복 없음 · 2칸 들여쓰기');
      await C.db.del('together_events/ev68_fb'); await C.db.del('together_fellowship/rec68_fb'); await flush(2);
    } finally {
      try { if (B.isOpen()) B.close(true); } catch (e0) {}
      try { if (M.sheetKey) M.closeMission(true); } catch (e1) {}
      C.today = prevToday68;
      fb.fetchMock.ext = prevExt68;
      try { await C.db.set('together_mission_mcheyne', JSON.parse(JSON.stringify(snapMc68))); } catch (e2) {}
      try { await C.db.del('together_events/ev68_fb'); await C.db.del('together_fellowship/rec68_fb'); } catch (e3) {}
      M.mcDate = oldMcDate68; M.mcMonth = oldMcMonth68; M.mcCalOpen = false;
      C.ui.tab = 'home'; C.ui.mView = 'mine';
      await flush(8);
    }
  }

  /* ============ 30.25. 1225-74: 미션명 「성경읽기」 통일 · 오늘의 성경 포함 5본문 완료 판정 · 전체 체크 5본문 동기화 · 본문 뷰어 좌측 진행률 바 ============ */
  console.log('30.25) 1225-74 성경읽기 미션명 · 5본문 완료 · 전체 체크 동기화 · 뷰어 진행률 바');
  {
    const ms69 = fs.readFileSync(path.join(ROOT, 'missions.js'), 'utf8');
    const idx69 = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
    const sw69 = fs.readFileSync(path.join(ROOT, 'sw.js'), 'utf8');
    const bv69 = fs.readFileSync(path.join(ROOT, 'bible-viewer.js'), 'utf8');
    const css69 = fs.readFileSync(path.join(ROOT, 'styles.css'), 'utf8');
    has(idx69, 'styles.css?v=1225-80', '1225-74: index.html styles.css?v=1225-80');
    has(idx69, 'missions.js?v=1225-80', '1225-74: index.html missions.js?v=1225-80');
    has(idx69, 'bible-viewer.js?v=1225-80', '1225-74: index.html bible-viewer.js?v=1225-80');
    has(sw69, "var CACHE = 'together-v1225-80'", '1225-74: sw.js CACHE together-v1225-80');
    eq(C.VERSION, '1225-80', '1225-74: core VERSION');

    /* (1) 미션 이름 성경읽기 통일 — 내부 key mcheyne 불변 */
    const def69 = M.defOf('mcheyne');
    ok(!!def69 && def69.k === 'mcheyne' && def69.name === '성경읽기', '1225-74: 미션 정의 mcheyne → 이름 「성경읽기」');
    eq(M.defOf('성경읽기'), null, '1225-74: 내부 key 는 mcheyne 그대로');
    eq(M.SHEET_TITLES.mcheyne.title, '성경읽기', '1225-74: 팝업 제목 = 성경읽기');
    ok(M.SHEET_TITLES.mcheyne.sub.indexOf('맥체인 1독') < 0 && M.SHEET_TITLES.mcheyne.sub.indexOf('오늘의 성경') >= 0, '1225-74: 팝업 부제에서 「맥체인 1독」 제거 — 맥체인 + 오늘의 성경 (' + M.SHEET_TITLES.mcheyne.sub + ')');
    ok(ms69.indexOf('맥체인 성경 1독') < 0 && ms69.indexOf('맥체인 1독') < 0, '1225-74: missions.js 에 옛 미션명 「맥체인 성경 1독」「맥체인 1독」 없음');
    ok(M.SHORT.mcheyne === '성경읽기' && typeof M.toggleMcheyne === 'function' && typeof M.mcheyneState === 'function' && typeof M.mcheyneDayDone === 'function', '1225-74: 내부 키·함수(mcheyne·toggleMcheyne·mcheyneState) 그대로 유지');
    eq(M.mcheyneDayTotal('2026-12-28'), 5, '1225-74: 2026-12-28 필수 본문 5개');
    eq(M.mcheyneDayTotal('2026-12-27'), 4, '1225-74: 2026-12-27 필수 본문 4개');
    eq(M.mcheyneDayTotal('2027-08-02'), 5, '1225-74: 2027-08-02 필수 본문 5개');
    eq(M.mcheyneDayTotal('2027-08-03'), 4, '1225-74: 2027-08-03 필수 본문 4개');

    const prevToday69 = C.today;
    const snapMc69 = fb.get('together_mission_mcheyne') || {};
    const snapCfg69 = fb.get('together_mission_config');
    const oldMcDate69 = M.mcDate, oldMcMonth69 = M.mcMonth, oldCal69 = M.mcCalOpen;
    try {
      C.today = () => '2026-12-28';
      await C.db.set('together_mission_mcheyne', {}); await flush(4);
      await C.db.patch('together_mission_config', { startDate: '2026-12-01' }); await flush(2);
      await C.db.set('together_mission_config/mcheyne', { freq: 'daily', fine: 1000, weeklyTarget: 7 }); await flush(2);
      await C.db.set('together_mission_config/participants', { [ownerKey]: true }); await flush(2);

      /* 화면 제목·라벨 통일 — 홈 미션 목록 · 내 미션 요약 카드 · 팝업 헤더 · 미션 설정 · 전체 현황 */
      C.ui.tab = 'home'; C.app.render(); await flush(2);
      has(doc.querySelector('#homeMission_mcheyne .mprog-name').textContent, '성경읽기', '1225-74: 홈 미션 목록 이름 「성경읽기」');
      ok(doc.getElementById('homeMission_mcheyne').textContent.indexOf('맥체인 1독') < 0, '1225-74: 홈 미션 목록에 「맥체인 1독」 없음');
      C.ui.tab = 'mission'; C.ui.mView = 'mine'; M.render(doc.getElementById('app')); await flush(2);
      eq(doc.querySelector('#mcheyneCard .msum-name').textContent, '① 성경읽기', '1225-74: 내 미션 요약 카드 제목 「① 성경읽기」');
      ok(doc.getElementById('mcheyneCard').innerHTML.indexOf('맥체인 1독') < 0 && !doc.querySelector('#mcheyneCard .msum-small'), '1225-74: 요약 카드에서 「맥체인 1독」 부제 제거');
      C.ui.mView = 'config'; M.render(doc.getElementById('app')); await flush(2);
      has(doc.querySelector('.cfg-row[data-mk="mcheyne"] .cfg-name').textContent, '성경읽기', '1225-74: 미션 설정 행 이름 「성경읽기」');
      has(doc.querySelector('.cfg-row[data-mk="mcheyne"] .cfg-name').textContent, '오늘의 성경', '1225-74: 미션 설정 힌트에 맥체인 4본문 + 오늘의 성경');
      ok(doc.getElementById('app').textContent.indexOf('맥체인 성경 1독') < 0, '1225-74: 미션 설정에 「맥체인 성경 1독」 없음');
      C.ui.mView = 'all'; M.periodKind = 'weekpick'; M.periodWeek = '2026-12-28'; M.render(doc.getElementById('app')); await flush(2);
      has(doc.querySelector('.feed-card .chip-row').textContent, '성경읽기', '1225-74: 전체 현황 최근 수행 필터 칩 「성경읽기」');
      ok(doc.querySelector('.feed-card .chip-row').textContent.indexOf('맥체인') < 0, '1225-74: 전체 현황 칩에 「맥체인」 없음');
      has(doc.querySelector('.fine-card[data-user="' + ownerKey + '"] .fine-name').textContent, '성경읽기', '1225-74: 전체 현황 참여자 카드 「성경읽기 N/365일」');
      has(doc.getElementById('app').textContent, '오늘의 성경', '1225-74: 정산 기준에 오늘의 성경 5본문 설명');
      C.ui.mView = 'mine'; M.render(doc.getElementById('app')); await flush(2);

      /* (2) 2026-12-28: 맥체인 4본문만 → 미완료 (4/5) */
      M.mcDate = '2026-12-28'; M.mcMonth = '2026-12'; M.mcCalOpen = false;
      M.openMission('mcheyne'); await flush(8);
      has(doc.getElementById('sheetTitle').textContent, '성경읽기', '1225-74: 팝업 헤더 「📚 성경읽기」');
      has(doc.getElementById('sheetTitle').textContent, '맥체인 + 오늘의 성경', '1225-74: 팝업 부제 「맥체인 + 오늘의 성경」');
      ok(doc.getElementById('sheetTitle').textContent.indexOf('맥체인 1독') < 0, '1225-74: 팝업 헤더에 「맥체인 1독」 없음');
      eq(doc.getElementById('mcAllNote').textContent, '5본문 한 번에 읽음 처리', '1225-74: 오늘의 성경 있는 날 전체 체크 안내 「5본문 한 번에 읽음 처리」');
      has(doc.querySelector('#sheetBody .foot-note').textContent, '0/5', '1225-74: 2026-12-28 진행 줄 0/5');
      for (let i = 0; i < 4; i++) await C.db.set('together_mission_mcheyne/' + ownerKey + '/2026-12-28/' + i, true);
      await flush(4); M.renderSheetBody(); await flush(2);
      eq(M.mcheyneState(ownerKey, '2026-12-28'), [true, true, true, true], '1225-74: 2026-12-28 맥체인 4본문 체크 상태');
      ok(!M.mcheyneDayDone(ownerKey, '2026-12-28'), '1225-74: 2026-12-28 맥체인 4본문만 → 미완료');
      ok(!M.datesWith('mcheyne', ownerKey)['2026-12-28'] && !M.onTimeDatesWith('mcheyne', ownerKey)['2026-12-28'], '1225-74: 4/5 는 datesWith·onTimeDatesWith 에 포함되지 않음');
      eq([M.mcProgress(ownerKey).done, M.cycleStatus(ownerKey).status.mcheyne], [0, 'todo'], '1225-74: 4/5 → 완료 일수 0 · 오늘 상태 미완료(todo)');
      has(doc.querySelector('#sheetBody .foot-note').textContent, '4/5', '1225-74: 4본문만 체크 → 「이 날 4/5 본문」');
      eq(doc.getElementById('mcAllNote').textContent, '5본문 한 번에 읽음 처리', '1225-74: 4/5 에서도 전체 체크 안내는 5본문');
      has(doc.getElementById('mcCheckAllBtn').textContent, '전체 체크', '1225-74: 4/5 → ✓ 전체 체크 버튼');
      has(doc.getElementById('sheetTitle').textContent, '미완료', '1225-74: 팝업 헤더 — 4/5 미완료 배지');
      C.ui.tab = 'mission'; C.ui.mView = 'mine'; M.render(doc.getElementById('app')); await flush(2);
      has(doc.getElementById('mcheyneCard').textContent, '오늘 본문 4/5', '1225-74: 내 미션 요약 카드 오늘 본문 4/5');
      has(doc.getElementById('mcheyneCard').textContent, '미완료', '1225-74: 내 미션 요약 카드 상태 미완료');

      /* (3) 오늘의 성경까지 체크 → 완료 (5/5), 해제 → 다시 미완료 (4/5) */
      await M.toggleTodayBible('2026-12-28'); await flush(8);
      ok(M.todayBibleState(ownerKey, '2026-12-28') && M.mcheyneDayDone(ownerKey, '2026-12-28'), '1225-74: 4본문 상태에서 오늘의 성경 체크 → 즉시 완료');
      eq([M.mcProgress(ownerKey).done, M.cycleStatus(ownerKey).status.mcheyne, M.mcheyneDayOnTime(ownerKey, '2026-12-28')], [1, 'done', true], '1225-74: 5/5 → 완료 일수 1 · 상태 완료 · 벌금 면제');
      ok(!!M.datesWith('mcheyne', ownerKey)['2026-12-28'] && !!M.onTimeDatesWith('mcheyne', ownerKey)['2026-12-28'], '1225-74: 5/5 → datesWith·onTimeDatesWith 포함');
      has(doc.querySelector('#sheetBody .foot-note').textContent, '5/5', '1225-74: 5본문 완료 → 「이 날 5/5 본문」');
      eq(doc.getElementById('mcAllNote').textContent, '5본문 모두 읽음', '1225-74: 5/5 → 전체 체크 안내 「5본문 모두 읽음」');
      has(doc.getElementById('mcCheckAllBtn').textContent, '전체 해제', '1225-74: 5/5 → ↺ 전체 해제 버튼');
      has(doc.getElementById('sheetTitle').textContent, '오늘 완료 ✓', '1225-74: 팝업 헤더 — 5/5 오늘 완료 ✓');
      has(doc.getElementById('mcheyneCard').textContent, '오늘 본문 5/5', '1225-74: 요약 카드 오늘 본문 5/5');
      has(doc.getElementById('mcheyneCard').textContent, '완료 ✓', '1225-74: 요약 카드 완료 ✓');
      await M.toggleTodayBible('2026-12-28'); await flush(8);
      ok(!M.mcheyneDayDone(ownerKey, '2026-12-28') && M.cycleStatus(ownerKey).status.mcheyne === 'todo', '1225-74: 오늘의 성경 해제 → 다시 미완료(4/5)');
      has(doc.querySelector('#sheetBody .foot-note').textContent, '4/5', '1225-74: 해제 후 진행 줄 4/5');

      /* (4) 오늘의 성경만 체크 → 미완료 (1/5), 나머지 4본문 채우면 완료 (5/5) */
      await C.db.del('together_mission_mcheyne/' + ownerKey + '/2026-12-28'); await flush(4);
      M.renderSheetBody(); await flush(2);
      await M.toggleTodayBible('2026-12-28'); await flush(8);
      eq([M.todayBibleState(ownerKey, '2026-12-28'), M.mcheyneState(ownerKey, '2026-12-28').filter(Boolean).length], [true, 0], '1225-74: 오늘의 성경만 체크(맥체인 4본문 0)');
      ok(!M.mcheyneDayDone(ownerKey, '2026-12-28'), '1225-74: 오늘의 성경만 체크 → 미완료');
      has(doc.querySelector('#sheetBody .foot-note').textContent, '1/5', '1225-74: 오늘의 성경만 → 「이 날 1/5 본문」');
      eq(doc.getElementById('mcAllNote').textContent, '5본문 한 번에 읽음 처리', '1225-74: 1/5 → 전체 체크 안내 5본문');
      has(doc.getElementById('sheetTitle').textContent, '미완료', '1225-74: 1/5 팝업 헤더 미완료');
      for (let i = 0; i < 4; i++) await C.db.set('together_mission_mcheyne/' + ownerKey + '/2026-12-28/' + i, true);
      await flush(4); M.renderSheetBody(); await flush(2);
      ok(M.mcheyneDayDone(ownerKey, '2026-12-28'), '1225-74: 오늘의 성경 체크 상태에서 맥체인 4본문 채우면 완료');
      has(doc.querySelector('#sheetBody .foot-note').textContent, '5/5', '1225-74: 1/5 → 4본문 추가 → 5/5');
      await C.db.del('together_mission_mcheyne/' + ownerKey + '/2026-12-28');
      await C.db.del('together_mission_mcheyne/' + ownerKey + '/_todayBible/2026-12-28'); await flush(4);

      /* (5) 범위 밖 날짜(2026-12-27 · 2027-08-03): 맥체인 4본문만으로 완료 (4/4) */
      C.today = () => '2026-12-27';
      M.mcDate = '2026-12-27'; M.mcMonth = '2026-12'; M.renderSheetBody(); await flush(2);
      ok(!doc.getElementById('mcTodayBibleRow'), '1225-74: 2026-12-27 오늘의 성경 카드 없음');
      eq(doc.getElementById('mcAllNote').textContent, '4본문 한 번에 읽음 처리', '1225-74: 2026-12-27 전체 체크 안내 「4본문 한 번에 읽음 처리」');
      has(doc.querySelector('#sheetBody .foot-note').textContent, '0/4', '1225-74: 2026-12-27 진행 줄 0/4');
      for (let i = 0; i < 4; i++) await C.db.set('together_mission_mcheyne/' + ownerKey + '/2026-12-27/' + i, true);
      await flush(4); M.renderSheetBody(); await flush(2);
      ok(M.mcheyneDayDone(ownerKey, '2026-12-27'), '1225-74: 2026-12-27 맥체인 4본문만으로 완료');
      eq([M.mcProgress(ownerKey).done, M.cycleStatus(ownerKey).status.mcheyne], [1, 'done'], '1225-74: 2026-12-27 4/4 → 완료 일수 1 (2026-12-28 기준 오늘은 12-27)');
      has(doc.querySelector('#sheetBody .foot-note').textContent, '4/4', '1225-74: 2026-12-27 「이 날 4/4 본문」');
      eq(doc.getElementById('mcAllNote').textContent, '4본문 모두 읽음', '1225-74: 2026-12-27 4/4 → 「4본문 모두 읽음」');
      C.today = () => '2027-08-03';
      M.mcDate = '2027-08-03'; M.mcMonth = '2027-08'; M.renderSheetBody(); await flush(2);
      ok(!doc.getElementById('mcTodayBibleRow') && !M.todayBibleOf('2027-08-03'), '1225-74: 2027-08-03 오늘의 성경 없음');
      eq(doc.getElementById('mcAllNote').textContent, '4본문 한 번에 읽음 처리', '1225-74: 2027-08-03 전체 체크 안내 4본문');
      for (let i = 0; i < 4; i++) await C.db.set('together_mission_mcheyne/' + ownerKey + '/2027-08-03/' + i, true);
      await flush(4); M.renderSheetBody(); await flush(2);
      ok(M.mcheyneDayDone(ownerKey, '2027-08-03'), '1225-74: 2027-08-03 맥체인 4본문만으로 완료');
      has(doc.querySelector('#sheetBody .foot-note').textContent, '4/4', '1225-74: 2027-08-03 「이 날 4/4 본문」');
      await C.db.del('together_mission_mcheyne/' + ownerKey + '/2026-12-27');
      await C.db.del('together_mission_mcheyne/' + ownerKey + '/2027-08-03'); await flush(4);

      /* (6) ✓ 전체 체크 / ↺ 전체 해제 — 5본문(맥체인 4 + 오늘의 성경) 동시 체크/해제 */
      C.today = () => '2026-12-28';
      M.mcDate = '2026-12-28'; M.mcMonth = '2026-12'; M.renderSheetBody(); await flush(2);
      const logSetAll69 = fb.log.length;
      await M.mcSetAll(true); await flush(6);
      eq(M.mcheyneState(ownerKey, '2026-12-28'), [true, true, true, true], '1225-74: 전체 체크 → 맥체인 4본문 true');
      eq(M.todayBibleState(ownerKey, '2026-12-28'), true, '1225-74: 전체 체크 → _todayBible[2026-12-28] true');
      ok(M.mcheyneDayDone(ownerKey, '2026-12-28'), '1225-74: 전체 체크 직후 5본문 완료');
      const tbRec74b = fb.get('together_mission_mcheyne/' + ownerKey + '/_todayBible/2026-12-28');
      ok(fb.get('together_mission_mcheyne/' + ownerKey + '/2026-12-28/0') === true && fb.get('together_mission_mcheyne/' + ownerKey + '/2026-12-28/3') === true && tbRec74b && tbRec74b.done === true && tbRec74b.late === false && typeof tbRec74b.completedAt === 'number', '1225-74: 전체 체크 저장 경로 — 날짜 노드 0~3 + _todayBible { done:true, completedAt, late:false }');
      const writesSetAll69 = fb.log.slice(logSetAll69).filter(l => l.m !== 'GET');
      eq([writesSetAll69.length, writesSetAll69[0] && writesSetAll69[0].m, writesSetAll69[0] && writesSetAll69[0].p], [1, 'PATCH', 'together_mission_mcheyne/' + ownerKey], '1225-74: 전체 체크 = 평탄 multi-path PATCH 1회');
      has(doc.getElementById('toastRoot').textContent, '5본문 모두 읽음으로 체크했습니다', '1225-74: 전체 체크 토스트 5본문');
      has(doc.querySelector('#sheetBody .foot-note').textContent, '5/5', '1225-74: 전체 체크 후 5/5');
      await M.mcSetAll(false); await flush(6);
      eq(M.mcheyneState(ownerKey, '2026-12-28'), [false, false, false, false], '1225-74: 전체 해제 → 맥체인 4본문 해제');
      eq(M.todayBibleState(ownerKey, '2026-12-28'), false, '1225-74: 전체 해제 → _todayBible[2026-12-28] 해제');
      ok(!M.mcheyneDayDone(ownerKey, '2026-12-28') && fb.get('together_mission_mcheyne/' + ownerKey + '/2026-12-28') === null, '1225-74: 전체 해제 → 날짜 노드 삭제 · 미완료');
      eq(fb.get('together_mission_mcheyne/' + ownerKey + '/_todayBible/2026-12-28'), null, '1225-74: 전체 해제 → _todayBible[2026-12-28] 삭제');
      has(doc.getElementById('toastRoot').textContent, '5본문 체크를 해제했습니다', '1225-74: 전체 해제 토스트 5본문');
      /* 범위 밖 날짜 전체 체크는 4본문만 — _todayBible 을 만들지 않는다 */
      C.today = () => '2026-12-27';
      M.mcDate = '2026-12-27'; M.renderSheetBody(); await flush(2);
      await M.mcSetAll(true); await flush(6);
      ok(M.mcheyneDayDone(ownerKey, '2026-12-27') && fb.get('together_mission_mcheyne/' + ownerKey + '/_todayBible/2026-12-27') === null, '1225-74: 2026-12-27 전체 체크는 4본문만 · _todayBible 미생성');
      has(doc.getElementById('toastRoot').textContent, '4본문 모두 읽음으로 체크했습니다', '1225-74: 범위 밖 전체 체크 토스트 4본문');
      await M.mcSetAll(false); await flush(6);
      C.today = () => '2026-12-28';
      await C.db.del('together_mission_mcheyne/' + ownerKey + '/_todayBible/2026-12-28'); await flush(2);

      /* (7) 주간 현황 · 벌금 판정 함수도 동일한 5본문 완료 기준 */
      await C.db.set('together_mission_mcheyne', {}); await flush(2);
      for (let i = 0; i < 4; i++) await C.db.set('together_mission_mcheyne/' + ownerKey + '/2026-12-28/' + i, true);
      await flush(4);
      C.today = () => '2026-12-28';
      let ws69 = M.weeklyStatus();
      let row69 = ws69.users.find(u => u.key === ownerKey);
      ok(!!row69 && row69.cells.mcheyne.kind === 'daily', '1225-74: 주간 현황 참여자 행 존재');
      eq([row69.cells.mcheyne.count, row69.cells.mcheyne.total, row69.cells.mcheyne.todayDone, row69.cells.mcheyne.cls], [0, 1, false, 'zero'], '1225-74: 주간 현황 — 4/5 는 완료 일수 0 · 오늘 미완료(zero)');
      C.today = () => '2026-12-29';
      let rep69 = M.report(M.periodRange('weekpick', '2026-12-28')).users.find(u => u.key === ownerKey).missions.mcheyne;
      eq([rep69.ok, rep69.fail, rep69.fine, rep69.inProgressOk], [0, 1, 1000, false], '1225-74: 벌금 판정 — 12-28 4/5 는 실패 1회·벌금 1,000원');
      C.today = () => '2026-12-28';
      await M.toggleTodayBible('2026-12-28'); await flush(8);
      C.today = () => '2026-12-28';
      ws69 = M.weeklyStatus(); row69 = ws69.users.find(u => u.key === ownerKey);
      eq([row69.cells.mcheyne.count, row69.cells.mcheyne.total, row69.cells.mcheyne.todayDone, row69.cells.mcheyne.cls, row69.cells.mcheyne.text], [1, 1, true, 'done', '1/1'], '1225-74: 주간 현황 — 5/5 완료→ 완료 일수 1 · 오늘 완료(done)');
      C.today = () => '2026-12-29';
      rep69 = M.report(M.periodRange('weekpick', '2026-12-28')).users.find(u => u.key === ownerKey).missions.mcheyne;
      eq([rep69.ok, rep69.fail, rep69.fine], [1, 0, 0], '1225-74: 벌금 판정 — 12-28 5/5 는 성공 1회·벌금 0원');

      /* (8) 1225-74: 본문 뷰어 좌측 세로 진행률 바 (맥체인·오늘의 성경·전체성경 공통) */
      C.today = () => '2026-12-28';
      if (M.sheetKey) M.closeMission(true);
      if (B.isOpen()) B.close(true);
      await flush(8); if (C._ignorePop) C._ignorePop = 0;
      has(css69, '.bible-progress { position: absolute; left: 0; top: 0; bottom: 0; width: 4px; background: #e2e8f0;', '1225-74: 진행률 바 CSS — 좌측 가장자리 세로 4px 트랙');
      has(css69, '.bible-progress-fill { position: absolute; left: 0; top: 0; width: 100%; height: 0%; background: #2563eb;', '1225-74: 진행률 채움 CSS — 기본 파랑 #2563eb · 0% 시작');
      has(css69, '.bible-progress.tb .bible-progress-fill { background: #0f766e; }', '1225-74: 오늘의 성경 모드 채움 #0f766e');
      has(bv69, "addEventListener('scroll', B._onBodyScroll, { passive: true })", '1225-74: scroll 리스너 passive: true');
      has(bv69, 'requestAnimationFrame', '1225-74: 진행률 갱신 rAF');
      B.openTodayBible('2026-12-28'); await flush(14);
      ok(!!doc.getElementById('bibleProgress') && !!doc.getElementById('bibleProgressFill'), '1225-74: 뷰어 열면 #bibleProgress · #bibleProgressFill 생성');
      ok(doc.getElementById('bibleProgress').classList.contains('tb'), '1225-74: 오늘의 성경 보기 → 진행률 바 .tb (틸)');
      eq(parseFloat(doc.getElementById('bibleProgressFill').style.height), 100, '1225-74: 스크롤 없는(한 화면) 본문 → 진행률 100%');
      const bd69 = doc.getElementById('bibleBody');
      Object.defineProperty(bd69, 'scrollHeight', { value: 1000, configurable: true });
      Object.defineProperty(bd69, 'clientHeight', { value: 500, configurable: true });
      Object.defineProperty(bd69, 'scrollTop', { value: 0, writable: true, configurable: true });
      B.updateProgress();
      eq(parseFloat(doc.getElementById('bibleProgressFill').style.height), 0, '1225-74: 스크롤 가능한 본문 맨 위 → 0%');
      bd69.scrollTop = 250; B.updateProgress();
      eq([parseFloat(doc.getElementById('bibleProgressFill').style.height), doc.getElementById('bibleProgress').getAttribute('aria-valuenow')], [50, '50'], '1225-74: 중간 스크롤 → 50%');
      bd69.scrollTop = 500; B.updateProgress();
      eq(parseFloat(doc.getElementById('bibleProgressFill').style.height), 100, '1225-74: 맨 아래 스크롤 → 100%');
      B.close(true); await flush(12); if (C._ignorePop) C._ignorePop = 0;
      ok(!doc.getElementById('bibleViewer') && !doc.getElementById('bibleProgress'), '1225-74: 뷰어 닫으면 진행률 바 DOM 정리');
      B.openFromMcheyne('2026-12-28', 0); await flush(14);
      ok(!!doc.getElementById('bibleProgress') && !doc.getElementById('bibleProgress').classList.contains('tb'), '1225-74: 맥체인 본문 보기 → 진행률 바 기본 파랑(.tb 없음)');
      B.close(true); await flush(12); if (C._ignorePop) C._ignorePop = 0;
      B.openAll(); await flush(14);
      ok(!!doc.getElementById('bibleProgress') && !doc.getElementById('bibleProgress').classList.contains('tb'), '1225-74: 전체성경 보기 → 진행률 바 표시');
      B.close(true); await flush(12); if (C._ignorePop) C._ignorePop = 0;
    } finally {
      try { if (B.isOpen()) B.close(true); } catch (e0) {}
      try { if (M.sheetKey) M.closeMission(true); } catch (e1) {}
      C.today = prevToday69;
      try { await C.db.set('together_mission_mcheyne', JSON.parse(JSON.stringify(snapMc69))); } catch (e2) {}
      try { if (snapCfg69 == null) await C.db.del('together_mission_config'); else await C.db.set('together_mission_config', JSON.parse(JSON.stringify(snapCfg69))); } catch (e3) {}
      M.mcDate = oldMcDate69; M.mcMonth = oldMcMonth69; M.mcCalOpen = oldCal69;
      C.ui.tab = 'home'; C.ui.mView = 'mine';
      await flush(8);
    }
  }

  /* ============ 30.26. 1225-74: 성경읽기 1독(1,189장) 100% 초과 허용 — 누적 장수·퍼센트 상한 제거·도넛 2번째 호·가로 바·초과 표시 ============ */
  console.log('30.26) 1225-74 성경읽기 1독 100% 초과 — 누적 장수·퍼센트·도넛 2중 호·가로 바·초과 표시');
  {
    const ms70 = fs.readFileSync(path.join(ROOT, 'missions.js'), 'utf8');
    const css70 = fs.readFileSync(path.join(ROOT, 'styles.css'), 'utf8');
    const idx70 = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
    const sw70 = fs.readFileSync(path.join(ROOT, 'sw.js'), 'utf8');
    has(idx70, 'styles.css?v=1225-80', '1225-74: index.html styles.css?v=1225-80');
    has(idx70, 'missions.js?v=1225-80', '1225-74: index.html missions.js?v=1225-80');
    has(idx70, 'core.js?v=1225-80', '1225-74: index.html core.js?v=1225-80');
    has(sw70, "var CACHE = 'together-v1225-80'", '1225-74: sw.js CACHE together-v1225-80');
    eq(C.VERSION, '1225-80', '1225-74: core VERSION');
    has(ms70, 'var uniqueRead = Object.keys(set).length;', '1225-74: missions.js — 고유 장수(uniqueRead) 별도 계산');
    ok(ms70.indexOf('if (read > total) read = total;') < 0, '1225-74: missions.js — read 1,189장 상한 클램프 제거');
    ok(ms70.indexOf('Math.min(100, b.pct)') < 0 && ms70.indexOf("pct >= 100 ? '100%'") < 0, '1225-74: missions.js — 퍼센트 100% 상한 제거');
    has(css70, '.mc-donut-over { fill: none; stroke: #0f766e;', '1225-74: 도넛 2번째 호 CSS .mc-donut-over 틸 #0f766e');
    has(css70, '.mc-donut-bar { flex: 0 0 100%; position: relative; height: 7px;', '1225-74: 가로 진행 바 CSS .mc-donut-bar');
    has(css70, '.mc-donut-bar-over { position: absolute; left: 0; top: 0; bottom: 0; max-width: 100%; background: #0f766e;', '1225-74: 가로 바 초과분 틸 겹침 · max-width 100% (넘침 방지)');

    /* 시나리오 사용자: 맥체인 슬롯(장 수 1~2)을 골라 정확히 target 장이 되게 채운 노드 */
    function mkBibleNode(target) {
      const slots = [];
      MC.days.forEach((d, di) => d.forEach((r, si) => { slots.push({ di, si, n: C.bible.chapterKeysOfRef(r).length }); }));
      const node = {}; let sum = 0;
      for (const s of slots) {
        if (sum + s.n > target) continue;
        const ymd = C.addDays('2026-01-01', s.di);
        (node[ymd] = node[ymd] || {})[s.si] = true;
        sum += s.n;
        if (sum === target) break;
      }
      return { node, sum };
    }
    const prevToday70 = C.today;
    const snapMc70 = fb.get('together_mission_mcheyne') || {};
    const snapCfg70 = fb.get('together_mission_config');
    try {
      C.today = () => '2026-12-28';
      await C.db.set('together_mission_mcheyne', {}); await flush(4);

      /* (1) 2026-12-28 5본문(서로 다른 장) = 5장 → 0.4% */
      await C.db.set('together_mission_mcheyne/u_over5/2026-12-28', { 0: true, 1: true, 2: true, 3: true });
      await C.db.set('together_mission_mcheyne/u_over5/_todayBible/2026-12-28', true);
      await flush(4);
      const b5 = M.bibleStats('u_over5');
      eq([b5.read, b5.uniqueRead, b5.total, b5.pct, b5.pctText, b5.remain, b5.remaining, b5.overflow, b5.lap], [5, 5, 1189, 0.4, '0.4%', 1184, 1184, 0, 0], '1225-74: read 5 (2026-12-28 5본문 서로 다른 장) → 0.4% · 남은 1,184장 · 초과 0 · lap 0');
      const d5 = doc.createElement('div'); d5.innerHTML = M.donutHtml('u_over5');
      eq([d5.querySelector('#mcDonutPct').textContent, d5.querySelector('.mc-donut-center span').textContent], ['0.4%', '달성'], '1225-74: 5장 도넛 중앙 0.4% · 달성');
      eq([d5.querySelector('#mcDonutRead').textContent, d5.querySelector('#mcDonutRemain').textContent], ['5 / 1,189장', '1,184장'], '1225-74: 5장 읽은 5 / 1,189장 · 남은 장수 1,184장');
      ok(!d5.querySelector('#mcDonutOver') && !d5.querySelector('#mcDonutBarOver') && parseFloat(d5.querySelector('#mcDonutFill').getAttribute('stroke-dashoffset')) > 200, '1225-74: 100% 이하 → 2번째 호·초과 바 없음 · 기본 파란 호만');

      /* (2) read 1189 → 100.0% · 1독 완료 · 남은 0 · 초과 0 · lap 1 */
      const n1189 = mkBibleNode(1189);
      eq(n1189.sum, 1189, '1225-74: 준비 — 맥체인 슬롯으로 정확히 1,189장 노드 구성');
      await C.db.set('together_mission_mcheyne/u_over1189', n1189.node); await flush(4);
      const b1189 = M.bibleStats('u_over1189');
      eq([b1189.read, b1189.pct, b1189.pctText, b1189.remain, b1189.overflow, b1189.lap], [1189, 100, '100.0%', 0, 0, 1], '1225-74: read 1,189 → 100.0% · 남은 0 · 초과 0 · lap 1');
      ok(b1189.uniqueRead > 0 && b1189.uniqueRead <= 1189, '1225-74: 고유 장수(uniqueRead) 별도 계산 · 1,189장 이하 (' + b1189.uniqueRead + ')');
      const d1189 = doc.createElement('div'); d1189.innerHTML = M.donutHtml('u_over1189');
      eq([d1189.querySelector('#mcDonutPct').textContent, d1189.querySelector('.mc-donut-center span').textContent, d1189.querySelector('#mcDonutRemain').textContent], ['100.0%', '1독 완료', '1독 완료'], '1225-74: 1,189장 도넛 중앙 100.0% · 1독 완료 · 초과 행 1독 완료');
      ok(Math.abs(parseFloat(d1189.querySelector('#mcDonutFill').getAttribute('stroke-dashoffset'))) < 0.01 && !d1189.querySelector('#mcDonutOver'), '1225-74: read 1,189 → 파란 호 꽉 참(dashoffset 0) · 2번째 호 없음');

      /* (3) read 1250 → 105.1% · 초과 61 · 도넛 2번째 호 각도 > 0 · 중앙 105.1% + 초과 */
      const n1250 = mkBibleNode(1250);
      eq(n1250.sum, 1250, '1225-74: 준비 — 맥체인 슬롯으로 정확히 1,250장 노드 구성');
      await C.db.set('together_mission_mcheyne/u_over1250', n1250.node); await flush(4);
      const b1250 = M.bibleStats('u_over1250');
      eq([b1250.read, b1250.pct, b1250.pctText, b1250.remain, b1250.overflow, b1250.lap], [1250, 105.1, '105.1%', 0, 61, 1], '1225-74: read 1,250 → 105.1% · 남은 0 · 초과 61 · lap 1');
      const d1250 = doc.createElement('div'); d1250.innerHTML = M.donutHtml('u_over1250');
      eq([d1250.querySelector('#mcDonutPct').textContent, d1250.querySelector('.mc-donut-center span').textContent], ['105.1%', '초과'], '1225-74: 1,250장 도넛 중앙 105.1% · 초과');
      eq([d1250.querySelector('#mcDonutRead').textContent, d1250.querySelector('#mcDonutRemain').textContent], ['1,250 / 1,189장', '+61장 (1독 완료)'], '1225-74: 1,250 / 1,189장 · 초과 읽음 +61장 (1독 완료)');
      const rows1250 = Array.from(d1250.querySelectorAll('.mc-donut-row')).map(r => r.textContent.replace(/\s+/g, ' ').trim());
      ok(rows1250.some(t => t.indexOf('초과 읽음') >= 0 && t.indexOf('+61장 (1독 완료)') >= 0), '1225-74: 하단 행 라벨 「초과 읽음」 · 「+61장 (1독 완료)」');
      const f1250 = d1250.querySelector('#mcDonutFill'), o1250 = d1250.querySelector('#mcDonutOver');
      ok(!!f1250 && Math.abs(parseFloat(f1250.getAttribute('stroke-dashoffset'))) < 0.01, '1225-74: 100% 초과 → 1바퀴(100%) 파란 호 꽉 채움 (dashoffset 0)');
      const cLen70 = 2 * Math.PI * 34;
      const oOff1250 = o1250 ? parseFloat(o1250.getAttribute('stroke-dashoffset')) : NaN;
      const oDash1250 = o1250 ? parseFloat(o1250.getAttribute('stroke-dasharray')) : NaN;
      const oAngle1250 = (1 - oOff1250 / oDash1250) * 360;
      ok(!!o1250 && Math.abs(oDash1250 - cLen70) < 0.05 && oOff1250 > 0 && oOff1250 < oDash1250 && Math.abs(oAngle1250 - 18.36) < 0.1, '1225-74: 도넛 2번째 호 각도 > 0 — 초과 5.1% = 18.36° (실측 ' + oAngle1250.toFixed(2) + '°)');
      eq([parseFloat(d1250.querySelector('#mcDonutBarFill').style.width), parseFloat(d1250.querySelector('#mcDonutBarOver').style.width)], [100, 5.1], '1225-74: 가로 바 — 파란 100% 위에 틸 초과분 5.1% 겹침');
      ok(d1250.querySelector('#mcDonutCard').classList.contains('over') && d1250.querySelector('.mc-donut-center').classList.contains('over'), '1225-74: 100% 초과 카드·중앙 .over 클래스');

      /* (4) read 1460 → 122.8% · 초과 271 */
      const n1460 = mkBibleNode(1460);
      eq(n1460.sum, 1460, '1225-74: 준비 — 맥체인 슬롯으로 정확히 1,460장 노드 구성');
      await C.db.set('together_mission_mcheyne/u_over1460', n1460.node); await flush(4);
      const b1460 = M.bibleStats('u_over1460');
      eq([b1460.read, b1460.pct, b1460.pctText, b1460.remain, b1460.overflow, b1460.lap], [1460, 122.8, '122.8%', 0, 271, 1], '1225-74: read 1,460 → 122.8% · 남은 0 · 초과 271 · lap 1');
      const d1460 = doc.createElement('div'); d1460.innerHTML = M.donutHtml('u_over1460');
      eq([d1460.querySelector('#mcDonutPct').textContent, d1460.querySelector('#mcDonutRemain').textContent, parseFloat(d1460.querySelector('#mcDonutBarOver').style.width)], ['122.8%', '+271장 (1독 완료)', 22.8], '1225-74: 1,460장 도넛 122.8% · +271장 (1독 완료) · 초과 바 22.8%');
    } finally {
      C.today = prevToday70;
      try { await C.db.set('together_mission_mcheyne', JSON.parse(JSON.stringify(snapMc70))); } catch (e0) {}
      try { if (snapCfg70 == null) await C.db.del('together_mission_config'); else await C.db.set('together_mission_config', JSON.parse(JSON.stringify(snapCfg70))); } catch (e1) {}
      await flush(8);
    }
  }


  /* ============ 30.27. 1225-74: 주간 순위 4레인 달리기 레이스 — 100% 도달 순서·달성률 정렬·주간 리셋·달리기 동작 ============ */
  console.log('30.27) 1225-74 주간 순위 레이스 — 100% 도달 순서·달성률·주간 리셋·달리기 동작');
  {
    const ms71 = fs.readFileSync(path.join(ROOT, 'missions.js'), 'utf8');
    const css71 = fs.readFileSync(path.join(ROOT, 'styles.css'), 'utf8');
    const idx71 = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
    const sw71 = fs.readFileSync(path.join(ROOT, 'sw.js'), 'utf8');
    has(idx71, 'styles.css?v=1225-80', '1225-74: index.html styles.css?v=1225-80');
    has(idx71, 'missions.js?v=1225-80', '1225-74: index.html missions.js?v=1225-80');
    has(idx71, 'core.js?v=1225-80', '1225-74: index.html core.js?v=1225-80');
    has(sw71, "var CACHE = 'together-v1225-80'", '1225-74: sw.js CACHE together-v1225-80');
    eq(C.VERSION, '1225-80', '1225-74: core VERSION');
    has(ms71, 'M.RACE_LANES = 4;', '1225-74: 4레인 상수');
    has(css71, '@keyframes wkRun', '1225-74: 달리기 @keyframes wkRun');
    has(css71, 'animation: wkRun .46s ease-in-out infinite alternate', '1225-74: .wk-emoji 계속 달리는 무한 반복 애니메이션');
    has(css71, 'transform: scaleX(-1)', '1225-74: 달리기 캐릭터 좌우 반전(오른쪽 결승선 방향)');
    has(css71, 'repeating-conic-gradient(#475569 0 25%, #fff 0 50%)', '1225-74: 체크무늬 세로 결승선 CSS');
    has(css71, '.wk-rank.r1 { background: #fef3c7;', '1225-74: 1위 금 배지');
    has(css71, '.wk-rank.r2 { background: #e5e7eb;', '1225-74: 2위 은 배지');
    has(css71, '.wk-rank.r3 { background: #ffedd5;', '1225-74: 3위 동 배지');
    has(css71, '.wk-rank.r4 { background: #e2e8f0;', '1225-74: 4위 슬레이트 배지');

    const prevToday71 = C.today, prevKind71 = M.periodKind, prevWeek71 = M.periodWeek, prevRaceOpen71 = M.raceOpen;
    const prevTab71 = C.ui.tab, prevMView71 = C.ui.mView;
    const snaps71 = {};
    ['together_mission_config', 'together_users', 'together_mission_piece', 'together_mission_thanks', 'together_mission_prayer', 'together_mission_mcheyne'].forEach(p => { snaps71[p] = fb.get(p); });
    const kst71 = (s) => new Date(s + '+09:00').getTime();
    const U = { a: 'u_race_a', b: 'u_race_b', c: 'u_race_c', d: 'u_race_d', e: 'u_race_e', f: 'u_race_f', g: 'u_race_g' };
    async function mcDay71(u, ymd, ts) {
      const node = { 0: true, 1: true, 2: true, 3: true };
      if (ts) node._meta = { 0: { completedAt: ts, late: false }, 1: { completedAt: ts, late: false }, 2: { completedAt: ts, late: false }, 3: { completedAt: ts, late: false } };
      await C.db.set('together_mission_mcheyne/' + u + '/' + ymd, node);
      if (C.missions.todayBibleOf(ymd)) await C.db.set('together_mission_mcheyne/' + u + '/_todayBible/' + ymd, true);
    }
    try {
      C.today = () => '2026-12-30'; // 수요일 (이번 주 2026-12-28 ~ 2027-01-03)
      await C.db.set('together_mission_piece', {}); await C.db.set('together_mission_thanks', {});
      await C.db.set('together_mission_prayer', {}); await C.db.set('together_mission_mcheyne', {});
      for (const [k, name] of [[U.a, '가월b'], [U.b, '나수b'], [U.c, '다칠'], [U.d, '라일s'], [U.e, '마오'], [U.f, '바육']]) {
        await C.db.set('together_users/' + k, { id: k, name, role: 'member', status: 'approved' });
      }
      await C.db.set('together_mission_config', {
        startDate: '2026-12-01',
        participants: { [U.a]: true, [U.b]: true, [U.c]: true, [U.d]: true, [U.e]: true, [U.f]: true },
        mcheyne: { freq: 'weekly', fine: 1000, weeklyTarget: 1 }, prayer: { freq: 'weekly', fine: 1000, weeklyTarget: 1 },
        piece: { freq: 'weekly', fine: 1000, weeklyTarget: 1 }, thanks: { freq: 'weekly', fine: 1000, weeklyTarget: 1 }
      });
      /* A: 월요일(12-28) 09:20에 100% 완료 (마지막 기록 = 성경읽기 체크) */
      await C.db.set('together_mission_piece/rp_a1', { userKey: U.a, date: '2026-12-28', text: 'a', createdAt: kst71('2026-12-28T09:00:00') });
      await C.db.set('together_mission_thanks/rt_a1', { userKey: U.a, date: '2026-12-28', text: 'a', createdAt: kst71('2026-12-28T09:05:00') });
      await C.db.set('together_mission_prayer/' + U.a + '/2026-12-28/pk1', { sec: 600, completedAt: kst71('2026-12-28T09:10:00'), late: false });
      await mcDay71(U.a, '2026-12-28', kst71('2026-12-28T09:20:00'));
      /* B: 수요일(12-30) 10:15에 100% 완료 */
      await C.db.set('together_mission_piece/rp_b1', { userKey: U.b, date: '2026-12-30', text: 'b', createdAt: kst71('2026-12-30T10:00:00') });
      await C.db.set('together_mission_thanks/rt_b1', { userKey: U.b, date: '2026-12-30', text: 'b', createdAt: kst71('2026-12-30T10:05:00') });
      await C.db.set('together_mission_prayer/' + U.b + '/2026-12-30/pk1', { sec: 600, completedAt: kst71('2026-12-30T10:10:00'), late: false });
      await mcDay71(U.b, '2026-12-30', kst71('2026-12-30T10:15:00'));
      /* C: 3/4 = 75% (조각·감사·기도) */
      await C.db.set('together_mission_piece/rp_c1', { userKey: U.c, date: '2026-12-29', text: 'c', createdAt: kst71('2026-12-29T08:00:00') });
      await C.db.set('together_mission_thanks/rt_c1', { userKey: U.c, date: '2026-12-29', text: 'c', createdAt: kst71('2026-12-29T08:10:00') });
      await C.db.set('together_mission_prayer/' + U.c + '/2026-12-29/pk1', { sec: 600, completedAt: kst71('2026-12-29T08:20:00'), late: false });
      /* D: 1/4 = 25% (기도만) */
      await C.db.set('together_mission_prayer/' + U.d + '/2026-12-29/pk1', { sec: 600, completedAt: kst71('2026-12-29T21:00:00'), late: false });
      /* E·F: 2/4 = 50% 동률 (완료 구성은 다름) */
      await C.db.set('together_mission_piece/rp_e1', { userKey: U.e, date: '2026-12-29', text: 'e', createdAt: kst71('2026-12-29T11:00:00') });
      await C.db.set('together_mission_thanks/rt_e1', { userKey: U.e, date: '2026-12-29', text: 'e', createdAt: kst71('2026-12-29T11:10:00') });
      await C.db.set('together_mission_piece/rp_f1', { userKey: U.f, date: '2026-12-29', text: 'f', createdAt: kst71('2026-12-29T12:00:00') });
      await C.db.set('together_mission_prayer/' + U.f + '/2026-12-29/pk1', { sec: 600, completedAt: kst71('2026-12-29T12:10:00'), late: false });
      await flush(8);

      eq(M.participants().filter(u => u.key.indexOf('u_race_') === 0).map(u => u.name), ['가월b', '나수b', '다칠', '라일s', '마오', '바육'], '1225-74: 준비 — 참여자 6명(이름 가나다 순)');
      eq([M.raceShortName('가월b'), M.raceShortName('라일s'), M.raceShortName('김아주긴이름')], ['가월', '라일', '김아주긴'], '1225-74: 이름표 짧은 이름(b/s 제거 · 4자 제한)');

      /* (1) 순위 정렬: 100% 먼저(먼저 도달한 순) → 미완료 달성률 순 → 동률 안정 정렬 */
      const race1 = M.weekRace('2026-12-28');
      eq([race1.weekStart, race1.weekEnd, race1.total, race1.isThis], ['2026-12-28', '2027-01-03', 4, true], '1225-74: 선택 주 월~일 · 목표 총합 4(주 1회×4) · 이번 주');
      eq(race1.users.map(x => x.key), [U.a, U.b, U.c, U.e, U.f, U.d], '1225-74: 순위 정렬 — A(월 100%) > B(수 100%) > C(75%) > E·F(50% 동률) > D(25%)');
      eq(race1.users.map(x => x.rank), [1, 2, 3, 4, 5, 6], '1225-74: 순위 1~6위 부여');
      eq(race1.users.map(x => x.pct), [100, 100, 75, 50, 50, 25], '1225-74: 달성률 [100, 100, 75, 50, 50, 25]');
      eq(race1.users.map(x => x.finished), [true, true, false, false, false, false], '1225-74: 100% 완료자 A·B만 finished');
      eq(race1.users.map(x => x.finishedAt), [kst71('2026-12-28T09:20:00'), kst71('2026-12-30T10:15:00'), 0, 0, 0, 0], '1225-74: finishedAt = 주간 목표를 모두 채운 마지막 기록 시각 (A 월 09:20 · B 수 10:15)');
      ok(race1.users[0].finishedAt < race1.users[1].finishedAt, '1225-74: 먼저 도달한 A가 B보다 앞순위');
      eq(race1.users[0].shortName, '가월', '1225-74: 레인 이름표 짧은 이름(가월b → 가월)');
      eq(race1.users.filter(x => x.pct > 0).map(x => x.showRank), [true, true, true, true, true, true], '1225-74: 달성률 > 0이면 순위 표시');

      /* (2) 미완료 동률 안정 정렬 — 같은 50% E·F는 참여자 순서(마오 → 바육) 그대로 */
      const race1b = M.weekRace('2026-12-28');
      eq(race1b.users.map(x => x.key), race1.users.map(x => x.key), '1225-74: 미완료 동률(E·F 50%) 재계산에도 안정 정렬 유지');
      ok(race1b.users.findIndex(x => x.key === U.e) < race1b.users.findIndex(x => x.key === U.f), '1225-74: 동률 참여자 순서 유지 (마오 → 바육)');

      /* (3) 4레인 HTML — 상위 4명 · 순위 배지 · 이름표 · 달리기 캐릭터 · 결승선 · 달성률 · 전체 보기 토글 */
      M.raceOpen = false;
      const dh = doc.createElement('div'); dh.innerHTML = M.weekRaceHtml('2026-12-28');
      const card = dh.querySelector('#weekRaceCard');
      ok(!!card && card.getAttribute('data-week') === '2026-12-28', '1225-74: #weekRaceCard 렌더 · data-week=2026-12-28');
      has(card.querySelector('.card-title').textContent, '🏃 이번 주 레이스', '1225-74: 이번 주 제목 「🏃 이번 주 레이스」');
      has(card.textContent, '매주 월요일 리셋', '1225-74: 안내 문구 「매주 월요일 리셋」');
      has(card.textContent, '100% 먼저 도달한 순서', '1225-74: 안내 문구 「100% 먼저 도달한 순서」');
      eq(Array.from(dh.querySelectorAll('.wk-lane')).length, 4, '1225-74: 4명 초과 시 상위 4명만 4레인 배치');
      eq(Array.from(dh.querySelectorAll('.wk-lane .wk-rank')).map(e => e.textContent), ['1위', '2위', '3위', '4위'], '1225-74: 1~4위 순위 배지');
      eq(Array.from(dh.querySelectorAll('.wk-lane')).map(e => e.getAttribute('data-rank')), ['1', '2', '3', '4'], '1225-74: 레인 순서 = 순위 순서');
      eq(Array.from(dh.querySelectorAll('.wk-emoji')).map(e => e.textContent), ['🏃', '🏃', '🏃', '🏃'], '1225-74: 레인마다 달리는 캐릭터 🏃');
      eq(Array.from(dh.querySelectorAll('.wk-tag')).map(e => e.textContent), ['가월', '나수', '다칠', '마오'], '1225-74: 이름표 [가월, 나수, 다칠, 마오]');
      eq(Array.from(dh.querySelectorAll('.wk-runner')).map(e => e.style.getPropertyValue('--p').trim()), ['1.0000', '1.0000', '0.7500', '0.5000'], '1225-74: 위치 --p = 100%·100%·75%·50%');
      eq(Array.from(dh.querySelectorAll('.wk-pct')).map(e => e.textContent), ['100%', '100%', '75%', '50%'], '1225-74: 달성률 수치 100%·100%·75%·50%');
      eq(Array.from(dh.querySelectorAll('.wk-flag')).map(e => e.textContent), ['🏁', '🏁', '🏁', '🏁'], '1225-74: 우측 결승선 🏁 표시');
      eq(Array.from(dh.querySelectorAll('.wk-rank')).map(e => e.className), ['wk-rank r1', 'wk-rank r2', 'wk-rank r3', 'wk-rank r4'], '1225-74: 금·은·동·슬레이트 순위 배지 클래스');
      has(dh.querySelector('#wkRaceMore').textContent, '전체 6명 보기', '1225-74: 나머지 보기 토글 「전체 6명 보기」');
      ok(!/stopped|paused|wk-stop|wk-done/.test(dh.innerHTML), '1225-74: 100% 도달자도 멈춤 클래스 없음 — 달리기 클래스 유지');
      M.raceOpen = true;
      const dh2 = doc.createElement('div'); dh2.innerHTML = M.weekRaceHtml('2026-12-28');
      eq(Array.from(dh2.querySelectorAll('.wk-lane')).length, 6, '1225-74: 전체 보기 펼치면 6명 전부 표시');
      eq(dh2.querySelector('#wkRaceMore').textContent, '접기', '1225-74: 펼친 뒤 토글 「접기」');
      eq(Array.from(dh2.querySelectorAll('.wk-pct')).map(e => e.textContent), ['100%', '100%', '75%', '50%', '50%', '25%'], '1225-74: 전체 6명 달성률 순');
      eq(dh2.querySelectorAll('.wk-lane')[5].querySelector('.wk-rank').textContent, '6위', '1225-74: 6위(25%) 배지');
      M.raceOpen = false;

      /* (4) 주간 리셋 — 다음 주 월요일부터 전원 0% 출발선 · 지난 주 기록은 그대로 */
      C.today = () => '2027-01-04'; await flush(2);
      const race2 = M.weekRace('2027-01-04');
      eq([race2.weekStart, race2.weekEnd, race2.isThis], ['2027-01-04', '2027-01-10', true], '1225-74: 다음 주 2027-01-04 ~ 2027-01-10');
      eq(race2.users.map(x => x.pct), [0, 0, 0, 0, 0, 0], '1225-74: 주간 리셋 — 다음 주로 이동하면 전원 0% 출발선');
      ok(race2.users.every(x => !x.finished && x.finishedAt === 0 && !x.showRank), '1225-74: 다음 주 전원 미출발 · 순위 «–» 표시');
      const dh4 = doc.createElement('div'); dh4.innerHTML = M.weekRaceHtml('2027-01-04');
      eq(Array.from(dh4.querySelectorAll('.wk-runner')).map(e => e.style.getPropertyValue('--p').trim()), ['0.0000', '0.0000', '0.0000', '0.0000'], '1225-74: 0% → 출발선(--p 0)');
      eq(Array.from(dh4.querySelectorAll('.wk-rank')).map(e => e.textContent), ['–', '–', '–', '–'], '1225-74: 0%는 순위 대신 «–»');
      eq(M.weekRace('2026-12-28').users.map(x => x.key), [U.a, U.b, U.c, U.e, U.f, U.d], '1225-74: 지난 주(2026-12-28) 순위는 그대로 조회 가능');
      const dh5 = doc.createElement('div'); dh5.innerHTML = M.weekRaceHtml('2026-12-28');
      has(dh5.querySelector('.card-title').textContent, '12/28 (월)~01/03 (일) 주간 레이스', '1225-74: 지난 주 제목 「M/D~M/D 주간 레이스」');

      /* (5) 시각 없는 옛 기록 fallback — 그 날짜 끝(23:59:59.999) 순으로 정렬 */
      C.today = () => '2026-12-27'; await flush(2);
      await C.db.set('together_users/' + U.g, { id: U.g, name: '사흘', role: 'member', status: 'approved' });
      await C.db.set('together_mission_config/participants', { [U.a]: true, [U.b]: true, [U.c]: true, [U.d]: true, [U.e]: true, [U.f]: true, [U.g]: true });
      await C.db.set('together_mission_piece/rp_g1', { userKey: U.g, date: '2026-12-22', text: 'g' });
      await C.db.set('together_mission_thanks/rt_g1', { userKey: U.g, date: '2026-12-22', text: 'g' });
      await C.db.set('together_mission_prayer/' + U.g + '/2026-12-22/pk1', { sec: 600 });
      await C.db.set('together_mission_mcheyne/' + U.g + '/2026-12-22', { 0: true, 1: true, 2: true, 3: true });
      await flush(8);
      const raceG = M.weekRace('2026-12-21');
      const gItem = raceG.users.find(x => x.key === U.g);
      eq([gItem.pct, gItem.finished, gItem.rank], [100, true, 1], '1225-74: 기록 시각이 없는 100% 참여자도 완료자로 1위');
      eq(gItem.finishedAt, C.parseYmd('2026-12-22').getTime() + 86399999, '1225-74: 시각 없는 기록은 그 날짜 끝 시각으로 fallback');

      /* (6) 전체 현황 탭 — 주간 정산표 바로 아래 · 주 선택 시 그 주 레이스 · 누적 보기에서는 숨김 · 주간 현황 팝업에도 표시 */
      C.today = () => '2026-12-30'; await flush(2);
      C.ui.tab = 'mission'; C.ui.mView = 'all'; M.periodKind = 'weekpick'; M.periodWeek = '2026-12-28';
      M.render(doc.getElementById('app')); await flush(2);
      const appH71 = doc.getElementById('app').innerHTML;
      ok(appH71.indexOf('id="weekSettleCard"') >= 0 && appH71.indexOf('id="weekSettleCard"') < appH71.indexOf('id="weekRaceCard"'), '1225-74: 전체 현황 — 주간 정산표 바로 아래 레이스 카드');
      eq(doc.querySelectorAll('#weekRaceCard .wk-lane').length, 4, '1225-74: 전체 현황 레이스 4레인 렌더');
      ok(!!doc.querySelector('#weekRaceCard .wk-emoji'), '1225-74: 전체 현황 레이스 달리는 캐릭터');
      M.periodKind = 'cum'; M.render(doc.getElementById('app')); await flush(2);
      ok(!doc.querySelector('#weekRaceCard'), '1225-74: 누적 보기에서는 레이스 카드 숨김');
      M.periodKind = 'weekpick'; M.periodWeek = '2026-12-28';
      const wsh71 = M.weeklyStatusHtml();
      has(wsh71, 'id="weekRaceCard"', '1225-74: 주간 현황 팝업(시트)에도 레이스 카드');
      has(wsh71, '이번 주 레이스', '1225-74: 주간 현황 팝업 제목 「이번 주 레이스」');
    } finally {
      C.today = prevToday71; M.periodKind = prevKind71; M.periodWeek = prevWeek71; M.raceOpen = prevRaceOpen71;
      C.ui.tab = prevTab71; C.ui.mView = prevMView71;
      try {
        for (const p of Object.keys(snaps71)) {
          if (snaps71[p] == null) await C.db.del(p); else await C.db.set(p, JSON.parse(JSON.stringify(snaps71[p])));
        }
      } catch (e71) {}
      await flush(8);
    }
  }

  /* ============ 30.28. 1225-74: 기도 타이머 스톱워치 — 00:00 카운트업 · 10분 달성 후에도 계속 · 하루 누적 · 초기화 2단계 · 무음/무진동 ============ */
  console.log('30.28) 1225-74 기도 타이머 스톱워치 — 카운트업·10분 자동 완료 계속 진행·하루 누적·초기화 2단계·소리/진동 제거');
  {
    const ms72 = fs.readFileSync(path.join(ROOT, 'missions.js'), 'utf8');
    const css72 = fs.readFileSync(path.join(ROOT, 'styles.css'), 'utf8');
    has(ms72, 'M.prElapsedSec = function', '1225-74: 스톱워치 경과 초 함수');
    has(ms72, 'M.prAutoComplete = async function', '1225-74: 10분 자동 완료 함수');
    ok(ms72.indexOf('AudioContext') < 0 && ms72.indexOf('webkitAudioContext') < 0, '1225-74: missions.js AudioContext 코드 제거');
    ok(ms72.indexOf('navigator.vibrate') < 0 && ms72.indexOf('M.vibrate') < 0, '1225-74: missions.js vibrate 코드 제거');
    ok(ms72.indexOf('new Audio') < 0 && ms72.indexOf('alarmMelody') < 0 && ms72.indexOf('startAlarm') < 0 && ms72.indexOf('stopAlarm') < 0 && ms72.indexOf('showAlarmModal') < 0, '1225-74: 알람음·알람 모달 코드 제거');
    has(css72, '.timer.done', '1225-74: 완료 상태 색 CSS');
    has(css72, '.pr-progress-fill.done', '1225-74: 완료 진행률 바 색 CSS');

    const prevToday72 = C.today, prevTab72 = C.ui.tab, prevMView72 = C.ui.mView;
    const snapPrayer72 = fb.get('together_mission_prayer');
    const snapCfg72 = fb.get('together_mission_config');
    const TKEY72 = 'together_timer_' + ownerKey;
    const setT72 = (o) => C.lsSet(TKEY72, Object.assign({ date: '2026-12-22', elapsedSec: 0, running: false, startedAt: 0, autoSaved: false }, o));
    const posts72 = () => fb.log.filter(l => l.m === 'POST' && l.p.indexOf('together_mission_prayer/' + ownerKey + '/2026-12-22') >= 0).length;
    const deletes72 = () => fb.log.filter(l => l.m === 'DELETE' && l.p.indexOf('together_mission_prayer') >= 0).length;
    let vib72 = 0, ac72 = 0;
    Object.defineProperty(win.navigator, 'vibrate', { value: function () { vib72++; return true; }, configurable: true });
    const OrigAC72 = win.AudioContext, OrigWAC72 = win.webkitAudioContext;
    win.AudioContext = function () { ac72++; return { state: 'running', currentTime: 0, resume() { return Promise.resolve(); }, createBuffer() { return {}; }, createBufferSource() { return { connect() {}, start() {} }; }, createOscillator() { return {}; }, createGain() { return {}; } }; };
    win.webkitAudioContext = win.AudioContext;
    try {
      C.today = () => '2026-12-22';
      if (!C.auth.me() || C.auth.me().id !== 'choe') { try { Auth._doLogout(); } catch (err) {} await Auth.login('choe', '5678', true); }
      if (M.sheetKey) M.closeMission(true);
      await C.db.set('together_mission_prayer/' + ownerKey + '/2026-12-22', null); await flush(6);
      C.ui.tab = 'mission'; C.ui.mView = 'mine';
      C.lsDel(TKEY72);
      M.render(doc.getElementById('app'));
      M.openMission('prayer'); await flush(4);

      /* (1) 00:00부터 카운트업 — 음수/차감 없음 */
      eq([M.prElapsedSec(), doc.getElementById('prTimer').textContent], [0, '00:00'], '1225-74: 초기 00:00');
      ok(doc.getElementById('prStartBtn').textContent === '시작' && doc.getElementById('prPauseBtn').disabled, '1225-74: 초기 시작 활성·일시정지 비활성');
      M.prStart();
      let s72 = M.prState();
      ok(s72.running && s72.date === '2026-12-22' && s72.elapsedSec === 0 && s72.startedAt > 0, '1225-74: 시작 → running·startedAt(ms)·elapsedSec 0 저장');
      const raw72 = JSON.parse(win.localStorage.getItem(TKEY72));
      ok(raw72 && raw72.date === '2026-12-22' && raw72.running === true && typeof raw72.startedAt === 'number' && raw72.autoSaved === false && raw72.elapsedSec === 0, '1225-74: localStorage { date, elapsedSec, running, startedAt, autoSaved } 저장');
      raw72.startedAt = Date.now() - 3000; win.localStorage.setItem(TKEY72, JSON.stringify(raw72));
      M.prTick();
      ok(M.prElapsedSec() >= 3 && M.prElapsedSec() <= 4, '1225-74: 경과 시간 증가 (00:00 → 00:03, 차감 없음)');
      eq(doc.getElementById('prTimer').textContent, '00:03', '1225-74: 3초 경과 → 00:03 표시');
      eq(doc.getElementById('prProgressFill').style.width, '0.5%', '1225-74: 진행률 3/600 = 0.5%');
      ok(M.prRemainMs === undefined && M.prRemainNow === undefined, '1225-74: 차감용 남은시간 API 제거');
      // 일시정지 → 팝업 닫고 재오픈 → 같은 날 재개해도 누적 유지
      M.prPause(); s72 = M.prState();
      ok(!s72.running && s72.elapsedSec >= 3 && s72.elapsedSec < 5, '1225-74: 일시정지 → 오늘 누적 초 보존');
      M.closeMission(true); await flush(6);
      ok(doc.getElementById('prayerCard').textContent.indexOf('일시정지') >= 0, '1225-74: 팝업 닫힘 → 요약 카드 일시정지 표시');
      M.openMission('prayer'); await flush(4);
      const afterReopen = doc.getElementById('prTimer').textContent;
      ok(afterReopen === '00:03' || afterReopen === '00:04', '1225-74: 팝업 재오픈 → 누적 시간 그대로 (' + afterReopen + ')');
      M.prStart(); s72 = M.prState();
      ok(s72.running && s72.elapsedSec >= 3, '1225-74: 같은 날 재개 → 이전 누적에서 이어서');
      M.prPause();

      /* (2) 599초 → 미완료, 600초(10:00) 도달 → 자동 완료 1회 + running === true 유지 */
      await C.db.set('together_mission_prayer/' + ownerKey + '/2026-12-22', null); await flush(4);
      const p0 = posts72();
      setT72({ running: true, startedAt: Date.now() - 599000, elapsedSec: 0, autoSaved: false });
      M.prTick(); await flush(14);
      eq([posts72() - p0, M.isDone(ownerKey, '2026-12-22').prayer === true], [0, false], '1225-74: 599초 → 아직 미완료·저장 0');
      eq(doc.getElementById('prTimer').textContent, '09:59', '1225-74: 599초 표시 09:59');
      ok(!doc.getElementById('prDoneBadge'), '1225-74: 599초에는 완료 배지 없음');
      setT72({ running: true, startedAt: Date.now() - 600000, elapsedSec: 0, autoSaved: false });
      M.prTick(); await flush(16);
      eq(posts72() - p0, 1, '1225-74: 600초(10:00) 도달 → 자동 완료 저장 정확히 1회');
      s72 = M.prState();
      ok(s72.running === true && s72.autoSaved === true, '1225-74: 완료 처리 후에도 running=true 유지 (멈추지 않음)');
      ok(M.isDone(ownerKey, '2026-12-22').prayer === true, '1225-74: 당일 기도 미션 완료 기록 1회 저장');
      eq(doc.getElementById('prTimer').textContent, '10:00', '1225-74: 10:00 표시');
      ok(!!doc.getElementById('prDoneBadge') && doc.getElementById('prDoneBadge').textContent.indexOf('10분 달성! 계속 기도 중') >= 0, '1225-74: 「10분 달성! 계속 기도 중」 배지');
      eq(parseFloat(doc.getElementById('prProgressFill').style.width), 100, '1225-74: 진행률 100%');
      ok(doc.getElementById('prProgressFill').classList.contains('done') && doc.getElementById('prTimer').classList.contains('done'), '1225-74: 완료 상태 색(done) 유지');
      ok(doc.getElementById('prStartBtn').disabled && !doc.getElementById('prPauseBtn').disabled, '1225-74: 계속 실행 중 — 시작 비활성·일시정지 활성');

      /* (3) 750초(12:30) → 12:30 표시, 중복 완료 저장 0회 */
      setT72({ running: true, startedAt: Date.now() - 750000, elapsedSec: 0, autoSaved: false });
      M.prTick(); await flush(14);
      eq(posts72() - p0, 1, '1225-74: 750초(12:30) → 중복 완료 저장 0회');
      ok(M.prState().running === true && M.prState().autoSaved === true, '1225-74: 750초에도 계속 실행·autoSaved');
      eq(doc.getElementById('prTimer').textContent, '12:30', '1225-74: 750초 표시 12:30');
      ok(!!doc.getElementById('prOverBadge') && doc.getElementById('prOverBadge').textContent.indexOf('+02:30') >= 0, '1225-74: 초과 배지 +02:30');
      eq(M.fmtElapsed(3725), '1:02:05', '1225-74: 60분 이상 H:MM:SS 포맷');
      // 실행 중 팝업 닫고 재오픈 → 유지
      M.closeMission(true); await flush(4);
      M.openMission('prayer'); await flush(4);
      ok(doc.getElementById('prTimer').textContent === '12:30' || doc.getElementById('prTimer').textContent === '12:31', '1225-74: 실행 중 팝업 닫고 재오픈 → 누적 유지 (' + doc.getElementById('prTimer').textContent + ')');
      // 날짜가 바뀌면 자동 새 날 00:00
      C.today = () => '2026-12-23';
      const nd72 = M.prState();
      ok(nd72.date === '2026-12-23' && nd72.elapsedSec === 0 && !nd72.running && !nd72.autoSaved, '1225-74: 날짜가 바뀌면 자동으로 새 날 00:00·정지');
      M.renderSheetBody(); await flush(2);
      eq(doc.getElementById('prTimer').textContent, '00:00', '1225-74: 날짜 변경 후 화면 00:00');
      ok(!doc.getElementById('prDoneBadge'), '1225-74: 날짜 변경 후 완료 배지 없음');
      C.today = () => '2026-12-22'; await flush(2);

      /* (4) 초기화 버튼 2단계 확인 — 취소 시 유지, 확인 시 00:00 (DB 완료 기록 삭제 0건) */
      setT72({ elapsedSec: 750, running: false, startedAt: 0, autoSaved: true });
      M.renderSheetBody(); await flush(2);
      eq(doc.getElementById('prTimer').textContent, '12:30', '1225-74: 초기화 전 12:30');
      const delBefore72 = deletes72();
      const recBefore72 = Object.keys(fb.db.together_mission_prayer[ownerKey]['2026-12-22'] || {}).length;
      M.prReset(); await flush(2);
      has(doc.getElementById('modalRoot').textContent, '오늘 누적 기도 시간(12:30)을 00:00으로 초기화할까요?', '1225-74: 초기화 확인 문구');
      ok(!!doc.getElementById('prResetCancel') && !!doc.getElementById('prResetOk'), '1225-74: 초기화 확인 모달 취소/초기화 버튼');
      doc.getElementById('prResetCancel').click(); await flush(4);
      eq(M.prElapsedSec(), 750, '1225-74: 초기화 취소 → 누적 시간 유지');
      eq(doc.getElementById('prTimer').textContent, '12:30', '1225-74: 취소 후 화면 유지');
      M.prReset(); await flush(2);
      doc.getElementById('prResetOk').click(); await flush(6);
      s72 = M.prState();
      ok(s72.elapsedSec === 0 && !s72.running && s72.date === '2026-12-22', '1225-74: 초기화 확인 → 00:00·정지');
      eq(doc.getElementById('prTimer').textContent, '00:00', '1225-74: 초기화 후 00:00');
      eq(deletes72() - delBefore72, 0, '1225-74: 초기화는 DB 완료 기록 삭제 0건');
      eq(Object.keys(fb.db.together_mission_prayer[ownerKey]['2026-12-22'] || {}).length, recBefore72, '1225-74: 이미 저장된 오늘 완료 기록 유지');

      /* (5) 소리·진동 API 호출 0회 */
      setT72({ elapsedSec: 0, running: true, startedAt: Date.now() - 601000, autoSaved: false });
      M.prTick(); await flush(12);
      M.prPause(); M.prStart(); M.prPause();
      M.prReset(); await flush(2); doc.getElementById('prResetOk').click(); await flush(6);
      eq([vib72, ac72], [0, 0], '1225-74: 전체 동작 중 navigator.vibrate·AudioContext 호출 0회');
    } finally {
      C.today = prevToday72; C.ui.tab = prevTab72; C.ui.mView = prevMView72;
      try { C.closeModal(); } catch (e) {}
      if (M.sheetKey) M.closeMission(true);
      C.lsDel(TKEY72);
      if (OrigAC72 === undefined) { try { delete win.AudioContext; } catch (e) { win.AudioContext = undefined; } } else win.AudioContext = OrigAC72;
      if (OrigWAC72 === undefined) { try { delete win.webkitAudioContext; } catch (e) { win.webkitAudioContext = undefined; } } else win.webkitAudioContext = OrigWAC72;
      try {
        for (const [p, v] of [['together_mission_prayer', snapPrayer72], ['together_mission_config', snapCfg72]]) {
          if (v == null) await C.db.del(p); else await C.db.set(p, JSON.parse(JSON.stringify(v)));
        }
      } catch (e72) {}
      await flush(8);
      try { M.render(doc.getElementById('app')); } catch (e73) {}
    }
  }

  /* ============ 30.29. 1225-74: 수정하기 잠금 · updatedAt 충돌 감지 · 저장 전 1칸 백업 · 읽기 전용 기본 ============ */
  console.log('30.29) 1225-74 수정하기 잠금·충돌 감지·저장 전 백업·읽기 전용 기본(월간·부서원·교제록)');
  {
    const G = C.editGuard;
    const prevToday73 = C.today, prevTab73 = C.ui.tab, prevFT73 = C.ui.fellowshipType, prevAType73 = C.ui.aView;
    const prevTTL73 = G.TTL, prevHB73 = G.HEARTBEAT_MS;
    try {
      C.today = () => '2026-12-22';
      if (!Auth.me() || Auth.me().id !== 'choe') { try { Auth._doLogout(); } catch (e0) {} await Auth.login('choe', '5678', true); }
      await flush(4);
      await G.releaseAll(true); await flush(6);
      fb.set('together_edit_locks', null); fb.set('together_edit_backups', null);

      /* 1) isLockedByOther · TTL 2분 · lockPath/backupPath */
      const now73 = Date.now();
      const fresh73 = { by: '김민수', byKey: 'u_other73', at: now73 - 1000 };
      ok(G.isLockedByOther(fresh73, ownerKey, now73) === fresh73, '1225-74: 다른 계정의 신선한 잠금 감지');
      ok(G.isLockedByOther(fresh73, 'u_other73', now73) === null, '1225-74: 내 잠금은 잠금으로 취급하지 않음');
      ok(G.isLockedByOther({ by: '김민수', byKey: 'u_other73', at: now73 - G.TTL }, ownerKey, now73) === null, '1225-74: TTL 2분(120000ms) 경과 → 잠금 만료');
      ok(G.isLockedByOther({ by: '김민수', byKey: 'u_other73', at: now73 - G.TTL + 1 }, ownerKey, now73) !== null, '1225-74: TTL 1ms 남음 → 아직 잠금');
      eq([G.TTL, G.lockPath('monthly:2026-12'), G.backupPath('member:m1')], [120000, 'together_edit_locks/monthly/2026-12', 'together_edit_backups/member/m1'], '1225-74: TTL 120000·잠금/백업 경로 규칙');

      /* 2) acquire / refresh / release / 다른 잠금 차단 / 만료 후 획득 / pagehide 해제 */
      let r73 = await G.acquire('monthly:2099-01', { baseUpdatedAt: 11 }); await flush(4);
      ok(r73.ok && G.isHeld('monthly:2099-01'), '1225-74: 잠금 획득 성공');
      let lk73 = fb.get('together_edit_locks/monthly/2099-01');
      ok(lk73 && lk73.by === Auth.me().name && lk73.byKey === ownerKey && typeof lk73.at === 'number', '1225-74: 잠금 저장 {by, byKey, at}');
      const at0 = lk73.at;
      await new Promise(r => setTimeout(r, 5));
      const rf73 = await G.refresh('monthly:2099-01'); await flush(2);
      lk73 = fb.get('together_edit_locks/monthly/2099-01');
      ok(rf73.ok && lk73.at > at0, '1225-74: refresh → 하트비트 at 갱신');
      await G.release('monthly:2099-01'); await flush(2);
      ok(fb.get('together_edit_locks/monthly/2099-01') === null && !G.isHeld('monthly:2099-01'), '1225-74: release → 잠금 삭제·세션 해제');
      fb.set('together_edit_locks/monthly/2099-02', { by: '김민수', byKey: 'u_other73', at: Date.now() });
      const blocked73 = await G.acquire('monthly:2099-02', { baseUpdatedAt: 0 }); await flush(2);
      ok(blocked73.ok === false && blocked73.lock && blocked73.lock.by === '김민수' && G.lockLabel(blocked73.lock) === '🔒 김민수님 수정 중', '1225-74: 다른 계정 신선한 잠금 → 획득 거부 + 🔒 김민수님 수정 중');
      eq(fb.get('together_edit_locks/monthly/2099-02').byKey, 'u_other73', '1225-74: 다른 계정 잠금 덮어쓰지 않음');
      fb.set('together_edit_locks/monthly/2099-02', { by: '김민수', byKey: 'u_other73', at: Date.now() - G.TTL - 1000 });
      const expired73 = await G.acquire('monthly:2099-02', { baseUpdatedAt: 0 }); await flush(2);
      ok(expired73.ok && fb.get('together_edit_locks/monthly/2099-02').byKey === ownerKey, '1225-74: 2분 지난 잠금은 자동 만료 후 새로 획득');
      await G.release('monthly:2099-02'); await flush(2);
      const ph73 = await G.acquire('event:eg_pagehide', { baseUpdatedAt: 0 }); await flush(2);
      ok(ph73.ok, '1225-74: pagehide 전 잠금 획득');
      win.dispatchEvent(new win.Event('pagehide')); await flush(8);
      ok(fb.get('together_edit_locks/event/eg_pagehide') === null && !G.isHeld('event:eg_pagehide'), '1225-74: pagehide → 잠금 즉시 해제');

      /* 3) updatedAt 충돌 감지: 기준과 같으면 통과 · 원격이 더 크면 경고 */
      await C.db.set('together_fellowship/eg_cf', { type: 'officer', date: '2026-12-22', title: '충돌시험', people: [], body: '원본', updatedAt: 500 }); await flush(4);
      let cfClean = await G.checkConflict('fellowship:eg_cf', 500); await flush(2);
      ok(cfClean.conflict === false && cfClean.remoteUpdatedAt === 500, '1225-74: updatedAt 같은 기준 → 충돌 없음');
      fb.set('together_fellowship/eg_cf', { type: 'officer', date: '2026-12-22', title: '충돌시험', people: [], body: '다른 계정 수정', updatedAt: 600 });
      const cfStale = await G.checkConflict('fellowship:eg_cf', 500); await flush(2);
      ok(cfStale.conflict === true && cfStale.remoteUpdatedAt === 600, '1225-74: 원격 updatedAt이 더 크면 stale 기준 → 충돌 감지');
      const pConf73 = G.promptConflict(); await flush(2);
      const ov73 = doc.getElementById('egConflictOv');
      ok(!!ov73 && ov73.textContent.indexOf('다른 계정에서 먼저 수정된 내용이에요. 덮어쓰기 전에 새로고침할까요?') >= 0, '1225-74: 충돌 안내 문구 모달');
      ok(!!doc.getElementById('egConflictCancel') && !!doc.getElementById('egConflictReload') && !!doc.getElementById('egConflictOverwrite'), '1225-74: 충돌 모달 취소/새로고침/그래도 저장 버튼');
      doc.getElementById('egConflictCancel').click();
      eq(await pConf73, 'cancel', '1225-74: 충돌 모달 취소 선택');
      ok(!doc.getElementById('egConflictOv'), '1225-74: 충돌 모달 닫힘');

      /* 4) 저장 전 1칸 백업 — 해당 레코드 슬롯만 덮어쓰고 다른 레코드·원본은 불변 */
      fb.set('together_edit_backups/fellowship/eg_sib', { prev: { title: '형제 백업' }, savedBy: 'x', savedAt: 1 });
      await C.db.set('together_fellowship/eg_live', { type: 'officer', date: '2026-12-22', title: '원본 라이브', people: [], body: '', updatedAt: 10 });
      await C.db.set('together_fellowship/eg_sib_live', { type: 'officer', date: '2026-12-22', title: '형제 라이브', people: [], body: '', updatedAt: 10 }); await flush(4);
      await G.saveBackup('fellowship:eg_live', fb.get('together_fellowship/eg_live'), Auth.me()); await flush(2);
      const bk73 = fb.get('together_edit_backups/fellowship/eg_live');
      ok(bk73 && bk73.prev && bk73.prev.title === '원본 라이브' && bk73.savedBy === Auth.me().name && typeof bk73.savedAt === 'number', '1225-74: 백업 {prev, savedBy, savedAt} 저장');
      eq(fb.get('together_edit_backups/fellowship/eg_sib'), { prev: { title: '형제 백업' }, savedBy: 'x', savedAt: 1 }, '1225-74: 다른 레코드 백업 슬롯 불변');
      eq([fb.get('together_fellowship/eg_live').title, fb.get('together_fellowship/eg_sib_live').title], ['원본 라이브', '형제 라이브'], '1225-74: 백업은 라이브 데이터를 삭제·변형하지 않음');

      /* 5) 월간교제록: 읽기 전용 기본 → 수정하기 → 취소(스냅샷 복원) → 수정하기 → 수정 완료(잠금·백업) */
      await C.db.set('together_meta/monthly_fellowship/2099-04', { prevDept: '- 옛 내용', prevVisit: '', curDept: '', curVisit: '', curOfficer: '', notes: '옛 특이사항', updatedAt: 100, updatedBy: '최성영' });
      await C.db.set('together_meta/monthly_fellowship/2099-05', { prevDept: '- 다른 달', updatedAt: 50 });
      await flush(4);
      C.ui.tab = 'fellowship'; C.ui.fellowshipType = 'monthly'; F.monthlyYm = '2099-04'; F.monthlyEdit = null; F.render(doc.getElementById('app')); await flush(4);
      ok(!!doc.getElementById('fmEditBtn') && doc.getElementById('fmEditBtn').textContent === '수정하기' && !doc.getElementById('fmSave'), '1225-74: 월간교제록 기본 읽기 전용 + 수정하기 버튼');
      ok(doc.getElementById('fmPrevDept').disabled === true && doc.querySelector('.fm-note-in').disabled === true, '1225-74: 월간 기본 — textarea·특이사항 입력 비활성');
      fb.set('together_edit_locks/monthly/2099-04', { by: '김민수', byKey: 'u_other73', at: Date.now() });
      await G.scan(doc.getElementById('app')); await flush(2);
      ok(doc.getElementById('fmEditBtn').disabled === true && doc.getElementById('fmEditBtn').textContent === '🔒 김민수님 수정 중', '1225-74: 월간 다른 계정 잠금 → 수정하기 비활성 + 🔒 김민수님 수정 중');
      fb.set('together_edit_locks/monthly/2099-04', null);
      await G.scan(doc.getElementById('app')); await flush(2);
      ok(doc.getElementById('fmEditBtn').disabled === false && doc.getElementById('fmEditBtn').textContent === '수정하기', '1225-74: 잠금 해제 → 수정하기 복귀');
      let stMt73 = await F.startMonthlyEdit(); await flush(4);
      ok(stMt73 && !!doc.getElementById('fmCancel') && doc.getElementById('fmSave').textContent === '수정 완료', '1225-74: 월간 수정하기 → 취소/수정 완료 상태');
      ok(doc.getElementById('fmPrevDept').disabled === false && doc.querySelector('.fm-note-in').disabled === false, '1225-74: 월간 수정하기 → 모든 textarea·fmNote 잠금 해제');
      eq(fb.get('together_edit_locks/monthly/2099-04').byKey, ownerKey, '1225-74: 월간 수정하기 → monthly:2099-04 잠금 획득');
      doc.getElementById('fmPrevDept').value = '- 임시 수정';
      await F.cancelMonthlyEdit(); await flush(6);
      ok(doc.getElementById('fmPrevDept').disabled === true && doc.getElementById('fmPrevDept').value === '- 옛 내용' && !!doc.getElementById('fmEditBtn'), '1225-74: 월간 취소 → 수정 전 스냅샷 복원 + 읽기 전용');
      eq(fb.get('together_edit_locks/monthly/2099-04'), null, '1225-74: 월간 취소 → 잠금 해제');
      stMt73 = await F.startMonthlyEdit(); await flush(4);
      doc.getElementById('fmPrevDept').value = '- 새 내용'; doc.getElementById('fmNote0').value = '새 특이사항';
      const savedMt73 = await F.saveMonthly(); await flush(12);
      const m04_73 = fb.get('together_meta/monthly_fellowship/2099-04');
      ok(savedMt73 && m04_73.prevDept === '- 새 내용' && m04_73.notes === '새 특이사항', '1225-74: 월간 수정 완료 → 월 전체 한 번에 저장');
      eq(fb.get('together_meta/monthly_fellowship/2099-05').prevDept, '- 다른 달', '1225-74: 월간 저장 시 다른 달 메타 불변');
      const mbk73 = fb.get('together_edit_backups/monthly/2099-04');
      ok(mbk73 && mbk73.prev && mbk73.prev.prevDept === '- 옛 내용', '1225-74: 월간 저장 전 1칸 백업');
      ok(!doc.getElementById('fmSave') && !!doc.getElementById('fmEditBtn') && doc.getElementById('fmPrevDept').disabled === true, '1225-74: 월간 저장 후 읽기 전용 복귀');
      eq(fb.get('together_edit_locks/monthly/2099-04'), null, '1225-74: 월간 저장 후 잠금 해제');

      /* 월간 stale 기준 저장 → 충돌 경고(취소 시 덮어쓰지 않음) */
      await F.startMonthlyEdit(); await flush(4);
      fb.set('together_meta/monthly_fellowship/2099-04', { prevDept: '- 다른 계정', prevVisit: '', curDept: '', curVisit: '', curOfficer: '', notes: '', updatedAt: m04_73.updatedAt + 999 });
      doc.getElementById('fmPrevDept').value = '- 덮어쓰기 시도';
      const pSaveMt73 = F.saveMonthly(); await flush(8);
      ok(!!doc.getElementById('egConflictOv'), '1225-74: 월간 stale 기준 저장 → 충돌 경고 표시');
      doc.getElementById('egConflictCancel').click(); await pSaveMt73; await flush(4);
      eq(fb.get('together_meta/monthly_fellowship/2099-04').prevDept, '- 다른 계정', '1225-74: 충돌 취소 → 원격 내용 덮어쓰지 않음');
      await F.cancelMonthlyEdit(); await flush(4);

      /* 6) 부서원 상세: 읽기 전용(메모 입력칸 없음) → 수정하기(한 창에서 정보+메모) → 취소 → 수정 완료 */
      await C.db.set('together_members/eg_m', { name: '홍길동', gender: 'b', role: '임원', phone: '010-0000-0000', birth: '', note: '옛 메모', userKey: '', active: true, longAbsent: false, longAbsentReason: '', order: 99, createdAt: 1, updatedAt: 200 }); await flush(4);
      A.openMemberNote('eg_m'); await flush(4);
      ok(!!doc.getElementById('memberNoteModal') && !doc.getElementById('memberNoteInput'), '1225-74: 부서원 상세 기본 읽기 전용 — memberNoteInput 없음');
      has(doc.getElementById('memberNoteReadonly').textContent, '옛 메모', '1225-74: 부서원 상세 메모 읽기 전용 표시');
      ok(!!doc.getElementById('memberNoteEditBtn') && doc.getElementById('memberNoteEditBtn').textContent === '수정하기', '1225-74: 부서원 상세 수정하기 버튼');
      await A.startEditMember('eg_m', 'note'); await flush(4);
      ok(!!doc.getElementById('mfName') && !!doc.getElementById('mfNote') && doc.getElementById('mfName').disabled === false && doc.getElementById('mfNote').disabled === false, '1225-74: 부서원 수정하기 → 한 창에서 정보+메모 편집');
      ok(doc.getElementById('mfSaveBtn').textContent === '수정 완료' && !!doc.getElementById('mfCancelBtn'), '1225-74: 부서원 수정 모드 — 수정 완료/취소 버튼');
      eq(fb.get('together_edit_locks/member/eg_m').byKey, ownerKey, '1225-74: 부서원 수정하기 → member:eg_m 잠금 획득');
      doc.getElementById('mfNote').value = '바뀐 메모'; A.cancelMemberEdit(); await flush(6);
      ok(!!doc.getElementById('memberNoteModal') && !doc.getElementById('memberNoteInput') && doc.getElementById('memberNoteReadonly').textContent === '옛 메모', '1225-74: 부서원 취소 → 읽기 전용·원래 메모 스냅샷 복원');
      eq(fb.get('together_edit_locks/member/eg_m'), null, '1225-74: 부서원 취소 → 잠금 해제');
      await A.startEditMember('eg_m', 'note'); await flush(4);
      setInputs({ mfName: '홍길동', mfRole: '임원', mfPhone: '010-0000-0000', mfBirth: '', mfNote: '새 메모', mfUser: '', mfActive: true, mfLongAbsent: false, mfLongAbsentReason: '' });
      await A.saveMember('eg_m'); await flush(12);
      const mem73 = fb.get('together_members/eg_m');
      ok(mem73.name === '홍길동' && mem73.note === '새 메모', '1225-74: 부서원 정보·메모 수정 완료 → 함께 저장');
      eq(fb.get('together_edit_backups/member/eg_m').prev.note, '옛 메모', '1225-74: 부서원 저장 전 1칸 백업');
      eq(fb.get('together_edit_locks/member/eg_m'), null, '1225-74: 부서원 저장 후 잠금 해제');
      ok(!!doc.getElementById('memberNoteModal') && !doc.getElementById('memberNoteInput'), '1225-74: 부서원 저장 후 읽기 전용 상세로 복귀');
      try { C.closeModal(); } catch (e1) {} await flush(4);

      /* 7) 교제록 카드: 다른 계정 잠금 → 수정하기 비활성 + 🔒 김민수님 수정 중 → 완료 후 잠금/백업 */
      await C.db.set('together_fellowship/eg_off', { type: 'officer', date: '2026-12-20', title: '동행부 임원교제', officerType: '동행부 임원교제', officerTypeId: 'dept_off', people: ['최성영'], place: '', body: '본문', createdAt: 1, updatedAt: 300 }); await flush(4);
      C.ui.tab = 'fellowship'; C.ui.fellowshipType = 'officer';
      F.state.officer = { q: '', from: '', to: '', kind: '' };
      F.render(doc.getElementById('app')); await flush(6);
      await new Promise(r => setTimeout(r, 30)); await flush(4);
      let eb73 = doc.getElementById('fEdit_eg_off');
      ok(!!eb73 && eb73.getAttribute('data-eg-ref') === 'fellowship:eg_off' && eb73.textContent === '수정하기', '1225-74: 교제록 카드 읽기 전용 + 수정하기 버튼(data-eg-ref)');
      fb.set('together_edit_locks/fellowship/eg_off', { by: '김민수', byKey: 'u_other73', at: Date.now() });
      await G.scan(doc.getElementById('app')); await flush(2);
      eb73 = doc.getElementById('fEdit_eg_off');
      ok(eb73.disabled === true && eb73.textContent === '🔒 김민수님 수정 중', '1225-74: 교제록 다른 계정 잠금 → 수정하기 비활성 + 🔒 김민수님 수정 중');
      const sfBlocked73 = await F.startEdit('officer', 'eg_off'); await flush(4);
      ok(sfBlocked73 === false && !doc.querySelector('#modalRoot .modal-box'), '1225-74: 교제록 다른 사람 잠금 중 startEdit 직접 호출도 차단');
      fb.set('together_edit_locks/fellowship/eg_off', null);
      await G.scan(doc.getElementById('app')); await flush(2);
      eb73 = doc.getElementById('fEdit_eg_off');
      ok(eb73.disabled === false && eb73.textContent === '수정하기', '1225-74: 교제록 잠금 해제 후 수정하기 활성');
      const sf73 = await F.startEdit('officer', 'eg_off'); await flush(6);
      ok(sf73 === true && !!doc.getElementById('fSaveBtn') && doc.getElementById('fSaveBtn').textContent === '수정 완료' && !!doc.getElementById('fCancelBtn'), '1225-74: 교제록 수정하기 → 편집 모드 + 수정 완료/취소');
      eq(fb.get('together_edit_locks/fellowship/eg_off').byKey, ownerKey, '1225-74: 교제록 수정하기 → fellowship:eg_off 잠금 획득');
      doc.getElementById('fPlace').value = '청년부실'; doc.getElementById('fBody').value = '수정된 본문';
      await F.saveForm(); await flush(12);
      const fe73 = fb.get('together_fellowship/eg_off');
      ok(fe73.body === '수정된 본문' && fe73.place === '청년부실', '1225-74: 교제록 수정 완료 → 한 번에 저장');
      eq(fb.get('together_edit_backups/fellowship/eg_off').prev.body, '본문', '1225-74: 교제록 저장 전 1칸 백업');
      eq(fb.get('together_edit_locks/fellowship/eg_off'), null, '1225-74: 교제록 저장 후 잠금 해제');

      /* 8) 제외 영역: 출석부(체크·사유·제외) · 관리 · 개인 미션(조각·감사일기·기도) 미적용 */
      const admin73 = fs.readFileSync(path.join(ROOT, 'admin.js'), 'utf8');
      const miss73 = fs.readFileSync(path.join(ROOT, 'missions.js'), 'utf8');
      ok(admin73.indexOf('editGuard') < 0, '1225-74: 관리(admin.js)에는 수정 잠금 미적용');
      ok(miss73.indexOf('editGuard') < 0, '1225-74: 개인 미션(조각말씀·감사일기·기도)에는 수정 잠금 미적용');
      ok(A.mark.toString().indexOf('editGuard') < 0 && A.saveReason.toString().indexOf('editGuard') < 0 && A.setExcluded.toString().indexOf('editGuard') < 0, '1225-74: 출석부 체크·지각/결석 사유·출석일 제외에는 수정 잠금 미적용');

      /* 9) 페이지·서비스워커 버전 1225-74 */
      const idx73 = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
      const sw73 = fs.readFileSync(path.join(ROOT, 'sw.js'), 'utf8');
      has(idx73, 'core.js?v=1225-80', '1225-74: index.html core.js?v=1225-80');
      has(sw73, "var CACHE = 'together-v1225-80'", '1225-74: sw.js together-v1225-80');
      eq(C.VERSION, '1225-80', '1225-74: core VERSION');
    } finally {
      try { if (F.monthlyEdit) await F.cancelMonthlyEdit(); } catch (e80) {}
      try { C.closeModal(); } catch (e81) {}
      try { await G.releaseAll(true); } catch (e82) {}
      G.TTL = prevTTL73; G.HEARTBEAT_MS = prevHB73;
      try {
        await C.db.del('together_meta/monthly_fellowship/2099-04');
        await C.db.del('together_meta/monthly_fellowship/2099-05');
        await C.db.del('together_members/eg_m');
        await C.db.del('together_fellowship/eg_off');
        await C.db.del('together_fellowship/eg_cf');
        await C.db.del('together_fellowship/eg_live');
        await C.db.del('together_fellowship/eg_sib_live');
      } catch (e83) {}
      fb.set('together_edit_locks', null); fb.set('together_edit_backups', null);
      F.monthlyYm = ''; F.monthlyEdit = null; F.state.officer = { q: '', from: '', to: '', kind: '' };
      C.today = prevToday73; C.ui.tab = prevTab73; C.ui.fellowshipType = prevFT73; C.ui.aView = prevAType73;
      await flush(8);
    }
  }

  /* ============ 30.30. 1225-74: 부서원 정보/출석 상세 진입 분리 · 교제록 삭제 시 일정 fellowshipId 정리 · 월간교제록 폴백 머리줄 제거 ============ */
  console.log('30.30) 1225-74 부서원 정보 진입 분리 · 교제록 삭제 연결 해제 · 월간교제록 body 폴백 머리줄');
  {
    const prevToday74 = C.today, prevTab74 = C.ui.tab, prevFT74 = C.ui.fellowshipType, prevAType74 = C.ui.aView;
    const E = C.events;
    const snapMem74 = fb.get('together_members') || {}, snapFel74 = fb.get('together_fellowship') || {}, snapEv74 = fb.get('together_events') || {};
    try {
      C.today = () => '2026-12-22';
      if (!Auth.me() || Auth.me().id !== 'choe') { try { Auth._doLogout(); } catch (e0) {} await Auth.login('choe', '5678', true); }
      await flush(4);
      await C.editGuard.releaseAll(true); await flush(4);

      /* ---------- 1) 부서원 관리 「상세」 → 읽기 전용 부서원 정보 창(통합 수정하기) · 출석 상세 달력과 분리 ---------- */
      const attSrc74 = fs.readFileSync(path.join(ROOT, 'attendance.js'), 'utf8');
      eq((attSrc74.match(/A\.openMemberDetail\s*=\s*function/g) || []).length, 1, '1225-74: A.openMemberDetail 정의 1회(출석 상세 달력 전용)’ ');
      eq((attSrc74.match(/A\.openMemberInfo\s*=\s*function/g) || []).length, 1, '1225-74: A.openMemberInfo 정의 1회(부서원 정보 읽기 전용)');
      ok(attSrc74.indexOf('TG.attendance.openMemberInfo(') >= 0, '1225-74: 부서원 관리 「상세」 버튼 onclick → openMemberInfo');
      ok(A.openMemberInfo.toString().indexOf('readOnly: true') >= 0 && A.openMemberDetail.toString().indexOf('attDetailBody') >= 0, '1225-74: openMemberInfo = 읽기 전용 · openMemberDetail = 출석 상세 달력');
      await C.db.set('together_members/m74', { name: '홍길동', gender: 'b', role: '임원', phone: '010-0000-0000', birth: '', note: '메모74', userKey: '', active: true, longAbsent: false, longAbsentReason: '', order: 98, createdAt: 1, updatedAt: 10 }); await flush(4);
      C.ui.tab = 'meeting'; C.ui.aView = 'check'; A.initState(); A.state.checkDate = '2026-12-22'; A.state.checkSession = 'wed';
      A.openMembers(); await flush(4);
      const infoBtn74 = doc.getElementById('memberInfoBtn_m74');
      ok(!!infoBtn74 && String(infoBtn74.getAttribute('onclick') || '').indexOf('openMemberInfo') >= 0, '1225-74: 부서원 관리 행 「상세」 버튼 onclick → openMemberInfo');
      A.openMemberInfo('m74'); await flush(6);
      ok(!!doc.getElementById('memberDetailModal') && !!doc.getElementById('memberDetailEditBtn') && !doc.getElementById('attDetailBody'), '1225-74: 「상세」 → 부서원 정보 읽기 전용 창(통합 수정하기 포함) · 출석 달력 아님');
      ok(doc.getElementById('memberDetailEditBtn').textContent === '수정하기' && doc.getElementById('memberDetailModal').textContent.indexOf('메모74') >= 0 && doc.getElementById('memberDetailModal').textContent.indexOf('010-0000-0000') >= 0, '1225-74: 부서원 정보 창 — 이름·연락처·메모·수정하기 표시');
      ok(String(doc.getElementById('memberDetailEditBtn').getAttribute('onclick') || '').indexOf('startEditMember') >= 0, '1225-74: 부서원 정보 창 수정하기 → startEditMember');
      const dbg74 = await A.startEditMember('m74', 'detail'); await flush(4);
      const mfName74 = doc.querySelector('#modalRoot #mfName'), mfNote74 = doc.querySelector('#modalRoot #mfNote');
      ok(dbg74 === true && !!mfName74 && mfName74.value === '홍길동' && !!mfNote74 && mfNote74.value === '메모74' && !!doc.getElementById('mfSaveBtn') && doc.getElementById('mfSaveBtn').textContent === '수정 완료', '1225-74: 통합 수정하기 → 한 창에서 부서원 정보+메모 편집');
      A.cancelMemberEdit(); await flush(8);
      ok(!!doc.getElementById('memberDetailModal') && !!doc.getElementById('memberDetailEditBtn') && !doc.querySelector('#modalRoot #mfName'), '1225-74: 수정 취소 → 읽기 전용 부서원 정보 창 복귀');
      try { C.closeModal(); } catch (e1) {} await flush(4);
      /* 출석 탭에서 부서원 이름을 누를 때는 지금처럼 출석 상세 달력 */
      A.state.stats = { periodType: 'quarter', year: 2026, quarter: 4, month: 12, half: 2, session: 'all', search: '' };
      ok(String(A.membersTableHtml()).indexOf("TG.attendance.openMemberDetail('m74')") >= 0, '1225-74: 출석 통계 개인별 표 이름 링크 → openMemberDetail 유지');
      A.openMemberDetail('m74'); await flush(6);
      ok(!!doc.getElementById('attDetailBody') && !doc.getElementById('memberDetailModal'), '1225-74: 출석 상세 달력(openMemberDetail) 정상 열림 · 부서원 정보 창 아님');
      try { C.closeModal(); } catch (e2) {} await flush(4);

      /* ---------- 2) 교제록 삭제 → 일정 fellowshipId 평탄 PATCH null 정리 · 끊긴 fellowshipId 는 연결 없음으로 간주 ---------- */
      const felSrc74 = fs.readFileSync(path.join(ROOT, 'fellowship.js'), 'utf8');
      ok(felSrc74.indexOf('F.unlinkFellowshipEvents = async function') >= 0 && felSrc74.indexOf('F.fellowshipRefExists = function') >= 0, '1225-74: unlinkFellowshipEvents · fellowshipRefExists 헬퍼 존재');
      await C.db.set('together_events/ev74_del', { title: '임원교제 (1월)', typeId: 'together', start: '2027-01-10', end: '', time: '', place: '5층', note: '원본 메모74', fellowshipNote: '', fellowshipKind: 'officer', checklist: [{ text: '준비물', done: true }], author: '최성영', authorKey: ownerKey, createdAt: 701, fellowshipId: 'rec74_del' });
      await C.db.set('together_fellowship/rec74_del', { type: 'officer', date: '2027-01-10', title: '동행부 임원교제', officerType: '동행부 임원교제', officerTypeId: 'dept_off', people: ['김회장b'], place: '5층', body: '삭제될 본문74', createdAt: 702, eventId: 'ev74_del', updatedAt: 702 });
      await C.db.set('together_events/ev74_keep', { title: '부서교제 (1월)', typeId: 'together', start: '2027-01-17', end: '', time: '', place: '', note: '', fellowshipNote: '', fellowshipKind: 'dept', checklist: [], author: '최성영', authorKey: ownerKey, createdAt: 703, fellowshipId: 'rec74_keep' });
      await C.db.set('together_fellowship/rec74_keep', { type: 'dept', date: '2027-01-17', title: '부서교제 (1월)', body: '', people: [], photos: [], createdAt: 704, eventId: 'ev74_keep' });
      await C.db.set('together_events/ev74_ghost', { title: '부서교제 동계수련회 간증 + 생활간증', typeId: 'together', start: '2027-01-23', end: '', time: '', place: '', note: '', fellowshipNote: '', checklist: [], author: '최성영', authorKey: ownerKey, createdAt: 705, fellowshipId: 'rec74_gone' });
      await C.db.set('together_events/ev74_ghost2', { title: '부서교제 동계수련회 간증2', typeId: 'together', start: '2027-01-24', end: '', time: '', place: '', note: '', fellowshipNote: '', checklist: [], author: '최성영', authorKey: ownerKey, createdAt: 706, fellowshipId: 'rec74_gone2' });
      await C.db.set('together_fellowship/rec74_free', { type: 'dept', date: '2027-01-23', title: '부서교제 동계수련회 간증', body: '', people: [], photos: [], createdAt: 707 });
      await C.db.set('together_events/ev74_off2', { title: '임원교제 (2월)', typeId: 'together', start: '2027-02-14', end: '', time: '', place: '2층', note: '', fellowshipNote: '', fellowshipKind: 'officer', checklist: [], author: '최성영', authorKey: ownerKey, createdAt: 708, fellowshipId: 'rec74_off2' });
      await C.db.set('together_fellowship/rec74_off2', { type: 'officer', date: '2027-02-14', title: '동행부 임원교제', officerType: '동행부 임원교제', officerTypeId: 'dept_off', people: [], place: '2층', body: '임원 본문74', createdAt: 709, eventId: 'ev74_off2', updatedAt: 709 });
      await flush(6);
      ok(F.fellowshipRefExists('rec74_keep') === true && F.fellowshipRefExists('rec74_gone') === false && F.fellowshipRefExists('') === false, '1225-74: fellowshipRefExists — 존재하는 교제록만 true · 삭제된 교제록·빈 값 false');
      ok(F.unlinkedEvents().some(x => x.id === 'ev74_ghost') && !F.unlinkedEvents().some(x => x.id === 'ev74_keep'), '1225-74: 삭제된 교제록을 가리키는 일정(fellowshipId)은 미연결 일정 후보에 포함');
      const grp74 = F.replaceEventGroups('dept', '', 'rec74_free');
      ok(grp74.same.some(x => x.id === 'ev74_ghost') && !grp74.same.some(x => x.id === 'ev74_keep') && !grp74.same.some(x => x.id === 'ev74_del'), '1225-74: 교체 후보 — 끊긴 fellowshipId 일정은 포함 · 실제 다른 교제록 연결 일정은 제외');
      /* linkEvent: 끊긴 fellowshipId 때문에 막히지 않고 연결 */
      await F.linkEvent('rec74_free', 'ev74_ghost'); await flush(10);
      ok(fb.db.together_events.ev74_ghost.fellowshipId === 'rec74_free' && fb.db.together_fellowship.rec74_free.eventId === 'ev74_ghost', '1225-74: 끊긴 fellowshipId 일정도 다른 교제록과 연결 가능(linkEvent)');
      /* pickExistingEvent·saveForm: 끊긴 fellowshipId 일정으로 교체 가능 */
      F.openForm('officer', 'rec74_off2'); await flush(4);
      F.eventLinkReplace(); await flush(2);
      F.pickExistingEvent('ev74_ghost2'); await flush(2);
      eq(F.form && F.form.eventId, 'ev74_ghost2', '1225-74: pickExistingEvent — 끊긴 fellowshipId 일정 선택 허용(중단 없음)');
      await F.saveForm(); await flush(14);
      ok(fb.db.together_fellowship.rec74_off2.eventId === 'ev74_ghost2' && fb.db.together_events.ev74_ghost2.fellowshipId === 'rec74_off2' && !fb.db.together_events.ev74_off2.fellowshipId, '1225-74: saveForm 교체 저장 — 끊긴 fellowshipId 일정으로 연결 · 옛 일정 fellowshipId 해제');
      /* 실제 다른 교제록에 연결된 일정은 여전히 차단 */
      F.openForm('officer', 'rec74_off2'); await flush(4);
      F.eventLinkReplace(); await flush(2);
      F.pickExistingEvent('ev74_keep'); await flush(2);
      ok(F.form && F.form.eventId === 'ev74_ghost2' && doc.getElementById('toastRoot').textContent.indexOf('이미 다른 교제록과 연결된 일정입니다') >= 0, '1225-74: 실제 다른 교제록에 연결된 일정은 교체 차단 유지');
      C.closeModal(); F.form = null; await flush(4);
      /* 교제록 삭제 → 이 교제록을 가리키던 일정의 fellowshipId 만 평탄 PATCH null · 일정 본문 유지 */
      const sent74 = [];
      const realFetch74 = win.fetch;
      win.fetch = (u, opt) => { const m = ((opt && opt.method) || 'GET'); if (String(u).indexOf('firebaseio.com') >= 0 && m === 'PATCH') sent74.push({ p: (String(u).split('.firebaseio.com/')[1] || '').split('.json')[0], body: JSON.parse(opt.body) }); return realFetch74(u, opt); };
      C.ui.tab = 'fellowship'; C.ui.fellowshipType = 'officer'; F.state.officer = { q: '', from: '', to: '', kind: '' };
      F.confirmDelete('officer', 'rec74_del');
      ok(!!doc.getElementById('confirmOk'), '1225-74: 교제록 삭제 확인 모달');
      doc.getElementById('confirmOk').click(); await flush(20);
      win.fetch = realFetch74;
      ok(!fb.db.together_fellowship.rec74_del, '1225-74: 교제록 삭제 완료');
      const evDel74 = fb.db.together_events.ev74_del;
      ok(!!evDel74 && evDel74.fellowshipId === undefined, '1225-74: 삭제 후 이 교제록을 가리키던 일정의 fellowshipId 제거(null PATCH)');
      eq([evDel74.title, evDel74.start, evDel74.place, evDel74.note, evDel74.checklist], ['임원교제 (1월)', '2027-01-10', '5층', '원본 메모74', [{ text: '준비물', done: true }]], '1225-74: 교제록 삭제 후 일정 본문·제목·장소·메모·체크리스트 그대로 유지');
      const delPatch74 = sent74.filter(x => x.p === 'together_events');
      ok(delPatch74.length === 1 && Object.keys(delPatch74[0].body).length === 1 && delPatch74[0].body['ev74_del/fellowshipId'] === null, '1225-74: 교제록 삭제 → together_events 평탄 키 ev74_del/fellowshipId: null PATCH 1회');
      ok(fb.db.together_events.ev74_keep.fellowshipId === 'rec74_keep' && !!fb.db.together_fellowship.rec74_keep, '1225-74: 다른 교제록 연결 일정·교제록은 그대로');
      ok(doc.getElementById('toastRoot').textContent.indexOf('연결된 일정 1건은 연결만 해제') >= 0, '1225-74: 삭제 토스트 — 연결된 일정 1건 연결만 해제 안내');

      /* ---------- 2b) 일정이 기준 — 양쪽 연결 일관: 자동 교제록 · 달력 불러오기 · 일정에서 새 교제록 작성 ---------- */
      await C.db.set('together_events/ev74_auto', { title: '부서교제 자동생성74', typeId: 'together', start: '2027-03-06', end: '', time: '', place: '청년부실', note: '', fellowshipNote: '', fellowshipKind: 'dept', checklist: [], author: '최성영', authorKey: ownerKey, createdAt: 730 }); await flush(4);
      const autoCls74 = F.classifyEvent(Object.assign({ id: 'ev74_auto' }, (C.data.together_events || {}).ev74_auto));
      const autoRes74 = await F.createAutoRecordForEvent(Object.assign({ id: 'ev74_auto' }, (C.data.together_events || {}).ev74_auto), autoCls74, Auth.me()); await flush(10);
      const autoRec74 = autoRes74 && fb.db.together_fellowship[autoRes74.fid];
      ok(!!autoRec74 && autoRec74.eventId === 'ev74_auto' && autoRec74.title === '부서교제 자동생성74' && autoRec74.date === '2027-03-06' && autoRec74.place === '청년부실', '1225-74: 새 일정 자동 교제록 — 일정 제목·날짜·장소·내용 기준으로 생성');
      ok(!!autoRec74 && fb.db.together_events.ev74_auto.fellowshipId === autoRes74.fid, '1225-74: 새 일정 자동 교제록 — 교제록.eventId ↔ 일정.fellowshipId 양방향 일치');
      await C.db.set('together_events/ev74_sync', { title: '부서교제 불러오기74', typeId: 'together', start: '2027-03-13', end: '', time: '', place: '', note: '', fellowshipNote: '', fellowshipKind: 'dept', checklist: [], author: '최성영', authorKey: ownerKey, createdAt: 731 });
      await C.db.set('together_events/ev74_sync2', { title: '부서교제 기존연결74', typeId: 'together', start: '2027-03-20', end: '', time: '', place: '', note: '', fellowshipNote: '', fellowshipKind: 'dept', checklist: [], author: '최성영', authorKey: ownerKey, createdAt: 732 });
      await C.db.set('together_fellowship/rec74_match', { type: 'dept', date: '2027-03-20', title: '부서교제 기존연결74', body: '기존 글 74', people: [], photos: [], createdAt: 733 });
      await flush(6);
      const syncRes74 = await F.syncEventsToFellowship(['ev74_sync', 'ev74_sync2']); await flush(14);
      const syncRec74 = Object.keys(fb.db.together_fellowship).find(k => fb.db.together_fellowship[k] && fb.db.together_fellowship[k].eventId === 'ev74_sync');
      ok(!!syncRes74 && syncRes74.created === 1 && syncRes74.linked === 1 && !!syncRec74, '1225-74: 달력 일정 불러오기 — 새 기록 1·기존 글 연결 1');
      ok(!!syncRec74 && fb.db.together_events.ev74_sync.fellowshipId === syncRec74 && fb.db.together_events.ev74_sync2.fellowshipId === 'rec74_match' && fb.db.together_fellowship.rec74_match.eventId === 'ev74_sync2', '1225-74: 달력 일정 불러오기 — 새 기록·기존 글 모두 교제록.eventId ↔ 일정.fellowshipId 양방향');
      /* 일정에서 새 교제록 작성(📖 교제록 등록) — 일정 값이 기준 · 저장 후 양쪽 연결 */
      await C.db.set('together_events/ev74_from', { title: '임원교제 (3월 열림)', typeId: 'together', start: '2027-03-14', end: '', time: '', place: '3층', note: '', fellowshipNote: '', fellowshipKind: 'officer', checklist: [], author: '최성영', authorKey: ownerKey, createdAt: 734 }); await flush(4);
      E.openFellowship('ev74_from'); await flush(4);
      ok(F.form && F.form.eventId === 'ev74_from' && F.form.type === 'officer', '1225-74: 일정에서 교제록 등록 → 일정 id·분류(officer)로 새 교제록 폼 열림');
      eq([doc.getElementById('fDate').value, doc.getElementById('fPlace').value], ['2027-03-14', '3층'], '1225-74: 일정에서 새 교제록 — 일정 날짜·장소를 기준으로 기본값 채움');
      await F.saveForm(); await flush(14);
      const fromRec74 = Object.keys(fb.db.together_fellowship).find(k => fb.db.together_fellowship[k] && fb.db.together_fellowship[k].eventId === 'ev74_from');
      ok(!!fromRec74 && fb.db.together_events.ev74_from.fellowshipId === fromRec74, '1225-74: 일정에서 새 교제록 저장 → 교제록.eventId ↔ 일정.fellowshipId 양방향');
      eq([fb.db.together_fellowship[fromRec74].date, fb.db.together_fellowship[fromRec74].place], ['2027-03-14', '3층'], '1225-74: 일정에서 새 교제록 저장 — 일정 날짜·장소 기준 유지');

      /* ---------- 3) 월간교제록 부서교제 폴백 — 자동 머리줄(pureRecordContent) 제거로 중복 0 ---------- */
      const dow74 = '일월화수목금토'[new Date(2027, 7, 7).getDay()];
      await C.db.set('together_events/ev74_md', { title: '8월 부서교제', typeId: 'together', start: '2027-08-07', end: '', time: '', place: '', note: '', fellowshipNote: '', fellowshipKind: 'dept', checklist: [], author: '최성영', authorKey: ownerKey, createdAt: 720 });
      await C.db.set('together_fellowship/rec74_md', { type: 'dept', date: '2027-08-07', title: '8월 부서교제', body: '2027년 8월 7일 (' + dow74 + ') 8월 부서교제\n실제 나눔 74', people: [], photos: [], createdAt: 721, eventId: 'ev74_md' });
      await C.db.set('together_events/ev74_md2', { title: '부서교제 (8월 둘째주)', typeId: 'together', start: '2027-08-14', end: '', time: '', place: '', note: '', fellowshipNote: '', fellowshipKind: 'dept', checklist: [], author: '최성영', authorKey: ownerKey, createdAt: 722 });
      await C.db.set('together_fellowship/rec74_md2', { type: 'dept', date: '2027-08-14', title: '부서교제 (8월 둘째주)', body: '머리줄 없는 내용 74', people: [], photos: [], createdAt: 723, eventId: 'ev74_md2' });
      await flush(4);
      const items74 = F.fmDeptItems('2027-08');
      const itA74 = items74.find(x => x.eventId === 'ev74_md'), itB74 = items74.find(x => x.eventId === 'ev74_md2');
      ok(!!itA74 && itA74.content === '실제 나눔 74', '1225-74: fellowshipNote 빈 값 → 부서교제록 body 폴백 시 자동 첫 줄(날짜·요일·제목) 제거');
      eq(F.fmDeptLine(itA74), '8/7 (' + dow74 + ') 8월 부서교제\n  실제 나눔 74', '1225-74: 월간 부서교제 줄 — 머리줄 중복 없이 제목 줄 + 내용 2칸 들여쓰기');
      ok(F.fmDeptLine(itA74).indexOf('2027년 8월 7일') < 0, '1225-74: 월간 부서교제 줄에 자동 머리줄 중복 없음');
      ok(!!itB74 && itB74.content === '머리줄 없는 내용 74', '1225-74: 머리줄 없는 폴백 본문은 그대로 유지');
    } finally {
      try { C.closeModal(); } catch (e70) {}
      try { await C.editGuard.release('member:m74'); } catch (e71) {}
      F.form = null;
      try {
        await C.db.set('together_members', JSON.parse(JSON.stringify(snapMem74)));
        await C.db.set('together_fellowship', JSON.parse(JSON.stringify(snapFel74)));
        await C.db.set('together_events', JSON.parse(JSON.stringify(snapEv74)));
      } catch (e72) {}
      fb.set('together_edit_locks', null); fb.set('together_edit_backups', null);
      C.today = prevToday74; C.ui.tab = prevTab74; C.ui.fellowshipType = prevFT74; C.ui.aView = prevAType74;
      F.state.dept = { q: '', from: '', to: '', kind: '' }; F.state.officer = { q: '', from: '', to: '', kind: '' }; F.state.visit = { q: '', from: '', to: '', kind: '' };
      await flush(8);
    }
  }

  /* ============ 30.31. 1225-74: 오늘의 성경 뒤늦은 체크 — 지각·벌금 판정 · 메타 저장/기존 true 호환 · 토스트·배지·달력 ============ */
  console.log('30.31) 1225-74 오늘의 성경 지각·벌금 판정 · 메타 저장/호환 · 지각 토스트·배지·달력');
  {
    const prevToday74b = C.today, prevTab74b = C.ui.tab, prevMView74b = C.ui.mView;
    const snapMc74 = fb.get('together_mission_mcheyne') || {};
    const prevMcDate74 = M.mcDate, prevMcMonth74 = M.mcMonth, prevMcCal74 = M.mcCalOpen;
    const p74 = (k) => 'together_mission_mcheyne/' + ownerKey + '/' + k;
    const slotMeta74 = (late, ts) => ({ 0: { completedAt: ts, late: late }, 1: { completedAt: ts, late: late }, 2: { completedAt: ts, late: late }, 3: { completedAt: ts, late: late } });
    try {
      if (!Auth.me() || Auth.me().id !== 'choe') { try { Auth._doLogout(); } catch (e0) {} await Auth.login('choe', '5678', true); }
      await flush(4);
      await C.db.set('together_mission_mcheyne', {}); await flush(4);

      /* 1) 저장 형식 호환 — 기존 boolean true = 메타 없음(정상 완료), 객체는 done·completedAt·late 로 읽음 */
      await C.db.set(p74('_todayBible/2026-12-28'), true); await flush(4);
      eq([M.todayBibleState(ownerKey, '2026-12-28'), M.todayBibleInfo(ownerKey, '2026-12-28').late, M.todayBibleInfo(ownerKey, '2026-12-28').completedAt], [true, false, 0], '1225-74: 기존 boolean true → 정상 완료(지각 아님)로 호환');
      ok(M.todayBibleState(ownerKey, '2026-12-29') === false && M.todayBibleInfo(ownerKey, '2026-12-29').done === false, '1225-74: 미체크 날짜 → done false · late false');
      await C.db.set(p74('_todayBible/2026-12-29'), { done: true, completedAt: new Date(2026, 11, 30, 9, 0).getTime() }); await flush(4);
      ok(M.todayBibleState(ownerKey, '2026-12-29') === true && M.todayBibleInfo(ownerKey, '2026-12-29').late === true, '1225-74: late 없는 객체 → completedAt(다음 날)으로 지각 판정');
      await C.db.set(p74('_todayBible/2026-12-29'), { done: true, completedAt: new Date(2026, 11, 29, 22, 0).getTime() }); await flush(4);
      ok(M.todayBibleInfo(ownerKey, '2026-12-29').late === false, '1225-74: late 없는 객체 · 같은 날 completedAt → 정상');
      await C.db.set(p74('_todayBible/2026-12-29'), { done: false, completedAt: new Date(2026, 11, 30, 9, 0).getTime(), late: true }); await flush(4);
      ok(M.todayBibleState(ownerKey, '2026-12-29') === false && M.todayBibleInfo(ownerKey, '2026-12-29').late === false, '1225-74: done:false 객체 → 미완료(지각 아님)');

      /* 2) 지난 날 오늘의 성경 뒤늦은 체크 — 4본문은 제때 + 오늘의 성경만 자정 넘김 → 완료(진도)지만 지각·벌금 */
      await C.db.set('together_mission_mcheyne', {}); await flush(4);
      const tsOn74 = new Date(2026, 11, 28, 20, 0).getTime();
      await C.db.patch('together_mission_mcheyne/' + ownerKey, {
        '2026-12-28/0': true, '2026-12-28/1': true, '2026-12-28/2': true, '2026-12-28/3': true,
        '2026-12-28/_meta': slotMeta74(false, tsOn74)
      }); await flush(4);
      ok(M.mcheyneDayDone(ownerKey, '2026-12-28') === false && M.mcheyneDayOnTime(ownerKey, '2026-12-28') === false, '1225-74: 준비 — 4본문만으로 5본문 미완료');
      C.today = () => '2026-12-29';
      C.ui.tab = 'mission'; C.ui.mView = 'mine'; M.mcDate = '2026-12-28'; M.mcMonth = '2026-12'; M.mcCalOpen = false;
      M.render(doc.getElementById('app'));
      if (M.sheetKey) M.closeMission(true);
      M.openMission('mcheyne'); await flush(8);
      const readBefore74 = M.bibleStats(ownerKey).read;
      doc.getElementById('toastRoot').innerHTML = '';
      await M.toggleTodayBible('2026-12-28'); await flush(8);
      const recLate74 = fb.get(p74('_todayBible/2026-12-28'));
      ok(!!recLate74 && recLate74.done === true && recLate74.late === true && typeof recLate74.completedAt === 'number' && recLate74.completedAt > 0, '1225-74: 뒤늦은 체크 → { done:true, completedAt, late:true } 객체 저장');
      eq([M.todayBibleState(ownerKey, '2026-12-28'), M.mcheyneDayDone(ownerKey, '2026-12-28'), M.mcheyneDayOnTime(ownerKey, '2026-12-28')], [true, true, false], '1225-74: 4본문 제때 + 오늘의 성경 뒤늦음 → 완료(진도) 처리 · 제시간 성공 아님');
      eq(M.bibleStats(ownerKey).read, readBefore74 + 1, '1225-74: 뒤늦은 체크도 누적 장수 +1 (진도·누적 장수 반영)');
      has(doc.getElementById('toastRoot').textContent, '자정 이후 지각 체크', '1225-74: 뒤늦은 체크 → 지각 토스트 표시');
      has(doc.getElementById('toastRoot').textContent, '벌금은 부과됩니다', '1225-74: 지각 토스트에 벌금 부과 안내');
      await flush(4); M.renderSheetBody(); await flush(2);
      ok(doc.getElementById('mcTodayBibleRow').classList.contains('late') && !!doc.getElementById('mcTodayBibleRow').querySelector('.late-badge'), '1225-74: 오늘의 성경 카드 지각 표시(.late · 지각 배지)');
      M.mcCalOpen = true; M.renderSheetBody(); await flush(2);
      const calCell74 = Array.from(doc.querySelectorAll('#mcCalWrap .cal-cell')).filter(c => String(c.getAttribute('onclick') || '').indexOf("'2026-12-28'") >= 0)[0];
      ok(!!calCell74 && calCell74.classList.contains('done') && calCell74.classList.contains('late'), '1225-74: 달력 12-28 셀 완료(done) + 지각(late) 표시');
      M.mcCalOpen = false;
      C.today = () => '2026-12-29';
      const rep74 = M.report(M.periodRange('weekpick', '2026-12-28')).users.find(u => u.key === ownerKey).missions.mcheyne;
      eq([rep74.ok, rep74.fail, rep74.fine], [0, 1, 1000], '1225-74: 벌금 판정 — 4본문 제때 + 오늘의 성경 지각 체크 → 실패 1회·벌금 1,000원');
      ok(!M.onTimeDatesWith('mcheyne', ownerKey)['2026-12-28'] && !!M.datesWith('mcheyne', ownerKey)['2026-12-28'], '1225-74: 진도 집합에는 포함 · 벌금 면제(제시간) 집합에는 제외');

      /* 3) 오늘 자정 전 체크는 정상(벌금 없음) + 지각 토스트 없음 */
      await C.db.set('together_mission_mcheyne', {}); await flush(4);
      const tsToday74 = new Date(2026, 11, 28, 20, 0).getTime();
      await C.db.patch('together_mission_mcheyne/' + ownerKey, {
        '2026-12-28/0': true, '2026-12-28/1': true, '2026-12-28/2': true, '2026-12-28/3': true,
        '2026-12-28/_meta': slotMeta74(false, tsToday74)
      }); await flush(4);
      C.today = () => '2026-12-28'; M.mcDate = '2026-12-28'; M.mcCalOpen = false; M.renderSheetBody(); await flush(2);
      doc.getElementById('toastRoot').innerHTML = '';
      await M.toggleTodayBible('2026-12-28'); await flush(8);
      const recOn74 = fb.get(p74('_todayBible/2026-12-28'));
      ok(!!recOn74 && recOn74.done === true && recOn74.late === false && typeof recOn74.completedAt === 'number', '1225-74: 오늘 제때 체크 → { done:true, completedAt, late:false }');
      eq([M.mcheyneDayDone(ownerKey, '2026-12-28'), M.mcheyneDayOnTime(ownerKey, '2026-12-28')], [true, true], '1225-74: 제때 5/5 → 제시간 성공(벌금 면제)');
      ok(doc.getElementById('toastRoot').textContent.indexOf('지각 체크') < 0, '1225-74: 제때 체크에는 지각 토스트 없음');
      C.today = () => '2026-12-29';
      const rep74b = M.report(M.periodRange('weekpick', '2026-12-28')).users.find(u => u.key === ownerKey).missions.mcheyne;
      eq([rep74b.ok, rep74b.fail, rep74b.fine], [1, 0, 0], '1225-74: 제때 5/5 → 성공 1회·벌금 0원');

      /* 4) 지난 날 전체 체크 → 오늘의 성경도 지각 메타 · 지각 토스트 · 해제 시 경로 delete */
      await C.db.set('together_mission_mcheyne', {}); await flush(4);
      C.today = () => '2026-12-29'; M.mcDate = '2026-12-28'; M.mcMonth = '2026-12'; M.mcCalOpen = false; M.renderSheetBody(); await flush(2);
      doc.getElementById('toastRoot').innerHTML = '';
      await M.mcSetAll(true); await flush(6);
      const recAll74 = fb.get(p74('_todayBible/2026-12-28'));
      ok(!!recAll74 && recAll74.done === true && recAll74.late === true && typeof recAll74.completedAt === 'number', '1225-74: 지난 날 전체 체크 → 오늘의 성경도 { done, completedAt, late:true }');
      ok(M.mcheyneDayDone(ownerKey, '2026-12-28') && !M.mcheyneDayOnTime(ownerKey, '2026-12-28'), '1225-74: 지난 날 전체 체크 → 완료지만 지각(벌금)');
      has(doc.getElementById('toastRoot').textContent, '자정 이후 지각 체크', '1225-74: 지난 날 전체 체크 지각 토스트');
      await M.mcSetAll(false); await flush(6);
      eq([M.todayBibleState(ownerKey, '2026-12-28'), fb.get(p74('_todayBible/2026-12-28'))], [false, null], '1225-74: 전체 해제 → 오늘의 성경 경로 delete');
      await M.toggleTodayBible('2026-12-28'); await flush(8);
      ok(M.todayBibleState(ownerKey, '2026-12-28') === true, '1225-74: 해제 후 다시 체크(뒤늦음) → 체크됨');
      await M.toggleTodayBible('2026-12-28'); await flush(8);
      eq([M.todayBibleState(ownerKey, '2026-12-28'), fb.get(p74('_todayBible/2026-12-28'))], [false, null], '1225-74: 오늘의 성경 해제는 경로 delete');

      /* 5) 미래 날짜 잠금은 그대로 */
      C.today = () => '2026-12-28';
      doc.getElementById('toastRoot').innerHTML = '';
      const futRes74 = await M.toggleTodayBible('2026-12-29');
      eq(futRes74, false, '1225-74: 미래 날짜 오늘의 성경 체크 차단 유지');
      has(doc.getElementById('toastRoot').textContent, '내일(00:00 이후)부터 체크할 수 있어요', '1225-74: 미래 날짜 차단 안내 토스트 유지');
    } finally {
      try { if (M.sheetKey) M.closeMission(true); } catch (e74a) {}
      try { if (B.isOpen()) B.close(true); } catch (e74b) {}
      try { await C.db.set('together_mission_mcheyne', JSON.parse(JSON.stringify(snapMc74))); } catch (e74c) {}
      C.today = prevToday74b; C.ui.tab = prevTab74b; C.ui.mView = prevMView74b;
      M.mcDate = prevMcDate74; M.mcMonth = prevMcMonth74; M.mcCalOpen = prevMcCal74;
      await flush(8); if (C._ignorePop) C._ignorePop = 0;
    }
  }

  /* ============ 30.32. 1225-80: 변경 이력·부분 되돌리기·최근 50개·교제록 최종 수정 한 줄·미도달 레이스 순위 ============ */
  console.log('30.32) 1225-80 변경 이력·항목별 되돌리기·50개 정리·최종 수정 한 줄·미도달 레이스 순위');
  {
    const pass75Start = pass, fail75Start = fail;
    const idx75 = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
    const sw75 = fs.readFileSync(path.join(ROOT, 'sw.js'), 'utf8');
    const core75 = fs.readFileSync(path.join(ROOT, 'core.js'), 'utf8');
    const admin75 = fs.readFileSync(path.join(ROOT, 'admin.js'), 'utf8');
    const css75 = fs.readFileSync(path.join(ROOT, 'styles.css'), 'utf8');
    has(idx75, 'core.js?v=1225-80', '1225-80: index.html core.js?v=1225-80');
    has(sw75, "var CACHE = 'together-v1225-80'", '1225-80: sw.js CACHE together-v1225-80');
    eq(C.VERSION, '1225-80', '1225-80: core VERSION');
    has(core75, 'C.history = (function ()', '1225-80: core C.history 구현');
    has(admin75, 'together_change_log', '1225-80: 보안 규칙 안내에 together_change_log');
    has(admin75, '이 항목만 되돌리기', '1225-80: 관리 탭 항목별 되돌리기 버튼');
    has(css75, '.clog-before-txt', '1225-80: 이전/삭제 문장 빨간 취소선 스타일');
    has(css75, '.clog-after-txt', '1225-80: 새/추가 문장 초록 스타일');

    const prevToday75 = C.today, prevTab75 = C.ui.tab, prevFT75 = C.ui.fellowshipType, prevMView75 = C.ui.mView, prevAd75 = C.ui.adView;
    const prevRace75 = M.raceOpen, prevPK75 = M.periodKind, prevPW75 = M.periodWeek, prevFO75 = Object.assign({}, F.open);
    const snapPaths75 = ['together_fellowship', 'together_events', 'together_members', 'together_accounting', 'together_meta', 'together_change_log', 'together_users', 'together_mission_config', 'together_mission_piece', 'together_mission_thanks', 'together_mission_prayer', 'together_mission_mcheyne'];
    const snaps75 = {};
    snapPaths75.forEach(p => { snaps75[p] = fb.get(p); });
    try {
      if (!Auth.me() || Auth.me().key !== ownerKey) { try { Auth._doLogout(); } catch (e0) {} await Auth.login('choe', '5678', true); }
      await flush(4);
      await C.api('together_change_log', 'DELETE'); await flush(4);
      fb.set('together_edit_locks', null); fb.set('together_edit_backups', null);

      /* 1) diff 계산 — 사진·내부 메타 제외, 본문 전→후, 삭제 스냅샷 */
      const d75 = C.history.computeDiffs('fellowship', 'update',
        { title: '같은 제목', body: '옛 문장입니다.', people: ['박예진s'], photos: ['data:image/jpeg;base64,AAAA'], updatedAt: 1, updatedBy: '최성영' },
        { title: '같은 제목', body: '새 문장입니다.', people: ['박예진s'], photos: ['data:image/jpeg;base64,BBBB'], updatedAt: 2, updatedBy: '최성영' });
      eq(d75.map(d => d.field), ['body'], '1225-80: computeDiffs — 바뀐 본문만, photos·updatedAt 제외');
      eq(d75[0], { field: 'body', label: '교제 내용', before: '옛 문장입니다.', after: '새 문장입니다.' }, '1225-80: diff {field,label,before,after}');
      ok(JSON.stringify(d75).indexOf('data:image') < 0, '1225-80: diff에 base64 사진 미포함');
      const dd75 = C.history.computeDiffs('fellowship', 'delete', { type: 'officer', title: '삭제 제목', body: '삭제 본문', people: ['김형제b'], photos: ['data:image/png;base64,AAAA'], createdAt: 1 }, null);
      ok(dd75.some(d => d.field === 'body' && d.before === '삭제 본문' && d.after === '') && dd75.some(d => d.field === 'people') && !dd75.some(d => d.field === 'photos'), '1225-80: delete diff는 삭제 본문·명단 스냅샷, 빈 after·사진 제외');

      /* 2) log + 최근 50건 자동 정리 (다른 레코드 슬롯 불변) */
      fb.set('together_change_log/fellowship/h75_sib', { old: { action: 'update', by: '형제', byKey: 'x', at: 1, title: '형제 기록', diffs: [{ field: 'body', label: '교제 내용', before: 'a', after: 'b' }] } });
      const sibBefore75 = JSON.stringify(fb.get('together_change_log/fellowship/h75_sib'));
      for (let i = 1; i <= 55; i++) {
        await C.history.log('fellowship', 'h75_50', 'update', '50건 정리', { body: '옛 ' + i }, { body: '새 ' + i }, { at: 1000 + i });
      }
      await flush(8);
      const h50all = fb.get('together_change_log/fellowship/h75_50') || {};
      const h50entries = Object.keys(h50all).map(k => h50all[k]);
      eq(Object.keys(h50all).length, 50, '1225-80: log 55건 → 최근 50건만 유지');
      eq(h50entries.map(e => e.at).sort((a, b) => a - b)[0], 1006, '1225-80: 가장 오래된 1~5 제거 → at 1006부터');
      eq(h50entries.map(e => e.at).sort((a, b) => a - b)[49], 1055, '1225-80: 최신 at 1055 유지');
      ok(h50entries.every(e => e.action === 'update' && e.by === Auth.me().name && e.byKey === ownerKey && e.title === '50건 정리' && Array.isArray(e.diffs)), '1225-80: 이력 엔트리 형식 {action,by,byKey,at,title,diffs}');
      eq(JSON.stringify(fb.get('together_change_log/fellowship/h75_sib')), sibBefore75, '1225-80: 50건 정리 — 다른 레코드 슬롯 불변');
      const oneEntry75 = h50entries.find(e => e.at === 1055);
      ok(JSON.stringify(oneEntry75).length < 1024, '1225-80: 일반 텍스트 변경 이력 1건 < 1KB (' + JSON.stringify(oneEntry75).length + 'B)');

      /* 3) 교제록 저장 → 이력 자동 기록 + 카드 수정하기 아래 최종 수정 한 줄 */
      const photo75 = 'data:image/png;base64,AAAA';
      const baseRec75 = {
        type: 'officer', date: '2026-12-20', title: '동행부 임원교제', officerType: '동행부 임원교제', officerTypeId: 'dept_off',
        people: ['박예진s', '최성영b'], place: '청년부실', body: '원래 문장입니다.', photos: [photo75],
        author: '최성영', authorKey: ownerKey, createdAt: Date.parse('2026-12-20T10:00:00+09:00'),
        updatedAt: Date.parse('2026-12-21T09:30:00+09:00'), updatedBy: '최성영'
      };
      await C.db.set('together_fellowship/h75_edit', baseRec75); await flush(4);
      C.ui.tab = 'fellowship'; C.ui.fellowshipType = 'officer';
      F.state.officer = { q: '', from: '', to: '', kind: '' }; F.open = {};
      F.render(doc.getElementById('app')); await flush(6);
      const card75 = doc.querySelector('#fList_officer .fcard[data-id="h75_edit"]');
      ok(!!card75, '1225-80: 교제록 카드 렌더');
      const sum75 = card75 && card75.querySelector('.fcard-sum'); if (sum75) sum75.click();
      await flush(2);
      const htmlOfficer75 = doc.getElementById('fList_officer').innerHTML;
      const iBtn75 = htmlOfficer75.indexOf('id="fEdit_h75_edit"'), iLast75 = htmlOfficer75.indexOf('id="fLastEdit_h75_edit"');
      ok(iBtn75 >= 0 && iLast75 > iBtn75, '1225-80: 교제록 카드 — 수정하기 버튼 다음 줄에 최종 수정 한 줄');
      const le75 = doc.getElementById('fLastEdit_h75_edit');
      ok(!!le75 && le75.textContent === '최종 수정: 최성영 · ' + C.tsFmt(baseRec75.updatedAt), '1225-80: 「최종 수정: 최성영 · YYYY.MM.DD HH:MM」 표시 (' + (le75 && le75.textContent) + ')');
      const deptHtml75 = F.deptCardDetailHtml({ id: 'h75_dept', type: 'dept', date: '2026-12-20', title: '부서교제', body: 'x', people: [], createdAt: baseRec75.createdAt, updatedAt: baseRec75.updatedAt, updatedBy: '박예진' }, { canEdit: true, officer: true });
      ok(deptHtml75.indexOf('fcard-acts-single') >= 0 && deptHtml75.indexOf('fcard-acts-single') < deptHtml75.indexOf('fLastEdit_h75_dept') && deptHtml75.indexOf('최종 수정: 박예진') >= 0, '1225-80: 부서교제 카드도 수정하기 줄 아래 최종 수정 한 줄');
      const newLe75 = F.lastEditHtml({ id: 'h75_new', author: '새작성자', createdAt: Date.parse('2026-12-22T11:00:00+09:00') });
      has(newLe75, '작성: 새작성자 · ' + C.tsFmt(Date.parse('2026-12-22T11:00:00+09:00')), '1225-80: 수정 이력 없는 카드는 「작성: 작성자 · 시각」');

      const sf75 = await F.startEdit('officer', 'h75_edit'); await flush(6);
      ok(sf75 === true && !!doc.getElementById('fBody'), '1225-80: 교제록 수정 폼 열림');
      setInputs({ fBody: '바뀐 문장입니다.' });
      await F.saveForm(); await flush(20);
      const recAfter75 = fb.get('together_fellowship/h75_edit');
      ok(recAfter75.body === '바뀐 문장입니다.' && JSON.stringify(recAfter75.people) === JSON.stringify(baseRec75.people) && JSON.stringify(recAfter75.photos) === JSON.stringify(baseRec75.photos), '1225-80: 교제록 수정 — 본문만 바뀌고 참석자·사진 불변');
      const hE75 = fb.get('together_change_log/fellowship/h75_edit') || {};
      const hEntries75 = Object.keys(hE75).map(k => Object.assign({ key: k }, hE75[k])).sort((a, b) => (a.at - b.at));
      ok(hEntries75.length === 1 && hEntries75[0].action === 'update' && hEntries75[0].by === Auth.me().name && hEntries75[0].title === '동행부 임원교제', '1225-80: 교제록 저장 시 action:update 이력 자동 기록');
      const hDiff75 = (hEntries75[0] && hEntries75[0].diffs) || [];
      ok(hDiff75.length === 1 && hDiff75[0].field === 'body' && hDiff75[0].before === '원래 문장입니다.' && hDiff75[0].after === '바뀐 문장입니다.', '1225-80: 이력에 본문 before→after 기록');
      ok(JSON.stringify(hEntries75[0]).indexOf('data:image') < 0 && JSON.stringify(hEntries75[0]).indexOf('photos') < 0, '1225-80: 이력에 사진/base64·photos 필드 미저장');

      /* 4) 관리 탭 변경 이력 뷰 → 본문 항목만 되돌리기(평탄 PATCH 1회) */
      C.ui.tab = 'admin'; C.ui.adView = 'history'; D._historyLoaded = false; D._historyError = null; D._historyScope = 'all'; D._historyQuery = '';
      D.render(doc.getElementById('app'));
      for (let i = 0; i < 30 && (!D._historyLoaded || (doc.getElementById('clogList') || {}).textContent.indexOf('바뀐 문장입니다.') < 0); i++) await flush(2);
      const adH75 = doc.getElementById('app').innerHTML;
      has(adH75, '📜 변경 이력', '1225-80: 관리 탭 변경 이력 화면');
      has(adH75, '이 항목만 되돌리기', '1225-80: 항목별 되돌리기 버튼 표시');
      const entryEl75 = doc.querySelector('.clog-entry[data-record="h75_edit"]');
      ok(!!entryEl75 && entryEl75.textContent.indexOf('교제 내용') >= 0 && entryEl75.textContent.indexOf('원래 문장입니다.') >= 0 && entryEl75.textContent.indexOf('바뀐 문장입니다.') >= 0 && entryEl75.textContent.indexOf(Auth.me().name) >= 0, '1225-80: 이력 카드에 작성자·항목·전→후 문장 표시');
      ok(!!doc.querySelector('.clog-before-txt') && !!doc.querySelector('.clog-after-txt'), '1225-80: 이전 문장 .clog-before-txt · 새 문장 .clog-after-txt');
      const tsText75 = entryEl75 ? ((entryEl75.querySelector('.clog-meta') || {}).textContent || '') : '';
      ok(/\d{4}-\d{2}-\d{2} \d{2}:\d{2}/.test(tsText75), '1225-80: 이력 시각 YYYY-MM-DD HH:MM 표시 (' + tsText75 + ')');
      eq(Array.from(doc.querySelectorAll('.clog-chip')).map(b => b.textContent), ['전체', '교제록', '월간교제', '일정', '부서원', '회계'], '1225-80: 영역 필터 6개(전체/교제록/월간교제/일정/부서원/회계)');
      D.setHistoryQuery('바뀐'); ok(D._historyFiltered().some(r => r.recordId === 'h75_edit'), '1225-80: 검색 — 바뀐 내용으로 이력 찾기');
      D.setHistoryQuery('없는검색어xyz'); eq(D._historyFiltered().length, 0, '1225-80: 검색 — 일치 없음 0건');
      D.setHistoryQuery('');
      D.setHistoryScope('fellowship'); ok(D._historyFiltered().every(r => r.scope === 'fellowship'), '1225-80: 영역 필터 — 교제록만');
      D.setHistoryScope('all');

      const eid75 = hEntries75[0].key;
      const cap75 = [], origFetch75 = win.fetch;
      win.fetch = function (u, opt) {
        if (String(u).indexOf('firebaseio.com/') >= 0) cap75.push({ m: (opt && opt.method) || 'GET', p: String(u).split('.firebaseio.com/')[1].split('.json')[0], body: opt && opt.body ? JSON.parse(opt.body) : null });
        return origFetch75(u, opt);
      };
      const prRev75 = D.revertField('fellowship', 'h75_edit', eid75, 'body');
      await flush(2);
      const cfmMsg75 = (doc.querySelector('.confirm-msg') || {}).textContent || '';
      ok(cfmMsg75.indexOf('"교제 내용"만 이전 값으로 되돌릴까요?') >= 0 && cfmMsg75.indexOf('다른 항목·사진·인원은 그대로 유지됩니다.') >= 0, '1225-80: 부분 되돌리기 확인 문구');
      doc.getElementById('confirmOk').click();
      const revOk75 = await prRev75; await flush(16);
      win.fetch = origFetch75;
      ok(revOk75 === true, '1225-80: 부분 되돌리기 완료');
      const recRev75 = fb.get('together_fellowship/h75_edit');
      ok(recRev75.body === '원래 문장입니다.' && JSON.stringify(recRev75.people) === JSON.stringify(baseRec75.people) && JSON.stringify(recRev75.photos) === JSON.stringify(baseRec75.photos) && recRev75.title === baseRec75.title && recRev75.place === baseRec75.place, '1225-80: 본문만 이전 값으로 되돌림 — 참석자·사진·제목·장소 그대로');
      const patchRev75 = cap75.find(x => x.m === 'PATCH' && x.p === 'together_fellowship');
      const keysRev75 = patchRev75 && patchRev75.body ? Object.keys(patchRev75.body) : [];
      ok(!!patchRev75 && keysRev75.indexOf('h75_edit/body') >= 0 && !keysRev75.some(k => /photos|people|title|place/.test(k)) && keysRev75.every(k => k.indexOf('h75_edit/') === 0), '1225-80: 되돌리기 PATCH는 이 레코드의 body(+updatedAt/By)만 — 사진·인원·다른 항목·다른 레코드 불변');
      const hRevAll75 = fb.get('together_change_log/fellowship/h75_edit') || {};
      const revEntries75 = Object.keys(hRevAll75).map(k => hRevAll75[k]).filter(e => e.action === 'revert');
      ok(revEntries75.length === 1 && revEntries75[0].diffs.length === 1 && revEntries75[0].diffs[0].field === 'body' && revEntries75[0].diffs[0].before === '바뀐 문장입니다.' && revEntries75[0].diffs[0].after === '원래 문장입니다.', '1225-80: 되돌리기 후 action:revert 이력 추가');
      ok(doc.getElementById('app').innerHTML.indexOf('되돌림') >= 0 && doc.getElementById('app').innerHTML.indexOf('원래 문장입니다.') >= 0, '1225-80: 되돌리기 후 관리 탭 이력 새로고침 표시');

      /* 5) 주간 레이스 — 100% 미도달 4명(80/60/40/20%)도 1~4위 배지, 0%는 – */
      C.today = () => '2026-12-30';
      const curUsers75 = C.clone(fb.get('together_users') || {});
      const R75 = ['u75_a', 'u75_b', 'u75_c', 'u75_d', 'u75_e'];
      const N75 = ['가월b', '나수b', '다칠', '라일s', '마오'];
      R75.forEach((k, i) => { curUsers75[k] = { id: k, name: N75[i], role: 'member', status: 'approved' }; });
      await C.db.set('together_users', curUsers75);
      await C.db.set('together_mission_piece', {}); await C.db.set('together_mission_thanks', {});
      await C.db.set('together_mission_prayer', {}); await C.db.set('together_mission_mcheyne', {});
      const cfg75 = { startDate: '2026-12-01', participants: {} };
      R75.forEach(k => { cfg75.participants[k] = true; });
      ['mcheyne', 'prayer', 'piece', 'thanks'].forEach(k => { cfg75[k] = { freq: 'weekly', fine: 1000, weeklyTarget: 5 }; });
      await C.db.set('together_mission_config', cfg75);
      const dts75 = ['2026-12-28', '2026-12-29', '2026-12-30', '2026-12-31'];
      const counts75 = [4, 3, 2, 1, 0];
      for (let ui = 0; ui < 4; ui++) {
        const uk = R75[ui], n = counts75[ui];
        for (let i = 0; i < n; i++) {
          const dt = dts75[i], ts = C.parseYmd(dt).getTime() + 3600000 * (i + 1);
          await C.db.set('together_mission_piece/p75_' + uk + '_' + i, { userKey: uk, date: dt, text: 'x', createdAt: ts });
          await C.db.set('together_mission_thanks/t75_' + uk + '_' + i, { userKey: uk, date: dt, text: 'x', createdAt: ts });
          await C.db.set('together_mission_prayer/' + uk + '/' + dt + '/p1', { sec: 600, completedAt: ts, late: false });
          const node = { 0: true, 1: true, 2: true, 3: true };
          node._meta = { 0: { completedAt: ts, late: false }, 1: { completedAt: ts, late: false }, 2: { completedAt: ts, late: false }, 3: { completedAt: ts, late: false } };
          await C.db.set('together_mission_mcheyne/' + uk + '/' + dt, node);
          if (M.todayBibleOf && M.todayBibleOf(dt)) await C.db.set('together_mission_mcheyne/' + uk + '/_todayBible/' + dt, true);
        }
      }
      await flush(8);
      const race75 = M.weekRace('2026-12-28');
      eq(race75.users.map(u => u.pct), [80, 60, 40, 20, 0], '1225-80: 4명 모두 100% 미도달 — 달성률 [80,60,40,20,0]%');
      eq(race75.users.map(u => u.showRank), [true, true, true, true, false], '1225-80: 달성률 >0%면 미도달도 순위 표시 · 0%는 숨김');
      M.raceOpen = false;
      const dh75 = doc.createElement('div'); dh75.innerHTML = M.weekRaceHtml('2026-12-28');
      eq(Array.from(dh75.querySelectorAll('.wk-lane')).map(e => e.getAttribute('data-finished')), ['0', '0', '0', '0'], '1225-80: 레이스 4명 모두 finished=false');
      eq(Array.from(dh75.querySelectorAll('.wk-lane .wk-rank')).map(e => e.textContent), ['1위', '2위', '3위', '4위'], '1225-80: 100% 미도달 4명도 1위~4위 배지');
      eq(Array.from(dh75.querySelectorAll('.wk-rank')).map(e => e.className), ['wk-rank r1', 'wk-rank r2', 'wk-rank r3', 'wk-rank r4'], '1225-80: r1·r2·r3·r4 배지 스타일 클래스 구분');
      has(dh75.querySelector('.card-sub').textContent, '100% 먼저 도달한 순서 · 미도달 시 달성률 순', '1225-80: 레이스 부제 — 미도달 시 달성률 순 안내');
      has(dh75.querySelector('.foot-note').textContent, '100% 먼저 도달한 순서 · 미도달 시 달성률 순', '1225-80: 레이스 각주 — 미도달 시 달성률 순 안내');
      M.raceOpen = true;
      const dh75b = doc.createElement('div'); dh75b.innerHTML = M.weekRaceHtml('2026-12-28');
      eq(Array.from(dh75b.querySelectorAll('.wk-lane .wk-rank')).map(e => e.textContent), ['1위', '2위', '3위', '4위', '–'], '1225-80: 0% 참여자는 – 표시');
      eq(dh75b.querySelectorAll('.wk-lane')[4].querySelector('.wk-rank').className, 'wk-rank none', '1225-80: 0% – 배지 .wk-rank.none');
      M.raceOpen = false;
    } finally {
      try { if (doc.querySelector('#modalRoot .modal-box')) C.closeModal(); } catch (e90) {}
      try { if (C.editGuard) await C.editGuard.releaseAll(true); } catch (e91) {}
      try {
        for (const p of snapPaths75) {
          const v = snaps75[p];
          if (v == null) await C.db.del(p); else await C.db.set(p, JSON.parse(JSON.stringify(v)));
        }
      } catch (e92) {}
      fb.set('together_edit_locks', null); fb.set('together_edit_backups', null);
      F.open = prevFO75; M.raceOpen = prevRace75; M.periodKind = prevPK75; M.periodWeek = prevPW75;
      C.today = prevToday75; C.ui.tab = prevTab75; C.ui.fellowshipType = prevFT75; C.ui.mView = prevMView75; C.ui.adView = prevAd75;
      F.state.officer = { q: '', from: '', to: '', kind: '' };
      await flush(8);
    }
    console.log('30.32 결과: ' + (pass - pass75Start) + ' 통과, ' + (fail - fail75Start) + ' 실패');
  }

  /* ============ 30.33. 1225-80: 홈 인사 배너 안 구호 2줄 (상단 바는 그대로) ============ */
  console.log('30.33) 1225-80 홈 인사 배너 구호 2줄');
  {
    const pass76Start = pass, fail76Start = fail;
    const idx76 = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
    const sw76 = fs.readFileSync(path.join(ROOT, 'sw.js'), 'utf8');
    const core76 = fs.readFileSync(path.join(ROOT, 'core.js'), 'utf8');
    const app76 = fs.readFileSync(path.join(ROOT, 'app.js'), 'utf8');
    const css76 = fs.readFileSync(path.join(ROOT, 'styles.css'), 'utf8');
    has(idx76, 'styles.css?v=1225-80', '1225-80: index.html styles.css?v=1225-80');
    has(sw76, "var CACHE = 'together-v1225-80'", '1225-80: sw.js CACHE together-v1225-80');
    eq(C.VERSION, '1225-80', '1225-80: core VERSION');
    const tb76 = idx76.slice(idx76.indexOf('<header class="topbar">'), idx76.indexOf('</header>'));
    ok(tb76.indexOf('동행하자') < 0 && tb76.indexOf('hero-slogan') < 0, '1225-80: 상단 고정 바(.topbar)에는 구호를 넣지 않음');
    has(app76, 'hero-greet-row', '1225-80: 홈 인사 배너에 인사+구호 줄(.hero-greet-row)');
    has(app76, '<div class="hero-slogan"><span>동행하자 주님과!</span><span>행복하자 끝까지!</span></div>', '1225-80: 구호 2줄 — 동행하자 주님과! / 행복하자 끝까지!');
    has(css76, '.hero-slogan {', '1225-80: .hero-slogan 스타일');
    has(css76, '.hero-greet-row {', '1225-80: .hero-greet-row 스타일');
    has(css76, '.hero-slogan span + span', '1225-80: 구호 둘째 줄 톤 구분');
    ok(css76.indexOf('.hero-slogan') > 0 && css76.slice(css76.indexOf('.hero-slogan'), css76.indexOf('.hero-date')).indexOf('white-space: nowrap') >= 0, '1225-80: 구호 줄바꿈 없음(white-space: nowrap)');
    const prevTab76 = C.ui.tab;
    try {
      C.ui.tab = 'home'; C.home.render(doc.getElementById('app'));
      const hero76 = doc.querySelector('.home-hero');
      const sl76 = hero76 && hero76.querySelector('.hero-slogan');
      ok(!!sl76, '1225-80: 렌더된 홈 히어로 안에 .hero-slogan');
      eq(sl76 ? Array.from(sl76.querySelectorAll('span')).map(s => s.textContent) : [], ['동행하자 주님과!', '행복하자 끝까지!'], '1225-80: 구호 두 줄 텍스트 정확');
      const row76 = hero76 && hero76.querySelector('.hero-greet-row');
      ok(!!row76 && !!row76.querySelector('.hero-greet') && !!row76.querySelector('.hero-slogan'), '1225-80: 인사말과 구호가 같은 줄 컨테이너 안');
      has(row76 ? row76.querySelector('.hero-greet').textContent : '', '오늘도 함께 걸어요', '1225-80: 기존 인사말 유지');
      const tbEl76 = doc.querySelector('.topbar');
      ok(!tbEl76 || (tbEl76.textContent.indexOf('동행하자') < 0 && tbEl76.textContent.indexOf('행복하자') < 0), '1225-80: 렌더된 .topbar에 구호 없음');
      eq(Array.from(doc.querySelectorAll('.hero-slogan')).length, 1, '1225-80: 구호 배치는 홈 히어로 1곳만');
    } finally {
      C.ui.tab = prevTab76; try { C.app.render(); } catch (e76) {}
    }
    console.log('30.33 결과: ' + (pass - pass76Start) + ' 통과, ' + (fail - fail76Start) + ' 실패');
  }

  /* ============ 30.34. 1225-80: 회비 신분 표시명 직장인/비직장인 → 청년/대학생 · 배지 직/비 → 청/대 (내부값 worker/nonworker 불변) ============ */
  console.log('30.34) 1225-80 회비 신분 표시명 청년/대학생 · 배지 청/대 · 내부값 호환');
  {
    const pass77Start = pass, fail77Start = fail;
    const idx77 = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
    const sw77 = fs.readFileSync(path.join(ROOT, 'sw.js'), 'utf8');
    const core77 = fs.readFileSync(path.join(ROOT, 'core.js'), 'utf8');
    const att77 = fs.readFileSync(path.join(ROOT, 'attendance.js'), 'utf8');
    const acc77 = fs.readFileSync(path.join(ROOT, 'accounting.js'), 'utf8');
    const adm77 = fs.readFileSync(path.join(ROOT, 'admin.js'), 'utf8');
    const css77 = fs.readFileSync(path.join(ROOT, 'styles.css'), 'utf8');
    has(idx77, 'core.js?v=1225-80', '1225-80: index.html core.js?v=1225-80');
    has(idx77, 'attendance.js?v=1225-80', '1225-80: index.html attendance.js?v=1225-80');
    has(idx77, 'accounting.js?v=1225-80', '1225-80: index.html accounting.js?v=1225-80');
    has(idx77, 'admin.js?v=1225-80', '1225-80: index.html admin.js?v=1225-80');
    has(sw77, "var CACHE = 'together-v1225-80'", '1225-80: sw.js CACHE together-v1225-80');
    eq(C.VERSION, '1225-80', '1225-80: core VERSION');
    ok(idx77.indexOf('1225-76') < 0 && sw77.indexOf('1225-76') < 0 && core77.indexOf("C.VERSION = '1225-76'") < 0, '1225-80: 옛 버전 1225-76 잔존 없음');

    /* 1) 표시 문자열 — 앱 코드 전체에 직장인/비직장인 0건 · 청년/대학생 표시 */
    ['attendance.js', 'accounting.js', 'admin.js', 'index.html', 'styles.css'].forEach(fn => {
      const src = fs.readFileSync(path.join(ROOT, fn), 'utf8');
      ok(src.indexOf('직장인') < 0 && src.indexOf('비직장인') < 0, '1225-80: ' + fn + '에 직장인/비직장인 0건');
    });
    has(att77, "A.duesTypeLabel = function (t) { return t === 'nonworker' ? '대학생' : '청년'; };", '1225-80: attendance.duesTypeLabel → 청년/대학생');
    has(acc77, "A.duesTypeLabel = function (t) { return t === 'nonworker' ? '대학생' : '청년'; };", '1225-80: accounting.duesTypeLabel → 청년/대학생');
    has(acc77, "A.duesTypeShort = function (t) { return t === 'nonworker' ? '대' : '청'; };", '1225-80: accounting.duesTypeShort → 청/대');
    has(att77, '월 회비 단가(청년·대학생)가 달라집니다', '1225-80: 부서원 폼 회비 신분 도움말 청년·대학생');
    has(att77, "onclick=\"TG.attendance.pickDuesType(\\'worker\\')\"> 청년</label>", '1225-80: 부서원 폼 라디오 worker = 청년');
    has(att77, "onclick=\"TG.attendance.pickDuesType(\\'nonworker\\')\"> 대학생</label>", '1225-80: 부서원 폼 라디오 nonworker = 대학생');
    has(acc77, '청년 월 회비 (원)', '1225-80: 단가 설정 라벨 청년 월 회비');
    has(acc77, '대학생 월 회비 (원)', '1225-80: 단가 설정 라벨 대학생 월 회비');
    has(acc77, '기본값: 청년 10,000원 · 대학생 5,000원', '1225-80: 단가 설정 각주 청년/대학생');
    has(acc77, "'회비 단가를 저장했습니다. (청년 ' + C.won(w) + ' · 대학생 ' + C.won(n) + ')'", '1225-80: 단가 저장 토스트 청년/대학생');
    has(acc77, "id=\"duesRates\">청년 <b>' + C.won(cfg.worker) + '</b> · 대학생 <b>' + C.won(cfg.nonworker) + '</b></div>", '1225-80: 단가 행 청년 · 대학생');
    has(acc77, '청년/대학생 전환일이 있는 부서원은', '1225-80: 회비 각주 전환일 문구 청년/대학생');
    has(adm77, "return (h && h.effectiveDate ? h.effectiveDate + ' · ' : '') + (h && h.type === 'nonworker' ? '대학생' : '청년');", '1225-80: admin 이력 포맷터 청년/대학생');

    /* 2) API 변환 + 내부값(worker/nonworker) 호환 그대로 */
    eq([A.duesTypeLabel('worker'), A.duesTypeLabel('nonworker'), A.duesTypeLabel(), A.duesTypeLabel('x')], ['청년', '대학생', '청년', '청년'], '1225-80: A.duesTypeLabel worker→청년 · nonworker→대학생(기본 청년)');
    eq([Acc.duesTypeLabel('worker'), Acc.duesTypeLabel('nonworker')], ['청년', '대학생'], '1225-80: Acc.duesTypeLabel worker→청년 · nonworker→대학생');
    eq([Acc.duesTypeShort('worker'), Acc.duesTypeShort('nonworker'), Acc.duesTypeShort()], ['청', '대', '청'], '1225-80: Acc.duesTypeShort worker→청 · nonworker→대 · 기본 청');
    eq(A.duesTypeOf({ duesType: 'nonworker' }), 'nonworker', '1225-80: 내부값 duesTypeOf nonworker 유지');
    eq(A.duesTypeOf({}), 'worker', '1225-80: 내부값 duesTypeOf 기본 worker 유지');
    const dm77 = { duesType: 'worker', duesTypeHistory: [{ type: 'worker', effectiveDate: '2026-01-01' }, { type: 'nonworker', effectiveDate: '2026-07-01' }] };
    eq([A.duesTypeAt(dm77, 2026, 6), A.duesTypeAt(dm77, 2026, 7)], ['worker', 'nonworker'], '1225-80: duesTypeAt 내부값 worker/nonworker 유지');
    eq([Acc.duesRateAt(dm77, 2026, 6), Acc.duesRateAt(dm77, 2026, 7)], [10000, 5000], '1225-80: 전환일 단가 worker 10,000 · nonworker 5,000 유지');
    eq(Acc.duesConfig(), { worker: 10000, nonworker: 5000 }, '1225-80: duesConfig 키 worker/nonworker 유지');

    /* 3) 화면 렌더 — 부서원 목록·상세·메모·수정 폼 */
    const prevTab77 = C.ui.tab, prevAccV77 = C.ui.accView, prevDuesYear77 = Acc.state.duesYear;
    const snap77 = { members: fb.get('together_members'), acc: fb.get('together_accounting') };
    const prevHist77 = { data: D._historyData, scope: D._historyScope, query: D._historyQuery, loaded: D._historyLoaded };
    try {
      if (!Auth.me() || Auth.me().key !== ownerKey) { try { Auth._doLogout(); } catch (e0) {} await Auth.login('choe', '5678', true); }
      await flush(4);
      await C.db.set('together_members', {
        h77_worker: { name: '김청년', gender: 'b', role: '부서원', phone: '010-1111-2222', active: true, order: 1, duesType: 'worker', duesTypeHistory: [{ type: 'worker', effectiveDate: '2026-01-01' }] },
        h77_student: { name: '박대학', gender: 's', role: '부서원', phone: '010-3333-4444', active: true, order: 2, duesType: 'nonworker', duesTypeHistory: [{ type: 'worker', effectiveDate: '2026-01-01' }, { type: 'nonworker', effectiveDate: '2026-07-01' }] }
      });
      await C.db.set('together_accounting', {});
      await flush(6);
      A.initState();
      A.openMembers();
      await flush(2);
      const mRows77 = Array.from(doc.querySelectorAll('#memberList .member-row')).map(r => {
        const chip = r.querySelector('.dues-chip');
        return { mid: r.getAttribute('data-mid'), txt: chip ? chip.textContent : '', dt: chip ? chip.getAttribute('data-dues-type') : '', cls: chip ? chip.className : '', row: r.textContent };
      });
      eq(mRows77.map(x => x.mid), ['h77_worker', 'h77_student'], '1225-80: 부서원 관리 목록 2명 렌더');
      eq(mRows77.map(x => x.txt), ['청년', '대학생'], '1225-80: 부서원 관리 목록 신분 배지 청년/대학생');
      eq(mRows77.map(x => x.dt), ['worker', 'nonworker'], '1225-80: 목록 배지 data-dues-type 내부값 worker/nonworker 유지');
      ok(mRows77.every(x => x.cls.indexOf('dues-worker') >= 0 || x.cls.indexOf('dues-nonworker') >= 0), '1225-80: 목록 배지 CSS 클래스 dues-worker/dues-nonworker 유지');
      ok(mRows77[1].row.indexOf('2026-07-01부터') >= 0 && mRows77[1].row.indexOf('대학생') >= 0, '1225-80: 부서원 목록 전환일(2026-07-01부터) + 대학생 배지');
      C.closeModal(); await flush(2); if (C._ignorePop) C._ignorePop = 0;

      A.openMemberForm('h77_worker'); await flush(2);
      const formW77 = {
        wChecked: doc.getElementById('mfDuesWorker').checked, nChecked: doc.getElementById('mfDuesNonworker').checked,
        wVal: doc.getElementById('mfDuesWorker').value, nVal: doc.getElementById('mfDuesNonworker').value,
        wTxt: doc.getElementById('mfDuesWorker').parentElement.textContent.trim(), nTxt: doc.getElementById('mfDuesNonworker').parentElement.textContent.trim(),
        modal: doc.getElementById('modalRoot').textContent
      };
      ok(formW77.wVal === 'worker' && formW77.nVal === 'nonworker', '1225-80: 부서원 폼 라디오 값 내부값 worker/nonworker 유지');
      eq([formW77.wTxt, formW77.nTxt], ['청년', '대학생'], '1225-80: 부서원 폼 라디오 라벨 청년/대학생');
      ok(formW77.wChecked && !formW77.nChecked, '1225-80: worker 부서원 → 청년 선택 상태');
      has(formW77.modal, '(청년·대학생)', '1225-80: 부서원 폼 도움말 청년·대학생');
      has(formW77.modal, '2026-01-01 청년', '1225-80: 부서원 폼 전환 이력 청년 표시');
      C.closeModal(); await flush(2); if (C._ignorePop) C._ignorePop = 0;

      A.openMemberForm('h77_student'); await flush(2);
      const formS77 = {
        nChecked: doc.getElementById('mfDuesNonworker').checked, hist: doc.getElementById('mfDuesHist').textContent
      };
      ok(formS77.nChecked && formS77.hist.indexOf('2026-01-01 청년 → 2026-07-01 대학생') >= 0, '1225-80: 대학생 부서원 선택 · 전환 이력 「2026-01-01 청년 → 2026-07-01 대학생」');
      C.closeModal(); await flush(2); if (C._ignorePop) C._ignorePop = 0;

      A.openMemberInfo('h77_student'); await flush(2);
      const info77 = { chip: doc.getElementById('memberDetailType').textContent, dt: doc.getElementById('memberDetailType').getAttribute('data-dues-type'), sum: doc.getElementById('memberSummary').textContent };
      ok(info77.chip === '대학생' && info77.dt === 'nonworker' && info77.sum.indexOf('회비 신분대학생') >= 0, '1225-80: 부서원 정보 상세 배지·요약 대학생 (data-dues-type nonworker)');
      C.closeModal(); await flush(2); if (C._ignorePop) C._ignorePop = 0;

      A.openMemberNote('h77_worker'); await flush(2);
      const note77 = { chip: doc.getElementById('memberNoteType').textContent, dt: doc.getElementById('memberNoteType').getAttribute('data-dues-type') };
      ok(note77.chip === '청년' && note77.dt === 'worker', '1225-80: 출석체크 이름 탭 메모 팝업 신분 배지 청년');
      C.closeModal(); await flush(2); if (C._ignorePop) C._ignorePop = 0;

      /* 4) 회계 회비 납입 현황 — 단가 행 · 축약 배지(청/대) + title/aria · 단가 설정 모달 · 저장 토스트 */
      C.ui.tab = 'accounting'; C.ui.accView = 'dues'; Acc.state.duesYear = 2026;
      Acc.render(doc.getElementById('app')); await flush(2);
      const ratesTxt77 = doc.getElementById('duesRates').textContent;
      eq(ratesTxt77, '청년 10,000원 · 대학생 5,000원', '1225-80: 회비 납입 현황 단가 행 「청년 10,000원 · 대학생 5,000원」');
      const dB77 = {
        w: doc.querySelector('#duesTable tr[data-mid="h77_worker"] .dues-badge'),
        s: doc.querySelector('#duesTable tr[data-mid="h77_student"] .dues-badge')
      };
      ok(!!dB77.w && dB77.w.textContent === '청' && dB77.w.getAttribute('title') === '청년' && dB77.w.getAttribute('aria-label') === '청년' && dB77.w.getAttribute('data-dues-type') === 'worker', '1225-80: 회비 표 청년 배지 「청」 · title/aria-label 청년 · data-dues-type worker');
      ok(!!dB77.s && dB77.s.textContent === '대' && dB77.s.getAttribute('title') === '대학생' && dB77.s.getAttribute('aria-label') === '대학생' && dB77.s.getAttribute('data-dues-type') === 'nonworker', '1225-80: 회비 표 대학생 배지 「대」 · title/aria-label 대학생 · data-dues-type nonworker');
      ok(!!doc.getElementById('duesSummary') && doc.querySelector('.dues-card .foot-note').textContent.indexOf('청년/대학생 전환일') >= 0, '1225-80: 회비 표 각주 전환일 문구 청년/대학생 · 요약 줄 표시');
      ok(doc.getElementById('duesTable').textContent.indexOf('직장인') < 0 && doc.getElementById('duesTable').textContent.indexOf('비직장인') < 0 && doc.querySelector('.dues-card').textContent.indexOf('직장인') < 0, '1225-80: 회비 화면에 직장인/비직장인 0건');

      Acc.openDuesConfig(); await flush(2);
      const cfgModal77 = doc.getElementById('modalRoot').textContent;
      has(cfgModal77, '청년 월 회비 (원)', '1225-80: 단가 설정 모달 청년 월 회비');
      has(cfgModal77, '대학생 월 회비 (원)', '1225-80: 단가 설정 모달 대학생 월 회비');
      has(cfgModal77, '기본값: 청년 10,000원 · 대학생 5,000원', '1225-80: 단가 설정 모달 각주 기본값 청년/대학생');
      ok(cfgModal77.indexOf('직장인') < 0 && cfgModal77.indexOf('비직장인') < 0, '1225-80: 단가 설정 모달에 직장인/비직장인 0건');
      setInputs({ duesCfgWorker: '10,000', duesCfgNonworker: '5,000' });
      const toastBefore77 = doc.getElementById('toastRoot').textContent;
      await Acc.saveDuesConfig(); await flush(6);
      const toastAfter77 = doc.getElementById('toastRoot').textContent;
      ok(toastAfter77.indexOf('회비 단가를 저장했습니다. (청년 10,000원 · 대학생 5,000원)') >= 0, '1225-80: 단가 저장 토스트 「회비 단가를 저장했습니다. (청년 10,000원 · 대학생 5,000원)」 (' + toastAfter77.slice(-80) + ')');
      has(fb.db.together_accounting.duesConfig ? JSON.stringify(fb.db.together_accounting.duesConfig) : '', 'worker', '1225-80: duesConfig 저장 키 worker/nonworker 유지 (숫자 값)');
      eq([fb.db.together_accounting.duesConfig.worker, fb.db.together_accounting.duesConfig.nonworker], [10000, 5000], '1225-80: duesConfig worker 10000 · nonworker 5000');

      /* 5) 관리 변경 이력 — duesTypeHistory 포맷 청년/대학생 */
      eq(D._historyValueText('member', 'duesTypeHistory', [{ type: 'worker', effectiveDate: '2026-01-01' }, { type: 'nonworker', effectiveDate: '2026-07-01' }]),
        '2026-01-01 · 청년\n2026-07-01 · 대학생', '1225-80: 변경 이력 duesTypeHistory 포맷 「2026-01-01 · 청년 / 2026-07-01 · 대학생」');
      eq(D._historyValueText('member', 'duesTypeHistory', [{ type: 'nonworker', effectiveDate: '2025-03-01' }]), '2025-03-01 · 대학생', '1225-80: 변경 이력 duesTypeHistory nonworker → 대학생');
      D._historyData = {
        member: {
          h77_student: {
            e77hist: {
              action: 'update', at: Date.parse('2026-12-28T00:50:00+09:00'), by: '최성영', byKey: ownerKey, title: '박대학s',
              diffs: [{
                field: 'duesTypeHistory', label: '회비 유형 이력',
                before: [{ type: 'worker', effectiveDate: '2026-01-01' }],
                after: [{ type: 'worker', effectiveDate: '2026-01-01' }, { type: 'nonworker', effectiveDate: '2026-07-01' }]
              }]
            }
          }
        }
      };
      D._historyScope = 'all'; D._historyQuery = ''; D._historyLoaded = true;
      const histHtml77 = D.historyListHtml();
      has(histHtml77, '2026-01-01 · 청년', '1225-80: 관리 변경 이력 렌더 — before 2026-01-01 · 청년');
      has(histHtml77, '2026-07-01 · 대학생', '1225-80: 관리 변경 이력 렌더 — after 2026-07-01 · 대학생');
      ok(histHtml77.indexOf('직장인') < 0 && histHtml77.indexOf('비직장인') < 0, '1225-80: 관리 변경 이력 렌더에 직장인/비직장인 0건');
    } finally {
      try { if (doc.querySelector('#modalRoot .modal-box')) C.closeModal(); } catch (e93) {}
      try { if (C.editGuard) await C.editGuard.releaseAll(true); } catch (e94) {}
      try {
        if (snap77.members == null) await C.db.del('together_members'); else await C.db.set('together_members', JSON.parse(JSON.stringify(snap77.members)));
        if (snap77.acc == null) await C.db.del('together_accounting'); else await C.db.set('together_accounting', JSON.parse(JSON.stringify(snap77.acc)));
      } catch (e95) {}
      D._historyData = prevHist77.data; D._historyScope = prevHist77.scope; D._historyQuery = prevHist77.query; D._historyLoaded = prevHist77.loaded;
      C.ui.tab = prevTab77; C.ui.accView = prevAccV77; Acc.state.duesYear = prevDuesYear77;
      await flush(6);
    }
    console.log('30.34 결과: ' + (pass - pass77Start) + ' 통과, ' + (fail - fail77Start) + ' 실패');
  }

  /* ============ 30.35. 1225-80: 오늘의 성경 뷰어 하단 읽음 체크 — 맥체인과 동일 표시 · _todayBible 토글 · 지각/미래 잠금 · 장 이동 유지 · 전체성경 회귀 없음 ============ */
  console.log('30.35) 1225-80 오늘의 성경 뷰어 하단 읽음 체크 — _todayBible 토글 · 지각/미래 잠금 · 장 이동 유지');
  {
    const pass78Start = pass, fail78Start = fail;
    const idx78 = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
    const sw78 = fs.readFileSync(path.join(ROOT, 'sw.js'), 'utf8');
    const core78 = fs.readFileSync(path.join(ROOT, 'core.js'), 'utf8');
    const bv78 = fs.readFileSync(path.join(ROOT, 'bible-viewer.js'), 'utf8');
    has(idx78, 'styles.css?v=1225-80', '1225-80: index.html styles.css?v=1225-80');
    has(idx78, 'bible-viewer.js?v=1225-80', '1225-80: index.html bible-viewer.js?v=1225-80');
    has(sw78, "var CACHE = 'together-v1225-80'", '1225-80: sw.js CACHE together-v1225-80');
    eq(C.VERSION, '1225-80', '1225-80: core VERSION');
    ok(idx78.indexOf('1225-77') < 0 && sw78.indexOf('1225-77') < 0 && core78.indexOf("C.VERSION = '1225-77'") < 0, '1225-80: 옛 버전 1225-77 잔존 없음');
    has(bv78, 'B.state.mode === \'todayBible\'', '1225-80: bible-viewer — todayBible 모드 체크 분기');
    has(bv78, 'B._toggleTodayRead = function', '1225-80: bible-viewer — 오늘의 성경 읽음 체크 토글 핸들러');
    has(bv78, 'B.state.ymd = ymd;', '1225-80: openTodayBible — 원래 날짜 ymd 보관');
    has(bv78, 'M.toggleTodayBible(ymd)', '1225-80: bible-viewer — M.toggleTodayBible(ymd) 경로로 토글(1225-74 지각 판정 유지)');

    const prevToday78 = C.today, prevTab78 = C.ui.tab, prevMView78 = C.ui.mView;
    const snapMc78 = fb.get('together_mission_mcheyne') || {};
    const prevMcDate78 = M.mcDate, prevMcMonth78 = M.mcMonth, prevCal78 = M.mcCalOpen;
    const prevExt78 = fb.fetchMock.ext;
    const p78 = (k) => 'together_mission_mcheyne/' + ownerKey + '/' + k;
    try {
      if (!Auth.me() || Auth.me().id !== 'choe') { try { Auth._doLogout(); } catch (e0) {} await Auth.login('choe', '5678', true); }
      await flush(4);
      fb.fetchMock.ext = Object.assign({}, prevExt78, { 'data/krv/': (u) => { const mm = /data\/krv\/(\d+)\.json/.exec(String(u)); return mm ? JSON.parse(fs.readFileSync(path.join(krvDir, mm[1] + '.json'), 'utf8')) : null; } });
      C.today = () => '2026-12-28';
      await C.db.set('together_mission_mcheyne', {}); await flush(4);
      C.ui.tab = 'mission'; C.ui.mView = 'mine'; M.mcDate = '2026-12-28'; M.mcMonth = '2026-12'; M.mcCalOpen = false;
      M.render(doc.getElementById('app'));
      if (M.sheetKey) M.closeMission(true);
      M.openMission('mcheyne'); await flush(8);
      if (B.isOpen()) B.close(true); await flush(4); if (C._ignorePop) C._ignorePop = 0;

      /* (1) 오늘 날짜 오늘의 성경 뷰어 — 맥체인과 동일하게 하단 읽음 체크 버튼 표시 · 닫기 버튼 숨김 */
      B.openTodayBible('2026-12-28'); await flush(14);
      const chk78 = doc.getElementById('bibleCheckBtn'), cls78 = doc.getElementById('bibleFootCloseBtn');
      ok(B.isOpen() && B.state.mode === 'todayBible' && B.state.ymd === '2026-12-28', '1225-80: 오늘의 성경 뷰어 — mode todayBible · 원래 날짜 ymd=2026-12-28 보관');
      ok(!!chk78 && chk78.hidden === false && cls78.hidden === true, '1225-80: 오늘의 성경 뷰어 — 맥체인과 동일하게 읽음 체크 버튼 표시 · 닫기 버튼 숨김');
      eq([chk78.disabled, chk78.textContent, chk78.classList.contains('done'), chk78.getAttribute('aria-pressed'), chk78.getAttribute('onclick')], [false, '✓ 이 구절 읽음 체크', false, 'false', 'TG.bible.toggleRead()'], '1225-80: 체크 전 버튼 「✓ 이 구절 읽음 체크」·활성·toggleRead 연결');

      /* (2) 클릭 → 뷰어 유지 · { done, completedAt, late } 저장 · 라벨/뒤쪽 카드·진행률 즉시 동기화 */
      const logOn78 = fb.log.length;
      doc.getElementById('toastRoot').innerHTML = '';
      const rOn78 = await B.toggleRead(); await flush(10);
      const rec78 = fb.get(p78('_todayBible/2026-12-28'));
      ok(rOn78 === true && B.isOpen() && !!doc.getElementById('bibleViewer'), '1225-80: 체크 후 뷰어 닫지 않고 유지 (true 반환)');
      ok(!!rec78 && rec78.done === true && rec78.late === false && typeof rec78.completedAt === 'number' && rec78.completedAt > 0, '1225-80: DB 저장 _todayBible/2026-12-28 = { done:true, completedAt, late:false } (1225-74 메타 형식)');
      eq([M.todayBibleState(ownerKey, '2026-12-28'), M.bibleStats(ownerKey).read], [true, 1], '1225-80: todayBibleState true · 1독 읽은 장수 +1');
      eq([chk78.textContent, chk78.classList.contains('done'), chk78.getAttribute('aria-pressed'), chk78.hidden], ['읽음 완료 ✓', true, 'true', false], '1225-80: 버튼 라벨 「읽음 완료 ✓」·done 즉시 전환');
      const wOn78 = fb.log.slice(logOn78).filter(l => l.m !== 'GET');
      ok(wOn78.length === 1 && wOn78[0].m === 'PUT' && wOn78[0].p === p78('_todayBible/2026-12-28'), '1225-80: 체크 쓰기 = PUT _todayBible/2026-12-28 1회 (맥체인 슬롯 경로 무변경)');
      ok(!!doc.getElementById('mcTodayBibleRow') && doc.getElementById('mcTodayBibleRow').classList.contains('done') && doc.getElementById('mcTodayBibleChk').textContent.indexOf('✓ 오늘의 성경') >= 0, '1225-80: 뒤쪽 오늘의 성경 카드 즉시 done · ✓ 오늘의 성경 배지');
      has(doc.querySelector('#sheetBody .foot-note').textContent, '1/5', '1225-80: 뒤쪽 진행률 1/5 즉시 동기화');
      has(doc.getElementById('mcDonutRead').textContent, '1 / 1,189장', '1225-80: 뒤쪽 도넛 읽은 장수 1 / 1,189장 동기화');
      ok(doc.getElementById('toastRoot').textContent.indexOf('지각 체크') < 0, '1225-80: 오늘 제때 체크 → 지각 토스트 없음');

      /* (3) 다시 클릭 → 해제(DELETE) · 라벨/카드 원복 */
      const logOff78 = fb.log.length;
      const rOff78 = await B.toggleRead(); await flush(10);
      ok(rOff78 === false && B.isOpen() && M.todayBibleState(ownerKey, '2026-12-28') === false && fb.get(p78('_todayBible/2026-12-28')) === null, '1225-80: 다시 클릭 → 해제 · 뷰어 유지');
      const wOff78 = fb.log.slice(logOff78).filter(l => l.m !== 'GET');
      ok(wOff78.length === 1 && wOff78[0].m === 'DELETE' && wOff78[0].p === p78('_todayBible/2026-12-28'), '1225-80: 해제 쓰기 = DELETE _todayBible/2026-12-28 1회');
      eq([chk78.textContent, chk78.classList.contains('done'), chk78.getAttribute('aria-pressed')], ['✓ 이 구절 읽음 체크', false, 'false'], '1225-80: 해제 후 버튼 라벨 「✓ 이 구절 읽음 체크」 복귀');
      ok(!doc.getElementById('mcTodayBibleRow').classList.contains('done') && doc.getElementById('mcTodayBibleChk').textContent.indexOf('✓ 오늘의 성경') < 0, '1225-80: 뒤쪽 카드 done 해제 · 배지 원복');
      has(doc.querySelector('#sheetBody .foot-note').textContent, '0/5', '1225-80: 뒤쪽 진행률 0/5 원복');

      /* (4) 기존 boolean true 기록도 「읽음 완료 ✓」로 표시(하위 호환) */
      B.close(true); await flush(6); if (C._ignorePop) C._ignorePop = 0;
      await C.db.set(p78('_todayBible/2026-12-28'), true); await flush(4);
      B.openTodayBible('2026-12-28'); await flush(12);
      eq([doc.getElementById('bibleCheckBtn').textContent, doc.getElementById('bibleCheckBtn').classList.contains('done')], ['읽음 완료 ✓', true], '1225-80: 기존 boolean true 기록 → 「읽음 완료 ✓」 표시(호환)');
      const rLeg78 = await B.toggleRead(); await flush(8);
      ok(rLeg78 === false && fb.get(p78('_todayBible/2026-12-28')) === null && M.todayBibleState(ownerKey, '2026-12-28') === false, '1225-80: boolean true 상태에서 클릭 → 해제');

      /* (5) 장 이동·전체성경 목록을 둘러봐도 원래 ymd 기준 체크 상태 유지 */
      B.close(true); await flush(6); if (C._ignorePop) C._ignorePop = 0;
      B.openTodayBible('2026-12-28'); await flush(12);
      const tgt78 = B._navTargets().next;
      ok(!!tgt78 && tgt78.bookIndex === 41 && tgt78.ch === 16, '1225-80: 준비 — 마가복음 15장 다음 장 = 마가복음 16장');
      await B.goNext(); await flush(12);
      has(doc.getElementById('bibleTitle').textContent, '마가복음 16장', '1225-80: 다음 장 이동 → 제목 마가복음 16장');
      has(doc.getElementById('bibleTitle').textContent, '오늘의 성경', '1225-80: 장 이동 후에도 부제 오늘의 성경 유지');
      ok(B.state.ymd === '2026-12-28' && B.state.mode === 'todayBible', '1225-80: 장 이동 후에도 원래 ymd=2026-12-28 · mode todayBible 유지');
      const rNav78 = await B.toggleRead(); await flush(10);
      const recNav78 = fb.get(p78('_todayBible/2026-12-28'));
      ok(rNav78 === true && !!recNav78 && recNav78.done === true && M.todayBibleState(ownerKey, '2026-12-28') === true && M.todayBibleState(ownerKey, '2026-12-29') === false, '1225-80: 다른 장에서 체크해도 원래 날짜(2026-12-28) _todayBible 만 토글');
      eq([doc.getElementById('bibleCheckBtn').textContent, B.isOpen()], ['읽음 완료 ✓', true], '1225-80: 장 이동 상태에서도 버튼 라벨 동기화 · 뷰어 유지');
      B.showBooks(); await flush(4);
      has(doc.getElementById('bibleTitle').textContent, '전체성경', '1225-80: 📚 전체성경 목록 열림');
      ok(doc.getElementById('bibleCheckBtn').hidden === false && doc.getElementById('bibleFootCloseBtn').hidden === true, '1225-80: 전체성경 목록 보기에서도 todayBible 체크 버튼 상태 유지(모드 불변)');
      B.backFromPicker(); await flush(12);
      has(doc.getElementById('bibleTitle').textContent, '마가복음 16장', '1225-80: 전체성경 목록에서 ‹ 뒤로 → 보던 장(마가복음 16장) 복귀');
      await B.toggleRead(); await flush(8);
      ok(M.todayBibleState(ownerKey, '2026-12-28') === false, '1225-80: 정리 — 원래 날짜 체크 해제');

      /* (6) 미래 날짜 잠금 — 버튼 비활성 + 기존 잠김 문구 · 토글 차단 · DB 쓰기 0 */
      B.close(true); await flush(6); if (C._ignorePop) C._ignorePop = 0;
      C.today = () => '2026-12-28';
      M.mcDate = '2026-12-29'; M.mcMonth = '2026-12'; M.renderSheetBody(); await flush(2);
      ok(!!doc.getElementById('mcTodayBibleRow') && doc.getElementById('mcTodayBibleChk').disabled === true, '1225-80: 준비 — 내일(2026-12-29) 카드 잠금');
      B.openTodayBible('2026-12-29'); await flush(12);
      const futBtn78 = doc.getElementById('bibleCheckBtn');
      has(doc.getElementById('bibleTitle').textContent, '마가복음 16장', '1225-80: 미래 날짜 오늘의 성경 뷰어 = 마가복음 16장');
      ok(futBtn78.hidden === false && futBtn78.disabled === true && futBtn78.classList.contains('locked'), '1225-80: 미래 날짜 — 체크 버튼 비활성(disabled · locked)');
      eq(futBtn78.textContent, '🔒 ' + M.MC_FUTURE_MSG, '1225-80: 미래 날짜 잠김 문구 = 🔒 내일(00:00 이후)부터 체크할 수 있어요');
      eq(futBtn78.getAttribute('aria-disabled'), 'true', '1225-80: 미래 날짜 버튼 aria-disabled=true');
      const logFut78 = fb.log.length;
      doc.getElementById('toastRoot').innerHTML = '';
      const rFut78 = await B.toggleRead(); await flush(4);
      ok(rFut78 === false && M.todayBibleState(ownerKey, '2026-12-29') === false, '1225-80: 미래 날짜 toggleRead 차단(false) · 상태 변화 없음');
      has(doc.getElementById('toastRoot').textContent, '내일(00:00 이후)부터 체크할 수 있어요', '1225-80: 미래 날짜 토스트 안내');
      eq(fb.log.slice(logFut78).filter(l => /together_mission_mcheyne/.test(l.p) && l.m !== 'GET'), [], '1225-80: 미래 날짜 차단 시 DB 쓰기 0');

      /* (7) 지난 날짜(자정 이후) — 클릭 시 late:true 기록 + 지각 안내 토스트 + 뒤쪽 카드 지각 배지 */
      B.close(true); await flush(6); if (C._ignorePop) C._ignorePop = 0;
      C.today = () => '2026-12-29';
      M.mcDate = '2026-12-28'; M.mcMonth = '2026-12'; M.renderSheetBody(); await flush(2);
      B.openTodayBible('2026-12-28'); await flush(12);
      doc.getElementById('toastRoot').innerHTML = '';
      const rLate78 = await B.toggleRead(); await flush(10);
      const recLate78 = fb.get(p78('_todayBible/2026-12-28'));
      ok(rLate78 === true && !!recLate78 && recLate78.done === true && recLate78.late === true && typeof recLate78.completedAt === 'number' && recLate78.completedAt > 0, '1225-80: 지난 날짜(자정 이후) 체크 → { done:true, completedAt, late:true }');
      has(doc.getElementById('toastRoot').textContent, '자정 이후 지각 체크', '1225-80: 지각 안내 토스트 표시');
      has(doc.getElementById('toastRoot').textContent, '벌금은 부과됩니다', '1225-80: 지각 토스트에 벌금 부과 안내');
      ok(B.isOpen() && doc.getElementById('bibleCheckBtn').textContent === '읽음 완료 ✓', '1225-80: 지각 체크 — 뷰어 유지 · 라벨 읽음 완료 ✓');
      ok(doc.getElementById('mcTodayBibleRow').classList.contains('late') && !!doc.getElementById('mcTodayBibleRow').querySelector('.late-badge'), '1225-80: 뒤쪽 카드 지각 표시(.late · 지각 배지)');
      ok(M.todayBibleInfo(ownerKey, '2026-12-28').late === true && M.mcheyneDayOnTime(ownerKey, '2026-12-28') === false, '1225-80: 지각 메타 late true · 제시간 성공 아님(벌금 대상)');
      const rLateOff78 = await B.toggleRead(); await flush(8);
      ok(rLateOff78 === false && fb.get(p78('_todayBible/2026-12-28')) === null && B.isOpen(), '1225-80: 지각 체크 해제 → 경로 delete · 뷰어 유지');

      /* (8) 4본문이 이미 읽힌 상태에서 뷰어로 오늘의 성경 체크 → 뒤쪽 완료 배지·진행률 즉시 동기화 */
      B.close(true); await flush(6); if (C._ignorePop) C._ignorePop = 0;
      C.today = () => '2026-12-28';
      await C.db.set('together_mission_mcheyne', {}); await flush(2);
      for (let i = 0; i < 4; i++) await C.db.set(p78('2026-12-28/' + i), true);
      await flush(4); M.mcDate = '2026-12-28'; M.mcMonth = '2026-12'; M.renderSheetBody(); await flush(2);
      has(doc.getElementById('sheetTitle').textContent, '미완료', '1225-80: 준비 — 4본문만 읽음 → 미완료(4/5)');
      B.openTodayBible('2026-12-28'); await flush(12);
      await B.toggleRead(); await flush(10);
      has(doc.querySelector('#sheetBody .foot-note').textContent, '5/5', '1225-80: 뷰어 체크 → 뒤쪽 진행률 5/5 즉시 동기화');
      has(doc.getElementById('sheetTitle').textContent, '오늘 완료 ✓', '1225-80: 뷰어 체크 → 뒤쪽 헤더 「오늘 완료 ✓」 완료 배지 동기화');
      has(doc.getElementById('mcAllNote').textContent, '5본문 모두 읽음', '1225-80: 뷰어 체크 → 뒤쪽 전체 체크 안내 「5본문 모두 읽음」');
      ok(M.mcheyneDayDone(ownerKey, '2026-12-28') && M.mcheyneDayOnTime(ownerKey, '2026-12-28'), '1225-80: 4본문+오늘의 성경 → 완료·제시간 성공');

      /* (9) 회귀 — 전체성경(openAll) 숨김 유지 · 기존 맥체인 openFromMcheyne 동작 그대로 */
      B.close(true); await flush(6); if (C._ignorePop) C._ignorePop = 0;
      B.openAll(); await flush(12);
      ok(doc.getElementById('bibleCheckBtn').hidden === true && doc.getElementById('bibleFootCloseBtn').hidden === false, '1225-80: 전체성경(openAll) — 읽음 체크 숨김 · 닫기 버튼 표시 유지');
      eq(await B.toggleRead(), false, '1225-80: 전체성경 모드 toggleRead 무동작(false)');
      B.close(true); await flush(6); if (C._ignorePop) C._ignorePop = 0;
      await C.db.set('together_mission_mcheyne', {}); await flush(2);
      B.openFromMcheyne('2026-12-28', 0); await flush(12);
      ok(doc.getElementById('bibleCheckBtn').hidden === false && doc.getElementById('bibleFootCloseBtn').hidden === true && doc.getElementById('bibleCheckBtn').textContent === '✓ 이 구절 읽음 체크', '1225-80: 기존 맥체인 뷰어 — 읽음 체크 버튼 표시 유지');
      const rMc78 = await B.toggleRead(); await flush(10);
      ok(rMc78 === true && M.mcheyneState(ownerKey, '2026-12-28')[0] === true && B.isOpen() === false, '1225-80: 기존 맥체인 체크 — 1번 본문 true · 완료 시 뷰어 닫힘 동작 유지');
      B.openFromMcheyne('2026-12-28', 0); await flush(12);
      eq(doc.getElementById('bibleCheckBtn').textContent, '읽음 완료 ✓', '1225-80: 맥체인 체크된 본문 → 읽음 완료 ✓ 표시 유지');
      await B.toggleRead(); await flush(8);
      ok(M.mcheyneState(ownerKey, '2026-12-28')[0] === false && B.isOpen() === true, '1225-80: 맥체인 해제 시 뷰어 유지 동작 그대로');
    } finally {
      try { if (B.isOpen()) B.close(true); } catch (e78a) {}
      try { if (M.sheetKey) M.closeMission(true); } catch (e78b) {}
      C.today = prevToday78;
      fb.fetchMock.ext = prevExt78;
      try { await C.db.set('together_mission_mcheyne', JSON.parse(JSON.stringify(snapMc78))); } catch (e78c) {}
      M.mcDate = prevMcDate78; M.mcMonth = prevMcMonth78; M.mcCalOpen = prevCal78;
      C.ui.tab = prevTab78; C.ui.mView = prevMView78;
      await flush(8); if (C._ignorePop) C._ignorePop = 0;
    }
    console.log('30.35 결과: ' + (pass - pass78Start) + ' 통과, ' + (fail - fail78Start) + ' 실패');
  }

  /* ============ 30.36. 1225-80: 구역(district) 필드 · 구역모임 동적 필터(교회 태그) · 부서원↔일정 양방향 · 일정카드 공유/딥링크 ============ */
  console.log('30.36) 1225-80 구역 필드·동적 구역모임 필터(교회 태그)·부서원↔일정 연동·일정카드 공유·?event 딥링크');
  {
    const pass79Start = pass, fail79Start = fail;
    const E79 = C.events, G79 = C.app;
    const idx79 = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
    const sw79 = fs.readFileSync(path.join(ROOT, 'sw.js'), 'utf8');
    const core79 = fs.readFileSync(path.join(ROOT, 'core.js'), 'utf8');
    const evSrc79 = fs.readFileSync(path.join(ROOT, 'events.js'), 'utf8');
    const attSrc79 = fs.readFileSync(path.join(ROOT, 'attendance.js'), 'utf8');
    const appSrc79 = fs.readFileSync(path.join(ROOT, 'app.js'), 'utf8');
    const css79 = fs.readFileSync(path.join(ROOT, 'styles.css'), 'utf8');
    has(idx79, 'styles.css?v=1225-80', '1225-80: index.html styles.css?v=1225-80');
    has(idx79, 'events.js?v=1225-80', '1225-80: index.html events.js?v=1225-80');
    has(idx79, 'attendance.js?v=1225-80', '1225-80: index.html attendance.js?v=1225-80');
    has(idx79, 'app.js?v=1225-80', '1225-80: index.html app.js?v=1225-80');
    has(sw79, "var CACHE = 'together-v1225-80'", '1225-80: sw.js CACHE together-v1225-80');
    eq(C.VERSION, '1225-80', '1225-80: core VERSION');
    ok(idx79.indexOf('1225-78') < 0 && sw79.indexOf('1225-78') < 0 && core79.indexOf("C.VERSION = '1225-78'") < 0, '1225-80: 옛 버전 1225-78 잔존 없음');
    has(evSrc79, 'E.detectDistrict = function', '1225-80: events — E.detectDistrict 순수 헬퍼');
    has(evSrc79, 'E.ourDistricts = function', '1225-80: events — E.ourDistricts 동적 계산(하드코딩 없음)');
    has(evSrc79, 'E.isHiddenEvent = function', '1225-80: events — E.isHiddenEvent 필터');
    has(evSrc79, 'E.shareEvent = async function', '1225-80: events — E.shareEvent 공유');
    has(evSrc79, 'id="evDistrict"', '1225-80: events — 일정 폼 구역 선택 칸');
    has(attSrc79, 'id="mfDistrict"', '1225-80: attendance — 부서원 폼 구역 입력 칸');
    has(attSrc79, 'id="memberDistrictFilter"', '1225-80: attendance — 부서원 목록 구역 필터');
    has(attSrc79, 'A.memberDistrictEventsHtml = function', '1225-80: attendance — 부서원 정보 구역모임 일정 목록');
    has(appSrc79, 'openEventDeepLink = function', '1225-80: app — ?event 딥링크 처리');
    has(appSrc79, 'G.inapp = function', '1225-80: app — 인앱 브라우저 intent 앵커 안내');
    has(core79, "['district', '구역']", '1225-80: core — 변경 이력 구역 필드 라벨');
    eq((core79.match(/\['district', '구역'\]/g) || []).length, 2, '1225-80: 변경 이력 일정·부서원 모두 구역 필드 포함');
    has(css79, '.ev-district-box', '1225-80: CSS 구역모임 부서원 박스');
    has(css79, '.ev-district-chip', '1225-80: CSS 구역 부서원 칩');
    has(css79, '.mdev-item', '1225-80: CSS 부서원 정보 구역모임 일정 항목');
    has(css79, '.district-badge', '1225-80: CSS 부서원 구역 배지');

    const prevToday79 = C.today, prevTab79 = C.ui.tab, prevFT79 = C.ui.fellowshipType, prevAV79 = C.ui.aView;
    const prevAState79 = A.state ? JSON.parse(JSON.stringify(A.state)) : null;
    const snapM79 = fb.get('together_members'), snapE79 = fb.get('together_events'), snapF79 = fb.get('together_fellowship'), snapL79 = fb.get('together_change_log');
    const prevState79 = JSON.parse(JSON.stringify(E79.state)), prevOpen79 = JSON.parse(JSON.stringify(E79.open));
    const prevFilter79 = A._memberDistrictFilter;
    const members79 = {
      'm_d1_01': { name: '최성영', gender: 'b', role: '부서장', active: true, longAbsent: false, order: 1, district: '32구역', note: '' },
      'm_d1_02': { name: '손탁안', gender: 'b', role: '형제차장', active: true, longAbsent: false, order: 2, district: '32구역', note: '' },
      'm_d1_04': { name: '안재혁', gender: 'b', role: '', active: true, longAbsent: false, order: 3, district: '23구역', note: '' },
      'm_d1_03': { name: '박시원', gender: 'b', role: '', active: true, longAbsent: false, order: 4, district: '11구역', note: '' },
      'm_d1_05': { name: '이세빈', gender: 'b', role: '', active: true, longAbsent: false, order: 5, district: '11구역', note: '' },
      'm_d1_06': { name: '장인수', gender: 'b', role: '', active: true, longAbsent: false, order: 6, district: '22구역', note: '' },
      'm_d1_07': { name: '장하현', gender: 'b', role: '', active: true, longAbsent: false, order: 7, district: '22구역', note: '' },
      'm_d1_08': { name: '정재욱', gender: 'b', role: '', active: true, longAbsent: false, order: 8, district: '23구역', note: '' },
      '-P9pTubgWJ6oQUnC8CH8': { name: '박상균', gender: 'b', role: '', active: true, longAbsent: false, order: 9, district: '32구역', note: '' },
      'm_d1_09': { name: '선가영', gender: 's', role: '자매차장', active: true, longAbsent: false, order: 10, district: '31구역', note: '', updatedAt: 10 },
      'm_d1_10': { name: '박인혜', gender: 's', role: '자매총무', active: true, longAbsent: false, order: 11, district: '12구역', note: '', updatedAt: 10 },
      'm_d1_11': { name: '김다연', gender: 's', role: '', active: true, longAbsent: false, order: 12, district: '12구역', note: '' },
      'm_d1_12': { name: '박예진', gender: 's', role: '', active: true, longAbsent: false, order: 13, district: '11구역', note: '' },
      'm_d1_13': { name: '위하영', gender: 's', role: '', active: true, longAbsent: false, order: 14, district: '11구역', note: '' },
      'm_d1_14': { name: '한우리', gender: 's', role: '', active: true, longAbsent: false, order: 15, district: '22구역', note: '' },
      'm_d1_15': { name: '위건오', gender: 'b', role: '', active: true, longAbsent: true, longAbsentReason: '군복무', order: 16, district: '11구역', note: '' },
      'm_d1_16': { name: '서주완', gender: 'b', role: '', active: true, longAbsent: true, longAbsentReason: '군복무', order: 17, district: '32구역', note: '' }
    };
    const events79 = {
      ev79_32: { title: '32구역', district: '32구역', typeId: 'church', start: '2027-01-07', end: '', time: '19:00', place: '교회 2층 청년부실', note: '새해 첫 구역모임', author: '최성영', createdAt: 1, updatedAt: 1 },
      ev79_32past: { title: '32구역 송년 구역모임', district: '32구역', typeId: 'church', start: '2026-12-20', end: '', author: '최성영', createdAt: 2, updatedAt: 2 },
      ev79_11: { title: '11구역 구역모임', typeId: 'church', start: '2027-01-07', end: '', author: '최성영', createdAt: 3 },
      ev79_31: { title: '31구역 구역모임', district: '31구역', typeId: 'church', start: '2027-01-08', end: '', author: '최성영', createdAt: 4 },
      ev79_13: { title: '13구역 구역모임', district: '13구역', typeId: 'church', start: '2027-01-08', end: '', author: '최성영', createdAt: 5 },
      ev79_33: { title: '33구역 구역모임', typeId: 'church', start: '2027-01-09', end: '', author: '최성영', createdAt: 6 },
      ev79_21: { title: '구역모임 안내', typeId: 'church', start: '2027-01-10', end: '', note: '21구역 대상', author: '최성영', createdAt: 7 },
      ev79_23: { title: '23구역 구역모임', district: '23구역', start: '2027-01-05', end: '', author: '최성영', createdAt: 8 },
      ev79_gen: { title: '신년 주일 말씀 교제', typeId: 'church', start: '2027-01-03', end: '', place: '본당', author: '최성영', createdAt: 9 },
      ev79_youth: { title: '청년회 겨울 수련회', typeId: 'youth', start: '2027-01-06', end: '', author: '최성영', createdAt: 10 }
    };
    try {
      if (!Auth.me() || Auth.me().id !== 'choe') { try { Auth._doLogout(); } catch (e0) {} await Auth.login('choe', '5678', true); }
      await flush(4);
      C.today = () => '2026-12-29';
      await C.db.set('together_members', members79);
      await C.db.set('together_fellowship', {});
      await C.db.set('together_events', Object.assign({ _types: [
        { id: 'church', name: '교회', color: '#2563eb', bg: '#dbeafe' },
        { id: 'youth', name: '청년회', color: '#16a34a', bg: '#dcfce7' },
        { id: 'together', name: '동행부', color: '#7c3aed', bg: '#ede9fe' }
      ] }, events79));
      await C.db.del('together_change_log');
      await flush(6);
      E79.state.q = ''; E79.state.typeIds = []; E79.state.typeId = 'all'; E79.state.cal = false; E79.state.ym = '';
      E79.open = {};

      /* (1) 순수 헬퍼 — 구역 정규화·감지·동적 우리 구역 집합 */
      eq([E79.normDistrict('32'), E79.normDistrict(' 32 구역 '), E79.normDistrict(''), E79.normDistrict('청년구역')], ['32구역', '32구역', '', '청년구역'], '1225-80: normDistrict — 숫자·공백 정규화 · 빈 값 · 자유 입력');
      eq(E79.detectDistrict({ district: '32구역' }), '32구역', '1225-80: detectDistrict — district 필드 우선');
      eq(E79.detectDistrict({ title: '13구역 구역모임' }), '13구역', '1225-80: detectDistrict — 제목의 N구역 패턴 자동 감지');
      eq(E79.detectDistrict({ title: '구역모임 안내', note: '21구역 대상' }), '21구역', '1225-80: detectDistrict — 메모의 N구역 패턴 자동 감지');
      eq(E79.detectDistrict({ title: '신년 주일 말씀 교제', note: '온 성도' }), '', '1225-80: detectDistrict — 일반 일정은 빈 값');
      eq(E79.ourDistricts(), ['11구역', '12구역', '22구역', '23구역', '31구역', '32구역'], '1225-80: ourDistricts — 부서원 17명의 구역 6개 동적 계산');
      eq(E79.membersOfDistrict('32구역').map(m => m.name), ['최성영', '손탁안', '박상균', '서주완'], '1225-80: membersOfDistrict(32구역) = 동행부 4명');
      eq(E79.membersOfDistrict('31구역').map(m => m.name), ['선가영'], '1225-80: membersOfDistrict(31구역) = 동행부 1명');
      eq(E79.membersOfDistrict('13구역').length, 0, '1225-80: membersOfDistrict(13구역) = 0명');
      ok(E79.isDistrictMeeting({ title: '32구역' }) && E79.isDistrictMeeting({ title: '32구역 구역모임' }) && !E79.isDistrictMeeting({ title: '신년 주일 말씀 교제' }), '1225-80: 구역모임 판정 — district/제목 패턴 · 일반 일정 아님');
      eq(E79.typeOf({ title: '23구역 구역모임', typeId: '' }).name, '교회', '1225-80: 구역모임 일정은 typeId가 비어도 「교회」 태그');
      eq(E79.typeOf({ title: '23구역 구역모임', typeId: 'youth' }).id, 'church', '1225-80: 구역모임 일정은 「교회」 태그로 일관 표시');
      eq(E79.typeOf({ title: '청년회 겨울 수련회', typeId: 'youth' }).id, 'youth', '1225-80: 일반 일정은 원래 종류 유지');

      /* (2) 구역모임 필터 — 우리 부서원 속한 구역만 표시 + 교회 태그 · 일반 일정은 절대 숨기지 않음 */
      const ids79 = () => E79.filtered().map(e => e.id);
      ok(E79.isHiddenEvent(events79.ev79_13) && E79.isHiddenEvent(events79.ev79_33) && E79.isHiddenEvent(events79.ev79_21), '1225-80: 부서원 없는 구역(13·33·21구역) 구역모임은 숨김');
      ok(!E79.isHiddenEvent(events79.ev79_32) && !E79.isHiddenEvent(events79.ev79_11) && !E79.isHiddenEvent(events79.ev79_23) && !E79.isHiddenEvent(events79.ev79_31), '1225-80: 우리 부서원 구역(32·11·23·31구역) 구역모임은 표시');
      ok(!E79.isHiddenEvent(events79.ev79_gen) && !E79.isHiddenEvent(events79.ev79_youth), '1225-80: 일반 일정(교회·청년회)은 숨기지 않음');
      const f79 = ids79();
      ok(f79.indexOf('ev79_32') >= 0 && f79.indexOf('ev79_11') >= 0 && f79.indexOf('ev79_23') >= 0 && f79.indexOf('ev79_31') >= 0 && f79.indexOf('ev79_gen') >= 0 && f79.indexOf('ev79_youth') >= 0, '1225-80: 일정 목록(filtered) — 32·11·23·31구역·일반 일정 표시');
      ok(f79.indexOf('ev79_13') < 0 && f79.indexOf('ev79_33') < 0 && f79.indexOf('ev79_21') < 0, '1225-80: 일정 목록(filtered) — 13구역·33구역·21구역 숨김');
      const up79 = E79.upcoming('2026-12-29').map(e => e.id);
      ok(up79.indexOf('ev79_32') >= 0 && up79.indexOf('ev79_31') >= 0 && up79.indexOf('ev79_13') < 0 && up79.indexOf('ev79_33') < 0 && up79.indexOf('ev79_21') < 0, '1225-80: 홈 다가오는 일정(upcoming) — 32·31구역 표시 · 13·33·21구역 숨김');
      ok(up79.indexOf('ev79_gen') >= 0 && up79.indexOf('ev79_youth') >= 0, '1225-80: 홈 다가오는 일정 — 일반 일정은 그대로 표시');

      /* (3) 달력·날짜 팝업·목록 HTML — 32구역 표시 + 교회 태그 · 13구역 숨김 */
      E79.state.cal = true; E79.state.ym = '2027-01';
      const cal79 = E79.calHtml();
      has(cal79, 'ev79_32', '1225-80: 달력 — 32구역 구역모임 막대 표시');
      has(cal79, '32구역', '1225-80: 달력 — 32구역 제목 표시');
      ok(cal79.indexOf('ev79_13') < 0 && cal79.indexOf('ev79_33') < 0 && cal79.indexOf('ev79_21') < 0, '1225-80: 달력 — 13·33·21구역 구역모임 막대 숨김');
      ok(cal79.indexOf('ev79_gen') >= 0 && cal79.indexOf('ev79_youth') >= 0, '1225-80: 달력 — 일반 일정은 그대로 표시');
      const day13 = E79._dayList('2027-01-08', '').map(e => e.id);
      ok(day13.indexOf('ev79_13') < 0 && day13.indexOf('ev79_31') >= 0, '1225-80: 날짜 팝업(2027-01-08) — 13구역 숨김 · 31구역 표시');
      const day32 = E79._dayList('2027-01-07', '').map(e => e.id);
      ok(day32.indexOf('ev79_32') >= 0 && day32.indexOf('ev79_11') >= 0, '1225-80: 날짜 팝업(2027-01-07) — 32·11구역 구역모임 표시');
      E79.state.cal = false;
      const list79 = E79.listHtml();
      has(list79, 'ev-card-ev79_32', '1225-80: 일정 목록 — 32구역 구역모임 카드 표시');
      has(list79, 'ev-card-ev79_31', '1225-80: 일정 목록 — 31구역 구역모임 카드 표시');
      ok(list79.indexOf('ev-card-ev79_13') < 0 && list79.indexOf('ev-card-ev79_33') < 0 && list79.indexOf('ev-card-ev79_21') < 0, '1225-80: 일정 목록 — 13·33·21구역 카드 숨김');
      const card32 = E79.cardHtml(Object.assign({ id: 'ev79_32' }, events79.ev79_32), '2026-12-29', true);
      const card23 = E79.cardHtml(Object.assign({ id: 'ev79_23' }, events79.ev79_23), '2026-12-29', true);
      const typeTxt79 = (h) => ((h.match(/<span class="ev-type-badge"[^>]*>([\s\S]*?)<\/span>/) || ['', ''])[1] || '').replace(/<[^>]+>/g, '');
      eq(typeTxt79(card32), '교회', '1225-80: 카드 — 32구역 구역모임 「교회」 태그');
      eq(typeTxt79(card23), '교회', '1225-80: 카드 — typeId 없는 23구역 구역모임도 「교회」 태그');
      has(card32, '<span class="ev-district-badge">🏘️ 32구역</span>', '1225-80: 카드 요약 줄 — 구역 배지 32구역');
      E79.state.typeIds = ['church']; E79.state.typeId = 'church';
      const fChurch79 = ids79();
      ok(fChurch79.indexOf('ev79_32') >= 0 && fChurch79.indexOf('ev79_23') >= 0 && fChurch79.indexOf('ev79_youth') < 0, '1225-80: 「교회」 종류 필터에 구역모임 포함 · 청년회 일정 제외');
      E79.state.typeIds = ['youth']; E79.state.typeId = 'youth';
      ok(ids79().indexOf('ev79_32') < 0 && ids79().indexOf('ev79_youth') >= 0, '1225-80: 「청년회」 종류 필터에는 구역모임 미포함');
      E79.state.typeIds = []; E79.state.typeId = 'all';
      ok(E79.chipsHtml().indexOf('미분류') < 0, '1225-80: typeId 없는 구역모임은 「미분류」 칩을 만들지 않음');

      /* (4) 일정카드 상세(펼침) — 소속 부서원 이름 목록 · 공유 버튼 · 날짜 팝업 */
      has(card32, 'id="evDistrictBox_ev79_32"', '1225-80: 일정카드 상세 — 구역 부서원 박스');
      has(card32, '🏘️ 32구역 구역모임', '1225-80: 일정카드 상세 — 32구역 구역모임 머리');
      has(card32, '동행부 <b>4명</b>', '1225-80: 일정카드 상세 — 동행부 4명');
      has(card32, '>최성영</button>', '1225-80: 일정카드 상세 — 최성영 이름 칩');
      has(card32, '>손탁안</button>', '1225-80: 일정카드 상세 — 손탁안 이름 칩');
      has(card32, '>박상균</button>', '1225-80: 일정카드 상세 — 박상균 이름 칩');
      has(card32, '>서주완</button>', '1225-80: 일정카드 상세 — 서주완 이름 칩');
      has(card32, "onclick=\"TG.attendance.openMemberInfo('m_d1_01')\"", '1225-80: 일정카드 부서원 이름 탭 → 부서원 정보 창 연결');
      has(card32, 'id="evShare_ev79_32"', '1225-80: 일정카드 공유 버튼');
      has(card32, '📤 공유', '1225-80: 일정카드 공유 버튼 라벨');
      ok(card32.indexOf('<div class="ev-card-detail" hidden>') >= 0, '1225-80: 접힌 카드 — 구역 박스는 상세에 있고 펼치면 보임');
      E79.openDay('2027-01-07'); await flush(2);
      const sheet79 = doc.getElementById('evDayBody') ? doc.getElementById('evDayBody').innerHTML : '';
      has(sheet79, 'evDistrictBox_ev79_32', '1225-80: 날짜 팝업 일정 상세 — 구역 부서원 박스');
      has(sheet79, '최성영', '1225-80: 날짜 팝업 — 32구역 부서원 이름');
      has(sheet79, 'evShareDay_ev79_32', '1225-80: 날짜 팝업 — 공유 버튼');
      E79.closeDay(); await flush(2);

      /* (5) 일정카드 공유 — 딥링크 URL · 요약 텍스트 · navigator.share / 클립보드 폴백 */
      eq(E79.shareUrl('ev79_32'), 'https://chltjddud083-debug.github.io/TOGETHER/?event=ev79_32', '1225-80: 공유 딥링크 URL = ?event=<id>');
      const ev32full = Object.assign({ id: 'ev79_32' }, events79.ev79_32);
      const st79 = E79.shareText(ev32full);
      has(st79, '[동행부] 32구역', '1225-80: 공유 텍스트 제목');
      has(st79, '2027년 1월 7일 (목)', '1225-80: 공유 텍스트 날짜');
      has(st79, '19:00', '1225-80: 공유 텍스트 시간');
      has(st79, '교회 2층 청년부실', '1225-80: 공유 텍스트 장소');
      has(st79, '🏘️ 32구역 동행부 (4명): 최성영·손탁안·박상균·서주완', '1225-80: 공유 텍스트 구역·부서원 명단');
      has(st79, 'https://chltjddud083-debug.github.io/TOGETHER/?event=ev79_32', '1225-80: 공유 텍스트 딥링크 포함');
      const prevShareDesc = Object.getOwnPropertyDescriptor(win.navigator, 'share');
      const prevClipDesc = Object.getOwnPropertyDescriptor(win.navigator, 'clipboard');
      let sharePayload = null, clipText = null;
      try {
        Object.defineProperty(win.navigator, 'share', { configurable: true, value: async (p) => { sharePayload = p; } });
        const rShare79 = await E79.shareEvent('ev79_32'); await flush(4);
        ok(!!rShare79 && rShare79.method === 'share' && rShare79.url === E79.shareUrl('ev79_32'), '1225-80: 공유 — navigator.share 지원 시 시스템 공유 시트 호출');
        ok(!!sharePayload && sharePayload.url === 'https://chltjddud083-debug.github.io/TOGETHER/?event=ev79_32' && sharePayload.title === '32구역' && sharePayload.text.indexOf('32구역 동행부 (4명)') >= 0 && sharePayload.text.indexOf('http') < 0, '1225-80: 공유 페이로드 — 제목·요약 텍스트(링크는 url 필드로)');
        Object.defineProperty(win.navigator, 'share', { configurable: true, value: async () => { const er = new Error('cancel'); er.name = 'AbortError'; throw er; } });
        Object.defineProperty(win.navigator, 'clipboard', { configurable: true, value: { writeText: async (t) => { clipText = t; } } });
        clipText = null;
        const rCancel79 = await E79.shareEvent('ev79_32');
        ok(rCancel79.method === 'cancel' && clipText === null, '1225-80: 공유 취소(AbortError) → 클립보드 복사 없이 종료');
        Object.defineProperty(win.navigator, 'share', { configurable: true, value: undefined });
        doc.getElementById('toastRoot').innerHTML = '';
        const rClip79 = await E79.shareEvent('ev79_32'); await flush(4);
        ok(rClip79.ok === true && rClip79.method === 'clipboard' && clipText === st79, '1225-80: navigator.share 미지원 → 클립보드 복사(딥링크+요약)');
        has(doc.getElementById('toastRoot').textContent, '복사했어요', '1225-80: 클립보드 복사 토스트 안내');
        const rMiss79 = await E79.shareEvent('ev79_none');
        ok(rMiss79.ok === false && rMiss79.method === 'missing', '1225-80: 없는 일정 공유 시도 → ok false');
      } finally {
        if (prevShareDesc) Object.defineProperty(win.navigator, 'share', prevShareDesc); else { try { delete win.navigator.share; } catch (eS) {} }
        if (prevClipDesc) Object.defineProperty(win.navigator, 'clipboard', prevClipDesc); else { try { delete win.navigator.clipboard; } catch (eC) {} }
      }

      /* (6) 부서원 정보 — 구역 표시 + 다가오는 구역모임 일정 + 탭 이동 */
      A.openMemberInfo('m_d1_01'); await flush(4);
      ok(!!doc.getElementById('memberDetailModal') && doc.getElementById('memberSummaryDistrict').textContent === '32구역', '1225-80: 부서원 정보 — 구역 32구역 표시');
      const mdev79 = doc.getElementById('memberDistrictEvents');
      ok(!!mdev79 && mdev79.getAttribute('data-district') === '32구역' && mdev79.textContent.indexOf('32구역 구역모임') >= 0 && mdev79.textContent.indexOf('다가오는 1건') >= 0 && mdev79.textContent.indexOf('지난 1건') >= 0, '1225-80: 부서원 정보 — 32구역 다가오는 구역모임 1건 · 지난 1건 표시');
      ok(!!doc.getElementById('memberDistrictEv_ev79_32') && !!doc.getElementById('memberDistrictEv_ev79_32past'), '1225-80: 부서원 정보 — 다가오는 일정 우선 + 지난 일정 포함');
      has(doc.getElementById('memberDistrictEv_ev79_32').textContent, '01/07 (목)', '1225-80: 부서원 정보 — 구역모임 일정 날짜 표시');
      eq(Array.from(mdev79.querySelectorAll('.mdev-item')).map(b => b.getAttribute('data-eid')), ['ev79_32', 'ev79_32past'], '1225-80: 부서원 정보 — 다가오는 일정 먼저, 지난 일정 뒤');
      const opened79 = E79.openCardFromAnywhere('ev79_32'); await flush(6);
      ok(opened79 === true && !doc.querySelector('#modalRoot .modal-box') && C.ui.tab === 'fellowship' && C.ui.fellowshipType === 'events', '1225-80: 구역모임 일정 탭 → 부서원 정보 닫고 교제록 › 일정 탭 이동');
      ok(!!doc.getElementById('ev-card-ev79_32') && doc.getElementById('ev-card-ev79_32').classList.contains('open') && doc.getElementById('ev-card-ev79_32').querySelector('.ev-card-detail').hidden === false, '1225-80: 구역모임 일정 카드 펼침(상세 표시)');
      has(doc.getElementById('ev-card-ev79_32').querySelector('.ev-district-box') ? doc.getElementById('ev-card-ev79_32').querySelector('.ev-district-box').textContent : '', '최성영', '1225-80: 탭으로 연 일정카드 — 부서원 이름 표시');
      C.closeModal(); await flush(2); if (C._ignorePop) C._ignorePop = 0;

      /* (7) 부서원 관리 목록 — 구역 배지 · 동적 구역 필터 */
      A._memberDistrictFilter = 'all';
      A.openMembers(); await flush(4);
      const chipsEl79 = doc.getElementById('memberDistrictFilter');
      ok(!!chipsEl79, '1225-80: 부서원 관리 — 구역 필터 칩 행');
      eq(Array.from(chipsEl79.querySelectorAll('.chip')).map(c => c.getAttribute('data-district')), ['all', '11구역', '12구역', '22구역', '23구역', '31구역', '32구역'], '1225-80: 구역 필터 — 전체 + 부서원이 가진 6개 구역(13·21·33 없음)');
      has(chipsEl79.textContent, '32구역 4', '1225-80: 구역 필터 — 32구역 4명');
      has(chipsEl79.textContent, '11구역 5', '1225-80: 구역 필터 — 11구역 5명');
      const rowBadge79 = doc.querySelector('#memberList .member-row[data-mid="m_d1_01"] .district-badge');
      ok(!!rowBadge79 && rowBadge79.textContent.indexOf('32구역') >= 0 && rowBadge79.getAttribute('data-district') === '32구역', '1225-80: 부서원 목록 — 구역 배지 32구역');
      eq(doc.querySelectorAll('#memberList .member-row').length, 17, '1225-80: 부서원 목록 — 전체 17명');
      A.setMemberDistrictFilter('32구역'); await flush(4);
      eq(Array.from(doc.querySelectorAll('#memberList .member-row')).map(r => r.getAttribute('data-mid')), ['m_d1_01', 'm_d1_02', '-P9pTubgWJ6oQUnC8CH8', 'm_d1_16'], '1225-80: 구역 필터 32구역 → 해당 부서원 4명만');
      ok(doc.querySelector('#memberDistrictFilter .chip.active').getAttribute('data-district') === '32구역', '1225-80: 구역 필터 활성 칩 32구역');
      A.setMemberDistrictFilter('all'); await flush(4);
      eq(doc.querySelectorAll('#memberList .member-row').length, 17, '1225-80: 구역 필터 전체 → 17명 복귀');
      C.closeModal(); await flush(2); if (C._ignorePop) C._ignorePop = 0;

      /* (8) 부서원 수정 폼 — 구역 칸 · 저장 · 변경 이력 · 동적 구역 재계산 */
      A.openMemberForm('m_d1_09'); await flush(4);
      const mfD79 = doc.getElementById('mfDistrict');
      ok(!!mfD79 && mfD79.value === '31구역', '1225-80: 부서원 수정 폼 — 구역 31구역 채워짐');
      has(doc.getElementById('mfDistrictList').innerHTML, '11구역', '1225-80: 구역 입력 datalist 9개 구역(11구역)');
      has(doc.getElementById('mfDistrictList').innerHTML, '33구역', '1225-80: 구역 입력 datalist 9개 구역(33구역)');
      setInputs({ mfName: '선가영', mfRole: '자매차장', mfPhone: '', mfBirth: '', mfNote: '', mfUser: '', mfActive: true, mfLongAbsent: false });
      doc.getElementById('mfDistrict').value = '32';
      await A.saveMember('m_d1_09'); await flush(12);
      eq(fb.get('together_members/m_d1_09').district, '32구역', '1225-80: 부서원 구역 저장 — 32 → 32구역 정규화 · mock DB 반영');
      ok(!!doc.getElementById('memberDetailModal') && doc.getElementById('memberSummaryDistrict').textContent === '32구역', '1225-80: 저장 후 부서원 정보 — 구역 32구역 표시');
      const logs79 = fb.get('together_change_log/member/m_d1_09') || {};
      ok(Object.values(logs79).some(en => Array.isArray(en.diffs) && en.diffs.some(d => d.field === 'district' && d.label === '구역' && d.before === '31구역' && d.after === '32구역')), '1225-80: 부서원 변경 이력 — 구역 31구역 → 32구역 (라벨 구역)');
      ok(E79.ourDistricts().indexOf('31구역') < 0 && ids79().indexOf('ev79_31') < 0, '1225-80: 동적 반영 — 31구역 부서원 0명 → 31구역 구역모임 숨김');
      eq(E79.membersOfDistrict('32구역').length, 5, '1225-80: 동적 반영 — 32구역 부서원 5명');
      has(E79.cardHtml(Object.assign({ id: 'ev79_32' }, events79.ev79_32), '2026-12-29', true), '동행부 <b>5명</b>', '1225-80: 동적 반영 — 32구역 일정카드 명단 5명');
      C.closeModal(); await flush(2); if (C._ignorePop) C._ignorePop = 0;
      await C.db.patch('together_members/m_d1_09', { district: '31구역' }); await flush(6);
      ok(E79.ourDistricts().indexOf('31구역') >= 0 && ids79().indexOf('ev79_31') >= 0, '1225-80: 구역 원복 → 31구역 구역모임 다시 표시');
      await C.db.patch('together_members/m_d1_10', { district: '13구역' }); await flush(6);
      ok(E79.ourDistricts().indexOf('13구역') >= 0 && ids79().indexOf('ev79_13') >= 0, '1225-80: 동적 반영 — 부서원이 13구역이 되면 13구역 구역모임 자동 표시');
      A.openMemberInfo('m_d1_10'); await flush(2);
      has(doc.getElementById('memberDistrictEvents').textContent, '13구역 구역모임', '1225-80: 13구역이 된 부서원 정보 — 13구역 구역모임 일정 표시');
      C.closeModal(); await flush(2); if (C._ignorePop) C._ignorePop = 0;
      await C.db.patch('together_members/m_d1_10', { district: '12구역' }); await flush(6);
      ok(E79.ourDistricts().indexOf('13구역') < 0 && ids79().indexOf('ev79_13') < 0, '1225-80: 동적 반영 — 13구역 부서원 0명 → 다시 숨김');
      await C.db.patch('together_members/m_d1_12', { district: '' }); await flush(6);
      A.openMemberInfo('m_d1_12'); await flush(2);
      ok(doc.getElementById('memberSummaryDistrict').textContent === '—' && doc.getElementById('memberDistrictEvents').textContent.indexOf('구역이 지정되지 않아') >= 0, '1225-80: 구역 미지정 부서원 — 구역 — · 구역모임 일정 없음 안내');
      C.closeModal(); await flush(2); if (C._ignorePop) C._ignorePop = 0;
      await C.db.patch('together_members/m_d1_12', { district: '11구역' }); await flush(6);

      /* (9) 일정 폼 — 구역 선택/제목 패턴 → 구역 칸·「교회」 태그 자동 (직접 바꾸면 유지) */
      C.ui.tab = 'fellowship'; C.ui.fellowshipType = 'events'; E79.state.typeIds = []; E79.state.typeId = 'all'; E79.state.cal = false;
      C.app.render(); await flush(4);
      E79.openForm(); await flush(2);
      const evD79 = doc.getElementById('evDistrict');
      ok(!!evD79 && Array.from(evD79.options).map(o => o.value).indexOf('32구역') >= 0 && evD79.value === '', '1225-80: 일정 추가 폼 — 구역 선택 칸(선택 안 함 + 9개 구역)');
      doc.getElementById('evType').value = 'youth';
      evD79.value = '32구역'; E79.onDistrictChange();
      eq([doc.getElementById('evDistrict').value, doc.getElementById('evType').value], ['32구역', 'church'], '1225-80: 구역 선택 → 일정 종류 「교회」 자동 지정');
      E79.openForm(); await flush(2);
      doc.getElementById('evTitle').value = '13구역 구역모임';
      E79.updatePrefixPreview();
      eq([doc.getElementById('evDistrict').value, doc.getElementById('evType').value], ['13구역', 'church'], '1225-80: 제목에 13구역 구역모임 → 구역·교회 태그 자동');
      doc.getElementById('evType').value = 'youth'; E79.onTypeChange();
      doc.getElementById('evTitle').value = '13구역 구역모임 (변경)'; E79.updatePrefixPreview();
      eq(doc.getElementById('evType').value, 'youth', '1225-80: 사용자가 직접 고른 종류는 자동 지정이 덮어쓰지 않음');
      C.closeModal(); await flush(2); if (C._ignorePop) C._ignorePop = 0; E79.form = null;
      E79.openForm('ev79_32'); await flush(2);
      eq([doc.getElementById('evDistrict').value, doc.getElementById('evType').value], ['32구역', 'church'], '1225-80: 기존 32구역 구역모임 수정 폼 — 구역·교회 태그 채워짐');
      C.closeModal(); await flush(2); if (C._ignorePop) C._ignorePop = 0; E79.form = null;
      E79.openForm(); await flush(2);
      setInputs({ evTitle: '32구역 구역모임', evStart: '2027-01-14', evEnd: '', evPlace: '', evNote: '' });
      doc.getElementById('evDistrict').value = '32구역'; E79.onDistrictChange();
      await E79.saveForm(); await flush(10);
      const newEv79 = Object.entries(fb.get('together_events') || {}).find(([k, v]) => v && v.title === '32구역 구역모임' && v.start === '2027-01-14');
      ok(!!newEv79 && newEv79[1].district === '32구역' && newEv79[1].typeId === 'church', '1225-80: 구역모임 일정 저장 — district 32구역 · typeId church');
      ok(E79.filtered().some(e => e.title === '32구역 구역모임' && e.start === '2027-01-14'), '1225-80: 새 32구역 구역모임 — 목록에 표시(우리 구역)');

      /* (10) 공유 딥링크 ?event=<id> — 일정 탭 이동 + 해당 일정 카드 자동 열림 · 없는/숨김 일정 안내 · 로드 전 pending 후 resume */
      E79.open = {};
      win.history.replaceState(null, '', '/?event=ev79_32');
      eq(G79.readQuery(), { event: 'ev79_32' }, '1225-80: readQuery — ?event=ev79_32 파싱');
      const dlo79 = G79.deepLink(G79.readQuery()); await flush(8);
      ok(dlo79 === true && C.ui.tab === 'fellowship' && C.ui.fellowshipType === 'events', '1225-80: ?event 딥링크 → 교제록 › 일정 탭 자동 이동');
      const dlCard79 = doc.getElementById('ev-card-ev79_32');
      ok(!!dlCard79 && dlCard79.classList.contains('open') && dlCard79.querySelector('.ev-card-detail').hidden === false, '1225-80: ?event 딥링크 → 해당 일정 카드 상세 자동 열림');
      has(dlCard79 && dlCard79.querySelector('.ev-district-box') ? dlCard79.querySelector('.ev-district-box').textContent : '', '최성영', '1225-80: 딥링크로 연 일정카드 — 구역 부서원 이름 표시');
      ok(E79.open['ev79_32'] === true, '1225-80: 딥링크 후 카드 펼침 상태 유지');
      ok(win.location.search === '', '1225-80: 딥링크 처리 후 쿼리 정리(history.replaceState)');
      doc.getElementById('toastRoot').innerHTML = '';
      win.history.replaceState(null, '', '/?event=ev79_nope');
      G79.deepLink(G79.readQuery()); await flush(6);
      ok(!doc.getElementById('ev-card-ev79_nope') && C.ui.tab === 'fellowship' && C.ui.fellowshipType === 'events', '1225-80: 없는 일정 딥링크 → 카드 없이 정상 화면');
      has(doc.getElementById('toastRoot').textContent, '일정을 찾을 수 없습니다', '1225-80: 없는 일정 딥링크 → 안내 토스트');
      ok(win.location.search === '', '1225-80: 없는 일정 딥링크도 쿼리 정리');
      doc.getElementById('toastRoot').innerHTML = '';
      delete E79.open['ev79_13'];
      win.history.replaceState(null, '', '/?event=ev79_13');
      G79.deepLink(G79.readQuery()); await flush(6);
      ok(!E79.open['ev79_13'] && !doc.getElementById('ev-card-ev79_13'), '1225-80: 부서원 없는 구역(13구역) 딥링크 → 카드 열지 않음');
      has(doc.getElementById('toastRoot').textContent, '우리 부서원이 속하지 않은 구역', '1225-80: 숨김 구역 딥링크 → 안내 토스트');
      const realEvData79 = C.data.together_events;
      const prevLoaded79 = C.dataLoaded;
      try {
        C.data.together_events = {};
        C.dataLoaded = false;
        delete E79.open['ev79_32'];
        win.history.replaceState(null, '', '/?event=ev79_32');
        G79.deepLink(G79.readQuery());
        ok(G79.pendingEvent === 'ev79_32' && !E79.open['ev79_32'], '1225-80: 데이터 로드 전 딥링크 → pending 대기(카드 아직 안 열림)');
        C.data.together_events = realEvData79;
        C.dataLoaded = true;
        const res79 = G79.resumeDeepLink(); await flush(8);
        ok(res79 === true && E79.open['ev79_32'] === true && !!doc.getElementById('ev-card-ev79_32') && doc.getElementById('ev-card-ev79_32').classList.contains('open'), '1225-80: 데이터 로드 완료 후 resumeDeepLink → 해당 일정 카드 자동 열림');
      } finally { C.data.together_events = realEvData79; C.dataLoaded = prevLoaded79; }

      /* (11) 출석체크 목록 — 부서원 구역 배지 */
      C.ui.tab = 'meeting'; C.ui.aView = 'check'; A.state = null; A.initState();
      A.state.checkDate = '2026-12-30'; A.state.checkSession = 'wed';
      A.render(doc.getElementById('app')); await flush(4);
      const attD79 = doc.querySelector('#attMainList .att-row[data-mid="m_d1_01"] .att-district');
      ok(!!attD79 && attD79.textContent.indexOf('32구역') >= 0, '1225-80: 출석체크 목록 — 부서원 구역 배지 32구역');

      /* (12) 변경 이력 라벨·diff — 일정·부서원 구역 */
      eq(C.history.labelOf('member', 'district'), '구역', '1225-80: 변경 이력 라벨 — 부서원 구역');
      eq(C.history.labelOf('event', 'district'), '구역', '1225-80: 변경 이력 라벨 — 일정 구역');
      const hd79 = C.history.computeDiffs('event', 'update', { title: '32구역 구역모임', district: '32구역' }, { title: '32구역 구역모임', district: '31구역' });
      ok(hd79.length === 1 && hd79[0].field === 'district' && hd79[0].label === '구역' && hd79[0].before === '32구역' && hd79[0].after === '31구역', '1225-80: 일정 변경 이력 diff — 구역 32구역 → 31구역');
      const hdM79 = C.history.computeDiffs('member', 'update', { name: '선가영', district: '31구역' }, { name: '선가영', district: '32구역' });
      ok(hdM79.length === 1 && hdM79[0].field === 'district' && hdM79[0].label === '구역', '1225-80: 부서원 변경 이력 diff — 구역 라벨');
    } finally {
      try { if (doc.querySelector('#modalRoot .modal-box')) C.closeModal(); } catch (e79a) {}
      try { E79.closeDay(); } catch (e79b) {}
      try { if (C.editGuard) await C.editGuard.releaseAll(true); } catch (e79c) {}
      try { G79.clearQuery(); } catch (e79d) {}
      try { if (C.clearRoute) C.clearRoute(); } catch (e79e) {}
      C.today = prevToday79;
      A._memberDistrictFilter = prevFilter79;
      E79.state = prevState79; E79.open = prevOpen79; E79.form = null;
      A.state = prevAState79;
      C.ui.tab = prevTab79; C.ui.fellowshipType = prevFT79; C.ui.aView = prevAV79;
      try {
        if (snapM79 == null) await C.db.del('together_members'); else await C.db.set('together_members', JSON.parse(JSON.stringify(snapM79)));
        if (snapE79 == null) await C.db.del('together_events'); else await C.db.set('together_events', JSON.parse(JSON.stringify(snapE79)));
        if (snapF79 == null) await C.db.del('together_fellowship'); else await C.db.set('together_fellowship', JSON.parse(JSON.stringify(snapF79)));
      } catch (e79f) {}
      try { fb.set('together_change_log', snapL79); } catch (e79g) {}
      try { if (C.saveRoute) C.saveRoute(); } catch (e79h) {}
      await flush(8); if (C._ignorePop) C._ignorePop = 0;
    }
    console.log('30.36 결과: ' + (pass - pass79Start) + ' 통과, ' + (fail - fail79Start) + ' 실패');
  }

  /* ============ 30.37. 1225-80: 콜드 스타트 첫 탭·첫 서브탭 · 하단 탭 클릭 첫 서브탭 · 「일정·교제」 라벨 · 일정카드 액션 1줄 ============ */
  console.log('30.37) 1225-80 콜드 스타트·하단 탭 첫 서브탭·일정·교제 라벨·일정카드 액션 1줄');
  {
    const pass80Start = pass, fail80Start = fail;
    const G80 = C.app, E80 = C.events, M80 = C.missions, A80 = C.attendance, Acc80 = C.accounting, D80 = C.admin;
    const idx80 = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
    const sw80 = fs.readFileSync(path.join(ROOT, 'sw.js'), 'utf8');
    const core80 = fs.readFileSync(path.join(ROOT, 'core.js'), 'utf8');
    const appSrc80 = fs.readFileSync(path.join(ROOT, 'app.js'), 'utf8');
    const evSrc80 = fs.readFileSync(path.join(ROOT, 'events.js'), 'utf8');
    const css80 = fs.readFileSync(path.join(ROOT, 'styles.css'), 'utf8');
    const readme80 = fs.readFileSync(path.join(ROOT, 'README.md'), 'utf8');
    has(idx80, 'styles.css?v=1225-80', '1225-80: index.html styles.css?v=1225-80');
    has(idx80, 'core.js?v=1225-80', '1225-80: index.html core.js?v=1225-80');
    has(idx80, 'app.js?v=1225-80', '1225-80: index.html app.js?v=1225-80');
    has(sw80, "var CACHE = 'together-v1225-80'", '1225-80: sw.js CACHE together-v1225-80');
    eq(C.VERSION, '1225-80', '1225-80: core VERSION');
    has(core80, "C.VERSION = '1225-80';", '1225-80: core.js VERSION 리터럴');
    ok(idx80.indexOf('1225-79') < 0 && sw80.indexOf('1225-79') < 0 && core80.indexOf("C.VERSION = '1225-79'") < 0, '1225-80: 옛 버전 1225-79 잔존 없음');

    /* (1) 하단 탭 「일정·교제」 라벨 · 하단 탭 onclick = navTab */
    has(idx80, '<span>일정·교제</span>', '1225-80: 하단 탭 라벨 일정·교제');
    ok(idx80.indexOf('<span>교제록</span>') < 0, '1225-80: 하단 탭 옛 라벨 교제록 없음');
    eq((idx80.match(/TG\.app\.navTab\(/g) || []).length, 6, '1225-80: 하단 탭 6개 모두 TG.app.navTab 호출');
    ok(idx80.indexOf("TG.app.go('mission')") < 0 && idx80.indexOf("TG.app.go('fellowship')") < 0, '1225-80: 하단 탭은 G.go 직접 호출 제거');
    has(css80, '.bnav-btn[data-tab="fellowship"] > span:last-child', '1225-80: CSS 일정·교제 라벨 한 줄 보정');
    has(readme80, '일정·교제', '1225-80: README 하단 탭 이름 갱신');
    has(readme80, '1225-80', '1225-80: README 버전 표기');

    /* (2) 소스 구조 — 콜드 스타트/첫 서브탭/액션 1줄 */
    has(core80, 'C.SESSION_KEY', '1225-80: core 세션 생존 표시 키');
    has(core80, 'C.isWarmSession = function', '1225-80: core isWarmSession');
    has(core80, 'C.resetSubtab = function', '1225-80: core resetSubtab');
    has(core80, 'C.resetTabDefaults = function', '1225-80: core resetTabDefaults');
    has(appSrc80, 'G.navTab = function', '1225-80: app G.navTab');
    has(appSrc80, 'C.isWarmSession', '1225-80: app.start 콜드 스타트 분기');
    has(evSrc80, 'ev-card-foot-row-line', '1225-80: events 카드 하단 1줄 행 클래스');
    has(evSrc80, 'var openLabel = compact ?', '1225-80: events 교제록 버튼 컴팩트 라벨');
    has(css80, '.ev-card-foot-row-line .ev-card-acts', '1225-80: CSS 카드 액션 1줄 규칙');
    has(css80, '.ev-card-foot-row-line .ev-card-acts {\n  flex: 1 1 100%; display: flex; flex-wrap: nowrap;', '1225-80: CSS 카드 액션 nowrap 꽉 채움');

    const prevUi80 = JSON.parse(JSON.stringify(C.ui));
    const prevState80 = JSON.parse(JSON.stringify(E80.state));
    const prevOpen80 = JSON.parse(JSON.stringify(E80.open));
    const prevHome80 = { attFilter: C.home.attFilter, upOpen: C.home.upOpen };
    const hadSess80 = C.ssGet(C.SESSION_KEY, null);
    const prevScroll80 = win.scrollTo;
    const calls80 = [];
    win.scrollTo = function (a, b) { calls80.push(typeof a === 'object' ? a : { top: a, behavior: b }); };
    try {
      if (!Auth.me()) { try { await Auth.login('choe', '5678', true); await flush(4); } catch (e80a) {} }

      /* (3) 첫 서브탭 매핑 = SUBTAB_ORDER 첫 항목 */
      eq(C.FIRST_SUBTAB, { mission: 'mine', fellowship: 'events', meeting: 'check', accounting: 'ledger', admin: 'me' }, '1225-80: FIRST_SUBTAB 매핑');
      eq(['mission', 'fellowship', 'meeting', 'accounting', 'admin'].map(t => C.SUBTAB_ORDER(t)[0]), ['mine', 'events', 'check', 'ledger', 'me'], '1225-80: SUBTAB_ORDER 첫 항목 = 첫 서브탭');
      eq(['mission', 'fellowship', 'meeting', 'accounting', 'admin'].map(t => C.FIRST_SUBTAB[t]), ['mine', 'events', 'check', 'ledger', 'me'], '1225-80: FIRST_SUBTAB = SUBTAB_ORDER 첫 항목');

      /* (4) 콜드 스타트 — 메인 탭 홈 + 모든 탭 첫 서브탭 · 홈 상태 기본값 */
      C.ui.tab = 'meeting'; C.ui.mView = 'all'; C.ui.fellowshipType = 'officer'; C.ui.aView = 'stats'; C.ui.accView = 'dues'; C.ui.adView = 'users';
      C.home.attFilter = 'sun'; C.home.upOpen = true;
      C.saveRoute();
      C.ssDel(C.SESSION_KEY);
      ok(!C.isWarmSession(), '1225-80: 콜드 스타트 상태(세션 생존 표시 없음)');
      win.history.replaceState(null, '', win.location.pathname);
      G80.start();
      await flush(4);
      ok(C.isWarmSession(), '1225-80: 앱 시작 후 세션 생존 표시 기록');
      eq([C.ui.tab, C.ui.mView, C.ui.fellowshipType, C.ui.aView, C.ui.accView, C.ui.adView], ['home', 'mine', 'events', 'check', 'ledger', 'me'], '1225-80: 콜드 스타트 → 메인 탭 홈 + 모든 탭 첫 서브탭');
      eq([C.home.attFilter, C.home.upOpen], ['all', false], '1225-80: 콜드 스타트 → 홈 화면 상태 기본값');
      ok(!!doc.getElementById('homeMissionCard') && doc.getElementById('app').getAttribute('data-tab') === 'home', '1225-80: 콜드 스타트 → 홈 렌더');
      eq(C.lsGet(C.ROUTE_KEY, null), null, '1225-80: 콜드 스타트 → 옛 저장 경로 폐기');

      /* (5) 같은 탭 새로고침(세션 유지) — 마지막 탭·서브탭 복원은 그대로 */
      C.ui.tab = 'meeting'; C.ui.aView = 'stats'; C.ui.mView = 'all'; C.ui.fellowshipType = 'dept'; C.ui.accView = 'dues'; C.ui.adView = 'users';
      C.saveRoute();
      C.ui.tab = 'home'; C.ui.aView = 'check'; C.ui.mView = 'mine'; C.ui.fellowshipType = 'events'; C.ui.accView = 'ledger'; C.ui.adView = 'me';
      G80.start();
      await flush(4);
      eq([C.ui.tab, C.ui.aView, C.ui.mView, C.ui.fellowshipType, C.ui.accView, C.ui.adView], ['meeting', 'stats', 'all', 'dept', 'dues', 'users'], '1225-80: 같은 탭 새로고침 → 마지막 탭·서브탭 복원 유지');

      /* (6) 콜드 스타트 + 딥링크는 딥링크 우선 */
      C.ssDel(C.SESSION_KEY);
      C.ui.tab = 'accounting'; C.ui.accView = 'dues'; C.saveRoute();
      win.history.replaceState(null, '', '?tab=meeting&subtab=stats');
      G80.start();
      await flush(4);
      ok(C.ui.tab === 'meeting' && C.ui.aView === 'stats', '1225-80: 콜드 스타트 + 딥링크 ?tab=meeting&subtab=stats 우선');
      eq(win.location.search, '', '1225-80: 딥링크 처리 후 쿼리 정리');
      win.history.replaceState(null, '', win.location.pathname);
      C.resetGuard();

      /* (7) 하단 탭 클릭 — 다른 탭에서 이동해 오든 / 같은 탭 재클릭이든 첫 서브탭으로 */
      C.ui.tab = 'home'; C.ui.mView = 'all'; C.ui.fellowshipType = 'dept'; C.ui.aView = 'stats'; C.ui.accView = 'dues'; C.ui.adView = 'users';
      C.saveRoute();
      G80.navTab('mission');
      eq([C.ui.tab, C.ui.mView], ['mission', 'mine'], '1225-80: 하단 탭 미션(다른 탭에서) → 첫 서브탭 내 미션');
      ok((doc.querySelector('.m-seg .seg-btn.active') || {}).getAttribute && doc.querySelector('.m-seg .seg-btn.active').getAttribute('data-view') === 'mine', '1225-80: 미션 세그먼트 active = mine');
      C.ui.mView = 'all'; M80.render(doc.getElementById('app'));
      ok(!!doc.querySelector('.m-seg .seg-btn.active[data-view="all"]'), '1225-80: 준비 — 미션 전체 현황 탭');
      G80.navTab('mission');
      eq(C.ui.mView, 'mine', '1225-80: 미션 탭 같은 아이콘 재클릭 → 첫 서브탭 mine');
      ok(doc.querySelector('.m-seg .seg-btn.active').getAttribute('data-view') === 'mine', '1225-80: 미션 재클릭 → 내 미션 활성');

      C.ui.tab = 'home'; C.ui.fellowshipType = 'dept'; C.saveRoute();
      G80.navTab('fellowship');
      eq([C.ui.tab, C.ui.fellowshipType], ['fellowship', 'events'], '1225-80: 하단 탭 일정·교제(다른 탭에서) → 첫 서브탭 events');
      ok(doc.querySelector('.f-seg .seg-btn.active').getAttribute('data-ft') === 'events', '1225-80: 교제록 세그먼트 active = events');
      C.ui.fellowshipType = 'officer'; C.fellowship.render(doc.getElementById('app'));
      G80.navTab('fellowship');
      eq(C.ui.fellowshipType, 'events', '1225-80: 일정·교제 같은 아이콘 재클릭 → 첫 서브탭 events');
      ok(doc.querySelector('.f-seg .seg-btn.active').getAttribute('data-ft') === 'events', '1225-80: 일정·교제 재클릭 → 일정 활성');

      C.ui.tab = 'home'; C.ui.aView = 'stats'; C.saveRoute();
      G80.navTab('meeting');
      eq([C.ui.tab, C.ui.aView], ['meeting', 'check'], '1225-80: 하단 탭 출석부(다른 탭에서) → 첫 서브탭 check');
      ok(doc.querySelector('.a-seg .seg-btn.active').getAttribute('data-av') === 'check', '1225-80: 출석부 세그먼트 active = check');
      A80.setView('stats');
      ok(C.ui.aView === 'stats' && doc.querySelector('.a-seg .seg-btn.active').getAttribute('data-av') === 'stats', '1225-80: 준비 — 출석 통계 탭');
      G80.navTab('meeting');
      eq(C.ui.aView, 'check', '1225-80: 출석부 같은 아이콘 재클릭 → 첫 서브탭 check');
      ok(doc.querySelector('.a-seg .seg-btn.active').getAttribute('data-av') === 'check', '1225-80: 출석부 재클릭 → 출석체크 활성');

      C.ui.tab = 'home'; C.ui.accView = 'dues'; C.saveRoute();
      G80.navTab('accounting');
      eq([C.ui.tab, C.ui.accView], ['accounting', 'ledger'], '1225-80: 하단 탭 회계(다른 탭에서) → 첫 서브탭 ledger');
      ok(doc.querySelector('.acc-seg .seg-btn.active').getAttribute('data-accv') === 'ledger', '1225-80: 회계 세그먼트 active = ledger');
      Acc80.setView('dues');
      ok(C.ui.accView === 'dues' && doc.querySelector('.acc-seg .seg-btn.active').getAttribute('data-accv') === 'dues', '1225-80: 준비 — 회비 납입 현황 탭');
      G80.navTab('accounting');
      eq(C.ui.accView, 'ledger', '1225-80: 회계 같은 아이콘 재클릭 → 첫 서브탭 ledger');
      ok(doc.querySelector('.acc-seg .seg-btn.active').getAttribute('data-accv') === 'ledger', '1225-80: 회계 재클릭 → 수입·지출 장부 활성');

      C.ui.tab = 'home'; C.ui.adView = 'users'; C.saveRoute();
      G80.navTab('admin');
      eq([C.ui.tab, C.ui.adView], ['admin', 'me'], '1225-80: 하단 탭 관리(다른 탭에서) → 첫 서브탭 me');
      ok(doc.querySelector('.ad-seg .seg-btn.active').getAttribute('data-ad') === 'me', '1225-80: 관리 세그먼트 active = me');
      D80.setView('users');
      ok(C.ui.adView === 'users', '1225-80: 준비 — 회원 관리 탭');
      G80.navTab('admin');
      eq(C.ui.adView, 'me', '1225-80: 관리 같은 아이콘 재클릭 → 첫 서브탭 me');
      ok(doc.querySelector('.ad-seg .seg-btn.active').getAttribute('data-ad') === 'me', '1225-80: 관리 재클릭 → 내 정보 활성');

      /* (8) 같은 탭 재클릭 → 열린 모달·날짜 팝업 정리 + 상단 부드러운 스크롤 */
      calls80.length = 0;
      C.ui.tab = 'mission'; C.ui.mView = 'all'; M80.render(doc.getElementById('app'));
      C.modal('1225-80 테스트', '<div>x</div>');
      ok(!!doc.querySelector('#modalRoot .modal-box'), '1225-80: 준비 — 모달 열림');
      G80.navTab('mission');
      ok(!doc.querySelector('#modalRoot .modal-box') && C.ui.mView === 'mine', '1225-80: 같은 탭 재클릭 → 열린 모달 닫고 첫 서브탭');
      ok(calls80.some(c => c && c.top === 0 && c.behavior === 'smooth'), '1225-80: 하단 탭 클릭 → 상단 부드러운 스크롤(smooth)');
      calls80.length = 0;
      C.ui.tab = 'fellowship'; C.ui.fellowshipType = 'dept'; E80.day = { day: '2026-12-22', focusId: '' };
      G80.navTab('fellowship');
      ok(E80.day === null && C.ui.fellowshipType === 'events', '1225-80: 일정·교제 재클릭 → 열린 날짜 팝업 정리 + 일정 첫 서브탭');
      ok(calls80.some(c => c && c.top === 0 && c.behavior === 'smooth'), '1225-80: 같은 탭 재클릭도 상단 부드러운 스크롤');

      /* (9) 일정카드 하단 액션 버튼 1줄 컴팩트 구조 */
      const ev80 = { id: 'ev80_card', title: '신년 감사 예배', typeId: 'church', start: '2026-12-31', end: '', time: '10:00', place: '본당', note: '메모', author: '최성영', createdAt: 1, updatedAt: 2 };
      const card80 = E80.cardHtml(ev80, '2026-12-22', true);
      has(card80, 'ev-card-foot-row ev-card-foot-row-line', '1225-80: 카드 하단 행 1줄 클래스');
      has(card80, 'entry-acts ev-card-acts', '1225-80: 카드 액션 entry-acts 유지');
      ['evShare_ev80_card', 'evFellowshipBtn_ev80_card', 'evFellowshipPick_ev80_card', 'evEdit_ev80_card', 'evCopy_ev80_card', 'evDel_ev80_card'].forEach(id80 => {
        has(card80, 'id="' + id80 + '"', '1225-80: 카드 액션 버튼 id 유지 — ' + id80);
      });
      has(card80, '📤 공유', '1225-80: 카드 액션 — 공유 라벨');
      has(card80, '📖 교제록</button>', '1225-80: 카드 액션 — 교제록 등록 → 교제록 간결 라벨');
      has(card80, '🔗 선택</button>', '1225-80: 카드 액션 — 선택 간결 라벨');
      has(card80, '✏️ 수정</button>', '1225-80: 카드 액션 — 수정하기 → 수정 간결 라벨');
      has(card80, '📄 복사</button>', '1225-80: 카드 액션 — 복사 라벨');
      has(card80, 'aria-label="일정 삭제"', '1225-80: 카드 액션 — 🗑 삭제 접근성 라벨');
      ok(card80.indexOf('>수정하기<') < 0 && card80.indexOf('교제록 등록') < 0 && card80.indexOf('교제록 선택') < 0, '1225-80: 카드 액션 긴 라벨 잔존 없음');
      has(card80, 'data-eg-label="수정하기"', '1225-80: 수정 버튼 편집 잠금 라벨(data-eg-label)은 유지');
      has(card80, 'ev-del-btn', '1225-80: 삭제 버튼 전용 클래스(고정 폭)');

      /* 연결된 일정은 📝 교제록 하나 · 기본(non-compact) 라벨은 날짜 팝업용으로 유지 */
      const prevFel80 = C.data.together_fellowship;
      const felTest80 = Object.assign({}, prevFel80 || {}, { f80: { type: 'dept', date: '2026-12-22', title: '송년회', createdAt: 1 } });
      try {
        C.data.together_fellowship = felTest80;
        const linked80 = { id: 'ev80_linked', title: '송년회', typeId: 'together', start: '2026-12-22', end: '', fellowshipId: 'f80', author: '최성영', createdAt: 2 };
        const linkedBtn80 = E80.fellowshipBtnHtml(linked80, true, false, true);
        has(linkedBtn80, '📝 교제록</button>', '1225-80: 연결 일정 컴팩트 라벨 📝 교제록');
        ok(linkedBtn80.indexOf('evFellowshipPick') < 0, '1225-80: 연결 일정은 선택 버튼 없음');
        has(E80.fellowshipBtnHtml(linked80, true), '📝 교제록 열기', '1225-80: 기본(날짜 팝업) 라벨 📝 교제록 열기 유지');
        const unlinkedDefault80 = E80.fellowshipBtnHtml(ev80, true, true);
        has(unlinkedDefault80, '📖 교제록 등록', '1225-80: 날짜 팝업 라벨 📖 교제록 등록 유지');
        has(unlinkedDefault80, '📖 교제록 선택', '1225-80: 날짜 팝업 라벨 📖 교제록 선택 유지');
        const linkedCard80 = E80.cardHtml(linked80, '2026-12-22', true);
        has(linkedCard80, '📝 교제록</button>', '1225-80: 연결 일정카드 액션 — 📝 교제록');
        ok(linkedCard80.indexOf('evFellowshipPick_ev80_linked') < 0, '1225-80: 연결 일정카드 — 선택 버튼 없음(5개 버튼)');
      } finally { C.data.together_fellowship = prevFel80; }

      /* 렌더 결과 — 펼친 카드 액션 6개가 한 줄 행 안에 순서대로 */
      const prevEvs80 = C.data.together_events;
      try {
        C.data.together_events = Object.assign({}, prevEvs80 || {}, { ev80_card: ev80 });
        C.ui.tab = 'fellowship'; C.ui.fellowshipType = 'events';
        E80.state.q = ''; E80.state.typeIds = []; E80.state.typeId = 'all'; E80.state.cal = false; E80.open = { ev80_card: true };
        G80.render();
        const cardEl80 = doc.getElementById('ev-card-ev80_card');
        ok(!!cardEl80 && !!cardEl80.querySelector('.ev-card-foot-row-line .ev-card-acts'), '1225-80: 렌더된 카드 — 1줄 액션 행');
        const abtns80 = cardEl80 ? Array.from(cardEl80.querySelectorAll('.ev-card-acts .mini-btn')) : [];
        eq(abtns80.map(b => b.id), ['evShare_ev80_card', 'evFellowshipBtn_ev80_card', 'evFellowshipPick_ev80_card', 'evEdit_ev80_card', 'evCopy_ev80_card', 'evDel_ev80_card'], '1225-80: 렌더된 액션 버튼 6개 순서');
        eq(abtns80.map(b => b.textContent.trim()), ['📤 공유', '📖 교제록', '🔗 선택', '✏️ 수정', '📄 복사', '🗑'], '1225-80: 렌더된 액션 라벨(간결)');
      } finally { C.data.together_events = prevEvs80; }
    } finally {
      try { if (doc.querySelector('#modalRoot .modal-box')) C.closeModal(); } catch (e80b) {}
      win.scrollTo = prevScroll80;
      C.home.attFilter = prevHome80.attFilter; C.home.upOpen = prevHome80.upOpen;
      E80.state = prevState80; E80.open = prevOpen80; E80.day = null; E80.form = null;
      C.ui = prevUi80;
      if (hadSess80 === null) C.ssDel(C.SESSION_KEY); else C.markSessionAlive();
      try { if (C.saveRoute) C.saveRoute(); } catch (e80d) {}
      try { C.resetGuard(); } catch (e80e) {}
      try { win.history.replaceState(null, '', win.location.pathname); } catch (e80f) {}
      await flush(6); if (C._ignorePop) C._ignorePop = 0;
    }
    console.log('30.37 결과: ' + (pass - pass80Start) + ' 통과, ' + (fail - fail80Start) + ' 실패');
  }

  /* ============ 16. 1223-10: 0초 낙관적 반영·복사·창 6:9·장 표시·알림 딥링크·개인 알림 설정 ============ */
  console.log('16) 1223-10 개선 사항');
  await flush(16);
  if (C._ignorePop) C._ignorePop = 0;
  if (M.sheetKey) M.closeMission(true);
  await sleep(200); await flush(12); if (C._ignorePop) C._ignorePop = 0;
  const realFetchFn = win.fetch;

  // (1) 낙관적 즉시 반영 — 서버 80ms 지연 중에도 호출 직후(0ms) 로컬 상태·DOM이 바뀐다
  C.ui.tab = 'mission'; C.ui.mView = 'mine'; M.render(doc.getElementById('app'));
  M.mcDate = '2026-12-22'; M.mcMonth = '2026-12';
  M.openMission('mcheyne'); await flush(10);
  if (M.mcheyneState(ownerKey, '2026-12-22')[0]) { await M.toggleMcheyne('2026-12-22', 0); await flush(8); M.renderSheetBody(); }
  ok(M.mcheyneState(ownerKey, '2026-12-22')[0] === false, '준비: 2026-12-22 0번 구절 미체크');
  win.fetch = (u, opt) => {
    const m = (opt && opt.method) || 'GET';
    if (String(u).indexOf('firebaseio.com') >= 0 && m !== 'GET') {
      return new Promise((res, rej) => setTimeout(() => realFetchFn(u, opt).then(res, rej), 80));
    }
    return realFetchFn(u, opt);
  };
  const pOpt = M.mcToggle(0);
  ok(M.mcheyneState(ownerKey, '2026-12-22')[0] === true, '낙관적: mcToggle 호출 직후(0ms) 로컬 상태 true');
  C.flushRender();
  ok(doc.querySelector('.mc-read[data-idx="0"]').classList.contains('done'), '낙관적: 서버 응답 전 즉시 맥체인 줄 done 렌더');
  await pOpt; await flush(10);
  ok(fb.db.together_mission_mcheyne[ownerKey]['2026-12-22'][0] === true, '낙관적: 서버 응답 후 DB에도 true 저장');
  win.fetch = realFetchFn;

  // 실패 시 경로별 롤백 + 에러 토스트
  const failPath = 'together_mission_thanks/zz_test_fail_1223';
  win.fetch = (u, opt) => {
    if (String(u).indexOf('firebaseio.com') >= 0 && ((opt && opt.method) || 'GET') !== 'GET') {
      return new Promise((res) => setTimeout(() => res({ ok: false, status: 500, json: () => Promise.resolve({ error: 'test' }) }), 40));
    }
    return realFetchFn(u, opt);
  };
  const pFail = C.db.set(failPath, { userKey: ownerKey, date: '2026-12-22', text: '실패 테스트', createdAt: 1 });
  ok(!!(C.data.together_mission_thanks || {}).zz_test_fail_1223, '낙관적 실패 전: 즉시 로컬 반영');
  let failErr = null;
  try { await pFail; } catch (e) { failErr = e; }
  ok(!!failErr && failErr.code === 'DB_ERR', '낙관적 쓰기 실패 → rejected(DB_ERR)');
  ok(!(C.data.together_mission_thanks || {}).zz_test_fail_1223, '실패 롤백: 이전 상태로 경로 복원');
  has(doc.getElementById('toastRoot').textContent, '되돌렸습니다', '실패 롤백 → 에러 토스트');
  win.fetch = realFetchFn; C.hideBanner(); await flush(6);

  // 출석 체크도 0ms 즉시 반영
  win.fetch = (u, opt) => {
    const m = (opt && opt.method) || 'GET';
    if (String(u).indexOf('firebaseio.com') >= 0 && m !== 'GET') {
      return new Promise((res, rej) => setTimeout(() => realFetchFn(u, opt).then(res, rej), 80));
    }
    return realFetchFn(u, opt);
  };
  A.initState(); C.ui.tab = 'meeting'; C.ui.aView = 'check';
  A.state.checkDate = '2026-12-22'; A.state.checkSession = 'wed';
  A.render(doc.getElementById('app'));
  const attMid = A.rosterMembers()[0].id;
  const attTarget = A.attVal('2026-12-22', 'wed', attMid) === 'present' ? 'late' : 'present';
  const pAtt = A.mark(attMid, attTarget);
  ok(A.attVal('2026-12-22', 'wed', attMid) === attTarget, '낙관적: 출석 버튼 호출 직후(0ms) 로컬 상태 반영');
  C.flushRender();
  ok(doc.querySelector('.att-btn.' + attTarget + '[data-m="' + attMid + '"]').classList.contains('on'), '낙관적: 서버 응답 전 즉시 출석 버튼 on');
  await pAtt; await flush(10);
  win.fetch = realFetchFn;

  // (2) 구절 탭 복사 — (개역한글) 문구 없이 "책 장:절 본문"
  M.openMission('mcheyne'); await flush(10);
  if (B.isOpen()) B.close(true);
  B.openFromMcheyne('2026-12-22', 0); await flush(14);
  let copiedText = null;
  try { Object.defineProperty(win.navigator, 'clipboard', { value: { writeText: (t) => { copiedText = t; return Promise.resolve(); } }, configurable: true }); } catch (e) {}
  const vel = doc.querySelector('#bibleBody .bible-v');
  const vtxt = vel.querySelector('.bible-vtext').textContent.trim();
  await B.onVerseTap(vel); await flush(4);
  eq(copiedText, '역대하 26:1 ' + vtxt, '구절 탭 → 책 장:절 본문 형식으로 복사');
  ok(copiedText.indexOf('개역한글') < 0, '복사문에 (개역한글) 문구 없음');
  ok(vel.classList.contains('copied'), '구절 탭 → 복사 하이라이트(.copied)');
  has(doc.getElementById('toastRoot').textContent, '복사했어요: 역대하 26:1', '구절 복사 토스트');
  ok(B._copyFallback('x') === false || true, '복사 폴백 함수 존재');
  B.close(true); await flush(16); if (C._ignorePop) C._ignorePop = 0;

  // (3) 맥체인 장 표시 — 숫자 끝에 '장' (절 범위 구절은 그대로)
  eq(M.refLabel('요한복음 13'), '요한복음 13장', 'refLabel 요한복음 13 → 요한복음 13장');
  eq(M.refLabel('역대하 27-28'), '역대하 27–28장', 'refLabel 역대하 27-28 → 역대하 27–28장');
  eq(M.refLabel('시편 1-2'), '시편 1–2장', 'refLabel 시편 1-2 → 시편 1–2장');
  eq(M.refLabel('이사야 9:8-21, 10:1-4'), '이사야 9:8–21, 10:1–4', 'refLabel 절 범위 구절은 기존 절 표기 유지');
  eq(M.refLabel('스가랴 12, 13:1'), '스가랴 12장, 13:1', 'refLabel 혼합 장·절 → 스가랴 12장, 13:1');
  M.mcDate = '2026-12-22'; M.renderSheetBody();
  const mcFulls = Array.from(doc.querySelectorAll('.mc-read .mc-full')).map((e) => e.textContent);
  ok(mcFulls.indexOf('역대하 26장') >= 0 && mcFulls.indexOf('요한복음 12장') >= 0, '맥체인 목록 표시에 장 붙음(역대하 26장·요한복음 12장)');

  // (4) 대표 말씀 = 창세기 6:9 (로그인·홈·meta)
  Auth.renderGate('login');
  has(doc.getElementById('authGate').innerHTML, '<h1>동행부 <span class="verse-ref">창 6:9</span></h1>', '로그인: 동행부 옆 창 6:9');
  ok(doc.getElementById('authGate').innerHTML.indexOf('노아의 사적은') < 0 && doc.getElementById('authGate').innerHTML.indexOf('gate-motto') < 0, '로그인 긴 말씀 구절 제거');
  doc.getElementById('authGate').style.display = 'none';
  doc.getElementById('appShell').style.display = 'block';
  C.ui.tab = 'home'; C.app.render();
  has(doc.getElementById('app').innerHTML, '동행부 <span class="verse-ref">창 6:9</span>', '홈: 동행부 옆 창 6:9');
  ok(doc.getElementById('app').innerHTML.indexOf('노아의 사적은') < 0 && doc.getElementById('app').innerHTML.indexOf('지어져') < 0 && doc.getElementById('app').innerHTML.indexOf('heroVerse') < 0, '홈 긴 말씀 구절·기존 표어 제거');
  ok(doc.getElementById('app').innerHTML.indexOf('에베소서 2:22') < 0, '기존 엡 2:22 문구 제거');
  has(idxHtml, '동행부 <span class="verse-ref">창 6:9</span>', 'index.html 헤더: 동행부 옆 창 6:9');
  has(idxHtml, '창 6:9', 'index.html meta 대표 말씀 = 창 6:9');

  // (5) sw.js notificationclick — 범용 딥링크 + 열린 창 focus/postMessage
  const swCode = fs.readFileSync(path.join(ROOT, 'sw.js'), 'utf8');
  const swL = {};
  let swFocused = 0, swPosted = null, swOpened = null, swClosed = 0, swWait = null;
  const swClient = { url: 'https://example.test/TOGETHER/', postMessage: (m) => { swPosted = m; }, focus: () => { swFocused++; return Promise.resolve(); } };
  let swList = [];
  const swSelf = {
    addEventListener: (t, f) => { swL[t] = f; },
    location: { origin: 'https://example.test' },
    registration: { scope: 'https://example.test/TOGETHER/' },
    clients: { matchAll: () => Promise.resolve(swList), openWindow: (u) => { swOpened = u; return Promise.resolve(); } },
    skipWaiting: () => Promise.resolve(), claim: () => Promise.resolve()
  };
  new Function('self', 'caches', 'fetch', 'Response', 'URL', swCode)(swSelf, {}, () => Promise.resolve(), {}, win.URL);
  ok(typeof swL.notificationclick === 'function', 'sw.js notificationclick 핸들러 등록');
  swL.notificationclick({ notification: { data: { tab: 'mission', subtab: 'mine', open: 'prayer' }, close: () => { swClosed++; } }, waitUntil: (p) => { swWait = p; } });
  await swWait; await flush(4);
  eq(swOpened, 'https://example.test/TOGETHER/?tab=mission&subtab=mine&open=prayer', 'sw 알림 클릭 → 탭·팝업 딥링크 URL로 새 창');
  ok(swClosed === 1, 'sw 알림 클릭 → 알림 닫기');
  swList = [swClient]; swFocused = 0; swPosted = null; swOpened = null;
  swL.notificationclick({ notification: { data: { tab: 'meeting', date: '2026-12-23', session: 'wed' }, close: () => {} }, waitUntil: (p) => { swWait = p; } });
  await swWait; await flush(4);
  ok(swFocused === 1 && swPosted && swPosted.type === 'TG_NAVIGATE' && swPosted.data.tab === 'meeting' && swPosted.data.date === '2026-12-23' && swPosted.data.session === 'wed', 'sw 알림 클릭 → 열린 창 focus + TG_NAVIGATE postMessage');
  ok(swOpened === null, 'sw 열린 창 있으면 새 창 안 엶');
  has(swCode, 'together-v1223-22', 'sw.js CACHE 1223-22');

  // (6) 개인별 출석체크 알림 설정 — 기본값 수 19:00 · 토 18:30 · 일 10:30 · 저장
  eq(C.notifPrefs(ownerKey), { enabled: true, wed: { on: true, time: '19:00', label: '수요말씀' }, sat: { on: true, time: '18:30', label: '청년회교제' }, sun: { on: true, time: '10:30', label: '주일말씀' } }, 'notifPrefs 기본값(수 19:00·토 18:30·일 10:30)');
  C.ui.tab = 'admin'; C.ui.adView = 'me'; D.render(doc.getElementById('app'));
  ok(!!doc.getElementById('notifPrefsCard'), '관리 → 내 정보 출석체크 알림 설정 카드');
  eq([doc.getElementById('notif_wed_time').value, doc.getElementById('notif_sat_time').value, doc.getElementById('notif_sun_time').value], ['19:00', '18:30', '10:30'], '알림 시간 입력 기본값 19:00/18:30/10:30');
  has(doc.getElementById('notifPrefsCard').textContent, 'FCM', '알림 설정 안내(FCM 준비 후 발송) 문구');
  const setChk = (id, v) => { const el = doc.getElementById(id); if (el.type === 'checkbox') el.checked = !!v; else el.value = v; };
  setChk('notif_enabled', true); setChk('notif_wed_on', true); setChk('notif_wed_time', '19:30'); setChk('notif_sat_on', false); setChk('notif_sat_time', '18:00'); setChk('notif_sun_on', true); setChk('notif_sun_time', '10:00');
  const npSaved = await D.saveNotifPrefs(); await flush(10);
  ok(npSaved === true, '출석체크 알림 설정 저장');
  const npDb = fb.db.together_users[ownerKey].notifPrefs;
  eq([npDb.wed.time, npDb.sat.on, npDb.sun.time], ['19:30', false, '10:00'], 'notifPrefs 저장 값(수 19:30·토 끔·일 10:00)');
  eq([doc.getElementById('notif_wed_time').value, doc.getElementById('notif_sat_on').checked], ['19:30', false], '저장 후 입력칸도 저장 값 유지');
  eq(C.notifPrefs(ownerKey).wed.time, '19:30', 'C.notifPrefs가 저장 값 반영');

  // (7) 기도 알림 data → 미션 탭 기도 팝업 딥링크 · URL 쿼리/딥링크 실행
  let gotNotif = null;
  const OrigNotif = win.Notification;
  function FakeNotif(t, o) { gotNotif = { title: t, opts: o }; }
  FakeNotif.permission = 'granted';
  win.Notification = FakeNotif;
  const swDesc = Object.getOwnPropertyDescriptor(win.navigator, 'serviceWorker');
  try { Object.defineProperty(win.navigator, 'serviceWorker', { value: undefined, configurable: true }); } catch (e) {}
  const showed = M.showBrowserNotification('2026-12-22');
  ok(showed === true && gotNotif && gotNotif.opts && gotNotif.opts.data && gotNotif.opts.data.tab === 'mission' && gotNotif.opts.data.subtab === 'mine' && gotNotif.opts.data.open === 'prayer', '기도 완료 알림 data = 미션 탭 기도 팝업 딥링크');
  win.Notification = OrigNotif;
  if (swDesc) Object.defineProperty(win.navigator, 'serviceWorker', swDesc); else { try { delete win.navigator.serviceWorker; } catch (e) {} }

  if (M.sheetKey) M.closeMission(true);
  C.ui.tab = 'home'; C.app.render();
  win.history.replaceState(null, '', '/?tab=mission&open=prayer');
  eq(C.app.readQuery(), { tab: 'mission', open: 'prayer' }, 'URL 쿼리 딥링크 파싱 ?tab=mission&open=prayer');
  const dlOk = C.app.deepLink(C.app.readQuery()); await flush(10);
  ok(dlOk === true && C.ui.tab === 'mission' && C.ui.mView === 'mine' && M.sheetKey === 'prayer' && !!doc.getElementById('missionSheet'), '딥링크 ?tab=mission&open=prayer → 미션 탭 기도 10분 팝업 자동 열림');
  ok(win.location.search === '', '딥링크 처리 후 주소창 쿼리 정리');
  C.app.deepLink({ tab: 'meeting', date: '2026-12-23', session: 'wed' }); await flush(10);
  ok(C.ui.tab === 'meeting' && A.state.checkDate === '2026-12-23' && A.state.checkSession === 'wed' && C.ui.aView === 'check', '딥링크 ?tab=meeting&date=…&session=wed → 해당 날짜·모임 출석체크로 이동');
  if (C._ignorePop) C._ignorePop = 0;
  if (M.sheetKey) M.closeMission(true);
  try { C.closeModal(); } catch (e) {}
  C.ui.tab = 'home'; C.app.render();
  await flush(8); if (C._ignorePop) C._ignorePop = 0;

  // (8) 홈 출석 카드 간결화: 미니 필터 + 큰 퍼센트만 + 이번 주 출첵 3버튼 유지
  C.ui.tab = 'home'; C.app.render();
  {
    const hc = doc.getElementById('homeAttCard');
    ok(!!doc.getElementById('homeAttRate') && !doc.getElementById('homeAttSub'), '홈 출석 카드: 큰 출석률 퍼센트만(상세 줄 제거)');
    ok(!!hc && hc.textContent.indexOf('기록 모임') < 0 && hc.textContent.indexOf('장기결석') < 0 && hc.querySelectorAll('.card-sub').length === 0, '홈 출석 카드: 잡다한 부가 숫자·장기결석 상세·긴 부제 제거');
    ok(!!hc.querySelector('.home-att-btn[data-sf="all"]') && !!hc.querySelector('.home-att-btn[data-sf="wed"]') && !!hc.querySelector('.home-att-btn[data-sf="sat"]') && !!hc.querySelector('.home-att-btn[data-sf="sun"]'), '홈 출석 카드: 전체/수/토/일 미니 필터 유지');
    ok(!!doc.getElementById('homeAttQuick') && hc.querySelectorAll('.home-att-go').length === 3, '홈 출석 카드: 이번 주 출첵 바로가기 3버튼 유지');
    eq(doc.getElementById('homeAttRate').textContent, (A.compute(A.periodOf({ periodType: 'year', year: 2026, month: 1, quarter: 1, half: 1 }), 'all', A.members(false)).overall.rate || 0) + '%', '홈 출석 카드 큰 퍼센트 = 올해 전체 출석률');
  }

  // (9) 부서원 관리: 전화(tel:)·문자(sms:) 바로 연결 · 카톡 버튼 제거(1223-14)
  C.ui.tab = 'meeting'; C.ui.aView = 'check'; A.render(doc.getElementById('app'));
  {
    const pmKey = Object.keys(C.data.together_members)[0];
    const pmOld = C.clone(C.data.together_members[pmKey]);
    C.data.together_members[pmKey].phone = '010-1234-5678';
    C.data.together_members[pmKey].kakaoUrl = '';
    A.openMembers(); await flush(4);
    const rowC = doc.querySelector('#memberList .member-row[data-mid="' + pmKey + '"] .member-contact');
    ok(!!rowC, '부서원 행에 전화·문자 바로 연결 버튼');
    eq(rowC.querySelector('[data-contact="call"]').getAttribute('href'), 'tel:01012345678', '전화 버튼 → tel:숫자만');
    eq(rowC.querySelector('[data-contact="sms"]').getAttribute('href'), 'sms:01012345678', '문자 버튼 → sms:숫자만');
    ok(!rowC.querySelector('[data-contact="kakao"]') && rowC.querySelectorAll('.contact-btn').length === 2 && rowC.textContent.indexOf('카톡') < 0, '부서원 관리: 카톡 버튼 없음 — 전화·문자만');
    const noPhoneKey = Object.keys(C.data.together_members).find(k => k !== pmKey && !A.phoneDigits(C.data.together_members[k].phone));
    if (noPhoneKey) ok(!doc.querySelector('#memberList .member-row[data-mid="' + noPhoneKey + '"] .member-contact'), '번호 없는 부서원은 연결 버튼 생략');
    C.data.together_members[pmKey] = pmOld;
    try { C.closeModal(); } catch (e) {}
    await flush(4); if (C._ignorePop) C._ignorePop = 0;
  }

  // (10) 회계 PDF 인쇄 가로 꽉 참 CSS + XLS 표 형식 확인
  has(cssTxt, '@page { size: A4 landscape; margin: 8mm 10mm; }', '인쇄 @page A4 landscape 여백 8mm 10mm');
  has(cssTxt, '#appShell, .shell, main, .app-main, .page, .acc-page', '인쇄 폭 제한 해제 대상 컨테이너');
  ok(cssTxt.indexOf('width: 100% !important; max-width: none !important; min-width: 0 !important') >= 0, '인쇄 width 100%·max-width none·min-width 0 강제');
  has(cssTxt, 'width: 48px !important', '인쇄 날짜 열 48px 고정');
  has(cssTxt, '.ap-tbl { width: 100% !important; border-collapse: collapse; table-layout: fixed;', '인쇄 표 가로 100%·고정 레이아웃');

  // (11) 맥체인 줄: 본문 영역 탭 = 체크 토글 · 📖 말씀 버튼 = 개역한글 본문 팝업
  C.ui.tab = 'mission'; C.ui.mView = 'mine'; M.mcDate = '2026-12-22'; M.mcMonth = '2026-12';
  M.render(doc.getElementById('app')); M.openMission('mcheyne'); await flush(10);
  {
    const preMc = M.mcheyneState(ownerKey, '2026-12-22')[0];
    const row0 = doc.querySelector('.mc-read-row[data-idx="0"]');
    ok(!!row0.querySelector('.mc-chk-btn .mc-full') && !!row0.querySelector('.mc-read-btn'), '맥체인 줄: 텍스트 포함 체크 영역 + 📖 말씀 버튼 분리');
    ok(row0.querySelector('.mc-chk-btn').textContent.indexOf('역대하 26장') >= 0 && row0.querySelector('.mc-read-btn').textContent.indexOf('말씀') >= 0, '맥체인 줄: 구절 텍스트는 체크 버튼 안, 말씀 버튼은 오른쪽 분리');
    const chkHtml = row0.querySelector('.mc-chk-btn').getAttribute('onclick') || '';
    const openHtml = row0.querySelector('.mc-read-btn').getAttribute('onclick') || '';
    ok(chkHtml.indexOf('TG.missions.mcToggle(0)') >= 0, '본문 영역(체크박스+구절 텍스트) onclick = 읽음 체크 토글');
    ok(openHtml.indexOf('stopPropagation') >= 0 && openHtml.indexOf('TG.bible.openFromMcheyne') >= 0, '📖 말씀 버튼 onclick = stopPropagation + 본문 팝업 열기');
    await M.mcToggle(0); await flush(6);
    ok(M.mcheyneState(ownerKey, '2026-12-22')[0] === !preMc && !B.isOpen(), '줄 탭(토글) → 체크 토글 · 본문 팝업 안 열림');
    await M.mcToggle(0); await flush(6);
    ok(M.mcheyneState(ownerKey, '2026-12-22')[0] === preMc, '줄 다시 탭(토글) → 체크 원복');
    B.openFromMcheyne('2026-12-22', 0); await flush(12);
    ok(B.isOpen() && !!doc.getElementById('bibleViewer'), '📖 말씀 버튼 → 개역한글 본문 팝업 열림');
    ok(M.mcheyneState(ownerKey, '2026-12-22')[0] === preMc, '📖 말씀 버튼 → 체크 상태 유지(토글 안 됨)');
    B.close(true); await flush(16); if (C._ignorePop) C._ignorePop = 0;
    M.closeMission(true); await sleep(200); await flush(12); if (C._ignorePop) C._ignorePop = 0;
  }


  /* ============ 17. 1223-11: 개근상 연별·개인 출석 달력·날짜 수정·햅틱·교제록 접힘·조각말씀·회계 PDF ============ */
  console.log('17) 1223-11 개선 사항');
  {
    // (1) 데이터 재구성: 부서원 4명(장기결석 1명 제외) · 2026년 1분기+4분기 출석
    await C.db.set('together_members', {
      m1: { name: '김출석', gender: 'b', order: 1, active: true, createdAt: 1 },
      m2: { name: '이지각', gender: 's', order: 2, active: true, createdAt: 2 },
      m3: { name: '박결석', gender: 'b', order: 3, active: true, createdAt: 3 },
      m4: { name: '위장결', gender: 'b', order: 4, active: true, longAbsent: true, createdAt: 4 }
    });
    const ATT = {
      '2026-01-07': { wed: { m1: true, m2: true, m3: true, m4: true } },
      '2026-03-04': { wed: { m1: true, m2: 'late', m3: true, m4: true, _reasons: { m2: '야근' } } },
      '2026-03-07': { sat: { m1: true, m2: true, m3: 'absent', m4: true } },
      '2026-03-08': { sun: { m1: true, m2: true, m3: true, m4: true } },
      '2026-12-05': { sat: { m1: true, m2: true, m3: true, m4: true } },
      '2026-12-06': { sun: { m1: true, m2: true, m3: true, m4: true } },
      '2026-12-09': { wed: { m1: true, m2: true, m3: 'late', m4: true } },
      '2026-12-12': { sat: { m1: true, m2: 'late', m3: true, m4: true, _reasons: { m2: '야근' } } },
      '2026-12-13': { sun: { m1: true, m2: true, m3: 'absent', m4: true } },
      '2026-12-16': { wed: { m1: true, m2: 'absent', m3: true, m4: true } },
      '2026-12-19': { sat: { m1: true, m2: true, m3: 'absent', m4: true } },
      '2026-12-20': { sun: { m1: true, m2: true, m3: 'absent', m4: true } }
    };
    await C.db.set('together_attendance', ATT);
    await flush(8);
    Auth.logout(); await Auth.login('choe', '5678', true);

    // 개근상 연별/분기별
    const awY = A.awardsYear(2026);
    eq([awY.mode, awY.from, awY.to, awY.counts.wed, awY.counts.sat, awY.counts.sun, awY.counts.all], ['year', '2026-01-01', '2026-12-31', 4, 4, 4, 12], '연별 개근상: 2026년 전체 12모임(수4·토4·일4)');
    eq(awY.memberCount, 3, '연별 개근상: 장기결석 1명 제외 3명 기준');
    eq(awY.winners.all.map(x => x.id), ['m1'], '연별 전체 개근 = 김출석(12모임 모두 출석) · 이지각 지각 2회 제외');
    eq(awY.winners.sun.map(x => x.id), ['m1', 'm2'], '연별 주일 개근 = 김출석·이지각 (박결석 결석·장기결석 제외)');
    eq(awY.winners.wed.map(x => x.id), ['m1'], '연별 수요 개근 = 김출석');
    const awQ1 = A.awards(2026, 1);
    eq([awQ1.counts.all, awQ1.winners.all.map(x => x.id)], [4, ['m1']], '1분기 개근상 = 4모임 · 전체 개근 김출석');
    eq(awQ1.winners.sun.map(x => x.id), ['m1', 'm2', 'm3'], '1분기 주일 개근 = 3명 (연별과 구분됨)');
    const aw25 = A.awardsYear(2025);
    eq([aw25.counts.all, aw25.winners.all], [0, null], '기록 없는 연도 → 기록 0·당첨 null');
    ok(!awY.winners.all.some(x => x.name === '위장결'), '연별 개근상에 장기결석자 제외');

    A.state.stats = { periodType: 'quarter', year: 2026, quarter: 4, month: 12, half: 2, session: 'all', search: '' };
    A.state.award = { year: 2026, quarter: 4, mode: 'quarter' };
    C.ui.tab = 'meeting'; C.ui.aView = 'stats';
    A.render(doc.getElementById('app'));
    has(doc.getElementById('awardCard').innerHTML, 'data-am="year"', '개근상 카드: 연별 토글 버튼');
    has(doc.getElementById('awardCard').innerHTML, 'data-am="quarter"', '개근상 카드: 분기별 토글 버튼');
    eq(doc.querySelector('#awardCard .card-title').textContent, '🏆 분기별', '기본 분기별 개근상 제목은 🏆 분기별');
    ok(doc.getElementById('awardCard').getAttribute('aria-label') === '분기별 개근상', '개근상 뜻은 aria-label로 유지');
    A.setAwardMode('year');
    const awHtmlY = doc.getElementById('awardCard');
    eq(awHtmlY.querySelector('.card-title').textContent, '🏆 연간', '연별 토글 → 🏆 연간 제목');
    ok(awHtmlY.getAttribute('aria-label') === '연간 개근상', '연간 개근상 aria-label 유지');
    has(awHtmlY.textContent, '2026년 연간 (2026-01-01 ~ 2026-12-31)', '연별 기간 표시');
    ok(!awHtmlY.querySelector('[data-aq]'), '연별 모드: 분기 칩 숨김');
    eq(Array.from(awHtmlY.querySelectorAll('.award-badge')).map(e => e.textContent.trim()), ['🏆 김출석b', '🏆 김출석b', '🏆 김출석b', '🏆 이지각s', '🏆 김출석b'], '연별 모드 배지: 전체·수·토 김출석b 4관왕 + 주일 이지각s (지각자 전체 제외)');
    A.setAward('year', 2025);
    has(doc.getElementById('awardCard').textContent, '아직 기록이 없습니다', '연별 기록 0건 → 아직 기록이 없습니다');
    A.setAward('year', 2026); A.setAwardMode('quarter');

    // (2) 개인 출석 달력 · 필터 · 월 이동 (1223-14: 기본 연간 → 월별 전환 후 1223-11 월별 달력 검증)
    A.openMemberDetail('m2');
    ok(!!doc.getElementById('attDetailBody') && !!doc.getElementById('attYearGrid') && !doc.getElementById('attCalGrid'), '개인 출석 상세: 기본 연간 달력 표시');
    eq(Array.from(doc.querySelectorAll('#attCalFilter .seg-btn')).map(b => b.getAttribute('data-df')), ['all', 'wed', 'sat', 'sun'], '달력 필터: 전체·수·토·일');
    eq(Array.from(doc.querySelectorAll('#attCalFilter .seg-btn')).map(b => b.textContent), ['전체', '수', '토', '일'], '달력 필터 라벨');
    A.detailSetMode('month');
    has(doc.getElementById('attCalLabel').textContent, '2026년 12월', '달력 초기 월 = 2026년 12월');
    const cell = (d) => doc.querySelector('#attCalGrid .att-cal-day[data-date="' + d + '"]');
    eq(cell('2026-12-12').querySelectorAll('.att-cal-mark').length, 1, '12/12 토요일 셀: 기록 1개');
    ok(cell('2026-12-12').querySelector('.att-cal-mark.late'), '12/12 이지각 지각 = 주황 △');
    has(cell('2026-12-12').textContent, '△', '지각 배지 기호 △');
    ok(cell('2026-12-19').querySelector('.att-cal-mark.present'), '12/19 출석 = 초록 ○');
    ok(cell('2026-12-16').querySelector('.att-cal-mark.absent'), '12/16 결석 = 빨강 ✕');
    has(cell('2026-12-16').textContent, '✕', '결석 배지 기호 ✕');
    A.detailSetFilter('sat');
    ok(cell('2026-12-16').querySelectorAll('.att-cal-mark').length === 0 && cell('2026-12-12').querySelectorAll('.att-cal-mark').length === 1, '토 필터: 토요일 기록만 표시');
    A.detailSetFilter('wed');
    ok(cell('2026-12-16').querySelectorAll('.att-cal-mark').length === 1 && cell('2026-12-12').querySelectorAll('.att-cal-mark').length === 0, '수 필터: 수요일 기록만 표시');
    A.detailSetFilter('sun');
    ok(cell('2026-12-20').querySelectorAll('.att-cal-mark').length === 1 && cell('2026-12-19').querySelectorAll('.att-cal-mark').length === 0, '일 필터: 주일 기록만 표시');
    A.detailSetFilter('all');
    A.detailMoveMonth(-1);
    has(doc.getElementById('attCalLabel').textContent, '2026년 11월', '◀ 이전 달 → 2026년 11월');
    A.detailMoveMonth(-1); A.detailMoveMonth(-1);
    has(doc.getElementById('attCalLabel').textContent, '2026년 9월', '연도 경계 넘어 9월');
    A.detailMoveMonth(3);
    has(doc.getElementById('attCalLabel').textContent, '2026년 12월', '▶ 다음 달 복귀');
    has(doc.getElementById('attDetailHist').textContent, '야근', '하단 지각·결석 사유 이력 유지');

    // (3) 날짜 칸 탭 → 확인·수정 팝업(두 번째 레이어) + 0ms 즉시 저장 + 삭제 + 사유 + popstate
    A.openDayEdit('2026-12-12');
    ok(!!doc.getElementById('attDayEdit') && !!doc.getElementById('attDayBody'), '날짜 탭 → 날짜 확인·수정 팝업 열림');
    ok(C.topLayer() && C.topLayer().id === 'att:day' && win.history.state && win.history.state.tgModal === 'att:day', '수정 팝업 = 두 번째 레이어(att:day) history push');
    has(doc.getElementById('attDayBody').textContent, '청년회교제', '토요일 자동 매칭 = 청년회교제');
    eq(doc.getElementById('attDayStatusPill').textContent, '지각', '현재 상태 = 지각');
    ok(!!doc.getElementById('attDayReason') && doc.getElementById('attDayReason').value === '야근', '지각 사유 입력칸(야근)');
    ok(Array.from(doc.querySelectorAll('#attDayBtns .att-btn')).map(b => b.getAttribute('data-dstatus')).join(',') === 'present,late,absent,none', '수정 버튼: 출석/지각/결석/미체크(삭제)');
    const pSync = A.daySetStatus('present');
    eq(doc.getElementById('attDayStatusPill').textContent, '출석', '상태 변경 → 서버 응답 전 0ms 낙관적 반영');
    await pSync; await flush(8);
    eq(A.attVal('2026-12-12', 'sat', 'm2'), 'present', '출석 저장 → attVal present');
    eq(A.attReason('2026-12-12', 'sat', 'm2'), '', '출석 변경 → 사유 자동 삭제');
    ok(cell('2026-12-12').querySelector('.att-cal-mark.present'), '저장 직후 달력 셀 즉시 ○로 갱신');
    await A.daySetStatus('late'); await flush(8);
    ok(!!doc.getElementById('attDayReason'), '지각 선택 → 사유 입력칸 표시');
    eq(A.attVal('2026-12-12', 'sat', 'm2'), 'late', '지각 저장');
    await A.daySaveReason('교통 지연'); await flush(8);
    eq(A.attReason('2026-12-12', 'sat', 'm2'), '교통 지연', '수정 팝업 사유 저장');
    has(doc.getElementById('attDetailHist').textContent, '교통 지연', '사유 저장 → 이력 즉시 갱신');
    await A.daySetStatus('absent'); await flush(8);
    eq(doc.getElementById('attDayStatusPill').textContent, '결석', '결석 저장 → 배지 ✕');
    eq(A.attVal('2026-12-12', 'sat', 'm2'), 'absent', '결석 값 저장');
    await A.daySetStatus('none'); await flush(8);
    eq(A.attVal('2026-12-12', 'sat', 'm2'), null, '미체크(삭제) → 상태 제거');
    eq(A.attReason('2026-12-12', 'sat', 'm2'), '', '미체크(삭제) → 사유도 제거');
    eq(doc.getElementById('attDayStatusPill').textContent, '미체크', '미체크 상태 표시');
    ok(cell('2026-12-12').querySelector('.att-cal-mark.none'), '미체크 → 달력 셀 – 표시');
    // 같은 날짜 다른 모임이 둘일 때 칩 선택
    await C.db.set('together_attendance/2026-12-12/sun', { m1: true, m2: true });
    A.refreshDetail();
    A.openDayEdit('2026-12-12'); // 이미 열려 있음 → 같은 레이어 내용만 교체
    A.closeDayEdit(); await flush(14); await new Promise(r => setTimeout(r, 25)); if (C._ignorePop) C._ignorePop = 0;
    A.detailSetFilter('all');
    A.openDayEdit('2026-12-12');
    ok(doc.querySelectorAll('#attDaySessions .chip').length === 2, '여러 모임 기록 → 모임 선택 칩 2개(토·일)');
    A.dayPickSession('sun'); await flush(4);
    ok(doc.querySelector('#attDaySessions .chip[data-dsess="sun"]').classList.contains('active'), '모임 칩 탭 → 주일말씀 전환');
    // 뒤로가기(popstate) → 수정 팝업만 닫히고 달력(모달) 유지
    win.history.back(); await flush(20); await new Promise(r => setTimeout(r, 30));
    if (C._ignorePop) C._ignorePop = 0;
    ok(!doc.getElementById('attDayEdit') && !A.detail.day, '뒤로가기 → 수정 팝업만 닫힘');
    ok(!!doc.getElementById('attDetailBody') && !!doc.getElementById('attCalGrid') && C.topLayer() && C.topLayer().id === 'modal', '뒤로가기 후 개인 달력 모달 유지');
    // 전체 출석체크로 열기
    A.openDayEdit('2026-12-19'); await flush(4);
    A.openDayInCheck(); await flush(12);
    eq([A.state.checkDate, A.state.checkSession, C.ui.aView], ['2026-12-19', 'sat', 'check'], '전체 출석체크로 열기 → 해당 날짜·모임 출석체크 이동');
    if (C._ignorePop) C._ignorePop = 0;
    // 모임 없는 날(월/화/금)
    C.ui.aView = 'stats'; A.render(doc.getElementById('app'));
    A.openMemberDetail('m2'); A.openDayEdit('2026-12-21');
    has(doc.getElementById('attDayBody').textContent, '모임이 없습니다', '모임 없는 날 → 안내');
    A.closeDayEdit(); C.closeModal(); await flush(8);
    if (C._ignorePop) C._ignorePop = 0;

    // (4) 일반 부서원(member): 열람 전용 · 수정 차단
    Auth.logout(); await Auth.login('park', 'zzzz', true);
    C.ui.tab = 'meeting'; C.ui.aView = 'stats'; A.state.stats = { periodType: 'quarter', year: 2026, quarter: 4, month: 12, half: 2, session: 'all', search: '' };
    A.render(doc.getElementById('app'));
    A.openMemberDetail('m2'); A.openDayEdit('2026-12-19'); await flush(4);
    ok(!doc.getElementById('attDayBtns') && !doc.getElementById('attDayReason'), '부서원: 출석 수정 버튼·사유 입력칸 없음(열람 전용)');
    has(doc.getElementById('attDayBody').textContent, '출석 수정은 임원 이상만', '부서원: 수정 권한 안내');
    const beforeM = A.attVal('2026-12-19', 'sat', 'm2');
    await A.daySetStatus('absent'); await flush(6);
    eq(A.attVal('2026-12-19', 'sat', 'm2'), beforeM, '부서원: 상태 수정 직접 호출 차단');
    const reasonDenied = await A.daySaveReason('테스트');
    eq(reasonDenied, false, '부서원: 사유 저장 직접 호출 차단');
    A.closeDayEdit(); C.closeModal(); await flush(8);
    if (C._ignorePop) C._ignorePop = 0;
    Auth.logout(); await Auth.login('choe', '5678', true);
    await C.db.set('together_attendance/2026-12-12', { sat: { m1: true, m2: 'late', m3: true, m4: true, _reasons: { m2: '야근' } } });

    // (5) 전역 tap 햅틱: click이 아닌 pointerdown 즉시(8ms 1틱) + 150ms dedup + 드래그 손잡이 제외
    let hc2 = [];
    Object.defineProperty(win.navigator, 'vibrate', { value: function (p) { hc2.push(p); return true; }, configurable: true });
    C._tapHapticAt = 0;
    const bTest = doc.createElement('button'); bTest.type = 'button'; bTest.textContent = '햅틱';
    doc.getElementById('app').appendChild(bTest);
    bTest.dispatchEvent(new win.Event('pointerdown', { bubbles: true }));
    eq(JSON.stringify(hc2), JSON.stringify([8]), 'pointerdown 즉시 navigator.vibrate(8)');
    bTest.dispatchEvent(new win.Event('pointerdown', { bubbles: true }));
    eq(hc2.length, 1, '150ms 내 중복 pointerdown → 진동 1회만(dedup)');
    C._tapHapticAt = Date.now() - 200;
    bTest.dispatchEvent(new win.Event('pointerdown', { bubbles: true }));
    eq(hc2.length, 2, '150ms 지난 뒤 pointerdown → 다시 진동');
    C._tapHapticAt = 0;
    bTest.dispatchEvent(new win.Event('click', { bubbles: true }));
    eq(hc2.length, 2, '전역 click tap 리스너 제거 → click으로는 진동 없음');
    const dragH = doc.createElement('span'); dragH.className = 'drag-handle'; dragH.textContent = '≡';
    doc.getElementById('app').appendChild(dragH);
    C._tapHapticAt = Date.now() - 200;
    dragH.dispatchEvent(new win.Event('pointerdown', { bubbles: true }));
    eq(hc2.length, 2, '드래그 손잡이(.drag-handle) pointerdown → 햅틱 예외');
    bTest.remove(); dragH.remove();

    // (6) 교제록 기본 접힘 카드
    await C.db.post('together_fellowship', { type: 'dept', date: '2026-12-19', title: '접힘 테스트 교제', people: ['김출석'], body: '숨겨진 본문', author: '최성영', createdAt: 1 });
    await flush(8);
    F.open = {};
    C.ui.tab = 'fellowship'; C.ui.fellowshipType = 'dept'; F.render(doc.getElementById('app'));
    const fcard = Array.from(doc.querySelectorAll('#fList_dept .fcard')).find(c => c.textContent.indexOf('접힘 테스트 교제') >= 0);
    ok(!!fcard && fcard.classList.contains('collapsed'), '교제록 카드 기본 접힘(collapsed)');
    has(fcard.querySelector('.fcard-sum').textContent, '접힘 테스트 교제', '접힘 상태: 제목 표시');
    has(fcard.querySelector('.fcard-sum').textContent, '2026년 12월 19일', '접힘 상태: 날짜 표시');
    has(fcard.querySelector('.fcard-sum').textContent, '최성영', '접힘 상태: 작성자 표시');
    has(fcard.querySelector('.fcard-sum').textContent, '▾', '접힘 상태: ▾ 표시');
    ok(fcard.querySelector('.fcard-detail').hidden === true, '접힘 상태: 본문·참석자·수정/삭제 숨김(hidden)');
    F.toggleCard(fcard.querySelector('.fcard-sum'));
    ok(fcard.classList.contains('open') && fcard.querySelector('.fcard-detail').hidden === false, '카드 탭 → 펼침');
    has(fcard.querySelector('.fcard-sum').textContent, '▴', '펼침 상태: ▴ 표시');
    F.open = {}; F.render(doc.getElementById('app'));
    const fcard2 = Array.from(doc.querySelectorAll('#fList_dept .fcard')).find(c => c.textContent.indexOf('접힘 테스트 교제') >= 0);
    F.toggleCard(fcard2.querySelector('.fcard-sum'));
    F.toggleCard(fcard2.querySelector('.fcard-sum'));
    ok(fcard2.classList.contains('collapsed') && fcard2.querySelector('.fcard-detail').hidden === true && !F.isCardOpen(fcard2.getAttribute('data-id')), '다시 탭 → 접힘 복귀');
    F.toggleCardById(fcard2.getAttribute('data-id'));
    ok(fcard2.classList.contains('open'), 'toggleCardById → 펼침');

    // (7) 조각말씀 모아보기: 링크 위 → 묵상 내용 아래 + 큰 글씨
    await C.db.post('together_mission_piece', { userKey: ownerKey, date: '2026-12-22', text: '묵상 내용입니다', link: 'https://example.com/piece11', linkTitle: '조각말씀 링크 제목', createdAt: Date.now() });
    await flush(6);
    const pieceListH = M.allListItemsHtml('piece');
    const idxLink11 = pieceListH.indexOf('🔗 조각말씀 링크 제목');
    const idxBody11 = pieceListH.indexOf('묵상 내용입니다');
    ok(idxLink11 > 0 && idxBody11 > 0 && idxLink11 < idxBody11, '조각말씀 모아보기: 링크가 묵상 내용보다 위');
    has(pieceListH, 'entry-link-row', '조각말씀 링크 행');
    has(pieceListH, 'piece-body', '조각말씀 묵상 본문 클래스');
    const sheetPieceH = M.sheetPieceHtml();
    ok(sheetPieceH.indexOf('id="pieceLink"') < sheetPieceH.indexOf('id="pieceText"'), '조각말씀 입력 폼: 링크가 묵상 입력칸보다 위');
    has(cssTxt, '.entry-body.piece-body { font-size: 15.5px; line-height: 1.65;', '조각말씀 묵상 본문 큰 글씨(15.5px·1.65 CSS)');

    // (8) 회계 30줄 이상: XLS FitToPage + PDF 미리보기·인쇄 자동 1페이지 스케일
    const many = {};
    for (let i = 1; i <= 35; i++) many['p' + i] = { type: 'income', date: '2026-12-' + String((i % 28) + 1).padStart(2, '0'), title: '수입 항목 ' + i, amount: 1000 * i, memo: '', createdAt: i };
    for (let j = 1; j <= 3; j++) many['e' + j] = { type: 'expense', date: '2026-12-1' + j, title: '지출 항목 ' + j, amount: 5000, memo: '', createdAt: 100 + j };
    await C.db.set('together_accounting', many); await flush(8);
    Acc.state.month = '2026-12'; C.ui.tab = 'accounting'; Acc.render(doc.getElementById('app'));
    const sc35 = Acc.printScaleFor(35);
    ok(sc35 < 1 && sc35 >= 0.3, '내역 35줄 → 자동 스케일 1 미만(' + sc35 + ')');
    const pa35 = doc.getElementById('accPrintArea');
    ok(pa35.getAttribute('data-scale') === String(sc35) && pa35.innerHTML.indexOf('scale(' + sc35 + ')') >= 0, '인쇄 영역 35줄 스케일 적용(' + sc35 + ')');
    Acc.openPdfPreview();
    ok(!!doc.getElementById('accPdfPreview') && !!doc.getElementById('accPdfPaper'), '내역 많아도 PDF 미리보기 모달 유지');
    ok(Acc.preview.scale <= sc35 + 0.001 && Acc.preview.scale >= 0.3, '미리보기도 같은 스케일 이하로 1페이지 맞춤(' + Acc.preview.scale + ')');
    Acc.togglePdfRotate();
    ok(doc.getElementById('accPdfPreview').classList.contains('rotated'), '가로 회전 보기 → rotated');
    C.closeModal(); await flush(6);
    if (C._ignorePop) C._ignorePop = 0;
    const xlsMany = Acc.xls('2026-12');
    has(xlsMany, '<x:FitWidth>1</x:FitWidth><x:FitHeight>1</x:FitHeight>', 'XLS 35줄도 1×1 페이지 맞춤');
    has(xlsMany, '>12/05<', 'XLS 날짜 MM/DD 표기');
  }

  /* ============ 18. 1223-14: 햅틱 1회 보장 · 개인 출석 연간 달력 ============ */
  console.log('18) 1223-14 햅틱 1회 · 연간 달력');
  {
    // (1) 한 번 누르면 딱 1번: pointerdown tap 뒤 120ms 뒤 click 핸들러가 C.haptic('success')를 불러도 총 1회 진동
    //     비동기 오류(error)·기도 10분 완료 알람(alarm)은 700ms 창 안이어도 정상 진동
    let hv = [];
    Object.defineProperty(win.navigator, 'vibrate', { value: function (p) { hv.push(p); return true; }, configurable: true });
    C._tapHapticAt = 0; C._lastTouchHapticAt = 0;
    const hb = doc.createElement('button'); hb.type = 'button'; hb.textContent = '한번만';
    doc.getElementById('app').appendChild(hb);
    hb.dispatchEvent(new win.Event('pointerdown', { bubbles: true }));
    await new Promise(r => setTimeout(r, 120));
    C.haptic('success');
    C.haptic('toggle');
    const afterDup = hv.length;
    C.haptic('error');
    C.haptic('alarm');
    const afterAsync = hv.length;
    C._lastTouchHapticAt = Date.now() - (C.HAPTIC_DEDUP_MS + 10);
    C.haptic('success');
    ok(afterDup === 1 && JSON.stringify(hv[0]) === '8' && afterAsync === 3 && JSON.stringify(hv[1]) === JSON.stringify([30, 40, 30]) && JSON.stringify(hv[2]) === JSON.stringify([600, 150, 600, 150, 800, 200, 600, 150, 800]) && hv.length === 4 && JSON.stringify(hv[3]) === JSON.stringify([18, 30, 22]),
      '햅틱: pointerdown 뒤 120ms click success/toggle → 총 1회만(중복 무시) · error/alarm은 예외 · 700ms 지나면 다시 울림',
      afterDup + '/' + afterAsync + '/' + hv.length + ' ' + JSON.stringify(hv));
    hb.remove();

    // (2) 개인 출석 연간 달력: 기본 '연간', 1~12월 · 해당 날짜(모임 요일+기록일)만 · 상태 배지 · 필터 · 해 이동 · 칩 탭 수정 팝업 · 월별 전환
    await C.db.set('together_members', {
      m1: { name: '김출석', gender: 'b', order: 1, active: true, createdAt: 1 },
      m2: { name: '이지각', gender: 's', order: 2, active: true, createdAt: 2 },
      m3: { name: '박결석', gender: 'b', order: 3, active: true, createdAt: 3 }
    });
    await C.db.set('together_attendance', {
      '2026-01-07': { wed: { m1: true, m2: true, m3: true } },
      '2026-03-04': { wed: { m1: true, m2: 'late', m3: true, _reasons: { m2: '야근' } } },
      '2026-03-07': { sat: { m1: true, m2: true, m3: 'absent' } },
      '2026-03-08': { sun: { m1: true, m2: true, m3: true } },
      '2026-12-09': { wed: { m1: true, m2: true, m3: 'late' } },
      '2026-12-12': { sat: { m1: true, m2: 'late', m3: true, _reasons: { m2: '야근' } }, sun: { m1: true, m2: true } },
      '2026-12-16': { wed: { m1: true, m2: 'absent', m3: true } },
      '2026-12-19': { sat: { m1: true, m2: true, m3: 'absent' } },
      '2026-12-20': { sun: { m1: true, m2: true, m3: 'absent' } }
    });
    await flush(8);
    Auth.logout(); await Auth.login('choe', '5678', true);
    A.state.stats = { periodType: 'quarter', year: 2026, quarter: 4, month: 12, half: 2, session: 'all', search: '' };
    C.ui.tab = 'meeting'; C.ui.aView = 'stats'; A.render(doc.getElementById('app'));
    A.openMemberDetail('m2');
    const yChip = (d) => doc.querySelector('#attYearGrid .att-y-chip[data-date="' + d + '"]');
    const modeBtns = Array.from(doc.querySelectorAll('#attCalModeSeg .seg-btn')).map(b => [b.getAttribute('data-dm'), b.textContent, b.classList.contains('active')]);
    const yearInit = {
      months: doc.querySelectorAll('#attYearGrid .att-y-month').length,
      label: doc.getElementById('attCalLabel').textContent,
      noGrid: !doc.getElementById('attCalGrid'),
      filler: !!doc.querySelector('#attYearGrid [data-date="2026-01-05"]'),
      firstWedNone: yChip('2026-01-14') && yChip('2026-01-14').classList.contains('st-none') && yChip('2026-01-14').textContent.indexOf('–') >= 0,
      mar4: yChip('2026-03-04') && !!yChip('2026-03-04').querySelector('.att-cal-mark.late') && yChip('2026-03-04').textContent.indexOf('△') >= 0 && yChip('2026-03-04').classList.contains('st-late'),
      dec16: yChip('2026-12-16') && !!yChip('2026-12-16').querySelector('.att-cal-mark.absent') && yChip('2026-12-16').textContent.indexOf('✕') >= 0,
      dec19: yChip('2026-12-19') && !!yChip('2026-12-19').querySelector('.att-cal-mark.present') && yChip('2026-12-19').textContent.indexOf('○') >= 0,
      dec12multi: yChip('2026-12-12') && yChip('2026-12-12').querySelectorAll('.att-cal-mark').length === 2
    };
    A.detailSetFilter('wed');
    const wedInfo = { dec16: !!yChip('2026-12-16'), mar4: !!yChip('2026-03-04'), dec12: !!yChip('2026-12-12'), mar7: !!yChip('2026-03-07') };
    A.detailSetFilter('all');
    A.detailMoveYear(1);
    const nextYear = doc.getElementById('attCalLabel').textContent;
    A.detailMoveYear(-1);
    const backYear = doc.getElementById('attCalLabel').textContent;
    A.openDayEdit('2026-12-12');
    const chipEdit = !!doc.getElementById('attDayEdit') && doc.getElementById('attDayStatusPill').textContent === '지각';
    A.closeDayEdit();
    if (C._ignorePop) C._ignorePop = 0;
    A.detailSetMode('month');
    const monthView = !!doc.getElementById('attCalGrid') && !doc.getElementById('attYearGrid') && doc.getElementById('attCalLabel').textContent.indexOf('2026년 12월') >= 0;
    A.detailSetMode('year');
    const yearBack = !!doc.getElementById('attYearGrid') && !doc.getElementById('attCalGrid');
    C.closeModal(); await flush(8); if (C._ignorePop) C._ignorePop = 0;
    ok(JSON.stringify(modeBtns) === JSON.stringify([['year', '연간', true], ['month', '월별', false]]) && yearInit.months === 12 && yearInit.label.indexOf('2026년') >= 0 && yearInit.noGrid && !yearInit.filler && yearInit.firstWedNone && yearInit.mar4 && yearInit.dec16 && yearInit.dec19 && yearInit.dec12multi && wedInfo.dec16 && wedInfo.mar4 && !wedInfo.dec12 && !wedInfo.mar7 && nextYear.indexOf('2027년') >= 0 && backYear.indexOf('2026년') >= 0 && chipEdit && monthView && yearBack,
      '연간 달력: 기본 연간·1~12월·해당 날짜만(모임 요일+기록일)·상태 배지(○△✕–)·수 필터·해 이동·칩 탭 수정 팝업·월별 전환');
  }

  /* ============ 19. 1223-14 추가: 최근 접속일 표시 · 15분 중복 기록 생략 ============ */
  console.log('19) 1223-14 최근 접속일');
  {
    // (1) 표시 포맷: 오늘 HH:MM · 같은 해 M/D · 다른 해 YYYY.M.D · 기록 없음
    const nowD = new Date();
    const y4 = nowD.getFullYear(), mo1 = nowD.getMonth() + 1, dd = nowD.getDate();
    const pad2 = (n) => (n < 10 ? '0' : '') + n;
    const tsToday = new Date(y4, mo1 - 1, dd, 8, 5).getTime();
    const dOther = new Date(y4, mo1 - 1, dd > 1 ? dd - 1 : 28, 9, 7);
    const tsOther = dOther.getTime();
    const tsPrev = new Date(y4 - 1, 2, 4, 12, 30).getTime();
    const iToday = C.lastSeenInfo(tsToday), iOther = C.lastSeenInfo(tsOther), iPrev = C.lastSeenInfo(tsPrev), iNone = C.lastSeenInfo(0);
    ok(iToday.short === ('오늘 08:05') && !iToday.none && iToday.full === ('최근 접속: ' + y4 + '.' + mo1 + '.' + dd + ' 08:05') &&
      iOther.short === ((dOther.getMonth() + 1) + '/' + dOther.getDate()) && !iOther.none &&
      iPrev.short === ((y4 - 1) + '.3.4') && !iPrev.none &&
      iNone.short === '접속 기록 없음' && iNone.none === true && iNone.full === '최근 접속 기록이 없습니다',
      '최근 접속일 포맷: 오늘 HH:MM · 같은 해 M/D · 다른 해 YYYY.M.D · 기록 없음', JSON.stringify({ iToday, iOther, iPrev, iNone }));

    // (2) 기록·15분 중복 생략 가드: 로그인 즉시(force) 기록 · 같은 세션 15분 안 재기록 생략 · 15분 지나면 재기록 · force 즉시 · 로그아웃 시 메타 제거
    Auth.logout(); await flush(4);
    const seenPatches = () => fb.log.filter(x => x.m === 'PATCH' && x.p === 'together_users/' + ownerKey).length;
    const p0 = seenPatches();
    await Auth.login('choe', '5678', true); await flush(6);
    const p1 = seenPatches();
    const dbSeen1 = fb.db.together_users[ownerKey].lastSeenAt || 0;
    Auth.recordLastSeen(false); await flush(6);
    const p2 = seenPatches();
    const meta1 = JSON.parse(win.sessionStorage.getItem(Auth.SEEN_KEY));
    meta1.ts = Date.now() - (Auth.SEEN_GAP_MS + 60000); win.sessionStorage.setItem(Auth.SEEN_KEY, JSON.stringify(meta1));
    Auth.recordLastSeen(false); await flush(6);
    const p3 = seenPatches();
    const dbSeen3 = fb.db.together_users[ownerKey].lastSeenAt || 0;
    Auth.recordLastSeen(true); await flush(6);
    const p4 = seenPatches();
    Auth.logout();
    const metaGone = win.sessionStorage.getItem(Auth.SEEN_KEY) === null;
    ok(p1 === p0 + 1 && dbSeen1 > 0 && (Date.now() - dbSeen1) < 120000 && p2 === p1 && p3 === p2 + 1 && dbSeen3 >= dbSeen1 && p4 === p3 + 1 && metaGone,
      '최근 접속 기록: 로그인 즉시 lastSeenAt 저장 · 같은 세션 15분 중복 생략 · 15분 지나면 재기록 · force 즉시 · 로그아웃 메타 삭제',
      JSON.stringify({ p0, p1, p2, p3, p4, dbSeen1, dbSeen3, metaGone }));
    await Auth.login('choe', '5678', true); await flush(4);
  }

  /* ============ 20. 1223-14: 벌금 입금 완료 · 회비 납입 현황/수입 자동연동 · 직장인/비직장인 · 햅틱 700ms ============ */
  console.log('20) 1223-14 벌금 입금 완료·회비 납입·신분 전환·햅틱');
  {
    /* (1) 벌금 입금 완료 / 미납 토글 · 합산 · 회계 미연동 */
    await C.db.del('together_mission_config/finePaid'); await flush(4);
    let testWs = '2026-12-21', testWkRep = null, ownerWkFine = 0;
    for (const w of M.weeksList()) {
      const r = M.report(M.weekRange(w));
      const u = r.users.find(x => x.key === ownerKey);
      if (u && u.totalFine > 0) { testWs = w; testWkRep = r; ownerWkFine = u.totalFine; break; }
    }
    const wp = M.weekRange(testWs);
    if (!ownerWkFine) { testWkRep = M.report(wp); ownerWkFine = (testWkRep.users.find(x => x.key === ownerKey) || { totalFine: 0 }).totalFine; }
    const wp2 = testWkRep || M.report(wp);
    const ownerFine = ownerWkFine, workerFine = wp2.totalFine - ownerFine;
    const fakeRep = { period: wp, users: [{ key: ownerKey, name: '최성영', totalFine: ownerFine }, { key: kimKey, name: '김임원', totalFine: workerFine }], totalFine: ownerFine + workerFine };
    let fp = M.finePaidReport(fakeRep, 'weekpick');
    eq([fp.totalPaid, fp.totalUnpaid], [0, ownerFine + workerFine], '벌금 입금 전: 입금 완료 0 · 남은 미납금 = 주간 총 정산금');
    const accSnapBefore = JSON.stringify(fb.db.together_accounting || {});
    const tgOk = await M.toggleFinePaid(testWs, ownerKey); await flush(6);
    const savedRec = (fb.db.together_mission_config.finePaid || {})[testWs] && fb.db.together_mission_config.finePaid[testWs][ownerKey];
    ok(tgOk === true && !!savedRec && savedRec.paid === true && typeof savedRec.paidAt === 'number' && savedRec.by === ownerKey, '벌금 입금 완료 토글 → together_mission_config/finePaid/<week>/<user> 저장(paid·paidAt·by)');
    fp = M.finePaidReport(fakeRep, 'weekpick');
    eq([fp.totalPaid, fp.totalUnpaid, fp.byUser[ownerKey].full, fp.byUser[kimKey].full], [ownerFine, workerFine, true, false], '입금 완료 후: 입금 완료 금액 · 남은 미납금 합산');
    eq(JSON.stringify(fb.db.together_accounting || {}), accSnapBefore, '벌금 입금 완료는 회계(together_accounting)와 완전 별개 — 회계 변경 0');
    // 전체 누적: 기간 내 주별 입금 완료 합산
    const realAll = M.report(M.periodRange('all'));
    const fpAll = M.finePaidReport(realAll, 'all');
    ok(fpAll.totalPaid === ownerFine && fpAll.totalUnpaid === realAll.totalFine - ownerFine && fpAll.totalPaid + fpAll.totalUnpaid === realAll.totalFine, '전체 누적: 주별 입금 완료 합산 · 남은 미납금 = 전체 총 정산금 − 입금 완료');
    // 1223-15: 화면에서 주차별 입금 완료/미납 토글 제거 — 총 정산금 카드는 본인 정산 완료/미정산분, 행·카드도 본인 정산 요약
    C.ui.tab = 'mission'; C.ui.mView = 'all'; M.periodKind = 'weekpick'; M.periodWeek = testWs; M.feedKind = 'all';
    M.render(doc.getElementById('app'));
    ok(doc.querySelectorAll('#app .fine-pay-btn').length === 0 && doc.querySelectorAll('#app .fine-pay-badge').length === 0, '전체 현황·벌금: 주차별 입금 완료/미납 토글·배지 제거');
    ok(!!doc.getElementById('totalFineSettled') && !!doc.getElementById('totalFineRemain') && doc.getElementById('totalFineSettled').textContent.indexOf('원') >= 0 && doc.getElementById('totalFineRemain').textContent.indexOf('원') >= 0, '총 정산금 카드: 본인 정산 완료 · 미정산분 요약 표시');
    ok(!!doc.querySelector('.fine-card[data-user="' + ownerKey + '"] .fine-settle-row') && !!doc.querySelector('#weekSettleTbl .fine-settle-row[data-settle-user="' + ownerKey + '"]'), '벌금 카드·정산표 행에 본인 정산 완료 / 미정산분 요약');
    // 일반 부서원(member): 화면에는 토글 없이 본인 정산 요약만
    Auth.logout(); await Auth.login('park', 'zzzz', true);
    C.ui.tab = 'mission'; C.ui.mView = 'all'; M.periodKind = 'weekpick'; M.periodWeek = testWs; M.render(doc.getElementById('app'));
    ok(doc.querySelectorAll('#app .fine-pay-btn').length === 0 && doc.querySelectorAll('#app .fine-pay-badge').length === 0 && doc.querySelectorAll('#app .fine-settle-row').length >= 1, '부서원(member): 토글 없이 본인 정산 요약만 표시');
    Auth.logout(); await Auth.login('choe', '5678', true); await flush(4);
    // 미납으로 되돌리기(토글 해제 → 경로 삭제)
    const tgOff = await M.toggleFinePaid(testWs, ownerKey); await flush(6);
    ok(tgOff === false && !M.finePaidOf(testWs, ownerKey) && !((fb.db.together_mission_config.finePaid || {})[testWs] && fb.db.together_mission_config.finePaid[testWs][ownerKey]), '입금 완료 다시 탭 → 미납 전환(경로 삭제)');
    // 임원이 아닌 부서원의 토글 호출은 차단
    Auth.logout(); await Auth.login('park', 'zzzz', true); await flush(4);
    const deniedFine = await M.toggleFinePaid(testWs, ownerKey);
    ok(deniedFine === false && !M.finePaidOf(testWs, ownerKey), '부서원(member): 벌금 입금 처리 직접 호출 차단');
    Auth.logout(); await Auth.login('choe', '5678', true); await flush(4);
    await C.db.del('together_mission_config/finePaid'); await flush(4);

    /* (2) duesTypeAt — 전환일 기준 신분 · duesRateAt 단가 */
    const dm = { duesType: 'worker', duesTypeHistory: [{ type: 'worker', effectiveDate: '2026-01-01' }, { type: 'nonworker', effectiveDate: '2026-07-01' }] };
    eq([1, 2, 3, 4, 5, 6].map(m => A.duesTypeAt(dm, 2026, m)), ['worker', 'worker', 'worker', 'worker', 'worker', 'worker'], 'duesTypeAt: 1~6월 청년(worker)');
    eq([7, 8, 9, 10, 11, 12].map(m => A.duesTypeAt(dm, 2026, m)), ['nonworker', 'nonworker', 'nonworker', 'nonworker', 'nonworker', 'nonworker'], 'duesTypeAt: 7~12월 대학생(nonworker)');
    eq(A.duesTypeAt(dm, 2025, 12), 'worker', 'duesTypeAt: 이전 연도 이력 없음 → 첫 이력(청년)');
    eq(A.duesTypeAt({ duesType: 'nonworker' }, 2026, 3), 'nonworker', 'duesTypeAt: 이력 없음 → member.duesType');
    eq(A.duesTypeAt({}, 2026, 3), 'worker', 'duesTypeAt: 이력·duesType 없음 → 기본 청년');
    let rateSum = 0;
    for (let mo = 1; mo <= 12; mo++) rateSum += Acc.duesRateAt(dm, 2026, mo);
    eq([Acc.duesRateAt(dm, 2026, 6), Acc.duesRateAt(dm, 2026, 7), rateSum], [10000, 5000, 90000], 'duesRateAt: 1~6월 10,000 + 7~12월 5,000 = 90,000원');

    /* (3) formatMonthsRange */
    eq(Acc.formatMonthsRange([1, 2, 3, 4]), '1-4월', 'formatMonthsRange [1,2,3,4] → 1-4월');
    eq(Acc.formatMonthsRange([1, 3, 5]), '1, 3, 5월', 'formatMonthsRange [1,3,5] → 1, 3, 5월');
    eq(Acc.formatMonthsRange([1, 2, 4, 5, 6]), '1-2, 4-6월', 'formatMonthsRange [1,2,4,5,6] → 1-2, 4-6월');
    eq(Acc.formatMonthsRange([3]), '3월', 'formatMonthsRange [3] → 3월');
    eq(Acc.formatMonthsRange([12, 1]), '1, 12월', 'formatMonthsRange 정렬 [12,1] → 1, 12월');

    /* (4) 부서원 신분 전환일 이력 저장 + 부서원 관리 배지 */
    await C.db.patch('together_members/m1', { duesType: 'worker', duesTypeHistory: [{ type: 'worker', effectiveDate: '2026-01-01' }] });
    await C.db.patch('together_members/m2', { duesType: 'nonworker', duesTypeHistory: [{ type: 'nonworker', effectiveDate: '2026-01-01' }] });
    await flush(4);
    A.openMemberForm('m1');
    ok(!!doc.getElementById('mfDuesWorker') && !!doc.getElementById('mfDuesNonworker') && doc.getElementById('mfDuesWorker').checked && doc.getElementById('mfDuesEffRow').style.display === 'none', '부서원 수정 폼: 청년/대학생 선택(worker/nonworker) · 같은 신분이면 전환일칸 숨김');
    A.pickDuesType('nonworker');
    ok(doc.getElementById('mfDuesNonworker').checked && doc.getElementById('mfDuesEffRow').style.display !== 'none', '대학생 선택 → 전환일 입력칸 표시');
    setInputs({ mfDuesEffective: '2026-07-01' });
    await A.saveMember('m1'); await flush(8);
    const m1After = fb.db.together_members.m1;
    eq(m1After.duesType, 'nonworker', '신분 전환 저장: duesType = nonworker');
    eq(m1After.duesTypeHistory, [{ type: 'worker', effectiveDate: '2026-01-01' }, { type: 'nonworker', effectiveDate: '2026-07-01' }], '전환일 이력: 2026-01-01 청년 → 2026-07-01 대학생');
    eq([A.duesTypeAt(m1After, 2026, 6), A.duesTypeAt(m1After, 2026, 7)], ['worker', 'nonworker'], '전환일 이력 적용: 6월까지 청년 · 7월부터 대학생');
    // 같은 날짜로 다시 전환 → 같은 날짜 기록 덮어쓰기(중복 없음)
    A.openMemberForm('m1'); A.pickDuesType('worker'); setInputs({ mfDuesEffective: '2026-07-01' });
    await A.saveMember('m1'); await flush(8);
    const m1Back = fb.db.together_members.m1;
    ok(m1Back.duesType === 'worker' && m1Back.duesTypeHistory.length === 2 && m1Back.duesTypeHistory[1].effectiveDate === '2026-07-01' && m1Back.duesTypeHistory[1].type === 'worker', '같은 전환일(2026-07-01) 재전환 → 기존 기록 덮어쓰기(이력 2개 유지)');
    // 다시 비직장인(2026-07-01)으로 원복해 회비 계산 시나리오 유지
    A.openMemberForm('m1'); A.pickDuesType('nonworker'); setInputs({ mfDuesEffective: '2026-07-01' });
    await A.saveMember('m1'); await flush(8);
    const mmList = doc.getElementById('memberList');
    const rowM1 = mmList && mmList.querySelector('.member-row[data-mid="m1"]');
    ok(!!rowM1 && rowM1.textContent.indexOf('대학생') >= 0 && rowM1.textContent.indexOf('2026-07-01부터') >= 0 && !!rowM1.querySelector('.dues-chip'), '부서원 목록: 현재 신분 배지 + 최근 전환일(2026-07-01부터)');
    try { C.closeModal(); } catch (e) { }
    await flush(4); if (C._ignorePop) C._ignorePop = 0;

    /* (5) 회비 납입 현황: 서브탭 · 단가 설정 · 수정 저장 → 자동 수입 생성/갱신/삭제 */
    await C.db.set('together_accounting', {}); await flush(4);
    eq(Acc.duesConfig(), { worker: 10000, nonworker: 5000 }, '회비 단가 기본값: 청년 10,000 · 대학생 5,000');
    C.ui.tab = 'accounting'; C.ui.accView = 'dues'; Acc.state.month = '2026-12'; Acc.state.duesYear = 2026;
    Acc.render(doc.getElementById('app'));
    const accTabs = Array.from(doc.querySelectorAll('.acc-seg .seg-btn')).map(b => b.getAttribute('data-accv') + ':' + b.textContent.trim());
    eq(accTabs, ['ledger:수입·지출 장부', 'dues:회비 납입 현황'], '회계 서브탭 2개: 수입·지출 장부 | 회비 납입 현황');
    eq(C.SUBTAB_ORDER('accounting'), ['ledger', 'dues'], '회계 서브탭 스와이프 순서 등록');
    C.ui.tab = 'accounting'; C.ui.accView = 'ledger';
    ok(C.swipeSubtab(1) && C.ui.accView === 'dues', '회계 스와이프 → 회비 납입 현황');
    ok(C.swipeSubtab(-1) && C.ui.accView === 'ledger', '회계 스와이프 ← 수입·지출 장부');
    C.ui.accView = 'dues'; C.ui.tab = 'accounting'; Acc.render(doc.getElementById('app'));
    ok(doc.getElementById('duesRates').textContent.indexOf('10,000원') >= 0 && doc.getElementById('duesRates').textContent.indexOf('5,000원') >= 0, '회비 납입 현황: 현재 단가 표시');
    ok(!!doc.getElementById('duesEditBtn') && !!doc.getElementById('duesConfigBtn') && !!doc.getElementById('duesYearLabel'), '오너: 수정·단가 설정 버튼 표시');
    eq(doc.querySelectorAll('#duesTable tbody tr').length, 3, '부서원 3명 행');
    eq(doc.querySelectorAll('#duesTable .dues-cell').length, 36, '보기 전용 1~12월 칸 36개');
    ok(doc.querySelector('#duesTable tr[data-mid="m2"] .dues-badge').textContent === '대' && doc.querySelector('#duesTable tr[data-mid="m2"] .dues-badge').getAttribute('title') === '대학생' && doc.querySelector('#duesTable tr[data-mid="m3"] .dues-badge').textContent === '청' && doc.querySelector('#duesTable tr[data-mid="m3"] .dues-badge').getAttribute('aria-label') === '청년', '신분 배지 축약 표시(청/대) + title·aria-label에 풀네임');
    // 단가 설정 모달 저장
    Acc.openDuesConfig();
    setInputs({ duesCfgWorker: '12,000', duesCfgNonworker: '6,000' });
    await Acc.saveDuesConfig(); await flush(4);
    eq(fb.db.together_accounting.duesConfig.worker + '/' + fb.db.together_accounting.duesConfig.nonworker, '12000/6000', '단가 설정 저장(12,000 / 6,000)');
    Acc.openDuesConfig(); setInputs({ duesCfgWorker: '10,000', duesCfgNonworker: '5,000' }); await Acc.saveDuesConfig(); await flush(4);
    eq(Acc.duesConfig(), { worker: 10000, nonworker: 5000 }, '단가 설정 되돌림(10,000 / 5,000)');
    // 수정 모드 → 1~4월(m1) · 1~2월(m2) 체크 → 저장
    Acc.startDuesEdit(); await flush(2);
    ok(!!Acc.duesEdit && Acc.duesEdit.paidYm === '2026-12' && !!doc.getElementById('duesPaidYm') && !!doc.getElementById('duesSaveBtn') && !!doc.getElementById('duesCancelBtn') && !doc.getElementById('duesEditBtn'), '수정 버튼 → 편집 모드(입금 반영 월 · 취소 · 저장)');
    eq(doc.querySelectorAll('#duesTable .dues-cell-btn').length, 36, '편집 모드: 1~12월 체크 버튼 36개');
    [1, 2, 3, 4].forEach(mo => Acc.toggleDuesCell('m1', mo));
    [1, 2].forEach(mo => Acc.toggleDuesCell('m2', mo));
    ok(doc.getElementById('duesCell_m1_1').classList.contains('on') && doc.getElementById('duesCell_m1_1').textContent === '✓' && Acc.duesDraftOn('m1', 4) && !doc.getElementById('duesCell_m1_5').classList.contains('on'), '체크 셀 탭 → 초안·DOM 즉시 반영');
    await Acc.saveDuesEdit(); await flush(10);
    ok(Acc.duesEdit === null && !!doc.getElementById('duesEditBtn'), '저장 후 편집 모드 종료');
    const dp = fb.db.together_accounting.duesPaid && fb.db.together_accounting.duesPaid['2026'];
    ok(!!dp && dp.m1['1'].paid === true && dp.m1['1'].paidYm === '2026-12' && dp.m1['1'].amount === 10000 && dp.m1['1'].type === 'worker' && dp.m1['4'].amount === 10000 && dp.m2['1'].amount === 5000 && dp.m2['1'].type === 'nonworker' && typeof dp.m1['1'].paidAt === 'number', 'duesPaid 저장: 월별 paid·paidYm·amount(신분별 단가)·type·paidAt');
    let autoIn = Object.values(fb.db.together_accounting).filter(x => x && x.source === 'dues');
    eq(autoIn.length, 2, '자동 수입 2건 생성(부서원별 입금 반영 월 1건)');
    const disp1 = A.displayName(fb.db.together_members.m1);
    const inc1 = autoIn.find(x => x.duesRef.memberId === 'm1');
    const inc2 = autoIn.find(x => x.duesRef.memberId === 'm2');
    ok(!!inc1 && inc1.type === 'income' && inc1.title === (disp1 + ' 1-4월 회비 납입') && inc1.amount === 40000 && inc1.date === '2026-12-01' && inc1.duesRef.year === '2026' && inc1.duesRef.paidYm === '2026-12', '자동 수입: ' + disp1 + ' 1-4월 회비 납입 · 40,000원 · 2026-12 반영');
    ok(!!inc2 && inc2.title === '이지각s 1-2월 회비 납입' && inc2.amount === 10000, '자동 수입: 이지각s(대학생 5,000×2) 1-2월 회비 납입 · 10,000원');
    eq(Acc.summary('2026-12').monthIncome, 50000, '회계 장부 당월 수입에 자동 수입 포함(50,000원)');
    C.ui.accView = 'ledger'; Acc.state.month = '2026-12'; Acc.render(doc.getElementById('app'));
    has(doc.getElementById('accIncomeList').textContent, '자동·회비', '일반 수입·지출 장부: [자동·회비] 배지');
    has(doc.getElementById('accIncomeList').textContent, disp1 + ' 1-4월 회비 납입', '일반 수입·지출 장부에 자동 회비 수입 표시');
    // 다시 수정 → m1 5월 추가 체크 → 기존 자동 수입 갱신(중복 없음)
    C.ui.accView = 'dues'; Acc.render(doc.getElementById('app'));
    const oldInc1Id = inc1.id;
    Acc.startDuesEdit(); await flush(2);
    ok(Acc.duesDraftOn('m1', 1) && Acc.duesDraftOn('m1', 4) && !Acc.duesDraftOn('m1', 5), '수정 재진입: 기존 체크가 초안에 반영');
    Acc.toggleDuesCell('m1', 5);
    await Acc.saveDuesEdit(); await flush(10);
    autoIn = Object.values(fb.db.together_accounting).filter(x => x && x.source === 'dues');
    const inc1b = autoIn.find(x => x.duesRef.memberId === 'm1');
    ok(autoIn.length === 2 && !!inc1b && inc1b.id === oldInc1Id && inc1b.title === (disp1 + ' 1-5월 회비 납입') && inc1b.amount === 50000, '추가 체크 → 같은 (year·member·paidYm) 자동 수입 갱신 · 중복 생성 없음');
    // 다시 수정 → m1 1~5월 해제 → 자동 수입 삭제
    Acc.startDuesEdit(); await flush(2);
    [1, 2, 3, 4, 5].forEach(mo => Acc.toggleDuesCell('m1', mo));
    await Acc.saveDuesEdit(); await flush(10);
    autoIn = Object.values(fb.db.together_accounting).filter(x => x && x.source === 'dues');
    ok(autoIn.length === 1 && autoIn[0].duesRef.memberId === 'm2' && Acc.duesMonthsOf(2026, 'm1').length === 0, '해제 → 납입 월 0개 → 자동 수입 삭제');
    // 나머지 m2 1~2월도 해제 → 자동 수입 0건
    Acc.startDuesEdit(); await flush(2);
    [1, 2].forEach(mo => Acc.toggleDuesCell('m2', mo));
    await Acc.saveDuesEdit(); await flush(10);
    eq(Object.values(fb.db.together_accounting).filter(x => x && x.source === 'dues').length, 0, '모든 체크 해제 → 자동 수입 모두 삭제');
    // 취소 버튼: 편집 중 체크만 바꾸고 취소하면 저장 안 됨
    Acc.startDuesEdit(); await flush(2); Acc.toggleDuesCell('m3', 12); Acc.cancelDuesEdit(); await flush(4);
    ok(!Acc.isDuesPaid(2026, 'm3', 12) && Acc.duesEdit === null, '수정 취소 → 체크 저장 안 됨');
    // 부서원(member): 회비 납입 현황 열람 전용
    Auth.logout(); await Auth.login('park', 'zzzz', true); await flush(4);
    C.ui.tab = 'accounting'; C.ui.accView = 'dues'; Acc.render(doc.getElementById('app'));
    ok(!doc.getElementById('duesEditBtn') && !doc.getElementById('duesConfigBtn') && !!doc.getElementById('duesReadonly') && doc.querySelectorAll('#duesTable .dues-cell-btn').length === 0, '부서원(member): 회비 납입 현황 열람 전용(수정·단가 설정 없음)');
    C.ui.accView = 'ledger'; Acc.render(doc.getElementById('app'));
    ok(!!doc.getElementById('accLedger') && !doc.getElementById('accAddIncome') && !doc.getElementById('accAddExpense') && doc.querySelectorAll('.acc-seg .seg-btn').length === 2, '부서원: 장부 서브탭·열람 전용 유지');
    Auth.logout(); await Auth.login('choe', '5678', true); await flush(4);
    C.ui.accView = 'ledger'; Acc.state.month = '2026-12';

    /* (6) 햅틱 1223-14: pointerdown 뒤 500ms 뒤 click 성공 → 총 1회 · tap 직접 호출 700ms 가드 · isPrimary=false 무시 */
    let hv3 = [];
    Object.defineProperty(win.navigator, 'vibrate', { value: function (p) { hv3.push(p); return true; }, configurable: true });
    C._tapHapticAt = 0; C._lastTouchHapticAt = 0;
    const hb3 = doc.createElement('button'); hb3.type = 'button'; hb3.textContent = '오백'; doc.getElementById('app').appendChild(hb3);
    hb3.dispatchEvent(new win.Event('pointerdown', { bubbles: true }));
    await new Promise(r => setTimeout(r, 500));
    C.haptic('success'); C.haptic('tap'); C.haptic('toggle'); C.haptic('check'); C.haptic('warn');
    const after500 = hv3.length;
    C.haptic('error'); C.haptic('alarm');
    ok(after500 === 1 && hv3[0] === 8 && hv3.length === 3 && JSON.stringify(hv3[1]) === JSON.stringify([30, 40, 30]) && JSON.stringify(hv3[2]) === JSON.stringify([600, 150, 600, 150, 800, 200, 600, 150, 800]), 'pointerdown → 500ms 뒤 click success/tap/toggle/check/warn → 진동 0 추가(총 1회)·error/alarm만 예외', JSON.stringify(hv3));
    hv3 = []; C._lastTouchHapticAt = Date.now() - (C.HAPTIC_DEDUP_MS + 5);
    C.haptic('tap');
    ok(hv3.length === 1 && hv3[0] === 8, '700ms 지나면 C.haptic("tap") 다시 동작(8ms 1틱)');
    hv3 = []; C._tapHapticAt = 0; C._lastTouchHapticAt = 0;
    const evNonPrimary = new win.Event('pointerdown', { bubbles: true }); Object.defineProperty(evNonPrimary, 'isPrimary', { value: false });
    hb3.dispatchEvent(evNonPrimary);
    ok(hv3.length === 0, 'isPrimary === false 보조 포인터 pointerdown → 햅틱 무시');
    C._tapHapticAt = 0; C._lastTouchHapticAt = 0; hb3.remove();
    eq(C.HAPTIC_DEDUP_MS, 700, 'C.HAPTIC_DEDUP_MS = 700ms');
    const hapMods = ['app.js', 'attendance.js', 'accounting.js', 'missions.js', 'fellowship.js', 'admin.js', 'bible-viewer.js'];
    const hapLeft = hapMods.filter(f => fs.readFileSync(path.join(ROOT, f), 'utf8').indexOf('C.haptic(') >= 0);
    eq(hapLeft, [], '모듈(app/attendance/accounting/missions/fellowship/admin/bible-viewer)에 동기 C.haptic 호출 0 — 터치당 pointerdown 1회만 진동');
  }

  /* ============ 21. 1223-14: ↑↓ 맨 위·아래 · PDF/XLS 자동연동 제거 · 직장인/비직장인 배지 · 이름탭 메모 · 벌금 연별 · 본인 정산 ============ */
  console.log('21) 1223-14 맨위·맨아래·인쇄정리·배지·메모·연별·자체정산');
  {
    /* (1) ↑ 맨 위 · ↓ 맨 아래 빠른 이동 버튼 */
    const idx14 = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
    const css14 = fs.readFileSync(path.join(ROOT, 'styles.css'), 'utf8');
    has(idx14, 'id="fabTop"', 'index.html ↑ 맨 위 버튼');
    has(idx14, 'id="fabBottom"', 'index.html ↓ 맨 아래 버튼');
    has(idx14, 'onclick="TG.app.fabTop()"', 'fabTop 클릭 → TG.app.fabTop()');
    has(idx14, 'onclick="TG.app.fabBottom()"', 'fabBottom 클릭 → TG.app.fabBottom()');
    ok(idx14.indexOf('id="appShell"') < idx14.indexOf('id="fabBottom"') && idx14.indexOf('id="fabBottom"') < idx14.indexOf('id="fabTop"'), 'fabBottom·fabTop 은 #appShell 안(로그인 화면 숨김) · fabHome 바로 위 순서');
    has(css14, '#fabBottom, #fabTop', 'styles.css ↑↓ 플로팅 스타일');
    has(css14, 'body.modal-open #fabTop, body.modal-open #fabBottom', '모달·시트 열리면 ↑↓ 버튼 숨김');
    has(css14, '#fabHome, #fabTop, #fabBottom', '인쇄 미디어에서 ↑↓ 버튼 숨김');
    const scCalls = [];
    const origScrollTo = win.scrollTo;
    win.scrollTo = function (a, b) { scCalls.push(typeof a === 'object' ? a : { top: a, behavior: b }); };
    Object.defineProperty(doc.documentElement, 'scrollHeight', { configurable: true, get: () => 1800 });
    Object.defineProperty(doc.body, 'scrollHeight', { configurable: true, get: () => 1200 });
    C.app.fabTop();
    eq(scCalls[0], { top: 0, behavior: 'smooth' }, 'fabTop → window.scrollTo({top:0, behavior:"smooth"})');
    C.app.fabBottom();
    eq(scCalls[1], { top: 1800, behavior: 'smooth' }, 'fabBottom → 맨 아래(scrollHeight 최댓값) smooth 스크롤');
    win.scrollTo = origScrollTo;
    try { delete doc.documentElement.scrollHeight; delete doc.body.scrollHeight; } catch (e) {}

    /* (2) PDF·엑셀에서 [자동·회비] 배지·자동연동 문구 0 — 실제 적힌 title·memo만 */
    await C.db.set('together_accounting', {}); await flush(4);
    await C.db.set('together_accounting/a1', { type: 'income', date: '2026-12-01', title: '최성영b 1-4월 회비 납입', amount: 40000, memo: '회비 납입 현황 자동 연동', source: 'dues', duesRef: { year: '2026', memberId: 'm1', paidYm: '2026-12' }, createdAt: 1 });
    await C.db.set('together_accounting/a2', { type: 'income', date: '2026-12-02', title: '[자동·회비] 주일 헌금', amount: 20000, memo: '1주차', createdAt: 2 });
    await C.db.set('together_accounting/a3', { type: 'expense', date: '2026-12-03', title: '활동비', amount: 5000, memo: '문구류\n간식', createdAt: 3 });
    await flush(4);
    const ym14 = '2026-12';
    const list14 = Acc.listMonth(ym14), sum14 = Acc.summary(ym14);
    const print14 = Acc.printHtml(ym14, list14, sum14, C.auth.me());
    const xls14 = Acc.xls(ym14);
    ok(print14.indexOf('자동') < 0, 'PDF 출력 내 자동연동·[자동·회비] 문구 0');
    ok(xls14.indexOf('자동') < 0, '엑셀(XLS) 출력 내 자동연동·[자동·회비] 문구 0');
    ok(print14.indexOf('최성영b 1-4월 회비 납입') >= 0 && xls14.indexOf('최성영b 1-4월 회비 납입') >= 0, 'PDF·엑셀에 실제 내역명(title) 출력');
    ok(print14.indexOf('회비 납입 현황 자동 연동') < 0 && xls14.indexOf('회비 납입 현황 자동 연동') < 0, 'PDF·엑셀에 자동 생성 메모 미출력');
    ok(print14.indexOf('주일 헌금') >= 0 && print14.indexOf('[자동·회비]') < 0 && xls14.indexOf('[자동·회비]') < 0, '제목에 섞인 [자동·회비] 표식 제거 후 내역명만 출력');
    ok(print14.indexOf('문구류') >= 0 && xls14.indexOf('문구류') >= 0 && xls14.indexOf('간식') >= 0, '실제 적은 메모는 PDF·엑셀에 그대로 출력');
    C.ui.tab = 'accounting'; C.ui.accView = 'ledger'; Acc.state.month = ym14; Acc.render(doc.getElementById('app'));
    has(doc.getElementById('accIncomeList').textContent, '자동·회비', '앱 장부 목록의 [자동·회비] 구분 배지는 유지');

    /* (3) 1223-15·1225-80: 회비 납입 현황 신분 배지 축약(청/대) + title·aria-label에 청년/대학생 유지 */
    C.ui.tab = 'accounting'; C.ui.accView = 'dues'; Acc.state.duesYear = 2026; Acc.render(doc.getElementById('app'));
    const b14 = ['m1', 'm2', 'm3'].map(id => {
      const mm = fb.db.together_members[id] || {};
      const el = doc.querySelector('#duesTable tr[data-mid="' + id + '"] .dues-badge');
      return { want: Acc.duesTypeShort(A.duesTypeOf(mm)), full: A.duesTypeLabel(A.duesTypeOf(mm)), got: el ? el.textContent : '', title: el ? el.getAttribute('title') : '', aria: el ? el.getAttribute('aria-label') : '', cls: el ? el.getAttribute('class') : '' };
    });
    ok(b14.every(x => x.got === x.want && x.got.length === 1) && b14.some(x => x.got === '청') && b14.some(x => x.got === '대'), '회비 납입 현황 신분 배지가 청/대로 축약 표시', JSON.stringify(b14));
    ok(b14.every(x => x.title === x.full && x.aria === x.full), '축약 배지 title·aria-label에 청년/대학생 풀네임 유지');
    ok(b14.every(x => x.cls.indexOf('dues-badge') >= 0 && (x.cls.indexOf('dues-worker') >= 0 || x.cls.indexOf('dues-nonworker') >= 0)), '신분 배지 전용 클래스(dues-worker/dues-nonworker)');
    has(css14, '.dues-badge.dues-worker', '청년 배지 파랑 톤 스타일');
    has(css14, '.dues-badge.dues-nonworker', '대학생 배지 보라 톤 스타일');
    has(css14, 'min-width: 128px', '회비 표 이름 열 sticky 폭 조정');

    /* (4) 출석체크 이름 탭 → 참고사항(메모) 팝업 */
    await C.db.patch('together_members/m1', { phone: '010-1234-5678' }); await flush(4);
    A.initState(); A.state.checkDate = '2026-12-19'; A.state.checkSession = 'sat';
    C.ui.tab = 'meeting'; C.ui.aView = 'check'; A.render(doc.getElementById('app'));
    const nameBtn14 = doc.querySelector('#attMainList .att-row[data-mid="m1"] .att-name-open');
    ok(!!nameBtn14 && nameBtn14.getAttribute('onclick') === "TG.attendance.openMemberNote('m1')", '출석체크: 이름이 누를 수 있는 버튼(att-name-open) → openMemberNote');
    A.openMemberNote('m1');
    ok(!!doc.getElementById('memberNoteModal') && !!doc.getElementById('memberNoteInput') && !!doc.getElementById('memberNoteSaveBtn') && !!doc.getElementById('memberNoteClearBtn'), '이름 탭 → 참고사항 팝업(#memberNoteModal): 메모 입력·저장·지우기');
    ok(doc.getElementById('memberNoteName').textContent === A.displayName(fb.db.together_members.m1) && doc.getElementById('memberNoteType').textContent === A.duesTypeLabel(A.duesTypeOf(fb.db.together_members.m1)), '팝업에 부서원 이름 + 신분(청년/대학생) 표시');
    ok(!!doc.querySelector('#memberNoteContact a[href="tel:01012345678"]') && !!doc.querySelector('#memberNoteContact a[href="sms:01012345678"]'), '번호 있으면 팝업에 전화/문자 바로가기');
    doc.getElementById('memberNoteInput').value = '최근 시험기간';
    const noteSaved0 = A.saveMemberNote('m1', doc.getElementById('memberNoteInput').value);
    ok(noteSaved0 === true && C.data.together_members.m1.note === '최근 시험기간', '참고사항 저장 0ms 낙관적 로컬 반영');
    await flush(8);
    ok(fb.db.together_members.m1.note === '최근 시험기간', 'together_members/m1/note DB 저장');
    A.render(doc.getElementById('app'));
    ok(!!doc.querySelector('#attMainList .att-row[data-mid="m1"] .att-note-ico'), '메모 있는 부서원 이름 옆 📝 아이콘');
    C.closeModal(); await flush(2); if (C._ignorePop) C._ignorePop = 0;
    A.openMemberNote('m1');
    doc.getElementById('memberNoteInput').value = '';
    A.clearMemberNoteBtn(); await flush(8);
    ok(!fb.db.together_members.m1.note, '지우기 → together_members/m1/note 경로 삭제');
    A.render(doc.getElementById('app'));
    ok(!doc.querySelector('#attMainList .att-row[data-mid="m1"] .att-note-ico'), '메모 삭제 후 📝 아이콘 사라짐');
    C.closeModal(); await flush(2); if (C._ignorePop) C._ignorePop = 0;
    // 일반 부서원(member): 열람 전용
    await C.db.set('together_members/m1/note', '차량지원 가능'); await flush(4);
    Auth.logout(); await Auth.login('park', 'zzzz', true); await flush(4);
    C.ui.tab = 'meeting'; C.ui.aView = 'check'; A.render(doc.getElementById('app'));
    A.openMemberNote('m1');
    ok(!doc.getElementById('memberNoteInput') && !doc.getElementById('memberNoteSaveBtn') && !doc.getElementById('memberNoteClearBtn'), '부서원(member): 메모 팝업 열람 전용(입력·저장·지우기 버튼 없음)');
    has(doc.getElementById('memberNoteReadonly').textContent, '차량지원 가능', '부서원: 참고사항 내용 열람');
    const deniedNote = A.saveMemberNote('m1', '바꾸기'); await flush(6);
    ok(deniedNote === false && fb.db.together_members.m1.note === '차량지원 가능', '부서원(member): 메모 저장 직접 호출 차단');
    C.closeModal(); await flush(2); if (C._ignorePop) C._ignorePop = 0;
    Auth.logout(); await Auth.login('choe', '5678', true); await flush(4);
    if (fb.db.together_members.m1.note) { A.saveMemberNote('m1', ''); await flush(6); }

    /* (5) 벌금 연별(◀ 2026년 ▶) — 다른 해 기록이 섞이지 않음 */
    C.ui.tab = 'mission'; C.ui.mView = 'all'; M.periodKind = 'weekpick'; M.periodWeek = '2026-12-21'; M.feedKind = 'all';
    M.periodYear = 2026;
    const startBefore14 = fb.db.together_mission_config.startDate;
    await C.db.patch('together_mission_config', { startDate: '2025-12-01' }); await flush(4);
    await C.db.set('together_mission_piece/p2025', { userKey: ownerKey, date: '2025-12-10', text: '2025 묵상', link: '', createdAt: new Date(2025, 11, 10, 10, 0, 0).getTime() }); await flush(4);
    const rep2025 = M.report(M.fineYearRange(2025)), rep2026Wide = M.report(M.fineYearRange(2026));
    const repAll14 = M.report(M.periodRange('all'));
    ok(rep2025.period.from === '2025-01-01' && rep2025.period.to === '2025-12-31' && rep2025.period.kind === 'year' && rep2025.period.label === '2025년', '연별 범위: 2025-01-01 ~ 2025-12-31');
    ok(rep2025.totalFine > 0 && rep2026Wide.totalFine > 0 && rep2025.totalFine + rep2026Wide.totalFine === repAll14.totalFine, '연별: 2025·2026 각 해 기록만 합산되고 전체 누적과 일치 (2025 ' + rep2025.totalFine + '원 · 2026 ' + rep2026Wide.totalFine + '원)');
    ok(M.report(M.fineYearRange(2025)).buckets.piece.buckets.every(b => b.dates.every(d => d.slice(0, 4) === '2025')) && rep2026Wide.buckets.piece.buckets.every(b => b.dates.every(d => d.slice(0, 4) === '2026')), '연별 버킷 날짜가 해당 연도로만 한정');
    M.setPeriod('cum'); M.render(doc.getElementById('app'));
    let h14 = doc.getElementById('app').innerHTML;
    has(h14, 'id="cumNav"', '누적: 누적 범위 헤더');
    has(doc.getElementById('fineCumLabel').textContent, '기준일 2025-12-01', '누적: 기준일 2025-12-01 ~ 오늘');
    ok(doc.getElementById('totalFine').textContent === C.won(repAll14.totalFine) && doc.getElementById('weekSettleCard').textContent.indexOf('누적 정산표') >= 0 && doc.getElementById('totalFineCard').textContent.indexOf('누적 총 정산금') >= 0, '누적 화면: 누적 정산표·누적 총 정산금·연도 합산 합계');
    ok(!doc.getElementById('weekSelect') && !!doc.querySelector('.m-period-seg [data-period="cum"].active'), '누적 모드: 주차 드롭다운 없음 · 누적 탭 활성');
    ok(M.fineYearSummary(2025, ownerKey).allFine === rep2025.totalFine && M.fineCumSummary(ownerKey).allFine === repAll14.totalFine, '연도별 헬퍼 호환 유지 · 누적 요약은 전 기간 합산');
    await C.db.del('together_mission_piece/p2025');
    await C.db.patch('together_mission_config', { startDate: startBefore14 }); await flush(4);
    const rep2026 = M.report(M.fineYearRange(2026)), y2026Before = rep2026.totalFine;

    /* (6) 내 미션 맨 위 — 연간 벌금 요약 + 본인 정산 입력/합산/미정산분/삭제 & saveConfig 보존 */
    await C.db.del('together_mission_config/fineSettlements'); await flush(4);
    M.periodYear = 2026; M.periodKind = 'weekpick';
    C.ui.tab = 'mission'; C.ui.mView = 'mine';
    const accSnap14 = JSON.stringify(fb.db.together_accounting || {});
    M.render(doc.getElementById('app'));
    const app14 = doc.getElementById('app').innerHTML;
    ok(app14.indexOf('id="myFineSummaryCard"') >= 0 && app14.indexOf('id="myFineSummaryCard"') < app14.indexOf('id="missionProgress"'), '내 미션 맨 위: 연간 벌금 요약 카드가 미션 진행률 카드 바로 위');
    const cardTxt = doc.getElementById('myFineSummaryCard').textContent;
    ok(['전체 누적 벌금', '내 벌금', '정산 완료', '미정산분'].every(t => cardTxt.indexOf(t) >= 0), '요약 4칸: 전체 누적 벌금 · 내 벌금 · 정산 완료 · 미정산분');
    const myY14 = rep2026.users.find(u => u.key === ownerKey).totalFine;
    ok(doc.getElementById('myFineAllTotal').textContent === C.won(y2026Before) && doc.getElementById('myFineMine').textContent === C.won(myY14) && doc.getElementById('myFineSettled').textContent === '0원' && doc.getElementById('myFineRemain').textContent === C.won(myY14), '요약 값: 전체 누적 · 내 벌금 · 정산 완료 0 · 미정산분 = 내 벌금');
    ok(!!doc.getElementById('myFineSettleBtn') && doc.getElementById('myFineSettleBtn').textContent.indexOf('정산 입력') >= 0, '정산 입력 버튼');
    M.openFineSettle();
    ok(!!doc.getElementById('fineSettleModal') && doc.getElementById('fineSettleDate').value === '2026-12-22', '정산 입력 팝업: 금액·날짜(기본 오늘 2026-12-22)');
    setInputs({ fineSettleAmount: '10,000', fineSettleDate: '2026-12-20' });
    const saveOk1 = M.saveFineSettle();
    ok(saveOk1 === true && !doc.getElementById('modalRoot').innerHTML, '정산 저장 → 모달 닫힘');
    await flush(8);
    let y26 = fb.db.together_mission_config.fineSettlements && fb.db.together_mission_config.fineSettlements['2026'];
    let ownerEnt = y26 && y26[ownerKey] ? Object.keys(y26[ownerKey]) : [];
    const rec1 = ownerEnt.length === 1 ? y26[ownerKey][ownerEnt[0]] : null;
    ok(ownerEnt.length === 1 && rec1 && rec1.amount === 10000 && rec1.date === '2026-12-20' && typeof rec1.createdAt === 'number', '저장 경로: together_mission_config/fineSettlements/2026/<me>/<entry> = {amount, date, createdAt}');
    M.render(doc.getElementById('app'));
    ok(doc.getElementById('myFineSettled').textContent === C.won(10000) && doc.getElementById('myFineRemain').textContent === C.won(Math.max(0, myY14 - 10000)), '정산 완료 10,000원 · 미정산분 = 내 벌금 − 10,000');
    has(doc.getElementById('myFineList').textContent, '10,000원', '내 정산 기록 목록: 금액');
    has(doc.getElementById('myFineList').textContent, '12/20', '내 정산 기록 목록: 날짜');
    ok(!!doc.querySelector('#myFineList .my-fine-del'), '내 정산 기록 목록: 삭제 버튼');
    // 두 번째 정산(오늘 날짜 기본) → 누적 합산
    M.openFineSettle();
    setInputs({ fineSettleAmount: '5000' });
    M.saveFineSettle(); await flush(8);
    ok(M.fineSettledTotal(2026, ownerKey) === 15000 && M.fineSettleEntries(2026, ownerKey).length === 2, '정산 두 번째 입력 → 합계 15,000원(합산)');
    // 초과 정산 → 미정산분 0 (음수 방지)
    M.openFineSettle(); setInputs({ fineSettleAmount: String(myY14 + 5000) }); M.saveFineSettle(); await flush(8);
    const smOver = M.fineYearSummary(2026, ownerKey);
    ok(smOver.remaining === 0 && smOver.settled === myY14 + 5000 + 10000 + 5000, '정산이 벌금보다 커도 미정산분은 0 (Math.max)');
    const bigEnt = smOver.entries.find(e => e.amount === myY14 + 5000);
    M.deleteFineSettlement(bigEnt.id, ownerKey, 2026);
    ok(!!doc.getElementById('confirmOk'), '정산 기록 삭제 확인 모달');
    doc.getElementById('confirmOk').click(); await flush(10);
    ok(M.fineSettledTotal(2026, ownerKey) === 15000 && M.fineSettleEntries(2026, ownerKey).length === 2, '정산 기록 삭제 → 경로 삭제 · 합계 15,000원으로 복귀');
    ok(JSON.stringify(fb.db.together_accounting || {}) === accSnap14, '본인 정산은 회계(together_accounting)와 완전 별개 — 회계 변경 0');
    // 계정별로 스스로: 부서원(park)도 본인 계정 정산 입력 가능 · 다른 계정과 분리
    const parkKey14 = Object.keys(fb.db.together_users).find(k => fb.db.together_users[k].id === 'park');
    Auth.logout(); await Auth.login('park', 'zzzz', true); await flush(4);
    C.ui.tab = 'mission'; C.ui.mView = 'mine'; M.render(doc.getElementById('app'));
    ok(doc.getElementById('myFineSettled').textContent === '0원' && doc.getElementById('myFineAllTotal').textContent === C.won(y2026Before), '다른 계정(park): 정산 완료 0원 · 전체 누적 동일');
    M.openFineSettle(); setInputs({ fineSettleAmount: '3000', fineSettleDate: '2026-12-21' }); M.saveFineSettle(); await flush(8);
    const pEnts = M.fineSettleEntries(2026, parkKey14);
    ok(pEnts.length === 1 && pEnts[0].amount === 3000 && M.fineSettleEntries(2026, ownerKey).length === 2, '부서원(park)도 본인 계정(fineSettlements/2026/<park>)에 스스로 정산 입력 · 다른 계정 합계 불변');
    // 전체 현황에서 각 참여자의 본인 정산 완료 합계 / 미정산분 확인 연결
    Auth.logout(); await Auth.login('choe', '5678', true); await flush(4);
    C.ui.tab = 'mission'; C.ui.mView = 'all'; M.periodKind = 'year'; M.periodYear = 2026; M.render(doc.getElementById('app'));
    const fineCardOwner = doc.querySelector('.fine-card[data-user="' + ownerKey + '"] .fine-settle-row');
    ok(!!fineCardOwner && fineCardOwner.textContent.indexOf(C.won(15000)) >= 0 && fineCardOwner.textContent.indexOf(C.won(Math.max(0, myY14 - 15000))) >= 0, '전체 현황(연별) 참여자 카드: 본인 정산 완료 합계 / 미정산분 표시');
    const settleTblOwner = doc.querySelector('#weekSettleTbl .fine-settle-row[data-settle-user="' + ownerKey + '"]');
    ok(!!settleTblOwner && settleTblOwner.textContent.indexOf(C.won(15000)) >= 0, '정산표 행에도 참여자 본인 정산 합계·미정산분 함께 표시');
    // 1223-15: 주차별 입금 완료/미납 토글 제거 — 정산표·카드에는 본인 정산 완료/미정산분 요약
    ok(doc.querySelectorAll('#weekSettleTbl .fine-pay-btn, #weekSettleTbl .fine-pay-badge').length === 0 && doc.querySelectorAll('#weekSettleTbl .fine-settle-row').length >= 1, '정산표: 입금 완료/미납 토글 없음 · 본인 정산 완료/미정산분 요약 표시');
    // saveConfig 시 fineSettlements·finePaid 보존
    await C.db.set('together_mission_config/finePaid/2026-12-21/' + ownerKey, { paid: true, paidAt: 123, by: ownerKey }); await flush(4);
    const setSnap = JSON.stringify(fb.db.together_mission_config.fineSettlements || {});
    setInputs({ cfgStart: '2026-12-01', cfgLink: 'https://example.com/piece', cfgFreq_piece: 'daily', cfgFine_piece: '1000', cfgFreq_mcheyne: 'daily', cfgFine_mcheyne: '1000', cfgFreq_thanks: 'weekly', cfgFine_thanks: '1000', cfgFreq_prayer: 'daily', cfgFine_prayer: '1000' });
    await M.saveConfig(); await flush(6);
    ok(JSON.stringify(fb.db.together_mission_config.fineSettlements || {}) === setSnap && fb.db.together_mission_config.finePaid && fb.db.together_mission_config.finePaid['2026-12-21'][ownerKey].paid === true, 'saveConfig(규칙 저장) 시 fineSettlements·finePaid 보존');
    await C.db.del('together_mission_config/finePaid/2026-12-21/' + ownerKey);
  }

  /* ============ 22. 1223-15: 출석일 제외 · 엑셀/미리보기 · 장부 수정모드 · 벌금/회비/홈 미션 정리 ============ */
  console.log('22) 1223-15 출석일 제외·엑셀 추출·장부 수정모드·회비 숨김');
  {
    /* (1) 출석일 제외 저장/해제 · 통계·개근상 분모 제외 · _excluded 키 오인 방지 */
    Auth.logout(); await Auth.login('choe', '5678', true); await flush(4);
    const attSnap15 = JSON.parse(JSON.stringify(fb.db.together_attendance || {}));
    const memSnap15 = JSON.parse(JSON.stringify(fb.db.together_members || {}));
    const accSnap15 = JSON.parse(JSON.stringify(fb.db.together_accounting || {}));
    await C.db.del('together_attendance/_excluded'); await flush(4);
    A.state.exp = null;
    const q4r15 = A.periodOf({ periodType: 'quarter', year: 2026, quarter: 4 });
    const beforeEx = A.compute(q4r15, 'all', A.members(false));
    eq([beforeEx.meetings.length, beforeEx.overall.rate], [6, 82], '1223-15 기준: 제외 전 Q4 모임 6회·출석률 82%');
    const setExOk = await A.setExcluded('2026-12-12', 'sat', '동계 수련회'); await flush(4);
    const exRec = ((fb.db.together_attendance || {})._excluded || {})['2026-12-12_sat'];
    ok(setExOk === true && !!exRec && exRec.excluded === true && exRec.reason === '동계 수련회' && exRec.date === '2026-12-12' && exRec.session === 'sat' && typeof exRec.at === 'number' && exRec.by === ownerKey, '출석일 제외 저장: together_attendance/_excluded/<date>_<session> = 경il{excluded,reason,date,session,at,by}');
    ok(A.isExcluded('2026-12-12', 'sat') && A.excludedInfo('2026-12-12', 'sat').reason === '동계 수련회' && A.excludedList().length === 1, 'isExcluded·excludedInfo·excludedList 사유 확인');
    ok(A.isDateKey('2026-12-12') && !A.isDateKey('_excluded') && A.hasMarks('_excluded', 'sat') === false, '_excluded 키는 날짜 키가 아님(오인 방지)');
    const afterEx = A.compute(q4r15, 'all', A.members(false));
    eq([afterEx.meetings.length, afterEx.overall.rate, afterEx.meetings.some(m => m.date === '2026-12-12' && m.session === 'sat')], [5, 79, false], '제외일은 통계 모임·분모에서 제외(Q4 6→5회·82→79%)');
    const afterExSat = A.compute(q4r15, 'sat', A.members(false));
    eq([afterExSat.meetings.length, afterExSat.overall.rate], [1, 67], '토요일 필터: 제외일 빠지고 12/12 토 모임 제외(3→1회)');
    const awEx = A.awardsIn(2026, '2026-10-01', '2026-12-31', 'quarter', 4);
    eq([awEx.counts.sat, awEx.counts.all], [1, 5], '개근상 분모에서도 제외일 빠짐(토 2→1·전체 6→5)');
    ok(awEx.winners.sat.some(x => x.name === '이지각') && !beforeEx.members.some(x => x.name === '이지각' && false), '개근상: 제외 후 토요일 개근에 이지각 포함(제외 전엔 12/12 지각으로 불가)');
    eq(A.years()[0], 2026, '_excluded 키가 연도 목록을 오염시키지 않음');
    // 출석체크 화면: 제외 배너 · 토글·사유칸·빠른 칩 · 제외 해제(오너)
    C.ui.tab = 'meeting'; C.ui.aView = 'check'; A.state.checkDate = '2026-12-12'; A.state.checkSession = 'sat'; A.state.exclPanel = false;
    A.render(doc.getElementById('app'));
    const chkExHtml = doc.getElementById('app').innerHTML;
    has(chkExHtml, 'id="attExclBanner"', '출석체크 상단 제외 안내 배너');
    has(doc.getElementById('attExclBanner').textContent, '출석일 제외됨', '제외 배너 문구');
    has(doc.getElementById('attExclBanner').textContent, '사유: 동계 수련회', '제외 배너에 사유 표시');
    ok(!!doc.getElementById('attExclToggleBtn') && doc.getElementById('attExclToggleBtn').textContent.indexOf('출석일 제외') >= 0 && !!doc.getElementById('attExclClearBtn'), '임원 이상: 🚫 출석일 제외 토글 + 제외 해제 버튼');
    A.toggleExclPanel();
    ok(!!doc.getElementById('attExclPanel') && !!doc.getElementById('attExclReason') && !!doc.getElementById('attExclSaveBtn'), '토글 → 제외 사유 입력칸 · 저장 버튼');
    eq(Array.from(doc.querySelectorAll('#attExclPanel [data-exclq]')).map(b => b.textContent), ['동계 수련회', '추석 연휴', '교회 행사'], '빠른 사유 칩 3개(동계 수련회·추석 연휴·교회 행사)');
    A.pickExclReason('교회 행사');
    eq(doc.getElementById('attExclReason').value, '교회 행사', '빠른 칩 탭 → 사유 입력칸에 채움');
    // 다른 날짜에서 UI로 제외 저장 → 해제
    A.state.checkDate = '2026-12-19'; A.state.checkSession = 'sat'; A.state.exclPanel = true;
    A.render(doc.getElementById('app'));
    A.pickExclReason('추석 연휴');
    await A.saveExclFromCheck(); await flush(4);
    ok(A.isExcluded('2026-12-19', 'sat') && A.excludedInfo('2026-12-19', 'sat').reason === '추석 연휴', '사유 입력칸 저장 → 새 제외일 저장');
    ok(!!doc.getElementById('attExclBanner') && doc.getElementById('attExclBanner').textContent.indexOf('추석 연휴') >= 0 && doc.getElementById('attExclPanel') === null, '저장 후 배너 표시 · 패널 닫힘');
    await A.clearExcludedFromCheck(); await flush(4);
    ok(!A.isExcluded('2026-12-19', 'sat') && doc.getElementById('attExclBanner') === null, '제외 해제 → 경로 삭제 · 배너 사라짐');
    // 부서원: 배너는 보이지만 토글·해제 불가
    Auth.logout(); await Auth.login('park', 'zzzz', true); await flush(4);
    A.state.checkDate = '2026-12-12'; A.state.checkSession = 'sat'; A.state.exclPanel = false;
    A.render(doc.getElementById('app'));
    ok(!!doc.getElementById('attExclBanner') && !doc.getElementById('attExclToggleBtn') && !doc.getElementById('attExclClearBtn') && !doc.getElementById('attExclPanel'), '부서원: 제외 배너만 보이고 토글·해제 버튼 없음');
    const memSetEx = await A.setExcluded('2026-12-13', 'sun', '몰래');
    const memClrEx = await A.clearExcluded('2026-12-12', 'sat');
    ok(memSetEx === false && memClrEx === false && A.isExcluded('2026-12-12', 'sat') && !A.isExcluded('2026-12-13', 'sun'), '부서원: 제외 설정·해제 직접 호출 차단');
    Auth.logout(); await Auth.login('choe', '5678', true); await flush(4);
    // 개인 달력: 연간·월별 제외 표시 · 날짜 탭 팝업 제외·해제
    C.ui.tab = 'meeting'; C.ui.aView = 'stats';
    A.openMemberDetail('m1');
    ok(!!doc.getElementById('attDetailExportTbl'), '개인 상세 팝업에 동일 형식 출석 표 추가');
    ok(!!doc.querySelector('#attYearGrid .att-y-chip[data-date="2026-12-12"] .att-cal-mark.excluded'), '개인 연간 달력: 제외일 회색 제외 표시');
    const exMark = doc.querySelector('#attYearGrid .att-y-chip[data-date="2026-12-12"] .att-cal-mark.excluded');
    ok(exMark.textContent === '제외' && exMark.getAttribute('title').indexOf('동계 수련회') >= 0, '연간 달력 제외 표시 문구·사유 툴팁');
    A.detailSetMode('month');
    ok(!!doc.querySelector('#attCalGrid .att-cal-day[data-date="2026-12-12"] .att-cal-mark.excluded'), '개인 월별 달력: 제외 표시(제 excluded)');
    A.openDayEdit('2026-12-12');
    ok(!!doc.getElementById('attDayExcl') && doc.getElementById('attDayExcl').textContent.indexOf('동계 수련회') >= 0 && doc.getElementById('attDayStatusPill').textContent === '제외' && !!doc.getElementById('attDayExclClearBtn'), '날짜 탭 팝업: 제외 사유 확인 + 제외 해제 버튼');
    await A.dayClearExcluded(); await flush(4);
    ok(!A.isExcluded('2026-12-12', 'sat') && !!doc.getElementById('attDayBtns') && doc.getElementById('attDayStatusPill').textContent === '출석', '날짜 팝업 제외 해제 → 상태 수정 버튼 복귀');
    A.closeDayEdit();
    Auth.logout(); await Auth.login('park', 'zzzz', true); await flush(4);
    const parkBlocked15 = await A.setExcluded('2026-12-12', 'sat', '동계 수련회'); // 부서원 차단 확인용(실패)
    ok(parkBlocked15 === false && !A.isExcluded('2026-12-12', 'sat'), '부서원: 제외 설정 차단(해제된 상태 유지)');
    Auth.logout(); await Auth.login('choe', '5678', true); await flush(4);
    await A.setExcluded('2026-12-12', 'sat', '동계 수련회'); await flush(4);
    // 부서원 계정으로 날짜 팝업: 제외 사유 열람만 · 해제 버튼 없음
    Auth.logout(); await Auth.login('park', 'zzzz', true); await flush(4);
    A.openMemberDetail('m1'); A.openDayEdit('2026-12-12');
    ok(!!doc.getElementById('attDayExcl') && !doc.getElementById('attDayExclClearBtn') && doc.getElementById('attDayBody').textContent.indexOf('임원 이상만') >= 0, '부서원(비임원) 날짜 팝업: 제외 사유 열람만 · 해제 버튼 없음');
    A.closeDayEdit();
    Auth.logout(); await Auth.login('choe', '5678', true); await flush(4);
    A.closeDayEdit(); C.closeModal(); if (A.detail) A.detail = null;
    await flush(4);

    /* (2) 출석 통계 엑셀(.xls) 추출 · 기간 선택 · 미리보기 · 개인 상세 동일 표 */
    await C.db.set('together_members/m4', { name: '위건오', gender: 'b', order: 4, active: true, longAbsent: true, longAbsentReason: '군복무', createdAt: 4 }); await flush(4);
    A.state.exp = null;
    const dflt15 = A.defaultExpRange();
    eq([dflt15.start, dflt15.end], ['2026-01-01', '2026-12-20'], '기본 기간: 올해 1/1 ~ 현재 체크된 마지막 날짜(2026-12-20)');
    const exp015 = A.expState();
    eq([exp015.start, exp015.end, exp015.session], ['2026-01-01', '2026-12-20', 'all'], 'expState 기본값');
    C.ui.tab = 'meeting'; C.ui.aView = 'stats'; A.state.stats = { periodType: 'quarter', year: 2026, quarter: 4, month: 12, half: 2, session: 'all', search: '' };
    A.render(doc.getElementById('app'));
    ok(!!doc.getElementById('attExportCard') && !!doc.getElementById('attExpStart') && doc.getElementById('attExpStart').value === '2026-01-01' && !!doc.getElementById('attExpEnd') && doc.getElementById('attExpEnd').value === '2026-12-20', '출석 통계 상단: 엑셀 추출·미리보기 카드 · 기간 기본값');
    eq(Array.from(doc.querySelectorAll('.att-exp-quick .chip')).map(b => b.textContent), ['올해~현재 체크일', '이번 분기', '이번 달'], '기간 빠른 버튼: 올해~현재 체크일·이번 분기·이번 달');
    eq(Array.from(doc.querySelectorAll('.att-exp-sessions .chip')).map(b => b.textContent), ['전체', '수요말씀', '청년회교제', '주일말씀'], '모임 필터: 전체·수요말씀·청년회교제·주일말씀');
    ok(!!doc.getElementById('attExportPreviewBtn'), '미리보기 버튼');
    A.setExpQuick('month');
    eq([A.state.exp.start, A.state.exp.end], ['2026-12-01', '2026-12-22'], '빠른 버튼 이번 달: 12/01 ~ 오늘');
    A.setExpQuick('quarter');
    eq([A.state.exp.start, A.state.exp.end], ['2026-10-01', '2026-12-22'], '빠른 버튼 이번 분기: 10/01 ~ 오늘');
    A.setExpQuick('year');
    eq([A.state.exp.start, A.state.exp.end], ['2026-01-01', '2026-12-20'], '빠른 버튼 올해~현재 체크일 복귀');
    A.setExp('session', 'sat');
    ok(A.state.exp.session === 'sat' && doc.querySelector('.att-exp-sessions [data-exs="sat"]').classList.contains('active'), '모임 필터 클릭 → sat 활성·state 반영');
    A.setExp('session', 'all');
    // 데이터·표 구조
    const range15 = { from: '2026-01-01', to: '2026-12-20' };
    const data15 = A.exportData(range15, 'all');
    eq(data15.columns.map(c => c.label), ['01/07(수)', '03/04(수)', '03/07(토)', '03/08(일)', '12/09(수)', '12/12(토)', '12/12(토)', '12/16(수)', '12/19(토)', '12/20(일)'], 'exportData 날짜 열: MM/DD(요) 날짜순');
    eq(data15.columns.filter(c => c.excluded).map(c => c.date + '_' + c.session + ':' + c.reason), ['2026-12-12_sat:동계 수련회'], '제외 열 표시 + 사유');
    const nm1_15 = A.displayName(fb.db.together_members.m1), nm2_15 = A.displayName(fb.db.together_members.m2), nm3_15 = A.displayName(fb.db.together_members.m3), nmLA_15 = A.displayName(fb.db.together_members.m4);
    eq(data15.rows.map(r => r.name), [nm1_15, nm2_15, nm3_15, nmLA_15], '행 순서: 부서원 순서(이름 b/s) → 장기결석자 마지막');
    const rowM1 = data15.rows[0], rowM2 = data15.rows[1], rowM3 = data15.rows[2], rowLA = data15.rows[3];
    eq([rowM1.attended, rowM1.total, rowM1.rate], [9, 9, 100], '김출석b: 출석/전체 9/9 · 출석률 100%');
    eq([rowM2.attended, rowM2.total, rowM2.rate], [8, 9, 89], '이지각s: 지각도 출석 O → 8/9 · 89%');
    eq([rowM3.attended, rowM3.total, rowM3.rate], [5, 9, 56], '박결석b: 5/9 · 56%');
    eq(rowM1.cells.slice(4, 7).map(c => c.text), ['O', '제외', 'O'], '김출석b 셀: 출석 O · 제외 제외');
    eq(rowM2.cells[1].text, 'O', '지각(03/04)도 O로 체크');
    eq(rowM2.cells[7].text, 'X', '결석(12/16) X');
    eq(rowM3.cells[6].text, '-', '미체크(12/12 주일) -');
    ok(rowLA.longAbsent && rowLA.attended === null && rowLA.total === null && rowLA.rate === null, '장기결석자: 별도 구분(출석/전체·출석률 제외)');
    const tbl15 = A.exportTableHtml(data15);
    has(tbl15, '<th class="att-x-name">이름</th><th class="att-x-count">출석/전체</th><th class="att-x-rate">출석률</th>', '첫 행 헤더: 이름 | 출석/전체 | 출석률 | 날짜...');
    has(tbl15, '01/07(수)', '헤더 날짜 MM/DD(요)');
    has(tbl15, '12/12(토) <span class="att-x-excl-tag">제외</span>', '제외일 열 헤더에 제외 표식');
    has(tbl15, '<span class="att-x-nm">' + C.esc(nm1_15) + '</span>', '첫 열 형제자매 이름(b/s)');
    has(tbl15, '장기결석', '장기결석자 별도 배지');
    has(tbl15, '<td class="att-x-count">9/9</td><td class="att-x-rate">100%</td>', '이름 바로 옆 출석/전체 · 출석률');
    has(tbl15, 'att-x-cell att-x-o', 'O 셀 클래스(초록)');
    has(tbl15, 'att-x-cell att-x-x', 'X 셀 클래스(빨강)');
    has(tbl15, 'att-x-excl-cell', '제외 셀 클래스(회색)');
    const exclTbl15 = A.exportExclTableHtml(data15);
    ok(exclTbl15.indexOf('제외일 · 사유') >= 0 && exclTbl15.indexOf('2026-12-12 (토)') >= 0 && exclTbl15.indexOf('청년회교제') >= 0 && exclTbl15.indexOf('동계 수련회') >= 0, '하단 제외일·사유 목록 표');
    // 기간·모임 필터에 따른 열/값 변화
    const dataSat15 = A.exportData({ from: '2026-01-01', to: '2026-12-20' }, 'sat');
    eq(dataSat15.columns.map(c => c.label), ['03/07(토)', '12/12(토)', '12/19(토)'], '모임 필터 sat → 토요일 기록 열만(제외일 포함)');
    const dec15 = A.exportData({ from: '2026-12-01', to: '2026-12-20' }, 'all');
    ok(dec15.columns.length === 6 && dec15.columns.every(c => c.date >= '2026-12-01'), '기간 선택(12월) → 12월 기록 열만');
    // 엑셀(.xls) HTML
    const xls15 = A.exportXls(range15, 'all');
    eq(A.exportXlsName('2026-01-01', '2026-12-20'), '동행부_출석통계_2026-01-01_2026-12-20.xls', '엑셀 파일명: 동행부_출석통계_<start>_<end>.xls');
    ok(xls15.charCodeAt(0) === 0xFEFF, '.xls UTF-8 BOM 시작');
    has(xls15, 'application/vnd.ms-excel; charset=utf-8', '.xls MIME 메타');
    has(xls15, 'x:Orientation="Landscape"', '.xls 가로(Landscape) 페이지 설정');
    has(xls15, '<x:FitWidth>1</x:FitWidth>', '.xls 1페이지 가로 맞춤 FitWidth 1');
    has(xls15, '@page{size:A4 landscape', '.xls A4 가로 @page');
    has(xls15, '이름', '.xls 이름 열');
    has(xls15, '출석/전체', '.xls 출석/전체 열');
    has(xls15, '출석률', '.xls 출석률 열');
    has(xls15, '12/12(토)', '.xls 날짜 열');
    has(xls15, '>제외<', '.xls 제외 값');
    has(xls15, '동계 수련회', '.xls 제외 사유');
    has(xls15, '>O<', '.xls O 값');
    has(xls15, '>X<', '.xls X 값');
    // 미리보기 모달 = 엑셀과 동일 표 + 다운로드 버튼
    A.openExportPreview();
    ok(!!doc.getElementById('attExportPreview') && !!doc.getElementById('attExportDownloadBtn') && doc.getElementById('attExportDownloadBtn').textContent.indexOf('엑셀(.xls) 다운로드') >= 0, '미리보기 모달(#attExportPreview) 상단 📥 엑셀(.xls) 다운로드 버튼');
    eq(Array.from(doc.querySelectorAll('#attExportTbl thead th')).map(t => t.textContent.replace(/\s+/g, ' ').trim()).slice(0, 3), ['이름', '출석/전체', '출석률'], '미리보기 표 헤더 = 이름·출석/전체·출석률');
    ok(doc.querySelectorAll('#attExportTbl thead th').length === 13 && doc.querySelectorAll('#attExportTbl tbody tr').length === 4, '미리보기 표: 열 13(3+10날짜) · 행 4명');
    ok(doc.getElementById('attExportSummary').textContent.indexOf('기록된 모임 9회 (제외 1회)') >= 0 && doc.getElementById('attExportSummary').textContent.indexOf('출석 대상 3명') >= 0, '미리보기 요약: 기록 모임·제외·출석 대상');
    has(doc.getElementById('attExportPreview').innerHTML, '동계 수련회', '미리보기 하단 제외일·사유 목록');
    // 엑셀 다운로드
    let dl15 = null;
    const origCreateURL = win.URL.createObjectURL, origClick15 = win.HTMLAnchorElement.prototype.click;
    win.URL.createObjectURL = () => 'blob:att-xls-15';
    win.URL.revokeObjectURL = () => {};
    win.HTMLAnchorElement.prototype.click = function () { dl15 = { download: this.download, href: this.href }; };
    const dlOk15 = A.downloadExport();
    ok(dlOk15 === true && !!dl15 && dl15.download === '동행부_출석통계_2026-01-01_2026-12-20.xls' && dl15.href === 'blob:att-xls-15', '다운로드 버튼 → 동행부_출석통계_<start>_<end>.xls 저장');
    ok(!!A.lastExport && A.lastExport.name === dl15.download && A.lastExport.mime === 'application/vnd.ms-excel;charset=utf-8' && A.lastExport.xls.indexOf('출석률') >= 0 && A.lastExport.xls.charCodeAt(0) === 0xFEFF, 'lastExport: 파일명·MIME·.xls 내용 보관');
    win.URL.createObjectURL = origCreateURL; win.HTMLAnchorElement.prototype.click = origClick15;
    C.closeModal();
    // 개인 상세 팝업 동일 표 + 필터·연도 연동
    A.openMemberDetail('m2');
    const dTblHead = Array.from(doc.querySelectorAll('#attDetailExportTbl thead th')).map(t => t.textContent.replace(/\s+/g, ' ').trim());
    ok(!!doc.getElementById('attDetailExportTbl') && dTblHead.slice(0, 3).join('|') === '이름|출석/전체|출석률' && dTblHead.length === 13, '개인 상세 팝업: 동일 표(이름|출석/전체|출석률|날짜...)');
    const dRow = doc.querySelector('#attDetailExportTbl tbody tr');
    ok(!!dRow && dRow.getAttribute('data-mid') === 'm2' && dRow.textContent.indexOf('8/9') >= 0 && dRow.textContent.indexOf('89%') >= 0 && !!dRow.querySelector('.att-x-excl-cell'), '개인 상세 표 행: ' + nm2_15 + ' 8/9 · 89% · 제외 셀');
    A.detailSetFilter('sat');
    const dHeadSat = Array.from(doc.querySelectorAll('#attDetailExportTbl thead th')).map(t => t.textContent.replace(/\s+/g, ' ').trim());
    ok(dHeadSat.length === 6 && dHeadSat[3].indexOf('03/07(토)') >= 0 && dHeadSat[5].indexOf('12/19(토)') >= 0, '개인 상세 표: 토 필터 → 토요일 열만(3열)');
    A.detailMoveYear(-1);
    ok(Array.from(doc.querySelectorAll('#attDetailExportTbl thead th')).length === 3 && doc.getElementById('attDetailExport').textContent.indexOf('2025년') >= 0, '개인 상세 표: 연도 이동(◀ 2025년) → 2025년 열 0개');
    A.detailMoveYear(1); A.detailSetFilter('all');
    C.closeModal(); if (A.detail) A.detail = null; await flush(4);

    /* (3) 회계 장부 보기 전용 → ✏️ 수정 편집 모드 */
    await C.db.set('together_accounting', accSnap15); await flush(4);
    Acc.state.ledgerEdit = false; Acc.state.ledgerEditBy = '';
    C.ui.tab = 'accounting'; C.ui.accView = 'ledger';
    const accEntry15 = Acc.entries()[0];
    Acc.state.month = accEntry15 ? accEntry15.date.slice(0, 7) : '2026-12';
    Acc.render(doc.getElementById('app'));
    ok(!doc.getElementById('accAddIncome') && !doc.getElementById('accAddExpense') && !!doc.getElementById('accEditBtn') && doc.getElementById('accEditBtn').textContent.indexOf('수정') >= 0 && !doc.getElementById('accEditDoneBtn'), '장부 기본 보기 전용: 추가 버튼 없음 · ✏️ 수정 버튼');
    ok(doc.querySelectorAll('#accLedger .acc-row-edit, #accLedger .acc-row-del').length === 0, '보기 모드: 각 줄 수정·삭제 버튼 숨김');
    if (accEntry15) {
      Acc.rowClick(accEntry15.id);
      ok(!!doc.getElementById('modalRoot').innerHTML && !doc.getElementById('accSaveBtn') && !doc.getElementById('accDelBtn') && doc.getElementById('modalRoot').textContent.indexOf('내역') >= 0, '보기 모드: 내역 클릭 → 보기 전용 상세(저장·삭제 없음)');
      C.closeModal();
    }
    ok(Acc.startLedgerEdit() === true && !!doc.getElementById('accEditDoneBtn') && doc.getElementById('accEditDoneBtn').textContent.indexOf('완료(보기 모드)') >= 0 && !!doc.getElementById('accAddIncome') && !!doc.getElementById('accAddExpense'), '✏️ 수정 → 편집 모드: ✅ 완료(보기 모드) · + 수입 추가 · + 지출 추가');
    const accRowsNow = doc.querySelectorAll('#accLedger .acc-row').length;
    ok(doc.querySelectorAll('#accLedger .acc-row-edit').length === accRowsNow && doc.querySelectorAll('#accLedger .acc-row-del').length === accRowsNow && accRowsNow >= 0, '편집 모드: 각 줄 ✏️·🗑 버튼 활성화');
    if (accEntry15) {
      Acc.rowClick(accEntry15.id);
      ok(!!doc.getElementById('accTitle') && !!doc.getElementById('accDelBtn'), '편집 모드: 내역 클릭 → 수정 모달');
      C.closeModal();
    }
    Acc.openForm('income');
    setInputs({ accDate: '2026-12-18', accTitle: '1223-15 테스트 수입', accAmount: '7,000', accMemo: '' });
    await Acc.saveForm(); await flush(5);
    const newAcc15 = Object.keys(fb.db.together_accounting).find(k => fb.db.together_accounting[k] && fb.db.together_accounting[k].title === '1223-15 테스트 수입');
    ok(!!newAcc15 && fb.db.together_accounting[newAcc15].amount === 7000, '편집 모드에서 수입 추가 저장');
    Acc.confirmDelete(newAcc15); doc.getElementById('confirmOk').click(); await flush(12);
    ok(!fb.db.together_accounting[newAcc15], '편집 모드에서 삭제 저장');
    Acc.endLedgerEdit();
    ok(!doc.getElementById('accAddIncome') && !!doc.getElementById('accEditBtn') && !doc.getElementById('accEditDoneBtn') && doc.querySelectorAll('#accLedger .acc-row-edit').length === 0, '✅ 완료(보기 모드) → 추가·수정·삭제 버튼 다시 숨김');
    // 부서원 차단
    Auth.logout(); await Auth.login('park', 'zzzz', true); await flush(4);
    C.ui.tab = 'accounting'; C.ui.accView = 'ledger'; Acc.state.month = accEntry15 ? accEntry15.date.slice(0, 7) : '2026-12';
    Acc.render(doc.getElementById('app'));
    ok(!doc.getElementById('accEditBtn') && !doc.getElementById('accAddIncome') && !!doc.getElementById('accReadonly'), '부서원: ✏️ 수정 버튼 없음 · 열람 전용');
    const memEdit15 = Acc.startLedgerEdit();
    ok(memEdit15 === false && !doc.getElementById('accAddIncome') && !Acc.isLedgerEditing(), '부서원: startLedgerEdit 직접 호출 차단');
    // 로그아웃 시 편집 모드 해제 · 임원/관리자도 기본 보기 전용에서 ✏️ 수정으로 시작
    Auth.logout(); await Auth.login('kim', 'abcd', true); await flush(4);
    C.ui.tab = 'accounting'; C.ui.accView = 'ledger'; Acc.render(doc.getElementById('app'));
    ok(!doc.getElementById('accAddIncome') && !!doc.getElementById('accEditBtn') && Acc.startLedgerEdit() === true && !!doc.getElementById('accAddIncome'), '임원: 기본 보기 전용 → ✏️ 수정 후 편집 가능');
    Auth.logout(); await Auth.login('choe', '5678', true); await flush(4);
    ok(!Acc.state.ledgerEdit && !Acc.state.ledgerEditBy, '로그아웃 시 장부 편집 모드 자동 해제');

    /* (4) 회비 납입 현황: 배지 직/비 축약+title 풀네임 · 장기결석자 숨김/해제 시 복귀(데이터 보존) */
    await C.db.set('together_members', memSnap15); await flush(4);
    await C.db.set('together_accounting/duesPaid/2026/m3/1', { paid: true, paidYm: '2026-12', amount: 10000, type: 'worker', paidAt: 1 }); await flush(4);
    C.ui.tab = 'accounting'; C.ui.accView = 'dues'; Acc.state.duesYear = 2026; Acc.render(doc.getElementById('app'));
    const b15 = ['m1', 'm2', 'm3'].map(id => { const el = doc.querySelector('#duesTable tr[data-mid="' + id + '"] .dues-badge'); return el ? { t: el.textContent, title: el.getAttribute('title'), aria: el.getAttribute('aria-label') } : null; });
    ok(b15.every(x => x && (x.t === '청' || x.t === '대') && (x.title === '청년' || x.title === '대학생') && x.aria === x.title), '회비 납입 현황: 이름 옆 배지 청/대(파랑/보라) · title·aria-label에 풀네임');
    await C.db.patch('together_members/m3', { longAbsent: true, longAbsentReason: '군복무' }); await flush(4);
    Acc.render(doc.getElementById('app'));
    ok(doc.querySelectorAll('#duesTable tbody tr').length === 2 && !doc.querySelector('#duesTable tr[data-mid="m3"]'), '장기결석자는 회비 납입 현황 표에서 숨김');
    ok(doc.getElementById('duesSummary').textContent.indexOf('장기결석 1명 숨김') >= 0, '숨긴 장기결석 인원 안내');
    ok(!!(fb.db.together_accounting.duesPaid && fb.db.together_accounting.duesPaid['2026'] && fb.db.together_accounting.duesPaid['2026'].m3 && fb.db.together_accounting.duesPaid['2026'].m3['1']), '숨겨도 과거 납입 내역(duesPaid)은 보존');
    await C.db.patch('together_members/m3', { longAbsent: false, longAbsentReason: '' }); await flush(4);
    Acc.render(doc.getElementById('app'));
    ok(doc.querySelectorAll('#duesTable tbody tr').length === 3 && !!doc.querySelector('#duesTable tr[data-mid="m3"]') && doc.querySelector('#duesTable tr[data-mid="m3"] .dues-cell.on[data-m="1"]'), '장기결석 해제 → 표에 다시 자동 표시(과거 납입 체크 유지)');
    // 원상 복구
    await C.db.del('together_accounting/duesPaid/2026/m3/1');
    await C.db.set('together_accounting', accSnap15); await flush(4);
    await C.db.del('together_members/m4');
    await C.db.set('together_members', memSnap15); await flush(4);
    await C.db.set('together_attendance', attSnap15); await flush(4);
    A.state.exp = null;
  }


  /* ============ 23. 1223-16: 교제록 첫 탭 일정(_types 종류 설정) + 출석 날짜 이동/요일 + 회비 이름 열 ============ */
  console.log('23) 1223-16 교제록 일정·종류 설정·출석 날짜 이동·회비 이름 열');
  {
    const E = C.events;
    ok(!!E && typeof E.viewHtml === 'function' && typeof E.openForm === 'function', '일정 모듈(TG.events) 로드');
    ok(C.PATHS.indexOf('together_events') >= 0, 'together_events 저장 경로 등록');
    has(D.RULES_SNIPPET, 'together_events', '보안 규칙 스니펫에 together_events 포함');
    has(idxHtml, 'events.js?v=1223-22', 'index.html events.js?v=1223-22 로드');
    ok(idxHtml.indexOf('events.js?v=1223-22') > idxHtml.indexOf('fellowship.js?v=1223-22'), 'events.js는 fellowship.js 뒤에 로드');
    has(swJs, "'events.js'", 'sw.js ASSETS에 events.js 포함');
    ok(idxHtml.indexOf('1223-15') < 0 && swJs.indexOf('1223-15') < 0 && coreTxt.indexOf('1223-15') < 0, 'index.html·sw.js·core.js에 1223-15 잔존 0');

    C.today = () => '2026-12-23'; // 수요일 고정
    if (C.data.together_events) { await C.db.del('together_events'); await flush(4); }
    E.state = { q: '', typeId: 'all', cal: false, ym: '' };
    E.open = {}; E.day = null; E.form = null;

    /* --- 기본 종류 3종 · _types 키 오인 방지 --- */
    eq(E.types().map(t => [t.id, t.name, t.color, t.bg]), [['church', '교회', '#2563eb', '#dbeafe'], ['youth', '청년회', '#16a34a', '#dcfce7'], ['together', '동행부', '#7c3aed', '#ede9fe']], '일정 종류 기본값 3종(교회·청년회·동행부)과 색');
    eq(E.all().length, 0, '일정 데이터 없을 때 0건');
    await C.db.set('together_events/_types', E.DEFAULT_TYPES.map(t => Object.assign({}, t))); await flush(4);
    eq(E.types().length, 3, '_types 저장 후 종류 3종');
    eq(E.all().length, 0, '_types 키는 일정으로 순회하지 않음(엄격 필터)');
    await C.db.set('together_events/_junk', { name: '메타값' }); await flush(4);
    eq(E.all().length, 0, '_로 시작하는 메타 키는 일정에서 제외');

    /* --- 교제록 4개 서브탭 · 기본 일정 --- */
    C.ui = { tab: 'home', fellowshipType: 'officer', mView: 'mine', aView: 'check' };
    C.lsSet(C.ROUTE_KEY, { tab: 'fellowship', fellowshipType: 'events', mView: 'mine', aView: 'check' });
    ok(C.restoreRoute(), '저장 경로 복원');
    eq(C.ui.fellowshipType, 'events', '새로고침 시 일정 서브탭 유지');
    C.home.goFellowship('events'); eq([C.ui.tab, C.ui.fellowshipType], ['fellowship', 'events'], '홈 교제록 바로가기에서 events 허용');
    F.setType('없는탭'); eq(C.ui.fellowshipType, 'events', '알 수 없는 서브탭 → 일정으로 안전 폴백');
    C.ui.tab = 'fellowship'; C.ui.fellowshipType = 'events'; C.app.render();
    eq(Array.from(doc.querySelectorAll('#app .f-seg .seg-btn')).map(b => b.getAttribute('data-ft')), ['events', 'dept', 'officer', 'visit'], '교제록 4개 서브탭 순서: 일정→부서→임원→심방');
    ok(doc.querySelector('#app .f-seg .seg-btn').textContent.indexOf('일정') >= 0, '첫 번째 서브탭 라벨 = 일정');
    ok(!!doc.getElementById('evSection') && !!doc.getElementById('evQ') && !!doc.getElementById('evCalBtn') && !!doc.getElementById('evAddBtn') && !!doc.getElementById('evTypesBtn'), '오너: 일정 화면 — 검색·📆 달력·➕ 추가·⚙️ 종류 설정');
    eq(Array.from(doc.querySelectorAll('#evFilter .ev-chip')).map(b => b.textContent.trim()), ['전체', '교회', '청년회', '동행부'], '종류별 필터 칩: 전체·교회·청년회·동행부');
    ok(doc.querySelectorAll('#evFilter .ev-chip .ev-dot').length === 3, '필터 칩 종류 색 점 표시');
    // 스와이프: 일정 ↔ 부서
    ok(C.swipeSubtab(1) && C.ui.fellowshipType === 'dept', '일정에서 왼쪽 스와이프 → 부서 교제록');
    ok(C.swipeSubtab(-1) && C.ui.fellowshipType === 'events', '부서 교제록에서 오른쪽 스와이프 → 일정');
    C.ui.tab = 'fellowship'; C.ui.fellowshipType = 'events'; C.app.render();

    /* --- 일정 추가(CRUD) --- */
    E.openForm();
    ok(!!doc.getElementById('evFormModal') && !!doc.getElementById('evTitle') && !!doc.getElementById('evType') && !!doc.getElementById('evStart') && !!doc.getElementById('evEnd') && !!doc.getElementById('evTime') && !!doc.getElementById('evPlace') && !!doc.getElementById('evNote') && !!doc.getElementById('evChkRows'), '일정 추가 폼: 제목·종류·시작·종료·시간·장소·메모·체크리스트');
    eq(Array.from(doc.querySelectorAll('#evType option')).map(o => o.textContent), ['교회', '청년회', '동행부'], '일정 종류 선택 옵션 3종');
    await E.saveForm(); await flush(4);
    has(doc.getElementById('toastRoot').textContent, '제목을 입력하세요.', '제목 없이 저장 → 검증 오류');
    ok(E.all().length === 0, '검증 실패 시 저장 안 됨');
    setInputs({ evTitle: '청년회 겨울 수련회', evType: 'youth', evStart: '2026-12-26', evEnd: '2026-12-27', evTime: '18:30', evPlace: '순천교회', evNote: '준비물 챙기기' });
    E.formAddRow('차량 준비'); E.formAddRow('식사 준비');
    await E.saveForm(); await flush(8);
    let evList = Object.entries(fb.db.together_events).filter(([k, v]) => k.charAt(0) !== '_' && v && v.title === '청년회 겨울 수련회');
    eq(evList.length, 1, '일정 추가 저장');
    const evId = evList[0][0], rec0 = evList[0][1];
    eq([rec0.typeId, rec0.start, rec0.end, rec0.time, rec0.place, rec0.note], ['youth', '2026-12-26', '2026-12-27', '18:30', '순천교회', '준비물 챙기기'], '일정 필드 저장(종류·시작·종료·시간·장소·메모)');
    eq(rec0.checklist, [{ text: '차량 준비', done: false }, { text: '식사 준비', done: false }], '준비 체크리스트 저장 [{text,done}]');
    eq([rec0.author, rec0.authorKey], ['최성영', ownerKey], '작성자·작성자 key 기록');
    ok(rec0.createdAt > 0 && !doc.getElementById('modalRoot').innerHTML, '작성시각 기록 · 저장 후 모달 닫힘');
    ok(E.all().length === 1, '일정 1건만 순회(_types 메타 제외)');

    // 과거 일정·오늘 일정 시드
    await C.db.post('together_events', { title: '교회 송년 감사예배', typeId: 'church', start: '2026-12-20', end: '', time: '', place: '본당', note: '감사 나눔', checklist: [{ text: '방송실', done: true }], author: '최성영', authorKey: ownerKey, createdAt: 100 }); await flush(4);
    const pastId = E.all().filter(e => e.title === '교회 송년 감사예배')[0].id;
    await C.db.post('together_events', { title: '동행부 정기 모임', typeId: 'together', start: '2026-12-23', end: '', time: '19:00', place: '청년부실', note: '', checklist: [], author: '최성영', authorKey: ownerKey, createdAt: 200 }); await flush(4);
    await C.db.post('together_events', { title: '청년회 성탄 나눔', typeId: 'youth', start: '2026-12-26', end: '', time: '15:00', place: '청년부실', note: '케이크 나눔', checklist: [], author: '최성영', authorKey: ownerKey, createdAt: 300 }); await flush(4);
    eq(E.all().length, 4, '일정 4건(_types 제외)');
    const evItems = E.all();
    const multiEv = evItems.filter(e => e.id === evId)[0];
    const pastEv = evItems.filter(e => e.id === pastId)[0];
    ok(E.isPast(pastEv) === true && E.isPast(multiEv) === false, '지난 일정 판별(end < today)');
    eq(E.endsOn(multiEv), '2026-12-27', '여러 날 일정 종료일 = end');
    eq(E.statusBadge(pastEv).text, '지난 일정', '지난 일정 배지');
    eq(E.statusBadge(multiEv).text, 'D-3', '예정 일정 D-3 배지');
    eq(E.statusBadge({ start: '2026-12-22', end: '2026-12-24' }).text, '진행 중', '진행 중 배지');
    eq(E.statusBadge({ start: '2026-12-23', end: '' }).text, '오늘', '오늘 일정 배지');
    eq(E.sorted(evItems).map(e => e.title), ['동행부 정기 모임', '청년회 성탄 나눔', '청년회 겨울 수련회', '교회 송년 감사예배'], '진행 중/예정 우선 정렬(다가오는 순) → 지난 일정은 뒤로');
    C.app.render();
    ok(doc.getElementById('ev-card-' + pastId).textContent.indexOf('지난 일정') >= 0 && doc.getElementById('ev-card-' + pastId).classList.contains('is-past'), '카드에 지난 일정 배지·스타일');
    ok(doc.getElementById('ev-card-' + evId).textContent.indexOf('12/26 (토) ~ 12/27 (일)') >= 0 && doc.getElementById('ev-card-' + evId).textContent.indexOf('2일간') >= 0, '카드 날짜: 여러 날 12/26 (토) ~ 12/27 (일) (2일간)');
    ok(doc.getElementById('ev-card-' + pastId).textContent.indexOf('교회') >= 0 && doc.getElementById('ev-card-' + pastId).classList.contains('collapsed') && doc.getElementById('ev-card-' + pastId).querySelector('.ev-card-detail').hidden, '카드 종류 배지 + 기본 접힘(상세 숨김)');

    /* --- 검색 · 종류 필터 --- */
    E.state.q = '수련회'; eq(E.filtered().map(e => e.id), [evId], '검색: 제목 일치');
    E.state.q = '본당'; eq(E.filtered().map(e => e.id), [pastId], '검색: 장소 일치');
    E.state.q = '방송실'; eq(E.filtered().map(e => e.id), [pastId], '검색: 체크리스트 항목 일치');
    E.state.q = '없는말'; eq(E.filtered().length, 0, '검색: 불일치 0건');
    E.state.q = '';
    E.setTypeFilter('youth'); eq(E.filtered().map(e => e.title), ['청년회 성탄 나눔', '청년회 겨울 수련회'], '종류 필터: 청년회 2건(같은 날은 먼저 등록 순)');
    ok(doc.querySelector('#evFilter .ev-chip[data-tid="youth"]').classList.contains('active'), '선택한 종류 필터 칩 활성');
    E.setTypeFilter('all'); eq(E.filtered().length, 4, '종류 필터 전체 = 4건');

    /* --- 달력 보기 --- */
    E.toggleCal();
    ok(E.state.cal === true && E.state.ym === '2026-12' && !!doc.getElementById('evCal') && doc.getElementById('evCalLabel').textContent === '2026년 12월', '📆 달력 토글 → 2026년 12월 달력');
    ok(!!doc.getElementById('evCalPrev') && !!doc.getElementById('evCalNext') && doc.querySelectorAll('#evCal .ev-cal-cell[data-date]').length === 31, '달력 월 이동 버튼 · 12월 31칸');
    eq(E.calDays('2026-12').filter(x => x === null).length, 4, '달력 셀: 12월(화요일 시작) 앞 빈칸 2 + 뒤 빈칸 2 = 7열 정렬');
    ok(E.eventsOnDay('2026-12-26').length === 2 && E.eventsOnDay('2026-12-27').map(e => e.id).join() === evId && E.eventsOnDay('2026-12-25').length === 0, '달력 날짜 매칭: 여러 날 일정이 26·27일 모두 해당');
    /* 1223-18: 여러 날 일정은 주 단위 연속 가로 막대(전주/다음 주 이어짐은 직각) */
    const barW1 = doc.querySelector('.ev-cal-bar[data-eid="' + evId + '"][data-date="2026-12-26"]');
    const barW2 = doc.querySelector('.ev-cal-bar[data-eid="' + evId + '"][data-date="2026-12-27"]');
    ok(!!barW1 && !!barW2 && barW1.getAttribute('data-colstart') === '7' && barW1.getAttribute('data-colspan') === '1' && barW1.classList.contains('cont-r') && !barW1.classList.contains('cont-l'), '달력 막대: 12/26(토) 주 → 7열 1칸 막대 · 다음 주로 이어짐(우측 직각)');
    ok(barW2.getAttribute('data-colstart') === '1' && barW2.getAttribute('data-colspan') === '1' && barW2.classList.contains('cont-l') && !barW2.classList.contains('cont-r'), '달력 막대: 12/27(일) 주 → 1열 1칸 막대 · 전주에서 이어짐(좌측 직각)');
    const sameDayBars = Array.from(doc.querySelectorAll('.ev-cal-bar[data-start="2026-12-26"]'));
    ok(sameDayBars.length === 2 && new Set(sameDayBars.map(b => b.getAttribute('data-lane'))).size === 2, '같은 주 같은 칸 겹침 일정 → 다른 세로 레인(충돌 회피)');
    ok(doc.querySelector('.ev-cal-bar[data-eid="' + pastId + '"]').classList.contains('past'), '달력: 지난 일정 막대 흐리게');
    ok(!!doc.querySelector('.ev-cal-cell[data-date="2026-12-25"].holiday .ev-cal-holi') && doc.querySelector('.ev-cal-cell[data-date="2026-12-25"] .ev-cal-holi').textContent === '성탄절', '달력: 12/25 성탄절 공휴일 이름 표시');
    ok(doc.querySelector('.ev-cal-cell[data-date="2026-12-20"].sun') && doc.querySelector('.ev-cal-cell[data-date="2026-12-26"].sat'), '달력: 일요일 .sun · 토요일 .sat 클래스');
    E.moveCal(1); eq(doc.getElementById('evCalLabel').textContent, '2027년 1월', '달력 ▶ 다음 달');
    E.moveCal(-2); eq(doc.getElementById('evCalLabel').textContent, '2026년 11월', '달력 ◀ 이전 달');
    E.moveCal(1); eq(doc.getElementById('evCalLabel').textContent, '2026년 12월', '달력 12월 복귀');

    /* --- 날짜 칸/칩 탭 → #evDaySheet 팝업 · 카드로 이동 · 뒤로가기 --- */
    E.openDay('2026-12-26');
    ok(!!doc.getElementById('evDaySheet') && doc.body.classList.contains('sheet-open'), '날짜 칸 탭 → #evDaySheet 팝업');
    has(doc.getElementById('evDayTitle').textContent, '2026년 12월 26일 (토)', '팝업 제목 = 날짜+요일');
    has(doc.getElementById('evDayTitle').textContent, '2건', '팝업 제목 = 그날 일정 건수');
    const dayTxt = doc.getElementById('evDayBody').textContent;
    ok(dayTxt.indexOf('청년회 겨울 수련회') >= 0 && dayTxt.indexOf('청년회 성탄 나눔') >= 0 && dayTxt.indexOf('차량 준비') >= 0 && dayTxt.indexOf('케이크 나눔') >= 0 && dayTxt.indexOf('카드로 이동') >= 0, '팝업: 그날 일정 전체 목록·내용·체크리스트·카드로 이동');
    ok(doc.querySelectorAll('#evDayBody .ev-day-item').length === 2, '팝업: 그날 일정 2건');
    E.openDay('2026-12-26', evId);
    ok(doc.querySelector('#evDayBody .ev-day-item').getAttribute('data-eid') === evId, '칩 탭 focus 일정이 맨 위에 표시');
    E.closeDay();
    ok(!doc.getElementById('evDaySheet') && E.day === null && !doc.body.classList.contains('sheet-open'), '팝업 닫기 → 시트 제거');
    E.openDay('2026-12-27');
    ok(!!doc.getElementById('evDaySheet') && doc.getElementById('evDayBody').textContent.indexOf('청년회 겨울 수련회') >= 0, '여러 날 일정: 둘째 날 셀에서도 같은 일정 팝업');
    if (C._ignorePop) C._ignorePop = 0;
    win.history.back(); await flush(20);
    ok(E.day === null && !doc.getElementById('evDaySheet') && C.ui.tab === 'fellowship' && C.ui.fellowshipType === 'events', '뒤로가기(popstate) → 팝업만 닫히고 일정 화면 유지');
    E.openDay('2026-12-26');
    E.openDay('2026-12-26', pastId === evId ? pastId : E.all().filter(e => e.title === '청년회 성탄 나눔')[0].id);
    ok(!!doc.getElementById('evDaySheet') && doc.querySelector('#evDayBody .ev-day-item').getAttribute('data-eid') !== evId, '다른 칩 탭 → 같은 팝업 내용만 교체');
    const goRes = E.goToCard(evId);
    ok(goRes === true && E.day === null && !doc.getElementById('evDaySheet') && E.open[evId] === true && doc.getElementById('ev-card-' + evId).classList.contains('open'), '카드로 이동 → 팝업 닫고 해당 카드 펼침·이동');
    E.closeDay();

    /* --- 체크리스트: 체크·추가·삭제 (카드에서 바로) --- */
    ok(!!doc.getElementById('evChkAdd_' + evId) && !!doc.getElementById('evChkBox_' + evId + '_0'), '펼친 카드: 체크박스·빠른 추가 입력칸');
    E.toggleCheck(evId, 0, true); await flush(4);
    eq(fb.db.together_events[evId].checklist, [{ text: '차량 준비', done: true }, { text: '식사 준비', done: false }], '체크리스트 체크 → checklist[0].done=true');
    doc.getElementById('evChkAdd_' + evId).value = '기도제목 나누기';
    E.addCheck(evId); await flush(4);
    eq(fb.db.together_events[evId].checklist.map(x => x.text), ['차량 준비', '식사 준비', '기도제목 나누기'], '체크리스트 항목 추가');
    E.removeCheck(evId, 1); await flush(4);
    eq(fb.db.together_events[evId].checklist, [{ text: '차량 준비', done: true }, { text: '기도제목 나누기', done: false }], '체크리스트 항목 삭제');
    C.app.render();
    has(doc.getElementById('ev-card-' + evId).textContent, '1/2', '카드 체크리스트 진행 1/2 표시');

    /* --- 일정 수정 --- */
    E.openForm(evId);
    ok(doc.getElementById('evFormModal').textContent.indexOf('일정 수정') >= 0 && doc.getElementById('evTitle').value === '청년회 겨울 수련회', '일정 수정 폼 열림(기존 값)');
    eq(doc.querySelectorAll('#evChkRows .ev-chk-edit-row').length, 2, '수정 폼: 기존 체크리스트 2행');
    eq(doc.querySelector('#evChkRows .ev-chk-edit-row').getAttribute('data-done'), '1', '수정 폼: 체크 상태 data-done 보존');
    setInputs({ evTitle: '청년회 겨울 수련회(수정)', evEnd: '2026-12-28' });
    await E.saveForm(); await flush(6);
    eq([fb.db.together_events[evId].title, fb.db.together_events[evId].end], ['청년회 겨울 수련회(수정)', '2026-12-28'], '일정 수정 저장');
    ok(fb.db.together_events[evId].updatedAt > 0 && fb.db.together_events[evId].updatedBy === '최성영', '수정 시각·수정자 기록');
    ok(Object.keys(fb.db.together_events).filter(k => k.charAt(0) !== '_' && fb.db.together_events[k].title === '청년회 겨울 수련회(수정)').length === 1, '수정은 새 일정을 만들지 않음');
    // 종료일 < 시작일 검증
    E.openForm(evId); setInputs({ evEnd: '2026-12-01' }); await E.saveForm(); await flush(4);
    has(doc.getElementById('toastRoot').textContent, '종료일은 시작일보다 빠를 수 없습니다.', '종료일 < 시작일 검증 오류');
    eq(E.form.id, evId, '검증 오류 시 폼 유지');
    C.closeModal(); if (E.form) E.form = null; await flush(2);

    /* --- 일정 복사 --- */
    E.openForm(null, evId);
    ok(doc.getElementById('evFormModal').textContent.indexOf('일정 복사') >= 0 && doc.getElementById('evTitle').value === '청년회 겨울 수련회(수정) (복사)', '일정 복사 폼: 제목 (복사)');
    eq(Array.from(doc.querySelectorAll('#evChkRows .ev-chk-edit-row')).map(r => r.getAttribute('data-done')), ['0', '0'], '복사 시 체크 상태 초기화');
    const beforeCopy = E.all().length;
    setInputs({ evStart: '2027-01-09', evEnd: '' });
    await E.saveForm(); await flush(8);
    const copied = E.all().filter(e => e.title === '청년회 겨울 수련회(수정) (복사)')[0];
    ok(!!copied && copied.id !== evId && copied.start === '2027-01-09' && copied.end === '' && copied.typeId === 'youth', '복사 저장 → 새 날짜의 새 일정 생성');
    eq(copied.checklist, [{ text: '차량 준비', done: false }, { text: '기도제목 나누기', done: false }], '복사본 체크리스트: 텍스트 유지·체크 초기화');
    eq(E.all().length, beforeCopy + 1, '복사 후 일정 +1');

    /* --- 일정 종류 설정: 추가·이름/색 변경·삭제(미분류 안전 표시) --- */
    E.openTypes();
    ok(!!doc.getElementById('evTypesModal') && !!doc.getElementById('evTypesBody') && !!doc.getElementById('evTypeNewName') && !!doc.getElementById('evTypeAddBtn'), '⚙️ 종류 설정 모달(#evTypesModal)');
    eq(doc.querySelectorAll('#evTypesBody .ev-type-row').length, 3, '종류 설정 모달: 기본 3종 행');
    eq(doc.querySelectorAll('#evTypesBody .ev-type-row .ev-swatch').length, 24, '종류별 색상 프리셋 8개(3종×8)');
    setInputs({ evTypeNewName: '특별집회' });
    E.setNewColor('amber');
    const addedType = E.addType(); await flush(6);
    ok(!!addedType && E.types().length === 4 && E.types()[3].name === '특별집회' && E.types()[3].color === '#d97706' && E.types()[3].bg === '#fef3c7', '종류 추가: 이름+색상 프리셋(주황)');
    eq(fb.db.together_events._types.length, 4, '_types에 종류 목록 저장');
    ok(doc.querySelectorAll('#evTypesBody .ev-type-row').length === 4 && !!doc.getElementById('evTypeName_' + addedType.id), '종류 추가 후 모달 갱신');
    ok(E.all().length === beforeCopy + 1, '_types 변경이 일정 수에 섞이지 않음');
    ok(E.renameType(addedType.id, '특별 행사') === true, '종류 이름 변경');
    eq(E.types()[3].name, '특별 행사', '종류 이름 변경 저장');
    ok(E.renameType(addedType.id, '교회') === false && E.types()[3].name === '특별 행사', '중복 이름 변경 차단');
    has(doc.getElementById('toastRoot').textContent, '같은 이름의 종류가 이미 있습니다.', '중복 이름 안내 토스트');
    ok(E.setTypeColor(addedType.id, 'teal') === true && E.types()[3].color === '#0891b2' && E.types()[3].bg === '#cffafe', '종류 색 변경(청록)');
    eq(fb.db.together_events._types[3].color, '#0891b2', '_types에 변경 색 저장');
    // 새 종류로 일정 추가 → 종류 삭제 시 미분류로 안전 표시
    await C.db.post('together_events', { title: '특별 새벽기도', typeId: addedType.id, start: '2026-12-30', end: '', time: '06:00', place: '본당', note: '', checklist: [], author: '최성영', authorKey: ownerKey, createdAt: 400 }); await flush(4);
    E.refresh();
    const specialEv = E.all().filter(e => e.title === '특별 새벽기도')[0];
    eq(E.typeOf(specialEv).name, '특별 행사', '새 종류 일정 표시');
    ok(doc.getElementById('ev-card-' + specialEv.id).textContent.indexOf('특별 행사') >= 0, '카드에 새 종류 배지 표시');
    E.openTypes(); // 모달 최신화
    E.confirmDeleteType(addedType.id);
    ok(!!doc.getElementById('confirmOk'), '종류 삭제 확인 모달');
    has(doc.querySelector('.confirm-msg').textContent, '일정 1건은 미분류로 표시됩니다', '종류 삭제 확인 문구: 사용 중 일정 미분류 안내');
    doc.getElementById('confirmOk').click(); await flush(10);
    eq(E.types().map(t => t.name), ['교회', '청년회', '동행부'], '종류 삭제 → 3종');
    ok(!fb.db.together_events._types.some(t => t.id === addedType.id), '_types에서 삭제 저장');
    eq(E.typeOf(specialEv).name, '미분류', '삭제된 종류를 쓰던 일정 → 미분류 안전 표시');
    eq(E.typeOf(specialEv).color, '#64748b', '미분류 색상(회색)');
    ok(doc.querySelector('#evFilter .ev-chip[data-tid=""]') !== null && doc.querySelector('#evFilter .ev-chip[data-tid=""]').textContent.indexOf('미분류') >= 0, '미분류 일정이 있으면 미분류 필터 칩 표시');
    ok(doc.getElementById('ev-card-' + specialEv.id).textContent.indexOf('미분류') >= 0, '카드에 미분류 배지 표시');
    E.setTypeFilter(''); eq(E.filtered().map(e => e.id), [specialEv.id], '미분류 필터에 해당 일정만 표시');
    E.setTypeFilter('all');
    ok(!!doc.getElementById('evTypesModal'), '종류 삭제 후 종류 설정 모달 유지');
    // 마지막 남은 종류는 삭제 불가
    const typesBackup = E.types().map(t => Object.assign({}, t));
    E._saveTypes([typesBackup[0]]); await flush(4);
    ok(E.deleteType(typesBackup[0].id) === false && E.types().length === 1, '마지막 남은 종류는 삭제 차단');
    E._saveTypes(typesBackup); await flush(4);
    eq(E.types().length, 3, '종류 목록 원복');
    C.closeModal(); await flush(2);

    /* --- 일정 삭제 --- */
    E.confirmDelete(copied.id);
    ok(!!doc.getElementById('confirmOk'), '일정 삭제 확인 모달');
    doc.getElementById('confirmOk').click(); await flush(12);
    ok(!fb.db.together_events[copied.id] && !E.all().some(e => e.id === copied.id), '일정 삭제 저장');
    ok(E.open[copied.id] === undefined, '삭제한 일정 펼침 상태 정리');

    /* --- 부서원(member): 열람 전용 --- */
    Auth.logout(); await Auth.login('park', 'zzzz', true); await flush(6);
    eq(C.ui.fellowshipType, 'events', '로그아웃·재로그인 후 교제록 기본 서브탭 = 일정(events)');
    C.ui.tab = 'fellowship'; C.ui.fellowshipType = 'events'; E.state.q = ''; E.state.typeId = 'all'; E.state.cal = false; C.app.render();
    ok(!doc.getElementById('evAddBtn') && !doc.getElementById('evTypesBtn') && !!doc.getElementById('evCalBtn') && !!doc.getElementById('evQ') && doc.getElementById('evSection').textContent.indexOf('열람 전용') >= 0, '부서원: ➕ 추가·⚙️ 종류 설정 버튼 없음 · 검색·달력·열람 전용 표시');
    ok(!doc.querySelector('#evList .ev-card-acts') && !doc.querySelector('#evList .ev-chk-add') && !doc.querySelector('#evList .ev-chk-del'), '부서원: 수정·복사·삭제·체크 추가 버튼 미표시');
    const memChkBox = doc.querySelector('#evList .ev-chk-box');
    ok(!!memChkBox && memChkBox.disabled === true, '부서원: 체크리스트 체크박스 비활성');
    E.form = null;
    E.openForm(); ok(E.form === null && !doc.getElementById('evFormModal'), '부서원: 일정 추가 직접 호출 차단');
    E.openForm(evId); ok(E.form === null, '부서원: 일정 수정 직접 호출 차단');
    E.openTypes(); ok(!doc.getElementById('evTypesModal'), '부서원: 종류 설정 직접 호출 차단');
    ok(E.addType('몰래') === null && E.types().length === 3, '부서원: 종류 추가 차단');
    ok(E.renameType('church', '몰래') === false && E.typeById('church').name === '교회', '부서원: 종류 이름 변경 차단');
    ok(E.setTypeColor('church', 'red') === false && E.typeById('church').color === '#2563eb', '부서원: 종류 색 변경 차단');
    ok(E.deleteType('church') === false && !!E.typeById('church'), '부서원: 종류 삭제 차단');
    const chkBeforeMem = JSON.stringify(fb.db.together_events[evId].checklist);
    E.toggleCheck(evId, 1, true); await flush(4);
    E.addCheck(evId); await flush(4);
    E.removeCheck(evId, 0); await flush(4);
    eq(JSON.stringify(fb.db.together_events[evId].checklist), chkBeforeMem, '부서원: 체크리스트 체크·추가·삭제 차단');
    E.confirmDelete(evId);
    ok(!doc.getElementById('confirmOk') && !!fb.db.together_events[evId], '부서원: 일정 삭제 차단');
    E.toggleCal(); ok(!!doc.getElementById('evCal'), '부서원: 달력 보기 가능');
    E.openDay('2026-12-26');
    ok(!!doc.getElementById('evDaySheet') && doc.getElementById('evDayBody').textContent.indexOf('청년회 겨울 수련회(수정)') >= 0, '부서원: 날짜 팝업 열람 가능');
    E.closeDay(); E.toggleCal();
    Auth.logout(); await Auth.login('choe', '5678', true); await flush(6);

    /* --- 출석체크: 요일 표시 · ◀▶ 수·토·일 이동 · 날짜↔모임 버튼 양방향 · 제외 버튼 위치 --- */
    C.ui.tab = 'meeting'; C.ui.aView = 'check'; A.initState();
    A.state.checkDate = '2026-12-23'; A.state.checkSession = 'wed'; A.state.exclPanel = false;
    A.render(doc.getElementById('app'));
    ok(!!doc.getElementById('attDatePrev') && !!doc.getElementById('attDateNext') && !!doc.getElementById('attDateDow'), '출석체크 ◀·▶ 버튼 + 요일 표시');
    eq(doc.getElementById('attDateDow').textContent, '(수)', '날짜 옆 요일 (수)');
    has(doc.getElementById('attDatePrev').getAttribute('onclick'), 'stepCheckDate(-1)', '◀ 이전 수·토·일 버튼 연결');
    has(doc.getElementById('attDateNext').getAttribute('onclick'), 'stepCheckDate(1)', '▶ 다음 수·토·일 버튼 연결');
    const attH = doc.getElementById('app').innerHTML;
    ok(attH.indexOf('id="attExclToggleBtn"') >= 0 && attH.indexOf('id="attExclToggleBtn"') < attH.indexOf('class="seg sess-seg"') && attH.indexOf('id="attExclToggleBtn"') > attH.indexOf('id="attDate"'), '🚫 출석일 제외 버튼이 날짜 줄·수·토·일 모임 버튼 줄 위에 배치');
    // 모임 버튼 → 같은 주 해당 요일 날짜로 이동
    A.setCheckSession('sat');
    eq([A.state.checkDate, A.state.checkSession], ['2026-12-26', 'sat'], '12/23(수)에서 청년회교제 버튼 → 같은 주 토요일 12/26');
    eq(doc.getElementById('attDate').value, '2026-12-26', '모임 버튼 클릭 후 날짜 입력 = 2026-12-26');
    eq(doc.getElementById('attDateDow').textContent, '(토)', '요일 표시 (토)');
    ok(!doc.querySelector('.sess-btn[data-sess="sat"]').classList.contains('active') === false, '청년회교제 버튼 활성');
    A.setCheckSession('sun');
    eq([A.state.checkDate, A.state.checkSession], ['2026-12-27', 'sun'], '청년회교제(12/26)에서 주일말씀 버튼 → 같은 주 일요일 12/27');
    eq(doc.getElementById('attDateDow').textContent, '(일)', '요일 표시 (일)');
    A.setCheckSession('wed');
    eq([A.state.checkDate, A.state.checkSession], ['2026-12-23', 'wed'], '주일말씀(12/27)에서 수요말씀 버튼 → 같은 주 수요일 12/23');
    eq(doc.getElementById('attDateDow').textContent, '(수)', '요일 표시 (수)');
    // ▶ 다음 수·토·일
    A.state.checkDate = '2026-12-23'; A.state.checkSession = 'wed'; A.render(doc.getElementById('app'));
    A.stepCheckDate(1); eq([A.state.checkDate, A.state.checkSession], ['2026-12-26', 'sat'], '▶ 12/23(수) → 12/26(토) (모임 자동 sat)');
    eq(doc.getElementById('attDateDow').textContent, '(토)', '▶ 이동 후 요일 (토)');
    ok(doc.querySelector('.sess-btn[data-sess="sat"]').classList.contains('active'), '▶ 이동 후 청년회교제 버튼 활성');
    A.stepCheckDate(1); eq([A.state.checkDate, A.state.checkSession], ['2026-12-27', 'sun'], '▶ 12/26(토) → 12/27(일) (모임 자동 sun)');
    ok(doc.querySelector('.sess-btn[data-sess="sun"]').classList.contains('active'), '▶ 이동 후 주일말씀 버튼 활성');
    A.stepCheckDate(1); eq([A.state.checkDate, A.state.checkSession], ['2026-12-30', 'wed'], '▶ 12/27(일) → 12/30(수) (모임 자동 wed)');
    eq(doc.getElementById('attDateDow').textContent, '(수)', '▶ 이동 후 요일 (수)');
    // ◀ 이전 수·토·일
    A.state.checkDate = '2026-12-23'; A.state.checkSession = 'wed'; A.render(doc.getElementById('app'));
    A.stepCheckDate(-1); eq([A.state.checkDate, A.state.checkSession], ['2026-12-20', 'sun'], '◀ 12/23(수) → 12/20(일) (모임 자동 sun)');
    eq(doc.getElementById('attDateDow').textContent, '(일)', '◀ 이동 후 요일 (일)');
    A.stepCheckDate(-1); eq([A.state.checkDate, A.state.checkSession], ['2026-12-19', 'sat'], '◀ 12/20(일) → 12/19(토) (모임 자동 sat)');
    A.stepCheckDate(-1); eq([A.state.checkDate, A.state.checkSession], ['2026-12-16', 'wed'], '◀ 12/19(토) → 12/16(수) (모임 자동 wed)');
    // 날짜 직접 변경 → 요일이 수/토/일이면 모임 자동 일치, 다른 요일이면 기존 모임 유지
    A.state.checkDate = '2026-12-19'; A.state.checkSession = 'sat';
    A.setCheckDate('2026-12-27'); eq([A.state.checkDate, A.state.checkSession], ['2026-12-27', 'sun'], '날짜 직접 변경(일) → 주일말씀 자동 일치');
    A.setCheckDate('2026-12-26'); eq(A.state.checkSession, 'sat', '날짜 직접 변경(토) → 청년회교제 자동 일치');
    A.setCheckDate('2026-12-23'); eq(A.state.checkSession, 'wed', '날짜 직접 변경(수) → 수요말씀 자동 일치');
    A.setCheckDate('2026-12-22'); eq([A.state.checkDate, A.state.checkSession], ['2026-12-22', 'wed'], '비모임 요일(화) 선택 → 기존 모임 유지');
    eq(doc.getElementById('attDateDow').textContent, '(화)', '비모임 요일도 요일 표시 (화)');
    ok(doc.querySelector('.sess-btn[data-sess="wed"]').classList.contains('active'), '비모임 요일: 기존 수요말씀 버튼 유지');

    /* --- 회비 납입 현황: 이름 열 축소 CSS --- */
    const css16 = fs.readFileSync(path.join(ROOT, 'styles.css'), 'utf8');
    has(css16, '.dues-tbl thead th.dues-name-th { min-width: 82px; max-width: 112px; padding: 6px 5px; }', '회비 이름 헤더 열 축소 CSS(min 82px·padding 6px 5px)');
    has(css16, '.dues-name-cell { min-width: 82px; max-width: 112px; padding: 6px 5px; font-size: 12px; }', '회비 이름 셀 열 축소 CSS(min 82px·padding 6px 5px)');
    has(css16, '.dues-tbl { min-width: 500px; }', '회비 표 최소 폭 500px(월 칸 최대한 표시)');
    has(css16, '.dues-tbl .dues-td { padding: 4px 1px; }', '회비 월 칸 패딩 축소');
    ok(css16.lastIndexOf('.dues-name-cell { min-width: 82px') > css16.indexOf('.dues-name-cell { position: sticky; left: 0; z-index: 2;'), '이름 열 축소 규칙이 기존 128px 규칙 뒤에 적용');
    C.ui.tab = 'accounting'; C.ui.accView = 'dues'; Acc.state.duesYear = 2026; Acc.render(doc.getElementById('app'));
    ok(!!doc.querySelector('#duesTable .dues-name-cell') && doc.querySelectorAll('#duesTable .dues-td').length >= 12, '회비 납입 현황 표: 이름 셀 + 1~12월 칸 렌더');
    C.ui.tab = 'home';
  }

  /* ============ 24. 1223-17: 모바일 컴팩트 최적화 + 태블릿(768)·PC(1200+) 반응형 ============ */
  console.log('24) 1223-17 컴팩트 최적화·태블릿·PC 반응형');
  {
    const css17 = fs.readFileSync(path.join(ROOT, 'styles.css'), 'utf8');
    const idx17 = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
    const sw17 = fs.readFileSync(path.join(ROOT, 'sw.js'), 'utf8');
    const core17 = fs.readFileSync(path.join(ROOT, 'core.js'), 'utf8');
    has(idx17, 'styles.css?v=1223-22', 'index.html styles.css 캐시 1223-22');
    has(idx17, 'app.js?v=1223-22', 'index.html app.js?v=1223-22');
    has(sw17, 'together-v1223-22', 'sw.js CACHE together-v1223-22');
    eq(C.VERSION, '1223-22', 'core VERSION 1223-22');
    ok(idx17.indexOf('1223-16') < 0 && sw17.indexOf('1223-16') < 0 && core17.indexOf('1223-16') < 0, 'index.html·sw.js·core.js에 1223-16 잔존 0');

    /* --- 모바일 컴팩트: 여백·패딩·버튼 높이 --- */
    has(css17, '.app-main { padding: 9px 10px 18px; }', '컴팩트: .app-main 패딩 축소(9px 10px)');
    has(css17, '.card { padding: 12px; margin-bottom: 9px; border-radius: 14px; }', '컴팩트: .card 패딩 12px·하단 margin 9px');
    has(css17, '.card-head { gap: 6px; margin-bottom: 6px; }', '컴팩트: 카드 헤더 gap·margin 축소');
    has(css17, '.seg-btn { padding: 7px 3px; min-height: 34px; border-radius: 8px; }', '컴팩트: 세그먼트 버튼 34px 슬림');
    has(css17, '.chip { padding: 4px 9px; min-height: 32px; font-size: 12px; }', '컴팩트: 필터 칩 32px 슬림');
    has(css17, '.att-row { padding: 7px 0; gap: 6px; }', '컴팩트: 출석 줄 간격 축소');
    has(css17, '.mission-sum { padding: 9px 10px; margin-bottom: 6px;', '컴팩트: 미션 요약 카드 슬림');
    has(css17, '.home-hero { padding: 13px 14px 11px; margin-bottom: 9px;', '컴팩트: 홈 히어로 축소');
    has(css17, '.ev-card { padding: 9px 10px; margin-bottom: 7px; }', '컴팩트: 일정 카드 슬림');
    has(css17, '.fcard-sum { padding: 9px 10px; min-height: 46px; }', '컴팩트: 교제록 카드 요약 줄 슬림');
    has(css17, '.acc-ledger { gap: 6px; margin-bottom: 8px; }', '컴팩트: 회계 2단 장부 간격 축소');
    has(css17, '.dues-card { padding: 8px; }', '컴팩트: 회비 납입 현황 카드 패딩 축소');
    has(css17, '.shell { padding-bottom: 228px; }', '컴팩트: 하단 세로 스택(↑↓↻🏠)만큼 여백 확보');
    has(css17, '--fab-r: 12px; --fab-home: 44px; --fab-mini: 36px; --fab-gap: 6px;', '플로팅 버튼 크기 변수(홈 44·미니 36·간격 6·우측 12)');
    has(css17, '#fabBottom, #fabTop, #fabRefresh { right: var(--fab-r); width: var(--fab-mini); height: var(--fab-mini); font-size: 16px; }', '플로팅 ↑↓↻ 버튼: 홈 위 세로 스택(우측 정렬)');
    has(css17, '#fabRefresh { bottom: calc(var(--bnav-h) + 10px + var(--fab-home) + var(--fab-gap) + env(safe-area-inset-bottom, 0px)); }', '↻ 새로고침: 🏠 바로 위에 배치');
    has(css17, '#fabBottom { bottom: calc(var(--bnav-h) + 10px + var(--fab-home) + var(--fab-gap) + var(--fab-mini) + var(--fab-gap) + env(safe-area-inset-bottom, 0px)); }', '↓ 맨 아래: ↻ 위에 배치');
    has(css17, '#fabTop { bottom: calc(var(--bnav-h) + 10px + var(--fab-home) + var(--fab-gap) + var(--fab-mini) + var(--fab-gap) + var(--fab-mini) + var(--fab-gap) + env(safe-area-inset-bottom, 0px)); }', '위에서부터 ↑ → ↓ → ↻ → 🏠 순서 세로 배치');

    /* --- 태블릿 768 · PC 1200+ 반응형 --- */
    has(css17, '@media screen and (min-width: 768px)', '태블릿 미디어쿼리 (min-width: 768px)');
    has(css17, '@media screen and (min-width: 1200px)', 'PC 미디어쿼리 (min-width: 1200px)');
    has(css17, '.app-main { max-width: var(--content-w); padding: 14px 18px 28px; }', '태블릿 본문 최대 너비 확장');
    has(css17, '--content-w: 1180px;', 'PC 본문 최대 너비 1180px');
    has(css17, 'grid-template-areas: "hero hero" "up up" "att mission" "fine mission" "fellow mission" "acc mission";', '홈 2열 카드 그리드(태블릿) · 다가오는 일정 up 행');
    has(css17, 'grid-template-areas: "hero hero hero" "up up up" "att mission fine" "fellow mission acc";', '홈 3열 카드 그리드(PC) · 다가오는 일정 up 행');
    has(css17, 'grid-template-columns: repeat(2, minmax(0, 1fr));', '2열 그리드 규칙');
    has(css17, '.mission-page[data-mv="mine"] > #missionSums { grid-column: 1 / -1; display: grid; grid-template-columns: repeat(2, minmax(0, 1fr));', '미션 요약 카드 2×2 (태블릿)');
    has(css17, '.mission-page[data-mv="mine"] > #missionSums { grid-template-columns: repeat(4, minmax(0, 1fr)); }', '미션 요약 카드 4열 한 줄 (PC)');
    has(css17, '.ev-list, .f-list { display: grid; grid-template-columns: repeat(auto-fill, minmax(320px, 1fr));', '교제록·일정 카드 320px 자동 그리드');
    has(css17, '#attMainList, #attLongAbsent { column-count: 2; column-gap: 24px; }', '출석체크 멤버 목록 2열');
    has(css17, '.dues-tbl { min-width: 0; width: 100%; table-layout: fixed; }', '회비 표: 넓은 화면에서 가로 스크롤 없이 1~12월');
    has(css17, '#duesWrap { overflow-x: visible; }', '넓은 화면 회비 표 가로 스크롤 해제');
    has(css17, '.modal-box { max-width: 600px; }', '모달 중앙 다이얼로그 max-width 600px');
    has(css17, '.modal-box.wide { max-width: 680px; }', '넓은 모달 max-width 680px');
    has(css17, '.sheet-box { max-width: 680px; }', '시트 중앙 다이얼로그 max-width 680px');
    has(css17, '.bnav { left: 50%; right: auto; transform: translateX(-50%); width: min(720px, calc(100% - 24px));', '태블릿·PC 하단 탭바 중앙 정렬');
    has(css17, '@media print', '기존 인쇄 스타일 유지');
    ok(css17.indexOf('@media print') < css17.lastIndexOf('@media screen and (min-width: 768px)'), '인쇄 규칙과 반응형 규칙 분리(screen 전용)');

    /* --- 탭별 data 속성 (반응형 셀렉터) --- */
    C.today = () => '2026-12-23';
    const appEl = doc.getElementById('app');
    C.ui.tab = 'mission'; C.ui.mView = 'mine'; C.missions.render(appEl);
    eq(appEl.querySelector('.mission-page').getAttribute('data-mv'), 'mine', '미션 페이지 data-mv="mine"');
    C.ui.tab = 'meeting'; C.ui.aView = 'check'; C.attendance.render(appEl);
    eq(appEl.querySelector('.page').getAttribute('data-av'), 'check', '출석부 페이지 data-av="check"');
    C.ui.tab = 'admin'; C.ui.adView = 'me'; C.admin.render(appEl);
    eq(appEl.querySelector('.page').getAttribute('data-ad'), 'me', '관리 페이지 data-ad="me"');
    C.ui.tab = 'fellowship'; C.ui.fellowshipType = 'events'; C.fellowship.render(appEl);
    ok(!!appEl.querySelector('.ev-section') && !!appEl.querySelector('.ev-list'), '교제록 일정 섹션·목록 렌더');
    C.ui.tab = 'accounting'; C.ui.accView = 'dues'; C.accounting.render(appEl);
    eq(appEl.querySelector('#accPage').getAttribute('data-accview'), 'dues', '회계 페이지 data-accview="dues"');
    C.ui.tab = 'home'; C.app.go('home');
    eq(doc.getElementById('app').getAttribute('data-tab'), 'home', '#app data-tab="home" (홈 반응형 그리드)');
    C.app.go('accounting');
    eq(doc.getElementById('app').getAttribute('data-tab'), 'accounting', '#app data-tab="accounting"');
    C.ui.tab = 'home';
  }

  /* ============ 25. 1223-17: 홈 '다가오는 일정 (2주)' 카드 ============ */
  console.log('25) 1223-17 홈 다가오는 일정 (2주)');
  {
    const css17 = fs.readFileSync(path.join(ROOT, 'styles.css'), 'utf8');
    const Ev = C.events;
    C.today = () => '2026-12-23'; // 수요일 고정
    ok(!!Ev && typeof Ev.upcoming === 'function' && typeof Ev.openFromHome === 'function' && typeof C.home.toggleUpcoming === 'function', '일정 upcoming·openFromHome·toggleUpcoming 헬퍼 로드');
    const evSnap = C.data.together_events;
    const evTypes = [{ id: 'church', name: '교회', color: '#2563eb', bg: '#dbeafe' }, { id: 'youth', name: '청년회', color: '#16a34a', bg: '#dcfce7' }];
    C.data.together_events = {
      e_past: { title: '어제 끝난 일정', start: '2026-12-21', end: '2026-12-22', typeId: 'church', createdAt: 1 },
      e_ongoing: { title: '진행 중 수련회', start: '2026-12-22', end: '2026-12-24', typeId: 'youth', createdAt: 2 },
      e_today: { title: '오늘 모임', start: '2026-12-23', typeId: 'together', createdAt: 3 },
      e_d3: { title: 'D-3 일정', start: '2026-12-26', typeId: 'church', createdAt: 4 },
      e_d14: { title: 'D+14 포함', start: '2027-01-06', typeId: 'church', createdAt: 5 },
      e_d15: { title: 'D+15 제외', start: '2027-01-07', typeId: 'church', createdAt: 6 },
      _types: evTypes,
      _junk: { title: '메타값', start: '2026-12-24' }
    };
    eq(Ev.upcoming('2026-12-23').map(e => e.id), ['e_ongoing', 'e_today', 'e_d3', 'e_d14'], '다가오는 일정(2주): 오늘~D+14 겹침 · 진행 중 맨 앞 · 시작일 순 · 어제 끝/D+15/_키 제외');
    eq(Ev.UPCOMING_DAYS, 14, '다가오는 일정 범위 14일(2주)');
    eq(Ev.upcoming('2026-12-23', 3).map(e => e.id), ['e_ongoing', 'e_today', 'e_d3'], '범위 3일 지정 시 D+3까지');
    eq(Ev.statusBadge(Ev.upcoming('2026-12-23')[0], '2026-12-23').text, '진행 중', '진행 중 일정 배지 = 진행 중');
    eq(Ev.statusBadge(Ev.upcoming('2026-12-23')[1], '2026-12-23').text, '오늘', '오늘 일정 배지 = 오늘');
    eq(Ev.statusBadge(Ev.upcoming('2026-12-23')[2], '2026-12-23').text, 'D-3', 'D-3 일정 배지 = D-3');

    /* 홈 기본: 접힘 1줄 슬림 바 */
    C.home.upOpen = false;
    C.ui.tab = 'home'; C.app.go('home');
    const app25 = doc.getElementById('app');
    const html25 = app25.innerHTML;
    ok(!!app25.querySelector('#homeUpcomingEvents'), '홈에 #homeUpcomingEvents 카드');
    ok(html25.indexOf('home-hero') < html25.indexOf('homeUpcomingEvents') && html25.indexOf('homeUpcomingEvents') < html25.indexOf('homeAttCard'), '다가오는 일정 카드 위치: 히어로 아래·연간 출석통계 카드 위');
    const card25 = app25.querySelector('#homeUpcomingEvents');
    eq(card25.getAttribute('data-open'), '0', '기본 상태: 접힘(data-open=0)');
    ok(!!card25.querySelector('#homeUpBody') && card25.querySelector('#homeUpBody').hidden === true, '기본 상태: 본문 목록 숨김(1줄 슬림 바)');
    const sumTxt = app25.querySelector('#homeUpSum').textContent.replace(/\s+/g, ' ').trim();
    has(sumTxt, '📅 다가오는 일정', '접힌 요약 줄 제목');
    has(sumTxt, '2주', '2주 범위 배지');
    has(sumTxt, '4건', '접힌 요약 줄 건수(· 4건)');
    has(sumTxt, '진행 중 수련회', '가장 가까운 일정 미리보기 제목');
    has(sumTxt, '진행 중', '미리보기 D-day(진행 중)');
    eq(app25.querySelector('#homeUpSum .up-chev').textContent, '▾', '접힘 화살표 ▾');
    eq(app25.querySelector('#homeUpSum').getAttribute('aria-expanded'), 'false', 'aria-expanded=false');

    /* 탭 → 펼침 */
    C.home.toggleUpcoming();
    ok(card25.getAttribute('data-open') === '1' && card25.querySelector('#homeUpBody').hidden === false && app25.querySelector('#homeUpSum .up-chev').textContent === '▴' && app25.querySelector('#homeUpSum').getAttribute('aria-expanded') === 'true', '탭 → 펼침(data-open=1 · ▴ · aria-expanded=true)');
    const upHtml = app25.querySelector('#homeUpList').innerHTML;
    eq(Array.from(app25.querySelectorAll('#homeUpList .up-row')).map(b => b.getAttribute('data-eid')), ['e_ongoing', 'e_today', 'e_d3'], '펼침 목록: 최대 3건까지만(진행 중→오늘→D-3)');
    has(upHtml, '12/22(화)~12/24', '여러 날 일정 날짜 표기 ~MM/DD');
    has(upHtml, '12/23(수)', '하루 일정 날짜 표기 MM/DD(요)');
    has(upHtml, '12/26(토)', 'D-3 일정 날짜 표기');
    has(upHtml, '진행 중', '진행 중 배지');
    has(upHtml, '>오늘<', '오늘 배지');
    has(upHtml, '>D-3<', 'D-3 배지');
    has(upHtml, 'background:#16a34a', '종류 색 점(청년회 초록)');
    ok(!!app25.querySelector('#homeUpMore') && app25.querySelector('#homeUpMore').textContent.indexOf('+1건 더 보기') >= 0 && app25.querySelector('#homeUpMore').textContent.indexOf('→') >= 0, '4건째 초과 → +1건 더 보기 → 링크');
    ok(!!app25.querySelector('#homeUpAllBtn') && app25.querySelector('#homeUpAllBtn').textContent.indexOf('일정') >= 0 && app25.querySelector('#homeUpBody').contains(app25.querySelector('#homeUpAllBtn')), '펼침 안에 일정 → 링크');

    /* 다시 탭 → 접힘 */
    C.home.toggleUpcoming();
    ok(card25.getAttribute('data-open') === '0' && card25.querySelector('#homeUpBody').hidden === true && app25.querySelector('#homeUpSum .up-chev').textContent === '▾' && app25.querySelector('#homeUpSum').getAttribute('aria-expanded') === 'false', '다시 탭 → 접힘(data-open=0 · ▾)');

    /* 항목 탭 → 교제록 › 일정 탭 + 해당 카드 펼침 */
    C.home.upOpen = false; C.app.go('home');
    const app25x = doc.getElementById('app');
    Ev.open = {}; Ev.state = { q: '', typeId: 'all', cal: false, ym: '' };
    Ev.openFromHome('e_d3');
    eq([C.ui.tab, C.ui.fellowshipType], ['fellowship', 'events'], '항목 탭 → 교제록 › 일정 탭으로 이동');
    ok(!!Ev.open['e_d3'], '해당 일정 카드 펼침 상태');
    ok(!!app25x.querySelector('#ev-card-e_d3.open'), '해당 일정 카드 펼쳐져 강조(open)');
    has(app25x.innerHTML, 'ev-flash', '해당 일정 카드 깜빡임 강조(ev-flash)');
    Ev.openFromHome('없는일정');
    eq([C.ui.tab, C.ui.fellowshipType], ['fellowship', 'events'], '없는 일정 id여도 교제록 › 일정 탭으로 이동');

    /* 일정 → 링크 */
    C.ui.tab = 'home'; C.ui.fellowshipType = 'dept'; C.app.go('home');
    C.home.goFellowship('events');
    eq([C.ui.tab, C.ui.fellowshipType], ['fellowship', 'events'], '일정 → 링크: 교제록 › 일정 탭으로 이동');

    /* 3건 이하: 더 보기 링크 없음 */
    C.data.together_events = { _types: evTypes, a: { title: '하나', start: '2026-12-24', typeId: 'church' }, b: { title: '둘', start: '2026-12-25', typeId: 'church' } };
    C.home.upOpen = false; C.ui.tab = 'home'; C.app.go('home');
    const app25c = doc.getElementById('app');
    has(app25c.querySelector('#homeUpSum').textContent, '2건', '3건 이하: 요약 줄 · 2건');
    ok(!app25c.querySelector('#homeUpMore'), '3건 이하: 더 보기 링크 없음');

    /* 0건: 한 줄 초슬림 */
    C.data.together_events = { _types: [], e_old: { title: '옛 일정', start: '2026-11-01', typeId: 'church' } };
    C.home.upOpen = false; C.ui.tab = 'home'; C.app.go('home');
    const app25b = doc.getElementById('app');
    const emp = app25b.querySelector('#homeUpEmpty');
    ok(!!emp && emp.textContent.indexOf('📅 다가오는 일정') >= 0 && emp.textContent.indexOf('2주') >= 0 && emp.textContent.indexOf('없음') >= 0, '0건: 한 줄 "📅 다가오는 일정 (2주) · 없음"');
    ok(!app25b.querySelector('#homeUpBody') && app25b.querySelectorAll('.up-row').length === 0 && !app25b.querySelector('.up-chev'), '0건: 목록·화살표 없는 초슬림 한 줄');

    /* 슬림 CSS */
    has(css17, '.home-upcoming { padding: 0; overflow: hidden; }', '다가오는 일정 카드 패딩 0(슬림 바)');
    has(css17, '.up-sum { display: flex; align-items: center; gap: 6px; width: 100%; padding: 7px 10px;', '접힌 요약 줄 슬림 패딩 7px 10px');
    has(css17, '.up-row { display: flex; align-items: center; gap: 5px; width: 100%; padding: 2px 1px;', '펼침 행 슬림');
    has(css17, 'min-height: 27px;', '펼침 행 높이 ~27px');
    has(css17, '.up-body[hidden] { display: none; }', '접힘 시 본문 숨김 CSS');
    ok(css17.indexOf('.home-up-head') < 0, '이전 헤더형(큰 카드) 스타일 잔존 0');

    C.data.together_events = evSnap;
    C.home.upOpen = false;
    C.ui = { tab: 'home', fellowshipType: 'events', mView: 'mine', aView: 'check', adView: 'me', accView: 'ledger' };
  }

  /* ============ 26. 1223-18: 홈 출석 퍼센트 옆 한 줄 요약 + 홈 카드 구분감 + 회비 안내 숨김 ============ */
  console.log('26) 1223-18 홈 출석 한 줄 요약·카드 구분감');
  {
    const css18 = fs.readFileSync(path.join(ROOT, 'styles.css'), 'utf8');
    const idx18 = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
    const sw18 = fs.readFileSync(path.join(ROOT, 'sw.js'), 'utf8');
    const core18 = fs.readFileSync(path.join(ROOT, 'core.js'), 'utf8');
    has(idx18, '1223-22', 'index.html 캐시 1223-22');
    has(sw18, 'together-v1223-22', 'sw.js CACHE 1223-22');
    eq(C.VERSION, '1223-22', 'core VERSION 1223-22');
    ok(idx18.indexOf('1223-17') < 0 && sw18.indexOf('1223-17') < 0 && core18.indexOf('1223-17') < 0, 'index.html·sw.js·core.js에 1223-17 잔존 0');

    /* --- CSS: 한 줄 요약·카드 구분감·회비 안내 숨김 --- */
    has(css18, '.home-stat-row.home-att-simple { display: flex; align-items: baseline; gap: 8px; flex-wrap: nowrap; min-width: 0; }', '홈 출석 행: flex nowrap 한 줄');
    has(css18, '#homeAttMeta, .home-att-meta { font-size: 12px; color: var(--muted); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; min-width: 0; }', '#homeAttMeta 12px muted 한 줄 ellipsis');
    has(css18, '#app[data-tab="home"] > .card { border: 1.5px solid #cbd5e1; background: #fff;', '홈 카드 1.5px 슬레이트 테두리');
    has(css18, '#app[data-tab="home"] > #homeUpcomingEvents, #app[data-tab="home"] > #homeAttCard { border-left: 3px solid #3b82f6; }', '일정·출석 카드 차분한 블루 좌측 포인트');
    has(css18, '#app[data-tab="home"] > #homeMissionCard, #app[data-tab="home"] > #homeFellowshipCard, #app[data-tab="home"] > #homeAccCard { background: #f8fafc; }', '홈 카드 초미세 쿨그레이 배경');
    has(css18, '.dues-scroll-hint { display: none; }', '태블릿·PC 회비 가로 안내 숨김 CSS');
    ok(css18.indexOf('.dues-scroll-hint { display: none; }') > css18.indexOf('@media screen and (min-width: 768px)'), '회비 안내 숨김 규칙은 768px 미디어쿼리 안');

    /* --- 렌더: 정상 / 제외일 / 기록 없음 / 필터별 제외 카운트 --- */
    const attSnap = C.data.together_attendance, memSnap = C.data.together_members;
    const realToday26 = C.today;
    C.today = () => '2026-12-23';
    C.data.together_members = { m1: { name: '가', order: 1, active: true }, m2: { name: '나', order: 2, active: true }, m3: { name: '다', order: 3, active: true } };
    C.data.together_attendance = {
      '2026-03-04': { wed: { m1: true, m2: 'late', m3: 'absent' } },
      '2026-03-08': { sun: { m1: true, m2: true, m3: 'absent' } }
    };
    C.home.attFilter = 'all'; C.ui.tab = 'home'; C.app.render();
    const meta1 = doc.getElementById('homeAttMeta');
    ok(!!meta1 && meta1.parentNode.classList.contains('home-att-simple') && meta1.parentNode.id !== 'homeAttMeta', '#homeAttMeta가 .home-att-simple 안에 위치');
    eq(meta1.parentNode.querySelector('#homeAttRate').nextElementSibling, meta1, '#homeAttMeta는 #homeAttRate 바로 옆');
    eq(meta1.textContent, '3명 · 2회 · 4/6', '한 줄 요약: 3명 · 2회 · 4/6 (출석+지각/전체)');
    eq(doc.getElementById('homeAttRate').textContent, '67%', '출석률 67%');

    C.data.together_attendance._excluded = { '2026-03-08_sun': { excluded: true, reason: '행사', date: '2026-03-08', session: 'sun', at: 1, by: 'x' } };
    C.app.render();
    eq(doc.getElementById('homeAttMeta').textContent, '3명 · 1회 · 2/3 · 제외 1', '제외일 있으면 뒤에 · 제외 1');
    C.home.setAttFilter('wed');
    eq(doc.getElementById('homeAttMeta').textContent, '3명 · 1회 · 2/3', '다른 모임 필터에서는 제외일 카운트 미포함');
    C.home.setAttFilter('all');

    C.data.together_attendance = { _excluded: { '2026-03-08_sun': { excluded: true, reason: '행사', date: '2026-03-08', session: 'sun', at: 1, by: 'x' } } };
    C.app.render();
    eq(doc.getElementById('homeAttRate').textContent, '—', '기록 없음: 출석률 —');
    eq(doc.getElementById('homeAttMeta').textContent, '3명 · 기록 없음 · 제외 1', '기록 없음: 3명 · 기록 없음 (+ 제외 1)');
    C.data.together_attendance = {};
    C.app.render();
    eq(doc.getElementById('homeAttMeta').textContent, '3명 · 기록 없음', '기록 없음·제외 0: 3명 · 기록 없음');

    /* --- 회비 하단 안내 span --- */
    C.ui.tab = 'accounting'; C.ui.accView = 'dues'; C.accounting.state.duesYear = 2026; C.accounting.render(doc.getElementById('app'));
    const sum18 = doc.getElementById('duesSummary');
    ok(!!sum18 && !!sum18.querySelector('.dues-scroll-hint') && sum18.querySelector('.dues-scroll-hint').textContent.indexOf('표는 옆으로 밀어서 1~12월을 볼 수 있습니다') >= 0, '회비 안내 문구는 .dues-scroll-hint span으로 감쌈');
    has(sum18.textContent, '년 납입 완료', '회비 요약 문구 유지');

    /* --- 1223-18: 출석 통계 엑셀 추출 카드 맨 아래·기본 접힘 --- */
    C.ui.tab = 'meeting'; C.ui.aView = 'stats'; C.attendance.state.stats = { periodType: 'quarter', year: 2026, quarter: 4, month: 12, half: 2, session: 'all', search: '' };
    C.attendance.state.exp = null;
    C.attendance.render(doc.getElementById('app'));
    const appStats = doc.getElementById('app');
    const cards26 = Array.from(appStats.querySelectorAll('.card'));
    ok(cards26.length > 0 && cards26[cards26.length - 1].id === 'attExportCard', '엑셀 추출 카드는 출석 통계 맨 아래 마지막 카드');
    ok(!!doc.getElementById('awardCard') && appStats.innerHTML.indexOf('id="awardCard"') < appStats.innerHTML.indexOf('id="attExportCard"'), '개근상 카드 아래에 엑셀 추출 카드');
    const expCard26 = doc.getElementById('attExportCard');
    eq(expCard26.getAttribute('data-open'), '0', '엑셀 추출 카드 기본 접힘(data-open=0)');
    ok(doc.getElementById('attExportBody').hidden === true && doc.getElementById('attExportToggle').getAttribute('aria-expanded') === 'false', '기본: 본문 hidden · aria-expanded=false');
    eq(expCard26.querySelector('.att-exp-chev').textContent, '▾', '기본 화살표 ▾');
    has(doc.getElementById('attExportToggle').textContent, '📊 엑셀 추출 · 미리보기', '접힌 한 줄 제목');
    C.attendance.toggleExportPanel();
    ok(doc.getElementById('attExportCard').getAttribute('data-open') === '1' && doc.getElementById('attExportBody').hidden === false && doc.getElementById('attExportToggle').getAttribute('aria-expanded') === 'true' && doc.querySelector('#attExportCard .att-exp-chev').textContent === '▴', '탭 → 펼침(data-open=1 · ▴ · aria-expanded=true)');
    ok(!!doc.getElementById('attExpStart') && !!doc.getElementById('attExportPreviewBtn'), '펼침: 기간 입력·미리보기 버튼 표시');
    C.attendance.toggleExportPanel();
    eq(doc.getElementById('attExportCard').getAttribute('data-open'), '0', '다시 탭 → 접힘');

    /* --- 1223-18: 회비 납입 현황 2줄 헤더(연도+수정 / 금액+단가 설정) --- */
    C.ui.tab = 'accounting'; C.ui.accView = 'dues'; C.accounting.duesEdit = null; C.accounting.state.duesYear = 2026; C.accounting.render(doc.getElementById('app'));
    const yrRow = doc.getElementById('duesYearRow'), rtRow = doc.getElementById('duesRateRow');
    ok(!!yrRow && !!rtRow && (yrRow.compareDocumentPosition(rtRow) & 4), '회비 헤더: 연도 줄 다음 단가 줄');
    ok(!!yrRow.querySelector('#duesPrevYear') && !!yrRow.querySelector('#duesYearLabel') && !!yrRow.querySelector('#duesNextYear') && !!yrRow.querySelector('#duesEditBtn'), '1줄: ◀ 연도 ▶ + ✏️ 수정 같은 줄');
    ok(!!rtRow.querySelector('#duesRates') && !!rtRow.querySelector('#duesConfigBtn'), '2줄: 단가 금액 + 단가 설정 버튼 같은 줄');
    ok(!doc.querySelector('.dues-head .card-head #duesConfigBtn') && !doc.querySelector('.dues-head .card-head #duesEditBtn'), '단가 설정·수정 버튼은 card-head에서 빠짐');
    C.accounting.startDuesEdit(); await flush(2);
    ok(!!doc.querySelector('#duesYearRow #duesSaveBtn') && doc.querySelector('#duesYearRow #duesSaveBtn').textContent.indexOf('✅ 완료') >= 0 && !doc.getElementById('duesEditBtn'), '편집 중: 연도 줄 버튼이 ✅ 완료로 변경');
    ok(!!doc.getElementById('duesPaidYm') && !!doc.getElementById('duesCancelBtn'), '편집 중: 입금 반영 월·취소 유지');
    C.accounting.cancelDuesEdit(); await flush(2);
    ok(!!doc.getElementById('duesEditBtn') && !doc.getElementById('duesSaveBtn'), '취소 → ✏️ 수정 복귀');

    /* --- 1223-18: 출석 통계 한 줄 컨트롤 · 개근상 글자 제거 --- */
    C.ui.tab = 'meeting'; C.ui.aView = 'stats'; C.attendance.state.stats = { periodType: 'month', year: 2026, month: 12, quarter: 4, half: 2, session: 'all', search: '' };
    C.attendance.render(doc.getElementById('app'));
    const pickerRow = doc.getElementById('statPickerRow');
    ok(!!pickerRow && !!pickerRow.querySelector('.stat-picker #statYear') && !!pickerRow.querySelector('.stat-picker #statMonth') && !!pickerRow.querySelector('.stat-sf-row'), '연도·월 선택과 전체/수/토/일 필터가 #statPickerRow 한 줄 안에');
    eq(Array.from(pickerRow.querySelectorAll('.stat-sf-row .sf-short')).map(e => e.textContent), ['전체', '수', '토', '일'], '모바일 짧은 라벨: 전체·수·토·일');
    eq(Array.from(pickerRow.querySelectorAll('.stat-sf-row .sf-full')).map(e => e.textContent), ['전체', '수요말씀', '청년회교제', '주일말씀'], '넓은 화면 라벨 유지');
    has(css18, '.stat-picker-row { display: flex; align-items: center; gap: 6px; flex-wrap: nowrap; min-width: 0; }', '통계 연도+모임 필터 nowrap 한 줄 CSS');
    has(css18, '.stat-sf-row .sf-full { display: none; }', '모바일 짧은 라벨 CSS');
    ok(doc.getElementById('app').textContent.indexOf('개근상') < 0, '출석 통계 화면 텍스트에 개근상 0건');
    eq(doc.querySelector('#awardCard .card-title').textContent, '🏆 분기별', '개근 카드 제목 🏆 분기별');
    ok(doc.getElementById('awardCard').getAttribute('aria-label') === '분기별 개근상', 'aria-label 접근성 유지');
    has(doc.querySelector('.a-seg .seg-btn[data-av="stats"]').textContent, '📊 출석 통계', '서브탭 이름 출석 통계');

    /* --- 1223-18: 출석체크 날짜+요일 한 덩어리 · 출석일 제외 같은 한 줄 --- */
    C.ui.tab = 'meeting'; C.ui.aView = 'check'; C.attendance.state.checkDate = '2026-12-23'; C.attendance.state.checkSession = 'wed'; C.attendance.state.exclPanel = false;
    C.attendance.render(doc.getElementById('app'));
    const dRow26 = doc.getElementById('attDateRow');
    ok(!!dRow26 && !!dRow26.querySelector('#attDatePrev') && !!dRow26.querySelector('#attDatePick') && !!dRow26.querySelector('#attDateNext') && !!dRow26.querySelector('#attExclToggleBtn'), '날짜 줄: ◀ + 날짜 피커 + ▶ + 🚫 출석일 제외 모두 #attDateRow 한 줄');
    const pick26 = doc.getElementById('attDatePick');
    ok(!!pick26.querySelector('#attDateText') && pick26.querySelector('#attDateText').textContent === '2026-12-23' && pick26.querySelector('#attDateDow').textContent === '(수)', '날짜 텍스트 2026-12-23 바로 뒤 요일 (수) 한 덩어리');
    eq(pick26.querySelector('#attDate').value, '2026-12-23', '#attDate input 값 호환');
    eq(pick26.querySelector('#attDate').getAttribute('type'), 'date', '#attDate 네이티브 date 피커');
    ok(!!doc.getElementById('attExclToggleBtn').querySelector('.att-excl-short') && doc.getElementById('attExclToggleBtn').getAttribute('aria-label') === '출석일 제외', '좁은 화면 🚫 제외 · aria-label 출석일 제외');
    has(css18, '.att-date-row { gap: 4px; flex-wrap: nowrap; }', '날짜 줄 nowrap CSS');
    has(css18, '.att-date-native { position: absolute; inset: 0; width: 100%; height: 100%; opacity: 0;', '날짜 텍스트 위 네이티브 date input 오버레이');
    C.attendance.setCheckDate('2026-12-27');
    eq(doc.getElementById('attDateText').textContent, '2026-12-27', '날짜 변경 → 표시 텍스트 갱신');
    eq(doc.getElementById('attDateDow').textContent, '(일)', '날짜 변경 → 요일 (일) 갱신');
    eq(doc.getElementById('attDate').value, '2026-12-27', '날짜 변경 → input value 갱신');

    /* --- 1223-21 원복: 서브탭 스와이프 방향 슬라이드·저항감 제거 → 즉시 전환 (스와이프로 서브탭 이동 자체는 유지) --- */
    C.ui.tab = 'meeting'; C.ui.aView = 'check'; C.attendance.render(doc.getElementById('app'));
    ok(C.swipeSubtab(1) === true && C.ui.aView === 'stats', '스와이프 다음(dir=1) → 출석 통계로 이동');
    eq(doc.getElementById('app').firstElementChild.className.indexOf('swipe-in-') < 0, true, '즉시 전환: 방향 슬라이드 클래스(.swipe-in-next) 없음');
    eq(C.lastSwipeDir, undefined, 'lastSwipeDir 제거(스와이프 방향 기록 없음)');
    ok(C.swipeSubtab(-1) === true && C.ui.aView === 'check', '스와이프 이전(dir=-1) → 출석체크로 복귀');
    eq(doc.getElementById('app').firstElementChild.className.indexOf('swipe-in-') < 0, true, '이전 이동도 방향 슬라이드 클래스(.swipe-in-prev) 없음');
    eq(C.lastSwipeDir, undefined, '이전 이동도 lastSwipeDir 없음');
    ok(css18.indexOf('.swipe-in-next') < 0 && css18.indexOf('.swipe-in-prev') < 0 && css18.indexOf('@keyframes swipeInNext') < 0 && css18.indexOf('@keyframes swipeInPrev') < 0, 'CSS: 스와이프 방향 슬라이드 클래스·키프레임 제거');
    has(css18, '@media (prefers-reduced-motion: reduce)', 'prefers-reduced-motion 존중');
    ok(fs.readFileSync(path.join(ROOT, 'core.js'), 'utf8').indexOf('lastSwipeDir') < 0, 'core.js: 스와이프 방향 기록(lastSwipeDir) 제거');
    ok(fs.readFileSync(path.join(ROOT, 'core.js'), 'utf8').indexOf("addEventListener('touchmove'") < 0, 'core.js: touchmove 저항감(rubber-band) 제거');
    ok(fs.readFileSync(path.join(ROOT, 'app.js'), 'utf8').indexOf('swipeAnim') < 0, 'app.js: swipeAnim 방향 슬라이드 제거');
    C.ui.aView = 'check';

    /* --- 1223-18: 일정 달력 주 단위 연속 막대·레인·월 경계·공휴일·주말 색 --- */
    const E18 = C.events, evSnap26 = C.data.together_events, esState26 = Object.assign({}, E18.state);
    eq(Object.keys(E18.HOLIDAYS).filter(k => k.slice(0, 4) === '2027').length, 24, '2027년 공휴일·대체공휴일 24일');
    eq([E18.holidayOf('2026-12-25'), E18.holidayOf('2027-02-07'), E18.holidayOf('2027-02-09'), E18.holidayOf('2027-05-03'), E18.holidayOf('2027-07-17'), E18.holidayOf('2027-07-19'), E18.holidayOf('2027-09-15'), E18.holidayOf('2027-12-27'), E18.holidayOf('2026-12-24')], ['성탄절', '설날', '대체(설)', '대체(노동절)', '제헌절', '대체(제헌절)', '추석', '대체(성탄절)', ''], '공휴일 판별(2027 설·추석·노동절·제헌절·성탄절 및 대체공휴일)');
    const evEdge = [{ id: 'e_edge', title: '월 경계 일정', typeId: 'church', start: '2026-11-29', end: '2026-12-02', createdAt: 1 }];
    const wbEdge = E18.calWeekBars([null, null, '2026-12-01', '2026-12-02', '2026-12-03', '2026-12-04', '2026-12-05'], evEdge, '2026-12');
    eq(wbEdge.bars.length, 1, '월 경계: 앞 빈칸이 있어도 일정 막대 1개');
    eq([wbEdge.bars[0].colStart, wbEdge.bars[0].colSpan, wbEdge.bars[0].contL, wbEdge.bars[0].contR], [3, 2, true, false], '월 경계 막대: 12/1~12/2 = 3열 2칸 · 이전 달에서 이어짐(좌측 직각) · 종료일에서 닫힘');
    const wkFull = ['2026-12-06', '2026-12-07', '2026-12-08', '2026-12-09', '2026-12-10', '2026-12-11', '2026-12-12'];
    const wbLane = E18.calWeekBars(wkFull, [
      { id: 'a', title: '긴 일정', typeId: 'church', start: '2026-12-07', end: '2026-12-10', createdAt: 1 },
      { id: 'b', title: '겹침', typeId: 'church', start: '2026-12-08', end: '2026-12-09', createdAt: 2 },
      { id: 'c', title: '안 겹침', typeId: 'church', start: '2026-12-12', createdAt: 3 }
    ], '2026-12');
    const laneOf = id => wbLane.bars.filter(b => b.ev.id === id)[0];
    eq([laneOf('a').lane, laneOf('b').lane, laneOf('c').lane, wbLane.laneCount], [0, 1, 0, 2], '레인 충돌 회피: 겹치는 일정은 다음 레인 · 안 겹치면 같은 레인');
    eq([laneOf('a').colStart, laneOf('a').colSpan], [2, 4], '긴 일정: 12/7~12/10 = 2열 4칸 한 줄 막대');

    C.data.together_events = {
      e_span: { title: '겨울 수련회', typeId: 'youth', start: '2026-12-24', end: '2026-12-29', createdAt: 1 },
      e_xmas: { title: '성탄 예배', typeId: 'church', start: '2026-12-25', createdAt: 2 },
      e_day: { title: '주일 모임', typeId: 'church', start: '2026-12-27', createdAt: 3 }
    };
    E18.state = { q: '', typeId: 'all', cal: true, ym: '2026-12' };
    const tmp26 = doc.createElement('div'); tmp26.innerHTML = E18.calHtml();
    const spanBar1 = tmp26.querySelector('.ev-cal-bar[data-eid="e_span"][data-date="2026-12-24"]');
    const spanBar2 = tmp26.querySelector('.ev-cal-bar[data-eid="e_span"][data-date="2026-12-27"]');
    ok(!!spanBar1 && spanBar1.getAttribute('data-colstart') === '5' && spanBar1.getAttribute('data-colspan') === '3' && spanBar1.classList.contains('cont-r') && !spanBar1.classList.contains('cont-l'), '12/24~29 일정: 첫 주 24·25·26 = 5열 3칸 이어진 막대(다음 주로 이어져 우측 직각)');
    ok(!!spanBar2 && spanBar2.getAttribute('data-colstart') === '1' && spanBar2.getAttribute('data-colspan') === '3' && spanBar2.classList.contains('cont-l'), '12/24~29 일정: 다음 주 27·28·29 = 1열 3칸 이어진 막대(전주에서 이어져 좌측 직각)');
    ok(spanBar1.style.gridColumn.indexOf('5 / span 3') >= 0 && spanBar1.style.gridRow === '1', '막대 CSS grid-column: 5 / span 3 · grid-row 1');
    ok(tmp26.querySelector('.ev-cal-bar[data-eid="e_xmas"]').getAttribute('data-lane') === '1', '25일 성탄 예배: 같은 칸 겹침 → 레인 1');
    ok(spanBar2.getAttribute('data-lane') === '0' && tmp26.querySelector('.ev-cal-bar[data-eid="e_day"]').getAttribute('data-lane') === '1', '새 주: 이어지는 수련회 레인 0 · 27일 주일 모임은 같은 칸 겹침 → 레인 1');
    const xmasCell = tmp26.querySelector('.ev-cal-cell[data-date="2026-12-25"]');
    ok(!!xmasCell && xmasCell.classList.contains('holiday') && !xmasCell.classList.contains('sat') && xmasCell.querySelector('.ev-cal-holi').textContent === '성탄절', '12/25(금) 성탄절: 공휴일 이름 + holiday 클래스');
    ok(tmp26.querySelector('.ev-cal-cell[data-date="2026-12-20"]').classList.contains('sun') && tmp26.querySelector('.ev-cal-cell[data-date="2026-12-26"]').classList.contains('sat'), '일요일 .sun · 토요일 .sat 날짜 칸');
    ok(tmp26.querySelectorAll('.ev-cal-week').length === 5 && tmp26.querySelectorAll('.ev-cal-cell[data-date]').length === 31, '주 단위 5주 컨테이너 · 12월 31칸');
    has(css18, '.ev-cal-cell.sun .ev-cal-num { color: #dc2626; }', '일요일 날짜 숫자 빨강');
    has(css18, '.ev-cal-cell.sat .ev-cal-num { color: #2563eb; }', '토요일 날짜 숫자 파랑');
    has(css18, '.ev-cal-cell.holiday .ev-cal-num, .ev-cal-cell.holiday.sun .ev-cal-num { color: #dc2626; }', '공휴일 날짜 숫자 빨강');
    ok(css18.indexOf('.ev-cal-bar {') >= 0 && css18.slice(css18.indexOf('.ev-cal-bar {'), css18.indexOf('.ev-cal-bar {') + 400).indexOf('text-overflow: clip') >= 0 && css18.slice(css18.indexOf('.ev-cal-bar {'), css18.indexOf('.ev-cal-bar {') + 400).indexOf('text-overflow: ellipsis') < 0, '일정 막대 말줄임(...) 없이 clip');
    ok(css18.indexOf('.ev-cal-holi {') >= 0 && css18.slice(css18.indexOf('.ev-cal-holi {'), css18.indexOf('.ev-cal-holi {') + 250).indexOf('text-overflow: clip') >= 0 && css18.slice(css18.indexOf('.ev-cal-holi {'), css18.indexOf('.ev-cal-holi {') + 250).indexOf('font-size: 8px') >= 0, '공휴일 이름 8px · 말줄임 없이 clip');
    E18.day = { day: '2026-12-25', focusId: '' };
    const dsHoli = E18.daySheetHtml(); E18.day = { day: '2026-12-24', focusId: '' };
    const dsNoHoli = E18.daySheetHtml(); E18.day = null;
    ok(dsHoli.indexOf('id="evDayHoliday"') >= 0 && dsHoli.indexOf('성탄절') >= 0 && dsNoHoli.indexOf('evDayHoliday') < 0, '날짜 팝업 상단 공휴일 빨간 배지(성탄절) · 평일은 없음');
    has(css18, '.ev-holi-badge {', '팝업 공휴일 배지 CSS');
    C.data.together_events = evSnap26; E18.state = esState26;

    C.data.together_attendance = attSnap; C.data.together_members = memSnap;
    C.today = realToday26; C.ui.tab = 'home'; C.home.attFilter = 'all';
    C.attendance.state.stats.expOpen = false;
    C.attendance.state.checkDate = '2026-12-23'; C.attendance.state.checkSession = 'wed';
  }

  /* ============ 27. 1223-21: 네이버 캘린더 스타일 — 빈 칸 추가·오늘·스와이프 달 이동·반복 일정·종일·D-day ============ */
  console.log('27) 1223-21 일정 달력·반복·D-day');
  {
    const css19 = fs.readFileSync(path.join(ROOT, 'styles.css'), 'utf8');
    const idx19 = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
    const sw19 = fs.readFileSync(path.join(ROOT, 'sw.js'), 'utf8');
    const core19 = fs.readFileSync(path.join(ROOT, 'core.js'), 'utf8');
    has(idx19, '1223-22', 'index.html 캐시 1223-22');
    has(sw19, 'together-v1223-22', 'sw.js CACHE 1223-22');
    eq(C.VERSION, '1223-22', 'core VERSION 1223-22');
    ok(idx19.indexOf('1223-18') < 0 && sw19.indexOf('1223-18') < 0 && core19.indexOf('1223-18') < 0, 'index.html·sw.js·core.js에 1223-18 잔존 0');

    const Ev19 = C.events, realToday27 = C.today;
    const evSnap27 = C.data.together_events;
    C.today = () => '2026-12-23'; // 수요일 고정
    C.ui.tab = 'fellowship'; C.ui.fellowshipType = 'events';

    /* --- 반복 선택 UI·전개 규칙 (weekly/biweekly/monthly/yearly · repeatUntil · 200건 상한) --- */
    eq(Ev19.REPEATS.map(r => [r.id, r.label]), [['none', '반복 안 함'], ['weekly', '매주'], ['biweekly', '격주'], ['monthly', '매월'], ['yearly', '매년']], '반복 선택지 5종(반복 안 함·매주·격주·매월·매년)');
    eq(Ev19.MAX_OCCURRENCES, 200, '반복 전개 상한 = 200건');
    const evWeekly = { id: 'r_w', title: '주간 모임', typeId: 'church', start: '2026-12-24', end: '', repeat: 'weekly', repeatUntil: '2027-01-14', createdAt: 1 };
    eq(Ev19.expandEvent(evWeekly).map(x => x.start), ['2026-12-24', '2026-12-31', '2027-01-07', '2027-01-14'], '매주(weekly): 7일 간격 · repeatUntil 포함');
    eq(Ev19.expandEvent({ id: 'r_b', start: '2026-12-24', repeat: 'biweekly', repeatUntil: '2027-01-31' }).map(x => x.start), ['2026-12-24', '2027-01-07', '2027-01-21'], '격주(biweekly): 14일 간격');
    eq(Ev19.expandEvent({ id: 'r_m', start: '2026-01-31', repeat: 'monthly', repeatUntil: '2026-04-30' }).map(x => x.start), ['2026-01-31', '2026-02-28', '2026-03-31', '2026-04-30'], '매월(monthly): 말일 보정(1/31 → 2/28)');
    eq(Ev19.expandEvent({ id: 'r_y', start: '2024-02-29', repeat: 'yearly', repeatUntil: '2027-03-01' }).map(x => x.start), ['2024-02-29', '2025-02-28', '2026-02-28', '2027-02-28'], '매년(yearly): 윤년 2/29 → 2/28 보정');
    eq(Ev19.expandEvent({ id: 'r_d', start: '2026-12-24', repeat: 'weekly' }).map(x => x.start).slice(-1)[0], '2027-12-23', 'repeatUntil 비움 → 시작일부터 1년치 전개');
    ok(Ev19.expandEvent(evWeekly).every(x => x._repeat === 'weekly' && x.id === 'r_w' && x._occ === x.start), '반복 인스턴스 = 원본 id·반복 정보 유지(원본 1개 수정·삭제로 전체 반영)');
    eq(Ev19.expandEvent({ id: 'r_s', start: '2026-12-26', end: '2026-12-27', repeat: 'weekly', repeatUntil: '2027-01-02' }).map(x => [x.start, Ev19.endsOn(x)]), [['2026-12-26', '2026-12-27'], ['2027-01-02', '2027-01-03']], '여러 날 일정 반복: 회차마다 기간 유지');
    const capList = Ev19.expandEvent({ id: 'r_cap', start: '2026-01-01', repeat: 'weekly', repeatUntil: '2039-12-31' });
    eq(capList.length, 200, '반복 전개 상한 max 200건(무한 루프 방지)');
    eq([capList[0].start, capList[199].start], ['2026-01-01', C.addDays('2026-01-01', 7 * 199)], '상한 200건 = 시작일부터 순서대로 200회차까지');
    eq(Ev19.expandEvent(evWeekly, { rangeStart: '2027-01-01', rangeEnd: '2027-01-31' }).map(x => x.start), ['2027-01-07', '2027-01-14'], 'rangeStart/rangeEnd: 표시 범위 회차만 전개');
    eq(Ev19.expandEvent({ id: 'n1', title: '단일', start: '2026-12-24' }).length, 1, '반복 안 함 일정은 원본 1건 그대로');

    /* --- 데이터 셋업: 반복 일정 포함 --- */
    C.data.together_events = Object.assign({}, evSnap27, {
      e_rep_w: { title: '수요 기도회', typeId: 'church', start: '2026-12-16', end: '', time: '', repeat: 'weekly', repeatUntil: '2027-02-28', createdAt: 10 },
      e_rep_m: { title: '월말 정산', typeId: 'together', start: '2026-11-30', end: '', time: '21:00', repeat: 'monthly', repeatUntil: '2027-02-28', createdAt: 11 },
      e_single: { title: '솔로 일정', typeId: 'youth', start: '2026-12-29', end: '', time: '10:00', createdAt: 12 }
    });
    Ev19.state = { q: '', typeId: 'all', cal: true, ym: '2026-12' };

    /* --- 달력: 반복 인스턴스 가상 전개(칸·막대) --- */
    const tmp27 = doc.createElement('div');
    tmp27.innerHTML = Ev19.calHtml();
    ok(tmp27.querySelectorAll('.ev-cal-bar[data-eid="e_rep_w"]').length === 3, '달력 12월: 매주 수요 기도회 막대 3개(12/16·12/23·12/30)');
    ok(tmp27.querySelector('.ev-cal-bar[data-eid="e_rep_w"][data-date="2026-12-30"]') !== null && tmp27.querySelector('.ev-cal-cell[data-date="2026-12-30"]').classList.contains('has-ev'), '달력: 12/30(다음 회차) 칸에 반복 일정 막대 표시');
    ok(tmp27.querySelector('.ev-cal-bar[data-eid="e_rep_m"][data-date="2026-12-30"]') !== null, '달력: 매월 월말 정산 12/30 회차 막대 표시');
    ok(tmp27.querySelector('.ev-cal-bar[data-eid="e_single"][data-date="2026-12-29"]') !== null, '달력: 단일 일정은 그대로 표시');
    ok(tmp27.querySelector('.ev-cal-bar[data-eid="e_rep_w"][data-date="2026-12-02"]') === null, '달력: 시작일(12/16) 이전 회차는 없음');
    // 월 경계: 1월 달력에도 반복 회차 전개
    Ev19.state.ym = '2027-01';
    const tmp27b = doc.createElement('div'); tmp27b.innerHTML = Ev19.calHtml();
    ok(tmp27b.querySelectorAll('.ev-cal-bar[data-eid="e_rep_w"]').length === 4 && tmp27b.querySelector('.ev-cal-bar[data-eid="e_rep_w"][data-date="2027-01-06"]') !== null, '달력 2027년 1월: 매주 수요 기도회 4회차(1/6·13·20·27) 전개');
    ok(tmp27b.querySelector('.ev-cal-bar[data-eid="e_rep_m"][data-date="2027-01-30"]') !== null, '달력 2027년 1월: 매월 월말 정산 1/30 회차 전개');
    Ev19.state.ym = '2026-12';

    /* --- 오늘 버튼 · 달력 슬라이드 --- */
    C.fellowship.render(doc.getElementById('app'));
    ok(!!doc.getElementById('evCalToday') && doc.getElementById('evCalToday').textContent === '오늘', '달력 헤더에 오늘 버튼(#evCalToday)');
    ok(css19.indexOf('.ev-cal-grid.ev-cal-slide-next') >= 0 && css19.indexOf('@keyframes evCalSlideNext') >= 0 && css19.indexOf('@keyframes evCalSlidePrev') >= 0 && css19.indexOf('@keyframes evTodayFlash') >= 0, '달력 방향 슬라이드·오늘 강조 키프레임 CSS');
    Ev19.state.ym = '2027-03'; Ev19.refreshList();
    eq(doc.getElementById('evCalLabel').textContent, '2027년 3월', '달력을 2027년 3월로 이동');
    Ev19.goToday();
    eq([Ev19.state.ym, doc.getElementById('evCalLabel').textContent], ['2026-12', '2026년 12월'], '오늘 버튼 → 이번 달로 즉시 이동');
    ok(!!doc.querySelector('#evCal .ev-cal-cell.today[data-date="2026-12-23"]'), '오늘 버튼 후 오늘 날짜 칸 강조(.today)');
    Ev19.moveCal(1);
    ok(doc.getElementById('evCalGrid').classList.contains('ev-cal-slide-next') && doc.getElementById('evCalLabel').textContent === '2027년 1월', '다음 달 이동 → 슬라이드 방향 next 클래스');
    Ev19.moveCal(-1);
    ok(doc.getElementById('evCalGrid').classList.contains('ev-cal-slide-prev') && doc.getElementById('evCalLabel').textContent === '2026년 12월', '이전 달 이동 → 슬라이드 방향 prev 클래스');

    /* --- 달력 좌우 스와이프: 왼쪽 밀기=다음 달 · 오른쪽 밀기=이전 달 · 서브탭 스와이프로 새지 않음 --- */
    function touchEvent19(type, x, y) {
      const e = new win.Event(type, { bubbles: true, cancelable: true });
      const tp = { clientX: x, clientY: y };
      try { Object.defineProperty(e, 'touches', { value: type === 'touchend' ? [] : [tp] }); } catch (err) { e.touches = type === 'touchend' ? [] : [tp]; }
      try { Object.defineProperty(e, 'changedTouches', { value: [tp] }); } catch (err) { e.changedTouches = [tp]; }
      return e;
    }
    function swipeCal19(x0, x1) {
      const el = doc.querySelector('#evCal .ev-cal-cell[data-date]');
      el.dispatchEvent(touchEvent19('touchstart', x0, 200));
      el.dispatchEvent(touchEvent19('touchmove', x1, 200));
      el.dispatchEvent(touchEvent19('touchend', x1, 200));
    }
    Ev19.state.ym = '2026-12'; Ev19.refreshList();
    ok(!!doc.querySelector('#evCal .ev-cal-cell[data-date="2026-12-10"]'), '달력 스와이프 대상 칸 존재');
    swipeCal19(320, 120);
    eq([Ev19.state.ym, C.ui.fellowshipType], ['2027-01', 'events'], '달력 왼쪽 밀기 → 다음 달 · 교제록 서브탭(일정→부서)은 바뀌지 않음(터치 전파 차단)');
    ok(doc.getElementById('evCalGrid').classList.contains('ev-cal-slide-next'), '스와이프 다음 달 → 방향 슬라이드(next)');
    swipeCal19(120, 320);
    eq([Ev19.state.ym, C.ui.fellowshipType], ['2026-12', 'events'], '달력 오른쪽 밀기 → 이전 달 · 서브탭 그대로');
    ok(doc.getElementById('evCalGrid').classList.contains('ev-cal-slide-prev'), '스와이프 이전 달 → 방향 슬라이드(prev)');

    /* --- 빈 날짜 칸 탭 → 그 날짜로 일정 추가 폼 바로 열기 (임원 이상) --- */
    Ev19.openDay('2026-12-22');
    ok(!doc.getElementById('evDaySheet') && !!doc.getElementById('evFormModal') && !!doc.getElementById('evTitle') && doc.getElementById('evFormModal').textContent.indexOf('일정 추가') >= 0, '빈 날짜 칸 탭 → 일정 추가 폼 바로 열림');
    eq([doc.getElementById('evStart').value, doc.getElementById('evEnd').value], ['2026-12-22', '2026-12-22'], '빈 칸 날짜 자동 입력(시작일·종료일 = 2026-12-22)');
    ok(Ev19.form && Ev19.form.id === null, '빈 칸 추가 = 새 일정(수정 아님)');
    C.closeModal(); await flush(2);
    ok(!doc.getElementById('evFormModal'), '폼 닫힘');

    /* --- 날짜 팝업의 '＋ 이 날 일정 추가' 버튼 → 팝업 닫고 그 날짜로 폼 열기 --- */
    Ev19.openDay('2026-12-30');
    ok(!!doc.getElementById('evDaySheet') && !!doc.getElementById('evDayAdd') && doc.getElementById('evDayAdd').textContent.indexOf('이 날 일정 추가') >= 0, '날짜 팝업에 ＋ 이 날 일정 추가(#evDayAdd)');
    const dayTxt30 = doc.getElementById('evDayBody').textContent;
    ok(dayTxt30.indexOf('수요 기도회') >= 0 && dayTxt30.indexOf('월말 정산') >= 0 && dayTxt30.indexOf('🔁 매주') >= 0 && dayTxt30.indexOf('🔁 매월') >= 0, '날짜 팝업: 반복 회차 2건 + 🔁 매주·매월 배지');
    ok(doc.getElementById('evDayBody').textContent.indexOf('🕐 종일') >= 0 && doc.getElementById('evDayBody').textContent.indexOf('⏰ 21:00') >= 0, '날짜 팝업: 시간 없으면 종일 · 있으면 시간 표시');
    Ev19.addFromDay();
    ok(!doc.getElementById('evDaySheet') && !!doc.getElementById('evFormModal') && doc.getElementById('evStart').value === '2026-12-30' && doc.getElementById('evEnd').value === '2026-12-30', '＋ 이 날 일정 추가 → 팝업 닫고 2026-12-30 자동 입력 폼');
    C.closeModal(); await flush(2);

    /* --- 반복 선택 저장: 월간 · repeatUntil · 검증 --- */
    Ev19.openForm();
    ok(!!doc.getElementById('evRepeat') && !!doc.getElementById('evRepeatUntil'), '일정 폼에 반복 선택·반복 종료일 입력칸');
    eq(Array.from(doc.querySelectorAll('#evRepeat option')).map(o => [o.value, o.textContent]), [['none', '반복 안 함'], ['weekly', '매주'], ['biweekly', '격주'], ['monthly', '매월'], ['yearly', '매년']], '반복 드롭다운 옵션 5종');
    setInputs({ evTitle: '반복 저장 테스트', evType: 'church', evStart: '2026-12-25', evEnd: '', evRepeat: 'monthly', evRepeatUntil: '2027-03-25' });
    await Ev19.saveForm(); await flush(8);
    const savedRep = Ev19.all().filter(e => e.title === '반복 저장 테스트')[0];
    ok(!!savedRep && savedRep.repeat === 'monthly' && savedRep.repeatUntil === '2027-03-25', '반복 일정 저장: repeat=monthly · repeatUntil=2027-03-25 (기존 together_events 필드)');
    const cardRepSaved = Ev19.cardHtml(savedRep, '2026-12-23', true);
    ok(cardRepSaved.indexOf('🔁 매월') >= 0 && cardRepSaved.indexOf('D-2') >= 0 && cardRepSaved.indexOf('12/25') >= 0, '반복 카드: 🔁 매월 배지 · 다음 회차 기준 D-2');
    Ev19.openForm();
    setInputs({ evTitle: '잘못된 반복', evStart: '2026-12-25', evRepeat: 'weekly', evRepeatUntil: '2026-12-01' });
    await Ev19.saveForm(); await flush(4);
    has(doc.getElementById('toastRoot').textContent, '반복 종료일은 시작일보다 빠를 수 없습니다.', '반복 종료일 < 시작일 검증');
    C.closeModal(); if (Ev19.form) Ev19.form = null; await flush(2);
    await C.db.del('together_events/' + savedRep.id); await flush(4);

    /* --- 카드: 🔁 배지 · 종일 · D-day --- */
    Ev19.state.cal = false; C.fellowship.render(doc.getElementById('app'));
    const cardRepW = doc.getElementById('ev-card-e_rep_w');
    ok(!!cardRepW && cardRepW.textContent.indexOf('🔁 매주') >= 0 && cardRepW.textContent.indexOf('종일') >= 0 && cardRepW.textContent.indexOf('오늘') >= 0 && !cardRepW.classList.contains('is-past'), '반복 카드: 🔁 매주 배지 · 종일 표시 · 다음 회차(오늘) 기준 D-day · 지난 일정 아님');
    const cardSingle = doc.getElementById('ev-card-e_single');
    ok(!!cardSingle && cardSingle.textContent.indexOf('D-6') >= 0 && cardSingle.textContent.indexOf('⏰ 10:00') >= 0, '단일 카드: D-6 배지 · ⏰ 시간 표시');
    has(css19, '.ev-badge.repeat {', '반복 배지 CSS');
    has(css19, '.ev-cal-mid {', '달력 오늘 버튼 묶음 CSS');
    has(css19, '.ev-day-add {', '날짜 팝업 추가 버튼 CSS');

    /* --- 홈 다가오는 일정(2주): 반복 회차 반영 --- */
    const up27 = Ev19.upcoming('2026-12-23');
    eq(up27.filter(e => e.id === 'e_rep_w').map(e => e.start), ['2026-12-23', '2026-12-30', '2027-01-06'], '홈 다가오는 일정(2주): 매주 반복 회차 3개(12/23·12/30·1/6) 반영');
    eq(up27.filter(e => e.id === 'e_rep_m').map(e => e.start), ['2026-12-30'], '홈 다가오는 일정(2주): 매월 반복 회차(12/30) 반영');
    ok(up27.some(e => e.id === 'e_rep_w' && e._repeat === 'weekly' && e._occ === '2026-12-30'), '홈 다가오는 일정 인스턴스에 반복 정보 유지');
    C.ui.tab = 'home'; C.app.render();
    const upRowIds = Array.from(doc.querySelectorAll('#homeUpList .up-row')).map(r => r.id);
    ok(upRowIds.length >= 1 && new Set(upRowIds).size === upRowIds.length, '홈 다가오는 일정 반복 회차 행 DOM id 중복 없음');

    /* --- 부서원(member): 빈 칸 클릭 변화 없음 · ＋ 이 날 일정 추가 미표시 --- */
    Auth.logout(); await Auth.login('park', 'zzzz', true); await flush(6);
    C.ui.tab = 'fellowship'; C.ui.fellowshipType = 'events';
    Ev19.state = { q: '', typeId: 'all', cal: true, ym: '2026-12' };
    C.fellowship.render(doc.getElementById('app'));
    const memEmptyCell = doc.querySelector('#evCal .ev-cal-cell[data-date="2026-12-22"]');
    ok(!!memEmptyCell && !memEmptyCell.classList.contains('can-add') && memEmptyCell.getAttribute('role') === null, '부서원: 빈 날짜 칸은 버튼 아님(can-add·role 없음)');
    Ev19.openDay('2026-12-22');
    ok(!doc.getElementById('evFormModal') && !doc.getElementById('evDaySheet') && Ev19.form === null, '부서원: 빈 칸 클릭 → 변화 없음(일정 추가 폼 안 열림)');
    Ev19.openDay('2026-12-30');
    ok(!!doc.getElementById('evDaySheet') && !doc.getElementById('evDayAdd') && doc.getElementById('evDaySheet').textContent.indexOf('이 날 일정 추가') < 0, '부서원: 날짜 팝업 열람 가능 · ＋ 이 날 일정 추가 버튼 미표시');
    Ev19.closeDay();
    Auth.logout(); await Auth.login('choe', '5678', true); await flush(6);

    C.data.together_events = evSnap27;
    C.today = realToday27; C.ui.tab = 'home';
  }

  /* ============ 28. 1223-21: 일정 달력 통합 격자(날짜 네모칸 안에 일정 막대) · 서브탭 스와이프 원복 ============ */
  console.log('28) 1223-21 달력 통합 격자·서브탭 스와이프 원복');
  {
    const css20 = fs.readFileSync(path.join(ROOT, 'styles.css'), 'utf8');
    const idx20 = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
    const sw20 = fs.readFileSync(path.join(ROOT, 'sw.js'), 'utf8');
    const core20 = fs.readFileSync(path.join(ROOT, 'core.js'), 'utf8');
    const app20 = fs.readFileSync(path.join(ROOT, 'app.js'), 'utf8');
    has(idx20, '1223-22', 'index.html 캐시 1223-22');
    has(sw20, 'together-v1223-22', 'sw.js CACHE 1223-22');
    eq(C.VERSION, '1223-22', 'core VERSION 1223-22');
    ok(idx20.indexOf('1223-19') < 0 && sw20.indexOf('1223-19') < 0 && core20.indexOf('1223-19') < 0, 'index.html·sw.js·core.js에 1223-19 잔존 0');

    /* --- 통합 격자 CSS --- */
    has(css20, '.ev-cal-grid { display: block; background: #fff; border: 1px solid #cbd5e1; border-radius: 10px; overflow: hidden; }', '달력 바깥 테두리 1px #cbd5e1 · 둥근 모서리 10px · overflow hidden');
    has(css20, '.ev-cal-week { position: relative; display: grid; grid-template-columns: repeat(7, minmax(0, 1fr)); min-height: 58px; margin-bottom: 0; border-bottom: 1px solid #e2e8f0; }', '주 행 = 7열 통합 격자 · 최소 높이 58px · 행 하단 구분선 #e2e8f0');
    has(css20, '.ev-cal-days { display: grid; grid-template-columns: repeat(7, minmax(0, 1fr)); gap: 0; grid-column: 1 / -1; grid-row: 1; }', '날짜 칸 층이 주 행 전체(1/-1열 · 1행) 차지 · gap 0 연결 격자');
    has(css20, '.ev-cal-lanes { grid-column: 1 / -1; grid-row: 1; z-index: 2; display: grid; grid-template-columns: repeat(7, minmax(0, 1fr)); gap: 1px 0; margin-top: 0; padding: 18px 0 3px; align-self: start; align-content: start; pointer-events: none; box-sizing: border-box; }', '일정 막대 층이 같은 주 행 안(1/-1열 · 1행 · z-index 2)에 겹쳐 놓임');
    has(css20, '.ev-cal-cell { display: block; min-height: 58px; min-width: 0; background: #fff; border: none; border-right: 1px solid #e2e8f0; border-radius: 0; padding: 2px 3px 4px; overflow: hidden; box-sizing: border-box; }', '날짜 칸: 개별 둥근 테두리 제거(border-radius 0 · 세로선 1px #e2e8f0만) · 최소 높이 58px');
    has(css20, '.ev-cal-cell.today { background: #eff6ff; border: none; border-right: 1px solid #e2e8f0; border-radius: 0; box-shadow: inset 0 0 0 1.5px #2563eb; z-index: 1; }', '오늘 칸: 연한 파란 배경 #eff6ff + 안쪽 파란 테두리(막대 포함 칸 전체 강조)');
    has(css20, '.ev-cal-cell.today .ev-cal-num { background: #2563eb; color: #fff;', '오늘 날짜 숫자 = 파란 원형 배지');
    has(css20, '.ev-cal-week.has-holi .ev-cal-lanes { padding-top: 27px; }', '공휴일 주: 공휴일 이름 아래로 막대 시작(패딩 27px)');
    has(css20, '.ev-cal-bar { width: auto; margin: 0 2px; pointer-events: auto; }', '막대: 칸 안쪽 여백(2px) · 오버레이 위에서 클릭 가능');
    ok(css20.indexOf('.ev-cal-cell {') >= 0 && css20.indexOf('.ev-cal-week.has-holi .ev-cal-lanes') > css20.indexOf('.ev-cal-lanes {'), '1223-22 통합 격자 규칙이 기존 1223-18 규칙 뒤에서 덮음');

    /* --- 통합 격자 구조 --- */
    const Ev20 = C.events, realToday28 = C.today, evSnap28 = C.data.together_events, esState28 = Object.assign({}, Ev20.state);
    C.today = () => '2026-12-23';
    C.data.together_events = Object.assign({}, evSnap28, {
      e_span20: { title: '겨울 수련회', typeId: 'youth', start: '2026-12-24', end: '2026-12-29', createdAt: 1 },
      e_xmas20: { title: '성탄 예배', typeId: 'church', start: '2026-12-25', createdAt: 2 }
    });
    Ev20.state = { q: '', typeId: 'all', cal: true, ym: '2026-12' };
    const tmp28 = doc.createElement('div'); tmp28.innerHTML = Ev20.calHtml();
    const weeks28 = Array.from(tmp28.querySelectorAll('.ev-cal-grid > .ev-cal-week'));
    ok(weeks28.length === 5 && tmp28.querySelectorAll('.ev-cal-grid .ev-cal-cell[data-date]').length === 31, '달력: 단일 .ev-cal-grid 안 5주 · 12월 31칸');
    ok(weeks28.every(w => w.children.length >= 1 && w.children[0].classList.contains('ev-cal-days') && w.children[0].children.length === 7 && Array.from(w.children[0].children).every(c => c.classList.contains('ev-cal-cell'))), '각 주 행(.ev-cal-week) = 7칸 .ev-cal-days 자식');
    const holiCell28 = tmp28.querySelector('.ev-cal-cell.holiday[data-date="2026-12-25"]');
    const holiWeek28 = holiCell28 ? holiCell28.closest('.ev-cal-week') : null;
    ok(!!holiWeek28 && holiWeek28.classList.contains('has-holi'), '공휴일(12/25 성탄절) 있는 주 행에 .has-holi 클래스');
    ok(weeks28.filter(w => !w.classList.contains('has-holi')).every(w => !w.querySelector('.ev-cal-cell.holiday')), '공휴일 없는 주에는 .has-holi 없음');
    const lanes28 = tmp28.querySelector('.ev-cal-week .ev-cal-lanes');
    ok(!!lanes28 && lanes28.parentElement.classList.contains('ev-cal-week') && lanes28.closest('.ev-cal-week') === lanes28.parentElement, '.ev-cal-lanes가 주 행(.ev-cal-week) 안에 있음(칸 바깥으로 분리되지 않음)');
    ok(!!lanes28 && lanes28.querySelectorAll('.ev-cal-bar').length >= 2 && lanes28.querySelector('.ev-cal-bar[data-eid="e_span20"]') !== null, '통합 격자 주 행 안에 일정 막대(겨울 수련회 등) 들어감');
    const bar28 = lanes28 ? lanes28.querySelector('.ev-cal-bar[data-eid="e_span20"]') : null;
    ok(!!bar28 && bar28.style.gridColumn.indexOf('5 / span 3') >= 0 && bar28.getAttribute('data-lane') === '0', '다중 일정 막대 12/24~26 = 5열 3칸 연속(주 행 칸 안을 가로질러 이어짐)');
    const xmasBar28 = lanes28 ? lanes28.querySelector('.ev-cal-bar[data-eid="e_xmas20"]') : null;
    ok(!!xmasBar28 && xmasBar28.getAttribute('data-lane') === '1' && xmasBar28.style.gridColumn.indexOf('6 / span 1') >= 0, '12/25 성탄 예배 막대는 같은 주 행 레인 1 · 6열');
    ok(weeks28.filter(w => w.querySelector('.ev-cal-lanes')).every(w => w.querySelectorAll('.ev-cal-lanes').length === 1), '막대 있는 주마다 .ev-cal-lanes 1개(주 행당 하나)');
    ok(!!tmp28.querySelector('.ev-cal-cell.today[data-date="2026-12-23"]'), '오늘 날짜 칸(.today) 12/23 유지');
    ok(!!tmp28.querySelector('.ev-cal-cell.can-add[data-date="2026-12-22"]'), '빈 날짜 칸 탭 추가용 .can-add 유지');
    ok(tmp28.querySelectorAll('.ev-cal-dow').length === 7, '요일 머리글 7개 유지');
    const cssRule20 = (sel) => { const i = css20.lastIndexOf(sel + ' {'); return i < 0 ? '' : css20.slice(i, css20.indexOf('}', i) + 1); };
    const barRule18 = css20.slice(css20.indexOf('.ev-cal-bar { min-width: 0;'), css20.indexOf('.ev-cal-bar { min-width: 0;') + 500);
    ok(barRule18.indexOf('text-overflow: clip') >= 0 && barRule18.indexOf('ellipsis') < 0, '일정 막대 text-overflow: clip 유지(말줄임 없음)');
    ok(cssRule20('.ev-cal-cell.today').indexOf('background: #eff6ff') >= 0 && cssRule20('.ev-cal-cell.today').indexOf('inset 0 0 0 1.5px #2563eb') >= 0, '오늘 칸 배경 #eff6ff·파란 내부 테두리 규칙이 최종 우선');
    ok(css20.indexOf('.ev-cal-holi {') >= 0 && css20.indexOf('.ev-cal-holi { margin-top: 0; height: 9px; line-height: 9px; }') >= 0, '공휴일 이름 줄 높이 9px(막대 패딩 27px와 정렬)');
    C.data.together_events = evSnap28; Ev20.state = esState28; C.today = realToday28;

    /* --- 1223-21 원복: 서브탭 스와이프 방향 슬라이드·저항감 코드/CSS 제거, 달력 스와이프는 유지 --- */
    ok(css20.indexOf('.swipe-in-next') < 0 && css20.indexOf('.swipe-in-prev') < 0 && css20.indexOf('@keyframes swipeInNext') < 0 && css20.indexOf('@keyframes swipeInPrev') < 0, 'CSS: 서브탭 스와이프 방향 슬라이드 제거');
    ok(core20.indexOf('lastSwipeDir') < 0 && core20.indexOf('swipeAnim') < 0, 'core.js: 스와이프 방향 슬라이드 기록·호출 제거');
    ok(app20.indexOf('swipeAnim') < 0, 'app.js: swipeAnim 제거');
    ok(core20.indexOf("addEventListener('touchmove'") < 0, 'core.js: touchmove 저항감(rubber-band) 리스너 제거');
    has(core20, "el.closest('input, textarea, select, [contenteditable=\"true\"], .seg, .table-wrap, .acc-ledger, .barchart, .calendar, .people-box, .chip-row, .ev-cal')", 'core.js: 서브탭 스와이프는 .ev-cal(달력) 제외 유지');
    has(fs.readFileSync(path.join(ROOT, 'events.js'), 'utf8'), 'E.swipeCal = function (dir)', '달력 좌우 스와이프 달 이동(1223-19) 유지');
    has(css20, '.ev-cal-grid.ev-cal-slide-next', '달력 월 이동 방향 슬라이드 CSS 유지');
  }

  /* ============ 29. 1223-21: sw.js 네트워크 우선 전환 · 새 버전 자동 반영 ============ */
  console.log('29) 1223-21 sw.js 네트워크 우선 · 새 버전 자동 반영');
  {
    const idx21 = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
    const sw21 = fs.readFileSync(path.join(ROOT, 'sw.js'), 'utf8');
    const core21 = fs.readFileSync(path.join(ROOT, 'core.js'), 'utf8');
    const app21 = fs.readFileSync(path.join(ROOT, 'app.js'), 'utf8');
    has(idx21, '1223-22', 'index.html 캐시 1223-22');
    has(sw21, 'together-v1223-22', 'sw.js CACHE 1223-22');
    eq(C.VERSION, '1223-22', 'core VERSION 1223-22');
    ok(idx21.indexOf('1223-20') < 0 && sw21.indexOf('1223-20') < 0 && core21.indexOf('1223-20') < 0, 'index.html·sw.js·core.js에 1223-20 잔존 0');

    /* --- 가짜 CacheStorage·fetch로 sw.js fetch 핸들러 실행 --- */
    const store = {};
    const swL = {};
    let netDown = false;
    const netLog = [];
    const deletedCaches = [];
    let addAllList = null, swSkip = 0, swClaim = 0;
    const mkRes = (body, ok, status) => ({ body: body, ok: ok !== false, status: status || 200, clone: function () { return mkRes(body, ok, status); } });
    const normKey = (req) => {
      const u = typeof req === 'string' ? new win.URL(req, 'https://example.test/TOGETHER/') : new win.URL(req.url, 'https://example.test/TOGETHER/');
      return u.origin + u.pathname;
    };
    const fakeCache = {
      match: async (req) => {
        const k = normKey(req);
        return store[k] ? mkRes(store[k].body, store[k].ok, store[k].status) : undefined;
      },
      put: async (req, res) => { store[normKey(req)] = { body: res.body, ok: res.ok, status: res.status }; },
      addAll: async (list) => { addAllList = list.slice(); }
    };
    const fakeCaches = {
      open: async () => fakeCache,
      keys: async () => ['together-v1200-01', 'together-v1223-21', 'together-v1223-22', 'other-cache'],
      delete: async (k) => { deletedCaches.push(k); return true; }
    };
    const fakeFetch = async (req, opt) => {
      const url = typeof req === 'string' ? req : req.url;
      netLog.push({ url: url, cache: opt && opt.cache });
      if (netDown) throw new Error('offline');
      return mkRes('NET:' + url, true, 200);
    };
    const fakeSelf = {
      addEventListener: (t, f) => { swL[t] = f; },
      location: { origin: 'https://example.test' },
      registration: { scope: 'https://example.test/TOGETHER/' },
      clients: { matchAll: async () => [], openWindow: async () => {}, claim: async () => { swClaim++; } },
      skipWaiting: async () => { swSkip++; }
    };
    new Function('self', 'caches', 'fetch', 'Response', 'URL', sw21)(fakeSelf, fakeCaches, fakeFetch, { error: () => ({ error: true }) }, win.URL);
    ok(typeof swL.fetch === 'function' && typeof swL.install === 'function' && typeof swL.activate === 'function' && typeof swL.notificationclick === 'function', 'sw.js install·activate·fetch·notificationclick 핸들러 유지');

    const runFetch = (url, extra) => {
      let responded = null;
      const ev = { request: Object.assign({ url: url, method: 'GET', mode: 'cors' }, extra || {}), respondWith: (p) => { responded = p; }, waitUntil: () => {} };
      swL.fetch(ev);
      return responded;
    };

    /* (1) 온라인 JS: 네트워크 우선(no-store) → 최신 응답 반환 + 캐시 갱신 */
    store['https://example.test/TOGETHER/core.js'] = { body: 'OLD-CORE', ok: true, status: 200 };
    netDown = false; netLog.length = 0;
    const r1 = await runFetch('https://example.test/TOGETHER/core.js?v=1223-22');
    ok(r1 && String(r1.body).indexOf('NET:') === 0, '온라인 JS: 옛 캐시가 아니라 네트워크 최신 응답 반환');
    ok(netLog.length === 1 && netLog[0].cache === 'no-store', 'JS 요청은 fetch(request, { cache: "no-store" })로 HTTP 캐시 우회');
    eq(store['https://example.test/TOGETHER/core.js'].body, 'NET:https://example.test/TOGETHER/core.js?v=1223-22', '온라인 응답 res.ok → 캐시 갱신 저장');

    /* (2) 오프라인 JS·CSS: 캐시 폴백(ignoreSearch로 버전 쿼리 무시) */
    netDown = true;
    store['https://example.test/TOGETHER/styles.css'] = { body: 'CACHED-CSS', ok: true, status: 200 };
    const r2 = await runFetch('https://example.test/TOGETHER/styles.css?v=1223-22');
    eq(r2 && r2.body, 'CACHED-CSS', '오프라인 CSS: 캐시 폴백 반환');
    const r2b = await runFetch('https://example.test/TOGETHER/core.js?v=1223-22');
    ok(r2b && String(r2b.body).indexOf('NET:') === 0, '오프라인 JS: 직전 온라인 응답 캐시로 폴백');
    const r2c = await runFetch('https://example.test/TOGETHER/nope.js');
    ok(r2c && r2c.error === true, '오프라인 + 캐시 없음 → Response.error()');

    /* (3) navigate(HTML) 네트워크 우선 → 오프라인 캐시 폴백 */
    netDown = false;
    store['https://example.test/TOGETHER/index.html'] = { body: 'OLD-HTML', ok: true, status: 200 };
    const r3 = await runFetch('https://example.test/TOGETHER/index.html?v=1223-22', { mode: 'navigate' });
    ok(r3 && String(r3.body).indexOf('NET:') === 0 && store['https://example.test/TOGETHER/index.html'].body.indexOf('NET:') === 0, 'HTML(navigate): 네트워크 우선 응답 + 캐시 갱신');
    netDown = true;
    store['https://example.test/TOGETHER/'] = { body: 'CACHED-ROOT', ok: true, status: 200 };
    const r4 = await runFetch('https://example.test/TOGETHER/?utm=1', { mode: 'navigate' });
    eq(r4 && r4.body, 'CACHED-ROOT', '오프라인 페이지 이동: 루트 캐시 폴백');

    /* (4) manifest도 네트워크 우선 */
    netDown = false; netLog.length = 0;
    store['https://example.test/TOGETHER/manifest.webmanifest'] = { body: 'OLD-MANIFEST', ok: true, status: 200 };
    const r5 = await runFetch('https://example.test/TOGETHER/manifest.webmanifest?v=1223-22');
    ok(r5 && String(r5.body).indexOf('NET:') === 0 && netLog.length === 1 && netLog[0].cache === 'no-store', 'manifest.webmanifest: 네트워크 우선');

    /* (5) 이미지·아이콘은 캐시 우선 유지 (캐시 있으면 네트워크 안 탐) */
    netDown = false; netLog.length = 0;
    store['https://example.test/TOGETHER/icon-192.png'] = { body: 'CACHED-ICON', ok: true, status: 200 };
    const r6 = await runFetch('https://example.test/TOGETHER/icon-192.png');
    eq(r6 && r6.body, 'CACHED-ICON', 'icon-192.png: 캐시 우선 반환');
    ok(netLog.length === 0, '이미지 캐시 히트 시 네트워크 요청 없음');
    const r6b = await runFetch('https://example.test/TOGETHER/icon-512.png');
    ok(r6b && String(r6b.body).indexOf('NET:') === 0 && netLog.length === 1 && store['https://example.test/TOGETHER/icon-512.png'].body.indexOf('NET:') === 0, '이미지 캐시 미스 시 네트워크에서 받아 캐시 저장');

    /* (6) 비-GET·외부(Firebase) 요청은 가로채지 않음 */
    let extResponded = false;
    swL.fetch({ request: { url: 'https://example.test/TOGETHER/api', method: 'POST' }, respondWith: () => { extResponded = true; } });
    swL.fetch({ request: { url: 'https://churchschool-7aad6-default-rtdb.firebaseio.com/together_events.json', method: 'GET', mode: 'cors' }, respondWith: () => { extResponded = true; } });
    ok(extResponded === false, '비-GET·외부(Firebase) 요청은 가로채지 않음');

    /* (7) install: ASSETS 프리캐시 + skipWaiting / activate: 옛 together-* 캐시 삭제 + clients.claim */
    let installWait = null;
    swL.install({ waitUntil: (p) => { installWait = p; } });
    await installWait; await flush(2);
    ok(!!addAllList && addAllList.indexOf('index.html') >= 0 && addAllList.indexOf('sw.js') < 0 && addAllList.indexOf('icon-192.png') >= 0, 'install: 정적 ASSETS(addAll) 프리캐시');
    ok(swSkip === 1, 'install: skipWaiting() 호출');
    let actWait = null;
    swL.activate({ waitUntil: (p) => { actWait = p; } });
    await actWait; await flush(2);
    eq(deletedCaches, ['together-v1200-01', 'together-v1223-21'], 'activate: 현재 버전(1223-22) 외 옛 together-* 캐시만 삭제');
    ok(swClaim === 1, 'activate: clients.claim() 호출');

    /* (8) 알림 클릭 notificationclick 핸들러 유지 */
    let notifOpened = null;
    fakeSelf.clients.openWindow = async (u) => { notifOpened = u; };
    let notifWait = null;
    swL.notificationclick({ notification: { data: { tab: 'meeting', date: '2026-12-23', session: 'wed' }, close: () => {} }, waitUntil: (p) => { notifWait = p; } });
    await notifWait; await flush(2);
    eq(notifOpened, 'https://example.test/TOGETHER/?tab=meeting&date=2026-12-23&session=wed', 'notificationclick: 딥링크 새 창 열기 유지');

    /* (9) app.js 새 버전 자동 반영 가드: controllerchange 1회 리로드 (무한 루프 방지) */
    has(app21, "sw.addEventListener('controllerchange'", 'app.js: controllerchange 리스너 등록');
    has(app21, 'var hadController = !!sw.controller;', 'app.js: 기존 컨트롤러 보유(hadController) 확인');
    has(app21, 'swReloading = true;', 'app.js: 1회만 리로드하는 무한 루프 방지 플래그');
    has(app21, 'location.reload()', 'app.js: controllerchange 시 안전 리로드');
    has(app21, 'reg.update()', 'app.js: 서비스워커 update() 호출');
    has(app21, "sw.register('sw.js', { updateViaCache: 'none' })", 'app.js: sw.js를 updateViaCache: none으로 등록(GitHub Pages max-age=600 무시)');
    ok(app21.indexOf('if (!hadController || swReloading) return;') >= 0, 'app.js: 첫 설치(hadController=false)·이미 리로드한 경우는 리로드 안 함');
  }

  /* ============ 30. 1223-22: 새로고침 시 화면 상태 전체 유지 + 미션 진행률 4개 구분 색감 ============ */
  console.log('30) 1223-22 새로고침 화면 상태 전체 유지 · 미션 4개 카드 구분');
  {
    const AC = C.accounting;
    const idx22 = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
    const sw22 = fs.readFileSync(path.join(ROOT, 'sw.js'), 'utf8');
    const core22 = fs.readFileSync(path.join(ROOT, 'core.js'), 'utf8');
    const app22 = fs.readFileSync(path.join(ROOT, 'app.js'), 'utf8');
    const css22 = fs.readFileSync(path.join(ROOT, 'styles.css'), 'utf8');
    has(idx22, '1223-22', 'index.html 캐시 1223-22');
    has(sw22, 'together-v1223-22', 'sw.js CACHE 1223-22');
    eq(C.VERSION, '1223-22', 'core VERSION 1223-22');
    ok(idx22.indexOf('1223-21') < 0 && sw22.indexOf('1223-21') < 0 && core22.indexOf('1223-21') < 0, 'index.html·sw.js·core.js에 1223-21 잔존 0');

    /* (1) 일정: 달력 보기·달력 연월·종류 필터·검색어 저장/복원 */
    const Ev22 = C.events;
    Ev22.state = { q: '', typeId: 'all', cal: false, ym: '' };
    C.ui.tab = 'fellowship'; C.ui.fellowshipType = 'events';
    Ev22.toggleCal();
    Ev22.moveCal(1);
    eq(Ev22.calYm(), '2027-01', '달력 다음 달 이동 → 2027-01');
    Ev22.setTypeFilter('church'); Ev22.setQuery('예배');
    let r30 = C.lsGet(C.ROUTE_KEY, null);
    ok(!!r30 && !!r30.view && !!r30.view.events, 'tg_last_route.view.events 저장');
    eq([r30.view.events.view, r30.view.events.calYm, r30.view.events.typeFilter, r30.view.events.q], ['cal', '2027-01', 'church', '예배'], '일정 상태 저장: 달력 보기·2027-01·교회 필터·검색어');
    Ev22.state = { q: '', typeId: 'all', cal: false, ym: '' };
    C.ui = { tab: 'home', fellowshipType: 'dept', mView: 'mine', aView: 'check', adView: 'me', accView: 'ledger' };
    ok(C.restoreRoute(), '저장 경로 복원(일정)');
    eq([C.ui.tab, C.ui.fellowshipType], ['fellowship', 'events'], '탭·교제록 서브탭 복원');
    eq([Ev22.state.cal, Ev22.calYm(), Ev22.state.typeId, Ev22.state.q], [true, '2027-01', 'church', '예배'], '새로고침 후 일정: 달력 보기·2027년 1월·종류 필터·검색어 유지');
    C.ui.tab = 'fellowship'; C.ui.fellowshipType = 'events'; C.app.render();
    eq(doc.getElementById('evCalLabel').textContent, '2027년 1월', '복원 렌더 달력 라벨 2027년 1월');
    eq(doc.getElementById('evQ').value, '예배', '복원 렌더 검색어 입력칸 값');
    ok(!!doc.querySelector('#evFilter .ev-chip.active[data-tid="church"]'), '복원 렌더 종류 필터 칩 활성');
    /* 안전 검증: 잘못된 값은 기본값으로 */
    Ev22.restoreViewState({ view: 'nope', calYm: '9999-99', typeFilter: 123, q: { x: 1 } });
    eq([Ev22.state.cal, Ev22.state.ym, Ev22.state.typeId, Ev22.state.q], [false, '', 'all', ''], '일정 잘못된 저장값 → 안전 기본값');

    /* (2) 출석부: 날짜·모임·통계 기간/연도/세부기간/모임 필터·검색·개근상·엑셀 범위 */
    A.state = null; A.initState();
    C.ui.tab = 'meeting'; C.ui.aView = 'stats';
    A.setCheckSession('sat');
    eq([A.state.checkDate, A.state.checkSession], ['2026-12-26', 'sat'], '출석 모임 토 → 그 주 토요일 날짜(2026-12-26)');
    A.setStat('periodType', 'quarter'); A.setStat('year', 2025); A.setStat('quarter', 2); A.setStat('session', 'wed');
    A.setMemberSearch('김'); A.setAward('mode', 'year'); A.setAward('year', 2024); A.setAward('quarter', 3);
    A.setExp('start', '2026-01-01'); A.setExp('end', '2026-06-30'); A.setExp('session', 'sun');
    r30 = C.lsGet(C.ROUTE_KEY, null);
    eq([r30.view.attendance.date, r30.view.attendance.session, r30.view.attendance.mode, r30.view.attendance.year, r30.view.attendance.quarter, r30.view.attendance.sessionFilter, r30.view.attendance.search], ['2026-12-26', 'sat', 'quarter', 2025, 2, 'wed', '김'], '출석 상태 저장: 날짜·모임·분기 모드·연도·분기·모임 필터·검색어');
    eq([r30.view.attendance.awardMode, r30.view.attendance.awardYear, r30.view.attendance.awardQuarter], ['year', 2024, 3], '개근상 모드·연도·분기 저장');
    eq([r30.view.attendance.exp.start, r30.view.attendance.exp.end, r30.view.attendance.exp.session], ['2026-01-01', '2026-06-30', 'sun'], '엑셀 추출 기간·모임 저장');
    A.state = null; C.ui = { tab: 'home', fellowshipType: 'dept', mView: 'mine', aView: 'check', adView: 'me', accView: 'ledger' };
    C.restoreRoute();
    eq([C.ui.tab, C.ui.aView], ['meeting', 'stats'], '출석부 탭·통계 서브탭 복원');
    eq([A.state.checkDate, A.state.checkSession], ['2026-12-26', 'sat'], '출석 날짜·모임 복원');
    eq([A.state.stats.periodType, A.state.stats.year, A.state.stats.quarter, A.state.stats.half, A.state.stats.session, A.state.stats.search], ['quarter', 2025, 2, 2, 'wed', '김'], '통계 기간 모드·연도·세부 기간·모임 필터·검색어 복원');
    eq([A.state.award.mode, A.state.award.year, A.state.award.quarter], ['year', 2024, 3], '개근상 상태 복원');
    eq([A.state.exp.start, A.state.exp.end, A.state.exp.session], ['2026-01-01', '2026-06-30', 'sun'], '엑셀 범위 복원');
    A.render(doc.getElementById('app'));
    ok(!!doc.getElementById('statQuarter') && doc.getElementById('statQuarter').value === '2' && !!doc.getElementById('statYear') && doc.getElementById('statSearch').value === '김', '출석 통계 복원 렌더: 분기 선택·연도·검색칸 값');
    A.restoreViewState({ date: 'nope', session: 'x', mode: 'decade', year: 'x', month: 99, quarter: 0, half: 5, sessionFilter: 'zz', search: 3, awardMode: 'x', exp: { start: 'x', end: 'y', session: 'z' } });
    ok(C.isYmd(A.state.checkDate) && A.state.checkSession === 'sat' && A.state.stats.periodType === 'quarter' && A.state.stats.year === 2025 && A.state.stats.month === 12 && A.state.stats.session === 'wed', '출석 잘못된 저장값 → 안전 무시');

    /* (3) 회계: 장부 선택 월·회비 납입 현황 연도 */
    C.ui.tab = 'accounting'; AC.setView('dues', true); AC.setMonth('2025-03'); AC.setDuesYear(2025);
    r30 = C.lsGet(C.ROUTE_KEY, null);
    eq([r30.view.accounting.ym, r30.view.accounting.duesYear], ['2025-03', 2025], '회계 상태 저장: 장부 월 2025-03·회비 연도 2025');
    AC.state.month = ''; AC.state.duesYear = 0; C.ui.accView = 'ledger';
    C.restoreRoute();
    eq([C.ui.tab, C.ui.accView, AC.state.month, AC.state.duesYear], ['accounting', 'dues', '2025-03', 2025], '회계 탭·서브탭·장부 월·회비 연도 복원');
    AC.restoreViewState({ ym: 'bad', duesYear: 1999 });
    eq([AC.state.month, AC.state.duesYear], ['2025-03', 2025], '회계 잘못된 저장값 → 안전 무시');

    /* (4) 미션: 주차 정산 선택 주·기간 모드·연별 벌금 연도·모아보기 작성자/검색어·피드 필터 */
    C.ui.tab = 'mission'; C.ui.mView = 'all';
    M.setWeek('2026-12-07'); M.setFineYear(2024);
    M.setAllFilter('piece', 'who', 'u_tester'); M.setAllFilter('piece', 'q', '묵상'); M.setAllFilter('thanks', 'q', '감사'); M.setFeed('piece');
    r30 = C.lsGet(C.ROUTE_KEY, null);
    eq([r30.view.missions.periodKind, r30.view.missions.periodWeek, r30.view.missions.fineYear, r30.view.missions.feedKind], ['weekpick', '2026-12-07', 2024, 'piece'], '미션 상태 저장: 주차·기간 모드·연별 연도·피드 필터');
    eq([r30.view.missions.allFilter.piece.who, r30.view.missions.allFilter.piece.q, r30.view.missions.allFilter.thanks.q], ['u_tester', '묵상', '감사'], '모아보기 작성자 필터·검색어 저장');
    M.periodKind = undefined; M.periodWeek = ''; M.periodYear = 0; M.feedKind = 'all'; M.allFilter = { piece: { q: '', who: '' }, thanks: { q: '', who: '' } };
    C.ui = { tab: 'home', fellowshipType: 'dept', mView: 'mine', aView: 'check', adView: 'me', accView: 'ledger' };
    C.restoreRoute();
    eq([C.ui.tab, C.ui.mView], ['mission', 'all'], '미션 탭·전체 현황 서브탭 복원');
    eq([M.periodKind, M.periodWeek, M.fineYear(), r30.view.missions.feedKind === 'piece' && M.feedKind === 'piece'], ['weekpick', '2026-12-07', 2024, true], '주차 정산 선택 주·연별 벌금 연도·피드 필터 복원');
    eq([M.allFilter.piece.who, M.allFilter.piece.q, M.allFilter.thanks.q], ['u_tester', '묵상', '감사'], '모아보기 작성자 필터·검색어 복원');
    M.setPeriod('cum'); M.render(doc.getElementById('app'));
    ok(doc.getElementById('app').innerHTML.indexOf('누적 총 정산금') >= 0 && doc.getElementById('fineCumLabel').textContent.indexOf('기준일') >= 0, '누적 모드 복원 렌더(누적 총 정산금·기준일)');
    M.restoreViewState({ periodKind: 'x', periodWeek: 'nope', fineYear: 'x', feedKind: 'zz', allFilter: { piece: { q: 3, who: {} } } });
    eq([M.periodKind, M.periodWeek, M.feedKind], ['cum', '2026-12-07', 'piece'], '미션 잘못된 저장값 → 안전 무시(기존 값 유지)');

    /* (5) 홈: 출석 필터·다가오는 일정 펼침 */
    C.ui.tab = 'home'; C.home.setAttFilter('sun'); C.home.upOpen = false; C.home.toggleUpcoming();
    r30 = C.lsGet(C.ROUTE_KEY, null);
    eq([r30.view.home.attFilter, r30.view.home.upOpen], ['sun', true], '홈 상태 저장: 출석 기간 필터·다가오는 일정 펼침');
    C.home.attFilter = 'all'; C.home.upOpen = false;
    C.restoreRoute();
    eq([C.home.attFilter, C.home.upOpen], ['sun', true], '홈 상태 복원: 출석 필터·일정 펼침');
    C.home.attFilter = 'all'; C.home.upOpen = false;

    /* (6) 열려 있던 안전한 조회 팝업 복원 (sessionStorage · 새로고침/같은 탭 한정) */
    C.ui.tab = 'mission'; C.ui.mView = 'mine'; C.ui.aView = 'check'; M.render(doc.getElementById('app'));
    M.openMission('prayer');
    let os30 = C.loadOpenSheet();
    ok(M.sheetKey === 'prayer' && !!doc.getElementById('missionSheet'), '기도 팝업 열림');
    eq([os30 && os30.kind, os30 && os30.key], ['mission', 'prayer'], '열린 미션 팝업 sessionStorage 기록(tg_open_sheet)');
    /* 새로고침 시뮬레이션: 메모리 상태만 비우고 sessionStorage 는 유지 */
    M.sheetKey = null; M._pieceBase = null; M._thanksBase = null; const sr30 = doc.getElementById('sheetRoot'); if (sr30) sr30.innerHTML = ''; C._layers = [];
    try { doc.body.classList.remove('sheet-open'); } catch (e) {}
    ok(C.app.restoreOpenSheet() && M.sheetKey === 'prayer' && !!doc.getElementById('missionSheet') && !!doc.getElementById('prTimer'), '새로고침 후 기도 팝업·타이머 그대로 복원');
    M.closeMission(true);
    eq(C.loadOpenSheet(), null, '팝업 닫으면 저장 기록 삭제');
    /* 주간 현황 팝업 */
    M.openWeeklyStatusSheet();
    os30 = C.loadOpenSheet(); eq([os30.kind, os30.key], ['mission', 'weekly'], '주간 현황 팝업도 기록');
    M.sheetKey = null; if (sr30) sr30.innerHTML = ''; C._layers = [];
    ok(C.app.restoreOpenSheet() && M.sheetKey === 'weekly' && !!doc.getElementById('weeklyStatusTbl'), '새로고침 후 주간 현황 팝업 복원');
    M.closeMission(true);
    /* 맥체인 팝업: 보던 날짜·달도 함께 복원 */
    M.mcDate = '2026-12-20'; M.mcMonth = '2026-12';
    M.openMission('mcheyne');
    os30 = C.loadOpenSheet(); eq([os30.key, os30.date, os30.month], ['mcheyne', '2026-12-20', '2026-12'], '맥체인 팝업은 보던 날짜·달도 기록');
    M.sheetKey = null; M.mcDate = ''; M.mcMonth = ''; if (sr30) sr30.innerHTML = ''; C._layers = [];
    ok(C.app.restoreOpenSheet() && M.sheetKey === 'mcheyne' && M.mcDate === '2026-12-20' && M.mcMonth === '2026-12' && !!doc.getElementById('missionSheet'), '새로고침 후 맥체인 팝업·보던 날짜 복원');
    M.closeMission(true);
    /* 조각말씀 팝업: 빈 추가 폼 내용 없이 조회 팝업만 */
    M.openMission('piece');
    M.sheetKey = null; if (sr30) sr30.innerHTML = ''; C._layers = [];
    ok(C.app.restoreOpenSheet() && M.sheetKey === 'piece' && !!doc.getElementById('missionSheet') && M.editingPiece === null, '새로고침 후 조각말씀 팝업 복원(수정 모드·빈 입력 없음)');
    M.closeMission(true);
    /* 안전하지 않은 값·확인창은 복원하지 않음 */
    C.saveOpenSheet({ kind: 'mission', key: 'evil' });
    ok(!C.app.restoreOpenSheet() && M.sheetKey === null, '알 수 없는 팝업 키는 복원하지 않음');
    C.clearOpenSheet();
    C.saveOpenSheet({ kind: 'modal', key: 'confirm' });
    ok(!C.app.restoreOpenSheet(), '삭제·편집 확인창 종류는 복원하지 않음');
    C.clearOpenSheet();
    C.modal('테스트 확인', '<div>x</div>');
    eq(C.loadOpenSheet(), null, '일반 모달은 팝업 기록을 만들지 않음');
    C.closeModal();
    /* 일정 날짜 팝업 */
    const ev22Id = 'ev22test';
    C.data.together_events = Object.assign({}, C.data.together_events, { [ev22Id]: { title: '1223-22 테스트 일정', typeId: 'church', start: '2026-12-26', end: '2026-12-26', createdAt: 1 } });
    Ev22.restoreViewState({ view: 'list', calYm: '', typeFilter: 'all', q: '' });
    C.ui.tab = 'fellowship'; C.ui.fellowshipType = 'events'; C.app.render();
    Ev22.openDay('2026-12-26');
    os30 = C.loadOpenSheet();
    ok(!!doc.getElementById('evDaySheet') && os30 && os30.kind === 'evDay' && os30.day === '2026-12-26', '일정 날짜 팝업 열림 → sessionStorage 기록');
    /* 새로고침 시뮬레이션 */
    Ev22.closeDay();
    C.clearOpenSheet();
    C.saveOpenSheet({ kind: 'evDay', day: '2026-12-26', focusId: '' });
    Ev22.day = null; const edr30 = doc.getElementById('evDayRoot'); if (edr30) edr30.innerHTML = ''; C._layers = [];
    ok(C.app.restoreOpenSheet() && Ev22.day && Ev22.day.day === '2026-12-26' && !!doc.getElementById('evDaySheet') && doc.getElementById('evDayBody').textContent.indexOf('1223-22 테스트 일정') >= 0, '새로고침 후 일정 날짜 팝업 복원');
    Ev22.closeDay();
    eq(C.loadOpenSheet(), null, '날짜 팝업 닫으면 저장 기록 삭제');
    /* 일정이 사라진 날짜는 빈 날짜 추가 폼을 열지 않고 복원 포기 */
    C.ui.tab = 'fellowship'; C.ui.fellowshipType = 'events'; C.ui.aView = 'check'; C.app.render();
    C.saveOpenSheet({ kind: 'evDay', day: '2026-12-31', focusId: '' });
    ok(!C.app.restoreOpenSheet() && !doc.getElementById('evFormModal'), '일정 없는 날짜 팝업 복원 → 빈 추가 폼 열지 않고 포기');
    C.clearOpenSheet();
    delete C.data.together_events[ev22Id];

    /* (7) 스크롤 위치 저장/복원 (sessionStorage · 같은 탭 새로고침 한정) */
    const origScrollTo30 = win.scrollTo;
    const sc30 = [];
    win.scrollTo = function (a, b) { sc30.push(typeof a === 'object' ? a : { top: a, behavior: b }); };
    try {
      C.ui.tab = 'fellowship'; C.ui.fellowshipType = 'events'; C.ui.aView = 'check';
      C._scrollRestored = false; C._scrollPending = false; C._scrollTargetY = 0;
      C.ssSet(C.SCROLL_KEY, { sig: 'fellowship|events', y: 420 });
      ok(C.restoreScroll(), '스크롤 위치 복원 호출');
      eq(sc30[0], { top: 420, left: 0, behavior: 'instant' }, '스크롤 복원: window.scrollTo({top:420, left:0, behavior:"instant"})');
      ok(C._scrollPending === true, '복원 직후 저장 일시 정지(목표 위치 보호)');
      C._scrollPending = true;
      ok(C._scrollPending === true && (C.saveScrollNow(), C.ssGet(C.SCROLL_KEY, null).y === 420), '복원 대기 중에는 스크롤 저장이 목표 위치를 덮어쓰지 않음');
      C.finishScrollRestore();
      ok(C._scrollPending === false, '데이터 렌더 후 finishScrollRestore → 저장 재개');
      const scLen30 = sc30.length;
      ok(C.restoreScroll() === false && sc30.length === scLen30, '스크롤 복원은 한 번만');
      /* 다른 탭 시그니처의 저장값은 복원하지 않음 */
      C.ssSet(C.SCROLL_KEY, { sig: 'mission|mine', y: 500 });
      C.ui.tab = 'home'; C._scrollRestored = false; sc30.length = 0;
      ok(C.restoreScroll() === false && sc30.length === 0, '다른 탭의 스크롤 저장값은 복원하지 않음');
      /* 저장 시 현재 탭·서브탭 시그니처 포함 */
      C.ui.tab = 'fellowship'; C.ui.fellowshipType = 'events'; C._scrollPending = false;
      C.saveScrollNow();
      const scSaved = C.ssGet(C.SCROLL_KEY, null);
      eq(scSaved && scSaved.sig, 'fellowship|events', 'saveScrollNow: 현재 탭·서브탭 시그니처 저장');
      /* pagehide·beforeunload 시 저장 리스너 */
      C._scrollMemInit = false; C.initScrollMemory();
      C.ssDel(C.SCROLL_KEY);
      win.dispatchEvent(new win.Event('pagehide'));
      ok(!!C.ssGet(C.SCROLL_KEY, null), 'pagehide → 스크롤 위치 저장');
      /* 다른 탭으로 직접 이동 → 복원 취소·최상단으로 */
      C.ssSet(C.SCROLL_KEY, { sig: 'fellowship|events', y: 300 });
      C._scrollRestored = false; sc30.length = 0;
      C.app.go('home');
      ok(C._scrollPending === false, '탭 이동 → 스크롤 복원 대기 취소');
      ok(sc30.some(c => c.top === 0), '탭 이동 → 최상단으로 이동');
      ok(C.restoreScroll() === false && !sc30.some(c => c.top === 300), '탭 이동 뒤에는 옛 스크롤 위치를 되돌리지 않음');
    } finally { win.scrollTo = origScrollTo30; C.cancelScrollRestore(); C._scrollPending = false; }

    /* (8) 딥링크(?tab=…)가 저장된 화면·팝업·스크롤보다 우선 */
    C.saveOpenSheet({ kind: 'mission', key: 'prayer' });
    C.ssSet(C.SCROLL_KEY, { sig: 'fellowship|events', y: 333 });
    C._scrollRestored = false; C._scrollPending = false;
    C.ui = { tab: 'home', fellowshipType: 'events', mView: 'mine', aView: 'check', adView: 'me', accView: 'ledger' };
    win.history.replaceState(null, '', '?tab=meeting&subtab=stats');
    C.app.start();
    ok(C.ui.tab === 'meeting' && C.ui.aView === 'stats', '딥링크 ?tab=meeting&subtab=stats 우선 적용');
    ok(M.sheetKey === null && !doc.getElementById('missionSheet'), '딥링크 진입 시 옛 팝업은 복원하지 않음');
    eq(C.loadOpenSheet(), null, '딥링크 진입 시 옛 팝업 기록 삭제');
    const scAfterDl = C.ssGet(C.SCROLL_KEY, null);
    ok(!scAfterDl || (scAfterDl.sig === 'meeting|stats' && scAfterDl.y === 0), '딥링크 진입 시 옛 스크롤 기록 삭제(새 탭은 최상단 0)');
    eq(win.location.search, '', '딥링크 처리 후 주소창 쿼리 정리');
    win.history.replaceState(null, '', win.location.pathname);
    C.ui.tab = 'home'; C.saveRoute(); C.resetGuard();

    /* (9) 미션 진행률 4개 항목/카드 — 미션별 구분 색감(테두리·포인트 바·틴트) 구조 */
    const styleColors = ['mcheyne', 'prayer', 'piece', 'thanks'];
    ok(styleColors.every(k => css22.indexOf('#homeMissionCard .mprog-row[data-mk="' + k + '"],') >= 0 && css22.indexOf('#missionSums .mission-sum[data-k="' + k + '"]') >= 0), '미션 4종별 data-mk/data-k 컬러 변수 규칙(성경·기도·조각말씀·감사일기)');
    has(css22, '--mk: #3b82f6; --mk-bd: #93c5fd; --mk-bg: #dbeafe; --mk-tint: #eff6ff;', '성경읽기=블루 계열 차분한 파스텔');
    has(css22, '--mk: #6366f1; --mk-bd: #a5b4fc; --mk-bg: #e0e7ff; --mk-tint: #eef2ff;', '기도 10분=인디고 계열');
    has(css22, '--mk: #0d9488; --mk-bd: #5eead4; --mk-bg: #ccfbf1; --mk-tint: #f0fdfa;', '조각말씀=틸 계열');
    has(css22, '--mk: #d97706; --mk-bd: #fcd34d; --mk-bg: #fef3c7; --mk-tint: #fffbeb;', '감사일기=앰버 계열');
    has(css22, 'border: 1.5px solid var(--mk-bd, #cbd5e1);\n  border-left: 4px solid var(--mk, #3b82f6);', '홈 미션 항목: 1.5px 매칭 테두리 + 좌측 4px 컬러 포인트 바');
    has(css22, 'background: var(--mk-tint, #f8fafc);', '홈 미션 항목: 아주 연한 미션별 틴트 배경');
    has(css22, 'border: 1.5px solid var(--mk-bd, var(--line));\n  border-left: 4px solid var(--mk, #3b82f6);\n  background: var(--mk-tint, #fff);', '내 미션 요약 카드: 1.5px 매칭 테두리 + 좌측 4px 컬러 바 + 틴트');
    has(css22, '#missionSums .mission-sum.sum-done { border-color: #86efac; border-left-color: var(--mk, #3b82f6); }', '완료 카드: 연한 초록 테두리 유지 + 미션 컬러 포인트 바');
    has(css22, '#homeMissionCard .mprog-row.ok .mprog-ico::after,\n#missionSums .mission-sum.sum-done .msum-ico::after', '완료 미션 체크 배지(✓) — 홈 진행률·내 미션 요약 카드 공통');
    has(app22, 'data-mk="\' + C.esc(d.k) + \'"', 'app.js 홈 미션 4개 항목에 data-mk 부여');
    /* 렌더 결과에도 4개 data-mk·data-k 구분 */
    C.ui.tab = 'home'; C.app.render();
    eq(Array.from(doc.querySelectorAll('#homeMissionCard .mprog-row[data-mk]')).map(b => b.getAttribute('data-mk')).sort(), ['mcheyne', 'piece', 'prayer', 'thanks'], '홈 미션 항목 4개 모두 data-mk 보유');
    C.ui.tab = 'mission'; C.ui.mView = 'mine'; M.render(doc.getElementById('app'));
    eq(Array.from(doc.querySelectorAll('#missionSums .mission-sum[data-k]')).map(b => b.getAttribute('data-k')), ['mcheyne', 'prayer', 'piece', 'thanks'], '내 미션 요약 카드 4개 모두 data-k 보유');
    C.ui.tab = 'home'; C.app.render();
  }

  /* ============ 결과 ============ */
  C.today = realToday;
  console.log('\n=== 결과: ' + pass + ' 통과, ' + fail + ' 실패 ===');
  if (fail) { console.log('실패 목록:'); fails.forEach(f => console.log(' - ' + f)); process.exit(1); }
  try { dom.window.close(); } catch (e) {}
  process.exit(0);
})().catch(e => { console.error('테스트 중 예외:', e); process.exit(1); });
