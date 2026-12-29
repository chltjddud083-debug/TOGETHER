// 1225-82 브라우저 검증 — 동행부(TOGETHER): 월간교제록 연동 일정·교제록 자동 반영
//  viewport: 390×844 (+360 가로 넘침 점검) · 로컬 mock DB만 사용(Firebase 실제 DB 쓰기 0)
//  - 화면 열 때 연동 줄 자동 표시 · 「일정·교제록 변동 자동 반영」 안내 · 열람 기본 읽기 전용(다시 불러오기 없음)
//  - 수정하기 → 저장(autoSnap 저장) → 다시 불러오기 없이 일정 제목·날짜·내용·추가 변동 자동 반영(DB 자동 쓰기 0)
//  - 수기 메모 보존(자동 줄 최신 + 직접 쓴 줄 유지) · 고친 연동 줄 보존
//  - 편집 중 타이핑 보호(데이터가 바뀌어도 입력값 유지, 달력은 최신 갱신)
//  - ↻ 달력에서 다시 불러오기 버튼 유지 → 확인 모달 → 순수 자동 줄로 재채움 · 취소 시 저장본+최신 자동 줄로 복귀
//  - 콘솔 에러 0 · 가로 넘침 0 · 앱 버전 1225-82
//  - 스크린샷: monthly_autosync_1225_82_390.png · monthly_autosync_edit_1225_82_390.png
// usage: node test/browser_1225_82.js
const fs = require('fs');
const path = require('path');
const http = require('http');
const puppeteer = require('/workspace/uilab/node_modules/puppeteer');

const ROOT = path.join(__dirname, '..');
const OUT = path.join(__dirname, 'shots');
const REPORT = path.join(__dirname, 'monthly_autosync_1225_82_report.json');
const CHROME = '/workspace/.cache/puppeteer/chrome/linux-160.0.8195.19/chrome-linux64/chrome';
const MIME = { '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'application/javascript; charset=utf-8', '.json': 'application/json', '.webmanifest': 'application/manifest+json', '.png': 'image/png', '.jpg': 'image/jpeg', '.svg': 'image/svg+xml' };

function serve(root) {
  return new Promise((res) => {
    const srv = http.createServer((q, r) => {
      const u = decodeURIComponent(q.url.split('?')[0]);
      const rel = u === '/' ? '/index.html' : u;
      const file = path.join(root, path.normalize(rel).replace(/^(\.+[\\/\\\\])+/, ''));
      fs.readFile(file, (err, buf) => {
        if (err) { r.statusCode = 404; r.end('not found'); return; }
        r.setHeader('Content-Type', MIME[path.extname(file)] || 'application/octet-stream');
        r.setHeader('Cache-Control', 'no-store');
        r.end(buf);
      });
    });
    srv.listen(0, '127.0.0.1', () => res({ srv, port: srv.address().port }));
  });
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/* mock DB — localStorage에 유지 */
function stubPage() {
  window.__net = []; window.__writes = [];
  let db = {};
  try { const saved = localStorage.getItem('__tg_mock_db'); if (saved) db = JSON.parse(saved); } catch (e) {}
  window.__db = db;
  function saveDb() { try { localStorage.setItem('__tg_mock_db', JSON.stringify(db)); } catch (e) {} }
  window.__saveMock = saveDb;
  Object.defineProperty(navigator, 'serviceWorker', { value: undefined, configurable: true });
  function getPath(p) { let cur = db; for (const s of p.split('/').filter(Boolean)) { if (cur == null || typeof cur !== 'object') return null; cur = cur[s]; } return cur === undefined ? null : JSON.parse(JSON.stringify(cur)); }
  function setPath(p, v) {
    const seg = p.split('/').filter(Boolean); let cur = db;
    for (let i = 0; i < seg.length - 1; i++) { if (cur[seg[i]] == null || typeof cur[seg[i]] !== 'object') cur[seg[i]] = {}; cur = cur[seg[i]]; }
    if (v == null) delete cur[seg[seg.length - 1]]; else cur[seg[seg.length - 1]] = JSON.parse(JSON.stringify(v));
  }
  window.__getPath = getPath;
  let seq = 0;
  const realFetch = window.fetch ? window.fetch.bind(window) : null;
  window.fetch = function (url, opt) {
    const u = String(url);
    try {
      const abs = new URL(u, location.href);
      if (abs.origin === location.origin && realFetch) return realFetch(url, opt);
    } catch (e) {}
    if (u.indexOf('firebaseio.com/') < 0) return Promise.resolve({ ok: false, status: 0, json: () => Promise.resolve(null) });
    const m = (opt && opt.method) || 'GET';
    const p = u.split('.firebaseio.com/')[1].split('.json')[0];
    window.__net.push({ m, p });
    if (m !== 'GET' && m !== 'OPTIONS') window.__writes.push({ m, p, body: opt && opt.body ? JSON.parse(opt.body) : null });
    let body = null;
    try {
      if (m === 'GET') body = getPath(p);
      else if (m === 'PUT') { const v = opt.body ? JSON.parse(opt.body) : null; setPath(p, v); body = v; saveDb(); }
      else if (m === 'PATCH') { const v = JSON.parse(opt.body); for (const k of Object.keys(v)) setPath(p + '/' + k, v[k]); body = getPath(p); saveDb(); }
      else if (m === 'DELETE') { setPath(p, null); body = null; saveDb(); }
      else if (m === 'POST') { const v = opt.body ? JSON.parse(opt.body) : {}; const key = 'p' + String(++seq).padStart(3, '0'); setPath(p + '/' + key, v); body = { name: key }; saveDb(); }
    } catch (e) { return Promise.resolve({ ok: false, status: 500, json: () => Promise.resolve({ error: String(e) }) }); }
    return Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve(JSON.parse(JSON.stringify(body))) });
  };
}

