// 1225-88 브라우저 검증 — 동행부(TOGETHER): 부서교제록 → 일정카드 이동 확인 팝업 · 교제내용 양방향 연동 · 자동 날짜·제목 줄 제거
//  viewport: 390×844 · 360×640 · 로컬 mock DB만 사용(Firebase 실제 DB 쓰기 0)
//  - 부서교제록 카드 📅 일정 연동 배지 / 📅 일정 보기 → 확인 팝업(제목·날짜·취소/이동) → 취소 시 화면 유지, 이동 시 일정 카드로
//  - 포스터 교제 내용 = 일정 교제내용 원문 그대로(자동 날짜·제목 첫 줄 없음, ↻ 날짜·제목 넣기 버튼 없음)
//  - 부서교제록 저장 → 연결 일정 ev/id/fellowshipNote 만 평탄 PATCH (다른 필드 불변)
//  - 일정 교제내용 저장 → 연결 교제록 id/body 만(제목·날짜 등 기존 동기화 외 추가 필드 없음) 평탄 PATCH · people/photos 보존
//  - 콘솔 에러 0 · 390/360 가로 넘침 0 · 앱 버전 1225-88
//  - 스크린샷: fellowship_event_confirm_1225_88_390.png · fellowship_body_sync_1225_88_390.png
// usage: node test/browser_1225_88.js
const fs = require('fs');
const path = require('path');
const http = require('http');
const puppeteer = require('/workspace/uilab/node_modules/puppeteer');

const ROOT = path.join(__dirname, '..');
const OUT = path.join(__dirname, 'shots');
const REPORT = path.join(__dirname, 'fellowship_sync_1225_88_report.json');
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

const results = { checks: [], errors: [], shots: [], viewports: {} };
function check(ok, msg) { results.checks.push({ ok: !!ok, msg }); console.log('  ' + (ok ? '✓' : '✗') + ' ' + msg); }

