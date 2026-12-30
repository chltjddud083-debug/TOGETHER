// 1225-91 브라우저 검증 — 동행부(TOGETHER): 교제록 공유 · 본문 입력칸 확대(모바일·PC) · 출석 날짜 잠금 · 홈 다가오는 일정 고정
//  viewport: 390×844 (모바일) · 360×640 (좁은 모바일) · 1280×800 (PC) — 로컬 mock DB만 사용(실제 Firebase 요청 0)
//  ① 교제록 카드 펼침 → 🔗 공유 클릭 → 공유 문구 확인 · navigator.share / 클립보드 복사 + 토스트
//  ② 공유 링크(?tab=fellowship&subtab=officer&fellow=rec91_o)로 진입 → 해당 카드 자동 펼침
//  ③ 본문 입력칸 확대: 모바일 390 #fBody/#fpContent 최소 280px(약 11줄) · PC 1280 폼 모달 920px/#fBody 380px · 포스터 작성 칸 넓게 · autosize
//  ④ 출석 잠금: 미래 날짜 잠김(버튼 비활성) · 오늘~10일 전 자유 · 11일 전 🔒 잠금 풀기 후 저장 · 재진입 시 잠김
//  ⑤ 홈 상단 고정 카드 #homeUpPin — 가장 가까운 일정(오늘) 표시 · 탭 → 일정 카드 펼침
//  ⑥ 콘솔 에러 0 · 실제 firebase 요청 0 · 가로 넘침 0
//  스크린샷: fellow_share_1225_91_390.png · fellow_form_tall_1225_91_390.png · fellow_form_pc_1225_91_1280.png ·
//            att_lock_future_1225_91_390.png · att_lock_unlock_1225_91_390.png · home_upcoming_pin_1225_91_390.png
// usage: node test/browser_1225_91.js
const fs = require('fs');
const path = require('path');
const http = require('http');
const puppeteer = require('/workspace/uilab/node_modules/puppeteer');

const ROOT = path.join(__dirname, '..');
const OUT = path.join(__dirname, 'shots');
const REPORT = path.join(__dirname, 'fellow_share_1225_91_report.json');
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
  m91_1: { name: '최성영', gender: 'b', role: '부서장', active: true, longAbsent: false, order: 1, district: '32구역', phone: '010-1111-0001', birth: '1996-03-04', note: '', duesType: 'worker' },
  m91_2: { name: '손탁안', gender: 'b', role: '형제차장', active: true, longAbsent: false, order: 2, district: '32구역', phone: '010-1111-0002', birth: '', note: '', duesType: 'worker' },
  m91_3: { name: '박은혜', gender: 's', role: '자매총무', active: true, longAbsent: false, order: 3, district: '12구역', phone: '010-1111-0003', birth: '', note: '', duesType: 'worker' },
  m91_4: { name: '안재혁', gender: 'b', role: '', active: true, longAbsent: false, order: 4, district: '23구역', phone: '010-1111-0004', birth: '', note: '', duesType: 'worker' },
  m91_5: { name: '박시원', gender: 'b', role: '', active: true, longAbsent: false, order: 5, district: '11구역', phone: '010-1111-0005', birth: '', note: '', duesType: 'worker' },
  m91_6: { name: '이세빈', gender: 'b', role: '', active: true, longAbsent: false, order: 6, district: '11구역', phone: '010-1111-0006', birth: '', note: '', duesType: 'worker' }
};
const fellowshipSeed = {
  rec91_d: { type: 'dept', date: '2026-12-27', title: '부서교제 (12월 송년 나눔)', place: '청년부실', body: '2026년 12월 27일 (일) 부서교제 (12월 송년 나눔)\n올 한 해 감사한 일을 나눴어요.\n기도제목: 건강과 학업', people: ['최성영b', '손탁안b', '박은혜s'], author: '최성영', authorKey: 'other91', createdAt: 9101 },
  rec91_o: { type: 'officer', date: '2026-12-20', title: '동행부 임원교제', officerType: '동행부 임원교제', officerTypeId: 'dept_off', place: '카페', body: '임원 모임 나눔 본문', people: ['최성영b', '손탁안b'], author: '최성영', authorKey: 'other91', createdAt: 9102 },
  rec91_v: { type: 'visit', date: '2026-12-15', title: '박은혜 자매 심방', place: '가정', body: '심방 나눔 본문', people: ['박은혜s'], author: '최성영', authorKey: 'other91', createdAt: 9103 }
};
const eventsSeed = {
  _types: [
    { id: 'church', name: '교회', color: '#2563eb', bg: '#dbeafe' },
    { id: 'youth', name: '청년회', color: '#16a34a', bg: '#dcfce7' },
    { id: 'together', name: '동행부', color: '#7c3aed', bg: '#ede9fe' }
  ],
  ev91_pin: { title: '수요말씀 (송년 감사 예배)', typeId: 'church', start: '2026-12-30', end: '', time: '19:30', place: '본당', note: '', author: '최성영', authorKey: 'other91', createdAt: 9105 },
  ev91_next: { title: '신년 주일 말씀 교제', typeId: 'together', start: '2027-01-04', end: '', time: '', place: '청년부실', note: '', author: '최성영', authorKey: 'other91', createdAt: 9106 }
};
const TODAY = '2026-12-30';

