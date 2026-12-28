// 1225-67 브라우저 검증 — 동행부(TOGETHER): 일정 「교제 내용」 ↔ 부서교제록 「교제 내용」 양방향 연동 복원 · 달력 등 화면 미노출 · 월간 부서교제 아랫줄 들여쓰기
//  viewport: 390×844
//  - 일정 폼: 라벨 「교제 내용」 · placeholder 부서교제록 교제 내용과 양방향 연동 (달력에는 표시되지 않음) · 부서교제일 때만 표시 · 스크린샷 content_event_1225_67_390.png
//  - 일정 폼에서 교제 내용 저장 → 연결 부서교제록 body 평탄 PATCH(rec_m67_d1/body) 동기화
//  - 달력 화면: 교제 내용(ev.fellowshipNote) 미노출 · 「부서교제 (추가글)」만 표시 · 스크린샷 content_calendar_1225_67_390.png
//  - 부서교제록 포스터: #fpMethod 제거 · 교제 내용(#fpContent) ↔ 일정 fellowshipNote 평탄 PATCH · 스크린샷 content_poster_1225_67_390.png
//  - 월간교제록: 부서교제 줄 제목 아래 2칸 들여쓰기(단일 줄/여러 줄/빈 값) · 스크린샷 content_monthly_1225_67_390.png
//  - 가로 넘침 0 · 콘솔 에러 0
// usage: node test/browser_1225_67.js
const fs = require('fs');
const path = require('path');
const http = require('http');
const puppeteer = require('/workspace/uilab/node_modules/puppeteer');

