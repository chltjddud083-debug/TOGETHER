// 1225-64 브라우저 검증 — 동행부(TOGETHER): 일정 머리말 뒤 추가글을 괄호 형식(머리말 (추가글))으로 조합·표시
//  viewport: 390×844
//  - 일정 폼: 임원교제 칩 + 추가글 '동계준비' → 미리보기 「저장 제목: 임원교제 (동계준비)」 · 추가글 '(동계준비)' 도 1겹만 · 부서심방 (김OO)
//  - 달력 칸 칩: 기존 공백 형식 '임원교제 동계준비' → 「임원교제 (동계준비)」 · '부서심방 김OO' → 「부서심방 (김OO)」 · 부서교제 + 교제내용 → 「부서교제 (동계준비) (은혜 나눔)」
//  - 일정 카드 · 날짜 상세 팝업 · 홈 다가오는 일정 · 월간교제록(칸·줄·달력) · 불러오기 모달 · 연동 박스 전부 괄호 표시
//  - DB 원본 ev.title 은 그대로(공백 형식) · 가로 넘침 0 · 콘솔 에러 0
//  - 대표 스크린샷: prefix_paren_1225_64_390.png(일정 폼 미리보기), prefix_paren_cal_1225_64_390.png(달력 칸)
// usage: node test/browser_1225_64.js
const fs = require('fs');
const path = require('path');
const http = require('http');
const puppeteer = require('/workspace/uilab/node_modules/puppeteer');

