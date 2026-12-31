// 1225-100 브라우저 검증 — 동행부(TOGETHER): 감사일기 기록 전체 나열(접힘 없음) + 기도 제목 드래그 순서 변경
//  viewport: 390×844 · 360×640 · 로컬 mock DB만 사용(실제 Firebase 요청 0)
//  - 감사일기: 9건 모두 표시(더보기 없음), 이번 주/지난 주/이전 주 주별 소제목, 지난 주 글 잠금(1225-96)·삭제 확인 팝업(1225-97) 유지
//  - 기도 제목: ⋮⋮ 손잡이 실제 마우스 드래그로 순서 변경 → o 필드만 평탄 PATCH · 타이머·입력 포커스 유지 · 재진입 후 순서 유지
//  - 짧은 탭·체크 토글·500ms 길게 누르기 수정과 충돌 없음 · 가로 넘침 0 · 콘솔 에러 0 · 실제 Firebase 요청 0
//  스크린샷: thanks_all_1225_100_390.png · prayer_reorder_drag_1225_100_390.png · prayer_reorder_after_1225_100_390.png
// usage: node test/browser_1225_100.js
const fs = require('fs');
const path = require('path');
const http = require('http');
const puppeteer = require('/workspace/uilab/node_modules/puppeteer');

const ROOT = path.join(__dirname, '..');
const OUT = path.join(__dirname, 'shots');
const REPORT = path.join(__dirname, 'thanks_full_prayer_drag_1225_100_report.json');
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
  try { Object.defineProperty(navigator, 'vibrate', { value: function () { return true; }, configurable: true }); } catch (e) {}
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

const results = { checks: [], errors: [], shots: [], viewports: {} };
function check(ok, msg) { results.checks.push({ ok: !!ok, msg }); console.log('  ' + (ok ? '✓' : '✗') + ' ' + msg); }

