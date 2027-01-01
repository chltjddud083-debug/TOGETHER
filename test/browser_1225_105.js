// 1225-105 브라우저 검증 — 동행부(TOGETHER): 성경읽기 원형 그래프·요약을 선택한 날짜의 연도 기준으로 표시
//  viewport: 390×844 · 360×640 · 로컬 mock DB만 사용(실제 Firebase 요청 0)
//  - 운영과 같은 mcheynePeriod(2027-01-01~12-31) + 2026년 기록을 mock 에 넣고 오늘=2027-01-01 로 고정
//    ① 2027-01-01 → 📖 2027년 성경 1독 달성률 · 0.0% · 0 / 1,189장 · 0 / 365일 · 하단 2027년 전체 진도 0일
//    ② ◀ / 날짜 입력으로 2026-12-31 → 📖 2026년 성경 1독 달성률 · 2026년 기록 반영(읽은 장수·1 / 365일) · 하단 2026년 전체 진도 1일
//    ③ ▶ / 날짜 입력 / 오늘 버튼으로 2027-01-01 → 즉시 2027년 그래프로 복귀
//    ④ 2028-01-01 → 📖 2028년 성경 1독 달성률 0.0% · 오늘 버튼 → 2027년
//    ⑤ year 생략 API(홈·요약 등)는 오늘(2027) 연도 유지
//  - 가로 넘침 0 · 콘솔 에러 0 · 실제 Firebase 요청 0
//  스크린샷: mc_year_2026_1225_105_390.png · mc_year_2027_1225_105_390.png
// usage: node test/browser_1225_105.js
const fs = require('fs');
const path = require('path');
const http = require('http');
const puppeteer = require('/workspace/uilab/node_modules/puppeteer');

