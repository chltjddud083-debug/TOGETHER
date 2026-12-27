// 1225-66 브라우저 검증 — 동행부(TOGETHER): 일정 「교제 방식」 ↔ 부서교제록 「교제 방식」 연동 · 「교제 내용」 분리 · 월간교제록 괄호
//  viewport: 390×844
//  - 일정 폼: 라벨 「교제 방식」(교제내용 아님) · placeholder 예: 조별 나눔, 간증, 찬양교제 등 · 부서교제일 때만 표시 · 대표 스크린샷 method_event_1225_66_390.png
//  - 부서교제록 포스터: 「교제 방식」 칸 = 연결 일정 fellowshipNote(조별 나눔) · 배지 「포스터 상단 · 일정 연동」 · 교제 내용 칸 = 저장된 body · 대표 스크린샷 method_poster_1225_66_390.png
//  - 포스터에서 교제 방식 저장 → together_events PATCH = ev_m66_d1/fellowshipNote 평탄 키 1개만 · 교제록 body 그대로
//  - 포스터에서 교제 내용(body) 저장 → 교제록 body 만 바뀌고 일정 fellowshipNote 그대로 · together_events fellowshipNote PATCH 없음
//  - 일정 폼에서 교제 방식 변경 → 일정 fellowshipNote 만 바뀌고 부서교제록 body 그대로
//  - 월간교제록 「1) 부서교제 내용」 칸 = - M/D (요일) 제목 (교제 방식) · body 안 섞임 · placeholder 교제 방식 안내
//  - 가로 넘침 0 · 콘솔 에러 0
// usage: node test/browser_1225_66.js
const fs = require('fs');
const path = require('path');
const http = require('http');
const puppeteer = require('/workspace/uilab/node_modules/puppeteer');