async function runViewport(browser, base, w, h, tag, doShots) {
  const page = await browser.newPage();
  const errs = [];
  const externalReqs = [];
  page.on('console', (m) => { if (m.type() === 'error') errs.push('console: ' + m.text().slice(0, 300)); });
  page.on('pageerror', (e) => errs.push('pageerror: ' + String((e && e.message) || e).slice(0, 300)));
  await page.setViewport({ width: w, height: h, deviceScaleFactor: 2 });
  await page.evaluateOnNewDocument(stubPage);
  await page.setRequestInterception(true);
  page.on('request', (req) => {
    const u = req.url();
    if (/firebaseio\.com/.test(u)) externalReqs.push(u);
    if (/^http:\/\/127\.0\.0\.1/.test(u) || /^data:/.test(u) || /^blob:/.test(u)) req.continue().catch(() => {}); else req.abort().catch(() => {});
  });

  const clearToast = async () => { try { await page.evaluate(() => { const t = document.getElementById('toastRoot'); if (t) t.innerHTML = ''; }); } catch (e) {} };
  const shot = async (name) => {
    try { await clearToast(); await sleep(260); } catch (e) {}
    const file = path.join(OUT, name);
    await page.screenshot({ path: file }); results.shots.push(path.relative(ROOT, file)); console.log('  📸 ' + name);
  };
  const wait = (fn, arg, timeout) => page.waitForFunction(fn, { timeout: timeout || 8000 }, arg);
  const setVal = async (sel, val) => {
    await page.waitForSelector(sel, { timeout: 6000 });
    await page.$eval(sel, (el, v) => {
      const proto = HTMLInputElement.prototype;
      const setter = Object.getOwnPropertyDescriptor(proto, 'value').set;
      setter.call(el, v);
      el.dispatchEvent(new Event('input', { bubbles: true }));
      el.dispatchEvent(new Event('change', { bubbles: true }));
    }, val);
  };

  console.log('\n=== ' + tag + 'px (' + w + '×' + h + ') ===');
  await page.goto(base, { waitUntil: 'domcontentloaded', timeout: 15000 });
  await page.waitForSelector('.gate-card', { timeout: 8000 });
  await sleep(200);

  /* ---------- 0) 오너 가입 · 버전 ---------- */
  await page.click('.gate-tab:nth-child(2)'); await sleep(150);
  await setVal('#signupId', 'choe'); await setVal('#signupName', '최성영'); await setVal('#signupPw', '1234'); await setVal('#signupPw2', '1234');
  await page.click('#btnSignup');
  await page.waitForSelector('#appShell', { visible: true, timeout: 10000 });
  await wait(() => window.TG && TG.auth && TG.auth.me && TG.auth.me() && TG.auth.me().id === 'choe', null, 8000);
  await sleep(350);
  const ver = await page.evaluate(() => TG.VERSION);
  check(ver === '1225-100', tag + ' 앱 버전 1225-100 (' + ver + ')');

  /* ---------- 1) 감사일기: 기록 전체 나열(더보기 없음) · 주별 구분 · 잠금/확인 팝업 ---------- */
  await page.click('.bnav-btn[data-tab="mission"]');
  await page.waitForSelector('#thanksCard', { visible: true, timeout: 6000 });
  await sleep(250);
  await page.click('#thanksCard');
  await page.waitForSelector('#thanksTitle', { visible: true, timeout: 6000 });
  await sleep(250);
  const seededThanks = await page.evaluate(async () => {
    TG.today = () => '2027-01-01';
    const me = TG.auth.me();
    const seed = {
      T100_today: { userKey: me.key, date: '2027-01-01', title: '새해 첫 감사', text: '2027년 첫 감사일기 본문', createdAt: 9001 },
      T100_31: { userKey: 'u_someone100', date: '2026-12-31', title: '다른 부서원 감사', text: '12/31 감사 본문', createdAt: 9009 },
      T100_w30: { userKey: me.key, date: '2026-12-30', title: '연말 감사', text: '한 해를 지켜 주셔서 감사', createdAt: 9002 },
      T100_w29: { userKey: 'u_kim100', date: '2026-12-29', title: '이번 주 김임원 감사', text: '이번 주 감사 본문', createdAt: 9003 },
      T100_prev27: { userKey: me.key, date: '2026-12-27', title: '지난 주 내 감사', text: '지난 주 감사 본문', createdAt: 9004 },
      T100_prev23: { userKey: 'u_kim100', date: '2026-12-23', title: '지난 주 김임원 감사', text: '지난 주 김임원 본문', createdAt: 9005 },
      T100_old18: { userKey: me.key, date: '2026-12-18', title: '그 이전 주 감사', text: '12/18 감사 본문', createdAt: 9006 },
      T100_old07: { userKey: 'u_kim100', date: '2026-12-07', title: '12월 첫주 감사', text: '12/07 감사 본문', createdAt: 9007 },
      T100_2025: { userKey: me.key, date: '2025-12-29', title: '2025년 감사', text: '2025년 감사 본문', createdAt: 9008 }
    };
    TG.missions.allThanksShown = 5;
    TG.missions.allFilter.thanks = { q: '', who: '' };
    if (TG.data.together_users) {
      TG.data.together_users.u_kim100 = { id: 'kim', name: '김임원', role: 'member', status: 'approved' };
      TG.data.together_users.u_someone100 = { id: 'park', name: '박청년', role: 'member', status: 'approved' };
    }
    await TG.db.set('together_mission_thanks', seed);
    await new Promise(r => setTimeout(r, 250));
    TG.missions.renderSheetBody();
    return { key: me.key, today: TG.today() };
  });
  await sleep(450);
  const readThanks = () => page.evaluate(() => {
    const L = document.getElementById('allThanksList');
    const sb = document.querySelector('#missionSheet .sheet-body');
    const norm = (s) => String(s || '').replace(/\s+/g, ' ').trim();
    const weeks = Array.from(document.querySelectorAll('#allThanksList .th-week')).map((w) => {
      const hd = w.querySelector('.th-week-head');
      return {
        wk: w.getAttribute('data-week'),
        cls: w.className,
        badge: norm((w.querySelector('.th-week-now') || w.querySelector('.th-week-tag') || {}).textContent),
        label: norm(w.querySelector('.th-week-label').textContent),
        count: norm(w.querySelector('.th-week-count').textContent),
        headOverflow: hd.scrollWidth > hd.clientWidth + 1,
        entries: Array.from(w.querySelectorAll('.entry')).map((e) => ({
          id: e.getAttribute('data-id'),
          title: norm((e.querySelector('.entry-title') || {}).textContent),
          date: norm((e.querySelector('.entry-date') || {}).textContent),
          editBtns: e.querySelectorAll('.entry-acts .mini-btn').length,
          lock: !!e.querySelector('.entry-lock-tag') && e.querySelector('.entry-lock-tag').textContent.indexOf('지난주 글') >= 0,
          lockText: norm((e.querySelector('.entry-lock-tag') || {}).textContent),
          overflow: e.scrollWidth > e.clientWidth + 1
        }))
      };
    });
    return {
      exists: !!L, count: L ? L.querySelectorAll('.entry').length : 0,
      moreBtn: !!document.getElementById('moreThanksBtn'), canList: !!document.getElementById('allThanksList'),
      listText: L ? L.textContent : '',
      weeks: weeks,
      listHead: (() => { const h = document.querySelector('#sheetBody .all-list-head'); return h ? norm(h.textContent) : ''; })(),
      docOverflow: document.documentElement.scrollWidth > window.innerWidth + 1 || document.body.scrollWidth > window.innerWidth + 1,
      sheet: sb ? { sw: sb.scrollWidth, cw: sb.clientWidth } : null,
      listWidth: L ? Math.round(L.getBoundingClientRect().width) : 0
    };
  });
  let T = await readThanks();
  results.viewports[tag] = { seededThanks, thanks: { count: T.count, weeks: T.weeks.map(x => x.wk) } };
  check(T.exists && T.canList && T.listHead.indexOf('전체 참가자 감사일기 모아보기') >= 0 && T.listHead.indexOf('9건') >= 0, tag + ' 감사일기 모아보기 · 9건 (' + T.listHead + ')');
  check(T.count === 9 && !T.moreBtn && T.listText.indexOf('더 보기') < 0, tag + ' 감사일기 9건 모두 표시 · 더보기 버튼 없음 (count ' + T.count + ')');
  check(T.listText.indexOf('2025년 감사') >= 0 && T.listText.indexOf('다른 부서원 감사') >= 0 && T.listText.indexOf('새해 첫 감사') >= 0, tag + ' 가장 오래된 글·다른 참가자 글·내 글 모두 표시');
  check(T.weeks.map(x => x.wk).join(',') === '2026-12-28,2026-12-21,2026-12-14,2026-12-07,2025-12-29', tag + ' 주별 묶음 최신 주가 위 (' + T.weeks.map(x => x.wk).join(' > ') + ')');
  check(T.weeks.map(x => x.label).join('|') === '이번 주 12/28 ~ 01/03|지난 주 12/21 ~ 12/27|12/14 ~ 12/20|12/07 ~ 12/13|2025. 12/29 ~ 01/04', tag + ' 주별 소제목 = 이번 주/지난 주/날짜 범위·연도 (' + T.weeks.map(x => x.label).join(' | ') + ')');
  check(T.weeks.map(x => x.count).join(',') === '4건,2건,1건,1건,1건', tag + ' 주별 건수 (' + T.weeks.map(x => x.count).join(' | ') + ')');
  check(T.weeks[0].cls.indexOf('th-week-current') >= 0 && T.weeks[0].badge === '이번 주' && T.weeks[1].badge === '지난 주', tag + ' 이번 주 배지·강조 / 지난 주 태그');
  check(T.weeks[0].entries.map(x => x.id).join(',') === 'T100_today,T100_31,T100_w30,T100_w29', tag + ' 이번 주 안 최신 날짜·글 순 (' + T.weeks[0].entries.map(x => x.id).join(',') + ')');
  check(T.weeks[0].entries.every(x => x.editBtns === 2 && !x.lock) && T.weeks.slice(1).every(w => w.entries.every(x => x.editBtns === 0 && x.lock && x.lockText.indexOf('지난주 글') >= 0)), tag + ' 이번 주=수정·삭제 버튼 / 지난 주·이전 주=🔒 지난주 글(1225-96 유지)');
  check(!T.docOverflow && T.sheet && T.sheet.sw <= T.sheet.cw + 1 && !T.weeks.some(x => x.headOverflow) && !T.weeks.some(w => w.entries.some(e => e.overflow)), tag + ' 감사일기 목록 가로 넘침 0 (doc ' + T.docOverflow + ' · 시트 ' + (T.sheet ? T.sheet.sw + ' ≤ ' + T.sheet.cw : '-') + ')');
  if (doShots) {
    await page.evaluate(() => {
      const sb = document.querySelector('#missionSheet .sheet-body');
      const head = document.querySelector('#sheetBody .all-list-head');
      if (sb && head) sb.scrollTop = Math.max(0, head.offsetTop - 8);
    });
    await sleep(300);
    await shot('thanks_all_1225_100_390.png');
  }
  /* 검색·필터도 접힘 없이 전부 */
  await setVal('#allThanksQ', '김임원'); await sleep(400);
  T = await readThanks();
  check(T.count === 3 && !T.moreBtn && T.weeks.map(x => x.wk).join(',') === '2026-12-28,2026-12-21,2026-12-07', tag + ' 검색(김임원) → 3건 모두 표시 · 주별 유지 (' + T.count + ')');
  await setVal('#allThanksQ', ''); await sleep(400);
  T = await readThanks();
  check(T.count === 9 && !T.moreBtn, tag + ' 검색 지우기 → 9건 모두 복귀');
  /* 삭제 확인 팝업 유지(1225-97) — 취소하면 그대로 */
  await page.click('#allThanksList .entry[data-id="T100_today"] .entry-acts .mini-btn.danger');
  await page.waitForSelector('#confirmOk', { visible: true, timeout: 4000 });
  const cf = await page.evaluate(() => ({ ok: document.getElementById('confirmOk').textContent, cancel: document.getElementById('confirmCancel').textContent, msg: document.getElementById('modalRoot').textContent }));
  check(cf.ok === '삭제' && cf.cancel === '취소' && cf.msg.indexOf('이 감사일기를 삭제할까요?') >= 0, tag + ' 이번 주 감사일기 삭제 → 확인 팝업 먼저(1225-97 유지)');
  await page.click('#confirmCancel'); await sleep(300);
  T = await readThanks();
  check(T.count === 9 && T.listText.indexOf('새해 첫 감사') >= 0, tag + ' 확인 취소 → 감사일기 그대로');

  /* ---------- 2) 기도 제목: 실제 마우스 드래그 순서 변경 ---------- */
  await page.evaluate(() => { try { TG.missions.closeMission(true); } catch (e) {} });
  await sleep(250);
  const seededPrayer = await page.evaluate(async () => {
    const me = TG.auth.me();
    TG.lsSet('together_prayerTitlesOpen_' + me.key, true);
    await TG.db.set('together_meta/prayer_titles/' + me.key, {
      pt100_a: { t: '첫 번째 제목', d: false, c: 101, dAt: null, o: 1 },
      pt100_b: { t: '두 번째 제목', d: true, c: 102, dAt: 222, o: 2 },
      pt100_c: { t: '세 번째 제목', d: false, c: 103, dAt: null, o: 3 },
      pt100_d: { t: '네 번째 제목', d: false, c: 104, dAt: null, o: 4 }
    });
    await TG.db.set('together_meta/prayer_titles/u_other100/ptOther100', { t: '남의 기도 제목', d: true, c: 1, dAt: 2, o: 1 });
    await new Promise(r => setTimeout(r, 250));
    return { key: me.key };
  });
  await page.waitForSelector('#prayerCard', { visible: true, timeout: 6000 });
  await sleep(200);
  await page.click('#prayerCard');
  await page.waitForSelector('#prTimer', { visible: true, timeout: 6000 });
  await sleep(400);
  /* 타이머 시작 + 입력칸에 초안 입력(포커스 보호 검증용) */
  await page.click('#prStartBtn'); await sleep(1250);
  await page.click('#prayerTitleInput');
  await page.type('#prayerTitleInput', '새 기도 제목', { delay: 15 });
  await sleep(120);
  await page.evaluate(() => {
    window.__prTimerBefore = document.getElementById('prTimer');
    window.__timerTextBeforeDrag = document.getElementById('prTimer').textContent;
    window.__pinBeforeDrag = document.getElementById('prayerTitleInput');
    const card = document.getElementById('prayerTitlesCard');
    if (card && card.scrollIntoView) card.scrollIntoView({ block: 'center' });
  });
  await sleep(300);
  const readPrayer = () => page.evaluate(() => {
    const list = document.getElementById('prayerTitlesList');
    const card = document.getElementById('prayerTitlesCard');
    const rows = Array.from(document.querySelectorAll('#prayerTitlesList .prt-row')).map((r) => {
      const h = r.querySelector('.prt-drag'); const hr = h ? h.getBoundingClientRect() : null;
      const rr = r.getBoundingClientRect();
      return {
        id: r.getAttribute('data-id'), text: (r.querySelector('.prt-text') || {}).textContent || '',
        done: r.classList.contains('done'), handle: !!h && h.textContent.trim() === '⋮⋮' && h.getAttribute('aria-label') === '기도 제목 순서 변경',
        handleW: hr ? Math.round(hr.width) : 0, handleH: hr ? Math.round(hr.height) : 0,
        top: Math.round(rr.top), height: Math.round(rr.height), width: Math.round(rr.width),
        overflow: r.scrollWidth > r.clientWidth + 1
      };
    });
    const sb = document.querySelector('#missionSheet .sheet-body');
    const pr = window.__pinBeforeDrag;
    return {
      rows, order: rows.map(r => r.id),
      phCount: document.querySelectorAll('#prayerTitlesList .prt-ph').length,
      dragRowCount: document.querySelectorAll('#prayerTitlesList .prt-row-drag').length,
      hint: (() => { const h = document.getElementById('prayerTitlesHint'); return h ? { hidden: !!h.hidden, text: h.textContent } : null; })(),
      timerSame: document.getElementById('prTimer') === window.__prTimerBefore,
      timerText: document.getElementById('prTimer') ? document.getElementById('prTimer').textContent : null,
      timerBefore: window.__timerTextBeforeDrag,
      focusSame: document.activeElement === pr,
      activeId: document.activeElement ? (document.activeElement.id || document.activeElement.className || document.activeElement.tagName) : '',
      inputValue: document.getElementById('prayerTitleInput') ? document.getElementById('prayerTitleInput').value : null,
      sheetKey: TG.missions.sheetKey,
      docOverflow: document.documentElement.scrollWidth > window.innerWidth + 1 || document.body.scrollWidth > window.innerWidth + 1,
      sheet: sb ? { sw: sb.scrollWidth, cw: sb.clientWidth } : null,
      cardWidth: card ? Math.round(card.getBoundingClientRect().width) : 0
    };
  });
  let P = await readPrayer();
  results.viewports[tag].prayer = { seeded: seededPrayer, order: P.order };
  check(P.order.join(',') === 'pt100_a,pt100_b,pt100_c,pt100_d', tag + ' 기도 제목 초기 순서 = o 1..4 (' + P.order.join(',') + ')');
  check(P.rows.every(r => r.handle && r.handleW >= 22 && r.handleH >= 28), tag + ' 각 줄 ⋮⋮ 드래그 손잡이 보임 (' + P.rows.map(r => r.handleW + '×' + r.handleH).join(' ') + ')');
  check(P.hint && !P.hint.hidden && P.hint.text.indexOf('순서를 바꿀 수 있어요') >= 0, tag + ' 드래그 안내 표시');
  check(!P.docOverflow && P.sheet && P.sheet.sw <= P.sheet.cw + 1 && !P.rows.some(r => r.overflow), tag + ' 기도 제목 목록 가로 넘침 0 (시트 ' + (P.sheet ? P.sheet.sw + ' ≤ ' + P.sheet.cw : '-') + ')');
  check(P.focusSame && P.inputValue === '새 기도 제목', tag + ' 준비: 추가 입력칸 포커스·초안 "' + P.inputValue + '"');

  /* 짧은 탭(이동 없음) → 순서 변경 없음 */
  const writesShortBefore = await page.evaluate(() => window.__writes.length);
  const hBoxA = await page.$eval('#prayerTitlesList .prt-row[data-id="pt100_a"] .prt-drag', (el) => { const r = el.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; });
  await page.mouse.click(hBoxA.x, hBoxA.y);
  await sleep(300);
  P = await readPrayer();
  const writesShortAfter = await page.evaluate(() => window.__writes.length);
  check(P.order.join(',') === 'pt100_a,pt100_b,pt100_c,pt100_d' && P.phCount === 0 && P.dragRowCount === 0 && writesShortAfter === writesShortBefore, tag + ' 짧은 탭(손잡이 클릭) → 순서·DB 변화 없음');

  /* 실제 마우스 드래그: 첫 번째 줄을 세 번째 자리로 */
  const rectsDrag = await page.$$eval('#prayerTitlesList .prt-row', (els) => els.map((e) => { const r = e.getBoundingClientRect(); return { id: e.getAttribute('data-id'), top: r.top, bottom: r.bottom, height: r.height }; }));
  const rectA = rectsDrag.find(r => r.id === 'pt100_a'), rectD = rectsDrag.find(r => r.id === 'pt100_d');
  const dragTargetY = rectD.top + Math.min(8, rectD.height * 0.25);
  const writesDragBefore = await page.evaluate(() => window.__writes.length);
  await page.mouse.move(hBoxA.x, hBoxA.y);
  await page.mouse.down();
  await page.mouse.move(hBoxA.x, hBoxA.y + 16, { steps: 4 });
  await sleep(80);
  await page.mouse.move(hBoxA.x, dragTargetY, { steps: 10 });
  await sleep(160);
  const midDrag = await page.evaluate(() => ({
    phCount: document.querySelectorAll('#prayerTitlesList .prt-ph').length,
    dragRow: (() => { const d = document.querySelector('#prayerTitlesList .prt-row-drag'); return d ? { id: d.getAttribute('data-id'), position: getComputedStyle(d).position, shadow: getComputedStyle(d).boxShadow } : null; })(),
    phIndex: Array.from(document.getElementById('prayerTitlesList').children).indexOf(document.querySelector('#prayerTitlesList .prt-ph')),
    dIndex: Array.from(document.getElementById('prayerTitlesList').children).indexOf(document.querySelector('.prt-row[data-id="pt100_d"]')),
    focusSame: document.activeElement === window.__pinBeforeDrag,
    timerSame: document.getElementById('prTimer') === window.__prTimerBefore
  }));
  check(midDrag.phCount === 1 && midDrag.dragRow && midDrag.dragRow.id === 'pt100_a' && midDrag.dragRow.position === 'fixed', tag + ' 드래그 중 — 드는 행 떠 있음(fixed·그림자) · 자리 표시 (' + JSON.stringify(midDrag.dragRow) + ')');
  check(midDrag.phIndex >= 0 && midDrag.phIndex < midDrag.dIndex, tag + ' 드래그 중 자리 표시가 네 번째 줄 앞으로 이동 (' + midDrag.phIndex + ' < ' + midDrag.dIndex + ')');
  if (doShots) await shot('prayer_reorder_drag_1225_100_390.png');
  await page.mouse.up();
  await sleep(550);
  P = await readPrayer();
  const dragResult = await page.evaluate((key) => {
    const col = window.__getPath('together_meta/prayer_titles/' + key) || {};
    const other = window.__getPath('together_meta/prayer_titles/u_other100') || {};
    return {
      col, other,
      writes: window.__writes.slice().filter(w => w.p.indexOf('together_meta') === 0),
      timerRunning: !!(TG.missions.prState && TG.missions.prState().running),
      toast: (document.getElementById('toastRoot') || {}).textContent || ''
    };
  }, seededPrayer.key);
  const writesSinceDrag = await page.evaluate((n) => window.__writes.slice(n), writesDragBefore);
  check(P.order.join(',') === 'pt100_b,pt100_c,pt100_a,pt100_d', tag + ' 아래로 드래그 → [b, c, a, d] 순서 (' + P.order.join(',') + ')');
  check(P.phCount === 0 && P.dragRowCount === 0, tag + ' 놓은 뒤 자리 표시·고스트 정리');
  const c1 = dragResult.col;
  check(c1.pt100_b && c1.pt100_b.o === 1 && c1.pt100_c.o === 2 && c1.pt100_a.o === 3 && c1.pt100_d.o === 4, tag + ' DB o = 새 순서 1..4 (' + [c1.pt100_b.o, c1.pt100_c.o, c1.pt100_a.o, c1.pt100_d.o].join(',') + ')');
  check(c1.pt100_a.t === '첫 번째 제목' && c1.pt100_a.d === false && c1.pt100_a.c === 101 && c1.pt100_a.dAt === null && c1.pt100_b.t === '두 번째 제목' && c1.pt100_b.d === true && c1.pt100_b.c === 102 && c1.pt100_b.dAt === 222, tag + ' t·d·c·dAt 다른 필드 모두 보존');
  check(JSON.stringify(dragResult.other) === JSON.stringify({ ptOther100: { t: '남의 기도 제목', d: true, c: 1, dAt: 2, o: 1 } }), tag + ' 남의 기도 제목 변화 0');
  const wDrag = writesSinceDrag.filter(w => w.p.indexOf('together_meta') === 0);
  check(wDrag.length === 1 && wDrag[0].m === 'PATCH' && wDrag[0].p === 'together_meta/prayer_titles/' + seededPrayer.key, tag + ' 순서 저장 = 본인 prayer_titles/<me.key> PATCH 1건 (' + (wDrag[0] ? wDrag[0].m + ' ' + wDrag[0].p : 'none') + ')');
  const wKeys = wDrag[0] ? Object.keys(wDrag[0].body || {}).sort() : [];
  check(wDrag.length === 1 && wKeys.length === 3 && wKeys.every(k => /^pt100_[abc]\/o$/.test(k)) && wDrag[0].body['pt100_a/o'] === 3 && wDrag[0].body['pt100_b/o'] === 1 && wDrag[0].body['pt100_c/o'] === 2, tag + ' 바뀐 o 필드만 평탄 multi-path PATCH (' + wKeys.join(',') + ')');
  check(P.timerSame && P.sheetKey === 'prayer' && dragResult.timerRunning, tag + ' 저장 후 시트 다시 그리지 않음 — 타이머 요소 그대로·계속 실행 (' + P.timerBefore + ' → ' + P.timerText + ')');
  const tSec = (s) => { const m = String(s || '').match(/^(\d+):(\d+)$/); return m ? Number(m[1]) * 60 + Number(m[2]) : -1; };
  check(tSec(P.timerText) >= tSec(P.timerBefore) && tSec(P.timerText) > 0, tag + ' 타이머가 리셋되지 않고 계속 누적 (' + P.timerBefore + ' → ' + P.timerText + ')');
  check(P.focusSame && P.inputValue === '새 기도 제목', tag + ' 드래그 저장 후 추가 입력칸 포커스·초안 유지 (' + P.activeId + ')');
  check(P.docOverflow === false && P.sheet.sw <= P.sheet.cw + 1 && !P.rows.some(r => r.overflow), tag + ' 순서 변경 뒤에도 가로 넘침 0');
  if (doShots) {
    await page.evaluate(() => { const card = document.getElementById('prayerTitlesCard'); if (card && card.scrollIntoView) card.scrollIntoView({ block: 'center' }); });
    await sleep(300);
    await shot('prayer_reorder_after_1225_100_390.png');
  }

  /* 재진입(서버 재로드 후 시트 다시 열기) → 바뀐 순서대로 렌더 */
  await page.evaluate(async () => { try { TG.db.load(); } catch (e) {} await new Promise(r => setTimeout(r, 300)); TG.missions.closeMission(true); });
  await sleep(250);
  await page.click('#prayerCard');
  await page.waitForSelector('#prTimer', { visible: true, timeout: 6000 });
  await sleep(450);
  P = await readPrayer();
  check(P.order.join(',') === 'pt100_b,pt100_c,pt100_a,pt100_d', tag + ' 재진입 후에도 바뀐 o 순서대로 렌더 (' + P.order.join(',') + ')');
  check(P.rows.map(r => r.text).join('|') === '두 번째 제목|세 번째 제목|첫 번째 제목|네 번째 제목', tag + ' 재진입 제목 순서 (' + P.rows.map(r => r.text).join(' | ') + ')');

  /* 위로 드래그: 마지막 줄을 맨 위로 */
  await page.evaluate(() => { const card = document.getElementById('prayerTitlesCard'); if (card && card.scrollIntoView) card.scrollIntoView({ block: 'center' }); });
  await sleep(250);
  const rectsUp = await page.$$eval('#prayerTitlesList .prt-row', (els) => els.map((e) => { const r = e.getBoundingClientRect(); return { id: e.getAttribute('data-id'), top: r.top, bottom: r.bottom, height: r.height }; }));
  const rectDUp = rectsUp.find(r => r.id === 'pt100_d'), rectBUp = rectsUp.find(r => r.id === 'pt100_b');
  const hBoxD = await page.$eval('#prayerTitlesList .prt-row[data-id="pt100_d"] .prt-drag', (el) => { const r = el.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; });
  const upTargetY = rectBUp.top + 6;
  const writesUpBefore = await page.evaluate(() => window.__writes.length);
  await page.mouse.move(hBoxD.x, hBoxD.y);
  await page.mouse.down();
  await page.mouse.move(hBoxD.x, hBoxD.y - 16, { steps: 4 });
  await page.mouse.move(hBoxD.x, upTargetY, { steps: 10 });
  await sleep(120);
  await page.mouse.up();
  await sleep(500);
  P = await readPrayer();
  const upW = await page.evaluate((n) => window.__writes.slice(n).filter(w => w.p.indexOf('together_meta') === 0), writesUpBefore);
  const cUp = await page.evaluate((key) => window.__getPath('together_meta/prayer_titles/' + key), seededPrayer.key);
  check(P.order.join(',') === 'pt100_d,pt100_b,pt100_c,pt100_a', tag + ' 위로 드래그 → [d, b, c, a] (' + P.order.join(',') + ')');
  check(cUp.pt100_d.o === 1 && cUp.pt100_b.o === 2 && cUp.pt100_c.o === 3 && cUp.pt100_a.o === 4, tag + ' 위로 드래그 후 o 1..4');
  check(upW.length === 1 && upW[0].m === 'PATCH' && upW[0].p === 'together_meta/prayer_titles/' + seededPrayer.key && Object.keys(upW[0].body || {}).every(k => /\/o$/.test(k)), tag + ' 위로 드래그도 o 필드만 PATCH (' + (upW[0] ? Object.keys(upW[0].body).join(',') : '-') + ')');

  /* 체크 토글·길게 누르기 수정 그대로 동작 */
  const writesTogBefore = await page.evaluate(() => window.__writes.length);
  await page.click('#prayerTitlesList .prt-row[data-id="pt100_b"] .prt-toggle');
  await sleep(450);
  const afterTog = await page.evaluate((key) => ({
    item: (window.__getPath('together_meta/prayer_titles/' + key) || {}).pt100_b || {},
    writes: window.__writes.slice().filter(w => w.p.indexOf('together_meta') === 0)
  }), seededPrayer.key);
  const togW = await page.evaluate((n) => window.__writes.slice(n).filter(w => w.p.indexOf('together_meta') === 0), writesTogBefore);
  check(afterTog.item.d === false && afterTog.item.dAt == null && afterTog.item.o === 2, tag + ' 체크 토글 정상 동작 · o 유지 (d=' + afterTog.item.d + ', o=' + afterTog.item.o + ')');
  check(togW.length === 1 && togW[0].m === 'PATCH' && togW[0].p === 'together_meta/prayer_titles/' + seededPrayer.key + '/pt100_b' && Object.keys(togW[0].body || {}).sort().join(',') === 'd,dAt', tag + ' 체크 토글은 d·dAt만 항목 PATCH');
  /* 500ms 길게 누르기 → 인라인 수정 */
  const tglCBox = await page.$eval('#prayerTitlesList .prt-row[data-id="pt100_c"] .prt-toggle', (el) => { const r = el.getBoundingClientRect(); return { x: r.left + 20, y: r.top + r.height / 2 }; });
  await page.mouse.move(tglCBox.x, tglCBox.y);
  await page.mouse.down();
  await sleep(650);
  const editOpen = await page.evaluate(() => !!document.getElementById('prayerTitleEditInput'));
  await page.mouse.up();
  check(editOpen, tag + ' 500ms 길게 누르기 → 인라인 수정 유지');
  if (editOpen) {
    await page.keyboard.press('Escape'); await sleep(250);
  }
  P = await readPrayer();
  check(P.order.join(',') === 'pt100_d,pt100_b,pt100_c,pt100_a', tag + ' 길게 누르기 뒤 순서 그대로');

  /* ---------- 3) mock DB만 사용 · 콘솔 에러 0 · 실제 Firebase 요청 0 ---------- */
  const writes = await page.evaluate(() => window.__writes.map(x => x.m + ' ' + x.p));
  check(writes.every(p => /^[A-Z]+ together_/.test(p)), tag + ' mock DB만 사용(together_*) (' + writes.length + '건)');
  check(externalReqs.length === 0, tag + ' 실제 Firebase 요청 0 (' + externalReqs.length + ')');
  check(errs.length === 0, tag + ' 콘솔 에러 0 (' + errs.join(' | ') + ')');
  results.errors.push(...errs.map(e => tag + ': ' + e));
  results.viewports[tag].final = { order: P.order, writes: writes.length };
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
    await runViewport(browser, base, 390, 844, '390', true);
    await runViewport(browser, base, 360, 640, '360', false);
  } finally {
    await browser.close(); srv.close();
  }
  const passed = results.checks.filter((c) => c.ok).length, failed = results.checks.filter((c) => !c.ok).length;
  results.summary = { passed, failed, total: results.checks.length };
  fs.writeFileSync(REPORT, JSON.stringify(results, null, 2));
  console.log('\n=== 1225-100 감사일기 전체 나열·기도 제목 드래그 브라우저 검증: ' + passed + ' 통과, ' + failed + ' 실패 · 콘솔에러 ' + results.errors.length + ' · 스크린샷 ' + results.shots.length + '장 ===');
  process.exit(failed || results.errors.length ? 1 : 0);
})().catch((e) => { console.error('브라우저 테스트 예외:', e); fs.writeFileSync(REPORT, JSON.stringify(Object.assign({ error: String((e && e.stack) || e) }, results), null, 2)); process.exit(1); });
