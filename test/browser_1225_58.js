// 1225-58 브라우저 검증 — 동행부(TOGETHER): 일정 ↔ 교제록 3종(부서/임원/심방) 자동 등록·연동
//  viewport: 390×844 · 1280×900
//  - 새 일정 저장 → 분류에 맞는 교제록 자동 생성(eventId · 빈 body/people/photos)
//  - 교제록 카드 「📅 일정 연동」 배지 → 탭 → 해당 일정 카드로 이동
//  - 일정 카드/달력 날짜 팝업 「📝 교제록 열기」 → 해당 교제록 탭 · 카드 펼침
//  - 일정 수정 → date/title/place/updatedAt/updatedBy 만 평탄 PATCH · body/people/photos 100% 보존
//  - 「📅 달력 일정 불러오기」 → 기존 미연결 일정 1회 동기화 · 같은 date+title 중복 생성 0 · eventId 만 연결
//  - 일정 삭제 → 교제록 유지(eventId 만 해제)
//  - 가로 넘침 0 · 콘솔 에러 0 · 대표 스크린샷 저장 (test/shots/auto_link_1225_58_*.png)
// usage: node test/browser_1225_58.js
const fs = require('fs');
const path = require('path');
const http = require('http');
const puppeteer = require('/workspace/uilab/node_modules/puppeteer');

