// 1225-101 브라우저 검증 — 동행부(TOGETHER): 맥체인 매년 반복 · 1독 기간 설정 폐지(항상 연도별 집계)
//  viewport: 390×844 · 360×640 · 로컬 mock DB만 사용(실제 Firebase 요청 0)
//  - 운영 DB 와 같은 together_mission_config/mcheynePeriod = {start:'2027-01-01', end:'2027-12-31'} 를 mock 에 넣어두고도
//    ① 2027-01-01 → Day 1(창세기 1 / 마태복음 1 / 에스라 1 / 사도행전 1) + 도넛 새 1독 0.0% (0 / 1,189장 · 0 / 365일)
//    ② 2026-12-31 로 이동 → 2026년 체크 기록(4본문 ✓ + 오늘의 성경 ✓) 그대로 보임(지난 날짜 읽기만 잠김)
//    ③ 2028-01-01·2027-12-31·2026-01-01 모두 매년 반복(중간 시작 mcheynePeriod 도 무시)
//    ④ 미션 설정 화면에 1독 기간 설정 카드(#mcPeriodCard) 없음 · DB mcheynePeriod 키는 그대로
//  - 가로 넘침 0 · 콘솔 에러 0 · 실제 Firebase 요청 0
//  스크린샷: mc_day1_2027_1225_101_390.png · mc_past_2026_1225_101_390.png
// usage: node test/browser_1225_101.js
const fs = require('fs');
const path = require('path');
const http = require('http');
const puppeteer = require('/workspace/uilab/node_modules/puppeteer');

