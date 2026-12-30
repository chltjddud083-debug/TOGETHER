// 1225-85 브라우저 검증 — 동행부(TOGETHER): 성경 1독 매년 자동 초기화 · 출석 통계 미체크 확인·바로 이동
//  viewport: 390×844 (+360 가로 넘침 점검) · 로컬 mock DB만 사용(Firebase 실제 DB 쓰기 0)
//  - 2026 읽기 기록이 있는 상태 → 성경읽기 도넛 > 0% (읽은 장수·완료 일수 표시)
//  - TG.today 를 2027-01-01 로 바꾸면 도넛이 0.0% (0 / 1,189장 · 0 / 365일) 로 자동 초기화 · DB 기록은 그대로
//  - 미션 설정 → 🗓️ 1독 기간 설정 카드: 「매년 1월 1일 ~ 12월 31일 자동 (매년 그래프 초기화)」 문구
//  - 출석 통계 → ⚠️ 미체크 확인 카드(날짜·모임·미체크 N명·이름) → 행 클릭 → 그 날짜·모임 출석체크 화면 이동
//  - 모임별 추이표 미체크 N 배지 + 행 클릭 이동
//  - 콘솔 에러 0 · 390/360px 가로 넘침 0 · 앱 버전 1225-85
//  - 스크린샷: mc_period_annual_1225_85_390.png · mc_donut_2027_reset_1225_85_390.png · att_stats_unchecked_1225_85_390.png (+ 보조)
// usage: node test/browser_1225_85.js
const fs = require('fs');
const path = require('path');
const http = require('http');
const puppeteer = require('/workspace/uilab/node_modules/puppeteer');

const ROOT = path.join(__dirname, '..');
const OUT = path.join(__dirname, 'shots');
const REPORT = path.join(__dirname, 'annual_reset_unchecked_1225_85_report.json');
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
  function setPath(p, v) { const seg = p.split('/').filter(Boolean); let cur = db; for (let i = 0; i < seg.length - 1; i++) { if (cur[seg[i]] == null || typeof cur[seg[i]] !== 'object') cur[seg[i]] = {}; cur = cur[seg[i]]; } if (v == null) delete cur[seg[seg.length - 1]]; else cur[seg[seg.length - 1]] = JSON.parse(JSON.stringify(v)); }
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

