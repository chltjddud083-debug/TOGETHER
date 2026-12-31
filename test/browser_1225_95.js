// 1225-95 브라우저 검증 — 동행부(TOGETHER): 미션 데이터 서버 최신화(옛 캐시 고착 수정)
//  viewport: 390×844 (모바일) — 로컬 mock DB만 사용(실제 Firebase 요청 0)
//  시나리오: 폰(app)은 12/23 조각말씀 1건만 들고 있음 → 다른 기기가 서버에 12/30 글 2건 추가 → 조각말씀 시트 열기 → 3건 모두 표시
//  ① 서버 1건일 때 시트 1건 ② 서버에 2건 추가(앱 데이터는 그대로 1건) ③ 시트 다시 열기 → 3건·3개 목록·GET만(쓰기 0)
//  ④ 포그라운드 복귀(visibilitychange) → thanks·mcheyne·piece 최신값 반영 ⑤ 네트워크 실패 → 기존 3건 유지 · 콘솔 에러 0
//  스크린샷: piece_refresh_1225_95_390.png
// usage: node test/browser_1225_95.js
const fs = require('fs');
const path = require('path');
const http = require('http');
const puppeteer = require('/workspace/uilab/node_modules/puppeteer');

const ROOT = path.join(__dirname, '..');
const OUT = path.join(__dirname, 'shots');
const REPORT = path.join(__dirname, 'mission_cache_refresh_1225_95_report.json');
const CHROME = '/workspace/.cache/puppeteer/chrome/linux-160.0.8195.19/chrome-linux64/chrome';
const MIME = { '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'application/javascript; charset=utf-8', '.json': 'application/json', '.webmanifest': 'application/manifest+json', '.png': 'image/png', '.jpg': 'image/jpeg', '.svg': 'image/svg+xml' };

function serve(root) {
  return new Promise((res) => {
    const srv = http.createServer((q, r) => {
      const u = decodeURIComponent(q.url.split('?')[0]);
      const rel = u === '/' ? '/index.html' : u;
      const file = path.join(root, path.normalize(rel).replace(/^(\\.+[\\/\\\\])+/, ''));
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
    if (window.__failFb) return Promise.reject(new TypeError('Failed to fetch'));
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

    console.log('\n=== 390px (390×844) ===');
    await page.goto(base, { waitUntil: 'domcontentloaded', timeout: 15000 });
    await page.waitForSelector('.gate-card', { timeout: 8000 });
    await sleep(200);

    /* ---------- 0) 오너 가입 ---------- */
    await page.click('.gate-tab:nth-child(2)'); await sleep(150);
    await setVal('#signupId', 'choe'); await setVal('#signupName', '최성영'); await setVal('#signupPw', '1234'); await setVal('#signupPw2', '1234');
    await page.click('#btnSignup');
    await page.waitForSelector('#appShell', { visible: true, timeout: 10000 });
    await wait(() => window.TG && TG.app && TG.auth && TG.auth.me && TG.auth.me() && TG.auth.me().id === 'choe', 8000);
    await sleep(300);
    const ver = await page.evaluate(() => TG.VERSION);
    check(ver === '1225-95', '앱 버전 1225-95 (' + ver + ')');

    /* ---------- 1) 서버에 12/23 1건뿐일 때 앱을 켠 상태 (폰이 옛 스냅샷을 들고 있는 상황) ---------- */
    await page.evaluate(async () => {
      const me = TG.auth.me();
      const owner = me.key;
      const kimKey = TG.ukey('kim');
      window.__kim95 = kimKey;
      window.__db.together_users[kimKey] = { id: 'kim', username: 'kim', name: '김임원', role: 'member', status: 'approved', createdAt: 1 };
      window.__db.together_members = {
        m95_a: { name: '최성영', gender: 'b', role: '부서장', active: true, order: 1, district: '32구역' },
        m95_b: { name: '김임원', gender: 'b', role: '', active: true, order: 2, district: '12구역' }
      };
      window.__db.together_mission_piece = {
        P95_1: { userKey: owner, date: '2026-12-23', link: 'https://youtu.be/aaa', linkTitle: '[조각말씀] 계산하기보다 헌신하는 신앙생활 | 변인교P', text: '헌신은 계산하는 것이 아니다.', createdAt: 1000 }
      };
      window.__db.together_mission_thanks = {};
      window.__db.together_mission_mcheyne = {};
      window.__db.together_mission_prayer = {};
      window.__saveMock();
      await TG.db.load();
      TG.today = () => '2026-12-31';
      TG.ui.tab = 'mission'; TG.ui.mView = 'mine'; TG.app.render();
    });
    await sleep(400);
    await page.evaluate(() => { TG.missions.openMission('piece'); });
    await page.waitForSelector('#allPieceCount', { timeout: 6000 });
    await sleep(300);
    let c1 = await page.evaluate(() => ({ count: document.getElementById('allPieceCount').textContent, rows: document.querySelectorAll('#allPieceList .entry').length }));
    check(c1.count === '1건' && c1.rows === 1, '① 서버 1건일 때 시트 1건 (현재 ' + c1.count + ')');
    await page.evaluate(() => { TG.missions.closeMission(true); }); await sleep(200);
    await clearToasts();

    /* ---------- 2) 다른 기기가 서버에 12/30 글 2건 추가 (앱 메모리·캐시는 1건 그대로) ---------- */
    await page.evaluate(() => {
      const owner = TG.auth.me().key, kim = window.__kim95;
      window.__db.together_mission_piece.P95_2 = { userKey: kim, date: '2026-12-30', link: 'https://youtu.be/bbb', linkTitle: '[조각말씀] 넘어져도 붙드시는 주님의 사랑 | 신현식P', text: '넘어져도 붙드시는 주님의 사랑', createdAt: 2000 };
      window.__db.together_mission_piece.P95_3 = { userKey: owner, date: '2026-12-30', link: '', linkTitle: '', text: '기도하는 법/성령충만 받는 법 노하우!!', createdAt: 3000 };
      window.__saveMock();
    });
    const m1 = await page.evaluate(() => Object.keys(TG.data.together_mission_piece).length);
    check(m1 === 1, '② 서버만 3건, 앱 메모리는 아직 1건 (옛 캐시 상태 재현)');
    const w0 = await page.evaluate(() => window.__writes.length);

    /* ---------- 3) 조각말씀 시트 다시 열기 → 서버 최신 3건으로 갱신 ---------- */
    await page.evaluate(() => { TG.missions.openMission('piece'); });
    await wait(() => document.getElementById('allPieceCount') && document.getElementById('allPieceCount').textContent === '3건', 8000);
    await sleep(300);
    const c3 = await page.evaluate(() => ({
      count: document.getElementById('allPieceCount').textContent,
      rows: document.querySelectorAll('#allPieceList .entry').length,
      txt: document.getElementById('allPieceList').textContent,
      mem: Object.keys(TG.data.together_mission_piece).length
    }));
    check(c3.count === '3건' && c3.rows === 3, '③ 시트 열기 → 3건·목록 3개 표시 (' + c3.count + ' / ' + c3.rows + ')');
    check(c3.txt.indexOf('기도하는 법/성령충만 받는 법 노하우!!') >= 0 && c3.txt.indexOf('넘어져도 붙드시는 주님의 사랑') >= 0, '③ 12/30 글 2건(내 글·다른 계정 글) 모두 표시');
    check(c3.txt.indexOf('김임원') >= 0, '③ 다른 계정 작성자(김임원) 표시');
    check(c3.mem === 3, '③ 앱 메모리 데이터도 3건으로 교체');
    const w1 = await page.evaluate(() => window.__writes.length);
    check(w1 === w0, '③ 재동기화 중 서버 쓰기 0건 (' + (w1 - w0) + ')');
    const gotGet = await page.evaluate(() => window.__net.slice(-40).some((x) => x.m === 'GET' && x.p === 'together_mission_piece'));
    check(gotGet, '③ together_mission_piece GET 호출됨');
    await overflow('조각말씀 시트(3건)');
    await clearToasts();
    await sleep(200);
    await page.screenshot({ path: path.join(OUT, 'piece_refresh_1225_95_390.png') });
    results.shots.push('test/shots/piece_refresh_1225_95_390.png');
    console.log('  📸 piece_refresh_1225_95_390.png');
    await page.evaluate(() => { TG.missions.closeMission(true); }); await sleep(250);

    /* ---------- 4) 포그라운드 복귀(visibilitychange) → thanks·mcheyne·piece 최신값 ---------- */
    await page.evaluate(() => {
      const owner = TG.auth.me().key, kim = window.__kim95;
      window.__db.together_mission_thanks = { T95_1: { userKey: kim, date: '2026-12-31', title: '시야 회복 감사', text: '눈이 나아 감사', createdAt: 5000 } };
      window.__db.together_mission_mcheyne = {}; window.__db.together_mission_mcheyne[kim] = { '2026-12-31': [true, true, false, false] };
      window.__db.together_mission_prayer = {}; window.__db.together_mission_prayer[kim] = { '2026-12-31': { pr95_1: { sec: 600, completedAt: 600000, late: false } } };
      window.__db.together_mission_piece.P95_4 = { userKey: kim, date: '2026-12-31', link: '', linkTitle: '', text: '복귀 후 새 글', createdAt: 6000 };
      window.__saveMock();
      TG.data.together_mission_thanks = {}; TG.data.together_mission_mcheyne = {}; TG.data.together_mission_prayer = {};
      TG.db._lastRefresh = {}; TG.db._refreshes = {}; TG.db._inflight = {};
      document.dispatchEvent(new Event('visibilitychange'));
    });
    await wait(() => TG.data.together_mission_thanks && Object.keys(TG.data.together_mission_thanks).length === 1 && Object.keys(TG.data.together_mission_piece).length === 4, 8000);
    await sleep(300);
    const fg = await page.evaluate(() => {
      const kim = window.__kim95;
      return {
        thanks: Object.keys(TG.data.together_mission_thanks).length,
        mcheyne: TG.missions.mcheyneState(kim, '2026-12-31'),
        prayer: Object.keys(((TG.data.together_mission_prayer || {})[kim] || {})['2026-12-31'] || {}).length,
        piece: Object.keys(TG.data.together_mission_piece).length
      };
    });
    check(fg.thanks === 1, '④ 포그라운드 복귀 → thanks 최신 1건 (' + fg.thanks + ')');
    check(JSON.stringify(fg.mcheyne) === JSON.stringify([true, true, false, false]), '④ 복귀 → mcheyne 최신값 반영 (' + JSON.stringify(fg.mcheyne) + ')');
    check(fg.prayer === 1, '④ 복귀 → prayer 최신값 반영 (' + fg.prayer + ')');
    check(fg.piece === 4, '④ 복귀 → piece 4건 반영 (' + fg.piece + ')');
    await overflow('복귀 후 미션 탭');

    /* ---------- 5) 네트워크 실패 → 기존 데이터 유지 ---------- */
    await page.evaluate(() => { window.__failFb = true; TG.db._lastRefresh = {}; TG.db._refreshes = {}; TG.db._inflight = {}; TG.missions.openMission('piece'); });
    await sleep(900);
    const off = await page.evaluate(() => ({ count: document.getElementById('allPieceCount').textContent, rows: document.querySelectorAll('#allPieceList .entry').length, mem: Object.keys(TG.data.together_mission_piece).length }));
    check(off.count === '4건' && off.rows === 4 && off.mem === 4, '⑤ 네트워크 실패 중 시트 열어도 기존 4건 유지 (' + off.count + ' / ' + off.rows + ')');
    await page.evaluate(() => { window.__failFb = false; TG.missions.closeMission(true); }); await sleep(200);

    /* ---------- 6) 콘솔 에러 0 · 실제 Firebase 요청 0 ---------- */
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
  console.log('\n=== 1225-95 미션 데이터 서버 최신화 브라우저 검증: ' + passed + ' 통과, ' + failed + ' 실패 · 콘솔에러 ' + results.errors.length + ' · 실제 Firebase 요청 ' + results.realFb.length + ' · 스크린샷 ' + results.shots.length + '장 ===');
  process.exit(failed || results.errors.length || results.realFb.length ? 1 : 0);
})().catch((e) => { console.error('브라우저 테스트 예외:', e); fs.writeFileSync(REPORT, JSON.stringify(Object.assign({ error: String((e && e.stack) || e) }, results), null, 2)); process.exit(1); });