const ROOT = path.join(__dirname, '..');
const OUT = path.join(__dirname, 'shots');
const REPORT = path.join(__dirname, 'method_split_1225_66_report.json');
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
    /* 교제록과 이미 연결된 부서교제 일정 — 교제 방식(fellowshipNote) = 조별 나눔 */
    await set('together_events/ev_m66_d1', Object.assign({}, evBase, { title: '부서교제 (3월 모임)', start: '2027-03-06', place: '청년부실', fellowshipKind: 'dept', fellowshipNote: '조별 나눔', fellowshipId: 'rec_m66_d1', createdAt: 711 }));
    /* 부서교제록 — 교제 내용(body)은 따로 적은 내용 · 교제 방식은 일정에서 읽는다 */
    await set('together_fellowship/rec_m66_d1', { type: 'dept', date: '2027-03-06', title: '부서교제 (3월 모임)', place: '청년부실', body: '2027년 3월 6일 (토) 부서교제 (3월 모임)\n지난 달 나눈 교제 내용', people: ['최성영b', '김형제b'], photos: [], author: '최성영', authorKey: me.key, createdAt: 801, eventId: 'ev_m66_d1' });
  });
  await sleep(700);

  /* ---------- 1) 일정 폼 — 「교제 방식」 라벨 · placeholder · 부서교제일 때만 표시 ---------- */
  await page.evaluate(() => { TG.app.go('fellowship'); });
  await sleep(300);
  await page.evaluate(() => { TG.fellowship.setType('events'); });
  await sleep(300);
  await page.evaluate(() => { TG.events.openForm('ev_m66_d1'); });
  await page.waitForSelector('#evFormModal', { visible: true, timeout: 6000 });
  await sleep(350);
  const evForm = await page.evaluate(() => {
    const wrap = document.getElementById('evFellowshipNoteWrap');
    const ta = document.getElementById('evFellowshipNote');
    const lab = document.querySelector('label[for="evFellowshipNote"]');
    return {
      label: lab ? lab.textContent.replace(/\s+/g, ' ').trim() : '',
      placeholder: ta ? ta.getAttribute('placeholder') : '',
      value: ta ? ta.value : '',
      wrapShown: !!wrap && wrap.style.display !== 'none',
      noteText: wrap ? wrap.textContent.replace(/\s+/g, ' ').trim() : '',
      activeKind: document.querySelector('#evPrefixSeg .seg-btn.active') ? document.querySelector('#evPrefixSeg .seg-btn.active').getAttribute('data-pkind') : ''
    };
  });
  results['event_form_' + tag] = evForm;
  check(evForm.label.indexOf('교제 방식') >= 0 && evForm.label.indexOf('교제내용') < 0, tag + ' 일정 폼 라벨 — 「교제 방식」 (교제내용 아님) «' + evForm.label + '»');
  check(evForm.label.indexOf('(선택 · 부서교제록·월간교제 자동 연동)') >= 0, tag + ' 일정 폼 라벨 안내 — (선택 · 부서교제록·월간교제 자동 연동)');
  check(evForm.placeholder === '예: 조별 나눔, 간증, 찬양교제 등', tag + ' 일정 폼 placeholder — «' + evForm.placeholder + '»');
  check(evForm.activeKind === 'dept' && evForm.wrapShown && evForm.value === '조별 나눔', tag + ' 일정 수정 — 부서교제 칩 · 교제 방식 칸 표시 · 값 「조별 나눔」');
  check(evForm.noteText.indexOf('부서교제록의 「교제 내용」에 따로 적어 주세요') >= 0, tag + ' 일정 폼 안내 — 교제 내용은 부서교제록에 따로');
  await overflow('일정 폼(교제 방식)');
  await shot('method_event_1225_66_390.png');
  /* 칩 전환 — 부서교제일 때만 표시 */
  await page.evaluate(() => { TG.events.setPrefix('officer'); }); await sleep(120);
  const offHide = await page.evaluate(() => document.getElementById('evFellowshipNoteWrap').style.display);
  await page.evaluate(() => { TG.events.setPrefix('dept'); }); await sleep(120);
  const deptShow = await page.evaluate(() => document.getElementById('evFellowshipNoteWrap').style.display);
  check(offHide === 'none' && deptShow !== 'none', tag + ' 교제 방식 칸 — 임원교제 숨김 / 부서교제 표시');
  await page.evaluate(() => { TG.closeModal(); });
  await sleep(350);

  /* ---------- 2) 부서교제록 포스터 — 교제 방식 연동 표시 · 교제 내용 분리 ---------- */
  await page.evaluate(() => { TG.fellowship.setType('dept'); });
  await sleep(300);
  await page.evaluate(() => { TG.fellowship.openForm('dept', 'rec_m66_d1'); });
  await page.waitForSelector('.fp-ov', { timeout: 6000 });
  await sleep(400);
  const poster = await page.evaluate(() => {
    const m = document.getElementById('fpMethod');
    const c = document.getElementById('fpContent');
    const lab = m ? m.closest('.fp-l') : null;
    const pm = document.getElementById('fpPMethod');
    return {
      method: m ? m.value : null,
      methodLabel: lab ? lab.textContent.replace(/\s+/g, ' ').trim() : '',
      content: c ? c.value : null,
      preview: pm ? pm.textContent : '',
      previewHidden: pm ? pm.hidden : true,
      hint: document.getElementById('fpGrpPoster') ? document.getElementById('fpGrpPoster').textContent.replace(/\s+/g, ' ').trim() : ''
    };
  });
  results['poster_' + tag] = poster;
  check(poster.method === '조별 나눔', tag + ' 부서교제록 「교제 방식」칸 = 연결 일정 fellowshipNote 「조별 나눔」 (' + poster.method + ')');
  check(poster.methodLabel.indexOf('교제 방식') >= 0 && poster.methodLabel.indexOf('포스터 상단 · 일정 연동') >= 0, tag + ' 부서교제록 교제 방식 라벨·배지 «' + poster.methodLabel + '»');
  check(poster.content === '2027년 3월 6일 (토) 부서교제 (3월 모임)\n지난 달 나눈 교제 내용', tag + ' 부서교제록 「교제 내용」칸 = 저장된 body 그대로 (교제 방식과 분리)');
  check(poster.content.indexOf('조별 나눔') < 0, tag + ' 교제 내용 칸에 교제 방식(조별 나눔) 안 섞임');
  check(!poster.previewHidden && poster.preview === '교제 방식 · 조별 나눔', tag + ' 포스터 미리보기 — 「교제 방식 · 조별 나눔」 (' + poster.preview + ')');
  check(poster.hint.indexOf('교제 나눔 내용은 아래 「교제 내용」에 따로 적어 주세요') >= 0, tag + ' 포스터 안내 — 교제 내용은 따로 기입');
  await page.$eval('#fpMethod', (el) => el.scrollIntoView({ block: 'center' }));
  await sleep(250);
  await overflow('부서교제록 포스터(교제 방식)');
  await shot('method_poster_1225_66_390.png');

  /* ---------- 3) 포스터에서 교제 방식 변경 저장 → 일정 fellowshipNote 만 평탄 PATCH · body 그대로 ---------- */
  await setVal('#fpMethod', '간증 · 나눔'); await sleep(200);
  const pvMethod = await page.evaluate(() => document.getElementById('fpPMethod').textContent);
  check(pvMethod === '교제 방식 · 간증 · 나눔', tag + ' 교제 방식 입력 → 포스터 미리보기 즉시 갱신 (' + pvMethod + ')');
  await resetWrites();
  await click('#fpDbSave');
  await wait(() => !document.querySelector('.fp-ov'), null, 8000);
  await sleep(500);
  const afterMethod = await page.evaluate(() => ({
    evNote: (TG.data.together_events.ev_m66_d1 || {}).fellowshipNote || '',
    recBody: (TG.data.together_fellowship.rec_m66_d1 || {}).body || ''
  }));
  const wMethod = await writesNow();
  const evW = wMethod.filter((x) => x.p === 'together_events');
  results['after_method_save_' + tag] = { afterMethod, evW };
  check(afterMethod.evNote === '간증 · 나눔', tag + ' 부서교제록 교제 방식 저장 → 일정 fellowshipNote 「간증 · 나눔」');
  check(evW.length === 1 && JSON.stringify(Object.keys(evW[0].body || {})) === JSON.stringify(['ev_m66_d1/fellowshipNote']), tag + ' together_events PATCH = 평탄 키 ev_m66_d1/fellowshipNote 만 (' + JSON.stringify(evW.map((x) => Object.keys(x.body || {}))) + ')');
  check(afterMethod.recBody === '2027년 3월 6일 (토) 부서교제 (3월 모임)\n지난 달 나눈 교제 내용', tag + ' 교제 방식 저장 → 부서교제록 body 그대로');
  check(!wMethod.some((x) => x.p === 'together_fellowship' && x.body && Object.keys(x.body).some((k) => k.indexOf('/method') > 0)), tag + ' 교제 방식은 교제록에 따로 저장하지 않음(method 필드 없음)');

  /* ---------- 4) 포스터에서 교제 내용(body) 변경 저장 → body 만 · 일정 fellowshipNote 불변 ---------- */
  await page.evaluate(() => { TG.fellowship.openForm('dept', 'rec_m66_d1'); });
  await page.waitForSelector('.fp-ov', { timeout: 6000 });
  await sleep(400);
  const reopened = await page.evaluate(() => ({ m: document.getElementById('fpMethod').value, c: document.getElementById('fpContent').value }));
  check(reopened.m === '간증 · 나눔' && reopened.c.indexOf('지난 달 나눈 교제 내용') >= 0, tag + ' 다시 연 포스터 — 교제 방식 「간증 · 나눔」 · 교제 내용 body 유지');
  await setVal('#fpContent', '2027년 3월 6일 (토) 부서교제 (3월 모임)\n포스터에서 새로 적은 교제 내용'); await sleep(200);
  await resetWrites();
  await click('#fpDbSave');
  await wait(() => !document.querySelector('.fp-ov'), null, 8000);
  await sleep(500);
  const afterBody = await page.evaluate(() => ({
    evNote: (TG.data.together_events.ev_m66_d1 || {}).fellowshipNote || '',
    recBody: (TG.data.together_fellowship.rec_m66_d1 || {}).body || ''
  }));
  const wBody = await writesNow();
  results['after_body_save_' + tag] = { afterBody, writes: wBody.map((x) => ({ m: x.m, p: x.p, keys: x.body ? Object.keys(x.body) : [] })) };
  check(afterBody.recBody === '2027년 3월 6일 (토) 부서교제 (3월 모임)\n포스터에서 새로 적은 교제 내용', tag + ' 교제 내용 저장 → 부서교제록 body 만 반영');
  check(afterBody.evNote === '간증 · 나눔', tag + ' 교제 내용 저장 → 일정 fellowshipNote 「간증 · 나눔」 불변');
  check(!wBody.some((x) => x.p === 'together_events' && x.body && Object.prototype.hasOwnProperty.call(x.body, 'ev_m66_d1/fellowshipNote')), tag + ' 교제 내용 저장 시 together_events fellowshipNote PATCH 없음');
  check(wBody.filter((x) => x.m === 'PATCH' && x.p !== 'together_fellowship' ? false : true).length >= 0 && wBody.filter((x) => x.m === 'PATCH').every((x) => Object.keys(x.body).every((k) => k.indexOf('/') > 0)), tag + ' 포스터 저장 PATCH 전부 평탄 multi-path 키(id/field)');

  /* ---------- 5) 일정 폼에서 교제 방식 변경 → 일정 값만 · 부서교제록 body 그대로 ---------- */
  await page.evaluate(() => { TG.fellowship.setType('events'); });
  await sleep(350);
  await page.evaluate(() => { TG.events.openForm('ev_m66_d1'); });
  await page.waitForSelector('#evFormModal', { visible: true, timeout: 6000 });
  await sleep(300);
  await setVal('#evFellowshipNote', '찬양교제'); await sleep(150);
  await resetWrites();
  await click('#evFormSaveBtn');
  await page.waitForFunction(() => !document.getElementById('evFormModal'), { timeout: 8000 });
  await sleep(500);
  const afterEv = await page.evaluate(() => ({
    evNote: (TG.data.together_events.ev_m66_d1 || {}).fellowshipNote || '',
    recBody: (TG.data.together_fellowship.rec_m66_d1 || {}).body || '',
    disp: TG.events.displayTitle(Object.assign({ id: 'ev_m66_d1' }, TG.data.together_events.ev_m66_d1))
  }));
  const wEv = await writesNow();
  results['after_event_save_' + tag] = { afterEv, writes: wEv.map((x) => ({ m: x.m, p: x.p, keys: x.body ? Object.keys(x.body) : [] })) };
  check(afterEv.evNote === '찬양교제', tag + ' 일정 폼 교제 방식 저장 → fellowshipNote 「찬양교제」');
  check(afterEv.recBody === '2027년 3월 6일 (토) 부서교제 (3월 모임)\n포스터에서 새로 적은 교제 내용', tag + ' 일정 교제 방식 변경 → 부서교제록 body 그대로');
  check(!wEv.some((x) => x.p === 'together_fellowship' && x.body && Object.prototype.hasOwnProperty.call(x.body, 'rec_m66_d1/body')), tag + ' 일정 수정 PATCH 에 rec_m66_d1/body 없음');
  check(afterEv.disp === '부서교제 (3월 모임) (찬양교제)', tag + ' 일정 표시 제목 — 「부서교제 (3월 모임) (찬양교제)」 (' + afterEv.disp + ')');

  /* 일정 카드에도 괄호 제목 */
  await page.evaluate(() => { TG.events.setQuery('부서교제 (3월 모임)'); });
  await sleep(350);
  const cardT = await page.evaluate(() => { const c = document.querySelector('.ev-card[data-id="ev_m66_d1"] .ev-card-title'); return c ? c.textContent.trim() : ''; });
  check(cardT === '부서교제 (3월 모임) (찬양교제)', tag + ' 일정 카드 제목 — 「부서교제 (3월 모임) (찬양교제)」 (' + cardT + ')');
  await page.evaluate(() => { TG.events.setQuery(''); });
  await sleep(200);

  /* ---------- 6) 월간교제록 — 제목 그대로 · 괄호에 교제 방식 · body 안 섞임 ---------- */
  await page.evaluate(() => { TG.fellowship.setType('monthly'); TG.fellowship.setMonthlyYm('2027-03'); });
  await page.waitForSelector('#fmCurDept', { timeout: 6000 });
  await sleep(400);
  const fm = await page.evaluate(() => ({
    dept: document.getElementById('fmCurDept') ? document.getElementById('fmCurDept').value : '',
    ph: document.getElementById('fmCurDept') ? document.getElementById('fmCurDept').getAttribute('placeholder') : '',
    sheet: document.getElementById('fmSheet') ? document.getElementById('fmSheet').textContent.replace(/\s+/g, ' ').trim() : ''
  }));
  results['monthly_' + tag] = fm;
  check(fm.dept.indexOf('- 3/6 (토) 부서교제 (3월 모임) (찬양교제)') >= 0, tag + ' 월간교제록 「1) 부서교제 내용」 = - 3/6 (토) 부서교제 (3월 모임) (찬양교제) (' + JSON.stringify(fm.dept) + ')');
  check(fm.dept.indexOf('포스터에서 새로 적은 교제 내용') < 0 && fm.dept.indexOf('지난 달 나눈') < 0, tag + ' 월간교제록에 부서교제록 body(교제 내용) 안 섞임');
  check(fm.ph.indexOf('교제 방식') >= 0, tag + ' 월간교제록 placeholder — 교제 방식 안내 («' + fm.ph + '»)');
  await overflow('월간교제록');

  /* ---------- 7) 버전 · 콘솔 에러 ---------- */
  const ver = await page.evaluate(() => TG.VERSION);
  check(ver === '1225-66', tag + ' 앱 버전 1225-66 (' + ver + ')');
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
  console.log('\n=== 1225-66 일정 교제 방식·부서교제록 교제 방식 연동·교제 내용 분리·월간교제록 괄호 브라우저 검증: ' + passed + ' 통과, ' + failed + ' 실패 · 콘솔에러 ' + results.errors.length + ' · 스크린샷 ' + results.shots.length + '장 ===');
  process.exit(failed || results.errors.length ? 1 : 0);
})().catch((e) => { console.error('브라우저 테스트 예외:', e); fs.writeFileSync(REPORT, JSON.stringify(Object.assign({ error: String((e && e.stack) || e) }, results), null, 2)); process.exit(1); });
