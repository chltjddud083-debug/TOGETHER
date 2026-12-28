// 1225-74 브라우저 검증 — 동행부(TOGETHER): 점검 버그 3건 + 오늘의 성경 지각 판정
//  viewport: 390×844 · 로컬 mock DB만 사용(Firebase 실제 DB 쓰기 0)
//  1) 부서원 관리 「상세」 → 읽기 전용 부서원 정보 창(통합 수정하기) · 출석 통계 이름 → 출석 상세 달력 유지
//  2) 교제록 삭제 → 일정은 그대로, 일정.fellowshipId 만 null 해제(본문·날짜·메모·체크리스트 보존)
//     일정 삭제 → 교제록은 그대로, 교제록.eventId 만 null 해제
//     일정 등록 → 교제록 자동 생성(양방향 연결) · 일정 카드에서 새 교제록 작성 → 양방향 연결
//  3) 월간교제록 fellowshipNote 빈 값 → 부서교제록 body 폴백 시 자동 머리줄 중복 0
//  4) 오늘의 성경 지난 날 뒤늦은 체크 → 지각 메타·지각 토스트·지각 배지·달력 지각·벌금 1,000원 / 제때 체크 → 정상
//  - 가로 넘침 0 · 콘솔 에러 0 · 앱 버전 1225-74
//  - 스크린샷: member_info_1225_74_390.png · member_edit_1225_74_390.png · fellowship_delete_unlink_1225_74_390.png
//              monthly_fallback_1225_74_390.png · today_bible_late_1225_74_390.png
// usage: node test/browser_1225_74.js
const fs = require('fs');
const path = require('path');
const http = require('http');
const puppeteer = require('/workspace/uilab/node_modules/puppeteer');