const ROOT = path.join(__dirname, '..');
const OUT = path.join(__dirname, 'shots');
const REPORT = path.join(__dirname, 'prefix_paren_1225_64_report.json');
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

  console.log('\n=== ' + tag + 'px ===');
  await page.goto(base, { waitUntil: 'domcontentloaded', timeout: 15000 });
  await page.waitForSelector('.gate-card', { timeout: 8000 });
  await sleep(200);

  /* ---------- 0) 오너 가입 + 기존(공백 형식) DB 일정 픽스처 ---------- */
  await page.click('.gate-tab:nth-child(2)'); await sleep(150);
  await setVal('#signupId', 'choe'); await setVal('#signupName', '최성영'); await setVal('#signupPw', '1234'); await setVal('#signupPw2', '1234');
  await page.click('#btnSignup');
  await page.waitForSelector('#appShell', { visible: true, timeout: 10000 });
  await wait(() => window.TG && TG.app && TG.auth && TG.auth.me && TG.auth.me() && TG.auth.me().id === 'choe', null, 8000);
  await sleep(350);
  await page.evaluate(async () => {
    const me = TG.auth.me();
    const set = (p, v) => TG.db.set(p, v);
    await set('together_events', {
      _types: [
        { id: 'church', name: '교회', color: '#2563eb', bg: '#dbeafe' },
        { id: 'youth', name: '청년회', color: '#16a34a', bg: '#dcfce7' },
        { id: 'together', name: '동행부', color: '#7c3aed', bg: '#ede9fe' },
        { id: 'nation', name: '전국', color: '#d97706', bg: '#fef3c7' }
      ]
    });
    await set('together_meta/officer_types', [
      { id: 'dept_off', name: '동행부 임원교제', color: '#2563eb' },
      { id: 'all_off', name: '청년전체 임원교제', color: '#059669' },
      { id: 'head_off', name: '부서장 임원교제', color: '#7c3aed' }
    ]);
    const evBase = { typeId: 'together', end: '', time: '', place: '', note: '', checklist: [], author: '최성영', authorKey: me.key, createdAt: 700 };
    /* 기존 DB 공백 형식(수정 전 원본) — 표시만 괄호로 정규화돼야 한다 */
    await set('together_events/ev64_off_old', Object.assign({}, evBase, { title: '임원교제 동계준비', start: '2027-01-10', place: '2층 회의실', fellowshipKind: 'officer', createdAt: 711 }));
    await set('together_events/ev64_vis_old', Object.assign({}, evBase, { title: '부서심방 김OO', start: '2027-01-12', place: '자택', fellowshipKind: 'visit', createdAt: 712 }));
    await set('together_events/ev64_dept_old', Object.assign({}, evBase, { title: '부서교제 동계준비', start: '2027-01-16', place: '청년부실', fellowshipKind: 'dept', fellowshipNote: '은혜 나눔', fellowshipId: 'rec64_dept_old', createdAt: 713 }));
    await set('together_events/ev64_dept_same', Object.assign({}, evBase, { title: '부서교제 동계준비', start: '2027-01-17', fellowshipKind: 'dept', fellowshipNote: '동계준비', createdAt: 714 }));
    await set('together_events/ev64_new', Object.assign({}, evBase, { title: '부서교제 (겨울 나들이)', start: '2027-01-19', fellowshipKind: 'dept', createdAt: 715 }));
    await set('together_events/ev64_paren_old', Object.assign({}, evBase, { title: '임원교제(최)', start: '2027-01-11', fellowshipKind: 'officer', createdAt: 716 }));
    await set('together_events/ev64_home_off', Object.assign({}, evBase, { title: '임원교제 송년정산', start: '2026-12-29', fellowshipKind: 'officer', createdAt: 717 }));
    await set('together_events/ev64_home_dept', Object.assign({}, evBase, { title: '부서교제 송년모임', start: '2026-12-30', fellowshipKind: 'dept', fellowshipNote: '감사 나눔', createdAt: 718 }));
    const recBase = { people: [], photos: [], author: '최성영', authorKey: me.key, createdAt: 800 };
    await set('together_fellowship/rec64_dept_old', Object.assign({}, recBase, { type: 'dept', date: '2027-01-16', title: '부서교제 동계준비', place: '청년부실', body: '2027년 1월 16일 (토) 부서교제 동계준비\n은혜 나눔', eventId: 'ev64_dept_old', createdAt: 801 }));
    await set('together_fellowship/rec64_off_old', Object.assign({}, recBase, { type: 'officer', date: '2027-01-10', title: '동행부 임원교제', officerType: '동행부 임원교제', officerTypeId: 'dept_off', body: '임원교제 (동계준비)', eventId: 'ev64_off_old', createdAt: 802 }));
    await set('together_fellowship/rec64_visit', Object.assign({}, recBase, { type: 'visit', date: '2027-01-12', title: '부서심방 김OO', body: '부서심방 김OO\n격려의 시간', people: ['김OO'], createdAt: 803 }));
  });
  await sleep(800);

  /* ---------- 1) 달력 칸 칩 — 기존 공백 형식 → 괄호 형식 ---------- */
  await page.evaluate(() => { TG.app.go('fellowship'); }); await sleep(300);
  await page.evaluate(() => { TG.fellowship.setType('events'); }); await sleep(350);
  await page.evaluate(() => { TG.events.state.cal = true; TG.events.state.ym = '2027-01'; TG.events.refreshList(); });
  await sleep(400);
  const cal = await page.evaluate(() => {
    const get = (id) => { const el = document.querySelector('.ev-cal-bar[data-eid="' + id + '"]'); return el ? el.textContent.trim() : ''; };
    return { off: get('ev64_off_old'), vis: get('ev64_vis_old'), dept: get('ev64_dept_old'), same: get('ev64_dept_same'), pare: get('ev64_paren_old'), newp: get('ev64_new'), label: (document.getElementById('evCalLabel') || {}).textContent || '' };
  });
  results['calendar_' + tag] = cal;
  check(cal.label.indexOf('2027년 1월') >= 0, tag + ' 달력 2027년 1월 (' + cal.label + ')');
  check(cal.off === '임원교제 (동계준비)', tag + ' 달력 칩 — 기존 공백 「임원교제 동계준비」 → 「' + cal.off + '」');
  check(cal.vis === '부서심방 (김OO)', tag + ' 달력 칩 — 기존 공백 「부서심방 김OO」 → 「' + cal.vis + '」');
  check(cal.dept === '부서교제 (동계준비) (은혜 나눔)', tag + ' 달력 칩 — 부서교제 추가글 + 교제내용 → 「' + cal.dept + '」');
  check(cal.same === '부서교제 (동계준비)', tag + ' 달력 칩 — 추가글=교제내용 중복 괄호 없음 「' + cal.same + '」');
  check(cal.pare === '임원교제 (최)', tag + ' 달력 칩 — 붙여쓴 「임원교제(최)」 → 「' + cal.pare + '」');
  check(cal.newp === '부서교제 (겨울 나들이)', tag + ' 달력 칩 — 새 괄호 형식 그대로 「' + cal.newp + '」');
  await overflow('달력 칸(괄호)');
  await page.evaluate(() => { window.scrollTo(0, 0); }); await sleep(200);
  await shot('prefix_paren_cal_1225_64_390.png');

  /* ---------- 2) 일정 카드 · 날짜 상세 팝업 ---------- */
  await page.evaluate(() => { TG.events.state.cal = false; TG.events.refreshList(); }); await sleep(350);
  const cards = await page.evaluate(() => {
    const get = (id) => { const el = document.querySelector('.ev-card[data-id="' + id + '"] .ev-card-title'); return el ? el.textContent.trim() : ''; };
    return { off: get('ev64_off_old'), vis: get('ev64_vis_old'), dept: get('ev64_dept_old'), same: get('ev64_dept_same') };
  });
  results['cards_' + tag] = cards;
  check(cards.off === '임원교제 (동계준비)' && cards.vis === '부서심방 (김OO)', tag + ' 일정 카드 — 「' + cards.off + '」 · 「' + cards.vis + '」');
  check(cards.dept === '부서교제 (동계준비) (은혜 나눔)' && cards.same === '부서교제 (동계준비)', tag + ' 일정 카드 — 「' + cards.dept + '」 · 중복 괄호 없음 「' + cards.same + '」');
  await page.evaluate(() => { TG.events.openDay('2027-01-16'); }); await sleep(350);
  const dayT = await page.evaluate(() => { const el = document.querySelector('.ev-day-item[data-eid="ev64_dept_old"] .ev-day-title'); return el ? el.textContent.trim() : ''; });
  check(dayT === '부서교제 (동계준비) (은혜 나눔)', tag + ' 날짜 상세 팝업 — 「' + dayT + '」');
  await overflow('날짜 상세 팝업(괄호)');
  await page.evaluate(() => { TG.events.closeDay(); }); await sleep(250);

  /* ---------- 3) 홈 다가오는 일정 ---------- */
  await page.evaluate(() => { TG.app.go('home'); }); await sleep(400);
  const home = await page.evaluate(() => ({ titles: Array.from(document.querySelectorAll('#homeUpList .up-title')).map((x) => x.textContent.trim()), preview: (document.querySelector('.up-preview') || {}).textContent || '' }));
  results['home_' + tag] = home;
  check(home.titles.indexOf('임원교제 (송년정산)') >= 0, tag + ' 홈 다가오는 일정 — 「임원교제 (송년정산)」 (' + home.titles.join(' / ') + ')');
  check(home.titles.indexOf('부서교제 (송년모임) (감사 나눔)') >= 0, tag + ' 홈 다가오는 일정 — 「부서교제 (송년모임) (감사 나눔)」');
  check(home.preview.indexOf('임원교제 (송년정산)') >= 0, tag + ' 홈 미리보기 한 줄 — 「임원교제 (송년정산)」');
  await overflow('홈 다가오는 일정(괄호)');

  /* ---------- 4) 월간교제록 — 줄·칸·달력 ---------- */
  await page.evaluate(() => { TG.app.go('fellowship'); }); await sleep(250);
  await page.evaluate(() => { TG.fellowship.setType('monthly'); TG.fellowship.monthlyYm = '2027-01'; TG.fellowship.render(document.getElementById('app')); });
  await sleep(450);
  const mon = await page.evaluate(() => ({
    officer: (document.getElementById('fmCurOfficer') || {}).value || '',
    visit: (document.getElementById('fmCurVisit') || {}).value || '',
    dept: (document.getElementById('fmCurDept') || {}).value || '',
    visitCell: (document.querySelector('#fmCal td[data-date="2027-01-12"] .fm-it-visit') || {}).textContent || ''
  }));
  results['monthly_' + tag] = mon;
  check(mon.officer.indexOf('1/10 (일) 임원교제 (동계준비)') >= 0 && mon.officer.indexOf('1/11 (월) 임원교제 (최)') >= 0, tag + ' 월간교제록 임원교제 칸 — 「1/10 (일) 임원교제 (동계준비)」·「1/11 (월) 임원교제 (최)」');
  check(mon.visit.indexOf('1/12 (화) 부서심방 (김OO)') >= 0, tag + ' 월간교제록 부서심방 칸 — 「1/12 (화) 부서심방 (김OO)」');
  check(mon.dept.indexOf('1/16 (토) 부서교제 (동계준비) (은혜 나눔)') >= 0 && mon.dept.indexOf('1/17 (일) 부서교제 (동계준비)') >= 0 && mon.dept.indexOf('(동계준비) (동계준비)') < 0, tag + ' 월간교제록 부서교제 칸 — 괄호 표시 · 교제내용 같으면 중복 없음');
  check(mon.visitCell.trim() === '부서심방 (김OO)', tag + ' 월간 달력 칸 부서심방 — 「' + mon.visitCell.trim() + '」');
  await overflow('월간교제록(괄호)');

  /* ---------- 4b) 교제록 카드(부서교제·심방교제) — 기존 공백 형식 기록 제목도 괄호 표시 ---------- */
  await page.evaluate(() => { TG.fellowship.setType('dept'); }); await sleep(350);
  const deptCardTitle = await page.evaluate(() => { const el = document.querySelector('.fcard[data-id="rec64_dept_old"] .fcard-title'); return el ? el.textContent.replace(/\s+/g, ' ').trim() : ''; });
  check(deptCardTitle.indexOf('부서교제 (동계준비)') >= 0 && deptCardTitle.indexOf('부서교제 동계준비') < 0, tag + ' 부서교제 카드 제목 — 기존 공백 기록도 「' + deptCardTitle + '」');
  await page.evaluate(() => { TG.fellowship.setType('visit'); }); await sleep(350);
  const visitCardTitle = await page.evaluate(() => { const el = document.querySelector('.fcard[data-id="rec64_visit"] .fcard-title'); return el ? el.textContent.replace(/\s+/g, ' ').trim() : ''; });
  check(visitCardTitle.indexOf('부서심방 (김OO)') >= 0 && visitCardTitle.indexOf('부서심방 김OO') < 0, tag + ' 심방교제 카드 제목 — 기존 공백 기록도 「' + visitCardTitle + '」');
  const recRaw = await page.evaluate(() => [TG.data.together_fellowship.rec64_dept_old.title, TG.data.together_fellowship.rec64_visit.title]);
  check(recRaw[0] === '부서교제 동계준비' && recRaw[1] === '부서심방 김OO', tag + ' 교제록 기록 원본 title 그대로(표시만 정규화)');

  /* ---------- 5) 불러오기 모달 — 괄호 제목 ---------- */
  await page.evaluate(() => { TG.fellowship.setType('officer'); }); await sleep(350);
  await click('#fSync_officer'); await page.waitForSelector('#fSyncPickModal', { visible: true, timeout: 6000 }); await sleep(300);
  const pickOff = await page.evaluate(() => Array.from(document.querySelectorAll('#fSyncPickList .f-sync-title')).map((x) => x.textContent.trim()));
  check(pickOff.indexOf('임원교제 (최)') >= 0 && pickOff.indexOf('임원교제 (송년정산)') >= 0 && pickOff.indexOf('임원교제 동계준비') < 0 && pickOff.indexOf('임원교제(최)') < 0, tag + ' 불러오기 모달(임원교제·미연결) — 공백·붙여쓰기 형식 모두 괄호로 표시 (' + pickOff.join(' / ') + ')');
  await overflow('불러오기 모달(임원교제)');
  await page.evaluate(() => { TG.closeModal(); TG.fellowship._syncPick = null; }); await sleep(250);
  await page.evaluate(() => { TG.fellowship.setType('visit'); }); await sleep(350);
  await click('#fSync_visit'); await page.waitForSelector('#fSyncPickModal', { visible: true, timeout: 6000 }); await sleep(300);
  const pickVis = await page.evaluate(() => Array.from(document.querySelectorAll('#fSyncPickList .f-sync-title')).map((x) => x.textContent.trim()));
  check(pickVis.indexOf('부서심방 (김OO)') >= 0, tag + ' 불러오기 모달(부서심방) — 「부서심방 (김OO)」 (' + pickVis.join(' / ') + ')');
  await page.evaluate(() => { TG.closeModal(); TG.fellowship._syncPick = null; }); await sleep(250);

  /* ---------- 6) 연동 박스 — 📅 M/D 일정 제목 (부서교제 포스터·임원교제 폼) ---------- */
  await page.evaluate(() => { TG.fellowship.setType('dept'); }); await sleep(300);
  await page.evaluate(() => { TG.fellowship.openForm('dept', 'rec64_dept_old'); });
  await page.waitForSelector('.fp-ov', { timeout: 6000 }); await sleep(350);
  const linkDept = await page.evaluate(() => (document.getElementById('fEvCurTxt') || {}).textContent || '');
  check(linkDept === '📅 1/16 (토) 부서교제 (동계준비) (은혜 나눔)', tag + ' 연동 박스(부서교제 포스터) — 「' + linkDept + '」');
  await overflow('부서교제 포스터 연동 박스(괄호)');
  await page.evaluate(() => { const b = document.getElementById('fpClose'); if (b) b.click(); }); await sleep(500);
  await page.evaluate(() => { TG.fellowship.setType('officer'); }); await sleep(300);
  await page.evaluate(() => { TG.fellowship.openForm('officer', 'rec64_off_old'); });
  await page.waitForSelector('#fEvCurTxt', { visible: true, timeout: 6000 }); await sleep(300);
  const linkOff = await page.evaluate(() => (document.getElementById('fEvCurTxt') || {}).textContent || '');
  check(linkOff === '📅 1/10 (일) 임원교제 (동계준비)', tag + ' 연동 박스(임원교제 폼) — 「' + linkOff + '」');
  await page.evaluate(() => { TG.closeModal(); }); await sleep(300);

  /* ---------- 7) 일정 폼 미리보기 — 「저장 제목: 임원교제 (동계준비)」 ---------- */
  await page.evaluate(() => { TG.fellowship.setType('events'); }); await sleep(350);
  await page.evaluate(() => { TG.events.openForm(); }); await page.waitForSelector('#evFormModal', { visible: true, timeout: 6000 }); await sleep(250);
  await click('#evPrefixSeg .seg-btn[data-pkind="officer"]'); await sleep(150);
  await setVal('#evTitle', '동계준비'); await sleep(200);
  const prev1 = await page.evaluate(() => ({ text: (document.getElementById('evPrefixPreview') || {}).textContent || '', html: (document.getElementById('evPrefixPreview') || {}).innerHTML || '' }));
  check(prev1.text.replace(/\s+/g, ' ').indexOf('저장 제목: 임원교제 (동계준비)') >= 0, tag + ' 일정 폼 미리보기 — 「저장 제목: 임원교제 (동계준비)」 (' + prev1.text.trim() + ')');
  await overflow('일정 폼 미리보기(임원교제 (동계준비))');
  await page.evaluate(() => { window.scrollTo(0, 0); }); await sleep(200);
  await shot('prefix_paren_1225_64_390.png');
  await setVal('#evTitle', '(동계준비)'); await sleep(200);
  const prev2 = await page.evaluate(() => ((document.getElementById('evPrefixPreview') || {}).textContent || '').replace(/\s+/g, ' ').trim());
  check(prev2 === '저장 제목: 임원교제 (동계준비)', tag + ' 일정 폼 미리보기 — 추가글에 괄호를 적어도 1겹만 「' + prev2 + '」');
  await click('#evPrefixSeg .seg-btn[data-pkind="visit"]'); await sleep(150);
  await setVal('#evTitle', '김OO'); await sleep(200);
  const prev3 = await page.evaluate(() => ((document.getElementById('evPrefixPreview') || {}).textContent || '').replace(/\s+/g, ' ').trim());
  check(prev3 === '저장 제목: 부서심방 (김OO)', tag + ' 일정 폼 미리보기 — 「' + prev3 + '」');
  /* 저장: 추가글에 괄호를 적어도 저장 제목은 1겹 */
  await click('#evPrefixSeg .seg-btn[data-pkind="officer"]'); await sleep(150);
  await setVal('#evTitle', '(겨울 수련회)'); await sleep(150);
  await setVal('#evType', 'together'); await setVal('#evStart', '2027-02-06');
  await click('#evFormSaveBtn');
  await wait(() => !document.getElementById('evFormModal'), null, 8000); await sleep(400);
  const saved = await page.evaluate(() => {
    const evs = TG.data.together_events || {};
    const hit = Object.entries(evs).find(([k, v]) => k.charAt(0) !== '_' && v && v.title === '임원교제 (겨울 수련회)');
    const rec = Object.values(TG.data.together_fellowship || {}).find((v) => v && hit && v.eventId === hit[0]);
    return { hit: !!hit, title: hit ? hit[1].title : '', kind: hit ? hit[1].fellowshipKind : '', recTitle: rec ? rec.title : '', recBody: rec ? rec.body : '' };
  });
  results['saved_' + tag] = saved;
  check(saved.hit && saved.kind === 'officer' && saved.recTitle === '임원교제 (겨울 수련회)' && saved.recBody === '임원교제 (겨울 수련회)', tag + ' 저장 — 「임원교제 (겨울 수련회)」 1겹 제목 · 자동 교제록 제목·본문도 괄호 형식');
  /* 새 일정 편집 열기 — 파싱 왕복 */
  const editNew = await page.evaluate(() => {
    const id = Object.keys(TG.data.together_events).find((k) => k.charAt(0) !== '_' && TG.data.together_events[k] && TG.data.together_events[k].title === '임원교제 (겨울 수련회)');
    TG.events.openForm(id);
    return { active: (document.querySelector('#evPrefixSeg .seg-btn.active') || {}).textContent || '', val: (document.getElementById('evTitle') || {}).value || '', prev: ((document.getElementById('evPrefixPreview') || {}).textContent || '').replace(/\s+/g, ' ').trim() };
  });
  check(editNew.active === '임원교제' && editNew.val === '겨울 수련회' && editNew.prev === '저장 제목: 임원교제 (겨울 수련회)', tag + ' 편집 열기 — 임원교제 칩 + 추가글 「겨울 수련회」 · 미리보기 왕복');
  await page.evaluate(() => { TG.closeModal(); }); await sleep(250);

  /* ---------- 8) DB 원본 ev.title 불변 · 버전 · 콘솔 에러 ---------- */
  const dbTitles = await page.evaluate(() => ({
    off: (TG.data.together_events.ev64_off_old || {}).title, vis: (TG.data.together_events.ev64_vis_old || {}).title,
    dept: (TG.data.together_events.ev64_dept_old || {}).title, pare: (TG.data.together_events.ev64_paren_old || {}).title
  }));
  results['db_titles_' + tag] = dbTitles;
  check(dbTitles.off === '임원교제 동계준비' && dbTitles.vis === '부서심방 김OO' && dbTitles.dept === '부서교제 동계준비' && dbTitles.pare === '임원교제(최)', tag + ' DB 원본 ev.title 그대로(공백·붙여쓰기 형식) — 표시만 괄호 정규화');
  const ver = await page.evaluate(() => TG.VERSION);
  check(ver === '1225-64', tag + ' 앱 버전 1225-64 (' + ver + ')');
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
  console.log('\n=== 1225-64 머리말 추가글 괄호 표시 브라우저 검증: ' + passed + ' 통과, ' + failed + ' 실패 · 콘솔에러 ' + results.errors.length + ' · 스크린샷 ' + results.shots.length + '장 ===');
  process.exit(failed || results.errors.length ? 1 : 0);
})().catch((e) => { console.error('브라우저 테스트 예외:', e); fs.writeFileSync(REPORT, JSON.stringify(Object.assign({ error: String((e && e.stack) || e) }, results), null, 2)); process.exit(1); });
