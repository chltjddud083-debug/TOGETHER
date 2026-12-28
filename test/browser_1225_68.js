// 1225-68 브라우저 검증 — 동행부(TOGETHER): 맥체인 상단 「오늘의 성경」 추가 (광양교회 성경읽기 · 신약 하루 1장씩 218일 · 1독 연동)
//  viewport: 390×844
//  - 2026-12-28 맥체인 팝업: 「오늘의 성경 / 마가복음 15장」 카드가 「1 역대하 33장」 바로 위
//  - 스크린샷 today_bible_1225_68_390.png (카드 위치·배지·마가복음 15장)
//  - 카드 탭 체크 → together_mission_mcheyne/<uid>/_todayBible/2026-12-28 = true · 1독 읽은 장수 0→1 (완료 일수 0/365 유지)
//  - 스크린샷 today_bible_checked_1225_68_390.png (체크 후 1독 달성률 증가)
//  - 📖 말씀 → 개역한글 뷰어 마가복음 15장 바로 열기 · 체크 버튼 숨김
//  - 자정 잠금(2026-12-29 내일 → disabled + 토스트) · 범위 밖(2026-12-27·2027-08-03) 카드 숨김 · 가로 넘침 0 · 콘솔 에러 0
// usage: node test/browser_1225_68.js
const fs = require('fs');
const path = require('path');
const http = require('http');
const puppeteer = require('/workspace/uilab/node_modules/puppeteer');

