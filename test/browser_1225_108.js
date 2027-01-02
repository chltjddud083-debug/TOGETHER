// 1225-108 브라우저 검증 — 동행부(TOGETHER): 기도제목 전체선택/전체해제 · 자정 넘김 자동 리셋
//  viewport: 390×844 · 360×640 · 1280×800 · 로컬 mock DB만 사용(실제 Firebase 요청 0)
//  - 390/360/1280: 전체선택(일부만 선택 1/3 · 모두 해제 0/3) · 중복 클릭 쓰기 0 · 전체해제 · 항목 0개 숨김/비활성
//  - 오프라인 전체선택/전체해제 → 대기 큐(together_mission_pending_<key>) → 온라인 복귀 자동 전송(경로별 1회)
//  - 자정 넘김: 어제 dAt·레거시(dAt 없음/무효)만 자동 해제 · 오늘 dAt·t·o·c·다른 사람 항목 보존 · 1회 PATCH
//  - 리셋·전체선택/해제 중 타이머(#prTimer) 재렌더 없음 · 입력칸 포커스/초안 유지
//  - 가로 넘침 0 · 콘솔 에러 0 · 실제 Firebase 요청 0
//  스크린샷: prayer_titles_bulk_1225_108_390.png · prayer_titles_reset_1225_108_390.png
// usage: node test/browser_1225_108.js
const fs = require('fs');
const path = require('path');
const http = require('http');
const puppeteer = require('/workspace/uilab/node_modules/puppeteer');

