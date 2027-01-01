// 1225-92 브라우저 검증 — 동행부(TOGETHER): 교제록 본문 삼성 노트 스타일 편집 툴바
//  viewport: 390×844 (모바일) · 360×640 (좁은 모바일) · 1280×800 (PC) — 로컬 mock DB만 사용(실제 Firebase 요청 0)
//  ① 임원·심방 폼 #fBody: contenteditable 편집기 + #fBodyToolbar(굵게·기울임·밑줄·글자색·형광펜·크기·목록·체크박스·구분선·실행 취소/다시 실행·이모티콘)
//  ② 툴바 클릭으로 굵게·형광펜·글자색·글자크기·이모티콘·체크박스(클릭 토글 ☐→☑)·구분선·목록 삽입 → 저장 → 저장값은 서식 HTML(XSS 0)
//  ③ 펼침 카드에 서식 정상 표시(굵게 fontWeight·형광펜 backgroundColor·구분선·체크박스) + 기존 평문 교제록 수정 저장 시 평문 그대로(태그 0)
//  ④ 공유 문구는 HTML 태그 없이 깔끔한 평문(• · ☑ · ──────── · 🙏)
//  ⑤ 부서교제록 포스터 #fpContent: contenteditable + #fpContentToolbar · 미리보기 실시간 · 저장 → body 서식 HTML · 일정 「교제 내용」은 평문
//  ⑥ 출석 잠금 배너(미래 날짜) 한 줄 정렬(span.att-lock-tx) · 콘솔 에러 0 · 실제 firebase 요청 0 · 가로 넘침 0
//  스크린샷: fellow_toolbar_1225_92_390.png · fellow_rich_card_1225_92_390.png · fellow_poster_toolbar_1225_92_390.png ·
//            fellow_toolbar_pc_1225_92_1280.png · fellow_poster_pc_1225_92_1280.png · att_lock_future_1225_92_390.png
// usage: node test/browser_1225_92.js
const fs = require('fs');
const path = require('path');
const http = require('http');
const puppeteer = require('/workspace/uilab/node_modules/puppeteer');

const ROOT = path.join(__dirname, '..');
const OUT = path.join(__dirname, 'shots');
const REPORT = path.join(__dirname, 'att_lock_1day_1225_93_report.json');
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

/* mock DB — localStorage(__tg_mock_db)에 저장해 새로고침에도 유지 */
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
const membersSeed = {
  m93_1: { name: '최성영', gender: 'b', role: '부서장', active: true, longAbsent: false, order: 1, district: '32구역', phone: '010-1111-0001', birth: '1996-03-04', note: '', duesType: 'worker' },
  m93_2: { name: '손탁안', gender: 'b', role: '형제차장', active: true, longAbsent: false, order: 2, district: '32구역', phone: '010-1111-0002', birth: '', note: '', duesType: 'worker' },
  m93_3: { name: '박은혜', gender: 's', role: '자매총무', active: true, longAbsent: false, order: 3, district: '12구역', phone: '010-1111-0003', birth: '', note: '', duesType: 'worker' }
};

const results = { checks: [], errors: [], shots: [], realFb: [] };
function check(ok, msg) { results.checks.push({ ok: !!ok, msg }); console.log('  ' + (ok ? '✓' : '✗') + ' ' + msg); }

