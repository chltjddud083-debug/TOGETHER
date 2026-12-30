// 1225-87 브라우저 검증 — 동행부(TOGETHER): 기도미션 10분 진동 1회만 · 10분 초과 시간 누적 · 완료 목록 기도 시간·한 줄에 한 날짜
//  viewport: 390×844 · 360×640 · 로컬 mock DB만 사용(Firebase 실제 DB 쓰기 0)
//  - 10분(600초) 도달 순간 navigator.vibrate([250]) 정확히 1회 · 그 뒤에는 아무리 지나도 반복 진동 0 · 타이머는 계속(running=true)
//  - 15분 30초(930초) 경과 → 30초 주기 동기화 PATCH로 이번에 만든 내 기록(recKey)의 sec/elapsedSec≈930 · 기도 누적 카드에 반영
//  - 완료 목록(오늘/이번 주): 각 항목에 실제 기도 시간(.pr-dur) + 한 줄에 한 기록(날짜)만 — 가로 1줄 flex·space-between·wrap 없음·넘침 0
//  - 이전 날 레거시 기록(sec만 600)도 10분으로 합산 · 다른 기록은 PATCH/DELETE로 건드리지 않음(취소 버튼 외)
//  - 콘솔 에러 0 · 390/360 가로 넘침 0 · 앱 버전 1225-87
//  - 스크린샷: prayer_over10_1225_87_390.png (+ 보조)
// usage: node test/browser_1225_87.js
const fs = require('fs');
const path = require('path');
const http = require('http');
const puppeteer = require('/workspace/uilab/node_modules/puppeteer');

const ROOT = path.join(__dirname, '..');
const OUT = path.join(__dirname, 'shots');
const REPORT = path.join(__dirname, 'prayer_over10_1225_87_report.json');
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
  var db = {};
  window.__db = db; window.__net = []; window.__writes = []; window.__vib = 0; window.__ac = 0; window.__vibLog = [];
  Object.defineProperty(navigator, 'serviceWorker', { value: undefined, configurable: true });
  try {
    Object.defineProperty(navigator, 'vibrate', { value: function (p) { window.__vib++; window.__vibLog.push(p); return true; }, configurable: true });
  } catch (e) {}
  window.AudioContext = function () { window.__ac++; return { state: 'running', currentTime: 0, resume: function () { return Promise.resolve(); }, createBuffer: function () { return {}; }, createBufferSource: function () { return { connect: function () {}, start: function () {} }; }, createOscillator: function () { return {}; }, createGain: function () { return {}; } }; };
  window.webkitAudioContext = window.AudioContext;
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
const toSec = (s) => { const a = String(s || '').split(':').map(Number); if (a.length === 3) return a[0] * 3600 + a[1] * 60 + a[2]; if (a.length === 2) return a[0] * 60 + a[1]; return 0; };

