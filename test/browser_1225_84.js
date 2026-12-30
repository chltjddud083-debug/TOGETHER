// 1225-84 브라우저 검증 — 동행부(TOGETHER): ＋ 정산 입력 상단 입금 계좌 표시·복사 · 미션 설정에서 정산 계좌 변경
//  viewport: 390×844 (+360 가로 넘침 점검) · 로컬 mock DB만 사용(Firebase 실제 DB 쓰기 0)
//  - 내 미션 → ＋ 정산 입력 모달 맨 위 계좌 박스(카카오뱅크 79797600111 하이픈 없이) · 복사 버튼
//  - 복사 클릭 → clipboard.writeText 캡처 값 = 79797600111 · 토스트 · 버튼 「복사됨 ✓」
//  - clipboard 거부 시 textarea + execCommand('copy') 폴백 → 같은 토스트
//  - 미션 설정 탭 💳 정산 입금 계좌 카드 → 국민은행 / 123456789012 저장 → settleAccount 하위 경로만 단독 PUT · 다른 config 필드 불변
//  - ＋ 정산 입력 다시 열면 바뀐 계좌 표시 · 복사도 바뀐 계좌번호
//  - 콘솔 에러 0 · 가로 넘침 0 · 앱 버전 1225-84
//  - 스크린샷: fine_settle_bank_1225_84_390.png · mission_settle_account_cfg_1225_84_390.png (+ 보조 3장)
// usage: node test/browser_1225_84.js
const fs = require('fs');
const path = require('path');
const http = require('http');
const puppeteer = require('/workspace/uilab/node_modules/puppeteer');

const ROOT = path.join(__dirname, '..');
const OUT = path.join(__dirname, 'shots');
const REPORT = path.join(__dirname, 'fine_settle_account_1225_84_report.json');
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

/* mock DB — localStorage에 유지 */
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

const results = { checks: [], errors: [], shots: [] };
function check(ok, msg) { results.checks.push({ ok: !!ok, msg }); console.log('  ' + (ok ? '✓' : '✗') + ' ' + msg); }

