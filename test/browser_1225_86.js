// 1225-86 브라우저 검증 — 동행부(TOGETHER): 일정·교제 › 일정 달력 기본 펼침
//  viewport: 390×844 (+360 가로 넘침 점검) · 로컬 mock DB만 사용(Firebase 실제 DB 쓰기 0)
//  - 콜드 스타트 → 일정·교제 › 일정 첫 진입에서 #evCal 달력이 기본 펼침(aria-pressed=true · primary)
//  - 📆 달력 버튼 → 접기(#evCal 제거 · 목록만) → 다시 누르면 펼침
//  - 같은 세션 새로고침(tg_last_route): 사용자가 접은 list 상태는 접힘 복원, 펼침은 펼침 복원
//  - 새 탭(콜드 스타트, tg_session_alive 없음): 접힘 저장 경로 무시 → 홈 + 일정 달력 펼침 기본값
//  - 미션 › 성경읽기 팝업 월별 달력은 여전히 기본 접힘(mcCalOpen === false · 「월별 달력 보기」)
//  - 콘솔 에러 0 · 390/360px 가로 넘침 0 · 앱 버전 1225-86
//  - 스크린샷: events_cal_default_open_1225_86_390.png (+ 보조)
// usage: node test/browser_1225_86.js
const fs = require('fs');
const path = require('path');
const http = require('http');
const puppeteer = require('/workspace/uilab/node_modules/puppeteer');

const ROOT = path.join(__dirname, '..');
const OUT = path.join(__dirname, 'shots');
const REPORT = path.join(__dirname, 'events_cal_default_open_1225_86_report.json');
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

/* mock DB — localStorage에 유지 (같은 브라우저의 새 탭과 공유) */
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
  /* 시드용 — 네트워크 로그·__writes 없이 mock DB에만 기록 */
  window.__seedPath = function (p, v) { setPath(p, v); saveDb(); };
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

const results = { checks: [], errors: [], shots: [] };
function check(ok, msg) { results.checks.push({ ok: !!ok, msg }); console.log('  ' + (ok ? '✓' : '✗') + ' ' + msg); }

async function newPage(browser, width, height, errs, label) {
  const page = await browser.newPage();
  page.on('console', (m) => { if (m.type() === 'error') errs.push(label + ' console: ' + m.text().slice(0, 300)); });
  page.on('pageerror', (e) => errs.push(label + ' pageerror: ' + String((e && e.message) || e).slice(0, 300)));
  await page.setViewport({ width: width || 390, height: height || 844, deviceScaleFactor: 2 });
  await page.evaluateOnNewDocument(stubPage);
  await page.setRequestInterception(true);
  page.on('request', (req) => { const u = req.url(); if (/^http:\/\/127\.0\.0\.1/.test(u) || /^data:/.test(u) || /^blob:/.test(u)) req.continue().catch(() => {}); else req.abort().catch(() => {}); });
  return page;
}

