// 1225-80 브라우저 검증 — 동행부(TOGETHER): 콜드 스타트 첫 탭·첫 서브탭 · 하단 탭 클릭 첫 서브탭 이동 · 「일정·교제」 라벨 · 일정카드 하단 액션 1줄
//  viewport: 390×844 (+360 가로 넘침 점검) · 로컬 mock DB만 사용(Firebase 실제 DB 쓰기 0)
//  - 하단 탭 라벨: 교제록 → 일정·교제 · 390/360px 한 줄 · 가로 넘침 0
//  - 각 탭(미션·일정·교제·출석부·회계·관리)에서 2번째 이상 서브탭으로 이동 → 하단 고정 탭 같은 아이콘 재클릭 → 첫 서브탭 즉시 복귀 + 상단 스크롤
//  - 다른 탭에서 하단 탭으로 이동해도 첫 서브탭 · 같은 탭 재클릭 시 열린 모달 정리
//  - 콜드 스타트(sessionStorage 세션 표시 제거 후 리로드) → 메인 탭 홈 + 모든 탭 첫 서브탭 기본값 · 각 탭 진입 시 첫 서브탭
//  - 같은 탭 새로고침(세션 유지)은 마지막 화면 복원 유지
//  - 펼친 일정카드 하단 액션 6개(공유·교제록·선택·수정·복사·삭제)가 같은 Y좌표(1줄) · 카드 안쪽 꽉 채움 · 가로 넘침 0
//  - 콘솔 에러 0 · 앱 버전 1225-80
//  - 스크린샷: bottom_nav_label_1225_80_390.png · event_card_actions_1line_1225_80_390.png
// usage: node test/browser_1225_80.js
const fs = require('fs');
const path = require('path');
const http = require('http');
const puppeteer = require('/workspace/uilab/node_modules/puppeteer');

const ROOT = path.join(__dirname, '..');
const OUT = path.join(__dirname, 'shots');
const REPORT = path.join(__dirname, 'actions_tabs_1225_80_report.json');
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

/* mock DB — 페이지 이동(딥링크 reload) 뒤에도 유지되도록 localStorage(__tg_mock_db)·세션을 그대로 둔다 */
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
  'm_d1_01': { name: '최성영', gender: 'b', role: '부서장', active: true, longAbsent: false, longAbsentReason: '', order: 1, district: '32구역', phone: '010-1111-0001', birth: '1996-03-04', note: '', duesType: 'worker', userKey: '' },
  'm_d1_02': { name: '손탁안', gender: 'b', role: '형제차장', active: true, longAbsent: false, longAbsentReason: '', order: 2, district: '32구역', phone: '010-1111-0002', birth: '', note: '', duesType: 'worker', userKey: '' },
  'm_d1_09': { name: '선가영', gender: 's', role: '자매차장', active: true, longAbsent: false, longAbsentReason: '', order: 3, district: '31구역', phone: '010-1111-0010', birth: '', note: '', duesType: 'worker', userKey: '' },
  'm_d1_10': { name: '박인혜', gender: 's', role: '자매총무', active: true, longAbsent: false, longAbsentReason: '', order: 4, district: '12구역', phone: '010-1111-0011', birth: '', note: '', duesType: 'worker', userKey: '' }
};
const eventsSeed = {
  _types: [
    { id: 'church', name: '교회', color: '#2563eb', bg: '#dbeafe' },
    { id: 'youth', name: '청년회', color: '#16a34a', bg: '#dcfce7' },
    { id: 'together', name: '동행부', color: '#7c3aed', bg: '#ede9fe' }
  ],
  ev80_a: { title: '신년 감사 예배', typeId: 'church', start: '2026-12-31', end: '', time: '10:00', place: '본당', note: '연말 감사 나눔', author: '최성영', createdAt: 1, updatedAt: 1 },
  ev80_b: { title: '청년회 송년 모임', typeId: 'youth', start: '2026-12-30', end: '', time: '19:00', place: '청년부실', note: '', author: '최성영', createdAt: 2, updatedAt: 2 }
};