const membersSeed = {
  'm_d1_01': { name: '최성영', gender: 'b', role: '부서장', active: true, longAbsent: false, longAbsentReason: '', order: 1, district: '32구역', phone: '010-1111-0001', birth: '1996-03-04', note: '', duesType: 'worker', userKey: '' }
};
const eventsSeed = {
  _types: [
    { id: 'church', name: '교회', color: '#2563eb', bg: '#dbeafe' },
    { id: 'youth', name: '청년회', color: '#16a34a', bg: '#dcfce7' },
    { id: 'together', name: '동행부', color: '#7c3aed', bg: '#ede9fe' }
  ],
  e82_prev_dept: { title: '부서교제 (7월 정기모임)', typeId: 'together', start: '2027-07-17', end: '', time: '', place: '', note: '', fellowshipKind: 'dept', fellowshipNote: '7월 나눔', author: '최성영', createdAt: 1, updatedAt: 1 },
  e82_dept: { title: '부서교제 (여름 나들이)', typeId: 'together', start: '2027-08-14', end: '', time: '', place: '', note: '', fellowshipKind: 'dept', fellowshipNote: '1. 여름 나들이\n2. 간증', author: '최성영', createdAt: 2, updatedAt: 2 },
  e82_off: { title: '임원교제', typeId: 'together', start: '2027-08-10', end: '', time: '', place: '', note: '', fellowshipKind: 'officer', fellowshipNote: '', author: '최성영', createdAt: 3, updatedAt: 3 },
  e82_visit: { title: '부서심방 (김OO)', typeId: 'together', start: '2027-08-21', end: '', time: '', place: '', note: '', fellowshipKind: 'visit', fellowshipNote: '', author: '최성영', createdAt: 4, updatedAt: 4 }
};

const results = { checks: [], errors: [], shots: [] };
function check(ok, msg) { results.checks.push({ ok: !!ok, msg }); console.log('  ' + (ok ? '✓' : '✗') + ' ' + msg); }

async function newPage(browser) {
  const page = await browser.newPage();
  const errs = [];
  page.on('console', (m) => { if (m.type() === 'error') errs.push('console: ' + m.text().slice(0, 300)); });
  page.on('pageerror', (e) => errs.push('pageerror: ' + String((e && e.message) || e).slice(0, 300)));
  await page.setViewport({ width: 390, height: 844, deviceScaleFactor: 2 });
  await page.evaluateOnNewDocument(stubPage);
  await page.setRequestInterception(true);
  page.on('request', (req) => { const u = req.url(); if (/^http:\/\/127\.0\.0\.1/.test(u) || /^data:/.test(u) || /^blob:/.test(u)) req.continue().catch(() => {}); else req.abort().catch(() => {}); });
  return { page, errs };
}

