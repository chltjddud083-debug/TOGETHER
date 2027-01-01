// 1225-102 브라우저 검증 — 동행부(TOGETHER): 기도 즉시 저장(10분 미만 포함) · 미완료 분리 · 오프라인 대기 큐 자동 재동기화
//  viewport: 390×844 · 360×640 · 로컬 mock DB만 사용(실제 Firebase 요청 0)
//  - ① 온라인: 시작 클릭 즉시 POST(done:false·sec:0) → 200초 일시정지 같은 기록 PATCH(미완료 행 · 03:20 · 미달)
//        → 계속(중복 POST 0) → 600초 도달 기존 recKey 기록에 done:true PATCH(새 POST 0) → 720초 동기화
//  - ② 오프라인(navigator.onLine=false): 시작 → 큐 1항목 → 200초 일시정지 같은 항목 갱신 → 10분 도달 done:true
//        → 온라인 복귀(online 이벤트) 자동 업로드 POST 정확히 1회 · 중복 0 · 큐 비움 · autoSaved true
//  - 가로 넘침 0 · 콘솔 에러 0 · 실제 Firebase 요청 0
//  스크린샷: prayer_undone_1225_102_390.png · prayer_done_1225_102_390.png · prayer_offline_done_1225_102_390.png
// usage: node test/browser_1225_101.js
const fs = require('fs');
const path = require('path');
const http = require('http');
const puppeteer = require('/workspace/uilab/node_modules/puppeteer');

