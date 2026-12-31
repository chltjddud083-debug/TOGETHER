// 1225-96 브라우저 검증 — 동행부(TOGETHER): 지난 미션·지난 주 글 조작 잠금 + 심방 ❤️ 교제록 기준
//  viewport: 390×844 (모바일) — 로컬 mock DB만 사용(실제 Firebase 요청 0)
//  시나리오: 오늘=2026-12-31(목)
//   ① 어제(12/30) 성경읽기 시트 — 말씀은 눌러서 읽기(뷰어 열림) · 완료 체크/전체 체크/뷰어 체크 잠금 · 쓰기 0
//   ② 오늘(12/31)은 그대로 체크/해제 가능 (대조군)
//   ③ 지난 주(12/27) 조각말씀 — 수정·삭제 버튼 없음 · 삭제 시도 차단 · 이번 주(12/30) 글은 수정 버튼 유지
//   ④ 부서원 현황 ❤️ — 심방일정(계획)만 있을 때 0, 심방교제록 저장 후 ❤️ 1회 (다른 부서원은 0)
//  스크린샷: mission_past_lock_1225_96_390.png · visit_heart_fellow_only_1225_96_390.png
// usage: node test/browser_1225_96.js
const fs = require('fs');
const path = require('path');
const http = require('http');
const puppeteer = require('/workspace/uilab/node_modules/puppeteer');

