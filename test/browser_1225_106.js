// 1225-106 브라우저 검증 — 동행부(TOGETHER): 출석일 제외(_excluded) 설정 시 출석체크 잠금
//  viewport: 390×844 · 360×640 · 1280×800 · 로컬 mock DB만 사용(실제 Firebase 요청 0)
//  - ① 오늘(토 2027-01-02) 열림 → 지각 + 사유 저장 → 🚫 출석일 제외 저장 → 즉시 잠김
//        (출석/지각/결석 버튼·사유 입력칸·저장·전체 출석·초기화 비활성 + aria-disabled, 제외 배너에 🔒 출석체크 잠김 안내, 별도 잠금 배너 없음, 해제/제외 버튼은 활성)
//        → mark·saveReason·saveReasonFromBtn·allPresent·resetSession·unlockDate 직접 호출 모두 차단 · 출석 쓰기 0건
//  - ② 다른 세션 정상: 주일(2027-01-03 → future 잠금) · 수요(2026-12-30 → old 잠금 → 🔒 잠금 풀기 → 저장 정상)
//  - ③ 해제 클릭 → 즉시 열림 · 제외 배너 사라짐 · 저장 정상
//  - ④ 과거 제외일(old, 2026-12-26): 제외 저장 → excluded 우선 잠김 · 🔒 잠금 풀기 버튼 없음 · unlockDate() 거부 · unlocked 상태여도 계속 잠김
//        → 해제 → old 날짜 잠금으로 복원(🔒 잠금 풀기 버튼 복귀) → 🔒 잠금 풀기 → 열림
//  - 가로 넘침 0 · 콘솔 에러 0 · 실제 Firebase 요청 0
//  스크린샷: attendance_excluded_lock_1225_106_390.png · attendance_excluded_unlock_1225_106_390.png
// usage: node test/browser_1225_106.js
const fs = require('fs');
const path = require('path');
const http = require('http');
const puppeteer = require('/workspace/uilab/node_modules/puppeteer');