async function run(browser, base) {
  const tag = '390';
  const page = await browser.newPage();
  const errs = [];
  page.on('console', (m) => { if (m.type() === 'error') errs.push('console: ' + m.text().slice(0, 300)); });
  page.on('pageerror', (e) => errs.push('pageerror: ' + String((e && e.message) || e).slice(0, 300)));
  await page.setViewport({ width: 390, height: 844, deviceScaleFactor: 2 });
  await page.evaluateOnNewDocument(stubPage);
  await page.setRequestInterception(true);
  page.on('request', (req) => { const u = req.url(); if (/^http:\/\/127\.0\.0\.1/.test(u) || /^data:/.test(u) || /^blob:/.test(u)) req.continue().catch(() => {}); else req.abort().catch(() => {}); });

  const setVal = async (sel, val) => {
    await page.waitForSelector(sel, { timeout: 6000 });
    await page.$eval(sel, (el, v) => {
      const proto = el.tagName === 'TEXTAREA' ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
      const setter = Object.getOwnPropertyDescriptor(proto, 'value').set;
      setter.call(el, v);
      el.dispatchEvent(new Event('input', { bubbles: true }));
      el.dispatchEvent(new Event('change', { bubbles: true }));
    }, val);
  };
  const overflow = async (label) => {
    const r = await page.evaluate(() => ({ sw: document.documentElement.scrollWidth, iw: window.innerWidth, bw: document.body.scrollWidth }));
    check(r.sw <= r.iw + 1 && r.bw <= r.iw + 1, tag + ' ' + label + ' 가로 넘침 없음 (' + r.sw + ' ≤ ' + r.iw + ')');
    return r;
  };
  const shot = async (name) => {
    await sleep(250);
    const file = path.join(OUT, name);
    await page.screenshot({ path: file });
    results.shots.push(path.relative(ROOT, file));
    console.log('  📸 ' + name);
  };
  const clearToast = async () => { await page.evaluate(() => { const t = document.getElementById('toastRoot'); if (t) t.innerHTML = ''; }); await sleep(120); };
  const donutState = () => page.evaluate(() => {
    const g = (id) => document.getElementById(id);
    return {
      card: !!g('mcDonutCard'),
      pct: g('mcDonutPct') ? g('mcDonutPct').textContent : '',
      read: g('mcDonutRead') ? g('mcDonutRead').textContent : '',
      remain: g('mcDonutRemain') ? g('mcDonutRemain').textContent : '',
      days: g('mcDonutDays') ? g('mcDonutDays').textContent : '',
      center: g('mcDonutCard') ? g('mcDonutCard').querySelector('.mc-donut-center span').textContent : '',
      over: !!(g('mcDonutCard') && g('mcDonutCard').classList.contains('over')),
      foot: (() => { const f = document.querySelector('#sheetBody .foot-note'); return f ? f.textContent.replace(/\s+/g, ' ').trim() : ''; })()
    };
  });
  const scrollToEl = async (sel) => { await page.evaluate((s) => { const el = document.querySelector(s); if (el && el.scrollIntoView) el.scrollIntoView({ block: 'center' }); }, sel); await sleep(250); };

  console.log('\n=== ' + tag + 'px ===');
  await page.goto(base, { waitUntil: 'domcontentloaded', timeout: 15000 });
  await page.waitForSelector('.gate-card', { timeout: 8000 });
  await sleep(200);

  /* ---------- 0) 오너 가입 · 버전 ---------- */
  await page.click('.gate-tab:nth-child(2)'); await sleep(150);
  await setVal('#signupId', 'choe'); await setVal('#signupName', '최성영'); await setVal('#signupPw', '1234'); await setVal('#signupPw2', '1234');
  await page.click('#btnSignup');
  await page.waitForSelector('#appShell', { visible: true, timeout: 10000 });
  await page.waitForFunction(() => window.TG && TG.app && TG.auth && TG.auth.me && TG.auth.me() && TG.auth.me().id === 'choe', { timeout: 8000 });
  await sleep(350);
  const ver = await page.evaluate(() => TG.VERSION);
  check(ver === '1225-85', tag + ' 앱 버전 1225-85 (' + ver + ')');

  /* ---------- 1) 시드: 부서원 4명 · 2026 출석(일부 미체크) · 2026 맥체인 읽기 ---------- */
  const seed = await page.evaluate(async () => {
    const C = window.TG, me = C.auth.me();
    const mem = [
      { id: 'm85_01', name: '최성영', gender: 'b', order: 1, active: true, role: '부서장' },
      { id: 'm85_02', name: '손탁안', gender: 'b', order: 2, active: true, role: '형제차장' },
      { id: 'm85_03', name: '선가영', gender: 's', order: 3, active: true, role: '자매차장' },
      { id: 'm85_04', name: '박인혜', gender: 's', order: 4, active: true, role: '자매총무' }
    ];
    mem.forEach(m => window.__seedPath('together_members/' + m.id, m));
    /* 2026-12-27(일) 전원 출석 · 2026-12-30(수) 2명만 체크 → 2명 미체크 */
    window.__seedPath('together_attendance/2026-12-27/sun', { m85_01: true, m85_02: true, m85_03: true, m85_04: true });
    window.__seedPath('together_attendance/2026-12-30/wed', { m85_01: true, m85_02: 'late' });
    /* 2026년 맥체인 읽기 기록 — 2026-09-20 ~ 12-30 4본문(오늘의 성경은 12-30만) · 01-05 2본문 */
    const M = C.missions;
    const days = C.rangeDays('2026-09-20', '2026-12-30');
    let seeded = 0;
    days.forEach((d) => {
      const refs = M.refsOf(d, me.key);
      if (!refs) return;
      const node = { 0: true, 1: true, 2: true, 3: true };
      window.__seedPath('together_mission_mcheyne/' + me.key + '/' + d, node);
      seeded++;
    });
    window.__seedPath('together_mission_mcheyne/' + me.key + '/_todayBible/2026-12-30', { done: true, completedAt: Date.now(), late: false });
    window.__seedPath('together_mission_mcheyne/' + me.key + '/2026-01-05', { 0: true, 1: true });
    await C.db.load();
    await new Promise(r => setTimeout(r, 60));
    return { key: me.key, seeded: seeded, read: C.missions.bibleStats(me.key).read, days: C.missions.mcProgress(me.key).done, today: C.today() };
  });
  results.seed = seed;
  check(seed.read > 0, tag + ' 시드 후 2026 읽은 장수 > 0 (' + seed.read + '장 · ' + seed.seeded + '일)');
  check(seed.days >= 90, tag + ' 시드 후 2026 완료 일수 90일 이상 (' + seed.days + '일 · 4본문 ' + seed.seeded + '일)');

  /* ---------- 2) 성경읽기 도넛 — 2026 기록 > 0% ---------- */
  console.log('\n=== 2) 성경읽기 도넛 — 2026 기록 그대로 ===');
  await page.evaluate(async () => {
    const C = window.TG;
    C.ui.tab = 'mission'; C.ui.mView = 'mine';
    C.missions.mcDate = '2026-12-30'; C.missions.mcMonth = '2026-12'; C.missions.mcCalOpen = false;
    C.missions.render(document.getElementById('app'));
    C.missions.openMission('mcheyne');
    await new Promise(r => setTimeout(r, 120));
  });
  await page.waitForSelector('#mcDonutCard', { timeout: 6000 });
  await sleep(300);
  const d26 = await donutState();
  results.donut2026 = d26;
  const st26 = await page.evaluate(() => { const m = TG.missions.bibleStats(TG.auth.me().key); return { read: m.read, days: m.daysDone, pctText: m.pctText, pct: m.pct }; });
  check(d26.card === true && st26.read > 0 && st26.pct > 0, tag + ' 2026 도넛 > 0% (' + st26.pctText + ' · ' + st26.read + '장 · 완료 ' + st26.days + '일)');
  check(d26.pct === st26.pctText && d26.read === st26.read.toLocaleString('ko-KR') + ' / 1,189장', tag + ' 도넛 중앙·읽은 장수가 2026 집계와 일치 (' + d26.pct + ' · ' + d26.read + ')');
  check(d26.days === st26.days + ' / 365일', tag + ' 도넛 완료 일수 2026 집계 일치 (' + d26.days + ')');
  await overflow('성경읽기 도넛(2026)');
  await clearToast();
  await shot('mc_donut_2026_1225_85_390.png');

  /* ---------- 3) 2027-01-01 기준 → 도넛 자동 초기화 0.0% · DB 기록 그대로 ---------- */
  console.log('\n=== 3) 2027-01-01 → 도넛 자동 초기화 ===');
  const dbBefore = await page.evaluate(() => window.__getPath('together_mission_mcheyne'));
  const wBefore = await page.evaluate(() => window.__writes.length);
  await page.evaluate(async () => {
    const C = window.TG;
    window.__realToday85 = C.today;
    C.today = function () { return '2027-01-01'; };
    C.missions.mcDate = '2027-01-01'; C.missions.mcMonth = '2027-01';
    C.missions.renderSheetBody();
    await new Promise(r => setTimeout(r, 120));
  });
  await sleep(350);
  const d27 = await donutState();
  results.donut2027 = d27;
  check(d27.card === true, tag + ' 2027 도넛 카드 표시');
  check(d27.pct === '0.0%' && d27.read === '0 / 1,189장', tag + ' 2027-01-01 → 도넛 0.0% · 0 / 1,189장 (' + d27.pct + ' · ' + d27.read + ')');
  check(d27.days === '0 / 365일', tag + ' 2027 도넛 완료 일수 0 / 365일 (' + d27.days + ')');
  check(d27.foot.indexOf('전체 진도 0일 / 365일') >= 0, tag + ' 시트 하단 전체 진도 0일 / 365일 («' + d27.foot + '»)');
  const dbAfter = await page.evaluate(() => window.__getPath('together_mission_mcheyne'));
  const wAfter = await page.evaluate(() => window.__writes.length);
  check(JSON.stringify(dbAfter) === JSON.stringify(dbBefore), tag + ' 해가 바뀌어도 2026 읽기 기록 DB 그대로 (삭제 없음)');
  check(wAfter === wBefore, tag + ' 초기화 집계는 DB 요청 0건 (writes ' + wBefore + ' → ' + wAfter + ')');
  const missionUnaffected = await page.evaluate(() => {
    const M = TG.missions, k = TG.auth.me().key;
    return { dayDone: M.mcheyneDayDone(k, '2026-12-30'), onTime: M.mcheyneDayOnTime(k, '2026-12-30'), cy: M.cycleStatus(k).status.mcheyne };
  });
  results.missionUnaffected = missionUnaffected;
  check(missionUnaffected.dayDone === true && missionUnaffected.onTime === true, tag + ' 새해에도 2026-12-30 미션 완료·제시간 판정 그대로 (벌금 무영향)');
  await overflow('성경읽기 도넛(2027 초기화)');
  await scrollToEl('#mcDonutCard');
  await clearToast();
  await shot('mc_donut_2027_reset_1225_85_390.png');

  /* 다시 2026-12-30 으로 돌리면 원래 기록 복귀 */
  await page.evaluate(async () => {
    const C = window.TG;
    C.today = window.__realToday85;
    C.missions.mcDate = '2026-12-30'; C.missions.mcMonth = '2026-12';
    C.missions.renderSheetBody();
    await new Promise(r => setTimeout(r, 100));
  });
  await sleep(300);
  const dBack = await donutState();
  check(dBack.pct === st26.pctText && dBack.read === d26.read, tag + ' 오늘(2026-12-30)로 되돌리면 2026 그래프 그대로 (' + dBack.pct + ')');

  /* ---------- 4) 미션 설정 → 1독 기간 설정 문구 ---------- */
  console.log('\n=== 4) 미션 설정 🗓️ 1독 기간 설정 ===');
  await page.evaluate(async () => {
    const C = window.TG;
    try { C.missions.closeMission(true); } catch (e) {}
    C.ui.tab = 'mission'; C.ui.mView = 'config';
    C.missions.render(document.getElementById('app'));
    await new Promise(r => setTimeout(r, 120));
  });
  await page.waitForSelector('#mcPeriodCard', { timeout: 6000 });
  await sleep(300);
  const period = await page.evaluate(() => {
    const g = (id) => document.getElementById(id);
    const card = g('mcPeriodCard');
    return {
      card: !!card,
      text: card ? card.textContent.replace(/\s+/g, ' ').trim() : '',
      now: g('mcPeriodNow') ? g('mcPeriodNow').textContent.replace(/\s+/g, ' ').trim() : '',
      note: g('mcPeriodAutoNote') ? g('mcPeriodAutoNote').textContent.replace(/\s+/g, ' ').trim() : '',
      reset: g('mcPeriodResetBtn') ? g('mcPeriodResetBtn').textContent.trim() : '',
      start: g('mcPeriodStart') ? g('mcPeriodStart').value : '',
      end: g('mcPeriodEnd') ? g('mcPeriodEnd').value : ''
    };
  });
  results.period = period;
  check(period.card === true, tag + ' 1독 기간 설정 카드 표시');
  check(period.now.indexOf('매년 1월 1일 ~ 12월 31일 자동') >= 0 && period.now.indexOf('매년 그래프 초기화') >= 0, tag + ' 안내 — 현재: 매년 1월 1일 ~ 12월 31일 자동 (매년 그래프 초기화) («' + period.now + '»)');
  check(period.now.indexOf('2026년 1월 1일') >= 0 && period.now.indexOf('2026년 12월 31일') >= 0 && period.now.indexOf('2026년 2026년') < 0, tag + ' 올해 기간 표시 2026년 1월 1일 ~ 2026년 12월 31일 («' + period.now + '»)');
  check(period.note.indexOf('기간을 직접 정하고 싶을 때만 아래에서 설정하세요') >= 0 && period.note.indexOf('기존 읽기 기록·미션·벌금에는 영향 없음') >= 0, tag + ' 안내 — 기간을 직접 정하고 싶을 때만 · 기존 기록·미션·벌금 무영향');
  check(period.reset === '초기화 (매년 1월 1일 자동)', tag + ' 초기화 버튼 라벨 «' + period.reset + '»');
  await overflow('미션 설정 1독 기간 카드');
  await scrollToEl('#mcPeriodCard');
  await clearToast();
  await shot('mc_period_annual_1225_85_390.png');

  /* ---------- 5) 출석 통계 — 미체크 확인 카드 ---------- */
  console.log('\n=== 5) 출석 통계 ⚠️ 미체크 확인 ===');
  await page.evaluate(async () => {
    const C = window.TG, A = C.attendance;
    C.ui.tab = 'meeting';
    A.initState();
    A.state.stats.periodType = 'month'; A.state.stats.year = 2026; A.state.stats.month = 12;
    A.state.stats.quarter = 4; A.state.stats.half = 2; A.state.stats.session = 'all'; A.state.stats.search = '';
    C.ui.aView = 'stats';
    A.render(document.getElementById('app'));
    await new Promise(r => setTimeout(r, 120));
  });
  await page.waitForSelector('#statUncheckedCard', { timeout: 6000 });
  await sleep(300);
  const un = await page.evaluate(() => {
    const g = (id) => document.getElementById(id);
    const card = g('statUncheckedCard');
    const rows = card ? Array.from(card.querySelectorAll('.stat-unchecked-row')).map((r) => ({
      date: r.getAttribute('data-date'), sess: r.getAttribute('data-sess'),
      text: r.textContent.replace(/\s+/g, ' ').trim(), onclick: r.getAttribute('onclick') || ''
    })) : [];
    const tbl = document.querySelector('.att-meet-tbl');
    const app = g('app').innerHTML;
    return {
      card: !!card,
      text: card ? card.textContent.replace(/\s+/g, ' ').trim() : '',
      rows: rows,
      afterSummary: !!(card && app.indexOf('stat-summary') >= 0 && app.indexOf('statUncheckedCard') > app.indexOf('stat-summary')),
      beforeChart: !!(card && (app.indexOf('attChart') < 0 || app.indexOf('statUncheckedCard') < app.indexOf('attChart'))),
      badges: tbl ? Array.from(tbl.querySelectorAll('.unchk-badge')).map(b => b.textContent.trim()) : [],
      clickableRows: tbl ? Array.from(tbl.querySelectorAll('tr.meet-row.clickable')).map(tr => ({ date: tr.getAttribute('data-date'), sess: tr.getAttribute('data-sess'), text: tr.textContent.replace(/\s+/g, ' ').trim(), onclick: tr.getAttribute('onclick') || '' })) : [],
      statRate: g('statRate') ? g('statRate').textContent : '',
      statMeetings: g('statMeetings') ? g('statMeetings').textContent : ''
    };
  });
  results.unchecked = un;
  check(un.card === true, tag + ' ⚠️ 미체크 확인 카드 #statUncheckedCard 표시');
  check(un.afterSummary && un.beforeChart, tag + ' 카드 위치 = 요약 카드 바로 아래 · 모임별 추이 위');
  check(un.rows.length === 1 && un.rows[0].date === '2026-12-30' && un.rows[0].sess === 'wed', tag + ' 미체크 모임 행 = 2026-12-30(수) 청년회교제 아님·수요말씀 (' + JSON.stringify(un.rows.map(r => r.date + '/' + r.sess)) + ')');
  check(un.rows.length === 1 && un.rows[0].text.indexOf('12/30 (수)') >= 0 && un.rows[0].text.indexOf('수요말씀') >= 0 && un.rows[0].text.indexOf('미체크 2명') >= 0, tag + ' 행 정보 — 날짜·모임·미체크 2명 («' + (un.rows[0] || {}).text + '»)');
  check(un.rows.length === 1 && un.rows[0].text.indexOf('선가영s') >= 0 && un.rows[0].text.indexOf('박인혜s') >= 0, tag + ' 행 이름 미리보기 — 선가영s · 박인혜s');
  check(un.rows.length === 1 && un.rows[0].text.indexOf('체크하러 가기') >= 0 && un.rows[0].onclick.indexOf("goToCheck('2026-12-30','wed')") >= 0, tag + ' 행 클릭 → goToCheck(2026-12-30, wed) · 「체크하러 가기 →」');
  check(un.badges.length === 1 && un.badges[0] === '미체크 2', tag + ' 모임별 추이표 미체크 2 배지 (' + JSON.stringify(un.badges) + ')');
  check(un.clickableRows.length === 1 && un.clickableRows[0].date === '2026-12-30' && un.clickableRows[0].sess === 'wed' && un.clickableRows[0].onclick.indexOf('goToCheck') >= 0, tag + ' 추이표 미체크 행만 클릭 가능(goToCheck)');
  check(un.statRate === '100%' && un.statMeetings === '2회', tag + ' 기존 출석률·모임 수 계산 그대로 (' + un.statRate + ' · ' + un.statMeetings + ')');
  await overflow('출석 통계 미체크 카드');
  await scrollToEl('#statUncheckedCard');
  await clearToast();
  await shot('att_stats_unchecked_1225_85_390.png');

  /* ---------- 6) 미체크 행 클릭 → 해당 날짜·모임 출석체크로 바로 이동 ---------- */
  console.log('\n=== 6) 미체크 행 클릭 → 출석체크 이동 ===');
  await page.click('#statUncheckedCard .stat-unchecked-row');
  await page.waitForFunction(() => {
    const A = window.TG.attendance;
    return window.TG.ui.aView === 'check' && A.state.checkDate === '2026-12-30' && A.state.checkSession === 'wed';
  }, { timeout: 5000 });
  await sleep(350);
  const moved = await page.evaluate(() => {
    const A = window.TG.attendance, g = (id) => document.getElementById(id);
    const rows = Array.from(document.querySelectorAll('#attMainList .att-row')).map((r) => ({ id: r.getAttribute('data-mid'), marked: r.classList.contains('marked') }));
    return {
      aView: window.TG.ui.aView, date: A.state.checkDate, session: A.state.checkSession,
      dateInput: (function () { const el = g('attDate'); return el ? el.value : ''; })(),
      dateText: g('attDateText') ? g('attDateText').textContent : '',
      cardSub: document.querySelector('#attMainList') ? '' : '',
      segActive: document.querySelector('.a-seg .seg-btn.active') ? document.querySelector('.a-seg .seg-btn.active').textContent.trim() : '',
      hasCard: !!g('statUncheckedCard'),
      rows: rows,
      view: g('app').querySelector('.page') ? g('app').querySelector('.page').getAttribute('data-av') : ''
    };
  });
  results.moved = moved;
  check(moved.aView === 'check' && moved.view === 'check', tag + ' 미체크 행 클릭 → 출석체크 뷰 전환');
  check(moved.date === '2026-12-30' && moved.session === 'wed' && moved.dateInput === '2026-12-30' && moved.dateText === '2026-12-30', tag + ' 이동한 날짜·모임 = 2026-12-30 · 수요말씀 (' + moved.date + ' / ' + moved.session + ' / 화면 ' + moved.dateText + ')');
  check(moved.hasCard === false && moved.segActive.indexOf('출석체크') >= 0, tag + ' 미체크 카드 사라지고 「✅ 출석체크」 탭 활성');
  check(moved.rows.length === 4 && moved.rows.filter(r => !r.marked).length === 2, tag + ' 출석체크 화면에 미체크 2명 그대로 확인 가능 (' + JSON.stringify(moved.rows) + ')');
  await overflow('이동한 출석체크 화면');
  await clearToast();
  await shot('att_check_unchecked_1225_85_390.png');

  /* 추이표 행 클릭도 같은 이동 */
  await page.evaluate(async () => {
    const A = window.TG.attendance;
    window.TG.ui.aView = 'stats';
    A.render(document.getElementById('app'));
    await new Promise(r => setTimeout(r, 120));
  });
  await page.waitForSelector('.att-meet-tbl tr.meet-row.clickable', { timeout: 6000 });
  await sleep(250);
  await page.click('.att-meet-tbl tr.meet-row.clickable');
  await page.waitForFunction(() => {
    const A = window.TG.attendance;
    return window.TG.ui.aView === 'check' && A.state.checkDate === '2026-12-30' && A.state.checkSession === 'wed';
  }, { timeout: 5000 });
  await sleep(250);
  const moved2 = await page.evaluate(() => ({ aView: window.TG.ui.aView, date: window.TG.attendance.state.checkDate, session: window.TG.attendance.state.checkSession }));
  check(moved2.aView === 'check' && moved2.date === '2026-12-30' && moved2.session === 'wed', tag + ' 추이표 미체크 행 클릭 → 같은 출석체크 화면 이동');

  /* ---------- 7) 미체크 0건이면 카드 숨김 ---------- */
  console.log('\n=== 7) 미체크 0건 → 카드 숨김 ===');
  await page.evaluate(async () => {
    const A = window.TG.attendance;
    window.TG.ui.aView = 'stats';
    A.state.stats.periodType = 'month'; A.state.stats.year = 2026; A.state.stats.month = 12; A.state.stats.session = 'sun';
    A.render(document.getElementById('app'));
    await new Promise(r => setTimeout(r, 120));
  });
  await sleep(300);
  const empty = await page.evaluate(() => ({ card: !!document.getElementById('statUncheckedCard'), badges: document.querySelectorAll('.unchk-badge').length, rate: document.getElementById('statRate') ? document.getElementById('statRate').textContent : '' }));
  results.emptyCase = empty;
  check(empty.card === false && empty.badges === 0, tag + ' 미체크 0건(주일말씀만) → 경고 카드·배지 숨김');
  check(empty.rate === '100%', tag + ' 주일말씀 출석률 100% 그대로 (' + empty.rate + ')');

  /* ---------- 8) 360px 가로 넘침 ---------- */
  console.log('\n=== 8) 360px 가로 넘침 ===');
  await page.setViewport({ width: 360, height: 640, deviceScaleFactor: 2 });
  await sleep(300);
  await page.evaluate(async () => {
    const A = window.TG.attendance;
    A.state.stats.session = 'all';
    A.render(document.getElementById('app'));
    await new Promise(r => setTimeout(r, 120));
  });
  await page.waitForSelector('#statUncheckedCard', { timeout: 6000 });
  await sleep(300);
  const r360 = await page.evaluate(() => {
    const card = document.getElementById('statUncheckedCard');
    const row = card ? card.querySelector('.stat-unchecked-row') : null;
    return {
      sw: document.documentElement.scrollWidth, bw: document.body.scrollWidth, iw: window.innerWidth,
      cardW: card ? Math.round(card.getBoundingClientRect().width) : 0,
      rowW: row ? Math.round(row.getBoundingClientRect().width) : 0
    };
  });
  check(r360.sw <= r360.iw + 1 && r360.bw <= r360.iw + 1, '360 출석 통계 미체크 카드 가로 넘침 없음 (' + r360.sw + ' ≤ ' + r360.iw + ')');
  check(r360.rowW > 0 && r360.rowW <= r360.cardW, '360 미체크 행이 카드 폭 안에 들어옴 (' + r360.rowW + ' ≤ ' + r360.cardW + ')');
  await scrollToEl('#statUncheckedCard');
  await clearToast();
  await shot('att_stats_unchecked_1225_85_360.png');
  await page.evaluate(async () => {
    const C = window.TG;
    C.ui.tab = 'mission'; C.ui.mView = 'config';
    C.missions.render(document.getElementById('app'));
    await new Promise(r => setTimeout(r, 120));
  });
  await page.waitForSelector('#mcPeriodCard', { timeout: 6000 });
  await sleep(300);
  const r360b = await page.evaluate(() => ({ sw: document.documentElement.scrollWidth, bw: document.body.scrollWidth, iw: window.innerWidth }));
  check(r360b.sw <= r360b.iw + 1 && r360b.bw <= r360b.iw + 1, '360 미션 설정 1독 기간 카드 가로 넘침 없음 (' + r360b.sw + ' ≤ ' + r360b.iw + ')');
  await scrollToEl('#mcPeriodCard');
  await clearToast();
  await shot('mc_period_annual_1225_85_360.png');

  /* ---------- 9) mock DB만 사용 · 콘솔 에러 0 ---------- */
  const writes = await page.evaluate(() => window.__writes.map((x) => x.m + ' ' + x.p));
  check(writes.every((p) => /^[A-Z]+ together_/.test(p)), tag + ' mock DB만 사용(together_*) · 운영 Firebase 차단 (' + writes.length + '건)');
  check(errs.length === 0, tag + ' 콘솔 에러 0 (' + errs.join(' | ') + ')');
  results.errors.push(...errs.map((e) => 'final: ' + e));
  results.summaryDb = { writes: writes.length, ops: writes };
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
  console.log('\n=== 1225-85 1독 초기화·미체크 이동 브라우저 검증: ' + passed + ' 통과, ' + failed + ' 실패 · 콘솔에러 ' + results.errors.length + ' · 스크린샷 ' + results.shots.length + '장 ===');
  process.exit(failed || results.errors.length ? 1 : 0);
})().catch((e) => { console.error('브라우저 테스트 예외:', e); fs.writeFileSync(REPORT, JSON.stringify(Object.assign({ error: String((e && e.stack) || e) }, results), null, 2)); process.exit(1); });