async function runViewport(browser, base, w, h, tag, doShots) {
  const page = await browser.newPage();
  const errs = [];
  page.on('console', (m) => { if (m.type() === 'error') errs.push('console: ' + m.text().slice(0, 300)); });
  page.on('pageerror', (e) => errs.push('pageerror: ' + String((e && e.message) || e).slice(0, 300)));
  await page.setViewport({ width: w, height: h, deviceScaleFactor: 2 });
  await page.evaluateOnNewDocument(stubPage);
  await page.setRequestInterception(true);
  page.on('request', (req) => { const u = req.url(); if (/^http:\/\/127\.0\.0\.1/.test(u) || /^data:/.test(u) || /^blob:/.test(u)) req.continue().catch(() => {}); else req.abort().catch(() => {}); });

  const clearToast = async () => { try { await page.evaluate(() => { const t = document.getElementById('toastRoot'); if (t) t.innerHTML = ''; }); } catch (e) {} };
  const shot = async (name) => {
    try { await clearToast(); await sleep(260); } catch (e) {}
    const file = path.join(OUT, name);
    await page.screenshot({ path: file }); results.shots.push(path.relative(ROOT, file)); console.log('  📸 ' + name);
  };
  const overflow = async (label) => {
    const r = await page.evaluate(() => {
      const sb = document.querySelector('#missionSheet .sheet-body');
      const rows = Array.from(document.querySelectorAll('.prayer-log .pr-rec')).map(el => el.scrollWidth > el.clientWidth + 1);
      return { sw: document.documentElement.scrollWidth, iw: window.innerWidth, bw: document.body.scrollWidth, ssw: sb ? sb.scrollWidth : 0, scw: sb ? sb.clientWidth : 0, rowOver: rows.some(Boolean), rows: rows.length };
    });
    check(r.sw <= r.iw + 1 && r.bw <= r.iw + 1 && (!r.scw || r.ssw <= r.scw + 1) && !r.rowOver, tag + ' ' + label + ' 가로 넘침 없음 (' + r.sw + ' ≤ ' + r.iw + (r.scw ? ' · 시트 ' + r.ssw + ' ≤ ' + r.scw : '') + ' · 기록 줄 넘침 ' + r.rowOver + ')');
  };
  const wait = (fn, arg, timeout) => page.waitForFunction(fn, { timeout: timeout || 8000 }, arg);
  const setVal = async (sel, val) => {
    await page.waitForSelector(sel, { timeout: 6000 });
    await page.$eval(sel, (el, v) => {
      const proto = el.tagName === 'TEXTAREA' ? HTMLTextAreaElement.prototype : el.tagName === 'SELECT' ? HTMLSelectElement.prototype : HTMLInputElement.prototype;
      const setter = Object.getOwnPropertyDescriptor(proto, 'value').set;
      setter.call(el, v);
      el.dispatchEvent(new Event('input', { bubbles: true }));
      el.dispatchEvent(new Event('change', { bubbles: true }));
    }, val);
  };
  const tInfo = () => page.evaluate(() => {
    const me = TG.auth.me();
    const st = JSON.parse(localStorage.getItem('together_timer_' + me.key) || 'null');
    const dbp = (window.__db.together_mission_prayer || {})[me.key] || {};
    const today = TG.today();
    const dayRecs = dbp[today] || {};
    const keys = Object.keys(dayRecs);
    const recKey = st && st.recKey ? st.recKey : '';
    const rec = recKey ? dayRecs[recKey] : null;
    const arrVib = window.__vibLog.filter(x => Array.isArray(x));
    const writes = window.__writes || [];
    return {
      timer: (document.getElementById('prTimer') || {}).textContent || null,
      stateTxt: (document.getElementById('prTimerState') || {}).textContent || null,
      doneBadge: (document.getElementById('prDoneBadge') || {}).textContent || null,
      overBadge: (document.getElementById('prOverBadge') || {}).textContent || null,
      startDis: !!(document.getElementById('prStartBtn') && document.getElementById('prStartBtn').disabled),
      pauseDis: !!(document.getElementById('prPauseBtn') && document.getElementById('prPauseBtn').disabled),
      st: st,
      rec: rec,
      recKey: recKey,
      todayKeys: keys,
      dayRecs: dayRecs,
      arrVib: arrVib,
      vibCount: arrVib.length,
      vibLog: window.__vibLog.slice(),
      ac: window.__ac,
      posts: writes.filter(x => x.m === 'POST' && x.p.indexOf('together_mission_prayer/' + me.key + '/' + today) >= 0).length,
      patches: writes.filter(x => x.m === 'PATCH' && x.p.indexOf('together_mission_prayer') >= 0).map(x => ({ p: x.p, body: x.body })),
      deletes: writes.filter(x => x.m === 'DELETE' && x.p.indexOf('together_mission_prayer') >= 0).length,
      today: today,
      key: me.key,
      yearCount: (document.getElementById('prayerYearCount') || {}).textContent || null,
      yearTime: (document.getElementById('prayerYearTime') || {}).textContent || null,
      todayRows: document.querySelectorAll('#prayerTodayLog .pr-rec').length,
      weekRows: document.querySelectorAll('#prayerWeekLog .pr-rec').length
    };
  });

  console.log('\n=== ' + tag + 'px (' + w + '×' + h + ') ===');
  await page.goto(base, { waitUntil: 'domcontentloaded', timeout: 15000 });
  await page.waitForSelector('.gate-card', { timeout: 8000 });
  await sleep(200);

  /* ---------- 0) 오너 가입 ---------- */
  await page.click('.gate-tab:nth-child(2)'); await sleep(150);
  await setVal('#signupId', 'choe'); await setVal('#signupName', '최성영'); await setVal('#signupPw', '1234'); await setVal('#signupPw2', '1234');
  await page.click('#btnSignup');
  await page.waitForSelector('#appShell', { visible: true, timeout: 10000 });
  await wait(() => window.TG && TG.app && TG.auth && TG.auth.me && TG.auth.me() && TG.auth.me().id === 'choe', null, 8000);
  await sleep(350);
  const ver = await page.evaluate(() => TG.VERSION);
  check(ver === '1225-87', tag + ' 앱 버전 1225-87 (' + ver + ')');
  const todayStr = await page.evaluate(() => TG.today());
  results.viewports[tag] = { today: todayStr };

  /* ---------- 1) 미션 → 기도 팝업 · 초기 안내 문구 ---------- */
  await page.click('.bnav-btn[data-tab="mission"]');
  await page.waitForSelector('#prayerCard', { visible: true, timeout: 6000 });
  await sleep(250);
  await page.click('#prayerCard');
  await page.waitForSelector('#prTimer', { visible: true, timeout: 6000 });
  await sleep(300);
  const init = await page.evaluate(() => {
    const sub = document.querySelector('.prayer-year-sub');
    const sheet = document.getElementById('missionSheet');
    return { sub: sub ? sub.textContent.trim() : '', yearTime: (document.getElementById('prayerYearTime') || {}).textContent || '', timer: (document.getElementById('prTimer') || {}).textContent || '', foot: sheet ? sheet.textContent : '' };
  });
  check(init.timer === '00:00', tag + ' 기도 팝업 초기 00:00 (' + init.timer + ')');
  check(init.sub.indexOf('10분 이상 실제 기도 시간 누적') >= 0 && init.sub.indexOf('하루 1회 인정') >= 0, tag + ' 기도 누적 카드 안내 「10분 이상 실제 기도 시간 누적 · 하루 1회 인정」 (' + init.sub + ')');
  check(init.foot.indexOf('10분이 되면 진동으로 1번만 알려 드리고, 계속 기도한 시간도 모두 누적돼요') >= 0, tag + ' 안내 문구 — 10분에 진동 1번 · 계속 기도 시간 누적');
  check(init.foot.indexOf('소리·진동 없이 조용히 기록돼요') < 0, tag + ' 옛 「소리·진동 없이」 문구 없음');
  check(init.yearTime === '0분', tag + ' 기도 누적 초기 0분 (' + init.yearTime + ')');
  await overflow('기도 팝업 초기');

  /* ---------- 2) 시작 → 10:00 도달(600초) → 진동 [250] 정확히 1회 + 계속 진행 ---------- */
  await page.click('#prStartBtn');
  await wait(() => TG.missions.prState().running === true, null, 4000);
  await sleep(300);
  let t0 = await tInfo();
  const vibStart = t0.vibCount;
  // page.click 의 전역 터치 햅틱(8ms)은 숫자 패턴 — 배열 패턴(알림 진동)만 센다
  check(t0.vibCount === 0, tag + ' 시작 직후 알림 진동(배열 패턴) 0회 (탭 햅틱 숫자 패턴 ' + JSON.stringify(t0.vibLog) + ')');

  await page.evaluate(() => {
    const k = 'together_timer_' + TG.auth.me().key;
    const st = JSON.parse(localStorage.getItem(k));
    st.startedAt = Date.now() - 600000;
    localStorage.setItem(k, JSON.stringify(st));
    TG.missions.prTick();
  });
  await sleep(500);
  let t600 = await tInfo();
  results.viewports[tag].at600 = { timer: t600.timer, vibCount: t600.vibCount, rec: t600.rec, recKey: t600.recKey, posts: t600.posts, st: t600.st };
  check(toSec(t600.timer) >= 600 && toSec(t600.timer) <= 602, tag + ' 10:00 경과 표시 (' + t600.timer + ')');
  check(t600.vibCount === 1 && JSON.stringify(t600.vibLog.filter(x => Array.isArray(x))) === '[[250]]', tag + ' 10분 도달 순간 navigator.vibrate([250]) 정확히 1회 (' + JSON.stringify(t600.vibLog) + ')');
  check(!!t600.st && t600.st.running === true && t600.st.autoSaved === true && t600.st.vibrated === true && !!t600.st.recKey, tag + ' 완료 처리 후에도 running=true · autoSaved·vibrated · recKey 저장');
  check(t600.todayKeys.length === 1 && t600.posts === 1 && !!t600.rec && t600.recKey === t600.todayKeys[0], tag + ' 10분 도달 → 당일 완료 기록 정확히 1회 저장 · recKey 일치 (기록 ' + t600.todayKeys.length + ' · POST ' + t600.posts + ')');
  check(!!t600.rec && t600.rec.sec >= 600 && t600.rec.sec <= 602 && t600.rec.elapsedSec === t600.rec.sec, tag + ' 기록 sec=elapsedSec=실제 경과 초 (' + (t600.rec && t600.rec.sec) + ')');
  check(t600.doneBadge === '10분 달성! 계속 기도 중' && t600.startDis && !t600.pauseDis, tag + ' 「10분 달성! 계속 기도 중」 배지 · 계속 실행 중(시작 비활성·일시정지 활성)');
  check(t600.ac === 0, tag + ' AudioContext 호출 0회');

  // 반복 진동 금지 — 좀 더 지나도(604초) 진동·POST 추가 0
  await page.evaluate(() => {
    const k = 'together_timer_' + TG.auth.me().key;
    const st = JSON.parse(localStorage.getItem(k));
    st.startedAt = Date.now() - 604000;
    localStorage.setItem(k, JSON.stringify(st));
    TG.missions.prTick();
  });
  await sleep(400);
  const t604 = await tInfo();
  check(t604.vibCount === 1 && t604.posts === 1, tag + ' 604초에도 진동·완료 저장 추가 0 (반복 없음 · vibrate ' + t604.vibCount + ' · POST ' + t604.posts + ')');
  check(t604.st.running === true && toSec(t604.timer) >= 604, tag + ' 10분 이후에도 타이머 계속 (' + t604.timer + ' · running=' + t604.st.running + ')');

  /* ---------- 3) 15분 30초(930초) → 30초 주기 동기화 PATCH · 초과 시간 누적 ---------- */
  await page.evaluate(() => {
    const k = 'together_timer_' + TG.auth.me().key;
    const st = JSON.parse(localStorage.getItem(k));
    st.startedAt = Date.now() - 930000;
    localStorage.setItem(k, JSON.stringify(st));
    TG.missions.prTick();
  });
  await sleep(600);
  let t930 = await tInfo();
  const patch930 = t930.patches.filter(x => x.p === 'together_mission_prayer/' + t930.key + '/' + todayStr + '/' + t600.recKey);
  results.viewports[tag].at930 = { timer: t930.timer, patches: t930.patches, rec: t930.rec, yearTime: t930.yearTime, yearCount: t930.yearCount };
  check(toSec(t930.timer) >= 930 && toSec(t930.timer) <= 932, tag + ' 15분 30초 경과 표시 (' + t930.timer + ')');
  check(patch930.length >= 1, tag + ' 10분 초과 → 30초 주기 동기화 PATCH 1회 이상 (' + patch930.length + ')');
  const p930 = patch930[patch930.length - 1];
  check(!!p930 && p930.body && p930.body.elapsedSec >= 930 && p930.body.elapsedSec <= 933 && p930.body.sec === p930.body.elapsedSec && typeof p930.body.updatedAt === 'number', tag + ' PATCH 필드 elapsedSec·sec·updatedAt 평탄 키 · 930초 (' + (p930 && p930.body && p930.body.elapsedSec) + ')');
  check(t930.patches.every(x => x.p === 'together_mission_prayer/' + t930.key + '/' + todayStr + '/' + t600.recKey), tag + ' 모든 PATCH가 이번에 만든 내 recKey 기록 한 건에만');
  check(!!t930.rec && t930.rec.elapsedSec >= 930 && t930.rec.sec === t930.rec.elapsedSec && t930.rec.completedAt > 0 && t930.rec.late === false, tag + ' DB 기록 elapsedSec·sec≈930 갱신 · completedAt·late 보존 (' + (t930.rec && t930.rec.elapsedSec) + ')');
  check(t930.vibCount === 1 && t930.posts === 1, tag + ' 15분 30초까지 진동 1회·완료 저장 1회 그대로 (vibrate ' + t930.vibCount + ' · POST ' + t930.posts + ')');
  check(t930.yearCount === '1회' && /^15분 3[0-3]초$/.test(t930.yearTime || ''), tag + ' 기도 누적 카드에 10분 초과 시간 반영 — ' + t930.yearCount + ' · ' + t930.yearTime);
  const live930 = await page.evaluate(() => Array.from(document.querySelectorAll('.pr-live-dur')).map(e => e.textContent.trim()));
  check(live930.length === 2 && live930.every(t => /^15분 3[0-3]초$/.test(t)) && (await page.evaluate(() => document.querySelectorAll('[id="prLiveDur"]').length)) === 1, tag + ' 오늘·이번 주 목록의 진행 중 기록 기도 시간도 실시간 갱신 (' + live930.join(' / ') + ')');
  check(t930.todayRows >= 1, tag + ' 오늘 완료 목록 표시 (' + t930.todayRows + '줄)');
  await overflow('15분 30초 진행 중');

  /* ---------- 4) 대표 스크린샷 (390) — 10분 초과 진행 + 누적 카드 + 완료 목록 ---------- */
  if (doShots) {
    // 타이머·누적 카드·완료 목록(기도 시간 포함)이 보이도록 시트 본문을 살짝 아래로
    await page.evaluate(() => { const sb = document.querySelector('#missionSheet .sheet-body'); if (sb) sb.scrollTop = Math.round(sb.scrollHeight * 0.28); });
    await sleep(250);
    await shot('prayer_over10_1225_87_390.png');
    await page.evaluate(() => { const sb = document.querySelector('#missionSheet .sheet-body'); if (sb) sb.scrollTop = sb.scrollHeight; });
    await sleep(250);
  }

  /* ---------- 5) 일시정지 즉시 동기화 → 이전 날 레거시 기록(600초) 시드 → 한 줄에 한 날짜·기도 시간 ---------- */
  await page.click('#prPauseBtn');
  await wait(() => TG.missions.prState().running === false, null, 4000);
  await sleep(500);
  const tPause = await tInfo();
  const recAfterPause = tPause.rec;
  check(!!recAfterPause && recAfterPause.elapsedSec >= 930 && recAfterPause.sec === recAfterPause.elapsedSec, tag + ' 일시정지 즉시 동기화 — 기록 ' + (recAfterPause && recAfterPause.elapsedSec) + '초 유지');

  // 이번 주 이전 날짜(월·화) 레거시 기록 시드 — 2026-12-30(수)이면 12-29(화)·12-28(월)이 같은 주
  const seeded = await page.evaluate(async () => {
    const me = TG.auth.me();
    const today = TG.today();
    const t = new Date(today + 'T00:00:00');
    const ymd = (d) => d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
    const ws = TG.weekStart(today);
    const out = [];
    const days = [];
    for (let i = 0; i < 7; i++) { const d = new Date(t.getTime()); d.setDate(d.getDate() - i); const s = ymd(d); if (s >= ws && s < today) days.push(s); }
    // 같은 주의 이전 날(가장 가까운 날: 레거시 600초 1건, 그 전 날: 600초 2건 — 두 번째는 추가·인정 1회 배지)
    if (days[0]) {
      await TG.db.post('together_mission_prayer/' + me.key + '/' + days[0], { sec: 600, completedAt: new Date(days[0] + 'T09:00:00').getTime(), late: false });
      out.push(days[0] + ':1');
    }
    if (days[1]) {
      await TG.db.post('together_mission_prayer/' + me.key + '/' + days[1], { sec: 600, completedAt: new Date(days[1] + 'T08:00:00').getTime(), late: false });
      await TG.db.post('together_mission_prayer/' + me.key + '/' + days[1], { sec: 600, completedAt: new Date(days[1] + 'T20:00:00').getTime(), late: false });
      out.push(days[1] + ':2');
    }
    await new Promise(r => setTimeout(r, 120));
    TG.missions.renderSheetBody();
    return { days: out, weekStart: ws, today: today };
  });
  await sleep(350);
  results.viewports[tag].seeded = seeded;
  const listInfo = await page.evaluate(() => {
    const weekLog = document.getElementById('prayerWeekLog');
    const todayLog = document.getElementById('prayerTodayLog');
    const rowsOf = (root) => Array.from(root.querySelectorAll('.pr-rec')).map(r => {
      const b = r.getBoundingClientRect();
      const pill = r.querySelector('.pr-rec-main .pill');
      const dur = r.querySelector('.pr-dur');
      const cancel = r.querySelector('.pr-cancel');
      const pr = pill ? pill.getBoundingClientRect() : null, dr = dur ? dur.getBoundingClientRect() : null, cr = cancel ? cancel.getBoundingClientRect() : null;
      return {
        top: Math.round(b.top), height: Math.round(b.height), width: Math.round(b.width),
        pillTop: pr ? Math.round(pr.top) : 0, durTop: dr ? Math.round(dr.top) : 0, cancelTop: cr ? Math.round(cr.top) : 0,
        pillRight: pr ? Math.round(pr.right) : 0, cancelLeft: cr ? Math.round(cr.left) : 0,
        pillText: pill ? pill.textContent.trim() : '', durText: dur ? dur.textContent.trim() : '',
        cancelText: cancel ? cancel.textContent.trim() : '', dup: r.querySelectorAll('.dup-day-badge').length,
        rowOverflow: r.scrollWidth > r.clientWidth + 1,
        childOrder: Array.from(r.children).map(c => c.className)
      };
    });
    const one = weekLog.querySelector('.pr-rec');
    const cs = one ? getComputedStyle(one) : null;
    const csl = getComputedStyle(weekLog);
    const wl = weekLog.getBoundingClientRect();
    return {
      today: rowsOf(todayLog), week: rowsOf(weekLog),
      css: cs ? { display: cs.display, dir: cs.flexDirection, jc: cs.justifyContent, wrap: cs.flexWrap, width: cs.width, boxSizing: cs.boxSizing } : null,
      logDir: csl.flexDirection, logOpacity: csl.alignItems,
      weekLogWidth: Math.round(wl.width),
      weekPills: Array.from(weekLog.querySelectorAll('.pr-rec .pill')).map(p => p.textContent.trim()),
      todayDurs: Array.from(todayLog.querySelectorAll('.pr-dur')).map(p => p.textContent.trim()),
      weekDurs: Array.from(weekLog.querySelectorAll('.pr-dur')).map(p => p.textContent.trim()),
      yearTime: (document.getElementById('prayerYearTime') || {}).textContent || '',
      yearCount: (document.getElementById('prayerYearCount') || {}).textContent || '',
      yearRecords: (document.getElementById('prayerYearRecords') || {}).textContent || '',
      expTodayDur: (function () {
        const me = TG.auth.me();
        const st2 = JSON.parse(localStorage.getItem('together_timer_' + me.key) || 'null');
        const rr = st2 && st2.recKey ? (((TG.data.together_mission_prayer || {})[me.key] || {})[TG.today()] || {})[st2.recKey] : null;
        return rr ? TG.missions.fmtPrayerDuration(TG.missions.prayerRecSec(rr)) : '';
      })()
    };
  });
  results.viewports[tag].list = listInfo;

  check(listInfo.today.length === 1 && /^\d+분( \d+초)?$/.test(listInfo.today[0].durText) && listInfo.today[0].durText === listInfo.expTodayDur, tag + ' 오늘 완료 항목에 실제 기도 시간 표시 (' + listInfo.today[0].durText + ')');
  check(listInfo.week.length === 1 + seeded.days.reduce((a, s) => a + Number(s.split(':')[1]), 0), tag + ' 이번 주 완료 = 기록 수만큼 ' + listInfo.week.length + '줄 (' + seeded.days.join(', ') + ' + 오늘)');
  check(listInfo.week.every(r => /^\d+분( \d+초)?$/.test(r.durText)), tag + ' 이번 주 모든 항목에 기도 시간 표시 (' + listInfo.weekDurs.join(' / ') + ')');
  check(listInfo.week.some(r => r.durText === '10분') && recAfterPause.elapsedSec >= 930 && listInfo.today[0].durText === listInfo.expTodayDur && /^15분 \d+초$/.test(listInfo.today[0].durText), tag + ' 레거시 기록(sec만 600) = 10분 · 오늘 초과 기록 = ' + listInfo.today[0].durText + ' (DB ' + recAfterPause.elapsedSec + '초)');
  check(listInfo.weekPills.every(t => /\d+\/\d+/.test(t)) && listInfo.weekPills.length === listInfo.week.length, tag + ' 이번 주 항목마다 날짜(M/D) 표시 (' + listInfo.weekPills.join(' | ') + ')');
  check(listInfo.week.some(r => r.dup >= 1), tag + ' 같은 날 추가 기록에 「추가 · 인정 1회」 배지 (' + listInfo.week.filter(r => r.dup).length + '건)');
  check(!!listInfo.css && listInfo.css.display === 'flex' && listInfo.css.dir === 'row' && listInfo.css.jc === 'space-between' && listInfo.css.wrap === 'nowrap' && listInfo.css.boxSizing === 'border-box', tag + ' .pr-rec = display:flex · row · space-between · nowrap · border-box (' + JSON.stringify(listInfo.css) + ')');
  check(listInfo.logDir === 'column', tag + ' .prayer-log = 세로 column (한 줄에 한 기록)');
  const tops = listInfo.week.map(r => r.top);
  check(new Set(tops).size === tops.length, tag + ' 이번 주 완료 각 줄이 서로 다른 행에 한 줄씩 (' + tops.join(',') + ')');
  check(listInfo.week.every(r => Math.abs(r.pillTop - r.durTop) <= 4 && Math.abs(r.pillTop - r.cancelTop) <= 4 && r.pillRight <= r.cancelLeft && r.height <= 44 && !r.rowOverflow), tag + ' 각 줄 — 날짜·시간·기도 시간·취소가 한 줄에 정렬 (최대 높이 ' + Math.max.apply(null, listInfo.week.map(r => r.height)) + 'px · 줄 넘침 0)');
  check(listInfo.week.every(r => r.width >= listInfo.weekLogWidth - 2), tag + ' 각 줄 폭 = 목록 너비 가득 (' + Math.min.apply(null, listInfo.week.map(r => r.width)) + ' / ' + listInfo.weekLogWidth + ')');
  check(listInfo.week.every(r => r.cancelText === '취소'), tag + ' 각 줄 오른쪽 취소 버튼 유지');
  const expYear = await page.evaluate(() => {
    const me = TG.auth.me();
    const ys = TG.missions.prayerYearStats(me.key, TG.today().slice(0, 4));
    return { totalSec: ys.totalSec, text: TG.missions.fmtPrayerDuration(ys.totalSec), count: ys.count, records: ys.records };
  });
  check(listInfo.yearTime === expYear.text && listInfo.yearCount === expYear.count + '회', tag + ' 기도 누적 카드 = 실제 기도 시간 합 ' + expYear.text + ' · ' + expYear.count + '회 (' + (expYear.records) + '건)');
  await overflow('완료 목록 시드 후');
  if (doShots) {
    await page.evaluate(() => { const sb = document.querySelector('#missionSheet .sheet-body'); if (sb) sb.scrollTop = sb.scrollHeight; });
    await sleep(250);
    await shot('prayer_log_rows_1225_87_390.png');
  }

  /* ---------- 6) 취소·초기화 동작 회귀 — 초기화는 DB 기록 유지(DELETE 0) ---------- */
  const delBefore = tPause.deletes;
  await page.evaluate(() => { TG.missions.prReset(); });
  await page.waitForSelector('#prResetOk', { visible: true, timeout: 4000 });
  await page.click('#prResetOk');
  await wait(() => !document.getElementById('prResetOk'), null, 4000);
  await sleep(350);
  const tReset = await tInfo();
  check(tReset.timer === '00:00' && tReset.st && tReset.st.recKey === '' && tReset.st.autoSaved === false && !tReset.st.running, tag + ' 초기화 → 로컬 00:00 · recKey 비움·정지');
  check(tReset.todayKeys.length === 1 && tReset.deletes === delBefore && !!tReset.dayRecs[t600.recKey] && tReset.dayRecs[t600.recKey].elapsedSec >= 930, tag + ' 초기화는 DB 완료 기록 유지 · DELETE 0 (' + tReset.todayKeys.length + '건 · ' + (tReset.dayRecs[t600.recKey] && tReset.dayRecs[t600.recKey].elapsedSec) + '초)');

  /* ---------- 7) mock DB만 사용 · 콘솔 에러 0 ---------- */
  const writes = await page.evaluate(() => window.__writes.map(x => x.m + ' ' + x.p));
  check(writes.every(p => /^[A-Z]+ together_/.test(p)), tag + ' mock DB만 사용(together_*) · 운영 Firebase 차단 (' + writes.length + '건)');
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
  console.log('\n=== 1225-87 기도미션 진동·초과 누적 브라우저 검증: ' + passed + ' 통과, ' + failed + ' 실패 · 콘솔에러 ' + results.errors.length + ' · 스크린샷 ' + results.shots.length + '장 ===');
  process.exit(failed || results.errors.length ? 1 : 0);
})().catch((e) => { console.error('브라우저 테스트 예외:', e); fs.writeFileSync(REPORT, JSON.stringify(Object.assign({ error: String((e && e.stack) || e) }, results), null, 2)); process.exit(1); });
