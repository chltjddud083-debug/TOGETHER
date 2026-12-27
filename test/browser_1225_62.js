// 1225-62 브라우저 검증 — 동행부(TOGETHER): 포스터 미반영 정리 · 교제록 순번 1번 통일 · 회비 납입 현황 고속 저장(평탄 PATCH 2방) + 고아 자동 정리
//  viewport: 390×844
//  - 부서교제 포스터: 제목·장소 입력칸·「📝 교제록에만 저장 (포스터 미반영)」 박스 제거 · 연동된 일정 한 줄(교체/연동 해제)만 유지 · 저장 시 일정 제목·장소 자동
//  - 임원교제·심방교제 카드 순번: 「1번, 2번, 3번…」 통일(심방 밴드 복사 한글 서수는 그대로) · 대표 스크린샷 seq_badge_1225_62_390.png
//  - 회비 납입 현황: 12칸 추가 + 1칸 취소 저장 → duesPaid 평탄 PATCH 1회 + 수입 평탄 PATCH 1회(총 2회) · 고아 source:'dues' 자동 삭제
//  - 가로 넘침 0 · 콘솔 에러 0 · 대표 스크린샷 poster_clean_1225_62_390.png / seq_badge_1225_62_390.png
// usage: node test/browser_1225_62.js
const fs = require('fs');
const path = require('path');
const http = require('http');
const puppeteer = require('/workspace/uilab/node_modules/puppeteer');