const ROOT = path.join(__dirname, '..');
const OUT = path.join(__dirname, 'shots');
const REPORT = path.join(__dirname, 'bible_year_graph_1225_105_report.json');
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
      locked: r.classList.contains('past-locked') || r.classList.contains('locked')
    }));
    const sb = document.querySelector('#missionSheet .sheet-body');
    const foot = Array.from(document.querySelectorAll('#sheetBody .foot-note')).map((e) => norm(e.textContent)).find((t) => t.indexOf('전체 진도') >= 0) || '';
    return {
      date: document.getElementById('mcDateInput') ? document.getElementById('mcDateInput').value : '',
      rows,
      rowLabels: rows.map((r) => r.label),
      rowDone: rows.map((r) => (r.done ? '1' : '0')).join(''),
      rowLocked: rows.filter((r) => r.locked).length,
      title: norm((document.getElementById('mcDonutTitle') || {}).textContent),
      aria: (document.querySelector('#sheetBody .mc-donut') || {}).getAttribute ? document.querySelector('#sheetBody .mc-donut').getAttribute('aria-label') : '',
      donut: {
        pct: (document.getElementById('mcDonutPct') || {}).textContent || '',
        read: (document.getElementById('mcDonutRead') || {}).textContent || '',
        remain: (document.getElementById('mcDonutRemain') || {}).textContent || '',
        days: (document.getElementById('mcDonutDays') || {}).textContent || ''
      },
      foot,
      pastNote: !!(document.getElementById('mcLateNote')),
      buried: !!(document.getElementById('mcDonutCard')),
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
  check(ver === '1225-105', tag + ' 앱 버전 1225-105 (' + ver + ')');

  /* ---------- 1) mock DB 시드 — 오늘 2027-01-01 · 2026년 과거 기록 ---------- */
  const seeded = await page.evaluate(async () => {
    TG.today = () => '2027-01-01';
    const me = TG.auth.me();
    await TG.db.set('together_mission_config/mcheynePeriod', { start: '2027-01-01', end: '2027-12-31' });
    await TG.db.set('together_mission_mcheyne/' + me.key + '/2026-12-30', { 0: true, 1: true });
    await TG.db.set('together_mission_mcheyne/' + me.key + '/2026-12-31', { 0: true, 1: true, 2: true, 3: true });
    await TG.db.set('together_mission_mcheyne/' + me.key + '/_todayBible/2026-12-31', { done: true, completedAt: 1798700000000, late: false });
    await new Promise(r => setTimeout(r, 250));
    const M = TG.missions;
    const b26 = M.bibleStats(me.key, 2026), b27 = M.bibleStats(me.key, 2027), b27d = M.bibleStats(me.key), b27s = M.bibleStats(me.key, '2027-01-01');
    const p26 = M.mcProgress(me.key, 2026), p27 = M.mcProgress(me.key, 2027), p27d = M.mcProgress(me.key);
    const b28 = M.bibleStats(me.key, 2028);
    const tmp = (html) => { const d = document.createElement('div'); d.innerHTML = html; return { title: (d.querySelector('#mcDonutTitle') || {}).textContent || '', pct: (d.querySelector('#mcDonutPct') || {}).textContent || '', read: (d.querySelector('#mcDonutRead') || {}).textContent || '', days: (d.querySelector('#mcDonutDays') || {}).textContent || '' }; };
    return {
      key: me.key,
      ranges: {
        n2026: M.activeRange(me.key, 2026), s2026: M.activeRange(me.key, '2026'),
        d2026: M.activeRange(me.key, '2026-12-31'), def: M.activeRange(me.key), bad: M.activeRange(me.key, 'abc')
      },
      inRange: {
        a: M.inActiveRange('2026-12-31', me.key, 2026), b: M.inActiveRange('2027-01-01', me.key, 2026),
        c: M.inActiveRange('2027-01-01', me.key, '2027-01-01'), d: M.inActiveRange('2026-12-31', me.key, 2027),
        e: M.inActiveRange('2026-12-31', me.key)
      },
      b26: { year: b26.year, read: b26.read, daysDone: b26.daysDone, pctText: b26.pctText },
      b27: { year: b27.year, read: b27.read, daysDone: b27.daysDone, pctText: b27.pctText },
      b27d: { year: b27d.year, read: b27d.read, daysDone: b27d.daysDone, pctText: b27d.pctText },
      b27s: { year: b27s.year, read: b27s.read },
      b28: { year: b28.year, read: b28.read, pctText: b28.pctText },
      p26: { done: p26.done, readings: p26.readings, pct: p26.pct },
      p27: { done: p27.done, readings: p27.readings },
      p27d: { done: p27d.done, readings: p27d.readings },
      donut: { d26: tmp(M.donutHtml(me.key, 2026)), d26s: tmp(M.donutHtml(me.key, '2026-12-31')), n26: tmp(M.donutHtml(me.key, 2026)), d27: tmp(M.donutHtml(me.key, 2027)), def: tmp(M.donutHtml(me.key)) }
    };
  });
  results.viewports[tag] = { seeded };
  check(seeded.ranges.n2026.year === '2026' && seeded.ranges.n2026.start === '2026-01-01' && seeded.ranges.n2026.end === '2026-12-31', tag + ' activeRange(uk, 2026 숫자) → 2026년');
  check(seeded.ranges.s2026.year === '2026' && seeded.ranges.d2026.year === '2026' && seeded.ranges.d2026.start === '2026-01-01', tag + ' activeRange(uk, "2026" / "2026-12-31") → 2026년');
  check(seeded.ranges.def.year === '2027' && seeded.ranges.def.start === '2027-01-01' && seeded.ranges.bad.year === '2027', tag + ' activeRange(uk) 생략·잘못된 값 → 오늘(2027) 연도');
  check(seeded.inRange.a === true && seeded.inRange.b === false && seeded.inRange.c === true && seeded.inRange.d === false && seeded.inRange.e === false, tag + ' inActiveRange(ymd, uk, year) 그 해만 포함 · 생략 시 2027');
  check(seeded.b26.year === '2026' && seeded.b26.read > 0 && seeded.b26.daysDone === 1 && seeded.p26.done === 1 && seeded.p26.readings === 6, tag + ' bibleStats/mcProgress(2026) → 2026 기록만 (읽음 ' + seeded.b26.read + '장 · 완료 1일 · 본문 6)');
  check(seeded.b27.year === '2027' && seeded.b27.read === 0 && seeded.b27.daysDone === 0 && seeded.b27.pctText === '0.0%' && seeded.p27.done === 0 && seeded.p27.readings === 0, tag + ' bibleStats/mcProgress(2027) → 2027년 집계 0%');
  check(seeded.b27d.year === '2027' && seeded.b27d.read === 0 && seeded.b27d.daysDone === 0 && seeded.b27s.year === '2027' && seeded.b27s.read === 0, tag + ' year 생략 bibleStats(uk) → 오늘(2027) 연도 기준 유지');
  check(seeded.p27d.done === 0 && seeded.p27d.readings === 0 && seeded.b28.year === '2028' && seeded.b28.read === 0 && seeded.b28.pctText === '0.0%', tag + ' mcProgress 생략 → 2027 · bibleStats(2028) → 0%');
  check(seeded.donut.d26.title === '📖 2026년 성경 1독 달성률' && seeded.donut.d26.read === seeded.b26.read.toLocaleString('ko-KR') + ' / 1,189장' && seeded.donut.d26.days === '1 / 365일' && seeded.donut.d26.pct === seeded.b26.pctText, tag + ' donutHtml(uk, 2026) → 📖 2026년 … ' + seeded.donut.d26.pct + ' · ' + seeded.donut.d26.read + ' · ' + seeded.donut.d26.days);
  check(seeded.donut.d26s.title === '📖 2026년 성경 1독 달성률' && seeded.donut.d26s.read === seeded.donut.d26.read, tag + ' donutHtml(uk, "2026-12-31") → 2026년 집계');
  check(seeded.donut.d27.title === '📖 2027년 성경 1독 달성률' && seeded.donut.d27.pct === '0.0%' && seeded.donut.d27.read === '0 / 1,189장' && seeded.donut.d27.days === '0 / 365일', tag + ' donutHtml(uk, 2027) → 📖 2027년 … 0.0% · 0 / 1,189장 · 0 / 365일');
  check(seeded.donut.def.title === '📖 2027년 성경 1독 달성률' && seeded.donut.def.pct === '0.0%', tag + ' donutHtml(uk) 생략 → 오늘(2027) 연도 제목·집계');

  /* ---------- 2) 미션 › 성경읽기 시트 — 2027-01-01 ---------- */
  await page.click('.bnav-btn[data-tab="mission"]');
  await page.waitForSelector('#mcheyneCard', { visible: true, timeout: 6000 });
  await sleep(250);
  await page.click('#mcheyneCard');
  await page.waitForSelector('#mcDateInput', { visible: true, timeout: 6000 });
  await sleep(500);
  let S = await readSheet();
  results.viewports[tag].sel_2027 = S;
  check(S.date === '2027-01-01' && S.title === '📖 2027년 성경 1독 달성률', tag + ' 2027-01-01 선택 → 제목 ' + S.title);
  check(S.donut.pct === '0.0%' && S.donut.read === '0 / 1,189장' && S.donut.days === '0 / 365일', tag + ' 2027-01-01 도넛 = 2027년 0.0% · 0장 · 0일 (' + JSON.stringify(S.donut) + ')');
  check(S.foot.indexOf('2027년 전체 진도 0일 / 365일 (0%)') >= 0 && S.foot.indexOf('읽은 본문 0/1460') >= 0, tag + ' 2027-01-01 하단 진도 = 2027년 0일 / 365일 · 0/1460');
  check(S.aria.indexOf('2027년 성경 1독 달성률') === 0, tag + ' 2027 도넛 aria-label 에 연도 (' + S.aria.slice(0, 30) + ')');
  check(!S.docOverflow && S.sheet && S.sheet.sw <= S.sheet.cw + 1, tag + ' 2027-01-01 시트 가로 넘침 0 (' + (S.sheet ? S.sheet.sw + ' ≤ ' + S.sheet.cw : '-') + ')');
  if (doShots) {
    await page.evaluate(() => { const sb = document.querySelector('#missionSheet .sheet-body'); if (sb) sb.scrollTop = 0; });
    await sleep(250);
    await shot('mc_year_2027_1225_105_390.png');
  }

  /* ---------- 3) ◀ → 2026-12-31 : 2026년 그래프로 즉시 전환 ---------- */
  await page.click('#mcPrev'); await sleep(400);
  S = await readSheet();
  results.viewports[tag].sel_2026 = S;
  check(S.date === '2026-12-31' && S.title === '📖 2026년 성경 1독 달성률', tag + ' ◀ 2026-12-31 → 제목 ' + S.title);
  check(S.donut.pct === seeded.b26.pctText && S.donut.read === seeded.b26.read.toLocaleString('ko-KR') + ' / 1,189장' && S.donut.days === '1 / 365일', tag + ' 2026-12-31 도넛 = 2026년 ' + S.donut.pct + ' · ' + S.donut.read + ' · ' + S.donut.days);
  check(S.foot.indexOf('2026년 전체 진도 1일 / 365일 (0%)') >= 0 && S.foot.indexOf('읽은 본문 6/1460') >= 0, tag + ' 2026-12-31 하단 진도 = 2026년 1일 / 365일 · 6/1460');
  check(S.rowDone === '1111' && S.rowLabels.join('|') === '역대하 36장|요한계시록 22장|말라기 4장|요한복음 21장' && S.rowLocked === 4 && S.pastNote, tag + ' 2026-12-31 본문·체크 4개 ✓·지난 날짜 잠금 그대로');
  check(S.aria.indexOf('2026년 성경 1독 달성률') === 0, tag + ' 2026 도넛 aria-label 에 연도 (' + S.aria.slice(0, 30) + ')');
  check(!S.docOverflow && S.sheet && S.sheet.sw <= S.sheet.cw + 1, tag + ' 2026-12-31 시트 가로 넘침 0');
  if (doShots) {
    await page.evaluate(() => { const sb = document.querySelector('#missionSheet .sheet-body'); if (sb) sb.scrollTop = 0; });
    await sleep(250);
    await shot('mc_year_2026_1225_105_390.png');
  }

  /* ---------- 4) ▶ → 2027-01-01 : 2027년 그래프로 복귀 ---------- */
  await page.click('#mcNext'); await sleep(400);
  S = await readSheet();
  check(S.date === '2027-01-01' && S.title === '📖 2027년 성경 1독 달성률' && S.donut.pct === '0.0%' && S.donut.read === '0 / 1,189장' && S.donut.days === '0 / 365일', tag + ' ▶ 2027-01-01 → 2027년 그래프 0.0% 로 즉시 복귀 (' + S.title + ')');
  check(S.foot.indexOf('2027년 전체 진도 0일 / 365일 (0%)') >= 0, tag + ' ▶ 후 하단 진도도 2027년으로 복귀');

  /* ---------- 5) 날짜 input change → 2026-12-31 → 2027-01-01 ---------- */
  await setVal('#mcDateInput', '2026-12-31'); await sleep(400);
  S = await readSheet();
  check(S.date === '2026-12-31' && S.title === '📖 2026년 성경 1독 달성률' && S.donut.read === seeded.b26.read.toLocaleString('ko-KR') + ' / 1,189장' && S.donut.days === '1 / 365일', tag + ' 날짜 입력 2026-12-31 → 2026년 그래프 즉시 전환');
  await setVal('#mcDateInput', '2027-01-01'); await sleep(400);
  S = await readSheet();
  check(S.date === '2027-01-01' && S.title === '📖 2027년 성경 1독 달성률' && S.donut.pct === '0.0%' && S.donut.read === '0 / 1,189장', tag + ' 날짜 입력 2027-01-01 → 2027년 그래프 즉시 전환');

  /* ---------- 6) 날짜 입력 2026-12-30(부분 체크) → 2026년 · 2028-01-01 → 2028년 · 오늘 버튼 → 2027년 ---------- */
  await setVal('#mcDateInput', '2026-12-30'); await sleep(400);
  S = await readSheet();
  check(S.date === '2026-12-30' && S.title === '📖 2026년 성경 1독 달성률' && S.rowDone === '1100' && S.donut.days === '1 / 365일' && S.foot.indexOf('2026년 전체 진도 1일 / 365일') >= 0, tag + ' 2026-12-30 도 같은 2026년 그래프(부분 체크 1100 · 1일)');
  await setVal('#mcDateInput', '2028-01-01'); await sleep(400);
  S = await readSheet();
  check(S.date === '2028-01-01' && S.title === '📖 2028년 성경 1독 달성률' && S.donut.pct === '0.0%' && S.donut.read === '0 / 1,189장' && S.donut.days === '0 / 365일', tag + ' 2028-01-01 → 📖 2028년 성경 1독 달성률 0.0%');
  check(S.foot.indexOf('2028년 전체 진도 0일 / 365일 (0%)') >= 0, tag + ' 2028-01-01 하단 진도 = 2028년 0일');
  await page.click('#mcToday'); await sleep(400);
  S = await readSheet();
  check(S.date === '2027-01-01' && S.title === '📖 2027년 성경 1독 달성률' && S.donut.pct === '0.0%', tag + ' 오늘 버튼 → 2027-01-01 · 📖 2027년 그래프');

  /* ---------- 7) DB 과거 기록 보존 · mock 만 사용 · 콘솔 에러 0 · 실제 Firebase 요청 0 ---------- */
  const dbNow = await page.evaluate((key) => ({
    d30: window.__getPath('together_mission_mcheyne/' + key + '/2026-12-30'),
    d31: window.__getPath('together_mission_mcheyne/' + key + '/2026-12-31'),
    tb31: window.__getPath('together_mission_mcheyne/' + key + '/_todayBible/2026-12-31'),
    d27: window.__getPath('together_mission_mcheyne/' + key + '/2027-01-01'),
    writes: window.__writes.map((x) => x.m + ' ' + x.p)
  }), seeded.key);
  check(dbNow.d30 && dbNow.d30[0] === true && dbNow.d30[1] === true && dbNow.d31 && [0, 1, 2, 3].every((i) => dbNow.d31[i] === true) && dbNow.tb31 && dbNow.tb31.done === true, tag + ' 2026년 과거 기록(mcheyne·오늘의 성경) mock DB 에 그대로 보존');
  check(dbNow.d27 === null, tag + ' 날짜 이동·조회만으로 2027-01-01 기록 생성 없음(쓰기 0)');
  check(dbNow.writes.every((p) => /^[A-Z]+ together_/.test(p)), tag + ' mock DB만 사용(together_*) (' + dbNow.writes.length + '건)');
  check(externalReqs.length === 0, tag + ' 실제 Firebase 요청 0 (' + externalReqs.length + ')');
  check(errs.length === 0, tag + ' 콘솔 에러 0 (' + errs.join(' | ') + ')');
  results.errors.push(...errs.map((e) => tag + ': ' + e));
  results.viewports[tag].final = { writes: dbNow.writes.length };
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
  console.log('\n=== 1225-105 성경읽기 연도별 1독 그래프 브라우저 검증: ' + passed + ' 통과, ' + failed + ' 실패 · 콘솔에러 ' + results.errors.length + ' · 스크린샷 ' + results.shots.length + '장 ===');
  process.exit(failed || results.errors.length ? 1 : 0);
})().catch((e) => { console.error('브라우저 테스트 예외:', e); fs.writeFileSync(REPORT, JSON.stringify(Object.assign({ error: String((e && e.stack) || e) }, results), null, 2)); process.exit(1); });
