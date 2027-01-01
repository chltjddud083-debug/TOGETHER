// 1225-103 브라우저 검증 — 동행부(TOGETHER): 다른 미션 오프라인 대기 큐(자동 재동기화)
//  viewport: 390×844 · 360×640 · 로컬 mock DB만 사용(실제 Firebase 요청 0)
//  - ① 성경읽기: 오프라인 맥체인 체크→해제→재체크(같은 경로 최신 상태 2항목만) + 오늘의 말씀 체크
//        → 「📴 오프라인 저장 대기」 안내 → 온라인 복귀 자동 업로드(슬롯 경로 요청 1회) → 서버 반영·큐 비움
//  - ② 감사일기: 오프라인 작성(tmpm_ 임시 키 즉시 표시) → 같은 임시 항목 수정(큐 병합) → 온라인 POST 정확히 1회
//        → 오프라인 작성 후 삭제 → 서버 POST 0건
//  - ③ 조각말씀: 오프라인 작성(tmpm_) → 온라인 POST 1회 · 중복 0
//  - ④ 기도 제목: 오프라인 추가 → 드래그 순서 변경 → 체크 → 온라인 반영(추가·순서·체크)
//  - 가로 넘침 0 · 콘솔 에러 0 · 실제 Firebase 요청 0
//  스크린샷: mission_offline_mcheyne_1225_103_390.png · thanks_offline_1225_103_390.png · prayer_titles_offline_1225_103_390.png
// usage: node test/browser_1225_103.js
const fs = require('fs');
const path = require('path');
const http = require('http');
const puppeteer = require('/workspace/uilab/node_modules/puppeteer');