const ROOT = path.join(__dirname, '..');
const OUT = path.join(__dirname, 'shots');
const REPORT = path.join(__dirname, 'prayer_bulk_reset_1225_108_report.json');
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
  window.__setPath = setPath;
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
    try { await clearToast(); await page.evaluate(() => { const c = document.getElementById('prayerTitlesCard'); if (c && c.scrollIntoView) c.scrollIntoView({ block: 'center' }); }); await sleep(320); } catch (e) {}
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
    const norm = (s) => String(s || '').replace(/\s+/g, ' ').trim();
    const me = TG.auth.me(); const key = me.key;
    const q = JSON.parse(localStorage.getItem(TG.missions.MQ_KEY_PREFIX + key) || '{}') || {};
    const bulk = document.getElementById('prayerTitlesBulk');
    const bAll = document.getElementById('prayerTitlesAllBtn');
    const bNone = document.getElementById('prayerTitlesNoneBtn');
    const card = document.getElementById('prayerTitlesCard');
    const sheetBody = document.getElementById('sheetBody');
    return {
      key: key, day: window.__day,
      q: q, qn: Object.keys(q).length,
      writes: window.__writes.slice(), net: window.__net.slice(),
      ptServer: window.__getPath('together_meta/prayer_titles/' + key) || {},
      ptLocal: TG.missions.prayerTitles(key),
      otherServer: window.__getPath('together_meta/prayer_titles/u_other108'),
      bulkHidden: bulk ? !!bulk.hidden : null,
      bulkDisplay: bulk ? getComputedStyle(bulk).display : null,
      hasBulk: !!bulk, hasAll: !!bAll, hasNone: !!bNone,
      allText: bAll ? norm(bAll.textContent) : '', noneText: bNone ? norm(bNone.textContent) : '',
      allDisabled: bAll ? bAll.disabled : null, noneDisabled: bNone ? bNone.disabled : null,
      allOnclick: bAll ? bAll.getAttribute('onclick') : '', noneOnclick: bNone ? bNone.getAttribute('onclick') : '',
      count: document.getElementById('prayerTitlesCount') ? norm(document.getElementById('prayerTitlesCount').textContent) : '',
      rows: card ? Array.from(card.querySelectorAll('#prayerTitlesList .prt-row')).map((r) => ({ id: r.getAttribute('data-id'), done: r.classList.contains('done'), box: r.querySelector('.prt-box') ? r.querySelector('.prt-box').textContent : '', text: norm(r.querySelector('.prt-text') ? r.querySelector('.prt-text').textContent : '') })) : [],
      empty: card ? !!card.querySelector('#prayerTitlesList .prt-empty') : false,
      timerSame: !!window.__timerRef && document.getElementById('prTimer') === window.__timerRef,
      inputSame: !!window.__inputRef && document.getElementById('prayerTitleInput') === window.__inputRef,
      activeId: document.activeElement ? document.activeElement.id : '',
      inputVal: document.getElementById('prayerTitleInput') ? document.getElementById('prayerTitleInput').value : '',
      sheetTxt: sheetBody ? norm(sheetBody.textContent) : '',
      sheet: sheetBody ? { sw: sheetBody.scrollWidth, cw: sheetBody.clientWidth } : null,
      cardBox: card ? (() => { const r = card.getBoundingClientRect(); return { l: r.left, r: r.right }; })() : null,
      docOverflow: document.documentElement.scrollWidth > window.innerWidth + 1 || document.body.scrollWidth > window.innerWidth + 1
    };
  });
  const writesTo = (arr, pref) => arr.filter((x) => x.m !== 'GET' && (x.p === pref || x.p.indexOf(pref + '/') === 0));
  const writesExact = (arr, p) => arr.filter((x) => x.m !== 'GET' && x.p === p);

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
  check(ver === '1225-108', tag + ' 앱 버전 1225-108 (' + ver + ')');

  /* ---------- 1) 시계·온라인 제어 + 초기화 ---------- */
  const setup = await page.evaluate(async () => {
    const key = TG.auth.me().key;
    window.__day = '2027-01-02';
    window.__fakeNow = Date.parse('2027-01-02T09:00:00+09:00');   // 항상 한국 시간 기준
    Date.now = function () { return window.__fakeNow; };
    TG.today = () => window.__day;
    window.__online = true;
    try { Object.defineProperty(navigator, 'onLine', { get: function () { return window.__online; }, configurable: true }); } catch (e) {}
    localStorage.removeItem('together_timer_' + key);
    localStorage.removeItem(TG.missions.QUEUE_KEY_PREFIX + key);
    localStorage.removeItem(TG.missions.MQ_KEY_PREFIX + key);
    await new Promise((r) => setTimeout(r, 200));
    return { key: key };
  });
  const key = setup.key;
  const PT = 'together_meta/prayer_titles/' + key;
  check(!!key, tag + ' 오너 세션 준비 (' + key + ')');

  const seedAndRefresh = async (col, other) => page.evaluate(async (a) => {
    const k = TG.missions; const key = TG.auth.me().key;
    const path = 'together_meta/prayer_titles/' + key;
    window.__setPath(path, a.col);
    if (a.other !== undefined) window.__setPath('together_meta/prayer_titles/u_other108', a.other);
    TG.db._lastRefresh = {};
    await k.refreshFromServer('prayer', 0, true);
    await new Promise((r) => setTimeout(r, 250));
  }, { col, other });

  const openPrayer = async () => {
    await page.evaluate(() => { if (TG.missions.sheetKey !== 'prayer') TG.missions.openMission('prayer'); });
    await page.waitForSelector('#prayerTitlesCard', { visible: true, timeout: 8000 });
    await sleep(320);
  };

  /* ---------- 2) 전체선택/전체해제 UI ---------- */
  const now0 = await page.evaluate(() => window.__fakeNow);
  const tYest = await page.evaluate(() => Date.parse('2027-01-01T22:00:00+09:00'));
  await seedAndRefresh({
    p1: { t: '첫째 기도제목', d: false, c: 101, dAt: null, o: 1 },
    p2: { t: '둘째 기도제목', d: true, c: 102, dAt: now0, o: 2 },
    p3: { t: '셋째 기도제목', d: false, c: 103, dAt: null, o: 3 }
  }, { ptOther108: { t: '남의 어제 기도', d: true, c: 1, dAt: tYest, o: 1 } });
  await page.click('.bnav-btn[data-tab="mission"]');
  await page.waitForSelector('#prayerCard', { visible: true, timeout: 6000 });
  await sleep(250);
  await openPrayer();
  let S = await state();
  check(S.hasBulk && S.bulkHidden === false && S.bulkDisplay !== 'none', tag + ' 기도 제목 카드 안에 전체선택/전체해제 버튼 줄 표시');
  check(S.allText === '전체선택' && S.noneText === '전체해제' && S.allOnclick === 'TG.missions.setAllPrayerTitles(true)' && S.noneOnclick === 'TG.missions.setAllPrayerTitles(false)', tag + ' 버튼 문구·onclick 전체선택/전체해제');
  check(S.allDisabled === false && S.noneDisabled === false && S.count === '1/3', tag + ' 일부만 선택(1/3) → 두 버튼 활성 · 카운트 1/3');
  check(!S.docOverflow && S.sheet && S.sheet.sw <= S.sheet.cw + 1 && S.cardBox && S.cardBox.l >= 0 && S.cardBox.r <= w + 1, tag + ' 버튼 줄 포함 가로 넘침 0 · 카드 뷰포트 안');
  check(S.rows.filter((r) => r.done).length === 1 && S.rows.find((r) => r.id === 'p2').box === '☑', tag + ' 초기 줄 상태 — p2 만 체크(☑)');
  if (doShots) await shot('prayer_titles_bulk_1225_108_390.png');

  /* 입력칸 포커스·타이머 참조 준비 */
  await setVal('#prayerTitleInput', '초안 유지');
  await page.focus('#prayerTitleInput');
  await page.evaluate(() => { window.__timerRef = document.getElementById('prTimer'); window.__inputRef = document.getElementById('prayerTitleInput'); });
  const focusPre = await page.evaluate(() => ({ id: document.activeElement && document.activeElement.id, val: document.getElementById('prayerTitleInput').value }));
  check(focusPre.id === 'prayerTitleInput' && focusPre.val === '초안 유지', tag + ' 준비 — 입력칸 포커스·초안 입력');

  /* 전체선택 — 일부만 선택된 상태 */
  const wSel0 = await page.evaluate(() => window.__writes.length);
  await page.click('#prayerTitlesAllBtn');
  await wait((a) => { const s = window.__getPath(a.pt) || {}; return s.p1 && s.p1.d === true && s.p3 && s.p3.d === true; }, { pt: PT }, 8000);
  await sleep(350);
  S = await state();
  const selW = S.writes.slice(wSel0).filter((x) => x.p.indexOf('together_meta/prayer_titles') === 0);
  check(selW.length === 1 && selW[0].m === 'PATCH' && selW[0].p === PT, tag + ' 전체선택 → 본인 prayer_titles/<key> 평탄 PATCH 1건');
  check(selW[0] && Object.keys(selW[0].body || {}).sort().join(',') === 'p1/d,p1/dAt,p3/d,p3/dAt', tag + ' 바뀌는 p1·p3 의 d·dAt 만 (이미 체크된 p2 제외)');
  check(selW[0] && selW[0].body['p1/d'] === true && selW[0].body['p3/d'] === true && selW[0].body['p1/dAt'] === now0 && selW[0].body['p3/dAt'] === now0, tag + ' 전체선택 값 = d:true · dAt:now');
  check(S.ptServer.p1.d === true && S.ptServer.p2.d === true && S.ptServer.p3.d === true && S.ptServer.p2.dAt === now0, tag + ' 서버 3항목 모두 체크 · p2 dAt 유지');
  check(S.ptServer.p1.t === '첫째 기도제목' && S.ptServer.p1.c === 101 && S.ptServer.p1.o === 1 && S.ptServer.p2.t === '둘째 기도제목' && S.ptServer.p3.o === 3, tag + ' 전체선택에도 t·o·c 보존');
  check(JSON.stringify(S.otherServer) === JSON.stringify({ ptOther108: { t: '남의 어제 기도', d: true, c: 1, dAt: tYest, o: 1 } }), tag + ' 다른 사람 기도 제목 변화 0');
  check(S.count === '3/3' && S.rows.every((r) => r.done && r.box === '☑'), tag + ' 전체선택 후 카운트 3/3 · 모든 줄 ☑');
  check(S.allDisabled === true && S.noneDisabled === false, tag + ' 모두 선택 → 전체선택 비활성 · 전체해제 활성');
  check(S.timerSame && S.inputSame && S.inputVal === '초안 유지', tag + ' 전체선택 후 시트 재렌더 없음 — 타이머·입력칸 요소·초안 유지');

  /* 중복 클릭 → 쓰기 0 */
  const wSel1 = await page.evaluate(() => window.__writes.length);
  await page.evaluate(() => { const b = document.getElementById('prayerTitlesAllBtn'); if (b) b.click(); });
  const dupRet = await page.evaluate(async () => await TG.missions.setAllPrayerTitles(true));
  await sleep(350);
  S = await state();
  check(dupRet === false && S.writes.slice(wSel1).filter((x) => x.p.indexOf('together_meta') === 0).length === 0, tag + ' 모두 선택 상태에서 전체선택 재클릭·재호출 → DB 쓰기 0건');

  /* 전체해제 */
  const wNone0 = await page.evaluate(() => window.__writes.length);
  await page.click('#prayerTitlesNoneBtn');
  await wait((a) => { const s = window.__getPath(a.pt) || {}; return s.p1 && s.p1.d === false && s.p2 && s.p2.d === false && s.p3 && s.p3.d === false; }, { pt: PT }, 8000);
  await sleep(350);
  S = await state();
  const noneW = S.writes.slice(wNone0).filter((x) => x.p.indexOf('together_meta/prayer_titles') === 0);
  check(noneW.length === 1 && noneW[0].m === 'PATCH' && noneW[0].p === PT, tag + ' 전체해제 → 평탄 PATCH 1건');
  check(noneW[0] && Object.keys(noneW[0].body || {}).sort().join(',') === 'p1/d,p1/dAt,p2/d,p2/dAt,p3/d,p3/dAt', tag + ' 체크된 3항목 모두 d·dAt PATCH');
  check(noneW[0] && noneW[0].body['p1/d'] === false && noneW[0].body['p1/dAt'] === null && noneW[0].body['p2/d'] === false && noneW[0].body['p2/dAt'] === null && noneW[0].body['p3/d'] === false && noneW[0].body['p3/dAt'] === null, tag + ' 전체해제 값 = d:false · dAt:null');
  check(S.ptServer.p1.d === false && S.ptServer.p2.d === false && S.ptServer.p3.d === false && S.ptServer.p1.dAt === undefined && S.ptServer.p2.dAt === undefined && S.ptServer.p3.dAt === undefined, tag + ' 서버 3항목 해제 · dAt 제거');
  check(S.ptServer.p1.t === '첫째 기도제목' && S.ptServer.p2.t === '둘째 기도제목' && S.ptServer.p3.o === 3, tag + ' 전체해제에도 t·o·c 보존');
  check(S.count === '0/3' && S.rows.every((r) => !r.done && r.box === '☐'), tag + ' 전체해제 후 카운트 0/3 · 모든 줄 ☐');
  check(S.allDisabled === false && S.noneDisabled === true, tag + ' 모두 해제 → 전체해제 비활성 · 전체선택 활성');
  check(S.timerSame && S.inputSame && S.inputVal === '초안 유지', tag + ' 전체해제 후에도 타이머·입력칸 요소·초안 유지');
  const wNone1 = await page.evaluate(() => window.__writes.length);
  const noneRet = await page.evaluate(async () => await TG.missions.setAllPrayerTitles(false));
  await sleep(300);
  S = await state();
  check(noneRet === false && S.writes.slice(wNone1).filter((x) => x.p.indexOf('together_meta') === 0).length === 0, tag + ' 모두 해제 상태에서 전체해제 재호출 → DB 쓰기 0건');

  /* 모두 해제된 상태에서 전체선택 */
  const wSel2 = await page.evaluate(() => window.__writes.length);
  await page.click('#prayerTitlesAllBtn');
  await wait((a) => { const s = window.__getPath(a.pt) || {}; return s.p1 && s.p1.d === true && s.p2 && s.p2.d === true && s.p3 && s.p3.d === true; }, { pt: PT }, 8000);
  await sleep(300);
  S = await state();
  const selW2 = S.writes.slice(wSel2).filter((x) => x.p === PT);
  check(selW2.length === 1 && Object.keys(selW2[0].body || {}).sort().join(',') === 'p1/d,p1/dAt,p2/d,p2/dAt,p3/d,p3/dAt' && selW2[0].body['p2/dAt'] === now0, tag + ' 모두 해제(0/3)에서 전체선택 → 3항목 6키 PATCH · dAt:now');
  check(S.count === '3/3' && S.allDisabled === true && S.noneDisabled === false, tag + ' 전체선택 후 3/3 · 버튼 상태 갱신');

  /* 항목 0개 → 숨김·비활성 */
  await seedAndRefresh({}, undefined);
  await sleep(200);
  S = await state();
  check(S.hasBulk && S.bulkHidden === true && S.bulkDisplay === 'none' && S.allDisabled === true && S.noneDisabled === true, tag + ' 항목 0개 → 버튼 줄 숨김·두 버튼 비활성');
  check(S.empty && S.rows.length === 0, tag + ' 항목 0개 → 빈 안내·줄 0');
  const wZero = await page.evaluate(() => window.__writes.length);
  const zeroRet = await page.evaluate(async () => await TG.missions.setAllPrayerTitles(true));
  await sleep(250);
  S = await state();
  check(zeroRet === false && S.writes.slice(wZero).filter((x) => x.p.indexOf('together_meta') === 0).length === 0, tag + ' 항목 0개에서 전체선택 호출 → 쓰기 0건');

  /* ---------- 3) 오프라인 전체선택/전체해제 → 대기 큐 → 온라인 복귀 전송 ---------- */
  await seedAndRefresh({
    o1: { t: '오프1', d: false, c: 1, dAt: null, o: 1 },
    o2: { t: '오프2', d: false, c: 2, dAt: null, o: 2 },
    o3: { t: '오프3', d: false, c: 3, dAt: null, o: 3 }
  }, undefined);
  await sleep(200);
  await page.evaluate(() => { window.__online = false; localStorage.removeItem(TG.missions.MQ_KEY_PREFIX + TG.auth.me().key); });
  const wOff0 = await page.evaluate(() => window.__writes.length);
  await page.click('#prayerTitlesAllBtn');
  await wait((k) => { const q = JSON.parse(localStorage.getItem(TG.missions.MQ_KEY_PREFIX + k) || '{}'); return Object.keys(q).length === 6; }, key, 8000);
  await sleep(350);
  S = await state();
  check(S.ptLocal.every((x) => x.d === true) && S.count === '3/3' && S.rows.every((r) => r.done), tag + ' 오프라인 전체선택 → 로컬·화면 즉시 3/3');
  check(S.writes.slice(wOff0).filter((x) => x.p.indexOf('together_meta') === 0).length === 0, tag + ' 오프라인 전체선택 → 서버 요청 0건');
  check(S.qn === 6 && S.q[PT + '/o1/d'] && S.q[PT + '/o1/d'].op === 'PUT' && S.q[PT + '/o1/d'].value === true && S.q[PT + '/o1/dAt'].op === 'PUT' && S.q[PT + '/o1/dAt'].value === now0, tag + ' 대기 큐 6항목 = <id>/d PUT true · <id>/dAt PUT now');
  check(!S.ptServer.o1 || S.ptServer.o1.d === false, tag + ' 오프라인 중 서버는 미체크 유지');
  await page.click('#prayerTitlesNoneBtn');
  await wait((k) => { const q = JSON.parse(localStorage.getItem(TG.missions.MQ_KEY_PREFIX + k) || '{}'); return q['together_meta/prayer_titles/' + k + '/o1/d'] && q['together_meta/prayer_titles/' + k + '/o1/d'].value === false && Object.keys(q).length === 6; }, key, 8000);
  await sleep(300);
  S = await state();
  check(S.ptLocal.every((x) => x.d === false) && S.qn === 6 && S.q[PT + '/o1/dAt'].op === 'DELETE' && S.q[PT + '/o3/dAt'].op === 'DELETE', tag + ' 이어서 오프라인 전체해제 → 대기 6항목 유지 · d PUT false · dAt DELETE');
  await page.click('#prayerTitlesAllBtn');
  await sleep(400);
  S = await state();
  check(S.qn === 6 && S.q[PT + '/o1/d'].value === true && S.q[PT + '/o2/dAt'].value === now0 && S.count === '3/3', tag + ' 오프라인 재선택 → 여전히 6항목(병합) · 최종 true');
  const wOn0 = await page.evaluate(() => window.__writes.length);
  await page.evaluate(() => { window.__online = true; window.dispatchEvent(new Event('online')); });
  await wait((a) => {
    const q = JSON.parse(localStorage.getItem(TG.missions.MQ_KEY_PREFIX + a.k) || '{}');
    const s = window.__getPath(a.pt) || {};
    return Object.keys(q).length === 0 && s.o1 && s.o1.d === true && s.o2 && s.o2.d === true && s.o3 && s.o3.d === true;
  }, { k: key, pt: PT }, 12000);
  await sleep(500);
  S = await state();
  const onW = S.writes.slice(wOn0);
  check(S.qn === 0 && S.ptServer.o1.d === true && S.ptServer.o2.d === true && S.ptServer.o3.d === true && S.ptServer.o1.dAt === now0 && S.ptServer.o3.dAt === now0, tag + ' 온라인 복귀 → 자동 전송 · 서버 3항목 체크·dAt 반영 · 큐 비움');
  check(writesExact(onW, PT + '/o1/d').length === 1 && writesExact(onW, PT + '/o2/d').length === 1 && writesExact(onW, PT + '/o3/d').length === 1, tag + ' 연속 토글 병합 → 항목별 d 경로 서버 요청 정확히 1회');
  check(S.ptServer.o1.t === '오프1' && S.ptServer.o1.o === 1 && S.ptServer.o2.c === 2, tag + ' 온라인 전송에도 t·o·c 보존');

  /* ---------- 4) 자정 넘김 자동 리셋 ---------- */
  const tPrevDay = await page.evaluate(() => Date.parse('2027-01-01T22:00:00+09:00'));
  const tTodayStart = await page.evaluate(() => Date.parse('2027-01-02T00:00:00+09:00'));
  await page.evaluate(() => { window.__day = '2027-01-02'; });
  await seedAndRefresh({
    r1: { t: '어제 체크', d: true, c: 11, dAt: tPrevDay, o: 1 },
    r2: { t: '오늘 체크', d: true, c: 12, dAt: tTodayStart, o: 2 },
    r3: { t: '레거시 없음', d: true, c: 13, o: 3 },
    r4: { t: '레거시 무효', d: true, c: 14, dAt: 0, o: 4 },
    r5: { t: '어제 해제됨', d: false, c: 15, dAt: tPrevDay, o: 5 }
  }, { ptOther108: { t: '남의 어제 기도', d: true, c: 1, dAt: tPrevDay, o: 1 } });
  /* 시드 직후 서버 상태를 다시 어제 체크로 되돌린다(다른 기기가 어제 체크해 올린 상황) */
  await page.evaluate((a) => {
    window.__setPath(a.pt, a.col);
  }, { pt: PT, col: {
    r1: { t: '어제 체크', d: true, c: 11, dAt: tPrevDay, o: 1 },
    r2: { t: '오늘 체크', d: true, c: 12, dAt: tTodayStart, o: 2 },
    r3: { t: '레거시 없음', d: true, c: 13, o: 3 },
    r4: { t: '레거시 무효', d: true, c: 14, dAt: 0, o: 4 },
    r5: { t: '어제 해제됨', d: false, c: 15, dAt: tPrevDay, o: 5 }
  } });
  await page.evaluate(() => { window.__timerRef = document.getElementById('prTimer'); });
  await setVal('#prayerTitleInput', '리셋 초안');
  await page.focus('#prayerTitleInput');
  const focusRstPre = await page.evaluate(() => ({ id: document.activeElement && document.activeElement.id, val: document.getElementById('prayerTitleInput').value }));
  check(focusRstPre.id === 'prayerTitleInput' && focusRstPre.val === '리셋 초안', tag + ' 준비 — 리셋 전 입력칸 포커스·초안');
  const wRst0 = await page.evaluate(() => window.__writes.length);
  await page.evaluate(async () => { TG.db._lastRefresh = {}; await TG.missions.refreshFromServer('prayer', 0, true); });
  await wait((a) => {
    const s = window.__getPath(a.pt) || {};
    return s.r1 && s.r1.d === false && s.r3 && s.r3.d === false && s.r4 && s.r4.d === false;
  }, { pt: PT }, 12000);
  await sleep(500);
  S = await state();
  const rstW = S.writes.slice(wRst0).filter((x) => x.p.indexOf('together_meta/prayer_titles') === 0 && !(x.m === 'PUT' && x.body && x.body.t === '오늘 체크'));
  const rstPatch = rstW.filter((x) => x.m === 'PATCH' && x.p === PT);
  check(rstPatch.length === 1 && Object.keys(rstPatch[0].body || {}).sort().join(',') === 'r1/d,r1/dAt,r3/d,r3/dAt,r4/d,r4/dAt', tag + ' 자정 넘김 자동 리셋 → 어제·레거시(r1·r3·r4)만 평탄 PATCH 1건');
  check(rstPatch[0] && rstPatch[0].body['r1/d'] === false && rstPatch[0].body['r1/dAt'] === null && rstPatch[0].body['r3/d'] === false && rstPatch[0].body['r3/dAt'] === null && rstPatch[0].body['r4/d'] === false, tag + ' 리셋 값 = d:false · dAt:null');
  check(S.ptServer.r1.d === false && S.ptServer.r1.dAt === undefined && S.ptServer.r3.d === false && S.ptServer.r4.d === false, tag + ' 서버 r1·r3·r4 자동 해제 · dAt 제거');
  check(S.ptServer.r2.d === true && S.ptServer.r2.dAt === tTodayStart, tag + ' 오늘 체크 r2 는 dAt 그대로 유지');
  check(S.ptServer.r5.d === false && S.ptServer.r5.dAt === tPrevDay, tag + ' 이미 해제된 r5 는 건드리지 않음');
  check(S.ptServer.r1.t === '어제 체크' && S.ptServer.r1.c === 11 && S.ptServer.r1.o === 1 && S.ptServer.r4.o === 4 && S.ptServer.r5.t === '어제 해제됨', tag + ' 리셋에도 t·o·c 전부 보존');
  check(JSON.stringify(S.otherServer) === JSON.stringify({ ptOther108: { t: '남의 어제 기도', d: true, c: 1, dAt: tPrevDay, o: 1 } }), tag + ' 다른 사람의 어제 체크 기도 제목은 그대로');
  check(S.count === '1/5' && S.rows.filter((r) => r.done).length === 1 && S.rows.find((r) => r.id === 'r2').done === true && S.rows.find((r) => r.id === 'r1').done === false, tag + ' 자동 리셋 후 화면 1/5 · r2 만 체크');
  check(S.inputVal === '리셋 초안', tag + ' 서버 동기화 자동 리셋 뒤에도 입력칸 초안 유지');
  if (doShots) await shot('prayer_titles_reset_1225_108_390.png');
  /* 중복 실행 방지 */
  const wDup0 = await page.evaluate(() => window.__writes.length);
  await page.evaluate(async () => {
    await TG.missions.resetStalePrayerTitles();
    TG.missions.prTick();
    document.dispatchEvent(new Event('visibilitychange'));
  });
  await sleep(700);
  S = await state();
  check(S.writes.slice(wDup0).filter((x) => x.m !== 'GET' && x.p.indexOf('together_meta/prayer_titles') === 0).length === 0, tag + ' 같은 날 반복 호출·틱·포그라운드 이벤트 → 추가 리셋 쓰기 0건');
  const otherCall = await page.evaluate(async () => {
    const w0 = window.__writes.length;
    const r = await TG.missions.resetStalePrayerTitles('u_other108', window.__day);
    return { r, n: window.__writes.slice(w0).filter((x) => x.m !== 'GET').length };
  });
  check(otherCall.r && otherCall.r.changed === 0 && otherCall.n === 0, tag + ' 다른 사람 키로 호출 → 아무것도 하지 않음(쓰기 0)');

  /* ---------- 5) 자정 넘김 감지(prTick) — 오늘 체크도 날이 바뀌면 자동 해제 · 타이머·포커스 유지 ---------- */
  await page.evaluate(() => { window.__timerRef = document.getElementById('prTimer'); window.__inputRef = document.getElementById('prayerTitleInput'); });
  await setVal('#prayerTitleInput', '자정 초안');
  await page.focus('#prayerTitleInput');
  const focusMidPre = await page.evaluate(() => ({ id: document.activeElement && document.activeElement.id, val: document.getElementById('prayerTitleInput').value }));
  check(focusMidPre.id === 'prayerTitleInput' && focusMidPre.val === '자정 초안', tag + ' 준비 — 자정 넘김 전 입력칸 포커스·초안');
  const wMid0 = await page.evaluate(() => window.__writes.length);
  await page.evaluate(() => {
    window.__day = '2027-01-03';
    window.__fakeNow = Date.parse('2027-01-03T00:05:00+09:00');
    TG.missions.prTick();   // 자정 넘김 감지 — 서버 재조회 없이 도는 틱 경로
  });
  await wait((a) => { const s = window.__getPath(a.pt) || {}; return s.r2 && s.r2.d === false; }, { pt: PT }, 12000);
  await sleep(500);
  S = await state();
  const midPatch = S.writes.slice(wMid0).filter((x) => x.m === 'PATCH' && x.p === PT);
  check(midPatch.length === 1 && Object.keys(midPatch[0].body || {}).sort().join(',') === 'r2/d,r2/dAt', tag + ' 날짜가 2027-01-03 으로 바뀌자 prTick → r2 만 자동 해제 PATCH 1건');
  check(S.ptServer.r2.d === false && S.ptServer.r2.dAt === undefined && S.ptServer.r2.t === '오늘 체크' && S.ptServer.r2.o === 2, tag + ' 서버 r2 해제 · t·o 보존');
  check(S.count === '0/5' && S.allDisabled === false && S.noneDisabled === true, tag + ' 자정 넘김 후 화면 0/5 · 버튼 상태 갱신');
  check(S.timerSame && S.inputSame && S.activeId === 'prayerTitleInput' && S.inputVal === '자정 초안', tag + ' 자정 넘김 리셋에도 시트 재렌더 없음 — 타이머·포커스·초안 유지');

  /* ---------- 5b) 포그라운드 복귀(visibilitychange) 자동 리셋 ---------- */
  const wFg0 = await page.evaluate((a) => {
    const key = TG.auth.me().key;
    const cur = window.__getPath(a.pt) || {};
    cur.q1 = { t: '복귀 어제 체크', d: true, c: 51, dAt: a.yest, o: 9 };
    window.__setPath(a.pt, cur);
    if (!TG.data.together_meta) TG.data.together_meta = {};
    if (!TG.data.together_meta.prayer_titles) TG.data.together_meta.prayer_titles = {};
    TG.data.together_meta.prayer_titles[key] = JSON.parse(JSON.stringify(cur));
    TG.missions.refreshPrayerTitlesCard();
    return window.__writes.length;
  }, { pt: PT, yest: tPrevDay });
  await page.evaluate(() => { TG.db._lastRefresh = {}; document.dispatchEvent(new Event('visibilitychange')); });
  await wait((a) => { const s = window.__getPath(a.pt) || {}; return s.q1 && s.q1.d === false; }, { pt: PT }, 12000);
  await sleep(500);
  S = await state();
  const fgPatch = S.writes.slice(wFg0).filter((x) => x.m === 'PATCH' && x.p === PT);
  check(fgPatch.length === 1 && Object.keys(fgPatch[0].body || {}).sort().join(',') === 'q1/d,q1/dAt', tag + ' 포그라운드 복귀(visibilitychange) → 어제 체크 q1 자동 해제 PATCH 1건');
  check(S.ptServer.q1.d === false && S.ptServer.q1.dAt === undefined && S.ptServer.q1.t === '복귀 어제 체크' && S.ptServer.q1.c === 51 && S.ptServer.q1.o === 9, tag + ' 포그라운드 리셋 서버 반영 · t·c·o 보존');
  check(S.timerSame && S.inputSame && S.inputVal === '자정 초안', tag + ' 포그라운드 리셋에도 타이머·입력칸·초안 유지');

  /* ---------- 6) 안전 점검 ---------- */
  /* 잘못 눌러도 남의 트리 쓰기 없음 — 기도 제목 관련 쓰기 경로 전수 확인 */
  const allW = await page.evaluate(() => window.__writes.map((x) => x.m + ' ' + x.p));
  check(allW.filter((x) => /together_meta\/prayer_titles/.test(x)).every((x) => x.indexOf('together_meta/prayer_titles/' + key) >= 0 || x.indexOf('together_meta/prayer_titles/u_other108') < 0), tag + ' 기도 제목 쓰기는 내 트리만 (' + allW.length + '건)');
  check(allW.every((x) => /^[A-Z]+ together_/.test(x)), tag + ' mock DB만 사용(together_*)');
  check(externalReqs.length === 0, tag + ' 실제 Firebase 요청 0 (' + externalReqs.length + ')');
  check(errs.length === 0, tag + ' 콘솔 에러 0 (' + errs.join(' | ') + ')');
  results.errors.push(...errs.map((e) => tag + ': ' + e));
  S = await state();
  check(!S.docOverflow, tag + ' 최종 가로 넘침 0');
  results.viewports[tag] = { writes: allW.length, net: (await page.evaluate(() => window.__net.length)) };
  await page.close();
}

