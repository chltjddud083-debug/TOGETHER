// 1225-77 브라우저 검증 — 동행부(TOGETHER): 회비 신분 표시명 직장인/비직장인 → 청년/대학생 · 배지 직/비 → 청/대
//  내부 DB 값(worker/nonworker)은 그대로 — 표시 문자열만 변경
//  viewport: 390×844 · 로컬 mock DB만 사용(Firebase 실제 DB 쓰기 0)
//  1) 부서원 관리 목록 신분 배지(청년/대학생) · 부서원 상세/수정 폼 라디오(청년/대학생) · 전환 이력(청년 → 대학생)
//  2) 회계 회비 납입 현황: 단가 행(청년 10,000원 · 대학생 5,000원) · 축약 배지(청/대, title·aria-label 청년/대학생) · 단가 설정 모달 · 저장 토스트
//  3) 관리 변경 이력 duesTypeHistory 포맷(2026-01-01 · 청년 / 2026-07-01 · 대학생)
//  4) 화면 어디에도 직장인/비직장인 0건 · 내부값 data-dues-type=worker/nonworker 유지 · 콘솔 에러 0 · 가로 넘침 0
//  - 스크린샷: member_youth_student_1225_77_390.png · dues_youth_student_1225_77_390.png (+ 보조 2장)
// usage: node test/browser_1225_77.js
const fs = require('fs');
const path = require('path');
const http = require('http');
const puppeteer = require('/workspace/uilab/node_modules/puppeteer');