const ROOT = path.join(__dirname, '..');
const OUT = path.join(__dirname, 'shots');
const REPORT = path.join(__dirname, 'mission_offline_queue_1225_103_report.json');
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
  const setValArea = async (sel, val) => {
    await page.waitForSelector(sel, { timeout: 6000 });
    await page.$eval(sel, (el, v) => {
      const proto = HTMLTextAreaElement.prototype;
      const setter = Object.getOwnPropertyDescriptor(proto, 'value').set;
      setter.call(el, v);
      el.dispatchEvent(new Event('input', { bubbles: true }));
      el.dispatchEvent(new Event('change', { bubbles: true }));
    }, val);
  };
  const confirmOk = async () => {
    await page.waitForSelector('#confirmOk', { timeout: 6000 });
    await page.click('#confirmOk');
    await sleep(250);
  };
  const closeSheet = async () => {
    try { await page.click('#sheetCloseBtn'); } catch (e) {}
    try { await wait(() => !document.getElementById('missionSheet'), null, 5000); } catch (e) {}
    await sleep(200);
  };
  const state = () => page.evaluate(() => {
    const norm = (s) => String(s || '').replace(/\s+/g, ' ').trim();
    const me = TG.auth.me();
    const key = me.key;
    const day = window.__day;
    const q = JSON.parse(localStorage.getItem(TG.missions.MQ_KEY_PREFIX + key) || '{}') || {};
    const sheetBody = document.getElementById('sheetBody');
    const noteEls = Array.from(document.querySelectorAll('.mq-offline-note')).filter((e) => e.style.display !== 'none');
    return {
      key: key, day: day, q: q, qn: Object.keys(q).length,
      writes: window.__writes.slice(), net: window.__net.slice(),
      mcServer: window.__getPath('together_mission_mcheyne/' + key + '/' + day) || {},
      tbServer: window.__getPath('together_mission_mcheyne/' + key + '/_todayBible/' + day),
      thanksServer: window.__getPath('together_mission_thanks') || {},
      pieceServer: window.__getPath('together_mission_piece') || {},
      ptServer: window.__getPath('together_meta/prayer_titles/' + key),
      mcState: TG.missions.mcheyneState(key, day),
      tbState: TG.missions.todayBibleState(key, day),
      localThanks: TG.data.together_mission_thanks || {},
      localPiece: TG.data.together_mission_piece || {},
      localPt: TG.missions.prayerTitles(key),
      notes: noteEls.map((e) => norm(e.textContent)),
      sheetNote: sheetBody && sheetBody.querySelector('.mq-offline-note') ? norm(sheetBody.querySelector('.mq-offline-note').textContent) : '',
      sheetTxt: sheetBody ? norm(sheetBody.textContent) : '',
      sheet: sheetBody ? { sw: sheetBody.scrollWidth, cw: sheetBody.clientWidth } : null,
      docOverflow: document.documentElement.scrollWidth > window.innerWidth + 1 || document.body.scrollWidth > window.innerWidth + 1
    };
  });
  const writesTo = (arr, pref) => arr.filter((x) => x.m !== 'GET' && x.p.indexOf(pref) === 0);
  const postsTo = (arr, p) => arr.filter((x) => x.m === 'POST' && x.p === p);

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
  check(ver === '1225-103', tag + ' 앱 버전 1225-103 (' + ver + ')');

  /* ---------- 1) 시계·온라인 제어 + 초기화 ---------- */
  const setup = await page.evaluate(async () => {
    const key = TG.auth.me().key;
    window.__day = '2027-01-02';
    window.__fakeNow = new Date(2027, 0, 2, 9, 0, 0).getTime();
    Date.now = function () { return window.__fakeNow; };
    TG.today = () => window.__day;
    window.__online = true;
    try { Object.defineProperty(navigator, 'onLine', { get: function () { return window.__online; }, configurable: true }); } catch (e) {}
    localStorage.removeItem('together_timer_' + key);
    localStorage.removeItem(TG.missions.QUEUE_KEY_PREFIX + key);
    localStorage.removeItem(TG.missions.MQ_KEY_PREFIX + key);
    await new Promise(r => setTimeout(r, 200));
    return { key: key };
  });
  const key = setup.key;
  check(!!key, tag + ' 오너 세션 준비 (' + key + ')');

  /* ---------- 2) 성경읽기: 오프라인 맥체인·오늘의 말씀 토글 → 최신 상태 병합 → 온라인 복귀 ---------- */
  await page.click('.bnav-btn[data-tab="mission"]');
  await page.waitForSelector('#mcheyneCard', { visible: true, timeout: 6000 });
  await sleep(250);
  await page.click('#mcheyneCard');
  await page.waitForSelector('#mcChk0', { visible: true, timeout: 6000 });
  await sleep(300);
  let S = await state();
  check(S.qn === 0 && S.mcState.every((x) => !x) && !S.sheetNote, tag + ' 미션 대기 큐 0 · 맥체인 초기 미체크 · 안내 없음');
  check(!!(await page.$('#mcTodayBibleChk')), tag + ' 오늘의 말씀 행 존재 (2027-01-02)');

  await page.evaluate(() => { window.__online = false; });
  const wMc0 = await page.evaluate(() => window.__writes.length);
  await page.click('#mcChk0');
  await wait((k) => {
    const q = JSON.parse(localStorage.getItem(TG.missions.MQ_KEY_PREFIX + k) || '{}');
    return Object.keys(q).length === 2 && q['together_mission_mcheyne/' + k + '/' + window.__day + '/0'] && q['together_mission_mcheyne/' + k + '/' + window.__day + '/0'].op === 'PUT';
  }, key, 8000);
  await sleep(300);
  S = await state();
  const dayKey = S.day;
  const row0Done = await page.evaluate(() => { const r = document.querySelector('#sheetBody .mc-read-row[data-idx="0"]'); return !!(r && r.classList.contains('done')); });
  check(S.mcState[0] === true && row0Done, tag + ' 오프라인 맥체인 체크 → 로컬·화면 즉시 ✓');
  check(writesTo(S.writes.slice(wMc0), 'together_mission_mcheyne').length === 0 && !S.mcServer['0'], tag + ' 오프라인 체크 — 서버 기록·요청 0건');
  check(S.qn === 2 && Object.keys(S.q).sort().join('|') === ['together_mission_mcheyne/' + key + '/' + dayKey + '/0', 'together_mission_mcheyne/' + key + '/' + dayKey + '/_meta/0'].sort().join('|'), tag + ' 대기 큐 2항목(슬롯 · _meta/<i>)만');
  check(S.sheetNote.indexOf('📴 오프라인 저장 대기 2건 · 연결되면 자동 저장돼요') >= 0, tag + ' 시트 안내 "' + S.sheetNote + '"');
  check(!S.docOverflow && S.sheet && S.sheet.sw <= S.sheet.cw + 1, tag + ' 오프라인 대기 화면 가로 넘침 0');

  /* 해제 → 확인 팝업 → 같은 두 경로 DELETE (항목 증가 0) */
  await page.click('#mcChk0');
  await confirmOk();
  await wait((k) => {
    const q = JSON.parse(localStorage.getItem(TG.missions.MQ_KEY_PREFIX + k) || '{}');
    return Object.keys(q).length === 2 && q['together_mission_mcheyne/' + k + '/' + window.__day + '/0'] && q['together_mission_mcheyne/' + k + '/' + window.__day + '/0'].op === 'DELETE';
  }, key, 8000);
  await sleep(250);
  S = await state();
  check(S.mcState[0] === false && S.qn === 2 && S.q['together_mission_mcheyne/' + key + '/' + dayKey + '/_meta/0'].op === 'DELETE', tag + ' 체크→해제 연속 토글 — 같은 경로 2항목이 DELETE 로만 갱신');
  /* 다시 체크 → PUT 복귀, 여전히 2항목 */
  await page.click('#mcChk0');
  await wait((k) => {
    const q = JSON.parse(localStorage.getItem(TG.missions.MQ_KEY_PREFIX + k) || '{}');
    return Object.keys(q).length === 2 && q['together_mission_mcheyne/' + k + '/' + window.__day + '/0'] && q['together_mission_mcheyne/' + k + '/' + window.__day + '/0'].op === 'PUT';
  }, key, 8000);
  await sleep(200);
  /* 오늘의 말씀도 오프라인 체크 */
  await page.click('#mcTodayBibleChk');
  await wait((k) => {
    const q = JSON.parse(localStorage.getItem(TG.missions.MQ_KEY_PREFIX + k) || '{}');
    return Object.keys(q).length === 3 && q['together_mission_mcheyne/' + k + '/_todayBible/' + window.__day] && q['together_mission_mcheyne/' + k + '/_todayBible/' + window.__day].op === 'PUT';
  }, key, 8000);
  await sleep(350);
  S = await state();
  check(S.mcState[0] === true && S.tbState === true && S.qn === 3, tag + ' 재체크 + 오늘의 말씀 체크 → 대기 3항목 · 화면 완료 표시');
  check(S.sheetNote.indexOf('오프라인 저장 대기 3건') >= 0, tag + ' 안내가 3건으로 갱신 ("' + S.sheetNote + '")');
  if (doShots) await shot('mission_offline_mcheyne_1225_103_390.png');

  /* 온라인 복귀 → 자동 업로드 · 슬롯 경로 요청 1회 · 큐 비움 */
  const wMcBefore = await page.evaluate(() => window.__writes.length);
  await page.evaluate(() => { window.__online = true; window.dispatchEvent(new Event('online')); });
  await wait((k) => {
    const q = JSON.parse(localStorage.getItem(TG.missions.MQ_KEY_PREFIX + k) || '{}');
    const s = window.__getPath('together_mission_mcheyne/' + k + '/' + window.__day) || {};
    const tb = window.__getPath('together_mission_mcheyne/' + k + '/_todayBible/' + window.__day) || {};
    return Object.keys(q).length === 0 && s['0'] === true && tb.done === true;
  }, key, 12000);
  await sleep(500);
  S = await state();
  const mcWrites = S.writes.slice(wMcBefore);
  check(S.mcServer['0'] === true && S.mcServer._meta && S.mcServer._meta['0'] && S.mcServer._meta['0'].completedAt > 0, tag + ' 온라인 복귀 → 서버에 맥체인 슬롯·_meta 반영');
  check(S.tbServer && S.tbServer.done === true && S.tbServer.completedAt > 0 && S.tbServer.late === false, tag + ' 온라인 복귀 → 서버에 오늘의 말씀 완료 반영');
  check(writesTo(mcWrites, 'together_mission_mcheyne/' + key + '/' + dayKey + '/0').length === 1, tag + ' 연속 토글 병합 → 슬롯 경로 서버 요청 정확히 1회 (' + writesTo(mcWrites, 'together_mission_mcheyne/' + key + '/' + dayKey + '/0').map(x => x.m).join(',') + ')');
  check(writesTo(mcWrites, 'together_mission_mcheyne/' + key + '/_todayBible/' + dayKey).length === 1, tag + ' 오늘의 말씀 경로 서버 요청 1회');
  check(S.qn === 0 && S.notes.length === 0, tag + ' 업로드 성공 후 대기 큐 비움 · 오프라인 안내 숨김');
  await closeSheet();

  /* ---------- 3) 감사일기: 오프라인 작성(tmpm_) → 수정 병합 → 온라인 POST 1회 → 작성 후 삭제 POST 0건 ---------- */
  await page.evaluate(() => { window.__online = false; });
  await page.click('#thanksCard');
  await page.waitForSelector('#thanksTitle', { visible: true, timeout: 6000 });
  await sleep(250);
  await setVal('#thanksTitle', '오프라인 감사');
  await setValArea('#thanksText', '첫 내용');
  await page.click('#thanksSaveBtn');
  await wait((k) => {
    const q = JSON.parse(localStorage.getItem(TG.missions.MQ_KEY_PREFIX + k) || '{}');
    const ids = Object.keys(q);
    return ids.length === 1 && ids[0].indexOf('POST|together_mission_thanks|tmpm_') === 0;
  }, key, 8000);
  await sleep(400);
  S = await state();
  const thanksTmp = Object.keys(S.localThanks).filter((id) => id.indexOf('tmpm_') === 0 && S.localThanks[id].date === dayKey);
  check(thanksTmp.length === 1 && S.localThanks[thanksTmp[0]].title === '오프라인 감사' && S.localThanks[thanksTmp[0]].text === '첫 내용', tag + ' 오프라인 감사일기 작성 → tmpm_<cid> 임시 키로 로컬 즉시 표시');
  check(!Object.values(S.thanksServer).some((e) => e && e.userKey === key && e.date === dayKey), tag + ' 오프라인 작성 — 서버 감사일기 기록 0건');
  check(S.qn === 1 && S.q['POST|together_mission_thanks|' + thanksTmp[0]] && S.q['POST|together_mission_thanks|' + thanksTmp[0]].op === 'POST', tag + ' 대기 큐 POST 1항목');
  check(S.sheetTxt.indexOf('오프라인 감사') >= 0 && S.sheetNote.indexOf('오프라인 저장 대기 1건') >= 0, tag + ' 시트 목록에 임시 글·안내 표시 ("' + S.sheetNote + '")');
  check(!S.docOverflow && S.sheet && S.sheet.sw <= S.sheet.cw + 1, tag + ' 감사일기 오프라인 화면 가로 넘침 0');
  if (doShots) await shot('thanks_offline_1225_103_390.png');

  /* 같은 임시 항목 수정 → 큐 병합 (새 항목 0) */
  await page.evaluate((id) => { const b = document.querySelector('#sheetBody .entry[data-id="' + id + '"] .entry-acts button'); if (b) b.click(); }, thanksTmp[0]);
  await wait(() => { const el = document.getElementById('thanksTitle'); return el && el.value === '오프라인 감사'; }, null, 6000);
  await setVal('#thanksTitle', '오프라인 감사 수정');
  await setValArea('#thanksText', '수정한 내용');
  await page.click('#thanksSaveBtn');
  await confirmOk();
  await wait((a) => {
    const q = JSON.parse(localStorage.getItem(TG.missions.MQ_KEY_PREFIX + a.k) || '{}');
    const ids = Object.keys(q);
    const e = q['POST|together_mission_thanks|' + a.tid];
    return ids.length === 1 && !!e && e.value.title === '오프라인 감사 수정' && e.value.text === '수정한 내용';
  }, { k: key, tid: thanksTmp[0] }, 8000);
  S = await state();
  check(S.qn === 1 && S.sheetTxt.indexOf('오프라인 감사 수정') >= 0, tag + ' 임시 감사일기 수정 → 큐 항목 증가 0 · POST 본문에 병합');

  /* 온라인 복귀 → POST 정확히 1회 · 실제 키 교체 */
  const wThBefore = await page.evaluate(() => window.__writes.length);
  await page.evaluate(() => { window.__online = true; window.dispatchEvent(new Event('online')); });
  await wait((k) => {
    const q = JSON.parse(localStorage.getItem(TG.missions.MQ_KEY_PREFIX + k) || '{}');
    const srv = window.__getPath('together_mission_thanks') || {};
    return Object.keys(q).length === 0 && Object.values(srv).some((e) => e && e.userKey === k && e.date === window.__day && e.title === '오프라인 감사 수정');
  }, key, 12000);
  await sleep(500);
  S = await state();
  const thW = S.writes.slice(wThBefore);
  const srvTh = Object.values(S.thanksServer).filter((e) => e && e.userKey === key && e.date === dayKey);
  check(srvTh.length === 1 && srvTh[0].title === '오프라인 감사 수정' && srvTh[0].text === '수정한 내용', tag + ' 온라인 복귀 → 서버 감사일기 정확히 1건(수정 최종본)');
  check(postsTo(thW, 'together_mission_thanks').length === 1, tag + ' 온라인 복귀 POST 정확히 1회 (중복 0 · ' + postsTo(thW, 'together_mission_thanks').length + ')');
  check(!Object.keys(S.localThanks).some((id) => id.indexOf('tmpm_') === 0) && Object.keys(S.localThanks).some((id) => id.indexOf('p') === 0 && S.localThanks[id].title === '오프라인 감사 수정'), tag + ' 로컬 임시 키 제거 → 실제 서버 키로 교체');
  check(S.notes.length === 0, tag + ' 동기화 후 오프라인 안내 숨김');

  /* 오프라인 작성 후 삭제 → 서버 POST 0건 */
  const wThDel = await page.evaluate(() => { window.__online = false; return window.__writes.length; });
  await setVal('#thanksTitle', '지울 감사');
  await setValArea('#thanksText', '임시');
  await page.click('#thanksSaveBtn');
  await wait((k) => {
    const q = JSON.parse(localStorage.getItem(TG.missions.MQ_KEY_PREFIX + k) || '{}');
    return Object.keys(q).length === 1 && Object.keys(q)[0].indexOf('POST|together_mission_thanks|tmpm_') === 0;
  }, key, 8000);
  await sleep(350);
  await page.evaluate(() => { const row = Array.from(document.querySelectorAll('#sheetBody .entry')).find((e) => (e.getAttribute('data-id') || '').indexOf('tmpm_') === 0); const b = row ? row.querySelector('.entry-acts button.danger') : null; if (b) b.click(); });
  await confirmOk();
  await wait((k) => Object.keys(JSON.parse(localStorage.getItem(TG.missions.MQ_KEY_PREFIX + k) || '{}')).length === 0, key, 8000);
  await page.evaluate(() => { window.__online = true; window.dispatchEvent(new Event('online')); });
  await sleep(700);
  S = await state();
  const wThDelArr = S.writes.slice(wThDel);
  check(S.qn === 0 && postsTo(wThDelArr, 'together_mission_thanks').length === 0 && !Object.keys(S.localThanks).some((id) => id.indexOf('tmpm_') === 0), tag + ' 오프라인 작성 후 삭제 → 서버 POST 0건 · 임시 글 제거');
  check(Object.values(S.thanksServer).filter((e) => e && e.userKey === key && e.date === dayKey).length === 1, tag + ' 작성→삭제 글은 서버에 남지 않음(기존 1건 유지)');
  await closeSheet();

  /* ---------- 4) 조각말씀: 오프라인 작성(tmpm_) → 온라인 POST 1회 ---------- */
  await page.evaluate(() => { window.__online = false; });
  await page.click('#pieceCard');
  await page.waitForSelector('#pieceText', { visible: true, timeout: 6000 });
  await sleep(250);
  await setValArea('#pieceText', '오프라인 조각 묵상');
  await page.click('#pieceSaveBtn');
  await wait((k) => {
    const q = JSON.parse(localStorage.getItem(TG.missions.MQ_KEY_PREFIX + k) || '{}');
    const ids = Object.keys(q);
    return ids.length === 1 && ids[0].indexOf('POST|together_mission_piece|tmpm_') === 0;
  }, key, 8000);
  await sleep(350);
  S = await state();
  const pieceTmp = Object.keys(S.localPiece).filter((id) => id.indexOf('tmpm_') === 0 && S.localPiece[id].date === dayKey);
  check(pieceTmp.length === 1 && S.localPiece[pieceTmp[0]].text === '오프라인 조각 묵상' && S.qn === 1, tag + ' 오프라인 조각말씀 → tmpm_ 임시 키 · 대기 POST 1항목');
  check(!Object.values(S.pieceServer).some((e) => e && e.userKey === key && e.date === dayKey), tag + ' 오프라인 조각말씀 — 서버 기록 0건');
  check(S.sheetNote.indexOf('오프라인 저장 대기 1건') >= 0 && S.sheetTxt.indexOf('오프라인 조각 묵상') >= 0, tag + ' 조각말씀 시트 임시 글·안내 표시');
  const wPcBefore = await page.evaluate(() => window.__writes.length);
  await page.evaluate(() => { window.__online = true; window.dispatchEvent(new Event('online')); });
  await wait((k) => {
    const q = JSON.parse(localStorage.getItem(TG.missions.MQ_KEY_PREFIX + k) || '{}');
    const srv = window.__getPath('together_mission_piece') || {};
    return Object.keys(q).length === 0 && Object.values(srv).some((e) => e && e.userKey === k && e.date === window.__day && e.text === '오프라인 조각 묵상');
  }, key, 12000);
  await sleep(450);
  S = await state();
  const pcW = S.writes.slice(wPcBefore);
  const srvPc = Object.values(S.pieceServer).filter((e) => e && e.userKey === key && e.date === dayKey);
  check(srvPc.length === 1 && srvPc[0].text === '오프라인 조각 묵상' && postsTo(pcW, 'together_mission_piece').length === 1, tag + ' 온라인 복귀 → 조각말씀 서버 1건 · POST 정확히 1회');
  check(!Object.keys(S.localPiece).some((id) => id.indexOf('tmpm_') === 0) && S.qn === 0 && S.notes.length === 0, tag + ' 조각말씀 로컬 키 교체 · 큐 비움 · 안내 숨김');
  await closeSheet();

  /* ---------- 5) 기도 제목: 오프라인 추가 → 드래그 순서 변경 → 체크 → 온라인 반영 ---------- */
  await page.evaluate(() => { window.__online = false; });
  await page.click('#prayerCard');
  await page.waitForSelector('#prayerTitleInput', { visible: true, timeout: 6000 });
  await sleep(300);
  await setVal('#prayerTitleInput', '기도제목A, 기도제목B');
  await page.click('#prayerTitleAddBtn');
  await wait((k) => {
    const q = JSON.parse(localStorage.getItem(TG.missions.MQ_KEY_PREFIX + k) || '{}');
    const rows = document.querySelectorAll('#prayerTitlesList .prt-row');
    return rows.length === 2 && Object.keys(q).length === 2;
  }, key, 8000);
  await sleep(350);
  S = await state();
  const ptA = S.localPt[0].id, ptB = S.localPt[1].id;
  check(S.localPt.map((x) => x.t).join('|') === '기도제목A|기도제목B' && S.qn === 2, tag + ' 오프라인 기도 제목 2개 추가 → 로컬 목록·대기 PUT 2항목');
  check(S.ptServer === null, tag + ' 오프라인 기도 제목 — 서버 기록 0건');
  check(S.sheetNote.indexOf('오프라인 저장 대기 2건') >= 0, tag + ' 기도 시트 오프라인 저장 대기 안내 ("' + S.sheetNote + '")');
  check(!S.docOverflow && S.sheet && S.sheet.sw <= S.sheet.cw + 1, tag + ' 기도 시트 가로 넘침 0');
  /* 드래그(⋮⋮ 손잡이)로 B 를 A 위로 올려 순서 변경 */
  const dragInfo = await page.evaluate(() => {
    const rows = Array.from(document.querySelectorAll('#prayerTitlesList .prt-row'));
    const r0 = rows[0].getBoundingClientRect(), r1 = rows[1].getBoundingClientRect();
    const h = rows[1].querySelector('.prt-drag').getBoundingClientRect();
    return { hx: h.left + h.width / 2, hy: h.top + h.height / 2, top0: r0.top, h0: r0.height };
  });
  await page.mouse.move(dragInfo.hx, dragInfo.hy);
  await page.mouse.down();
  await page.mouse.move(dragInfo.hx, dragInfo.hy - 4, { steps: 2 });
  await page.mouse.move(dragInfo.hx, dragInfo.top0 - 12, { steps: 10 });
  await sleep(120);
  await page.mouse.up();
  await sleep(500);
  S = await state();
  const dragged = S.localPt.map((x) => x.t).join('|') === '기도제목B|기도제목A';
  check(dragged && S.localPt[0].o === 1 && S.localPt[1].o === 2, tag + ' 오프라인 드래그 순서 변경 → 로컬 순서 B→A · o 1·2 (' + S.localPt.map((x) => x.t + ':' + x.o).join(', ') + ')');
  check(Object.keys(S.q).some((id) => id.indexOf('/' + ptB + '/o') > 0) && Object.keys(S.q).some((id) => id.indexOf('/' + ptA + '/o') > 0), tag + ' 순서 변경 o 값이 대기 큐에 저장');
  /* 체크 토글 */
  await page.evaluate((id) => { const b = document.querySelector('#prayerTitlesList .prt-row[data-id="' + id + '"] .prt-toggle'); if (b) b.click(); }, ptA);
  await wait((id) => { const r = document.querySelector('#prayerTitlesList .prt-row[data-id="' + id + '"]'); return r && r.classList.contains('done'); }, ptA, 6000);
  S = await state();
  check(S.localPt.find((x) => x.id === ptA).d === true, tag + ' 오프라인 기도 제목 체크 → 로컬 즉시 ☑');
  if (doShots) await shot('prayer_titles_offline_1225_103_390.png');

  /* 온라인 복귀 → 서버에 추가·순서·체크 반영 */
  await page.evaluate(() => { window.__online = true; window.dispatchEvent(new Event('online')); });
  await wait((k) => {
    const q = JSON.parse(localStorage.getItem(TG.missions.MQ_KEY_PREFIX + k) || '{}');
    const srv = window.__getPath('together_meta/prayer_titles/' + k) || {};
    const ids = Object.keys(srv);
    return Object.keys(q).length === 0 && ids.length === 2 && ids.every((id) => srv[id] && srv[id].o > 0) && ids.some((id) => srv[id].o === 1) && ids.some((id) => srv[id].o === 2) && ids.some((id) => srv[id].d === true);
  }, key, 12000);
  await sleep(500);
  S = await state();
  const srvPtArr = Object.values(S.ptServer || {});
  check(S.qn === 0 && srvPtArr.length === 2 && S.ptServer[ptA] && S.ptServer[ptA].t === '기도제목A' && S.ptServer[ptA].d === true && S.ptServer[ptA].o === 2 && S.ptServer[ptB] && S.ptServer[ptB].t === '기도제목B' && S.ptServer[ptB].o === 1, tag + ' 온라인 복귀 → 서버 기도 제목 2개(추가·순서·체크 최종 일치)');
  check(S.notes.length === 0 && S.sheetNote === '', tag + ' 기도 제목 동기화 후 오프라인 안내 숨김');
  check(!S.docOverflow && S.sheet && S.sheet.sw <= S.sheet.cw + 1, tag + ' 기도 시트 동기화 후 가로 넘침 0');

  /* ---------- 6) 안전 점검 — mock 만 사용 · 실제 Firebase 0 · 콘솔 에러 0 ---------- */
  const final = await page.evaluate((k) => ({
    allWrites: window.__writes.map((x) => x.m + ' ' + x.p),
    allNet: window.__net.length,
    mc: window.__getPath('together_mission_mcheyne/' + k + '/' + window.__day) || {},
    thanksToday: Object.values(window.__getPath('together_mission_thanks') || {}).filter((e) => e && e.userKey === k && e.date === window.__day).length,
    pieceToday: Object.values(window.__getPath('together_mission_piece') || {}).filter((e) => e && e.userKey === k && e.date === window.__day).length,
    pt: Object.keys(window.__getPath('together_meta/prayer_titles/' + k) || {}).length
  }), key);
  check(final.allWrites.length > 0 && final.allWrites.every((p) => /^[A-Z]+ together_/.test(p)), tag + ' mock DB만 사용(together_*) (' + final.allWrites.length + '건)');
  check(final.allWrites.every((p) => p.indexOf('together_mission_prayer') < 0), tag + ' 기도 큐 경로와 분리 — together_mission_prayer 쓰기 0건');
  check(final.mc['0'] === true && final.thanksToday === 1 && final.pieceToday === 1 && final.pt === 2, tag + ' 최종 mock 서버 상태 — 맥체인 1 · 감사일기 1 · 조각말씀 1 · 기도 제목 2');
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
  console.log('\n=== 1225-103 다른 미션 오프라인 대기 큐 브라우저 검증: ' + passed + ' 통과, ' + failed + ' 실패 · 콘솔에러 ' + results.errors.length + ' · 스크린샷 ' + results.shots.length + '장 ===');
  process.exit(failed || results.errors.length ? 1 : 0);
})().catch((e) => { console.error('브라우저 테스트 예외:', e); fs.writeFileSync(REPORT, JSON.stringify(Object.assign({ error: String((e && e.stack) || e) }, results), null, 2)); process.exit(1); });
