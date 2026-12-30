// 1225-89 브라우저 검증 — 동행부(TOGETHER): 기도 제목 체크리스트 · 완료 기록 날짜별 묶음 · 타이머 리셋 금지 · 30분(1800초) 캡
//  viewport: 390×844 · 360×640 · 로컬 mock DB만 사용(Firebase 실제 DB 쓰기 0)
//  - 나의 기도 제목: 추가(Enter·쉼표 여러 개·＋ 버튼) → 체크(☑·줄긋기) → 인라인 수정(✎·Enter·Esc·blur·500ms 길게 누르기) → 삭제(확인창) → 접힘/펼침 기억
//  - 30분 캡: 600초 자동 완료(진동 1회) 뒤 1799 → 1800초 경계에서 30:00 고정·자동 종료·완료 기록 1800 저장·초과 배지 +20:00 고정·진동 추가 0
//  - 리셋 금지: 재로드(page.reload) · hidden→visible · pageshow·focus·online · 시트 닫기·탭 전환 뒤에도 running·경과 시간 유지 · 15초 확정 저장
//  - 완료 기록: 날짜별 그룹(최신 위) · 날짜 소제목+그날 합계 · 왼쪽 ✓ 날짜 시각 · 가운데 소요 배지 · 오른쪽 취소 · 390/360 1줄·넘침 0
//  - 스크린샷: prayer_titles_1225_89_390.png · prayer_cap30_1225_89_390.png · prayer_records_1225_89_390.png
// usage: node test/browser_1225_89.js
const fs = require('fs');
const path = require('path');
const http = require('http');
const puppeteer = require('/workspace/uilab/node_modules/puppeteer');

