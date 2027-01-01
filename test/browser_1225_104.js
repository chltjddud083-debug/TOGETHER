// 1225-104 브라우저 검증 — 동행부(TOGETHER): 출석부 비모임 요일(월·화·목·금) 날짜↔모임 보정 · 잠금 우회 수정
//  viewport: 390×844 · 360×640 · 로컬 mock DB만 사용(실제 Firebase 요청 0)
//  - ① 금요일 2027-01-01 첫 진입 → 2026-12-30(수) · 수요말씀 · 🔒 잠김 배너 · 출석 버튼 전부 비활성 · 화면에 2027-01-01 없음
//        → mark() 직접 호출도 잠금 차단(출석 쓰기 0 · 2027-01-01 키 0) → 🔒 잠금 풀기 → 출석 저장은 2026-12-30/wed 키로
//  - ② 월요일 2027-01-04 · 화요일 2027-01-05 첫 진입 → 2027-01-03(일) · 주일말씀 · 🔒 잠김
//  - ③ 수(2026-12-30)·토(2027-01-02)·일(2027-01-03) 당일 진입 → 오늘 그대로 · 잠금 없음
//  - ④ 날짜 직접 입력(2027-01-01) → 2026-12-30(수) 보정 · 잠김
//  - ⑤ 예전 잘못 저장된 경로(tg_last_route view.attendance 2027-01-01 · wed) 복원 → 2026-12-30(wed) 보정 · 잠김
//  - 가로 넘침 0 · 콘솔 에러 0 · 실제 Firebase 요청 0
//  스크린샷: attendance_friday_lock_1225_104_390.png · attendance_friday_unlocked_1225_104_390.png · attendance_monday_lock_1225_104_390.png
// usage: node test/browser_1225_104.js
const fs = require('fs');
const path = require('path');
const http = require('http');
const puppeteer = require('/workspace/uilab/node_modules/puppeteer');

