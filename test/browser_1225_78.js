// 1225-78 브라우저 검증 — 동행부(TOGETHER): 오늘의 성경 뷰어 하단 읽음 체크(맥체인과 동일)
//  viewport: 390×844 · 로컬 mock DB만 사용(Firebase 실제 DB 쓰기 0)
//  - 오늘(2026-12-28) 오늘의 성경 뷰어 → 하단 「✓ 이 구절 읽음 체크」 표시 · 닫기 버튼 숨김
//  - 클릭 → 뷰어 유지 · 「읽음 완료 ✓」 전환 · mock DB _todayBible/2026-12-28 = { done, completedAt, late:false } · 뒤쪽 카드/진행률/도넛 반영
//  - 다시 클릭 → 해제(DELETE) · 라벨 「✓ 이 구절 읽음 체크」 복귀
//  - 지난 날짜(자정 이후) 열기 → 클릭 시 late:true 기록 + 지각 안내 토스트 + 뒤쪽 카드 지각 배지
//  - 미래 날짜 열기 → 버튼 잠김(disabled · locked · 잠김 문구) · 토글 차단 · DB 쓰기 0
//  - 다음 장 이동/전체성경 목록에서도 원래 ymd(2026-12-28) 기준 체크 유지
//  - 회귀 없음: 기존 맥체인 openFromMcheyne(버튼 표시·완료 시 닫힘) · 전체성경 openAll(체크 숨김 · 닫기 버튼)
//  - 콘솔 에러 0 · 가로 넘침 0 · 앱 버전 1225-78
//  - 스크린샷: today_bible_check_1225_78_390.png · today_bible_check_done_1225_78_390.png · today_bible_check_late_1225_78_390.png · today_bible_check_future_1225_78_390.png
// usage: node test/browser_1225_78.js
const fs = require('fs');
const path = require('path');
const http = require('http');
const puppeteer = require('/workspace/uilab/node_modules/puppeteer');