const ROOT = path.join(__dirname, '..');
const OUT = path.join(__dirname, 'shots');
const REPORT = path.join(__dirname, 'auto_link_1225_58_report.json');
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
  window.__db = db; window.__net = []; window.__patches58 = [];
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
      else if (m === 'PATCH') { const v = JSON.parse(opt.body); window.__patches58.push({ p, keys: Object.keys(v), body: v }); for (const k of Object.keys(v)) setPath(p + '/' + k, v[k]); body = getPath(p); }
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
  const waitToast = async (sub) => { await wait((s) => { const t = document.getElementById('toastRoot'); return !!t && t.textContent.indexOf(s) >= 0; }, sub, 6000); };

  console.log('\n=== ' + tag + 'px ===');
  await page.goto(base, { waitUntil: 'domcontentloaded', timeout: 15000 });
  await page.waitForSelector('.gate-card', { timeout: 8000 });
  await sleep(200);

  /* ---------- 0) 오너 가입 → 앱 진입 ---------- */
  await page.click('.gate-tab:nth-child(2)'); await sleep(150);
  await setVal('#signupId', 'choe'); await setVal('#signupName', '최성영'); await setVal('#signupPw', '1234'); await setVal('#signupPw2', '1234');
  await page.click('#btnSignup');
  await page.waitForSelector('#appShell', { visible: true, timeout: 10000 });
  await wait(() => window.TG && TG.app && TG.auth && TG.auth.me && TG.auth.me() && TG.auth.me().id === 'choe', null, 8000);
  await sleep(400);

  /* ---------- 1) 새 동행부 부서교제 일정 → 부서 교제록 자동 생성 ---------- */
  await page.evaluate(() => { TG.app.go('fellowship'); TG.fellowship.setType('events'); });
  await page.waitForSelector('#evAddBtn', { timeout: 8000 });
  await click('#evAddBtn');
  await page.waitForSelector('#evTitle', { timeout: 5000 });
  check(await page.evaluate(() => { const n = document.querySelector('.ev-auto-note'); return !!n && n.textContent.indexOf('자동으로 등록') >= 0; }), tag + ' 일정 추가 폼: 동행부 교제 일정 자동 등록 안내 문구');
  const noteField = await page.evaluate(() => {
    const t = document.getElementById('evTitle'), n = document.getElementById('evFellowshipNote');
    const lab = n ? document.querySelector('label[for="evFellowshipNote"]') : null;
    return { exists: !!n && n.tagName === 'TEXTAREA', afterTitle: !!(t && n && (t.compareDocumentPosition(n) & Node.DOCUMENT_POSITION_FOLLOWING)), label: lab ? lab.textContent.replace(/\s+/g, ' ').trim() : '', ph: n ? n.getAttribute('placeholder') : '', noteExists: !!document.getElementById('evNote') };
  });
  check(noteField.exists && noteField.afterTitle && noteField.noteExists, tag + ' 일정 폼: 제목 바로 아래 「교제내용」 textarea(#evFellowshipNote) · 기존 메모(note) 보존');
  check(noteField.label.indexOf('교제내용') >= 0 && noteField.label.indexOf('교제록·월간교제 자동 연동') >= 0 && noteField.ph.indexOf('교제록·월간교제에 자동으로 채워') >= 0, tag + ' 교제내용 라벨·플레이스홀더 직관 안내 (' + noteField.label + ')');
  await setVal('#evTitle', '12월 부서교제'); await setVal('#evFellowshipNote', '평화의 왕 말씀 나눔'); await setVal('#evType', 'together'); await setVal('#evStart', '2027-01-08'); await setVal('#evPlace', '청년부실'); await setVal('#evNote', '일정 메모');
  await shot('auto_link_1225_58_form_' + tag + '.png');
  await click('#evFormSaveBtn');
  await wait(() => {
    const evs = window.__db.together_events || {}, fs = window.__db.together_fellowship || {};
    const ev = Object.values(evs).find((e) => e && e.title === '12월 부서교제');
    if (!ev) return false;
    const k = Object.keys(evs).find((x) => evs[x] === ev);
    return Object.values(fs).some((f) => f && f.eventId === k);
  });
  await waitToast('부서 교제록에 자동 등록');
  const deptInfo = await page.evaluate(() => {
    const evs = window.__db.together_events || {}, fs = window.__db.together_fellowship || {};
    const evId = Object.keys(evs).find((k) => evs[k] && evs[k].title === '12월 부서교제');
    const fids = Object.keys(fs).filter((k) => fs[k] && fs[k].eventId === evId);
    return { evId, fids, ev: evs[evId], rec: fids.length ? fs[fids[0]] : null };
  });
  results['dept_' + tag] = deptInfo;
  check(deptInfo.fids.length === 1, tag + ' 새 부서교제 일정 저장 → 부서 교제록 1건 자동 생성(중복 0)');
  check(deptInfo.rec && deptInfo.rec.type === 'dept' && deptInfo.rec.date === '2027-01-08' && deptInfo.rec.title === '12월 부서교제' && deptInfo.rec.place === '청년부실', tag + ' 자동 교제록 필드: type=dept · date · title · place');
  check(deptInfo.rec && deptInfo.rec.body === '2027년 1월 8일 (금) 12월 부서교제\n평화의 왕 말씀 나눔', tag + ' 자동 교제록 body = 일정 제목+교제내용(부서교제 포스터 형식 헤더 + 교제내용)');
  check(deptInfo.rec && Array.isArray(deptInfo.rec.people) && deptInfo.rec.people.length === 0 && Array.isArray(deptInfo.rec.photos) && deptInfo.rec.photos.length === 0 && deptInfo.rec.eventId === deptInfo.evId, tag + ' 자동 교제록: people/photos 빈 기본값 · eventId 연결');
  check(deptInfo.ev && deptInfo.ev.note === '일정 메모' && deptInfo.ev.fellowshipNote === '평화의 왕 말씀 나눔', tag + ' 일정 저장: 기존 note 메모 보존 · fellowshipNote 별도 저장');
  const evId = deptInfo.evId, fidDept = deptInfo.fids[0];

  /* ---------- 2) 부서 교제록 탭: 📅 일정 연동 배지 · 스크린샷 ---------- */
  await click('.f-seg .seg-btn[data-ft="dept"]');
  await page.waitForSelector('.fcard[data-id="' + fidDept + '"]', { timeout: 6000 });
  await sleep(250);
  const badgeInfo = await page.evaluate((fid) => {
    const card = document.querySelector('.fcard[data-id="' + fid + '"]');
    const b = card ? card.querySelector('.f-linked-badge') : null;
    if (!b) return null;
    const r = b.getBoundingClientRect();
    return { text: b.textContent.trim(), w: Math.round(r.width), h: Math.round(r.height), inView: r.left >= 0 && r.right <= window.innerWidth, visible: r.width > 0 && r.height > 0, hasSync: !!document.getElementById('fSync_dept') };
  }, fidDept);
  results['badge_' + tag] = badgeInfo;
  check(!!badgeInfo && badgeInfo.text === '📅 일정 연동' && badgeInfo.visible && badgeInfo.inView, tag + ' 부서 교제록 카드에 「📅 일정 연동」 배지 표시 (w=' + (badgeInfo ? badgeInfo.w : 0) + 'px)');
  check(!!badgeInfo && badgeInfo.hasSync && (await page.$eval('#fSync_dept', (e) => e.textContent.indexOf('📅 달력 일정 불러오기') >= 0)), tag + ' 부서 교제록 탭에 「📅 달력 일정 불러오기」 버튼');
  await overflow('부서 교제록(배지)');
  await shot('auto_link_1225_58_dept_' + tag + '.png');

  /* ---------- 3) 배지 탭 → 해당 일정 카드로 이동 · 📝 교제록 열기 ---------- */
  await click('.fcard[data-id="' + fidDept + '"] .f-linked-badge');
  await wait((id) => TG.ui.fellowshipType === 'events' && !!TG.events.open[id] && !!document.getElementById('ev-card-' + id), evId, 6000);
  await sleep(250);
  const evAfterBadge = await page.evaluate((id) => {
    const btn = document.getElementById('evFellowshipBtn_' + id);
    const card = document.getElementById('ev-card-' + id);
    return { btnTxt: btn ? btn.textContent.trim() : '', open: !!card && card.classList.contains('open'), detailHidden: !!card && card.querySelector('.ev-card-detail').hidden };
  }, evId);
  check(evAfterBadge.open && !evAfterBadge.detailHidden && evAfterBadge.btnTxt === '📝 교제록 열기', tag + ' 📅 일정 연동 배지 탭 → 일정 탭 · 해당 일정 카드 펼침 · 「📝 교제록 열기」 버튼 (' + evAfterBadge.btnTxt + ')');
  await overflow('일정 카드(교제록 열기)');
  await shot('auto_link_1225_58_event_' + tag + '.png');

  /* ① 자동 본문 상태에서 일정 제목·날짜·장소·교제내용 수정 → 교제록 body 도 새 제목+교제내용으로 자동 갱신(평탄 PATCH) */
  await page.evaluate(() => { window.__patches58.length = 0; });
  await click('#evEdit_' + evId);
  await page.waitForSelector('#evTitle', { timeout: 5000 });
  await setVal('#evTitle', '12월 부서교제 (수정)'); await setVal('#evStart', '2027-01-09'); await setVal('#evPlace', '교회 2층'); await setVal('#evFellowshipNote', '수정된 교제내용');
  await click('#evFormSaveBtn');
  await wait((fid) => { const f = (window.__db.together_fellowship || {})[fid]; return !!(f && f.date === '2027-01-09' && f.title === '12월 부서교제 (수정)'); }, fidDept);
  await sleep(220);
  const editAuto = await page.evaluate((fid) => {
    const f = (window.__db.together_fellowship || {})[fid] || {};
    const patch = (window.__patches58 || []).filter((x) => x.p === 'together_fellowship').pop() || null;
    return { date: f.date, title: f.title, place: f.place, body: f.body, updatedBy: f.updatedBy, updatedAt: f.updatedAt || 0, keys: patch ? patch.keys.slice().sort() : [], allPrimitive: patch ? patch.keys.every((k) => typeof patch.body[k] !== 'object' || patch.body[k] === null) : false, toast: document.getElementById('toastRoot').textContent };
  }, fidDept);
  results['editAuto_' + tag] = editAuto;
  check(editAuto.date === '2027-01-09' && editAuto.title === '12월 부서교제 (수정)' && editAuto.place === '교회 2층' && editAuto.updatedBy === '최성영' && editAuto.updatedAt > 0, tag + ' 일정 수정 → 교제록 date·title·place·updatedAt·updatedBy 동기화');
  check(editAuto.body === '2027년 1월 9일 (토) 12월 부서교제 (수정)\n수정된 교제내용', tag + ' 자동 본문이던 교제록 → 일정의 새 제목+교제내용으로 body 자동 갱신');
  check(JSON.stringify(editAuto.keys) === JSON.stringify([fidDept + '/body', fidDept + '/date', fidDept + '/place', fidDept + '/title', fidDept + '/updatedAt', fidDept + '/updatedBy'].sort()) && editAuto.allPrimitive, tag + ' 동기화 PATCH = 평탄 multi-path 키 6개(원시값)만 (' + editAuto.keys.join(', ') + ')');
  check(editAuto.toast.indexOf('제목·교제내용까지 동기화') >= 0, tag + ' 수정 동기화 토스트 표시');

  /* ② 교제록에 사용자가 직접 쓴 본문·참석자·사진을 심어 둔 뒤 일정 수정 → 직접 쓴 내용 100% 보존 */
  await page.evaluate((fid) => TG.db.patch('together_fellowship', {
    [fid + '/body']: '은혜의 교제 나눔',
    [fid + '/people']: ['김형제b'],
    [fid + '/photos']: ['data:image/jpeg;base64,AAA']
  }), fidDept);
  await wait((fid) => { const f = (window.__db.together_fellowship || {})[fid]; return !!(f && f.body === '은혜의 교제 나눔'); }, fidDept);
  await sleep(200);
  await page.evaluate(() => { window.__patches58.length = 0; });
  await click('#evEdit_' + evId);
  await page.waitForSelector('#evTitle', { timeout: 5000 });
  await setVal('#evTitle', '12월 부서교제 (최종)'); await setVal('#evFellowshipNote', '일정 최종 교제내용');
  await click('#evFormSaveBtn');
  await wait((fid) => { const f = (window.__db.together_fellowship || {})[fid]; return !!(f && f.title === '12월 부서교제 (최종)'); }, fidDept);
  await sleep(220);
  const editRes = await page.evaluate((fid) => {
    const f = (window.__db.together_fellowship || {})[fid] || {};
    const patch = (window.__patches58 || []).filter((x) => x.p === 'together_fellowship').pop() || null;
    return { date: f.date, title: f.title, place: f.place, body: f.body, people: f.people, photos: f.photos, updatedBy: f.updatedBy, updatedAt: f.updatedAt || 0, keys: patch ? patch.keys.slice().sort() : [], allPrimitive: patch ? patch.keys.every((k) => typeof patch.body[k] !== 'object' || patch.body[k] === null) : false, toast: document.getElementById('toastRoot').textContent };
  }, fidDept);
  results['edit_' + tag] = editRes;
  check(editRes.date === '2027-01-09' && editRes.title === '12월 부서교제 (최종)' && editRes.place === '교회 2층' && editRes.updatedBy === '최성영' && editRes.updatedAt > 0, tag + ' 일정 재수정 → 교제록 date·title·place·updatedAt·updatedBy 동기화');
  check(JSON.stringify(editRes.keys) === JSON.stringify([fidDept + '/date', fidDept + '/place', fidDept + '/title', fidDept + '/updatedAt', fidDept + '/updatedBy'].sort()) && editRes.allPrimitive, tag + ' 직접 쓴 본문 보호: 동기화 PATCH = 평탄 multi-path 키 5개(body 없음) (' + editRes.keys.join(', ') + ')');
  check(editRes.body === '은혜의 교제 나눔' && JSON.stringify(editRes.people) === JSON.stringify(['김형제b']) && JSON.stringify(editRes.photos) === JSON.stringify(['data:image/jpeg;base64,AAA']), tag + ' 일정 수정 후 직접 쓴 body·people·photos 100% 보존');
  check(editRes.toast.indexOf('직접 쓴 본문은 유지') >= 0, tag + ' 직접 쓴 본문 유지 안내 토스트');

  /* ---------- 4) 달력 날짜 팝업의 「📝 교제록 열기」 → 해당 교제록 탭 · 카드 펼침 ---------- */
  await page.evaluate(() => TG.events.openDay('2027-01-09'));
  await page.waitForSelector('#evDaySheet', { timeout: 5000 }); await sleep(220);
  const dayBtn = await page.evaluate((id) => { const b = document.getElementById('evFellowshipBtnDay_' + id); return b ? { txt: b.textContent.trim(), inSheet: !!b.closest('#evDaySheet') } : null; }, evId);
  check(!!dayBtn && dayBtn.inSheet && dayBtn.txt === '📝 교제록 열기', tag + ' 달력 날짜 팝업 일정에 「📝 교제록 열기」 버튼');
  await overflow('달력 날짜 팝업');
  await shot('auto_link_1225_58_day_' + tag + '.png');
  await click('#evFellowshipBtnDay_' + evId);
  await wait((fid) => TG.ui.fellowshipType === 'dept' && !!document.querySelector('.fcard.open[data-id="' + fid + '"]'), fidDept, 6000);
  await sleep(200);
  const openedFromDay = await page.evaluate((fid) => ({ sheet: !!document.getElementById('evDaySheet'), open: !!document.querySelector('.fcard.open[data-id="' + fid + '"]'), badge: !!document.querySelector('.fcard[data-id="' + fid + '"] .f-linked-badge') }), fidDept);
  check(!openedFromDay.sheet && openedFromDay.open && openedFromDay.badge, tag + ' 📝 교제록 열기 → 부서 교제록 탭 · 해당 카드 펼침');

  /* ---------- 5) 임원교제 · 심방 일정 자동 등록 ---------- */
  const addEvent = async (title, start, place, fnote) => {
    await page.evaluate(() => TG.fellowship.setType('events'));
    await page.waitForSelector('#evAddBtn', { timeout: 6000 });
    await click('#evAddBtn');
    await page.waitForSelector('#evTitle', { timeout: 5000 });
    await setVal('#evTitle', title); await setVal('#evFellowshipNote', fnote || ''); await setVal('#evType', 'together'); await setVal('#evStart', start); await setVal('#evPlace', place || ''); await setVal('#evNote', '');
    await click('#evFormSaveBtn');
    await wait((t) => Object.values(window.__db.together_events || {}).some((e) => e && e.title === t), title, 6000);
    await sleep(200);
    return page.evaluate((t) => {
      const evs = window.__db.together_events || {}, fs = window.__db.together_fellowship || {};
      const evId = Object.keys(evs).find((k) => evs[k] && evs[k].title === t);
      const fid = Object.keys(fs).find((k) => fs[k] && fs[k].eventId === evId);
      return { evId, fid, rec: fid ? fs[fid] : null };
    }, title);
  };
  const offEv = await addEvent('청년전체 임원교제', '2027-01-10', '2층 회의실', '임원 기도제목');
  check(!!offEv.rec && offEv.rec.type === 'officer' && offEv.rec.officerTypeId === 'all_off' && offEv.rec.officerType === '청년전체 임원교제' && offEv.rec.body === '청년전체 임원교제\n임원 기도제목', tag + ' 임원교제 일정 → 임원 교제록 자동 생성 · officerTypeId 자동 추론(all_off) · body=제목\\n교제내용');
  await click('.f-seg .seg-btn[data-ft="officer"]');
  await page.waitForSelector('.fcard[data-id="' + offEv.fid + '"]', { timeout: 6000 }); await sleep(250);
  const offCard = await page.evaluate((fid) => { const c = document.querySelector('.fcard[data-id="' + fid + '"]'); return { title: c ? c.querySelector('.fcard-title').textContent.replace(/\s+/g, ' ').trim() : '', badge: c && c.querySelector('.f-linked-badge') ? c.querySelector('.f-linked-badge').textContent.trim() : '' }; }, offEv.fid);
  check(offCard.title.indexOf('청년전체 임원교제') >= 0 && offCard.badge === '📅 일정 연동', tag + ' 임원 교제록 탭 카드: 청년전체 임원교제 · 📅 일정 연동 배지');
  await overflow('임원 교제록');
  await shot('auto_link_1225_58_officer_' + tag + '.png');

  const visitEv = await addEvent('박○○ 자매 심방', '2027-01-12', '카페', '격려의 시간');
  check(!!visitEv.rec && visitEv.rec.type === 'visit' && visitEv.rec.date === '2027-01-12' && visitEv.rec.title === '박○○ 자매 심방' && visitEv.rec.body === '박○○ 자매 심방\n격려의 시간', tag + ' 심방 일정 → 심방 교제록 자동 생성 · body=제목\\n교제내용');
  await click('.f-seg .seg-btn[data-ft="visit"]');
  await page.waitForSelector('.fcard[data-id="' + visitEv.fid + '"]', { timeout: 6000 }); await sleep(200);
  check(await page.evaluate((fid) => !!document.querySelector('.fcard[data-id="' + fid + '"] .f-linked-badge'), visitEv.fid), tag + ' 심방 교제록 카드에도 📅 일정 연동 배지');
  await overflow('심방 교제록');

  /* 교회 일정은 교제록 자동 생성 안 됨 */
  const countBeforeChurch = await page.evaluate(() => Object.keys(window.__db.together_fellowship || {}).length);
  await page.evaluate(() => TG.fellowship.setType('events'));
  await page.waitForSelector('#evAddBtn', { timeout: 6000 });
  await click('#evAddBtn'); await page.waitForSelector('#evTitle', { timeout: 5000 });
  await setVal('#evTitle', '신년 주일 말씀 교제'); await setVal('#evType', 'church'); await setVal('#evStart', '2027-01-17'); await setVal('#evEnd', ''); await setVal('#evPlace', '본당'); await setVal('#evNote', '');
  await click('#evFormSaveBtn');
  await wait(() => Object.values(window.__db.together_events || {}).some((e) => e && e.title === '신년 주일 말씀 교제'), null, 6000);
  await sleep(200);
  check(await page.evaluate((n) => Object.keys(window.__db.together_fellowship || {}).length === n, countBeforeChurch), tag + ' 교회 일정 저장 → 교제록 자동 생성 0건');

  /* ---------- 5.5) 월간교제록 — 일정 제목+교제내용이 최우선으로 자동 채움 · 일정 교제내용 변경 → 다시 불러오기 반영 ---------- */
  await click('.f-seg .seg-btn[data-ft="monthly"]');
  await page.waitForSelector('#fmCurDept', { timeout: 6000 });
  await page.evaluate(() => TG.fellowship.setMonthlyYm('2027-01'));
  await page.waitForFunction(() => { const a = document.getElementById('fmCurDept'); return !!a && a.value.indexOf('12월 부서교제 (최종)') >= 0; }, { timeout: 6000 });
  await sleep(300);
  const fm1 = await page.evaluate(() => ({ dept: document.getElementById('fmCurDept').value, off: document.getElementById('fmCurOfficer').value, visit: document.getElementById('fmCurVisit').value }));
  results['monthly_' + tag] = fm1;
  check(fm1.dept.indexOf('1/9 (토) 12월 부서교제 (최종) — 일정 최종 교제내용 / 은혜의 교제 나눔') >= 0, tag + ' 월간교제록 부서교제 — 일정 제목+교제내용 우선(교제록 추가 내용 자연 병합)');
  check(fm1.off.indexOf('1/10 (일) 청년전체 임원교제 — 임원 기도제목') >= 0, tag + ' 월간교제록 임원교제 — 일정 제목+교제내용');
  check(fm1.visit.indexOf('1/12 (화) 박○○ 자매 심방 — 격려의 시간') >= 0, tag + ' 월간교제록 부서심방 — 일정 제목+교제내용');
  await overflow('월간교제록');
  await shot('auto_link_1225_58_monthly_' + tag + '.png');
  /* 일정 교제내용을 바꾸고 「↻ 달력에서 다시 불러오기」 → 월간교제록에 즉시 최우선 반영 */
  await page.evaluate((id) => TG.db.patch('together_events', { [id + '/fellowshipNote']: '월간에서 바뀐 일정 내용' }), evId);
  await sleep(200);
  await click('#fmReload');
  await page.waitForSelector('#confirmOk', { timeout: 5000 }); await click('#confirmOk');
  await wait(() => { const a = document.getElementById('fmCurDept'); return !!a && a.value.indexOf('월간에서 바뀐 일정 내용') >= 0; }, null, 6000);
  const fm2 = await page.evaluate(() => ({ dept: document.getElementById('fmCurDept').value, off: document.getElementById('fmCurOfficer').value, visit: document.getElementById('fmCurVisit').value }));
  check(fm2.dept.indexOf('1/9 (토) 12월 부서교제 (최종) — 월간에서 바뀐 일정 내용 / 은혜의 교제 나눔') >= 0 && fm2.off.indexOf('임원 기도제목') >= 0 && fm2.visit.indexOf('격려의 시간') >= 0, tag + ' 다시 불러오기 → 일정 교제내용 변경분이 월간교제록에 최우선 반영');

  /* ---------- 6) 일정 삭제 → 교제록 유지(내용 보존 · eventId 해제) ---------- */
  await page.evaluate((fid) => TG.db.patch('together_fellowship', { [fid + '/body']: '심방 나눔 내용' }), visitEv.fid);
  await wait((fid) => { const f = (window.__db.together_fellowship || {})[fid]; return !!(f && f.body === '심방 나눔 내용'); }, visitEv.fid);
  await page.evaluate(() => TG.fellowship.setType('events'));
  await page.waitForSelector('#evDel_' + visitEv.evId, { timeout: 6000 });
  await click('#evDel_' + visitEv.evId);
  await page.waitForSelector('#confirmOk', { timeout: 5000 }); await click('#confirmOk');
  await wait((id) => !(window.__db.together_events || {})[id], visitEv.evId, 6000);
  await sleep(250);
  const delRes = await page.evaluate((fid) => { const f = (window.__db.together_fellowship || {})[fid]; return f ? { exists: true, body: f.body, eventId: f.eventId === undefined ? null : f.eventId, type: f.type, title: f.title, toast: document.getElementById('toastRoot').textContent } : { exists: false }; }, visitEv.fid);
  results['delete_' + tag] = delRes;
  check(delRes.exists && delRes.body === '심방 나눔 내용' && delRes.type === 'visit' && delRes.eventId === null, tag + ' 일정 삭제 → 교제록 유지(내용 보존) · eventId 연결만 해제');
  check(delRes.toast.indexOf('교제록은 그대로 유지') >= 0, tag + ' 삭제 후 교제록 유지 안내 토스트');
  await click('.f-seg .seg-btn[data-ft="visit"]');
  await page.waitForSelector('.fcard[data-id="' + visitEv.fid + '"]', { timeout: 6000 }); await sleep(200);
  check(await page.evaluate((fid) => { const c = document.querySelector('.fcard[data-id="' + fid + '"]'); return !!c && !c.querySelector('.f-linked-badge'); }, visitEv.fid), tag + ' 삭제 뒤 심방 교제록 카드 정상 표시 · 연동 배지 없음');

  /* ---------- 7) 「📅 달력 일정 불러오기」 — 기존 미연결 일정 1회 동기화 · 중복 0 ---------- */
  const oldIds = await page.evaluate(async () => {
    await TG.db.post('together_events', { title: '기존 부서 교제 일정', typeId: 'together', start: '2027-02-05', end: '', time: '', place: '로비', note: '', checklist: [], author: '최성영', createdAt: 501 });
    await TG.db.post('together_fellowship', { type: 'dept', date: '2027-02-05', title: '기존 부서 교제 일정', place: '', body: '이미 써 둔 내용', people: ['이형제b'], photos: [], author: '최성영', createdAt: 502 });
    await TG.db.post('together_events', { title: '새벽 기도회 심방', typeId: 'together', start: '2027-02-06', end: '', time: '', place: '교회', note: '', checklist: [], author: '최성영', createdAt: 503 });
    await TG.db.post('together_events', { title: '전국 연합 교제', typeId: 'church', start: '2027-02-07', end: '', time: '', place: '', note: '', checklist: [], author: '최성영', createdAt: 504 });
    return true;
  });
  await sleep(500);
  const beforeSync = await page.evaluate(() => {
    const evs = window.__db.together_events || {}, fs = window.__db.together_fellowship || {};
    return { evOld: Object.keys(evs).find((k) => evs[k] && evs[k].title === '기존 부서 교제 일정'), recOld: Object.keys(fs).find((k) => fs[k] && fs[k].title === '기존 부서 교제 일정'), evVisit: Object.keys(evs).find((k) => evs[k] && evs[k].title === '새벽 기도회 심방'), total: Object.keys(fs).length };
  });
  await click('.f-seg .seg-btn[data-ft="dept"]');
  await page.waitForSelector('#fSync_dept', { timeout: 6000 });
  await click('#fSync_dept');
  await waitToast('달력 일정에서 교제록');
  await sleep(400);
  const syncRes = await page.evaluate((ids) => {
    const evs = window.__db.together_events || {}, fs = window.__db.together_fellowship || {};
    const recOld = fs[ids.recOld] || {};
    const sameOld = Object.keys(fs).filter((k) => fs[k] && fs[k].title === '기존 부서 교제 일정');
    const visitRec = Object.keys(fs).filter((k) => fs[k] && fs[k].eventId === ids.evVisit);
    return { total: Object.keys(fs).length, recOldEventId: recOld.eventId || null, recOldBody: recOld.body, recOldPeople: recOld.people, sameOldCount: sameOld.length, visitCount: visitRec.length, visitRec: visitRec.length ? fs[visitRec[0]] : null, nationRec: Object.values(fs).some((f) => f && f.title === '전국 연합 교제'), toast: document.getElementById('toastRoot').textContent };
  }, beforeSync);
  results['sync_' + tag] = syncRes;
  check(syncRes.recOldEventId === beforeSync.evOld && syncRes.sameOldCount === 1, tag + ' 같은 date+title 기존 기록은 중복 생성 없이 eventId 만 연결');
  check(syncRes.recOldBody === '이미 써 둔 내용' && JSON.stringify(syncRes.recOldPeople) === JSON.stringify(['이형제b']), tag + ' 기존 기록 내용 100% 보존');
  check(syncRes.visitCount === 1 && syncRes.visitRec && syncRes.visitRec.type === 'visit' && syncRes.visitRec.date === '2027-02-06' && syncRes.visitRec.body === '새벽 기도회 심방', tag + ' 미연결 심방 일정 → 심방 교제록 1건 생성(eventId 연결)');
  check(!syncRes.nationRec, tag + ' 교회 일정은 불러오기 대상 아님');
  await overflow('달력 일정 불러오기 후');
  await shot('auto_link_1225_58_sync_' + tag + '.png');
  const totalAfter1 = syncRes.total;
  await page.evaluate(() => { const t = document.getElementById('toastRoot'); if (t) t.innerHTML = ''; });
  await click('#fSync_dept');
  await waitToast('이미 연결');
  await sleep(400);
  const sync2 = await page.evaluate(() => ({ total: Object.keys(window.__db.together_fellowship || {}).length, toast: document.getElementById('toastRoot').textContent }));
  check(sync2.total === totalAfter1 && sync2.toast.indexOf('새로 등록') < 0 && sync2.toast.indexOf('기존 기록 연결') < 0, tag + ' 2회차 불러오기 → 새 등록 0 · 연결 0(중복 없음)');

  /* ---------- 8) 버전 · 콘솔 에러 ---------- */
  const ver = await page.evaluate(() => TG.VERSION);
  check(ver === '1225-58', tag + ' 앱 버전 1225-58 (' + ver + ')');
  await overflow('최종');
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
  console.log('\n=== 1225-58 일정↔교제록 자동 연동 브라우저 검증: ' + passed + ' 통과, ' + failed + ' 실패 · 콘솔에러 ' + results.errors.length + ' · 스크린샷 ' + results.shots.length + '장 ===');
  process.exit(failed || results.errors.length ? 1 : 0);
})().catch((e) => { console.error('브라우저 테스트 예외:', e); fs.writeFileSync(REPORT, JSON.stringify(Object.assign({ error: String((e && e.stack) || e) }, results), null, 2)); process.exit(1); });
