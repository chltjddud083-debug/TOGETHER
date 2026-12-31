// 1225-99 브라우저 검증 — 동행부(TOGETHER): 기도 기록 전체 누적 나열 + 이번 주 구분 표시
//  viewport: 390×844 · 360×640 · 로컬 mock DB만 사용(실제 Firebase 요청 0)
//  - 오늘 완료 → 이번 주 완료(이번 주 배지·합계·은은한 인디고 카드) → 지난 기록(주별 묶음, 최신 주·최신 날짜 위) 순서
//  - 이번 주 / 지난 주 / 그 이전 주 / 작년 주 분리 · 주별 소제목(지난 주 배지 + 날짜 범위 · N회 · 합계) · 날짜별 묶음
//  - 지난 기록 줄은 🔒 지난 날짜 · 취소 버튼 없음(1225-96 유지), 빈 날짜·null 기록·형식 아닌 키는 표시 안 함
//  - 주차 전환: 시계를 다음 주 월요일(2027-01-04)로 → 이번 주 0회, 지난 주(12/28~01/03)가 지난 기록 맨 위로 내려감
//  - 390/360 가로 넘침 0 · 콘솔 에러 0 · 실제 Firebase 요청 0
//  스크린샷: prayer_history_all_1225_99_390.png · prayer_history_rollover_1225_99_390.png
// usage: node test/browser_1225_99.js
const fs = require('fs');
const path = require('path');
const http = require('http');
const puppeteer = require('/workspace/uilab/node_modules/puppeteer');