const ROOT = path.join(__dirname, '..');
const OUT = path.join(__dirname, 'shots');
const REPORT = path.join(__dirname, 'poster_seq_dues_1225_62_report.json');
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
      /* 실제 Firebase RTDB PATCH와 동일한 얕은(shallow) multi-path 반영 */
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
  const dbGet = (p) => page.evaluate((pp) => { let cur = window.__db; for (const s of pp.split('/').filter(Boolean)) { if (cur == null || typeof cur !== 'object') return null; cur = cur[s]; } return cur === undefined ? null : JSON.parse(JSON.stringify(cur)); }, p);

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
    const evBase = { typeId: 'together', end: '', time: '', note: '', checklist: [], author: '최성영', authorKey: me.key, createdAt: 700 };
    await set('together_events/ev_b62_d1', Object.assign({}, evBase, { title: '3월 부서교제', start: '2027-03-06', place: '청년부실', fellowshipNote: '은혜 나눔', fellowshipId: 'rec_b62_dept', createdAt: 711 }));
    await set('together_events/ev_b62_d2', Object.assign({}, evBase, { title: '4월 부서교제', start: '2027-04-10', place: '카페', fellowshipNote: '새 나눔', createdAt: 712 }));
    const recBase = { people: [], photos: [], author: '최성영', authorKey: me.key, createdAt: 800 };
    await set('together_fellowship/rec_b62_dept', Object.assign({}, recBase, { type: 'dept', date: '2027-03-06', title: '3월 부서교제', place: '청년부실', body: '2027년 3월 6일 (토) 3월 부서교제\n은혜 나눔', people: ['김형제b'], photos: [], eventId: 'ev_b62_d1', createdAt: 801 }));
    await set('together_fellowship/o62_1', Object.assign({}, recBase, { type: 'officer', date: '2027-01-02', title: '동행부 임원교제', officerType: '동행부 임원교제', officerTypeId: 'dept_off', body: '임원 나눔', createdAt: 2 }));
    await set('together_fellowship/o62_2', Object.assign({}, recBase, { type: 'officer', date: '2027-01-01', title: '동행부 임원교제', officerType: '동행부 임원교제', officerTypeId: 'dept_off', body: '임원 나눔', createdAt: 3 }));
    await set('together_fellowship/o62_3', Object.assign({}, recBase, { type: 'officer', date: '2027-01-03', title: '동행부 임원교제', officerType: '동행부 임원교제', officerTypeId: 'dept_off', body: '임원 나눔', createdAt: 1 }));
    await set('together_fellowship/v62_1', Object.assign({}, recBase, { type: 'visit', date: '2027-02-02', title: '이성도', body: '심방 나눔', createdAt: 5 }));
    await set('together_fellowship/v62_2', Object.assign({}, recBase, { type: 'visit', date: '2027-02-01', title: '김성도', body: '심방 나눔', createdAt: 9 }));
    await set('together_members', {
      m_b62_a: { name: '김가', gender: 'b', role: '', active: true, order: 1, duesType: 'worker' },
      m_b62_b: { name: '김나', gender: 's', role: '', active: true, order: 2, duesType: 'worker', duesTypeHistory: [{ type: 'worker', effectiveDate: '2026-01-01' }, { type: 'nonworker', effectiveDate: '2026-03-01' }] },
      m_b62_c: { name: '김다', gender: 'b', role: '', active: true, order: 3, duesType: 'worker' }
    });
    await set('together_accounting', {
      duesPaid: { '2026': { m_b62_c: { '1': { paid: true, paidYm: '2026-12', amount: 10000, type: 'worker', paidAt: 1 }, '2': { paid: true, paidYm: '2026-12', amount: 10000, type: 'worker', paidAt: 1 } } } },
      ai_b62_c: { id: 'ai_b62_c', type: 'income', date: '2026-12-01', ledgerYm: '2026-12', title: '이전 제목', amount: 20000, memo: '회비 납입 현황 자동 연동', source: 'dues', duesRef: { year: '2026', memberId: 'm_b62_c', paidYm: '2026-12' }, createdAt: 1, updatedAt: 1 },
      ai_b62_orphan: { id: 'ai_b62_orphan', type: 'income', date: '2026-11-01', ledgerYm: '2026-11', title: '고아 회비', amount: 10000, memo: '회비 납입 현황 자동 연동', source: 'dues', duesRef: { year: '2026', memberId: 'm_b62_a', paidYm: '2026-11' }, createdAt: 2, updatedAt: 2 },
      inc_b62_manual: { id: 'inc_b62_manual', type: 'income', date: '2026-12-05', ledgerYm: '2026-12', title: '수동 헌금', amount: 5000, memo: '', source: '', createdAt: 3 }
    });
  });
  await sleep(700);

  /* ---------- 1) 부서교제 포스터 폼 간소화 + 연결 일정 교체 저장 ---------- */
  await page.evaluate(() => { TG.app.go('fellowship'); TG.fellowship.setType('dept'); TG.fellowship.openForm('dept', 'rec_b62_dept'); });
  await page.waitForSelector('.fp-ov #fpEventIn', { timeout: 6000 });
  await sleep(350);
  const pf = await page.evaluate(() => {
    const txt = (id) => { const el = document.getElementById(id); return el ? el.textContent.trim() : null; };
    const get = (id) => !!document.getElementById(id);
    return {
      fpTitle: get('fpTitle'), fpPlace: get('fpPlace'), fpGrpRecord: get('fpGrpRecord'), fpOffBox: get('fpOffBox'),
      formHasOff: (document.querySelector('.fp-form') || { textContent: '' }).textContent.indexOf('포스터 미반영') >= 0,
      formHasOnly: (document.querySelector('.fp-form') || { textContent: '' }).textContent.indexOf('교제록에만 저장') >= 0,
      eventBoxInGroup: !!document.querySelector('#fpGrpPoster #fpEventBox'),
      cur: txt('fEvCurTxt'), hasReplace: get('fEvReplaceBtn'), hasUnlink: get('fEvUnlinkBtn'),
      hasSelect: get('fExistingEvent'), hasAlso: get('fAlsoEvent'), hasEventType: get('fEventType'),
      grpHeader: (document.querySelector('#fpGrpPoster .fp-grpt') || { textContent: '' }).textContent
    };
  });
  results['poster_form_' + tag] = pf;
  check(!pf.fpTitle && !pf.fpPlace && !pf.fpGrpRecord && !pf.fpOffBox, tag + ' 포스터 폼 — 제목·장소 입력칸·포스터 미반영 박스 제거');
  check(!pf.formHasOff && !pf.formHasOnly, tag + ' 포스터 폼 문구 — 「포스터 미반영」「교제록에만 저장」 없음');
  check(pf.eventBoxInGroup && pf.grpHeader === '🖼️ 포스터에 바로 반영되는 항목', tag + ' 연동된 일정 한 줄은 모임 정보(포스터 반영 그룹) 안에 표시');
  check(pf.cur === '📅 3/6 (토) 3월 부서교제' && pf.hasReplace && pf.hasUnlink && !pf.hasSelect && !pf.hasAlso && !pf.hasEventType, tag + ' 연동된 일정 한 줄 «' + pf.cur + '» + 교체·연동 해제만 · 드롭다운/함께 등록/일정 종류 없음');
  await page.evaluate(() => { const b = document.getElementById('fpEventBox'); if (b) b.scrollIntoView({ block: 'center' }); });
  await sleep(250);
  await overflow('부서교제 포스터 폼 간소화');
  await shot('poster_clean_1225_62_390.png');
  await click('#fEvReplaceBtn'); await sleep(250);
  const repSel = await page.evaluate(() => { const s = document.getElementById('fExistingEvent'); return s ? Array.from(s.options).map((o) => o.value) : []; });
  check(repSel.indexOf('ev_b62_d2') >= 0, tag + ' 교체 클릭 → 교체 후보 드롭다운에 ev_b62_d2');
  await page.select('#fExistingEvent', 'ev_b62_d2'); await sleep(300);
  const afterPick = await page.evaluate(() => ({ cur: (document.getElementById('fEvCurTxt') || {}).textContent, date: (document.getElementById('fpDate') || {}).value, fpPlace: !!document.getElementById('fpPlace'), content: (document.getElementById('fpContent') || {}).value }));
  results['poster_afterPick_' + tag] = afterPick;
  check(afterPick.cur === '📅 4/10 (토) 4월 부서교제' && afterPick.date === '2027-04-10' && !afterPick.fpPlace, tag + ' 교체 선택 → 새 일정 표시·날짜 반영 · 장소 입력칸 없음');
  check(afterPick.content === '2027년 4월 10일 (토) 4월 부서교제\n은혜 나눔', tag + ' 교체 시 교제 내용 첫 줄 = 새 일정 제목 · 본문 보존');
  await page.evaluate(() => { window.__writes.length = 0; });
  await click('#fpDbSave');
  await wait(() => !document.querySelector('.fp-ov'), null, 8000);
  await sleep(450);
  const savedRec = await dbGet('together_fellowship/rec_b62_dept');
  results['poster_saved_' + tag] = savedRec;
  check(savedRec && savedRec.title === '4월 부서교제' && savedRec.place === '카페' && savedRec.eventId === 'ev_b62_d2', tag + ' 저장 → 연결 일정 제목·장소 자동 사용 · eventId ev_b62_d2');
  check((await dbGet('together_events/ev_b62_d2/fellowshipId')) === 'rec_b62_dept' && !(await dbGet('together_events/ev_b62_d1/fellowshipId')), tag + ' 교체 후 새 일정 fellowshipId 연결 · 옛 일정 정리');

  /* ---------- 2) 임원교제·심방교제 카드 순번 1번 통일 ---------- */
  await page.evaluate(() => { TG.app.go('fellowship'); TG.fellowship.setType('officer'); });
  await sleep(350);
  const offBadge = await page.evaluate(() => {
    const q = (id) => { const el = document.getElementById(id); return el ? el.textContent.trim() : null; };
    return { n1: q('fOffNo_o62_2'), n2: q('fOffNo_o62_1'), n3: q('fOffNo_o62_3'), titles: Array.from(document.querySelectorAll('.fcard-title')).map((e) => e.textContent.replace(/\s+/g, ' ').trim()) };
  });
  results['officer_badges_' + tag] = offBadge;
  check(offBadge.n1 === '1번' && offBadge.n2 === '2번' && offBadge.n3 === '3번' && offBadge.titles.every((t) => t.indexOf('#') < 0), tag + ' 임원교제 카드 순번 「1번·2번·3번」(# 표기 0) → ' + offBadge.titles.join(' | '));
  await overflow('임원교제 카드 순번');
  await shot('seq_badge_1225_62_390.png');
  await page.evaluate(() => { TG.fellowship.setType('visit'); });
  await sleep(350);
  const visBadge = await page.evaluate(() => {
    const q = (id) => { const el = document.getElementById(id); return el ? el.textContent.trim() : null; };
    const F = TG.fellowship;
    return { n1: q('fVisitNo_v62_2'), n2: q('fVisitNo_v62_1'), copy1: F.visitCopyText(TG.data.together_fellowship.v62_2, F.visitNumberMap().v62_2).split('\n')[0], copy2: F.visitCopyText(TG.data.together_fellowship.v62_1, F.visitNumberMap().v62_1).split('\n')[0], hasCopyBtn: !!document.getElementById('fVisitCopy_v62_2') };
  });
  results['visit_badges_' + tag] = visBadge;
  check(visBadge.n1 === '1번' && visBadge.n2 === '2번', tag + ' 심방교제 카드 순번 「1번·2번」(날짜순 · 부서교제와 같은 배지)');
  check(visBadge.copy1 === '첫번째 심방 김성도' && visBadge.copy2 === '두번째 심방 이성도' && visBadge.hasCopyBtn, tag + ' 심방 밴드 복사 한글 서수 유지 («' + visBadge.copy1 + '» · «' + visBadge.copy2 + '»)');
  await overflow('심방교제 카드 순번');

  /* ---------- 3) 회비 납입 현황 다중 체크 저장 — 평탄 PATCH 2방 + 고아 자동 정리 ---------- */
  await page.evaluate(() => { TG.app.go('accounting'); TG.accounting.setView('dues'); });
  await page.waitForSelector('#duesEditBtn', { timeout: 6000 });
  await sleep(300);
  await click('#duesEditBtn');
  await page.waitForSelector('#duesSaveBtn', { timeout: 6000 });
  await sleep(250);
  await page.evaluate(() => {
    const A = TG.accounting;
    [1, 2, 3, 4, 5, 6, 7, 8].forEach((mo) => A.toggleDuesCell('m_b62_a', mo));
    [1, 2, 3, 4].forEach((mo) => A.toggleDuesCell('m_b62_b', mo));
    A.toggleDuesCell('m_b62_c', 2);
    window.__writes.length = 0;
  });
  await overflow('회비 납입 현황 편집');
  await click('#duesSaveBtn');
  await wait(() => TG.accounting.duesEdit === null, null, 8000);
  await sleep(500);
  const wRes = await page.evaluate(() => JSON.parse(JSON.stringify({ writes: window.__writes, toast: (document.getElementById('toastRoot') || {}).textContent || '' })));
  results['dues_writes_' + tag] = wRes;
  const writes = wRes.writes;
  check(writes.length === 2 && writes[0].m === 'PATCH' && writes[0].p === 'together_accounting/duesPaid/2026' && writes[1].m === 'PATCH' && writes[1].p === 'together_accounting', tag + ' 회비 저장 — 평탄 PATCH 2방(duesPaid/<해> 1 + 수입 1) · PUT/DELETE 0 → ' + writes.map((x) => x.m + ' ' + x.p).join(' / '));
  const dpKeys = writes[0] ? Object.keys(writes[0].body) : [];
  check(dpKeys.length === 13 && dpKeys.every((k) => /^m_b62_[abc]\/\d+$/.test(k)) && writes[0].body['m_b62_c/2'] === null && writes[0].body['m_b62_b/3'].amount === 5000, tag + ' duesPaid PATCH = mid/mo 평탄 키 13개(12칸 추가 + 1칸 null 취소) · 전환일 단가 반영');
  const acc = await dbGet('together_accounting');
  const autoIn = Object.values(acc).filter((v) => v && v.source === 'dues');
  results['dues_after_' + tag] = { auto: autoIn.map((v) => ({ id: v.id, title: v.title, amount: v.amount, ref: v.duesRef })), orphan: acc.ai_b62_orphan || null, manual: !!acc.inc_b62_manual };
  check(autoIn.length === 3 && !!autoIn.find((v) => v.duesRef.memberId === 'm_b62_a' && v.title === '김가b 1-8월 회비 납입' && v.amount === 80000), tag + ' 자동 수입 생성 — 김가b 1-8월 · 80,000원');
  check(!!autoIn.find((v) => v.duesRef.memberId === 'm_b62_b' && v.title === '김나s 1-4월 회비 납입' && v.amount === 30000), tag + ' 자동 수입 생성 — 김나s 1-2월 직장인 + 3-4월 비직장인 = 30,000원');
  check(acc.ai_b62_c && acc.ai_b62_c.title === '김다b 1월 회비 납입' && acc.ai_b62_c.amount === 10000, tag + ' 기존 자동 수입 갱신(중복 0) — 김다b 1월만 10,000원');
  check(!acc.ai_b62_orphan && !!acc.inc_b62_manual, tag + ' 고아 source:dues 레코드 자동 삭제 · 수동 수입 보존');
  check(wRes.toast.indexOf('회비 납입 현황을 저장했습니다') >= 0, tag + ' 저장 토스트 표시');
  await overflow('회비 납입 현황 저장 후');

  /* ---------- 4) 버전 · 콘솔 에러 ---------- */
  const ver = await page.evaluate(() => TG.VERSION);
  check(ver === '1225-62', tag + ' 앱 버전 1225-62 (' + ver + ')');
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
  console.log('\n=== 1225-62 포스터 정리·순번 통일·회비 고속 저장 브라우저 검증: ' + passed + ' 통과, ' + failed + ' 실패 · 콘솔에러 ' + results.errors.length + ' · 스크린샷 ' + results.shots.length + '장 ===');
  process.exit(failed || results.errors.length ? 1 : 0);
})().catch((e) => { console.error('브라우저 테스트 예외:', e); fs.writeFileSync(REPORT, JSON.stringify(Object.assign({ error: String((e && e.stack) || e) }, results), null, 2)); process.exit(1); });
