// 1225-83 브라우저 검증 — 동행부(TOGETHER): 말씀 복사 형식(「책장:절」 줄바꿈 본문 · 여러 구절 빈 줄 구분)
//  viewport: 390×844 · 로컬 mock DB만 사용(Firebase 실제 DB 쓰기 0)
//  - 성경 뷰어에서 마가복음 16:20 선택 → 복사 → 클립보드 문자열 = "마가복음16:20\n본문" (책이름·장:절 공백 없음)
//  - 토스트 = "복사했어요: 마가복음16:20" · 복사 후 선택 해제 · .copied 하이라이트
//  - 여러 구절(20 → 19 역순 클릭) → 절 순 정렬 · "마가복음16:19\n본문19\n\n마가복음16:20\n본문20" · 토스트 "복사했어요: 2개 구절"
//  - 다른 책 회귀: 역대하 26:1 → "역대하26:1\n본문"
//  - 콘솔 에러 0 · 가로 넘침 0 · 앱 버전 1225-83
//  - 스크린샷: verse_copy_1225_83_390.png
// usage: node test/browser_1225_83.js
const fs = require('fs');
const path = require('path');
const http = require('http');
const puppeteer = require('/workspace/uilab/node_modules/puppeteer');

const ROOT = path.join(__dirname, '..');
const OUT = path.join(__dirname, 'shots');
const REPORT = path.join(__dirname, 'verse_copy_1225_83_report.json');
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

  const shot = async (name, keepToast) => {
    if (!keepToast) { try { await page.evaluate(() => { const t = document.getElementById('toastRoot'); if (t) t.innerHTML = ''; }); } catch (e) {} }
    await sleep(300);
    const file = path.join(OUT, name);
    await page.screenshot({ path: file });
    results.shots.push(path.relative(ROOT, file));
    console.log('  📸 ' + name);
  };
  const overflow = async (label) => {
    const r = await page.evaluate(() => ({ sw: document.documentElement.scrollWidth, iw: window.innerWidth, bw: document.body.scrollWidth }));
    check(r.sw <= r.iw + 1 && r.bw <= r.iw + 1, tag + ' ' + label + ' 가로 넘침 없음 (' + r.sw + ' ≤ ' + r.iw + ')');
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
  const waitViewerVerse = () => wait(() => { const b = document.getElementById('bibleBody'); return b && b.querySelectorAll('.bible-v').length > 0; }, null, 8000);
  const clickVerse = async (v) => {
    await page.click('#bibleBody .bible-v[data-v="' + v + '"]');
    await sleep(120);
  };
  const selState = () => page.evaluate(() => ({
    barHidden: document.getElementById('bibleSelBar').hidden,
    count: document.getElementById('bibleSelCount').textContent.trim(),
    selected: Array.from(document.querySelectorAll('#bibleBody .bible-v.selected')).map((e) => e.getAttribute('data-v')),
    copied: Array.from(document.querySelectorAll('#bibleBody .bible-v.copied')).map((e) => e.getAttribute('data-v')),
    toast: document.getElementById('toastRoot').textContent.trim()
  }));
  const verseText = (v) => page.evaluate((vv) => {
    const el = document.querySelector('#bibleBody .bible-v[data-v="' + vv + '"] .bible-vtext');
    return el ? el.textContent.trim() : '';
  }, v);

  console.log('\n=== ' + tag + 'px ===');
  await page.goto(base, { waitUntil: 'domcontentloaded', timeout: 15000 });
  await page.waitForSelector('.gate-card', { timeout: 8000 });
  await sleep(200);

  /* ---------- 0) 오너 가입 · 버전 확인 ---------- */
  await page.click('.gate-tab:nth-child(2)'); await sleep(150);
  await setVal('#signupId', 'choe'); await setVal('#signupName', '최성영'); await setVal('#signupPw', '1234'); await setVal('#signupPw2', '1234');
  await page.click('#btnSignup');
  await page.waitForSelector('#appShell', { visible: true, timeout: 10000 });
  await wait(() => window.TG && TG.app && TG.auth && TG.auth.me && TG.auth.me() && TG.auth.me().id === 'choe', null, 8000);
  await sleep(350);
  const ver = await page.evaluate(() => TG.VERSION);
  check(ver === '1225-83', tag + ' 앱 버전 1225-83 (' + ver + ')');

  /* ---------- 클립보드 캡처 스텁 ---------- */
  await page.evaluate(() => {
    window.__copiedLog = [];
    try { Object.defineProperty(navigator, 'clipboard', { value: { writeText: (t) => { window.__copiedLog.push(t); return Promise.resolve(); } }, configurable: true }); } catch (e) {}
  });

  /* ---------- 1) 마가복음 16장(오늘의 성경 2026-12-29) 열기 ---------- */
  await page.evaluate(() => { TG.today = () => '2026-12-29'; TG.bible.openTodayBible('2026-12-29'); });
  await page.waitForSelector('#bibleViewer', { visible: true, timeout: 6000 });
  await waitViewerVerse();
  await sleep(250);
  const title = await page.$eval('#bibleTitle', (e) => e.textContent.replace(/\s+/g, ' ').trim());
  check(title.indexOf('마가복음 16장') >= 0, tag + ' 뷰어 제목 = 마가복음 16장 («' + title + '»)');
  const t20 = await verseText(20), t19 = await verseText(19);
  check(t20.length > 10 && t20.indexOf('제자들이 나가 두루 전파할쌔') === 0, tag + ' 마가복음 16:20 본문 표시 («' + t20.slice(0, 24) + '…»)');
  results.verses = { t20, t19 };

  /* ---------- 2) 단일 구절 복사: 마가복음 16:20 ---------- */
  await page.evaluate(() => { document.getElementById('toastRoot').innerHTML = ''; window.__copiedLog.length = 0; });
  await clickVerse(20);
  const s1 = await selState();
  check(s1.barHidden === false && s1.count === '선택 1개' && s1.selected.join(',') === '20', tag + ' 16:20 탭 → 선택 바 표시 · 선택 1개 (' + s1.count + ')');
  await overflow('구절 선택 상태(마가복음 16장)');
  await shot('verse_copy_1225_83_390.png');
  await page.click('#bibleSelCopyBtn');
  await wait(() => window.__copiedLog.length >= 1, null, 4000);
  await sleep(250);
  const copy1 = await page.evaluate(() => window.__copiedLog[0]);
  const s2 = await selState();
  results.single = { copied: copy1, toast: s2.toast };
  check(copy1 === '마가복음16:20\n' + t20, tag + ' 단일 구절 클립보드 = 「마가복음16:20\\n본문」 (' + JSON.stringify(String(copy1).slice(0, 30)) + '…)');
  check(copy1.indexOf('마가복음 16:20') < 0 && copy1.indexOf('개역한글') < 0, tag + ' 복사문에 「마가복음 16:20」 공백·(개역한글) 없음');
  check(copy1.split('\n').length === 2 && copy1.split('\n')[0] === '마가복음16:20' && copy1.split('\n')[1] === t20, tag + ' 참조 줄 / 본문 줄 2줄 구조');
  check(s2.toast.indexOf('복사했어요: 마가복음16:20') >= 0, tag + ' 토스트 = 복사했어요: 마가복음16:20 («' + s2.toast + '»)');
  check(s2.barHidden === true && s2.count === '선택 0개' && s2.copied.join(',') === '20', tag + ' 복사 후 선택 해제 · .copied 하이라이트 (copied=' + s2.copied.join(',') + ')');

  /* ---------- 3) 여러 구절 복사: 20 → 19 역순 클릭 → 절 순 정렬 · 빈 줄 구분 ---------- */
  await sleep(1300); /* copied 하이라이트 1.2초 해제 대기 */
  await page.evaluate(() => { document.getElementById('toastRoot').innerHTML = ''; window.__copiedLog.length = 0; });
  await clickVerse(20);
  await clickVerse(19);
  const s3 = await selState();
  check(s3.count === '선택 2개' && s3.selected.sort().join(',') === '19,20', tag + ' 16:20 → 16:19 탭 → 선택 2개 (' + s3.count + ' · ' + s3.selected.join(',') + ')');
  await page.click('#bibleSelCopyBtn');
  await wait(() => window.__copiedLog.length >= 1, null, 4000);
  await sleep(250);
  const copy2 = await page.evaluate(() => window.__copiedLog[0]);
  const s4 = await selState();
  results.multi = { copied: copy2, toast: s4.toast };
  const want2 = '마가복음16:19\n' + t19 + '\n\n마가복음16:20\n' + t20;
  check(copy2 === want2, tag + ' 복수 구절 클립보드 = 「마가복음16:19\\n본문19\\n\\n마가복음16:20\\n본문20」 (역순 클릭도 절 순 정렬)');
  check(copy2.split('\n\n').length === 2 && copy2.split('\n\n')[0].split('\n').length === 2 && copy2.split('\n\n')[1].split('\n').length === 2, tag + ' 구절마다 「참조 / 본문」 2줄 · 구절 사이 빈 줄 1개');
  check(s4.toast.indexOf('복사했어요: 2개 구절') >= 0, tag + ' 복수 구절 토스트 = 복사했어요: 2개 구절 («' + s4.toast + '»)');

  /* ---------- 4) 다른 책 회귀: 역대하 26:1 (맥체인 2026-12-22 0번) ---------- */
  await page.evaluate(() => { TG.bible.close(true); });
  await wait(() => !document.getElementById('bibleViewer'), null, 5000);
  await sleep(200);
  await page.evaluate(() => { TG.bible.openFromMcheyne('2026-12-22', 0); });
  await page.waitForSelector('#bibleViewer', { visible: true, timeout: 6000 });
  await waitViewerVerse();
  await sleep(250);
  await page.evaluate(() => { document.getElementById('toastRoot').innerHTML = ''; window.__copiedLog.length = 0; });
  const t1 = await verseText(1);
  await clickVerse(1);
  await page.click('#bibleSelCopyBtn');
  await wait(() => window.__copiedLog.length >= 1, null, 4000);
  await sleep(250);
  const copy3 = await page.evaluate(() => window.__copiedLog[0]);
  const s5 = await selState();
  results.qc = { copied: copy3, toast: s5.toast };
  check(copy3 === '역대하26:1\n' + t1 && t1.indexOf('유다 온 백성이 웃시야로') === 0, tag + ' 역대하 26:1 → 「역대하26:1\\n본문」 (' + JSON.stringify(String(copy3).slice(0, 24)) + '…)');
  check(s5.toast.indexOf('복사했어요: 역대하26:1') >= 0, tag + ' 역대하 토스트 = 복사했어요: 역대하26:1 («' + s5.toast + '»)');

  /* ---------- 5) mock DB만 사용 · 콘솔 에러 0 ---------- */
  const writes = await page.evaluate(() => window.__writes.map((x) => x.m + ' ' + x.p));
  check(writes.every((p) => /^[A-Z]+ together_/.test(p)), tag + ' mock DB만 사용(together_*) · 운영 Firebase 차단 (' + writes.length + '건)');
  check(errs.length === 0, tag + ' 콘솔 에러 0 (' + errs.join(' | ') + ')');
  results.errors.push(...errs.map((e) => 'final: ' + e));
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
  console.log('\n=== 1225-83 말씀 복사 형식 브라우저 검증: ' + passed + ' 통과, ' + failed + ' 실패 · 콘솔에러 ' + results.errors.length + ' · 스크린샷 ' + results.shots.length + '장 ===');
  process.exit(failed || results.errors.length ? 1 : 0);
})().catch((e) => { console.error('브라우저 테스트 예외:', e); fs.writeFileSync(REPORT, JSON.stringify(Object.assign({ error: String((e && e.stack) || e) }, results), null, 2)); process.exit(1); });
