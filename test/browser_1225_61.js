// 1225-61 브라우저 검증 — 동행부(TOGETHER): 교제록 일정 연동 해제·교체 + 교제내용 양방향 연동 + 월간교제록 일정 우선
//  viewport: 390×844 · 1280×900
//  - 부서교제 포스터: 연결 표시(📅 M/D (요일) 제목) + 교체·연동 해제 버튼 → 교체 드롭다운 → 새 일정 eventId 평탄 PATCH · body/people/photos 보존
//  - 임원교제·심방교제 폼: 같은 연결 표시·교체·연동 해제(모달) · 끊긴 eventId 표시「연결된 일정 없음 (삭제됨)」·해제
//  - 월간교제록: 달력 일정만(미연동 교제록 제외) · 연결 교제록 순수 교제내용
//  - 가로 넘침 0 · 콘솔 에러 0 · 대표 스크린샷 저장 (test/shots/event_relink_1225_61_*.png, event_relink_poster_1225_61_*.png)
// usage: node test/browser_1225_61.js
const fs = require('fs');
const path = require('path');
const http = require('http');
const puppeteer = require('/workspace/uilab/node_modules/puppeteer');

const ROOT = path.join(__dirname, '..');
const OUT = path.join(__dirname, 'shots');
const REPORT = path.join(__dirname, 'event_relink_1225_61_report.json');
const CHROME = '/workspace/.cache/puppeteer/chrome/linux-160.0.8195.19/chrome-linux64/chrome';
const TINY = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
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
  window.__db = db; window.__net = []; window.__patches61 = [];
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
    let body = null;
    try {
      if (m === 'GET') body = getPath(p);
      else if (m === 'PUT') { const v = opt.body ? JSON.parse(opt.body) : null; setPath(p, v); body = v; }
      /* 실제 Firebase RTDB PATCH와 동일한 얕은(shallow) multi-path 반영 */
      else if (m === 'PATCH') { const v = JSON.parse(opt.body); window.__patches61.push({ p, keys: Object.keys(v), body: v }); for (const k of Object.keys(v)) setPath(p + '/' + k, v[k]); body = getPath(p); }
      else if (m === 'DELETE') { setPath(p, null); body = null; }
      else if (m === 'POST') { const v = JSON.parse(opt.body); const key = 'p' + String(++seq).padStart(3, '0'); setPath(p + '/' + key, v); body = { name: key }; }
    } catch (e) { return Promise.resolve({ ok: false, status: 500, json: () => Promise.resolve({ error: String(e) }) }); }
    return Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve(JSON.parse(JSON.stringify(body))) });
  };
}

const results = { checks: [], errors: [], shots: [] };
function check(ok, msg) { results.checks.push({ ok: !!ok, msg }); console.log('  ' + (ok ? '✓' : '✗') + ' ' + msg); }