async function run(browser, base) {
  const tag = '390';
  const page = await browser.newPage();
  const errs = [];
  page.on('console', (m) => { if (m.type() === 'error') errs.push('console: ' + m.text().slice(0, 300)); });
  page.on('pageerror', (e) => errs.push('pageerror: ' + String((e && e.message) || e).slice(0, 300)));
  await page.setViewport({ width: 390, height: 844, deviceScaleFactor: 2 });
  await page.evaluateOnNewDocument(stubPage);
  await page.setRequestInterception(true);
  page.on('request', (req) => { const u = req.url(); if (/^http:\/\/127\.0\.0\.1/.test(u) || /^data:/.test(u) || /^blob:/.test(u)) req.continue().catch(() => {}); else req.abort().catch(() => {}); });

  const setVal = async (sel, val) => {
    await page.waitForSelector(sel, { timeout: 6000 });
    await page.$eval(sel, (el, v) => {
      const proto = el.tagName === 'TEXTAREA' ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
      const setter = Object.getOwnPropertyDescriptor(proto, 'value').set;
      setter.call(el, v);
      el.dispatchEvent(new Event('input', { bubbles: true }));
      el.dispatchEvent(new Event('change', { bubbles: true }));
    }, val);
  };
  const overflow = async (label) => {
    const r = await page.evaluate(() => ({ sw: document.documentElement.scrollWidth, iw: window.innerWidth, bw: document.body.scrollWidth }));
    check(r.sw <= r.iw + 1 && r.bw <= r.iw + 1, tag + ' ' + label + ' 가로 넘침 없음 (' + r.sw + ' ≤ ' + r.iw + ')');
  };
  const shot = async (name) => {
    await sleep(250);
    const file = path.join(OUT, name);
    await page.screenshot({ path: file });
    results.shots.push(path.relative(ROOT, file));
    console.log('  📸 ' + name);
  };
  const modalState = () => page.evaluate(() => {
    const g = (id) => document.getElementById(id);
    const modal = g('fineSettleModal'), box = g('fineBankBox'), btn = g('fineSettleCopyBtn');
    const r = box ? box.getBoundingClientRect() : null;
    return {
      modal: !!modal,
      boxFirst: !!(modal && box && modal.firstElementChild === box),
      boxBeforeSub: !!(modal && modal.innerHTML.indexOf('fineBankBox') >= 0 && modal.innerHTML.indexOf('fineBankBox') < modal.innerHTML.indexOf('card-sub')),
      boxText: box ? box.textContent.replace(/\s+/g, ' ').trim() : '',
      bank: g('fineBankName') ? g('fineBankName').textContent : '',
      number: g('fineBankNumber') ? g('fineBankNumber').textContent : '',
      btnText: btn ? btn.textContent : '', btnType: btn ? btn.getAttribute('type') : '',
      btnCopied: !!(btn && btn.classList.contains('copied')),
      boxH: r ? Math.round(r.height) : 0, boxW: r ? Math.round(r.width) : 0,
      modalW: modal ? Math.round(modal.getBoundingClientRect().width) : 0,
      hasAmount: !!g('fineSettleAmount'), hasDate: !!g('fineSettleDate'), hasSave: !!g('fineSettleSaveBtn'),
      toast: (g('toastRoot') || {}).textContent || ''
    };
  });
  const clickCopy = async () => { await page.click('#fineSettleCopyBtn'); await sleep(220); };
  const clearToast = async () => { await page.evaluate(() => { const t = document.getElementById('toastRoot'); if (t) t.innerHTML = ''; }); };
  const scrollToEl = async (sel) => { await page.evaluate((s) => { const el = document.querySelector(s); if (el && el.scrollIntoView) el.scrollIntoView({ block: 'center' }); }, sel); await sleep(250); };

  console.log('\n=== ' + tag + 'px ===');
  await page.goto(base, { waitUntil: 'domcontentloaded', timeout: 15000 });
  await page.waitForSelector('.gate-card', { timeout: 8000 });
  await sleep(200);

  /* ---------- 0) 오너 가입 · 버전 ---------- */
  await page.click('.gate-tab:nth-child(2)'); await sleep(150);
  await setVal('#signupId', 'choe'); await setVal('#signupName', '최성영'); await setVal('#signupPw', '1234'); await setVal('#signupPw2', '1234');
  await page.click('#btnSignup');
  await page.waitForSelector('#appShell', { visible: true, timeout: 10000 });
  await page.waitForFunction(() => window.TG && TG.app && TG.auth && TG.auth.me && TG.auth.me() && TG.auth.me().id === 'choe', { timeout: 8000 });
  await sleep(350);
  const ver = await page.evaluate(() => TG.VERSION);
  check(ver === '1225-84', tag + ' 앱 버전 1225-84 (' + ver + ')');
  const cfgBefore = await page.evaluate(() => window.__getPath('together_mission_config'));
  check(!cfgBefore || !cfgBefore.settleAccount, tag + ' 초기 mock DB에 settleAccount 없음(기본값만 표시 — 배포 시 쓰기 0)');

  /* ---------- 1) 내 미션 → ＋ 정산 입력 → 맨 위 계좌 박스 ---------- */
  console.log('\n=== 1) 내 미션 → ＋ 정산 입력 모달 맨 위 계좌 박스 ===');
  await page.click('.bnav-btn[data-tab="mission"]');
  await page.waitForSelector('#myFineSettleBtn', { timeout: 8000 });
  await sleep(250);
  await page.click('#myFineSettleBtn');
  await page.waitForSelector('#fineSettleModal', { timeout: 6000 });
  await sleep(250);
  let st = await modalState();
  check(st.modal === true, tag + ' ＋ 정산 입력 → #fineSettleModal 열림');
  check(st.boxFirst && st.boxBeforeSub, tag + ' 계좌 박스가 모달 맨 위(첫 요소 · card-sub 위)');
  check(st.bank === '카카오뱅크' && st.number === '79797600111', tag + ' 기본 계좌 표시 = 카카오뱅크 79797600111 (' + st.bank + ' / ' + st.number + ')');
  check(st.boxText.indexOf('카카오뱅크') >= 0 && st.boxText.indexOf('79797600111') >= 0 && st.number.indexOf('-') < 0, tag + ' 계좌 박스 글자에 카카오뱅크·79797600111 (하이픈 없음)');
  check(st.btnText === '복사' && st.btnType === 'button', tag + ' 복사 버튼(type=button · 「복사」)');
  check(st.hasAmount && st.hasDate && st.hasSave, tag + ' 기존 정산 입력 필드(금액·날짜·저장) 유지');
  check(st.boxH > 0 && st.boxH <= 64 && st.boxW <= st.modalW, tag + ' 계좌 박스 1줄 컴팩트 (높이 ' + st.boxH + 'px · 너비 ' + st.boxW + ' ≤ ' + st.modalW + ')');
  await overflow('정산 입력 모달(계좌 박스)');
  await clearToast();
  await shot('fine_settle_bank_1225_84_390.png');

  /* ---------- 2) 복사 → clipboard.writeText · 토스트 · 복사됨 ✓ ---------- */
  console.log('\n=== 2) 복사 버튼 — clipboard.writeText ===');
  await page.evaluate(() => {
    window.__copiedLog = [];
    window.__toastClear = () => { const t = document.getElementById('toastRoot'); if (t) t.innerHTML = ''; };
    window.__toastClear();
    try { Object.defineProperty(navigator, 'clipboard', { value: { writeText: (t) => { window.__copiedLog.push(t); return Promise.resolve(); } }, configurable: true }); } catch (e) {}
  });
  const w0 = await page.evaluate(() => window.__writes.length);
  await clickCopy();
  await page.waitForFunction(() => window.__copiedLog && window.__copiedLog.length >= 1, { timeout: 4000 }).catch(() => {});
  await sleep(200);
  const c1 = await page.evaluate(() => window.__copiedLog.slice());
  st = await modalState();
  check(c1.length === 1 && c1[0] === '79797600111', tag + ' 복사 → 클립보드에 79797600111 (' + JSON.stringify(c1) + ')');
  check(st.toast.indexOf('계좌번호를 복사했습니다 (79797600111)') >= 0, tag + ' 토스트 = 계좌번호를 복사했습니다 (79797600111) («' + st.toast + '»)');
  check(st.btnText === '복사됨 ✓' && st.btnCopied, tag + ' 버튼 「복사됨 ✓」 피드백 (' + st.btnText + ')');
  const wCopy = await page.evaluate((n) => window.__writes.slice(n).map((x) => x.m + ' ' + x.p), w0);
  check(wCopy.length === 0, tag + ' 복사는 DB 쓰기 0건 (' + wCopy.join(', ') + ')');
  await shot('fine_settle_bank_copied_1225_84_390.png');

  /* ---------- 3) 폴백: writeText 거부 → 숨은 textarea + execCommand('copy') ---------- */
  console.log('\n=== 3) 복사 폴백 — execCommand(copy) ===');
  await page.waitForFunction(() => { const b = document.getElementById('fineSettleCopyBtn'); return b && b.textContent === '복사'; }, { timeout: 4000 }).catch(() => {});
  await page.evaluate(() => {
    window.__toastClear();
    window.__execLog = [];
    window.__origExec = document.execCommand;
    document.execCommand = function (cmd) {
      const ae = document.activeElement;
      window.__execLog.push({ cmd: cmd, val: (ae && ae.value) || '', tag: ae ? ae.tagName : '' });
      return true;
    };
    try { Object.defineProperty(navigator, 'clipboard', { value: { writeText: () => Promise.reject(new Error('denied')) }, configurable: true }); } catch (e) {}
  });
  await clickCopy();
  await sleep(300);
  const ex = await page.evaluate(() => ({ log: window.__execLog.slice(), textareas: document.querySelectorAll('body textarea').length }));
  st = await modalState();
  check(ex.log.length === 1 && ex.log[0].cmd === 'copy' && ex.log[0].val === '79797600111' && ex.log[0].tag === 'TEXTAREA', tag + ' clipboard 거부 → textarea(79797600111) + execCommand(copy) ( ' + JSON.stringify(ex.log) + ')');
  check(st.toast.indexOf('계좌번호를 복사했습니다 (79797600111)') >= 0, tag + ' 폴백 성공 토스트 동일 («' + st.toast + '»)');
  check(st.btnText === '복사됨 ✓' && st.btnCopied, tag + ' 폴백 성공 후 버튼 「복사됨 ✓」');
  check(ex.textareas === 0, tag + ' 폴백 textarea 복사 후 제거 (' + ex.textareas + ')');
  await page.evaluate(() => { document.execCommand = window.__origExec; delete window.__origExec; });

  /* ---------- 4) 미션 설정 탭 — 💳 정산 입금 계좌 카드 ---------- */
  console.log('\n=== 4) 미션 설정 → 💳 정산 입금 계좌 카드 ===');
  await page.evaluate(() => { TG.closeModal(); });
  await sleep(250);
  await page.click('.m-seg .seg-btn[data-view="config"]');
  await page.waitForSelector('#settleAccountCard', { timeout: 6000 });
  await sleep(300);
  const cfg = await page.evaluate(() => {
    const g = (id) => document.getElementById(id);
    const card = g('settleAccountCard');
    return {
      card: !!card, text: card ? card.textContent.replace(/\s+/g, ' ').trim() : '',
      bank: g('settleBankInput') ? g('settleBankInput').value : null,
      number: g('settleNumberInput') ? g('settleNumberInput').value : null,
      bankPh: g('settleBankInput') ? g('settleBankInput').getAttribute('placeholder') : null,
      numPh: g('settleNumberInput') ? g('settleNumberInput').getAttribute('placeholder') : null,
      saveBtn: !!g('settleAccountSaveBtn'),
      cfgSave: !!g('cfgSaveBtn'),
      cardInForm: !!(card && card.querySelector('#cfgSaveBtn'))
    };
  });
  check(cfg.card === true && cfg.saveBtn === true && cfg.cfgSave === true, tag + ' 미션 설정에 💳 정산 입금 계좌 카드 + 저장 버튼(규칙 저장 버튼과 별도)');
  check(cfg.cardInForm === false, tag + ' 정산 계좌 카드는 미션 규칙 저장 버튼과 분리된 별도 카드');
  check(cfg.text.indexOf('정산 시 모든 참여자에게 보이는 입금 계좌') >= 0, tag + ' 안내 문구 — 정산 시 모든 참여자에게 보이는 입금 계좌');
  check(cfg.bank === '카카오뱅크' && cfg.number === '79797600111', tag + ' 기본값이 입력칸에 표시 (' + cfg.bank + ' / ' + cfg.number + ')');
  check(cfg.bankPh === '카카오뱅크' && cfg.numPh === '79797600111', tag + ' placeholder 카카오뱅크 / 79797600111');
  await overflow('미션 설정 — 정산 입금 계좌 카드');
  await clearToast();
  await scrollToEl('#settleAccountCard');
  await shot('mission_settle_account_cfg_1225_84_390.png');

  /* ---------- 5) 계좌 수정 → 저장 → settleAccount 하위 경로만 단독 PUT · 다른 config 불변 ---------- */
  console.log('\n=== 5) 계좌 수정 저장 ===');
  const w1 = await page.evaluate(() => window.__writes.length);
  const rawBefore = await page.evaluate(() => window.__getPath('together_mission_config'));
  await clearToast();
  await setVal('#settleBankInput', '국민은행');
  await setVal('#settleNumberInput', '123456789012');
  await page.click('#settleAccountSaveBtn');
  await page.waitForFunction(() => { const t = document.getElementById('toastRoot'); return t && t.textContent.indexOf('정산 입금 계좌가 저장되었습니다') >= 0; }, { timeout: 5000 });
  await sleep(350);
  const after = await page.evaluate((n) => ({
    writes: window.__writes.slice(n).map((x) => ({ m: x.m, p: x.p, body: x.body })),
    acct: window.__getPath('together_mission_config/settleAccount'),
    whole: window.__getPath('together_mission_config'),
    toast: document.getElementById('toastRoot').textContent,
    bank: document.getElementById('settleBankInput') ? document.getElementById('settleBankInput').value : null,
    number: document.getElementById('settleNumberInput') ? document.getElementById('settleNumberInput').value : null
  }), w1);
  const puts = after.writes.filter((x) => x.m !== 'OPTIONS');
  check(puts.length === 1 && puts[0].m === 'PUT' && puts[0].p === 'together_mission_config/settleAccount', tag + ' settleAccount 하위 경로만 단독 PUT 1회 (' + puts.map((x) => x.m + ' ' + x.p).join(', ') + ')');
  check(!!after.acct && after.acct.bank === '국민은행' && after.acct.number === '123456789012' && typeof after.acct.updatedAt === 'number', tag + ' 저장값 = { bank: 국민은행, number: 123456789012, updatedAt: number }');
  check(JSON.stringify(Object.keys(after.acct)) === JSON.stringify(['bank', 'number', 'updatedAt']), tag + ' settleAccount 키 = bank·number·updatedAt (' + Object.keys(after.acct).join(',') + ')');
  const wholeMinus = Object.assign({}, after.whole); delete wholeMinus.settleAccount;
  const beforeMinus = Object.assign({}, rawBefore); delete beforeMinus.settleAccount;
  check(JSON.stringify(wholeMinus) === JSON.stringify(beforeMinus), tag + ' 규칙·참여자·벌금·정산 기록 등 다른 config 필드 불변');
  check(after.toast.indexOf('정산 입금 계좌가 저장되었습니다') >= 0, tag + ' 저장 토스트 표시');
  check(after.bank === '국민은행' && after.number === '123456789012', tag + ' 저장 후 화면 입력칸에 바뀐 값 표시 (' + after.bank + ' / ' + after.number + ')');
  await scrollToEl('#settleAccountCard');
  await shot('mission_settle_account_cfg_saved_1225_84_390.png');

  /* ---------- 6) ＋ 정산 입력 다시 열기 — 바뀐 계좌 표시 · 복사도 바뀐 번호 ---------- */
  console.log('\n=== 6) ＋ 정산 입력 다시 열기 — 바뀐 계좌 반영 ===');
  await page.click('.m-seg .seg-btn[data-view="mine"]');
  await page.waitForSelector('#myFineSettleBtn', { timeout: 6000 });
  await sleep(250);
  await page.click('#myFineSettleBtn');
  await page.waitForSelector('#fineSettleModal', { timeout: 6000 });
  await sleep(250);
  st = await modalState();
  check(st.bank === '국민은행' && st.number === '123456789012', tag + ' 모달 계좌 박스에 바뀐 계좌 표시 (' + st.bank + ' / ' + st.number + ')');
  check(st.boxText.indexOf('79797600111') < 0, tag + ' 옛 기본 계좌번호는 더 이상 표시되지 않음');
  await page.evaluate(() => {
    window.__copiedLog = []; window.__toastClear();
    try { Object.defineProperty(navigator, 'clipboard', { value: { writeText: (t) => { window.__copiedLog.push(t); return Promise.resolve(); } }, configurable: true }); } catch (e) {}
  });
  await clickCopy();
  await page.waitForFunction(() => window.__copiedLog && window.__copiedLog.length >= 1, { timeout: 4000 }).catch(() => {});
  await sleep(200);
  const c2 = await page.evaluate(() => window.__copiedLog.slice());
  st = await modalState();
  check(c2.length === 1 && c2[0] === '123456789012', tag + ' 복사도 바뀐 계좌번호 123456789012 (' + JSON.stringify(c2) + ')');
  check(st.toast.indexOf('계좌번호를 복사했습니다 (123456789012)') >= 0, tag + ' 바뀐 계좌번호로 토스트 («' + st.toast + '»)');
  await overflow('바뀐 계좌 모달');
  await shot('fine_settle_bank_custom_1225_84_390.png');

  /* ---------- 7) 360px 가로 넘침 점검 ---------- */
  console.log('\n=== 7) 360px 가로 넘침 ===');
  await page.setViewport({ width: 360, height: 640, deviceScaleFactor: 2 });
  await sleep(300);
  const r360 = await page.evaluate(() => ({ sw: document.documentElement.scrollWidth, bw: document.body.scrollWidth, iw: window.innerWidth, boxH: Math.round(document.getElementById('fineBankBox').getBoundingClientRect().height), boxW: Math.round(document.getElementById('fineBankBox').getBoundingClientRect().width), modalW: Math.round(document.getElementById('fineSettleModal').getBoundingClientRect().width) }));
  check(r360.sw <= r360.iw + 1 && r360.bw <= r360.iw + 1, '360 정산 입력 모달 가로 넘침 없음 (' + r360.sw + ' ≤ ' + r360.iw + ')');
  check(r360.boxH > 0 && r360.boxH <= 64 && r360.boxW <= r360.modalW, '360 계좌 박스 1줄 컴팩트 (높이 ' + r360.boxH + 'px · 너비 ' + r360.boxW + ' ≤ ' + r360.modalW + ')');
  await shot('fine_settle_bank_1225_84_360.png');
  await page.evaluate(() => { TG.closeModal(); });
  await sleep(200);
  await page.click('.m-seg .seg-btn[data-view="config"]');
  await page.waitForSelector('#settleAccountCard', { timeout: 6000 });
  await sleep(300);
  const r360b = await page.evaluate(() => ({ sw: document.documentElement.scrollWidth, bw: document.body.scrollWidth, iw: window.innerWidth, cardW: Math.round(document.getElementById('settleAccountCard').getBoundingClientRect().width) }));
  check(r360b.sw <= r360b.iw + 1 && r360b.bw <= r360b.iw + 1, '360 미션 설정 계좌 카드 가로 넘침 없음 (' + r360b.sw + ' ≤ ' + r360b.iw + ')');
  await clearToast();
  await scrollToEl('#settleAccountCard');
  await shot('mission_settle_account_cfg_1225_84_360.png');

  /* ---------- 8) mock DB만 사용 · 콘솔 에러 0 ---------- */
  const writes = await page.evaluate(() => window.__writes.map((x) => x.m + ' ' + x.p));
  check(writes.every((p) => /^[A-Z]+ together_/.test(p)), tag + ' mock DB만 사용(together_*) · 운영 Firebase 차단 (' + writes.length + '건)');
  check(errs.length === 0, tag + ' 콘솔 에러 0 (' + errs.join(' | ') + ')');
  results.errors.push(...errs.map((e) => 'final: ' + e));
  results.summaryDb = { writes: writes.length };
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
  console.log('\n=== 1225-84 정산 입금 계좌 브라우저 검증: ' + passed + ' 통과, ' + failed + ' 실패 · 콘솔에러 ' + results.errors.length + ' · 스크린샷 ' + results.shots.length + '장 ===');
  process.exit(failed || results.errors.length ? 1 : 0);
})().catch((e) => { console.error('브라우저 테스트 예외:', e); fs.writeFileSync(REPORT, JSON.stringify(Object.assign({ error: String((e && e.stack) || e) }, results), null, 2)); process.exit(1); });