const ROOT = path.join(__dirname, '..');
const OUT = path.join(__dirname, 'shots');
const REPORT = path.join(__dirname, 'prayer_1225_89_report.json');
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
  var keep = window.name === 'keep89';
  if (!keep) { try { localStorage.clear(); sessionStorage.clear(); } catch (e) {} }
  var db = {};
  if (keep) { try { db = JSON.parse(localStorage.getItem('__mockdb89') || '{}') || {}; } catch (e) { db = {}; } }
  window.__db = db; window.__net = []; window.__writes = []; window.__vibLog = []; window.__keep89 = keep;
  Object.defineProperty(navigator, 'serviceWorker', { value: undefined, configurable: true });
  try {
    Object.defineProperty(navigator, 'vibrate', { value: function (p) { window.__vibLog.push(p); return true; }, configurable: true });
  } catch (e) {}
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
const toSec = (s) => { const a = String(s || '').split(':').map(Number); if (a.length === 3) return a[0] * 3600 + a[1] * 60 + a[2]; if (a.length === 2) return a[0] * 60 + a[1]; return 0; };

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
  const overflow = async (label) => {
    const r = await page.evaluate(() => {
      const sb = document.querySelector('#missionSheet .sheet-body');
      const rows = Array.from(document.querySelectorAll('.pr-rec, .prt-row')).map(el => el.scrollWidth > el.clientWidth + 1);
      return { sw: document.documentElement.scrollWidth, iw: window.innerWidth, bw: document.body.scrollWidth, ssw: sb ? sb.scrollWidth : 0, scw: sb ? sb.clientWidth : 0, rowOver: rows.some(Boolean) };
    });
    check(r.sw <= r.iw + 1 && r.bw <= r.iw + 1 && (!r.scw || r.ssw <= r.scw + 1) && !r.rowOver, tag + ' ' + label + ' 가로 넘침 없음 (' + r.sw + ' ≤ ' + r.iw + (r.scw ? ' · 시트 ' + r.ssw + ' ≤ ' + r.scw : '') + ' · 줄 넘침 ' + r.rowOver + ')');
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
  const checkState = () => page.evaluate(() => {
    const me = TG.auth.me();
    const k = 'together_timer_' + me.key;
    const st = JSON.parse(localStorage.getItem(k) || 'null');
    const dbp = (window.__db.together_mission_prayer || {})[me.key] || {};
    const today = TG.today();
    const dayRecs = dbp[today] || {};
    const rec = st && st.recKey ? dayRecs[st.recKey] : null;
    const wArr = (window.__writes || []);
    return {
      timer: (document.getElementById('prTimer') || {}).textContent || null,
      stateTxt: (document.getElementById('prTimerState') || {}).textContent || null,
      doneBadge: (document.getElementById('prDoneBadge') || {}).textContent || null,
      overBadge: (document.getElementById('prOverBadge') || {}).textContent || null,
      startDis: !!(document.getElementById('prStartBtn') && document.getElementById('prStartBtn').disabled),
      startTxt: (document.getElementById('prStartBtn') || {}).textContent || null,
      pauseDis: !!(document.getElementById('prPauseBtn') && document.getElementById('prPauseBtn').disabled),
      fillW: (document.getElementById('prProgressFill') || {}).style ? document.getElementById('prProgressFill').style.width : null,
      st: st, rec: rec, recKey: st && st.recKey ? st.recKey : '',
      todayKeys: Object.keys(dayRecs),
      arrVib: (window.__vibLog || []).filter(x => Array.isArray(x)),
      posts: wArr.filter(x => x.m === 'POST' && x.p.indexOf('together_mission_prayer/' + me.key + '/' + today) >= 0).length,
      patches: wArr.filter(x => x.m === 'PATCH' && x.p.indexOf('together_mission_prayer') >= 0).map(x => ({ p: x.p, body: x.body })),
      titleWrites: wArr.filter(x => x.p.indexOf('together_meta') >= 0).map(x => ({ m: x.m, p: x.p, body: x.body })),
      key: me.key, today: today, elapsedFn: TG.missions.prElapsedSec(), runningFn: TG.missions.prState().running,
      norm: TG.missions.prState(), dayRecs: dayRecs
    };
  });
  const listInfo = () => page.evaluate(() => {
    const me = TG.auth.me();
    const col = ((TG.data.together_meta || {}).prayer_titles || {})[me.key] || {};
    const todayLog = document.getElementById('prayerTodayLog');
    const weekLog = document.getElementById('prayerWeekLog');
    const rowsOf = (root) => Array.from(root.querySelectorAll('.pr-rec')).map(r => {
      const b = r.getBoundingClientRect();
      const pill = r.querySelector('.pr-rec-main .pill'); const dur = r.querySelector('.pr-dur'); const cancel = r.querySelector('.pr-cancel');
      const pr = pill ? pill.getBoundingClientRect() : null, dr = dur ? dur.getBoundingClientRect() : null, cr = cancel ? cancel.getBoundingClientRect() : null;
      return { top: Math.round(b.top), height: Math.round(b.height), width: Math.round(b.width), pillTop: pr ? Math.round(pr.top) : 0, durTop: dr ? Math.round(dr.top) : 0, cancelTop: cr ? Math.round(cr.top) : 0, pillRight: pr ? Math.round(pr.right) : 0, cancelLeft: cr ? Math.round(cr.left) : 0, pillText: pill ? pill.textContent.trim() : '', durText: dur ? dur.textContent.trim() : '', cancelText: cancel ? cancel.textContent.trim() : '', dup: r.querySelectorAll('.dup-day-badge').length, rowOverflow: r.scrollWidth > r.clientWidth + 1, children: Array.from(r.children).map(c => c.className) };
    });
    return {
      titles: Object.keys(col).map(id => Object.assign({ id: id }, col[id])),
      today: rowsOf(todayLog), week: rowsOf(weekLog),
      groups: Array.from(weekLog.querySelectorAll('.pr-group')).map(g => ({ date: g.getAttribute('data-date'), dateText: (g.querySelector('.pr-group-date') || {}).textContent || '', sumText: (g.querySelector('.pr-group-sum') || {}).textContent || '', rows: g.querySelectorAll('.pr-rec').length })),
      todayTitle: (todayLog.querySelector('.sub-title') || {}).textContent || '', weekTitle: (weekLog.querySelector('.sub-title') || {}).textContent || '',
      todayListCard: !!todayLog.querySelector('.pr-list'), weekListCard: !!weekLog.querySelector('.pr-list'),
      weekLogWidth: Math.round(weekLog.getBoundingClientRect().width)
    };
  });

  console.log('\n=== ' + tag + 'px (' + w + '×' + h + ') ===');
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
  check(ver === '1225-89', tag + ' 앱 버전 1225-89 (' + ver + ')');

  /* ---------- 1) 기도 팝업 · 기도 제목 카드 초기 ---------- */
  await page.click('.bnav-btn[data-tab="mission"]');
  await page.waitForSelector('#prayerCard', { visible: true, timeout: 6000 });
  await sleep(250);
  await page.click('#prayerCard');
  await page.waitForSelector('#prTimer', { visible: true, timeout: 6000 });
  await sleep(300);
  const init = await page.evaluate(() => {
    const html = document.getElementById('sheetBody').innerHTML;
    const card = document.getElementById('prayerTitlesCard');
    const body = document.getElementById('prayerTitlesBody');
    return {
      order: [html.indexOf('id="prResetBtn"'), html.indexOf('id="prayerTitlesCard"'), html.indexOf('id="prayerYearCard"')],
      hasCard: !!card, collapsed: card ? card.classList.contains('collapsed') : null,
      bodyDisplay: body ? getComputedStyle(body).display : null,
      arrow: (document.getElementById('prayerTitlesArrow') || {}).textContent || '',
      count: (document.getElementById('prayerTitlesCount') || {}).textContent || '',
      empty: (document.getElementById('prayerTitlesList') || {}).textContent || '',
      ph: (document.getElementById('prayerTitleInput') || {}).placeholder || '',
      hasAddBtn: !!document.getElementById('prayerTitleAddBtn')
    };
  });
  check(init.hasCard && init.order[0] >= 0 && init.order[0] < init.order[1] && init.order[1] < init.order[2], tag + ' 기도 제목 카드 = 타이머 버튼 바로 아래·연간 누적 카드 위 (' + init.order.join(' < ') + ')');
  check(!init.collapsed && init.bodyDisplay !== 'none' && init.arrow === '▴', tag + ' 기본은 펼침 (화살표 ▴, 본문 표시)');
  check(init.empty.indexOf('아직 등록한 기도 제목이 없어요 · 위에서 + 로 추가해 보세요') >= 0, tag + ' 빈 안내 문구');
  check(init.ph === '+ 기도 제목 추가 (Enter)' && init.hasAddBtn, tag + ' 추가 입력줄 placeholder · ＋ 버튼');
  check(init.count === '', tag + ' 빈 상태 진행 n/m 숨김');
  await overflow('기도 제목 초기');

  /* ---------- 2) 추가 — Enter·쉼표 여러 개 · ＋ 버튼 ---------- */
  await page.click('#prayerTitleInput');
  await page.type('#prayerTitleInput', '감사 기도, 가족의 건강');
  await page.keyboard.press('Enter');
  await wait(() => document.querySelectorAll('#prayerTitlesList .prt-row').length === 2, null, 5000);
  await sleep(250);
  let cs = await checkState();
  let li = await listInfo();
  check(li.titles.length === 2 && li.titles.map(t => t.t).join('|') === '감사 기도|가족의 건강', tag + ' 쉼표 구분 한번에 2개 등록 (' + li.titles.map(t => t.t).join(', ') + ')');
  check(li.titles.every(t => t.d === false && t.dAt === null && t.c > 0 && t.o > 0), tag + ' 항목 필드 = { t, d:false, c, dAt:null, o }');
  check(cs.titleWrites.length === 2 && cs.titleWrites.every(x => x.m === 'PUT' && x.p.indexOf('together_meta/prayer_titles/' + cs.key + '/') === 0), tag + ' 추가 = 항목 단위 PUT · 본인 경로만 (' + cs.titleWrites.map(x => x.p.split('/').slice(-2).join('/')).join(', ') + ')');
  check(cs.titleWrites.every(x => Object.keys(x.body).sort().join(',') === 'c,d,dAt,o,t'), tag + ' 항목 객체 필드 t·d·c·dAt·o 만');
  const afterEnter = await page.evaluate(() => ({ val: document.getElementById('prayerTitleInput').value, focused: document.activeElement && document.activeElement.id === 'prayerTitleInput', count: document.getElementById('prayerTitlesCount').textContent, rows: document.querySelectorAll('#prayerTitlesList .prt-row').length, box: (document.querySelector('#prayerTitlesList .prt-box') || {}).textContent || '' }));
  check(afterEnter.val === '' && afterEnter.count === '0/2' && afterEnter.rows === 2 && afterEnter.box === '☐', tag + ' 저장 후 입력창 비움 · 진행 0/2 · ☐ 표시');
  // ＋ 버튼으로 하나 더
  await setVal('#prayerTitleInput', '교회 부흥');
  await page.click('#prayerTitleAddBtn');
  await wait(() => document.querySelectorAll('#prayerTitlesList .prt-row').length === 3, null, 5000);
  await sleep(200);
  li = await listInfo();
  check(li.titles.length === 3 && li.titles[2].t === '교회 부흥', tag + ' ＋ 버튼으로 1개 추가 (3개)');
  await overflow('기도 제목 3개');

  /* ---------- 3) 체크 토글 · 진행 n/m · 재진입 유지 ---------- */
  await page.click('#prayerTitlesList .prt-row:nth-child(1) .prt-toggle');
  await sleep(280);
  cs = await checkState();
  let chkDom = await page.evaluate(() => {
    const r = document.querySelector('#prayerTitlesList .prt-row:nth-child(1)');
    const txt = r ? r.querySelector('.prt-text') : null;
    const cs2 = txt ? getComputedStyle(txt) : null;
    return { done: r ? r.classList.contains('done') : null, box: r ? r.querySelector('.prt-box').textContent : '', count: document.getElementById('prayerTitlesCount').textContent, deco: cs2 ? cs2.textDecorationLine : '', color: cs2 ? cs2.color : '', pressed: r ? r.querySelector('.prt-toggle').getAttribute('aria-pressed') : '' };
  });
  check(chkDom.done === true && chkDom.box === '☑' && chkDom.pressed === 'true', tag + ' 체크 → 줄 done·☑·aria-pressed');
  check(chkDom.deco === 'line-through' && chkDom.color !== 'rgb(15, 23, 42)', tag + ' 체크된 제목 = 줄긋기·연한 회색 (' + chkDom.deco + ' · ' + chkDom.color + ')');
  check(chkDom.count === '1/3', tag + ' 진행 n/m = 1/3 (' + chkDom.count + ')');
  check(li.titles.length === 3 && cs.titleWrites.length >= 3, tag + ' 체크 쓰기 기록 존재');
  const tPatch = cs.titleWrites.filter(x => x.m === 'PATCH');
  check(tPatch.length >= 1 && tPatch[tPatch.length - 1].p.indexOf('together_meta/prayer_titles/' + cs.key + '/') === 0 && Object.keys(tPatch[tPatch.length - 1].body).sort().join(',') === 'd,dAt', tag + ' 체크는 그 항목 d·dAt만 평탄 PATCH (' + tPatch[tPatch.length - 1].p + ')');
  // 저장 후 다시 그려도 체크 유지
  await page.evaluate(() => TG.missions.renderSheetBody()); await sleep(220);
  const keepChk = await page.evaluate(() => ({ done: document.querySelector('#prayerTitlesList .prt-row:nth-child(1)').classList.contains('done'), count: document.getElementById('prayerTitlesCount').textContent }));
  check(keepChk.done && keepChk.count === '1/3', tag + ' 다시 그려도 체크 상태·1/3 유지');
  if (doShots) {
    await page.evaluate(() => { const c = document.getElementById('prayerTitlesCard'); if (c && c.scrollIntoView) c.scrollIntoView({ block: 'center' }); });
    await sleep(250);
    await shot('prayer_titles_1225_89_390.png');
  }

  /* ---------- 4) 인라인 수정 — ✎·Enter / Esc / 길게 누르기 500ms ---------- */
  await page.click('#prayerTitlesList .prt-row:nth-child(2) .prt-edit-btn');
  await page.waitForSelector('#prayerTitleEditInput', { visible: true, timeout: 4000 });
  let editInfo = await page.evaluate(() => { const i = document.getElementById('prayerTitleEditInput'); return { val: i.value, focused: document.activeElement === i, max: i.getAttribute('maxlength') }; });
  check(editInfo.val === '가족의 건강' && editInfo.max === '80', tag + ' ✎ → 그 자리 인라인 input (현재 제목·maxlength 80)');
  await setVal('#prayerTitleEditInput', '가족의 건강과 평안');
  await page.keyboard.press('Enter');
  await wait(() => !document.getElementById('prayerTitleEditInput'), null, 4000);
  await sleep(260);
  cs = await checkState(); li = await listInfo();
  check(li.titles[1].t === '가족의 건강과 평안', tag + ' Enter → 제목 저장 (' + li.titles[1].t + ')');
  const editPatch = cs.titleWrites.filter(x => x.m === 'PATCH' && x.p.endsWith('/' + li.titles[1].id));
  check(editPatch.length >= 1 && JSON.stringify(editPatch[editPatch.length - 1].body) === '{"t":"가족의 건강과 평안"}', tag + ' 수정은 항목 t만 평탄 PATCH');
  const editShown = await page.evaluate(() => document.getElementById('prayerTitlesList').textContent.indexOf('가족의 건강과 평안') >= 0);
  check(editShown, tag + ' 수정 후 목록에 새 제목 표시');
  // Esc 취소
  await page.click('#prayerTitlesList .prt-row:nth-child(3) .prt-edit-btn');
  await page.waitForSelector('#prayerTitleEditInput', { visible: true, timeout: 4000 });
  await setVal('#prayerTitleEditInput', '바뀌면 안 됨');
  await page.keyboard.press('Escape');
  await wait(() => !document.getElementById('prayerTitleEditInput'), null, 4000);
  await sleep(220);
  li = await listInfo();
  check(li.titles[2].t === '교회 부흥', tag + ' Esc → 저장 안 하고 닫힘 (' + li.titles[2].t + ')');
  // blur 저장
  await page.click('#prayerTitlesList .prt-row:nth-child(3) .prt-edit-btn');
  await page.waitForSelector('#prayerTitleEditInput', { visible: true, timeout: 4000 });
  await setVal('#prayerTitleEditInput', '교회 부흥과 회복');
  await page.evaluate(() => { document.getElementById('prayerTitleEditInput').blur(); });
  await wait(() => !document.getElementById('prayerTitleEditInput'), null, 4000);
  await sleep(240);
  li = await listInfo();
  check(li.titles[2].t === '교회 부흥과 회복', tag + ' blur → 저장 (' + li.titles[2].t + ')');
  // 길게 누르기 500ms
  const row0 = await page.$('#prayerTitlesList .prt-row:nth-child(1) .prt-toggle');
  const bb = await row0.boundingBox();
  await page.mouse.move(bb.x + bb.width / 2, bb.y + bb.height / 2);
  await page.mouse.down();
  await sleep(300);
  const midPress = await page.evaluate(() => !!document.getElementById('prayerTitleEditInput'));
  await sleep(330);
  const afterPress = await page.evaluate(() => !!document.getElementById('prayerTitleEditInput'));
  await page.mouse.up();
  await sleep(150);
  check(!midPress && afterPress, tag + ' 300ms 누름은 수정 아님 · 500ms 길게 누르기 → 인라인 수정 (mid ' + midPress + ' · after ' + afterPress + ')');
  await page.keyboard.press('Escape');
  await wait(() => !document.getElementById('prayerTitleEditInput'), null, 4000);
  await sleep(200);
  li = await listInfo();
  check(li.titles[0].t === '감사 기도' && li.titles[0].d === true, tag + ' 길게 누르기 취소 후 원래 제목·체크 유지');

  /* ---------- 5) 접힘/펼침 · localStorage 기억 ---------- */
  await page.click('#prayerTitlesHead');
  await sleep(220);
  const c1 = await page.evaluate(() => {
    const me = TG.auth.me();
    const card = document.getElementById('prayerTitlesCard'); const body = document.getElementById('prayerTitlesBody');
    return { collapsed: card.classList.contains('collapsed'), display: getComputedStyle(body).display, ls: localStorage.getItem('together_prayerTitlesOpen_' + me.key), arrow: document.getElementById('prayerTitlesArrow').textContent, expanded: document.getElementById('prayerTitlesHead').getAttribute('aria-expanded') };
  });
  check(c1.collapsed && c1.display === 'none' && c1.ls === 'false' && c1.arrow === '▾' && c1.expanded === 'false', tag + ' 헤더 탭 → 접힘: 본문 숨김·localStorage false·▾ (' + JSON.stringify(c1) + ')');
  await page.evaluate(() => TG.missions.renderSheetBody()); await sleep(220);
  const c2 = await page.evaluate(() => { const me = TG.auth.me(); return { collapsed: document.getElementById('prayerTitlesCard').classList.contains('collapsed'), display: getComputedStyle(document.getElementById('prayerTitlesBody')).display, arrow: document.getElementById('prayerTitlesArrow').textContent }; });
  check(c2.collapsed && c2.display === 'none' && c2.arrow === '▾', tag + ' 다시 그려도 접힘 상태 기억');
  await page.click('#prayerTitlesHead'); await sleep(220);
  const c3 = await page.evaluate(() => { const me = TG.auth.me(); const body = document.getElementById('prayerTitlesBody'); return { collapsed: document.getElementById('prayerTitlesCard').classList.contains('collapsed'), display: getComputedStyle(body).display, ls: localStorage.getItem('together_prayerTitlesOpen_' + me.key), arrow: document.getElementById('prayerTitlesArrow').textContent }; });
  check(!c3.collapsed && c3.display !== 'none' && c3.ls === 'true' && c3.arrow === '▴', tag + ' 다시 탭 → 펼침·localStorage true·▴');

  /* ---------- 6) 삭제 — 확인창 한 번 ---------- */
  await page.click('#prayerTitlesList .prt-row:nth-child(3) .prt-del-btn');
  await page.waitForSelector('#confirmOk', { visible: true, timeout: 4000 });
  const modalTxt = await page.evaluate(() => document.getElementById('modalRoot').textContent);
  check(modalTxt.indexOf('이 기도 제목을 삭제할까요?') >= 0 && modalTxt.indexOf('교회 부흥과 회복') >= 0, tag + ' ✕ → confirmBox 확인창 (제목 포함)');
  await page.click('#confirmOk');
  await wait(() => document.querySelectorAll('#prayerTitlesList .prt-row').length === 2, null, 5000);
  await sleep(260);
  cs = await checkState(); li = await listInfo();
  check(li.titles.length === 2 && li.titles.every(t => t.t !== '교회 부흥과 회복'), tag + ' 확인 → 삭제 (항목 2개 남음)');
  const delW = cs.titleWrites.filter(x => x.m === 'DELETE');
  check(delW.length === 1 && delW[0].p.indexOf('together_meta/prayer_titles/' + cs.key + '/') === 0, tag + ' 삭제는 그 항목 경로만 DELETE');
  const cntAfterDel = await page.evaluate(() => document.getElementById('prayerTitlesCount').textContent);
  check(cntAfterDel === '1/2', tag + ' 삭제 후 진행 1/2 (' + cntAfterDel + ')');
  await overflow('기도 제목 편집 후');

  /* ---------- 7) 타이머 30분 캡 — 600초 자동 완료(진동 1) 뒤 1799 → 1800 경계 ---------- */
  await page.click('#prStartBtn');
  await wait(() => TG.missions.prState().running === true, null, 4000);
  await sleep(250);
  // 600초 도달 → 자동 완료 1회(진동 [250] 1회) + 계속 진행
  await page.evaluate(() => {
    const k = 'together_timer_' + TG.auth.me().key;
    const st = JSON.parse(localStorage.getItem(k));
    st.startedAt = Date.now() - 600000; localStorage.setItem(k, JSON.stringify(st));
    TG.missions.prTick();
  });
  await wait(() => { const s = TG.missions.prState(); return s.recKey && s.autoSaved === true && s.vibrated === true; }, null, 8000);
  await sleep(350);
  let t600 = await checkState();
  check(t600.posts === 1 && !!t600.rec && t600.rec.sec >= 600 && t600.rec.sec <= 602 && t600.st.running === true, tag + ' 10분 도달 → 자동 완료 1회 저장·계속 진행 (' + (t600.rec && t600.rec.sec) + '초 · running ' + t600.st.running + ')');
  check(t600.arrVib.length === 1 && JSON.stringify(t600.arrVib[0]) === '[250]', tag + ' 10분 도달 진동 [250] 정확히 1회 (' + JSON.stringify(t600.arrVib) + ')');
  const recKey89 = t600.recKey;
  // 1799초 (같은 evaluate 안에서 즉시 읽어 틱 경합을 피한다)
  const t1799 = await page.evaluate(() => {
    const k = 'together_timer_' + TG.auth.me().key;
    const st = JSON.parse(localStorage.getItem(k));
    st.startedAt = Date.now() - 1799000; localStorage.setItem(k, JSON.stringify(st));
    TG.missions.prTick();
    const s = TG.missions.prState();
    return { timer: document.getElementById('prTimer').textContent, running: s.running, startDis: document.getElementById('prStartBtn').disabled, pauseDis: document.getElementById('prPauseBtn').disabled, elapsed: TG.missions.prElapsedSec() };
  });
  check(t1799.timer === '29:59' && t1799.running === true && t1799.startDis === true && t1799.pauseDis === false, tag + ' 1799초 → 29:59 표시·계속 실행 중 (' + t1799.timer + ' · running ' + t1799.running + ')');
  // 1800초 도달 → 캡
  await page.evaluate(() => {
    const k = 'together_timer_' + TG.auth.me().key;
    const st = JSON.parse(localStorage.getItem(k));
    st.startedAt = Date.now() - 1800000; localStorage.setItem(k, JSON.stringify(st));
    TG.missions.prTick();
  });
  await wait(() => { const s = TG.missions.prState(); return s.capDone === true && s.running === false && s.elapsedSec === 1800; }, null, 8000);
  await sleep(400);
  const t1800 = await checkState();
  check(t1800.timer === '30:00', tag + ' 1800초 도달 → 화면 30:00 고정 (' + t1800.timer + ')');
  check(t1800.stateTxt === '30분 최대 · 완료', tag + ' 상태 문구 「30분 최대 · 완료」 (' + t1800.stateTxt + ')');
  check(t1800.st && t1800.st.running === false && t1800.st.elapsedSec === 1800 && t1800.st.startedAt === 0 && t1800.st.capDone === true, tag + ' 상태 저장 elapsedSec=1800·running=false·startedAt=0·capDone');
  check(t1800.startDis && t1800.startTxt === '완료' && t1800.pauseDis, tag + ' 종료 후 시작 비활성(완료)·일시정지 비활성');
  check(t1800.overBadge === '+20:00 초과' && t1800.doneBadge === '10분 달성! 계속 기도 중', tag + ' 초과 배지 +20:00 고정 · 완료 배지 유지 (' + t1800.overBadge + ')');
  check(parseFloat(t1800.fillW) === 100, tag + ' 진행바 100% 상한 (' + t1800.fillW + ')');
  check(!!t1800.rec && t1800.rec.sec === 1800 && t1800.rec.elapsedSec === 1800 && t1800.todayKeys.length === 1, tag + ' 600초에 만든 그 기록이 1800초로 저장 · 기록 1건 (' + (t1800.rec && t1800.rec.elapsedSec) + ')');
  check(t1800.posts === 1, tag + ' 30분 캡에서 새 POST 없음 (600초 기록 1건 그대로 · POST ' + t1800.posts + ')');
  const capPatch = t1800.patches.filter(x => x.p === 'together_mission_prayer/' + t1800.key + '/' + t1800.today + '/' + recKey89 && x.body && x.body.elapsedSec === 1800 && x.body.sec === 1800);
  check(capPatch.length === 1 && Object.keys(capPatch[0].body).sort().join(',') === 'elapsedSec,sec,updatedAt', tag + ' 캡 = recKey 기록에 elapsedSec·sec=1800 평탄 PATCH 1회');
  check(t1800.patches.every(x => x.p === 'together_mission_prayer/' + t1800.key + '/' + t1800.today + '/' + recKey89), tag + ' 모든 PATCH가 내 recKey 기록 한 건에만');
  check(t1800.arrVib.length === 1, tag + ' 1800초는 진동 없이 조용히 종료 (진동 누적 ' + t1800.arrVib.length + '회)');
  await overflow('30:00 상한');
  if (doShots) {
    await page.evaluate(() => { const sb = document.querySelector('#missionSheet .sheet-body'); if (sb) sb.scrollTop = 0; });
    await sleep(260);
    await shot('prayer_cap30_1225_89_390.png');
  }
  // 1800 초과 상태·시각에도 고정
  const beforeOver = await checkState();
  await page.evaluate(() => {
    const k = 'together_timer_' + TG.auth.me().key;
    const st = JSON.parse(localStorage.getItem(k));
    st.elapsedSec = 2000; st.running = true; st.startedAt = Date.now() - 2000000; st.capDone = true;
    localStorage.setItem(k, JSON.stringify(st));
    TG.missions.prTick();
  });
  await sleep(400);
  const tOver = await checkState();
  check(tOver.timer === '30:00' && tOver.norm.elapsedSec === 1800 && tOver.norm.running === false && tOver.elapsedFn === 1800, tag + ' 1800 초과 상태·시각에도 1800·30:00 고정 (' + tOver.timer + ' · ' + tOver.norm.elapsedSec + ')');
  check(tOver.posts === beforeOver.posts && tOver.patches.length === beforeOver.patches.length, tag + ' 1800 초과 상태에서 추가 DB 쓰기 없음');

  /* ---------- 8) 초기화(본인 버튼만) → DB 기록 유지 ---------- */
  await page.click('#prResetBtn');
  await page.waitForSelector('#prResetOk', { visible: true, timeout: 4000 });
  await page.click('#prResetOk');
  await wait(() => !document.getElementById('prResetOk'), null, 4000);
  await sleep(350);
  const tReset = await checkState();
  const resetDayRecs = Object.values(tReset.dayRecs || {});
  check(tReset.timer === '00:00' && tReset.runningFn === false && tReset.st.elapsedSec === 0 && tReset.st.running === false && tReset.todayKeys.length === 1 && resetDayRecs[0] && resetDayRecs[0].elapsedSec === 1800, tag + ' 초기화 → 로컬 00:00·정지 · DB 완료 기록 1800 유지');

  /* ---------- 9) 완료 기록 목록 — 날짜별 묶음·카드형 줄 정리 ---------- */
  const seeded = await page.evaluate(async () => {
    const me = TG.auth.me();
    const today = TG.today();
    const ymd = (d) => d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
    const ws = TG.weekStart(today);
    const days = [];
    for (let i = 1; i < 7; i++) { const d = new Date(today + 'T00:00:00'); d.setDate(d.getDate() - i); const s = ymd(d); if (s >= ws && s < today) days.push(s); }
    const out = [];
    // 오늘 두 번째 기록(추가·인정 1회 배지용)
    await TG.db.post('together_mission_prayer/' + me.key + '/' + today, { sec: 600, elapsedSec: 600, completedAt: new Date(today + 'T21:10:00').getTime(), late: false });
    out.push(today + ':2');
    if (days[0]) {
      await TG.db.post('together_mission_prayer/' + me.key + '/' + days[0], { sec: 600, elapsedSec: 600, completedAt: new Date(days[0] + 'T09:00:00').getTime(), late: false });
      out.push(days[0] + ':1');
    }
    if (days[1]) {
      await TG.db.post('together_mission_prayer/' + me.key + '/' + days[1], { sec: 600, elapsedSec: 600, completedAt: new Date(days[1] + 'T08:00:00').getTime(), late: false });
      await TG.db.post('together_mission_prayer/' + me.key + '/' + days[1], { sec: 930, elapsedSec: 930, completedAt: new Date(days[1] + 'T20:00:00').getTime(), late: false });
      out.push(days[1] + ':2');
    }
    await new Promise(r => setTimeout(r, 220));
    TG.missions.renderSheetBody();
    return { days, weekStart: ws, today, seeded: out, expectDates: [today].concat(days).sort().reverse() };
  });
  await sleep(350);
  li = await listInfo();
  results.viewports[tag] = results.viewports[tag] || {};
  results.viewports[tag].seeded = seeded;
  results.viewports[tag].list = { groups: li.groups, today: li.today.length, week: li.week.length };
  check(li.groups.length === seeded.expectDates.length && JSON.stringify(li.groups.map(g => g.date)) === JSON.stringify(seeded.expectDates), tag + ' 이번 주 완료 = 날짜별 묶음 · 최신 날짜가 위 (' + li.groups.map(g => g.date).join(' > ') + ')');
  check(li.groups.every(g => /\d+\/\d+ \(.\)/.test(g.dateText) && g.sumText.indexOf('합계') >= 0), tag + ' 날짜 소제목(12/30 (수)) + 그날 합계 (' + li.groups.map(g => g.dateText + ' ' + g.sumText).join(' | ') + ')');
  const totalWeekRows = li.groups.reduce((a, g) => a + g.rows, 0);
  check(totalWeekRows === li.week.length && li.week.length === seeded.seeded.reduce((a, s) => a + Number(s.split(':')[1]), 0), tag + ' 이번 주 완료 = 기록 수만큼 ' + li.week.length + '줄 (' + seeded.seeded.join(', ') + ')');
  check(li.todayListCard && li.weekListCard, tag + ' 두 목록 모두 카드형 .pr-list');
  check(li.today.length === 2 && li.todayTitle.indexOf('오늘 완료 2회') >= 0 && li.todayTitle.indexOf('인정 1회') >= 0, tag + ' 오늘 완료 2회 · 인정 1회 계산 그대로 (' + li.todayTitle + ')');
  check(li.today.every(r => r.children.length === 2 && r.children[0].indexOf('pr-rec-main') >= 0 && r.children[1].indexOf('pr-cancel') >= 0), tag + ' 각 줄 = [pr-rec-main][pr-cancel] 2자식');
  check(li.today.every(r => r.pillText.indexOf('✓') >= 0 && /\d\d:\d\d/.test(r.pillText) && !/\d+\/\d+ \(.\)/.test(r.pillText)), tag + ' 오늘 목록 왼쪽 = ✓ HH:MM (날짜 없음) (' + li.today.map(r => r.pillText).join(' | ') + ')');
  check(li.week.every(r => /\d+\/\d+ \(.\)/.test(r.pillText) && /\d\d:\d\d/.test(r.pillText)), tag + ' 이번 주 각 줄 왼쪽 = M/D (요일) HH:MM (' + li.week[0].pillText + ')');
  check(li.week.every(r => /^\d+분( \d+초)?$/.test(r.durText)) && li.week.some(r => r.durText === '15분 30초') && li.week.some(r => r.durText === '30분'), tag + ' 가운데 소요 시간 배지 (15분 30초 · 30분 · 10분) (' + li.week.map(r => r.durText).join(' / ') + ')');
  check(li.week.every(r => r.cancelText === '취소'), tag + ' 오른쪽 취소 버튼 유지');
  check(li.week.filter(r => r.dup >= 1).length >= 1 && li.today.filter(r => r.dup >= 1).length >= 1, tag + ' 같은 날 추가 기록에 「추가 · 인정 1회」 배지 (주 ' + li.week.filter(r => r.dup).length + ' · 오늘 ' + li.today.filter(r => r.dup).length + ')');
  check(li.week.every(r => r.height <= 44 && Math.abs(r.pillTop - r.durTop) <= 4 && Math.abs(r.pillTop - r.cancelTop) <= 4 && r.pillRight <= r.cancelLeft && !r.rowOverflow), tag + ' 각 줄 한 줄 정렬·넘침 0 (최대 높이 ' + Math.max.apply(null, li.week.map(r => r.height)) + 'px)');
  check(li.week.every(r => r.width >= li.weekLogWidth - 2), tag + ' 각 줄 폭 = 목록 너비 가득 (' + Math.min.apply(null, li.week.map(r => r.width)) + ' / ' + li.weekLogWidth + ')');
  const topsW = li.week.map(r => r.top);
  check(new Set(topsW).size === topsW.length, tag + ' 이번 주 완료 각 줄이 서로 다른 행에 한 줄씩');
  await overflow('완료 기록 묶음 후');
  if (doShots) {
    await page.evaluate(() => { const sb = document.querySelector('#missionSheet .sheet-body'); if (sb) sb.scrollTop = sb.scrollHeight; });
    await sleep(260);
    await shot('prayer_records_1225_89_390.png');
  }

  /* ---------- 10) 타이머 리셋 금지 — 15초 확정 저장·hidden→visible·pageshow/focus/online·시트 닫기·탭 전환·재로드 ---------- */
  await page.evaluate(() => { const sb = document.querySelector('#missionSheet .sheet-body'); if (sb) sb.scrollTop = 0; });
  await page.click('#prStartBtn');
  await wait(() => TG.missions.prState().running === true, null, 4000);
  await sleep(800);
  const persist = await page.evaluate(() => {
    TG.missions._lastPersistAt = Date.now() - 16000;
    const r = TG.missions.prPersistTick();
    const me = TG.auth.me();
    const raw = JSON.parse(localStorage.getItem('together_timer_' + me.key) || 'null');
    return { persisted: r, raw: raw };
  });
  check(persist.persisted === true && persist.raw && persist.raw.running === true && persist.raw.elapsedSec > 0 && persist.raw.startedAt > Date.now() - 2000, tag + ' 15초 경과 → localStorage에 현재 elapsedSec 확정 저장');
  const preHidden = await checkState();
  const visRes = await page.evaluate(async () => {
    let okDef = true;
    try { Object.defineProperty(document, 'visibilityState', { get: () => 'hidden', configurable: true }); } catch (e) { okDef = false; }
    document.dispatchEvent(new Event('visibilitychange'));
    await new Promise(r => setTimeout(r, 150));
    try { Object.defineProperty(document, 'visibilityState', { get: () => 'visible', configurable: true }); } catch (e) {}
    document.dispatchEvent(new Event('visibilitychange'));
    window.dispatchEvent(new Event('pageshow'));
    window.dispatchEvent(new Event('focus'));
    window.dispatchEvent(new Event('online'));
    await new Promise(r => setTimeout(r, 200));
    try { delete document.visibilityState; } catch (e) {}
    return { okDef, running: TG.missions.prState().running, elapsed: TG.missions.prElapsedSec(), date: TG.missions.prState().date, ticker: !!TG.missions._ticker };
  });
  check(visRes.running === true && visRes.elapsed >= preHidden.elapsedFn && visRes.ticker === true && visRes.date === preHidden.today, tag + ' hidden→visible·pageshow·focus·online 복귀 후에도 running·경과 시간 그대로 (' + preHidden.elapsedFn + ' → ' + visRes.elapsed + '초)');
  // 시트 닫기 → 요약 카드 시간 계속
  await page.click('#sheetCloseBtn');
  await page.waitForFunction(() => !document.getElementById('missionSheet'), { timeout: 4000 });
  await sleep(250);
  const afterClose = await page.evaluate(() => {
    const me = TG.auth.me();
    const st = JSON.parse(localStorage.getItem('together_timer_' + me.key));
    st.startedAt -= 4000; localStorage.setItem('together_timer_' + me.key, JSON.stringify(st));
    const before = (document.getElementById('missionPrayerTime') || {}).textContent || '';
    TG.missions.prTick();
    const after = (document.getElementById('missionPrayerTime') || {}).textContent || '';
    return { running: TG.missions.prState().running, ticker: !!TG.missions._ticker, before: before, after: after };
  });
  check(afterClose.running === true && afterClose.ticker === true, tag + ' 시트를 닫아도 running 유지·티커 계속');
  check(/^\d\d:\d\d$/.test(afterClose.after) && toSec(afterClose.after) > toSec(afterClose.before), tag + ' 시트 닫힌 요약 카드 시간이 계속 올라감 (' + afterClose.before + ' → ' + afterClose.after + ')');
  // 홈 탭 전환 후에도 유지
  await page.click('.bnav-btn[data-tab="home"]'); await sleep(250);
  const onHome = await page.evaluate(() => ({ running: TG.missions.prState().running, elapsed: TG.missions.prElapsedSec() }));
  check(onHome.running === true && onHome.elapsed >= toSec(afterClose.after) - 2, tag + ' 홈 탭 전환 후에도 running·경과 시간 유지 (' + onHome.elapsed + '초)');
  // 재로드(page.reload) — localStorage·mock DB 보존해 실제 새로고침처럼
  const preReload = await page.evaluate(() => {
    const me = TG.auth.me();
    localStorage.setItem('__mockdb89', JSON.stringify(window.__db));
    window.name = 'keep89';
    return { key: me.key, elapsed: TG.missions.prElapsedSec(), timerKey: 'together_timer_' + me.key, writes: window.__writes.map(x => x.m + ' ' + x.p) };
  });
  check(preReload.writes.length > 0 && preReload.writes.every(p => /^[A-Z]+ together_/.test(p)), tag + ' 지금까지 모든 쓰기 = mock DB(together_*)만 (' + preReload.writes.length + '건)');
  await page.reload({ waitUntil: 'domcontentloaded', timeout: 15000 });
  await wait(() => window.TG && TG.app && TG.auth && TG.auth.me && TG.auth.me() && TG.missions, null, 10000);
  await wait(() => TG.missions.prState().running === true, null, 8000);
  await sleep(400);
  const postReload = await page.evaluate(() => {
    const me = TG.auth.me();
    return { running: TG.missions.prState().running, elapsed: TG.missions.prElapsedSec(), date: TG.missions.prState().date, ticker: !!TG.missions._ticker, today: TG.today(), sheetKey: TG.missions.sheetKey, titles: (((TG.data.together_meta || {}).prayer_titles || {})[me.key] || {}) };
  });
  check(postReload.running === true && postReload.ticker === true, tag + ' page.reload 후에도 타이머 running·티커 재개');
  check(postReload.elapsed >= preReload.elapsed && postReload.elapsed - preReload.elapsed <= 20, tag + ' reload 후 경과 시간 연속 — 리셋 없음 (' + preReload.elapsed + ' → ' + postReload.elapsed + '초)');
  check(postReload.date === postReload.today && Object.keys(postReload.titles).length === 2, tag + ' reload 후 날짜·기도 제목 2개 유지 (' + Object.keys(postReload.titles).length + '개)');
  // reload 뒤 기도 팝업 열어 타이머·체크 상태 확인
  await page.evaluate(() => { if (TG.missions.sheetKey !== 'prayer') { TG.app.navTab('mission'); TG.missions.openMission('prayer'); } });
  await page.waitForSelector('#prTimer', { visible: true, timeout: 6000 });
  await sleep(350);
  const postDom = await page.evaluate(() => ({
    timer: document.getElementById('prTimer').textContent,
    rows: document.querySelectorAll('#prayerTitlesList .prt-row').length,
    done: document.querySelectorAll('#prayerTitlesList .prt-row.done').length,
    count: document.getElementById('prayerTitlesCount').textContent,
    running: TG.missions.prState().running,
    startDis: document.getElementById('prStartBtn').disabled
  }));
  check(postDom.running === true && postDom.startDis === true && toSec(postDom.timer) >= postReload.elapsed - 2, tag + ' reload 뒤 기도 팝업 타이머 계속 (' + postDom.timer + ' · running ' + postDom.running + ')');
  check(postDom.rows === 2 && postDom.done === 1 && postDom.count === '1/2', tag + ' reload 뒤 기도 제목 2개·체크 1개 유지 (' + postDom.rows + '줄 · ' + postDom.count + ')');
  // 초기화로 정리
  await page.evaluate(() => TG.missions.prResetDo()); await sleep(200);

  /* ---------- 11) mock DB만 사용 · 콘솔 에러 0 · 외부 Firebase 요청 0 ---------- */
  const writes = await page.evaluate(() => window.__writes.map(x => x.m + ' ' + x.p));
  check(writes.every(p => /^[A-Z]+ together_/.test(p)), tag + ' mock DB만 사용(together_*) (' + writes.length + '건)');
  check(externalReqs.length === 0, tag + ' 실제 Firebase 요청 0 (' + externalReqs.length + ')');
  check(errs.length === 0, tag + ' 콘솔 에러 0 (' + errs.join(' | ') + ')');
  results.errors.push(...errs.map(e => tag + ': ' + e));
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
  console.log('\n=== 1225-89 기도 제목·기록 정리·리셋 금지·30분 캡 브라우저 검증: ' + passed + ' 통과, ' + failed + ' 실패 · 콘솔에러 ' + results.errors.length + ' · 스크린샷 ' + results.shots.length + '장 ===');
  process.exit(failed || results.errors.length ? 1 : 0);
})().catch((e) => { console.error('브라우저 테스트 예외:', e); fs.writeFileSync(REPORT, JSON.stringify(Object.assign({ error: String((e && e.stack) || e) }, results), null, 2)); process.exit(1); });