const ROOT = path.join(__dirname, '..');
const OUT = path.join(__dirname, 'shots');
const REPORT = path.join(__dirname, 'prayer_history_1225_99_report.json');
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
  const readLists = () => page.evaluate(() => {
    const wl = document.getElementById('prayerWeekLog'), pl = document.getElementById('prayerPastLog'), tl = document.getElementById('prayerTodayLog');
    const rowInfo = (r) => {
      const b = r.getBoundingClientRect();
      const pill = r.querySelector('.pill'), dur = r.querySelector('.pr-dur'), tagEl = r.querySelector('.pr-lock-tag') || r.querySelector('.pr-cancel');
      const pr = pill ? pill.getBoundingClientRect() : null, dr = dur ? dur.getBoundingClientRect() : null, tr = tagEl ? tagEl.getBoundingClientRect() : null;
      return { date: r.getAttribute('data-date'), pill: pill ? pill.textContent.trim() : '', dur: dur ? dur.textContent.trim() : '', top: Math.round(b.top), height: Math.round(b.height), width: Math.round(b.width), pillTop: pr ? Math.round(pr.top) : 0, durTop: dr ? Math.round(dr.top) : 0, tagTop: tr ? Math.round(tr.top) : 0, pillRight: pr ? Math.round(pr.right) : 0, tagLeft: tr ? Math.round(tr.left) : 0, cancel: !!r.querySelector('.pr-cancel'), lock: !!(r.querySelector('.pr-lock-tag') && r.querySelector('.pr-lock-tag').textContent.indexOf('지난 날짜') >= 0), rowOverflow: r.scrollWidth > r.clientWidth + 1 };
    };
    const groupsOf = (root) => Array.from(root.querySelectorAll('.pr-group')).map(g => ({ date: g.getAttribute('data-date'), dateText: g.querySelector('.pr-group-date').textContent, sum: g.querySelector('.pr-group-sum').textContent, rows: Array.from(g.querySelectorAll('.pr-rec')).map(rowInfo) }));
    return {
      docOverflow: document.documentElement.scrollWidth > window.innerWidth + 1 || document.body.scrollWidth > window.innerWidth + 1,
      sheet: (() => { const sb = document.querySelector('#missionSheet .sheet-body'); return sb ? { sw: sb.scrollWidth, cw: sb.clientWidth } : null; })(),
      today: tl ? { title: tl.querySelector('.sub-title').textContent, rows: Array.from(tl.querySelectorAll('.pr-rec')).map(rowInfo) } : null,
      week: wl ? {
        top: Math.round(wl.getBoundingClientRect().top), height: Math.round(wl.getBoundingClientRect().height),
        title: wl.querySelector('.sub-title').textContent, badge: (wl.querySelector('.pr-week-badge') || {}).textContent || '', sum: (wl.querySelector('.pr-head-sum') || {}).textContent || '',
        groups: groupsOf(wl), rows: Array.from(wl.querySelectorAll('.pr-rec')).map(rowInfo), empty: wl.textContent.indexOf('아직 없음') >= 0,
        listBorder: getComputedStyle(wl.querySelector('.pr-list')).borderColor, listShadow: getComputedStyle(wl.querySelector('.pr-list')).boxShadow,
        todayBorder: getComputedStyle(tl.querySelector('.pr-list')).borderColor,
        width: Math.round(wl.getBoundingClientRect().width),
        headOverflow: (() => { const el = wl.querySelector('.sub-title'); return el ? el.scrollWidth > el.clientWidth + 1 : false; })()
      } : null,
      past: pl ? {
        top: Math.round(pl.getBoundingClientRect().top), height: Math.round(pl.getBoundingClientRect().height),
        title: pl.querySelector('.sub-title').textContent, badge: (pl.querySelector('.pr-week-badge') || {}).textContent || '',
        weeks: Array.from(pl.querySelectorAll('.pr-week')).map(wk => ({ wk: wk.getAttribute('data-week'), tag: (wk.querySelector('.pr-week-tag') || {}).textContent || '', label: wk.querySelector('.pr-week-label').textContent.replace(/\s+/g, ' ').trim(), sum: wk.querySelector('.pr-week-sum').textContent, headOverflow: (() => { const hd = wk.querySelector('.pr-week-head'); return hd.scrollWidth > hd.clientWidth + 1; })(), groups: groupsOf(wk) })),
        rows: Array.from(pl.querySelectorAll('.pr-rec')).map(rowInfo),
        weeksOverflow: Array.from(pl.querySelectorAll('.pr-week-head')).some(hd => hd.scrollWidth > hd.clientWidth + 1),
        text: pl.textContent
      } : null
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
  check(ver === '1225-99', tag + ' 앱 버전 1225-99 (' + ver + ')');

  /* ---------- 1) 기도 팝업 열기 ---------- */
  await page.click('.bnav-btn[data-tab="mission"]');
  await page.waitForSelector('#prayerCard', { visible: true, timeout: 6000 });
  await sleep(250);
  await page.click('#prayerCard');
  await page.waitForSelector('#prTimer', { visible: true, timeout: 6000 });
  await sleep(300);

  /* ---------- 2) 데이터 준비 — 오늘 2026-12-31(목) · 이번 주(12/28~) · 지난 주 · 그 이전 주 · 작년 주 ---------- */
  const seeded = await page.evaluate(async () => {
    TG.today = () => '2026-12-31';
    const me = TG.auth.me();
    const rec = (sec, y, mo, d, h, mi) => ({ sec: sec, elapsedSec: sec, completedAt: new Date(y, mo - 1, d, h, mi, 0).getTime(), late: false });
    const seed = {
      '2026-12-31': { p99_today: rec(600, 2026, 12, 31, 10, 0) },
      '2026-12-30': { p99_w30: rec(600, 2026, 12, 30, 7, 0) },
      '2026-12-28': { p99_w28a: rec(600, 2026, 12, 28, 8, 0), p99_w28b: rec(900, 2026, 12, 28, 20, 0) },
      '2026-12-29': {},
      '2026-12-27': { p99_p27: rec(600, 2026, 12, 27, 9, 0) },
      '2026-12-26': { p99_p26a: rec(1200, 2026, 12, 26, 20, 0), p99_p26b: rec(600, 2026, 12, 26, 6, 0) },
      '2026-12-16': { p99_p16: rec(600, 2026, 12, 16, 7, 0) },
      '2026-12-15': { p99_p15: rec(600, 2026, 12, 15, 7, 0) },
      '2026-12-14': { p99_null: null },
      '2026-12-07': { p99_p07: rec(600, 2026, 12, 7, 6, 0) },
      '2025-12-29': { p99_py: rec(600, 2025, 12, 29, 6, 0) },
      'not-a-date': { p99_bad: rec(600, 2026, 12, 20, 6, 0) },
      '2026-12-1': { p99_bad2: rec(600, 2026, 12, 1, 6, 0) }
    };
    await TG.db.set('together_mission_prayer/' + me.key, seed);
    await new Promise(r => setTimeout(r, 200));
    TG.missions.renderSheetBody();
    return { key: me.key, today: TG.today(), weekStart: TG.weekStart(TG.today()) };
  });
  await sleep(400);
  let L = await readLists();
  results.viewports[tag] = { seeded, list: { week: L.week.groups.map(g => g.date), pastWeeks: L.past ? L.past.weeks.map(x => x.wk) : [] } };

  /* ---------- 3) 세 구역 순서 · 이번 주 구분 ---------- */
  const order = await page.evaluate(() => {
    const h = document.getElementById('sheetBody').innerHTML;
    return { today: h.indexOf('id="prayerTodayLog"'), week: h.indexOf('id="prayerWeekLog"'), past: h.indexOf('id="prayerPastLog"') };
  });
  check(order.today >= 0 && order.today < order.week && order.week < order.past, tag + ' 오늘 완료 → 이번 주 완료 → 지난 기록 순서 (' + [order.today, order.week, order.past].join(' < ') + ')');
  check(L.today.rows.length === 1 && L.today.title.indexOf('오늘 완료 1회') >= 0, tag + ' 오늘 완료 구역은 그대로 1줄 (' + L.today.title + ')');
  check(L.week.badge === '이번 주' && L.week.title.indexOf('이번 주 완료 4회 · 인정 3회') >= 0 && L.week.sum === '합계 45분', tag + ' 이번 주 구역 = 「이번 주」 배지 · 완료 4회 · 인정 3회 · 합계 45분 (' + L.week.title + ')');
  check(JSON.stringify(L.week.groups.map(g => g.date)) === JSON.stringify(['2026-12-31', '2026-12-30', '2026-12-28']) && JSON.stringify(L.week.groups.map(g => g.sum)) === JSON.stringify(['합계 10분', '합계 10분', '합계 25분 · 2회']), tag + ' 이번 주 날짜별 묶음 최신 위 · 합계 (' + L.week.groups.map(g => g.dateText + ' ' + g.sum).join(' | ') + ')');
  check(L.week.listBorder !== L.today.todayBorder && L.week.listShadow.indexOf('inset') >= 0, tag + ' 이번 주 카드만 살짝 구분 — 은은한 인디고 테두리·왼쪽 포인트 바 (' + L.week.listBorder + ')');
  check(L.week.width > 0 && L.week.height > 0 && !L.week.headOverflow, tag + ' 이번 주 구역 보임 · 헤더 넘침 0 (' + L.week.width + '×' + L.week.height + ')');

  /* ---------- 4) 지난 기록 — 주별 묶음 · 최신 주·최신 날짜 위 · 잠금 ---------- */
  check(!!L.past && L.past.badge === '지난 기록' && L.past.title.indexOf('전체 7회 · 합계 1시간 20분') >= 0, tag + ' 지난 기록 구역 · 라벨 · 전체 7회 · 합계 1시간 20분 (' + (L.past ? L.past.title : '없음') + ')');
  check(L.past.weeks.map(x => x.wk).join(',') === '2026-12-21,2026-12-14,2026-12-07,2025-12-29', tag + ' 지난 기록 = 주별 묶음 최신 주가 위 (' + L.past.weeks.map(x => x.wk).join(' > ') + ')');
  check(L.past.weeks[0].tag === '지난 주' && L.past.weeks[0].label.indexOf('12/21 ~ 12/27') >= 0 && L.past.weeks[0].sum === '3회 · 합계 40분', tag + ' 지난 주 소제목 = 「지난 주」 배지 + 12/21 ~ 12/27 · 3회 · 합계 40분 (' + L.past.weeks[0].label + ' / ' + L.past.weeks[0].sum + ')');
  check(L.past.weeks.slice(1).every(x => x.tag === '') && L.past.weeks[3].label.indexOf('2025. 12/29 ~ 01/04') >= 0, tag + ' 그 이전 주는 날짜 범위만 · 해가 다르면 연도 표기 (' + L.past.weeks.map(x => x.label).join(' | ') + ')');
  check(L.past.weeks.map(x => x.sum).join(',') === '3회 · 합계 40분,2회 · 합계 20분,1회 · 합계 10분,1회 · 합계 10분', tag + ' 주별 회수·합계 (' + L.past.weeks.map(x => x.sum).join(' | ') + ')');
  check(JSON.stringify(L.past.weeks.map(x => x.groups.map(g => g.date))) === JSON.stringify([['2026-12-27', '2026-12-26'], ['2026-12-16', '2026-12-15'], ['2026-12-07'], ['2025-12-29']]), tag + ' 각 주 안 날짜별 묶음 최신 날짜 위 · 빈 날짜(12/29)·null(12/14) 제외');
  check(L.past.weeks[0].groups[0].dateText === '12/27 (일)' && L.past.weeks[0].groups[1].sum === '합계 30분 · 2회' && L.past.weeks[0].groups[1].rows[0].dur === '20분' && L.past.weeks[0].groups[1].rows[1].dur === '10분', tag + ' 지난 기록 날짜 소제목·그날 합계·시간 배지 그대로 (' + L.past.weeks[0].groups[0].dateText + ' · ' + L.past.weeks[0].groups[1].sum + ')');
  check(L.past.rows.length === 7 && L.past.rows.every(r => r.lock && !r.cancel), tag + ' 지난 기록 7줄 모두 🔒 지난 날짜 · 취소 버튼 없음 (1225-96 유지)');
  check(L.past.rows.every(r => /^\d{4}-\d{2}-\d{2}$/.test(r.date)) && L.past.text.indexOf('not-a-date') < 0 && L.past.text.indexOf('12/01') < 0, tag + ' 형식 아닌 날짜 키 · null 기록 표시 안 함');
  check(L.past.height > 0 && L.past.top > L.week.top, tag + ' 지난 기록 구역이 이번 주 아래에 보임 (week top ' + L.week.top + ' < past top ' + L.past.top + ')');
  check(!L.past.weeksOverflow && L.past.weeks.every(x => !x.headOverflow), tag + ' 주 소제목 헤더 가로 넘침 0');

  /* ---------- 5) 줄 배치 · 가로 넘침 ---------- */
  const prRows = L.today.rows.concat(L.week.rows, L.past.rows);
  check(prRows.every(r => !r.rowOverflow && r.height <= 44 && Math.abs(r.pillTop - r.durTop) <= 4 && Math.abs(r.pillTop - r.tagTop) <= 4 && r.pillRight <= r.tagLeft), tag + ' 모든 기록 줄 한 줄 정렬·넘침 0 (최대 높이 ' + Math.max.apply(null, prRows.map(r => r.height)) + 'px · ' + prRows.length + '줄)');
  check(L.past.rows.every(r => r.width >= L.week.width - 2), tag + ' 지난 기록 줄 폭 = 목록 너비 가득 (' + Math.min.apply(null, L.past.rows.map(r => r.width)) + ' / ' + L.week.width + ')');
  check(!L.docOverflow && L.sheet && L.sheet.sw <= L.sheet.cw + 1, tag + ' 가로 넘침 없음 (doc ' + L.docOverflow + ' · 시트 ' + (L.sheet ? L.sheet.sw + ' ≤ ' + L.sheet.cw : '-') + ')');

  if (doShots) {
    await page.evaluate(() => {
      const sb = document.querySelector('#missionSheet .sheet-body');
      const wl = document.getElementById('prayerWeekLog');
      if (sb && wl) sb.scrollTop = Math.max(0, wl.offsetTop - 70);
    });
    await sleep(300);
    await shot('prayer_history_all_1225_99_390.png');
  }

  /* ---------- 6) 주차 전환 — 다음 주 월요일(2027-01-04) → 지난 주가 지난 기록 맨 위로 내려간다 ---------- */
  const roll = await page.evaluate(async () => {
    TG.today = () => '2027-01-04';
    TG.missions.renderSheetBody();
    await new Promise(r => setTimeout(r, 250));
    const wl = document.getElementById('prayerWeekLog'), pl = document.getElementById('prayerPastLog');
    return {
      weekRows: wl.querySelectorAll('.pr-rec').length, weekEmpty: wl.textContent.indexOf('아직 없음') >= 0,
      weekTitle: wl.querySelector('.sub-title').textContent, weekSum: (wl.querySelector('.pr-head-sum') || {}).textContent || '',
      pastTitle: pl.querySelector('.sub-title').textContent,
      weeks: Array.from(pl.querySelectorAll('.pr-week')).map(wk => ({ wk: wk.getAttribute('data-week'), tag: (wk.querySelector('.pr-week-tag') || {}).textContent || '', label: wk.querySelector('.pr-week-label').textContent.replace(/\s+/g, ' ').trim(), sum: wk.querySelector('.pr-week-sum').textContent, dates: Array.from(wk.querySelectorAll('.pr-group')).map(g => g.getAttribute('data-date')) })),
      rows: Array.from(pl.querySelectorAll('.pr-rec')).map(r => ({ date: r.getAttribute('data-date'), cancel: !!r.querySelector('.pr-cancel'), lock: !!(r.querySelector('.pr-lock-tag') && r.querySelector('.pr-lock-tag').textContent.indexOf('지난 날짜') >= 0) })),
      sb: (() => { const sb = document.querySelector('#missionSheet .sheet-body'); return { sw: sb.scrollWidth, cw: sb.clientWidth }; })()
    };
  });
  await sleep(200);
  check(roll.weekRows === 0 && roll.weekEmpty && roll.weekTitle.indexOf('이번 주 완료 0회') >= 0 && roll.weekSum === '', tag + ' 다음 주 월요일 → 이번 주 완료 0회 빈 상태 (' + roll.weekTitle + ')');
  check(roll.weeks.map(x => x.wk).join(',') === '2026-12-28,2026-12-21,2026-12-14,2026-12-07,2025-12-29', tag + ' 주차 전환 → 지난 주(12/28~01/03)가 지난 기록 맨 위로 (' + roll.weeks.map(x => x.wk).join(' > ') + ')');
  check(roll.weeks[0].tag === '지난 주' && roll.weeks[0].label.indexOf('12/28 ~ 01/03') >= 0 && roll.weeks[0].sum === '4회 · 합계 45분', tag + ' 맨 위 주 = 「지난 주」 12/28 ~ 01/03 · 4회 · 합계 45분 (' + roll.weeks[0].label + ' / ' + roll.weeks[0].sum + ')');
  check(roll.weeks[0].dates.join(',') === '2026-12-31,2026-12-30,2026-12-28' && roll.rows.length === 11 && roll.rows.every(r => r.lock && !r.cancel), tag + ' 옮겨진 12/31 기록 포함 11줄 모두 🔒 지난 날짜 · 취소 버튼 없음');
  check(roll.pastTitle.indexOf('전체 11회 · 합계 2시간 5분') >= 0, tag + ' 주차 전환 뒤 지난 기록 전체 11회 · 합계 2시간 5분 (' + roll.pastTitle + ')');
  check(roll.sb.sw <= roll.sb.cw + 1, tag + ' 주차 전환 뒤에도 가로 넘침 없음 (' + roll.sb.sw + ' ≤ ' + roll.sb.cw + ')');
  if (doShots) {
    await page.evaluate(() => {
      const sb = document.querySelector('#missionSheet .sheet-body');
      const wl = document.getElementById('prayerWeekLog');
      if (sb && wl) sb.scrollTop = Math.max(0, wl.offsetTop - 70);
    });
    await sleep(300);
    await shot('prayer_history_rollover_1225_99_390.png');
  }

  /* ---------- 7) mock DB만 사용 · 콘솔 에러 0 · 실제 Firebase 요청 0 ---------- */
  const writes = await page.evaluate(() => window.__writes.map(x => x.m + ' ' + x.p));
  check(writes.every(p => /^[A-Z]+ together_/.test(p)), tag + ' mock DB만 사용(together_*) (' + writes.length + '건)');
  check(externalReqs.length === 0, tag + ' 실제 Firebase 요청 0 (' + externalReqs.length + ')');
  check(errs.length === 0, tag + ' 콘솔 에러 0 (' + errs.join(' | ') + ')');
  results.errors.push(...errs.map(e => tag + ': ' + e));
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
  console.log('\n=== 1225-99 기도 기록 전체 누적·이번 주 구분 브라우저 검증: ' + passed + ' 통과, ' + failed + ' 실패 · 콘솔에러 ' + results.errors.length + ' · 스크린샷 ' + results.shots.length + '장 ===');
  process.exit(failed || results.errors.length ? 1 : 0);
})().catch((e) => { console.error('브라우저 테스트 예외:', e); fs.writeFileSync(REPORT, JSON.stringify(Object.assign({ error: String((e && e.stack) || e) }, results), null, 2)); process.exit(1); });