const ROOT = path.join(__dirname, '..');
const OUT = path.join(__dirname, 'shots');
const REPORT = path.join(__dirname, 'attendance_weekday_lock_1225_104_report.json');
const CHROME = '/workspace/.cache/puppeteer/chrome/linux-160.0.8195.19/chrome-linux64/chrome';
const MIME = { '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'application/javascript; charset=utf-8', '.json': 'application/json', '.webmanifest': 'application/manifest+json', '.png': 'image/png', '.jpg': 'image/jpeg', '.svg': 'image/svg+xml' };

function serve(root) {
  return new Promise((res) => {
    const srv = http.createServer((q, r) => {
      const u = decodeURIComponent(q.url.split('?')[0]);
      const rel = u === '/' ? '/index.html' : u;
      const file = path.join(root, path.normalize(rel).replace(/^(\.+[\/\\])+/, ''));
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

function stubPage() {
  try { localStorage.clear(); sessionStorage.clear(); } catch (e) {}
  const db = {};
  window.__db = db; window.__net = []; window.__writes = [];
  Object.defineProperty(navigator, 'serviceWorker', { value: undefined, configurable: true });
  try { Object.defineProperty(navigator, 'vibrate', { value: function () { return true; }, configurable: true }); } catch (e) {}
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
      else if (m === 'PUT') { const v = opt.body ? JSON.parse(opt.body) : null; setPath(p, v); body = v; }
      else if (m === 'PATCH') { const v = JSON.parse(opt.body); for (const k of Object.keys(v)) setPath(p + '/' + k, v[k]); body = getPath(p); }
      else if (m === 'DELETE') { setPath(p, null); body = null; }
      else if (m === 'POST') { const v = opt.body ? JSON.parse(opt.body) : {}; const key = 'p' + String(++seq).padStart(3, '0'); setPath(p + '/' + key, v); body = { name: key }; }
    } catch (e) { return Promise.resolve({ ok: false, status: 500, json: () => Promise.resolve({ error: String(e) }) }); }
    return Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve(JSON.parse(JSON.stringify(body))) });
  };
}

const results = { checks: [], errors: [], shots: [], viewports: {} };
function check(ok, msg) { results.checks.push({ ok: !!ok, msg }); console.log('  ' + (ok ? '✓' : '✗') + ' ' + msg); }

async function runViewport(browser, base, w, h, tag, doShots) {
  const page = await browser.newPage();
  const errs = [];
  const externalReqs = [];
  page.on('console', (m) => { if (m.type() === 'error') errs.push('console: ' + m.text().slice(0, 300)); });
  page.on('pageerror', (e) => errs.push('pageerror: ' + String((e && e.message) || e).slice(0, 300)));
  await page.setViewport({ width: w, height: h, deviceScaleFactor: 2 });
  await page.evaluateOnNewDocument(stubPage);
  await page.setRequestInterception(true);
  page.on('request', (req) => {
    const u = req.url();
    if (/firebaseio\.com/.test(u)) externalReqs.push(u);
    if (/^http:\/\/127\.0\.0\.1/.test(u) || /^data:/.test(u) || /^blob:/.test(u)) req.continue().catch(() => {}); else req.abort().catch(() => {});
  });

  const clearToast = async () => { try { await page.evaluate(() => { const t = document.getElementById('toastRoot'); if (t) t.innerHTML = ''; }); } catch (e) {} };
  const shot = async (name) => {
    try { await clearToast(); await sleep(260); } catch (e) {}
    const file = path.join(OUT, name);
    await page.screenshot({ path: file }); results.shots.push(path.relative(ROOT, file)); console.log('  📸 ' + name);
  };
  const wait = (fn, arg, timeout) => page.waitForFunction(fn, { timeout: timeout || 10000 }, arg);
  const setVal = async (sel, val) => {
    await page.waitForSelector(sel, { timeout: 6000 });
    await page.$eval(sel, (el, v) => {
      const proto = HTMLInputElement.prototype;
      const setter = Object.getOwnPropertyDescriptor(proto, 'value').set;
      setter.call(el, v);
      el.dispatchEvent(new Event('input', { bubbles: true }));
      el.dispatchEvent(new Event('change', { bubbles: true }));
    }, val);
  };
  const state = () => page.evaluate(() => {
    const A = TG.attendance, st = A.state || {};
    const norm = (s) => String(s || '').replace(/\s+/g, ' ').trim();
    const q = (sel) => document.querySelector(sel);
    const banner = document.getElementById('attLockBanner');
    const btns = Array.from(document.querySelectorAll('#attMainList .att-btn'));
    const appHtml = (document.getElementById('app') || {}).innerHTML || '';
    return {
      version: TG.VERSION, day: window.__day,
      checkDate: st.checkDate, checkSession: st.checkSession,
      dateInput: (q('#attDate') || {}).value || '',
      dateText: norm((q('#attDateText') || {}).textContent),
      dow: norm((q('#attDateDow') || {}).textContent),
      sub: norm((q('.att-top .card-sub') || {}).textContent),
      banner: banner ? norm(banner.textContent) : '',
      locked: A.isCheckLocked(), lockKind: A.checkLockKind(),
      unlockBtn: !!q('#attUnlockBtn'), relockBtn: !!q('#attRelockBtn'),
      activeSess: Array.from(document.querySelectorAll('.sess-btn.active')).map((b) => b.getAttribute('data-sess')),
      btnCount: btns.length, disabledCount: btns.filter((b) => b.disabled).length,
      appTxt: norm(appHtml),
      overflow: document.documentElement.scrollWidth > window.innerWidth + 1 || document.body.scrollWidth > window.innerWidth + 1,
      att: window.__getPath('together_attendance') || {},
      writes: window.__writes.slice(),
      toast: norm((document.getElementById('toastRoot') || {}).textContent)
    };
  });
  const attWrites = (arr) => arr.filter((x) => x.m !== 'GET' && x.p.indexOf('together_attendance') === 0);
  const enterDay = (day) => page.evaluate((d) => {
    window.__day = d;
    window.__fakeNow = new Date(+d.slice(0, 4), +d.slice(5, 7) - 1, +d.slice(8, 10), 9, 0, 0).getTime();
    Date.now = function () { return window.__fakeNow; };
    TG.today = () => window.__day;
    TG.attendance.state = null;
    TG.attendance.relockDates();
  }, day);

  console.log('\n=== ' + tag + 'px (' + w + '×' + h + ') ===');
  await page.goto(base, { waitUntil: 'domcontentloaded', timeout: 15000 });
  await page.waitForSelector('.gate-card', { timeout: 8000 });
  await sleep(200);

  /* ---------- 0) 오너 가입 · 버전 ---------- */
  await page.click('.gate-tab:nth-child(2)'); await sleep(150);
  await setVal('#signupId', 'choe'); await setVal('#signupName', '최성영'); await setVal('#signupPw', '1234'); await setVal('#signupPw2', '1234');
  await page.click('#btnSignup');
  await page.waitForSelector('#appShell', { visible: true, timeout: 10000 });
  await wait(() => window.TG && TG.auth && TG.auth.me && TG.auth.me() && TG.auth.me().id === 'choe', null, 8000);
  await sleep(350);
  const ver = await page.evaluate(() => TG.VERSION);
  check(ver === '1225-104', tag + ' 앱 버전 1225-104 (' + ver + ')');

  /* 준비: 부서원 1명 추가 · 오늘을 금요일 2027-01-01 로 고정 */
  const prep = await page.evaluate(async () => {
    await TG.db.set('together_members/m104_a', { name: '최성영', gender: 'b', role: '부서장', phone: '', birth: '', note: '', userKey: TG.auth.me().key, active: true, longAbsent: false, order: 1, createdAt: 1 });
    await TG.db.set('together_members/m104_b', { name: '손탁안', gender: 'b', role: '차장', phone: '', birth: '', note: '', userKey: '', active: true, longAbsent: false, order: 2, createdAt: 2 });
    await new Promise((r) => setTimeout(r, 120));
    return { key: TG.auth.me().key, members: Object.keys(TG.data.together_members || {}).length };
  });
  const key = prep.key;
  check(prep.members === 2, tag + ' 오너 세션·부서원 2명 준비 (' + key + ')');

  /* ---------- 1) 금요일 2027-01-01 출석부 첫 진입 → 2026-12-30(수) · 수요말씀 · 🔒 잠김 ---------- */
  await enterDay('2027-01-01');
  const w0 = await page.evaluate(() => window.__writes.length);
  await page.click('.bnav-btn[data-tab="meeting"]');
  await page.waitForSelector('#attMainList .att-row', { timeout: 6000 });
  await sleep(350);
  let S = await state();
  check(S.checkDate === '2026-12-30' && S.checkSession === 'wed', tag + ' 금요일 첫 진입 → checkDate 2026-12-30 · checkSession wed (' + S.checkDate + ' · ' + S.checkSession + ')');
  check(S.dateInput === '2026-12-30' && S.dateText === '2026-12-30' && S.dow === '(수)', tag + ' 날짜 표시 2026-12-30 (수) — 입력·표시·요일 일치');
  check(S.sub.indexOf('2026년 12월 30일 (수) · 수요말씀 · 🔒 잠김') >= 0, tag + ' 카드 제목 "' + S.sub + '"');
  check(!!S.banner && S.banner.indexOf('하루 지난 날짜') >= 0, tag + ' 잠금 배너 "하루 지난 날짜" 표시');
  check(S.locked === true && S.lockKind === 'old', tag + ' 잠금 판정 old (열림 아님)');
  check(S.unlockBtn === true, tag + ' 임원 — 🔒 잠금 풀기 버튼 표시');
  check(S.activeSess.join(',') === 'wed', tag + ' 모임 탭 = 수요말씀 (active ' + S.activeSess.join(',') + ')');
  check(S.btnCount > 0 && S.disabledCount === S.btnCount, tag + ' 출석 버튼 전부 비활성 (' + S.disabledCount + '/' + S.btnCount + ')');
  check(S.appTxt.indexOf('2027-01-01') < 0 && S.appTxt.indexOf('(금)') < 0, tag + ' 화면에 2027-01-01(금) 노출 없음');
  check(S.att['2027-01-01'] === undefined && S.att['2026-12-30'] === undefined, tag + ' 출석 DB에 2027-01-01 키·기존 기록 없음(읽기만)');
  check(!S.overflow, tag + ' 금요일 첫 진입 화면 가로 넘침 0');
  if (doShots) await shot('attendance_friday_lock_1225_104_390.png');

  /* 잠금 상태 직접 mark() 호출 → 차단 · 쓰기 0 */
  await clearToast();
  const wLock = await page.evaluate(() => window.__writes.length);
  await page.evaluate(() => TG.attendance.mark('m104_a', 'present'));
  await sleep(450);
  S = await state();
  check(S.toast.indexOf('하루 지난 날짜는 잠겨 있습니다') >= 0, tag + ' 잠금 상태 mark() 직접 호출 → 차단 토스트 ("' + S.toast + '")');
  check(attWrites(S.writes.slice(wLock)).length === 0 && S.att['2027-01-01'] === undefined && S.att['2026-12-30'] === undefined, tag + ' 잠금 상태 저장 시도 → 출석 쓰기 0 · 2027-01-01 키 0');

  /* 🔒 잠금 풀기 → 출석 저장은 2026-12-30 / wed 키로 */
  await clearToast();
  await page.click('#attUnlockBtn');
  await wait(() => { const b = document.getElementById('attLockBanner'); return b && b.textContent.indexOf('잠금을 풀었습니다') >= 0; }, null, 6000);
  await sleep(250);
  S = await state();
  check(S.locked === false && S.lockKind === 'unlocked' && S.disabledCount === 0, tag + ' 🔒 잠금 풀기 → 버튼 활성·잠금 해제');
  const wSave = await page.evaluate(() => window.__writes.length);
  await page.click('#attMainList .att-row[data-mid="m104_a"] .att-btn.present');
  await wait(() => window.__getPath('together_attendance/2026-12-30/wed/m104_a') === true, null, 8000);
  await sleep(400);
  S = await state();
  const newW = attWrites(S.writes.slice(wSave));
  check(newW.length > 0 && newW.every((x) => x.p.indexOf('together_attendance/2026-12-30/wed') === 0), tag + ' 잠금 푼 뒤 출석 저장 → 2026-12-30/wed 경로로만 쓰기 (' + newW.map((x) => x.m + ' ' + x.p).join(', ') + ')');
  check(S.att['2026-12-30'] && S.att['2026-12-30'].wed && S.att['2026-12-30'].wed.m104_a === true, tag + ' 실제 모임일 2026-12-30 · wed 에 저장됨');
  check(S.att['2027-01-01'] === undefined, tag + ' 2027-01-01(금) 키에는 저장되지 않음');
  check(!S.overflow, tag + ' 저장 후 화면 가로 넘침 0');
  if (doShots) await shot('attendance_friday_unlocked_1225_104_390.png');

  /* ---------- 2) 월요일 2027-01-04 · 화요일 2027-01-05 첫 진입 → 2027-01-03(일) · 주일말씀 · 🔒 잠김 ---------- */
  await enterDay('2027-01-04');
  await page.click('.bnav-btn[data-tab="meeting"]');
  await sleep(450);
  S = await state();
  check(S.checkDate === '2027-01-03' && S.checkSession === 'sun', tag + ' 월요일 2027-01-04 첫 진입 → 2027-01-03(일) · 주일말씀 (' + S.checkDate + ' · ' + S.checkSession + ')');
  check(S.sub.indexOf('2027년 1월 3일 (일) · 주일말씀 · 🔒 잠김') >= 0 && S.dateInput === '2027-01-03', tag + ' 월요일 카드 제목 "' + S.sub + '" · 날짜 입력 2027-01-03');
  check(!!S.banner && S.banner.indexOf('하루 지난 날짜') >= 0 && S.locked === true && S.lockKind === 'old', tag + ' 월요일 첫 진입 → 🔒 잠김 배너·비활성');
  check(S.activeSess.join(',') === 'sun' && S.disabledCount === S.btnCount, tag + ' 월요일 모임 탭 주일말씀 · 출석 버튼 전부 비활성');
  check(S.appTxt.indexOf('2027-01-04') < 0 && S.att['2027-01-04'] === undefined, tag + ' 화면·DB에 2027-01-04(월) 없음');
  check(!S.overflow, tag + ' 월요일 첫 진입 화면 가로 넘침 0');
  if (doShots) await shot('attendance_monday_lock_1225_104_390.png');

  await enterDay('2027-01-05');
  await page.click('.bnav-btn[data-tab="meeting"]');
  await sleep(400);
  S = await state();
  check(S.checkDate === '2027-01-03' && S.checkSession === 'sun' && S.locked === true && S.appTxt.indexOf('2027-01-05') < 0, tag + ' 화요일 2027-01-05 첫 진입 → 2027-01-03(일) · 주일말씀 · 🔒 잠김');

  /* ---------- 3) 수·토·일 당일 진입 → 오늘 그대로 열림 ---------- */
  await enterDay('2026-12-30');
  await page.click('.bnav-btn[data-tab="meeting"]');
  await sleep(400);
  S = await state();
  check(S.checkDate === '2026-12-30' && S.checkSession === 'wed' && S.locked === false && S.lockKind === '' && !S.banner && S.disabledCount === 0, tag + ' 수요일 2026-12-30 당일 → 그날 그대로 · 잠금 없음');
  await enterDay('2027-01-02');
  await page.click('.bnav-btn[data-tab="meeting"]');
  await sleep(400);
  S = await state();
  check(S.checkDate === '2027-01-02' && S.checkSession === 'sat' && S.locked === false && S.lockKind === '' && !S.banner && S.disabledCount === 0, tag + ' 토요일 2027-01-02 당일 → 그날 그대로 · 잠금 없음 (' + S.sub + ')');
  check(S.sub.indexOf('청년회교제') >= 0 && S.activeSess.join(',') === 'sat', tag + ' 토요일 모임 탭 = 청년회교제');
  await enterDay('2027-01-03');
  await page.click('.bnav-btn[data-tab="meeting"]');
  await sleep(400);
  S = await state();
  check(S.checkDate === '2027-01-03' && S.checkSession === 'sun' && S.locked === false && S.lockKind === '' && !S.banner && S.disabledCount === 0, tag + ' 주일 2027-01-03 당일 → 그날 그대로 · 잠금 없음 (' + S.sub + ')');
  check(S.sub.indexOf('주일말씀') >= 0 && S.activeSess.join(',') === 'sun', tag + ' 주일 모임 탭 = 주일말씀');

  /* ---------- 4) 날짜 직접 입력 — 금요일 2027-01-01 → 2026-12-30(수) 보정 · 잠김 ---------- */
  await enterDay('2027-01-01');
  await page.click('.bnav-btn[data-tab="meeting"]');
  await sleep(350);
  const wInput = await page.evaluate(() => window.__writes.length);
  await setVal('#attDate', '2027-01-01');
  await sleep(450);
  S = await state();
  check(S.checkDate === '2026-12-30' && S.checkSession === 'wed' && S.dateInput === '2026-12-30', tag + ' 날짜 직접 입력 2027-01-01 → 2026-12-30(수) 보정 (' + S.dateInput + ')');
  check(S.locked === true && !!S.banner && S.banner.indexOf('하루 지난 날짜') >= 0 && S.appTxt.indexOf('2027-01-01') < 0, tag + ' 날짜 직접 입력 후 → 🔒 잠김 배너 · 2027-01-01 미표시');
  check(attWrites(S.writes.slice(wInput)).length === 0 && S.att['2027-01-01'] === undefined, tag + ' 날짜 입력 시 출석 쓰기 0 · 2027-01-01 키 0');

  /* ---------- 5) 예전 잘못 저장된 경로 복원(tg_last_route) → 2026-12-30(wed) 보정 · 잠김 ---------- */
  await page.evaluate(() => {
    localStorage.setItem('tg_last_route', JSON.stringify({
      tab: 'meeting', aView: 'check', savedAt: Date.now(),
      view: { attendance: { date: '2027-01-01', session: 'wed', mode: 'month', year: 2027, month: 1, quarter: 1, half: 1, sessionFilter: 'all', search: '' } }
    }));
    TG.attendance.state = null;
    TG.restoreRoute();
  });
  await sleep(200);
  await page.click('.bnav-btn[data-tab="meeting"]');
  await sleep(450);
  S = await state();
  check(S.checkDate === '2026-12-30' && S.checkSession === 'wed' && S.locked === true && S.lockKind === 'old' && S.appTxt.indexOf('2027-01-01') < 0, tag + ' 예전 잘못된 경로(2027-01-01 · wed) 복원 → 2026-12-30(wed) 보정 · 🔒 잠김 (' + S.checkDate + ' · ' + S.checkSession + ')');

  /* ---------- 6) 안전 점검 — mock DB만 사용 · 실제 Firebase 0 · 콘솔 에러 0 ---------- */
  const final = await page.evaluate(() => ({
    allWrites: window.__writes.map((x) => x.m + ' ' + x.p),
    att: window.__getPath('together_attendance') || {},
    net: window.__net.length
  }));
  check(final.allWrites.length > 0 && final.allWrites.every((p) => /^[A-Z]+ together_/.test(p)), tag + ' mock DB만 사용(together_*) (' + final.allWrites.length + '건)');
  const attKeys = Object.keys(final.att);
  check(attKeys.join(',') === '2026-12-30' && !!final.att['2026-12-30'].wed && final.att['2026-12-30'].wed.m104_a === true, tag + ' 출석 DB 키는 실제 모임일 2026-12-30 하나뿐 (비모임 요일 키 0)');
  check(externalReqs.length === 0, tag + ' 실제 Firebase 요청 0 (' + externalReqs.length + ')');
  check(errs.length === 0, tag + ' 콘솔 에러 0 (' + errs.join(' | ') + ')');
  results.errors.push(...errs.map((e) => tag + ': ' + e));
  results.viewports[tag] = { key: key, attKeys: attKeys, writes: final.allWrites.length };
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
    await runViewport(browser, base, 390, 844, '390', true);
    await runViewport(browser, base, 360, 640, '360', false);
  } finally {
    await browser.close(); srv.close();
  }
  const passed = results.checks.filter((c) => c.ok).length, failed = results.checks.filter((c) => !c.ok).length;
  results.summary = { passed, failed, total: results.checks.length };
  fs.writeFileSync(REPORT, JSON.stringify(results, null, 2));
  console.log('\n=== 1225-104 출석부 비모임 요일 잠금 브라우저 검증: ' + passed + ' 통과, ' + failed + ' 실패 · 콘솔에러 ' + results.errors.length + ' · 스크린샷 ' + results.shots.length + '장 ===');
  process.exit(failed || results.errors.length ? 1 : 0);
})().catch((e) => { console.error('브라우저 테스트 예외:', e); fs.writeFileSync(REPORT, JSON.stringify(Object.assign({ error: String((e && e.stack) || e) }, results), null, 2)); process.exit(1); });