const ROOT = path.join(__dirname, '..');
const OUT = path.join(__dirname, 'shots');
const REPORT = path.join(__dirname, 'prayer_instant_offline_1225_102_report.json');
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
  const groove = () => page.evaluate(() => {
    const norm = (s) => String(s || '').replace(/\s+/g, ' ').trim();
    const me = TG.auth.me();
    const day = TG.today();
    const recs = (window.__getPath('together_mission_prayer/' + me.key + '/' + day) || {});
    const raw = JSON.parse(localStorage.getItem('together_timer_' + me.key) || 'null');
    const q = JSON.parse(localStorage.getItem(TG.missions.QUEUE_KEY_PREFIX + me.key) || '{}') || {};
    const td = document.getElementById('prayerTodayLog');
    const sb = document.querySelector('#missionSheet .sheet-body');
    const row = td ? td.querySelector('.pr-rec') : null;
    const note = document.getElementById('prayerOfflineNote');
    return {
      day: day, recs: recs, raw: raw, q: q,
      recCount: Object.keys(recs).length,
      todayTitle: td ? norm((td.querySelector('.sub-title') || {}).textContent) : '',
      rows: td ? td.querySelectorAll('.pr-rec').length : 0,
      undoneRows: td ? td.querySelectorAll('.pr-rec-undone').length : 0,
      undoneText: td && td.querySelector('.pr-rec-undone') ? norm(td.querySelector('.pr-rec-undone .pill').textContent) : '',
      undoneDur: td && td.querySelector('.pr-rec-undone .pr-dur') ? norm(td.querySelector('.pr-rec-undone .pr-dur').textContent) : '',
      liveHm: td && td.querySelector('.pr-live-hm') ? norm(td.querySelector('.pr-live-hm').textContent) : '',
      doneBadge: !!document.getElementById('prDoneBadge'),
      timer: norm((document.getElementById('prTimer') || {}).textContent),
      stateTxt: norm((document.getElementById('prTimerState') || {}).textContent),
      yearCount: norm((document.getElementById('prayerYearCount') || {}).textContent),
      note: note ? { shown: note.style.display !== 'none', text: norm(note.textContent) } : null,
      writes: window.__writes.slice(), net: window.__net.slice(),
      sheet: sb ? { sw: sb.scrollWidth, cw: sb.clientWidth } : null,
      docOverflow: document.documentElement.scrollWidth > window.innerWidth + 1 || document.body.scrollWidth > window.innerWidth + 1
    };
  });
  const prayerWrites = (arr, key, day) => arr.filter((x) => x.p.indexOf('together_mission_prayer/' + key + (day ? '/' + day : '')) === 0);
  const postCount = (arr, key, day) => arr.filter((x) => x.m === 'POST' && x.p === 'together_mission_prayer/' + key + '/' + day).length;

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
  check(ver === '1225-102', tag + ' 앱 버전 1225-102 (' + ver + ')');

  /* ---------- 1) 시계·온라인 제어 + 시드 ---------- */
  const setup = await page.evaluate(async () => {
    const key = TG.auth.me().key;
    window.__day = '2026-12-23';
    window.__fakeNow = new Date(2026, 11, 23, 9, 0, 0).getTime();
    Date.now = function () { return window.__fakeNow; };
    TG.today = () => window.__day;
    window.__online = true;
    try { Object.defineProperty(navigator, 'onLine', { get: function () { return window.__online; }, configurable: true }); } catch (e) {}
    localStorage.removeItem('together_timer_' + key);
    localStorage.removeItem(TG.missions.QUEUE_KEY_PREFIX + key);
    await new Promise(r => setTimeout(r, 200));
    return { key: key };
  });
  const key = setup.key;
  check(!!key, tag + ' 오너 세션 준비 (' + key + ')');

  /* ---------- 2) 온라인: 시작 즉시 저장 → 200초 일시정지(미완료) → 600초 완료(같은 기록 PATCH) ---------- */
  await page.click('.bnav-btn[data-tab="mission"]');
  await page.waitForSelector('#prayerCard', { visible: true, timeout: 6000 });
  await sleep(200);
  await page.click('#prayerCard');
  await page.waitForSelector('#prStartBtn', { visible: true, timeout: 6000 });
  await sleep(300);
  const w0 = await page.evaluate(() => window.__writes.length);
  await page.click('#prStartBtn');
  await wait((k) => { const r = window.__getPath('together_mission_prayer/' + k + '/' + TG.today()) || {}; return Object.keys(r).length === 1; }, key, 8000);
  await sleep(300);
  let G = await groove();
  const todayKey = Object.keys(G.recs)[0];
  let rNow = G.recs[todayKey];
  check(G.recCount === 1 && rNow.done === false && rNow.sec === 0 && rNow.elapsedSec === 0 && rNow.startedAt > 0 && rNow.late === false && typeof rNow.clientId === 'string' && rNow.clientId.length > 3, tag + ' 시작 클릭 즉시 기록 저장 — done:false · sec:0 · clientId');
  check(G.raw && G.raw.recKey === todayKey && G.raw.running === true && G.raw.autoSaved === false, tag + ' 즉시 저장 응답 키가 타이머 상태 s.recKey 에 반영 (autoSaved false)');
  check(postCount(G.writes, key, '2026-12-23') === 1 && prayerWrites(G.writes.slice(w0), key, '2026-12-23')[0].m === 'POST', tag + ' 시작 즉시 POST 1회 (' + prayerWrites(G.writes.slice(w0), key, '2026-12-23').map(x => x.m).join(',') + ')');
  check(G.undoneRows === 1 && G.rows === 1 && G.undoneText.indexOf('⏳') >= 0 && G.undoneText.indexOf('00:00 · 진행 중') >= 0, tag + ' 오늘 목록에 진행 중(미완료) 행 — "' + G.undoneText + '"');
  check(G.todayTitle.indexOf('오늘 완료 0회') >= 0 && G.todayTitle.indexOf('진행 중·미달 1건') >= 0 && G.yearCount === '0회', tag + ' 헤더·연간 횟수에 미완료 기록 미포함 (' + G.todayTitle + ' / ' + G.yearCount + ')');
  check(!G.docOverflow && G.sheet && G.sheet.sw <= G.sheet.cw + 1, tag + ' 시작 직후 가로 넘침 0');
  /* 200초 경과 → 일시정지 */
  await page.evaluate(() => { window.__fakeNow += 200000; });
  await sleep(650);
  await page.click('#prPauseBtn');
  await wait((k) => { const r = window.__getPath('together_mission_prayer/' + k + '/' + TG.today()) || {}; const v = Object.values(r)[0]; return v && v.elapsedSec >= 200; }, key, 8000);
  await sleep(350);
  G = await groove();
  rNow = G.recs[todayKey];
  check(G.recCount === 1 && Object.keys(G.recs)[0] === todayKey && rNow.done === false && rNow.elapsedSec >= 200 && rNow.elapsedSec <= 203 && rNow.sec === rNow.elapsedSec, tag + ' 200초 일시정지 → 같은 기록에 PATCH(elapsedSec≈200 · done:false) · 새 POST 0 (' + rNow.elapsedSec + '초)');
  check(G.undoneRows === 1 && G.undoneText.indexOf('03:20 · 미달') >= 0 && G.undoneDur === '3분 20초', tag + ' 미완료 행 표시 = "' + G.undoneText + '" · ' + G.undoneDur);
  if (doShots) await shot('prayer_undone_1225_102_390.png');
  /* 계속 → 같은 기록 PATCH (POST 0) */
  const postsBeforeResume = postCount(G.writes, key, '2026-12-23');
  await page.click('#prStartBtn');
  await sleep(650);
  G = await groove();
  check(postCount(G.writes, key, '2026-12-23') === postsBeforeResume && G.recCount === 1 && G.raw.recKey === todayKey && G.raw.running === true, tag + ' 계속 클릭 — 중복 POST 0 · 같은 recKey 기록 이어서 PATCH');
  /* 600초 도달 → 같은 기록에 done:true PATCH */
  await page.evaluate(() => { const raw = JSON.parse(localStorage.getItem('together_timer_' + TG.auth.me().key)); window.__fakeNow = raw.startedAt + 401000; });   /* 일시정지 누적 200초 + 401초 = 601초 */
  await wait((k) => { const r = window.__getPath('together_mission_prayer/' + k + '/' + TG.today()) || {}; const v = Object.values(r)[0]; return v && v.done === true && v.sec >= 600; }, key, 10000);
  await sleep(500);
  G = await groove();
  rNow = G.recs[todayKey];
  const runWrites = G.writes.filter((x) => x.p === 'together_mission_prayer/' + key + '/2026-12-23/' + todayKey && x.m === 'PATCH');
  const cpl = runWrites.filter((x) => x.body && x.body.done === true).pop();
  check(G.recCount === 1 && Object.keys(G.recs)[0] === todayKey && rNow.done === true && rNow.sec >= 600 && rNow.sec <= 603 && rNow.elapsedSec === rNow.sec && rNow.late === false && rNow.completedAt > 0, tag + ' 600초 도달 → 기존 기록이 done:true·600초 이상으로 완료 전환 (' + rNow.sec + '초)');
  check(postCount(G.writes, key, '2026-12-23') === 1, tag + ' 600초 완료에서 새 키 POST 0 (즉시 저장 1건뿐)');
  check(!!cpl && Object.keys(cpl.body).sort().join(',') === 'completedAt,done,elapsedSec,late,sec' && cpl.body.done === true && cpl.body.sec === cpl.body.elapsedSec, tag + ' 완료 PATCH 본문 = { done, completedAt, late, sec, elapsedSec } (' + (cpl ? JSON.stringify(cpl.body) : '-') + ')');
  check(G.doneBadge && G.rows === 1 && G.undoneRows === 0 && G.todayTitle.indexOf('오늘 완료 1회') >= 0 && G.yearCount === '1회', tag + ' 완료 후 UI — 배지·완료 행 1줄·오늘 완료 1회·연간 1회 (' + G.todayTitle + ')');
  if (doShots) await shot('prayer_done_1225_102_390.png');
  /* 12분까지 계속 → 같은 기록 720초 동기화 · done 보존 */
  await page.evaluate(() => { const raw = JSON.parse(localStorage.getItem('together_timer_' + TG.auth.me().key)); window.__fakeNow = raw.startedAt + 725000; });
  await wait((k) => { const r = window.__getPath('together_mission_prayer/' + k + '/' + TG.today()) || {}; const v = Object.values(r)[0]; return v && v.elapsedSec >= 720; }, key, 10000);
  await sleep(350);
  G = await groove();
  rNow = G.recs[todayKey];
  check(G.recCount === 1 && rNow.done === true && rNow.elapsedSec >= 720 && rNow.sec === rNow.elapsedSec && G.raw.autoSaved === true, tag + ' 10분 초과 720초 — 같은 기록에 elapsedSec 동기화 · done 유지 · autoSaved true (' + rNow.elapsedSec + '초)');
  await page.click('#prPauseBtn');
  await sleep(500);
  G = await groove();
  check(G.recCount === 1 && G.raw.running === false, tag + ' 일시정지 후에도 기록 1건 · running false');

  /* ---------- 3) 오프라인: 시작 → 10분 완료 → 온라인 복귀 자동 업로드 정확히 1건 ---------- */
  await page.evaluate(async () => {
    window.__day = '2027-01-02';
    window.__fakeNow = new Date(2027, 0, 2, 9, 0, 0).getTime();
    window.__online = false;
    TG.today = () => window.__day;
    TG.missions._completeFailAt = 0; TG.missions._lastQueueTickAt = 0; TG.missions._prevDayFinalized = {};
    TG.missions.prResetDo();
    TG.missions.renderSheetBody();
    await new Promise(r => setTimeout(r, 250));
  });
  await sleep(350);
  G = await groove();
  const wOff0 = G.writes.length;
  await page.click('#prStartBtn');
  await wait((k) => Object.keys(JSON.parse(localStorage.getItem(TG.missions.QUEUE_KEY_PREFIX + k) || '{}')).length === 1, key, 8000);
  await sleep(400);
  G = await groove();
  const qids = Object.keys(G.q);
  const q0 = G.q[qids[0]];
  check(Object.keys(G.recs).length === 0 && prayerWrites(G.writes.slice(wOff0), key, '2027-01-02').length === 0, tag + ' 오프라인 시작 — 서버 기록·요청 0건');
  check(qids.length === 1 && q0.clientId === qids[0] && q0.date === '2027-01-02' && q0.sec === 0 && q0.elapsedSec === 0 && q0.startedAt > 0 && q0.completedAt === 0 && q0.done === false && q0.late === false && q0.recKey === '', tag + ' 오프라인 대기 큐 1항목 — clientId·date·sec·elapsedSec·startedAt·completedAt·done·late·recKey');
  check(G.note && G.note.shown && G.note.text.indexOf('오프라인 저장 대기') >= 0, tag + ' UI 「오프라인 저장 대기」 안내 (' + (G.note ? G.note.text : '-') + ')');
  check(G.undoneRows === 1 && G.undoneText.indexOf('진행 중') >= 0 && G.liveHm.indexOf('진행 중') >= 0, tag + ' 오프라인 진행 중 행 표시 — "' + G.undoneText + '"');
  check(!G.docOverflow && G.sheet && G.sheet.sw <= G.sheet.cw + 1, tag + ' 오프라인 대기 화면 가로 넘침 0');
  /* 200초 경과 · 일시정지(오프라인) → 같은 큐 항목 덮어쓰기 */
  await page.evaluate(() => { window.__fakeNow += 200000; });
  await sleep(650);
  await page.click('#prPauseBtn');
  await sleep(600);
  G = await groove();
  let q1 = Object.values(G.q);
  check(Object.keys(G.q).length === 1 && q1[0].clientId === q0.clientId && q1[0].done === false && q1[0].elapsedSec >= 200 && q1[0].elapsedSec <= 204, tag + ' 오프라인 200초 일시정지 — 같은 큐 항목 갱신(중복 항목 0 · ' + q1[0].elapsedSec + '초)');
  check(Object.keys(G.recs).length === 0 && prayerWrites(G.writes.slice(wOff0), key, '2027-01-02').length === 0, tag + ' 오프라인 일시정지까지 서버 기록·요청 0');
  /* 다시 시작 → 10분 도달(오프라인) */
  await page.click('#prStartBtn');
  await sleep(600);
  await page.evaluate(() => { const raw = JSON.parse(localStorage.getItem('together_timer_' + TG.auth.me().key)); window.__fakeNow = raw.startedAt + 600000 + 2000; });
  await wait((k) => { const q = JSON.parse(localStorage.getItem(TG.missions.QUEUE_KEY_PREFIX + k) || '{}'); const v = Object.values(q)[0]; return v && v.done === true; }, key, 10000);
  await sleep(400);
  G = await groove();
  q1 = Object.values(G.q);
  check(Object.keys(G.q).length === 1 && q1[0].clientId === q0.clientId && q1[0].done === true && q1[0].completedAt > 0 && q1[0].sec >= 600 && q1[0].elapsedSec >= 600, tag + ' 오프라인 10분 도달 — 같은 큐 항목 done:true·completedAt·' + q1[0].sec + '초');
  check(Object.keys(G.recs).length === 0 && prayerWrites(G.writes.slice(wOff0), key, '2027-01-02').length === 0 && G.raw.autoSaved === false, tag + ' 오프라인 완료 — 서버 기록 0 · autoSaved false (서버 성공 전)');
  check(G.todayTitle.indexOf('오늘 완료 1회') >= 0 && G.rows === 1 && G.undoneRows === 0 && G.yearCount === '1회', tag + ' 오프라인 완료 직후에도 화면에 완료 기록·연간 1회 반영 (' + G.todayTitle + ' / ' + G.yearCount + ')');
  if (doShots) await shot('prayer_offline_done_1225_102_390.png');
  /* 온라인 복귀 → 자동 업로드 정확히 1건 */
  await page.evaluate(() => { window.__online = true; TG.missions._completeFailAt = 0; window.dispatchEvent(new Event('online')); });
  await wait((k) => { const r = window.__getPath('together_mission_prayer/' + k + '/2027-01-02') || {}; const v = Object.values(r)[0]; return v && v.done === true; }, key, 10000);
  await sleep(700);
  G = await groove();
  const day2 = G.recs, day2k = Object.keys(day2);
  check(day2k.length === 1 && day2[day2k[0]].done === true && day2[day2k[0]].sec >= 600 && day2[day2k[0]].clientId === q0.clientId && day2k[0].indexOf('tmpq_') !== 0, tag + ' 온라인 복귀 → 서버에 완료 기록 정확히 1건 (같은 clientId · tmp 키 없음)');
  check(postCount(G.writes, key, '2027-01-02') === 1 && prayerWrites(G.writes.slice(wOff0), key, '2027-01-02').filter((x) => x.m === 'POST').length === 1, tag + ' 온라인 복귀 자동 업로드 POST 정확히 1회 (중복 0)');
  check(Object.keys(G.q).length === 0 && Object.keys(JSON.parse(await page.evaluate((k) => localStorage.getItem(TG.missions.QUEUE_KEY_PREFIX + k) || '{}', key))).length === 0, tag + ' 업로드 성공 후 대기 큐 비움');
  check(G.raw && G.raw.recKey === day2k[0] && G.raw.autoSaved === true && G.rows === 1 && G.undoneRows === 0 && G.todayTitle.indexOf('오늘 완료 1회') >= 0 && G.yearCount === '1회', tag + ' 업로드 후 상태 — recKey 실제 키 · autoSaved true · 완료 행 1줄 · 오늘 완료 1회 (' + G.todayTitle + ')');
  check(!G.note || !G.note.shown, tag + ' 동기화 후 오프라인 대기 안내 숨김');
  /* 한 번 더 online 이벤트 → 중복 POST 0 */
  const postsAfterSync = postCount(G.writes, key, '2027-01-02');
  await page.evaluate(() => { window.dispatchEvent(new Event('online')); });
  await sleep(900);
  G = await groove();
  check(postCount(G.writes, key, '2027-01-02') === postsAfterSync && G.recCount === 1, tag + ' 다시 online 이벤트가 와도 중복 POST 0 · 기록 1건');
  check(!G.docOverflow && G.sheet && G.sheet.sw <= G.sheet.cw + 1, tag + ' 동기화 후 화면 가로 넘침 0');

  /* ---------- 4) 안전 점검 — mock 만 사용 · 실제 Firebase 0 · 콘솔 에러 0 ---------- */
  const final = await page.evaluate((k) => ({
    allWrites: window.__writes.map((x) => x.m + ' ' + x.p),
    prayerDays: Object.keys((window.__getPath('together_mission_prayer/' + k) || {}))
  }), key);
  check(final.allWrites.every((p) => /^[A-Z]+ together_/.test(p)), tag + ' mock DB만 사용(together_*) (' + final.allWrites.length + '건)');
  check(final.prayerDays.indexOf('2026-12-23') >= 0 && final.prayerDays.indexOf('2027-01-02') >= 0, tag + ' 온라인(12/23)·오프라인 복귀(1/2) 두 날짜 기록 모두 mock DB 에 존재 (' + final.prayerDays.join(', ') + ')');
  check(externalReqs.length === 0, tag + ' 실제 Firebase 요청 0 (' + externalReqs.length + ')');
  check(errs.length === 0, tag + ' 콘솔 에러 0 (' + errs.join(' | ') + ')');
  results.errors.push(...errs.map((e) => tag + ': ' + e));
  results.viewports[tag] = { key: key, final: final };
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
  console.log('\n=== 1225-102 기도 즉시 저장·오프라인 대기 큐 브라우저 검증: ' + passed + ' 통과, ' + failed + ' 실패 · 콘솔에러 ' + results.errors.length + ' · 스크린샷 ' + results.shots.length + '장 ===');
  process.exit(failed || results.errors.length ? 1 : 0);
})().catch((e) => { console.error('브라우저 테스트 예외:', e); fs.writeFileSync(REPORT, JSON.stringify(Object.assign({ error: String((e && e.stack) || e) }, results), null, 2)); process.exit(1); });
