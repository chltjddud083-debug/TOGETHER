// 1225-97 브라우저 검증 — 동행부(TOGETHER): 성경 읽음 완료 시 말씀 팝업 닫기 · 체크 해제/수정/삭제 확인 팝업
//  viewport: 390×844 (모바일) — 로컬 mock DB만 사용(실제 Firebase 요청 0)
//  시나리오: 오늘=2026-12-31(목)
//   ① 오늘의 성경 뷰어 하단 완료 버튼 → 체크 저장 후 말씀 팝업 자동 닫힘 · 시트 5/5
//   ② 완료된 맥체인 본문 뷰어 → 확인 팝업(취소/해제) · 취소 시 유지(쓰기 0) · 해제 시 해제 후 닫힘
//   ③ 뷰어 하단 완료 버튼(미완료 → 완료) → 저장 후 닫힘 / 시트 카드·전체 해제 해제 확인 팝업
//   ④ 지난 날짜(12/30) 잠금 유지 — 확인 팝업조차 없이 바로 차단 · 쓰기 0
//   ⑤ 기도 제목 수정/삭제 · 기도 기록 취소 → 확인 팝업 (취소 시 유지)
//   ⑥ 조각말씀 수정 저장/삭제 · 감사일기 수정 저장/삭제 → 확인 팝업 · 지난 주 글 잠금 유지
//  스크린샷: bible_uncheck_confirm_1225_97_390.png · mission_edit_del_confirm_1225_97_390.png
// usage: node test/browser_1225_97.js
const fs = require('fs');
const path = require('path');
const http = require('http');
const puppeteer = require('/workspace/uilab/node_modules/puppeteer');

