// 1225-81 브라우저 검증 — 동행부(TOGETHER): 공유 링크 → 설치 웹앱(PWA/WebAPK) 직행 (인앱 브라우저 intent:// 자동 이동 + 「앱으로 열기」 배너)
//  viewport: 390×844 (+360 가로 넘침 점검) · 로컬 mock DB만 사용(Firebase 실제 DB 쓰기 0)
//  - 일반 Chrome: #tgInappBar 없음 · manifest(scope/start_url/display/id/launch_handler/handle_links) 확인
//  - 일정카드 공유: navigator.share 페이로드 URL = C.link.event(id) = https://…/TOGETHER/?event=<id> · 클립보드 폴백도 같은 링크
//  - 카톡 Android 인앱 UA(?event=ev81_a#sec81): intent:// 자동 이동 1회(스파이) + 배너 · 쿼리·해시 보존 · 딥링크 카드 열림 · 쿼리 정리 후에도 버튼 href 유지
//  - 네이버 Android 인앱 UA: 자동 이동 + 「앱으로 열기」
//  - 카톡 iOS 인앱 UA: intent 없음 · 자동 이동 0 · 「카톡 밖에서 열기」 안내 배너
//  - ?nointent=1 · standalone(display-mode: standalone) · 일반 Chrome: 배너·자동 이동 없음
//  - 같은 링크 재진입 자동 이동 1회 가드 · 다른 링크는 다시 시도 · ✕ 닫기
//  - 콘솔 에러 0 · 가로 넘침 0 · 앱 버전 1225-81
//  - 스크린샷: inapp_banner_kakao_1225_81_390.png · inapp_banner_ios_1225_81_390.png
// usage: node test/browser_1225_81.js
const fs = require('fs');
const path = require('path');
const http = require('http');
const puppeteer = require('/workspace/uilab/node_modules/puppeteer');