const ROOT = path.join(__dirname, '..');
const OUT = path.join(__dirname, 'shots');
const REPORT = path.join(__dirname, 'attendance_excluded_lock_1225_106_report.json');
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
    const exB = document.getElementById('attExclBanner');
    const lockB = document.getElementById('attLockBanner');
    const btns = Array.from(document.querySelectorAll('#attMainList .att-btn'));
    const rIn = document.getElementById('attReason_m106_b');
    const rSv = q('.att-reason-row[data-mid="m106_b"] .att-reason-save');
    const apb = document.getElementById('allPresentBtn'), rst = document.getElementById('resetAttBtn');
    const clr = document.getElementById('attExclClearBtn'), tgl = document.getElementById('attExclToggleBtn');
    const appHtml = (document.getElementById('app') || {}).innerHTML || '';
    const att = window.__getPath('together_attendance') || {};
    const rec = att['2027-01-02'] && att['2027-01-02'].sat ? att['2027-01-02'].sat : {};
    return {
      version: TG.VERSION, day: window.__day,
      checkDate: st.checkDate, checkSession: st.checkSession,
      dateInput: (q('#attDate') || {}).value || '',
      sub: norm((q('.att-top .card-sub') || {}).textContent),
      exclBanner: exB ? norm(exB.textContent) : '',
      lockBanner: lockB ? norm(lockB.textContent) : '',
      locked: A.isCheckLocked(), lockKind: A.checkLockKind(), toastText: A.lockToastText(),
      excluded: A.isExcluded(st.checkDate, st.checkSession),
      unlockBtn: !!q('#attUnlockBtn'), relockBtn: !!q('#attRelockBtn'),
      activeSess: Array.from(document.querySelectorAll('.sess-btn.active')).map((b) => b.getAttribute('data-sess')),
      btnCount: btns.length,
      disabledCount: btns.filter((b) => b.disabled).length,
      ariaDisabledCount: btns.filter((b) => b.getAttribute('aria-disabled') === 'true').length,
      rInExists: !!rIn, rInDisabled: rIn ? rIn.disabled : null, rInAria: rIn ? rIn.getAttribute('aria-disabled') : null,
      rSvExists: !!rSv, rSvDisabled: rSv ? rSv.disabled : null, rSvAria: rSv ? rSv.getAttribute('aria-disabled') : null,
      apbDisabled: apb ? apb.disabled : null, apbAria: apb ? apb.getAttribute('aria-disabled') : null,
      rstDisabled: rst ? rst.disabled : null, rstAria: rst ? rst.getAttribute('aria-disabled') : null,
      clrExists: !!clr, clrDisabled: clr ? clr.disabled : null, tglExists: !!tgl, tglDisabled: tgl ? tgl.disabled : null,
      confirmOk: !!document.getElementById('confirmOk'),
      unlockedKeys: Object.keys((st.unlocked) || {}),
      appTxt: norm(appHtml),
      overflow: document.documentElement.scrollWidth > window.innerWidth + 1 || document.body.scrollWidth > window.innerWidth + 1,
      att: att,
      exclRoot: window.__getPath('together_attendance/_excluded'),
      m106a: rec.m106_a === undefined ? null : rec.m106_a,
      m106b: rec.m106_b === undefined ? null : rec.m106_b,
      reasonB: (rec._reasons && rec._reasons.m106_b) || '',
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
  check(ver === '1225-106', tag + ' 앱 버전 1225-106 (' + ver + ')');

  const prep = await page.evaluate(async () => {
    await TG.db.set('together_members/m106_a', { name: '최잠금', gender: 'b', role: '부서장', phone: '', birth: '', note: '', userKey: TG.auth.me().key, active: true, longAbsent: false, order: 1, createdAt: 1 });
    await TG.db.set('together_members/m106_b', { name: '손제외', gender: 'b', role: '차장', phone: '', birth: '', note: '', userKey: '', active: true, longAbsent: false, order: 2, createdAt: 2 });
    await new Promise((r) => setTimeout(r, 120));
    return { key: TG.auth.me().key, members: Object.keys(TG.data.together_members || {}).length };
  });
  check(prep.members === 2, tag + ' 오너 세션·부서원 2명 준비 (' + prep.key + ')');

  /* ---------- 1) 오늘(토 2027-01-02) 열림 → 지각·사유 → 🚫 출석일 제외 저장 → 즉시 잠김 ---------- */
  await enterDay('2027-01-02');
  await page.click('.bnav-btn[data-tab="meeting"]');
  await page.waitForSelector('#attMainList .att-row', { timeout: 6000 });
  await sleep(350);
  let S = await state();
  check(S.checkDate === '2027-01-02' && S.checkSession === 'sat', tag + ' 오늘(토) 2027-01-02 · 청년회교제 진입 (' + S.checkDate + ' · ' + S.checkSession + ')');
  check(S.locked === false && S.lockKind === '' && !S.exclBanner && !S.lockBanner && S.btnCount > 0 && S.disabledCount === 0, tag + ' 제외 전 — 잠금 없음 · 출석 버튼 활성 (' + S.disabledCount + '/' + S.btnCount + ' 비활성)');

  /* 지각 + 사유 저장(제외 전 정상 동작) */
  await page.click('#attMainList .att-row[data-mid="m106_b"] .att-btn.late');
  await wait(() => window.__getPath('together_attendance/2027-01-02/sat/m106_b') === 'late', null, 8000);
  await sleep(350);
  await page.waitForSelector('#attReason_m106_b', { timeout: 5000 });
  await setVal('#attReason_m106_b', '야근');
  await page.click('.att-reason-row[data-mid="m106_b"] .att-reason-save');
  await wait(() => window.__getPath('together_attendance/2027-01-02/sat/_reasons/m106_b') === '야근', null, 8000);
  await sleep(300);
  S = await state();
  check(S.m106b === 'late' && S.reasonB === '야근', tag + ' 제외 전 지각·사유 저장 정상 (지각=' + S.m106b + ', 사유=' + S.reasonB + ')');
  check(S.rInExists && S.rInDisabled === false && S.rSvExists && S.rSvDisabled === false, tag + ' 제외 전 사유 입력칸·저장 버튼 활성');

  /* 🚫 출석일 제외 저장 (임원 화면 패널) */
  await page.click('#attExclToggleBtn');
  await page.waitForSelector('#attExclPanel', { timeout: 5000 });
  await page.click('#attExclPanel [data-exclq="동계 수련회"]');
  await sleep(150);
  await page.click('#attExclSaveBtn');
  await wait(() => !!document.getElementById('attExclBanner'), null, 8000);
  await sleep(400);
  S = await state();
  check(S.excluded === true && S.exclRoot && S.exclRoot['2027-01-02_sat'] && S.exclRoot['2027-01-02_sat'].excluded === true && S.exclRoot['2027-01-02_sat'].reason === '동계 수련회', tag + ' 출석일 제외 저장 — _excluded/2027-01-02_sat (사유: 동계 수련회)');
  check(S.locked === true && S.lockKind === 'excluded', tag + ' 제외 저장 즉시 잠김 · checkLockKind=excluded (' + S.lockKind + ')');
  check(S.toastText.indexOf('출석일에서 제외된 날이라 출석을 체크할 수 없습니다. 제외를 해제하면 다시 열립니다.') >= 0, tag + ' 잠금 안내 문구 = 제외일 안내');
  check(S.sub.indexOf('· 🔒 잠김') >= 0, tag + ' 카드 제목에 · 🔒 잠김 ("' + S.sub + '")');
  check(S.exclBanner.indexOf('출석일 제외됨') >= 0 && S.exclBanner.indexOf('사유: 동계 수련회') >= 0 && S.exclBanner.indexOf('🔒 출석체크 잠김') >= 0 && S.exclBanner.indexOf('제외를 해제하면 다시 열립니다') >= 0, tag + ' 제외 배너에 제외됨·사유·🔒 출석체크 잠김·해제 안내 ("' + S.exclBanner + '")');
  check(!S.lockBanner, tag + ' 제외일 — 별도 잠금 배너 없음(제외 배너 하나로 안내)');
  check(S.btnCount > 0 && S.disabledCount === S.btnCount && S.ariaDisabledCount === S.btnCount, tag + ' 출석/지각/결석 버튼 전부 비활성 + aria-disabled (' + S.disabledCount + '/' + S.btnCount + ', aria ' + S.ariaDisabledCount + ')');
  check(S.rInExists && S.rInDisabled === true && S.rInAria === 'true', tag + ' 지각 사유 입력칸 비활성 + aria-disabled');
  check(S.rSvExists && S.rSvDisabled === true && S.rSvAria === 'true', tag + ' 사유 저장 버튼 비활성 + aria-disabled');
  check(S.apbDisabled === true && S.apbAria === 'true' && S.rstDisabled === true && S.rstAria === 'true', tag + ' 전체 출석·초기화 버튼 비활성 + aria-disabled');
  check(S.clrExists && S.clrDisabled === false && S.tglExists && S.tglDisabled === false, tag + ' 제외 해제·제외 설정 버튼은 잠기지 않음(활성)');
  check(!S.overflow, tag + ' 제외일 잠김 화면 가로 넘침 0');
  if (doShots) await shot('attendance_excluded_lock_1225_106_390.png');

  /* 직접 호출 차단 — mark · saveReason · saveReasonFromBtn · allPresent · resetSession · unlockDate → 쓰기 0 */
  await clearToast();
  const wBlock = await page.evaluate(() => window.__writes.length);
  await page.evaluate(() => TG.attendance.mark('m106_a', 'present'));
  await sleep(350);
  S = await state();
  check(S.toast.indexOf('출석일에서 제외된 날이라') >= 0 && S.m106a === null, tag + ' 제외일 mark() 직접 호출 → 차단 토스트 · 저장 안 됨');
  await clearToast();
  const rs = await page.evaluate(() => TG.attendance.saveReason('m106_b', '바뀐 사유'));
  await sleep(300);
  S = await state();
  check(rs === false && S.toast.indexOf('출석일에서 제외된 날이라') >= 0 && S.reasonB === '야근', tag + ' 제외일 saveReason() → false · 차단 토스트 · 기존 사유 유지');
  await clearToast();
  const rsb = await page.evaluate(() => TG.attendance.saveReasonFromBtn('m106_b'));
  await sleep(300);
  S = await state();
  check(rsb === false && S.toast.indexOf('출석일에서 제외된 날이라') >= 0 && S.reasonB === '야근', tag + ' 제외일 saveReasonFromBtn() → false · 차단 토스트');
  await clearToast();
  await page.evaluate(() => TG.attendance.allPresent());
  await sleep(350);
  S = await state();
  check(S.toast.indexOf('출석일에서 제외된 날이라') >= 0 && S.m106a === null && S.m106b === 'late', tag + ' 제외일 allPresent() → 차단 토스트 · 전체 출석 저장 0');
  await clearToast();
  await page.evaluate(() => { TG.attendance.resetSession(); });
  await sleep(350);
  S = await state();
  check(S.toast.indexOf('출석일에서 제외된 날이라') >= 0 && !S.confirmOk && S.m106b === 'late' && S.reasonB === '야근', tag + ' 제외일 resetSession() → 차단 토스트 · 확인 팝업 없음 · 기존 기록 유지');
  await clearToast();
  const unToday = await page.evaluate(() => TG.attendance.unlockDate());
  await sleep(300);
  S = await state();
  check(unToday === false && S.toast.indexOf('출석일에서 제외된 날은 잠금을 풀 수 없습니다') >= 0 && S.locked === true && S.lockKind === 'excluded', tag + ' 오늘 제외일 unlockDate() → false · 제외일 잠금 풀기 차단');
  S = await state();
  check(attWrites(S.writes.slice(wBlock)).length === 0, tag + ' 제외일 직접 호출 6종 → together_attendance 쓰기 0건');
  check(S.att['2027-01-02'].sat.m106_a === undefined && S.att['2027-01-02'].sat.m106_b === 'late' && S.att['2027-01-02'].sat._reasons.m106_b === '야근', tag + ' 제외일 차단 후 DB 기록 그대로 (m106_a 없음 · m106_b 지각/야근 유지)');

  /* ---------- 2) 다른 세션 정상 — 주일(future 잠금) · 수요(old 잠금 → 잠금 풀기 → 저장) ---------- */
  await page.click('.sess-btn[data-sess="sun"]');
  await sleep(450);
  S = await state();
  check(S.checkDate === '2027-01-03' && S.checkSession === 'sun' && S.lockKind === 'future' && S.locked === true && !S.excluded, tag + ' 다른 세션(주일 2027-01-03) → 제외 아님 · 날짜 잠금 future (' + S.lockKind + ')');
  check(!!S.lockBanner && S.lockBanner.indexOf('아직 오지 않은 날짜') >= 0 && !S.exclBanner, tag + ' 주일 — 미래 날짜 잠금 배너 · 제외 배너 없음');
  await page.click('.sess-btn[data-sess="wed"]');
  await sleep(450);
  S = await state();
  check(S.checkDate === '2026-12-30' && S.checkSession === 'wed' && S.lockKind === 'old' && !S.excluded && S.unlockBtn === true && !S.exclBanner, tag + ' 다른 세션(수요 2026-12-30) → 제외 아님 · old 잠금 · 🔒 잠금 풀기 버튼');
  await page.click('#attUnlockBtn');
  await wait(() => { const b = document.getElementById('attLockBanner'); return b && b.textContent.indexOf('잠금을 풀었습니다') >= 0; }, null, 6000);
  await sleep(300);
  S = await state();
  check(S.locked === false && S.lockKind === 'unlocked' && S.disabledCount === 0, tag + ' 수요(제외 안 된 다른 세션) 🔒 잠금 풀기 → 열림 · 버튼 활성');
  await page.click('#attMainList .att-row[data-mid="m106_a"] .att-btn.present');
  await wait(() => window.__getPath('together_attendance/2026-12-30/wed/m106_a') === true, null, 8000);
  await sleep(300);
  S = await state();
  check(S.att['2026-12-30'] && S.att['2026-12-30'].wed && S.att['2026-12-30'].wed.m106_a === true, tag + ' 다른 세션(수) 출석 저장 정상 — 2026-12-30/wed');
  await page.click('.sess-btn[data-sess="sat"]');
  await sleep(450);
  S = await state();
  check(S.checkDate === '2027-01-02' && S.checkSession === 'sat' && S.locked === true && S.lockKind === 'excluded' && S.disabledCount === S.btnCount, tag + ' 모임 탭 토요일 복귀 → 제외된 2027-01-02만 다시 잠김');

  /* ---------- 3) 해제 클릭 → 즉시 열림 · 저장 정상 ---------- */
  await clearToast();
  const wClr = await page.evaluate(() => window.__writes.length);
  await page.click('#attExclClearBtn');
  await wait(() => !document.getElementById('attExclBanner'), null, 8000);
  await sleep(400);
  S = await state();
  check(!S.excluded && S.locked === false && S.lockKind === '', tag + ' 해제 클릭 → 제외 해제 · 즉시 열림 · 잠금 없음');
  check(S.exclRoot === null, tag + ' 마지막 제외일 해제 → _excluded 노드 정리(null)');
  check(!S.exclBanner && !S.lockBanner && S.disabledCount === 0 && S.ariaDisabledCount === 0, tag + ' 해제 후 — 배너 없음 · 출석 버튼 전부 활성');
  check(S.rInExists && S.rInDisabled === false && S.rSvExists && S.rSvDisabled === false, tag + ' 해제 후 — 사유 입력칸·저장 버튼 다시 활성');
  check(S.apbDisabled === false && S.rstDisabled === false, tag + ' 해제 후 — 전체 출석·초기화 버튼 다시 활성');
  check(!S.overflow, tag + ' 해제 후 화면 가로 넘침 0');
  if (doShots) await shot('attendance_excluded_unlock_1225_106_390.png');
  await page.click('#attMainList .att-row[data-mid="m106_a"] .att-btn.present');
  await wait(() => window.__getPath('together_attendance/2027-01-02/sat/m106_a') === true, null, 8000);
  await sleep(350);
  S = await state();
  check(S.m106a === true && attWrites(S.writes.slice(wClr)).length > 0, tag + ' 해제 후 출석 저장 정상 — 2027-01-02/sat/m106_a = true');

  /* ---------- 4) 과거 제외일(old, 2026-12-26) — 🔒 잠금 풀기로도 열리지 않음 → 해제 → old 잠금 복원 → 잠금 풀기 → 열림 ---------- */
  await setVal('#attDate', '2026-12-26');
  await sleep(500);
  S = await state();
  check(S.checkDate === '2026-12-26' && S.checkSession === 'sat' && S.lockKind === 'old' && S.locked === true && S.unlockBtn === true && !S.excluded && !S.exclBanner, tag + ' 과거 토 2026-12-26 → old 날짜 잠금 · 🔒 잠금 풀기 버튼 · 제외 아님');
  await page.click('#attExclToggleBtn');
  await page.waitForSelector('#attExclPanel', { timeout: 5000 });
  await setVal('#attExclReason', '추석 연휴');
  await page.click('#attExclSaveBtn');
  await wait(() => !!document.getElementById('attExclBanner'), null, 8000);
  await sleep(400);
  S = await state();
  check(S.excluded === true && S.locked === true && S.lockKind === 'excluded', tag + ' 과거 제외일 → excluded 우선 잠김 (' + S.lockKind + ')');
  check(!S.lockBanner && S.unlockBtn === false && S.relockBtn === false && S.clrExists && S.clrDisabled === false, tag + ' 과거 제외일 — 날짜 잠금 배너·🔒 잠금 풀기 버튼 없음 · 제외 배너·해제 버튼');
  check(S.exclBanner.indexOf('사유: 추석 연휴') >= 0 && S.exclBanner.indexOf('🔒 출석체크 잠김') >= 0 && S.exclBanner.indexOf('제외를 해제하면 다시 열립니다') >= 0, tag + ' 과거 제외일 배너 안내 ("' + S.exclBanner + '")');
  check(S.btnCount > 0 && S.disabledCount === S.btnCount && S.apbDisabled === true && S.rstDisabled === true, tag + ' 과거 제외일 — 출석 버튼·전체 출석·초기화 비활성');
  check(!S.overflow, tag + ' 과거 제외일 화면 가로 넘침 0');
  await clearToast();
  const wOldUn = await page.evaluate(() => window.__writes.length);
  const unOld = await page.evaluate(() => TG.attendance.unlockDate());
  await sleep(350);
  S = await state();
  check(unOld === false && S.toast.indexOf('출석일에서 제외된 날은 잠금을 풀 수 없습니다') >= 0, tag + ' 과거 제외일 unlockDate() → false · 제외일 잠금 풀기 차단 토스트');
  check(S.unlockedKeys.length === 0 && S.locked === true && S.lockKind === 'excluded' && S.disabledCount === S.btnCount, tag + ' unlockDate() 시도 후 — 잠금 해제 상태 기록 0 · 제외 잠금 유지');
  check(attWrites(S.writes.slice(wOldUn)).length === 0, tag + ' 과거 제외일 unlockDate() → together_attendance 쓰기 0건');
  /* unlocked 상태여도 제외일은 계속 잠김(예전 로직이면 열리는 상태) */
  await page.evaluate(() => {
    TG.attendance.state.unlocked = { '2026-12-26': true };
    TG.attendance.render(document.getElementById('app'));
  });
  await sleep(350);
  S = await state();
  check(S.locked === true && S.lockKind === 'excluded' && S.disabledCount === S.btnCount && S.unlockBtn === false && S.relockBtn === false && !S.lockBanner, tag + ' old 잠금 해제 상태(unlocked)여도 제외일은 계속 잠김 · 버튼 비활성');
  await page.evaluate(() => { TG.attendance.state.unlocked = {}; TG.attendance.render(document.getElementById('app')); });
  await sleep(300);
  /* 해제 → old 날짜 잠금으로 복원 → 🔒 잠금 풀기 → 열림 */
  await page.click('#attExclClearBtn');
  await wait(() => !document.getElementById('attExclBanner'), null, 8000);
  await sleep(400);
  S = await state();
  check(!S.excluded && S.locked === true && S.lockKind === 'old' && S.unlockBtn === true && !S.exclBanner && !!S.lockBanner && S.lockBanner.indexOf('하루 지난 날짜') >= 0, tag + ' 과거 제외 해제 → old 날짜 잠금으로 복원 · 🔒 잠금 풀기 버튼 복귀(바로 열리지 않음)');
  check(S.disabledCount === S.btnCount, tag + ' 과거 제외 해제 직후 — 날짜 잠금으로 버튼 비활성 유지');
  await page.click('#attUnlockBtn');
  await wait(() => { const b = document.getElementById('attLockBanner'); return b && b.textContent.indexOf('잠금을 풀었습니다') >= 0; }, null, 6000);
  await sleep(350);
  S = await state();
  check(S.locked === false && S.lockKind === 'unlocked' && S.disabledCount === 0 && !S.exclBanner, tag + ' 해제 후 🔒 잠금 풀기 → 열림(unlocked) · 버튼 활성');
  await page.click('#attMainList .att-row[data-mid="m106_a"] .att-btn.present');
  await wait(() => window.__getPath('together_attendance/2026-12-26/sat/m106_a') === true, null, 8000);
  await sleep(300);
  S = await state();
  check(S.att['2026-12-26'] && S.att['2026-12-26'].sat && S.att['2026-12-26'].sat.m106_a === true, tag + ' 해제·잠금 풀기 후 과거일 출석 저장 정상 — 2026-12-26/sat');

  /* ---------- 5) 안전 점검 — mock DB만 사용 · 실제 Firebase 0 · 콘솔 에러 0 ---------- */
  const final = await page.evaluate(() => ({ allWrites: window.__writes.map((x) => x.m + ' ' + x.p), net: window.__net.length }));
  check(final.allWrites.length > 0 && final.allWrites.every((p) => /^[A-Z]+ together_/.test(p)), tag + ' mock DB만 사용(together_*) (' + final.allWrites.length + '건)');
  check(externalReqs.length === 0, tag + ' 실제 Firebase 요청 0 (' + externalReqs.length + ')');
  check(errs.length === 0, tag + ' 콘솔 에러 0 (' + errs.join(' | ') + ')');
  results.errors.push(...errs.map((e) => tag + ': ' + e));
  results.viewports[tag] = { key: prep.key, writes: final.allWrites.length };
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
    await runViewport(browser, base, 1280, 800, '1280', false);
  } finally {
    await browser.close(); srv.close();
  }
  const passed = results.checks.filter((c) => c.ok).length, failed = results.checks.filter((c) => !c.ok).length;
  results.summary = { passed, failed, total: results.checks.length };
  fs.writeFileSync(REPORT, JSON.stringify(results, null, 2));
  console.log('\n=== 1225-106 출석일 제외 잠금 브라우저 검증: ' + passed + ' 통과, ' + failed + ' 실패 · 콘솔에러 ' + results.errors.length + ' · 스크린샷 ' + results.shots.length + '장 ===');
  process.exit(failed || results.errors.length ? 1 : 0);
})().catch((e) => { console.error('브라우저 테스트 예외:', e); fs.writeFileSync(REPORT, JSON.stringify(Object.assign({ error: String((e && e.stack) || e) }, results), null, 2)); process.exit(1); });
