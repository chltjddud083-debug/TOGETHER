// 1225-76 브라우저 검증 — 동행부(TOGETHER): 홈 인사 배너(.home-hero) 안 구호 2줄
//  "동행하자 주님과!" / "행복하자 끝까지!" — 상단 고정 바(.topbar)는 그대로
//  viewport: 390×844 · 360×740 · 로컬 mock DB만 사용(Firebase 실제 DB 쓰기 0)
//  1) 홈 히어로 안(.hero-greet-row)에 인사말 + 구호 2줄, .topbar에는 구호 없음
//  2) 390px·360px 가로 넘침 0 · 구호 잘림/줄바꿈 없음 · 히어로 밖 이탈 없음
//  - 스크린샷: home_slogan_1225_76_390.png · home_slogan_1225_76_360.png
// usage: node test/browser_1225_76.js
const fs = require('fs');
const path = require('path');
const http = require('http');
const puppeteer = require('/workspace/uilab/node_modules/puppeteer');

const ROOT = path.join(__dirname, '..');
const OUT = path.join(__dirname, 'shots');
const REPORT = path.join(__dirname, 'home_slogan_1225_76_report.json');
const CHROME = '/workspace/.cache/puppeteer/chrome/linux-160.0.8195.19/chrome-linux64/chrome';
const MIME = { '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'application/javascript; charset=utf-8', '.json': 'application/json', '.webmanifest': 'application/manifest+json', '.png': 'image/png', '.jpg': 'image/jpeg', '.svg': 'image/svg+xml' };

function serve(root) {
  return new Promise((res) => {
    const srv = http.createServer((q, r) => {
      const u = decodeURIComponent(q.url.split('?')[0]);
      const rel = u === '/' ? '/index.html' : u;
      const file = path.join(root, path.normalize(rel).replace(/^((\.\.[/\\])+)/, ''));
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
  const page = await browser.newPage();
  const errs = [];
  page.on('console', (m) => { if (m.type() === 'error') errs.push('console: ' + m.text().slice(0, 300)); });
  page.on('pageerror', (e) => errs.push('pageerror: ' + String((e && e.message) || e).slice(0, 300)));
  await page.setViewport({ width: 390, height: 844, deviceScaleFactor: 2 });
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

  console.log('\n=== 390px / 360px ===');
  await page.goto(base, { waitUntil: 'domcontentloaded', timeout: 15000 });
  await page.waitForSelector('.gate-card', { timeout: 8000 });
  await sleep(200);

  /* ---------- 0) 오너 가입 → 홈 ---------- */
  await page.click('.gate-tab:nth-child(2)'); await sleep(150);
  await setVal('#signupId', 'choe'); await setVal('#signupName', '최성영'); await setVal('#signupPw', '1234'); await setVal('#signupPw2', '1234');
  await page.click('#btnSignup');
  await page.waitForSelector('#appShell', { visible: true, timeout: 10000 });
  await page.waitForFunction(() => window.TG && TG.auth && TG.auth.me && TG.auth.me() && TG.auth.me().id === 'choe', { timeout: 8000 });
  await page.waitForSelector('.home-hero', { timeout: 8000 });
  await sleep(350);
  const ver = await page.evaluate(() => TG.VERSION);
  check(ver === '1225-76', '앱 버전 1225-76 (' + ver + ')');

  /* ---------- 1) 마크업: 홈 히어로 안 구호 2줄 · .topbar에 구호 없음 ---------- */
  const mk = await page.evaluate(() => {
    const hero = document.querySelector('.home-hero');
    const sl = hero && hero.querySelector('.hero-slogan');
    const row = hero && hero.querySelector('.hero-greet-row');
    const greet = hero && hero.querySelector('.hero-greet');
    const tb = document.querySelector('.topbar');
    return {
      inHero: !!sl && hero.contains(sl),
      spans: sl ? Array.from(sl.querySelectorAll('span')).map(s => s.textContent) : [],
      inRow: !!row && !!greet && row.contains(greet) && row.contains(sl),
      greetText: greet ? greet.textContent : '',
      topbarText: tb ? tb.textContent : '',
      topbarHtml: tb ? tb.innerHTML : '',
      sloganNodes: document.querySelectorAll('.hero-slogan').length,
      heroOrder: hero ? Array.from(hero.children).map(c => c.className) : []
    };
  });
  check(mk.inHero && mk.inRow, '홈 인사 배너(.home-hero) 안 .hero-greet-row에 인사말+구호 함께');
  check(mk.spans.length === 2 && mk.spans[0] === '동행하자 주님과!' && mk.spans[1] === '행복하자 끝까지!', '구호 두 줄 정확 — ' + JSON.stringify(mk.spans));
  check(mk.greetText.indexOf('최성영 님, 오늘도 함께 걸어요') >= 0, '기존 인사말 유지 — ' + mk.greetText.replace(/\s+/g, ' ').trim());
  check(mk.topbarText.indexOf('동행하자') < 0 && mk.topbarText.indexOf('행복하자') < 0 && mk.topbarHtml.indexOf('hero-slogan') < 0, '.topbar에는 구호 없음(그대로)');
  check(mk.sloganNodes === 1, '구호 배치는 홈 히어로 1곳만');

  /* ---------- 2) 레이아웃 측정 (390 / 360) ---------- */
  const measure = async (w, h, tag) => {
    await page.setViewport({ width: w, height: h, deviceScaleFactor: 2 });
    await sleep(300);
    const r = await page.evaluate(() => {
      const hero = document.querySelector('.home-hero');
      const sl = hero.querySelector('.hero-slogan');
      const row = hero.querySelector('.hero-greet-row');
      const greet = hero.querySelector('.hero-greet');
      const spans = Array.from(sl.querySelectorAll('span'));
      const hr = hero.getBoundingClientRect(), sr = sl.getBoundingClientRect(), gr = greet.getBoundingClientRect(), rr = row.getBoundingClientRect();
      const sp = spans.map(el => { const b = el.getBoundingClientRect(); return { w: +b.width.toFixed(1), h: +b.height.toFixed(1), top: +b.top.toFixed(1), right: +b.right.toFixed(1) }; });
      const lh = parseFloat(getComputedStyle(sl).lineHeight);
      return {
        iw: window.innerWidth, sw: document.documentElement.scrollWidth, bw: document.body.scrollWidth,
        heroSw: hero.scrollWidth, heroCw: hero.clientWidth,
        rowSw: row.scrollWidth, rowCw: row.clientWidth,
        hr: { l: +hr.left.toFixed(1), r: +hr.right.toFixed(1), t: +hr.top.toFixed(1), b: +hr.bottom.toFixed(1) },
        sr: { l: +sr.left.toFixed(1), r: +sr.right.toFixed(1), t: +sr.top.toFixed(1), b: +sr.bottom.toFixed(1), w: +sr.width.toFixed(1), h: +sr.height.toFixed(1) },
        gr: { l: +gr.left.toFixed(1), r: +gr.right.toFixed(1), t: +gr.top.toFixed(1), b: +gr.bottom.toFixed(1), h: +gr.height.toFixed(1) },
        rr: { l: +rr.left.toFixed(1), r: +rr.right.toFixed(1), t: +rr.top.toFixed(1), b: +rr.bottom.toFixed(1), h: +rr.height.toFixed(1) },
        spans: sp, lh: +lh.toFixed(2),
        slSw: sl.scrollWidth, slCw: sl.clientWidth,
        font: getComputedStyle(sl).fontSize, nowrap: getComputedStyle(sl).whiteSpace,
        greetLines: Math.round(gr.height / (parseFloat(getComputedStyle(greet).fontSize) * 1.45)),
        sameRow: Math.abs((gr.top + gr.bottom) / 2 - (sr.top + sr.bottom) / 2) <= 3,
        wrapped: sr.top >= gr.bottom - 1
      };
    });
    console.log('  [' + tag + ' 측정] ' + JSON.stringify(r));
    check(r.sw <= r.iw + 1 && r.bw <= r.iw + 1, tag + ' 문서 가로 넘침 없음 (' + r.sw + '/' + r.bw + ' ≤ ' + r.iw + ')');
    check(r.heroSw <= r.heroCw + 1 && r.rowSw <= r.rowCw + 1, tag + ' 히어로·인사 줄 내부 넘침 없음 (hero ' + r.heroSw + '≤' + r.heroCw + ', row ' + r.rowSw + '≤' + r.rowCw + ')');
    check(r.slSw <= r.slCw + 1, tag + ' 구호 텍스트 잘림 없음 (scrollWidth ' + r.slSw + ' ≤ clientWidth ' + r.slCw + ')');
    check(r.sr.l >= r.hr.l - 0.5 && r.sr.r <= r.hr.r + 0.5 && r.sr.t >= r.hr.t - 0.5 && r.sr.b <= r.hr.b + 0.5, tag + ' 구호가 히어로 카드 안에 온전히 (' + r.sr.l + '~' + r.sr.r + ' ⊂ ' + r.hr.l + '~' + r.hr.r + ')');
    check(r.gr.l >= r.hr.l - 0.5 && r.gr.r <= r.hr.r + 0.5 && r.greetLines === 1, tag + ' 인사말 한 줄·히어로 안 (' + r.gr.l + '~' + r.gr.r + ', ' + r.greetLines + '줄)');
    check(r.spans.length === 2 && r.spans.every(s => s.h <= r.lh * 1.35) && r.spans[1].top > r.spans[0].top + 1, tag + ' 구호 2줄 각각 한 줄(줄바꿈 없음, lh ' + r.lh + ', h ' + r.spans.map(s => s.h).join('/') + ')');
    check(r.spans.every(s => s.right <= r.hr.r + 0.5), tag + ' 구호 줄 오른쪽 히어로 밖으로 안 나감');
    const overlap = !(r.gr.r <= r.sr.l + 0.5 || r.gr.b <= r.sr.t + 0.5 || r.gr.l >= r.sr.r - 0.5);
    check(!overlap, tag + ' 인사말·구호 겹침 없음 (' + (r.sameRow ? '같은 줄 나란히' : (r.wrapped ? '아래 줄로 자연 줄바꿈' : '분리')) + ')');
    check(r.font === '10.5px' || (w <= 380 && parseFloat(r.font) <= 10.5 && parseFloat(r.font) >= 9.5), tag + ' 구호 글자 크기 ' + r.font + ' · nowrap ' + r.nowrap);
    return r;
  };
  const r390 = await measure(390, 844, '390px');
  check(r390.sameRow, '390px 인사말·구호 같은 줄 나란히 배치');
  await shot('home_slogan_1225_76_390.png');
  const heroEl = await page.$('.home-hero');
  if (heroEl) { await heroEl.screenshot({ path: path.join(OUT, 'home_slogan_1225_76_hero_390.png') }); results.shots.push('test/shots/home_slogan_1225_76_hero_390.png'); console.log('  📸 home_slogan_1225_76_hero_390.png'); }
  const r360 = await measure(360, 740, '360px');
  check(r360.sameRow || r360.wrapped, '360px 인사말·구호 같은 줄 또는 아래 줄 자연 배치');
  await shot('home_slogan_1225_76_360.png');

  /* ---------- 3) 콘솔 에러 0 ---------- */
  check(errs.length === 0, '콘솔 에러 0' + (errs.length ? ' — ' + errs.slice(0, 3).join(' | ') : ''));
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