async function runViewport(browser, base, w, h, tag) {
  const page = await browser.newPage();
  const errs = [];
  page.on('console', (m) => { if (m.type() === 'error') errs.push('console: ' + m.text().slice(0, 300)); });
  page.on('pageerror', (e) => errs.push('pageerror: ' + String((e && e.message) || e).slice(0, 300)));
  await page.setViewport({ width: w, height: h, deviceScaleFactor: 2 });
  await page.evaluateOnNewDocument(() => { try { localStorage.clear(); sessionStorage.clear(); } catch (e) {} });
  await page.evaluateOnNewDocument(stubPage);
  await page.setRequestInterception(true);
  page.on('request', (req) => {
    const u = req.url();
    if (/firebaseio\.com/.test(u)) results.realFb.push(u);
    if (/^http:\/\/127\.0\.0\.1/.test(u) || /^data:/.test(u) || /^blob:/.test(u)) req.continue().catch(() => {}); else req.abort().catch(() => {});
  });

  const shot = async (name) => {
    await sleep(300);
    const file = path.join(OUT, name);
    await page.screenshot({ path: file });
    results.shots.push(path.relative(ROOT, file));
    console.log('  📸 ' + name);
  };
  const clearToasts = () => page.evaluate(() => { const t = document.getElementById('toastRoot'); if (t) t.innerHTML = ''; });
  const overflow = async (label) => {
    const r = await page.evaluate(() => ({ sw: document.documentElement.scrollWidth, iw: window.innerWidth, bw: document.body.scrollWidth }));
    check(r.sw <= r.iw + 1 && r.bw <= r.iw + 1, tag + ' ' + label + ' 가로 넘침 없음 (' + r.sw + ' ≤ ' + r.iw + ')');
  };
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
  const writesNow = () => page.evaluate(() => window.__writes.length);
  const state = () => page.evaluate(() => {
    const b = document.getElementById('attLockBanner');
    const unlock = document.getElementById('attUnlockBtn');
    const relock = document.getElementById('attRelockBtn');
    const btns = Array.from(document.querySelectorAll('#attMainList .att-btn'));
    return {
      date: TG.attendance.state.checkDate, sess: TG.attendance.state.checkSession,
      locked: TG.attendance.isCheckLocked(), kind: TG.attendance.checkLockKind(),
      banner: b ? b.textContent : '', bannerCls: b ? b.className : '',
      hasUnlock: !!unlock, hasRelock: !!relock,
      unlockTxt: unlock ? unlock.textContent : '', relockTxt: relock ? relock.textContent : '',
      dis: btns.length, disN: btns.filter((x) => x.disabled).length,
      allPresentDis: !!(document.getElementById('allPresentBtn') || {}).disabled,
      resetDis: !!(document.getElementById('resetAttBtn') || {}).disabled,
      foot: (document.querySelector('.foot-note') || {}).textContent || '',
      sw: document.documentElement.scrollWidth, iw: window.innerWidth
    };
  });
  const attVal = (d, s, id) => page.evaluate((dd, ss, mid) => {
    const day = window.__getPath('together_attendance/' + dd + '/' + ss + '/' + mid);
    return day;
  }, d, s, id);

  console.log('\n=== ' + tag + 'px (' + w + '×' + h + ') ===');
  await page.goto(base, { waitUntil: 'domcontentloaded', timeout: 15000 });
  await page.waitForSelector('.gate-card', { timeout: 8000 });
  await sleep(200);

  /* ---------- 0) 오너 가입 · mock DB 시드 ---------- */
  await page.click('.gate-tab:nth-child(2)'); await sleep(150);
  await setVal('#signupId', 'choe'); await setVal('#signupName', '최성영'); await setVal('#signupPw', '1234'); await setVal('#signupPw2', '1234');
  await page.click('#btnSignup');
  await page.waitForSelector('#appShell', { visible: true, timeout: 10000 });
  await wait(() => window.TG && TG.app && TG.auth && TG.auth.me && TG.auth.me() && TG.auth.me().id === 'choe', 8000);
  await sleep(300);
  const ver = await page.evaluate(() => TG.VERSION);
  check(ver === '1225-104', tag + ' 앱 버전 1225-104 (' + ver + ')');
  await page.evaluate(async (mSeed) => {
    window.__db.together_members = mSeed;
    window.__db.together_attendance = {};
    window.__saveMock();
    await TG.db.load();
    TG.today = () => '2026-12-27'; /* 일요일 — 어제 12-26(토·청년회교제) · 다음 모임일 12-30(수) (1225-104: 비모임 요일은 직전 모임일로 보정) */
    TG.app.go('meeting'); TG.attendance.setView('check');
    TG.attendance.setCheckDate('2026-12-27');
  }, membersSeed);
  await page.waitForSelector('#attMainList .att-row', { timeout: 6000 });
  await sleep(300);

  /* ---------- 1) 오늘(당일) — 잠금 없이 바로 체크 ---------- */
  let st = await state();
  check(st.date === '2026-12-27' && st.sess === 'sun', tag + ' 오늘 날짜 2026-12-27 (일) · 주일말씀 선택');
  check(st.locked === false && st.kind === '' && !st.banner, tag + ' 오늘(당일) 잠금 없음 · 배너 없음');
  check(st.dis > 0 && st.disN === 0 && !st.allPresentDis && !st.resetDis, tag + ' 오늘(당일) 출석 버튼·전체 출석·초기화 활성');
  check(!st.hasUnlock && !st.hasRelock, tag + ' 오늘(당일) 잠금 풀기/다시 잠그기 버튼 없음');
  check(st.foot.indexOf('오늘(당일)만 바로 체크') >= 0 && st.foot.indexOf('하루 지난 날짜는') >= 0 && st.foot.indexOf('10일') < 0, tag + ' 하단 안내문 — 새 규칙(당일만·하루 지난 날짜 잠금 풀기)');
  const w0 = await writesNow();
  await page.evaluate(() => { const b = document.querySelector('#attMainList .att-btn[data-m="m93_1"][data-s="present"]'); b.click(); });
  await sleep(400);
  check(await attVal('2026-12-27', 'sun', 'm93_1') === true, tag + ' 오늘 체크 → mock DB 저장(present=true)');
  check(await writesNow() > w0, tag + ' 오늘 체크 시 DB 쓰기 발생');
  await overflow('출석체크(오늘)');
  await clearToasts();

  /* ---------- 2) 어제(하루 지남) — 잠김 · 🔒 잠금 풀기 후 체크 저장 · 다시 잠그기 ---------- */
  await page.evaluate(() => { TG.attendance.setCheckDate('2026-12-26'); });
  await sleep(350);
  st = await state();
  check(st.date === '2026-12-26' && st.sess === 'sat', tag + ' 어제 2026-12-26 (토) · 청년회교제 선택');
  check(st.locked === true && st.kind === 'old', tag + ' 어제(하루 지남) → 잠김');
  check(st.banner.indexOf('하루 지난 날짜') >= 0 && st.banner.indexOf('잠금을 풀어 주세요') >= 0 && st.banner.indexOf('10일') < 0, tag + ' 잠금 배너 — «하루 지난 날짜» 안내');
  check(st.disN === st.dis && st.disN > 0 && st.allPresentDis && st.resetDis, tag + ' 어제 잠김 — 출석 버튼·전체 출석·초기화 비활성');
  check(st.hasUnlock && st.unlockTxt.indexOf('잠금 풀기') >= 0, tag + ' 🔒 잠금 풀기 버튼 표시');
  await overflow('출석체크(어제 잠김)');
  if (tag === '390') await shot('att_lock_1day_1225_93_390.png');
  /* 잠금 중 mark 직접 호출 차단 */
  await clearToasts();
  await page.evaluate(() => { TG.attendance.mark('m93_2', 'present'); });
  await sleep(300);
  check(await attVal('2026-12-26', 'sat', 'm93_2') === null, tag + ' 잠긴 어제 mark 직접 호출 → 저장 차단(DB null)');
  const toastTxt = await page.evaluate(() => document.getElementById('toastRoot').textContent);
  check(toastTxt.indexOf('하루 지난 날짜는 잠겨 있습니다') >= 0, tag + ' 잠긴 어제 mark → 차단 토스트');
  await clearToasts();
  /* 🔒 잠금 풀기 클릭 */
  await page.evaluate(() => { const u = document.getElementById('attUnlockBtn'); u.scrollIntoView({ block: 'center' }); u.click(); });
  await sleep(400);
  st = await state();
  check(st.locked === false && st.kind === 'unlocked', tag + ' 🔒 잠금 풀기 → 그 날짜 편집 가능(unlocked)');
  check(st.banner.indexOf('잠금을 풀었습니다') >= 0 && st.hasRelock && st.relockTxt.indexOf('다시 잠그기') >= 0, tag + ' 잠금 해제 배너 · 🔒 다시 잠그기 버튼');
  check(st.disN === 0 && !st.allPresentDis && !st.resetDis, tag + ' 잠금 해제 후 출석 버튼 활성');
  const w1 = await writesNow();
  await page.evaluate(() => { const b = document.querySelector('#attMainList .att-btn[data-m="m93_1"][data-s="present"]'); b.scrollIntoView({ block: 'center' }); b.click(); });
  await sleep(450);
  check(await attVal('2026-12-26', 'sat', 'm93_1') === true, tag + ' 잠금 해제 후 체크 → mock DB 저장(2026-12-26/sat/m93_1=true)');
  check(await writesNow() > w1, tag + ' 잠금 해제 후 체크 시 DB 쓰기 발생');
  await clearToasts();
  /* 🔒 다시 잠그기 */
  await page.evaluate(() => { const r = document.getElementById('attRelockBtn'); if (r) { r.scrollIntoView({ block: 'center' }); r.click(); } });
  await sleep(400);
  st = await state();
  check(st.locked === true && st.kind === 'old' && st.hasUnlock && st.disN === st.dis, tag + ' 🔒 다시 잠그기 → 잠김 복귀');
  await clearToasts();
  /* 날짜 이동 후 재진입 시 기본 잠김 */
  await page.evaluate(() => { TG.attendance.unlockDate('2026-12-26'); });
  await sleep(300);
  await page.evaluate(() => { TG.attendance.setCheckDate('2026-12-27'); });
  await sleep(250);
  await page.evaluate(() => { TG.attendance.setCheckDate('2026-12-26'); });
  await sleep(350);
  st = await state();
  check(st.locked === true && st.kind === 'old', tag + ' 날짜 이동 후 재진입 → 어제 기본 잠김');

  /* ---------- 3) 다음 모임일(미래) — 잠김 (1225-104: 비모임 요일 월 12-28 대신 다음 모임일 수 12-30) ---------- */
  await page.evaluate(() => { TG.attendance.setCheckDate('2026-12-30'); });
  await sleep(350);
  st = await state();
  check(st.date === '2026-12-30' && st.locked === true && st.kind === 'future', tag + ' 다음 모임일 2026-12-30 (미래) → 잠김');
  check(st.banner.indexOf('아직 오지 않은 날짜') >= 0 && !st.hasUnlock, tag + ' 미래 잠금 배너 · 잠금 풀기 버튼 없음');
  check(st.disN === st.dis && st.disN > 0 && st.allPresentDis && st.resetDis, tag + ' 미래 날짜 — 출석 버튼·전체 출석·초기화 비활성');
  check(await attVal('2026-12-30', 'wed', 'm93_1') === null, tag + ' 미래 날짜 저장 0건');
  await overflow('출석체크(내일 잠김)');
  await clearToasts();

  /* ---------- 4) 자정 경계 — 같은 날짜가 오늘이 되면 자동 해제 ---------- */
  await page.evaluate(() => { TG.today = () => '2026-12-30'; TG.attendance.render(document.getElementById('app')); });
  await sleep(350);
  st = await state();
  check(st.date === '2026-12-30' && st.locked === false && st.kind === '' && !st.banner && st.disN === 0, tag + ' 자정 지나 12-30 이 오늘이 되면 자동 해제(배너 없음 · 버튼 활성)');
  await page.evaluate(() => { TG.today = () => '2026-12-27'; });
  await sleep(200);

  /* ---------- 5) 콘솔 에러 0 · 실제 Firebase 요청 0 ---------- */
  check(errs.length === 0, tag + ' 콘솔 에러 0 (' + errs.join(' | ') + ')');
  results.errors.push(...errs.map((e) => tag + ': ' + e));
  check(results.realFb.length === 0, tag + ' 실제 Firebase 요청 0건 (' + results.realFb.length + ')');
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
    await runViewport(browser, base, 360, 640, '360');
  } finally {
    await browser.close(); srv.close();
  }
  const passed = results.checks.filter((c) => c.ok).length, failed = results.checks.filter((c) => !c.ok).length;
  results.summary = { passed, failed, total: results.checks.length };
  fs.writeFileSync(REPORT, JSON.stringify(results, null, 2));
  console.log('\n=== 1225-93 출석 잠금 당일만 열림 브라우저 검증: ' + passed + ' 통과, ' + failed + ' 실패 · 콘솔에러 ' + results.errors.length + ' · 실제 Firebase 요청 ' + results.realFb.length + ' · 스크린샷 ' + results.shots.length + '장 ===');
  process.exit(failed || results.errors.length || results.realFb.length ? 1 : 0);
})().catch((e) => { console.error('브라우저 테스트 예외:', e); fs.writeFileSync(REPORT, JSON.stringify(Object.assign({ error: String((e && e.stack) || e) }, results), null, 2)); process.exit(1); });