async function runViewport(browser, base, w, h, tag) {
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
  const clearToast = async () => { await page.evaluate(() => { const t = document.getElementById('toastRoot'); if (t) t.innerHTML = ''; }); };
  const linkState = () => page.evaluate(() => {
    const cur = document.getElementById('fEvCurTxt');
    const rep = document.getElementById('fEvReplaceBtn');
    const unl = document.getElementById('fEvUnlinkBtn');
    const sel = document.getElementById('fExistingEvent');
    const box = document.getElementById('fEventLink');
    const r = rep ? rep.getBoundingClientRect() : null;
    return {
      text: cur ? cur.textContent.trim() : null,
      status: box ? box.getAttribute('data-status') : null,
      hasReplace: !!rep, replaceText: rep ? rep.textContent.trim() : '',
      hasUnlink: !!unl, unlinkText: unl ? unl.textContent.trim() : '',
      replaceInView: r ? (r.left >= -1 && r.right <= window.innerWidth + 1) : false,
      hasSelect: !!sel,
      opts: sel ? Array.from(sel.options).map((o) => ({ v: o.value, t: o.textContent.trim(), dis: o.disabled })) : []
    };
  });
  const dbRec = (id) => page.evaluate((rid) => { const r = (window.__db.together_fellowship || {})[rid] || null; return r ? JSON.parse(JSON.stringify(r)) : null; }, id);
  const dbEv = (id) => page.evaluate((eid) => { const e = (window.__db.together_events || {})[eid] || null; return e ? JSON.parse(JSON.stringify(e)) : null; }, id);
  const clearPatches = () => page.evaluate(() => { window.__patches61.length = 0; });
  const patchList = () => page.evaluate(() => JSON.parse(JSON.stringify(window.__patches61)));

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
  await page.evaluate(async (TINY) => {
    const me = TG.auth.me();
    const set = (p, v) => TG.db.set(p, v);
    await set('together_events/_types', [
      { id: 'church', name: '교회', color: '#2563eb', bg: '#dbeafe' },
      { id: 'youth', name: '청년회', color: '#16a34a', bg: '#dcfce7' },
      { id: 'together', name: '동행부', color: '#7c3aed', bg: '#ede9fe' },
      { id: 'nation', name: '전국', color: '#d97706', bg: '#fef3c7' }
    ]);
    const evBase = { typeId: 'together', end: '', time: '', place: '', note: '', checklist: [], author: '최성영', authorKey: me.key, createdAt: 700 };
    await set('together_events/ev_b61_d1', Object.assign({}, evBase, { title: '3월 부서교제', start: '2027-03-06', place: '청년부실', fellowshipNote: '은혜 나눔', note: '일정 메모 원본', checklist: [{ text: '준비물', done: true }], fellowshipId: 'rec_b61_dept', createdAt: 711 }));
    await set('together_events/ev_b61_d2', Object.assign({}, evBase, { title: '4월 부서교제', start: '2027-04-10', place: '카페', fellowshipNote: '새 나눔', createdAt: 712 }));
    await set('together_events/ev_b61_o1', Object.assign({}, evBase, { title: '임원교제 3월', start: '2027-03-07', place: '2층 회의실', fellowshipNote: '임원 나눔', fellowshipId: 'rec_b61_off', createdAt: 721 }));
    await set('together_events/ev_b61_o2', Object.assign({}, evBase, { title: '임원교제 4월', start: '2027-04-11', place: '3층', fellowshipNote: '임원 새 나눔', createdAt: 722 }));
    await set('together_events/ev_b61_v1', Object.assign({}, evBase, { title: '부서심방 김성도', start: '2027-03-08', place: '자택', fellowshipNote: '격려의 시간', fellowshipId: 'rec_b61_visit', createdAt: 731 }));
    await set('together_events/ev_b61_v2', Object.assign({}, evBase, { title: '부서심방 박성도', start: '2027-04-12', place: '카페', fellowshipNote: '새 격려', createdAt: 732 }));
    const recBase = { people: [], photos: [], author: '최성영', authorKey: me.key, createdAt: 800 };
    await set('together_fellowship/rec_b61_dept', Object.assign({}, recBase, { type: 'dept', date: '2027-03-06', title: '3월 부서교제', place: '청년부실', body: '2027년 3월 6일 (토) 3월 부서교제\n은혜 나눔', people: ['김형제b', '박자매s'], photos: [TINY], eventId: 'ev_b61_d1' }));
    await set('together_fellowship/rec_b61_off', Object.assign({}, recBase, { type: 'officer', date: '2027-03-07', title: '동행부 임원교제', officerType: '동행부 임원교제', officerTypeId: 'dept_off', place: '2층 회의실', body: '임원교제 3월\n임원 나눔', people: ['김회장b'], photos: [TINY], eventId: 'ev_b61_o1' }));
    await set('together_fellowship/rec_b61_visit', Object.assign({}, recBase, { type: 'visit', date: '2027-03-08', title: '부서심방 김성도', place: '자택', body: '부서심방 김성도\n격려의 시간', people: ['김성도'], photos: [TINY], eventId: 'ev_b61_v1' }));
    await set('together_fellowship/rec_b61_off_dang', Object.assign({}, recBase, { type: 'officer', date: '2027-03-09', title: '동행부 임원교제', officerType: '동행부 임원교제', officerTypeId: 'dept_off', body: '끊긴 임원 본문', people: ['최임원b'], photos: [], eventId: 'ev_b61_gone' }));
    await set('together_fellowship/rec_b61_unlinked_dept', Object.assign({}, recBase, { type: 'dept', date: '2027-03-20', title: '미연동 부서교제록', body: '미연동 부서 내용', createdAt: 801 }));
    await set('together_fellowship/rec_b61_unlinked_off', Object.assign({}, recBase, { type: 'officer', date: '2027-03-21', title: '미연동 임원교제록', officerType: '동행부 임원교제', body: '미연동 임원 내용', createdAt: 802 }));
    await set('together_fellowship/rec_b61_unlinked_visit', Object.assign({}, recBase, { type: 'visit', date: '2027-03-22', title: '미연동 심방교제록', people: ['최성도'], body: '미연동 심방 내용', createdAt: 803 }));
  }, TINY);
  await sleep(700);

  /* ---------- 1) 월간교제록 — 달력 일정만 · 미연동 교제록 제외 · 연결 교제록 순수 내용 ---------- */
  const md = await page.evaluate(() => {
    const m = TG.fellowship.monthlyData('2027-03');
    return { dept: m.curDeptLines, off: m.curOfficerLines, visit: m.curVisitLines, counts: [m.curDeptCount, m.curOfficerCount, m.curVisitCount] };
  });
  results['monthly_' + tag] = md;
  check(md.dept.join('|') === '3/6 (토) 3월 부서교제 — 은혜 나눔', tag + ' 월간 부서교제 = 달력 일정만(미연동 3/20 제외) · 연결 교제록 순수 교제내용 → ' + md.dept.join(' | '));
  check(md.off.join('|') === '3/7 (일) 임원교제 3월 — 임원 나눔', tag + ' 월간 임원교제 = 달력 일정만(미연동 3/21 제외) → ' + md.off.join(' | '));
  check(md.visit.join('|') === '3/8 (월) 김성도 — 격려의 시간', tag + ' 월간 부서심방 = 달력 일정만(미연동 3/22 제외) → ' + md.visit.join(' | '));

  /* ---------- 2) 부서교제 포스터 — 연결 표시 + 교체 ---------- */
  await page.evaluate(() => { TG.app.go('fellowship'); TG.fellowship.setType('dept'); TG.fellowship.openForm('dept', 'rec_b61_dept'); });
  await page.waitForSelector('.fp-ov #fpEventIn', { timeout: 6000 });
  await sleep(350);
  const stD = await linkState();
  results['dept_linked_' + tag] = stD;
  check(stD.text === '📅 3/6 (토) 3월 부서교제', tag + ' 부서교제 포스터 연결 표시 = «' + stD.text + '»');
  check(stD.hasReplace && stD.replaceText === '교체' && stD.hasUnlink && stD.unlinkText === '연동 해제' && stD.replaceInView, tag + ' 부서교제 포스터 교체·연동 해제 버튼 화면 안에 표시');
  check(!stD.hasSelect, tag + ' 연결된 상태에서는 선택 드롭다운 숨김');
  await click('#fEvReplaceBtn'); await sleep(250);
  const stD2 = await linkState();
  results['dept_pick_' + tag] = stD2;
  check(stD2.hasSelect && stD2.opts.some((o) => o.v === 'ev_b61_d2') && !stD2.opts.some((o) => o.v === 'ev_b61_d1' && !o.dis) && stD2.opts.some((o) => o.v === '' && o.t === '연결 안 함'), tag + ' 교체 클릭 → 다른 일정 후보(ev_b61_d2) + 「연결 안 함」 · 현재 연결 일정은 후보 제외');
  await overflow('부서교제 포스터 교체 드롭다운');
  await shot('event_relink_poster_1225_61_' + tag + '.png');
  await page.select('#fExistingEvent', 'ev_b61_d2'); await sleep(300);
  const stD3 = await linkState();
  const afterPickD = await page.evaluate(() => ({ date: document.getElementById('fpDate').value, place: document.getElementById('fpPlace').value, content: document.getElementById('fpContent').value, names: document.getElementById('fpNames').value, names2: document.getElementById('fpNames2').value }));
  results['dept_afterPick_' + tag] = Object.assign({ state: stD3 }, afterPickD);
  check(stD3.text === '📅 4/10 (토) 4월 부서교제', tag + ' 부서교제 교체 선택 → 새 일정 표시 «' + stD3.text + '»');
  check(afterPickD.date === '2027-04-10' && afterPickD.place === '카페', tag + ' 교체 시 날짜·장소 새 일정 기준 (' + afterPickD.date + ', ' + afterPickD.place + ')');
  check(afterPickD.content.indexOf('은혜 나눔') >= 0 && afterPickD.names.indexOf('김형제b') >= 0 && afterPickD.names2.indexOf('박자매s') >= 0, tag + ' 교체해도 교제내용·참석자 보존');
  await clearPatches();
  await click('#fpDbSave');
  await wait(() => !document.querySelector('.fp-ov'), null, 8000);
  await sleep(450);
  const recD = await dbRec('rec_b61_dept');
  const evD1 = await dbEv('ev_b61_d1');
  const evD2 = await dbEv('ev_b61_d2');
  const pD = await patchList();
  results['dept_saved_' + tag] = { rec: recD, d1: evD1 ? { fellowshipId: evD1.fellowshipId || null, title: evD1.title, start: evD1.start, place: evD1.place, fellowshipNote: evD1.fellowshipNote, note: evD1.note } : null, d2: evD2 ? { fellowshipId: evD2.fellowshipId || null, fellowshipNote: evD2.fellowshipNote } : null };
  check(recD && recD.eventId === 'ev_b61_d2', tag + ' 부서교제 교체 저장 → eventId = ev_b61_d2');
  const flatD = pD.filter((p) => p.p === 'together_fellowship' && Object.prototype.hasOwnProperty.call(p.body, 'rec_b61_dept/eventId'));
  check(flatD.length === 1 && flatD[0].body['rec_b61_dept/eventId'] === 'ev_b61_d2' && flatD[0].keys.every((k) => k.indexOf('/') > 0), tag + ' 부서교제 교체 PATCH = 평탄 키 rec_b61_dept/eventId 1개');
  check(evD1 && evD1.title === '3월 부서교제' && evD1.start === '2027-03-06' && evD1.place === '청년부실' && evD1.fellowshipNote === '은혜 나눔' && evD1.note === '일정 메모 원본' && !evD1.fellowshipId, tag + ' 옛 일정 원본 100% 보존 · fellowshipId 만 정리');
  check(evD2 && evD2.fellowshipId === 'rec_b61_dept' && evD2.title === '4월 부서교제' && evD2.start === '2027-04-10', tag + ' 새 일정 원본 보존 · fellowshipId = 교제록');
  check(recD && JSON.stringify(recD.people) === JSON.stringify(['김형제b', '박자매s']) && JSON.stringify(recD.photos) === JSON.stringify([TINY]) && recD.body.indexOf('은혜 나눔') >= 0, tag + ' 부서교제 교체 저장 — 본문·참석자·사진 100% 보존');

  /* ---------- 3) 부서교제 포스터 — 연동 해제 버튼 ---------- */
  await page.evaluate(() => TG.fellowship.openForm('dept', 'rec_b61_dept'));
  await page.waitForSelector('.fp-ov #fpEventIn', { timeout: 6000 }); await sleep(300);
  const stD4 = await linkState();
  check(stD4.text === '📅 4/10 (토) 4월 부서교제', tag + ' 다시 연 부서교제 — 저장된 새 연결 표시');
  await click('#fEvUnlinkBtn'); await sleep(250);
  const stD5 = await linkState();
  check(stD5.text === '연결 안 함', tag + ' 「연동 해제」 클릭 → 연결 안 함 표시');
  await clearPatches();
  await click('#fpDbSave');
  await wait(() => !document.querySelector('.fp-ov'), null, 8000);
  await sleep(450);
  const recD2 = await dbRec('rec_b61_dept');
  const evD2b = await dbEv('ev_b61_d2');
  const pD2 = await patchList();
  const flatD2 = pD2.filter((p) => p.p === 'together_fellowship' && Object.prototype.hasOwnProperty.call(p.body, 'rec_b61_dept/eventId'));
  results['dept_unlinked_' + tag] = { eventId: recD2 && recD2.eventId, body: recD2 && recD2.body, people: recD2 && recD2.people, photos: recD2 && recD2.photos, d2FellowshipId: evD2b && (evD2b.fellowshipId || null), patch: flatD2[0] ? flatD2[0].body : null };
  check(recD2 && !recD2.eventId && !evD2b.fellowshipId, tag + ' 부서교제 연동 해제 저장 → eventId·fellowshipId 해제');
  check(flatD2.length === 1 && flatD2[0].body['rec_b61_dept/eventId'] === null, tag + ' 연동 해제 PATCH = 평탄 키 rec_b61_dept/eventId: null');
  check(recD2 && recD2.body.indexOf('은혜 나눔') >= 0 && JSON.stringify(recD2.people) === JSON.stringify(['김형제b', '박자매s']) && JSON.stringify(recD2.photos) === JSON.stringify([TINY]), tag + ' 연동 해제 후에도 본문·참석자·사진 100% 보존');
  check(evD2b && evD2b.title === '4월 부서교제' && evD2b.start === '2027-04-10' && evD2b.place === '카페', tag + ' 연동 해제 후에도 일정 원본 보존');

  /* ---------- 4) 임원교제 폼 — 연결 표시 + 교체 + 연동 해제 ---------- */
  await page.evaluate(() => TG.fellowship.openForm('officer', 'rec_b61_off'));
  await page.waitForSelector('#fEventLinkBox #fEvCurTxt', { timeout: 6000 }); await sleep(300);
  const stO = await linkState();
  results['off_linked_' + tag] = stO;
  check(stO.text === '📅 3/7 (일) 임원교제 3월', tag + ' 임원교제 폼 연결 표시 = «' + stO.text + '»');
  check(stO.hasReplace && stO.replaceText === '교체' && stO.hasUnlink && stO.unlinkText === '연동 해제' && stO.replaceInView, tag + ' 임원교제 폼 교체·연동 해제 버튼 화면 안에 표시');
  await click('#fEvReplaceBtn'); await sleep(250);
  const stO2 = await linkState();
  check(stO2.hasSelect && stO2.opts.some((o) => o.v === 'ev_b61_o2'), tag + ' 임원교제 교체 드롭다운에 다른 임원 일정(ev_b61_o2) 포함');
  await overflow('임원교제 폼 교체 드롭다운');
  await shot('event_relink_1225_61_' + tag + '.png');
  await page.select('#fExistingEvent', 'ev_b61_o2'); await sleep(300);
  const stO3 = await linkState();
  const afterPickO = await page.evaluate(() => ({ date: document.getElementById('fDate').value, place: document.getElementById('fPlace').value, body: document.getElementById('fBody').value }));
  results['off_afterPick_' + tag] = Object.assign({ state: stO3 }, afterPickO);
  check(stO3.text === '📅 4/11 (일) 임원교제 4월', tag + ' 임원교제 교체 선택 → 새 일정 표시 «' + stO3.text + '»');
  check(afterPickO.date === '2027-04-11' && afterPickO.place === '3층' && afterPickO.body === '임원교제 3월\n임원 나눔', tag + ' 임원교제 교체 — 날짜·장소 새 일정 · 본문 100% 보존');
  await clearPatches();
  await click('#fSaveBtn');
  await wait(() => !document.getElementById('fSaveBtn'), null, 8000);
  await sleep(450);
  const recO = await dbRec('rec_b61_off');
  const evO1 = await dbEv('ev_b61_o1');
  const evO2 = await dbEv('ev_b61_o2');
  const pO = await patchList();
  results['off_saved_' + tag] = { rec: recO, o1: evO1 ? { fellowshipId: evO1.fellowshipId || null, title: evO1.title, start: evO1.start, place: evO1.place, fellowshipNote: evO1.fellowshipNote } : null, o2: evO2 ? { fellowshipId: evO2.fellowshipId || null, fellowshipNote: evO2.fellowshipNote } : null };
  check(recO && recO.eventId === 'ev_b61_o2' && recO.body === '임원교제 3월\n임원 나눔' && JSON.stringify(recO.people) === JSON.stringify(['김회장b']) && JSON.stringify(recO.photos) === JSON.stringify([TINY]), tag + ' 임원교제 교체 저장 → eventId = ev_b61_o2 · 본문·참석자·사진 100% 보존');
  const flatO = pO.filter((p) => p.p === 'together_fellowship' && Object.prototype.hasOwnProperty.call(p.body, 'rec_b61_off/eventId'));
  check(flatO.length === 1 && flatO[0].body['rec_b61_off/eventId'] === 'ev_b61_o2', tag + ' 임원교제 교체 PATCH = 평탄 키 rec_b61_off/eventId → ev_b61_o2');
  check(evO1 && evO1.title === '임원교제 3월' && evO1.start === '2027-03-07' && evO1.place === '2층 회의실' && evO1.fellowshipNote === '임원 나눔' && !evO1.fellowshipId, tag + ' 임원교제 옛 일정 원본 보존 · fellowshipId 정리');
  check(evO2 && evO2.fellowshipId === 'rec_b61_off' && evO2.title === '임원교제 4월' && evO2.start === '2027-04-11', tag + ' 임원교제 새 일정 원본 보존 · fellowshipId = 교제록');
  check(evO2 && evO2.fellowshipNote === '임원교제 3월\n임원 나눔', tag + ' 임원교제록 교제내용 → 새 일정 fellowshipNote 자동 반영');

  /* 임원교제 — 연동 해제 버튼 */
  await page.evaluate(() => TG.fellowship.openForm('officer', 'rec_b61_off'));
  await page.waitForSelector('#fEventLinkBox #fEvCurTxt', { timeout: 6000 }); await sleep(300);
  await click('#fEvUnlinkBtn'); await sleep(250);
  const stO4 = await linkState();
  check(stO4.text === '연결 안 함', tag + ' 임원교제 「연동 해제」 → 연결 안 함 표시');
  await clearPatches();
  await click('#fSaveBtn');
  await wait(() => !document.getElementById('fSaveBtn'), null, 8000);
  await sleep(450);
  const recO2 = await dbRec('rec_b61_off');
  const evO2b = await dbEv('ev_b61_o2');
  const pO2 = await patchList();
  const flatO2 = pO2.filter((p) => p.p === 'together_fellowship' && Object.prototype.hasOwnProperty.call(p.body, 'rec_b61_off/eventId'));
  check(recO2 && !recO2.eventId && !evO2b.fellowshipId && flatO2.length === 1 && flatO2[0].body['rec_b61_off/eventId'] === null, tag + ' 임원교제 연동 해제 저장 → eventId: null 평탄 PATCH · fellowshipId 해제');
  check(recO2 && recO2.body === '임원교제 3월\n임원 나눔' && JSON.stringify(recO2.people) === JSON.stringify(['김회장b']), tag + ' 임원교제 연동 해제 — 본문·참석자 보존');

  /* ---------- 5) 심방교제 폼 — 교체 + 연동 해제 · 끊긴 연결 ---------- */
  await page.evaluate(() => TG.fellowship.openForm('visit', 'rec_b61_visit'));
  await page.waitForSelector('#fEventLinkBox #fEvCurTxt', { timeout: 6000 }); await sleep(300);
  const stV = await linkState();
  check(stV.text === '📅 3/8 (월) 부서심방 김성도' && stV.hasReplace && stV.hasUnlink, tag + ' 심방교제 폼 연결 표시 «' + stV.text + '» · 교체·연동 해제 버튼');
  await click('#fEvReplaceBtn'); await sleep(250);
  const stV2 = await linkState();
  check(stV2.hasSelect && stV2.opts.some((o) => o.v === 'ev_b61_v2'), tag + ' 심방교제 교체 드롭다운에 다른 심방 일정(ev_b61_v2) 포함');
  await page.select('#fExistingEvent', 'ev_b61_v2'); await sleep(300);
  const stV3 = await linkState();
  const afterPickV = await page.evaluate(() => ({ date: document.getElementById('fDate').value, place: document.getElementById('fPlace').value, title: document.getElementById('fTitle').value, body: document.getElementById('fBody').value }));
  check(stV3.text === '📅 4/12 (월) 부서심방 박성도' && afterPickV.date === '2027-04-12' && afterPickV.place === '카페' && afterPickV.title === '부서심방 김성도' && afterPickV.body === '부서심방 김성도\n격려의 시간', tag + ' 심방교제 교체 선택 — 새 일정 표시·날짜·장소 반영 · 제목·본문 보존');
  await clearPatches();
  await click('#fSaveBtn');
  await wait(() => !document.getElementById('fSaveBtn'), null, 8000);
  await sleep(450);
  const recV = await dbRec('rec_b61_visit');
  const evV1 = await dbEv('ev_b61_v1');
  const evV2 = await dbEv('ev_b61_v2');
  const pV = await patchList();
  const flatV = pV.filter((p) => p.p === 'together_fellowship' && Object.prototype.hasOwnProperty.call(p.body, 'rec_b61_visit/eventId'));
  results['visit_saved_' + tag] = { rec: recV, v1: evV1 ? { fellowshipId: evV1.fellowshipId || null } : null, v2: evV2 ? { fellowshipId: evV2.fellowshipId || null } : null };
  check(recV && recV.eventId === 'ev_b61_v2' && recV.body === '부서심방 김성도\n격려의 시간' && JSON.stringify(recV.people) === JSON.stringify(['김성도']) && JSON.stringify(recV.photos) === JSON.stringify([TINY]), tag + ' 심방교제 교체 저장 → eventId = ev_b61_v2 · 본문·참석자·사진 100% 보존');
  check(flatV.length === 1 && flatV[0].body['rec_b61_visit/eventId'] === 'ev_b61_v2' && !evV1.fellowshipId && evV2.fellowshipId === 'rec_b61_visit', tag + ' 심방교제 교체 PATCH 평탄 키 · 옛 일정 fellowshipId 정리');
  check(evV1 && evV1.title === '부서심방 김성도' && evV1.start === '2027-03-08' && evV1.place === '자택' && evV1.fellowshipNote === '격려의 시간', tag + ' 심방교제 옛 일정 원본 100% 보존');

  await page.evaluate(() => TG.fellowship.openForm('visit', 'rec_b61_visit'));
  await page.waitForSelector('#fEventLinkBox #fEvCurTxt', { timeout: 6000 }); await sleep(300);
  await click('#fEvUnlinkBtn'); await sleep(250);
  await clearPatches();
  await click('#fSaveBtn');
  await wait(() => !document.getElementById('fSaveBtn'), null, 8000);
  await sleep(450);
  const recV2 = await dbRec('rec_b61_visit');
  const evV2b = await dbEv('ev_b61_v2');
  const pV2 = await patchList();
  const flatV2 = pV2.filter((p) => p.p === 'together_fellowship' && Object.prototype.hasOwnProperty.call(p.body, 'rec_b61_visit/eventId'));
  check(recV2 && !recV2.eventId && !evV2b.fellowshipId && flatV2.length === 1 && flatV2[0].body['rec_b61_visit/eventId'] === null, tag + ' 심방교제 연동 해제 저장 → eventId: null 평탄 PATCH · fellowshipId 해제');
  check(recV2 && recV2.body === '부서심방 김성도\n격려의 시간' && JSON.stringify(recV2.people) === JSON.stringify(['김성도']), tag + ' 심방교제 연동 해제 — 본문·참석자 보존');

  /* 끊긴 eventId 표시·해제 */
  await page.evaluate(() => TG.fellowship.openForm('officer', 'rec_b61_off_dang'));
  await page.waitForSelector('#fEventLinkBox #fEvCurTxt', { timeout: 6000 }); await sleep(300);
  const stG = await linkState();
  results['dangling_' + tag] = stG;
  check(stG.text === '연결된 일정 없음 (삭제됨)' && stG.status === 'dangling' && stG.hasReplace && stG.hasUnlink, tag + ' 끊긴 eventId → 「연결된 일정 없음 (삭제됨)」 표시 + 교체·연동 해제 버튼');
  await click('#fEvUnlinkBtn'); await sleep(250);
  await click('#fSaveBtn');
  await wait(() => !document.getElementById('fSaveBtn'), null, 8000);
  await sleep(450);
  const recG = await dbRec('rec_b61_off_dang');
  check(recG && !recG.eventId && recG.body === '끊긴 임원 본문', tag + ' 끊긴 연결 해제 저장 → eventId 제거 · 본문 보존');

  /* ---------- 6) 버전 · 콘솔 에러 ---------- */
  const ver = await page.evaluate(() => TG.VERSION);
  check(ver === '1225-61', tag + ' 앱 버전 1225-61 (' + ver + ')');
  await page.evaluate(() => { TG.app.go('fellowship'); TG.fellowship.setType('monthly'); });
  await sleep(300);
  await overflow('최종 월간교제록');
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
    await runViewport(browser, base, 390, 844, '390');
    await runViewport(browser, base, 1280, 900, '1280');
  } finally {
    await browser.close(); srv.close();
  }
  const passed = results.checks.filter((c) => c.ok).length, failed = results.checks.filter((c) => !c.ok).length;
  results.summary = { passed, failed, total: results.checks.length };
  fs.writeFileSync(REPORT, JSON.stringify(results, null, 2));
  console.log('\n=== 1225-61 교제록 일정 연동 해제·교체·양방향 연동 브라우저 검증: ' + passed + ' 통과, ' + failed + ' 실패 · 콘솔에러 ' + results.errors.length + ' · 스크린샷 ' + results.shots.length + '장 ===');
  process.exit(failed || results.errors.length ? 1 : 0);
})().catch((e) => { console.error('브라우저 테스트 예외:', e); fs.writeFileSync(REPORT, JSON.stringify(Object.assign({ error: String((e && e.stack) || e) }, results), null, 2)); process.exit(1); });