async function setVal(page, sel, val) {
  await page.waitForSelector(sel, { timeout: 6000 });
  await page.$eval(sel, (el, v) => {
    const proto = el.tagName === 'TEXTAREA' ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
    const setter = Object.getOwnPropertyDescriptor(proto, 'value').set;
    setter.call(el, v);
    el.dispatchEvent(new Event('input', { bubbles: true }));
    el.dispatchEvent(new Event('change', { bubbles: true }));
  }, val);
}

async function monthlyState(page) {
  return page.evaluate(() => {
    const g = (id) => document.getElementById(id);
    const v = (id) => (g(id) ? g(id).value : null);
    const hint = g('fmAutoHint');
    const reload = g('fmReload');
    return {
      ym: g('fmYm') ? g('fmYm').textContent : '',
      prevDept: v('fmPrevDept'), curDept: v('fmCurDept'), curOfficer: v('fmCurOfficer'), curVisit: v('fmCurVisit'),
      hint: hint ? hint.textContent : null, hintVisible: !!(hint && hint.getBoundingClientRect().width > 0),
      reload: reload ? reload.textContent : null, reloadVisible: !!(reload && reload.getBoundingClientRect().width > 0),
      editBtn: !!g('fmEditBtn'), saveBtn: !!g('fmSave'),
      disabled: g('fmCurDept') ? g('fmCurDept').disabled : null,
      docSw: document.documentElement.scrollWidth, bodySw: document.body.scrollWidth, vw: window.innerWidth,
      cal0824: (() => { const c = document.querySelector('#fmCal td[data-date="2027-08-24"] .fm-it-officer'); return c ? c.getAttribute('title') : null; })()
    };
  });
}

