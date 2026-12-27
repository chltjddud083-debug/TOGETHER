// 1225-57 브라우저 검증 — 동행부(TOGETHER): 우하단 ↻ 새로고침 버튼 (↑ → ↓ → ↻ → 🏠)
//  viewport: 390×844 · 1280×900
//  - 로그인 화면에서 ↻ 숨김(#appShell 밖 노출 없음)
//  - ↑ → ↓ → ↻ → 🏠 세로 스택 · 우측 정렬 · 간격 6px · 미니 36px 원형 · 홈 44px · 탭바 위
//  - 시트·모달 열림 → ↻ 숨김 / 닫힘 → 다시 표시
//  - 맨 아래 스크롤 시 마지막 카드가 ↻ 스택에 안 가림
//  - 클릭 → registration.update() 1회 호출 → .spinning 회전 → 페이지 새로고침 → 탭 상태 복원(1223-22) 유지
//  - 가로 넘침 0 · 콘솔 에러 0 · 대표 스크린샷 저장
// usage: node test/browser_1225_57.js
const fs = require('fs');
const path = require('path');
const http = require('http');
const puppeteer = require('/workspace/uilab/node_modules/puppeteer');

const ROOT = path.join(__dirname, '..');
const OUT = path.join(__dirname, 'shots');
const REPORT = path.join(__dirname, 'fab_refresh_1225_57_report.json');
const CHROME = '/workspace/.cache/puppeteer/chrome/linux-160.0.8195.19/chrome-linux64/chrome';
const MIME = { '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'application/javascript; charset=utf-8', '.json': 'application/json', '.webmanifest': 'application/manifest+json', '.png': 'image/png', '.jpg': 'image/jpeg', '.svg': 'image/svg+xml' };

function serve(root) {
  return new Promise((res) => {
    const srv = http.createServer((q, r) => {
      const u = decodeURIComponent(q.url.split('?')[0]);
      const rel = u === '/' ? '/index.html' : u;
      const file = path.join(root, path.normalize(rel).replace(/^(\\.\\.[/\\\\])+/, ''));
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
  const db = {};
  try { const s = sessionStorage.getItem('__tg_db_snap'); if (s) Object.assign(db, JSON.parse(s)); } catch (e) {}
  window.__db = db; window.__net = [];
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
    let body = null;
    try {
      if (m === 'GET') body = getPath(p);
      else if (m === 'PUT') { const v = opt.body ? JSON.parse(opt.body) : null; setPath(p, v); body = v; }
      else if (m === 'PATCH') { const v = JSON.parse(opt.body); for (const k of Object.keys(v)) setPath(p + '/' + k, v[k]); body = getPath(p); }
      else if (m === 'DELETE') { setPath(p, null); body = null; }
      else if (m === 'POST') { const v = JSON.parse(opt.body); const key = 'p' + String(++seq).padStart(3, '0'); setPath(p + '/' + key, v); body = { name: key }; }
    } catch (e) { return Promise.resolve({ ok: false, status: 500, json: () => Promise.resolve({ error: String(e) }) }); }
    return Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve(JSON.parse(JSON.stringify(body))) });
  };
}

const results = { checks: [], errors: [], shots: [], summary: null };
function check(ok, msg) { results.checks.push({ ok: !!ok, msg }); console.log('  ' + (ok ? '✓' : '✗') + ' ' + msg); }

function rectInfoScript() {
  const ids = ['fabTop', 'fabBottom', 'fabRefresh', 'fabHome'];
  const r = {};
  ids.forEach((id) => {
    const e = document.getElementById(id);
    const b = e.getBoundingClientRect();
    const cs = getComputedStyle(e);
    r[id] = { x: Math.round(b.left), y: Math.round(b.top), top: Math.round(b.top), w: Math.round(b.width), h: Math.round(b.height), right: Math.round(b.right), bottom: Math.round(b.bottom), disp: cs.display, rad: cs.borderRadius };
  });
  const nav = document.getElementById('bnav').getBoundingClientRect();
  const main = document.getElementById('app').getBoundingClientRect();
  const ref = document.getElementById('fabRefresh');
  return {
    r, navTop: Math.round(nav.top), navGap: Math.round(nav.top - r.fabHome.bottom),
    iw: window.innerWidth, mainRight: Math.round(main.right),
    text: ref.textContent.trim(), aria: ref.getAttribute('aria-label'), title: ref.getAttribute('title'),
    cls: ref.className,
    order: r.fabTop.bottom <= r.fabBottom.top && r.fabBottom.bottom <= r.fabRefresh.top && r.fabRefresh.bottom <= r.fabHome.top,
    sameRight: [r.fabTop.right, r.fabBottom.right, r.fabRefresh.right].every((v) => v === r.fabHome.right),
    gaps: [r.fabBottom.top - r.fabTop.bottom, r.fabRefresh.top - r.fabBottom.bottom, r.fabHome.top - r.fabRefresh.bottom],
    inView: ids.every((k) => r[k].x >= 0 && r[k].right <= window.innerWidth && r[k].y >= 0),
    aboveNav: r.fabHome.bottom < Math.round(nav.top) && r.fabRefresh.bottom < Math.round(nav.top) && r.fabBottom.bottom < Math.round(nav.top),
    allRound: ids.every((k) => r[k].rad.indexOf('50%') >= 0),
  };
}

async function runViewport(browser, base, w, h, tag) {
  const page = await browser.newPage();
  const errs = [];
  page.on('console', (m) => { if (m.type() === 'error') errs.push('console: ' + m.text().slice(0, 300)); });
  page.on('pageerror', (e) => errs.push('pageerror: ' + String((e && e.message) || e).slice(0, 300)));
  await page.setViewport({ width: w, height: h, deviceScaleFactor: 2 });
  await page.evaluateOnNewDocument(stubPage);
  await page.setRequestInterception(true);
  page.on('request', (req) => { const u = req.url(); if (/^http:\/\/127\.0\.0\.1/.test(u) || /^data:/.test(u) || /^blob:/.test(u)) req.continue().catch(() => {}); else req.abort().catch(() => {}); });

  const shot = async (name) => { await sleep(260); const file = path.join(OUT, name); await page.screenshot({ path: file }); results.shots.push(path.relative(ROOT, file)); console.log('  📸 ' + name); };
  const overflow = async (label) => { const r = await page.evaluate(() => ({ sw: document.documentElement.scrollWidth, iw: window.innerWidth, bw: document.body.scrollWidth })); check(r.sw <= r.iw + 1 && r.bw <= r.iw + 1, tag + ' ' + label + ' 가로 넘침 없음 (' + r.sw + ' ≤ ' + r.iw + ')'); };

  console.log('\n=== ' + tag + 'px ===');
  await page.goto(base, { waitUntil: 'domcontentloaded', timeout: 15000 });
  await page.waitForSelector('.gate-card', { timeout: 8000 });
  await sleep(200);

  /* ---------- 1) 로그인 화면: ↻ 숨김 (#appShell 밖 노출 없음) ---------- */
  const gate = await page.evaluate(() => {
    const el = document.getElementById('fabRefresh');
    if (!el) return { exists: false };
    const b = el.getBoundingClientRect();
    return { exists: true, inShell: !!el.closest('#appShell'), shellDisp: getComputedStyle(document.getElementById('appShell')).display, w: Math.round(b.width), h: Math.round(b.height), visible: !!(el.offsetParent) && getComputedStyle(el).display !== 'none' };
  });
  check(gate.exists && gate.inShell && gate.shellDisp === 'none' && gate.w === 0 && !gate.visible, tag + ' 로그인 화면: ↻ 버튼은 #appShell 안 · 숨김 (w=' + gate.w + ')');

  /* ---------- 2) 가입(오너) → 앱 진입 ---------- */
  await page.click('.gate-tab:nth-child(2)'); await sleep(150);
  const fill = (sel, v) => page.$eval(sel, (el, vv) => {
    const proto = el.tagName === 'TEXTAREA' ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
    const set = Object.getOwnPropertyDescriptor(proto, 'value').set; set.call(el, vv);
    el.dispatchEvent(new Event('input', { bubbles: true })); el.dispatchEvent(new Event('change', { bubbles: true }));
  }, v);
  await fill('#signupId', 'choe'); await fill('#signupName', '최성영'); await fill('#signupPw', '1234'); await fill('#signupPw2', '1234');
  await page.click('#btnSignup');
  await page.waitForSelector('#appShell', { visible: true, timeout: 10000 });
  await page.waitForFunction(() => !document.getElementById('toastRoot').children.length, { timeout: 6000 }).catch(() => {});
  await sleep(300);

  /* ---------- 3) 스택 배치: ↑ → ↓ → ↻ → 🏠 ---------- */
  await page.evaluate(() => { TG.app.go('mission'); TG.missions.setView('mine'); window.scrollTo(0, 0); });
  await page.waitForSelector('#missionSums', { timeout: 6000 });
  await sleep(300);
  await overflow('미션 내 미션');
  const lay = await page.evaluate(rectInfoScript);
  results['layout' + tag] = lay;
  check(lay.order && lay.sameRight && lay.gaps.join(',') === '6,6,6', tag + ' 스택 위→아래 ↑ → ↓ → ↻ → 🏠 · 우측 정렬 · 간격 6px (' + lay.gaps.join('/') + 'px)');
  check(lay.r.fabTop.w === 36 && lay.r.fabBottom.w === 36 && lay.r.fabRefresh.w === 36 && lay.r.fabRefresh.h === 36 && lay.r.fabHome.w === 44 && lay.allRound, tag + ' ↻ 미니 원형 36px · ↑↓ 36px · 🏠 44px (' + [lay.r.fabTop.w, lay.r.fabBottom.w, lay.r.fabRefresh.w, lay.r.fabHome.w].join('/') + 'px)');
  check(lay.inView && lay.aboveNav && lay.navGap >= 8 && lay.navGap <= 12, tag + ' 4버튼 모두 뷰포트 안 · 탭바 위 (간격 ' + lay.navGap + 'px)');
  check(lay.text === '↻' && lay.aria === '새로고침' && lay.title === '새로고침' && lay.cls.indexOf('fab-mini') >= 0, tag + ' ↻ 글자·aria-label·title "새로고침" · fab-mini 클래스');
  if (w >= 1200) {
    check(lay.mainRight - lay.r.fabRefresh.right >= 0 && lay.mainRight - lay.r.fabRefresh.right <= 30 && lay.r.fabRefresh.right <= lay.iw, tag + ' ↻ 버튼: 본문 오른쪽 안쪽 정렬 (간격 ' + (lay.mainRight - lay.r.fabRefresh.right) + 'px)');
  } else {
    check(lay.iw - lay.r.fabRefresh.right === 12, tag + ' ↻ 버튼 우측 여백 12px (' + lay.r.fabRefresh.right + 'px)');
  }
  await shot('fab_1225_57_' + tag + '.png');

  /* ---------- 4) 시트·모달 열림 → 숨김, 닫힘 → 표시 ---------- */
  await page.evaluate(() => TG.missions.openWeeklyStatusSheet());
  await page.waitForSelector('#weeklyStatusTbl', { timeout: 5000 }); await sleep(250);
  const sheetHide = await page.evaluate(() => getComputedStyle(document.getElementById('fabRefresh')).display);
  await page.evaluate(() => TG.missions.closeMission(true)); await sleep(250);
  const afterSheet = await page.evaluate(() => getComputedStyle(document.getElementById('fabRefresh')).display);
  check(sheetHide === 'none' && afterSheet !== 'none', tag + ' 미션 시트 열림 → ↻ 숨김 · 닫힘 → 다시 표시 (' + sheetHide + ' → ' + afterSheet + ')');
  await page.evaluate(() => TG.modal('테스트', '<div>x</div>')); await sleep(150);
  const modalHide = await page.evaluate(() => getComputedStyle(document.getElementById('fabRefresh')).display);
  await page.evaluate(() => TG.closeModal()); await sleep(200);
  const afterModal = await page.evaluate(() => getComputedStyle(document.getElementById('fabRefresh')).display);
  check(modalHide === 'none' && afterModal !== 'none', tag + ' 모달 열림 → ↻ 숨김 · 닫힘 → 다시 표시 (' + modalHide + ' → ' + afterModal + ')');

  /* ---------- 5) 홈 탭에서도 표시 ---------- */
  await page.evaluate(() => TG.app.go('home')); await sleep(300);
  const homeDisp = await page.evaluate(() => ({ r: getComputedStyle(document.getElementById('fabRefresh')).display, t: getComputedStyle(document.getElementById('fabTop')).display }));
  check(homeDisp.r !== 'none' && homeDisp.t !== 'none', tag + ' 홈 탭에서도 ↻·↑ 표시 (홈 버튼만 숨김)');

  /* ---------- 6) 맨 아래 스크롤: 마지막 카드가 4단 스택 위에서 안 가림 ---------- */
  await page.evaluate(() => { TG.app.go('mission'); TG.missions.setView('mine'); window.scrollTo(0, 0); });
  await page.waitForSelector('#missionSums', { timeout: 6000 }); await sleep(250);
  await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight)); await sleep(200);
  const bottomClear = await page.evaluate(() => {
    const cards = Array.from(document.querySelectorAll('#app .card, #app .mission-sum'));
    const last = cards[cards.length - 1];
    const ft = document.getElementById('fabTop').getBoundingClientRect();
    return { lastBottom: Math.round(last.getBoundingClientRect().bottom), fabTop: Math.round(ft.top), clear: last.getBoundingClientRect().bottom <= ft.top + 1 };
  });
  results['bottomClear' + tag] = bottomClear;
  check(bottomClear.clear, tag + ' 맨 아래 스크롤: 마지막 카드 끝(' + bottomClear.lastBottom + 'px)이 플로팅 스택 위(' + bottomClear.fabTop + 'px)에서 안 가림');
  await page.evaluate(() => window.scrollTo(0, 0)); await sleep(150);

  /* ---------- 7) 클릭 → SW update() → 회전 → 새로고침 → 탭 상태 복원 ---------- */
  await page.evaluate(() => { TG.missions.setView('all'); });
  await sleep(300);
  await page.evaluate(() => {
    try { sessionStorage.setItem('__tg_db_snap', JSON.stringify(window.__db)); } catch (e) {}
    sessionStorage.removeItem('__tg_upd');
    Object.defineProperty(navigator, 'serviceWorker', {
      value: { getRegistration: () => Promise.resolve({ update: () => { try { sessionStorage.setItem('__tg_upd', '1'); } catch (e) {} return Promise.resolve(); } }) },
      configurable: true
    });
    window.__beforeReloadMarker = 'alive';
  });
  const preState = await page.evaluate(() => ({ tab: TG.ui.tab, mView: TG.ui.mView }));
  await page.evaluate(() => { document.getElementById('fabRefresh').click(); });
  /* 클릭 직후 회전 클래스 확인 (240ms 뒤 새로고침) */
  await sleep(60);
  const spinNow = await page.evaluate(() => { const b = document.getElementById('fabRefresh'); return { exists: !!b, spinning: !!(b && b.classList.contains('spinning')), marker: window.__beforeReloadMarker }; });
  check(spinNow.spinning, tag + ' ↻ 클릭 → 버튼 .spinning 회전 시작');
  await Promise.all([
    page.waitForNavigation({ waitUntil: 'domcontentloaded', timeout: 10000 }),
    page.waitForFunction(() => window.__beforeReloadMarker !== 'alive', { timeout: 10000 }).catch(() => {})
  ]);
  await page.waitForSelector('#appShell', { visible: true, timeout: 10000 }).catch(() => {});
  await page.waitForFunction(() => window.TG && TG.app && TG.auth && TG.auth.me && TG.auth.me(), { timeout: 8000 }).catch(() => {});
  await sleep(600);
  const afterReload = await page.evaluate(() => ({
    reloaded: window.__beforeReloadMarker !== 'alive',
    upd: sessionStorage.getItem('__tg_upd'),
    tab: TG.ui.tab, mView: TG.ui.mView,
    shell: getComputedStyle(document.getElementById('appShell')).display,
    hasBtn: !!document.getElementById('fabRefresh'),
    ver: TG.VERSION
  }));
  results['reload' + tag] = afterReload;
  check(afterReload.reloaded && afterReload.upd === '1', tag + ' ↻ 클릭 → registration.update() 호출 후 페이지 새로고침');
  check(afterReload.shell !== 'none' && afterReload.hasBtn && afterReload.tab === preState.tab && afterReload.mView === preState.mView, tag + ' 새로고침 후 로그인 유지 · 화면 상태 복원(' + preState.tab + '/' + preState.mView + ' → ' + afterReload.tab + '/' + afterReload.mView + ')');
  check(afterReload.ver === '1225-57', tag + ' 새로고침 후 버전 1225-57 (' + afterReload.ver + ')');
  await overflow('새로고침 후');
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
    await runViewport(browser, base, 390, 844, '390');
    await runViewport(browser, base, 1280, 900, '1280');
  } finally {
    await browser.close(); srv.close();
  }
  const passed = results.checks.filter((c) => c.ok).length, failed = results.checks.filter((c) => !c.ok).length;
  results.summary = { passed, failed, total: results.checks.length };
  fs.writeFileSync(REPORT, JSON.stringify(results, null, 2));
  console.log('\n=== 1225-57 ↻ 새로고침 버튼 브라우저 검증: ' + passed + ' 통과, ' + failed + ' 실패 · 콘솔에러 ' + results.errors.length + ' · 스크린샷 ' + results.shots.length + '장 ===');
  process.exit(failed || results.errors.length ? 1 : 0);
})().catch((e) => { console.error('브라우저 테스트 예외:', e); fs.writeFileSync(REPORT, JSON.stringify(Object.assign({ error: String((e && e.stack) || e) }, results), null, 2)); process.exit(1); });
