// 1225-69 브라우저 검증 — 동행부(TOGETHER): 미션명 「성경읽기」 통일 · 오늘의 성경 포함 5본문 완료 · 전체 체크 5본문 · 본문 뷰어 좌측 진행률 바
//  viewport: 390×844
//  - 미션 탭 카드 제목 「① 성경읽기」 · 팝업 「📚 성경읽기 / 맥체인 + 오늘의 성경」 · 옛 「맥체인 1독」 없음
//  - 2026-12-28: 맥체인 4본문만 → 미완료 4/5 · 오늘의 성경까지 → 완료 5/5 · 해제 → 4/5
//  - ✓ 전체 체크 / ↺ 전체 해제 = 맥체인 4본문 + _todayBible 한 번에 (평탄 multi-path PATCH)
//  - 범위 밖 2026-12-27: 오늘의 성경 없이 4본문 완료 4/4
//  - 본문 뷰어 좌측 세로 진행률 바: 맨 위 0% → 중간 ~50% → 아래 100%, 한 화면 짧은 장 100%, 새 장 0% 초기화, 닫으면 정리
//  - 스크린샷 3장: bible_mission_card_1225_69_390.png · bible_mission_5of5_1225_69_390.png · bible_progress_bar_1225_69_390.png
// usage: node test/browser_1225_69.js
const fs = require('fs');
const path = require('path');
const http = require('http');
const puppeteer = require('/workspace/uilab/node_modules/puppeteer');

