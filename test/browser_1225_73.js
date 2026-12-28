// 1225-73 브라우저 검증 — 동행부(TOGETHER): 수정하기 잠금·충돌 감지·저장 전 백업
//  viewport: 390×844 · 로컬 mock DB만 사용(Firebase 실제 DB 쓰기 0)
//  - 월간교제록: 읽기 전용 기본 → 다른 사용자(김민수) 잠금 시 수정하기 비활성 + 🔒 김민수님 수정 중
//               → 잠금 해제 후 수정하기 → textarea·fmNote 잠금 해제 → 취소 → 읽기 전용·잠금 해제
//  - 부서원 상세: 읽기 전용(메모 입력칸 없음) → 수정하기 → 한 창에서 정보+메모 편집·수정 완료/취소
//  - 교제록 카드: 다른 사용자 잠금 시 수정하기 비활성 + 🔒 김민수님 수정 중
//  - 가로 넘침 0 · 콘솔 에러 0 · 앱 버전 1225-73
//  - 스크린샷: edit_lock_monthly_1225_73_390.png · edit_lock_member_1225_73_390.png · edit_lock_fellowship_1225_73_390.png
// usage: node test/browser_1225_73.js
const fs = require('fs');
const path = require('path');
const http = require('http');
const puppeteer = require('/workspace/uilab/node_modules/puppeteer');