async function run(browser, base) {
  const tag = '390';
  const P = await newPage(browser);
  const page = P.page, errs = P.errs;
  await page.goto(base, { waitUntil: 'domcontentloaded', timeout: 15000 });
  await page.waitForSelector('.gate-card', { timeout: 8000 });
  await sleep(200);
  await page.click('.gate-tab:nth-child(2)'); await sleep(150);
  await setVal(page, '#signupId', 'choe'); await setVal(page, '#signupName', '최성영'); await setVal(page, '#signupPw', '1234'); await setVal(page, '#signupPw2', '1234');
  await page.click('#btnSignup');
  await page.waitForSelector('#appShell', { visible: true, timeout: 10000 });
  await page.waitForFunction(() => window.TG && TG.app && TG.auth && TG.auth.me && TG.auth.me() && TG.auth.me().id === 'choe', { timeout: 8000 });
  await sleep(300);
  const ver = await page.evaluate(() => TG.VERSION);
  check(ver === '1225-82', tag + ' 앱 버전 1225-82 (' + ver + ')');

  /* 시드: mock DB에 일정·부서원만 넣고 화면 반영 (월간교제 저장본 없음) */
  await page.evaluate(async (mSeed, eSeed) => {
    window.__db.together_members = mSeed;
    window.__db.together_events = eSeed;
    window.__db.together_fellowship = {};
    window.__db.together_meta = {};
    window.__saveMock();
    await TG.db.load();
    TG.today = () => '2026-12-29';
    await new Promise((r) => setTimeout(r, 250));
    TG.app.navTab('fellowship');
    await new Promise((r) => setTimeout(r, 250));
    TG.fellowship.monthlyYm = '2027-08';
    TG.fellowship.setType('monthly');
  }, membersSeed, eventsSeed);
  await sleep(500);

  /* 1) 화면을 열면 연동 줄이 자동으로 입혀진다 */
  console.log('\n=== 1) 월간교제록 열기 — 연동 줄 자동 표시·안내 ===');
  let st = await monthlyState(page);
  check(st.ym === '2027년 8월', tag + ' 월간교제 2027년 8월 화면 (' + st.ym + ')');
  check(st.prevDept === '- 7/17 (토) 부서교제 (7월 정기모임)\n  7월 나눔', tag + ' 전달 부서교제 자동 줄 — 제목 + 아랫줄 들여쓰기 교제 내용 (' + JSON.stringify(st.prevDept) + ')');
  check(st.curDept === '- 8/14 (토) 부서교제 (여름 나들이)\n  1. 여름 나들이\n  2. 간증', tag + ' 당월 부서교제 자동 줄 (' + JSON.stringify(st.curDept) + ')');
  check(st.curOfficer === '- 8/10 (화) 임원교제' && st.curVisit === '- 8/21 (토) 부서심방 (김OO)', tag + ' 당월 임원교제·부서심방 자동 줄 (' + JSON.stringify([st.curOfficer, st.curVisit]) + ')');
  check(st.hint === '일정·교제록 변동 자동 반영' && st.hintVisible, tag + ' 「일정·교제록 변동 자동 반영」 안내 표시 (' + st.hint + ')');
  check(st.disabled === true && st.reload === null && st.editBtn === true, tag + ' 열람 기본 읽기 전용 · 다시 불러오기 없음 · 수정하기 버튼 (' + [st.disabled, st.reload, st.editBtn].join(' / ') + ')');
  check(st.docSw <= st.vw && st.bodySw <= st.vw, tag + ' 가로 넘침 없음 (' + st.docSw + '/' + st.bodySw + ' ≤ ' + st.vw + ')');

  /* 2) 수정하기 → 그대로 저장 → autoSnap 저장 */
  console.log('\n=== 2) 수정하기 → 저장(autoSnap) ===');
  await page.click('#fmEditBtn');
  await page.waitForSelector('#fmSave', { timeout: 5000 });
  await sleep(250);
  st = await monthlyState(page);
  check(st.reload === '↻ 달력에서 다시 불러오기' && st.reloadVisible, tag + ' 수정하기 → 「↻ 달력에서 다시 불러오기」 버튼 유지 (' + st.reload + ')');
  check(st.disabled === false && st.saveBtn === true, tag + ' 수정 모드 — textarea 활성 · 수정 완료 버튼');
  await page.click('#fmSave');
  await page.waitForSelector('#fmEditBtn', { timeout: 6000 });
  await sleep(350);
  const m1 = await page.evaluate(() => window.__getPath('together_meta/monthly_fellowship/2027-08'));
  check(!!m1 && Array.isArray(m1.autoSnap && m1.autoSnap.curDept) && m1.autoSnap.curDept[0] === '- 8/14 (토) 부서교제 (여름 나들이)\n  1. 여름 나들이\n  2. 간증', tag + ' 저장 시 autoSnap(그 시점 자동 줄 목록) 함께 저장');
  check(!!m1 && m1.curDept === '- 8/14 (토) 부서교제 (여름 나들이)\n  1. 여름 나들이\n  2. 간증', tag + ' 저장본 curDept = 자동 줄 그대로');

  /* 3) 수기 메모 추가 저장 */
  console.log('\n=== 3) 수기 메모 추가 저장 ===');
  await page.click('#fmEditBtn');
  await page.waitForSelector('#fmSave', { timeout: 5000 });
  await sleep(200);
  await setVal(page, '#fmCurDept', '- 8/14 (토) 부서교제 (여름 나들이)\n  1. 여름 나들이\n  2. 간증\n※ 수기 메모: 8월 새벽기도 5시');
  await page.click('#fmSave');
  await page.waitForSelector('#fmEditBtn', { timeout: 6000 });
  await sleep(350);
  const m2 = await page.evaluate(() => window.__getPath('together_meta/monthly_fellowship/2027-08'));
  check(m2 && m2.curDept === '- 8/14 (토) 부서교제 (여름 나들이)\n  1. 여름 나들이\n  2. 간증\n※ 수기 메모: 8월 새벽기도 5시', tag + ' 수기 메모 포함 저장');

  /* 4) ↻ 없이 일정 변동 자동 반영 — 수기 메모 보존 · DB 자동 쓰기 0 */
  console.log('\n=== 4) 일정 변동 → 자동 반영(수기 메모 보존) ===');
  const w0 = await page.evaluate(() => window.__writes.length);
  await page.evaluate(async () => {
    await TG.db.patch('together_events/e82_dept', { title: '부서교제 (여름 수련회)', start: '2027-08-15', fellowshipNote: '첫째 날 나눔' });
    await TG.db.set('together_events/e82_off2', { title: '임원교제 (송년)', typeId: 'together', start: '2027-08-24', end: '', time: '', place: '', note: '', fellowshipKind: 'officer', fellowshipNote: '', author: '최성영', createdAt: 7, updatedAt: 7 });
    await new Promise((r) => setTimeout(r, 300));
  });
  await sleep(500);
  st = await monthlyState(page);
  check(st.curDept === '- 8/15 (일) 부서교제 (여름 수련회)\n  첫째 날 나눔\n※ 수기 메모: 8월 새벽기도 5시', tag + ' ↻ 없이 제목·날짜·내용 변동 자동 반영 + 수기 메모 보존 (' + JSON.stringify(st.curDept) + ')');
  check(st.curOfficer === '- 8/10 (화) 임원교제\n- 8/24 (화) 임원교제 (송년)', tag + ' ↻ 없이 새 임원교제 일정 줄 자동 추가 (' + JSON.stringify(st.curOfficer) + ')');
  const m3 = await page.evaluate(() => window.__getPath('together_meta/monthly_fellowship/2027-08'));
  check(m3 && m3.curDept.indexOf('8/15') < 0 && m3.curOfficer.indexOf('8/24') < 0, tag + ' 자동 반영은 DB monthly_fellowship 에 쓰지 않음(저장본 그대로)');
  const wPost = await page.evaluate((n) => window.__writes.slice(n).map((x) => x.m + ' ' + x.p), w0);
  check(wPost.every((p) => p.indexOf('monthly_fellowship') < 0), tag + ' 자동 반영 후 monthly_fellowship 쓰기 0 (' + wPost.join(', ') + ')');
  check(st.docSw <= st.vw, tag + ' 자동 반영 후 가로 넘침 없음 (' + st.docSw + ' ≤ ' + st.vw + ')');
  const shot1 = path.join(OUT, 'monthly_autosync_1225_82_390.png');
  await page.screenshot({ path: shot1, fullPage: false });
  results.shots.push(shot1);

  /* 5) 편집 중 타이핑 보호 + 달력 최신 갱신 */
  console.log('\n=== 5) 편집 중 보호 ===');
  await page.click('#fmEditBtn');
  await page.waitForSelector('#fmSave', { timeout: 5000 });
  await sleep(250);
  await setVal(page, '#fmCurDept', '- 8/15 (일) 부서교제 (여름 수련회) — 입력 중\n※ 입력 중 메모');
  await page.evaluate(async () => {
    await TG.db.patch('together_events/e82_off2', { title: '임원교제 (송년 모임)' });
    await new Promise((r) => setTimeout(r, 300));
  });
  await sleep(450);
  st = await monthlyState(page);
  check(st.curDept === '- 8/15 (일) 부서교제 (여름 수련회) — 입력 중\n※ 입력 중 메모', tag + ' 편집 중 데이터 변경에도 타이핑 중인 입력값 유지 (' + JSON.stringify(st.curDept) + ')');
  check(st.curOfficer === '- 8/10 (화) 임원교제\n- 8/24 (화) 임원교제 (송년)', tag + ' 편집 중에는 다른 칸도 입력 중 값 유지(조용히 바꾸지 않음)');
  check(st.cal0824 === '임원교제 (송년 모임)', tag + ' 편집 중에도 월간 달력은 최신 일정 제목으로 갱신 (' + st.cal0824 + ')');
  const shot2 = path.join(OUT, 'monthly_autosync_edit_1225_82_390.png');
  await page.screenshot({ path: shot2, fullPage: false });
  results.shots.push(shot2);

  /* 6) ↻ 달력에서 다시 불러오기 — 확인 모달 → 순수 자동 줄 */
  console.log('\n=== 6) ↻ 달력에서 다시 불러오기 ===');
  await page.click('#fmReload');
  await page.waitForSelector('#confirmOk', { timeout: 4000 });
  await sleep(200);
  const cfm = await page.evaluate(() => document.getElementById('modalRoot').textContent);
  check(cfm.indexOf('덮어써집니다') >= 0, tag + ' ↻ 다시 불러오기 → 덮어쓰기 확인 모달 (' + cfm.slice(0, 60) + ')');
  await page.click('#confirmOk');
  await sleep(400);
  st = await monthlyState(page);
  check(st.curDept === '- 8/15 (일) 부서교제 (여름 수련회)\n  첫째 날 나눔', tag + ' ↻ 다시 불러오기 → 수기 메모를 지우고 순수 자동 줄로 재채움 (' + JSON.stringify(st.curDept) + ')');
  check(st.curOfficer === '- 8/10 (화) 임원교제\n- 8/24 (화) 임원교제 (송년 모임)', tag + ' ↻ 다시 불러오기 → 임원교제 칸도 최신 자동 줄 (' + JSON.stringify(st.curOfficer) + ')');
  const toastTxt = await page.evaluate(() => document.getElementById('toastRoot').textContent);
  check(toastTxt.indexOf('달력·교제록에서 다시 불러왔습니다') >= 0, tag + ' ↻ 다시 불러오기 토스트');

  /* 7) 취소 → 저장본 + 최신 자동 줄로 복귀(수기 메모·고친 줄은 저장본대로) */
  console.log('\n=== 7) 취소 → 저장본+최신 자동 줄 ===');
  await page.click('#fmCancel');
  await page.waitForSelector('#fmEditBtn', { timeout: 5000 });
  await sleep(400);
  st = await monthlyState(page);
  check(st.curDept === '- 8/15 (일) 부서교제 (여름 수련회)\n  첫째 날 나눔\n※ 수기 메모: 8월 새벽기도 5시', tag + ' 취소 → 저장본 + 최신 자동 줄(수기 메모 유지 · 입력 중이던 미저장 글 버림) (' + JSON.stringify(st.curDept) + ')');
  check(st.disabled === true && st.reload === null && st.editBtn === true, tag + ' 취소 후 읽기 전용 복귀');

  /* 8) 360px 가로 넘침·안내 표시 */
  console.log('\n=== 8) 360px 반응형 ===');
  await page.setViewport({ width: 360, height: 800, deviceScaleFactor: 2 });
  await sleep(350);
  st = await monthlyState(page);
  check(st.docSw <= st.vw && st.bodySw <= st.vw, tag + ' 360px 가로 넘침 없음 (' + st.docSw + '/' + st.bodySw + ' ≤ ' + st.vw + ')');
  check(st.hintVisible === true && st.hint === '일정·교제록 변동 자동 반영', tag + ' 360px 에서도 자동 반영 안내 보임');
  await page.setViewport({ width: 390, height: 844, deviceScaleFactor: 2 });
  await sleep(250);

  /* 9) mock DB만 사용 · 콘솔 에러 0 */
  const writes = await page.evaluate(() => window.__writes.map((x) => x.m + ' ' + x.p));
  check(writes.every((p) => /^[A-Z]+ together_/.test(p)), tag + ' mock DB만 사용(together_*) · 운영 Firebase 차단 (' + writes.length + '건)');
  check(errs.length === 0, tag + ' 콘솔 에러 0 (' + errs.join(' | ') + ')');
  results.errors.push(...errs.map((e) => 'monthly: ' + e));
  await page.close();
}

