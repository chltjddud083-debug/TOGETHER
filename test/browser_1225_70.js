// 1225-70 브라우저 검증 — 동행부(TOGETHER): 성경읽기 1독(1,189장) 100% 초과 그래프·퍼센트 표시
//  viewport: 390×844
//  - 로컬 목 DB에 read = 1,350장(113.5% · +161장 초과) 시나리오를 넣고 맥체인(성경읽기) 팝업 도넛 렌더 확인
//  - 도넛: 파란 100% 한 바퀴(#2563eb, dashoffset 0) + 초과분 13.5%(48.6°) 틸 두 번째 호(#0f766e) · 중앙 「113.5%」 + 「초과」
//  - 요약: 1,350 / 1,189장 · 초과 읽음 +161장 (1독 완료) · 완료 일수 N / 365일
//  - 가로 바: 파란 100% 위에 틸 초과분 13.5% 겹침 · 컨테이너 밖으로 넘침 0
//  - 390px 가로 넘침 0 · 콘솔 에러 0 · 앱 버전 1225-70
//  - 스크린샷: bible_over100_1225_70_390.png
// usage: node test/browser_1225_70.js
const fs = require('fs');
const path = require('path');
const http = require('http');
const puppeteer = require('/workspace/uilab/node_modules/puppeteer');

