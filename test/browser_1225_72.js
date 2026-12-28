// 1225-72 브라우저 검증 — 동행부(TOGETHER): 기도 타이머 스톱워치(00:00 카운트업 · 10분 달성 후에도 계속 · 하루 누적 · 초기화 2단계 · 무음/무진동)
//  viewport: 390×844
//  - 로컬 목 DB로 기도 타이머 시작 → 00:00에서 올라가는지 확인
//  - 10:05 경과 시 자동 완료 기록 1회 저장 + 「10분 달성! 계속 기도 중」 배지 + 타이머는 계속(10:05 → 10:06 증가)
//  - 창을 닫고 다시 열어도(page.reload) 10:06+ 유지 · 계속 실행
//  - 팝업 닫고 재오픈 · 요약 카드 실시간 갱신 · 초기화 취소 시 유지 → 확인 시 00:00(DB 완료 기록 유지)
//  - 소리·진동(AudioContext · navigator.vibrate) 호출 0회 · 가로 넘침 0 · 콘솔 에러 0 · 앱 버전 1225-72
//  - 스크린샷: prayer_stopwatch_1225_72_390.png
// usage: node test/browser_1225_72.js
const fs = require('fs');
const path = require('path');
const http = require('http');
const puppeteer = require('/workspace/uilab/node_modules/puppeteer');

const ROOT = path.join(__dirname, '..');
const OUT = path.join(__dirname, 'shots');
const REPORT = path.join(__dirname, 'prayer_stopwatch_1225_72_report.json');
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
  var keep = false;
  try { keep = sessionStorage.getItem('__e2e_keep') === '1'; } catch (e) {}
  if (keep) { try { sessionStorage.removeItem('__e2e_keep'); } catch (e) {} }
  else { try { localStorage.clear(); sessionStorage.clear(); } catch (e) {} }
  var db = {};
  if (keep) { try { var raw = sessionStorage.getItem('__e2e_db'); if (raw) db = JSON.parse(raw); } catch (e) {} }
  window.__db = db; window.__net = []; window.__writes = []; window.__vib = 0; window.__ac = 0; window.__vibLog = [];
  Object.defineProperty(navigator, 'serviceWorker', { value: undefined, configurable: true });
  try {
    Object.defineProperty(navigator, 'vibrate', { value: function (p) { window.__vib++; window.__vibLog.push(p); return true; }, configurable: true });
  } catch (e) {}
  window.AudioContext = function () { window.__ac++; return { state: 'running', currentTime: 0, resume: function () { return Promise.resolve(); }, createBuffer: function () { return {}; }, createBufferSource: function () { return { connect: function () {}, start: function () {} }; }, createOscillator: function () { return {}; }, createGain: function () { return {}; } }; };
  window.webkitAudioContext = window.AudioContext;
  function persist() { try { sessionStorage.setItem('__e2e_db', JSON.stringify(db)); } catch (e) {} }
  function getPath(p) { let cur = db; for (const s of p.split('/').filter(Boolean)) { if (cur == null || typeof cur !== 'object') return null; cur = cur[s]; } return cur === undefined ? null : JSON.parse(JSON.stringify(cur)); }
  function setPath(p, v) {
    const seg = p.split('/').filter(Boolean); let cur = db;
    for (let i = 0; i < seg.length - 1; i++) { if (cur[seg[i]] == null || typeof cur[seg[i]] !== 'object') cur[seg[i]] = {}; cur = cur[seg[i]]; }
    if (v == null) delete cur[seg[seg.length - 1]]; else cur[seg[seg.length - 1]] = JSON.parse(JSON.stringify(v));
    persist();
  }
  persist();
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

const results = { checks: [], errors: [], shots: [] };
function check(ok, msg) { results.checks.push({ ok: !!ok, msg }); console.log('  ' + (ok ? '✓' : '✗') + ' ' + msg); }
const toSec = (s) => { const a = String(s || '').split(':').map(Number); if (a.length === 3) return a[0] * 3600 + a[1] * 60 + a[2]; if (a.length === 2) return a[0] * 60 + a[1]; return 0; };