const ROOT = path.join(__dirname, '..');
const OUT = path.join(__dirname, 'shots');
const REPORT = path.join(__dirname, 'bible_reading_1225_69_report.json');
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
  function getPath(p) { let cur = db; for (const s of p.split('/').filter(Boolean)) { if (cur == null || typeof cur !== 'object') return null; cur = cur[s]; } return cur === undefined ? null : JSON.parse(JSON.stringify(cur)); }
  function setPath(p, v) { const seg = p.split('/').filter(Boolean); let cur = db; for (let i = 0; i < seg.length - 1; i++) { if (cur[seg[i]] == null || typeof cur[seg[i]] !== 'object') cur[seg[i]] = {}; cur = cur[seg[i]]; } if (v == null) delete cur[seg[seg.length - 1]]; else cur[seg[seg.length - 1]] = JSON.parse(JSON.stringify(v)); }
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
  const overflow = async (label) => { const r = await page.evaluate(() => ({ sw: document.documentElement.scrollWidth, iw: window.innerWidth, bw: document.body.scrollWidth })); check(r.sw <= r.iw + 1 && r.bw <= r.iw + 1, tag + ' ' + label + ' 가로 넘침 없음 (' + r.sw + ' ≤ ' + r.iw + ')'); };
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
  const resetWrites = () => page.evaluate(() => { window.__writes.length = 0; });
  const writesNow = () => page.evaluate(() => JSON.parse(JSON.stringify(window.__writes)));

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
  const todayStr = await page.evaluate(() => TG.today());
  results.today = todayStr;
  check(todayStr === '2026-12-28', tag + ' 오늘 날짜 = 2026-12-28 (' + todayStr + ')');

  /* ---------- 1) 미션명 「성경읽기」 통일 — 홈 목록 · 미션 탭 카드 · 스크린샷 ---------- */
  await page.evaluate(() => { TG.ui.tab = 'home'; TG.app.render(); });
  await sleep(300);
  const homeRow = await page.evaluate(() => {
    const el = document.getElementById('homeMission_mcheyne');
    return el ? el.textContent.replace(/\s+/g, ' ').trim() : '';
  });
  results.homeRow = homeRow;
  check(homeRow.indexOf('성경읽기') >= 0 && homeRow.indexOf('맥체인 1독') < 0, tag + ' 홈 미션 목록 「성경읽기」 · 옛 「맥체인 1독」 없음 («' + homeRow + '»)');

  await page.evaluate(() => { TG.ui.tab = 'mission'; TG.ui.mView = 'mine'; TG.app.render(); });
  await sleep(400);
  const card = await page.evaluate(() => {
    const c = document.getElementById('mcheyneCard');
    if (!c) return null;
    return {
      name: c.querySelector('.msum-name') ? c.querySelector('.msum-name').textContent.trim() : '',
      hasSmall: !!c.querySelector('.msum-small'),
      sub: c.querySelector('.msum-sub') ? c.querySelector('.msum-sub').textContent.replace(/\s+/g, ' ').trim() : '',
      pill: c.querySelector('.pill') ? c.querySelector('.pill').textContent.trim() : '',
      html: c.innerHTML
    };
  });
  results.card390 = card;
  check(!!card && card.name === '① 성경읽기' && !card.hasSmall, tag + ' 미션 탭 카드 제목 「① 성경읽기」 · 부제 「맥체인 1독」 제거');
  check(!!card && card.sub.indexOf('오늘 본문 0/5') >= 0 && card.pill === '미완료', tag + ' 미션 카드 오늘 본문 0/5 · 미완료 (' + (card ? card.sub + ' / ' + card.pill : '') + ')');
  check(!!card && card.html.indexOf('맥체인 1독') < 0, tag + ' 미션 카드에 「맥체인 1독」 없음');
  await page.evaluate(() => { const c = document.getElementById('mcheyneCard'); if (c && c.scrollIntoView) c.scrollIntoView({ block: 'center' }); });
  await sleep(320);
  await overflow('미션 탭 성경읽기 카드');
  await shot('bible_mission_card_1225_69_390.png');

  /* ---------- 2) 2026-12-28 팝업 — 헤더 · 4본문만 → 미완료 4/5 · 오늘의 성경 → 완료 5/5 ---------- */
  await page.evaluate(() => {
    TG.missions.mcDate = '2026-12-28'; TG.missions.mcMonth = '2026-12'; TG.missions.mcCalOpen = false;
    TG.missions.openMission('mcheyne');
  });
  await page.waitForSelector('#mcTodayBibleRow', { visible: true, timeout: 6000 });
  await sleep(350);
  const head0 = await page.evaluate(() => ({
    title: document.getElementById('sheetTitle').textContent.replace(/\s+/g, ' ').trim(),
    note: document.getElementById('mcAllNote') ? document.getElementById('mcAllNote').textContent.trim() : '',
    foot: document.querySelector('#sheetBody .foot-note') ? document.querySelector('#sheetBody .foot-note').textContent.replace(/\s+/g, ' ').trim() : '',
    rows: document.querySelectorAll('.mc-reads .mc-read').length
  }));
  results.head390 = head0;
  check(head0.title.indexOf('성경읽기') >= 0 && head0.title.indexOf('맥체인 + 오늘의 성경') >= 0 && head0.title.indexOf('맥체인 1독') < 0 && head0.title.indexOf('미완료') >= 0, tag + ' 팝업 헤더 「📚 성경읽기 · 맥체인 + 오늘의 성경 · 미완료» («' + head0.title + '»)');
  check(head0.rows === 5 && head0.note === '5본문 한 번에 읽음 처리' && head0.foot.indexOf('0/5') >= 0, tag + ' 2026-12-28 카드 5줄 · 안내 「5본문 한 번에 읽음 처리」 · 0/5 («' + head0.foot + '»)');

  /* 맥체인 4본문만 체크 → 4/5 미완료 */
  for (let i = 0; i < 4; i++) {
    await page.evaluate((idx) => { const b = document.querySelector('.mc-read-row[data-idx="' + idx + '"] .mc-row-toggle'); if (b) b.click(); }, i);
    await wait((idx) => { const k = TG.auth.me().key; return TG.missions.mcheyneState(k, '2026-12-28')[idx]; }, i, 6000);
    await sleep(220);
  }
  const four = await page.evaluate(() => {
    const k = TG.auth.me().key;
    return {
      state: TG.missions.mcheyneState(k, '2026-12-28'),
      tb: TG.missions.todayBibleState(k, '2026-12-28'),
      dayDone: TG.missions.mcheyneDayDone(k, '2026-12-28'),
      cy: TG.missions.cycleStatus(k).status.mcheyne,
      doneDays: TG.missions.mcProgress(k).done,
      note: document.getElementById('mcAllNote') ? document.getElementById('mcAllNote').textContent.trim() : '',
      foot: document.querySelector('#sheetBody .foot-note').textContent.replace(/\s+/g, ' ').trim(),
      title: document.getElementById('sheetTitle').textContent.replace(/\s+/g, ' ').trim(),
      allBtn: document.getElementById('mcCheckAllBtn').textContent.trim()
    };
  });
  results.fourOfFive390 = four;
  check(four.state.every(Boolean) && !four.tb && !four.dayDone && four.cy === 'todo' && four.doneDays === 0, tag + ' 맥체인 4본문만 → 미완료 (dayDone false · todo · 완료 일수 0)');
  check(four.foot.indexOf('4/5') >= 0 && four.note === '5본문 한 번에 읽음 처리' && four.title.indexOf('미완료') >= 0 && four.allBtn.indexOf('전체 체크') >= 0, tag + ' 4본문만 체크 → 「이 날 4/5 본문」 · 안내 5본문 · 헤더 미완료 · ✓ 전체 체크');

  /* 오늘의 성경 체크 → 5/5 완료 */
  await resetWrites();
  await page.click('#mcTodayBibleChk');
  await wait(() => {
    const f = document.querySelector('#sheetBody .foot-note');
    const t = document.getElementById('sheetTitle');
    return f && f.textContent.indexOf('5/5') >= 0 && t && t.textContent.indexOf('오늘 완료 ✓') >= 0;
  }, null, 6000);
  await sleep(300);
  const five = await page.evaluate(() => {
    const k = TG.auth.me().key;
    const user = (window.__db.together_mission_mcheyne || {})[k] || {};
    return {
      dayDone: TG.missions.mcheyneDayDone(k, '2026-12-28'),
      cy: TG.missions.cycleStatus(k).status.mcheyne,
      onTime: TG.missions.mcheyneDayOnTime(k, '2026-12-28'),
      doneDays: TG.missions.mcProgress(k).done,
      read: TG.missions.bibleStats(k).read,
      todayBible: user._todayBible ? user._todayBible['2026-12-28'] : undefined,
      slots: TG.missions.mcheyneState(k, '2026-12-28'),
      note: document.getElementById('mcAllNote') ? document.getElementById('mcAllNote').textContent.trim() : '',
      foot: document.querySelector('#sheetBody .foot-note').textContent.replace(/\s+/g, ' ').trim(),
      title: document.getElementById('sheetTitle').textContent.replace(/\s+/g, ' ').trim(),
      allBtn: document.getElementById('mcCheckAllBtn').textContent.trim()
    };
  });
  results.fiveOfFive390 = five;
  check(five.dayDone && five.cy === 'done' && five.onTime && five.doneDays === 1, tag + ' 오늘의 성경까지 체크 → 완료 (dayDone true · done · 완료 일수 1)');
  check(five.todayBible === true && five.slots.every(Boolean) && five.read === 5, tag + ' DB _todayBible/2026-12-28 = true · 4본문 true · 1독 읽은 장 5');
  check(five.foot.indexOf('5/5') >= 0 && five.note === '5본문 모두 읽음' && five.title.indexOf('오늘 완료 ✓') >= 0 && five.allBtn.indexOf('전체 해제') >= 0, tag + ' 5/5 완료 화면 — 「이 날 5/5 본문」 · 「5본문 모두 읽음」 · 헤더 오늘 완료 ✓ · ↺ 전체 해제');
  await overflow('성경읽기 팝업 5/5 완료');
  await shot('bible_mission_5of5_1225_69_390.png');

  /* ---------- 3) ↺ 전체 해제 / ✓ 전체 체크 — 5본문 동시 체크·해제 (평탄 multi-path PATCH) ---------- */
  await resetWrites();
  await page.evaluate(() => { document.getElementById('mcCheckAllBtn').click(); });
  await wait(() => {
    const k = TG.auth.me().key;
    const f = document.querySelector('#sheetBody .foot-note');
    return !TG.missions.mcheyneState(k, '2026-12-28').some(Boolean) && !TG.missions.todayBibleState(k, '2026-12-28') && f && f.textContent.indexOf('0/5') >= 0;
  }, null, 6000);
  await sleep(250);
  const off = await page.evaluate(() => {
    const k = TG.auth.me().key;
    const user = (window.__db.together_mission_mcheyne || {})[k] || {};
    return {
      dayDone: TG.missions.mcheyneDayDone(k, '2026-12-28'),
      tb: TG.missions.todayBibleState(k, '2026-12-28'),
      dayNode: user['2026-12-28'] === undefined ? null : user['2026-12-28'],
      tbNode: user._todayBible ? user._todayBible['2026-12-28'] : undefined,
      foot: document.querySelector('#sheetBody .foot-note').textContent.replace(/\s+/g, ' ').trim(),
      toast: document.getElementById('toastRoot').textContent
    };
  });
  const wOff = await writesNow();
  results.setAllOff390 = { off, writes: wOff };
  check(!off.dayDone && !off.tb && off.dayNode === null && off.tbNode === undefined, tag + ' 전체 해제 → 맥체인 4본문·_todayBible 함께 해제 (날짜 노드·오늘의 성경 삭제)');
  check(off.foot.indexOf('0/5') >= 0 && off.toast.indexOf('5본문 체크를 해제했습니다') >= 0, tag + ' 전체 해제 후 0/5 · 토스트 5본문');
  // PATCH 본문 확인 — 키에 '2026-12-28' 과 '_todayBible/2026-12-28' 이 null 로 함께 들어간다
  const offUserKey = await page.evaluate(() => TG.auth.me().key);
  const offPatch = wOff.find((x) => x.m === 'PATCH' && x.p === 'together_mission_mcheyne/' + offUserKey);
  check(!!offPatch && offPatch.body['2026-12-28'] === null && offPatch.body['_todayBible/2026-12-28'] === null, tag + ' 전체 해제 PATCH 본문 — 2026-12-28:null · _todayBible/2026-12-28:null');

  await resetWrites();
  await page.evaluate(() => { document.getElementById('mcCheckAllBtn').click(); });
  await wait(() => {
    const k = TG.auth.me().key;
    const f = document.querySelector('#sheetBody .foot-note');
    return TG.missions.mcheyneDayDone(k, '2026-12-28') && f && f.textContent.indexOf('5/5') >= 0;
  }, null, 6000);
  await sleep(250);
  const on = await page.evaluate(() => {
    const k = TG.auth.me().key;
    return {
      slots: TG.missions.mcheyneState(k, '2026-12-28'),
      tb: TG.missions.todayBibleState(k, '2026-12-28'),
      dayDone: TG.missions.mcheyneDayDone(k, '2026-12-28'),
      note: document.getElementById('mcAllNote') ? document.getElementById('mcAllNote').textContent.trim() : '',
      foot: document.querySelector('#sheetBody .foot-note').textContent.replace(/\s+/g, ' ').trim(),
      toast: document.getElementById('toastRoot').textContent
    };
  });
  const wOn = await writesNow();
  results.setAllOn390 = { on, writes: wOn };
  const onPatch = wOn.find((x) => x.m === 'PATCH' && x.p === 'together_mission_mcheyne/' + offUserKey);
  check(on.slots.every(Boolean) && on.tb && on.dayDone && on.foot.indexOf('5/5') >= 0 && on.note === '5본문 모두 읽음', tag + ' ✓ 전체 체크 → 맥체인 4본문 + 오늘의 성경 한 번에 5/5 완료');
  check(!!onPatch && onPatch.body['2026-12-28/0'] === true && onPatch.body['2026-12-28/3'] === true && onPatch.body['_todayBible/2026-12-28'] === true && onPatch.body['2026-12-28/_meta'] && typeof onPatch.body['2026-12-28/_meta'] === 'object', tag + ' 전체 체크 = 평탄 multi-path PATCH 1회 (2026-12-28/0~3 · _meta · _todayBible/2026-12-28)');
  check(on.toast.indexOf('5본문 모두 읽음으로 체크했습니다') >= 0, tag + ' 전체 체크 토스트 「5본문 모두 읽음으로 체크했습니다」');

  /* 홈 미션 목록에도 완료 반영 */
  await page.evaluate(() => { TG.missions.closeMission(true); TG.ui.tab = 'home'; TG.app.render(); });
  await sleep(300);
  const homeDone = await page.evaluate(() => { const el = document.getElementById('homeMission_mcheyne'); return el ? el.textContent.replace(/\s+/g, ' ').trim() : ''; });
  results.homeDoneRow = homeDone;
  check(homeDone.indexOf('오늘 완료 ✓') >= 0 && homeDone.indexOf('성경읽기') >= 0, tag + ' 홈 미션 목록 5본문 완료 후 「오늘 완료 ✓」 («' + homeDone + '»)');

  /* ---------- 4) 범위 밖 2026-12-27 — 오늘의 성경 없이 4본문 완료 4/4 ---------- */
  await page.evaluate(() => {
    TG.ui.tab = 'mission'; TG.ui.mView = 'mine'; TG.app.render();
    TG.missions.mcDate = '2026-12-27'; TG.missions.mcMonth = '2026-12'; TG.missions.mcCalOpen = false;
    TG.missions.openMission('mcheyne');
  });
  await sleep(400);
  const outRange = await page.evaluate(() => ({
    hasTb: !!document.getElementById('mcTodayBibleRow'),
    note: document.getElementById('mcAllNote') ? document.getElementById('mcAllNote').textContent.trim() : '',
    foot: document.querySelector('#sheetBody .foot-note') ? document.querySelector('#sheetBody .foot-note').textContent.replace(/\s+/g, ' ').trim() : ''
  }));
  results.outRange390 = outRange;
  check(!outRange.hasTb && outRange.note === '4본문 한 번에 읽음 처리' && outRange.foot.indexOf('0/4') >= 0, tag + ' 2026-12-27(범위 밖) 오늘의 성경 없음 · 「4본문 한 번에 읽음 처리」 · 0/4');
  for (let i = 0; i < 4; i++) {
    await page.evaluate((idx) => { const b = document.querySelector('.mc-read-row[data-idx="' + idx + '"] .mc-row-toggle'); if (b) b.click(); }, i);
    await wait((idx) => { const k = TG.auth.me().key; return TG.missions.mcheyneState(k, '2026-12-27')[idx]; }, i, 6000);
    await sleep(220);
  }
  await wait(() => { const k = TG.auth.me().key; const f = document.querySelector('#sheetBody .foot-note'); return TG.missions.mcheyneDayDone(k, '2026-12-27') && f && f.textContent.indexOf('4/4') >= 0; }, null, 8000);
  await sleep(250);
  const outDone = await page.evaluate(() => {
    const k = TG.auth.me().key;
    return { dayDone: TG.missions.mcheyneDayDone(k, '2026-12-27'), note: document.getElementById('mcAllNote').textContent.trim(), foot: document.querySelector('#sheetBody .foot-note').textContent.replace(/\s+/g, ' ').trim(), tb: TG.missions.todayBibleState(k, '2026-12-27') };
  });
  check(outDone.dayDone && !outDone.tb && outDone.foot.indexOf('4/4') >= 0 && outDone.note === '4본문 모두 읽음', tag + ' 2026-12-27 맥체인 4본문만으로 완료 4/4 · 오늘의 성경 없음');

  /* ---------- 5) 본문 뷰어 좌측 세로 진행률 바 — 오늘의 성경(틸) · 스크롤 0% → 중간 ~50% → 100% ---------- */
  await page.evaluate(() => { TG.missions.setMcDate('2026-12-28'); });
  await sleep(350);
  await page.click('#mcTodayBibleOpen');
  await page.waitForSelector('#bibleViewer', { visible: true, timeout: 6000 });
  await wait(() => { const b = document.getElementById('bibleBody'); return b && b.querySelectorAll('.bible-v').length > 0 && document.getElementById('bibleProgressFill'); }, null, 8000);
  await sleep(350);
  const readBar = () => page.evaluate(() => {
    const body = document.getElementById('bibleBody');
    const bar = document.getElementById('bibleProgress');
    const fill = document.getElementById('bibleProgressFill');
    if (!body || !bar || !fill) return null;
    const br = bar.getBoundingClientRect(), pr = fill.getBoundingClientRect(), bodR = body.getBoundingClientRect();
    return {
      barLeft: Math.round(br.left * 10) / 10, barWidth: br.width, barHeight: Math.round(br.height * 10) / 10, barTop: Math.round(br.top * 10) / 10,
      bodyLeft: Math.round(bodR.left * 10) / 10, bodyHeight: Math.round(bodR.height * 10) / 10,
      fillHeight: Math.round(pr.height * 10) / 10, fillRatio: br.height ? pr.height / br.height : 0,
      bg: getComputedStyle(fill).backgroundColor, cls: bar.className,
      scrollTop: body.scrollTop, scrollHeight: body.scrollHeight, clientHeight: body.clientHeight,
      aria: bar.getAttribute('aria-valuenow'), title: document.getElementById('bibleTitle').textContent.replace(/\s+/g, ' ').trim()
    };
  });
  const bar0 = await readBar();
  results.bar0 = bar0;
  check(!!bar0 && bar0.barWidth >= 3 && bar0.barWidth <= 5 && Math.abs(bar0.barLeft - bar0.bodyLeft) <= 1, tag + ' 진행률 바 — 본문 스크롤 컨테이너 좌측 가장자리 4px (' + (bar0 ? 'left ' + bar0.barLeft + ' / body ' + bar0.bodyLeft + ', width ' + bar0.barWidth : '없음') + ')');
  check(!!bar0 && bar0.barHeight > 200 && Math.abs(bar0.barHeight - bar0.bodyHeight) <= 2, tag + ' 진행률 바 세로 길이 = 본문 영역 높이 (' + (bar0 ? bar0.barHeight + ' / ' + bar0.bodyHeight : '') + ')');
  check(!!bar0 && bar0.bg === 'rgb(15, 118, 110)' && bar0.cls.indexOf('tb') >= 0, tag + ' 오늘의 성경 모드 진행률 바 틸 #0f766e (' + (bar0 ? bar0.bg : '') + ')');
  check(!!bar0 && bar0.scrollHeight > bar0.clientHeight + 20, tag + ' 마가복음 15장 스크롤 가능 (' + (bar0 ? bar0.scrollHeight + ' > ' + bar0.clientHeight : '') + ')');
  check(!!bar0 && bar0.scrollTop === 0 && bar0.fillRatio <= 0.05 && bar0.fillHeight >= 0, tag + ' 열자마자 맨 위 → 진행률 0% 근처 (' + (bar0 ? (bar0.fillRatio * 100).toFixed(1) + '%' : '') + ')');

  /* 중간까지 스크롤 → 진행률 상승 · 스크린샷 */
  await page.evaluate(() => {
    const b = document.getElementById('bibleBody');
    b.scrollTop = Math.round((b.scrollHeight - b.clientHeight) * 0.5);
    b.dispatchEvent(new Event('scroll'));
  });
  await sleep(400);
  const barMid = await readBar();
  results.barMid = barMid;
  check(!!barMid && barMid.fillRatio > bar0.fillRatio + 0.25 && barMid.fillRatio > 0.3 && barMid.fillRatio < 0.7, tag + ' 중간 스크롤 → 진행률 바 부분 채움 (' + (bar0 ? (bar0.fillRatio * 100).toFixed(1) : '') + '% → ' + (barMid ? (barMid.fillRatio * 100).toFixed(1) : '') + '%)');
  check(!!barMid && barMid.fillHeight > 0 && barMid.barWidth > 0 && Number(barMid.aria) >= 30 && Number(barMid.aria) <= 70, tag + ' 진행률 바 채움 width·height > 0% · aria-valuenow ' + (barMid ? barMid.aria : '') + '%');
  await overflow('본문 뷰어 진행률 바(중간)');
  await shot('bible_progress_bar_1225_69_390.png');

  /* 맨 아래까지 스크롤 → 100% */
  await page.evaluate(() => {
    const b = document.getElementById('bibleBody');
    b.scrollTop = b.scrollHeight;
    b.dispatchEvent(new Event('scroll'));
  });
  await sleep(400);
  const barEnd = await readBar();
  results.barEnd = barEnd;
  check(!!barEnd && barEnd.fillRatio >= 0.95 && Number(barEnd.aria) >= 95, tag + ' 맨 아래 스크롤 → 진행률 100% (' + (barEnd ? (barEnd.fillRatio * 100).toFixed(1) + '% · aria ' + barEnd.aria : '') + ')');

  /* 짧은 장(한 화면) → 100% · 다른 장 열면 0% 초기화 */
  await page.evaluate(() => { TG.bible.showChapter(19, 117); }); // 시편 117장 (2절 — 한 화면에 다 들어오는 짧은 장)
  await wait(() => { const t = document.getElementById('bibleTitle'); const b = document.getElementById('bibleBody'); return t && t.textContent.indexOf('시편 117장') >= 0 && b && b.querySelectorAll('.bible-v').length > 0; }, null, 8000);
  await sleep(350);
  const barShort = await readBar();
  results.barShort = barShort;
  check(!!barShort && barShort.scrollHeight <= barShort.clientHeight + 2 && barShort.fillRatio >= 0.97 && Number(barShort.aria) >= 97, tag + ' 한 화면 짧은 장(시편 117장) → 스크롤 없음 · 진행률 100% (' + (barShort ? (barShort.fillRatio * 100).toFixed(1) + '% · ' + barShort.scrollHeight + '/' + barShort.clientHeight : '') + ')');
  await page.evaluate(() => { TG.bible.showChapter(41, 15); }); // 다시 마가복음 15장
  await wait(() => { const t = document.getElementById('bibleTitle'); const b = document.getElementById('bibleBody'); return t && t.textContent.indexOf('마가복음 15장') >= 0 && b && b.querySelectorAll('.bible-v').length > 0; }, null, 8000);
  await sleep(350);
  const barReset = await readBar();
  results.barReset = barReset;
  check(!!barReset && barReset.scrollTop === 0 && barReset.fillRatio <= 0.05, tag + ' 다른 장을 새로 열면 맨 위 0%로 초기화 (' + (barReset ? (barReset.fillRatio * 100).toFixed(1) + '%' : '') + ')');

  /* 닫으면 정리 */
  await page.evaluate(() => { TG.bible.close(true); });
  await wait(() => !document.getElementById('bibleViewer'), null, 6000);
  await sleep(250);
  const closed = await page.evaluate(() => ({ viewer: !!document.getElementById('bibleViewer'), bar: !!document.getElementById('bibleProgress') }));
  check(!closed.viewer && !closed.bar, tag + ' 뷰어 닫으면 진행률 바 DOM 정리');

  /* 맥체인 본문(기본 파랑) · 전체성경 모드도 진행률 바 공통 */
  await page.click('#mcOpen0');
  await page.waitForSelector('#bibleViewer', { visible: true, timeout: 6000 });
  await wait(() => { const b = document.getElementById('bibleBody'); return b && b.querySelectorAll('.bible-v').length > 0 && document.getElementById('bibleProgressFill'); }, null, 8000);
  await sleep(300);
  const barMc = await readBar();
  results.barMcheyne = barMc;
  check(!!barMc && barMc.barWidth >= 3 && barMc.bg === 'rgb(37, 99, 235)' && barMc.cls.indexOf('tb') < 0, tag + ' 맥체인 본문 보기 → 진행률 바 기본 파랑 #2563eb (.tb 없음)');
  await page.evaluate(() => { TG.bible.close(true); });
  await wait(() => !document.getElementById('bibleViewer'), null, 6000);
  await sleep(250);
  await page.evaluate(() => { TG.bible.openAll(); });
  await page.waitForSelector('#bibleViewer', { visible: true, timeout: 6000 });
  await wait(() => { const b = document.getElementById('bibleBody'); return b && b.querySelectorAll('.bible-v').length > 0 && document.getElementById('bibleProgressFill'); }, null, 8000);
  await sleep(300);
  const barAll = await readBar();
  results.barAll = barAll;
  check(!!barAll && barAll.barWidth >= 3 && barAll.bg === 'rgb(37, 99, 235)', tag + ' 전체성경 보기 → 진행률 바 표시 (기본 파랑)');
  await page.evaluate(() => { TG.bible.close(true); });
  await sleep(300);

  /* ---------- 6) 버전 · 콘솔 에러 ---------- */
  const ver = await page.evaluate(() => TG.VERSION);
  check(ver === '1225-69', tag + ' 앱 버전 1225-69 (' + ver + ')');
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
  console.log('\n=== 1225-69 성경읽기 미션명·5본문 완료·뷰어 진행률 바 브라우저 검증: ' + passed + ' 통과, ' + failed + ' 실패 · 콘솔에러 ' + results.errors.length + ' · 스크린샷 ' + results.shots.length + '장 ===');
  process.exit(failed || results.errors.length ? 1 : 0);
})().catch((e) => { console.error('브라우저 테스트 예외:', e); fs.writeFileSync(REPORT, JSON.stringify(Object.assign({ error: String((e && e.stack) || e) }, results), null, 2)); process.exit(1); });