const results = { checks: [], errors: [], shots: [] };
function check(ok, msg) { results.checks.push({ ok: !!ok, msg }); console.log('  ' + (ok ? '✓' : '✗') + ' ' + msg); }

const TABS = {
  mission: { first: 'mine', sel: '.m-seg .seg-btn', attr: 'data-view', second: 'all' },
  fellowship: { first: 'events', sel: '.f-seg .seg-btn', attr: 'data-ft', second: 'dept' },
  meeting: { first: 'check', sel: '.a-seg .seg-btn', attr: 'data-av', second: 'stats' },
  accounting: { first: 'ledger', sel: '.acc-seg .seg-btn', attr: 'data-accv', second: 'dues' },
  admin: { first: 'me', sel: '.ad-seg .seg-btn', attr: 'data-ad', second: 'users' }
};
const TAB_ORDER = ['mission', 'fellowship', 'meeting', 'accounting', 'admin'];

async function navLabelInfo(page) {
  return page.evaluate(() => {
    const nav = document.getElementById('bnav');
    const b = nav.querySelector('.bnav-btn[data-tab="fellowship"]');
    const sp = b.querySelector('span:last-child');
    const r = b.getBoundingClientRect(), sr = sp.getBoundingClientRect();
    return {
      labels: Array.from(nav.querySelectorAll('.bnav-btn')).map(x => x.querySelector('span:last-child').textContent),
      text: sp.textContent, rects: sp.getClientRects().length,
      spanH: sr.height, spanW: sr.width, btnW: r.width, btnCw: b.clientWidth, btnSw: b.scrollWidth,
      navCw: nav.clientWidth, navSw: nav.scrollWidth, fs: parseFloat(getComputedStyle(sp).fontSize)
    };
  });
}