const ROOT = path.join(__dirname, '..');
const OUT = path.join(__dirname, 'shots');
const REPORT = path.join(__dirname, 'content_link_1225_67_report.json');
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
  const writesNow = () => page.evaluate(() => JSON.parse(JSON.stringify(window.__writes)));
  const resetWrites = () => page.evaluate(() => { window.__writes.length = 0; });

  console.log('\n=== ' + tag + 'px ===');
  await page.goto(base, { waitUntil: 'domcontentloaded', timeout: 15000 });
  await page.waitForSelector('.gate-card', { timeout: 8000 });
  await sleep(200);

  /* ---------- 0) 오너 가입 + 데이터 ---------- */
  await page.click('.gate-tab:nth-child(2)'); await sleep(150);
  await setVal('#signupId', 'choe'); await setVal('#signupName', '최성영'); await setVal('#signupPw', '1234'); await setVal('#signupPw2', '1234');
  await page.click('#btnSignup');
  await page.waitForSelector('#appShell', { visible: true, timeout: 10000 });
  await wait(() => window.TG && TG.app && TG.auth && TG.auth.me && TG.auth.me() && TG.auth.me().id === 'choe', null, 8000);
  await sleep(350);
  await page.evaluate(async () => {
    const me = TG.auth.me();
    const set = (p, v) => TG.db.set(p, v);
    await set('together_events/_types', [
      { id: 'church', name: '교회', color: '#2563eb', bg: '#dbeafe' },
      { id: 'youth', name: '청년회', color: '#16a34a', bg: '#dcfce7' },
      { id: 'together', name: '동행부', color: '#7c3aed', bg: '#ede9fe' },
      { id: 'nation', name: '전국', color: '#d97706', bg: '#fef3c7' }
    ]);
    await set('together_meta/officer_types', [
      { id: 'dept_off', name: '동행부 임원교제', color: '#2563eb' },
      { id: 'all_off', name: '청년전체 임원교제', color: '#059669' },
      { id: 'head_off', name: '부서장 임원교제', color: '#7c3aed' }
    ]);
    const evBase = { typeId: 'together', end: '', time: '', note: '', checklist: [], author: '최성영', authorKey: me.key, createdAt: 700 };
    /* 교제록과 연결된 부서교제 일정 3건 — 교제 내용(fellowshipNote)은 단일 줄 · 여러 줄 · 빈 값 */
    await set('together_events/ev_m67_d1', Object.assign({}, evBase, { title: '부서교제 (3월 모임)', start: '2027-03-06', place: '청년부실', fellowshipKind: 'dept', fellowshipNote: '지난 달 나눈 교제 내용', fellowshipId: 'rec_m67_d1', createdAt: 711 }));
    await set('together_events/ev_m67_d2', Object.assign({}, evBase, { title: '부서교제 (4월 봄나들이)', start: '2027-04-17', place: '공원', fellowshipKind: 'dept', fellowshipNote: '첫 줄 나눔\n둘째 줄 나눔', fellowshipId: 'rec_m67_d2', createdAt: 712 }));
    await set('together_events/ev_m67_d3', Object.assign({}, evBase, { title: '부서교제 (5월 소풍)', start: '2027-05-08', place: '공원', fellowshipKind: 'dept', fellowshipNote: '   ', fellowshipId: 'rec_m67_d3', createdAt: 713 }));
    /* 홈 다가오는 일정 확인용 — 오늘+3일 부서교제 일정 (교제 내용 감사 나눔) */
    await set('together_events/ev_m67_home', Object.assign({}, evBase, { title: '부서교제 (연말 모임)', start: TG.addDays(TG.today(), 3), place: '청년부실', fellowshipKind: 'dept', fellowshipNote: '감사 나눔', createdAt: 714 }));
    await set('together_fellowship/rec_m67_d1', { type: 'dept', date: '2027-03-06', title: '부서교제 (3월 모임)', place: '청년부실', body: '2027년 3월 6일 (토) 부서교제 (3월 모임)\n지난 달 나눈 교제 내용', people: ['최성영b'], photos: [], author: '최성영', authorKey: me.key, createdAt: 721, eventId: 'ev_m67_d1' });
    await set('together_fellowship/rec_m67_d2', { type: 'dept', date: '2027-04-17', title: '부서교제 (4월 봄나들이)', place: '공원', body: '2027년 4월 17일 (토) 부서교제 (4월 봄나들이)\n첫 줄 나눔\n둘째 줄 나눔', people: [], photos: [], author: '최성영', authorKey: me.key, createdAt: 722, eventId: 'ev_m67_d2' });
    await set('together_fellowship/rec_m67_d3', { type: 'dept', date: '2027-05-08', title: '부서교제 (5월 소풍)', place: '공원', body: '2027년 5월 8일 (토) 부서교제 (5월 소풍)', people: [], photos: [], author: '최성영', authorKey: me.key, createdAt: 723, eventId: 'ev_m67_d3' });
  });
  await sleep(700);

  /* ---------- 1) 일정 폼 — 「교제 내용」 라벨 복원 · 달력 미표시 안내 · 부서교제일 때만 표시 ---------- */
  await page.evaluate(() => { TG.app.go('fellowship'); });
  await sleep(300);
  await page.evaluate(() => { TG.fellowship.setType('events'); });
  await sleep(300);
  await page.evaluate(() => { TG.events.openForm('ev_m67_d1'); });
  await page.waitForSelector('#evFormModal', { visible: true, timeout: 6000 });
  await sleep(350);
  const evForm = await page.evaluate(() => {
    const wrap = document.getElementById('evFellowshipNoteWrap');
    const ta = document.getElementById('evFellowshipNote');
    const lab = document.querySelector('label[for="evFellowshipNote"]');
    const hint = wrap ? wrap.querySelector('.ev-fnote-hint') : null;
    return {
      label: lab ? lab.textContent.replace(/\s+/g, ' ').trim() : '',
      placeholder: ta ? ta.getAttribute('placeholder') : '',
      value: ta ? ta.value : '',
      wrapShown: !!wrap && wrap.style.display !== 'none',
      hintText: hint ? hint.textContent.replace(/\s+/g, ' ').trim() : '',
      hasMethodField: !!document.getElementById('fpMethod'),
      activeKind: document.querySelector('#evPrefixSeg .seg-btn.active') ? document.querySelector('#evPrefixSeg .seg-btn.active').getAttribute('data-pkind') : ''
    };
  });
  results['event_form_' + tag] = evForm;
  check(evForm.label.indexOf('교제 내용') >= 0 && evForm.label.indexOf('교제 방식') < 0, tag + ' 일정 폼 라벨 — 「교제 내용」 (교제 방식 아님) «' + evForm.label + '»');
  check(evForm.label.indexOf('부서교제록과 양방향 연동') >= 0 && evForm.label.indexOf('달력엔 표시 안 됨') >= 0, tag + ' 일정 폼 라벨 안내 — 부서교제록과 양방향 연동 · 달력엔 표시 안 됨');
  check(evForm.placeholder === '부서교제록 교제 내용과 양방향 연동 (달력에는 표시되지 않음)', tag + ' 일정 폼 placeholder — «' + evForm.placeholder + '»');
  check(evForm.activeKind === 'dept' && evForm.wrapShown && evForm.value === '지난 달 나눈 교제 내용', tag + ' 일정 수정 — 부서교제 칩 · 교제 내용 칸 표시 · 값 「지난 달 나눈 교제 내용」');
  check(evForm.hintText.indexOf('부서교제록 「교제 내용」') >= 0 && evForm.hintText.indexOf('달력') >= 0, tag + ' 일정 폼 안내 — 부서교제록 교제 내용 양방향 · 달력 미표시');
  await overflow('일정 폼(교제 내용)');
  await shot('content_event_1225_67_390.png');
  /* 칩 전환 — 부서교제일 때만 표시 */
  await page.evaluate(() => { TG.events.setPrefix('officer'); }); await sleep(120);
  const offHide = await page.evaluate(() => document.getElementById('evFellowshipNoteWrap').style.display);
  await page.evaluate(() => { TG.events.setPrefix('dept'); }); await sleep(120);
  const deptShow = await page.evaluate(() => document.getElementById('evFellowshipNoteWrap').style.display);
  check(offHide === 'none' && deptShow !== 'none', tag + ' 교제 내용 칸 — 임원교제 숨김 / 부서교제 표시');

  /* ---------- 2) 일정 폼에서 교제 내용 변경 저장 → 연결 부서교제록 body 평탄 PATCH 동기화 ---------- */
  await setVal('#evFellowshipNote', '일정에서 고친 교제 내용'); await sleep(150);
  await resetWrites();
  await click('#evFormSaveBtn');
  await page.waitForFunction(() => !document.getElementById('evFormModal'), { timeout: 8000 });
  await sleep(500);
  const afterEvSave = await page.evaluate(() => ({
    evNote: (TG.data.together_events.ev_m67_d1 || {}).fellowshipNote || '',
    recBody: (TG.data.together_fellowship.rec_m67_d1 || {}).body || '',
    disp: TG.events.displayTitle(Object.assign({ id: 'ev_m67_d1' }, TG.data.together_events.ev_m67_d1))
  }));
  const wEvSave = await writesNow();
  results['after_event_save_' + tag] = { afterEvSave, writes: wEvSave.map((x) => ({ m: x.m, p: x.p, keys: x.body ? Object.keys(x.body) : [] })) };
  check(afterEvSave.evNote === '일정에서 고친 교제 내용', tag + ' 일정 폼 교제 내용 저장 → fellowshipNote 「일정에서 고친 교제 내용」');
  check(afterEvSave.recBody === '2027년 3월 6일 (토) 부서교제 (3월 모임)\n일정에서 고친 교제 내용', tag + ' 일정 교제 내용 변경 → 연결 부서교제록 body 자동 동기화');
  check(wEvSave.some((x) => x.p === 'together_fellowship' && x.body && Object.prototype.hasOwnProperty.call(x.body, 'rec_m67_d1/body')), tag + ' 일정→교제록 동기화 PATCH — 평탄 키 rec_m67_d1/body 포함');
  check(wEvSave.filter((x) => x.m === 'PATCH' && x.p === 'together_fellowship').every((x) => Object.keys(x.body).every((k) => k.indexOf('/') > 0)), tag + ' 교제록 동기화 PATCH 전부 평탄 multi-path 키(id/field)');
  check(wEvSave.some((x) => x.p === 'together_events/ev_m67_d1' && x.body && x.body.fellowshipNote === '일정에서 고친 교제 내용'), tag + ' 일정 수정 PATCH — together_events/ev_m67_d1 · fellowshipNote 저장');
  check(afterEvSave.disp === '부서교제 (3월 모임)', tag + ' 일정 표시 제목 — 「부서교제 (3월 모임)」만 (교제 내용 미노출)');

  /* ---------- 3) 달력 화면 — 교제 내용 미노출 · 「부서교제 (추가글)」만 표시 ---------- */
  await page.evaluate(() => { TG.events.state.cal = true; TG.events.state.ym = '2027-03'; TG.events.refreshList(); });
  await sleep(450);
  const cal = await page.evaluate(() => {
    const bar = document.querySelector('.ev-cal-bar[data-eid="ev_m67_d1"]');
    const root = document.getElementById('app');
    return {
      chip: bar ? bar.textContent.trim() : '',
      title: bar ? (bar.getAttribute('title') || '') : '',
      calText: root ? root.textContent.replace(/\s+/g, ' ').trim() : ''
    };
  });
  results['calendar_' + tag] = cal;
  check(cal.chip === '부서교제 (3월 모임)', tag + ' 달력 칸 칩 — 「부서교제 (3월 모임)」만 (' + cal.chip + ')');
  check(cal.calText.indexOf('일정에서 고친 교제 내용') < 0 && cal.calText.indexOf('지난 달 나눈 교제 내용') < 0, tag + ' 달력 화면 전체에 교제 내용(ev.fellowshipNote) 미노출');
  check(cal.title.indexOf('부서교제 (3월 모임)') >= 0 && cal.title.indexOf('교제 내용') < 0, tag + ' 달력 칩 title 속성도 제목만 (' + cal.title + ')');
  await overflow('달력 화면');
  await shot('content_calendar_1225_67_390.png');

  /* 일정 카드(목록) — 제목만 */
  await page.evaluate(() => { TG.events.state.cal = false; TG.events.state.q = '3월 모임'; TG.events.refreshList(); });
  await sleep(350);
  const cardT = await page.evaluate(() => { const c = document.querySelector('.ev-card[data-id="ev_m67_d1"] .ev-card-title'); const all = document.getElementById('app') ? document.getElementById('app').textContent : ''; return { t: c ? c.textContent.trim() : '', hasNote: all.indexOf('일정에서 고친 교제 내용') >= 0 }; });
  check(cardT.t === '부서교제 (3월 모임)' && !cardT.hasNote, tag + ' 일정 카드 제목 — 「부서교제 (3월 모임)」만 · 교제 내용 미노출 (' + cardT.t + ')');
  await page.evaluate(() => { TG.events.setQuery(''); });
  await sleep(200);

  /* 날짜 상세 팝업 — 제목만 */
  await page.evaluate(() => { TG.events.openDay('2027-03-06'); });
  await sleep(300);
  const dayT = await page.evaluate(() => { const t = document.querySelector('.ev-day-item[data-eid="ev_m67_d1"] .ev-day-title'); const box = document.getElementById('daySheet') || document.body; return { t: t ? t.textContent.trim() : '', hasNote: box.textContent.indexOf('일정에서 고친 교제 내용') >= 0 }; });
  check(dayT.t === '부서교제 (3월 모임)' && !dayT.hasNote, tag + ' 날짜 상세 팝업 — 「부서교제 (3월 모임)」만 · 교제 내용 미노출 (' + dayT.t + ')');
  await page.evaluate(() => { TG.events.closeDay(); });
  await sleep(250);

  /* ---------- 4) 부서교제록 포스터 — #fpMethod 제거 · 교제 내용 연동 ---------- */
  await page.evaluate(() => { TG.fellowship.setType('dept'); });
  await sleep(300);
  await page.evaluate(() => { TG.fellowship.openForm('dept', 'rec_m67_d1'); });
  await page.waitForSelector('.fp-ov', { timeout: 6000 });
  await sleep(400);
  const poster = await page.evaluate(() => {
    const c = document.getElementById('fpContent');
    return {
      hasMethod: !!document.getElementById('fpMethod'),
      hasMethodPv: !!document.getElementById('fpPMethod'),
      text: document.querySelector('.fp-ov') ? document.querySelector('.fp-ov').textContent.indexOf('교제 방식') : -1,
      content: c ? c.value : null,
      firstLine: c ? String(c.value || '').split('\n')[0] : ''
    };
  });
  results['poster_' + tag] = poster;
  check(!poster.hasMethod && !poster.hasMethodPv, tag + ' 부서교제록 포스터 — 별도 「교제 방식」 입력칸(#fpMethod)·미리보기 없음');
  check(poster.text < 0, tag + ' 포스터 화면에 「교제 방식」 문구 없음');
  check(poster.content === '2027년 3월 6일 (토) 부서교제 (3월 모임)\n일정에서 고친 교제 내용', tag + ' 포스터 「교제 내용」칸 = 일정과 동기화된 body');
  check(poster.firstLine === '2027년 3월 6일 (토) 부서교제 (3월 모임)', tag + ' 포스터 교제 내용 첫 줄 — 연결 일정 제목(추가글 괄호 포함) 그대로 «' + poster.firstLine + '»');
  await page.$eval('#fpContent', (el) => el.scrollIntoView({ block: 'center' }));
  await sleep(250);
  await overflow('부서교제록 포스터(교제 내용)');
  await shot('content_poster_1225_67_390.png');

  /* ---------- 5) 포스터에서 교제 내용 변경 저장 → 일정 fellowshipNote 평탄 PATCH 동기화 ---------- */
  await setVal('#fpContent', '2027년 3월 6일 (토) 부서교제 (3월 모임)\n포스터에서 고친 교제 내용'); await sleep(200);
  await resetWrites();
  await click('#fpDbSave');
  await wait(() => !document.querySelector('.fp-ov'), null, 8000);
  await sleep(500);
  const afterPoster = await page.evaluate(() => ({
    evNote: (TG.data.together_events.ev_m67_d1 || {}).fellowshipNote || '',
    recBody: (TG.data.together_fellowship.rec_m67_d1 || {}).body || ''
  }));
  const wPoster = await writesNow();
  const evP67 = wPoster.filter((x) => x.p === 'together_events');
  results['after_poster_save_' + tag] = { afterPoster, writes: wPoster.map((x) => ({ m: x.m, p: x.p, keys: x.body ? Object.keys(x.body) : [] })) };
  check(afterPoster.recBody === '2027년 3월 6일 (토) 부서교제 (3월 모임)\n포스터에서 고친 교제 내용', tag + ' 포스터 교제 내용 저장 → 부서교제록 body 반영');
  check(afterPoster.evNote === '포스터에서 고친 교제 내용', tag + ' 포스터 교제 내용 저장 → 연결 일정 fellowshipNote 자동 동기화');
  check(evP67.length === 1 && JSON.stringify(Object.keys(evP67[0].body || {})) === JSON.stringify(['ev_m67_d1/fellowshipNote']), tag + ' together_events PATCH = 평탄 키 ev_m67_d1/fellowshipNote 만 (' + JSON.stringify(evP67.map((x) => Object.keys(x.body || {}))) + ')');
  check(wPoster.filter((x) => x.m === 'PATCH').every((x) => Object.keys(x.body).every((k) => k.indexOf('/') > 0)), tag + ' 포스터 저장 PATCH 전부 평탄 multi-path 키(id/field)');

  /* ---------- 6) 월간교제록 — 부서교제 줄: 제목 줄 + 교제 내용 아랫줄 2칸 들여쓰기 (단일 줄 / 여러 줄 / 빈 값) ---------- */
  await page.evaluate(() => { TG.fellowship.setType('monthly'); TG.fellowship.setMonthlyYm('2027-03'); });
  await page.waitForSelector('#fmCurDept', { timeout: 6000 });
  await sleep(400);
  const fm3 = await page.evaluate(() => {
    const el = document.getElementById('fmCurDept');
    return { dept: el ? el.value : '', ph: el ? el.getAttribute('placeholder') : '' };
  });
  results['monthly_03_' + tag] = fm3;
  check(fm3.dept.indexOf('- 3/6 (토) 부서교제 (3월 모임)\n  포스터에서 고친 교제 내용') >= 0, tag + ' 월간교제록 3월 「1) 부서교제 내용」 — 제목 줄 + 아랫줄 2칸 들여쓰기 교제 내용 (' + JSON.stringify(fm3.dept) + ')');
  check(fm3.dept.indexOf('(포스터에서 고친 교제 내용)') < 0, tag + ' 월간교제록 3월 — 제목 줄에 교제 내용 괄호 없음');
  check(fm3.ph.indexOf('달력 일정에서 자동으로 채워집니다') >= 0, tag + ' 월간교제록 placeholder 안내 («' + fm3.ph + '»)');
  await overflow('월간교제록');
  await shot('content_monthly_1225_67_390.png');

  await page.evaluate(() => { TG.fellowship.setMonthlyYm('2027-04'); });
  await sleep(400);
  const fm4 = await page.evaluate(() => (document.getElementById('fmCurDept') ? document.getElementById('fmCurDept').value : ''));
  results['monthly_04_' + tag] = fm4;
  check(fm4.indexOf('- 4/17 (토) 부서교제 (4월 봄나들이)\n  첫 줄 나눔\n  둘째 줄 나눔') >= 0, tag + ' 월간교제록 4월 — 여러 줄 교제 내용 모든 줄마다 앞칸 2칸 들여쓰기 (' + JSON.stringify(fm4) + ')');

  await page.evaluate(() => { TG.fellowship.setMonthlyYm('2027-05'); });
  await sleep(400);
  const fm5 = await page.evaluate(() => (document.getElementById('fmCurDept') ? document.getElementById('fmCurDept').value : ''));
  results['monthly_05_' + tag] = fm5;
  check(fm5.indexOf('- 5/8 (토) 부서교제 (5월 소풍)') >= 0 && fm5.indexOf('5월 소풍)\n') < 0, tag + ' 월간교제록 5월 — 교제 내용 빈 값이면 제목 한 줄만 (' + JSON.stringify(fm5) + ')');

  /* ---------- 7) 홈 다가오는 일정 — 교제 내용 미노출 ---------- */
  await page.evaluate(() => { TG.fellowship.setMonthlyYm('2027-03'); TG.app.go('home'); });
  await sleep(500);
  const home = await page.evaluate(() => {
    const list = document.getElementById('homeUpList');
    const titles = Array.from(document.querySelectorAll('#homeUpList .up-title')).map((x) => x.textContent.trim());
    return { titles, text: list ? list.textContent.replace(/\s+/g, ' ').trim() : '' };
  });
  results['home_' + tag] = home;
  check(home.titles.some((t) => t.indexOf('부서교제 (연말 모임)') >= 0), tag + ' 홈 다가오는 일정 — 「부서교제 (연말 모임)」 표시 (' + home.titles.join(' / ') + ')');
  check(home.text.indexOf('감사 나눔') < 0, tag + ' 홈 다가오는 일정 — 교제 내용(감사 나눔) 미노출');

  /* ---------- 8) 버전 · 콘솔 에러 ---------- */
  const ver = await page.evaluate(() => TG.VERSION);
  check(ver === '1225-67', tag + ' 앱 버전 1225-67 (' + ver + ')');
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
  console.log('\n=== 1225-67 일정 교제 내용 양방향 연동·달력 미노출·월간 부서교제 아랫줄 들여쓰기 브라우저 검증: ' + passed + ' 통과, ' + failed + ' 실패 · 콘솔에러 ' + results.errors.length + ' · 스크린샷 ' + results.shots.length + '장 ===');
  process.exit(failed || results.errors.length ? 1 : 0);
})().catch((e) => { console.error('브라우저 테스트 예외:', e); fs.writeFileSync(REPORT, JSON.stringify(Object.assign({ error: String((e && e.stack) || e) }, results), null, 2)); process.exit(1); });