const ROOT = path.join(__dirname, '..');
const OUT = path.join(__dirname, 'shots');
const REPORT = path.join(__dirname, 'edit_lock_1225_73_report.json');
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
  window.__setLock = function (scope, id, val) {
    if (!db.together_edit_locks) db.together_edit_locks = {};
    if (!db.together_edit_locks[scope]) db.together_edit_locks[scope] = {};
    if (val == null) delete db.together_edit_locks[scope][id];
    else db.together_edit_locks[scope][id] = val;
  };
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
  const shot = async (name) => {
    try { await page.evaluate(() => { const t = document.getElementById('toastRoot'); if (t) t.innerHTML = ''; }); } catch (e) {}
    await sleep(280);
    const file = path.join(OUT, name);
    await page.screenshot({ path: file });
    results.shots.push(path.relative(ROOT, file));
    console.log('  📸 ' + name);
  };
  const overflow = async (label) => {
    const r = await page.evaluate(() => {
      const boxes = Array.from(document.querySelectorAll('.modal-box, .fp-panel, .fm-card, .card.fcard')).filter(el => el.offsetParent !== null);
      const bad = boxes.map(el => ({ cls: String(el.className), sw: el.scrollWidth, cw: el.clientWidth })).filter(x => x.sw > x.cw + 1);
      return { sw: document.documentElement.scrollWidth, iw: window.innerWidth, bw: document.body.scrollWidth, bad };
    });
    check(r.sw <= r.iw + 1 && r.bw <= r.iw + 1 && r.bad.length === 0, tag + ' ' + label + ' 가로 넘침 없음 (' + r.sw + ' ≤ ' + r.iw + (r.bad.length ? ' · 내부 ' + JSON.stringify(r.bad) : '') + ')');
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
  const refreshLockUi = async (rootSel) => {
    await page.evaluate(async (sel) => { const root = sel ? document.querySelector(sel) : document; await TG.editGuard.scan(root); }, rootSel || null);
    await sleep(160);
  };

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
  const ver = await page.evaluate(() => TG.VERSION);
  check(ver === '1225-73', tag + ' 앱 버전 1225-73 (' + ver + ')');
  const today = await page.evaluate(() => TG.today());
  const ym = today.slice(0, 7);
  results.today = today; results.ym = ym;

  /* ---------- 로컬 mock DB 시드 (실제 Firebase 쓰기 0) ---------- */
  const seed = await page.evaluate(async (ym) => {
    await TG.db.set('together_members/e2e_m', {
      name: '박예진', gender: 's', role: '부서원', phone: '010-1234-5678', birth: '1998-05-06',
      note: '기존 메모 · 차량지원 가능', userKey: '', active: true, longAbsent: false, longAbsentReason: '',
      order: 99, createdAt: 1, updatedAt: 100
    });
    await TG.db.set('together_fellowship/e2e_off', {
      type: 'officer', date: '2026-12-20', title: '동행부 임원교제', officerType: '동행부 임원교제', officerTypeId: 'dept_off',
      people: ['박예진s'], place: '청소년부실', body: '기존 교제 본문 · 함께 나눈 은혜', createdAt: 1, updatedAt: 300
    });
    await TG.db.set('together_meta/monthly_fellowship/' + ym, {
      prevDept: '- 12/20 (일) 기존 부서교제', prevVisit: '', curDept: '- 12/27 (일) 송년 교제',
      curVisit: '', curOfficer: '', notes: '기존 특이사항', updatedAt: 100, updatedBy: '최성영'
    });
    await TG.db.load();
    return { member: !!TG.data.together_members.e2e_m, fellowship: !!TG.data.together_fellowship.e2e_off, monthly: !!((TG.data.together_meta || {}).monthly_fellowship || {})[ym] };
  }, ym);
  await sleep(200);
  check(seed.member && seed.fellowship && seed.monthly, tag + ' mock DB 시드 완료 (부서원·교제록·월간교제록)');

  /* ================= 1) 월간교제록: 읽기 전용 기본 · 잠금 · 수정하기/취소 ================= */
  console.log('\n-- 월간교제록 --');
  await page.click('.bnav-btn[data-tab="fellowship"]');
  await sleep(200);
  await page.evaluate((ym) => { TG.ui.fellowshipType = 'monthly'; TG.fellowship.setMonthlyYm(ym); TG.fellowship.render(document.getElementById('app')); }, ym);
  await page.waitForSelector('#fmCard', { visible: true, timeout: 6000 });
  await sleep(250);
  const mRo = await page.evaluate(() => ({
    editBtn: !!document.getElementById('fmEditBtn'),
    editTxt: (document.getElementById('fmEditBtn') || {}).textContent || '',
    editDis: !!(document.getElementById('fmEditBtn') && document.getElementById('fmEditBtn').disabled),
    saveBtn: !!document.getElementById('fmSave'),
    dis: Array.from(document.querySelectorAll('.fm-ta')).every(el => el.disabled),
    noteDis: Array.from(document.querySelectorAll('.fm-note-in')).every(el => el.disabled),
    noteCount: document.querySelectorAll('.fm-note-in').length
  }));
  check(mRo.editBtn && mRo.editTxt === '수정하기' && !mRo.editDis && !mRo.saveBtn, tag + ' 월간교제록 기본 — 수정하기 버튼 · 저장/수정 완료 버튼 없음');
  check(mRo.dis && mRo.noteDis && mRo.noteCount >= 1, tag + ' 월간교제록 기본 읽기 전용 — textarea·fmNote 모두 비활성 (' + mRo.noteCount + '줄)');
  await overflow('월간교제록 기본 읽기 전용');

  /* 다른 사용자(김민수) 잠금 → 수정하기 비활성 + 문구 */
  await page.evaluate((ym) => { window.__setLock('monthly', ym, { by: '김민수', byKey: 'u_other_e2e', at: Date.now() }); }, ym);
  await refreshLockUi('#app');
  const mLock = await page.evaluate(() => { const b = document.getElementById('fmEditBtn'); return { dis: !!(b && b.disabled), txt: (b || {}).textContent || '' }; });
  check(mLock.dis && mLock.txt === '🔒 김민수님 수정 중', tag + ' 월간교제록 다른 사용자 잠금 → 수정하기 비활성 + 🔒 김민수님 수정 중');
  await overflow('월간교제록 잠금 상태');
  await shot('edit_lock_monthly_1225_73_390.png');

  /* 잠금 해제 → 수정하기 → 잠금 해제 확인 → 취소 */
  await page.evaluate((ym) => { window.__setLock('monthly', ym, null); }, ym);
  await refreshLockUi('#app');
  const mFree = await page.evaluate(() => { const b = document.getElementById('fmEditBtn'); return { dis: !!(b && b.disabled), txt: (b || {}).textContent || '' }; });
  check(!mFree.dis && mFree.txt === '수정하기', tag + ' 월간교제록 잠금 해제 후 수정하기 활성');
  await page.click('#fmEditBtn');
  await wait(() => !!document.getElementById('fmSave') && document.getElementById('fmSave').textContent === '수정 완료' && document.getElementById('fmPrevDept') && document.getElementById('fmPrevDept').disabled === false, null, 6000);
  await sleep(250);
  const mEdit = await page.evaluate(() => ({
    saveTxt: (document.getElementById('fmSave') || {}).textContent || '',
    cancelTxt: (document.getElementById('fmCancel') || {}).textContent || '',
    allTa: Array.from(document.querySelectorAll('.fm-ta')).every(el => !el.disabled),
    allNotes: Array.from(document.querySelectorAll('.fm-note-in')).every(el => !el.disabled),
    lockBy: ((TG.editGuard.getAllLocks ? window.__getPath('together_edit_locks/monthly/' + TG.fellowship.monthlyYmGet()) : null) || {}).by || ''
  }));
  check(mEdit.saveTxt === '수정 완료' && mEdit.cancelTxt === '취소' && mEdit.allTa && mEdit.allNotes, tag + ' 월간교제록 수정하기 → 모든 textarea·fmNote 활성 + 수정 완료/취소');
  check(mEdit.lockBy === '최성영', tag + ' 월간교제록 수정하기 → 잠금 {by: 최성영} 저장 (' + mEdit.lockBy + ')');
  await overflow('월간교제록 수정 모드');
  await page.click('#fmCancel');
  await wait(() => !!document.getElementById('fmEditBtn') && document.getElementById('fmPrevDept') && document.getElementById('fmPrevDept').disabled === true, null, 6000);
  await sleep(250);
  const mCancel = await page.evaluate((ym) => ({
    editShown: !!document.getElementById('fmEditBtn'),
    saveGone: !document.getElementById('fmSave'),
    allTaDis: Array.from(document.querySelectorAll('.fm-ta')).every(el => el.disabled),
    allNotesDis: Array.from(document.querySelectorAll('.fm-note-in')).every(el => el.disabled),
    lock: window.__getPath('together_edit_locks/monthly/' + ym),
    val: document.getElementById('fmPrevDept').value
  }), ym);
  check(mCancel.editShown && mCancel.saveGone && mCancel.allTaDis && mCancel.allNotesDis, tag + ' 월간교제록 취소 → 다시 읽기 전용(수정하기 표시)');
  check(mCancel.lock == null, tag + ' 월간교제록 취소 → 잠금 해제');
  check(mCancel.val === '- 12/20 (일) 기존 부서교제', tag + ' 월간교제록 취소 → 수정 전 값 유지 (' + mCancel.val + ')');

  /* ================= 2) 부서원 상세: 읽기 전용 → 수정하기 → 수정 완료/취소 ================= */
  console.log('\n-- 부서원 상세 --');
  await page.click('.bnav-btn[data-tab="meeting"]');
  await page.waitForSelector('#attName_e2e_m', { visible: true, timeout: 8000 });
  await sleep(200);
  await page.click('#attName_e2e_m');
  await page.waitForSelector('#memberNoteModal', { visible: true, timeout: 6000 });
  await sleep(250);
  const memRo = await page.evaluate(() => ({
    modal: !!document.getElementById('memberNoteModal'),
    editableMemo: !!document.getElementById('memberNoteInput'),
    memo: (document.getElementById('memberNoteReadonly') || {}).textContent || '',
    editBtn: !!document.getElementById('memberNoteEditBtn'),
    editTxt: (document.getElementById('memberNoteEditBtn') || {}).textContent || '',
    summary: (document.getElementById('memberSummary') || {}).textContent || '',
    contact: !!document.querySelector('#memberNoteContact a[href="tel:01012345678"]')
  }));
  check(memRo.modal && !memRo.editableMemo, tag + ' 부서원 상세 기본 읽기 전용 — memberNoteInput 없음');
  check(memRo.memo.indexOf('기존 메모') >= 0 && memRo.summary.indexOf('박예진s') >= 0 && memRo.contact, tag + ' 부서원 상세 — 프로필·메모 표시');
  check(memRo.editBtn && memRo.editTxt === '수정하기', tag + ' 부서원 상세 수정하기 버튼 표시');
  await overflow('부서원 상세 읽기 전용');
  await shot('edit_lock_member_1225_73_390.png');

  /* 부서원 상세 잠금 표시도 확인 후 해제 */
  await page.evaluate(() => { window.__setLock('member', 'e2e_m', { by: '김민수', byKey: 'u_other_e2e', at: Date.now() }); });
  await refreshLockUi('#modalRoot');
  let memLock = await page.evaluate(() => { const b = document.getElementById('memberNoteEditBtn'); return { dis: !!(b && b.disabled), txt: (b || {}).textContent || '' }; });
  check(memLock.dis && memLock.txt === '🔒 김민수님 수정 중', tag + ' 부서원 상세 다른 사용자 잠금 → 수정하기 비활성 표시');
  await page.evaluate(() => { window.__setLock('member', 'e2e_m', null); });
  await refreshLockUi('#modalRoot');
  await page.click('#memberNoteEditBtn');
  await wait(() => !!document.getElementById('mfName') && !!document.getElementById('mfNote') && document.getElementById('mfSaveBtn') && document.getElementById('mfSaveBtn').textContent === '수정 완료' && !document.getElementById('mfNote').disabled, null, 6000);
  await sleep(250);
  const memEdit = await page.evaluate(() => ({
    name: (document.getElementById('mfName') || {}).value || '',
    phone: (document.getElementById('mfPhone') || {}).value || '',
    note: (document.getElementById('mfNote') || {}).value || '',
    saveTxt: (document.getElementById('mfSaveBtn') || {}).textContent || '',
    cancel: !!document.getElementById('mfCancelBtn'),
    lockBy: (window.__getPath('together_edit_locks/member/e2e_m') || {}).by || ''
  }));
  check(memEdit.name === '박예진' && memEdit.phone === '010-1234-5678' && memEdit.note.indexOf('기존 메모') >= 0, tag + ' 부서원 수정하기 → 한 창에서 프로필+메모 값 불러오기');
  check(memEdit.saveTxt === '수정 완료' && memEdit.cancel, tag + ' 부서원 수정 모드 — 수정 완료/취소 버튼');
  check(memEdit.lockBy === '최성영', tag + ' 부서원 수정하기 → 잠금 {by: 최성영} 저장');
  await overflow('부서원 수정 모드');
  await page.click('#mfCancelBtn');
  await page.waitForSelector('#memberNoteModal', { visible: true, timeout: 6000 });
  await sleep(250);
  const memAfterCancel = await page.evaluate(() => ({
    editableMemo: !!document.getElementById('memberNoteInput'),
    lock: window.__getPath('together_edit_locks/member/e2e_m'),
    memo: (document.getElementById('memberNoteReadonly') || {}).textContent || ''
  }));
  check(!memAfterCancel.editableMemo && memAfterCancel.lock == null && memAfterCancel.memo.indexOf('기존 메모') >= 0, tag + ' 부서원 취소 → 읽기 전용 복귀·원래 메모 유지·잠금 해제');
  await page.click('#memberNoteCloseBtn');
  await sleep(250);

  /* ================= 3) 교제록 카드: 다른 사용자 잠금 → 수정하기 비활성 ================= */
  console.log('\n-- 교제록 --');
  await page.click('.bnav-btn[data-tab="fellowship"]');
  await sleep(200);
  await page.click('.f-seg .seg-btn[data-ft="officer"]');
  await page.waitForSelector('#fList_officer .fcard[data-id="e2e_off"]', { timeout: 6000 });
  await sleep(200);
  await page.click('#fList_officer .fcard[data-id="e2e_off"] .fcard-sum');
  await sleep(200);
  const fView = await page.evaluate(() => ({
    body: (document.querySelector('#fList_officer .fcard[data-id="e2e_off"] .fcard-body') || {}).textContent || '',
    edit: !!document.getElementById('fEdit_e2e_off')
  }));
  check(fView.edit && fView.body.indexOf('기존 교제 본문') >= 0, tag + ' 교제록 카드 읽기 전용 본문 표시 + 수정하기 버튼');
  await page.evaluate(() => { window.__setLock('fellowship', 'e2e_off', { by: '김민수', byKey: 'u_other_e2e', at: Date.now() }); });
  await refreshLockUi('#app');
  const fLock = await page.evaluate(() => {
    const b = document.getElementById('fEdit_e2e_off');
    return { dis: !!(b && b.disabled), txt: (b || {}).textContent || '', modal: !!document.querySelector('#modalRoot .modal-box') };
  });
  check(fLock.dis && fLock.txt === '🔒 김민수님 수정 중', tag + ' 교제록 다른 사용자 잠금 → 수정하기 비활성 + 🔒 김민수님 수정 중');
  check(!fLock.modal, tag + ' 교제록 잠금 중 편집 모달 열리지 않음');
  await page.evaluate(() => { const b = document.getElementById('fEdit_e2e_off'); if (b && b.scrollIntoView) b.scrollIntoView({ block: 'center' }); });
  await sleep(200);
  await overflow('교제록 잠금 상태');
  await shot('edit_lock_fellowship_1225_73_390.png');

  /* 잠금 해제 후 수정하기 버튼 복귀 확인 */
  await page.evaluate(() => { window.__setLock('fellowship', 'e2e_off', null); });
  await refreshLockUi('#app');
  const fFree = await page.evaluate(() => { const b = document.getElementById('fEdit_e2e_off'); return { dis: !!(b && b.disabled), txt: (b || {}).textContent || '' }; });
  check(!fFree.dis && fFree.txt === '수정하기', tag + ' 교제록 잠금 해제 후 수정하기 복귀');

  /* ---------- 최종: 콘솔 에러 0 ---------- */
  check(errs.length === 0, tag + ' 콘솔 에러 0' + (errs.length ? ' — ' + errs.slice(0, 3).join(' | ') : ''));
  results.errors = errs;
  await page.close();
}