const ROOT = path.join(__dirname, '..');
const OUT = path.join(__dirname, 'shots');
const REPORT = path.join(__dirname, 'inapp_link_1225_81_report.json');
const CHROME = '/workspace/.cache/puppeteer/chrome/linux-160.0.8195.19/chrome-linux64/chrome';
const MIME = { '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'application/javascript; charset=utf-8', '.json': 'application/json', '.webmanifest': 'application/manifest+json', '.png': 'image/png', '.jpg': 'image/jpeg', '.svg': 'image/svg+xml' };

function serve(root) {
  return new Promise((res) => {
    const srv = http.createServer((q, r) => {
      const u = decodeURIComponent(q.url.split('?')[0]);
      const rel = u === '/' ? '/index.html' : u;
      const file = path.join(root, path.normalize(rel).replace(/^(\.+[\\/\\\\])+/, ''));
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
  'm_d1_09': { name: '선가영', gender: 's', role: '자매차장', active: true, longAbsent: false, longAbsentReason: '', order: 3, district: '31구역', phone: '010-1111-0010', birth: '', note: '', duesType: 'worker', userKey: '' }
};
const eventsSeed = {
  _types: [
    { id: 'church', name: '교회', color: '#2563eb', bg: '#dbeafe' },
    { id: 'youth', name: '청년회', color: '#16a34a', bg: '#dcfce7' },
    { id: 'together', name: '동행부', color: '#7c3aed', bg: '#ede9fe' }
  ],
  ev81_a: { title: '신년 주일 말씀 교제', typeId: 'church', start: '2026-12-31', end: '', time: '10:00', place: '본당', note: '연말 감사 나눔', author: '최성영', createdAt: 1, updatedAt: 1 },
  ev81_b: { title: '청년회 송년 모임', typeId: 'youth', start: '2026-12-30', end: '', time: '19:00', place: '청년부실', note: '', author: '최성영', createdAt: 2, updatedAt: 2 }
};

const UA = {
  kakaoA: 'Mozilla/5.0 (Linux; Android 14; SM-S918N) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/124.0.6367.82 Mobile Safari/537.36; KAKAOTALK 10.4.0',
  kakaoI: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 KAKAOTALK 10.4.0',
  naver: 'Mozilla/5.0 (Linux; Android 14; SM-S918N) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/124.0.6367.82 Mobile Safari/537.36 NAVER(inapp; search; 1400; 2.20.0)',
  chromeA: 'Mozilla/5.0 (Linux; Android 14; SM-S918N) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.6367.82 Mobile Safari/537.36'
};

const results = { checks: [], errors: [], shots: [] };
function check(ok, msg) { results.checks.push({ ok: !!ok, msg }); console.log('  ' + (ok ? '✓' : '✗') + ' ' + msg); }

/* display-mode: standalone(설치된 앱) 환경 흉내 — matchMedia 만 바꾼다 */
function emulateStandalone() {
  try {
    const orig = window.matchMedia ? window.matchMedia.bind(window) : null;
    window.matchMedia = function (q) {
      if (String(q || '').indexOf('display-mode: standalone') >= 0 || String(q || '').indexOf('display-mode: minimal-ui') >= 0) {
        return { matches: true, media: String(q), onchange: null, addListener() {}, removeListener() {}, addEventListener() {}, removeEventListener() {}, dispatchEvent() { return false; } };
      }
      if (orig) return orig(q);
      return { matches: false, media: String(q), onchange: null, addListener() {}, removeListener() {}, addEventListener() {}, removeEventListener() {}, dispatchEvent() { return false; } };
    };
  } catch (e) {}
}

/* 페이지의 inappGo 를 스파이로 바꿔 intent:// 자동 이동을 실제 내비게이션 없이 기록 */
function installIntentSpy() {
  window.__intentCalls = [];
  document.addEventListener('DOMContentLoaded', function () {
    try {
      if (window.TG && TG.app) {
        TG.app.inappGo = function (u) { window.__intentCalls.push(String(u)); };
      }
    } catch (e) {}
  });
}

/* 앱의 C.link.intentUrl 과 같은 규칙: package 미지정 · 해시는 쿼리 h=… 로 · 원래 주소는 fallback */
function intentExpect(entry) {
  const u = new URL(entry);
  let search = u.search || '';
  const hash = String(u.hash || '').replace(/^#/, '');
  if (hash) {
    const qi = hash.indexOf('?');
    const name = qi >= 0 ? hash.slice(0, qi) : hash;
    const extra = [];
    if (name) extra.push('h=' + encodeURIComponent(name));
    if (qi >= 0) hash.slice(qi + 1).split('&').forEach((kv) => { if (kv) extra.push(kv); });
    search += (search ? '&' : '?') + extra.join('&');
  }
  return 'intent://' + u.host + u.pathname + search + '#Intent;scheme=' + u.protocol.replace(':', '') +
    ';action=android.intent.action.VIEW;category=android.intent.category.BROWSABLE;S.browser_fallback_url=' + encodeURIComponent(u.href) + ';end';
}

async function newPage(browser, ua, spy) {
  const page = await browser.newPage();
  const errs = [];
  page.on('console', (m) => { if (m.type() === 'error') errs.push('console: ' + m.text().slice(0, 300)); });
  page.on('pageerror', (e) => errs.push('pageerror: ' + String((e && e.message) || e).slice(0, 300)));
  if (ua) await page.setUserAgent(ua);
  await page.setViewport({ width: 390, height: 844, deviceScaleFactor: 2 });
  await page.evaluateOnNewDocument(stubPage);
  if (spy) await page.evaluateOnNewDocument(installIntentSpy);
  await page.setRequestInterception(true);
  page.on('request', (req) => { const u = req.url(); if (/^http:\/\/127\.0\.0\.1/.test(u) || /^data:/.test(u) || /^blob:/.test(u)) req.continue().catch(() => {}); else req.abort().catch(() => {}); });
  return { page, errs };
}

async function waitApp(page) {
  await page.waitForSelector('#appShell', { visible: true, timeout: 12000 });
  await page.waitForFunction(() => window.TG && TG.auth && TG.auth.me && TG.auth.me() && TG.dataLoaded, { timeout: 12000 }).catch(() => {});
  await sleep(500);
}

async function bannerInfo(page) {
  return page.evaluate(() => {
    const bar = document.getElementById('tgInappBar');
    if (!bar) return { exists: false, docSw: document.documentElement.scrollWidth, vw: window.innerWidth };
    const a = document.getElementById('tgInappOpen');
    const br = bar.getBoundingClientRect();
    const ar = a ? a.getBoundingClientRect() : null;
    const cr = document.getElementById('tgInappClose') ? document.getElementById('tgInappClose').getBoundingClientRect() : null;
    return {
      exists: true, kind: bar.getAttribute('data-inapp-kind'), android: bar.getAttribute('data-inapp-android'), auto: bar.getAttribute('data-inapp-auto'),
      text: bar.textContent, btnText: a ? a.textContent : '', btnHref: a ? a.getAttribute('href') : '',
      rect: { left: br.left, right: br.right, top: br.top, height: br.height, width: br.width },
      btnRect: ar ? { left: ar.left, right: ar.right, top: ar.top, bottom: ar.bottom } : null,
      closeRect: cr ? { left: cr.left, right: cr.right } : null,
      vw: window.innerWidth, docSw: document.documentElement.scrollWidth, bodySw: document.body.scrollWidth,
      intentHrefs: Array.from(bar.querySelectorAll('a')).map(x => x.getAttribute('href') || '').filter(h => h.indexOf('intent://') === 0),
      state: { search: location.search, hash: location.hash, href: location.href }
    };
  });
}

async function run(browser, base, port) {
  const tag = '390';
  const entry = base + '?event=ev81_a#sec81';
  const entryNoIntent = base + '?event=ev81_a&nointent=1';

  /* =========================================================
     1) 일반 Chrome — 앱 부팅 · mock DB 시드 · manifest · 공유 페이로드
     ========================================================= */
  console.log('\n=== 1) 일반 Chrome: 부팅·manifest·공유 링크 ===');
  const P1 = await newPage(browser, null, false);
  const page = P1.page, errs1 = P1.errs;
  await page.goto(base, { waitUntil: 'domcontentloaded', timeout: 15000 });
  await page.waitForSelector('.gate-card', { timeout: 8000 });
  await sleep(200);
  await page.click('.gate-tab:nth-child(2)'); await sleep(150);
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
  await setVal('#signupId', 'choe'); await setVal('#signupName', '최성영'); await setVal('#signupPw', '1234'); await setVal('#signupPw2', '1234');
  await page.click('#btnSignup');
  await page.waitForSelector('#appShell', { visible: true, timeout: 10000 });
  await page.waitForFunction(() => window.TG && TG.app && TG.auth && TG.auth.me && TG.auth.me() && TG.auth.me().id === 'choe', { timeout: 8000 });
  await sleep(300);
  const ver = await page.evaluate(() => TG.VERSION);
  check(ver === '1225-81', tag + ' 앱 버전 1225-81 (' + ver + ')');
  await page.evaluate(async (mSeed, eSeed) => {
    window.__db.together_members = mSeed;
    window.__db.together_fellowship = {};
    window.__db.together_events = eSeed;
    window.__saveMock();
    await TG.db.load();
    TG.today = () => '2026-12-29';
    try { await TG.auth.login('choe', '1234', true); } catch (e) {}
    await new Promise((r) => setTimeout(r, 250));
    TG.app.go('home');
  }, membersSeed, eventsSeed);
  await sleep(400);

  /* 일반 Chrome 에서는 인앱 배너 없음 */
  check(!(await page.evaluate(() => !!document.getElementById('tgInappBar'))), tag + ' 일반 Chrome — #tgInappBar 없음');
  const man = await page.evaluate(async () => (await fetch('manifest.webmanifest')).json());
  check(man.id === './' && man.scope === './' && man.start_url === './' && man.display === 'standalone', tag + ' manifest id·scope·start_url=./ · display=standalone (' + [man.id, man.scope, man.start_url, man.display].join(' / ') + ')');
  check(!!man.launch_handler && Array.isArray(man.launch_handler.client_mode) && man.launch_handler.client_mode.join(',') === 'navigate-existing,auto', tag + ' manifest launch_handler.client_mode = navigate-existing,auto (' + JSON.stringify(man.launch_handler) + ')');
  check(man.handle_links === 'preferred', tag + ' manifest handle_links = preferred (' + man.handle_links + ')');

  /* 일정카드 공유 — navigator.share 페이로드 */
  await page.evaluate(() => { TG.app.navTab('fellowship'); });
  await sleep(450);
  await page.waitForSelector('#ev-card-ev81_a .ev-card-sum', { timeout: 6000 });
  await page.click('#ev-card-ev81_a .ev-card-sum');
  await sleep(350);
  const shareUrlExp = 'https://chltjddud083-debug.github.io/TOGETHER/?event=ev81_a';
  const pay = await page.evaluate(async () => {
    let shared = null, copied = null;
    try { Object.defineProperty(navigator, 'share', { value: async (p) => { shared = p; }, configurable: true }); } catch (e) {}
    const r = await TG.events.shareEvent('ev81_a');
    const res1 = { method: r.method, url: r.url, shared: shared && { title: shared.title, text: shared.text, url: shared.url } };
    /* 클립보드 폴백 — navigator.share 제거 + clipboard.writeText 스텁 */
    try { Object.defineProperty(navigator, 'share', { value: undefined, configurable: true }); } catch (e2) {}
    try { Object.defineProperty(navigator, 'clipboard', { value: { writeText: async (t) => { copied = t; } }, configurable: true }); } catch (e3) {}
    const r2 = await TG.events.shareEvent('ev81_a');
    res1.clipMethod = r2.method; res1.clipOk = r2.ok; res1.copied = copied;
    res1.link = TG.link.event('ev81_a'); res1.eventsShareUrl = TG.events.shareUrl('ev81_a'); res1.base = TG.link.BASE; res1.shareBase = TG.events.SHARE_BASE;
    return res1;
  });
  check(pay.method === 'share' && pay.shared && pay.shared.url === shareUrlExp, tag + ' 공유(system share) URL = ' + shareUrlExp + ' (' + (pay.shared && pay.shared.url) + ')');
  check(pay.shared && pay.shared.text && pay.shared.text.indexOf('신년 주일 말씀 교제') >= 0 && pay.shared.title === '신년 주일 말씀 교제', tag + ' 공유 페이로드 제목·요약 유지');
  check(pay.url === shareUrlExp && pay.link === shareUrlExp && pay.eventsShareUrl === shareUrlExp, tag + ' C.link.event · events.shareUrl · shareEvent 결과 모두 통일 URL');
  check(pay.base === 'https://chltjddud083-debug.github.io/TOGETHER/' && pay.shareBase === pay.base, tag + ' C.link.BASE = events.SHARE_BASE = 라이브 루트');
  check(pay.clipMethod === 'clipboard' && pay.clipOk === true && pay.copied && pay.copied.indexOf('🔗 ' + shareUrlExp) >= 0, tag + ' 클립보드 폴백도 같은 링크 포함');

  /* 스파이 기반 분기 점검 (실제 내비게이션 없이) — 같은 링크 1회 가드·다른 링크 재시도·닫기·제외 조건 */
  const hrefA = 'https://chltjddud083-debug.github.io/TOGETHER/?event=ev81_a&tab=fellowship#sec81';
  const hrefB = 'https://chltjddud083-debug.github.io/TOGETHER/?event=ev81_b';
  const vari = await page.evaluate((U, ha, hb) => {
    const G = TG.app, out = {};
    const calls = []; const orig = G.inappGo;
    G.inappGo = function (u) { calls.push(String(u)); };
    const rm = () => { const b = document.getElementById('tgInappBar'); if (b) b.remove(); };
    try {
      sessionStorage.removeItem('tg_inapp_auto'); rm();
      G.inapp({ ua: U.kakaoA, href: ha, search: '?event=ev81_a&tab=fellowship', android: true, standalone: false });
      const bar = document.getElementById('tgInappBar'); const a = document.getElementById('tgInappOpen');
      out.first = { calls: calls.length, call: calls[0], kind: bar && bar.getAttribute('data-inapp-kind'), auto: bar && bar.getAttribute('data-inapp-auto'), btn: a && a.textContent, href: a && a.getAttribute('href'), url: TG.link.intentUrl(ha) };
      G.inapp({ ua: U.kakaoA, href: ha, search: '', android: true, standalone: false });
      out.dup = calls.length;
      document.getElementById('tgInappClose').onclick({ preventDefault() {} });
      out.closed = !document.getElementById('tgInappBar');
      G.inapp({ ua: U.kakaoA, href: ha, search: '', android: true, standalone: false });
      out.again = { calls: calls.length, barAgain: !!document.getElementById('tgInappBar') };
      rm();
      G.inapp({ ua: U.kakaoA, href: hb, search: '?event=ev81_b', android: true, standalone: false });
      out.other = { calls: calls.length, call: calls[1], url: TG.link.intentUrl(hb) };
      rm(); sessionStorage.removeItem('tg_inapp_auto');
      const beforeEx = calls.length;
      G.inapp({ ua: U.kakaoA, href: hb + '&nointent=1', search: '?event=ev81_b&nointent=1', android: true, standalone: false });
      out.nointent = { calls: calls.length - beforeEx, bar: !!document.getElementById('tgInappBar') };
      G.inapp({ ua: U.kakaoA, href: hb, search: '', android: true, standalone: true });
      out.standalone = { calls: calls.length - beforeEx, bar: !!document.getElementById('tgInappBar') };
      G.inapp({ ua: U.chromeA, href: hb, search: '' });
      out.chrome = { calls: calls.length - beforeEx, bar: !!document.getElementById('tgInappBar') };
      G.inapp({ ua: U.kakaoI, href: hb, search: '' });
      const bi = document.getElementById('tgInappBar'); const ai = document.getElementById('tgInappOpen');
      out.ios = { bar: !!bi, auto: bi && bi.getAttribute('data-inapp-auto'), btn: ai && ai.textContent, href: ai && ai.getAttribute('href'), calls: calls.length - beforeEx, text: bi && bi.textContent };
      rm();
    } finally { G.inappGo = orig; rm(); sessionStorage.removeItem('tg_inapp_auto'); }
    return out;
  }, UA, hrefA, hrefB);
  check(vari.first.calls === 1 && vari.first.call === vari.first.url && vari.first.call.indexOf('?event=ev81_a&tab=fellowship&h=sec81#Intent;scheme=https;') >= 0 && vari.first.call.indexOf('package=') < 0 && vari.first.call.indexOf('S.browser_fallback_url=' + encodeURIComponent(hrefA) + ';end') >= 0, tag + ' 스파이: 카톡 Android → intent 자동 이동 1회(쿼리 보존·해시→h=·package 미지정·원주소 폴백)');
  check(vari.first.kind === 'kakao' && vari.first.auto === '1' && vari.first.btn === '앱으로 열기' && vari.first.href === vari.first.url, tag + ' 스파이: 배너 + 「앱으로 열기」 버튼 href = intent');
  check(vari.dup === 1, tag + ' 스파이: 배너가 이미 있으면 중복 자동 이동 없음 (' + vari.dup + ')');
  check(vari.closed === true, tag + ' 스파이: ✕ 닫기 → 배너 제거');
  check(vari.again.calls === 1 && vari.again.barAgain === true, tag + ' 스파이: 같은 링크 재진입 → 배너는 다시 뜨고 자동 이동은 다시 안 함(루프 방지)');
  check(vari.other.calls === 2 && vari.other.call === vari.other.url, tag + ' 스파이: 다른 링크 → 다시 자동 이동 시도');
  check(vari.nointent.calls === 0 && vari.nointent.bar === false, tag + ' 스파이(?nointent=1): 배너·자동 이동 없음');
  check(vari.standalone.calls === 0 && vari.standalone.bar === false, tag + ' 스파이(standalone): 배너·자동 이동 없음');
  check(vari.chrome.calls === 0 && vari.chrome.bar === false, tag + ' 스파이(일반 Chrome): 배너·자동 이동 없음');
  check(vari.ios.bar === true && !vari.ios.auto && vari.ios.calls === 0 && vari.ios.btn === '카톡 밖에서 열기' && vari.ios.href === 'kakaotalk://web/openExternal?url=' + encodeURIComponent(hrefB), tag + ' 스파이(카톡 iOS): intent 없이 「카톡 밖에서 열기」 안내만');
  check(vari.ios.text.indexOf('카톡 밖으로 열거나') >= 0, tag + ' 스파이(카톡 iOS): Safari 안내 문구');

  const writes1 = await page.evaluate(() => window.__writes.map(x => x.m + ' ' + x.p));
  check(writes1.every(p => /^together_/.test(p.replace(/^[A-Z]+ /, ''))), tag + ' 일반 페이지 mock DB만 사용(together_*) · 운영 Firebase 차단 (' + writes1.length + '건)');
  check(errs1.length === 0, tag + ' 일반 Chrome 페이지 콘솔 에러 0 (' + errs1.join(' | ') + ')');
  results.errors.push(...errs1.map((e) => 'plain: ' + e));
  await page.close();

  /* =========================================================
     2) 카톡 Android 인앱 UA — ?event=ev81_a#sec81 로 진입
     ========================================================= */
  console.log('\n=== 2) 카톡 Android 인앱 UA: intent 자동 이동·배너·딥링크 ===');
  const P2 = await newPage(browser, UA.kakaoA, true);
  const p2 = P2.page, errs2 = P2.errs;
  await p2.goto(entry, { waitUntil: 'domcontentloaded', timeout: 15000 });
  await waitApp(p2);
  await p2.waitForSelector('#tgInappBar', { timeout: 8000 });
  await sleep(450);
  const bi2 = await bannerInfo(p2);
  const expIntent = intentExpect(entry);
  const calls2 = await p2.evaluate(() => window.__intentCalls || []);
  check(bi2.exists && bi2.kind === 'kakao' && bi2.android === '1' && bi2.auto === '1', tag + ' 카톡 Android — #tgInappBar · data-inapp-kind=kakao · 자동 태그');
  check(bi2.text.indexOf('앱에서 바로 열기') >= 0 && bi2.btnText === '앱으로 열기', tag + ' 카톡 Android — 「앱으로 바로 열기」·「앱으로 열기」 버튼');
  check(bi2.btnHref === expIntent, tag + ' 카톡 Android — 버튼 href = intent:// (원래 쿼리 ?event=ev81_a 보존 · 해시 #sec81 → h=sec81)');
  check(bi2.btnHref.indexOf('intent://127.0.0.1:' + port + '/?event=ev81_a&h=sec81#Intent;scheme=http;') === 0 && bi2.btnHref.indexOf('package=') < 0 && bi2.btnHref.indexOf('S.browser_fallback_url=' + encodeURIComponent(entry) + ';end') >= 0, tag + ' 카톡 Android — intent 형식(host·path·search · package 미지정 · 원래 주소 폴백)');
  check(bi2.text.indexOf('안 열리면 「앱으로 열기」를 눌러 주세요') >= 0, tag + ' 카톡 Android — 자동 이동 시도 안내 줄 표시');
  check(calls2.length === 1 && calls2[0] === expIntent, tag + ' 카톡 Android — 부팅 시 자동 이동 1회 시도 (' + calls2.length + '회)');
  check(bi2.state.search === '' && bi2.state.hash === '#sec81', tag + ' 카톡 Android — 딥링크 처리 후 쿼리 정리(' + bi2.state.search + ') · 해시 유지(' + bi2.state.hash + ')');
  const dl2 = await p2.evaluate(() => {
    const card = document.getElementById('ev-card-ev81_a');
    const sum = card ? card.querySelector('.ev-card-sum') : null;
    return { tab: TG.ui.tab, ft: TG.ui.fellowshipType, open: !!(card && (card.classList.contains('open') || (sum && sum.getAttribute('aria-expanded') === 'true'))) };
  });
  check(dl2.tab === 'fellowship' && dl2.ft === 'events' && dl2.open === true, tag + ' 카톡 Android — 자동 이동 막혀도 딥링크 ?event=ev81_a 카드 열림 (fallback 동작)');

  /* 390px 배너 배치 · 가로 넘침 0 */
  check(bi2.rect.left >= 0 && bi2.rect.right <= bi2.vw + 0.5 && bi2.docSw <= bi2.vw + 1 && bi2.bodySw <= bi2.vw + 1, tag + ' 390px 배너가 화면 안 · 가로 넘침 0 (' + Math.round(bi2.rect.width) + '/' + bi2.vw + ' · doc ' + bi2.docSw + ' · body ' + bi2.bodySw + ')');
  check(!!bi2.btnRect && bi2.btnRect.left >= 0 && bi2.btnRect.right <= bi2.vw + 0.5 && bi2.closeRect && bi2.closeRect.right <= bi2.vw + 0.5, tag + ' 390px 「앱으로 열기」·✕ 버튼이 화면 안');
  await p2.evaluate(() => window.scrollTo(0, 0)); await sleep(250);
  await p2.screenshot({ path: path.join(OUT, 'inapp_banner_kakao_1225_81_390.png') });
  results.shots.push(path.relative(ROOT, path.join(OUT, 'inapp_banner_kakao_1225_81_390.png')));
  console.log('  📸 inapp_banner_kakao_1225_81_390.png');

  /* 360px 가로 넘침 0 */
  await p2.setViewport({ width: 360, height: 800, deviceScaleFactor: 2 });
  await sleep(400);
  const bi360 = await bannerInfo(p2);
  check(bi360.exists && bi360.rect.left >= 0 && bi360.rect.right <= bi360.vw + 0.5 && bi360.docSw <= bi360.vw + 1 && bi360.bodySw <= bi360.vw + 1, '360 카톡 배너 — 화면 안 · 가로 넘침 0 (doc ' + bi360.docSw + ' ≤ ' + bi360.vw + ')');
  check(bi360.btnRect && bi360.btnRect.right <= bi360.vw + 0.5 && bi360.btnText === '앱으로 열기', '360 카톡 배너 — 「앱으로 열기」 버튼 화면 안 (' + Math.round(bi360.btnRect.right) + ' ≤ ' + bi360.vw + ')');
  results.kakao390 = { btnHref: bi2.btnHref, calls: calls2.length, rect: bi2.rect, docSw: bi2.docSw };
  await p2.setViewport({ width: 390, height: 844, deviceScaleFactor: 2 });

  const writes2 = await p2.evaluate(() => window.__writes.map(x => x.m + ' ' + x.p));
  check(writes2.every(p => /^together_/.test(p.replace(/^[A-Z]+ /, ''))), tag + ' 카톡 페이지 — mock DB together_* 경로만 · 운영 Firebase 차단 (' + writes2.length + '건: ' + writes2.join(', ') + ')');
  results.kakaoWrites = writes2;
  check(errs2.length === 0, tag + ' 카톡 Android 페이지 콘솔 에러 0 (' + errs2.join(' | ') + ')');
  results.errors.push(...errs2.map((e) => 'kakaoA: ' + e));
  await p2.close();

  /* =========================================================
     3) 네이버 Android 인앱 UA
     ========================================================= */
  console.log('\n=== 3) 네이버 Android 인앱 UA ===');
  const P3 = await newPage(browser, UA.naver, true);
  const p3 = P3.page, errs3 = P3.errs;
  await p3.goto(entry, { waitUntil: 'domcontentloaded', timeout: 15000 });
  await waitApp(p3);
  await p3.waitForSelector('#tgInappBar', { timeout: 8000 });
  await sleep(350);
  const bi3 = await bannerInfo(p3);
  const calls3 = await p3.evaluate(() => window.__intentCalls || []);
  check(bi3.exists && bi3.kind === 'naver' && bi3.auto === '1' && bi3.btnText === '앱으로 열기', tag + ' 네이버 인앱 — 배너·「앱으로 열기」');
  check(calls3.length === 1 && calls3[0] === expIntent && bi3.btnHref === expIntent, tag + ' 네이버 인앱 — intent 자동 이동 1회 · 쿼리·해시 보존');
  check(errs3.length === 0, tag + ' 네이버 인앱 페이지 콘솔 에러 0 (' + errs3.join(' | ') + ')');
  results.errors.push(...errs3.map((e) => 'naver: ' + e));
  await p3.close();

  /* =========================================================
     4) 카톡 iOS 인앱 UA — intent 없이 가벼운 안내만
     ========================================================= */
  console.log('\n=== 4) 카톡 iOS 인앱 UA ===');
  const P4 = await newPage(browser, UA.kakaoI, true);
  const p4 = P4.page, errs4 = P4.errs;
  await p4.goto(entry, { waitUntil: 'domcontentloaded', timeout: 15000 });
  await waitApp(p4);
  await p4.waitForSelector('#tgInappBar', { timeout: 8000 });
  await sleep(400);
  const bi4 = await bannerInfo(p4);
  const calls4 = await p4.evaluate(() => window.__intentCalls || []);
  check(bi4.exists && bi4.kind === 'kakao' && bi4.android === '0' && !bi4.auto, tag + ' 카톡 iOS — 자동 이동 태그 없음(가벼운 안내 배너)');
  check(bi4.intentHrefs.length === 0 && calls4.length === 0, tag + ' 카톡 iOS — intent 링크·자동 이동 0 (에러 없음)');
  check(bi4.btnText === '카톡 밖에서 열기' && bi4.btnHref === 'kakaotalk://web/openExternal?url=' + encodeURIComponent(entry), tag + ' 카톡 iOS — 「카톡 밖에서 열기」 버튼 (Safari 로 열기)');
  check(bi4.text.indexOf('카톡 밖으로 열거나') >= 0, tag + ' 카톡 iOS — Safari 안내 문구 표시');
  check(bi4.rect.left >= 0 && bi4.rect.right <= bi4.vw + 0.5 && bi4.docSw <= bi4.vw + 1, tag + ' 카톡 iOS 배너 — 화면 안 · 가로 넘침 0');
  await p4.evaluate(() => window.scrollTo(0, 0)); await sleep(200);
  await p4.screenshot({ path: path.join(OUT, 'inapp_banner_ios_1225_81_390.png') });
  results.shots.push(path.relative(ROOT, path.join(OUT, 'inapp_banner_ios_1225_81_390.png')));
  console.log('  📸 inapp_banner_ios_1225_81_390.png');
  check(errs4.length === 0, tag + ' 카톡 iOS 페이지 콘솔 에러 0 (' + errs4.join(' | ') + ')');
  results.errors.push(...errs4.map((e) => 'kakaoI: ' + e));
  await p4.close();

  /* =========================================================
     5) 카톡 Android + ?nointent=1 — 배너·자동 이동 없음
     ========================================================= */
  console.log('\n=== 5) 카톡 Android + ?nointent=1 ===');
  const P5 = await newPage(browser, UA.kakaoA, true);
  const p5 = P5.page, errs5 = P5.errs;
  await p5.goto(entryNoIntent, { waitUntil: 'domcontentloaded', timeout: 15000 });
  await waitApp(p5);
  await sleep(500);
  const noBar5 = await p5.evaluate(() => !document.getElementById('tgInappBar'));
  const calls5 = await p5.evaluate(() => (window.__intentCalls || []).length);
  const guard5 = await p5.evaluate(() => sessionStorage.getItem('tg_inapp_auto'));
  check(noBar5 === true && calls5 === 0 && guard5 === null, tag + ' ?nointent=1 — 배너·자동 이동·가드 기록 모두 없음 (' + calls5 + ' · ' + guard5 + ')');
  check(errs5.length === 0, tag + ' ?nointent=1 페이지 콘솔 에러 0 (' + errs5.join(' | ') + ')');
  results.errors.push(...errs5.map((e) => 'nointent: ' + e));
  await p5.close();

  /* =========================================================
     6) standalone(설치된 앱) + 카톡 UA — 배너·자동 이동 절대 없음
     ========================================================= */
  console.log('\n=== 6) standalone(display-mode: standalone) + 카톡 UA ===');
  const P6 = await newPage(browser, UA.kakaoA, true);
  const p6 = P6.page, errs6 = P6.errs;
  await p6.evaluateOnNewDocument(emulateStandalone);
  await p6.goto(entry, { waitUntil: 'domcontentloaded', timeout: 15000 });
  await waitApp(p6);
  await sleep(500);
  const st6 = await p6.evaluate(() => ({ standalone: TG.link.isStandalone(), bar: !!document.getElementById('tgInappBar'), calls: (window.__intentCalls || []).length }));
  check(st6.standalone === true && st6.bar === false && st6.calls === 0, tag + ' standalone + 카톡 UA — 배너·자동 이동 없음 (isStandalone ' + st6.standalone + ' · calls ' + st6.calls + ')');
  check(errs6.length === 0, tag + ' standalone 페이지 콘솔 에러 0 (' + errs6.join(' | ') + ')');
  results.errors.push(...errs6.map((e) => 'standalone: ' + e));
  await p6.close();

  /* =========================================================
     7) 일반 Android Chrome + ?event= — 배너 없음
     ========================================================= */
  console.log('\n=== 7) 일반 Android Chrome ===');
  const P7 = await newPage(browser, UA.chromeA, true);
  const p7 = P7.page, errs7 = P7.errs;
  await p7.goto(entry, { waitUntil: 'domcontentloaded', timeout: 15000 });
  await waitApp(p7);
  await sleep(500);
  const ch7 = await p7.evaluate(() => {
    const card = document.getElementById('ev-card-ev81_a');
    const sum = card ? card.querySelector('.ev-card-sum') : null;
    return { bar: !!document.getElementById('tgInappBar'), calls: (window.__intentCalls || []).length, open: !!(card && (card.classList.contains('open') || (sum && sum.getAttribute('aria-expanded') === 'true'))) };
  });
  check(ch7.bar === false && ch7.calls === 0 && ch7.open === true, tag + ' 일반 Android Chrome — 배너·자동 이동 없음 · ?event 카드 열림');
  check(errs7.length === 0, tag + ' 일반 Android Chrome 콘솔 에러 0 (' + errs7.join(' | ') + ')');
  results.errors.push(...errs7.map((e) => 'chromeA: ' + e));
  await p7.close();
}

(async () => {
  fs.mkdirSync(OUT, { recursive: true });
  const { srv, port } = await serve(ROOT);
  const base = 'http://127.0.0.1:' + port + '/';
  process.env.LD_LIBRARY_PATH = '/workspace/.apt/root/usr/lib/x86_64-linux-gnu:/workspace/libdl/root/usr/lib/x86_64-linux-gnu';
  process.env.FONTCONFIG_PATH = process.env.FONTCONFIG_PATH || '/workspace/.apt/root/etc/fonts';
  const browser = await puppeteer.launch({ headless: 'new', executablePath: CHROME, protocolTimeout: 180000, args: ['--no-sandbox', '--disable-dev-shm-usage', '--disable-gpu', '--hide-scrollbars', '--font-render-hinting=none', '--no-zygote'] });
  try {
    await run(browser, base, port);
  } finally {
    await browser.close(); srv.close();
  }
  const passed = results.checks.filter((c) => c.ok).length, failed = results.checks.filter((c) => !c.ok).length;
  results.summary = { passed, failed, total: results.checks.length };
  fs.writeFileSync(REPORT, JSON.stringify(results, null, 2));
  console.log('\n=== 1225-81 공유 링크 인앱 직행 브라우저 검증: ' + passed + ' 통과, ' + failed + ' 실패 · 콘솔에러 ' + results.errors.length + ' · 스크린샷 ' + results.shots.length + '장 ===');
  process.exit(failed || results.errors.length ? 1 : 0);
})().catch((e) => { console.error('브라우저 테스트 예외:', e); fs.writeFileSync(REPORT, JSON.stringify(Object.assign({ error: String((e && e.stack) || e) }, results), null, 2)); process.exit(1); });
