// 1225-98 브라우저 검증 — 동행부(TOGETHER): 하루 1회 자동 백업 · 30일 자동 정리 · 복원 UI
//  viewport: 390×844 (모바일) — 로컬 mock DB만 사용(실제 Firebase 요청 0)
//  시나리오:
//   ① 오너 가입(로그인) 직후 오늘 날짜 자동 백업이 조용히 1회 생성됨(색인 _daily_index + 스냅샷 _daily)
//   ② 데이터 시드 후 30일 초과 백업·기존 레코드 백업을 넣고 dailyCheck → 오늘 생성·30일 초과 삭제·30일 전 유지·기존 백업 불변·바이너리/계정 제외·PATCH 1건
//   ③ 관리 › 💾 백업·복원 › 💾 자동 백업 카드 (안내 문구·상태·목록 날짜/KB/건수·버튼 3종) · 스크린샷
//   ④ 「지금 백업」 → 오늘 스냅샷을 지금 내용으로 갱신
//   ⑤ 「⬇ JSON」 → 파일명 together-auto-backup-<YYYYMMDD>.json
//   ⑥ 「♻️ 복원」 → 인앱 확인 팝업 1회(취소/복원) · 취소 시 쓰기 0 · 복원 시 백업 내용으로 되돌림 + 단체사진 유지 + 계정 불변
//  스크린샷: auto_backup_1225_98_390.png · auto_backup_restore_confirm_1225_98_390.png
// usage: node test/browser_1225_98.js
const fs = require('fs');
const path = require('path');
const http = require('http');
const puppeteer = require('/workspace/uilab/node_modules/puppeteer');