const results = { checks: [], errors: [], shots: [], realFb: [] };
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

  console.log('\n=== ' + tag + 'px ===');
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
  check(ver === '1225-91', tag + ' 앱 버전 1225-91 (' + ver + ')');
  await page.evaluate(async (mSeed, fSeed, eSeed) => {
    window.__db.together_members = mSeed;
    window.__db.together_fellowship = fSeed;
    window.__db.together_events = eSeed;
    window.__db.together_attendance = {};
    window.__saveMock();
    await TG.db.load();
    TG.today = () => '2026-12-30';
    TG.ui.tab = 'home'; TG.app.render();
  }, membersSeed, fellowshipSeed, eventsSeed);
  await sleep(400);

  /* ---------- 1) 홈 상단 고정 카드 — 가장 가까운 일정 ---------- */
  const pin = await page.evaluate(() => {
    const p = document.getElementById('homeUpPin');
    const card = document.getElementById('homeUpcomingEvents');
    return {
      exists: !!p, eid: p ? p.getAttribute('data-eid') : '', txt: p ? p.textContent.replace(/\s+/g, ' ').trim() : '',
      inCard: !!(p && card && card.contains(p)), first: !!(card && document.getElementById('app').querySelector('.home-hero').compareDocumentPosition(card) & 4),
      bodyHidden: !!(document.getElementById('homeUpBody') && document.getElementById('homeUpBody').hidden),
      btnOnclick: document.getElementById('homeUpPinBtn') ? document.getElementById('homeUpPinBtn').getAttribute('onclick') : ''
    };
  });
  check(pin.exists && pin.eid === 'ev91_pin', tag + ' 홈 상단 고정 카드 #homeUpPin — 가장 가까운 오늘 일정(ev91_pin)');
  check(pin.txt.indexOf('📌 가장 가까운 일정') >= 0 && pin.txt.indexOf('수요말씀 (송년 감사 예배)') >= 0, tag + ' 고정 카드 — 배지 + 제목 «수요말씀 (송년 감사 예배)»');
  check(pin.txt.indexOf('12/30 (수)') >= 0 && pin.txt.indexOf('오늘') >= 0 && pin.txt.indexOf('19:30') >= 0 && pin.txt.indexOf('본당') >= 0, tag + ' 고정 카드 — 날짜 12/30 (수) · 오늘 배지 · 19:30 · 본당');
  check(pin.inCard && pin.first && pin.bodyHidden, tag + ' 고정 카드는 홈 최상단 #homeUpcomingEvents 안 · 접힌 상태에서도 표시');
  await overflow('홈 상단 고정 카드');
  await shot('home_upcoming_pin_1225_91_390.png');
  await page.click('#homeUpPinBtn');
  await wait(() => { const c = document.getElementById('ev-card-ev91_pin'); return c && c.classList.contains('open') && TG.ui.tab === 'fellowship'; }, 6000);
  await sleep(300);
  const pinOpen = await page.evaluate(() => ({ tab: TG.ui.tab, ft: TG.ui.fellowshipType, open: TG.events.isCardOpen('ev91_pin'), detail: document.getElementById('ev-card-ev91_pin').querySelector('.ev-card-detail').hidden }));
  check(pinOpen.tab === 'fellowship' && pinOpen.ft === 'events' && pinOpen.open === true && pinOpen.detail === false, tag + ' 고정 카드 탭 → 교제록 › 일정 탭 · 해당 일정 카드 펼침');

  /* ---------- 2) 교제록 카드 🔗 공유 — 펼침 → 공유 문구 · navigator.share / 클립보드 폴백 ---------- */
  await page.evaluate(() => { TG.fellowship.setType('dept'); });
  await wait(() => !!document.querySelector('.fcard[data-id="rec91_d"] .fcard-sum'), 6000);
  await sleep(250);
  const beforeShare = await page.evaluate(() => {
    const c = document.querySelector('.fcard[data-id="rec91_d"]');
    return { open: c.classList.contains('open'), shareHidden: !document.getElementById('fShare_rec91_d') };
  });
  check(beforeShare.open === false, tag + ' 부서교제록 카드 기본 접힘');
  await page.click('.fcard[data-id="rec91_d"] .fcard-sum');
  await wait(() => { const c = document.querySelector('.fcard[data-id="rec91_d"]'); return c && c.classList.contains('open') && !c.querySelector('.fcard-detail').hidden; }, 5000);
  await sleep(300);
  const shareBtn = await page.evaluate(() => {
    const b = document.getElementById('fShare_rec91_d');
    if (!b) return null;
    const r = b.getBoundingClientRect();
    return { text: b.textContent.trim(), visible: r.width > 0 && r.height > 0, onclick: b.getAttribute('onclick') || '', sw: document.documentElement.scrollWidth, iw: window.innerWidth };
  });
  check(!!shareBtn && shareBtn.text === '🔗 공유' && shareBtn.visible, tag + ' 교제록 카드 펼침 → 🔗 공유 버튼 보임');
  check(!!shareBtn && shareBtn.onclick.indexOf('event.stopPropagation()') >= 0 && shareBtn.onclick.indexOf("shareRecord('rec91_d')") >= 0, tag + ' 🔗 공유 버튼 — stopPropagation + shareRecord');
  check(!!shareBtn && shareBtn.sw <= shareBtn.iw + 1, tag + ' 부서교제록 카드(펼침·공유 버튼 포함) 가로 넘침 없음 (' + (shareBtn ? shareBtn.sw : '') + ')');

  /* navigator.share 지원 → 시스템 공유 시트 */
  await page.evaluate(() => {
    window.__shareCalls = []; window.__copied = null;
    Object.defineProperty(navigator, 'share', { configurable: true, value: async (p) => { window.__shareCalls.push(p); } });
  });
  const w0 = await writesNow();
  await page.click('#fShare_rec91_d');
  await wait(() => window.__shareCalls && window.__shareCalls.length === 1, 5000);
  const sh = await page.evaluate(() => window.__shareCalls[0]);
  const EXP_URL = 'https://chltjddud083-debug.github.io/TOGETHER/?tab=fellowship&subtab=dept&fellow=rec91_d';
  check(!!sh && sh.url === EXP_URL, tag + ' 공유(navigator.share) — 딥링크 URL ?tab=fellowship&subtab=dept&fellow=rec91_d');
  check(!!sh && sh.title === '동행부 부서교제록 · 부서교제 (12월 송년 나눔)', tag + ' 공유 제목 «' + (sh && sh.title) + '»');
  check(!!sh && sh.text.indexOf('📖 동행부 부서교제록') >= 0 && sh.text.indexOf('📅 2026년 12월 27일 (일)') >= 0 && sh.text.indexOf('📌 부서교제 (12월 송년 나눔)') >= 0, tag + ' 공유 문구 — 헤더·날짜·제목');
  check(!!sh && sh.text.indexOf('👥 참석 3명 — 최성영b, 손탁안b, 박은혜s') >= 0 && sh.text.indexOf('📍 청년부실') >= 0, tag + ' 공유 문구 — 참석 3명·이름 · 장소');
  check(!!sh && sh.text.indexOf('💬 올 한 해 감사한 일을 나눴어요.') >= 0 && sh.text.indexOf('2026년 12월 27일 (일) 부서교제 (12월 송년 나눔)') < 0, tag + ' 공유 문구 — 본문(자동 날짜·제목 첫 줄 제거)');
  check(!!sh && sh.text.indexOf('✍️ 작성자 최성영') >= 0 && sh.text.indexOf('http') < 0, tag + ' 공유 문구 — 작성자 · 요약 텍스트에 URL 중복 없음');
  check(await writesNow() === w0, tag + ' 공유 클릭 시 DB 쓰기 0건');

  /* 미지원 → 클립보드 복사 + 토스트 */
  await page.evaluate(() => {
    Object.defineProperty(navigator, 'share', { configurable: true, value: undefined });
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: async (t) => { window.__copied = t; } } });
  });
  await clearToasts();
  await page.click('#fShare_rec91_d');
  await wait(() => !!window.__copied, 5000);
  await sleep(350);
  const cl = await page.evaluate(() => ({ copied: window.__copied, toast: document.getElementById('toastRoot').textContent }));
  check(cl.copied.indexOf('📖 동행부 부서교제록') >= 0 && cl.copied.indexOf('👥 참석 3명 — 최성영b, 손탁안b, 박은혜s') >= 0 && cl.copied.indexOf('🔗 앱에서 보기\n' + EXP_URL) >= 0, tag + ' 공유(미지원) → 클립보드 복사(문구 + 앱에서 보기 링크)');
  check(cl.toast.indexOf('교제록 링크를 복사했어요') >= 0, tag + ' 공유 복사 토스트 안내 («' + cl.toast.slice(0, 40) + '»)');
  await page.evaluate(() => { try { document.getElementById('fShare_rec91_d').scrollIntoView({ block: 'center' }); } catch (e) {} });
  await sleep(200);
  await shot('fellow_share_1225_91_390.png');
  check(await writesNow() === w0, tag + ' 공유(클립보드 폴백)도 DB 쓰기 0건');

  /* 임원교제·심방교제 카드에도 🔗 공유 + 문구 */
  await page.evaluate(() => { TG.fellowship.setType('officer'); });
  await wait(() => !!document.querySelector('.fcard[data-id="rec91_o"] .fcard-sum'), 5000);
  await page.click('.fcard[data-id="rec91_o"] .fcard-sum');
  await wait(() => { const c = document.querySelector('.fcard[data-id="rec91_o"]'); return c && c.classList.contains('open'); }, 4000);
  await sleep(200);
  await clearToasts();
  await page.evaluate(() => { window.__copied = null; });
  await page.click('#fShare_rec91_o');
  await wait(() => !!window.__copied, 5000);
  const clO = await page.evaluate(() => window.__copied);
  check(clO.indexOf('📖 동행부 임원교제록') >= 0 && clO.indexOf('👥 참석 2명 — 최성영b, 손탁안b') >= 0 && clO.indexOf('?tab=fellowship&subtab=officer&fellow=rec91_o') >= 0, tag + ' 임원교제록 🔗 공유 — 문구·참석자·딥링크');
  await page.evaluate(() => { TG.fellowship.setType('visit'); });
  await wait(() => !!document.querySelector('.fcard[data-id="rec91_v"] .fcard-sum'), 5000);
  await page.click('.fcard[data-id="rec91_v"] .fcard-sum');
  await wait(() => { const c = document.querySelector('.fcard[data-id="rec91_v"]'); return c && c.classList.contains('open'); }, 4000);
  await sleep(200);
  await clearToasts();
  await page.evaluate(() => { window.__copied = null; });
  await page.click('#fShare_rec91_v');
  await wait(() => !!window.__copied, 5000);
  const clV = await page.evaluate(() => window.__copied);
  check(clV.indexOf('📖 동행부 심방교제록') >= 0 && clV.indexOf('👥 참석 1명 — 박은혜s') >= 0 && clV.indexOf('?tab=fellowship&subtab=visit&fellow=rec91_v') >= 0, tag + ' 심방교제록 🔗 공유 — 문구·참석자·딥링크');

  /* 360px 가로 넘침 점검 */
  await page.setViewport({ width: 360, height: 640, deviceScaleFactor: 2 });
  await page.evaluate(() => { TG.fellowship.open = {}; TG.fellowship.setType('dept'); });
  await wait(() => !!document.querySelector('.fcard[data-id="rec91_d"] .fcard-sum'), 5000);
  await page.click('.fcard[data-id="rec91_d"] .fcard-sum');
  await wait(() => { const c = document.querySelector('.fcard[data-id="rec91_d"]'); return c && c.classList.contains('open'); }, 4000);
  await sleep(350);
  const ov360 = await page.evaluate(() => ({ sw: document.documentElement.scrollWidth, iw: window.innerWidth, bw: document.body.scrollWidth, open: document.querySelector('.fcard[data-id="rec91_d"]').classList.contains('open') }));
  check(ov360.open && ov360.sw <= ov360.iw + 1 && ov360.bw <= ov360.iw + 1, '360 부서교제록 카드(펼침·🔗 공유) 가로 넘침 없음 (' + ov360.sw + ' ≤ ' + ov360.iw + ')');
  await page.setViewport({ width: w, height: h, deviceScaleFactor: 2 });
  await sleep(200);

  /* ---------- 3) 공유 링크로 진입(새로고침) → 해당 카드 자동 펼침 ---------- */
  await page.goto(base + '?tab=fellowship&subtab=officer&fellow=rec91_o', { waitUntil: 'domcontentloaded', timeout: 15000 });
  await wait(() => { const c = document.querySelector('.fcard[data-id="rec91_o"]'); return c && c.classList.contains('open') && TG.ui.tab === 'fellowship'; }, 10000);
  await sleep(450);
  const dl = await page.evaluate(() => {
    const c = document.querySelector('.fcard[data-id="rec91_o"]');
    return {
      tab: TG.ui.tab, ft: TG.ui.fellowshipType, search: location.search, open: TG.fellowship.isCardOpen('rec91_o'),
      cls: c ? c.className : '', hidden: c ? c.querySelector('.fcard-detail').hidden : null,
      pending: TG.app.pendingFellow, inView: c ? (function () { const r = c.getBoundingClientRect(); return r.bottom > 0 && r.top < window.innerHeight; })() : false
    };
  });
  check(dl.tab === 'fellowship' && dl.ft === 'officer' && dl.open === true && dl.hidden === false, tag + ' 공유 링크(?fellow=rec91_o) 진입 → 임원교제 탭 · 해당 카드 자동 펼침');
  check(dl.search === '' && dl.pending === '', tag + ' 공유 링크 처리 후 쿼리 정리 · pending 해제');
  check(dl.inView, tag + ' 공유 링크로 연 카드가 화면 안으로 스크롤됨');
  await overflow('공유 링크로 연 임원교제록 카드');
  await page.evaluate(() => { TG.today = () => '2026-12-30'; });

  /* ---------- 4) 교제록 본문 입력칸 확대 — 모바일 390 ---------- */
  await page.evaluate(() => { TG.fellowship.openForm('visit', 'rec91_v'); });
  await page.waitForSelector('#fBody', { timeout: 6000 });
  await sleep(350);
  const form390 = await page.evaluate(() => {
    const b = document.getElementById('fBody'), t = document.getElementById('fTitle');
    const rb = b.getBoundingClientRect(), rt = t ? t.getBoundingClientRect() : { height: 0 };
    const cs = getComputedStyle(b);
    return { h: rb.height, w: rb.width, th: rt.height, tw: rt.width, rows: b.getAttribute('rows'), minH: cs.minHeight, fs: cs.fontSize, lh: cs.lineHeight, mw: document.getElementById('fFormModal').getBoundingClientRect().width };
  });
  const lines390 = form390.h / parseFloat(form390.lh);
  check(form390.rows === '10' && form390.h >= 270 && lines390 >= 10, tag + ' 심방교제록 폼 #fBody 높이 ' + Math.round(form390.h) + 'px (≈' + lines390.toFixed(1) + '줄 · rows=10 · min-height ' + form390.minH + ')');
  check(form390.h >= form390.th * 5, tag + ' 본문 칸이 제목 칸보다 확실히 큼 (본문 ' + Math.round(form390.h) + 'px vs 제목 ' + Math.round(form390.th) + 'px)');
  check(form390.w >= 330, tag + ' 모바일 #fBody 폭 ' + Math.round(form390.w) + 'px (화면 폭 꽉)');
  /* 길게 입력 → autosize */
  const longTxt = Array.from({ length: 22 }, (_, i) => (i + 1) + '째 줄 — 교제 나눔과 기도제목을 길게 적어 봅니다.').join('\n');
  const hBefore = form390.h;
  await setVal('#fBody', longTxt);
  await sleep(250);
  const form390b = await page.evaluate(() => {
    const b = document.getElementById('fBody');
    return { h: b.getBoundingClientRect().height, sh: b.scrollHeight, ch: b.clientHeight, sw: document.documentElement.scrollWidth, iw: window.innerWidth };
  });
  check(form390b.h > hBefore && form390b.h <= Math.ceil(844 * 0.55) + 2, tag + ' 긴 글 입력 → #fBody 자동 확장 ' + Math.round(hBefore) + 'px → ' + Math.round(form390b.h) + 'px (max 55vh)');
  check(form390b.sw <= form390b.iw + 1, tag + ' 긴 글 입력한 교제록 폼 가로 넘침 없음 (' + form390b.sw + ' ≤ ' + form390b.iw + ')');
  await page.evaluate(() => { try { document.getElementById('fBody').scrollIntoView({ block: 'center' }); } catch (e) {} });
  await sleep(250);
  await shot('fellow_form_tall_1225_91_390.png');
  await page.evaluate(() => TG.closeModal());
  await wait(() => !document.getElementById('fBody'), 4000);
  await sleep(250);

  /* 부서교제록 포스터 통합 화면 — 모바일 #fpContent */
  await page.evaluate(() => { TG.fellowship.startEdit('dept', 'rec91_d'); });
  await page.waitForSelector('#fpContent', { timeout: 8000 });
  await sleep(500);
  const pos390 = await page.evaluate(() => {
    const b = document.getElementById('fpContent');
    const r = b.getBoundingClientRect(), cs = getComputedStyle(b);
    return { h: r.height, w: r.width, rows: b.getAttribute('rows'), minH: cs.minHeight, lh: cs.lineHeight, sw: document.documentElement.scrollWidth, iw: window.innerWidth };
  });
  check(pos390.rows === '10' && pos390.h >= 270, tag + ' 부서교제록 포스터 #fpContent 높이 ' + Math.round(pos390.h) + 'px (rows=10 · min-height ' + pos390.minH + ')');
  await setVal('#fpContent', longTxt);
  await sleep(250);
  const pos390b = await page.evaluate(() => {
    const b = document.getElementById('fpContent');
    return { h: b.getBoundingClientRect().height, sw: document.documentElement.scrollWidth, iw: window.innerWidth };
  });
  check(pos390b.h > pos390.h && pos390b.h <= Math.ceil(844 * 0.55) + 2, tag + ' 포스터 교제 내용 긴 글 → 자동 확장 ' + Math.round(pos390.h) + 'px → ' + Math.round(pos390b.h) + 'px');
  check(pos390b.sw <= pos390b.iw + 1, tag + ' 부서교제록 포스터(긴 본문) 가로 넘침 없음 (' + pos390b.sw + ' ≤ ' + pos390b.iw + ')');
  await page.evaluate(() => { try { document.getElementById('fpContent').scrollIntoView({ block: 'center' }); } catch (e) {} });
  await sleep(200);
  await page.evaluate(() => { const b = document.getElementById('fpClose'); if (b) b.click(); });
  await wait(() => !document.getElementById('fpContent'), 5000);
  await sleep(250);

  /* ---------- 5) PC 1280×800 — 폼 폭·본문 칸 확대 ---------- */
  await page.setViewport({ width: 1280, height: 800, deviceScaleFactor: 1 });
  await sleep(300);
  await page.evaluate(() => { TG.fellowship.openForm('visit', 'rec91_v'); });
  await page.waitForSelector('#fBody', { timeout: 6000 });
  await sleep(350);
  const formPC = await page.evaluate(() => {
    const b = document.getElementById('fBody');
    const r = b.getBoundingClientRect(), cs = getComputedStyle(b);
    const mb = document.getElementById('fFormModal').getBoundingClientRect();
    return { h: r.height, w: r.width, mw: mb.width, mh: mb.height, minH: cs.minHeight, fs: cs.fontSize, lh: cs.lineHeight, sw: document.documentElement.scrollWidth, iw: window.innerWidth };
  });
  const linesPC = formPC.h / parseFloat(formPC.lh);
  check(formPC.mw >= 860, '1280 PC 교제록 폼 모달 폭 ' + Math.round(formPC.mw) + 'px (≥860 · #fFormModal 920px)');
  check(formPC.h >= 360 && linesPC >= 12, '1280 PC #fBody 높이 ' + Math.round(formPC.h) + 'px (≈' + linesPC.toFixed(1) + '줄 · min-height ' + formPC.minH + ' · font ' + formPC.fs + ')');
  check(formPC.w >= 700, '1280 PC #fBody 폭 ' + Math.round(formPC.w) + 'px');
  check(formPC.sw <= formPC.iw + 1, '1280 PC 교제록 폼 가로 넘침 없음 (' + formPC.sw + ' ≤ ' + formPC.iw + ')');
  await setVal('#fBody', longTxt);
  await sleep(250);
  await page.evaluate(() => { try { document.getElementById('fBody').scrollIntoView({ block: 'center' }); } catch (e) {} });
  await sleep(250);
  const pcAfter = await page.evaluate(() => { const b = document.getElementById('fBody'); return { h: b.getBoundingClientRect().height, sh: b.scrollHeight, ch: b.clientHeight }; });
  check(pcAfter.h >= formPC.h, '1280 PC 긴 글 입력 → #fBody ' + Math.round(formPC.h) + 'px → ' + Math.round(pcAfter.h) + 'px (위아래 스크롤)');
  await shot('fellow_form_pc_1225_91_1280.png');
  await page.evaluate(() => TG.closeModal());
  await wait(() => !document.getElementById('fBody'), 4000);
  await sleep(250);
  /* PC 포스터 통합 화면 — 작성 칸 넓게 */
  await page.evaluate(() => { TG.fellowship.startEdit('dept', 'rec91_d'); });
  await page.waitForSelector('#fpContent', { timeout: 8000 });
  await sleep(500);
  const posPC = await page.evaluate(() => {
    const b = document.getElementById('fpContent'), f = document.querySelector('.fp-form');
    const r = b.getBoundingClientRect(), rf = f.getBoundingClientRect(), rp = document.querySelector('.fp-panel').getBoundingClientRect();
    return { h: r.height, w: r.width, fw: rf.width, pw: rp.width, minH: getComputedStyle(b).minHeight, lh: getComputedStyle(b).lineHeight, sw: document.documentElement.scrollWidth, iw: window.innerWidth };
  });
  check(posPC.pw >= 1200 && posPC.fw >= 560, '1280 PC 포스터 패널 ' + Math.round(posPC.pw) + 'px · 작성 칸 ' + Math.round(posPC.fw) + 'px (1.1fr)');
  check(posPC.h >= 360 && posPC.w >= 540, '1280 PC #fpContent 높이 ' + Math.round(posPC.h) + 'px · 폭 ' + Math.round(posPC.w) + 'px');
  check(posPC.sw <= posPC.iw + 1, '1280 PC 포스터 가로 넘침 없음 (' + posPC.sw + ' ≤ ' + posPC.iw + ')');
  await page.evaluate(() => { const b = document.getElementById('fpClose'); if (b) b.click(); });
  await wait(() => !document.getElementById('fpContent'), 5000);
  await page.setViewport({ width: w, height: h, deviceScaleFactor: 2 });
  await sleep(300);

  /* ---------- 6) 출석체크 날짜 잠금 ---------- */
  await page.evaluate(() => { TG.today = () => '2026-12-30'; TG.app.go('meeting'); TG.attendance.setView('check'); });
  await page.waitForSelector('#attMainList .att-row', { timeout: 6000 });
  await sleep(250);
  /* 미래(12/31) — 잠김 */
  await page.evaluate(() => { TG.attendance.setCheckDate('2026-12-31'); });
  await sleep(300);
  const fut = await page.evaluate(() => {
    const btns = Array.from(document.querySelectorAll('#attMainList .att-btn'));
    return { locked: TG.attendance.isCheckLocked(), banner: (document.getElementById('attLockBanner') || {}).textContent || '', allDis: btns.length > 0 && btns.every(b => b.disabled), cnt: btns.length, unlock: !!document.getElementById('attUnlockBtn'), allP: document.getElementById('allPresentBtn') ? document.getElementById('allPresentBtn').disabled : null, sw: document.documentElement.scrollWidth, iw: window.innerWidth };
  });
  check(fut.locked === true && fut.banner.indexOf('아직 오지 않은 날짜') >= 0, tag + ' 미래 날짜(12/31) 잠김 — 배너 «아직 오지 않은 날짜»');
  check(fut.allDis && fut.cnt > 0 && fut.allP === true, tag + ' 미래 날짜 출석 버튼 ' + fut.cnt + '개 전부 비활성 · 전체 출석 비활성');
  check(fut.unlock === false, tag + ' 미래 날짜는 잠금 풀기 버튼 없음(자정 지나면 자동 해제)');
  await overflow('출석체크(미래 날짜 잠김)');
  await page.evaluate(() => { try { window.scrollTo(0, 0); } catch (e) {} });
  await shot('att_lock_future_1225_91_390.png');
  /* 비활성 버튼 클릭 → 저장 안 됨 */
  const wa = await writesNow();
  await page.evaluate(() => { const b = document.querySelector('#attMainList .att-btn.present'); if (b && !b.disabled) b.click(); });
  await sleep(300);
  const futDb = await page.evaluate(() => window.__getPath('together_attendance/2026-12-31'));
  check(futDb === null && await writesNow() === wa, tag + ' 미래 날짜 — 버튼 비활성으로 클릭해도 출석 저장 0건');

  /* 오늘 · 10일 전 — 잠금 없음 */
  await page.evaluate(() => { TG.attendance.setCheckDate('2026-12-30'); });
  await sleep(250);
  const tdy = await page.evaluate(() => ({ locked: TG.attendance.isCheckLocked(), banner: !!document.getElementById('attLockBanner'), dis: Array.from(document.querySelectorAll('#attMainList .att-btn')).some(b => b.disabled) }));
  check(tdy.locked === false && tdy.banner === false && tdy.dis === false, tag + ' 오늘(12/30) — 잠금 없이 바로 체크 가능');
  await page.evaluate(() => { TG.attendance.setCheckDate('2026-12-20'); });
  await sleep(250);
  const ten = await page.evaluate(() => ({ locked: TG.attendance.isCheckLocked(), banner: !!document.getElementById('attLockBanner'), dis: Array.from(document.querySelectorAll('#attMainList .att-btn')).some(b => b.disabled) }));
  check(ten.locked === false && ten.banner === false && ten.dis === false, tag + ' 오늘부터 10일 전(12/20) — 잠금 없이 바로 체크 가능');

  /* 11일 전(12/19) — 잠김 → 🔒 잠금 풀기 → 체크 저장 */
  await page.evaluate(() => { TG.attendance.setCheckDate('2026-12-19'); });
  await sleep(300);
  const oldL = await page.evaluate(() => {
    const btns = Array.from(document.querySelectorAll('#attMainList .att-btn'));
    return { locked: TG.attendance.isCheckLocked(), banner: (document.getElementById('attLockBanner') || {}).textContent || '', allDis: btns.every(b => b.disabled), unlock: (document.getElementById('attUnlockBtn') || {}).textContent || '' };
  });
  check(oldL.locked === true && oldL.banner.indexOf('오래된 날짜') >= 0 && oldL.allDis, tag + ' 11일 전(12/19) — 🔒 잠김 · 출석 버튼 비활성');
  check(oldL.unlock.indexOf('잠금 풀기') >= 0, tag + ' 오래된 날짜 — 🔒 잠금 풀기 버튼 표시');
  await page.click('#attUnlockBtn');
  await wait(() => { const b = document.querySelector('#attMainList .att-btn'); return b && !b.disabled; }, 5000);
  await sleep(350);
  const oldU = await page.evaluate(() => ({
    locked: TG.attendance.isCheckLocked(), banner: (document.getElementById('attLockBanner') || {}).textContent || '',
    dis: Array.from(document.querySelectorAll('#attMainList .att-btn')).some(b => b.disabled), relock: !!document.getElementById('attRelockBtn'),
    sw: document.documentElement.scrollWidth, iw: window.innerWidth
  }));
  check(oldU.locked === false && oldU.banner.indexOf('잠금을 풀었습니다') >= 0 && oldU.dis === false && oldU.relock, tag + ' 🔒 잠금 풀기 클릭 → 편집 가능(버튼 활성 · «잠금을 풀었습니다»)');
  await overflow('출석체크(잠금 해제 후)');
  await page.evaluate(() => { try { window.scrollTo(0, 0); } catch (e) {} });
  await shot('att_lock_unlock_1225_91_390.png');
  await page.click('#attMainList .att-row[data-mid="m91_1"] .att-btn.present');
  await wait(() => window.__getPath('together_attendance/2026-12-19/sat/m91_1') === true, 6000);
  await sleep(300);
  const saved = await page.evaluate(() => ({ v: window.__getPath('together_attendance/2026-12-19/sat/m91_1'), locked: TG.attendance.isCheckLocked() }));
  check(saved.v === true && saved.locked === false, tag + ' 잠금 해제 후 출석 클릭 → 저장됨(2026-12-19/sat/m91_1=true) · 같은 화면에서 잠금 유지');
  /* 다시 잠그기 */
  await page.click('#attRelockBtn');
  await wait(() => !!document.getElementById('attUnlockBtn'), 5000);
  await sleep(250);
  const rel = await page.evaluate(() => ({ locked: TG.attendance.isCheckLocked(), dis: document.querySelector('#attMainList .att-btn').disabled }));
  check(rel.locked === true && rel.dis === true, tag + ' 🔒 다시 잠그기 → 잠김 복귀 · 버튼 비활성');
  /* 잠금 해제 → 다른 탭 갔다 오면 기본 잠김 */
  await page.click('#attUnlockBtn');
  await wait(() => { const b = document.querySelector('#attMainList .att-btn'); return b && !b.disabled; }, 5000);
  await page.evaluate(() => { TG.app.go('home'); });
  await sleep(250);
  await page.evaluate(() => { TG.app.go('meeting'); });
  await sleep(350);
  const re = await page.evaluate(() => ({ locked: TG.attendance.isCheckLocked(), dis: document.querySelector('#attMainList .att-btn').disabled, unlockBtn: !!document.getElementById('attUnlockBtn') }));
  check(re.locked === true && re.dis === true && re.unlockBtn, tag + ' 화면 재진입(다른 탭 갔다 오기) → 기본 잠김');

  /* ---------- 7) 콘솔 에러 0 · 실제 Firebase 요청 0 ---------- */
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
    await run(browser, base);
  } finally {
    await browser.close(); srv.close();
  }
  const passed = results.checks.filter((c) => c.ok).length, failed = results.checks.filter((c) => !c.ok).length;
  results.summary = { passed, failed, total: results.checks.length };
  fs.writeFileSync(REPORT, JSON.stringify(results, null, 2));
  console.log('\n=== 1225-91 교제록 공유·본문 칸 확대·출석 잠금·홈 일정 고정 브라우저 검증: ' + passed + ' 통과, ' + failed + ' 실패 · 콘솔에러 ' + results.errors.length + ' · 실제 Firebase 요청 ' + results.realFb.length + ' · 스크린샷 ' + results.shots.length + '장 ===');
  process.exit(failed || results.errors.length || results.realFb.length ? 1 : 0);
})().catch((e) => { console.error('브라우저 테스트 예외:', e); fs.writeFileSync(REPORT, JSON.stringify(Object.assign({ error: String((e && e.stack) || e) }, results), null, 2)); process.exit(1); });
