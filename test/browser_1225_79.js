// 1225-79 브라우저 검증 — 동행부(TOGETHER): 구역(district) 필드 · 동적 구역모임 필터(교회 태그) · 부서원↔일정 연동 · 일정카드 공유/?event 딥링크
//  viewport: 390×844 (+360 가로 넘침 점검) · 로컬 mock DB만 사용(Firebase 실제 DB 쓰기 0)
//  - 부서원 관리 목록: 구역 배지 · 구역 필터(전체/11·12·22·23·31·32구역) · 출석체크 목록 구역 배지
//  - 부서원 정보 창: 구역 32구역 · 다가오는 구역모임 일정 노출 · 탭하면 해당 일정 카드로 바로 이동
//  - 일정 목록/달력/날짜 팝업/홈 다가오는 일정: 32구역 구역모임 표시 + 교회 태그, 13·33·21구역 구역모임 숨김, 일반 일정은 그대로
//  - 구역모임 일정카드(펼침): 소속 부서원 이름 목록(최성영·손탁안·박상균·서주완) + 이름 탭 → 부서원 정보 · 공유 버튼
//  - 공유: navigator.share 페이로드(딥링크 + 요약) · 미지원 시 클립보드 복사 + 토스트
//  - ?event=<id> 딥링크(캐시 없는 첫 진입 → 로드 후 pending/resume 포함): 일정 탭 자동 이동 + 해당 일정 카드 열림 · 없는/숨김 일정 안내 · 쿼리 정리
//  - 부서원 구역 변경(12구역 → 13구역) → 13구역 구역모임 자동 표시/원복 시 숨김(동적) · 변경 이력
//  - 콘솔 에러 0 · 가로 넘침 0 · 앱 버전 1225-79
//  - 스크린샷: member_district_list_1225_79_390.png · member_district_detail_1225_79_390.png · event_share_district_1225_79_390.png
// usage: node test/browser_1225_79.js
const fs = require('fs');
const path = require('path');
const http = require('http');
const puppeteer = require('/workspace/uilab/node_modules/puppeteer');