async function run(browser, base) {
  const w = 390, h = 844, tag = '390';
  const page = await browser.newPage();
  const errs = [];
  page.on('console', (m) => { if (m.type() === 'error') errs.push('console: ' + m.text().slice(0, 300)); });
  page.on('pageerror', (e) => errs.push('pageerror: ' + String((e && e.message) || e).slice(0, 300)));
  await page.setViewport({ width: w, height: h, deviceScaleFactor: 2 });
  await page.evaluateOnNewDocument(stubPage);
  await page.setRequestInterception(true);
  page.on('request', (req) => { const u = req.url(); if (/^http:\/\/127\.0\.0\.1/.test(u) || /^data:/.test(u) || /^blob:/.test(u)) req.continue().catch(() => {}); else req.abort().catch(() => {}); });

  const shot = async (name) => { try { await page.evaluate(() => { const t = document.getElementById('toastRoot'); if (t) t.innerHTML = ''; }); } catch (e) {} await sleep(280); const file = path.join(OUT, name); await page.screenshot({ path: file }); results.shots.push(path.relative(ROOT, file)); console.log('  📸 ' + name); };
  const overflow = async (label) => {
    const r = await page.evaluate(() => {
      const sb = document.querySelector('#missionSheet .sheet-body');
      return { sw: document.documentElement.scrollWidth, iw: window.innerWidth, bw: document.body.scrollWidth, ssw: sb ? sb.scrollWidth : 0, scw: sb ? sb.clientWidth : 0 };
    });
    check(r.sw <= r.iw + 1 && r.bw <= r.iw + 1 && (!r.scw || r.ssw <= r.scw + 1), tag + ' ' + label + ' 가로 넘침 없음 (' + r.sw + ' ≤ ' + r.iw + (r.scw ? ' · 시트 ' + r.ssw + ' ≤ ' + r.scw : '') + ')');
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
    const tm = document.getElementById('prTimer');
    const st = JSON.parse(localStorage.getItem('together_timer_' + TG.auth.me().key) || 'null');
    const dbp = (window.__db.together_mission_prayer || {})[TG.auth.me().key] || {};
    const today = Object.keys(dbp[TG.today()] || {});
    return {
      timer: tm ? tm.textContent : null,
      timerCls: tm ? tm.className : null,
      timerColor: tm ? getComputedStyle(tm).color : null,
      state: (document.getElementById('prTimerState') || {}).textContent || null,
      doneBadge: (document.getElementById('prDoneBadge') || {}).textContent || null,
      overBadge: (document.getElementById('prOverBadge') || {}).textContent || null,
      fillW: document.getElementById('prProgressFill') ? document.getElementById('prProgressFill').style.width : null,
      fillDone: !!(document.getElementById('prProgressFill') && document.getElementById('prProgressFill').classList.contains('done')),
      startTxt: (document.getElementById('prStartBtn') || {}).textContent || null,
      startDis: !!(document.getElementById('prStartBtn') && document.getElementById('prStartBtn').disabled),
      pauseDis: !!(document.getElementById('prPauseBtn') && document.getElementById('prPauseBtn').disabled),
      st: st,
      todayRecs: today.length,
      rec: today.length ? dbp[TG.today()][today[0]] : null,
      posts: window.__writes.filter(x => x.m === 'POST' && x.p.indexOf('together_mission_prayer') >= 0).length,
      delPrayer: window.__writes.filter(x => x.m === 'DELETE' && x.p.indexOf('together_mission_prayer') >= 0).length,
      vib: window.__vib, ac: window.__ac, vibLog: window.__vibLog.slice(),
      today: TG.today()
    };
  });

  console.log('\n=== ' + tag + 'px ===');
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
  check(ver === '1225-72', tag + ' 앱 버전 1225-72 (' + ver + ')');
  const todayStr = await page.evaluate(() => TG.today());
  results.today = todayStr;

  /* ---------- 1) 미션 탭 → 기도 팝업 열기 · 초기 00:00 ---------- */
  await page.click('.bnav-btn[data-tab="mission"]');
  await page.waitForSelector('#prayerCard', { visible: true, timeout: 6000 });
  await sleep(250);
  const cardSub0 = await page.evaluate(() => document.getElementById('prayerCard').textContent);
  check(cardSub0.indexOf('10분 스톱워치로 기도해요') >= 0 || cardSub0.indexOf('미완료') >= 0 || cardSub0.indexOf('진행 중') >= 0, tag + ' 미션 내 미션 요약 카드 표시');
  await page.click('#prayerCard');
  await page.waitForSelector('#prTimer', { visible: true, timeout: 6000 });
  await sleep(300);
  let t = await tInfo();
  check(t.timer === '00:00', tag + ' 기도 팝업 초기 표시 00:00 (' + t.timer + ')');
  check(t.startTxt === '시작' && !t.startDis && t.pauseDis, tag + ' 초기 버튼 — 시작 활성 · 일시정지 비활성');
  check(!t.doneBadge && t.fillW === '0%', tag + ' 초기 진행률 0% · 완료 배지 없음');
  const cap = await page.evaluate(() => document.querySelector('.timer-caption').textContent);
  check(cap === '오늘 누적 기도 시간', tag + ' 캡션 「오늘 누적 기도 시간」');
  await overflow('기도 팝업 초기');

  /* ---------- 2) 시작 → 00:00에서 올라가는 스톱워치 ---------- */
  await page.click('#prStartBtn');
  await wait(() => TG.missions.prState().running === true, null, 4000);
  await sleep(1250);
  t = await tInfo();
  const vibBeforeComplete = t.vib;
  const secAfterStart = toSec(t.timer);
  check(secAfterStart >= 1 && secAfterStart <= 3, tag + ' 시작 → 00:00에서 증가 (00:01+ · ' + t.timer + ')');
  check(t.st && t.st.date === todayStr && t.st.running === true && typeof t.st.startedAt === 'number' && t.st.autoSaved === false, tag + ' localStorage 상태 { date, elapsedSec, running, startedAt, autoSaved } 저장');
  check(t.startDis && !t.pauseDis && t.startTxt === '기도 중', tag + ' 실행 중 — 시작 비활성(기도 중) · 일시정지 활성');

  /* ---------- 3) 10:05 경과 시뮬레이션 → 자동 완료 1회 + 「10분 달성! 계속 기도 중」 + 계속 진행 ---------- */
  const s1 = await page.evaluate(() => {
    const key = 'together_timer_' + TG.auth.me().key;
    const st = JSON.parse(localStorage.getItem(key));
    st.startedAt = Date.now() - 605000;
    localStorage.setItem(key, JSON.stringify(st));
    TG.missions.prTick();
    return { timer: document.getElementById('prTimer').textContent };
  });
  await sleep(250);
  let t105 = await tInfo();
  results.at1005 = { timer: t105.timer, rec: t105.rec, posts: t105.posts };
  check(toSec(t105.timer) >= 605 && toSec(t105.timer) <= 607, tag + ' 10:05 경과 표시 (' + t105.timer + ')');
  check(t105.doneBadge === '10분 달성! 계속 기도 중', tag + ' 「10분 달성! 계속 기도 중」 배지 표시');
  check(!!t105.overBadge && /^\+\d{2}:\d{2} 초과$/.test(t105.overBadge) && toSec(t105.overBadge.slice(1, 6)) >= 5, tag + ' 초과 배지 ' + t105.overBadge);
  check(t105.rec && t105.rec.sec === 600 && t105.todayRecs === 1 && t105.posts === 1, tag + ' 10분 도달 → 당일 완료 기록 정확히 1회 저장 (sec=' + (t105.rec && t105.rec.sec) + ' · posts=' + t105.posts + ')');
  check(t105.st.running === true, tag + ' 완료 처리 후에도 running=true 유지 (멈추지 않음)');
  check(t105.startDis && !t105.pauseDis, tag + ' 계속 실행 중 — 시작 비활성 · 일시정지 활성');
  check(t105.fillW === '100%' && t105.fillDone, tag + ' 진행률 100% · 완료 색(done) (' + t105.fillW + ')');
  check(t105.timerColor === 'rgb(13, 148, 136)', tag + ' 완료 타이머 색 틸 #0d9488 (' + t105.timerColor + ')');
  check(t105.state.indexOf('10분 달성! 계속 기도 중') >= 0, tag + ' 상태 문구 「10분 달성! 계속 기도 중」');
  check(t105.vib === vibBeforeComplete && t105.ac === 0, tag + ' 10분 달성 순간 소리·진동 0회 (달성 전후 vibrate ' + vibBeforeComplete + '→' + t105.vib + ' · AudioContext ' + t105.ac + ')');

  // 계속 진행 확인: 10:05 → 10:06 증가
  const beforeInc = toSec(t105.timer);
  await sleep(1150);
  const tNext = await tInfo();
  check(toSec(tNext.timer) >= beforeInc + 1 && tNext.st.running === true, tag + ' 완료 후에도 계속 진행 (' + t105.timer + ' → ' + tNext.timer + ' · running=' + tNext.st.running + ')');
  check(tNext.todayRecs === 1 && tNext.posts === 1, tag + ' 계속 진행 중 중복 완료 저장 0회 (기록 ' + tNext.todayRecs + '건 · posts ' + tNext.posts + ')');

  /* ---------- 4) 스크린샷 (10:05+ 달성 + 계속 진행 중) ---------- */
  await page.evaluate(() => { const sb = document.getElementById('sheetBody'); if (sb) sb.scrollTop = 0; });
  await sleep(250);
  await overflow('10:05 달성·계속 진행 중');
  await shot('prayer_stopwatch_1225_72_390.png');

  /* ---------- 5) 창을 닫고 다시 열기(page.reload) → 10:06+ 유지 · 계속 실행 ---------- */
  const preReloadSec = toSec((await tInfo()).timer);
  await page.evaluate(() => { sessionStorage.setItem('__e2e_keep', '1'); });
  await page.reload({ waitUntil: 'domcontentloaded', timeout: 15000 });
  await page.waitForSelector('#appShell', { visible: true, timeout: 12000 });
  await wait(() => window.TG && TG.auth && TG.auth.me && TG.auth.me() && TG.missions.sheetKey === 'prayer' && !!document.getElementById('prTimer'), null, 9000);
  await sleep(400);
  const tReload = await tInfo();
  results.afterReload = { preReloadSec, timer: tReload.timer, badge: tReload.doneBadge, running: tReload.st && tReload.st.running, recs: tReload.todayRecs };
  check(toSec(tReload.timer) >= 606 && toSec(tReload.timer) >= preReloadSec, tag + ' 창 닫고 다시 열어도 유지 — ' + tReload.timer + ' (10:06+ · 닫기 전 ' + preReloadSec + '초)');
  check(tReload.doneBadge === '10분 달성! 계속 기도 중' && tReload.st && tReload.st.running === true, tag + ' 다시 열어도 「10분 달성! 계속 기도 중」 배지 · 계속 실행');
  check(tReload.todayRecs === 1 && tReload.rec.sec === 600, tag + ' 다시 열어도 완료 기록 1건 유지 · 중복 저장 0');
  await sleep(1100);
  const tReload2 = await tInfo();
  check(toSec(tReload2.timer) >= toSec(tReload.timer) + 1, tag + ' 다시 연 뒤에도 계속 증가 (' + tReload.timer + ' → ' + tReload2.timer + ')');

  /* ---------- 6) 팝업 닫기 → 요약 카드 실시간 갱신 → 다시 열기 ---------- */
  await page.click('#sheetCloseBtn');
  await page.waitForSelector('#prTimer', { hidden: true, timeout: 5000 }).catch(() => {});
  await page.waitForSelector('#prayerCard', { visible: true, timeout: 5000 });
  await sleep(400);
  const card1 = await page.evaluate(() => ({ text: document.getElementById('prayerCard').textContent, time: (document.getElementById('missionPrayerTime') || {}).textContent || '' }));
  results.card = card1;
  check(card1.text.indexOf('10분 달성! 계속 기도 중') >= 0 && toSec(card1.time) >= 606, tag + ' 팝업 닫힘 → 요약 카드 「10분 달성! 계속 기도 중」 · ' + card1.time);
  await sleep(1100);
  const card2 = await page.evaluate(() => (document.getElementById('missionPrayerTime') || {}).textContent || '');
  check(toSec(card2) >= toSec(card1.time) + 1, tag + ' 요약 카드 시간 실시간 증가 (' + card1.time + ' → ' + card2 + ')');
  await page.click('#prayerCard');
  await page.waitForSelector('#prTimer', { visible: true, timeout: 5000 });
  await sleep(350);
  const tReopen = await tInfo();
  check(toSec(tReopen.timer) >= toSec(card2), tag + ' 팝업 재오픈 → 누적 시간 그대로 (' + tReopen.timer + ')');

  /* ---------- 7) 일시정지 → 초기화 취소 시 유지 → 확인 시 00:00 (DB 완료 기록 유지) ---------- */
  await page.click('#prPauseBtn');
  await wait(() => TG.missions.prState().running === false, null, 4000);
  await sleep(300);
  const tPaused = await tInfo();
  const pausedTimer = tPaused.timer;
  check(!tPaused.st.running && tPaused.startTxt === '계속' && !tPaused.startDis && tPaused.pauseDis, tag + ' 일시정지 → 정지·「계속」 버튼 활성 (' + pausedTimer + ')');
  await page.click('#prResetBtn');
  await page.waitForSelector('#prResetOk', { visible: true, timeout: 4000 });
  const resetModal = await page.evaluate(() => ({ text: document.getElementById('modalRoot').textContent, cancel: !!document.getElementById('prResetCancel'), ok: !!document.getElementById('prResetOk') }));
  check(resetModal.cancel && resetModal.ok && resetModal.text.indexOf('오늘 누적 기도 시간(' + pausedTimer + ')을 00:00으로 초기화할까요?') >= 0, tag + ' 초기화 클릭 → 확인 모달 「오늘 누적 기도 시간(' + pausedTimer + ')을 00:00으로 초기화할까요?」');
  await page.click('#prResetCancel');
  await page.waitForSelector('#prResetOk', { hidden: true, timeout: 4000 }).catch(() => {});
  await sleep(250);
  const tCancel = await tInfo();
  check(tCancel.timer === pausedTimer && tCancel.st && tCancel.st.elapsedSec >= toSec(pausedTimer) - 1 && !tCancel.st.running, tag + ' 초기화 취소 → 시간·상태 그대로 유지 (' + tCancel.timer + ')');
  check(tCancel.todayRecs === 1, tag + ' 초기화 취소 → DB 완료 기록 유지 (' + tCancel.todayRecs + '건)');
  await page.click('#prResetBtn');
  await page.waitForSelector('#prResetOk', { visible: true, timeout: 4000 });
  await page.click('#prResetOk');
  await wait(() => !document.getElementById('prResetOk'), null, 4000);
  await sleep(300);
  const tReset = await tInfo();
  results.afterReset = { timer: tReset.timer, state: tReset.state, st: tReset.st, recs: tReset.todayRecs, delPrayer: tReset.delPrayer };
  check(tReset.timer === '00:00', tag + ' 초기화 확인 → 00:00 (' + tReset.timer + ')');
  check(tReset.st && tReset.st.date === todayStr && tReset.st.elapsedSec === 0 && tReset.st.running === false && tReset.st.autoSaved === false, tag + ' 초기화 확인 → 상태 { 오늘 날짜, elapsedSec 0, 정지, autoSaved false }');
  check(tReset.startTxt === '시작' && !tReset.startDis && tReset.pauseDis && !tReset.doneBadge && tReset.fillW === '0%', tag + ' 초기화 후 시작 버튼 활성 · 완료 배지 없음 · 진행률 0%');
  check(tReset.todayRecs === 1 && tReset.delPrayer === 0, tag + ' 초기화는 이미 저장된 DB 완료 기록을 삭제하지 않음 (기록 ' + tReset.todayRecs + '건 · DELETE ' + tReset.delPrayer + '회)');
  await overflow('초기화 후 기도 팝업');
  const vibPatterns = tReset.vibLog || [];
  check(tReset.ac === 0 && vibPatterns.every((p) => p === 8), tag + ' 전체 동작 중 타이머 소리·진동 0회 (AudioContext ' + tReset.ac + ' · vibrate 패턴 ' + JSON.stringify(vibPatterns) + ' = 탭 8ms만)');

  /* ---------- 8) 콘솔 에러 ---------- */
  check(errs.length === 0, tag + ' 콘솔 에러 0 (' + errs.join(' | ') + ')');
  results.errors.push(...errs.map((e) => tag + ': ' + e));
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
  console.log('\n=== 1225-72 기도 타이머 스톱워치 브라우저 검증: ' + passed + ' 통과, ' + failed + ' 실패 · 콘솔에러 ' + results.errors.length + ' · 스크린샷 ' + results.shots.length + '장 ===');
  process.exit(failed || results.errors.length ? 1 : 0);
})().catch((e) => { console.error('브라우저 테스트 예외:', e); fs.writeFileSync(REPORT, JSON.stringify(Object.assign({ error: String((e && e.stack) || e) }, results), null, 2)); process.exit(1); });