async function uiState(page) {
  return page.evaluate(() => {
    const active = document.querySelector('#bnav .bnav-btn.active');
    const seg = document.querySelector('.page .seg .seg-btn.active');
    return {
      tab: TG.ui.tab, mView: TG.ui.mView, fellowshipType: TG.ui.fellowshipType, aView: TG.ui.aView, accView: TG.ui.accView, adView: TG.ui.adView,
      nav: active ? active.getAttribute('data-tab') : '', seg: seg ? (seg.getAttribute('data-view') || seg.getAttribute('data-ft') || seg.getAttribute('data-av') || seg.getAttribute('data-accv') || seg.getAttribute('data-ad') || seg.textContent.trim()) : '',
      scrollY: Math.round(window.scrollY || 0), warm: !!(TG.isWarmSession && TG.isWarmSession()),
      home: !!document.getElementById('homeMissionCard'), modal: !!document.querySelector('#modalRoot .modal-box')
    };
  });
}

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

  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const shot = async (name) => {
    try { await page.evaluate(() => { const t = document.getElementById('toastRoot'); if (t) t.innerHTML = ''; }); } catch (e) {}
    await sleep(300);
    const file = path.join(OUT, name);
    await page.screenshot({ path: file });
    results.shots.push(path.relative(ROOT, file));
    console.log('  📸 ' + name);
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
  const clickNav = async (tab) => { await page.click('#bnav .bnav-btn[data-tab="' + tab + '"]'); await sleep(350); };

  console.log('\n=== ' + tag + 'px ===');
  await page.goto(base, { waitUntil: 'domcontentloaded', timeout: 15000 });
  await page.waitForSelector('.gate-card', { timeout: 8000 });
  await sleep(200);

  /* ---------- 0) 오너 가입 · mock DB 시드 · 로그인 유지(localStorage 세션) ---------- */
  await page.click('.gate-tab:nth-child(2)'); await sleep(150);
  await setVal('#signupId', 'choe'); await setVal('#signupName', '최성영'); await setVal('#signupPw', '1234'); await setVal('#signupPw2', '1234');
  await page.click('#btnSignup');
  await page.waitForSelector('#appShell', { visible: true, timeout: 10000 });
  await wait(() => window.TG && TG.app && TG.auth && TG.auth.me && TG.auth.me() && TG.auth.me().id === 'choe', 8000);
  await sleep(300);
  const ver = await page.evaluate(() => TG.VERSION);
  check(ver === '1225-80', tag + ' 앱 버전 1225-80 (' + ver + ')');
  await page.evaluate(async (mSeed, eSeed) => {
    window.__db.together_members = mSeed;
    window.__db.together_fellowship = {};
    window.__db.together_events = eSeed;
    window.__saveMock();
    await TG.db.load();
    TG.today = () => '2026-12-29';
    /* 새 탭(콜드 스타트)에서도 로그인 상태가 이어지도록 localStorage 세션으로 저장 */
    try { await TG.auth.login('choe', '1234', true); } catch (e) {}
    await new Promise((r) => setTimeout(r, 250));
    TG.app.go('home');
  }, membersSeed, eventsSeed);
  await sleep(400);

  /* ---------- 1) 하단 탭 라벨 「일정·교제」 — 1줄 · 넘침 없음 ---------- */
  const nl390 = await navLabelInfo(page);
  check(nl390.labels.join(',') === '홈,미션,일정·교제,출석부,회계,관리', tag + ' 하단 탭 라벨: 홈·미션·일정·교제·출석부·회계·관리 (' + nl390.labels.join(',') + ')');
  check(nl390.text === '일정·교제' && nl390.rects === 1 && nl390.spanH <= 18, tag + ' 「일정·교제」 1줄 표시 (rects ' + nl390.rects + ' · 높이 ' + nl390.spanH.toFixed(1) + 'px)');
  check(nl390.btnSw <= nl390.btnCw + 1 && nl390.spanW <= nl390.btnW + 1 && nl390.navSw <= nl390.navCw + 1, tag + ' 하단 탭 가로 넘침 없음 (버튼 ' + nl390.btnSw + '≤' + nl390.btnCw + ' · 라벨 ' + nl390.spanW.toFixed(1) + '≤' + nl390.btnW.toFixed(1) + ')');

  /* ---------- 2) 하단 탭 클릭 — 같은 탭 재클릭·다른 탭에서 이동 모두 첫 서브탭 ---------- */
  for (const tab of TAB_ORDER) {
    const T = TABS[tab];
    await clickNav(tab);
    let st = await uiState(page);
    const keyVal = await page.evaluate((t) => TG.ui[t.key], { key: ({ mission: 'mView', fellowship: 'fellowshipType', meeting: 'aView', accounting: 'accView', admin: 'adView' })[tab] });
    check(st.tab === tab && keyVal === T.first && st.seg === T.first && st.nav === tab, tag + ' 하단 탭 ' + tab + ' 진입 → 첫 서브탭 ' + T.first + ' (' + keyVal + ' · seg ' + st.seg + ')');
    /* 두 번째 서브탭으로 이동 */
    await page.click(T.sel + '[' + T.attr + '="' + T.second + '"]');
    await sleep(300);
    st = await uiState(page);
    const secondVal = await page.evaluate((t) => TG.ui[t.key], { key: ({ mission: 'mView', fellowship: 'fellowshipType', meeting: 'aView', accounting: 'accView', admin: 'adView' })[tab] });
    check(secondVal === T.second && st.seg === T.second, tag + ' ' + tab + ' 2번째 서브탭 ' + T.second + ' 이동 확인 (' + secondVal + ')');
    /* 화면을 조금 내린 뒤 같은 하단 아이콘 재클릭 → 첫 서브탭 + 상단 스크롤 */
    await page.evaluate(() => window.scrollTo(0, 240));
    await sleep(150);
    await clickNav(tab);
    await sleep(500);
    st = await uiState(page);
    const backVal = await page.evaluate((t) => TG.ui[t.key], { key: ({ mission: 'mView', fellowship: 'fellowshipType', meeting: 'aView', accounting: 'accView', admin: 'adView' })[tab] });
    check(st.tab === tab && backVal === T.first && st.seg === T.first, tag + ' ' + tab + ' 같은 아이콘 재클릭 → 첫 서브탭 ' + T.first + ' 복귀 (' + backVal + ' · seg ' + st.seg + ')');
    check(st.scrollY <= 2, tag + ' ' + tab + ' 재클릭 → 화면 상단 스크롤 (scrollY ' + st.scrollY + ')');
    /* 다른 탭으로 갔다가 다시 이 탭 하단 아이콘 → 첫 서브탭 */
    await page.click(T.sel + '[' + T.attr + '="' + T.second + '"]'); await sleep(250);
    await clickNav('home');
    await clickNav(tab);
    st = await uiState(page);
    const crossVal = await page.evaluate((t) => TG.ui[t.key], { key: ({ mission: 'mView', fellowship: 'fellowshipType', meeting: 'aView', accounting: 'accView', admin: 'adView' })[tab] });
    check(st.tab === tab && crossVal === T.first && st.seg === T.first, tag + ' ' + tab + ' 다른 탭에서 하단 아이콘으로 이동 → 첫 서브탭 ' + T.first + ' (' + crossVal + ')');
  }

  /* 같은 탭 재클릭 시 열린 모달 정리 */
  await clickNav('mission');
  await page.click(TABS.mission.sel + '[data-view="all"]'); await sleep(250);
  await page.evaluate(() => TG.modal('1225-80 모달', '<div>내용</div>'));
  await sleep(200);
  check((await uiState(page)).modal === true, tag + ' 준비 — 모달 열림');
  /* 모달이 하단 탭을 가리므로 버튼 onclick 과 같은 TG.app.navTab 을 직접 호출 */
  await page.evaluate(() => document.querySelector('#bnav .bnav-btn[data-tab="mission"]').click()); await sleep(400);
  let stMod = await uiState(page);
  check(stMod.modal === false && stMod.tab === 'mission' && stMod.seg === 'mine', tag + ' 같은 탭 재클릭 → 열린 모달 닫고 첫 서브탭 복귀');

  /* ---------- 3) 콜드 스타트(앱 완전 종료 후 재실행 = sessionStorage 비움 + 리로드) ---------- */
  await page.evaluate(() => {
    TG.ui.tab = 'meeting'; TG.ui.mView = 'all'; TG.ui.fellowshipType = 'officer'; TG.ui.aView = 'stats'; TG.ui.accView = 'dues'; TG.ui.adView = 'users';
    TG.saveRoute();
    try { sessionStorage.removeItem('tg_session_alive'); } catch (e) {}
  });
  await page.reload({ waitUntil: 'domcontentloaded', timeout: 15000 });
  await page.waitForSelector('#appShell', { visible: true, timeout: 10000 });
  await wait(() => window.TG && TG.auth && TG.auth.me && TG.auth.me() && TG.dataLoaded, 10000);
  await sleep(600);
  let cs = await uiState(page);
  check(cs.tab === 'home' && cs.nav === 'home' && cs.home === true, tag + ' 콜드 스타트 → 메인 탭 홈 (' + cs.tab + ' · nav ' + cs.nav + ')');
  check(cs.warm === true, tag + ' 콜드 스타트 후 세션 생존 표시 기록');
  check(cs.mView === 'mine' && cs.fellowshipType === 'events' && cs.aView === 'check' && cs.accView === 'ledger' && cs.adView === 'me', tag + ' 콜드 스타트 → 모든 탭 첫 서브탭 기본값 (' + [cs.mView, cs.fellowshipType, cs.aView, cs.accView, cs.adView].join(',') + ')');
  for (const tab of TAB_ORDER) {
    await clickNav(tab);
    const s2 = await uiState(page);
    const keyVal = await page.evaluate((t) => TG.ui[t.key], { key: ({ mission: 'mView', fellowship: 'fellowshipType', meeting: 'aView', accounting: 'accView', admin: 'adView' })[tab] });
    check(s2.tab === tab && keyVal === TABS[tab].first && s2.seg === TABS[tab].first, tag + ' 콜드 스타트 후 ' + tab + ' 진입 → 첫 서브탭 ' + TABS[tab].first + ' (' + keyVal + ')');
  }

  /* 같은 탭 새로고침(세션 유지)은 마지막 화면 복원 */
  await clickNav('fellowship');
  await page.click(TABS.fellowship.sel + '[data-ft="dept"]'); await sleep(300);
  await page.reload({ waitUntil: 'domcontentloaded', timeout: 15000 });
  await page.waitForSelector('#appShell', { visible: true, timeout: 10000 });
  await wait(() => window.TG && TG.auth && TG.auth.me && TG.auth.me() && TG.dataLoaded, 10000);
  await sleep(500);
  const wr = await uiState(page);
  check(wr.tab === 'fellowship' && wr.fellowshipType === 'dept' && wr.seg === 'dept', tag + ' 같은 탭 새로고침(세션 유지) → 마지막 화면(일정·교제 › 부서 교제록) 복원 유지');

  /* ---------- 4) 「일정·교제」 하단 탭 + 첫 서브탭 스크린샷 ---------- */
  await clickNav('fellowship');
  await sleep(400);
  const navShotState = await uiState(page);
  check(navShotState.tab === 'fellowship' && navShotState.fellowshipType === 'events' && navShotState.seg === 'events', tag + ' 스크린샷 상태 — 일정·교제 › 첫 서브탭 일정');
  await page.evaluate(() => window.scrollTo(0, 0)); await sleep(200);
  await shot('bottom_nav_label_1225_80_390.png');

  /* ---------- 5) 펼친 일정카드 하단 액션 1줄 꽉 채움 ---------- */
  await page.waitForSelector('#ev-card-ev80_a .ev-card-sum', { timeout: 6000 });
  await page.click('#ev-card-ev80_a .ev-card-sum');
  await sleep(400);
  const cardInfo = async () => page.evaluate(() => {
    const card = document.getElementById('ev-card-ev80_a');
    const detail = card.querySelector('.ev-card-detail');
    const acts = card.querySelector('.ev-card-acts');
    const footRow = card.querySelector('.ev-card-foot-row-line');
    const btns = Array.from(card.querySelectorAll('.ev-card-acts .mini-btn'));
    const cr = card.getBoundingClientRect();
    const cs = getComputedStyle(card);
    const innerL = cr.left + parseFloat(cs.borderLeftWidth) + parseFloat(cs.paddingLeft);
    const innerR = cr.right - parseFloat(cs.borderRightWidth) - parseFloat(cs.paddingRight);
    const rects = btns.map(b => { const r = b.getBoundingClientRect(); return { top: r.top, bottom: r.bottom, left: r.left, right: r.right, w: r.width, h: r.height }; });
    const ar = acts.getBoundingClientRect(), fr = footRow ? footRow.getBoundingClientRect() : null;
    const foot = card.querySelector('.ev-card-foot');
    const frr = foot ? foot.getBoundingClientRect() : null;
    return {
      open: !detail.hidden, n: btns.length, ids: btns.map(b => b.id), labels: btns.map(b => b.textContent.trim()),
      rects, innerL, innerR, actsW: ar.width, actsLeft: ar.left, actsRight: ar.right, actsTop: ar.top, actsBottom: ar.bottom,
      actsWrap: getComputedStyle(acts).flexWrap, footRowW: fr ? fr.width : 0, footW: frr ? frr.width : 0, footTop: frr ? frr.top : 0, footBottom: frr ? frr.bottom : 0,
      cardSw: card.scrollWidth, cardCw: card.clientWidth, docSw: document.documentElement.scrollWidth, bw: document.body.scrollWidth, vw: window.innerWidth,
      detailH: detail.offsetHeight, rowH: fr ? fr.height : 0
    };
  });
  let ci = await cardInfo();
  check(ci.open === true && ci.n === 6, tag + ' 펼친 일정카드 액션 버튼 6개 (open ' + ci.open + ' · ' + ci.n + ')');
  check(JSON.stringify(ci.ids) === JSON.stringify(['evShare_ev80_a', 'evFellowshipBtn_ev80_a', 'evFellowshipPick_ev80_a', 'evEdit_ev80_a', 'evCopy_ev80_a', 'evDel_ev80_a']), tag + ' 카드 액션 버튼 순서·id 유지 (' + ci.ids.join(',') + ')');
  check(JSON.stringify(ci.labels) === JSON.stringify(['📤 공유', '📖 교제록', '🔗 선택', '✏️ 수정', '📄 복사', '🗑']), tag + ' 카드 액션 간결 라벨 (' + ci.labels.join(' | ') + ')');
  const tops = ci.rects.map(r => r.top), bottoms = ci.rects.map(r => r.bottom), rights = ci.rects.map(r => r.right);
  const topDiff = Math.max(...tops) - Math.min(...tops), botDiff = Math.max(...bottoms) - Math.min(...bottoms);
  check(topDiff <= 2 && botDiff <= 2, tag + ' 카드 액션 전부 같은 줄 (top 차이 ' + topDiff.toFixed(2) + 'px · bottom 차이 ' + botDiff.toFixed(2) + 'px)');
  check(ci.actsWrap === 'nowrap', tag + ' 카드 액션 행 flex-wrap nowrap (' + ci.actsWrap + ')');
  check(Math.max(...rights) <= ci.innerR + 1 && Math.min(...ci.rects.map(r => r.left)) >= ci.innerL - 1, tag + ' 카드 액션 버튼이 카드 안쪽을 벗어나지 않음 (maxRight ' + Math.max(...rights).toFixed(1) + ' ≤ innerR ' + ci.innerR.toFixed(1) + ')');
  const fillRatio = ci.actsW / (ci.innerR - ci.innerL);
  check(fillRatio >= 0.97 && ci.actsW <= (ci.innerR - ci.innerL) + 1, tag + ' 카드 액션 줄이 카드 안쪽 가로 꽉 채움 (' + Math.round(fillRatio * 100) + '% · ' + ci.actsW.toFixed(1) + '/' + (ci.innerR - ci.innerL).toFixed(1) + 'px)');
  check(ci.cardSw <= ci.cardCw + 1 && ci.docSw <= ci.vw + 1 && ci.bw <= ci.vw + 1, tag + ' 일정카드·문서 가로 넘침 없음 (card ' + ci.cardSw + '≤' + ci.cardCw + ' · doc ' + ci.docSw + '≤' + ci.vw + ')');
  check(ci.footBottom <= ci.actsTop + 1 && ci.actsTop >= ci.footTop, tag + ' 작성자 줄 아래에 액션 1줄 배치 (작성자 bottom ' + ci.footBottom.toFixed(1) + ' ≤ 액션 top ' + ci.actsTop.toFixed(1) + ')');
  results.card390 = { topDiff, botDiff, fillRatio, rowH: ci.rowH, detailH: ci.detailH, innerW: ci.innerR - ci.innerL, actsW: ci.actsW };

  await page.evaluate(() => { const c = document.getElementById('ev-card-ev80_a'); if (c && c.scrollIntoView) c.scrollIntoView({ block: 'center' }); });
  await sleep(350);
  await shot('event_card_actions_1line_1225_80_390.png');

  /* ---------- 6) 360px — 라벨 1줄 · 카드 액션 1줄 · 넘침 0 ---------- */
  await page.setViewport({ width: 360, height: 800, deviceScaleFactor: 2 });
  await sleep(450);
  await page.evaluate(() => window.scrollTo(0, 0));
  await sleep(250);
  const nl360 = await navLabelInfo(page);
  check(nl360.text === '일정·교제' && nl360.rects === 1 && nl360.spanH <= 18, '360 「일정·교제」 1줄 표시 (rects ' + nl360.rects + ' · 높이 ' + nl360.spanH.toFixed(1) + 'px)');
  check(nl360.btnSw <= nl360.btnCw + 1 && nl360.spanW <= nl360.btnW + 1 && nl360.navSw <= nl360.navCw + 1, '360 하단 탭 가로 넘침 없음 (버튼 ' + nl360.btnSw + '≤' + nl360.btnCw + ' · 라벨 ' + nl360.spanW.toFixed(1) + '≤' + nl360.btnW.toFixed(1) + ')');
  ci = await cardInfo();
  const tops360 = ci.rects.map(r => r.top), rights360 = ci.rects.map(r => r.right);
  const topDiff360 = Math.max(...tops360) - Math.min(...tops360);
  check(ci.open === true && ci.n === 6 && topDiff360 <= 2, '360 카드 액션 6개 같은 줄 (top 차이 ' + topDiff360.toFixed(2) + 'px)');
  check(Math.max(...rights360) <= ci.innerR + 1, '360 카드 액션 버튼 카드 안쪽 안 넘침 (maxRight ' + Math.max(...rights360).toFixed(1) + ' ≤ innerR ' + ci.innerR.toFixed(1) + ')');
  const fill360 = ci.actsW / (ci.innerR - ci.innerL);
  check(fill360 >= 0.97 && ci.actsW <= (ci.innerR - ci.innerL) + 1, '360 카드 액션 줄 가로 꽉 채움 (' + Math.round(fill360 * 100) + '% · ' + ci.actsW.toFixed(1) + '/' + (ci.innerR - ci.innerL).toFixed(1) + 'px)');
  check(ci.cardSw <= ci.cardCw + 1 && ci.docSw <= ci.vw + 1 && ci.bw <= ci.vw + 1, '360 일정카드·문서 가로 넘침 없음 (card ' + ci.cardSw + '≤' + ci.cardCw + ' · doc ' + ci.docSw + '≤' + ci.vw + ')');
  results.card360 = { topDiff: topDiff360, fillRatio: fill360, innerW: ci.innerR - ci.innerL, actsW: ci.actsW };
  await page.setViewport({ width: w, height: h, deviceScaleFactor: 2 });

  /* ---------- 7) mock 쓰기만 발생(운영 DB 0) · 콘솔 에러 0 ---------- */
  const writes = await page.evaluate(() => window.__writes.map(x => x.m + ' ' + x.p));
  results.mockWrites = writes;
  check(writes.every(p => /^together_/.test(p.replace(/^[A-Z]+ /, ''))), tag + ' mock DB만 사용(together_* 경로) · 운영 Firebase 네트워크 차단 (' + writes.length + '건)');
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
  console.log('\n=== 1225-80 하단 탭·일정카드 액션 브라우저 검증: ' + passed + ' 통과, ' + failed + ' 실패 · 콘솔에러 ' + results.errors.length + ' · 스크린샷 ' + results.shots.length + '장 ===');
  process.exit(failed || results.errors.length ? 1 : 0);
})().catch((e) => { console.error('브라우저 테스트 예외:', e); fs.writeFileSync(REPORT, JSON.stringify(Object.assign({ error: String((e && e.stack) || e) }, results), null, 2)); process.exit(1); });