const ROOT = path.join(__dirname, '..');
const OUT = path.join(__dirname, 'shots');
const REPORT = path.join(__dirname, 'mission_past_lock_1225_96_report.json');
const CHROME = '/workspace/.cache/puppeteer/chrome/linux-160.0.8195.19/chrome-linux64/chrome';
const MIME = { '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'application/javascript; charset=utf-8', '.json': 'application/json', '.webmanifest': 'application/manifest+json', '.png': 'image/png', '.jpg': 'image/jpeg', '.svg': 'image/svg+xml' };

function serve(root) {
  return new Promise((res) => {
    const srv = http.createServer((q, r) => {
      const u = decodeURIComponent(q.url.split('?')[0]);
      const rel = u === '/' ? '/index.html' : u;
      const file = path.join(root, path.normalize(rel).replace(/^(\.+[\\/\\])+/, ''));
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
  window.__net = []; window.__writes = [];
  let db = {};
  try { const saved = localStorage.getItem('__tg_mock_db'); if (saved) db = JSON.parse(saved); } catch (e) {}
  window.__db = db;
  function saveDb() { try { localStorage.setItem('__tg_mock_db', JSON.stringify(db)); } catch (e) {} }
  window.__saveMock = saveDb;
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
      else if (m === 'PUT') { const v = opt.body ? JSON.parse(opt.body) : null; setPath(p, v); body = v; saveDb(); }
      else if (m === 'PATCH') { const v = JSON.parse(opt.body); for (const k of Object.keys(v)) setPath(p + '/' + k, v[k]); body = getPath(p); saveDb(); }
      else if (m === 'DELETE') { setPath(p, null); body = null; saveDb(); }
      else if (m === 'POST') { const v = opt.body ? JSON.parse(opt.body) : {}; const key = 'p' + String(++seq).padStart(3, '0'); setPath(p + '/' + key, v); body = { name: key }; saveDb(); }
    } catch (e) { return Promise.resolve({ ok: false, status: 500, json: () => Promise.resolve({ error: String(e) }) }); }
    return Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve(JSON.parse(JSON.stringify(body))) });
  };
}

const results = { checks: [], errors: [], shots: [], realFb: [] };
function check(ok, msg) { results.checks.push({ ok: !!ok, msg }); console.log('  ' + (ok ? '✓' : '✗') + ' ' + msg); }

(async () => {
  fs.mkdirSync(OUT, { recursive: true });
  const { srv, port } = await serve(ROOT);
  const base = 'http://127.0.0.1:' + port + '/';
  process.env.LD_LIBRARY_PATH = '/workspace/.apt/root/usr/lib/x86_64-linux-gnu:/workspace/libdl/root/usr/lib/x86_64-linux-gnu';
  process.env.FONTCONFIG_PATH = process.env.FONTCONFIG_PATH || '/workspace/.apt/root/etc/fonts';
  const browser = await puppeteer.launch({ headless: 'new', executablePath: CHROME, protocolTimeout: 180000, args: ['--no-sandbox', '--disable-dev-shm-usage', '--disable-gpu', '--hide-scrollbars', '--font-render-hinting=none', '--no-zygote'] });
  try {
    const page = await browser.newPage();
    const errs = [];
    page.on('console', (m) => { if (m.type() === 'error') errs.push('console: ' + m.text().slice(0, 300)); });
    page.on('pageerror', (e) => errs.push('pageerror: ' + String((e && e.message) || e).slice(0, 300)));
    await page.setViewport({ width: 390, height: 844, deviceScaleFactor: 2 });
    await page.evaluateOnNewDocument(() => { try { localStorage.removeItem('__tg_mock_db'); } catch (e) {} });
    await page.evaluateOnNewDocument(stubPage);
    await page.setRequestInterception(true);
    page.on('request', (req) => {
      const u = req.url();
      if (/firebaseio\.com/.test(u)) results.realFb.push(u);
      if (/^http:\/\/127\.0\.0\.1/.test(u) || /^data:/.test(u) || /^blob:/.test(u)) req.continue().catch(() => {}); else req.abort().catch(() => {});
    });
    const wait = (fn, timeout, arg) => page.waitForFunction(fn, { timeout: timeout || 8000 }, arg);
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
    const overflow = async (label) => {
      const r = await page.evaluate(() => ({ sw: document.documentElement.scrollWidth, iw: window.innerWidth, bw: document.body.scrollWidth }));
      check(r.sw <= r.iw + 1 && r.bw <= r.iw + 1, label + ' 가로 넘침 없음 (' + r.sw + ' ≤ ' + r.iw + ')');
    };
    const clearToasts = () => page.evaluate(() => { const t = document.getElementById('toastRoot'); if (t) t.innerHTML = ''; });
    const misWrites = () => page.evaluate(() => window.__writes.filter((w) => String(w.p).indexOf('together_mission_') === 0).length);

    console.log('\n=== 390px (390×844) ===');
    await page.goto(base, { waitUntil: 'domcontentloaded', timeout: 15000 });
    await page.waitForSelector('.gate-card', { timeout: 8000 });
    await sleep(200);

    /* ---------- 0) 오너 가입 · mock DB 시드 (오늘 = 2026-12-31 목요일) ---------- */
    await page.click('.gate-tab:nth-child(2)'); await sleep(150);
    await setVal('#signupId', 'choe'); await setVal('#signupName', '최성영'); await setVal('#signupPw', '1234'); await setVal('#signupPw2', '1234');
    await page.click('#btnSignup');
    await page.waitForSelector('#appShell', { visible: true, timeout: 10000 });
    await wait(() => window.TG && TG.app && TG.auth && TG.auth.me && TG.auth.me() && TG.auth.me().id === 'choe', 8000);
    await sleep(300);
    const ver = await page.evaluate(() => TG.VERSION);
    check(ver === '1225-96', '앱 버전 1225-96 (' + ver + ')');

    await page.evaluate(async () => {
      const owner = TG.auth.me().key;
      window.__db.together_members = {
        m96_a: { name: '박은혜', gender: 's', role: '자매총무', active: true, longAbsent: false, order: 1, district: '12구역', phone: '010-1111-0003', birth: '', note: '', duesType: 'worker' },
        m96_b: { name: '손탁안', gender: 'b', role: '형제차장', active: true, longAbsent: false, order: 2, district: '32구역', phone: '010-1111-0002', birth: '', note: '', duesType: 'worker' },
        m96_c: { name: '최성영', gender: 'b', role: '부서장', active: true, longAbsent: false, order: 3, district: '32구역', phone: '010-1111-0001', birth: '1996-03-04', note: '', duesType: 'worker' }
      };
      window.__db.together_attendance = {};
      window.__db.together_fellowship = {};
      window.__db.together_events = {
        _types: [{ id: 'church', name: '교회', color: '#2563eb', bg: '#dbeafe' }, { id: 'together', name: '동행부', color: '#7c3aed', bg: '#ede9fe' }],
        ev96_plan: { title: '부서심방 (박은혜s)', typeId: 'together', start: '2027-01-05', end: '', time: '', place: '', note: '', checklist: [], fellowshipKind: 'visit', visitMemberIds: ['m96_a'], author: '최성영', authorKey: owner, createdAt: 9601 }
      };
      window.__db.together_mission_config = Object.assign({}, window.__db.together_mission_config || {}, { startDate: '2026-12-01' });
      window.__db.together_mission_piece = {
        P96_last: { userKey: owner, date: '2026-12-27', link: '', linkTitle: '', text: '지난주 묵상 — 수정하면 안 됨', createdAt: 1000 },
        P96_this: { userKey: owner, date: '2026-12-30', link: '', linkTitle: '', text: '이번 주 묵상', createdAt: 1100 }
      };
      window.__db.together_mission_thanks = {
        T96_last: { userKey: owner, date: '2026-12-27', title: '지난주 감사', text: '지난주 내용', createdAt: 2000 },
        T96_this: { userKey: owner, date: '2026-12-30', title: '이번 주 감사', text: '이번 주 내용', createdAt: 2100 }
      };
      window.__db.together_mission_mcheyne = {};
      window.__db.together_mission_prayer = {};
      window.__db.together_mission_prayer[owner] = {
        '2026-12-30': { p96_y: { sec: 600, elapsedSec: 600, completedAt: new Date(2026, 11, 30, 7, 0, 0).getTime(), late: false } },
        '2026-12-31': { p96_t: { sec: 600, elapsedSec: 600, completedAt: new Date(2026, 11, 31, 7, 0, 0).getTime(), late: false } }
      };
      window.__saveMock();
      await TG.db.load();
      TG.today = () => '2026-12-31';
      TG.ui.tab = 'mission'; TG.ui.mView = 'mine'; TG.app.render();
    });
    await sleep(400);

    /* ---------- 1) 어제(12/30) 성경읽기 — 말씀은 읽되 완료 체크는 잠김 ---------- */
    await page.evaluate(() => { TG.missions.mcDate = '2026-12-30'; TG.missions.mcMonth = '2026-12'; TG.missions.openMission('mcheyne'); });
    await page.waitForSelector('#mcCheckAllBtn', { timeout: 6000 });
    await sleep(350);
    const pastUi = await page.evaluate(() => ({
      note: (document.getElementById('mcLateNote') || {}).textContent || '',
      pastRows: document.querySelectorAll('.mc-read-row.past-locked').length,
      tbPast: !!document.getElementById('mcTodayBibleRow') && document.getElementById('mcTodayBibleRow').classList.contains('mc-tb-past'),
      chk0Onclick: document.getElementById('mcChk0').getAttribute('onclick'),
      chk0Disabled: document.getElementById('mcChk0').disabled,
      chk0Txt: document.getElementById('mcChk0').textContent,
      tbOnclick: document.getElementById('mcTodayBibleChk').getAttribute('onclick'),
      allDisabled: document.getElementById('mcCheckAllBtn').disabled,
      allTxt: document.getElementById('mcCheckAllBtn').textContent,
      allNote: (document.getElementById('mcAllNote') || {}).textContent || ''
    }));
    check(pastUi.note.indexOf('지난 날짜') >= 0, '어제(12/30) 시트 — 지난 날짜 잠금 안내 표시');
    check(pastUi.pastRows === 4, '어제 맥체인 본문 카드 4개 잠금 표시 (.past-locked=' + pastUi.pastRows + ')');
    check(pastUi.tbPast, '어제 오늘의 성경 카드도 지난 날짜 표시(.mc-tb-past)');
    check(pastUi.chk0Onclick === "TG.bible.openFromMcheyne('2026-12-30',0)" && pastUi.chk0Disabled === false, '어제 본문 카드 — 누르면 말씀 뷰어로 열기(읽기 허용)');
    check(pastUi.chk0Txt.indexOf('체크 잠김') >= 0, '어제 본문 카드 — 「읽기만 · 체크 잠김」 태그');
    check(pastUi.tbOnclick === "TG.bible.openTodayBible('2026-12-30')", '어제 오늘의 성경 카드 — 누르면 말씀 뷰어로 열기');
    check(pastUi.allDisabled === true && pastUi.allTxt.indexOf('🔒') >= 0, '어제 전체 체크 버튼 잠김(🔒·disabled)');
    check(pastUi.allNote.indexOf('지난 날짜는 완료 체크할 수 없어요') >= 0, '어제 전체 체크 잠금 안내 문구');
    await overflow('어제 성경읽기 시트');
    await clearToasts(); await sleep(150);
    await page.screenshot({ path: path.join(OUT, 'mission_past_lock_1225_96_390.png') });
    results.shots.push('test/shots/mission_past_lock_1225_96_390.png');
    console.log('  📸 mission_past_lock_1225_96_390.png');
    await clearToasts();

    /* 쓰기 0건 확인 후 본문 카드 클릭 → 말씀 뷰어 열림 */
    const mw0 = await misWrites();
    await page.evaluate(() => { document.getElementById('mcChk0').click(); });
    await wait(() => !!document.getElementById('bibleViewer') && !!document.getElementById('bibleBody') && document.getElementById('bibleBody').textContent.trim().length > 20, 12000);
    await sleep(350);
    const viewer = await page.evaluate(() => ({
      open: !!(TG.bible.isOpen && TG.bible.isOpen()),
      mode: TG.bible.state.mode,
      ymd: TG.bible.state.ymd,
      bodyLen: document.getElementById('bibleBody').textContent.trim().length,
      btnDisabled: document.getElementById('bibleCheckBtn').disabled,
      btnTxt: document.getElementById('bibleCheckBtn').textContent,
      btnLocked: document.getElementById('bibleCheckBtn').classList.contains('locked')
    }));
    check(viewer.open && viewer.mode === 'mcheyne' && viewer.ymd === '2026-12-30' && viewer.bodyLen > 20, '어제 본문 카드 클릭 → 말씀 뷰어 열림 · 본문 표시 (읽기 허용)');
    check(viewer.btnDisabled === true && viewer.btnLocked === true && viewer.btnTxt.indexOf('🔒') === 0 && viewer.btnTxt.indexOf('지난 날짜는 완료 체크할 수 없어요') >= 0, '어제 뷰어 — 읽음 체크 버튼 잠김(disabled·🔒) (' + viewer.btnTxt + ')');
    await overflow('어제 말씀 뷰어');
    await clearToasts();
    const rToggle = await page.evaluate(async () => { const r = await TG.bible.toggleRead(); return { r: r, toast: (document.getElementById('toastRoot') || {}).textContent || '', open: !!(TG.bible.isOpen && TG.bible.isOpen()) }; });
    await sleep(200);
    check(rToggle.r === false && rToggle.open === true, '어제 뷰어 toggleRead 차단(false) · 뷰어 유지');
    check(rToggle.toast.indexOf('지난 날짜는 완료 체크할 수 없어요') >= 0, '어제 뷰어 체크 시도 → 잠금 안내 토스트');
    const mw1 = await misWrites();
    check(mw1 === mw0, '어제 본문 열기·체크 시도 중 미션 서버 쓰기 0건 (' + (mw1 - mw0) + ')');
    const stPast = await page.evaluate(() => TG.missions.mcheyneState(TG.auth.me().key, '2026-12-30'));
    check(JSON.stringify(stPast) === JSON.stringify([false, false, false, false]), '어제 맥체인 상태 변화 없음 (' + JSON.stringify(stPast) + ')');
    await page.evaluate(() => { TG.bible.close(true); });
    await sleep(300);

    /* 어제 전체 체크 시도(직접 호출 포함) → false · 쓰기 0 */
    await clearToasts();
    const rSetAll = await page.evaluate(async () => {
      const f = await TG.missions.mcSetAll(true);
      const t = await TG.missions.toggleTodayBible('2026-12-30');
      return { f: f, t: t, toast: (document.getElementById('toastRoot') || {}).textContent || '' };
    });
    await sleep(250);
    check(rSetAll.f === false && rSetAll.t === false, '어제 mcSetAll(true)·toggleTodayBible 모두 차단(false)');
    check(rSetAll.toast.indexOf('지난 날짜는 완료 체크할 수 없어요') >= 0, '어제 전체 체크·오늘의 성경 체크 → 잠금 안내 토스트');
    const mw2 = await misWrites();
    check(mw2 === mw0, '어제 전체 체크·오늘의 성경 체크 시도 서버 쓰기 0건 (' + (mw2 - mw0) + ')');
    await overflow('어제 시트(차단 후)');

    /* ---------- 2) 오늘(12/31)은 그대로 체크/해제 가능 (대조군) ---------- */
    await page.evaluate(() => { TG.missions.setMcDate('2026-12-31'); });
    await sleep(300);
    const todayUi = await page.evaluate(() => ({
      pastRows: document.querySelectorAll('.mc-read-row.past-locked').length,
      note: !!document.getElementById('mcLateNote'),
      allDisabled: document.getElementById('mcCheckAllBtn').disabled,
      allTxt: document.getElementById('mcCheckAllBtn').textContent
    }));
    check(todayUi.pastRows === 0 && !todayUi.note && todayUi.allDisabled === false && todayUi.allTxt.indexOf('전체 체크') >= 0, '오늘(12/31) 시트 — 잠금 없음 · 전체 체크 버튼 활성');
    const mw3 = await misWrites();
    await page.evaluate(() => { document.getElementById('mcChk0').click(); });
    await wait(() => TG.missions.mcheyneState(TG.auth.me().key, '2026-12-31')[0] === true, 6000);
    await sleep(200);
    check(true, '오늘 mcToggle → 체크됨');
    await page.evaluate(() => { document.getElementById('mcChk0').click(); });
    await wait(() => TG.missions.mcheyneState(TG.auth.me().key, '2026-12-31')[0] === false, 6000);
    await sleep(200);
    const mw4 = await misWrites();
    check(mw4 > mw3, '오늘 체크/해제는 정상 저장 (' + (mw4 - mw3) + '건 쓰기)');
    await page.evaluate(() => { TG.missions.closeMission(true); });
    await sleep(300);

    /* ---------- 3) 조각말씀 — 지난 주(12/27) 글은 수정·삭제 잠금 · 이번 주(12/30) 글은 그대로 ---------- */
    await clearToasts();
    await page.evaluate(() => { TG.missions.openMission('piece'); });
    await page.waitForSelector('#allPieceList', { timeout: 6000 });
    await sleep(400);
    const pieceUi = await page.evaluate(() => {
      const last = document.querySelector('#allPieceList .entry[data-id="P96_last"]');
      const cur = document.querySelector('#allPieceList .entry[data-id="P96_this"]');
      return {
        lastText: last ? last.textContent : '',
        lastBtns: last ? last.querySelectorAll('.mini-btn').length : -1,
        lastLock: last && last.querySelector('.entry-lock-tag') ? last.querySelector('.entry-lock-tag').textContent.trim() : '',
        curBtns: cur ? cur.querySelectorAll('.mini-btn').length : -1,
        curHasEdit: cur ? cur.innerHTML.indexOf('editPiece(') >= 0 : false,
        curLock: cur && cur.querySelector('.entry-lock-tag') ? cur.querySelector('.entry-lock-tag').textContent.trim() : ''
      };
    });
    check(pieceUi.lastText.indexOf('지난주 묵상') >= 0 && pieceUi.lastBtns === 0 && pieceUi.lastLock.indexOf('지난주 글') >= 0, '지난 주(12/27) 조각말씀 — 읽기만 · 수정·삭제 버튼 없음 · 🔒 지난주 글');
    check(pieceUi.curBtns >= 2 && pieceUi.curHasEdit && !pieceUi.curLock, '이번 주(12/30) 조각말씀 — 수정·삭제 버튼 유지');
    const pw0 = await page.evaluate(() => window.__writes.filter((w) => String(w.p).indexOf('together_mission_piece') === 0).length);
    await clearToasts();
    await page.evaluate(() => { TG.missions.deletePiece('P96_last'); });
    await sleep(300);
    const delLock = await page.evaluate(() => ({
      still: !!(window.__db.together_mission_piece || {}).P96_last,
      confirm: !!document.getElementById('confirmOk'),
      toast: (document.getElementById('toastRoot') || {}).textContent || ''
    }));
    check(delLock.still && !delLock.confirm, '지난 주 글 deletePiece — 확인창 없음 · DB 그대로');
    check(delLock.toast.indexOf('지난주에 쓴 글은 수정·삭제할 수 없어요') >= 0, '지난 주 글 deletePiece → 잠금 안내 토스트');
    await clearToasts();
    await page.evaluate(() => { TG.missions.editPiece('P96_last'); });
    await sleep(200);
    const editLock = await page.evaluate(() => ({ editing: TG.missions.editingPiece, toast: (document.getElementById('toastRoot') || {}).textContent || '' }));
    check(editLock.editing === null && editLock.toast.indexOf('지난주에 쓴 글은 수정·삭제할 수 없어요') >= 0, '지난 주 글 editPiece → 수정 모드 진입 안 함 · 잠금 안내 토스트');
    const pw1 = await page.evaluate(() => window.__writes.filter((w) => String(w.p).indexOf('together_mission_piece') === 0).length);
    check(pw1 === pw0, '지난 주 글 수정·삭제 시도 중 조각말씀 서버 쓰기 0건 (' + (pw1 - pw0) + ')');
    await overflow('조각말씀 시트');
    await page.evaluate(() => { TG.missions.closeMission(true); });
    await sleep(300);

    /* ---------- 4) 부서원 현황 ❤️ — 심방일정(계획)만 있으면 0 · 심방교제록 저장 후 1 ---------- */
    await page.evaluate(() => { TG.ui.tab = 'meeting'; TG.attendance.setView('check'); TG.attendance.setCheckDate('2026-12-31'); });
    await page.waitForSelector('#attMainList .att-row', { timeout: 6000 });
    await sleep(400);
    const readVisit = () => page.evaluate(() => {
      const out = {};
      Array.from(document.querySelectorAll('#attMainList .att-row')).forEach((r) => {
        const b = r.querySelector('.att-visit');
        out[r.getAttribute('data-mid')] = b ? b.textContent.trim() : '';
      });
      return out;
    });
    let vr = await readVisit();
    check(!vr.m96_a && !vr.m96_b && !vr.m96_c, '심방일정(계획)만 있을 때 — 부서원 옆 ❤️ 배지 없음 (' + JSON.stringify(vr) + ')');
    await overflow('출석부 부서원 현황(심방일정만)');
    /* 심방교제록 저장 → 즉시 ❤️ 1회 */
    await page.evaluate(async () => {
      const owner = TG.auth.me().key;
      await TG.db.post('together_fellowship', { type: 'visit', date: '2026-12-30', title: '박은혜s 심방', place: '가정', body: '박은혜s 자매 가정 심방 나눔', people: ['박은혜s'], photos: [], eventId: 'ev96_plan', author: '최성영', authorKey: owner, createdAt: 9602 });
    });
    await sleep(500);
    await page.evaluate(() => { TG.attendance.render(TG.$('app')); });
    await sleep(400);
    vr = await readVisit();
    check(vr.m96_a === '❤️ 1회', '심방교제록 저장 후 — 박은혜s ❤️ 1회 배지 (' + vr.m96_a + ')');
    check(!vr.m96_b && !vr.m96_c, '심방 대상 아닌 손탁안b·최성영b — ❤️ 배지 없음 (' + JSON.stringify(vr) + ')');
    const vc = await page.evaluate(() => {
      const ms = TG.attendance.members(true);
      const out = {};
      ms.forEach((m) => { out[m.id] = TG.attendance.visitCount(m); });
      return out;
    });
    check(vc.m96_a === 1 && vc.m96_b === 0 && vc.m96_c === 0, 'A.visitCount — 심방교제록 1건 기준 (' + JSON.stringify(vc) + ')');
    await overflow('출석부 부서원 현황(심방교제록 ❤️ 1회)');
    await clearToasts(); await sleep(150);
    await page.screenshot({ path: path.join(OUT, 'visit_heart_fellow_only_1225_96_390.png') });
    results.shots.push('test/shots/visit_heart_fellow_only_1225_96_390.png');
    console.log('  📸 visit_heart_fellow_only_1225_96_390.png');

    /* ---------- 5) 콘솔 에러 0 · 실제 Firebase 요청 0 ---------- */
    check(errs.length === 0, '콘솔 에러 0 (' + errs.join(' | ') + ')');
    results.errors.push(...errs);
    check(results.realFb.length === 0, '실제 Firebase 요청 0건 (' + results.realFb.length + ')');
    await page.close();
  } finally {
    await browser.close(); srv.close();
  }
  const passed = results.checks.filter((c) => c.ok).length, failed = results.checks.filter((c) => !c.ok).length;
  results.summary = { passed, failed, total: results.checks.length };
  fs.writeFileSync(REPORT, JSON.stringify(results, null, 2));
  console.log('\n=== 1225-96 지난 미션·지난 주 글 조작 잠금 + 심방 ❤️ 교제록 기준 브라우저 검증: ' + passed + ' 통과, ' + failed + ' 실패 · 콘솔에러 ' + results.errors.length + ' · 실제 Firebase 요청 ' + results.realFb.length + ' · 스크린샷 ' + results.shots.length + '장 ===');
  process.exit(failed || results.errors.length || results.realFb.length ? 1 : 0);
})().catch((e) => { console.error('브라우저 테스트 예외:', e); fs.writeFileSync(REPORT, JSON.stringify(Object.assign({ error: String((e && e.stack) || e) }, results), null, 2)); process.exit(1); });