const ROOT = path.join(__dirname, '..');
const OUT = path.join(__dirname, 'shots');
const REPORT = path.join(__dirname, 'bugfix_1225_74_report.json');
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
    await sleep(260);
    const file = path.join(OUT, name);
    await page.screenshot({ path: file });
    results.shots.push(path.relative(ROOT, file));
    console.log('  📸 ' + name);
  };
  const overflow = async (label) => {
    const r = await page.evaluate(() => {
      const boxes = Array.from(document.querySelectorAll('.modal-box, .fp-panel, .fm-card, .card.fcard')).filter(el => el.offsetParent !== null);
      const bad = boxes.map(el => ({ cls: String(el.className), sw: el.scrollWidth, cw: el.clientWidth })).filter(x => x.sw > x.cw + 1);
      return { sw: document.documentElement.scrollWidth, iw: window.innerWidth, bw: document.body.scrollWidth, bad };
    });
    check(r.sw <= r.iw + 1 && r.bw <= r.iw + 1 && r.bad.length === 0, tag + ' ' + label + ' 가로 넘침 없음 (' + r.sw + ' ≤ ' + r.iw + (r.bad.length ? ' · 내부 ' + JSON.stringify(r.bad) : '') + ')');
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
  check(ver === '1225-74', tag + ' 앱 버전 1225-74 (' + ver + ')');
  const ownerKey = await page.evaluate(() => TG.auth.me().key);

  /* ---------- 로컬 mock DB 시드 (실제 Firebase 쓰기 0) ---------- */
  const seed = await page.evaluate(async (ownerKey) => {
    await TG.db.set('together_members/e2e_m', {
      name: '박예진', gender: 's', role: '부서원', phone: '010-1234-5678', birth: '1998-05-06',
      note: '기존 메모 · 차량지원 가능', userKey: '', active: true, longAbsent: false, longAbsentReason: '',
      order: 99, createdAt: 1, updatedAt: 100
    });
    /* 교제록 삭제 → 일정 연결 해제 시험용 */
    await TG.db.set('together_events/ev74_del', {
      title: '임원교제 (1월)', typeId: 'together', start: '2027-01-10', end: '', time: '', place: '5층', note: '원본 메모 74',
      fellowshipNote: '', fellowshipKind: 'officer', checklist: [{ text: '준비물', done: true }],
      author: '최성영', authorKey: ownerKey, createdAt: 701, fellowshipId: 'rec74_del'
    });
    await TG.db.set('together_fellowship/rec74_del', {
      type: 'officer', date: '2027-01-10', title: '동행부 임원교제', officerType: '동행부 임원교제', officerTypeId: 'dept_off',
      people: ['박예진s'], place: '5층', body: '삭제될 교제 본문 74', createdAt: 702, eventId: 'ev74_del', updatedAt: 702
    });
    /* 일정 삭제 → 교제록 유지 시험용 */
    await TG.db.set('together_events/ev74_evdel', {
      title: '부서교제 (1월 삭제시험)', typeId: 'together', start: '2027-01-17', end: '', time: '', place: '', note: '',
      fellowshipNote: '', fellowshipKind: 'dept', checklist: [], author: '최성영', authorKey: ownerKey, createdAt: 703, fellowshipId: 'rec74_evdel'
    });
    await TG.db.set('together_fellowship/rec74_evdel', {
      type: 'dept', date: '2027-01-17', title: '부서교제 (1월 삭제시험)',
      body: '2027년 1월 17일 (일) 부서교제 (1월 삭제시험)\n남아야 할 교제 본문 74', people: [], photos: [],
      createdAt: 704, eventId: 'ev74_evdel', updatedAt: 704
    });
    /* 일정 카드에서 새 교제록 작성 시험용 (미연결 일정) */
    await TG.db.set('together_events/ev74_from', {
      title: '임원교제 (3월 열림)', typeId: 'together', start: '2027-03-14', end: '', time: '', place: '3층', note: '',
      fellowshipNote: '', fellowshipKind: 'officer', checklist: [], author: '최성영', authorKey: ownerKey, createdAt: 734
    });
    /* 월간교제록 body 폴백 시험용 */
    await TG.db.set('together_events/ev74_md', {
      title: '8월 부서교제', typeId: 'together', start: '2027-08-07', end: '', time: '', place: '', note: '',
      fellowshipNote: '', fellowshipKind: 'dept', checklist: [], author: '최성영', authorKey: ownerKey, createdAt: 720
    });
    await TG.db.set('together_fellowship/rec74_md', {
      type: 'dept', date: '2027-08-07', title: '8월 부서교제',
      body: '2027년 8월 7일 (토) 8월 부서교제\n실제 나눔 74', people: [], photos: [], createdAt: 721, eventId: 'ev74_md'
    });
    /* 벌금 판정 기준 시작일 — 미션 report 가 당일 이후를 평가하지 않도록 2026-01-01 부터 */
    await TG.db.set('together_mission_config/startDate', '2026-01-01');
    await TG.db.load();
    return { member: !!TG.data.together_members.e2e_m, del: !!TG.data.together_fellowship.rec74_del, from: !!TG.data.together_events.ev74_from, md: !!TG.data.together_events.ev74_md };
  }, ownerKey);
  await sleep(250);
  check(seed.member && seed.del && seed.from && seed.md, tag + ' mock DB 시드 완료 (부서원·교제록·일정)');

  /* ================= 1) 부서원 관리 「상세」 → 부서원 정보 읽기 전용 + 통합 수정하기 ================= */
  console.log('\n-- 부서원 정보 --');
  await page.click('.bnav-btn[data-tab="meeting"]');
  await page.waitForSelector('#openMembersBtn', { visible: true, timeout: 8000 });
  await sleep(200);
  await page.click('#openMembersBtn');
  await page.waitForSelector('#memberInfoBtn_e2e_m', { visible: true, timeout: 6000 });
  await sleep(200);
  const infoBtnOn = await page.evaluate(() => String((document.getElementById('memberInfoBtn_e2e_m') || {}).getAttribute ? document.getElementById('memberInfoBtn_e2e_m').getAttribute('onclick') : '') || '');
  check(infoBtnOn.indexOf('openMemberInfo') >= 0, tag + ' 부서원 관리 「상세」 버튼 onclick → openMemberInfo');
  await page.click('#memberInfoBtn_e2e_m');
  await page.waitForSelector('#memberDetailModal', { visible: true, timeout: 6000 });
  await sleep(250);
  const info = await page.evaluate(() => ({
    modal: !!document.getElementById('memberDetailModal'),
    att: !!document.getElementById('attDetailBody'),
    editTxt: (document.getElementById('memberDetailEditBtn') || {}).textContent || '',
    txt: (document.getElementById('memberDetailModal') || {}).textContent || ''
  }));
  check(info.modal && !info.att && info.editTxt === '수정하기' && info.txt.indexOf('기존 메모') >= 0 && info.txt.indexOf('010-1234-5678') >= 0, tag + ' 「상세」 → 읽기 전용 부서원 정보 창(통합 수정하기 포함) · 출석 달력 아님');
  await overflow('부서원 정보 읽기 전용');
  await shot('member_info_1225_74_390.png');
  await page.click('#memberDetailEditBtn');
  await wait(() => !!document.querySelector('#modalRoot #mfName') && !!document.getElementById('mfSaveBtn') && document.getElementById('mfSaveBtn').textContent === '수정 완료', null, 6000);
  await sleep(250);
  const edit = await page.evaluate(() => ({
    name: (document.querySelector('#modalRoot #mfName') || {}).value || '',
    note: (document.querySelector('#modalRoot #mfNote') || {}).value || '',
    saveTxt: (document.getElementById('mfSaveBtn') || {}).textContent || '',
    cancel: !!document.getElementById('mfCancelBtn')
  }));
  check(edit.name === '박예진' && edit.note.indexOf('기존 메모') >= 0 && edit.saveTxt === '수정 완료' && edit.cancel, tag + ' 통합 수정하기 → 한 창에서 부서원 정보+메모 편집');
  await overflow('부서원 정보 통합 수정');
  await shot('member_edit_1225_74_390.png');
  await page.click('#mfCancelBtn');
  await page.waitForSelector('#memberDetailModal', { visible: true, timeout: 6000 });
  await sleep(200);
  const afterCancel = await page.evaluate(() => ({
    modal: !!document.getElementById('memberDetailModal'),
    editBtn: !!document.getElementById('memberDetailEditBtn'),
    form: !!document.querySelector('#modalRoot #mfName'),
    memo: (document.getElementById('memberDetailModal') || {}).textContent || ''
  }));
  check(afterCancel.modal && afterCancel.editBtn && !afterCancel.form && afterCancel.memo.indexOf('기존 메모') >= 0, tag + ' 수정 취소 → 읽기 전용 부서원 정보 창 복귀 · 원래 메모 유지');
  await page.click('#modalRoot .modal-x');
  await sleep(250);

  /* 출석 통계 개인별 표 이름 → 출석 상세 달력 유지 */
  await page.click('.page .seg-btn[data-av="stats"]');
  await sleep(300);
  const statsLink = await page.evaluate(() => {
    const l = Array.from(document.querySelectorAll('#statMembersBody .member-link')).find(x => String(x.getAttribute('onclick') || '').indexOf("'e2e_m'") >= 0);
    if (!l) return null;
    l.click(); return l.getAttribute('onclick');
  });
  await page.waitForSelector('#attDetailBody', { visible: true, timeout: 6000 });
  await sleep(250);
  const attDet = await page.evaluate(() => ({ att: !!document.getElementById('attDetailBody'), info: !!document.getElementById('memberDetailModal') }));
  check(!!statsLink && statsLink.indexOf('openMemberDetail') >= 0 && attDet.att && !attDet.info, tag + ' 출석 통계 이름 클릭 → 출석 상세 달력(openMemberDetail) 유지');
  await page.click('#modalRoot .modal-x');
  await sleep(250);

  /* ================= 2) 교제록 삭제 → 일정 유지 · fellowshipId 만 해제 ================= */
  console.log('\n-- 교제록 삭제 → 일정 연결 해제 --');
  await page.click('.bnav-btn[data-tab="fellowship"]');
  await sleep(250);
  await page.click('.f-seg .seg-btn[data-ft="officer"]');
  await page.waitForSelector('#fList_officer .fcard[data-id="rec74_del"]', { timeout: 6000 });
  await sleep(200);
  await page.click('#fList_officer .fcard[data-id="rec74_del"] .fcard-sum');
  await sleep(200);
  await page.evaluate(() => { const b = document.querySelector('#fList_officer .fcard[data-id="rec74_del"] button.danger'); if (b) b.click(); });
  await page.waitForSelector('#confirmOk', { visible: true, timeout: 6000 });
  await sleep(150);
  await page.click('#confirmOk');
  await sleep(450);
  const delRes = await page.evaluate(() => {
    const db = window.__db; const ev = db.together_events && db.together_events.ev74_del; const rec = db.together_fellowship && db.together_fellowship.rec74_del;
    return {
      recGone: !rec, evExists: !!ev, fid: ev && ev.fellowshipId, title: ev && ev.title, start: ev && ev.start,
      place: ev && ev.place, note: ev && ev.note, chk: ev && ev.checklist, toast: document.getElementById('toastRoot').textContent
    };
  });
  check(delRes.recGone, tag + ' 교제록 삭제 완료');
  check(delRes.evExists && delRes.fid === undefined, tag + ' 삭제 후 일정은 그대로 · 일정.fellowshipId 만 null 해제');
  check(delRes.title === '임원교제 (1월)' && delRes.start === '2027-01-10' && delRes.place === '5층' && delRes.note === '원본 메모 74' && Array.isArray(delRes.chk) && delRes.chk.length === 1 && delRes.chk[0].text === '준비물', tag + ' 삭제 후 일정 제목·날짜·장소·메모·체크리스트 보존');
  check(delRes.toast.indexOf('연결된 일정 1건은 연결만 해제') >= 0, tag + ' 삭제 토스트 — 연결된 일정 1건 연결만 해제 안내');
  /* 일정 탭에서 해당 일정 카드가 그대로 남아 있는지 */
  await page.click('.f-seg .seg-btn[data-ft="events"]');
  await sleep(300);
  const evCard = await page.evaluate(() => {
    const c = document.getElementById('ev-card-ev74_del');
    if (c) c.scrollIntoView({ block: 'center' });
    return { card: !!c, txt: c ? c.textContent : '' };
  });
  check(evCard.card && evCard.txt.indexOf('임원교제 (1월)') >= 0, tag + ' 일정 탭에 교제록을 지운 일정 카드 그대로 유지');
  await overflow('교제록 삭제 후 일정 카드');
  await shot('fellowship_delete_unlink_1225_74_390.png');

  /* ================= 2b) 일정 삭제 → 교제록 유지 · eventId 만 해제 ================= */
  console.log('\n-- 일정 삭제 → 교제록 유지 --');
  await page.evaluate(() => { const b = document.getElementById('evDel_ev74_evdel'); if (b) b.click(); });
  await page.waitForSelector('#confirmOk', { visible: true, timeout: 6000 });
  await sleep(150);
  await page.click('#confirmOk');
  await sleep(450);
  const evDelRes = await page.evaluate(() => {
    const db = window.__db; const ev = db.together_events && db.together_events.ev74_evdel; const rec = db.together_fellowship && db.together_fellowship.rec74_evdel;
    return { evGone: !ev, recExists: !!rec, eventId: rec && rec.eventId, body: rec && rec.body, toast: document.getElementById('toastRoot').textContent };
  });
  check(evDelRes.evGone && evDelRes.recExists && evDelRes.eventId === undefined && evDelRes.body.indexOf('남아야 할 교제 본문 74') >= 0, tag + ' 일정 삭제 → 교제록은 그대로 유지 · 교제록.eventId 만 null 해제 · 본문 보존');
  check(evDelRes.toast.indexOf('연결된 교제록은 그대로 유지') >= 0, tag + ' 일정 삭제 토스트 — 연결된 교제록 유지 안내');

  /* ================= 2c) 일정 카드 「📖 교제록 등록」 → 일정 기준 새 교제록 + 양방향 연결 ================= */
  console.log('\n-- 일정에서 새 교제록 작성 --');
  await page.evaluate(() => { const b = document.getElementById('evFellowshipBtn_ev74_from'); if (b) b.click(); });
  await wait(() => !!document.getElementById('fDate') && !!document.getElementById('fPlace') && !!document.getElementById('fSaveBtn'), null, 6000);
  await sleep(250);
  const fromForm = await page.evaluate(() => ({
    date: (document.getElementById('fDate') || {}).value || '',
    place: (document.getElementById('fPlace') || {}).value || '',
    type: (document.getElementById('fBody') || {}).value || ''
  }));
  check(fromForm.date === '2027-03-14' && fromForm.place === '3층', tag + ' 일정 카드 「교제록 등록」 → 일정 날짜·장소를 기준으로 폼 기본값');
  await page.click('#fSaveBtn');
  await sleep(500);
  const fromSaved = await page.evaluate(() => {
    const db = window.__db; const ev = db.together_events.ev74_from;
    const recs = Object.keys(db.together_fellowship || {}).filter(k => db.together_fellowship[k] && db.together_fellowship[k].eventId === 'ev74_from');
    const rec = recs.length ? db.together_fellowship[recs[0]] : null;
    return { n: recs.length, recId: recs[0] || '', evFid: ev && ev.fellowshipId, rec, title: ev && ev.title };
  });
  check(fromSaved.n === 1 && !!fromSaved.rec && fromSaved.evFid === fromSaved.recId, tag + ' 일정에서 새 교제록 저장 → 교제록.eventId ↔ 일정.fellowshipId 양방향');
  check(!!fromSaved.rec && fromSaved.rec.date === '2027-03-14' && fromSaved.rec.place === '3층' && fromSaved.rec.type === 'officer', tag + ' 일정 기준 새 교제록 — 날짜·장소·분류 일정과 일치');

  /* ================= 2d) 일정 등록(새 일정) → 교제록 자동 생성 + 양방향 연결 ================= */
  console.log('\n-- 새 일정 등록 → 자동 교제록 --');
  await page.click('#evAddBtn');
  await wait(() => !!document.getElementById('evTitle') && !!document.getElementById('evType') && !!document.getElementById('evFormSaveBtn'), null, 6000);
  await sleep(200);
  await page.click('#evPrefixSeg .seg-btn[data-pkind="dept"]');
  await sleep(100);
  await setVal('#evTitle', '4월 나눔');
  await page.select('#evType', 'together');
  await setVal('#evStart', '2027-04-03');
  await setVal('#evPlace', '청년부실');
  await page.click('#evFormSaveBtn');
  await sleep(600);
  const autoNew = await page.evaluate(() => {
    const db = window.__db; const evs = Object.entries(db.together_events || {}).filter(([k, v]) => v && v.title === '부서교제 (4월 나눔)');
    if (!evs.length) return { ev: null };
    const evId = evs[0][0], ev = evs[0][1];
    const recId = ev.fellowshipId;
    const rec = recId ? db.together_fellowship[recId] : null;
    return { evId, title: ev.title, start: ev.start, place: ev.place, kind: ev.fellowshipKind, recId, rec };
  });
  check(!!autoNew.evId && autoNew.kind === 'dept' && autoNew.start === '2027-04-03' && autoNew.place === '청년부실', tag + ' 새 일정 등록(머리말 부서교제) → 일정 저장');
  check(!!autoNew.rec && autoNew.rec.eventId === autoNew.evId && autoNew.rec.date === '2027-04-03' && autoNew.rec.place === '청년부실' && String(autoNew.rec.body || '').indexOf('부서교제 (4월 나눔)') >= 0, tag + ' 새 일정 → 교제록 자동 생성(일정 제목·날짜·장소 기준) · 양방향 연결');
  /* 일정에서 교제록을 지워도 다시 일정에서 새 교제록을 만들 수 있다 (복원 흐름) */
  await page.evaluate(async (evId) => {
    const db = window.__db; const recId = db.together_events[evId].fellowshipId;
    await TG.db.del('together_fellowship/' + recId); await TG.db.patch('together_events', { [evId + '/fellowshipId']: null });
    await new Promise(r => setTimeout(r, 80));
  }, autoNew.evId);
  await sleep(250);
  await page.evaluate((evId) => { const b = document.getElementById('evFellowshipBtn_' + evId); if (b) b.click(); }, autoNew.evId);
  await sleep(300);
  const relinkForm = await page.evaluate(() => ({ poster: !!document.querySelector('.fp-ov'), saveBtn: !!document.getElementById('fpDbSave'), date: (document.getElementById('fpDate') || {}).value || '', content: (document.getElementById('fpContent') || {}).value || '' }));
  check(relinkForm.poster && relinkForm.saveBtn && relinkForm.date === '2027-04-03' && relinkForm.content.indexOf('부서교제 (4월 나눔)') >= 0, tag + ' 일정의 교제록을 지운 뒤 일정 카드 「교제록 등록」 → 일정 날짜·제목으로 새 부서교제록 작성 화면');
  if (relinkForm.poster) {
    await page.click('#fpDbSave'); await sleep(650);
  }
  const relink = await page.evaluate((evId) => {
    const db = window.__db; const ev = db.together_events[evId];
    const recs = Object.keys(db.together_fellowship || {}).filter(k => db.together_fellowship[k] && db.together_fellowship[k].eventId === evId);
    return { n: recs.length, evFid: ev && ev.fellowshipId, recId: recs[0] || '', rec: recs.length ? db.together_fellowship[recs[0]] : null, poster: !!document.querySelector('.fp-ov') };
  }, autoNew.evId);
  check(relink.n === 1 && !!relink.rec && relink.evFid === relink.recId && relink.rec.date === '2027-04-03' && relink.rec.place === '청년부실', tag + ' 일정의 교제록을 지운 뒤 일정 카드에서 다시 교제록 작성 → 일정 기준 재연결(양방향)');
  if (relink.poster) { const cl = await page.$('#fpClose'); if (cl) { await cl.click(); await sleep(300); } }
  await page.evaluate(() => { try { if (document.querySelector('.fp-ov')) { const b = document.getElementById('fpClose'); if (b) b.click(); } } catch (e) {} });
  await sleep(200);

  /* ================= 3) 월간교제록 body 폴백 — 자동 머리줄 중복 0 ================= */
  console.log('\n-- 월간교제록 폴백 --');
  await page.evaluate(() => { TG.ui.tab = 'fellowship'; TG.ui.fellowshipType = 'monthly'; TG.fellowship.setMonthlyYm('2027-08'); TG.fellowship.render(document.getElementById('app')); });
  await page.waitForSelector('#fmCard', { visible: true, timeout: 6000 });
  await sleep(300);
  const md = await page.evaluate(() => ({
    dept: (document.getElementById('fmCurDept') || {}).value || '',
    all: (document.getElementById('fmCard') || {}).textContent || ''
  }));
  check(md.dept.indexOf('8/7 (토) 8월 부서교제') >= 0 && md.dept.indexOf('  실제 나눔 74') >= 0, tag + ' 월간교제록 부서교제 — 제목 줄 + 교제 내용 2칸 들여쓰기');
  check(md.dept.indexOf('2027년 8월 7일') < 0, tag + ' 월간교제록 body 폴백 — 자동 머리줄 중복 없음');
  await overflow('월간교제록 폴백');
  await shot('monthly_fallback_1225_74_390.png');

  /* ================= 4) 오늘의 성경 — 뒤늦은 체크 지각·벌금 / 제때 체크 정상 ================= */
  console.log('\n-- 오늘의 성경 지각·벌금 --');
  const legacy = await page.evaluate(async (ownerKey) => {
    await TG.db.set('together_mission_mcheyne', {});
    await TG.db.set('together_mission_mcheyne/' + ownerKey + '/_todayBible/2026-12-28', true);
    await new Promise(r => setTimeout(r, 60));
    const s = TG.missions.todayBibleState(ownerKey, '2026-12-28');
    const info = TG.missions.todayBibleInfo(ownerKey, '2026-12-28');
    await TG.db.set('together_mission_mcheyne', {});
    return { s, done: info.done, late: info.late };
  }, ownerKey);
  check(legacy.s === true && legacy.done === true && legacy.late === false, tag + ' 기존 boolean true 오늘의 성경 → 메타 없음(정상 완료)으로 호환');

  const lateSeed = await page.evaluate(async (ownerKey) => {
    TG.today = () => '2026-12-29';
    await TG.db.set('together_mission_mcheyne', {});
    const ts = new Date(2026, 11, 28, 20, 0).getTime();
    await TG.db.patch('together_mission_mcheyne/' + ownerKey, {
      '2026-12-28/0': true, '2026-12-28/1': true, '2026-12-28/2': true, '2026-12-28/3': true,
      '2026-12-28/_meta': { 0: { completedAt: ts, late: false }, 1: { completedAt: ts, late: false }, 2: { completedAt: ts, late: false }, 3: { completedAt: ts, late: false } }
    });
    await new Promise(r => setTimeout(r, 80));
    TG.ui.tab = 'mission'; TG.ui.mView = 'mine';
    TG.missions.mcDate = '2026-12-28'; TG.missions.mcMonth = '2026-12'; TG.missions.mcCalOpen = false;
    TG.missions.render(document.getElementById('app'));
    if (TG.missions.sheetKey) TG.missions.closeMission(true);
    TG.missions.openMission('mcheyne');
    await new Promise(r => setTimeout(r, 180));
    document.getElementById('toastRoot').innerHTML = '';
    return { row: !!document.getElementById('mcTodayBibleRow'), done: TG.missions.mcheyneDayDone(ownerKey, '2026-12-28'), onTime: TG.missions.mcheyneDayOnTime(ownerKey, '2026-12-28'), read: TG.missions.bibleStats(ownerKey).read };
  }, ownerKey);
  check(lateSeed.row && !lateSeed.done && !lateSeed.onTime && lateSeed.read === 4, tag + ' 준비 — 12/28 맥체인 4본문만 제때 완료 · 오늘의 성경 미체크(진도 4장)');
  await page.click('#mcTodayBibleChk');
  await sleep(550);
  const lateAfter = await page.evaluate((ownerKey) => {
    const rec = ((((window.__db.together_mission_mcheyne || {})[ownerKey] || {})._todayBible) || {})['2026-12-28'];
    const row = document.getElementById('mcTodayBibleRow');
    return {
      rec, toast: document.getElementById('toastRoot').textContent,
      state: TG.missions.todayBibleState(ownerKey, '2026-12-28'), dayDone: TG.missions.mcheyneDayDone(ownerKey, '2026-12-28'), onTime: TG.missions.mcheyneDayOnTime(ownerKey, '2026-12-28'),
      rowLate: !!(row && row.classList.contains('late')), badge: !!(row && row.querySelector('.late-badge')), read: TG.missions.bibleStats(ownerKey).read,
      onTimeSet: !!TG.missions.onTimeDatesWith('mcheyne', ownerKey)['2026-12-28'], doneSet: !!TG.missions.datesWith('mcheyne', ownerKey)['2026-12-28']
    };
  }, ownerKey);
  check(!!lateAfter.rec && lateAfter.rec.done === true && lateAfter.rec.late === true && typeof lateAfter.rec.completedAt === 'number', tag + ' 지난 날 뒤늦은 체크 → { done:true, completedAt, late:true } 저장');
  check(lateAfter.state && lateAfter.dayDone && !lateAfter.onTime && lateAfter.read === 5 && lateAfter.doneSet && !lateAfter.onTimeSet, tag + ' 뒤늦은 체크 → 진도·누적 장수(5장) 반영 · 제시간 성공 아님(벌금 대상)');
  check(lateAfter.toast.indexOf('자정 이후 지각 체크') >= 0 && lateAfter.toast.indexOf('벌금은 부과됩니다') >= 0, tag + ' 뒤늦은 체크 → 지각·벌금 토스트 표시');
  check(lateAfter.rowLate && lateAfter.badge, tag + ' 오늘의 성경 카드 지각 표시(.late · 지각 배지)');
  await overflow('오늘의 성경 지각');
  await shot('today_bible_late_1225_74_390.png');
  const calLate = await page.evaluate(() => {
    TG.missions.toggleCal();
    const c = Array.from(document.querySelectorAll('#mcCalWrap .cal-cell')).find(x => String(x.getAttribute('onclick') || '').indexOf("'2026-12-28'") >= 0);
    const cls = c ? c.className : '';
    TG.missions.toggleCal();
    return cls;
  });
  check(calLate.indexOf('done') >= 0 && calLate.indexOf('late') >= 0, tag + ' 달력 12/28 셀 완료(done) + 지각(late) 표시');
  const repLate = await page.evaluate((ownerKey) => {
    const r = TG.missions.report(TG.missions.periodRange('weekpick', '2026-12-28')).users.find(u => u.key === ownerKey).missions.mcheyne;
    return { ok: r.ok, fail: r.fail, fine: r.fine };
  }, ownerKey);
  check(repLate.ok === 0 && repLate.fail === 1 && repLate.fine === 1000, tag + ' 벌금 판정 — 4본문 제때 + 오늘의 성경 지각 체크 → 실패 1회·벌금 1,000원 (' + JSON.stringify(repLate) + ')');

  /* 제때 체크 → 정상(벌금 없음) */
  const onSeed = await page.evaluate(async (ownerKey) => {
    TG.today = () => '2026-12-28';
    await TG.db.set('together_mission_mcheyne', {});
    const ts = new Date(2026, 11, 28, 20, 0).getTime();
    await TG.db.patch('together_mission_mcheyne/' + ownerKey, {
      '2026-12-28/0': true, '2026-12-28/1': true, '2026-12-28/2': true, '2026-12-28/3': true,
      '2026-12-28/_meta': { 0: { completedAt: ts, late: false }, 1: { completedAt: ts, late: false }, 2: { completedAt: ts, late: false }, 3: { completedAt: ts, late: false } }
    });
    await new Promise(r => setTimeout(r, 80));
    TG.missions.mcDate = '2026-12-28'; TG.missions.mcMonth = '2026-12'; TG.missions.mcCalOpen = false;
    TG.missions.renderSheetBody();
    await new Promise(r => setTimeout(r, 80));
    document.getElementById('toastRoot').innerHTML = '';
    return { row: !!document.getElementById('mcTodayBibleRow'), state: TG.missions.todayBibleState(ownerKey, '2026-12-28') };
  }, ownerKey);
  check(onSeed.row && !onSeed.state, tag + ' 준비 — 오늘(12/28) 오늘의 성경 미체크 · 4본문 제때 완료');
  await page.click('#mcTodayBibleChk');
  await sleep(550);
  const onAfter = await page.evaluate((ownerKey) => {
    const rec = ((((window.__db.together_mission_mcheyne || {})[ownerKey] || {})._todayBible) || {})['2026-12-28'];
    return {
      rec, toast: document.getElementById('toastRoot').textContent,
      dayDone: TG.missions.mcheyneDayDone(ownerKey, '2026-12-28'), onTime: TG.missions.mcheyneDayOnTime(ownerKey, '2026-12-28')
    };
  }, ownerKey);
  check(!!onAfter.rec && onAfter.rec.done === true && onAfter.rec.late === false && typeof onAfter.rec.completedAt === 'number', tag + ' 오늘 제때 체크 → { done:true, completedAt, late:false } 저장');
  check(onAfter.dayDone && onAfter.onTime, tag + ' 제때 5/5 → 제시간 성공(벌금 면제)');
  check(onAfter.toast.indexOf('지각 체크') < 0, tag + ' 제때 체크에는 지각 토스트 없음');
  const repOn = await page.evaluate((ownerKey) => {
    TG.today = () => '2026-12-29';
    const r = TG.missions.report(TG.missions.periodRange('weekpick', '2026-12-28')).users.find(u => u.key === ownerKey).missions.mcheyne;
    return { ok: r.ok, fail: r.fail, fine: r.fine };
  }, ownerKey);
  check(repOn.ok === 1 && repOn.fail === 0 && repOn.fine === 0, tag + ' 제때 5/5 → 성공 1회·벌금 0원 (' + JSON.stringify(repOn) + ')');

  /* 미래 날짜 잠금 유지 */
  const fut = await page.evaluate(async (ownerKey) => {
    TG.today = () => '2026-12-28';
    const before = TG.missions.todayBibleState(ownerKey, '2026-12-29');
    const res = await TG.missions.toggleTodayBible('2026-12-29');
    return { before, res, after: TG.missions.todayBibleState(ownerKey, '2026-12-29'), toast: document.getElementById('toastRoot').textContent };
  }, ownerKey);
  check(fut.res === false && fut.after === false && fut.toast.indexOf('내일(00:00 이후)부터 체크할 수 있어요') >= 0, tag + ' 미래 날짜 오늘의 성경 체크 잠금 유지');

  /* ---------- 최종: 콘솔 에러 0 ---------- */
  check(errs.length === 0, tag + ' 콘솔 에러 0' + (errs.length ? ' — ' + errs.slice(0, 3).join(' | ') : ''));
  results.errors = errs;
  await page.close();
}