const ROOT = path.join(__dirname, '..');
const OUT = path.join(__dirname, 'shots');
const REPORT = path.join(__dirname, 'mcheyne_yearly_1225_101_report.json');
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
  const wait = (fn, arg, timeout) => page.waitForFunction(fn, { timeout: timeout || 8000 }, arg);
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
  const readSheet = () => page.evaluate(() => {
    const norm = (s) => String(s || '').replace(/\s+/g, ' ').trim();
    const rows = Array.from(document.querySelectorAll('#sheetBody .mc-read-row')).map((r) => ({
      idx: r.getAttribute('data-idx'),
      label: norm((r.querySelector('.mc-full') || {}).textContent),
      done: r.classList.contains('done'),
      locked: r.classList.contains('past-locked') || r.classList.contains('locked'),
      chk: norm((r.querySelector('.mc-chk') || {}).textContent),
      onclick: (r.querySelector('.mc-row-toggle') || {}).getAttribute ? r.querySelector('.mc-row-toggle').getAttribute('onclick') : ''
    }));
    const tb = document.getElementById('mcTodayBibleRow');
    const sb = document.querySelector('#missionSheet .sheet-body');
    return {
      date: document.getElementById('mcDateInput') ? document.getElementById('mcDateInput').value : '',
      rows,
      rowLabels: rows.map((r) => r.label),
      rowDone: rows.map((r) => (r.done ? '1' : '0')).join(''),
      rowLocked: rows.filter((r) => r.locked).length,
      todayBible: tb ? { done: tb.classList.contains('done'), text: norm((tb.querySelector('.mc-full') || {}).textContent), lock: tb.classList.contains('mc-tb-past') } : null,
      donut: {
        pct: (document.getElementById('mcDonutPct') || {}).textContent || '',
        read: (document.getElementById('mcDonutRead') || {}).textContent || '',
        days: (document.getElementById('mcDonutDays') || {}).textContent || ''
      },
      foot: norm((document.querySelector('#sheetBody .foot-note') || {}).textContent),
      pastNote: !!(document.getElementById('mcLateNote')),
      empty: !!document.querySelector('#sheetBody .empty'),
      bodyText: norm((document.getElementById('sheetBody') || {}).textContent).slice(0, 400),
      sheet: sb ? { sw: sb.scrollWidth, cw: sb.clientWidth, top: sb.scrollTop } : null,
      docOverflow: document.documentElement.scrollWidth > window.innerWidth + 1 || document.body.scrollWidth > window.innerWidth + 1
    };
  });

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
  check(ver === '1225-101', tag + ' 앱 버전 1225-101 (' + ver + ')');

  /* ---------- 1) mock DB 시드 — 운영과 같은 mcheynePeriod + 2026년 과거 기록 ---------- */
  const seeded = await page.evaluate(async () => {
    TG.today = () => '2027-01-01';
    const me = TG.auth.me();
    await TG.db.set('together_mission_config/mcheynePeriod', { start: '2027-01-01', end: '2027-12-31' });
    await TG.db.set('together_mission_mcheyne/' + me.key + '/2026-12-30', { 0: true, 1: true });
    await TG.db.set('together_mission_mcheyne/' + me.key + '/2026-12-31', { 0: true, 1: true, 2: true, 3: true });
    await TG.db.set('together_mission_mcheyne/' + me.key + '/_todayBible/2026-12-31', { done: true, completedAt: 1798700000000, late: false });
    await new Promise(r => setTimeout(r, 250));
    const M = TG.missions;
    return {
      key: me.key,
      dayIndex: { '2026-01-01': M.dayIndex('2026-01-01'), '2027-01-01': M.dayIndex('2027-01-01'), '2028-01-01': M.dayIndex('2028-01-01'), '2026-12-31': M.dayIndex('2026-12-31'), '2027-12-31': M.dayIndex('2027-12-31'), '2028-12-31': M.dayIndex('2028-12-31'), '2028-02-29': M.dayIndex('2028-02-29') === undefined ? 'undef' : M.dayIndex('2028-02-29') },
      refs2027: M.refsOf('2027-01-01'), refs2026: M.refsOf('2026-01-01'), refs2028: M.refsOf('2028-01-01'), refs2026e: M.refsOf('2026-12-31'), refs2027e: M.refsOf('2027-12-31'),
      range2026: (() => { const p = TG.today; TG.today = () => '2026-12-31'; const r = M.activeRange(); TG.today = p; return r; })(),
      range2027: M.activeRange(),
      stats2026: (() => { const p = TG.today; TG.today = () => '2026-12-31'; const b = M.bibleStats(me.key); const pr = M.mcProgress(me.key); TG.today = p; return { read: b.read, daysDone: b.daysDone, pctText: b.pctText, progDone: pr.done, progReadings: pr.readings }; })(),
      stats2027: (() => { const b = M.bibleStats(me.key); const pr = M.mcProgress(me.key); return { read: b.read, daysDone: b.daysDone, pctText: b.pctText, progDone: pr.done, progReadings: pr.readings }; })()
    };
  });
  results.viewports[tag] = { seeded };
  check(seeded.dayIndex['2026-01-01'] === 0 && seeded.dayIndex['2027-01-01'] === 0 && seeded.dayIndex['2028-01-01'] === 0, tag + ' 2026·2027·2028-01-01 모두 Day 1 (' + JSON.stringify(seeded.dayIndex) + ')');
  check(seeded.dayIndex['2026-12-31'] === 364 && seeded.dayIndex['2027-12-31'] === 364 && seeded.dayIndex['2028-12-31'] === 364, tag + ' 2026·2027·2028-12-31 모두 Day 365');
  check(seeded.dayIndex['2028-02-29'] === 'undef', tag + ' 2/29만 읽기표 없음');
  check(JSON.stringify(seeded.refs2027) === JSON.stringify(['창세기 1', '마태복음 1', '에스라 1', '사도행전 1']) && JSON.stringify(seeded.refs2026) === JSON.stringify(seeded.refs2027) && JSON.stringify(seeded.refs2028) === JSON.stringify(seeded.refs2027), tag + ' 2026·2027·2028-01-01 Day 1 = 창세기 1/마태복음 1/에스라 1/사도행전 1 (' + seeded.refs2027.join(', ') + ')');
  check(JSON.stringify(seeded.refs2026e) === JSON.stringify(['역대하 36', '요한계시록 22', '말라기 4', '요한복음 21']) && JSON.stringify(seeded.refs2027e) === JSON.stringify(seeded.refs2026e), tag + ' 12-31 Day 365 = 역대하 36/요한계시록 22/말라기 4/요한복음 21');
  check(seeded.range2026.start === '2026-01-01' && seeded.range2026.end === '2026-12-31' && seeded.range2026.year === '2026', tag + ' 2026-12-31 기준 그래프 범위 = 2026년 (' + JSON.stringify(seeded.range2026) + ')');
  check(seeded.range2027.start === '2027-01-01' && seeded.range2027.end === '2027-12-31' && seeded.range2027.year === '2027', tag + ' 2027-01-01 기준 그래프 범위 = 2027년 (mcheynePeriod 무시)');
  check(seeded.stats2026.daysDone === 1 && seeded.stats2026.read > 0 && seeded.stats2026.progDone === 1 && seeded.stats2026.progReadings > 0, tag + ' 2026-12-31 기준 2026년 1독 집계 — 읽음 ' + seeded.stats2026.read + '장 · 완료 1일');
  check(seeded.stats2027.read === 0 && seeded.stats2027.daysDone === 0 && seeded.stats2027.pctText === '0.0%' && seeded.stats2027.progDone === 0 && seeded.stats2027.progReadings === 0, tag + ' 2027-01-01 기준 새 1독 — 0.0% · 0장 · 0일');

  /* ---------- 2) 미션 › 성경읽기 시트 — 2027-01-01 새 1독 Day 1 ---------- */
  await page.click('.bnav-btn[data-tab="mission"]');
  await page.waitForSelector('#mcheyneCard', { visible: true, timeout: 6000 });
  await sleep(250);
  await page.click('#mcheyneCard');
  await page.waitForSelector('#mcDateInput', { visible: true, timeout: 6000 });
  await sleep(400);
  let S = await readSheet();
  results.viewports[tag].day1_2027 = S;
  check(S.date === '2027-01-01' && S.rowLabels.join('|') === '창세기 1장|마태복음 1장|에스라 1장|사도행전 1장', tag + ' 2027-01-01 맥체인 본문 정상 표시 — ' + S.rowLabels.join(' · '));
  check(S.rowDone === '0000' && !S.empty, tag + ' 2027-01-01 은 새 1독 미체크 상태 (빈 목록 아님)');
  check(S.donut.pct === '0.0%' && S.donut.read === '0 / 1,189장' && S.donut.days === '0 / 365일', tag + ' 2027-01-01 도넛 = 새 1독 0.0% · 0 / 1,189장 · 0 / 365일 (' + JSON.stringify(S.donut) + ')');
  check(S.todayBible && S.todayBible.lock === false, tag + ' 2027-01-01 오늘의 성경 행도 표시 (' + (S.todayBible ? S.todayBible.text : '-') + ')');
  check(!S.docOverflow && S.sheet && S.sheet.sw <= S.sheet.cw + 1, tag + ' 2027-01-01 시트 가로 넘침 0 (시트 ' + (S.sheet ? S.sheet.sw + ' ≤ ' + S.sheet.cw : '-') + ')');
  if (doShots) {
    await page.evaluate(() => { const sb = document.querySelector('#missionSheet .sheet-body'); if (sb) sb.scrollTop = 0; });
    await sleep(250);
    await shot('mc_day1_2027_1225_101_390.png');
  }

  /* 2027-01-02 → Day 2 */
  await page.evaluate(async () => { TG.missions.setMcDate('2027-01-02'); await new Promise(r => setTimeout(r, 200)); });
  await sleep(300);
  S = await readSheet();
  check(S.date === '2027-01-02' && S.rowLabels[0] !== '창세기 1장' && S.rowLabels.length === 4, tag + ' 2027-01-02 = Day 2 본문 (' + S.rowLabels.join(' · ') + ')');

  /* ---------- 3) 2026-12-31 과거 기록 그대로 유지 ---------- */
  await page.evaluate(async () => { TG.missions.setMcDate('2026-12-31'); await new Promise(r => setTimeout(r, 200)); });
  await sleep(350);
  S = await readSheet();
  results.viewports[tag].past_2026 = S;
  check(S.date === '2026-12-31' && S.rowLabels.join('|') === '역대하 36장|요한계시록 22장|말라기 4장|요한복음 21장', tag + ' 2026-12-31 맥체인 본문 그대로 — ' + S.rowLabels.join(' · '));
  check(S.rowDone === '1111' && S.rows.every((r) => r.chk === '✓'), tag + ' 2026-12-31 과거 체크 상태 그대로 유지 — 4본문 모두 ✓ (' + S.rowDone + ')');
  check(S.todayBible && S.todayBible.done === true, tag + ' 2026-12-31 오늘의 성경 체크도 그대로 유지');
  check(S.foot.indexOf('5/5') >= 0, tag + ' 2026-12-31 이 날 5/5 본문 — 맥체인 4 + 오늘의 성경 1 모두 ✓ (' + S.foot.slice(0, 44) + ')');
  check(S.rowLocked === 4 && S.pastNote && S.rows.every((r) => String(r.onclick).indexOf('openFromMcheyne') >= 0), tag + ' 2026-12-31 지난 날짜 — 말씀 읽기만 가능·체크 잠김 유지(1225-96)');
  check(S.donut.pct === '0.0%' && S.donut.read === '0 / 1,189장', tag + ' 2027-01-01 시점 도넛은 2027년 기록만 집계(2026 기록은 섞이지 않음)');
  check(!S.docOverflow && S.sheet && S.sheet.sw <= S.sheet.cw + 1, tag + ' 2026-12-31 시트 가로 넘침 0');
  if (doShots) {
    await page.evaluate(() => { const sb = document.querySelector('#missionSheet .sheet-body'); if (sb) sb.scrollTop = 0; });
    await sleep(250);
    await shot('mc_past_2026_1225_101_390.png');
  }

  /* 2026-12-30 은 부분 체크(1·2번)만 */
  await page.evaluate(async () => { TG.missions.setMcDate('2026-12-30'); await new Promise(r => setTimeout(r, 200)); });
  await sleep(300);
  S = await readSheet();
  check(S.date === '2026-12-30' && S.rowDone === '1100' && S.foot.indexOf('2/5') >= 0, tag + ' 2026-12-30 부분 체크 그대로(1·2번 ✓ · 2/5) (' + S.rowDone + ')');

  /* ---------- 4) 2026-12-31 로 돌아가 오늘을 2026-12-31 로 바꾸면 2026년 그래프 ---------- */
  const stats2026 = await page.evaluate(async () => {
    TG.today = () => '2026-12-31';
    TG.missions.mcDate = '2026-12-31'; TG.missions.mcMonth = '2026-12';
    TG.missions.renderSheetBody();
    await new Promise(r => setTimeout(r, 250));
    const b = TG.missions.bibleStats(TG.auth.me().key);
    return { read: b.read, daysDone: b.daysDone, pctText: b.pctText, pct: document.getElementById('mcDonutPct').textContent, readTxt: document.getElementById('mcDonutRead').textContent, daysTxt: document.getElementById('mcDonutDays').textContent };
  });
  await sleep(250);
  S = await readSheet();
  results.viewports[tag].day365_2026 = { stats2026, donut: S.donut, rowDone: S.rowDone };
  check(S.date === '2026-12-31' && S.rowDone === '1111' && !S.pastNote, tag + ' 오늘이 2026-12-31 이면 같은 날짜가 오늘 — 체크 상태 4본문 ✓ 유지');
  check(stats2026.read > 0 && stats2026.daysDone === 1 && stats2026.pct === stats2026.pctText && stats2026.pct !== '0.0%', tag + ' 2026-12-31 기준 도넛 = 2026년 1독 집계 ' + stats2026.pct + ' · ' + stats2026.readTxt + ' · ' + stats2026.daysTxt);
  check(S.donut.read === stats2026.readTxt && S.donut.days === '1 / 365일', tag + ' 2026-12-31 화면 도넛에도 2026년 집계 반영 (' + S.donut.pct + ' · ' + S.donut.read + ' · ' + S.donut.days + ')');

  /* ---------- 5) 2028-01-01 → 다시 Day 1 · 새 1독 0.0% ---------- */
  const r2028 = await page.evaluate(async () => {
    TG.today = () => '2028-01-01';
    TG.missions.mcDate = '2028-01-01'; TG.missions.mcMonth = '2028-01';
    TG.missions.renderSheetBody();
    await new Promise(r => setTimeout(r, 250));
    return { range: TG.missions.activeRange() };
  });
  await sleep(250);
  S = await readSheet();
  check(r2028.range.start === '2028-01-01' && r2028.range.end === '2028-12-31', tag + ' 2028-01-01 그래프 범위 = 2028년');
  check(S.date === '2028-01-01' && S.rowLabels.join('|') === '창세기 1장|마태복음 1장|에스라 1장|사도행전 1장', tag + ' 2028-01-01 도 Day 1 본문 정상 표시');
  check(S.donut.pct === '0.0%' && S.donut.read === '0 / 1,189장' && S.donut.days === '0 / 365일', tag + ' 2028-01-01 도넛 새 1독 0.0% (해마다 자동 새 1독)');

  /* 2027-12-31 → Day 365 */
  await page.evaluate(async () => { TG.today = () => '2028-01-01'; TG.missions.setMcDate('2027-12-31'); await new Promise(r => setTimeout(r, 200)); });
  await sleep(300);
  S = await readSheet();
  check(S.date === '2027-12-31' && S.rowLabels.join('|') === '역대하 36장|요한계시록 22장|말라기 4장|요한복음 21장' && S.rowLocked === 4, tag + ' 2027-12-31 = Day 365 본문 (' + S.rowLabels.join(' · ') + ')');

  /* ---------- 6) 중간 시작 mcheynePeriod 도 본문·그래프에 영향 없음 ---------- */
  const mid = await page.evaluate(async () => {
    const M = TG.missions;
    TG.today = () => '2027-01-01';
    const before = { refs0301: M.refsOf('2026-03-01'), idx0301: M.dayIndex('2026-03-01'), idx20270301: M.dayIndex('2027-03-01') };
    await TG.db.set('together_mission_config/mcheynePeriod', { start: '2026-03-01', end: '2027-02-28' });
    await new Promise(r => setTimeout(r, 200));
    const after = { refs0301: M.refsOf('2026-03-01'), idx0301: M.dayIndex('2026-03-01'), idx20270301: M.dayIndex('2027-03-01'), idx0101: M.dayIndex('2027-01-01'), range: M.activeRange() };
    await TG.db.set('together_mission_config/mcheynePeriod', { start: '2027-01-01', end: '2027-12-31' });
    await new Promise(r => setTimeout(r, 200));
    return { before, after };
  });
  check(mid.after.refs0301.join('|') === mid.before.refs0301.join('|') && mid.after.idx0301 === mid.before.idx0301 && mid.after.idx0301 === 59 && mid.after.idx20270301 === 59, tag + ' mcheynePeriod 가 3/1 시작이어도 2026·2027-03-01 = 60일차 그대로 (' + mid.after.refs0301.join(', ') + ')');
  check(mid.after.idx0101 === 0 && mid.after.range.start === '2027-01-01' && mid.after.range.end === '2027-12-31', tag + ' 중간 시작 mcheynePeriod 도 1/1 = Day 1 · 그래프 범위는 그 해 유지');

  /* ---------- 7) 미션 설정 화면에 1독 기간 설정 카드 없음 · 나머지 카드 정상 ---------- */
  const cfg = await page.evaluate(async () => {
    TG.today = () => '2027-01-01';
    TG.missions.closeMission(true);
    TG.missions.setView('config');
    await new Promise(r => setTimeout(r, 250));
    const page = document.querySelector('.mission-page');
    const txt = page ? page.textContent.replace(/\s+/g, ' ') : '';
    return {
      mv: page ? page.getAttribute('data-mv') : '',
      hasCard: !!document.getElementById('mcPeriodCard'),
      hasStart: !!document.getElementById('mcPeriodStart'),
      hasSave: !!document.getElementById('mcPeriodSaveBtn'),
      hasText: txt.indexOf('1독 기간 설정') >= 0,
      hasAcct: txt.indexOf('정산 입금 계좌') >= 0,
      hasPart: txt.indexOf('미션 참여자') >= 0 || txt.indexOf('참여자') >= 0,
      dbPeriod: window.__getPath('together_mission_config/mcheynePeriod'),
      docOverflow: document.documentElement.scrollWidth > window.innerWidth + 1 || document.body.scrollWidth > window.innerWidth + 1,
      pageSw: page ? page.scrollWidth : 0, iw: window.innerWidth
    };
  });
  results.viewports[tag].config = cfg;
  check(cfg.mv === 'config' && !cfg.hasCard && !cfg.hasStart && !cfg.hasSave && !cfg.hasText, tag + ' 미션 설정 화면에 1독 기간 설정 카드·입력·버튼·문구 없음');
  check(cfg.hasAcct && cfg.hasPart, tag + ' 미션 설정의 정산 입금 계좌·참여자 카드는 그대로');
  check(cfg.dbPeriod && cfg.dbPeriod.start === '2027-01-01' && cfg.dbPeriod.end === '2027-12-31', tag + ' DB together_mission_config/mcheynePeriod 키는 삭제되지 않고 그대로 (' + JSON.stringify(cfg.dbPeriod) + ')');
  check(!cfg.docOverflow && cfg.pageSw <= cfg.iw + 1, tag + ' 미션 설정 화면 가로 넘침 0');

  /* ---------- 8) DB 과거 기록 보존 · mock 만 사용 · 콘솔 에러 0 · 실제 Firebase 요청 0 ---------- */
  const dbNow = await page.evaluate((key) => ({
    d30: window.__getPath('together_mission_mcheyne/' + key + '/2026-12-30'),
    d31: window.__getPath('together_mission_mcheyne/' + key + '/2026-12-31'),
    tb31: window.__getPath('together_mission_mcheyne/' + key + '/_todayBible/2026-12-31'),
    writes: window.__writes.map((x) => x.m + ' ' + x.p),
    cfgWrites: window.__writes.filter((x) => x.p.indexOf('together_mission_config') === 0).map((x) => x.m + ' ' + x.p)
  }), seeded.key);
  check(dbNow.d30 && dbNow.d30[0] === true && dbNow.d30[1] === true && dbNow.d31 && [0, 1, 2, 3].every((i) => dbNow.d31[i] === true) && dbNow.tb31 && dbNow.tb31.done === true, tag + ' 2026년 과거 기록(mcheyne·오늘의 성경) mock DB 에 그대로 보존');
  check(dbNow.writes.every((p) => /^[A-Z]+ together_/.test(p)), tag + ' mock DB만 사용(together_*) (' + dbNow.writes.length + '건)');
  check(externalReqs.length === 0, tag + ' 실제 Firebase 요청 0 (' + externalReqs.length + ')');
  check(errs.length === 0, tag + ' 콘솔 에러 0 (' + errs.join(' | ') + ')');
  results.errors.push(...errs.map((e) => tag + ': ' + e));
  results.viewports[tag].final = { writes: dbNow.writes.length, cfgWrites: dbNow.cfgWrites };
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
  console.log('\n=== 1225-101 맥체인 매년 반복·1독 기간 폐지 브라우저 검증: ' + passed + ' 통과, ' + failed + ' 실패 · 콘솔에러 ' + results.errors.length + ' · 스크린샷 ' + results.shots.length + '장 ===');
  process.exit(failed || results.errors.length ? 1 : 0);
})().catch((e) => { console.error('브라우저 테스트 예외:', e); fs.writeFileSync(REPORT, JSON.stringify(Object.assign({ error: String((e && e.stack) || e) }, results), null, 2)); process.exit(1); });
