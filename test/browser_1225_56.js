// 1225-56 브라우저 검증 — 동행부(TOGETHER): 미션 주 목표(주 1~7회) · 조각/기도/감사 일 1회 인정 · 맥체인 내일(자정) 잠금
//  viewport: 390×844 · 1280×900
//  - 미션 설정: 주 목표 선택(주 1~6회 + 매일(주 7회)) → 저장 → together_mission_config/<미션>/weeklyTarget 반영
//  - 내 미션: 주 2회 배지 · 주 2회 중 1회 → 이번 주 완료 ✓ · 요약 '오늘 1회 인정 (작성 2건)'
//  - 주간 현황표: 주 2회 셀 1/2 → O
//  - 조각말씀 같은 날 2건: 글 2건 모두 표시 + '오늘 이미 인정됨 (추가 작성)' · 감사일기·기도(오늘 완료 2회 · 인정 1회) 동일
//  - 맥체인 내일(2026-12-28): 체크 버튼 4개 disabled·🔒 잠금 안내·전체 체크 잠김·mcToggle/mcSetAll/toggleRead 차단 토스트·DB 쓰기 0
//  - 오늘·지난 날짜 체크/해제 정상 · 성경 뷰어 버튼 상태 · 가로 넘침 0 · 콘솔 에러 0
// usage: node test/browser_1225_56.js
const fs = require('fs');
const path = require('path');
const http = require('http');
const puppeteer = require('/workspace/uilab/node_modules/puppeteer');