const ROOT = path.join(__dirname, '..');
const OUT = path.join(__dirname, 'shots');
const REPORT = path.join(__dirname, 'bible_over100_1225_70_report.json');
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
  const db = {};
  window.__db = db; window.__net = []; window.__writes = [];
  Object.defineProperty(navigator, 'serviceWorker', { value: undefined, configurable: true });
  function getPath(p) { let cur = db; for (const s of p.split('/').filter(Boolean)) { if (cur == null || typeof cur !== 'object') return null; cur = cur[s]; } return cur === undefined ? null : JSON.parse(JSON.stringify(cur)); }
  function setPath(p, v) { const seg = p.split('/').filter(Boolean); let cur = db; for (let i = 0; i < seg.length - 1; i++) { if (cur[seg[i]] == null || typeof cur[seg[i]] !== 'object') cur[seg[i]] = {}; cur = cur[seg[i]]; } if (v == null) delete cur[seg[seg.length - 1]]; else cur[seg[seg.length - 1]] = JSON.parse(JSON.stringify(v)); }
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

  const shot = async (name) => { try { await page.evaluate(() => { const t = document.getElementById('toastRoot'); if (t) t.innerHTML = ''; }); } catch (e) {} await sleep(280); const file = path.join(OUT, name); await page.screenshot({ path: file }); results.shots.push(path.relative(ROOT, file)); console.log('  📸 ' + name); };
  const overflow = async (label) => { const r = await page.evaluate(() => ({ sw: document.documentElement.scrollWidth, iw: window.innerWidth, bw: document.body.scrollWidth })); check(r.sw <= r.iw + 1 && r.bw <= r.iw + 1, tag + ' ' + label + ' 가로 넘침 없음 (' + r.sw + ' ≤ ' + r.iw + ')'); };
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
  check(ver === '1225-70', tag + ' 앱 버전 1225-70 (' + ver + ')');
  const todayStr = await page.evaluate(() => TG.today());
  results.today = todayStr;
  check(todayStr === '2026-12-28', tag + ' 오늘 날짜 = 2026-12-28 (' + todayStr + ')');

  /* ---------- 1) 2026-12-28 성경읽기 팝업 열기 (초기 0.0% · 두 번째 호 없음) ---------- */
  await page.evaluate(() => {
    TG.ui.tab = 'mission'; TG.ui.mView = 'mine'; TG.app.render();
    TG.missions.mcDate = '2026-12-28'; TG.missions.mcMonth = '2026-12'; TG.missions.mcCalOpen = false;
    TG.missions.openMission('mcheyne');
  });
  await page.waitForSelector('#mcDonutCard', { visible: true, timeout: 6000 });
  await sleep(350);
  const zero = await page.evaluate(() => ({
    pct: document.getElementById('mcDonutPct').textContent,
    read: document.getElementById('mcDonutRead').textContent,
    remain: document.getElementById('mcDonutRemain').textContent,
    span: document.querySelector('.mc-donut-center span').textContent,
    hasOver: !!document.getElementById('mcDonutOver') || !!document.getElementById('mcDonutBarOver')
  }));
  results.zero390 = zero;
  check(zero.pct === '0.0%' && zero.read === '0 / 1,189장' && zero.remain === '1,189장' && zero.span === '달성' && !zero.hasOver, tag + ' 기록 없음 — 0.0% · 0 / 1,189장 · 남은 1,189장 · 달성 (두 번째 호 없음)');

  /* ---------- 2) 로컬 목 DB에 read = 1,350장 (113.5% · +161장 초과) 시나리오 ---------- */
  const seeded = await page.evaluate(async () => {
    const k = TG.auth.me().key;
    const B = TG.bible, MC = window.MCHEYNE;
    const slots = [];
    MC.days.forEach((d, di) => d.forEach((r, si) => { slots.push({ di, si, keys: B.chapterKeysOfRef(r) }); }));
    const node = {}; let sum = 0, slotCount = 0, days = 0;
    for (const s of slots) {
      if (sum + s.keys.length > 1350) continue;
      const ymd = TG.addDays('2026-01-01', s.di);
      if (!node[ymd]) { node[ymd] = {}; days++; }
      node[ymd][s.si] = true;
      sum += s.keys.length; slotCount++;
      if (sum === 1350) break;
    }
    await TG.db.set('together_mission_mcheyne/' + k, node);
    return { key: k, sum, slotCount, days };
  });
  results.seeded390 = seeded;
  check(seeded.sum === 1350 && seeded.slotCount > 1000 && seeded.days > 200, tag + ' 로컬 목 DB 시나리오 — read = 1,350장 (' + seeded.slotCount + '본문 · ' + seeded.days + '일 체크)');
  await wait(() => TG.missions.bibleStats(TG.auth.me().key).read === 1350, null, 6000);
  await page.evaluate(() => { TG.missions.renderSheetBody(); });
  await wait(() => { const p = document.getElementById('mcDonutPct'); return p && p.textContent === '113.5%'; }, null, 6000);
  await sleep(950); // 도넛/바 transition(.8s) 종료 대기

  const over = await page.evaluate(() => {
    const k = TG.auth.me().key;
    const bs = TG.missions.bibleStats(k);
    const card = document.getElementById('mcDonutCard');
    const wrap = card.querySelector('.mc-donut-svg-wrap');
    const pctEl = document.getElementById('mcDonutPct');
    const spanEl = card.querySelector('.mc-donut-center span');
    const fill = document.getElementById('mcDonutFill');
    const overArc = document.getElementById('mcDonutOver');
    const readEl = document.getElementById('mcDonutRead');
    const remainEl = document.getElementById('mcDonutRemain');
    const daysEl = document.getElementById('mcDonutDays');
    const rows = Array.from(card.querySelectorAll('.mc-donut-row')).map((r) => r.textContent.replace(/\s+/g, ' ').trim());
    const bar = document.getElementById('mcDonutBar');
    const barFill = document.getElementById('mcDonutBarFill');
    const barOver = document.getElementById('mcDonutBarOver');
    const cr = card.getBoundingClientRect(), wr = wrap.getBoundingClientRect(), pr = pctEl.getBoundingClientRect();
    const br = bar.getBoundingClientRect(), bfr = barFill.getBoundingClientRect(), bor = barOver ? barOver.getBoundingClientRect() : null;
    const cs = (el) => getComputedStyle(el);
    const oDash = overArc ? parseFloat(overArc.getAttribute('stroke-dasharray')) : null;
    const oOff = overArc ? parseFloat(overArc.getAttribute('stroke-dashoffset')) : null;
    return {
      bs: { read: bs.read, uniqueRead: bs.uniqueRead, total: bs.total, pct: bs.pct, pctText: bs.pctText, remain: bs.remain, remaining: bs.remaining, overflow: bs.overflow, lap: bs.lap, daysDone: bs.daysDone },
      pct: pctEl.textContent, span: spanEl.textContent, read: readEl.textContent, remain: remainEl.textContent, days: daysEl.textContent, rows,
      cardOver: card.classList.contains('over'), centerOver: card.querySelector('.mc-donut-center').classList.contains('over'),
      fillOff: parseFloat(fill.getAttribute('stroke-dashoffset')), fillDash: parseFloat(fill.getAttribute('stroke-dasharray')), fillStroke: cs(fill).stroke,
      overExists: !!overArc, overDash: oDash, overOff: oOff, overStroke: overArc ? cs(overArc).stroke : '', overWidth: overArc ? cs(overArc).strokeWidth : '',
      overAngle: overArc ? (1 - oOff / oDash) * 360 : 0,
      aria: card.querySelector('svg.mc-donut').getAttribute('aria-label'),
      wrapBox: { l: wr.left, r: wr.right, t: wr.top, b: wr.bottom }, pctBox: { l: pr.left, r: pr.right, t: pr.top, b: pr.bottom },
      cardBox: { l: cr.left, r: cr.right, t: cr.top, b: cr.bottom },
      bar: {
        exists: !!bar, w: br.width, left: br.left, right: br.right, h: br.height,
        fillW: bfr.width, fillBg: cs(barFill).backgroundColor, fillRight: bfr.right,
        overW: bor ? bor.width : null, overBg: barOver ? cs(barOver).backgroundColor : '', overRight: bor ? bor.right : null,
        overflow: cs(bar).overflow, barRight: br.right, cardRight: cr.right
      }
    };
  });
  results.over390 = over;
  check(over.bs.read === 1350 && over.bs.total === 1189 && over.bs.pct === 113.5 && over.bs.pctText === '113.5%' && over.bs.remain === 0 && over.bs.remaining === 0 && over.bs.overflow === 161 && over.bs.lap === 1, tag + ' bibleStats — read 1,350 · 113.5% · remain 0 · overflow 161 · lap 1 (' + JSON.stringify(over.bs) + ')');
  check(over.bs.uniqueRead > 0 && over.bs.uniqueRead <= 1189, tag + ' 고유 장수(uniqueRead) 별도 계산 · 1,189장 이하 (' + over.bs.uniqueRead + ')');
  check(over.pct === '113.5%' && over.span === '초과' && over.centerOver, tag + ' 도넛 중앙 「113.5%」 + 「초과」 (.mc-donut-center.over)');
  check(over.read === '1,350 / 1,189장' && over.remain === '+161장 (1독 완료)', tag + ' 요약 행 — 1,350 / 1,189장 · +161장 (1독 완료)');
  check(over.rows.some((t) => t.indexOf('초과 읽음') >= 0 && t.indexOf('+161장 (1독 완료)') >= 0) && over.rows.some((t) => t.indexOf('완료 일수') >= 0), tag + ' 하단 행 「초과 읽음 +161장 (1독 완료)」 · 「완료 일수 ' + over.days + '」 (' + over.rows.join(' / ') + ')');
  check(over.aria.indexOf('113.5%') >= 0, tag + ' SVG aria-label 에 113.5% (' + over.aria + ')');
  check(over.fillStroke === 'rgb(37, 99, 235)' && Math.abs(over.fillOff) < 0.01 && Math.abs(over.fillDash - 213.63) < 0.05, tag + ' 파란 1바퀴(#2563eb) 꽉 채움 — dasharray ' + over.fillDash + ' · dashoffset ' + over.fillOff);
  check(over.overExists && over.overStroke === 'rgb(15, 118, 110)' && over.overDash > 213 && over.overOff > 0 && over.overOff < over.overDash, tag + ' 두 번째 호(#0f766e 틸) 겹침 · dasharray ' + over.overDash + ' · dashoffset ' + over.overOff + ' · stroke-width ' + over.overWidth);
  check(Math.abs(over.overAngle - 48.6) < 0.3, tag + ' 두 번째 호 각도 = 초과분 13.5% → 48.6° (실측 ' + over.overAngle.toFixed(2) + '°)');
  check(over.cardOver, tag + ' 100% 초과 카드 .over 클래스');
  check(over.pctBox.l >= over.wrapBox.l - 0.5 && over.pctBox.r <= over.wrapBox.r + 0.5 && over.pctBox.t >= over.wrapBox.t - 0.5 && over.pctBox.b <= over.wrapBox.b + 0.5, tag + ' 중앙 텍스트 「113.5%」 가 도넛 안에 들어감 (pct ' + Math.round(over.pctBox.r - over.pctBox.l) + 'px / wrap ' + Math.round(over.wrapBox.r - over.wrapBox.l) + 'px)');
  check(over.bar.exists && Math.abs(over.bar.w - (over.bar.fillW)) <= 1 && Math.abs(over.bar.fillRight - over.bar.barRight) <= 1 && over.bar.fillBg === 'rgb(37, 99, 235)', tag + ' 가로 바 — 파란 #2563eb 100% 채움 (' + Math.round(over.bar.fillW) + ' / ' + Math.round(over.bar.w) + 'px)');
  check(over.bar.overW != null && Math.abs(over.bar.overW / over.bar.w - 0.135) < 0.008 && over.bar.overBg === 'rgb(15, 118, 110)' && over.bar.overRight <= over.bar.barRight + 1, tag + ' 가로 바 초과분 틸 #0f766e ' + (over.bar.overW ? (over.bar.overW / over.bar.w * 100).toFixed(1) : '?') + '% 겹침 · 컨테이너 안 (over right ' + over.bar.overRight.toFixed(1) + ' ≤ bar right ' + over.bar.barRight.toFixed(1) + ')');
  check(over.bar.right <= over.bar.cardRight + 1 && over.bar.left >= over.cardBox.l - 1 && over.bar.overflow === 'hidden', tag + ' 가로 바가 카드 밖으로 넘치지 않음 (overflow hidden · bar ' + Math.round(over.bar.left) + '~' + Math.round(over.bar.right) + ' / card ' + Math.round(over.cardBox.l) + '~' + Math.round(over.cardBox.r) + ')');

  await page.evaluate(() => { const c = document.getElementById('mcDonutCard'); if (c && c.scrollIntoView) c.scrollIntoView({ block: 'center' }); });
  await sleep(400);
  await overflow('성경읽기 팝업 113.5% 초과 도넛');
  await shot('bible_over100_1225_70_390.png');

  /* ---------- 3) 100% 미만 회귀 — 오늘의 성경 포함 5본문 = 5 / 1,189장 (0.4%) ---------- */
  await page.evaluate(async () => {
    const k = TG.auth.me().key;
    await TG.db.set('together_mission_mcheyne/' + k, { '2026-12-28': { 0: true, 1: true, 2: true, 3: true }, _todayBible: { '2026-12-28': true } });
    TG.missions.renderSheetBody();
  });
  await wait(() => { const p = document.getElementById('mcDonutPct'); return p && p.textContent === '0.4%'; }, null, 6000);
  await sleep(900);
  const five = await page.evaluate(() => ({
    pct: document.getElementById('mcDonutPct').textContent,
    read: document.getElementById('mcDonutRead').textContent,
    remain: document.getElementById('mcDonutRemain').textContent,
    span: document.querySelector('.mc-donut-center span').textContent,
    hasOver: !!document.getElementById('mcDonutOver'), hasBarOver: !!document.getElementById('mcDonutBarOver'),
    bs: (() => { const b = TG.missions.bibleStats(TG.auth.me().key); return { read: b.read, pct: b.pct, remain: b.remain, overflow: b.overflow, lap: b.lap }; })()
  }));
  results.five390 = five;
  check(five.pct === '0.4%' && five.read === '5 / 1,189장' && five.remain === '1,184장' && five.span === '달성' && !five.hasOver && !five.hasBarOver, tag + ' 100% 미만 회귀 — 2026-12-28 5본문 = 5 / 1,189장 (0.4%) · 남은 1,184장 · 두 번째 호 없음');
  check(five.bs.read === 5 && five.bs.pct === 0.4 && five.bs.remain === 1184 && five.bs.overflow === 0 && five.bs.lap === 0, tag + ' 100% 미만 bibleStats — read 5 · 0.4% · remain 1184 · overflow 0 · lap 0');
  await overflow('성경읽기 팝업 0.4% 상태');

  /* ---------- 4) 콘솔 에러 ---------- */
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
  console.log('\n=== 1225-70 성경읽기 1독 100% 초과 그래프·퍼센트 브라우저 검증: ' + passed + ' 통과, ' + failed + ' 실패 · 콘솔에러 ' + results.errors.length + ' · 스크린샷 ' + results.shots.length + '장 ===');
  process.exit(failed || results.errors.length ? 1 : 0);
})().catch((e) => { console.error('브라우저 테스트 예외:', e); fs.writeFileSync(REPORT, JSON.stringify(Object.assign({ error: String((e && e.stack) || e) }, results), null, 2)); process.exit(1); });