(async () => {
  if (!fs.existsSync(OUT)) fs.mkdirSync(OUT, { recursive: true });
  if (!fs.existsSync(CHROME)) { console.error('chrome not found: ' + CHROME); process.exit(1); }
  process.env.LD_LIBRARY_PATH = '/workspace/.apt/root/usr/lib/x86_64-linux-gnu:/workspace/libdl/root/usr/lib/x86_64-linux-gnu';
  const { srv, port } = await serve(ROOT);
  const base = 'http://127.0.0.1:' + port + '/';
  const browser = await puppeteer.launch({ executablePath: CHROME, headless: true, args: ['--no-sandbox', '--disable-setuid-sandbox', '--disable-dev-shm-usage'] });
  try {
    await run(browser, base);
  } catch (e) {
    results.errors.push('fatal: ' + String((e && e.stack) || e));
    console.error('E2E fatal:', e);
  } finally {
    try { await browser.close(); } catch (e) {}
    try { srv.close(); } catch (e) {}
  }
  const pass = results.checks.filter(c => c.ok).length, fail = results.checks.length - pass;
  results.pass = pass; results.fail = fail;
  fs.writeFileSync(REPORT, JSON.stringify(results, null, 2));
  console.log('\n=== E2E 결과: ' + pass + ' 통과, ' + fail + ' 실패 ===');
  if (results.errors.length) console.log('오류:', results.errors.slice(0, 5));
  process.exit(fail || results.errors.length ? 1 : 0);
})();