async function run(browser, base) {
  const tag = '390';
  const errs = [];
  const page = await newPage(browser, 390, 844, errs, 'p1');

  const setVal = async (pg, sel, val) => {
    await pg.waitForSelector(sel, { timeout: 6000 });
    await pg.$eval(sel, (el, v) => {
      const proto = el.tagName === 'TEXTAREA' ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
      const setter = Object.getOwnPropertyDescriptor(proto, 'value').set;
      setter.call(el, v);
      el.dispatchEvent(new Event('input', { bubbles: true }));
      el.dispatchEvent(new Event('change', { bubbles: true }));
    }, val);
  };
  const overflow = async (pg, label) => {
    const r = await pg.evaluate(() => ({ sw: document.documentElement.scrollWidth, iw: window.innerWidth, bw: document.body.scrollWidth }));
    check(r.sw <= r.iw + 1 && r.bw <= r.iw + 1, label + ' 가로 넘침 없음 (' + r.sw + ' ≤ ' + r.iw + ')');
    return r;
  };
  const shot = async (pg, name) => {
    await sleep(250);
    const file = path.join(OUT, name);
    await pg.screenshot({ path: file });
    results.shots.push(path.relative(ROOT, file));
    console.log('  📸 ' + name);
  };
  const clearToast = async (pg) => { await pg.evaluate(() => { const t = document.getElementById('toastRoot'); if (t) t.innerHTML = ''; }); await sleep(120); };

  const calState = (pg) => pg.evaluate(() => {
    const g = (id) => document.getElementById(id);
    const cal = g('evCal'), btn = g('evCalBtn'), wrap = g('evCalWrap'), list = g('evList');
    const r = cal ? cal.getBoundingClientRect() : null;
    const lr = list ? list.getBoundingClientRect() : null;
    const ym = TG.events.calYm();
    return {
      tab: TG.ui.tab, ft: TG.ui.fellowshipType, stateCal: TG.events.state.cal, ym: ym,
      hasCal: !!cal, calVisible: !!(cal && r.width > 0 && r.height > 0), calTop: r ? Math.round(r.top + window.scrollY) : null,
      listTop: lr ? Math.round(lr.top + window.scrollY) : null,
      weeks: cal ? cal.querySelectorAll('.ev-cal-week').length : 0,
      cells: cal ? cal.querySelectorAll('.ev-cal-cell').length : 0,
      bars: cal ? Array.from(cal.querySelectorAll('.ev-cal-bar')).map((b) => b.textContent.trim()) : [],
      label: g('evCalLabel') ? g('evCalLabel').textContent : '',
      btnPressed: btn ? btn.getAttribute('aria-pressed') : '', btnClass: btn ? btn.className : '', btnText: btn ? btn.textContent.trim() : '',
      listCards: list ? list.querySelectorAll('.ev-card').length : 0,
      wrapHtmlLen: wrap ? (wrap.innerHTML || '').length : 0,
      routeView: (function () { try { const rr = JSON.parse(localStorage.getItem('tg_last_route') || 'null'); return rr && rr.view && rr.view.events ? rr.view.events.view : null; } catch (e) { return null; } })(),
      sessAlive: !!sessionStorage.getItem('tg_session_alive')
    };
  });
  const monthLabel = (ym) => ym.slice(0, 4) + '년 ' + (+ym.slice(5, 7)) + '월';

  console.log('\n=== 390px ===');
  await page.goto(base, { waitUntil: 'domcontentloaded', timeout: 15000 });
  await page.waitForSelector('.gate-card', { timeout: 8000 });
  await sleep(200);

  /* ---------- 0) 오너 가입 · 버전 · 일정 시드 ---------- */
  await page.click('.gate-tab:nth-child(2)'); await sleep(150);
  await setVal(page, '#signupId', 'choe'); await setVal(page, '#signupName', '최성영'); await setVal(page, '#signupPw', '1234'); await setVal(page, '#signupPw2', '1234');
  await page.click('#btnSignup');
  await page.waitForSelector('#appShell', { visible: true, timeout: 10000 });
  await page.waitForFunction(() => window.TG && TG.app && TG.auth && TG.auth.me && TG.auth.me() && TG.auth.me().id === 'choe', { timeout: 8000 });
  await sleep(350);
  const ver = await page.evaluate(() => TG.VERSION);
  check(ver === '1225-86', tag + ' 앱 버전 1225-86 (' + ver + ')');

  const seed = await page.evaluate(async () => {
    const C = window.TG, p = (n) => String(n).padStart(2, '0');
    const d = new Date(); const t = d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate());
    const d2 = new Date(d.getTime() + 86400000); const t2 = d2.getFullYear() + '-' + p(d2.getMonth() + 1) + '-' + p(d2.getDate());
    window.__seedPath('together_events/ev86a', { title: '송년 감사 예배', typeId: 'church', start: t, end: '', time: '19:00', place: '본당', note: '', createdAt: 1 });
    window.__seedPath('together_events/ev86b', { title: '동행부 송년 교제', typeId: 'together', start: t2, end: '', time: '18:00', place: '교회', note: '', createdAt: 2 });
    await C.db.load();
    await new Promise((r) => setTimeout(r, 80));
    return { today: C.today(), t: t, t2: t2 };
  });
  results.seed = seed;
  check(!!seed.t, tag + ' mock DB에 일정 2건 시드 (' + seed.t + ' · ' + seed.t2 + ')');

  /* ---------- 1) 첫 진입 — 일정·교제 › 일정 달력 기본 펼침 ---------- */
  console.log('\n=== 1) 일정·교제 › 일정 첫 진입 — 달력 기본 펼침 ===');
  await page.click('.bnav-btn[data-tab="fellowship"]');
  await page.waitForSelector('#evCal', { timeout: 8000 });
  await sleep(350);
  let st = await calState(page);
  results.firstEntry = st;
  check(st.tab === 'fellowship' && st.ft === 'events', tag + ' 하단 탭 일정·교제 → 첫 서브탭 events (' + st.tab + '/' + st.ft + ')');
  check(st.stateCal === true && st.hasCal && st.calVisible, tag + ' 첫 진입에서 #evCal 달력 기본 펼침 (state.cal=' + st.stateCal + ')');
  check(st.weeks >= 4 && st.weeks <= 6 && st.cells >= 28, tag + ' 달력 주·날짜 칸 렌더 (주 ' + st.weeks + ' · 칸 ' + st.cells + ')');
  check(st.label === monthLabel(st.ym), tag + ' 달력 라벨 = 이번 달 (' + st.label + ' / ' + st.ym + ')');
  check(st.bars.indexOf('송년 감사 예배') >= 0, tag + ' 시드 일정이 달력 막대로 표시 (' + JSON.stringify(st.bars) + ')');
  check(st.btnPressed === 'true' && /\bprimary\b/.test(st.btnClass) && !/\bghost\b/.test(st.btnClass), tag + ' 📆 달력 버튼 aria-pressed=true · primary (' + st.btnPressed + ')');
  check(st.btnText.indexOf('달력') >= 0, tag + ' 📆 달력 버튼 라벨 유지 (' + st.btnText + ')');
  check(st.calTop !== null && st.listTop !== null && st.calTop < st.listTop, tag + ' 달력이 목록 위에 펼쳐짐 (' + st.calTop + ' < ' + st.listTop + ')');
  check(st.listCards >= 2, tag + ' 달력 아래 일정 목록 카드 유지 (' + st.listCards + '장)');
  await overflow(page, tag + ' 일정 달력 기본 펼침');
  await clearToast(page);
  await shot(page, 'events_cal_default_open_1225_86_390.png');

  /* ---------- 2) 📆 달력 버튼 → 접기 ---------- */
  console.log('\n=== 2) 📆 달력 버튼 → 접기 ===');
  await page.click('#evCalBtn');
  await page.waitForFunction(() => !document.getElementById('evCal'), { timeout: 5000 });
  await sleep(250);
  st = await calState(page);
  results.collapsed = st;
  check(st.stateCal === false && !st.hasCal && st.wrapHtmlLen === 0, tag + ' 버튼 클릭 → 달력 접힘 (#evCal 제거 · state.cal=false)');
  check(st.btnPressed === 'false' && /\bghost\b/.test(st.btnClass) && !/\bprimary\b/.test(st.btnClass), tag + ' 접힘 상태 버튼 aria-pressed=false · ghost');
  check(st.listCards >= 2, tag + ' 접어도 일정 목록 카드 표시 유지 (' + st.listCards + '장)');
  await overflow(page, tag + ' 일정 달력 접힘');
  await shot(page, 'events_cal_collapsed_1225_86_390.png');

  /* ---------- 3) 다시 눌러 펼치기 ---------- */
  console.log('\n=== 3) 다시 눌러 펼치기 ===');
  await page.click('#evCalBtn');
  await page.waitForSelector('#evCal', { timeout: 5000 });
  await sleep(300);
  st = await calState(page);
  check(st.stateCal === true && st.hasCal && st.calVisible && st.btnPressed === 'true' && /\bprimary\b/.test(st.btnClass), tag + ' 다시 클릭 → 달력 펼침 복귀');
  check(st.bars.indexOf('송년 감사 예배') >= 0, tag + ' 다시 펼친 달력에 일정 막대 표시');
  await overflow(page, tag + ' 일정 달력 다시 펼침');

  /* ---------- 4) 같은 세션 새로고침(tg_last_route) 복원 ---------- */
  console.log('\n=== 4) 같은 세션 새로고침 복원 — 접힘/펼침 그대로 ===');
  await page.click('#evCalBtn');
  await page.waitForFunction(() => !document.getElementById('evCal'), { timeout: 5000 });
  await sleep(200);
  st = await calState(page);
  check(st.routeView === 'list', tag + ' 사용자가 접으면 tg_last_route.view.events.view=list 저장 (' + st.routeView + ')');
  await page.reload({ waitUntil: 'domcontentloaded', timeout: 15000 });
  await page.waitForSelector('#appShell', { visible: true, timeout: 10000 });
  await page.waitForFunction(() => window.TG && TG.events && TG.ui.tab === 'fellowship' && TG.ui.fellowshipType === 'events' && document.getElementById('evList'), { timeout: 8000 });
  await sleep(350);
  st = await calState(page);
  results.warmList = st;
  check(st.sessAlive === true, tag + ' 새로고침은 같은 세션(tg_session_alive 유지)');
  check(st.tab === 'fellowship' && st.ft === 'events', tag + ' 새로고침 → 탭·서브탭 복원(fellowship/events)');
  check(st.stateCal === false && !st.hasCal && st.btnPressed === 'false', tag + ' 새로고침 복원 — 사용자가 접은 list 상태 유지');
  await shot(page, 'events_cal_warm_restore_list_1225_86_390.png');

  await page.click('#evCalBtn');
  await page.waitForSelector('#evCal', { timeout: 5000 });
  await sleep(250);
  await page.reload({ waitUntil: 'domcontentloaded', timeout: 15000 });
  await page.waitForSelector('#appShell', { visible: true, timeout: 10000 });
  await page.waitForFunction(() => window.TG && TG.events && TG.ui.tab === 'fellowship' && TG.ui.fellowshipType === 'events' && document.getElementById('evCal'), { timeout: 8000 });
  await sleep(350);
  st = await calState(page);
  check(st.stateCal === true && st.hasCal && st.calVisible && st.btnPressed === 'true', tag + ' 새로고침 복원 — 펼침(cal) 상태는 펼침 유지');

  /* ---------- 5) 새 탭(콜드 스타트) — 접힘 저장 경로 무시, 홈 + 달력 펼침 기본값 ---------- */
  console.log('\n=== 5) 새 탭(콜드 스타트) — 접힌 채로 두고 새 탭 ===');
  await page.click('#evCalBtn');
  await page.waitForFunction(() => !document.getElementById('evCal'), { timeout: 5000 });
  await sleep(200);
  st = await calState(page);
  check(st.routeView === 'list', tag + ' 준비 — 새 탭 열기 전 접힘(list) 저장');
  results.writesP1 = await page.evaluate(() => window.__writes.map((x) => x.m + ' ' + x.p));
  await page.close();

  const page2 = await newPage(browser, 390, 844, errs, 'p2');
  await page2.goto(base, { waitUntil: 'domcontentloaded', timeout: 15000 });
  await page2.waitForSelector('#appShell', { visible: true, timeout: 10000 });
  await page2.waitForFunction(() => window.TG && TG.app && TG.auth && TG.auth.me && TG.auth.me() && TG.auth.me().id === 'choe' && TG.ui && document.getElementById('app'), { timeout: 8000 });
  await sleep(400);
  const cold = await page2.evaluate(() => ({ tab: TG.ui.tab, ft: TG.ui.fellowshipType, cal: TG.events.state.cal, route: localStorage.getItem('tg_last_route'), sess: !!sessionStorage.getItem('tg_session_alive'), home: !!document.getElementById('homeMissionCard') || document.getElementById('app').getAttribute('data-tab') === 'home' }));
  results.coldStart = cold;
  check(cold.sess === false || cold.tab === 'home', tag + ' 새 탭 = 콜드 스타트(sessionStorage 비어 홈 시작 · tab=' + cold.tab + ')');
  check(cold.tab === 'home' && cold.ft === 'events' && cold.home, tag + ' 콜드 스타트 → 메인 탭 홈 · 일정 첫 서브탭 (tab=' + cold.tab + ')');
  check(cold.cal === true, tag + ' 콜드 스타트 직후 events.state.cal = true (펼침 기본값)');

  await page2.click('.bnav-btn[data-tab="fellowship"]');
  await page2.waitForSelector('#evCal', { timeout: 8000 });
  await sleep(350);
  st = await calState(page2);
  results.coldEntry = st;
  check(st.tab === 'fellowship' && st.ft === 'events' && st.stateCal === true && st.hasCal && st.calVisible, tag + ' 콜드 스타트 → 일정 탭 진입 시 달력 기본 펼침 (저장된 접힘 무시)');
  check(st.btnPressed === 'true' && st.weeks >= 4 && st.bars.indexOf('송년 감사 예배') >= 0, tag + ' 콜드 스타트 달력 렌더 정상 (주 ' + st.weeks + ' · 버튼 ' + st.btnPressed + ')');
  await overflow(page2, tag + ' 콜드 스타트 일정 달력');
  await clearToast(page2);
  await shot(page2, 'events_cal_coldstart_open_1225_86_390.png');

  /* 360px 가로 넘침 점검 (일정 달력 펼침) */
  await page2.setViewport({ width: 360, height: 640, deviceScaleFactor: 2 });
  await sleep(350);
  st = await calState(page2);
  await overflow(page2, '360 일정 달력 기본 펼침');
  check(st.hasCal && st.calVisible && st.btnPressed === 'true', '360 일정 달력 펼침 유지');
  await shot(page2, 'events_cal_default_open_1225_86_360.png');
  await page2.setViewport({ width: 390, height: 844, deviceScaleFactor: 2 });
  await sleep(250);

  /* ---------- 6) 미션 › 성경읽기 팝업 월별 달력은 기본 접힘 유지 ---------- */
  console.log('\n=== 6) 미션 › 성경읽기 월별 달력 — 기본 접힘 유지 ===');
  await page2.click('.bnav-btn[data-tab="mission"]');
  await page2.waitForSelector('#missionSums .mission-sum[data-k="mcheyne"]', { timeout: 8000 });
  await sleep(250);
  await page2.click('#missionSums .mission-sum[data-k="mcheyne"]');
  await page2.waitForSelector('#mcCalBtn', { timeout: 8000 });
  await sleep(400);
  let mc = await page2.evaluate(() => {
    const g = (id) => document.getElementById(id);
    const btn = g('mcCalBtn'), wrap = g('mcCalWrap'), sheet = g('missionSheet');
    return {
      key: TG.missions.sheetKey, open: TG.missions.mcCalOpen, btnText: btn ? btn.textContent.trim() : '',
      wrapExists: !!wrap, cells: wrap ? wrap.querySelectorAll('.cal-cell').length : 0,
      sheetVisible: !!(sheet && sheet.getBoundingClientRect().height > 0)
    };
  });
  results.missionCal = mc;
  check(mc.key === 'mcheyne' && mc.sheetVisible, tag + ' 미션 › 성경읽기 팝업 열림');
  check(mc.open === false, tag + ' 성경읽기 팝업 mcCalOpen === false (기본 접힘 유지)');
  check(mc.btnText.indexOf('월별 달력') >= 0 && mc.btnText.indexOf('보기') >= 0, tag + ' 성경읽기 달력 버튼 「월별 달력 보기」 (' + mc.btnText + ')');
  check(mc.cells === 0, tag + ' 성경읽기 달력 칸 미생성 (기본 접힘 · ' + mc.cells + ')');
  await overflow(page2, tag + ' 성경읽기 팝업(달력 접힘)');
  await clearToast(page2);
  await shot(page2, 'mission_mc_cal_collapsed_1225_86_390.png');

  await page2.click('#mcCalBtn');
  await page2.waitForFunction(() => document.querySelectorAll('#mcCalWrap .cal-cell').length >= 28, { timeout: 5000 });
  await sleep(350);
  mc = await page2.evaluate(() => ({ open: TG.missions.mcCalOpen, btnText: document.getElementById('mcCalBtn') ? document.getElementById('mcCalBtn').textContent.trim() : '', cells: document.querySelectorAll('#mcCalWrap .cal-cell').length }));
  check(mc.open === true && mc.cells >= 28 && mc.btnText.indexOf('접기') >= 0, tag + ' 성경읽기 달력 버튼을 눌렀을 때만 펼쳐짐 (' + mc.cells + '칸 · ' + mc.btnText + ')');
  await overflow(page2, tag + ' 성경읽기 팝업(달력 펼침)');
  await shot(page2, 'mission_mc_cal_opened_1225_86_390.png');

  await page2.setViewport({ width: 360, height: 640, deviceScaleFactor: 2 });
  await sleep(350);
  await overflow(page2, '360 성경읽기 팝업(달력 펼침)');
  await page2.setViewport({ width: 390, height: 844, deviceScaleFactor: 2 });
  await sleep(200);
  await page2.evaluate(() => { try { TG.missions.closeMission(true); } catch (e) {} });
  await sleep(200);

  /* ---------- 7) mock DB만 사용 · 콘솔 에러 0 ---------- */
  const writes2 = await page2.evaluate(() => window.__writes.map((x) => x.m + ' ' + x.p));
  const writes = (results.writesP1 || []).concat(writes2);
  check(writes.every((p) => /^[A-Z]+ together_/.test(p)), tag + ' mock DB만 사용(together_*) · 운영 Firebase 차단 (' + writes.length + '건)');
  results.summaryDb = { writes: writes.length };
  check(errs.length === 0, tag + ' 콘솔 에러 0 (' + errs.join(' | ') + ')');
  results.errors.push(...errs.map((e) => 'final: ' + e));
  await page2.close();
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
  console.log('\n=== 1225-86 일정 달력 기본 펼침 브라우저 검증: ' + passed + ' 통과, ' + failed + ' 실패 · 콘솔에러 ' + results.errors.length + ' · 스크린샷 ' + results.shots.length + '장 ===');
  process.exit(failed || results.errors.length ? 1 : 0);
})().catch((e) => { console.error('브라우저 테스트 예외:', e); fs.writeFileSync(REPORT, JSON.stringify(Object.assign({ error: String((e && e.stack) || e) }, results), null, 2)); process.exit(1); });