async function runViewport(browser, base, w, h, tag, doShots) {
  const page = await browser.newPage();
  const errs = [];
  page.on('console', (m) => { if (m.type() === 'error') errs.push('console: ' + m.text().slice(0, 300)); });
  page.on('pageerror', (e) => errs.push('pageerror: ' + String((e && e.message) || e).slice(0, 300)));
  await page.setViewport({ width: w, height: h, deviceScaleFactor: 2 });
  await page.evaluateOnNewDocument(stubPage);
  await page.setRequestInterception(true);
  page.on('request', (req) => { const u = req.url(); if (/^http:\/\/127\.0\.0\.1/.test(u) || /^data:/.test(u) || /^blob:/.test(u)) req.continue().catch(() => {}); else req.abort().catch(() => {}); });

  const clearToast = async () => { try { await page.evaluate(() => { const t = document.getElementById('toastRoot'); if (t) t.innerHTML = ''; }); } catch (e) {} };
  const shot = async (name) => {
    try { await clearToast(); await sleep(260); } catch (e) {}
    const file = path.join(OUT, name);
    await page.screenshot({ path: file }); results.shots.push(path.relative(ROOT, file)); console.log('  📸 ' + name);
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

  console.log('\n=== ' + tag + 'px (' + w + '×' + h + ') ===');
  await page.goto(base, { waitUntil: 'domcontentloaded', timeout: 15000 });
  await page.waitForSelector('.gate-card', { timeout: 8000 });
  await sleep(200);

  /* ---------- 0) 오너 가입 + mock 데이터 ---------- */
  await page.click('.gate-tab:nth-child(2)'); await sleep(150);
  await setVal('#signupId', 'choe'); await setVal('#signupName', '최성영'); await setVal('#signupPw', '1234'); await setVal('#signupPw2', '1234');
  await page.click('#btnSignup');
  await page.waitForSelector('#appShell', { visible: true, timeout: 10000 });
  await wait(() => window.TG && TG.app && TG.auth && TG.auth.me && TG.auth.me() && TG.auth.me().id === 'choe', null, 8000);
  await sleep(350);
  const ver = await page.evaluate(() => TG.VERSION);
  check(ver === '1225-88', tag + ' 앱 버전 1225-88 (' + ver + ')');
  const seeded = await page.evaluate(async () => {
    const me = TG.auth.me();
    await TG.db.set('together_events', { _types: [{ id: 'church', name: '교회', color: '#2563eb', bg: '#dbeafe' }, { id: 'together', name: '동행부', color: '#7c3aed', bg: '#ede9fe' }] });
    await TG.db.set('together_fellowship', {});
    await TG.db.set('together_events/ev88_a', { title: '부서교제 (1월 모임)', typeId: 'together', start: '2027-01-10', end: '', time: '', place: '청년부실', note: '일정 메모 원본', fellowshipNote: '활활 나눔', fellowshipKind: 'dept', checklist: [{ text: '준비물', done: false }, { text: '기도', done: true }], author: '최성영', authorKey: me.key, createdAt: 8801, updatedAt: 8801 });
    await TG.db.set('together_events/ev88_new', { title: '부서교제 (3월 모임)', typeId: 'together', start: '2027-03-14', end: '', time: '', place: '본당', note: '', fellowshipNote: '3월 새 나눔\n둘째 줄', fellowshipKind: 'dept', checklist: [], author: '최성영', authorKey: me.key, createdAt: 8803 });
    await TG.db.set('together_fellowship/rec88_a', { type: 'dept', date: '2027-01-10', title: '부서교제 (1월 모임)', place: '청년부실', body: '활활 나눔', people: ['김형제b', '박자매s'], photos: ['data:image/jpeg;base64,KEEP88'], author: '최성영', authorKey: me.key, createdAt: 8810, eventId: 'ev88_a' });
    await new Promise(r => setTimeout(r, 120));
    return { key: me.key };
  });
  results.viewports[tag] = { authKey: seeded.key, steps: {} };
  await sleep(250);

  /* ---------- 1) 부서교제록 카드의 📅 일정 연동 배지 → 확인 팝업 ---------- */
  await page.click('.bnav-btn[data-tab="fellowship"]');
  await page.waitForSelector('.f-seg', { timeout: 6000 });
  await sleep(250);
  await page.click('.f-seg .seg-btn[data-ft="dept"]');
  await page.waitForSelector('.fcard[data-id="rec88_a"] .f-linked-badge', { visible: true, timeout: 6000 });
  await sleep(300);
  await page.click('.fcard[data-id="rec88_a"] .f-linked-badge');
  await page.waitForSelector('#fOpenEventGo', { visible: true, timeout: 5000 });
  await sleep(250);
  let pop = await page.evaluate(() => ({
    txt: (document.getElementById('modalRoot') || {}).textContent || '',
    title: (document.getElementById('fOpenEvTitle') || {}).textContent || '',
    date: (document.getElementById('fOpenEvDate') || {}).textContent || '',
    cancel: (document.getElementById('fOpenEventCancel') || {}).textContent || '',
    go: (document.getElementById('fOpenEventGo') || {}).textContent || '',
    tab: TG.ui.tab, ft: TG.ui.fellowshipType, opened: !!TG.events.open['ev88_a'],
    box: (function () { const b = document.querySelector('.modal-box'); if (!b) return null; const r = b.getBoundingClientRect(); return { w: Math.round(r.width), h: Math.round(r.height), top: Math.round(r.top), bottom: Math.round(r.bottom), vw: innerWidth, vh: innerHeight }; })()
  }));
  results.viewports[tag].steps.confirm = pop;
  check(pop.txt.indexOf('연결된 일정카드로 이동할까요?') >= 0, tag + ' 확인 팝업 문구 「연결된 일정카드로 이동할까요?」');
  check(pop.title === '부서교제 (1월 모임)' && pop.date.indexOf('2027년 1월 10일') >= 0, tag + ' 팝업에 연결 일정 제목·날짜 표시 (' + pop.title + ' · ' + pop.date + ')');
  check(pop.cancel === '취소' && pop.go === '이동', tag + ' 버튼 = 취소 / 이동');
  check(pop.tab === 'fellowship' && pop.ft === 'dept' && !pop.opened, tag + ' 팝업 전에는 이동 안 함(부서교제록 화면 유지)');
  check(!!pop.box && pop.box.w <= pop.box.vw && pop.box.bottom <= pop.box.vh + 1 && pop.box.top >= -1, tag + ' 확인 팝업이 화면 안에 들어옴 (' + JSON.stringify(pop.box) + ')');
  await overflow('일정 이동 확인 팝업');
  if (doShots) await shot('fellowship_event_confirm_1225_88_390.png');

  /* ---------- 2) 취소 → 화면 유지 / 다시 열어 이동 → 일정 카드 ---------- */
  await page.click('#fOpenEventCancel'); await sleep(300);
  let afterCancel = await page.evaluate(() => ({ go: !!document.getElementById('fOpenEventGo'), tab: TG.ui.tab, ft: TG.ui.fellowshipType, opened: !!TG.events.open['ev88_a'], badge: !!document.querySelector('.fcard[data-id="rec88_a"] .f-linked-badge') }));
  check(!afterCancel.go && afterCancel.tab === 'fellowship' && afterCancel.ft === 'dept' && !afterCancel.opened && afterCancel.badge, tag + ' 취소 → 팝업 닫힘 · 부서교제록 화면 그대로');
  /* 카드 펼쳐 📅 일정 보기 버튼도 같은 확인 팝업 */
  await page.click('.fcard[data-id="rec88_a"] .fcard-sum'); await sleep(300);
  await page.waitForSelector('#fEventBtn_rec88_a', { visible: true, timeout: 5000 });
  await page.click('#fEventBtn_rec88_a');
  await page.waitForSelector('#fOpenEventGo', { visible: true, timeout: 5000 });
  await sleep(200);
  check(await page.evaluate(() => (document.getElementById('fOpenEvTitle') || {}).textContent === '부서교제 (1월 모임)'), tag + ' 📅 일정 보기 버튼도 같은 확인 팝업');
  await page.click('#fOpenEventGo');
  await wait(() => TG.ui.fellowshipType === 'events', null, 5000);
  await sleep(500);
  let afterGo = await page.evaluate(() => ({ go: !!document.getElementById('fOpenEventGo'), tab: TG.ui.tab, ft: TG.ui.fellowshipType, opened: !!TG.events.open['ev88_a'], card: !!document.querySelector('.ev-card[data-id="ev88_a"]') }));
  results.viewports[tag].steps.go = afterGo;
  check(!afterGo.go && afterGo.tab === 'fellowship' && afterGo.ft === 'events' && afterGo.opened && afterGo.card, tag + ' 이동 → 확인 팝업 닫힘 · 일정 탭 · 해당 일정 카드 펼침');
  await overflow('일정 카드 이동 후');

  /* ---------- 3) 부서교제록 포스터 — 교제 내용 = 일정 교제내용 원문(자동 날짜·제목 줄 없음) ---------- */
  await page.click('.f-seg .seg-btn[data-ft="dept"]'); await sleep(350);
  await page.waitForSelector('.fcard[data-id="rec88_a"] .fcard-sum', { visible: true, timeout: 5000 });
  const collapsed = await page.evaluate(() => !document.querySelector('.fcard[data-id="rec88_a"]').classList.contains('open'));
  if (collapsed) { await page.click('.fcard[data-id="rec88_a"] .fcard-sum'); await sleep(300); }
  await page.waitForSelector('#fEditDept_rec88_a', { visible: true, timeout: 5000 });
  await page.click('#fEditDept_rec88_a');
  await page.waitForSelector('.fp-ov #fpContent', { visible: true, timeout: 8000 });
  await sleep(500);
  const poster = await page.evaluate(() => {
    const c = document.getElementById('fpContent');
    const hint = document.getElementById('fpContentHint');
    const pv = document.getElementById('fpPContentText');
    return {
      content: c ? c.value : null,
      autoBtn: !!document.getElementById('fpContentAutoBtn'),
      hint: hint ? hint.textContent : '',
      pv: pv ? pv.textContent : '',
      evNote: ((TG.data.together_events || {}).ev88_a || {}).fellowshipNote
    };
  });
  results.viewports[tag].steps.poster = poster;
  check(poster.content === poster.evNote && poster.content === '활활 나눔', tag + ' 포스터 교제 내용 = 일정 교제내용 원문 그대로 (' + JSON.stringify(poster.content) + ')');
  check(poster.content.indexOf('2027년') < 0 && poster.content.indexOf('부서교제 (1월 모임)') < 0, tag + ' 교제 내용 첫 줄에 자동 날짜·제목 없음');
  check(!poster.autoBtn, tag + ' ↻ 날짜·제목 넣기 버튼 없음');
  check(poster.hint.indexOf('양방향 연동') >= 0 && poster.pv.indexOf('활활 나눔') >= 0, tag + ' 안내 문구 양방향 연동 · 미리보기 교제 내용 반영');
  await overflow('부서교제록 포스터');

  /* 날짜·부서명을 바꿔도 교제 내용이 그대로인지 */
  await setVal('#fpDate', '2027-01-17');
  await setVal('#fpOrg', '청년부');
  await sleep(250);
  check(await page.evaluate(() => document.getElementById('fpContent').value === '활활 나눔'), tag + ' 날짜·부서명 변경에도 교제 내용 그대로(자동 줄 삽입 없음)');
  await setVal('#fpDate', '2027-01-10');
  await setVal('#fpOrg', '동행부');
  await sleep(200);
  if (doShots) {
    await page.evaluate(() => {
      const el = document.getElementById('fpContent'); const body = document.querySelector('.fp-body');
      if (el && body) { const top = el.getBoundingClientRect().top - body.getBoundingClientRect().top + body.scrollTop; body.scrollTop = Math.max(0, top - 150); }
    });
    await sleep(250);
    await shot('fellowship_body_sync_1225_88_390.png');
  }

  /* ---------- 4) 교제록 저장 → 일정 fellowshipNote 평탄 PATCH (다른 필드 불변) ---------- */
  const beforeEv88 = await page.evaluate(() => JSON.parse(JSON.stringify(TG.data.together_events.ev88_a)));
  await setVal('#fpContent', '포스터에서 고친 나눔');
  await page.evaluate(() => { window.__writes.length = 0; });
  await page.click('#fpDbSave');
  await wait(() => !document.querySelector('.fp-ov'), null, 8000);
  await sleep(450);
  const afterRec = await page.evaluate(() => {
    const ev = TG.data.together_events.ev88_a;
    const rec = TG.data.together_fellowship.rec88_a;
    const w = window.__writes.filter(x => x.m === 'PATCH');
    const evW = w.filter(x => x.p === 'together_events' && x.body && Object.keys(x.body).some(k => k.indexOf('ev88_a/') === 0));
    return {
      ev: JSON.parse(JSON.stringify(ev)), rec: JSON.parse(JSON.stringify(rec)),
      evPatchKeys: evW.map(x => Object.keys(x.body)),
      allFlat: w.every(x => Object.keys(x.body || {}).every(k => k.indexOf('/') > 0))
    };
  });
  results.viewports[tag].steps.recToEv = { evNote: afterRec.ev.fellowshipNote, recBody: afterRec.rec.body, evPatchKeys: afterRec.evPatchKeys };
  check(afterRec.rec.body === '포스터에서 고친 나눔' && afterRec.ev.fellowshipNote === '포스터에서 고친 나눔', tag + ' 교제록 저장 → body·일정 fellowshipNote 동일 값 (' + afterRec.ev.fellowshipNote + ')');
  check(afterRec.ev.title === beforeEv88.title && afterRec.ev.start === beforeEv88.start && afterRec.ev.place === beforeEv88.place && afterRec.ev.note === beforeEv88.note && JSON.stringify(afterRec.ev.checklist) === JSON.stringify(beforeEv88.checklist) && afterRec.ev.author === beforeEv88.author && afterRec.ev.createdAt === beforeEv88.createdAt && afterRec.ev.fellowshipKind === beforeEv88.fellowshipKind, tag + ' 교제록→일정 동기화는 fellowshipNote 만 — 제목·날짜·장소·메모·체크리스트·작성자 불변');
  check(afterRec.evPatchKeys.length === 1 && JSON.stringify(afterRec.evPatchKeys[0]) === JSON.stringify(['ev88_a/fellowshipNote']), tag + ' 교제록→일정 PATCH = 평탄 키 ev88_a/fellowshipNote 만 (' + JSON.stringify(afterRec.evPatchKeys) + ')');
  check(afterRec.allFlat, tag + ' 저장 PATCH 전부 평탄 multi-path 키(id/field)');
  check(JSON.stringify(afterRec.rec.people) === JSON.stringify(['김형제b', '박자매s']) && JSON.stringify(afterRec.rec.photos) === JSON.stringify(['data:image/jpeg;base64,KEEP88']) && afterRec.rec.title === '부서교제 (1월 모임)' && afterRec.rec.date === '2027-01-10', tag + ' 교제록 저장 시 참석자·사진·제목·날짜 보존');

  /* ---------- 5) 일정 교제내용 저장 → 교제록 body 평탄 PATCH (people·photos 보존) ---------- */
  await page.evaluate(() => { TG.events.openForm('ev88_a'); });
  await page.waitForSelector('#evFormSaveBtn', { visible: true, timeout: 5000 });
  await sleep(300);
  const evForm = await page.evaluate(() => ({ active: (document.querySelector('#evPrefixSeg .seg-btn.active') || {}).getAttribute('data-pkind'), note: (document.getElementById('evFellowshipNote') || {}).value }));
  check(evForm.active === 'dept' && evForm.note === '포스터에서 고친 나눔', tag + ' 일정 수정 폼 — 부서교제 칩 · 교제 내용 값 복원 (' + JSON.stringify(evForm) + ')');
  await setVal('#evFellowshipNote', '일정에서 고친 나눔');
  await page.evaluate(() => { window.__writes.length = 0; });
  await page.click('#evFormSaveBtn');
  await wait(() => !document.getElementById('evFormSaveBtn'), null, 8000);
  await sleep(500);
  const afterEv = await page.evaluate(() => {
    const ev = TG.data.together_events.ev88_a;
    const rec = TG.data.together_fellowship.rec88_a;
    const w = window.__writes.filter(x => x.m === 'PATCH' && x.p === 'together_fellowship');
    const bodyW = w.filter(x => x.body && Object.prototype.hasOwnProperty.call(x.body, 'rec88_a/body'));
    return {
      evNote: ev.fellowshipNote, rec: JSON.parse(JSON.stringify(rec)),
      bodyPatches: bodyW.length,
      allFlat: w.every(x => Object.keys(x.body || {}).every(k => k.indexOf('/') > 0))
    };
  });
  results.viewports[tag].steps.evToRec = { evNote: afterEv.evNote, recBody: afterEv.rec.body, bodyPatches: afterEv.bodyPatches };
  check(afterEv.evNote === '일정에서 고친 나눔' && afterEv.rec.body === '일정에서 고친 나눔', tag + ' 일정 교제내용 저장 → 연결 교제록 body 동일 값 동기화');
  check(afterEv.bodyPatches === 1 && afterEv.allFlat, tag + ' 일정→교제록 body PATCH 1회 · 전부 평탄 키 (' + afterEv.bodyPatches + ')');
  check(JSON.stringify(afterEv.rec.people) === JSON.stringify(['김형제b', '박자매s']) && JSON.stringify(afterEv.rec.photos) === JSON.stringify(['data:image/jpeg;base64,KEEP88']) && afterEv.rec.title === '부서교제 (1월 모임)' && afterEv.rec.date === '2027-01-10' && afterEv.rec.place === '청년부실' && afterEv.rec.eventId === 'ev88_a', tag + ' 일정→교제록 동기화 후 참석자·사진·제목·날짜·장소·연결 보존');

  /* ---------- 6) 일정에서 새 부서교제록 열기 — 교제 내용 원문·자동 날짜 줄 없음 ---------- */
  await page.evaluate(() => { TG.events.openFellowship('ev88_new'); });
  await page.waitForSelector('.fp-ov #fpContent', { visible: true, timeout: 6000 });
  await sleep(400);
  const newPoster = await page.evaluate(() => ({ content: document.getElementById('fpContent').value, autoBtn: !!document.getElementById('fpContentAutoBtn'), date: document.getElementById('fpDate').value }));
  check(newPoster.content === '3월 새 나눔\n둘째 줄', tag + ' 일정에서 새 부서교제록 열기 → 교제 내용 = 일정 교제내용 원문 그대로 (' + JSON.stringify(newPoster.content) + ')');
  check(!newPoster.autoBtn && newPoster.content.indexOf('2027년') < 0, tag + ' 새 교제록 앞줄에 자동 날짜·제목·추가 줄 없음');
  await overflow('새 부서교제록 포스터');
  await page.click('#fpClose'); await sleep(450);

  /* ---------- 7) mock DB만 사용 · 콘솔 에러 0 ---------- */
  const writes = await page.evaluate(() => window.__writes.map(x => x.m + ' ' + x.p));
  const net = await page.evaluate(() => window.__net.map(x => x.m + ' ' + x.p));
  check(writes.every(p => /^[A-Z]+ together_/.test(p)) && net.every(p => /^[A-Z]+ together_/.test(p)), tag + ' mock DB만 사용(together_*) · 운영 Firebase 차단 (' + writes.length + '건)');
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
  console.log('\n=== 1225-88 부서교제록 이동 확인·교제내용 연동 브라우저 검증: ' + passed + ' 통과, ' + failed + ' 실패 · 콘솔에러 ' + results.errors.length + ' · 스크린샷 ' + results.shots.length + '장 ===');
  process.exit(failed || results.errors.length ? 1 : 0);
})().catch((e) => { console.error('브라우저 테스트 예외:', e); fs.writeFileSync(REPORT, JSON.stringify(Object.assign({ error: String((e && e.stack) || e) }, results), null, 2)); process.exit(1); });