(async () => {
  if (!fs.existsSync(OUT)) fs.mkdirSync(OUT, { recursive: true });
  if (!fs.existsSync(CHROME)) { console.error('chrome not found: ' + CHROME); process.exit(1); }
  process.env.LD_LIBRARY_PATH = '/workspace/.apt/root/usr/lib/x86_64-linux-gnu:/workspace/libdl/root/usr/lib/x86_64-linux-gnu';
  const { srv, port } = await serve(ROOT);
  const base = 'http://127.0.0.1:' + port + '/';
  const browser = await puppeteer.launch({ executablePath: CHROME, headless: true, args: ['--no-sandbox', '--disable-setuid-sandbox', '--disable-dev-shm-usage'] });
  try {
    await run(browser, base);
  } catch (e) {
    results.errors.push('fatal: ' + String((e && e.stack) || e));
    console.error('E2E fatal:', e);
  } finally {
    try { await browser.close(); } catch (e) {}
    try { srv.close(); } catch (e) {}
  }
  const pass = results.checks.filter(c => c.ok).length, fail = results.checks.length - pass;
  results.pass = pass; results.fail = fail;
  fs.writeFileSync(REPORT, JSON.stringify(results, null, 2));
  console.log('\n=== E2E 결과: ' + pass + ' 통과, ' + fail + ' 실패 ===');
  if (results.errors.length) console.log('오류:', results.errors.slice(0, 5));
  process.exit(fail || results.errors.length ? 1 : 0);
})();