const ROOT = path.join(__dirname, '..');
const OUT = path.join(__dirname, 'shots');
const REPORT = path.join(__dirname, 'dues_youth_student_1225_77_report.json');
const CHROME = '/workspace/.cache/puppeteer/chrome/linux-160.0.8195.19/chrome-linux64/chrome';
const MIME = { '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'application/javascript; charset=utf-8', '.json': 'application/json', '.webmanifest': 'application/manifest+json', '.png': 'image/png', '.jpg': 'image/jpeg', '.svg': 'image/svg+xml' };

function serve(root) {
  return new Promise((res) => {
    const srv = http.createServer((q, r) => {
      const u = decodeURIComponent(q.url.split('?')[0]);
      const rel = u === '/' ? '/index.html' : u;
      const file = path.join(root, path.normalize(rel).replace(/^((\\.\\.[/\\\\])+)/, ''));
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
  const shot = async (name) => {
    try { await page.evaluate(() => { const t = document.getElementById('toastRoot'); if (t) t.innerHTML = ''; }); } catch (e) {}
    await sleep(260);
    const file = path.join(OUT, name);
    await page.screenshot({ path: file });
    results.shots.push(path.relative(ROOT, file));
    console.log('  📸 ' + name);
  };
  const overflow = async (label) => {
    const r = await page.evaluate(() => {
      const boxes = Array.from(document.querySelectorAll('.modal-box, .card, .dues-card, .clog-entry')).filter(el => el.offsetParent !== null);
      const bad = boxes.map(el => ({ cls: String(el.className), sw: el.scrollWidth, cw: el.clientWidth })).filter(x => x.sw > x.cw + 1 && x.cls.indexOf('dues-wrap') < 0);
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
  check(ver === '1225-77', tag + ' 앱 버전 1225-77 (' + ver + ')');
  const ownerKey = await page.evaluate(() => TG.auth.me().key);

  /* ---------- 로컬 mock DB 시드 (실제 Firebase 쓰기 0) ---------- */
  const seed = await page.evaluate(async (ownerKey) => {
    await TG.db.set('together_members', {
      h77_worker: { name: '김청년', gender: 'b', role: '부서원', phone: '010-1111-2222', birth: '1995-02-03', note: '청년 시험 메모', active: true, longAbsent: false, order: 1, duesType: 'worker', duesTypeHistory: [{ type: 'worker', effectiveDate: '2026-01-01' }], createdAt: 1, updatedAt: 100 },
      h77_student: { name: '박대학', gender: 's', role: '부서원', phone: '010-3333-4444', birth: '2003-04-05', note: '', active: true, longAbsent: false, order: 2, duesType: 'nonworker', duesTypeHistory: [{ type: 'worker', effectiveDate: '2026-01-01' }, { type: 'nonworker', effectiveDate: '2026-07-01' }], createdAt: 2, updatedAt: 100 }
    });
    await TG.db.set('together_accounting', {
      duesConfig: { worker: 10000, nonworker: 5000, updatedAt: 1, by: 'choe' },
      duesPaid: { '2026': { h77_worker: { '1': { paid: true, paidYm: '2026-12', amount: 10000, type: 'worker', paidAt: 1 } } } }
    });
    await TG.db.set('together_change_log/member/h77_student/e77hist', {
      action: 'update', at: new Date(2026, 11, 27, 22, 10).getTime(), by: '최성영', byKey: ownerKey, title: '박대학s',
      diffs: [{
        field: 'duesTypeHistory', label: '회비 유형 이력',
        before: [{ type: 'worker', effectiveDate: '2026-01-01' }],
        after: [{ type: 'worker', effectiveDate: '2026-01-01' }, { type: 'nonworker', effectiveDate: '2027-01-01' }]
      }]
    });
    await TG.db.set('together_mission_config/startDate', '2026-01-01');
    await TG.db.load();
    return { worker: !!TG.data.together_members.h77_worker, student: !!TG.data.together_members.h77_student, hlog: !!((window.__db.together_change_log || {}).member || {}).h77_student };
  }, ownerKey);
  await sleep(300);
  check(seed.worker && seed.student && seed.hlog, tag + ' mock DB 시드 완료 (부서원 2명·회비·변경 이력)');

  /* ================= 1) 부서원 관리 목록 배지 · 상세 · 수정 폼 ================= */
  console.log('\n-- 부서원 관리 목록/상세/수정 폼 --');
  await page.click('.bnav-btn[data-tab="meeting"]');
  await page.waitForSelector('#openMembersBtn', { visible: true, timeout: 8000 });
  await sleep(200);
  await page.click('#openMembersBtn');
  await page.waitForSelector('#memberList .member-row[data-mid="h77_worker"]', { visible: true, timeout: 6000 });
  await sleep(250);
  const listUi = await page.evaluate(() => {
    const rows = Array.from(document.querySelectorAll('#memberList .member-row')).map(r => {
      const chip = r.querySelector('.dues-chip');
      return {
        mid: r.getAttribute('data-mid'),
        txt: chip ? chip.textContent : '', dt: chip ? chip.getAttribute('data-dues-type') : '',
        cls: chip ? chip.className : '', row: r.textContent.replace(/\s+/g, ' ').trim()
      };
    });
    const modal = document.querySelector('#modalRoot .modal-box');
    const modalTxt = modal ? modal.textContent : '';
    return { rows, modalTxt, bad: modalTxt.indexOf('직장인') >= 0 || modalTxt.indexOf('비직장인') >= 0 };
  });
  results.list = listUi;
  check(listUi.rows.length === 2 && listUi.rows[0].txt === '청년' && listUi.rows[1].txt === '대학생', tag + ' 부서원 관리 목록 신분 배지 「청년」「대학생」 (' + listUi.rows.map(r => r.txt).join(', ') + ')');
  check(listUi.rows.map(r => r.dt).join('|') === 'worker|nonworker' && listUi.rows.every(r => /dues-(worker|nonworker)/.test(r.cls)), tag + ' 목록 배지 내부값 data-dues-type worker/nonworker 유지');
  check(listUi.rows[1].row.indexOf('2026-07-01부터') >= 0 && listUi.rows[1].row.indexOf('대학생') >= 0 && !listUi.bad, tag + ' 목록 전환일(2026-07-01부터) · 모달에 직장인/비직장인 0건');
  await overflow('부서원 관리 목록');
  await shot('member_youth_student_1225_77_390.png');

  // 상세(읽기 전용) → 수정 폼: 청년(worker)
  await page.click('#memberInfoBtn_h77_worker');
  await page.waitForSelector('#memberDetailModal', { visible: true, timeout: 6000 });
  await sleep(250);
  const detW = await page.evaluate(() => ({
    chip: (document.getElementById('memberDetailType') || {}).textContent || '',
    dt: (document.getElementById('memberDetailType') || {}).getAttribute ? document.getElementById('memberDetailType').getAttribute('data-dues-type') : '',
    sum: (document.getElementById('memberSummary') || {}).textContent || ''
  }));
  check(detW.chip === '청년' && detW.dt === 'worker' && detW.sum.indexOf('청년') >= 0 && detW.sum.indexOf('직장인') < 0, tag + ' 부서원 상세 배지·요약 「청년」 (data-dues-type worker)');
  await page.click('#memberDetailEditBtn');
  await wait(() => !!document.querySelector('#modalRoot #mfDuesWorker') && !!document.getElementById('mfDuesNonworker'), null, 6000);
  await sleep(250);
  const formW = await page.evaluate(() => {
    const gw = document.getElementById('mfDuesWorker'), gn = document.getElementById('mfDuesNonworker');
    const lab = (el) => el && el.parentElement ? el.parentElement.textContent.replace(/\s+/g, ' ').trim() : '';
    const modal = document.querySelector('#modalRoot .modal-box');
    return {
      wVal: gw.value, nVal: gn.value, wChecked: gw.checked, nChecked: gn.checked,
      wTxt: lab(gw), nTxt: lab(gn), hist: (document.getElementById('mfDuesHist') || {}).textContent || '',
      modalTxt: modal ? modal.textContent : ''
    };
  });
  results.formW = formW;
  check(formW.wVal === 'worker' && formW.nVal === 'nonworker', tag + ' 수정 폼 라디오 값 내부값 worker/nonworker 유지');
  check(formW.wTxt === '청년' && formW.nTxt === '대학생' && formW.wChecked && !formW.nChecked, tag + ' 수정 폼 라디오 라벨 「청년」「대학생」 · 청년 선택 상태');
  check(formW.modalTxt.indexOf('(청년·대학생)') >= 0 && formW.modalTxt.indexOf('직장인') < 0 && formW.modalTxt.indexOf('비직장인') < 0, tag + ' 수정 폼 도움말 「월 회비 단가(청년·대학생)」 · 직장인/비직장인 0건');
  check(formW.hist.indexOf('2026-01-01 청년') >= 0, tag + ' 수정 폼 전환 이력 「2026-01-01 청년」');
  await overflow('부서원 수정 폼');
  await shot('member_edit_youth_student_1225_77_390.png');
  await page.click('#mfCancelBtn');
  await page.waitForSelector('#memberDetailModal', { visible: true, timeout: 6000 });
  await sleep(200);
  await page.click('#modalRoot .modal-x');
  await sleep(250);

  // 상세 → 수정 폼: 대학생(nonworker) 전환 이력
  await page.evaluate(() => TG.attendance.openMembers());
  await page.waitForSelector('#memberInfoBtn_h77_student', { visible: true, timeout: 6000 });
  await sleep(200);
  await page.click('#memberInfoBtn_h77_student');
  await page.waitForSelector('#memberDetailModal', { visible: true, timeout: 6000 });
  await sleep(250);
  const detS = await page.evaluate(() => ({
    chip: (document.getElementById('memberDetailType') || {}).textContent || '',
    dt: (document.getElementById('memberDetailType') || {}).getAttribute ? document.getElementById('memberDetailType').getAttribute('data-dues-type') : ''
  }));
  check(detS.chip === '대학생' && detS.dt === 'nonworker', tag + ' 부서원 상세 배지 「대학생」 (data-dues-type nonworker)');
  await page.click('#memberDetailEditBtn');
  await wait(() => !!document.querySelector('#modalRoot #mfDuesNonworker') && document.getElementById('mfDuesNonworker').checked, null, 6000);
  await sleep(250);
  const formS = await page.evaluate(() => ({
    nChecked: document.getElementById('mfDuesNonworker').checked,
    hist: (document.getElementById('mfDuesHist') || {}).textContent || '',
    modalTxt: (document.querySelector('#modalRoot .modal-box') || {}).textContent || ''
  }));
  check(formS.nChecked && formS.hist.indexOf('2026-01-01 청년 → 2026-07-01 대학생') >= 0, tag + ' 대학생 수정 폼 선택 · 전환 이력 「2026-01-01 청년 → 2026-07-01 대학생」');
  check(formS.modalTxt.indexOf('직장인') < 0 && formS.modalTxt.indexOf('비직장인') < 0, tag + ' 대학생 수정 폼에도 직장인/비직장인 0건');
  await page.click('#mfCancelBtn');
  await page.waitForSelector('#memberDetailModal', { visible: true, timeout: 6000 });
  await sleep(200);
  await page.click('#modalRoot .modal-x');
  await sleep(250);

  /* ================= 2) 회계 › 회비 납입 현황 ================= */
  console.log('\n-- 회계 회비 납입 현황 --');
  await page.evaluate(() => { TG.app.go('accounting'); TG.accounting.setView('dues'); });
  await page.waitForSelector('#duesTable', { timeout: 6000 });
  await sleep(350);
  const duesUi = await page.evaluate(() => {
    const rates = document.getElementById('duesRates');
    const badge = (mid) => {
      const el = document.querySelector('#duesTable tr[data-mid="' + mid + '"] .dues-badge');
      if (!el) return null;
      const b = el.getBoundingClientRect();
      return { t: el.textContent, title: el.getAttribute('title'), aria: el.getAttribute('aria-label'), dt: el.getAttribute('data-dues-type'), cls: el.className, w: +b.width.toFixed(1), h: +b.height.toFixed(1), clipped: el.scrollWidth > el.clientWidth + 1 };
    };
    const card = document.querySelector('.dues-card');
    const foot = card ? card.querySelector('.foot-note') : null;
    const sum = document.getElementById('duesSummary');
    return {
      rates: rates ? rates.textContent : '', ratesW: rates ? +rates.getBoundingClientRect().width.toFixed(1) : 0,
      w: badge('h77_worker'), s: badge('h77_student'),
      foot: foot ? foot.textContent : '', sum: sum ? sum.textContent : '',
      cardTxt: card ? card.textContent : ''
    };
  });
  results.dues = duesUi;
  check(duesUi.rates === '청년 10,000원 · 대학생 5,000원', tag + ' 단가 행 「청년 10,000원 · 대학생 5,000원」 (' + duesUi.rates + ')');
  check(!!duesUi.w && duesUi.w.t === '청' && duesUi.w.title === '청년' && duesUi.w.aria === '청년' && duesUi.w.dt === 'worker' && duesUi.w.cls.indexOf('dues-worker') >= 0, tag + ' 회비 표 배지 「청」 · title·aria-label 청년 · data-dues-type worker');
  check(!!duesUi.s && duesUi.s.t === '대' && duesUi.s.title === '대학생' && duesUi.s.aria === '대학생' && duesUi.s.dt === 'nonworker' && duesUi.s.cls.indexOf('dues-nonworker') >= 0, tag + ' 회비 표 배지 「대」 · title·aria-label 대학생 · data-dues-type nonworker');
  check(!duesUi.w.clipped && !duesUi.s.clipped && duesUi.w.w >= 8 && duesUi.s.w >= 8, tag + ' 배지 잘림 없음 (청 ' + duesUi.w.w + '×' + duesUi.w.h + ', 대 ' + duesUi.s.w + '×' + duesUi.s.h + ')');
  check(duesUi.foot.indexOf('청년/대학생 전환일') >= 0 && !!duesUi.sum && duesUi.cardTxt.indexOf('직장인') < 0 && duesUi.cardTxt.indexOf('비직장인') < 0, tag + ' 회비 표 각주 「청년/대학생 전환일」 · 요약 줄 표시 · 직장인/비직장인 0건');
  await overflow('회비 납입 현황');
  await shot('dues_youth_student_1225_77_390.png');

  // 단가 설정 모달 + 저장 토스트
  await page.click('#duesConfigBtn');
  await page.waitForSelector('#duesCfgWorker', { visible: true, timeout: 6000 });
  await sleep(250);
  const cfgUi = await page.evaluate(() => {
    const box = document.querySelector('#modalRoot .modal-box');
    const txt = box ? box.textContent : '';
    return {
      txt,
      labW: (document.querySelector('label[for] , #duesCfgWorker') ? (document.getElementById('duesCfgWorker').parentElement.textContent || '') : ''),
      labN: (document.getElementById('duesCfgNonworker') ? document.getElementById('duesCfgNonworker').parentElement.textContent || '' : ''),
      wVal: document.getElementById('duesCfgWorker').value, nVal: document.getElementById('duesCfgNonworker').value
    };
  });
  check(cfgUi.labW.indexOf('청년 월 회비 (원)') >= 0 && cfgUi.labN.indexOf('대학생 월 회비 (원)') >= 0, tag + ' 단가 설정 모달 라벨 「청년 월 회비 (원)」「대학생 월 회비 (원)」');
  check(cfgUi.txt.indexOf('기본값: 청년 10,000원 · 대학생 5,000원') >= 0 && cfgUi.txt.indexOf('직장인') < 0 && cfgUi.txt.indexOf('비직장인') < 0, tag + ' 단가 설정 모달 각주 「기본값: 청년 10,000원 · 대학생 5,000원」 · 직장인/비직장인 0건');
  await overflow('회비 단가 설정 모달');
  await shot('dues_config_youth_student_1225_77_390.png');
  await setVal('#duesCfgWorker', '12000');
  await page.click('#duesCfgSaveBtn');
  await wait(() => {
    const t = (document.getElementById('toastRoot') || {}).textContent || '';
    return t.indexOf('회비 단가를 저장했습니다. (청년 12,000원 · 대학생 5,000원)') >= 0 && !document.getElementById('duesCfgSaveBtn');
  }, null, 6000);
  await sleep(250);
  const saveRes = await page.evaluate(() => ({
    toast: (document.getElementById('toastRoot') || {}).textContent || '',
    rates: (document.getElementById('duesRates') || {}).textContent || '',
    cfg: (window.__db.together_accounting || {}).duesConfig || null,
    modal: !!document.getElementById('duesCfgSaveBtn')
  }));
  check(saveRes.toast.indexOf('회비 단가를 저장했습니다. (청년 12,000원 · 대학생 5,000원)') >= 0, tag + ' 단가 저장 토스트 「회비 단가를 저장했습니다. (청년 12,000원 · 대학생 5,000원)」');
  check(saveRes.rates === '청년 12,000원 · 대학생 5,000원' && !saveRes.modal && saveRes.cfg && saveRes.cfg.worker === 12000 && saveRes.cfg.nonworker === 5000, tag + ' 단가 저장 후 「청년 12,000원 · 대학생 5,000원」 반영 · DB 키 worker/nonworker 유지');

  /* ================= 3) 관리 › 변경 이력 duesTypeHistory 포맷 ================= */
  console.log('\n-- 관리 변경 이력 --');
  await page.click('.bnav-btn[data-tab="admin"]');
  await sleep(250);
  await page.click('.ad-seg .seg-btn[data-ad="history"]');
  await wait(() => {
    const e = document.querySelector('.clog-entry[data-record="h77_student"]');
    return !!e && e.textContent.indexOf('청년') >= 0;
  }, null, 8000);
  await sleep(300);
  const histUi = await page.evaluate(() => {
    const entry = document.querySelector('.clog-entry[data-record="h77_student"]');
    const diff = entry ? entry.querySelector('.clog-diff[data-field="duesTypeHistory"]') : null;
    const before = diff ? diff.querySelector('.clog-before-txt') : null;
    const after = diff ? diff.querySelector('.clog-after-txt') : null;
    const list = document.getElementById('clogList');
    return {
      hasEntry: !!entry, title: entry ? (entry.querySelector('.clog-title') || {}).textContent || '' : '',
      scope: entry ? (entry.querySelector('.clog-scope') || {}).textContent || '' : '',
      field: diff ? (diff.querySelector('.clog-field') || {}).textContent || '' : '',
      before: before ? before.textContent : '', after: after ? after.textContent : '',
      listTxt: list ? list.textContent : ''
    };
  });
  results.hist = histUi;
  check(histUi.hasEntry && histUi.scope === '부서원' && histUi.title === '박대학s' && histUi.field.indexOf('회비 유형 이력') >= 0, tag + ' 변경 이력 카드 — 부서원 · 박대학s · 회비 유형 이력');
  check(histUi.before === '2026-01-01 · 청년', tag + ' 이력 before 「2026-01-01 · 청년」 (' + JSON.stringify(histUi.before) + ')');
  check(histUi.after === '2026-01-01 · 청년\n2027-01-01 · 대학생', tag + ' 이력 after 「2026-01-01 · 청년 / 2027-01-01 · 대학생」 (' + JSON.stringify(histUi.after) + ')');
  check(histUi.listTxt.indexOf('직장인') < 0 && histUi.listTxt.indexOf('비직장인') < 0, tag + ' 변경 이력 목록에 직장인/비직장인 0건');
  // 검색 필터: 대학생 → 이 이력 1건만 남음
  await setVal('#clogSearch', '대학생');
  await sleep(250);
  const searchUi = await page.evaluate(() => ({
    n: document.querySelectorAll('.clog-entry').length,
    txt: (document.getElementById('clogList') || {}).textContent || '',
    cnt: (document.getElementById('clogCount') || {}).textContent || ''
  }));
  check(searchUi.n === 1 && searchUi.txt.indexOf('2027-01-01 · 대학생') >= 0, tag + ' 변경 이력 검색 「대학생」 → 이 이력 1건 (' + searchUi.cnt + ')');
  await setVal('#clogSearch', '');
  await sleep(200);
  await overflow('관리 변경 이력');
  await shot('change_log_dues_type_1225_77_390.png');

  /* ================= 4) 버전 · 콘솔 에러 ================= */
  check(errs.length === 0, tag + ' 콘솔 에러 0' + (errs.length ? ' — ' + errs.slice(0, 3).join(' | ') : ''));
  results.errors = errs;
  await page.close();
}

(async () => {
  if (!fs.existsSync(OUT)) fs.mkdirSync(OUT, { recursive: true });
  if (!fs.existsSync(CHROME)) { console.error('chrome not found: ' + CHROME); process.exit(1); }
  process.env.LD_LIBRARY_PATH = '/workspace/.apt/root/usr/lib/x86_64-linux-gnu:/workspace/libdl/root/usr/lib/x86_64-linux-gnu';
  process.env.FONTCONFIG_PATH = process.env.FONTCONFIG_PATH || '/workspace/.apt/root/etc/fonts';
  const { srv, port } = await serve(ROOT);
  const base = 'http://127.0.0.1:' + port + '/';
  const browser = await puppeteer.launch({ executablePath: CHROME, headless: true, args: ['--no-sandbox', '--disable-setuid-sandbox', '--disable-dev-shm-usage', '--disable-gpu', '--hide-scrollbars', '--font-render-hinting=none'] });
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