const ROOT = path.join(__dirname, '..');
const OUT = path.join(__dirname, 'shots');
const REPORT = path.join(__dirname, 'auto_backup_1225_98_report.json');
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
  const dlDir = '/tmp/tg98dl'; try { fs.mkdirSync(dlDir, { recursive: true }); } catch (e) {}
  const { srv, port } = await serve(ROOT);
  const base = 'http://127.0.0.1:' + port + '/';
  process.env.LD_LIBRARY_PATH = '/workspace/.apt/root/usr/lib/x86_64-linux-gnu:/workspace/libdl/root/usr/lib/x86_64-linux-gnu';
  process.env.FONTCONFIG_PATH = process.env.FONTCONFIG_PATH || '/workspace/.apt/root/etc/fonts';
  const browser = await puppeteer.launch({ headless: 'new', executablePath: CHROME, protocolTimeout: 180000, args: ['--no-sandbox', '--disable-dev-shm-usage', '--disable-gpu', '--hide-scrollbars', '--font-render-hinting=none', '--no-zygote'] });
  try {
    const page = await browser.newPage();
    try {
      const client = await page.createCDPSession();
      await client.send('Page.setDownloadBehavior', { behavior: 'allow', downloadPath: dlDir });
    } catch (e) {}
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
    const wait = (fn, timeout, arg) => page.waitForFunction(fn, { timeout: timeout || 10000 }, arg);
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
      await sleep(80);
      await page.click(sel);
    };
    const overflow = async (label) => {
      const r = await page.evaluate(() => ({ sw: document.documentElement.scrollWidth, iw: window.innerWidth, bw: document.body.scrollWidth }));
      check(r.sw <= r.iw + 1 && r.bw <= r.iw + 1, label + ' 가로 넘침 없음 (' + r.sw + ' ≤ ' + r.iw + ')');
    };
    const clearToasts = () => page.evaluate(() => { const t = document.getElementById('toastRoot'); if (t) t.innerHTML = ''; });
    const modalInfo = () => page.evaluate(() => {
      const ok = document.getElementById('confirmOk'), ca = document.getElementById('confirmCancel');
      if (!ok) return null;
      return { title: (document.querySelector('.modal-head h3') || {}).textContent || '', ok: ok.textContent, cancel: ca ? ca.textContent : '', msg: (document.querySelector('.confirm-msg') || {}).textContent || '' };
    });

    console.log('\n=== 390px (390×844) ===');
    await page.goto(base, { waitUntil: 'domcontentloaded', timeout: 15000 });
    await page.waitForSelector('.gate-card', { timeout: 8000 });
    await sleep(200);

    /* ---------- 1) 오너 가입(로그인) 직후 하루 1회 자동 백업 ---------- */
    await page.click('.gate-tab:nth-child(2)'); await sleep(150);
    await setVal('#signupId', 'choe'); await setVal('#signupName', '최성영'); await setVal('#signupPw', '1234'); await setVal('#signupPw2', '1234');
    await page.click('#btnSignup');
    await page.waitForSelector('#appShell', { visible: true, timeout: 10000 });
    await wait(() => window.TG && TG.auth && TG.auth.me && TG.auth.me() && TG.auth.me().id === 'choe', 8000);
    await wait(() => !!(window.__db.together_edit_backups && window.__db.together_edit_backups._daily && window.__db.together_edit_backups._daily_index), 8000);
    await sleep(300);
    const TODAY = await page.evaluate(() => TG.today());
    const meta1 = await page.evaluate((today) => {
      const v = TG.VERSION, eb = window.__db.together_edit_backups || {};
      const idx = (eb._daily_index || {})[today] || null, snap = (eb._daily || {})[today] || null;
      return { v: v, idx: !!idx, snap: !!snap, keys: snap ? Object.keys(snap) : [], hasUsers: snap ? !!snap.data.together_users || snap.includedKeys.indexOf('together_users') >= 0 : null, by: idx ? idx.by : '' };
    }, TODAY);
    check(meta1.v === '1225-98', '앱 버전 1225-98 (' + meta1.v + ')');
    check(/^\d{4}-\d{2}-\d{2}$/.test(TODAY), '오늘 날짜(브라우저) = ' + TODAY);
    check(meta1.snap === true && meta1.idx === true, '① 오너 가입·로그인 직후 오늘(' + TODAY + ') 자동 백업이 조용히 생성됨 (_daily + _daily_index)');
    check(JSON.stringify(meta1.keys.sort()) === JSON.stringify(['appVersion', 'by', 'counts', 'createdAt', 'data', 'date', 'includedKeys', 'sizeBytes']), '① 스냅샷 저장 형태 확인 (' + meta1.keys.join(',') + ')');
    check(meta1.hasUsers === false, '① 스냅샷에 회원 계정(together_users) 없음');

    /* ---------- 2) 시드 + 30일 자동 정리 · 기존 백업 불변 · 하루 1회 중복 방지 ---------- */
    const seed = await page.evaluate(() => {
      const today = TG.today();
      const oldD = TG.addDays(today, -31), keepD = TG.addDays(today, -30);
      const owner = TG.auth.me().key;
      window.__db.together_members = {
        m98_a: { name: '박은혜', gender: 's', role: '자매총무', active: true, longAbsent: false, order: 1, district: '12구역', phone: '010-1111-0003', birth: '', note: '', duesType: 'worker' },
        m98_b: { name: '최성영', gender: 'b', role: '부서장', active: true, longAbsent: false, order: 2, district: '32구역', phone: '010-1111-0001', birth: '1996-03-04', note: '', duesType: 'worker' }
      };
      window.__db.together_attendance = { '2026-12-30': { wed: { m98_a: true, m98_b: 'late' } } };
      window.__db.together_fellowship = {
        f98: { date: '2026-12-30', title: '연말 교제', body: '본문 내용', photos: ['data:image/jpeg;base64,AAAA'], people: ['m98_a'] }
      };
      window.__db.together_events = { _types: [{ id: 'church', name: '교회', color: '#2563eb', bg: '#dbeafe' }], ev98: { title: '송구영신 예배', typeId: 'church', start: '2026-12-31' } };
      window.__db.together_accounting = { a98: { type: 'income', date: '2026-12-30', title: '감사헌금', amount: 10000 } };
      window.__db.together_mission_config = Object.assign({}, window.__db.together_mission_config || {}, { startDate: '2026-12-01' });
      window.__db.together_mission_piece = { P98: { userKey: owner, date: '2026-12-30', text: '묵상 98' } };
      window.__db.together_mission_thanks = { T98: { userKey: owner, date: '2026-12-30', title: '감사 98', text: '내용' } };
      window.__db.together_mission_mcheyne = {}; window.__db.together_mission_mcheyne[owner] = { '2026-12-31': { 0: true } };
      window.__db.together_meta = Object.assign({}, window.__db.together_meta || {}, { auto_test: { x: 1 } });
      /* 기존 레코드별 1칸 백업 + 오래된 자동 백업 2개(30일 초과 / 딱 30일 전) + 오늘 것 삭제 */
      const eb = window.__db.together_edit_backups;
      delete eb._daily[today]; delete eb._daily_index[today];
      eb.event = { ev_keep: { prev: { title: '기존 레코드 백업' }, savedBy: 'x', savedAt: 1 } };
      eb._daily[oldD] = { date: oldD, data: {} };
      eb._daily_index[oldD] = { date: oldD, sizeBytes: 500, createdAt: 1, by: 'x' };
      eb._daily[keepD] = { date: keepD, data: {} };
      eb._daily_index[keepD] = { date: keepD, sizeBytes: 500, createdAt: 2, by: 'x' };
      window.__saveMock();
      TG.autoBackup._doneDate = null; TG.autoBackup._running = null; TG.autoBackup._lastTryDate = null; TG.autoBackup._lastTryAt = 0; TG.autoBackup._index = null;
      return { today: today, oldD: oldD, keepD: keepD, owner: owner };
    });
    await page.evaluate(async () => { await TG.db.load(); });
    await sleep(250);
    const r2 = await page.evaluate(async () => {
      const before = window.__writes.length;
      const g = await TG.autoBackup.dailyCheck();
      const w = window.__writes.slice(before).map((x) => ({ m: x.m, p: x.p, keys: x.body ? Object.keys(x.body) : [], body: x.body || {} }));
      return { g: g, w: w };
    });
    await sleep(200);
    check(r2.g && r2.g.created === true && r2.g.date === seed.today, '② dailyCheck → 오늘(' + seed.today + ') 자동 백업 1회 생성');
    check(r2.w.length === 1 && r2.w[0].m === 'PATCH' && r2.w[0].p === 'together_edit_backups', '② 서버 쓰기는 평탄 multi-path PATCH 1건 (' + JSON.stringify(r2.w) + ')');
    check(r2.w[0].keys.indexOf('_daily/' + seed.today) >= 0 && r2.w[0].keys.indexOf('_daily_index/' + seed.today) >= 0 && r2.w[0].keys.indexOf('_daily/' + seed.oldD) >= 0 && r2.w[0].body['_daily/' + seed.oldD] === null, '② PATCH 키에 오늘 생성 + 30일 초과(' + seed.oldD + ') 삭제(null) 포함');
    const st2 = await page.evaluate((s) => {
      const eb = window.__db.together_edit_backups, d = eb._daily || {}, ix = eb._daily_index || {};
      const snap = d[s.today] || {};
      const json = JSON.stringify(snap.data || {});
      return {
        hasOld: !!d[s.oldD] || !!ix[s.oldD], hasKeep: !!d[s.keepD] && !!ix[s.keepD], hasToday: !!d[s.today] && !!ix[s.today],
        keepEvent: eb.event && eb.event.ev_keep, photosGone: json.indexOf('data:image') < 0 && snap.data.together_fellowship.f98.photos === undefined,
        bodyKept: snap.data.together_fellowship.f98.body === '본문 내용', noUsers: !snap.data.together_users && snap.includedKeys.indexOf('together_users') < 0,
        counts: snap.counts, idxNoData: ix[s.today] && ix[s.today].data === undefined,
        members: snap.data.together_members ? Object.keys(snap.data.together_members).length : 0
      };
    }, seed);
    check(st2.hasOld === false, '② 30일 초과(' + seed.oldD + ') 백업 자동 삭제 (스냅샷·색인 모두)');
    check(st2.hasKeep === true, '② 딱 30일 전(' + seed.keepD + ') 백업은 유지');
    check(st2.hasToday === true && st2.counts.together_members === 2 && st2.counts.together_fellowship === 1, '② 오늘 스냅샷 건수 — 부서원 2 · 교제록 1');
    check(JSON.stringify(st2.keepEvent) === JSON.stringify({ prev: { title: '기존 레코드 백업' }, savedBy: 'x', savedAt: 1 }), '② 기존 레코드별 백업(event/ev_keep) 불변');
    check(st2.photosGone === true && st2.bodyKept === true, '② data:image 단체사진은 빼고 교제록 텍스트는 보존');
    check(st2.noUsers === true && st2.idxNoData === true, '② 회원 계정 제외 · 색인은 data 뺀 메타만');
    const r2b = await page.evaluate(async () => {
      const before = window.__writes.length;
      const a = await TG.autoBackup.dailyCheck();
      TG.autoBackup._doneDate = null; TG.autoBackup._lastTryDate = null; TG.autoBackup._lastTryAt = 0; TG.autoBackup._index = null; /* 앱 다시 연 것처럼 */
      const b = await TG.autoBackup.dailyCheck();
      const w = window.__writes.slice(before).length;
      return { a: a.skipped, b: b.skipped, w: w };
    });
    await sleep(200);
    check(r2b.a === 'done' && r2b.b === 'exists' && r2b.w === 0, '② 같은 날 중복 방지 — 다시 호출/앱 재오픈에도 쓰기 0 (' + r2b.a + ' · ' + r2b.b + ' · 쓰기 ' + r2b.w + ')');

    /* ---------- 3) 관리 › 백업·복원 › 💾 자동 백업 카드 ---------- */
    await page.evaluate(() => { TG.app.go('admin'); TG.admin.setView('backup'); });
    await wait(() => !!document.getElementById('autoBackupCard') && !!document.getElementById('autoBkJson_' + TG.today()), 8000);
    await sleep(350);
    const card = await page.evaluate((today) => {
      const c = document.getElementById('autoBackupCard');
      return {
        text: c ? c.textContent : '',
        title: c ? (c.querySelector('.card-title') || {}).textContent : '',
        sub: c ? (c.querySelector('.card-sub') || {}).textContent : '',
        status: (document.getElementById('autoBkStatus') || {}).textContent || '',
        list: (document.getElementById('autoBkList') || {}).textContent || '',
        rows: Array.from(document.querySelectorAll('#autoBkList .auto-bk-row')).map((r) => r.getAttribute('data-date')),
        hasNow: !!document.getElementById('autoBkNowBtn'), hasJson: !!document.getElementById('autoBkJson_' + today), hasRestore: !!document.getElementById('autoBkRestore_' + today),
        todayBadge: (document.querySelector('#autoBkList .auto-bk-row[data-date="' + today + '"] .pill') || {}).textContent || ''
      };
    }, TODAY);
    check(card.title === '💾 자동 백업', '③ 관리 › 백업·복원에 「💾 자동 백업」 카드');
    check(card.sub.indexOf('텍스트 데이터(JSON)만 저장 · 최근 30일 자동 유지') >= 0, '③ 안내 문구 「텍스트 데이터(JSON)만 저장 · 최근 30일 자동 유지」');
    check(card.status.indexOf('오늘(' + TODAY + ') 자동 백업 있음') >= 0, '③ 상태 「' + card.status + '」');
    check(card.rows.length === 2 && card.rows[0] === TODAY && card.rows.indexOf(seed.keepD) >= 0, '③ 최근 백업 목록 — 날짜 내림차순 (' + card.rows.join(', ') + ')');
    check(card.list.indexOf('KB') >= 0 && card.list.indexOf('부서원 2') >= 0 && card.todayBadge === '오늘', '③ 목록에 용량 KB · 주요 건수 · 오늘 배지');
    check(card.hasNow && card.hasJson && card.hasRestore, '③ 「💾 지금 백업」 · 「⬇ JSON」 · 「♻️ 복원」 버튼');
    await clearToasts(); await sleep(100);
    await overflow('자동 백업 카드');
    await page.evaluate(() => {
      const c = document.getElementById('autoBackupCard'); if (!c) return;
      const tb = document.querySelector('.topbar'); const h = tb ? tb.getBoundingClientRect().height : 0;
      const y = c.getBoundingClientRect().top + window.scrollY - h - 10;
      try { window.scrollTo(0, Math.max(0, y)); } catch (e) { window.scrollTo({ top: Math.max(0, y), behavior: 'instant' }); }
    });
    await sleep(350);
    await page.screenshot({ path: path.join(OUT, 'auto_backup_1225_98_390.png') });
    results.shots.push('test/shots/auto_backup_1225_98_390.png');
    console.log('  📸 auto_backup_1225_98_390.png');

    /* ---------- 4) 「지금 백업」 ---------- */
    await clearToasts();
    await clickSel('#autoBkNowBtn');
    await wait((today) => { const eb = window.__db.together_edit_backups; return eb && eb._daily && eb._daily[today] && eb._daily[today].data.together_members && Object.keys(eb._daily[today].data.together_members).length === 2; }, 8000, TODAY);
    await sleep(400);
    const nowRes = await page.evaluate((today) => {
      const eb = window.__db.together_edit_backups;
      return { snap: eb._daily[today], toast: (document.getElementById('toastRoot') || {}).textContent || '', rows: document.querySelectorAll('#autoBkList .auto-bk-row').length, btnDisabled: document.getElementById('autoBkNowBtn').disabled };
    }, TODAY);
    check(nowRes.snap.data.together_members.m98_a.name === '박은혜' && nowRes.snap.appVersion === '1225-98' && nowRes.snap.date === TODAY, '④ 「지금 백업」 → 오늘 스냅샷을 지금 내용으로 저장');
    check(nowRes.toast.indexOf('자동 백업을 저장했습니다') >= 0 && nowRes.btnDisabled === false, '④ 저장 토스트 · 버튼 복구');
    check(nowRes.rows === 2, '④ 목록 갱신 유지 (2개)');

    /* ---------- 5) JSON 다운로드 ---------- */
    await clearToasts();
    await clickSel('#autoBkJson_' + TODAY);
    await wait(() => !!(TG.admin.lastAutoBackupDownload && TG.admin.lastAutoBackupDownload.name), 8000);
    await sleep(400);
    const dlName = 'together-auto-backup-' + TODAY.replace(/-/g, '') + '.json';
    const dlRes = await page.evaluate(() => ({ d: TG.admin.lastAutoBackupDownload, toast: (document.getElementById('toastRoot') || {}).textContent || '' }));
    check(dlRes.d && dlRes.d.name === dlName && dlRes.d.date === TODAY && dlRes.d.length > 100, '⑤ 「⬇ JSON」 → ' + dlName);
    let dlFile = false;
    try { dlFile = fs.readdirSync(dlDir).some((f) => f.indexOf(dlName.replace('.json', '')) >= 0); } catch (e) {}
    check(dlFile === true, '⑤ 다운로드 파일 저장 확인 (' + dlName + ')');

    /* ---------- 6) 복원 — 확인 팝업 1회 · 취소 시 유지 · 확인 시 복원 ---------- */
    await page.evaluate(async () => { await TG.db.patch('together_members/m98_a', { name: '임시이름' }); });
    await wait(() => window.__db.together_members.m98_a.name === '임시이름', 6000);
    await sleep(250);
    await clearToasts();
    const wBefore = await page.evaluate(() => window.__writes.length);
    await clickSel('#autoBkRestore_' + TODAY);
    await wait(() => !!document.getElementById('confirmOk'), 5000);
    await sleep(450);
    const mod = await modalInfo();
    check(mod && mod.ok === '복원' && mod.cancel === '취소' && mod.title === '♻️ 자동 백업 복원' && mod.msg.indexOf('되돌릴 수 없습니다') >= 0 && mod.msg.indexOf(TODAY) >= 0, '⑥ 「♻️ 복원」 → 인앱 확인 팝업 1회(취소/복원) · 경고 문구 (' + (mod ? mod.msg.slice(0, 46) : '') + '…)');
    const wModal = await page.evaluate(() => window.__writes.length);
    check(wModal === wBefore && await page.evaluate(() => window.__db.together_members.m98_a.name === '임시이름'), '⑥ 확인 팝업 동안 서버 쓰기 0건 · 데이터 유지');
    await overflow('복원 확인 팝업');
    await page.screenshot({ path: path.join(OUT, 'auto_backup_restore_confirm_1225_98_390.png') });
    results.shots.push('test/shots/auto_backup_restore_confirm_1225_98_390.png');
    console.log('  📸 auto_backup_restore_confirm_1225_98_390.png');
    /* 취소 → 유지 */
    await clickSel('#confirmCancel');
    await wait(() => !document.getElementById('confirmOk'), 4000);
    await sleep(250);
    const afterCancel = await page.evaluate(() => ({ name: window.__db.together_members.m98_a.name, w: window.__writes.length }));
    check(afterCancel.name === '임시이름' && afterCancel.w === wBefore, '⑥ 복원 「취소」 → 아무것도 바뀌지 않음 (쓰기 0)');
    /* 다시 → 복원 */
    await clearToasts();
    await clickSel('#autoBkRestore_' + TODAY);
    await wait(() => !!document.getElementById('confirmOk'), 5000);
    await clickSel('#confirmOk');
    await wait(() => window.__db.together_members.m98_a.name === '박은혜' && TG.admin.lastAutoBackupRestore && TG.admin.lastAutoBackupRestore.date === TG.today(), 10000);
    await sleep(450);
    const afterOk = await page.evaluate((today) => {
      const eb = window.__db.together_edit_backups;
      return {
        dbName: window.__db.together_members.m98_a.name, localName: TG.data.together_members.m98_a.name,
        photos: (TG.data.together_fellowship.f98 || {}).photos || [], dbPhotos: (window.__db.together_fellowship.f98 || {}).photos || [],
        toast: (document.getElementById('toastRoot') || {}).textContent || '',
        restore: TG.admin.lastAutoBackupRestore,
        backupKept: !!(eb._daily && eb._daily[today] && eb._daily_index && eb._daily_index[today]),
        ownerKept: !!(window.__db.together_users && Object.keys(window.__db.together_users).length === 1),
        modal: !!document.getElementById('confirmOk'),
        rows: document.querySelectorAll('#autoBkList .auto-bk-row').length
      };
    }, TODAY);
    check(afterOk.dbName === '박은혜' && afterOk.localName === '박은혜' && afterOk.modal === false, '⑥ 복원 「복원」 → 백업 시점 이름(박은혜)으로 서버·화면 복원');
    check(afterOk.toast.indexOf('자동 백업으로 복원했습니다') >= 0, '⑥ 복원 완료 토스트');
    check(afterOk.photos.length === 1 && afterOk.photos[0] === 'data:image/jpeg;base64,AAAA' && afterOk.dbPhotos.length === 1, '⑥ 복원 후에도 지금 기록의 교제록 단체사진은 유지');
    check(afterOk.backupKept === true && afterOk.ownerKept === true, '⑥ 복원이 자동 백업·회원 계정은 건드리지 않음');
    check(afterOk.restore && afterOk.restore.keys.length === 11 && afterOk.restore.keys.indexOf('together_users') < 0, '⑥ 복원 대상 = 함께 쓰는 데이터 11개 경로 (회원 계정 제외)');
    check(afterOk.rows === 2, '⑥ 복원 후 백업 목록 유지 (2개)');
    await overflow('복원 후 화면');

    /* ---------- 7) 콘솔 에러 0 · 실제 Firebase 요청 0 ---------- */
    await clearToasts(); await sleep(150);
    check(errs.length === 0, '콘솔 에러 0 (' + errs.join(' | ') + ')');
    results.errors.push(...errs);
    check(results.realFb.length === 0, '실제 Firebase 요청 0건 (' + results.realFb.length + ')');
    results.today = TODAY;
    await page.close();
  } finally {
    await browser.close(); srv.close();
  }
  const passed = results.checks.filter((c) => c.ok).length, failed = results.checks.filter((c) => !c.ok).length;
  results.summary = { passed, failed, total: results.checks.length };
  fs.writeFileSync(REPORT, JSON.stringify(results, null, 2));
  console.log('\n=== 1225-98 자동 백업 · 30일 자동 정리 브라우저 검증: ' + passed + ' 통과, ' + failed + ' 실패 · 콘솔에러 ' + results.errors.length + ' · 실제 Firebase 요청 ' + results.realFb.length + ' · 스크린샷 ' + results.shots.length + '장 ===');
  process.exit(failed || results.errors.length || results.realFb.length ? 1 : 0);
})().catch((e) => { console.error('브라우저 테스트 예외:', e); fs.writeFileSync(REPORT, JSON.stringify(Object.assign({ error: String((e && e.stack) || e) }, results), null, 2)); process.exit(1); });
