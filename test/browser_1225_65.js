// 1225-65 브라우저 검증 — 동행부(TOGETHER): 벌금현황 주차별 이동 · 시작일부터 연도 무관 누적 벌금/정산
//  viewport: 390×844
//  - today = 2027-01-10(일), startDate = 2026-12-21(월), 4개 미션 모두 매일 1,000원
//  - 성공 6일(2026-12-28~31, 2027-01-04~05) → 주차별 실패 벌금: 12/21주 28,000 · 12/28주 12,000 · 1/04주 16,000 · 누적 56,000
//  - 정산 기록: 2026년 10,000원 + 2027년 5,000원 → 누적 정산 15,000 · 미정산 41,000
//  - 전체 현황·벌금: 기본 주차 정산 · ◀ 이전 주 / 주 라벨 / ▶ 다음 주 / 이번 주 버튼 / 시작일·미래 주 제한 / 누적 탭
//  - 내 미션: 누적 벌금 요약 카드(연도 ◀▶ 제거) · 누적 값 · 2026/2027 정산 기록
//  - 선택 주가 내 미션·다른 탭 다녀와도 유지 · 가로 넘침 0 · 콘솔 에러 0
//  - 대표 스크린샷: fine_week_nav_1225_65_390.png(주차 이동), fine_cum_1225_65_390.png(내 미션 누적 벌금 요약)
// usage: node test/browser_1225_65.js
const fs = require('fs');
const path = require('path');
const http = require('http');
const puppeteer = require('/workspace/uilab/node_modules/puppeteer');