const ROOT = path.join(__dirname, '..');
const OUT = path.join(__dirname, 'shots');
const REPORT = path.join(__dirname, 'today_bible_1225_68_report.json');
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
  const writesNow = () => page.evaluate(() => JSON.parse(JSON.stringify(window.__writes)));
  const resetWrites = () => page.evaluate(() => { window.__writes.length = 0; });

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
  const todayStr = await page.evaluate(() => TG.today());
  results.today = todayStr;
  check(todayStr === '2026-12-28', tag + ' 오늘 날짜 = 2026-12-28 (' + todayStr + ')');

  /* ---------- 1) 맥체인 팝업 — 오늘의 성경 카드가 「1 역대하 33장」 바로 위 ---------- */
  await page.evaluate(() => {
    TG.ui.tab = 'mission'; TG.ui.mView = 'mine';
    TG.missions.mcDate = '2026-12-28'; TG.missions.mcMonth = '2026-12'; TG.missions.mcCalOpen = false;
    TG.app.render();
    TG.missions.openMission('mcheyne');
  });
  await page.waitForSelector('#mcTodayBibleRow', { visible: true, timeout: 6000 });
  await sleep(350);
  const card = await page.evaluate(() => {
    const row = document.getElementById('mcTodayBibleRow');
    const next = row ? row.nextElementSibling : null;
    const rows = Array.from(document.querySelectorAll('.mc-reads .mc-read'));
    const badge = row ? row.querySelector('.mc-tb-badge') : null;
    const chk = document.getElementById('mcTodayBibleChk');
    const openBtn = document.getElementById('mcTodayBibleOpen');
    return {
      count: rows.length, firstId: rows[0] ? rows[0].id : '', secondIdx: rows[1] ? rows[1].getAttribute('data-idx') : '',
      nextIdx: next ? next.getAttribute('data-idx') : '', nextText: next ? next.textContent.replace(/\s+/g, ' ').trim() : '',
      badge: badge ? badge.textContent.trim() : '', full: row ? (row.querySelector('.mc-full') ? row.querySelector('.mc-full').textContent.trim() : '') : '',
      cls: row ? row.className : '', chkOnclick: chk ? chk.getAttribute('onclick') : '', chkDisabled: chk ? chk.disabled : null,
      openOnclick: openBtn ? openBtn.getAttribute('onclick') : '', openText: openBtn ? openBtn.textContent.trim() : '',
      bg: row ? getComputedStyle(row).backgroundColor : '', border: row ? getComputedStyle(row).borderTopColor : '',
      read: document.getElementById('mcDonutRead') ? document.getElementById('mcDonutRead').textContent : '',
      days: document.getElementById('mcDonutDays') ? document.getElementById('mcDonutDays').textContent : ''
    };
  });
  results.card390 = card;
  check(card.count === 5 && card.firstId === 'mcTodayBibleRow' && card.secondIdx === '0' && card.nextIdx === '0', tag + ' 카드 줄 = 오늘의 성경 1 + 맥체인 4본문 · 오늘의 성경이 「1」번 바로 위 (rows ' + card.count + ')');
  check(card.badge === '오늘의 성경', tag + ' 배지 라벨 「오늘의 성경」 (' + card.badge + ')');
  check(card.full === '마가복음 15장', tag + ' 2026-12-28 카드 본문 = 마가복음 15장 (' + card.full + ')');
  check(card.nextText.indexOf('역대하 33장') >= 0, tag + ' 바로 아래 첫 맥체인 카드 = 1 역대하 33장 («' + card.nextText + '»)');
  check(card.cls.indexOf('mc-today-bible') >= 0, tag + ' 구분 스타일 클래스 .mc-today-bible (' + card.cls + ')');
  check(card.chkOnclick.indexOf("TG.missions.toggleTodayBible('2026-12-28')") >= 0 && card.chkDisabled === false, tag + ' 카드 본문 클릭 = toggleTodayBible(2026-12-28) · 활성');
  check(card.openOnclick.indexOf('stopPropagation') >= 0 && card.openOnclick.indexOf("TG.bible.openTodayBible('2026-12-28')") >= 0 && card.openText.indexOf('말씀') >= 0, tag + ' 📖 말씀 버튼 = stopPropagation + openTodayBible(2026-12-28)');
  check(card.read === '0 / 1,189장' && card.days === '0 / 365일', tag + ' 체크 전 1독 0 / 1,189장 · 완료 0 / 365일 (' + card.read + ' · ' + card.days + ')');
  await overflow('맥체인 팝업(오늘의 성경)');
  await shot('today_bible_1225_68_390.png');

  /* ---------- 2) 카드 탭 체크 → 1독 읽은 장수 +1 · 맥체인 완료 일수·슬롯 비간섭 ---------- */
  await resetWrites();
  await page.click('#mcTodayBibleChk');
  await wait(() => {
    const r = document.getElementById('mcDonutRead');
    return r && r.textContent.indexOf('1 / 1,189장') >= 0;
  }, null, 6000);
  await sleep(300);
  const after = await page.evaluate(() => {
    const me = TG.auth.me();
    const userNode = (window.__db.together_mission_mcheyne || {})[me.key] || {};
    const row = document.getElementById('mcTodayBibleRow');
    const bs = TG.missions.bibleStats(me.key);
    const mp = TG.missions.mcProgress(me.key);
    return {
      key: me.key,
      state: TG.missions.todayBibleState(me.key, '2026-12-28'),
      saved: userNode._todayBible ? userNode._todayBible['2026-12-28'] : undefined,
      dayNode: userNode['2026-12-28'] === undefined ? null : userNode['2026-12-28'],
      read: document.getElementById('mcDonutRead') ? document.getElementById('mcDonutRead').textContent : '',
      remain: document.getElementById('mcDonutRemain') ? document.getElementById('mcDonutRemain').textContent : '',
      pct: document.getElementById('mcDonutPct') ? document.getElementById('mcDonutPct').textContent : '',
      days: document.getElementById('mcDonutDays') ? document.getElementById('mcDonutDays').textContent : '',
      bs: bs, mp: mp,
      done: row ? row.classList.contains('done') : false,
      badge: row && row.querySelector('.mc-tb-badge') ? row.querySelector('.mc-tb-badge').textContent.trim() : '',
      mcheyneSlots: TG.missions.mcheyneState(me.key, '2026-12-28')
    };
  });
  const wAfter = await writesNow();
  results.afterCheck390 = { after, writes: wAfter };
  check(after.state === true && after.saved === true, tag + ' 체크 저장 = together_mission_mcheyne/' + after.key + '/_todayBible/2026-12-28 = true');
  check(after.dayNode === null && after.mcheyneSlots.every(x => !x), tag + ' 맥체인 4본문 날짜 노드(0~3)·슬롯은 건드리지 않음');
  check(after.read === '1 / 1,189장' && after.remain === '1,188장', tag + ' 체크 후 1독 읽은 장수 0→1 / 1,189장 · 남은 1,188장 (' + after.read + ' · ' + after.remain + ')');
  check(after.bs.read === 1 && after.bs.daysDone === 0 && after.mp.done === 0 && after.mp.readings === 0, tag + ' 1독 1장(+1) · 맥체인 완료 일수·읽은 본문은 0 그대로');
  check(after.days === '0 / 365일', tag + ' 완료 일수 0 / 365일 유지 (' + after.days + ')');
  check(after.done === true && after.badge.indexOf('✓ 오늘의 성경') >= 0, tag + ' 체크 후 카드 done · ✓ 오늘의 성경 배지 (' + after.badge + ')');
  check(wAfter.length === 1 && wAfter[0].m === 'PUT' && wAfter[0].p === 'together_mission_mcheyne/' + after.key + '/_todayBible/2026-12-28' && wAfter[0].body === true, tag + ' DB 쓰기 1회 — _todayBible/2026-12-28 에 true 만 기록');
  const mchWrites = wAfter.filter((x) => x.p.indexOf('together_mission_mcheyne/' + after.key + '/2026-12-28') === 0);
  check(mchWrites.length === 0, tag + ' 맥체인 슬롯 경로(together_mission_mcheyne/<uid>/2026-12-28…) 쓰기 0건');
  await overflow('맥체인 팝업(오늘의 성경 체크 후)');
  await shot('today_bible_checked_1225_68_390.png');

  /* ---------- 3) 📖 말씀 → 개역한글 뷰어 마가복음 15장 ---------- */
  await page.click('#mcTodayBibleOpen');
  await page.waitForSelector('#bibleViewer', { visible: true, timeout: 6000 });
  await wait(() => { const b = document.getElementById('bibleBody'); return b && b.querySelectorAll('.bible-v').length > 0; }, null, 8000);
  await sleep(250);
  const bv = await page.evaluate(() => {
    const title = document.getElementById('bibleTitle');
    const body = document.getElementById('bibleBody');
    const first = body.querySelector('.bible-v');
    const chk = document.getElementById('bibleCheckBtn');
    const foot = document.getElementById('bibleFootCloseBtn');
    return {
      title: title ? title.textContent.replace(/\s+/g, ' ').trim() : '',
      first: first ? first.textContent.replace(/\s+/g, ' ').trim().slice(0, 60) : '',
      verseCount: body.querySelectorAll('.bible-v').length,
      chHeading: body.querySelector('.bible-ch-title') ? body.querySelector('.bible-ch-title').textContent.trim() : '',
      chkHidden: chk ? chk.hidden : null, footHidden: foot ? foot.hidden : null
    };
  });
  const krv41 = JSON.parse(fs.readFileSync(path.join(ROOT, 'data/krv/41.json'), 'utf8'));
  results.viewer390 = bv;
  check(bv.title.indexOf('마가복음 15장') >= 0 && bv.title.indexOf('오늘의 성경') >= 0, tag + ' 뷰어 제목 = 마가복음 15장 · 부제 오늘의 성경 («' + bv.title + '»)');
  check(bv.chHeading === '마가복음 15장' && bv.verseCount === krv41.chapters[14].length, tag + ' 마가복음 15장 본문 ' + krv41.chapters[14].length + '절 표시 (' + bv.verseCount + ')');
  check(bv.first.indexOf(krv41.chapters[14][0].slice(0, 20)) >= 0, tag + ' 마가복음 15:1 실제 개역한글 본문 («' + bv.first + '»)');
  check(bv.chkHidden === true && bv.footHidden === false, tag + ' 오늘의 성경 보기 — 읽음 체크 버튼 숨김 · 닫기 버튼 표시');
  await page.click('#bibleFootCloseBtn');
  await wait(() => !document.getElementById('bibleViewer'), null, 6000);
  await sleep(250);

  /* ---------- 4) 해제 → 1독 0장 원복 ---------- */
  await resetWrites();
  await page.click('#mcTodayBibleChk');
  await wait(() => { const r = document.getElementById('mcDonutRead'); return r && r.textContent.indexOf('0 / 1,189장') >= 0; }, null, 6000);
  await sleep(250);
  const off = await page.evaluate(() => {
    const me = TG.auth.me();
    const userNode = (window.__db.together_mission_mcheyne || {})[me.key] || {};
    return { state: TG.missions.todayBibleState(me.key, '2026-12-28'), saved: userNode._todayBible ? userNode._todayBible['2026-12-28'] : undefined, read: TG.missions.bibleStats(me.key).read, txt: document.getElementById('mcDonutRead').textContent };
  });
  const wOff = await writesNow();
  results.afterUncheck390 = { off, writes: wOff };
  check(off.state === false && off.saved === undefined && off.read === 0 && off.txt === '0 / 1,189장', tag + ' 해제 → 체크 삭제 · 1독 0 / 1,189장 원복');
  check(wOff.length === 1 && wOff[0].m === 'DELETE' && wOff[0].p === 'together_mission_mcheyne/' + after.key + '/_todayBible/2026-12-28', tag + ' 해제 DB 쓰기 = DELETE _todayBible/2026-12-28 1회');

  /* ---------- 5) 자정 잠금(내일 2026-12-29) · 범위 밖(2026-12-27 · 2027-08-03) ---------- */
  await page.evaluate(() => { TG.missions.setMcDate('2026-12-29'); });
  await sleep(300);
  const fut = await page.evaluate(() => {
    const row = document.getElementById('mcTodayBibleRow');
    const chk = document.getElementById('mcTodayBibleChk');
    return {
      exists: !!row, locked: row ? row.classList.contains('mc-tb-locked') : false, disabled: chk ? chk.disabled : null,
      text: row ? row.textContent.replace(/\s+/g, ' ').trim() : ''
    };
  });
  results.future390 = fut;
  check(fut.exists && fut.locked && fut.disabled === true && fut.text.indexOf('마가복음 16장') >= 0 && fut.text.indexOf('내일(00:00 이후)부터 체크') >= 0, tag + ' 내일(2026-12-29) 카드 = 마가복음 16장 · 잠금(.mc-tb-locked·disabled·안내)');
  await resetWrites();
  await page.evaluate(() => { document.getElementById('toastRoot').innerHTML = ''; return TG.missions.toggleTodayBible('2026-12-29'); });
  await sleep(200);
  const futRes = await page.evaluate(() => ({
    toast: document.getElementById('toastRoot').textContent,
    state: TG.missions.todayBibleState(TG.auth.me().key, '2026-12-29'),
    read: TG.missions.bibleStats(TG.auth.me().key).read
  }));
  const wFut = await writesNow();
  check(futRes.state === false && futRes.read === 0 && futRes.toast.indexOf('내일(00:00 이후)부터 체크할 수 있어요') >= 0 && wFut.length === 0, tag + ' 미래 날짜 체크 차단 — 토스트 안내 · 상태 변화 0 · DB 쓰기 0');

  await page.evaluate(() => { TG.missions.setMcDate('2026-12-27'); }); await sleep(250);
  const before = await page.evaluate(() => ({ has: !!document.getElementById('mcTodayBibleRow'), rows: document.querySelectorAll('.mc-read-row').length, label: document.querySelector('.mc-date-label') ? document.querySelector('.mc-date-label').textContent : '' }));
  check(before.has === false && before.rows === 4, tag + ' 2026-12-27(시작 전) 오늘의 성경 카드 숨김 · 맥체인 4본문만');
  await page.evaluate(() => { TG.missions.setMcDate('2027-08-03'); }); await sleep(250);
  const afterEnd = await page.evaluate(() => ({ has: !!document.getElementById('mcTodayBibleRow') }));
  check(afterEnd.has === false, tag + ' 2027-08-03(종료 후) 오늘의 성경 카드 숨김');
  await page.evaluate(() => { TG.missions.setMcDate('2027-08-02'); }); await sleep(250);
  const lastDay = await page.evaluate(() => { const r = document.getElementById('mcTodayBibleRow'); return r ? r.textContent.replace(/\s+/g, ' ').trim() : ''; });
  check(lastDay.indexOf('요한계시록 22장') >= 0, tag + ' 2027-08-02(마지막 날) 카드 = 요한계시록 22장 («' + lastDay + '»)');

  /* ---------- 6) 버전 · 콘솔 에러 ---------- */
  const ver = await page.evaluate(() => TG.VERSION);
  check(ver === '1225-68', tag + ' 앱 버전 1225-68 (' + ver + ')');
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
  console.log('\n=== 1225-68 오늘의 성경 카드(맥체인 상단·218일·1독 연동) 브라우저 검증: ' + passed + ' 통과, ' + failed + ' 실패 · 콘솔에러 ' + results.errors.length + ' · 스크린샷 ' + results.shots.length + '장 ===');
  process.exit(failed || results.errors.length ? 1 : 0);
})().catch((e) => { console.error('브라우저 테스트 예외:', e); fs.writeFileSync(REPORT, JSON.stringify(Object.assign({ error: String((e && e.stack) || e) }, results), null, 2)); process.exit(1); });