(async () => {
  fs.mkdirSync(OUT, { recursive: true });
  const { srv, port } = await serve(ROOT);
  const base = 'http://127.0.0.1:' + port + '/';
  process.env.LD_LIBRARY_PATH = '/workspace/.apt/root/usr/lib/x86_64-linux-gnu:/workspace/libdl/root/usr/lib/x86_64-linux-gnu';
  process.env.FONTCONFIG_PATH = process.env.FONTCONFIG_PATH || '/workspace/.apt/root/etc/fonts';
  const browser = await puppeteer.launch({ headless: 'new', executablePath: CHROME, protocolTimeout: 240000, args: ['--no-sandbox', '--disable-dev-shm-usage', '--disable-gpu', '--hide-scrollbars', '--font-render-hinting=none', '--no-zygote'] });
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
  console.log('\n=== 1225-108 기도제목 전체선택·자정 리셋 브라우저 검증: ' + passed + ' 통과, ' + failed + ' 실패 · 콘솔에러 ' + results.errors.length + ' · 스크린샷 ' + results.shots.length + '장 ===');
  process.exit(failed || results.errors.length ? 1 : 0);
})().catch((e) => { console.error('브라우저 테스트 예외:', e); fs.writeFileSync(REPORT, JSON.stringify(Object.assign({ error: String((e && e.stack) || e) }, results), null, 2)); process.exit(1); });