const ROOT = path.join(__dirname, '..');
const OUT = path.join(__dirname, 'shots');
const REPORT = path.join(__dirname, 'fine_week_1225_65_report.json');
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
  const click = async (sel) => { await page.waitForSelector(sel, { visible: true, timeout: 6000 }); await page.$eval(sel, (el) => el.scrollIntoView({ block: 'center' })); await sleep(80); await page.click(sel); };
  const snap = async () => page.evaluate(() => ({
    periodKind: TG.missions.periodKind || '',
    periodWeek: TG.missions.periodWeek || '',
    range: (document.getElementById('weekRangeLabel') || {}).textContent || '',
    tag: (document.getElementById('weekTagLabel') || {}).textContent || '',
    total: (document.getElementById('totalFine') || {}).textContent || '',
    prevDis: !!(document.getElementById('weekPrev') || {}).disabled,
    nextDis: !!(document.getElementById('weekNext') || {}).disabled,
    todayBtn: !!document.getElementById('weekToday'),
    todayTxt: (document.getElementById('weekToday') || {}).textContent || '',
    note: (document.getElementById('weekNavNote') || {}).textContent || '',
    cumLabel: (document.getElementById('fineCumLabel') || {}).textContent || '',
    settled: (document.getElementById('totalFineSettled') || {}).textContent || '',
    remain: (document.getElementById('totalFineRemain') || {}).textContent || ''
  }));

  console.log('\n=== ' + tag + 'px ===');
  await page.goto(base, { waitUntil: 'domcontentloaded', timeout: 15000 });
  await page.waitForSelector('.gate-card', { timeout: 8000 });
  await sleep(200);

  /* ---------- 0) 오너 가입 + 2027-01-10 · 연도 경계 픽스처 ---------- */
  await page.click('.gate-tab:nth-child(2)'); await sleep(150);
  await setVal('#signupId', 'choe'); await setVal('#signupName', '최성영'); await setVal('#signupPw', '1234'); await setVal('#signupPw2', '1234');
  await page.click('#btnSignup');
  await page.waitForSelector('#appShell', { visible: true, timeout: 10000 });
  await wait(() => window.TG && TG.app && TG.auth && TG.auth.me && TG.auth.me() && TG.auth.me().id === 'choe', null, 8000);
  await sleep(350);
  const seed = await page.evaluate(async () => {
    TG.today = () => '2027-01-10';
    const me = TG.auth.me();
    const set = (p, v) => TG.db.set(p, v);
    await set('together_mission_config', {
      startDate: '2026-12-21',
      participants: { [me.key]: true },
      piece: { freq: 'daily', fine: 1000, weeklyTarget: 7 },
      prayer: { freq: 'daily', fine: 1000, weeklyTarget: 7 },
      mcheyne: { freq: 'daily', fine: 1000, weeklyTarget: 7 },
      thanks: { freq: 'daily', fine: 1000, weeklyTarget: 7 },
      fineSettlements: {
        '2026': { [me.key]: { s65_26: { amount: 10000, date: '2026-12-30', createdAt: 100 } } },
        '2027': { [me.key]: { s65_27: { amount: 5000, date: '2027-01-02', createdAt: 200 } } }
      }
    });
    await set('together_mission_piece', {});
    await set('together_mission_thanks', {});
    await set('together_mission_prayer', {});
    await set('together_mission_mcheyne', {});
    const days = ['2026-12-28', '2026-12-29', '2026-12-30', '2026-12-31', '2027-01-04', '2027-01-05'];
    for (const d of days) {
      const ts = TG.parseYmd(d).getTime() + 12 * 3600000;
      await set('together_mission_piece/p65_' + d, { userKey: me.key, date: d, text: '묵상', link: '', createdAt: ts, late: false });
      await set('together_mission_thanks/t65_' + d, { userKey: me.key, date: d, title: '감사', text: '감사합니다', createdAt: ts, late: false });
      await set('together_mission_prayer/' + me.key + '/' + d + '/s1', { completedAt: ts, late: false });
      await set('together_mission_mcheyne/' + me.key + '/' + d, { 0: true, 1: true, 2: true, 3: true });
    }
    TG.missions.periodKind = 'weekpick';
    TG.missions.periodWeek = '2027-01-04';
    TG.missions.feedKind = 'all';
    TG.app.go('mission');
    TG.missions.setView('all');
    return { key: me.key, version: TG.VERSION };
  });
  results.seed = seed;
  await wait(() => !!document.getElementById('weekNav'), null, 6000);
  await sleep(350);
  check(seed.version === '1225-65', tag + ' 앱 버전 1225-65 (' + seed.version + ')');

  /* ---------- 1) 주차 정산 기본 화면 — 이번 주 ---------- */
  let s = await snap();
  results.week_cur = s;
  check(s.periodKind === 'weekpick' && s.periodWeek === '2027-01-04', tag + ' 기본 주차 정산 · 이번 주(2027-01-04 주) (' + s.periodKind + ' ' + s.periodWeek + ')');
  check(s.range === '2027년 1월 4일 (월) ~ 1월 10일 (일)', tag + ' 현재 주 라벨 「' + s.range + '」');
  check(s.tag.indexOf('이번 주') >= 0, tag + ' 이번 주 태그 「' + s.tag + '」');
  check(s.total === '16,000원', tag + ' 이번 주 총 정산금 16,000원 (' + s.total + ')');
  check(s.prevDis === false && s.nextDis === true, tag + ' 이번 주 — ◀ 이전 주 활성 · ▶ 다음 주(미래) 비활성');
  check(s.todayBtn === false, tag + ' 이번 주에서는 「이번 주」 버튼 없음');
  const tabs = await page.evaluate(() => Array.from(document.querySelectorAll('#app .m-period-seg .seg-btn')).map(b => b.getAttribute('data-period') + ':' + b.textContent));
  results.tabs = tabs;
  check(tabs.join(',') === 'weekpick:주차 정산,cum:누적', tag + ' 기간 탭 = 주차 정산 · 누적 (' + tabs.join(' / ') + ')');
  const navTop = await page.evaluate(() => { const nav = document.getElementById('weekNav'), card = document.getElementById('totalFineCard'), seg = document.querySelector('#app .m-period-seg'); return { nav: nav.getBoundingClientRect().top, total: card.getBoundingClientRect().top, seg: seg.getBoundingClientRect().top }; });
  results.nav_order = navTop;
  check(navTop.seg <= navTop.nav && navTop.nav < navTop.total, tag + ' 주차 이동 바가 기간 탭 바로 아래·총 정산금 카드 위(화면 상단)');
  await overflow('전체 현황·벌금(이번 주)');

  /* ---------- 2) ◀ 이전 주 → 2026-12-28 주 (연도 걸친 주) ---------- */
  await click('#weekPrev');
  await wait(() => { const el = document.getElementById('weekRangeLabel'); return el && el.textContent.indexOf('2026년 12월 28일') >= 0; }, null, 6000);
  await sleep(250);
  s = await snap();
  results.week_prev1 = s;
  check(s.periodWeek === '2026-12-28' && s.range === '2026년 12월 28일 (월) ~ 2027년 1월 3일 (일)', tag + ' ◀ 이전 주 → 2026-12-28 주 라벨 「' + s.range + '」');
  check(s.tag.indexOf('지난주') >= 0, tag + ' 지난주 태그 「' + s.tag + '」');
  check(s.total === '12,000원', tag + ' 2026-12-28 주 총 정산금 12,000원 (' + s.total + ')');
  check(s.todayBtn && s.todayTxt === '이번 주', tag + ' 다른 주를 볼 때 「이번 주」 버튼 표시');
  check(s.prevDis === false && s.nextDis === false, tag + ' 중간 주 — ◀·▶ 모두 활성');
  await overflow('전체 현황·벌금(2026-12-28 주)');
  await page.evaluate(() => window.scrollTo(0, 0)); await sleep(200);
  await shot('fine_week_nav_1225_65_390.png');

  /* ---------- 3) ◀ 이전 주 → 2026-12-21 주 (시작일 주) · 시작일 이전 차단 ---------- */
  await click('#weekPrev');
  await wait(() => { const el = document.getElementById('weekRangeLabel'); return el && el.textContent.indexOf('2026년 12월 21일') >= 0; }, null, 6000);
  await sleep(250);
  s = await snap();
  results.week_prev2 = s;
  check(s.periodWeek === '2026-12-21' && s.range === '2026년 12월 21일 (월) ~ 12월 27일 (일)', tag + ' ◀ 이전 주 → 2026-12-21 주 라벨 「' + s.range + '」');
  check(s.total === '28,000원', tag + ' 2026-12-21 주 총 정산금 28,000원 (' + s.total + ')');
  check(s.prevDis === true && s.nextDis === false, tag + ' 시작일 주 — ◀ 이전 주 비활성 · ▶ 다음 주 활성');
  check(s.note.indexOf('기준일 2026-12-21') >= 0 && s.note.indexOf('기준일 이전 날짜는 벌금 미부과') >= 0, tag + ' 시작일 주 안내 문구 표시');
  await page.evaluate(() => { const b = document.getElementById('weekPrev'); if (b) b.click(); });
  await sleep(200);
  s = await snap();
  check(s.periodWeek === '2026-12-21', tag + ' 시작일 이전 주(2026-12-14)로 이동 차단');

  /* ---------- 4) ▶ 다음 주 · 「이번 주」 버튼 복귀 ---------- */
  await page.evaluate(() => { const b = document.getElementById('weekNext'); if (b) b.click(); });
  await wait(() => TG.missions.periodWeek === '2026-12-28', null, 4000); await sleep(200);
  await click('#weekToday');
  await wait(() => TG.missions.periodWeek === '2027-01-04', null, 4000); await sleep(250);
  s = await snap();
  results.week_today = s;
  check(s.periodWeek === '2027-01-04' && s.total === '16,000원' && s.nextDis === true, tag + ' 「이번 주」 버튼 → 2027-01-04 주 복귀 16,000원');

  /* ---------- 5) 선택 주 유지: 주차 선택 → 내 미션 → 전체 현황 복귀 ---------- */
  await page.evaluate(() => TG.missions.setWeek('2026-12-30')); await sleep(250);
  s = await snap();
  check(s.periodWeek === '2026-12-28' && s.range.indexOf('2026년 12월 28일') >= 0, tag + ' 주차 선택 2026-12-30 → 2026-12-28 주');
  await page.evaluate(() => { TG.missions.setView('mine'); }); await sleep(300);
  await page.evaluate(() => { TG.missions.setView('all'); }); await sleep(300);
  s = await snap();
  check(s.periodWeek === '2026-12-28' && s.range.indexOf('2026년 12월 28일') >= 0 && s.total === '12,000원', tag + ' 내 미션 다녀와도 선택 주(2026-12-28) 유지');

  /* ---------- 6) 내 미션 — 누적 벌금 요약 카드 ---------- */
  await page.evaluate(() => { TG.missions.setView('mine'); window.scrollTo(0, 0); }); await sleep(350);
  const myCard = await page.evaluate(() => {
    const card = document.getElementById('myFineSummaryCard');
    if (!card) return { exists: false };
    const val = (id) => ((document.getElementById(id) || {}).textContent || '').trim();
    return {
      exists: true,
      title: (card.querySelector('.card-title') || {}).textContent || '',
      sub: (card.querySelector('.card-sub') || {}).textContent || '',
      all: val('myFineAllTotal'), mine: val('myFineMine'), settled: val('myFineSettled'), remain: val('myFineRemain'),
      yearNav: !!document.getElementById('myFineYearPrev') || !!document.getElementById('myFineYearNext'),
      entries: Array.from(card.querySelectorAll('.my-fine-entry')).map(x => ({ yr: x.getAttribute('data-year'), txt: x.textContent.replace(/\s+/g, ' ').trim(), del: (x.querySelector('.my-fine-del') || {}).getAttribute ? (x.querySelector('.my-fine-del').getAttribute('onclick') || '') : '' })),
      above: card.getBoundingClientRect().top < (document.getElementById('missionProgress') || card).getBoundingClientRect().top,
      summary: (document.getElementById('myFineListSummary') || {}).textContent || ''
    };
  });
  results.my_card = myCard;
  check(myCard.exists && myCard.title.indexOf('누적 벌금 요약') >= 0, tag + ' 내 미션 상단 「💰 누적 벌금 요약」 (' + myCard.title + ')');
  check(myCard.sub.indexOf('기준일 2026-12-21부터 누적') >= 0 && myCard.sub.indexOf('연도가 바뀌어도 이어서 합산') >= 0, tag + ' 부제 「' + myCard.sub + '」');
  check(myCard.all === '56,000원' && myCard.mine === '56,000원' && myCard.settled === '15,000원' && myCard.remain === '41,000원', tag + ' 누적 4칸 — 전체 56,000 · 내 벌금 56,000 · 정산 15,000 · 미정산 41,000');
  check(myCard.yearNav === false, tag + ' 연도 ◀▶ 버튼 제거');
  check(myCard.entries.length === 2 && myCard.entries[0].yr === '2027' && myCard.entries[0].txt.indexOf('5,000원') >= 0 && myCard.entries[1].yr === '2026' && myCard.entries[1].txt.indexOf('10,000원') >= 0, tag + ' 정산 기록 2027년 5,000원 · 2026년 10,000원 표시');
  check(myCard.entries.every(e => e.del.indexOf('TG.missions.deleteFineSettlement') >= 0), tag + ' 정산 기록 삭제 버튼 연결');
  await overflow('내 미션 누적 벌금 요약 카드');
  await shot('fine_cum_1225_65_390.png');

  /* ---------- 7) 누적 탭 — 기준일~오늘 연도 무관 합산 ---------- */
  await page.evaluate(() => { TG.missions.setView('all'); TG.missions.setPeriod('cum'); window.scrollTo(0, 0); }); await sleep(350);
  s = await snap();
  results.cum_tab = s;
  const cumCard = await page.evaluate(() => ({
    total: (document.getElementById('totalFine') || {}).textContent || '',
    label: (document.getElementById('totalFineCard') || {}).textContent || '',
    settle: (document.getElementById('weekSettleCard') || {}).textContent || '',
    activeCum: !!document.querySelector('#app .m-period-seg [data-period="cum"].active'),
    hasWeekNav: !!document.getElementById('weekSelect') || !!document.getElementById('weekPrev'),
    row: ((document.querySelector('.fine-card .fine-settle-row') || {}).textContent || '')
  }));
  results.cum_card = { hasWeekNav: cumCard.hasWeekNav, activeCum: cumCard.activeCum, row: cumCard.row.replace(/\s+/g, ' ').trim(), total: cumCard.total };
  check(cumCard.activeCum && !cumCard.hasWeekNav, tag + ' 누적 탭 활성 · 주차 이동 버튼 없음');
  check(s.cumLabel.indexOf('기준일 2026-12-21 ~ 오늘(2027-01-10)') >= 0, tag + ' 누적 헤더 「' + s.cumLabel + '」');
  check(cumCard.total === '56,000원' && cumCard.label.indexOf('누적 총 정산금') >= 0, tag + ' 누적 총 정산금 56,000원 (연도 경계 합산)');
  check(cumCard.settle.indexOf('누적 정산표') >= 0 && cumCard.settle.indexOf('연도 구분 없이 전 기간 합산') >= 0, tag + ' 누적 정산표 · 연도 구분 없이 전 기간 합산');
  check(s.settled === '15,000원' && s.remain === '41,000원', tag + ' 누적 정산 완료 15,000원 · 미정산분 41,000원');
  check(cumCard.row.indexOf('15,000원') >= 0 && cumCard.row.indexOf('41,000원') >= 0 && cumCard.row.indexOf('(누적)') >= 0, tag + ' 참여자 카드 정산 완료·미정산분(누적) 표시');
  await overflow('전체 현황·벌금(누적)');

  /* ---------- 8) DB 원본 유지 · 콘솔 에러 ---------- */
  const dbCheck = await page.evaluate(() => ({
    startDate: (TG.data.together_mission_config || {}).startDate,
    s26: (((TG.data.together_mission_config || {}).fineSettlements || {})['2026'] || {}),
    s27: (((TG.data.together_mission_config || {}).fineSettlements || {})['2027'] || {}),
  }));
  check(dbCheck.startDate === '2026-12-21' && Object.keys(Object.values(dbCheck.s26)[0] || {}).length === 1 && Object.keys(Object.values(dbCheck.s27)[0] || {}).length === 1, tag + ' 기존 연도 키 정산 구조(fineSettlements/2026·2027) 그대로 보존');
  check(errs.length === 0, tag + ' 콘솔 에러 0' + (errs.length ? ' (' + errs.join(' | ') + ')' : ''));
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
  console.log('\n=== 1225-65 벌금현황 주차 이동·연도 무관 누적 브라우저 검증: ' + passed + ' 통과, ' + failed + ' 실패 · 콘솔에러 ' + results.errors.length + ' · 스크린샷 ' + results.shots.length + '장 ===');
  process.exit(failed || results.errors.length ? 1 : 0);
})().catch((e) => { console.error('브라우저 테스트 예외:', e); fs.writeFileSync(REPORT, JSON.stringify(Object.assign({ error: String((e && e.stack) || e) }, results), null, 2)); process.exit(1); });