const ROOT = path.join(__dirname, '..');
const OUT = path.join(__dirname, 'shots');
const REPORT = path.join(__dirname, 'today_bible_check_1225_78_report.json');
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
  window.__db = db; window.__net = []; window.__writes = [];
  Object.defineProperty(navigator, 'serviceWorker', { value: undefined, configurable: true });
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

  const shot = async (name, keepToast) => {
    if (!keepToast) { try { await page.evaluate(() => { const t = document.getElementById('toastRoot'); if (t) t.innerHTML = ''; }); } catch (e) {} }
    await sleep(300);
    const file = path.join(OUT, name);
    await page.screenshot({ path: file });
    results.shots.push(path.relative(ROOT, file));
    console.log('  📸 ' + name);
  };
  const overflow = async (label) => {
    const r = await page.evaluate(() => ({ sw: document.documentElement.scrollWidth, iw: window.innerWidth, bw: document.body.scrollWidth }));
    check(r.sw <= r.iw + 1 && r.bw <= r.iw + 1, tag + ' ' + label + ' 가로 넘침 없음 (' + r.sw + ' ≤ ' + r.iw + ')');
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
  const writesNow = () => page.evaluate(() => JSON.parse(JSON.stringify(window.__writes)));
  const resetWrites = () => page.evaluate(() => { window.__writes.length = 0; });
  const closeViewer = async () => {
    await page.evaluate(() => { try { TG.bible.close(true); } catch (e) {} });
    await wait(() => !document.getElementById('bibleViewer'), null, 5000);
    await sleep(150);
  };
  const waitViewerVerse = () => wait(() => { const b = document.getElementById('bibleBody'); return b && b.querySelectorAll('.bible-v').length > 0; }, null, 8000);
  const checkBtnState = () => page.evaluate(() => {
    const b = document.getElementById('bibleCheckBtn'), c = document.getElementById('bibleFootCloseBtn'), t = document.getElementById('bibleTitle');
    const rect = b ? b.getBoundingClientRect() : null;
    return {
      open: !!(window.TG && TG.bible && TG.bible.isOpen()), hasViewer: !!document.getElementById('bibleViewer'),
      hidden: b ? b.hidden : null, text: b ? b.textContent.trim() : '', disabled: b ? b.disabled : null,
      locked: b ? b.classList.contains('locked') : false, done: b ? b.classList.contains('done') : false,
      pressed: b ? b.getAttribute('aria-pressed') : null, ariaDisabled: b ? b.getAttribute('aria-disabled') : null,
      closeHidden: c ? c.hidden : null, display: b ? getComputedStyle(b).display : '', btnH: rect ? Math.round(rect.height) : 0,
      btnBottom: rect ? Math.round(rect.bottom) : 0, title: t ? t.textContent.replace(/\s+/g, ' ').trim() : '',
      mode: TG.bible.state.mode, ymd: TG.bible.state.ymd
    };
  });

  console.log('\n=== ' + tag + 'px ===');
  await page.goto(base, { waitUntil: 'domcontentloaded', timeout: 15000 });
  await page.waitForSelector('.gate-card', { timeout: 8000 });
  await sleep(200);

  /* ---------- 0) 오너 가입 · 오늘 날짜 고정(2026-12-28) ---------- */
  await page.click('.gate-tab:nth-child(2)'); await sleep(150);
  await setVal('#signupId', 'choe'); await setVal('#signupName', '최성영'); await setVal('#signupPw', '1234'); await setVal('#signupPw2', '1234');
  await page.click('#btnSignup');
  await page.waitForSelector('#appShell', { visible: true, timeout: 10000 });
  await wait(() => window.TG && TG.app && TG.auth && TG.auth.me && TG.auth.me() && TG.auth.me().id === 'choe', null, 8000);
  await sleep(350);
  const ownerKey = await page.evaluate(() => TG.auth.me().key);
  const ver = await page.evaluate(() => TG.VERSION);
  check(ver === '1225-78', tag + ' 앱 버전 1225-78 (' + ver + ')');
  await page.evaluate(() => { TG.today = () => '2026-12-28'; });
  await page.evaluate(() => {
    TG.ui.tab = 'mission'; TG.ui.mView = 'mine';
    TG.missions.mcDate = '2026-12-28'; TG.missions.mcMonth = '2026-12'; TG.missions.mcCalOpen = false;
    TG.app.render();
    if (TG.missions.sheetKey) TG.missions.closeMission(true);
    TG.missions.openMission('mcheyne');
  });
  await page.waitForSelector('#mcTodayBibleRow', { visible: true, timeout: 6000 });
  await sleep(350);
  const todayCard = await page.evaluate(() => {
    const row = document.getElementById('mcTodayBibleRow');
    const openBtn = document.getElementById('mcTodayBibleOpen');
    return { txt: row ? row.textContent.replace(/\s+/g, ' ').trim() : '', openOnclick: openBtn ? openBtn.getAttribute('onclick') : '', today: TG.today() };
  });
  check(todayCard.today === '2026-12-28' && todayCard.txt.indexOf('마가복음 15장') >= 0 && todayCard.openOnclick.indexOf("TG.bible.openTodayBible('2026-12-28')") >= 0, tag + ' 준비 — 오늘(2026-12-28) 오늘의 성경 카드 = 마가복음 15장 · 📖 말씀 버튼');
  await overflow('맥체인 팝업(오늘의 성경 카드)');

  /* ---------- 1) 오늘의 성경 뷰어 열기 → 하단 「✓ 이 구절 읽음 체크」 표시 · 닫기 버튼 숨김 ---------- */
  await page.click('#mcTodayBibleOpen');
  await page.waitForSelector('#bibleViewer', { visible: true, timeout: 6000 });
  await waitViewerVerse();
  await sleep(250);
  const st1 = await checkBtnState();
  const body1 = await page.evaluate(() => ({ verses: document.querySelectorAll('#bibleBody .bible-v').length, first: document.querySelector('#bibleBody .bible-v') ? document.querySelector('#bibleBody .bible-v').textContent.replace(/\s+/g, ' ').trim().slice(0, 50) : '' }));
  results.open = { st1, body1 };
  check(st1.open && st1.hasViewer && st1.mode === 'todayBible' && st1.ymd === '2026-12-28', tag + ' 오늘의 성경 뷰어 열림 — mode todayBible · ymd 2026-12-28 (' + st1.mode + ' · ' + st1.ymd + ')');
  check(st1.title.indexOf('마가복음 15장') >= 0 && st1.title.indexOf('오늘의 성경') >= 0, tag + ' 뷰어 제목 = 마가복음 15장 · 부제 오늘의 성경 («' + st1.title + '»)');
  check(body1.verses > 0 && body1.first.length > 0, tag + ' 마가복음 15장 본문 표시 (' + body1.verses + '절 · «' + body1.first + '»)');
  check(st1.hidden === false && st1.display !== 'none' && st1.btnH >= 30 && st1.btnBottom <= 844, tag + ' 하단 「✓ 이 구절 읽음 체크」 버튼 보임 (display ' + st1.display + ' · 높이 ' + st1.btnH + ' · bottom ' + st1.btnBottom + ')');
  check(st1.text === '✓ 이 구절 읽음 체크' && st1.disabled === false && st1.done === false && st1.pressed === 'false', tag + ' 체크 전 버튼 상태 — 라벨 「✓ 이 구절 읽음 체크」 · 활성 · aria-pressed false');
  check(st1.closeHidden === true, tag + ' 하단 닫기 버튼 숨김 (맥체인과 동일)');
  await overflow('오늘의 성경 뷰어(체크 전)');
  await shot('today_bible_check_1225_78_390.png');

  /* ---------- 2) 클릭 → 뷰어 유지 · 「읽음 완료 ✓」 · _todayBible 기록 · 뒤쪽 카드 반영 ---------- */
  await resetWrites();
  await page.evaluate(() => { document.getElementById('toastRoot').innerHTML = ''; });
  await page.click('#bibleCheckBtn');
  await wait(() => { const b = document.getElementById('bibleCheckBtn'); return b && b.textContent.trim() === '읽음 완료 ✓'; }, null, 6000);
  await sleep(350);
  const st2 = await checkBtnState();
  const afterOn = await page.evaluate((ownerKey) => {
    const userNode = (window.__db.together_mission_mcheyne || {})[ownerKey] || {};
    const row = document.getElementById('mcTodayBibleRow');
    const foot = document.querySelector('#sheetBody .foot-note');
    const donut = document.getElementById('mcDonutRead');
    return {
      saved: userNode._todayBible ? userNode._todayBible['2026-12-28'] : undefined,
      dayNode: userNode['2026-12-28'] === undefined ? null : userNode['2026-12-28'],
      state: TG.missions.todayBibleState(ownerKey, '2026-12-28'),
      cardDone: row ? row.classList.contains('done') : false,
      badge: document.getElementById('mcTodayBibleChk') ? document.getElementById('mcTodayBibleChk').textContent.trim() : '',
      foot: foot ? foot.textContent.replace(/\s+/g, ' ').trim() : '',
      donut: donut ? donut.textContent.trim() : '',
      toast: document.getElementById('toastRoot').textContent
    };
  }, ownerKey);
  const wOn = await writesNow();
  results.afterCheck = { st2, afterOn, writes: wOn };
  check(st2.hasViewer && st2.open, tag + ' 클릭 후 뷰어 유지 (닫히지 않음)');
  check(st2.text === '읽음 완료 ✓' && st2.done === true && st2.pressed === 'true', tag + ' 버튼 라벨 「읽음 완료 ✓」 · done 클래스 · aria-pressed true');
  check(!!afterOn.saved && afterOn.saved.done === true && afterOn.saved.late === false && typeof afterOn.saved.completedAt === 'number' && afterOn.saved.completedAt > 0, tag + ' mock DB _todayBible/2026-12-28 = { done:true, completedAt, late:false } (1225-74 메타 형식)');
  check(afterOn.state === true && afterOn.dayNode === null, tag + ' todayBibleState true · 맥체인 4본문 날짜 노드는 건드리지 않음');
  check(wOn.length === 1 && wOn[0].m === 'PUT' && wOn[0].p === 'together_mission_mcheyne/' + ownerKey + '/_todayBible/2026-12-28', tag + ' DB 쓰기 1회 — PUT _todayBible/2026-12-28');
  check(afterOn.cardDone === true && afterOn.badge.indexOf('✓ 오늘의 성경') >= 0, tag + ' 뒤쪽 오늘의 성경 카드 done · ✓ 오늘의 성경 배지 (' + afterOn.badge + ')');
  check(afterOn.foot.indexOf('1/5') >= 0, tag + ' 뒤쪽 진행률 1/5 즉시 동기화 («' + afterOn.foot + '»)');
  check(afterOn.donut === '1 / 1,189장', tag + ' 뒤쪽 도넛 읽은 장수 1 / 1,189장 동기화 (' + afterOn.donut + ')');
  check(afterOn.toast.indexOf('지각 체크') < 0, tag + ' 오늘 제때 체크 → 지각 토스트 없음');
  await overflow('오늘의 성경 뷰어(체크 후)');
  await shot('today_bible_check_done_1225_78_390.png');

  /* ---------- 3) 다시 클릭 → 해제 · 라벨 복귀 ---------- */
  await resetWrites();
  await page.click('#bibleCheckBtn');
  await wait(() => { const b = document.getElementById('bibleCheckBtn'); return b && b.textContent.trim() === '✓ 이 구절 읽음 체크'; }, null, 6000);
  await sleep(350);
  const st3 = await checkBtnState();
  const afterOff = await page.evaluate((ownerKey) => {
    const userNode = (window.__db.together_mission_mcheyne || {})[ownerKey] || {};
    const row = document.getElementById('mcTodayBibleRow');
    const foot = document.querySelector('#sheetBody .foot-note');
    return {
      saved: userNode._todayBible ? userNode._todayBible['2026-12-28'] : undefined,
      state: TG.missions.todayBibleState(ownerKey, '2026-12-28'),
      cardDone: row ? row.classList.contains('done') : false,
      badge: document.getElementById('mcTodayBibleChk') ? document.getElementById('mcTodayBibleChk').textContent.trim() : '',
      foot: foot ? foot.textContent.replace(/\s+/g, ' ').trim() : ''
    };
  }, ownerKey);
  const wOff = await writesNow();
  results.afterUncheck = { st3, afterOff, writes: wOff };
  check(st3.hasViewer && st3.text === '✓ 이 구절 읽음 체크' && st3.done === false && st3.pressed === 'false', tag + ' 다시 클릭 → 라벨 「✓ 이 구절 읽음 체크」 복귀 · 뷰어 유지');
  check(afterOff.state === false && afterOff.saved === undefined, tag + ' 해제 → _todayBible/2026-12-28 삭제');
  check(wOff.length === 1 && wOff[0].m === 'DELETE' && wOff[0].p === 'together_mission_mcheyne/' + ownerKey + '/_todayBible/2026-12-28', tag + ' 해제 DB 쓰기 = DELETE _todayBible/2026-12-28 1회');
  check(afterOff.cardDone === false && afterOff.badge.indexOf('✓ 오늘의 성경') < 0 && afterOff.foot.indexOf('0/5') >= 0, tag + ' 뒤쪽 카드 done 해제 · 배지 원복 · 진행률 0/5');

  /* ---------- 4) 지난 날짜(자정 이후) → 클릭 시 late:true + 지각 안내 토스트 ---------- */
  await page.evaluate(() => { TG.today = () => '2026-12-29'; TG.missions.renderSheetBody(); });
  await sleep(300);
  await resetWrites();
  await page.evaluate(() => { document.getElementById('toastRoot').innerHTML = ''; });
  await page.click('#bibleCheckBtn');
  await wait(() => { const b = document.getElementById('bibleCheckBtn'); return b && b.textContent.trim() === '읽음 완료 ✓'; }, null, 6000);
  await sleep(350);
  const st4 = await checkBtnState();
  const afterLate = await page.evaluate((ownerKey) => {
    const userNode = (window.__db.together_mission_mcheyne || {})[ownerKey] || {};
    const row = document.getElementById('mcTodayBibleRow');
    return {
      saved: userNode._todayBible ? userNode._todayBible['2026-12-28'] : undefined,
      info: TG.missions.todayBibleInfo(ownerKey, '2026-12-28'),
      cardLate: row ? row.classList.contains('late') : false,
      hasBadge: !!(row && row.querySelector('.late-badge')),
      toast: document.getElementById('toastRoot').textContent
    };
  }, ownerKey);
  const wLate = await writesNow();
  results.late = { st4, afterLate, writes: wLate };
  check(!!afterLate.saved && afterLate.saved.done === true && afterLate.saved.late === true && typeof afterLate.saved.completedAt === 'number', tag + ' 지난 날짜(자정 이후) 클릭 → _todayBible/2026-12-28 = { done:true, completedAt, late:true }');
  check(afterLate.info.late === true && afterLate.info.done === true, tag + ' todayBibleInfo late:true · done:true');
  check(afterLate.toast.indexOf('자정 이후 지각 체크') >= 0 && afterLate.toast.indexOf('벌금은 부과됩니다') >= 0, tag + ' 지각 안내 토스트 표시 («자정 이후 지각 체크 · 벌금은 부과됩니다»)');
  check(st4.hasViewer && st4.open && st4.text === '읽음 완료 ✓', tag + ' 지각 체크 후에도 뷰어 유지 · 「읽음 완료 ✓」');
  check(afterLate.cardLate === true && afterLate.hasBadge === true, tag + ' 뒤쪽 오늘의 성경 카드 .late · 지각 배지');
  check(wLate.length === 1 && wLate[0].m === 'PUT' && wLate[0].p === 'together_mission_mcheyne/' + ownerKey + '/_todayBible/2026-12-28' && wLate[0].body && wLate[0].body.late === true, tag + ' 지각 체크 DB 쓰기 = PUT 1회 · body.late true');
  await shot('today_bible_check_late_1225_78_390.png', true);
  /* 해제 → 다음 단계 준비 */
  await page.click('#bibleCheckBtn');
  await wait(() => { const b = document.getElementById('bibleCheckBtn'); return b && b.textContent.trim() === '✓ 이 구절 읽음 체크'; }, null, 6000);
  await sleep(250);
  const lateOff = await page.evaluate((ownerKey) => ({ state: TG.missions.todayBibleState(ownerKey, '2026-12-28'), saved: ((window.__db.together_mission_mcheyne || {})[ownerKey] || {})._todayBible }), ownerKey);
  check(lateOff.state === false && (!lateOff.saved || lateOff.saved['2026-12-28'] === undefined), tag + ' 지각 체크 해제 → 경로 삭제 · 라벨 복귀');
  await closeViewer();

  /* ---------- 5) 미래 날짜 → 버튼 잠김(disabled) · 토글 차단 · DB 쓰기 0 ---------- */
  await page.evaluate(() => { TG.today = () => '2026-12-28'; TG.missions.setMcDate('2026-12-29'); });
  await sleep(350);
  const futCard = await page.evaluate(() => { const r = document.getElementById('mcTodayBibleRow'); return { txt: r ? r.textContent.replace(/\s+/g, ' ').trim() : '', locked: r ? r.classList.contains('mc-tb-locked') : false, chkDisabled: document.getElementById('mcTodayBibleChk') ? document.getElementById('mcTodayBibleChk').disabled : null }; });
  check(futCard.locked && futCard.chkDisabled === true && futCard.txt.indexOf('마가복음 16장') >= 0, tag + ' 준비 — 내일(2026-12-29) 카드 = 마가복음 16장 · 잠금');
  await page.click('#mcTodayBibleOpen');
  await page.waitForSelector('#bibleViewer', { visible: true, timeout: 6000 });
  await waitViewerVerse();
  await sleep(250);
  const st5 = await checkBtnState();
  await resetWrites();
  await page.evaluate(() => { document.getElementById('toastRoot').innerHTML = ''; });
  const futRes = await page.evaluate(() => TG.bible.toggleRead());
  await sleep(200);
  const afterFut = await page.evaluate((ownerKey) => ({
    state: TG.missions.todayBibleState(ownerKey, '2026-12-29'),
    isOpen: TG.bible.isOpen(),
    toast: document.getElementById('toastRoot').textContent
  }), ownerKey);
  const wFut = await writesNow();
  results.future = { st5, futRes, afterFut, writes: wFut };
  check(st5.title.indexOf('마가복음 16장') >= 0 && st5.title.indexOf('오늘의 성경') >= 0, tag + ' 미래 날짜 오늘의 성경 뷰어 = 마가복음 16장 («' + st5.title + '»)');
  check(st5.hidden === false && st5.disabled === true && st5.locked === true && st5.ariaDisabled === 'true', tag + ' 미래 날짜 — 체크 버튼 비활성(disabled · locked · aria-disabled)');
  check(st5.text === '🔒 내일(00:00 이후)부터 체크할 수 있어요', tag + ' 미래 날짜 잠김 문구 «🔒 내일(00:00 이후)부터 체크할 수 있어요» (' + st5.text + ')');
  check(st5.closeHidden === true, tag + ' 미래 날짜에서도 하단 닫기 버튼 숨김');
  check(futRes === false && afterFut.state === false && afterFut.isOpen === true, tag + ' 미래 날짜 toggleRead 차단(false) · 상태 변화 없음 · 뷰어 유지');
  check(afterFut.toast.indexOf('내일(00:00 이후)부터 체크할 수 있어요') >= 0, tag + ' 미래 날짜 토스트 안내');
  check(wFut.length === 0, tag + ' 미래 날짜 차단 시 DB 쓰기 0건');
  await overflow('오늘의 성경 뷰어(미래 날짜 잠김)');
  await shot('today_bible_check_future_1225_78_390.png');
  await closeViewer();

  /* ---------- 6) 다음 장 이동·전체성경 목록에서도 원래 ymd(2026-12-28) 기준 체크 유지 ---------- */
  await page.evaluate(() => { TG.missions.setMcDate('2026-12-28'); });
  await sleep(350);
  await page.click('#mcTodayBibleOpen');
  await page.waitForSelector('#bibleViewer', { visible: true, timeout: 6000 });
  await waitViewerVerse();
  await sleep(200);
  await page.click('#bibleNextBtn');
  await wait(() => { const t = document.getElementById('bibleTitle'); return t && t.textContent.indexOf('마가복음 16장') >= 0 && document.querySelectorAll('#bibleBody .bible-v').length > 0; }, null, 8000);
  await sleep(200);
  const navSt = await checkBtnState();
  check(navSt.title.indexOf('마가복음 16장') >= 0 && navSt.title.indexOf('오늘의 성경') >= 0, tag + ' 다음 장 이동 → 제목 마가복음 16장 · 부제 오늘의 성경 유지');
  check(navSt.ymd === '2026-12-28' && navSt.mode === 'todayBible' && navSt.hidden === false && navSt.text === '✓ 이 구절 읽음 체크', tag + ' 장 이동 후에도 원래 ymd=2026-12-28 · 모드 todayBible · 체크 버튼 유지');
  await resetWrites();
  await page.click('#bibleCheckBtn');
  await wait(() => { const b = document.getElementById('bibleCheckBtn'); return b && b.textContent.trim() === '읽음 완료 ✓'; }, null, 6000);
  await sleep(300);
  const afterNav = await page.evaluate((ownerKey) => {
    const userNode = (window.__db.together_mission_mcheyne || {})[ownerKey] || {};
    const tb = userNode._todayBible || {};
    return { y28: tb['2026-12-28'] || null, y29: tb['2026-12-29'] || null, open: TG.bible.isOpen(), state28: TG.missions.todayBibleState(ownerKey, '2026-12-28'), state29: TG.missions.todayBibleState(ownerKey, '2026-12-29') };
  }, ownerKey);
  const wNav = await writesNow();
  results.nav = { navSt, afterNav, writes: wNav };
  check(afterNav.state28 === true && afterNav.state29 === false && !!afterNav.y28 && afterNav.y28.done === true && afterNav.y29 === null, tag + ' 다른 장에서 체크해도 원래 날짜(2026-12-28) _todayBible 만 기록');
  check(afterNav.open === true && wNav.length === 1 && wNav[0].p === 'together_mission_mcheyne/' + ownerKey + '/_todayBible/2026-12-28', tag + ' 장 이동 상태 체크 — 뷰어 유지 · PUT _todayBible/2026-12-28 1회');
  /* 📚 전체성경 목록 → ‹ 뒤로 복귀해도 원래 날짜 기준 유지 */
  await page.click('#bibleAllBtn');
  await wait(() => { const t = document.getElementById('bibleTitle'); return t && t.textContent.indexOf('전체성경') >= 0 && !!document.getElementById('bibleBookGrid'); }, null, 5000);
  await sleep(200);
  const pickSt = await checkBtnState();
  check(pickSt.hidden === false && pickSt.closeHidden === true && pickSt.text === '읽음 완료 ✓', tag + ' 전체성경 목록 보기에서도 todayBible 체크 버튼(읽음 완료 ✓) 유지');
  await page.click('#biblePickerBackBtn');
  await wait(() => { const t = document.getElementById('bibleTitle'); return t && t.textContent.indexOf('마가복음 16장') >= 0 && document.querySelectorAll('#bibleBody .bible-v').length > 0; }, null, 8000);
  await sleep(200);
  const backSt = await checkBtnState();
  check(backSt.title.indexOf('마가복음 16장') >= 0 && backSt.text === '읽음 완료 ✓' && backSt.ymd === '2026-12-28', tag + ' ‹ 뒤로 → 보던 장(마가복음 16장) 복귀 · 체크 상태 유지');
  await page.click('#bibleCheckBtn');
  await wait(() => { const b = document.getElementById('bibleCheckBtn'); return b && b.textContent.trim() === '✓ 이 구절 읽음 체크'; }, null, 6000);
  await sleep(250);
  const afterNavOff = await page.evaluate((ownerKey) => ({ state28: TG.missions.todayBibleState(ownerKey, '2026-12-28') }), ownerKey);
  check(afterNavOff.state28 === false, tag + ' 장 이동 상태에서 해제 → 2026-12-28 원복');
  await closeViewer();

  /* ---------- 7) 회귀 — 기존 맥체인 openFromMcheyne 동작 그대로 ---------- */
  await page.evaluate(() => { TG.missions.renderSheetBody(); });
  await sleep(250);
  await page.click('#mcOpen0');
  await page.waitForSelector('#bibleViewer', { visible: true, timeout: 6000 });
  await waitViewerVerse();
  await sleep(250);
  const mcSt = await checkBtnState();
  check(mcSt.mode === 'mcheyne' && mcSt.ymd === '2026-12-28' && mcSt.hidden === false && mcSt.closeHidden === true, tag + ' 회귀: 맥체인 뷰어 — mode mcheyne · ymd 2026-12-28 · 체크 버튼 표시 · 닫기 숨김');
  check(mcSt.title.indexOf('역대하 33장') >= 0 && mcSt.text === '✓ 이 구절 읽음 체크', tag + ' 회귀: 맥체인 뷰어 제목 역대하 33장 · 라벨 「✓ 이 구절 읽음 체크»');
  await resetWrites();
  await page.click('#bibleCheckBtn');
  await wait(() => !document.getElementById('bibleViewer'), null, 6000);
  await sleep(300);
  const afterMc = await page.evaluate((ownerKey) => {
    const userNode = (window.__db.together_mission_mcheyne || {})[ownerKey] || {};
    const day = userNode['2026-12-28'] || {};
    return { slot0: day[0] === undefined ? null : day[0], state: TG.missions.mcheyneState(ownerKey, '2026-12-28'), open: TG.bible.isOpen() };
  }, ownerKey);
  const wMc = await writesNow();
  results.mcheyne = { mcSt, afterMc, writes: wMc };
  check(afterMc.slot0 === true && afterMc.state[0] === true && afterMc.open === false, tag + ' 회귀: 맥체인 체크 완료 → 1번 본문 true · 뷰어 닫힘 동작 유지');
  check(wMc.some(x => x.m === 'PUT' && x.p === 'together_mission_mcheyne/' + ownerKey + '/2026-12-28/0') && !wMc.some(x => x.p.indexOf('_todayBible') >= 0), tag + ' 회귀: 맥체인 체크 저장 = 함께 미션 슬롯 0 경로(오늘의 성경 경로 무변경)');
  await sleep(200);
  await page.click('#mcOpen0');
  await page.waitForSelector('#bibleViewer', { visible: true, timeout: 6000 });
  await waitViewerVerse();
  await sleep(250);
  const mcDoneSt = await checkBtnState();
  check(mcDoneSt.text === '읽음 완료 ✓' && mcDoneSt.done === true, tag + ' 회귀: 맥체인 체크된 본문 → 「읽음 완료 ✓」 표시 유지');
  await page.click('#bibleCheckBtn');
  await wait(() => { const b = document.getElementById('bibleCheckBtn'); return b && b.textContent.trim() === '✓ 이 구절 읽음 체크'; }, null, 6000);
  await sleep(250);
  const mcOff = await page.evaluate((ownerKey) => ({ state: TG.missions.mcheyneState(ownerKey, '2026-12-28')[0], open: TG.bible.isOpen() }), ownerKey);
  check(mcOff.state === false && mcOff.open === true, tag + ' 회귀: 맥체인 해제 → 뷰어 유지 · 슬롯 0 해제');
  await closeViewer();

  /* ---------- 8) 회귀 — 전체성경 openAll: 체크 숨김 · 닫기 버튼 표시 유지 ---------- */
  await page.evaluate(() => { TG.missions.renderSheetBody(); });
  await sleep(200);
  await page.click('#mcBibleAllBtn');
  await page.waitForSelector('#bibleViewer', { visible: true, timeout: 6000 });
  await sleep(450);
  const allSt = await checkBtnState();
  check(allSt.mode === 'all' && allSt.hidden === true && allSt.closeHidden === false, tag + ' 회귀: 전체성경(openAll) — 모드 all · 읽음 체크 숨김 · 닫기 버튼 표시');
  await page.click('#bibleFootCloseBtn');
  await wait(() => !document.getElementById('bibleViewer'), null, 6000);
  await sleep(200);

  /* ---------- 9) 콘솔 에러 0 ---------- */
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
  console.log('\n=== 1225-78 오늘의 성경 뷰어 하단 읽음 체크 브라우저 검증: ' + passed + ' 통과, ' + failed + ' 실패 · 콘솔에러 ' + results.errors.length + ' · 스크린샷 ' + results.shots.length + '장 ===');
  process.exit(failed || results.errors.length ? 1 : 0);
})().catch((e) => { console.error('브라우저 테스트 예외:', e); fs.writeFileSync(REPORT, JSON.stringify(Object.assign({ error: String((e && e.stack) || e) }, results), null, 2)); process.exit(1); });