const ROOT = path.join(__dirname, '..');
const OUT = path.join(__dirname, 'shots');
const REPORT = path.join(__dirname, 'district_share_1225_79_report.json');
const CHROME = '/workspace/.cache/puppeteer/chrome/linux-160.0.8195.19/chrome-linux64/chrome';
const MIME = { '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'application/javascript; charset=utf-8', '.json': 'application/json', '.webmanifest': 'application/manifest+json', '.png': 'image/png', '.jpg': 'image/jpeg', '.svg': 'image/svg+xml' };

function serve(root) {
  return new Promise((res) => {
    const srv = http.createServer((q, r) => {
      const u = decodeURIComponent(q.url.split('?')[0]);
      const rel = u === '/' ? '/index.html' : u;
      const file = path.join(root, path.normalize(rel).replace(/^(\\.+[\\/\\\\])+/, ''));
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
  'm_d1_04': { name: '안재혁', gender: 'b', role: '', active: true, longAbsent: false, longAbsentReason: '', order: 3, district: '23구역', phone: '010-1111-0004', birth: '', note: '', duesType: 'worker', userKey: '' },
  'm_d1_03': { name: '박시원', gender: 'b', role: '', active: true, longAbsent: false, longAbsentReason: '', order: 4, district: '11구역', phone: '010-1111-0003', birth: '', note: '', duesType: 'worker', userKey: '' },
  'm_d1_05': { name: '이세빈', gender: 'b', role: '', active: true, longAbsent: false, longAbsentReason: '', order: 5, district: '11구역', phone: '010-1111-0005', birth: '', note: '', duesType: 'worker', userKey: '' },
  'm_d1_06': { name: '장인수', gender: 'b', role: '', active: true, longAbsent: false, longAbsentReason: '', order: 6, district: '22구역', phone: '010-1111-0006', birth: '', note: '', duesType: 'worker', userKey: '' },
  'm_d1_07': { name: '장하현', gender: 'b', role: '', active: true, longAbsent: false, longAbsentReason: '', order: 7, district: '22구역', phone: '010-1111-0007', birth: '', note: '', duesType: 'worker', userKey: '' },
  'm_d1_08': { name: '정재욱', gender: 'b', role: '', active: true, longAbsent: false, longAbsentReason: '', order: 8, district: '23구역', phone: '010-1111-0008', birth: '', note: '', duesType: 'worker', userKey: '' },
  '-P9pTubgWJ6oQUnC8CH8': { name: '박상균', gender: 'b', role: '', active: true, longAbsent: false, longAbsentReason: '', order: 9, district: '32구역', phone: '010-1111-0009', birth: '', note: '', duesType: 'worker', userKey: '' },
  'm_d1_09': { name: '선가영', gender: 's', role: '자매차장', active: true, longAbsent: false, longAbsentReason: '', order: 10, district: '31구역', phone: '010-1111-0010', birth: '', note: '', duesType: 'worker', userKey: '' },
  'm_d1_10': { name: '박인혜', gender: 's', role: '자매총무', active: true, longAbsent: false, longAbsentReason: '', order: 11, district: '12구역', phone: '010-1111-0011', birth: '', note: '', duesType: 'worker', userKey: '' },
  'm_d1_11': { name: '김다연', gender: 's', role: '', active: true, longAbsent: false, longAbsentReason: '', order: 12, district: '12구역', phone: '010-1111-0012', birth: '', note: '', duesType: 'worker', userKey: '' },
  'm_d1_12': { name: '박예진', gender: 's', role: '', active: true, longAbsent: false, longAbsentReason: '', order: 13, district: '11구역', phone: '010-1111-0013', birth: '', note: '', duesType: 'worker', userKey: '' },
  'm_d1_13': { name: '위하영', gender: 's', role: '', active: true, longAbsent: false, longAbsentReason: '', order: 14, district: '11구역', phone: '010-1111-0014', birth: '', note: '', duesType: 'worker', userKey: '' },
  'm_d1_14': { name: '한우리', gender: 's', role: '', active: true, longAbsent: false, longAbsentReason: '', order: 15, district: '22구역', phone: '010-1111-0015', birth: '', note: '', duesType: 'worker', userKey: '' },
  'm_d1_15': { name: '위건오', gender: 'b', role: '', active: true, longAbsent: true, longAbsentReason: '군복무', order: 16, district: '11구역', phone: '010-1111-0016', birth: '', note: '', duesType: 'worker', userKey: '' },
  'm_d1_16': { name: '서주완', gender: 'b', role: '', active: true, longAbsent: true, longAbsentReason: '군복무', order: 17, district: '32구역', phone: '010-1111-0017', birth: '', note: '', duesType: 'worker', userKey: '' }
};
const eventsSeed = {
  _types: [
    { id: 'church', name: '교회', color: '#2563eb', bg: '#dbeafe' },
    { id: 'youth', name: '청년회', color: '#16a34a', bg: '#dcfce7' },
    { id: 'together', name: '동행부', color: '#7c3aed', bg: '#ede9fe' }
  ],
  ev79_gen: { title: '신년 주일 말씀 교제', typeId: 'church', start: '2026-12-31', end: '', time: '', place: '본당', note: '', author: '최성영', createdAt: 1, updatedAt: 1 },
  ev79_13: { title: '13구역 구역모임', district: '13구역', typeId: 'church', start: '2026-12-30', end: '', time: '', place: '', note: '', author: '최성영', createdAt: 2, updatedAt: 2 },
  ev79_33: { title: '33구역 구역모임', typeId: 'church', start: '2026-12-31', end: '', time: '', place: '', note: '', author: '최성영', createdAt: 3, updatedAt: 3 },
  ev79_21: { title: '구역모임 안내', typeId: 'church', start: '2027-01-01', end: '', time: '', place: '', note: '21구역 대상', author: '최성영', createdAt: 4, updatedAt: 4 },
  ev79_32: { title: '32구역', district: '32구역', typeId: 'church', start: '2027-01-04', end: '', time: '19:00', place: '교회 2층 청년부실', note: '새해 첫 구역모임', author: '최성영', createdAt: 5, updatedAt: 5 },
  ev79_23: { title: '23구역 구역모임', district: '23구역', start: '2027-01-05', end: '', time: '', place: '', note: '', author: '최성영', createdAt: 6, updatedAt: 6 },
  ev79_youth: { title: '청년회 겨울 수련회', typeId: 'youth', start: '2027-01-06', end: '', time: '', place: '', note: '', author: '최성영', createdAt: 7, updatedAt: 7 },
  ev79_11: { title: '11구역 구역모임', typeId: 'church', start: '2027-01-07', end: '', time: '', place: '', note: '', author: '최성영', createdAt: 8, updatedAt: 8 },
  ev79_31: { title: '31구역 구역모임', district: '31구역', typeId: 'church', start: '2027-01-08', end: '', time: '', place: '', note: '', author: '최성영', createdAt: 9, updatedAt: 9 },
  ev79_32past: { title: '32구역 송년 구역모임', district: '32구역', typeId: 'church', start: '2026-12-20', end: '', time: '', place: '', note: '', author: '최성영', createdAt: 10, updatedAt: 10 }
};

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

  const shot = async (name) => {
    try { await page.evaluate(() => { const t = document.getElementById('toastRoot'); if (t) t.innerHTML = ''; }); } catch (e) {}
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
  const clearToasts = () => page.evaluate(() => { const t = document.getElementById('toastRoot'); if (t) t.innerHTML = ''; });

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
  check(ver === '1225-79', tag + ' 앱 버전 1225-79 (' + ver + ')');
  await page.evaluate(async (mSeed, eSeed) => {
    window.__db.together_members = mSeed;
    window.__db.together_fellowship = {};
    window.__db.together_events = eSeed;
    window.__saveMock();
    await TG.db.load();
    TG.today = () => '2026-12-29';
    TG.ui.tab = 'home'; TG.app.render();
  }, membersSeed, eventsSeed);
  await sleep(350);

  /* ---------- 1) 홈 다가오는 일정(2주) — 32구역 표시 + 교회(일반) · 13/33/21구역 숨김 ---------- */
  await page.click('#homeUpSum');
  await wait(() => { const b = document.getElementById('homeUpBody'); return b && b.hidden === false; }, 4000);
  await sleep(200);
  const home79 = await page.evaluate(() => {
    const up = TG.events.upcoming('2026-12-29').map(e => ({ id: e.id, type: TG.events.typeOf(e).name }));
    const body = document.getElementById('homeUpList');
    return { up, txt: body ? body.textContent : '', card: document.getElementById('homeUpcomingEvents') ? document.getElementById('homeUpcomingEvents').textContent : '' };
  });
  check(home79.up.some(x => x.id === 'ev79_32' && x.type === '교회'), tag + ' 홈 다가오는 일정 — 32구역 구역모임 포함 · 교회 태그 (' + JSON.stringify(home79.up.map(x => x.id)) + ')');
  check(home79.up.every(x => ['ev79_13', 'ev79_33', 'ev79_21'].indexOf(x.id) < 0) && home79.up.length === 6, tag + ' 홈 다가오는 일정 — 13·33·21구역 숨김 · 일반 일정 포함해 6건');
  check(home79.txt.indexOf('32구역') >= 0 && home79.txt.indexOf('13구역') < 0 && home79.txt.indexOf('33구역') < 0 && home79.txt.indexOf('21구역') < 0, tag + ' 홈 다가오는 일정 목록 — 32구역 표시 · 13·33·21구역 없음');
  check(home79.up.some(x => x.id === 'ev79_gen') && home79.up.some(x => x.id === 'ev79_youth'), tag + ' 홈 다가오는 일정 — 일반 일정(교회·청년회)은 그대로 표시');
  await overflow('홈(다가오는 일정 펼침)');

  /* ---------- 2) 부서원 관리(부서원 현황) — 구역 배지 · 구역 필터 ---------- */
  await page.evaluate(() => { TG.app.go('meeting'); });
  await page.waitForSelector('#openMembersBtn', { timeout: 6000 });
  await page.click('#openMembersBtn');
  await page.waitForSelector('#memberDistrictFilter', { timeout: 6000 });
  await sleep(300);
  const listF = await page.evaluate(() => {
    const chips = Array.from(document.querySelectorAll('#memberDistrictFilter .chip')).map(c => ({ d: c.getAttribute('data-district'), t: c.textContent.replace(/\s+/g, ' ').trim(), on: c.classList.contains('active') }));
    const rows = Array.from(document.querySelectorAll('#memberList .member-row')).map(r => ({ mid: r.getAttribute('data-mid'), badge: r.querySelector('.district-badge') ? r.querySelector('.district-badge').textContent.trim() : '', d: r.querySelector('.district-badge') ? r.querySelector('.district-badge').getAttribute('data-district') : '' }));
    return { chips, rows, total: rows.length };
  });
  check(listF.chips.map(c => c.d).join(',') === 'all,11구역,12구역,22구역,23구역,31구역,32구역', tag + ' 부서원 관리 — 구역 필터 칩 [전체, 11·12·22·23·31·32구역]');
  check(listF.chips.some(c => c.d === '32구역' && c.t === '32구역 4') && listF.chips.some(c => c.d === '11구역' && c.t === '11구역 5') && listF.chips.some(c => c.d === '12구역' && c.t === '12구역 2'), tag + ' 구역 필터 칩 인원수 — 32구역 4 · 11구역 5 · 12구역 2');
  check(listF.total === 17 && listF.rows.every(r => r.badge.indexOf('구역') >= 0), tag + ' 부서원 목록 17명 전원 구역 배지 표시');
  const row32 = listF.rows.find(r => r.mid === 'm_d1_01');
  check(row32 && row32.d === '32구역' && row32.badge.indexOf('32구역') >= 0, tag + ' 부서원 목록 — 최성영 구역 배지 32구역');
  await overflow('부서원 관리 목록(구역 필터·배지)');
  await shot('member_district_list_1225_79_390.png');

  await page.click('#memberDistrictFilter .chip[data-district="32구역"]');
  await wait(() => document.querySelectorAll('#memberList .member-row').length === 4, 4000);
  await sleep(200);
  const filter32 = await page.evaluate(() => ({
    ids: Array.from(document.querySelectorAll('#memberList .member-row')).map(r => r.getAttribute('data-mid')),
    active: document.querySelector('#memberDistrictFilter .chip.active') ? document.querySelector('#memberDistrictFilter .chip.active').getAttribute('data-district') : '',
    badges: Array.from(document.querySelectorAll('#memberList .member-row .district-badge')).map(b => b.getAttribute('data-district'))
  }));
  check(filter32.ids.join(',') === 'm_d1_01,m_d1_02,-P9pTubgWJ6oQUnC8CH8,m_d1_16' && filter32.active === '32구역' && filter32.badges.every(d => d === '32구역'), tag + ' 구역 필터 32구역 → 최성영·손탁안·박상균·서주완 4명만');
  await page.click('#memberDistrictFilter .chip[data-district="all"]');
  await wait(() => document.querySelectorAll('#memberList .member-row').length === 17, 4000);
  check(true, tag + ' 구역 필터 전체 → 17명 복귀');

  /* ---------- 3) 부서원 정보 — 구역 32구역 · 다가오는 구역모임 일정 · 탭 이동 ---------- */
  await page.click('#memberInfoBtn_m_d1_01');
  await page.waitForSelector('#memberDetailModal', { timeout: 6000 });
  await wait(() => !!document.getElementById('memberDistrictEvents'), 6000);
  await sleep(300);
  const info79 = await page.evaluate(() => {
    const box = document.getElementById('memberDistrictEvents');
    const items = box ? Array.from(box.querySelectorAll('.mdev-item')).map(b => ({ id: b.getAttribute('data-eid'), text: b.textContent.replace(/\s+/g, ' ').trim() })) : [];
    return {
      district: document.getElementById('memberSummaryDistrict') ? document.getElementById('memberSummaryDistrict').textContent : '',
      boxDist: box ? box.getAttribute('data-district') : '', boxTxt: box ? box.textContent.replace(/\s+/g, ' ').trim() : '',
      items, hasUpcomingBtn: !!document.getElementById('memberDistrictEv_ev79_32'), hasPastBtn: !!document.getElementById('memberDistrictEv_ev79_32past')
    };
  });
  check(info79.district === '32구역', tag + ' 부서원 정보 — 구역 32구역 표시');
  check(info79.boxDist === '32구역' && info79.hasUpcomingBtn && info79.hasPastBtn && info79.boxTxt.indexOf('다가오는 1건') >= 0 && info79.boxTxt.indexOf('지난 1건') >= 0, tag + ' 부서원 정보 — 32구역 구역모임 다가오는 1건 · 지난 1건 표시');
  check(info79.items.length === 2 && info79.items[0].id === 'ev79_32' && info79.items[1].id === 'ev79_32past', tag + ' 부서원 정보 — 다가오는 일정 먼저(01/04 (월) · 19:00 · D-6), 지난 일정 뒤');
  check(info79.items[0].text.indexOf('01/04 (월)') >= 0 && info79.items[0].text.indexOf('19:00') >= 0 && info79.items[0].text.indexOf('D-6') >= 0, tag + ' 구역모임 일정 항목 — 날짜·시간·D-day 표시 («' + info79.items[0].text + '»)');
  await page.evaluate(() => { try { document.getElementById('memberDistrictEvents').scrollIntoView({ block: 'center' }); } catch (e) {} });
  await overflow('부서원 정보(구역·구역모임 일정)');
  await shot('member_district_detail_1225_79_390.png');

  await page.click('#memberDistrictEv_ev79_32');
  await wait(() => { const c = document.getElementById('ev-card-ev79_32'); return c && c.classList.contains('open') && TG.ui.tab === 'fellowship' && !document.getElementById('memberDetailModal'); }, 6000);
  await sleep(450);
  const afterEv = await page.evaluate(() => ({
    tab: TG.ui.tab, ft: TG.ui.fellowshipType, open: TG.events.isCardOpen('ev79_32'),
    hiddenDetail: document.getElementById('ev-card-ev79_32').querySelector('.ev-card-detail').hidden
  }));
  check(afterEv.tab === 'fellowship' && afterEv.ft === 'events' && afterEv.open === true && afterEv.hiddenDetail === false, tag + ' 구역모임 일정 탭 → 부서원 정보 닫고 교제록 › 일정 탭 · 해당 카드 펼침');

  /* ---------- 4) 구역모임 일정카드 상세 — 부서원 이름 목록 · 교회 태그 · 공유 버튼 ---------- */
  const card79 = await page.evaluate(() => {
    const c = document.getElementById('ev-card-ev79_32');
    const badge = c.querySelector('.ev-type-badge');
    const box = c.querySelector('.ev-district-box');
    const share = document.getElementById('evShare_ev79_32');
    const rect = share ? share.getBoundingClientRect() : null;
    const chips = Array.from(c.querySelectorAll('.ev-district-chip')).map(b => ({ mid: b.getAttribute('data-mid'), name: b.textContent.trim(), onclick: b.getAttribute('onclick') }));
    return {
      type: badge ? badge.textContent.replace(/\s+/g, ' ').trim() : '', sumBadge: c.querySelector('.ev-district-badge') ? c.querySelector('.ev-district-badge').textContent.trim() : '',
      boxTxt: box ? box.textContent.replace(/\s+/g, ' ').trim() : '', chips,
      share: share ? share.textContent.trim() : '', shareVisible: rect ? (rect.top >= 0 && rect.bottom <= 844 && rect.width > 0) : false,
      cardTxt: c.textContent.replace(/\s+/g, ' ').trim()
    };
  });
  check(card79.type === '교회', tag + ' 일정카드 — 32구역 구역모임 「교회」 태그 (' + card79.type + ')');
  check(card79.sumBadge.indexOf('32구역') >= 0, tag + ' 일정카드 요약 — 구역 배지 32구역');
  check(card79.boxTxt.indexOf('32구역 구역모임') >= 0 && card79.boxTxt.indexOf('동행부 4명') >= 0, tag + ' 일정카드 상세 — 「32구역 구역모임 · 동행부 4명」');
  check(card79.chips.map(c => c.name).join(',') === '최성영,손탁안,박상균,서주완', tag + ' 일정카드 상세 — 속한 부서원 이름 목록 최성영·손탁안·박상균·서주완 (' + card79.chips.map(c => c.name).join('·') + ')');
  check(card79.chips.every(c => String(c.onclick || '').indexOf('openMemberInfo') >= 0), tag + ' 일정카드 부서원 이름 — 탭하면 부서원 정보로 연결');
  check(card79.share.indexOf('공유') >= 0 && card79.shareVisible, tag + ' 일정카드 공유 버튼 보임 («' + card79.share + '» · 뷰포트 안)');
  await overflow('구역모임 일정카드 상세');
  await shot('event_share_district_1225_79_390.png');

  /* 이름 칩 → 부서원 정보 창 */
  await page.click('.ev-district-chip[data-mid="m_d1_02"]');
  await page.waitForSelector('#memberDetailModal', { timeout: 6000 });
  await sleep(250);
  const chipInfo = await page.evaluate(() => ({
    name: document.getElementById('memberDetailModal').querySelector('.mn-name').textContent, district: document.getElementById('memberSummaryDistrict').textContent
  }));
  check(chipInfo.name.indexOf('손탁안') >= 0 && chipInfo.district === '32구역', tag + ' 일정카드 이름 칩 → 손탁안 부서원 정보 창(구역 32구역)');
  await page.evaluate(() => TG.closeModal());
  await wait(() => !document.querySelector('#modalRoot .modal-box'), 4000);

  /* ---------- 5) 일정 목록·교회 필터·달력·날짜 팝업 — 구역모임 필터 · 교회 태그 ---------- */
  const evList79 = await page.evaluate(() => {
    const cards = Array.from(document.querySelectorAll('#evList .ev-card')).map(c => ({
      id: c.getAttribute('data-id'),
      type: c.querySelector('.ev-type-badge') ? c.querySelector('.ev-type-badge').textContent.replace(/\s+/g, ' ').trim() : ''
    }));
    return { cards, txt: document.getElementById('evList').textContent };
  });
  const cardIds = evList79.cards.map(c => c.id);
  check(cardIds.indexOf('ev79_32') >= 0 && cardIds.indexOf('ev79_11') >= 0 && cardIds.indexOf('ev79_31') >= 0 && cardIds.indexOf('ev79_23') >= 0, tag + ' 일정 목록 — 32·11·31·23구역 구역모임 표시');
  check(cardIds.indexOf('ev79_13') < 0 && cardIds.indexOf('ev79_33') < 0 && cardIds.indexOf('ev79_21') < 0 && evList79.txt.indexOf('13구역') < 0 && evList79.txt.indexOf('33구역') < 0, tag + ' 일정 목록 — 13·33·21구역 구역모임 숨김');
  check(cardIds.indexOf('ev79_gen') >= 0 && cardIds.indexOf('ev79_youth') >= 0 && evList79.txt.indexOf('신년 주일 말씀 교제') >= 0 && evList79.txt.indexOf('청년회 겨울 수련회') >= 0, tag + ' 일정 목록 — 일반 일정은 그대로 표시');
  check(evList79.cards.filter(c => c.id === 'ev79_32' || c.id === 'ev79_23').every(c => c.type === '교회'), tag + ' 일정 목록 — 32구역·23구역(구역모임) 카드 모두 「교회」 태그');
  check(evList79.cards.find(c => c.id === 'ev79_youth').type === '청년회', tag + ' 일정 목록 — 일반 청년회 일정은 「청년회」 태그 유지');

  await page.click('#evFilter .ev-chip[data-tid="church"]');
  await sleep(250);
  const churchFilter = await page.evaluate(() => ({
    ids: Array.from(document.querySelectorAll('#evList .ev-card')).map(c => c.getAttribute('data-id')),
    active: document.querySelector('#evFilter .ev-chip.active') ? document.querySelector('#evFilter .ev-chip.active').getAttribute('data-tid') : ''
  }));
  check(churchFilter.active === 'church' && churchFilter.ids.indexOf('ev79_32') >= 0 && churchFilter.ids.indexOf('ev79_23') >= 0 && churchFilter.ids.indexOf('ev79_youth') < 0 && churchFilter.ids.indexOf('ev79_13') < 0, tag + ' 「교회」 종류 필터 — 구역모임 포함 · 청년회 제외 · 13구역 숨김 유지');
  await page.click('#evFilter .ev-chip[data-tid="all"]');
  await sleep(250);

  await page.click('#evCalBtn');
  await page.waitForSelector('#evCal', { timeout: 5000 });
  await sleep(300);
  const calDec79 = await page.evaluate(() => ({
    label: document.getElementById('evCalLabel') ? document.getElementById('evCalLabel').textContent : '',
    bars: Array.from(document.querySelectorAll('#evCalGrid .ev-cal-bar')).map(b => b.getAttribute('data-eid')),
    txt: document.getElementById('evCalGrid') ? document.getElementById('evCalGrid').textContent : ''
  }));
  check(calDec79.bars.indexOf('ev79_gen') >= 0 && calDec79.bars.indexOf('ev79_13') < 0 && calDec79.bars.indexOf('ev79_33') < 0 && calDec79.txt.indexOf('13구역') < 0 && calDec79.txt.indexOf('33구역') < 0, tag + ' 달력(12월) — 일반 일정 막대 표시 · 13·33구역 숨김');
  await page.click('#evCalNext');
  await wait(() => document.getElementById('evCalLabel') && document.getElementById('evCalLabel').textContent.indexOf('2027년 1월') >= 0, 4000);
  await sleep(300);
  const cal79 = await page.evaluate(() => {
    const grid = document.getElementById('evCalGrid');
    return {
      txt: grid ? grid.textContent : '',
      bars: Array.from(document.querySelectorAll('#evCalGrid .ev-cal-bar')).map(b => b.getAttribute('data-eid')),
      barTxt: Array.from(document.querySelectorAll('#evCalGrid .ev-cal-bar')).map(b => b.textContent)
    };
  });
  check(cal79.bars.indexOf('ev79_32') >= 0 && cal79.bars.indexOf('ev79_11') >= 0 && cal79.bars.indexOf('ev79_31') >= 0 && cal79.barTxt.indexOf('32구역') >= 0, tag + ' 달력(2027년 1월) — 32·11·31구역 구역모임 막대 표시');
  check(cal79.bars.indexOf('ev79_13') < 0 && cal79.bars.indexOf('ev79_33') < 0 && cal79.bars.indexOf('ev79_21') < 0 && cal79.txt.indexOf('13구역') < 0 && cal79.txt.indexOf('33구역') < 0, tag + ' 달력(2027년 1월) — 13·33·21구역 막대 숨김');
  check(cal79.bars.indexOf('ev79_youth') >= 0, tag + ' 달력(2027년 1월) — 일반 일정 막대 그대로');
  await overflow('일정 달력(구역모임 필터)');
  await page.click('#evCalBtn');
  await sleep(250);

  await page.evaluate(() => TG.events.openDay('2027-01-08'));
  await page.waitForSelector('#evDayBody', { timeout: 5000 });
  await sleep(250);
  const day79 = await page.evaluate(() => ({
    ids: Array.from(document.querySelectorAll('#evDayBody .ev-day-item')).map(d => d.getAttribute('data-eid')),
    txt: document.getElementById('evDayBody').textContent.replace(/\s+/g, ' ').trim(),
    district: Array.from(document.querySelectorAll('#evDayBody .ev-district-box')).map(b => b.textContent.replace(/\s+/g, ' ').trim()),
    share: document.querySelectorAll('#evDayBody .ev-share-btn').length
  }));
  check(day79.ids.indexOf('ev79_31') >= 0 && day79.ids.indexOf('ev79_13') < 0 && day79.txt.indexOf('13구역') < 0, tag + ' 날짜 팝업(2027-01-08) — 31구역 표시 · 13구역 숨김');
  check(day79.district.some(t => t.indexOf('31구역 구역모임') >= 0 && t.indexOf('선가영') >= 0), tag + ' 날짜 팝업 — 31구역 구역모임에 선가영 이름 표시');
  check(day79.share >= 1, tag + ' 날짜 팝업 — 공유 버튼 표시');
  await page.evaluate(() => TG.events.closeDay());
  await sleep(200);

  /* ---------- 6) 공유 — navigator.share 페이로드 · 미지원 클립보드 복사 · 취소 ---------- */
  await page.evaluate(() => {
    window.__shareCalls = []; window.__copied = null;
    Object.defineProperty(navigator, 'share', { configurable: true, value: async (p) => { window.__shareCalls.push(p); } });
  });
  await clearToasts();
  await page.click('#evShare_ev79_32');
  await wait(() => window.__shareCalls && window.__shareCalls.length === 1, 5000);
  const shareRes = await page.evaluate(() => window.__shareCalls[0]);
  check(!!shareRes && shareRes.url === 'https://chltjddud083-debug.github.io/TOGETHER/?event=ev79_32', tag + ' 공유(navigator.share) — 딥링크 URL ?event=ev79_32 (' + (shareRes && shareRes.url) + ')');
  check(shareRes.title === '32구역' && shareRes.text.indexOf('[동행부] 32구역') >= 0 && shareRes.text.indexOf('2027년 1월 4일 (월) 19:00') >= 0 && shareRes.text.indexOf('교회 2층 청년부실') >= 0 && shareRes.text.indexOf('🏘️ 32구역 동행부 (4명): 최성영·손탁안·박상균·서주완') >= 0, tag + ' 공유 페이로드 — 제목·날짜·시간·장소·구역 부서원 명단 요약');
  check(shareRes.text.indexOf('http') < 0, tag + ' 공유 페이로드 — 요약 텍스트에 URL 중복 없음(url 필드로 전달)');

  await page.evaluate(() => {
    Object.defineProperty(navigator, 'share', { configurable: true, value: undefined });
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: async (t) => { window.__copied = t; } } });
  });
  await clearToasts();
  await page.click('#evShare_ev79_32');
  await wait(() => !!window.__copied, 5000);
  await sleep(250);
  const clipRes = await page.evaluate(() => ({ copied: window.__copied, toast: document.getElementById('toastRoot').textContent }));
  check(clipRes.copied.indexOf('https://chltjddud083-debug.github.io/TOGETHER/?event=ev79_32') >= 0 && clipRes.copied.indexOf('32구역 동행부 (4명)') >= 0, tag + ' 공유(navigator.share 미지원) → 클립보드 복사(딥링크+요약)');
  check(clipRes.toast.indexOf('복사했어요') >= 0, tag + ' 공유 복사 토스트 안내 («' + clipRes.toast.slice(0, 60) + '»)');
  await overflow('일정카드(공유 복사 후)');

  /* ---------- 7) 부서원 구역 변경 → 동적 구역모임 필터/태그/이력 ---------- */
  await page.evaluate(() => TG.attendance.openMemberInfo('m_d1_10'));
  await page.waitForSelector('#memberDetailModal', { timeout: 6000 });
  await sleep(250);
  const before10 = await page.evaluate(() => ({ d: document.getElementById('memberSummaryDistrict').textContent, box: document.getElementById('memberDistrictEvents').getAttribute('data-district') }));
  check(before10.d === '12구역' && before10.box === '12구역', tag + ' 준비 — 박인혜(12구역) 부서원 정보 · 구역 12구역');
  await page.click('#memberDetailEditBtn');
  await page.waitForSelector('#mfDistrict', { timeout: 6000 });
  await sleep(200);
  const mfD = await page.evaluate(() => ({ val: document.getElementById('mfDistrict').value, list: Array.from(document.querySelectorAll('#mfDistrictList option')).map(o => o.value) }));
  check(mfD.val === '12구역' && mfD.list.join(',') === '11구역,12구역,13구역,21구역,22구역,23구역,31구역,32구역,33구역', tag + ' 부서원 수정 폼 — 구역 12구역 · datalist 9개 구역');
  await setVal('#mfDistrict', '13구역');
  await page.click('#mfSaveBtn');
  await wait(() => { const m = document.getElementById('memberDetailModal'); return m && document.getElementById('memberSummaryDistrict') && document.getElementById('memberSummaryDistrict').textContent === '13구역'; }, 8000);
  await sleep(350);
  const afterEdit = await page.evaluate(() => ({
    dbD: window.__getPath('together_members/m_d1_10/district'), sumD: document.getElementById('memberSummaryDistrict').textContent,
    boxTxt: document.getElementById('memberDistrictEvents').textContent.replace(/\s+/g, ' ').trim(),
    boxD: document.getElementById('memberDistrictEvents').getAttribute('data-district'),
    has13ev: !!document.getElementById('memberDistrictEv_ev79_13'),
    log: window.__getPath('together_change_log/member/m_d1_10')
  }));
  check(afterEdit.dbD === '13구역' && afterEdit.sumD === '13구역', tag + ' 부서원 구역 수정(12구역 → 13구역) 저장 · 부서원 정보 반영');
  check(afterEdit.boxD === '13구역' && afterEdit.has13ev && afterEdit.boxTxt.indexOf('13구역 구역모임') >= 0, tag + ' 13구역이 된 부서원 정보 — 13구역 구역모임 일정 표시');
  const logHas = afterEdit.log && Object.values(afterEdit.log).some(en => Array.isArray(en.diffs) && en.diffs.some(d => d.field === 'district' && d.label === '구역' && d.before === '12구역' && d.after === '13구역'));
  check(!!logHas, tag + ' 변경 이력 — 구역 12구역 → 13구역 기록(라벨 구역)');
  await page.evaluate(() => TG.closeModal());
  await wait(() => !document.querySelector('#modalRoot .modal-box'), 4000);
  await page.evaluate(() => { TG.app.go('fellowship'); });
  await sleep(350);
  const dynOn = await page.evaluate(() => ({
    ids: Array.from(document.querySelectorAll('#evList .ev-card')).map(c => c.getAttribute('data-id')),
    type13: document.querySelector('#evList .ev-card[data-id="ev79_13"] .ev-type-badge') ? document.querySelector('#evList .ev-card[data-id="ev79_13"] .ev-type-badge').textContent.replace(/\s+/g, ' ').trim() : ''
  }));
  check(dynOn.ids.indexOf('ev79_13') >= 0 && dynOn.type13 === '교회', tag + ' 동적 필터 — 부서원이 13구역이 되면 13구역 구역모임 자동 표시 + 교회 태그');
  /* 원복: 13구역 → 12구역 */
  await page.evaluate(() => TG.attendance.openMemberInfo('m_d1_10'));
  await page.waitForSelector('#memberDetailEditBtn', { timeout: 6000 });
  await page.click('#memberDetailEditBtn');
  await page.waitForSelector('#mfDistrict', { timeout: 6000 });
  await setVal('#mfDistrict', '12구역');
  await page.click('#mfSaveBtn');
  await wait(() => { const m = document.getElementById('memberDetailModal'); return m && document.getElementById('memberSummaryDistrict') && document.getElementById('memberSummaryDistrict').textContent === '12구역'; }, 8000);
  await sleep(300);
  await page.evaluate(() => TG.closeModal());
  await sleep(250);
  await page.evaluate(() => { TG.app.go('fellowship'); });
  await sleep(350);
  const dynOff = await page.evaluate(() => ({
    ids: Array.from(document.querySelectorAll('#evList .ev-card')).map(c => c.getAttribute('data-id')),
    dbD: window.__getPath('together_members/m_d1_10/district')
  }));
  check(dynOff.dbD === '12구역' && dynOff.ids.indexOf('ev79_13') < 0, tag + ' 동적 필터 원복 — 13구역 부서원 0명 → 13구역 구역모임 다시 숨김');

  /* ---------- 8) 출석체크 목록 — 부서원 구역 배지 ---------- */
  await page.evaluate(() => { TG.app.go('meeting'); }); await sleep(300);
  const attBadge = await page.evaluate(() => {
    const el = document.querySelector('#attMainList .att-row[data-mid="m_d1_01"] .att-district');
    return el ? el.textContent.trim() : '';
  });
  check(attBadge.indexOf('32구역') >= 0, tag + ' 출석체크 목록 — 최성영 구역 배지 32구역 (' + attBadge + ')');
  await overflow('출석체크 목록(구역 배지)');

  /* ---------- 9) ?event=<id> 딥링크(reload) — 캐시 비운 첫 진입 → 로드 후 pending/resume ---------- */
  await clearToasts();
  await page.evaluate(() => { try { localStorage.removeItem('together_cache'); } catch (e) {} });
  await page.goto(base + '?event=ev79_32', { waitUntil: 'domcontentloaded', timeout: 15000 });
  await wait(() => { const c = document.getElementById('ev-card-ev79_32'); return c && c.classList.contains('open'); }, 10000);
  await sleep(500);
  const dl1 = await page.evaluate(() => {
    const c = document.getElementById('ev-card-ev79_32');
    const box = c ? c.querySelector('.ev-district-box') : null;
    const badge = c ? c.querySelector('.ev-type-badge') : null;
    return {
      tab: TG.ui.tab, ft: TG.ui.fellowshipType, search: location.search, open: TG.events.isCardOpen('ev79_32'),
      detailHidden: c ? c.querySelector('.ev-card-detail').hidden : null,
      boxTxt: box ? box.textContent.replace(/\s+/g, ' ').trim() : '', type: badge ? badge.textContent.replace(/\s+/g, ' ').trim() : '',
      share: !!document.getElementById('evShare_ev79_32'), pending: TG.app.pendingEvent, version: TG.VERSION
    };
  });
  check(dl1.tab === 'fellowship' && dl1.ft === 'events' && dl1.open === true && dl1.detailHidden === false, tag + ' ?event=ev79_32 딥링크(캐시 없이 진입) → 로드 후 일정 탭 이동 + 해당 일정 카드 자동 열림');
  check(dl1.boxTxt.indexOf('32구역 구역모임') >= 0 && dl1.boxTxt.indexOf('최성영') >= 0 && dl1.type === '교회' && dl1.share === true, tag + ' 딥링크로 연 일정카드 — 구역 부서원 이름 · 교회 태그 · 공유 버튼');
  check(dl1.search === '' && dl1.pending === '', tag + ' ?event 딥링크 처리 후 쿼리 정리(location.search 빈 값) · pending 해제');
  await overflow('?event 딥링크로 연 일정카드');

  /* 없는 일정 */
  await page.goto(base + '?event=ev79_nope', { waitUntil: 'domcontentloaded', timeout: 15000 });
  await page.waitForSelector('#appShell', { visible: true, timeout: 10000 });
  await wait(() => { const t = document.getElementById('toastRoot'); return t && t.textContent.indexOf('일정을 찾을 수 없습니다') >= 0; }, 10000);
  await sleep(300);
  const dl2 = await page.evaluate(() => ({ tab: TG.ui.tab, ft: TG.ui.fellowshipType, search: location.search, cards: document.querySelectorAll('#evList .ev-card').length, toast: document.getElementById('toastRoot').textContent }));
  check(dl2.tab === 'fellowship' && dl2.ft === 'events' && dl2.cards > 0 && dl2.search === '', tag + ' 없는 일정 딥링크(?event=ev79_nope) → 카드 없이 일정 화면 표시 · 쿼리 정리');
  check(dl2.toast.indexOf('일정을 찾을 수 없습니다') >= 0, tag + ' 없는 일정 딥링크 → 안내 토스트 («일정을 찾을 수 없습니다…»)');

  /* 숨김 구역(13구역) 일정 */
  await page.evaluate(() => { const t = document.getElementById('toastRoot'); if (t) t.innerHTML = ''; });
  await page.goto(base + '?event=ev79_13', { waitUntil: 'domcontentloaded', timeout: 15000 });
  await page.waitForSelector('#appShell', { visible: true, timeout: 10000 });
  await wait(() => { const t = document.getElementById('toastRoot'); return t && t.textContent.indexOf('우리 부서원이 속하지 않은 구역') >= 0; }, 10000);
  await sleep(300);
  const dl3 = await page.evaluate(() => ({ tab: TG.ui.tab, ft: TG.ui.fellowshipType, search: location.search, has13: !!document.getElementById('ev-card-ev79_13'), open13: !!TG.events.isCardOpen('ev79_13'), toast: document.getElementById('toastRoot').textContent, cards: Array.from(document.querySelectorAll('#evList .ev-card')).map(c => c.getAttribute('data-id')) }));
  check(dl3.tab === 'fellowship' && dl3.ft === 'events' && dl3.search === '' && !dl3.has13 && !dl3.open13 && dl3.cards.indexOf('ev79_32') >= 0, tag + ' 숨김 구역(13구역) 딥링크 → 카드 열지 않고 정상 일정 화면 · 쿼리 정리');
  check(dl3.toast.indexOf('우리 부서원이 속하지 않은 구역') >= 0, tag + ' 숨김 구역 딥링크 → 안내 토스트 («우리 부서원이 속하지 않은 구역…»)');

  /* ---------- 10) 360px 가로 넘침 점검 ---------- */
  await page.setViewport({ width: 360, height: 800, deviceScaleFactor: 2 });
  await page.evaluate(() => { TG.app.go('fellowship'); });
  await sleep(300);
  await page.evaluate(() => TG.events.goToCard('ev79_32'));
  await sleep(400);
  const ov360ev = await page.evaluate(() => ({ sw: document.documentElement.scrollWidth, iw: window.innerWidth, bw: document.body.scrollWidth, open: TG.events.isCardOpen('ev79_32') }));
  check(ov360ev.sw <= ov360ev.iw + 1 && ov360ev.bw <= ov360ev.iw + 1 && ov360ev.open, '360 일정카드(구역 부서원·공유) 가로 넘침 없음 (' + ov360ev.sw + ' ≤ ' + ov360ev.iw + ')');
  await page.evaluate(() => TG.attendance.openMembers());
  await page.waitForSelector('#memberDistrictFilter', { timeout: 5000 });
  await sleep(250);
  const ov360mem = await page.evaluate(() => ({ sw: document.documentElement.scrollWidth, iw: window.innerWidth, bw: document.body.scrollWidth }));
  check(ov360mem.sw <= ov360mem.iw + 1 && ov360mem.bw <= ov360mem.iw + 1, '360 부서원 관리(구역 필터·배지) 가로 넘침 없음 (' + ov360mem.sw + ' ≤ ' + ov360mem.iw + ')');
  await page.evaluate(() => { TG.attendance.openMemberInfo('m_d1_01'); });
  await page.waitForSelector('#memberDetailModal', { timeout: 5000 });
  await sleep(250);
  const ov360det = await page.evaluate(() => ({ sw: document.documentElement.scrollWidth, iw: window.innerWidth, bw: document.body.scrollWidth }));
  check(ov360det.sw <= ov360det.iw + 1 && ov360det.bw <= ov360det.iw + 1, '360 부서원 정보(구역·구역모임 일정) 가로 넘침 없음 (' + ov360det.sw + ' ≤ ' + ov360det.iw + ')');
  await page.evaluate(() => TG.closeModal());
  await page.setViewport({ width: w, height: h, deviceScaleFactor: 2 });

  /* ---------- 11) 콘솔 에러 0 · 정리 ---------- */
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
  console.log('\n=== 1225-79 구역 연동·일정카드 공유 브라우저 검증: ' + passed + ' 통과, ' + failed + ' 실패 · 콘솔에러 ' + results.errors.length + ' · 스크린샷 ' + results.shots.length + '장 ===');
  process.exit(failed || results.errors.length ? 1 : 0);
})().catch((e) => { console.error('브라우저 테스트 예외:', e); fs.writeFileSync(REPORT, JSON.stringify(Object.assign({ error: String((e && e.stack) || e) }, results), null, 2)); process.exit(1); });