const ROOT = path.join(__dirname, '..');
const OUT = path.join(__dirname, 'shots');
const REPORT = path.join(__dirname, 'mission_1225_56_report.json');
const CHROME = '/workspace/.cache/puppeteer/chrome/linux-160.0.8195.19/chrome-linux64/chrome';
const MIME = { '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'application/javascript; charset=utf-8', '.json': 'application/json', '.webmanifest': 'application/manifest+json', '.png': 'image/png', '.jpg': 'image/jpeg', '.svg': 'image/svg+xml' };

function serve(root) {
  return new Promise((res) => {
    const srv = http.createServer((q, r) => {
      const u = decodeURIComponent(q.url.split('?')[0]);
      const rel = u === '/' ? '/index.html' : u;
      const file = path.join(root, path.normalize(rel).replace(/^(\.\.[/\\])+/, ''));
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
  const db = {};
  window.__db = db; window.__net = [];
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
    let body = null;
    try {
      if (m === 'GET') body = getPath(p);
      else if (m === 'PUT') { const v = opt.body ? JSON.parse(opt.body) : null; setPath(p, v); body = v; }
      else if (m === 'PATCH') { const v = JSON.parse(opt.body); for (const k of Object.keys(v)) setPath(p + '/' + k, v[k]); body = getPath(p); }
      else if (m === 'DELETE') { setPath(p, null); body = null; }
      else if (m === 'POST') { const v = JSON.parse(opt.body); const key = 'p' + String(++seq).padStart(3, '0'); setPath(p + '/' + key, v); body = { name: key }; }
    } catch (e) { return Promise.resolve({ ok: false, status: 500, json: () => Promise.resolve({ error: String(e) }) }); }
    return Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve(JSON.parse(JSON.stringify(body))) });
  };
}

const results = { checks: [], errors: [], shots: [], summary: null };
function check(ok, msg) { results.checks.push({ ok: !!ok, msg }); console.log('  ' + (ok ? '✓' : '✗') + ' ' + msg); }

async function runViewport(browser, base, w, h, tag) {
  const page = await browser.newPage();
  const errs = [];
  page.on('console', (m) => { if (m.type() === 'error') errs.push('console: ' + m.text().slice(0, 300)); });
  page.on('pageerror', (e) => errs.push('pageerror: ' + String((e && e.message) || e).slice(0, 300)));
  await page.setViewport({ width: w, height: h, deviceScaleFactor: 2 });
  await page.evaluateOnNewDocument(stubPage);
  await page.setRequestInterception(true);
  page.on('request', (req) => { const u = req.url(); if (/^http:\/\/127\.0\.0\.1/.test(u) || /^data:/.test(u) || /^blob:/.test(u)) req.continue().catch(() => {}); else req.abort().catch(() => {}); });

  const shot = async (name) => { await sleep(260); const file = path.join(OUT, name); await page.screenshot({ path: file }); results.shots.push(path.relative(ROOT, file)); console.log('  📸 ' + name); };
  const overflow = async (label) => { const r = await page.evaluate(() => ({ sw: document.documentElement.scrollWidth, iw: window.innerWidth, bw: document.body.scrollWidth })); check(r.sw <= r.iw + 1 && r.bw <= r.iw + 1, tag + ' ' + label + ' 가로 넘침 없음 (' + r.sw + ' ≤ ' + r.iw + ')'); };
  const clearToast = () => page.evaluate(() => { document.getElementById('toastRoot').innerHTML = ''; });
  const toastText = () => page.evaluate(() => document.getElementById('toastRoot').textContent);

  console.log('\n=== ' + tag + 'px ===');
  await page.goto(base, { waitUntil: 'domcontentloaded', timeout: 15000 });
  await page.waitForSelector('.gate-card', { timeout: 8000 });
  await page.click('.gate-tab:nth-child(2)'); await sleep(150);
  const fill = (sel, v) => page.$eval(sel, (el, vv) => {
    const proto = el.tagName === 'TEXTAREA' ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
    const set = Object.getOwnPropertyDescriptor(proto, 'value').set; set.call(el, vv);
    el.dispatchEvent(new Event('input', { bubbles: true })); el.dispatchEvent(new Event('change', { bubbles: true }));
  }, v);
  await fill('#signupId', 'choe'); await fill('#signupName', '최성영'); await fill('#signupPw', '1234'); await fill('#signupPw2', '1234');
  await page.click('#btnSignup');
  await page.waitForSelector('#appShell', { visible: true, timeout: 10000 });
  await page.waitForFunction(() => !document.getElementById('toastRoot').children.length, { timeout: 6000 }).catch(() => {});
  await sleep(300);

  const ctx = await page.evaluate(() => ({ ownerKey: TG.auth.me().key, today: TG.today(), tomorrow: TG.addDays(TG.today(), 1), yesterday: TG.addDays(TG.today(), -1) }));
  check(/^\d{4}-\d{2}-\d{2}$/.test(ctx.today), tag + ' 오늘 날짜 로컬 YYYY-MM-DD = ' + ctx.today);
  const today = ctx.today, tomorrow = ctx.tomorrow, yesterday = ctx.yesterday;

  /* ---------- 1) 미션 설정: 주 목표(주 1~7회) ---------- */
  await page.evaluate(() => { TG.ui.tab = 'mission'; TG.missions.setView('config'); });
  await page.waitForSelector('#cfgFreq_piece', { timeout: 6000 }); await sleep(250);
  const cfg0 = await page.evaluate(() => {
    const s = document.getElementById('cfgFreq_piece');
    return {
      tag: s ? s.tagName : '', opts: s ? Array.from(s.options).filter((o) => !o.hidden).map((o) => o.textContent) : [],
      val: s ? s.value : '', label: document.getElementById('app').textContent.indexOf('주 목표') >= 0,
      note: document.getElementById('app').textContent.indexOf('하루에 여러 번 기록해도 미션 인정은 1회') >= 0
    };
  });
  check(cfg0.tag === 'SELECT' && JSON.stringify(cfg0.opts) === JSON.stringify(['주 1회', '주 2회', '주 3회', '주 4회', '주 5회', '주 6회', '매일 (주 7회)']) && cfg0.label, tag + ' 미션 설정 주 목표 선택지 1~6회 + 매일(주 7회)');
  check(cfg0.note, tag + ' 미션 설정 하루 여러 번 → 인정 1회 안내');
  await page.select('#cfgFreq_piece', '2'); await sleep(120);
  await page.select('#cfgFreq_thanks', '2'); await sleep(120);
  await page.click('#cfgSaveBtn');
  await page.waitForFunction(() => document.getElementById('toastRoot').textContent.indexOf('미션 설정이 저장되었습니다') >= 0, { timeout: 6000 }).catch(() => {});
  await sleep(350);
  const cfg1 = await page.evaluate(() => ({
    piece: window.__db.together_mission_config.piece, thanks: window.__db.together_mission_config.thanks,
    sel: document.getElementById('cfgFreq_piece') ? document.getElementById('cfgFreq_piece').value : '',
    toast: document.getElementById('toastRoot').textContent
  }));
  check(cfg1.piece && cfg1.piece.freq === 'weekly' && cfg1.piece.weeklyTarget === 2 && cfg1.thanks.weeklyTarget === 2 && cfg1.sel === '2', tag + ' 주 목표 저장: 조각·감사 주 2회 (weeklyTarget=2) · 화면 값 유지');
  check(cfg1.toast.indexOf('미션 설정이 저장되었습니다') >= 0, tag + ' 설정 저장 토스트');
  await overflow('설정');
  await shot('mission_1225_56_config_' + tag + '.png');
  await clearToast();

  /* ---------- 2) 내 미션: 조각말씀 같은 날 2건 → 인정 1회, 주 2회 진행률 ---------- */
  await page.evaluate(() => TG.missions.setView('mine'));
  await page.waitForSelector('#pieceCard', { timeout: 6000 }); await sleep(250);
  await page.evaluate(async (t) => {
    await TG.db.post('together_mission_piece', { userKey: TG.auth.me().key, date: t, text: '오늘 조각 A', link: '', createdAt: 1001 });
    await TG.db.post('together_mission_piece', { userKey: TG.auth.me().key, date: t, text: '오늘 조각 B', link: '', createdAt: 1002 });
    if (TG.missions.refreshViews) TG.missions.refreshViews();
  }, today);
  await sleep(500);
  const mine1 = await page.evaluate(() => ({
    card: document.getElementById('pieceCard').textContent.replace(/\s+/g, ' ').trim(),
    freq: document.querySelector('#pieceCard .msum-freq') ? document.querySelector('#pieceCard .msum-freq').textContent : '',
    progress: document.getElementById('missionProgress').textContent.replace(/\s+/g, ' ').trim()
  }));
  check(mine1.freq === '주 2회' && mine1.card.indexOf('주 2회 중 1회') >= 0, tag + ' 조각말씀 카드: 주 2회 배지 · 주 2회 중 1회 (' + mine1.card.slice(0, 70) + ')');
  check(mine1.card.indexOf('오늘 1회 인정 (작성 2건)') >= 0, tag + ' 요약 카드: 오늘 1회 인정 (작성 2건)');
  await overflow('내 미션(조각 1/2)');
  await shot('mission_1225_56_mine_' + tag + '.png');

  /* 주간 현황표 1/2 */
  await page.evaluate(() => TG.missions.openWeeklyStatusSheet());
  await page.waitForSelector('#weeklyStatusTbl', { timeout: 5000 }); await sleep(300);
  const ws1 = await page.evaluate((t) => {
    const tr = document.querySelector('#weeklyStatusTbl tbody tr[data-key="' + TG.auth.me().key + '"]');
    const cell = tr ? tr.children[3].textContent.trim() : '';
    return { cell, meta: document.querySelector('.ws-meta').textContent.replace(/\s+/g, ' ').trim(), text: document.getElementById('missionSheet').textContent };
  }, today);
  check(ws1.cell === '1/2', tag + ' 주간 현황표 조각말씀 셀 1/2 (' + ws1.cell + ')');
  check(ws1.meta.indexOf('말씀 주 2회') >= 0 && ws1.meta.indexOf('감사 주 2회') >= 0, tag + ' 주간 현황표 안내 주 2회 반영');
  await overflow('주간 현황');
  await shot('mission_1225_56_weekly_' + tag + '.png');
  await page.evaluate(() => TG.missions.closeMission(true)); await sleep(300);
  await clearToast();

  /* 어제 1건 추가 → 주 2회 달성 */
  await page.evaluate(async (y) => {
    await TG.db.post('together_mission_piece', { userKey: TG.auth.me().key, date: y, text: '어제 조각', link: '', createdAt: 999 });
    if (TG.missions.refreshViews) TG.missions.refreshViews();
  }, yesterday);
  await sleep(500);
  const mine2 = await page.evaluate(() => ({ card: document.getElementById('pieceCard').textContent.replace(/\s+/g, ' ').trim(), pill: document.querySelector('#pieceCard .pill') ? document.querySelector('#pieceCard .pill').textContent : '', prog: document.getElementById('missionProgress').textContent.replace(/\s+/g, ' ').trim() }));
  check(mine2.pill.indexOf('이번 주 완료 ✓') >= 0 && mine2.card.indexOf('주 2회') >= 0, tag + ' 어제 1건 추가 → 주 2회 달성 · 이번 주 완료 ✓ (' + mine2.pill + ')');
  check(mine2.prog.indexOf('2/4') >= 0, tag + ' 이번 주 미션 진행률 2/4 (조각 2/2 + 감사 0/2)');
  await shot('mission_1225_56_mine_done_' + tag + '.png');

  /* 조각말씀 팝업: 글 2건 모두 + 중복 날짜 배지 */
  await page.evaluate(() => TG.missions.openMission('piece'));
  await page.waitForSelector('#allPieceList .entry', { timeout: 5000 }); await sleep(300);
  const pieceSheet = await page.evaluate(() => {
    const box = document.getElementById('allPieceList');
    const txt = box ? box.textContent : '';
    return {
      a: txt.indexOf('오늘 조각 A') >= 0, b: txt.indexOf('오늘 조각 B') >= 0,
      dupBadge: box ? box.querySelectorAll('.dup-day-badge').length : 0,
      dupTxt: box && box.querySelector('.dup-day-badge') ? box.querySelector('.dup-day-badge').textContent : '',
      note: document.getElementById('pieceOnceNote') ? document.getElementById('pieceOnceNote').textContent : '',
      sheetSub: document.getElementById('sheetTitle') ? document.getElementById('sheetTitle').textContent.replace(/\s+/g, ' ').trim() : ''
    };
  });
  check(pieceSheet.a && pieceSheet.b && pieceSheet.dupBadge >= 1 && pieceSheet.dupTxt.indexOf('오늘 이미 인정됨 (추가 작성)') >= 0, tag + ' 조각말씀 팝업: 두 글 모두 표시 + 오늘 이미 인정됨 (추가 작성) 배지');
  check(pieceSheet.note.indexOf('하루에 여러 번 올려도 미션 인정은 1회') >= 0 && pieceSheet.sheetSub.indexOf('주 2회') >= 0, tag + ' 조각말씀 팝업: 일 1회 인정 안내 · 제목 주 2회');
  await overflow('조각말씀 팝업');
  await shot('mission_1225_56_piece_' + tag + '.png');
  await page.evaluate(() => TG.missions.closeMission(true)); await sleep(300);
  await clearToast();

  /* 감사일기 같은 날 2건 */
  await page.evaluate(async (t) => {
    await TG.db.post('together_mission_thanks', { userKey: TG.auth.me().key, date: t, title: '오늘 감사1', text: '첫 감사', createdAt: 2001 });
    await TG.db.post('together_mission_thanks', { userKey: TG.auth.me().key, date: t, title: '오늘 감사2', text: '추가 감사', createdAt: 2002 });
    TG.missions.openMission('thanks');
  }, today);
  await page.waitForSelector('#allThanksList .entry', { timeout: 5000 }); await sleep(350);
  const thanksSheet = await page.evaluate(() => {
    const box = document.getElementById('allThanksList'); const txt = box ? box.textContent : '';
    return { a: txt.indexOf('오늘 감사1') >= 0, b: txt.indexOf('오늘 감사2') >= 0, dup: box ? Array.from(box.querySelectorAll('.dup-day-badge')).map((e) => e.textContent) : [], sub: document.getElementById('sheetTitle') ? document.getElementById('sheetTitle').textContent.replace(/\s+/g, ' ').trim() : '' };
  });
  check(thanksSheet.a && thanksSheet.b && thanksSheet.dup.some((x) => x.indexOf('오늘 이미 인정됨 (추가 작성)') >= 0), tag + ' 감사일기 팝업: 같은 날 2건 모두 표시 + 추가 작성 배지');
  check(thanksSheet.sub.indexOf('주 2회') >= 0, tag + ' 감사일기 팝업 제목 주 2회');
  await shot('mission_1225_56_thanks_' + tag + '.png');
  await page.evaluate(() => TG.missions.closeMission(true)); await sleep(300);
  await clearToast();

  /* 기도 같은 날 2회 */
  await page.evaluate(async (t) => {
    const ts = new Date(); ts.setHours(7, 0, 0, 0);
    await TG.db.post('together_mission_prayer/' + TG.auth.me().key + '/' + t, { sec: 600, completedAt: ts.getTime(), late: false });
    await TG.db.post('together_mission_prayer/' + TG.auth.me().key + '/' + t, { sec: 600, completedAt: ts.getTime() + 3600000, late: false });
    TG.missions.openMission('prayer');
  }, today);
  await page.waitForSelector('#prayerTodayLog', { timeout: 5000 }); await sleep(350);
  const prayerSheet = await page.evaluate(() => {
    const log = document.getElementById('prayerTodayLog');
    return {
      title: log ? log.querySelector('.sub-title').textContent : '', recs: log ? log.querySelectorAll('.pr-rec').length : 0,
      dup: log ? log.querySelectorAll('.dup-day-badge').length : 0,
      year: document.getElementById('prayerYearCard') ? document.getElementById('prayerYearCard').textContent.replace(/\s+/g, ' ').trim() : '',
      sub: document.getElementById('sheetTitle') ? document.getElementById('sheetTitle').textContent.replace(/\s+/g, ' ').trim() : ''
    };
  });
  check(prayerSheet.recs === 2 && prayerSheet.dup >= 1 && prayerSheet.title.indexOf('오늘 완료 2회 · 인정 1회') >= 0, tag + ' 기도 팝업: 오늘 완료 2회 · 인정 1회 · 기록 2건 모두 표시');
  check(prayerSheet.year.indexOf('하루에 여러 번 완료해도 인정은 1회') >= 0, tag + ' 기도 연간 카드 하루 1회 인정 안내');
  await overflow('기도 팝업');
  await shot('mission_1225_56_prayer_' + tag + '.png');
  await page.evaluate(() => TG.missions.closeMission(true)); await sleep(300);
  await clearToast();

  /* ---------- 3) 맥체인 내일(자정) 잠금 ---------- */
  await page.evaluate(() => { TG.missions.goCard('mcheyne'); });
  await page.waitForSelector('#mcDateInput', { timeout: 6000 }); await sleep(300);
  await page.evaluate((t) => TG.missions.setMcDate(t), tomorrow);
  await sleep(350);
  const lock = await page.evaluate(() => ({
    disabled: document.querySelectorAll('.mc-row-toggle[disabled]').length,
    lockedRows: document.querySelectorAll('.mc-read-row.locked').length,
    note: document.getElementById('mcFutureNote') ? document.getElementById('mcFutureNote').textContent.replace(/\s+/g, ' ').trim() : '',
    allBtn: document.getElementById('mcCheckAllBtn') ? { dis: document.getElementById('mcCheckAllBtn').disabled, txt: document.getElementById('mcCheckAllBtn').textContent.trim() } : null,
    locks: Array.from(document.querySelectorAll('.mc-row-toggle .mc-chk')).map((e) => e.textContent),
    dateVal: document.getElementById('mcDateInput') ? document.getElementById('mcDateInput').value : '',
    dbBefore: JSON.stringify((window.__db.together_mission_mcheyne || {}))
  }));
  check(lock.dateVal === tomorrow && lock.disabled === 4 && lock.lockedRows === 4 && lock.locks.every((x) => x === '🔒'), tag + ' 내일(' + tomorrow + ') 맥체인 체크 버튼 4개 disabled·🔒 잠금');
  check(lock.note.indexOf('내일(00:00 이후)부터 체크할 수 있어요') >= 0 && !!lock.allBtn && lock.allBtn.dis === true && lock.allBtn.txt.indexOf('🔒') >= 0, tag + ' 내일 잠금 안내 + 전체 체크 버튼 잠김');
  await overflow('맥체인 내일 잠금');
  await shot('mission_1225_56_mcheyne_locked_' + tag + '.png');
  await clearToast();
  // 비활성 버튼 클릭 → 변화 없음 / 핸들러 직접 호출 → 차단 토스트
  await page.evaluate(() => { const b = document.getElementById('mcChk0'); if (b) b.click(); });
  await sleep(150);
  const afterClick = await page.evaluate(() => JSON.stringify(window.__db.together_mission_mcheyne || {}));
  check(afterClick === lock.dbBefore, tag + ' 잠긴 체크 버튼 클릭 → DB 변화 없음');
  await page.evaluate(() => TG.missions.mcToggle(0)); await sleep(250);
  const t1 = await toastText();
  const afterMc = await page.evaluate(() => JSON.stringify(window.__db.together_mission_mcheyne || {}));
  check(t1.indexOf('내일(00:00 이후)부터 체크할 수 있어요') >= 0 && afterMc === lock.dbBefore, tag + ' mcToggle 직접 호출 → 차단 토스트 · 저장 0');
  await clearToast();
  await page.evaluate(async () => { const r = await TG.missions.mcSetAll(true); window.__setAllRes = r; }); await sleep(250);
  const t2 = await toastText();
  const setAllRes = await page.evaluate(() => window.__setAllRes);
  const afterAll = await page.evaluate(() => JSON.stringify(window.__db.together_mission_mcheyne || {}));
  check(setAllRes === false && t2.indexOf('내일(00:00 이후)부터 체크할 수 있어요') >= 0 && afterAll === lock.dbBefore, tag + ' mcSetAll(전체 체크) 미래 날짜 차단 · 저장 0');
  await clearToast();

  /* 성경 뷰어(본문) 읽음 체크 버튼도 잠금 */
  await page.evaluate((t) => TG.bible.openFromMcheyne(t, 0), tomorrow);
  await page.waitForSelector('#bibleCheckBtn', { timeout: 6000 }); await sleep(700);
  const bLock = await page.evaluate(() => { const b = document.getElementById('bibleCheckBtn'); return { dis: b.disabled, txt: b.textContent.trim(), locked: b.classList.contains('locked'), body: document.getElementById('bibleBody') ? document.getElementById('bibleBody').textContent.slice(0, 40) : '' }; });
  check(bLock.dis === true && bLock.locked && bLock.txt.indexOf('🔒') >= 0 && bLock.txt.indexOf('내일(00:00 이후)부터 체크할 수 있어요') >= 0, tag + ' 성경 뷰어 내일 체크 버튼 disabled·🔒 (' + bLock.txt + ')');
  await shot('mission_1225_56_bible_locked_' + tag + '.png');
  await clearToast();
  await page.evaluate(async () => { window.__bvRes = await TG.bible.toggleRead(); }); await sleep(300);
  const bvRes = await page.evaluate(() => window.__bvRes);
  const bvToast = await toastText();
  const afterBv = await page.evaluate(() => JSON.stringify(window.__db.together_mission_mcheyne || {}));
  check(bvRes === false && bvToast.indexOf('내일(00:00 이후)부터 체크할 수 있어요') >= 0 && afterBv === lock.dbBefore, tag + ' 성경 뷰어 toggleRead 미래 날짜 차단 · 저장 0');
  await clearToast();
  await page.evaluate(() => TG.bible.close(true)); await sleep(350);

  /* 오늘·지난 날짜는 정상 체크/해제 */
  await page.evaluate((t) => TG.missions.setMcDate(t), today);
  await sleep(350);
  const todayState = await page.evaluate(() => ({ dis: document.querySelectorAll('.mc-row-toggle[disabled]').length, note: !!document.getElementById('mcFutureNote') }));
  check(todayState.dis === 0 && !todayState.note, tag + ' 오늘(' + today + ') 체크 버튼 활성 · 잠금 안내 없음');
  await page.click('#mcChk0'); await sleep(500);
  const todayOn = await page.evaluate((args) => { const m = (window.__db.together_mission_mcheyne || {})[args.k] || {}; return !!(m[args.t] && m[args.t][0]); }, { k: ctx.ownerKey, t: today });
  await page.click('#mcChk0'); await sleep(500);
  const todayOff = await page.evaluate((args) => { const m = (window.__db.together_mission_mcheyne || {})[args.k] || {}; return !(m[args.t] && m[args.t][0]); }, { k: ctx.ownerKey, t: today });
  check(todayOn && todayOff, tag + ' 오늘 맥체인 체크 → 저장 → 해제 정상');
  await shot('mission_1225_56_mcheyne_today_' + tag + '.png');

  await page.evaluate((t) => TG.missions.setMcDate(t), yesterday);
  await sleep(350);
  const yState = await page.evaluate(() => ({ dis: document.querySelectorAll('.mc-row-toggle[disabled]').length, late: !!document.getElementById('mcLateNote') }));
  await page.click('#mcChk0'); await sleep(500);
  const yOn = await page.evaluate((args) => { const m = (window.__db.together_mission_mcheyne || {})[args.k] || {}; return !!(m[args.t] && m[args.t][0]); }, { k: ctx.ownerKey, t: yesterday });
  await page.click('#mcChk0'); await sleep(500);
  const yOff = await page.evaluate((args) => { const m = (window.__db.together_mission_mcheyne || {})[args.k] || {}; return !(m[args.t] && m[args.t][0]); }, { k: ctx.ownerKey, t: yesterday });
  check(yState.dis === 0 && yOn && yOff, tag + ' 지난 날짜(' + yesterday + ') 맥체인 체크/해제 정상');
  await page.evaluate(() => TG.missions.closeMission(true)); await sleep(350);
  await clearToast();

  /* ---------- 4) 홈: 주 N회(월~일) · 주간 진행률 ---------- */
  await page.evaluate(() => TG.app.go('home')); await sleep(400);
  const home = await page.evaluate(() => ({
    piece: document.getElementById('homeMission_piece') ? document.getElementById('homeMission_piece').textContent.replace(/\s+/g, ' ').trim() : '',
    week: document.getElementById('homeWeekGroup') ? document.getElementById('homeWeekGroup').textContent.replace(/\s+/g, ' ').trim() : ''
  }));
  check(home.piece.indexOf('주 2회(월~일)') >= 0 && home.piece.indexOf('이번 주 완료 ✓') >= 0, tag + ' 홈 미션 행: 조각말씀 주 2회(월~일) · 이번 주 완료 ✓');
  check(home.week.indexOf('3/4') >= 0, tag + ' 홈 이번 주 미션 진행률 3/4 (조각 2/2 + 감사 1/2)');
  await overflow('홈');
  await shot('home_1225_56_' + tag + '.png');

  /* ---------- 5) 내 미션 화면 최종 상태 ---------- */
  await page.evaluate(() => TG.app.go('mission')); await sleep(400);
  await overflow('내 미션 최종');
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
    await runViewport(browser, base, 390, 844, '390');
    await runViewport(browser, base, 1280, 900, '1280');
  } finally {
    await browser.close(); srv.close();
  }
  const passed = results.checks.filter((c) => c.ok).length, failed = results.checks.filter((c) => !c.ok).length;
  results.summary = { passed, failed, total: results.checks.length };
  fs.writeFileSync(REPORT, JSON.stringify(results, null, 2));
  console.log('\n=== 1225-56 미션 주 목표·일 1회 인정·맥체인 자정 잠금 브라우저 검증: ' + passed + ' 통과, ' + failed + ' 실패 · 콘솔에러 ' + results.errors.length + ' · 스크린샷 ' + results.shots.length + '장 ===');
  process.exit(failed || results.errors.length ? 1 : 0);
})().catch((e) => { console.error('브라우저 테스트 예외:', e); fs.writeFileSync(REPORT, JSON.stringify(Object.assign({ error: String((e && e.stack) || e) }, results), null, 2)); process.exit(1); });