const ROOT = path.join(__dirname, '..');
const OUT = path.join(__dirname, 'shots');
const REPORT = path.join(__dirname, 'uncheck_confirm_1225_97_report.json');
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
    const clickSel = async (sel) => {
      await page.waitForSelector(sel, { timeout: 6000 });
      await page.evaluate((s) => { const el = document.querySelector(s); if (el) el.scrollIntoView({ block: 'center' }); }, sel);
      await sleep(60);
      await page.click(sel);
    };
    const overflow = async (label) => {
      const r = await page.evaluate(() => ({ sw: document.documentElement.scrollWidth, iw: window.innerWidth, bw: document.body.scrollWidth }));
      check(r.sw <= r.iw + 1 && r.bw <= r.iw + 1, label + ' 가로 넘침 없음 (' + r.sw + ' ≤ ' + r.iw + ')');
    };
    const clearToasts = () => page.evaluate(() => { const t = document.getElementById('toastRoot'); if (t) t.innerHTML = ''; });
    const misWrites = (prefix) => page.evaluate((pf) => window.__writes.filter((w) => String(w.p).indexOf(pf) === 0).length, prefix);
    const modalInfo = () => page.evaluate(() => {
      const ok = document.getElementById('confirmOk'), ca = document.getElementById('confirmCancel');
      if (!ok) return null;
      return {
        title: (document.querySelector('.modal-head h3') || {}).textContent || '',
        ok: ok.textContent, cancel: ca ? ca.textContent : '',
        msg: (document.querySelector('.confirm-msg') || {}).textContent || ''
      };
    });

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
    check(ver === '1225-97', '앱 버전 1225-97 (' + ver + ')');

    await page.evaluate(async () => {
      const owner = TG.auth.me().key;
      window.__db.together_members = {
        m97_a: { name: '박은혜', gender: 's', role: '자매총무', active: true, longAbsent: false, order: 1, district: '12구역', phone: '010-1111-0003', birth: '', note: '', duesType: 'worker' },
        m97_b: { name: '최성영', gender: 'b', role: '부서장', active: true, longAbsent: false, order: 2, district: '32구역', phone: '010-1111-0001', birth: '1996-03-04', note: '', duesType: 'worker' }
      };
      window.__db.together_attendance = {};
      window.__db.together_fellowship = {};
      window.__db.together_events = { _types: [{ id: 'church', name: '교회', color: '#2563eb', bg: '#dbeafe' }, { id: 'together', name: '동행부', color: '#7c3aed', bg: '#ede9fe' }] };
      window.__db.together_mission_config = Object.assign({}, window.__db.together_mission_config || {}, {
        startDate: '2026-12-01',
        mcheyne: { freq: 'daily', weeklyTarget: 7, fine: 1000 },
        prayer: { freq: 'daily', weeklyTarget: 7, fine: 1000 },
        piece: { freq: 'daily', weeklyTarget: 7, fine: 1000 },
        thanks: { freq: 'weekly', weeklyTarget: 1, fine: 1000 }
      });
      const ts = new Date(2026, 11, 30, 9, 0, 0).getTime();
      const meta = { 0: { completedAt: ts, late: false }, 1: { completedAt: ts, late: false }, 2: { completedAt: ts, late: false }, 3: { completedAt: ts, late: false } };
      window.__db.together_mission_mcheyne = {};
      window.__db.together_mission_mcheyne[owner] = {
        '2026-12-30': { 0: true, 1: true, 2: true, 3: true, _meta: meta },
        '2026-12-31': { 0: true, 1: true, 2: true, 3: true, _meta: meta }
      };
      window.__db.together_mission_prayer = {};
      window.__db.together_mission_prayer[owner] = {
        '2026-12-31': { p97_t: { sec: 600, elapsedSec: 600, completedAt: new Date(2026, 11, 31, 7, 0, 0).getTime(), late: false } }
      };
      window.__db.together_meta = window.__db.together_meta || {};
      window.__db.together_meta.prayer_titles = {};
      window.__db.together_meta.prayer_titles[owner] = {
        pt97_a: { t: '감사 기도', d: false, c: 1, dAt: null, o: 1 },
        pt97_b: { t: '회복 기도', d: false, c: 2, dAt: null, o: 2 }
      };
      window.__db.together_mission_piece = {
        P97_last: { userKey: owner, date: '2026-12-27', link: '', linkTitle: '', text: '지난주 묵상 97', createdAt: 900 },
        P97_this: { userKey: owner, date: '2026-12-30', link: '', linkTitle: '', text: '이번 주 묵상 97', createdAt: 1000 }
      };
      window.__db.together_mission_thanks = {
        T97_last: { userKey: owner, date: '2026-12-27', title: '지난주 감사 97', text: '지난주 내용', createdAt: 1900 },
        T97_this: { userKey: owner, date: '2026-12-30', title: '이번 주 감사 97', text: '이번 주 내용', createdAt: 2000 }
      };
      window.__saveMock();
      await TG.db.load();
      TG.today = () => '2026-12-31';
      TG.ui.tab = 'mission'; TG.ui.mView = 'mine'; TG.app.render();
    });
    await sleep(400);

    /* ---------- 1) 성경읽기 시트 — 오늘(12/31) 4/5 (오늘의 성경 미체크) ---------- */
    await page.evaluate(() => { TG.missions.mcDate = '2026-12-31'; TG.missions.mcMonth = '2026-12'; TG.missions.openMission('mcheyne'); });
    await page.waitForSelector('#mcTodayBibleOpen', { timeout: 6000 });
    await sleep(350);
    const sheet0 = await page.evaluate(() => ({
      foot: (document.querySelector('#sheetBody .foot-note') || {}).textContent || '',
      tbDone: TG.missions.todayBibleState(TG.auth.me().key, '2026-12-31'),
      slots: TG.missions.mcheyneState(TG.auth.me().key, '2026-12-31')
    }));
    check(sheet0.tbDone === false && sheet0.slots.join(',') === 'true,true,true,true' && sheet0.foot.indexOf('4/5') >= 0, '오늘(12/31) 시트 4/5 — 맥체인 4본문 ✓ · 오늘의 성경 미체크');

    /* 1a) 오늘의 성경 뷰어 하단 완료 버튼 → 저장 후 말씀 팝업 자동 닫힘 */
    await clickSel('#mcTodayBibleOpen');
    await wait(() => !!document.getElementById('bibleViewer') && TG.bible.isOpen() && TG.bible.state.mode === 'todayBible' && document.getElementById('bibleBody').textContent.trim().length > 20, 12000);
    await sleep(250);
    const tvBtn = await page.evaluate(() => ({ txt: document.getElementById('bibleCheckBtn').textContent, hidden: document.getElementById('bibleCheckBtn').hidden }));
    check(tvBtn.txt === '✓ 이 구절 읽음 체크' && tvBtn.hidden === false, '오늘의 성경 뷰어 — 하단 「✓ 이 구절 읽음 체크」 버튼 표시 (' + tvBtn.txt + ')');
    await overflow('오늘의 성경 뷰어(체크 전)');
    const mw0 = await misWrites('together_mission_mcheyne');
    await clickSel('#bibleCheckBtn');
    await wait(() => TG.missions.todayBibleState(TG.auth.me().key, '2026-12-31') === true && !TG.bible.isOpen(), 8000);
    await sleep(350);
    const afterTv = await page.evaluate(() => ({
      viewer: !!document.getElementById('bibleViewer'), sheet: !!document.getElementById('missionSheet'),
      foot: (document.querySelector('#sheetBody .foot-note') || {}).textContent || '',
      hist: (window.history.state || {}).tgModal || '', modal: !!document.getElementById('confirmOk')
    }));
    check(afterTv.viewer === false && afterTv.sheet === true && afterTv.modal === false, '오늘의 성경 뷰어 완료 버튼 → 체크 저장 후 말씀 팝업 자동 닫힘 · 시트 복귀 (확인 팝업 없음)');
    check(afterTv.foot.indexOf('5/5') >= 0, '닫힌 뒤 성경읽기 시트 5/5 반영 (' + afterTv.foot.replace(/\s+/g, ' ').slice(0, 60) + ')');
    check(afterTv.hist === 'mission:mcheyne', '말씀 팝업 자동 닫힘 후 히스토리 = 맥체인 시트 (' + afterTv.hist + ')');
    const mw1 = await misWrites('together_mission_mcheyne');
    check(mw1 > mw0, '오늘의 성경 체크 저장 발생 (' + (mw1 - mw0) + '건)');
    await overflow('오늘의 성경 체크 후 시트');

    /* ---------- 2) 완료된 맥체인 본문 뷰어 → 확인 팝업(취소/해제) ---------- */
    await clearToasts();
    await clickSel('#mcOpen0');
    await wait(() => !!document.getElementById('bibleViewer') && TG.bible.isOpen() && TG.bible.state.mode === 'mcheyne' && document.getElementById('bibleBody').textContent.trim().length > 20, 12000);
    await sleep(250);
    const mvBtn = await page.evaluate(() => document.getElementById('bibleCheckBtn').textContent);
    check(mvBtn === '읽음 완료 ✓', '완료된 맥체인 본문 뷰어 — 하단 버튼 「읽음 완료 ✓」 (' + mvBtn + ')');
    const mw2 = await misWrites('together_mission_mcheyne');
    await clickSel('#bibleCheckBtn');
    await wait(() => !!document.getElementById('confirmOk'), 5000);
    const cA = await modalInfo();
    check(cA && cA.ok === '해제' && cA.cancel === '취소' && cA.title === '읽음 체크 해제' && cA.msg.indexOf('읽음 체크를 해제할까요?') >= 0, '완료 상태에서 하단 버튼 → 확인 팝업(취소/해제) · 제목 「읽음 체크 해제」 (' + (cA ? cA.msg : '') + ')');
    const preA = await page.evaluate(() => ({ open: TG.bible.isOpen(), slot: TG.missions.mcheyneState(TG.auth.me().key, '2026-12-31')[0] }));
    check(preA.open === true && preA.slot === true, '확인 팝업 동안 뷰어 유지 · 체크 유지');
    check((await misWrites('together_mission_mcheyne')) === mw2, '확인 팝업 동안 서버 쓰기 0건');
    await clearToasts(); await sleep(150);
    await overflow('성경 해제 확인 팝업');
    await page.screenshot({ path: path.join(OUT, 'bible_uncheck_confirm_1225_97_390.png') });
    results.shots.push('test/shots/bible_uncheck_confirm_1225_97_390.png');
    console.log('  📸 bible_uncheck_confirm_1225_97_390.png');
    /* 취소 → 유지 · 쓰기 0 */
    await clickSel('#confirmCancel');
    await wait(() => !document.getElementById('confirmOk'), 4000);
    await sleep(200);
    const afterCancel = await page.evaluate(() => ({ open: TG.bible.isOpen(), slot: TG.missions.mcheyneState(TG.auth.me().key, '2026-12-31')[0] }));
    check(afterCancel.open === true && afterCancel.slot === true, '확인 팝업 「취소」 → 체크 유지 · 뷰어 유지');
    check((await misWrites('together_mission_mcheyne')) === mw2, '취소 시 서버 쓰기 0건 (' + ((await misWrites('together_mission_mcheyne')) - mw2) + ')');
    /* 다시 버튼 → 해제 → 저장 후 닫힘 */
    await clickSel('#bibleCheckBtn');
    await wait(() => !!document.getElementById('confirmOk'), 5000);
    await clickSel('#confirmOk');
    await wait(() => TG.missions.mcheyneState(TG.auth.me().key, '2026-12-31')[0] === false && !TG.bible.isOpen(), 8000);
    await sleep(350);
    const afterUn = await page.evaluate(() => ({
      viewer: !!document.getElementById('bibleViewer'), sheet: !!document.getElementById('missionSheet'),
      foot: (document.querySelector('#sheetBody .foot-note') || {}).textContent || '',
      hist: (window.history.state || {}).tgModal || ''
    }));
    check(afterUn.viewer === false && afterUn.sheet === true, '확인 팝업 「해제」 → 해제 저장 후 말씀 팝업 자동 닫힘 · 시트 복귀');
    check(afterUn.foot.indexOf('4/5') >= 0, '해제 후 시트 진행률 4/5 (' + afterUn.foot.replace(/\s+/g, ' ').slice(0, 40) + ')');
    check(afterUn.hist === 'mission:mcheyne', '뷰어 해제·닫힘 후 히스토리 = 맥체인 시트(남은 뷰어 히스토리 없음) (' + afterUn.hist + ')');
    const mw3 = await misWrites('together_mission_mcheyne');
    check(mw3 > mw2, '해제 저장 발생 (' + (mw3 - mw2) + '건)');

    /* ---------- 3) 맥체인 뷰어 미완료 → 완료 버튼: 저장 후 닫힘 (확인 팝업 없음) ---------- */
    await clearToasts();
    await clickSel('#mcOpen0');
    await wait(() => !!document.getElementById('bibleViewer') && TG.bible.isOpen() && TG.bible.state.mode === 'mcheyne' && document.getElementById('bibleBody').textContent.trim().length > 20, 12000);
    await sleep(250);
    const mvBtn2 = await page.evaluate(() => document.getElementById('bibleCheckBtn').textContent);
    check(mvBtn2 === '✓ 이 구절 읽음 체크', '미완료 맥체인 뷰어 — 하단 버튼 「✓ 이 구절 읽음 체크」 (' + mvBtn2 + ')');
    await clickSel('#bibleCheckBtn');
    await wait(() => TG.missions.mcheyneState(TG.auth.me().key, '2026-12-31')[0] === true && !TG.bible.isOpen(), 8000);
    await sleep(350);
    const afterMcOn = await page.evaluate(() => ({
      viewer: !!document.getElementById('bibleViewer'), modal: !!document.getElementById('confirmOk'),
      foot: (document.querySelector('#sheetBody .foot-note') || {}).textContent || '',
      hist: (window.history.state || {}).tgModal || ''
    }));
    check(afterMcOn.viewer === false && afterMcOn.modal === false, '맥체인 뷰어 완료 버튼(미완료 → 완료) → 확인 팝업 없이 저장 후 말씀 팝업 자동 닫힘');
    check(afterMcOn.foot.indexOf('5/5') >= 0 && afterMcOn.hist === 'mission:mcheyne', '완료 후 시트 5/5 · 히스토리 = 맥체인 시트 (' + afterMcOn.hist + ')');
    await overflow('맥체인 완료 후 시트');

    /* ---------- 4) 시트 카드 클릭 — 해제는 확인 팝업(취소/해제), 체크는 바로 ---------- */
    await clearToasts();
    const mw4 = await misWrites('together_mission_mcheyne');
    await clickSel('#mcChk0');
    await wait(() => !!document.getElementById('confirmOk'), 5000);
    const cB = await modalInfo();
    check(cB && cB.ok === '해제' && cB.cancel === '취소' && cB.msg.indexOf('읽음 체크를 해제할까요?') >= 0, '시트 맥체인 본문 카드(완료) 클릭 → 확인 팝업(취소/해제)');
    await clickSel('#confirmCancel'); await wait(() => !document.getElementById('confirmOk'), 4000); await sleep(200);
    check(await page.evaluate(() => TG.missions.mcheyneState(TG.auth.me().key, '2026-12-31')[0] === true && !document.getElementById('confirmOk')), '카드 해제 팝업 「취소」 → 체크 유지');
    check((await misWrites('together_mission_mcheyne')) === mw4, '카드 해제 「취소」 → 서버 쓰기 0건');
    await clickSel('#mcChk0'); await wait(() => !!document.getElementById('confirmOk'), 5000);
    await clickSel('#confirmOk');
    await wait(() => TG.missions.mcheyneState(TG.auth.me().key, '2026-12-31')[0] === false, 6000); await sleep(250);
    check(true, '카드 해제 팝업 「해제」 → 해제 저장');
    await clickSel('#mcChk0');
    await wait(() => TG.missions.mcheyneState(TG.auth.me().key, '2026-12-31')[0] === true, 6000); await sleep(250);
    check(await page.evaluate(() => !document.getElementById('confirmOk')), '미완료 카드 클릭(체크) → 확인 팝업 없이 바로 체크');
    /* 오늘의 성경 카드 */
    await clickSel('#mcTodayBibleChk'); await wait(() => !!document.getElementById('confirmOk'), 5000);
    const cC = await modalInfo();
    check(cC && cC.ok === '해제' && cC.msg.indexOf('누가복음 2장') >= 0 && cC.msg.indexOf('오늘의 성경 읽음 체크를 해제할까요?') >= 0, '오늘의 성경 카드(완료) 클릭 → 확인 팝업(해제) · 본문 이름 표시 (' + (cC ? cC.msg : '') + ')');
    await clickSel('#confirmCancel'); await wait(() => !document.getElementById('confirmOk'), 4000); await sleep(200);
    check(await page.evaluate(() => TG.missions.todayBibleState(TG.auth.me().key, '2026-12-31') === true), '오늘의 성경 해제 「취소」 → 유지');
    await clickSel('#mcTodayBibleChk'); await wait(() => !!document.getElementById('confirmOk'), 5000);
    await clickSel('#confirmOk');
    await wait(() => TG.missions.todayBibleState(TG.auth.me().key, '2026-12-31') === false, 6000); await sleep(250);
    check(true, '오늘의 성경 해제 「해제」 → 해제 저장');
    await clickSel('#mcTodayBibleChk');
    await wait(() => TG.missions.todayBibleState(TG.auth.me().key, '2026-12-31') === true, 6000); await sleep(250);
    check(await page.evaluate(() => !document.getElementById('confirmOk')), '오늘의 성경 미완료 카드 클릭(체크) → 확인 팝업 없이 바로 체크');

    /* ---------- 5) ↺ 전체 해제 확인 팝업 ---------- */
    await clearToasts();
    const mw5 = await misWrites('together_mission_mcheyne');
    await clickSel('#mcCheckAllBtn'); await wait(() => !!document.getElementById('confirmOk'), 5000);
    const cD = await modalInfo();
    check(cD && cD.ok === '해제' && cD.cancel === '취소' && cD.msg.indexOf('5본문') >= 0, '↺ 전체 해제 → 확인 팝업(취소/해제) · 5본문 문구');
    await clickSel('#confirmCancel'); await wait(() => !document.getElementById('confirmOk'), 4000); await sleep(200);
    const afterAllCancel = await page.evaluate(() => ({ done: TG.missions.mcheyneDayDone(TG.auth.me().key, '2026-12-31'), tb: TG.missions.todayBibleState(TG.auth.me().key, '2026-12-31'), fresh: !!document.getElementById('confirmOk') }));
    check(afterAllCancel.done === true && afterAllCancel.tb === true && !afterAllCancel.fresh, '전체 해제 「취소」 → 5본문 완료 유지');
    check((await misWrites('together_mission_mcheyne')) === mw5, '전체 해제 취소 → 서버 쓰기 0건');
    await clickSel('#mcCheckAllBtn'); await wait(() => !!document.getElementById('confirmOk'), 5000);
    await clickSel('#confirmOk');
    await wait(() => TG.missions.mcheyneDayDone(TG.auth.me().key, '2026-12-31') === false && TG.missions.mcheyneState(TG.auth.me().key, '2026-12-31').every((x) => !x) && TG.missions.todayBibleState(TG.auth.me().key, '2026-12-31') === false, 8000);
    await sleep(250);
    check(true, '전체 해제 「해제」 → 5본문 모두 해제');
    await clickSel('#mcCheckAllBtn');
    await wait(() => TG.missions.mcheyneDayDone(TG.auth.me().key, '2026-12-31') === true, 8000); await sleep(250);
    check(await page.evaluate(() => !document.getElementById('confirmOk')), '전체 체크(미완료 → 완료) → 확인 팝업 없이 바로 5본문 체크');

    /* ---------- 6) 지난 날짜(12/30) 잠금 유지 — 확인 팝업 없이 바로 차단 · 쓰기 0 ---------- */
    await page.evaluate(() => { TG.missions.setMcDate('2026-12-30'); });
    await sleep(350);
    const pastUi = await page.evaluate(() => ({
      locked: document.querySelectorAll('.mc-read-row.past-locked').length,
      allDisabled: document.getElementById('mcCheckAllBtn').disabled,
      note: !!document.getElementById('mcLateNote')
    }));
    check(pastUi.locked === 4 && pastUi.allDisabled === true && pastUi.note, '지난 날짜(12/30) 시트 — 잠금 표시 유지 (본문 카드 4개 · 전체 버튼 disabled)');
    const pw0 = await misWrites('together_mission_mcheyne');
    await clearToasts();
    const pastRes = await page.evaluate(async () => {
      const me = TG.auth.me().key;
      const a = await TG.missions.mcToggle(0);
      const afterMc = !!document.getElementById('confirmOk');
      const t1 = (document.getElementById('toastRoot') || {}).textContent || '';
      return { a, afterMc, t1, st: TG.missions.mcheyneState(me, '2026-12-30') };
    });
    await sleep(200);
    check(pastRes.a === false && pastRes.afterMc === false && pastRes.st.join(',') === 'true,true,true,true', '지난 날짜 mcToggle → 확인 팝업 없이 차단 · 기록 유지');
    check(pastRes.t1.indexOf('지난 날짜는 완료 체크할 수 없어요') >= 0, '지난 날짜 mcToggle → 잠금 안내 토스트 유지');
    await clearToasts();
    const pastRes2 = await page.evaluate(async () => {
      const b = await TG.missions.mcSetAll(false);
      const afterAll = !!document.getElementById('confirmOk');
      const c = await TG.missions.toggleTodayBible('2026-12-30');
      const afterTb = !!document.getElementById('confirmOk');
      const t = (document.getElementById('toastRoot') || {}).textContent || '';
      return { b, afterAll, c, afterTb, t };
    });
    await sleep(200);
    check(pastRes2.b === false && pastRes2.afterAll === false && pastRes2.c === false && pastRes2.afterTb === false, '지난 날짜 전체 해제·오늘의 성경 → 확인 팝업조차 없이 차단');
    check(pastRes2.t.indexOf('지난 날짜는 완료 체크할 수 없어요') >= 0, '지난 날짜 잠금 안내 문구 유지');
    check((await misWrites('together_mission_mcheyne')) === pw0, '지난 날짜 조작 시도 중 서버 쓰기 0건 (' + ((await misWrites('together_mission_mcheyne')) - pw0) + ')');
    await overflow('지난 날짜 잠금 시트');
    /* 지난 날짜 뷰어(읽기 전용) — 체크 버튼 잠김 · 확인 팝업 없음 */
    await clickSel('#mcChk0');
    await wait(() => !!document.getElementById('bibleViewer') && TG.bible.isOpen() && document.getElementById('bibleBody').textContent.trim().length > 20, 12000);
    await sleep(250);
    const pastV = await page.evaluate(async () => {
      const btn = document.getElementById('bibleCheckBtn');
      const r = await TG.bible.toggleRead();
      return { disabled: btn.disabled, locked: btn.classList.contains('locked'), txt: btn.textContent, r, modal: !!document.getElementById('confirmOk'), open: TG.bible.isOpen() };
    });
    check(pastV.disabled === true && pastV.locked === true && pastV.txt.indexOf('🔒') === 0 && pastV.r === false && pastV.modal === false && pastV.open === true, '지난 날짜 뷰어 — 체크 버튼 잠김 유지 · 확인 팝업 없음 · 뷰어 유지');
    check((await misWrites('together_mission_mcheyne')) === pw0, '지난 날짜 뷰어 조작 시도 중 서버 쓰기 0건');
    await page.evaluate(() => { TG.bible.close(true); });
    await sleep(250);
    await page.evaluate(() => { TG.missions.setMcDate('2026-12-31'); TG.missions.closeMission(true); });
    await sleep(350);

    /* ---------- 7) 기도하기 — 기도 제목 수정·삭제 · 기도 기록 취소 확인 팝업 ---------- */
    await page.evaluate(() => { TG.missions.openMission('prayer'); });
    await page.waitForSelector('#prayerTitlesList .prt-row[data-id="pt97_a"]', { timeout: 6000 });
    await sleep(350);
    await overflow('기도 시트');
    /* 7a) 기도 제목 인라인 수정 → Enter → 확인 팝업(취소/수정) */
    await clickSel('.prt-row[data-id="pt97_a"] .prt-edit-btn');
    await page.waitForSelector('#prayerTitleEditInput', { timeout: 5000 });
    await page.evaluate(() => {
      const el = document.getElementById('prayerTitleEditInput');
      el.value = '감사와 찬양';
      el.dispatchEvent(new Event('input', { bubbles: true }));
      el.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
    });
    await wait(() => !!document.getElementById('confirmOk'), 5000);
    const cE = await modalInfo();
    check(cE && cE.ok === '수정' && cE.cancel === '취소' && cE.title === '기도 제목 수정' && cE.msg.indexOf('감사 기도') >= 0 && cE.msg.indexOf('감사와 찬양') >= 0, '기도 제목 인라인 Enter → 확인 팝업(취소/수정) · 원래/새 제목 표시 (' + (cE ? cE.msg : '') + ')');
    const ptPre = await page.evaluate(() => (window.__db.together_meta.prayer_titles[TG.auth.me().key].pt97_a || {}).t);
    check(ptPre === '감사 기도', '기도 제목 수정 확인 전 DB 제목 그대로 (' + ptPre + ')');
    await clickSel('#confirmCancel'); await wait(() => !document.getElementById('confirmOk'), 4000); await sleep(200);
    const ptAfterCancel = await page.evaluate(() => ({ t: (window.__db.together_meta.prayer_titles[TG.auth.me().key].pt97_a || {}).t, list: document.getElementById('prayerTitlesList').textContent }));
    check(ptAfterCancel.t === '감사 기도' && ptAfterCancel.list.indexOf('감사 기도') >= 0, '기도 제목 수정 「취소」 → 저장 안 함 · 원래 제목 유지');
    await clickSel('.prt-row[data-id="pt97_a"] .prt-edit-btn');
    await page.waitForSelector('#prayerTitleEditInput', { timeout: 5000 });
    await page.evaluate(() => {
      const el = document.getElementById('prayerTitleEditInput');
      el.value = '감사와 찬양';
      el.dispatchEvent(new Event('input', { bubbles: true }));
      el.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
    });
    await wait(() => !!document.getElementById('confirmOk'), 5000);
    await clickSel('#confirmOk');
    await wait(() => ((window.__db.together_meta.prayer_titles[TG.auth.me().key] || {}).pt97_a || {}).t === '감사와 찬양', 6000);
    await sleep(200);
    check(await page.evaluate(() => document.getElementById('prayerTitlesList').textContent.indexOf('감사와 찬양') >= 0), '기도 제목 수정 「수정」 → 저장 · 목록에 새 제목 표시');
    /* 7b) 기도 제목 삭제 → 확인 팝업(취소/삭제) */
    await clickSel('.prt-row[data-id="pt97_b"] .prt-del-btn');
    await wait(() => !!document.getElementById('confirmOk'), 5000);
    const cF = await modalInfo();
    check(cF && cF.ok === '삭제' && cF.cancel === '취소' && cF.title === '기도 제목 삭제' && cF.msg.indexOf('회복 기도') >= 0, '기도 제목 삭제 → 확인 팝업(취소/삭제) · 제목 표시');
    await clickSel('#confirmCancel'); await wait(() => !document.getElementById('confirmOk'), 4000); await sleep(200);
    check(await page.evaluate(() => !!(window.__db.together_meta.prayer_titles[TG.auth.me().key] || {}).pt97_b), '기도 제목 삭제 「취소」 → 그대로 유지');
    await clickSel('.prt-row[data-id="pt97_b"] .prt-del-btn');
    await wait(() => !!document.getElementById('confirmOk'), 5000);
    await clickSel('#confirmOk');
    await wait(() => !((window.__db.together_meta.prayer_titles[TG.auth.me().key] || {}).pt97_b), 6000);
    await sleep(200);
    check(await page.evaluate(() => !document.querySelector('.prt-row[data-id="pt97_b"]') && document.getElementById('prayerTitlesList').textContent.indexOf('회복 기도') < 0), '기도 제목 삭제 「삭제」 → 삭제 · 목록에서 사라짐');
    /* 7c) 기도 완료 기록 취소 → 확인 팝업(취소/기록 취소) */
    await clickSel('#prayerTodayLog .pr-cancel');
    await wait(() => !!document.getElementById('confirmOk'), 5000);
    const cG = await modalInfo();
    check(cG && cG.ok === '기록 취소' && cG.cancel === '취소' && cG.title === '기도 기록 취소' && cG.msg.indexOf('이 기도 완료 기록을 취소할까요?') >= 0, '기도 완료 기록 취소 → 확인 팝업(취소/기록 취소)');
    await clickSel('#confirmCancel'); await wait(() => !document.getElementById('confirmOk'), 4000); await sleep(200);
    check(await page.evaluate(() => !!(((window.__db.together_mission_prayer[TG.auth.me().key] || {})['2026-12-31'] || {}).p97_t)), '기도 기록 취소 「취소」 → 기록 유지');
    await clickSel('#prayerTodayLog .pr-cancel');
    await wait(() => !!document.getElementById('confirmOk'), 5000);
    await clickSel('#confirmOk');
    await wait(() => !(((window.__db.together_mission_prayer[TG.auth.me().key] || {})['2026-12-31'] || {}).p97_t), 6000);
    await sleep(250);
    check(await page.evaluate(() => !document.querySelector('#prayerTodayLog .pr-cancel')), '기도 기록 취소 「기록 취소」 → 완료 기록 취소');
    await page.evaluate(() => { TG.missions.closeMission(true); });
    await sleep(300);

    /* ---------- 8) 조각말씀 — 수정 저장·삭제 확인 팝업 · 지난 주 글 잠금 유지 ---------- */
    await page.evaluate(() => { TG.missions.openMission('piece'); });
    await page.waitForSelector('#allPieceList .entry[data-id="P97_this"]', { timeout: 6000 });
    await sleep(350);
    const pieceLock = await page.evaluate(() => {
      const last = document.querySelector('#allPieceList .entry[data-id="P97_last"]');
      const cur = document.querySelector('#allPieceList .entry[data-id="P97_this"]');
      return {
        lastBtns: last ? last.querySelectorAll('.mini-btn').length : -1,
        lastLock: last && last.querySelector('.entry-lock-tag') ? last.querySelector('.entry-lock-tag').textContent : '',
        curEdit: cur ? !!cur.querySelector('.mini-btn') : false
      };
    });
    check(pieceLock.lastBtns === 0 && pieceLock.lastLock.indexOf('지난주 글') >= 0, '지난 주(12/27) 조각말씀 — 수정·삭제 버튼 없음 · 🔒 지난주 글 유지');
    check(pieceLock.curEdit === true, '이번 주(12/30) 조각말씀 — 수정·삭제 버튼 유지');
    await clickSel('#allPieceList .entry[data-id="P97_this"] .entry-acts .mini-btn');
    await page.waitForSelector('#pieceText', { timeout: 5000 });
    await setVal('#pieceText', '이번 주 묵상 97 수정');
    await sleep(150);
    const pwBefore = await misWrites('together_mission_piece');
    await clickSel('#pieceSaveBtn');
    await wait(() => !!document.getElementById('confirmOk'), 5000);
    const cH = await modalInfo();
    check(cH && cH.ok === '수정' && cH.cancel === '취소' && cH.title === '묵상글 수정' && cH.msg.indexOf('이 묵상글을 수정 저장할까요?') >= 0, '조각말씀 「묵상 수정 저장」 → 확인 팝업(취소/수정)');
    const pPre = await page.evaluate(() => ({ t: window.__db.together_mission_piece.P97_this.text, editing: TG.missions.editingPiece }));
    check(pPre.t === '이번 주 묵상 97' && pPre.editing === 'P97_this', '조각말씀 수정 확인 전 DB 그대로 · 수정 모드 유지');
    check((await misWrites('together_mission_piece')) === pwBefore, '조각말씀 수정 확인 전 서버 쓰기 0건');
    await clearToasts(); await sleep(150);
    await overflow('미션 수정 저장 확인 팝업');
    await page.screenshot({ path: path.join(OUT, 'mission_edit_del_confirm_1225_97_390.png') });
    results.shots.push('test/shots/mission_edit_del_confirm_1225_97_390.png');
    console.log('  📸 mission_edit_del_confirm_1225_97_390.png');
    await clickSel('#confirmCancel'); await wait(() => !document.getElementById('confirmOk'), 4000); await sleep(200);
    const pAfterCancel = await page.evaluate(() => ({ t: window.__db.together_mission_piece.P97_this.text, editing: TG.missions.editingPiece }));
    check(pAfterCancel.t === '이번 주 묵상 97' && pAfterCancel.editing === 'P97_this', '조각말씀 수정 「취소」 → DB 그대로 · 수정 모드 유지');
    await clickSel('#pieceSaveBtn');
    await wait(() => !!document.getElementById('confirmOk'), 5000);
    await clickSel('#confirmOk');
    await wait(() => window.__db.together_mission_piece.P97_this.text === '이번 주 묵상 97 수정' && TG.missions.editingPiece === null, 6000);
    await sleep(250);
    check(true, '조각말씀 수정 「수정」 → 저장 · 수정 모드 해제');
    /* 삭제 */
    await clickSel('#allPieceList .entry[data-id="P97_this"] .entry-acts .mini-btn.danger');
    await wait(() => !!document.getElementById('confirmOk'), 5000);
    const cI = await modalInfo();
    check(cI && cI.ok === '삭제' && cI.cancel === '취소' && cI.title === '묵상 기록 삭제' && cI.msg.indexOf('이 묵상 기록을 삭제할까요?') >= 0, '조각말씀 🗑 삭제 → 확인 팝업(취소/삭제)');
    await clickSel('#confirmCancel'); await wait(() => !document.getElementById('confirmOk'), 4000); await sleep(200);
    check(await page.evaluate(() => !!window.__db.together_mission_piece.P97_this), '조각말씀 삭제 「취소」 → 그대로 유지');
    await clickSel('#allPieceList .entry[data-id="P97_this"] .entry-acts .mini-btn.danger');
    await wait(() => !!document.getElementById('confirmOk'), 5000);
    await clickSel('#confirmOk');
    await wait(() => !window.__db.together_mission_piece.P97_this, 6000);
    await sleep(250);
    check(await page.evaluate(() => !document.querySelector('#allPieceList .entry[data-id="P97_this"]')), '조각말씀 삭제 「삭제」 → 삭제');
    /* 지난 주 글 조작 시도 → 확인 팝업 없이 잠금 차단 */
    await clearToasts();
    const lockPiece = await page.evaluate(() => {
      TG.missions.deletePiece('P97_last');
      const modal = !!document.getElementById('confirmOk');
      const toast = (document.getElementById('toastRoot') || {}).textContent || '';
      return { modal, toast, still: !!window.__db.together_mission_piece.P97_last };
    });
    check(lockPiece.modal === false && lockPiece.still === true && lockPiece.toast.indexOf('지난주에 쓴 글은 수정·삭제할 수 없어요') >= 0, '지난 주 조각말씀 삭제 시도 → 확인 팝업 없음 · 잠금 안내 · DB 유지');
    await page.evaluate(() => { TG.missions.closeMission(true); });
    await sleep(300);

    /* ---------- 9) 감사일기 — 수정 저장·삭제 확인 팝업 · 지난 주 글 잠금 유지 ---------- */
    await page.evaluate(() => { TG.missions.openMission('thanks'); });
    await page.waitForSelector('#allThanksList .entry[data-id="T97_this"]', { timeout: 6000 });
    await sleep(350);
    const thanksLock = await page.evaluate(() => {
      const last = document.querySelector('#allThanksList .entry[data-id="T97_last"]');
      const cur = document.querySelector('#allThanksList .entry[data-id="T97_this"]');
      return { lastBtns: last ? last.querySelectorAll('.mini-btn').length : -1, curEdit: cur ? !!cur.querySelector('.mini-btn') : false };
    });
    check(thanksLock.lastBtns === 0 && thanksLock.curEdit === true, '지난 주 감사일기 — 수정·삭제 버튼 없음(잠금 유지) · 이번 주 글은 버튼 유지');
    await overflow('감사일기 시트');
    await clickSel('#allThanksList .entry[data-id="T97_this"] .entry-acts .mini-btn');
    await page.waitForSelector('#thanksTitle', { timeout: 5000 });
    await setVal('#thanksTitle', '이번 주 감사 97 수정');
    await setVal('#thanksText', '수정 내용 97');
    await sleep(150);
    const twBefore = await misWrites('together_mission_thanks');
    await clickSel('#thanksSaveBtn');
    await wait(() => !!document.getElementById('confirmOk'), 5000);
    const cJ = await modalInfo();
    check(cJ && cJ.ok === '수정' && cJ.cancel === '취소' && cJ.title === '감사일기 수정' && cJ.msg.indexOf('이 감사일기를 수정 저장할까요?') >= 0, '감사일기 「감사일기 수정 저장」 → 확인 팝업(취소/수정)');
    const tPre = await page.evaluate(() => ({ t: window.__db.together_mission_thanks.T97_this.title, editing: TG.missions.editingThanks }));
    check(tPre.t === '이번 주 감사 97' && tPre.editing === 'T97_this', '감사일기 수정 확인 전 DB 그대로 · 수정 모드 유지');
    check((await misWrites('together_mission_thanks')) === twBefore, '감사일기 수정 확인 전 서버 쓰기 0건');
    await clickSel('#confirmCancel'); await wait(() => !document.getElementById('confirmOk'), 4000); await sleep(200);
    check(await page.evaluate(() => window.__db.together_mission_thanks.T97_this.title === '이번 주 감사 97' && TG.missions.editingThanks === 'T97_this'), '감사일기 수정 「취소」 → DB 그대로 · 수정 모드 유지');
    await clickSel('#thanksSaveBtn');
    await wait(() => !!document.getElementById('confirmOk'), 5000);
    await clickSel('#confirmOk');
    await wait(() => window.__db.together_mission_thanks.T97_this.title === '이번 주 감사 97 수정' && TG.missions.editingThanks === null, 6000);
    await sleep(250);
    check(true, '감사일기 수정 「수정」 → 저장 · 수정 모드 해제');
    await clickSel('#allThanksList .entry[data-id="T97_this"] .entry-acts .mini-btn.danger');
    await wait(() => !!document.getElementById('confirmOk'), 5000);
    const cK = await modalInfo();
    check(cK && cK.ok === '삭제' && cK.cancel === '취소' && cK.title === '감사일기 삭제' && cK.msg.indexOf('이 감사일기를 삭제할까요?') >= 0, '감사일기 🗑 삭제 → 확인 팝업(취소/삭제)');
    await clickSel('#confirmCancel'); await wait(() => !document.getElementById('confirmOk'), 4000); await sleep(200);
    check(await page.evaluate(() => !!window.__db.together_mission_thanks.T97_this), '감사일기 삭제 「취소」 → 그대로 유지');
    await clickSel('#allThanksList .entry[data-id="T97_this"] .entry-acts .mini-btn.danger');
    await wait(() => !!document.getElementById('confirmOk'), 5000);
    await clickSel('#confirmOk');
    await wait(() => !window.__db.together_mission_thanks.T97_this, 6000);
    await sleep(250);
    check(await page.evaluate(() => !document.querySelector('#allThanksList .entry[data-id="T97_this"]')), '감사일기 삭제 「삭제」 → 삭제');
    await clearToasts();
    const lockThanks = await page.evaluate(() => {
      TG.missions.deleteThanks('T97_last');
      const modal = !!document.getElementById('confirmOk');
      const toast = (document.getElementById('toastRoot') || {}).textContent || '';
      return { modal, toast, still: !!window.__db.together_mission_thanks.T97_last };
    });
    check(lockThanks.modal === false && lockThanks.still === true && lockThanks.toast.indexOf('지난주에 쓴 글은 수정·삭제할 수 없어요') >= 0, '지난 주 감사일기 삭제 시도 → 확인 팝업 없음 · 잠금 안내 · DB 유지');

    /* ---------- 10) 콘솔 에러 0 · 실제 Firebase 요청 0 · 가로 넘침 없음 ---------- */
    await overflow('감사일기 마무리 화면');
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
  console.log('\n=== 1225-97 성경 완료 팝업 닫기 · 해제/수정/삭제 확인 팝업 브라우저 검증: ' + passed + ' 통과, ' + failed + ' 실패 · 콘솔에러 ' + results.errors.length + ' · 실제 Firebase 요청 ' + results.realFb.length + ' · 스크린샷 ' + results.shots.length + '장 ===');
  process.exit(failed || results.errors.length || results.realFb.length ? 1 : 0);
})().catch((e) => { console.error('브라우저 테스트 예외:', e); fs.writeFileSync(REPORT, JSON.stringify(Object.assign({ error: String((e && e.stack) || e) }, results), null, 2)); process.exit(1); });