(async () => {
  fs.mkdirSync(OUT, { recursive: true });
  const { srv, port } = await serve(ROOT);
  const base = 'http://127.0.0.1:' + port + '/';
  process.env.LD_LIBRARY_PATH = '/workspace/.apt/root/usr/lib/x86_64-linux-gnu:/workspace/libdl/root/usr/lib/x86_64-linux-gnu';
  process.env.FONTCONFIG_PATH = process.env.FONTCONFIG_PATH || '/workspace/.apt/root/etc/fonts';
  const browser = await puppeteer.launch({ headless: 'new', executablePath: CHROME, protocolTimeout: 180000, args: ['--no-sandbox', '--disable-dev-shm-usage', '--disable-gpu', '--hide-scrollbars', '--font-render-hinting=none', '--no-zygote'] });
  try {
    await run(browser, base);
  } finally {
    await browser.close(); srv.close();
  }
  const passed = results.checks.filter((c) => c.ok).length, failed = results.checks.filter((c) => !c.ok).length;
  results.summary = { passed, failed, total: results.checks.length };
  fs.writeFileSync(REPORT, JSON.stringify(results, null, 2));
  console.log('\n=== 1225-82 월간교제록 자동 반영 브라우저 검증: ' + passed + ' 통과, ' + failed + ' 실패 · 콘솔에러 ' + results.errors.length + ' · 스크린샷 ' + results.shots.length + '장 ===');
  process.exit(failed || results.errors.length ? 1 : 0);
})().catch((e) => { console.error('브라우저 테스트 예외:', e); fs.writeFileSync(REPORT, JSON.stringify(Object.assign({ error: String((e && e.stack) || e) }, results), null, 2)); process.exit(1); });
