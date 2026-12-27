// 1225-59 브라우저 검증 — 동행부(TOGETHER): 교제록 달력 일정 선택 불러오기(체크박스 모달) · 부서교제 포스터 반영 위치 배지
//  viewport: 390×844 · 1280×900
//  - 탭별 「📅 달력 일정 불러오기」 → 선택 모달(현재 탭 분류의 미연결 일정만 날짜순·체크박스·날짜(요일)·제목·장소/교제내용·새로 등록/기존 글 연결 배지)
//  - 전체 선택/전체 해제 · 「선택한 N건 불러오기」(0건 비활성) · 일부만 체크 → 선택한 것만 생성/연결, 미선택은 목록에 남음
//  - 기존 글 연결: 중복 생성 0 · 평탄 multi-path PATCH(recId/eventId) · 기존 body/people/photos 100% 보존
//  - 미연결 0건 → 「불러올 새 일정이 없어요」 토스트
//  - 부서교제 포스터 폼: 「🖼️ 포스터에 바로 반영되는 항목」 / 「📝 교제록에만 저장 (포스터 미반영)」 두 그룹 + 각 칸 위치 배지
//  - 가로 넘침 0 · 콘솔 에러 0 · 대표 스크린샷 저장 (test/shots/sync_pick_1225_59_*.png, poster_fields_1225_59_*.png)
// usage: node test/browser_1225_59.js
const fs = require('fs');
const path = require('path');
const http = require('http');
const puppeteer = require('/workspace/uilab/node_modules/puppeteer');

const ROOT = path.join(__dirname, '..');
const OUT = path.join(__dirname, 'shots');
const REPORT = path.join(__dirname, 'sync_pick_1225_59_report.json');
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
  window.__db = db; window.__net = []; window.__patches59 = [];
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
      else if (m === 'PATCH') { const v = JSON.parse(opt.body); window.__patches59.push({ p, keys: Object.keys(v), body: v }); for (const k of Object.keys(v)) setPath(p + '/' + k, v[k]); body = getPath(p); }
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
  const clearToast = async () => { await page.evaluate(() => { const t = document.getElementById('toastRoot'); if (t) t.innerHTML = ''; }); };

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

  /* ---------- 1) 준비: 기존(미연결) 달력 일정 + 같은 date+title 기존 글 1건 + 타 분류 일정 ---------- */
  const seed = await page.evaluate(async () => {
    await TG.db.post('together_events', { title: '3월 부서교제', typeId: 'together', start: '2027-03-06', end: '', place: '청년부실', note: '', fellowshipNote: '은혜 나눔', checklist: [], author: '최성영', createdAt: 801 });
    await TG.db.post('together_events', { title: '3월 봄나들이 교제', typeId: 'together', start: '2027-03-13', end: '', place: '공원', note: '준비물 챙기기', checklist: [], author: '최성영', createdAt: 802 });
    await TG.db.post('together_fellowship', { type: 'dept', date: '2027-03-20', title: '3월 기존 교제', place: '', body: '직접 쓴 글', people: ['김형제b'], photos: ['data:image/jpeg;base64,ZZZ'], author: '최성영', authorKey: TG.auth.me().key, createdAt: 803 });
    await TG.db.post('together_events', { title: '3월 기존 교제', typeId: 'together', start: '2027-03-20', end: '', place: '카페', note: '', fellowshipNote: '기존 글 있음', checklist: [], author: '최성영', createdAt: 804 });
    await TG.db.post('together_events', { title: '3월 임원교제', typeId: 'together', start: '2027-03-07', end: '', place: '2층 회의실', note: '', checklist: [], author: '최성영', createdAt: 805 });
    const linkedOffKey = await TG.db.post('together_events', { title: '등록된 임원교제', typeId: 'together', start: '2027-03-28', end: '', place: '', note: '', checklist: [], author: '최성영', createdAt: 806 });
    await TG.db.post('together_fellowship', { type: 'officer', date: '2027-03-28', title: '등록된 임원교제', officerTypeId: 'dept_off', officerType: '동행부 임원교제', body: '이미 연결', people: [], photos: [], author: '최성영', eventId: linkedOffKey, createdAt: 807 });
    await TG.db.post('together_events', { title: '박성도 심방', typeId: 'together', start: '2027-03-09', end: '', place: '자택', note: '', fellowshipNote: '격려의 시간', checklist: [], author: '최성영', createdAt: 808 });
    await TG.db.post('together_events', { title: '3월 교회 교제', typeId: 'church', start: '2027-03-21', end: '', place: '', note: '', checklist: [], author: '최성영', createdAt: 809 });
    return true;
  });
  await sleep(700);
  const ids = await page.evaluate(() => {
    const evs = window.__db.together_events || {}, fs = window.__db.together_fellowship || {};
    const byTitle = (t) => Object.keys(evs).find((k) => evs[k] && evs[k].title === t);
    return {
      evA: byTitle('3월 부서교제'), evB: byTitle('3월 봄나들이 교제'), evC: byTitle('3월 기존 교제'),
      evOff: byTitle('3월 임원교제'), evVisit: byTitle('박성도 심방'), evChurch: byTitle('3월 교회 교제'),
      recOld: Object.keys(fs).find((k) => fs[k] && fs[k].title === '3월 기존 교제')
    };
  });
  results.ids = ids;
  check(!!ids.evA && !!ids.evB && !!ids.evC && !!ids.recOld && !!ids.evOff && !!ids.evVisit, tag + ' 준비: 미연결 달력 일정(부서 3·임원 1·심방 1) + 같은 date+title 기존 교제록 1건');

  /* ---------- 2) 부서교제 탭 「📅 달력 일정 불러오기」 → 선택 모달 ---------- */
  await page.evaluate(() => { TG.app.go('fellowship'); TG.fellowship.setType('dept'); });
  await page.waitForSelector('#fSync_dept', { timeout: 8000 });
  await clearToast();
  await click('#fSync_dept');
  await page.waitForSelector('#fSyncPickModal', { visible: true, timeout: 5000 });
  await sleep(250);
  const modal = await page.evaluate(() => {
    const m = document.getElementById('fSyncPickModal');
    const rows = Array.from(document.querySelectorAll('#fSyncPickList .f-sync-row'));
    return {
      title: m.querySelector('.modal-head h3').textContent.trim(),
      info: m.querySelector('.f-sync-info').textContent.replace(/\s+/g, ' ').trim(),
      rowCount: rows.length,
      rows: rows.map((r) => ({
        eid: r.getAttribute('data-sync-eid'), date: r.querySelector('.f-sync-date') ? r.querySelector('.f-sync-date').textContent : '',
        title: r.querySelector('.f-sync-title') ? r.querySelector('.f-sync-title').textContent : '',
        sub: r.querySelector('.f-sync-sub') ? r.querySelector('.f-sync-sub').textContent : '',
        badges: Array.from(r.querySelectorAll('.f-sync-badge')).map((b) => b.textContent),
        chk: !!r.querySelector('input[type="checkbox"].f-sync-chk'), checked: !!r.querySelector('input.f-sync-chk').checked
      })),
      hasAll: !!document.getElementById('fSyncPickAll'), hasNone: !!document.getElementById('fSyncPickNone'),
      allTx: document.getElementById('fSyncPickAll') ? document.getElementById('fSyncPickAll').textContent.trim() : '',
      noneTx: document.getElementById('fSyncPickNone') ? document.getElementById('fSyncPickNone').textContent.trim() : '',
      goTx: document.getElementById('fSyncPickGo') ? document.getElementById('fSyncPickGo').textContent.trim() : '',
      goDisabled: document.getElementById('fSyncPickGo') ? document.getElementById('fSyncPickGo').disabled : null,
      inView: (() => { const b = m.getBoundingClientRect(); return b.left >= 0 && b.right <= window.innerWidth + 1; })()
    };
  });
  results['modal_' + tag] = modal;
  check(modal.title.indexOf('달력 일정 불러오기') >= 0 && modal.title.indexOf('부서교제') >= 0, tag + ' 버튼 클릭 → 선택 모달 열림 («' + modal.title + '»)');
  check(modal.rowCount === 3 && modal.rows.every((r) => r.eid === ids.evA || r.eid === ids.evB || r.eid === ids.evC), tag + ' 모달 목록 = 현재 탭 분류(dept) 미연결 일정 3건만');
  check(modal.rows.map((r) => r.title).join('|') === '3월 부서교제|3월 봄나들이 교제|3월 기존 교제', tag + ' 모달 목록 날짜순 (3/6 → 3/13 → 3/20)');
  check(modal.rows[0].date === '3/6 (토)' && modal.rows[1].date === '3/13 (토)' && modal.rows[2].date === '3/20 (토)', tag + ' 각 항목 날짜 (요일) 표시 (' + modal.rows.map((r) => r.date).join(', ') + ')');
  check(modal.rows[0].sub.indexOf('📍 청년부실') >= 0 && modal.rows[0].sub.indexOf('📝 은혜 나눔') >= 0, tag + ' 장소/교제내용 요약 표시 («' + modal.rows[0].sub + '»)');
  check(modal.rows.map((r) => r.badges.join(',')).join('|') === '새로 등록|새로 등록|기존 글 연결', tag + ' 배지: 새로 등록 2건 · 기존 글 연결 1건');
  check(modal.rows.every((r) => r.chk) && modal.hasAll && modal.hasNone && modal.allTx === '전체 선택' && modal.noneTx === '전체 해제', tag + ' 각 항목 체크박스 + 상단 전체 선택/전체 해제 버튼');
  check(modal.goTx === '선택한 0건 불러오기' && modal.goDisabled === true, tag + ' 0건 선택 → 「선택한 0건 불러오기」 버튼 비활성');
  check(modal.inView, tag + ' 선택 모달 가로 화면 안에 표시');

  /* 전체 선택 / 전체 해제 */
  await click('#fSyncPickAll'); await sleep(150);
  const allSel = await page.evaluate(() => ({ n: Array.from(document.querySelectorAll('#fSyncPickList .f-sync-chk')).filter((c) => c.checked).length, cnt: document.getElementById('fSyncPickCount').textContent, go: document.getElementById('fSyncPickGo').textContent, dis: document.getElementById('fSyncPickGo').disabled }));
  check(allSel.n === 3 && allSel.cnt === '3건 선택' && allSel.go === '선택한 3건 불러오기' && allSel.dis === false, tag + ' 전체 선택 → 3건 체크 · 「선택한 3건 불러오기」 활성');
  await click('#fSyncPickNone'); await sleep(150);
  const noneSel = await page.evaluate(() => ({ n: Array.from(document.querySelectorAll('#fSyncPickList .f-sync-chk')).filter((c) => c.checked).length, cnt: document.getElementById('fSyncPickCount').textContent, dis: document.getElementById('fSyncPickGo').disabled }));
  check(noneSel.n === 0 && noneSel.cnt === '0건 선택' && noneSel.dis === true, tag + ' 전체 해제 → 0건 · 버튼 비활성');

  /* 일부만 체크(evA 새로 등록 + evC 기존 글 연결), evB 는 미선택 */
  await click('#fSyncChk_' + ids.evA); await sleep(120);
  await click('#fSyncChk_' + ids.evC); await sleep(180);
  const someSel = await page.evaluate((ids) => ({
    cnt: document.getElementById('fSyncPickCount').textContent,
    go: document.getElementById('fSyncPickGo').textContent, dis: document.getElementById('fSyncPickGo').disabled,
    checked: { a: document.getElementById('fSyncChk_' + ids.evA).checked, b: document.getElementById('fSyncChk_' + ids.evB).checked, c: document.getElementById('fSyncChk_' + ids.evC).checked }
  }), ids);
  check(someSel.cnt === '2건 선택' && someSel.go === '선택한 2건 불러오기' && someSel.dis === false && someSel.checked.a && !someSel.checked.b && someSel.checked.c, tag + ' 일부 2건만 체크 → 「선택한 2건 불러오기」 활성 (미선택 1건 체크 안 됨)');
  await overflow('선택 모달');
  await shot('sync_pick_1225_59_' + tag + '.png');

  /* ---------- 3) 「선택한 2건 불러오기」 → 선택한 것만 생성/연결, 미선택은 목록에 유지 ---------- */
  await page.evaluate(() => { window.__patches59.length = 0; });
  await click('#fSyncPickGo');
  await waitToast('달력 일정에서 교제록');
  await sleep(450);
  const after = await page.evaluate((ids) => {
    const fs = window.__db.together_fellowship || {};
    const recA = Object.keys(fs).filter((k) => fs[k] && fs[k].eventId === ids.evA);
    const recB = Object.keys(fs).filter((k) => fs[k] && (fs[k].eventId === ids.evB || fs[k].title === '3월 봄나들이 교제'));
    const recC = fs[ids.recOld] || {};
    const sameC = Object.keys(fs).filter((k) => fs[k] && fs[k].title === '3월 기존 교제');
    const patches = (window.__patches59 || []).filter((p) => p.p === 'together_fellowship');
    return {
      recA: recA.length ? Object.assign({ id: recA[0] }, fs[recA[0]]) : null,
      recBcount: recB.length,
      recC: { eventId: recC.eventId || null, body: recC.body, people: recC.people, photos: recC.photos },
      sameCCount: sameC.length,
      patches: patches.map((p) => ({ keys: p.keys, body: p.body })),
      modalGone: !document.getElementById('fSyncPickModal'),
      toast: document.getElementById('toastRoot').textContent,
      remainingRows: (TG.fellowship.syncCandidates('dept') || []).map((x) => x.ev.id)
    };
  }, ids);
  results['after_' + tag] = { recA: after.recA, recBcount: after.recBcount, recC: after.recC, sameCCount: after.sameCCount, remainingRows: after.remainingRows };
  check(!!after.recA, tag + ' 선택한 evA → 새 부서 교제록 1건 생성');
  check(after.recA && after.recA.type === 'dept' && after.recA.date === '2027-03-06' && after.recA.title === '3월 부서교제' && after.recA.place === '청년부실', tag + ' 새 기록 필드: type=dept · date · title · place');
  check(after.recA && after.recA.body === '2027년 3월 6일 (토) 3월 부서교제\n은혜 나눔' && Array.isArray(after.recA.people) && after.recA.people.length === 0 && Array.isArray(after.recA.photos) && after.recA.photos.length === 0 && after.recA.eventId === ids.evA, tag + ' 새 기록 본문 = autoBodyForEvent · people/photos 빈 기본값 · eventId 연결');
  check(after.recBcount === 0, tag + ' 선택하지 않은 evB → 교제록 생성 0건 (건드리지 않음)');
  check(after.recC.eventId === ids.evC && after.sameCCount === 1, tag + ' 같은 date+title 기존 글 → 중복 생성 없이 eventId 만 연결(1건)');
  check(after.recC.body === '직접 쓴 글' && JSON.stringify(after.recC.people) === JSON.stringify(['김형제b']) && JSON.stringify(after.recC.photos) === JSON.stringify(['data:image/jpeg;base64,ZZZ']), tag + ' 기존 글 body·people·photos 100% 보존');
  const flatPatch = after.patches.find((p) => p.keys.some((k) => k.indexOf(ids.recOld + '/') === 0));
  check(!!flatPatch && flatPatch.keys.length === 1 && flatPatch.keys[0] === ids.recOld + '/eventId' && flatPatch.body[ids.recOld + '/eventId'] === ids.evC, tag + ' 기존 글 연결 PATCH = 평탄 multi-path 키(recId/eventId) 1개만 · 값 원시값');
  check(after.modalGone && after.toast.indexOf('새로 등록 1건') >= 0 && after.toast.indexOf('기존 기록 연결 1건') >= 0, tag + ' 모달 닫힘 · 결과 토스트(새로 등록 1건 · 기존 기록 연결 1건)');
  check(JSON.stringify(after.remainingRows) === JSON.stringify([ids.evB]), tag + ' 미선택 evB 는 후보 목록에 그대로 남음');
  const deptListAfter = await page.evaluate(() => ({ fn: !!document.getElementById('fSync_dept'), badges: document.querySelectorAll('#fList_dept .f-linked-badge').length }));
  check(deptListAfter.fn && deptListAfter.badges >= 2, tag + ' 부서 교제록 목록 갱신 — 새 글·기존 글에 📅 일정 연동 배지');
  await overflow('불러오기 후 부서교제록');
  const remainingShot = 'sync_pick_1225_59_after_' + tag + '.png';
  await shot(remainingShot);

  /* 남은 1건 다시 열어 체크 → 불러오기 */
  await clearToast();
  await click('#fSync_dept');
  await page.waitForSelector('#fSyncPickModal', { visible: true, timeout: 5000 }); await sleep(200);
  const modal2 = await page.evaluate(() => ({ n: document.querySelectorAll('#fSyncPickList .f-sync-chk').length, title: document.querySelector('#fSyncPickList .f-sync-title') ? document.querySelector('#fSyncPickList .f-sync-title').textContent : '', badge: document.querySelector('#fSyncPickList .f-sync-badge') ? document.querySelector('#fSyncPickList .f-sync-badge').textContent : '' }));
  check(modal2.n === 1 && modal2.title === '3월 봄나들이 교제' && modal2.badge === '새로 등록', tag + ' 다시 연 모달에는 미선택 1건만 (새로 등록)');
  await click('#fSyncChk_' + ids.evB); await sleep(150);
  check((await page.evaluate(() => document.getElementById('fSyncPickGo').textContent)) === '선택한 1건 불러오기', tag + ' 1건 체크 → 「선택한 1건 불러오기」');
  await click('#fSyncPickGo'); await waitToast('새로 등록 1건'); await sleep(400);
  const recBok = await page.evaluate((ids) => { const fs = window.__db.together_fellowship || {}; const r = Object.values(fs).find((f) => f && f.eventId === ids.evB); return r ? { date: r.date, title: r.title, body: r.body } : null; }, ids);
  check(!!recBok && recBok.body === '2027년 3월 13일 (토) 3월 봄나들이 교제', tag + ' 남은 evB 선택 → 새 교제록 생성(본문 = 부서교제 포스터 형식 제목)');

  /* 미연결 0건 → 토스트 안내 */
  await clearToast();
  await click('#fSync_dept'); await waitToast('불러올 새 일정이 없어요'); await sleep(250);
  check(await page.evaluate(() => !document.getElementById('fSyncPickModal') && document.getElementById('toastRoot').textContent.indexOf('불러올 새 일정이 없어요') >= 0), tag + ' 미연결 0건 → 모달 없이 「불러올 새 일정이 없어요」 토스트');

  /* ---------- 4) 임원교제·심방 탭도 같은 선택 모달 (해당 분류 일정만) ---------- */
  await clearToast();
  await click('.f-seg .seg-btn[data-ft="officer"]');
  await page.waitForSelector('#fSync_officer', { timeout: 6000 });
  await click('#fSync_officer');
  await page.waitForSelector('#fSyncPickModal', { visible: true, timeout: 5000 }); await sleep(200);
  const offModal = await page.evaluate(() => ({ rows: Array.from(document.querySelectorAll('#fSyncPickList .f-sync-row')).map((r) => ({ title: r.querySelector('.f-sync-title').textContent, badges: Array.from(r.querySelectorAll('.f-sync-badge')).map((b) => b.textContent) })), title: document.querySelector('#fSyncPickModal .modal-head h3').textContent.trim() }));
  check(offModal.rows.length === 1 && offModal.rows[0].title === '3월 임원교제' && offModal.rows[0].badges.indexOf('새로 등록') >= 0 && offModal.title.indexOf('임원교제') >= 0, tag + ' 임원교제 탭 모달 — 임원교제 미연결 일정 1건만(이미 연결된 임원교제 일정 제외)');
  await overflow('임원교제 선택 모달');
  await click('#fSyncChk_' + ids.evOff); await sleep(120);
  await click('#fSyncPickGo'); await waitToast('새로 등록 1건'); await sleep(400);
  const offRec = await page.evaluate((ids) => { const fs = window.__db.together_fellowship || {}; const r = Object.values(fs).find((f) => f && f.eventId === ids.evOff); return r ? { type: r.type, officerTypeId: r.officerTypeId, officerType: r.officerType, body: r.body } : null; }, ids);
  check(!!offRec && offRec.type === 'officer' && offRec.officerTypeId === 'dept_off' && offRec.body === '3월 임원교제', tag + ' 임원교제 선택 일정 → 임원 교제록 생성(officerType 자동 · 본문 제목)');

  await clearToast();
  await click('.f-seg .seg-btn[data-ft="visit"]');
  await page.waitForSelector('#fSync_visit', { timeout: 6000 });
  await click('#fSync_visit');
  await page.waitForSelector('#fSyncPickModal', { visible: true, timeout: 5000 }); await sleep(200);
  const visModal = await page.evaluate(() => ({ rows: Array.from(document.querySelectorAll('#fSyncPickList .f-sync-row')).map((r) => r.querySelector('.f-sync-title').textContent), title: document.querySelector('#fSyncPickModal .modal-head h3').textContent.trim() }));
  check(visModal.rows.length === 1 && visModal.rows[0] === '박성도 심방' && visModal.title.indexOf('심방교제') >= 0, tag + ' 심방교제 탭 모달 — 심방 미연결 일정 1건만');
  await click('#fSyncChk_' + ids.evVisit); await sleep(120);
  await click('#fSyncPickGo'); await waitToast('새로 등록 1건'); await sleep(400);
  const visRec = await page.evaluate((ids) => { const fs = window.__db.together_fellowship || {}; const r = Object.values(fs).find((f) => f && f.eventId === ids.evVisit); return r ? { type: r.type, body: r.body } : null; }, ids);
  check(!!visRec && visRec.type === 'visit' && visRec.body === '박성도 심방\n격려의 시간', tag + ' 심방 선택 일정 → 심방 교제록 생성(본문 = 제목+교제내용)');
  await overflow('심방교제록');

  /* ---------- 5) 부서교제 포스터 폼: 반영 위치 두 그룹 + 배지 ---------- */
  await page.evaluate(() => { TG.fellowship.setType('dept'); });
  await page.waitForSelector('#fNew_dept', { timeout: 6000 });
  await clearToast();
  await click('#fNew_dept');
  await page.waitForSelector('#fpGrpPoster', { visible: true, timeout: 6000 });
  await sleep(350);
  const poster = await page.evaluate(() => {
    const q = (s) => document.querySelector(s);
    const txt = (el) => (el ? el.textContent.replace(/\s+/g, ' ').trim() : '');
    const badge = (id) => { const el = document.getElementById(id); const l = el && el.closest ? el.closest('.fp-l') : null; const b = l ? l.querySelector('.fp-map') : null; return txt(b); };
    const secBadge = (name) => { const f = Array.from(document.querySelectorAll('.fp-fs')).find((x) => txt(x.querySelector('.fp-fst')) === name); return f ? txt(f.querySelector('.fp-fsh .fp-map')) : ''; };
    const inPoster = ['fpOrg', 'fpDate', 'fpSpeaker', 'fpTopic', 'fpNames', 'fpNames2', 'fpPhoto', 'fpCap', 'fpContent', 'fpPrayRows'];
    const inRecord = ['fpTitle', 'fpPlace', 'fpEventBox'];
    const grpPoster = q('#fpGrpPoster'), grpRecord = q('#fpGrpRecord');
    const orderOk = (() => { const kids = Array.from(document.querySelector('.fp-form').children); return kids.indexOf(grpPoster) >= 0 && kids.indexOf(grpRecord) > kids.indexOf(grpPoster); })();
    return {
      lead: txt(q('.fp-lead')),
      grpPosterHead: txt(q('#fpGrpPoster .fp-grpt')), grpRecordHead: txt(q('#fpGrpRecord .fp-grpt')),
      grpPosterNote: txt(q('#fpGrpPoster .fp-grpnote')), grpRecordNote: txt(q('#fpGrpRecord .fp-grpnote')),
      inPoster: inPoster.every((id) => { const el = document.getElementById(id); return !!el && !!el.closest('#fpGrpPoster'); }),
      inRecord: inRecord.every((id) => { const el = document.getElementById(id); return !!el && !!el.closest('#fpGrpRecord'); }),
      orderOk,
      badges: { org: badge('fpOrg'), date: badge('fpDate'), speaker: badge('fpSpeaker'), topic: badge('fpTopic'), names: badge('fpNames'), names2: badge('fpNames2'), cap: badge('fpCap'), title: badge('fpTitle'), place: badge('fpPlace') },
      offTone: !!(q('#fpTitle').closest('.fp-l').querySelector('.fp-map.off') && q('#fpPlace').closest('.fp-l').querySelector('.fp-map.off') && q('#fpEventBox .fp-map.off')),
      evBadge: txt(q('#fpEventBox .fp-map')),
      secBadges: { info: secBadge('모임 정보'), att: secBadge('참석자'), photo: secBadge('단체사진'), content: secBadge('교제 내용'), pray: secBadge('기도 부탁'), design: secBadge('디자인 타입'), color: secBadge('포스터 색상') },
      sectionCount: document.querySelectorAll('.fp-fs').length,
      titleHint: txt(q('#fpTitleHint')), placeHint: txt(q('#fpPlaceHint')),
      groupOverfull: !!document.querySelector('.fp-grp .fp-map') && Array.from(document.querySelectorAll('.fp-map')).some((b) => { const r = b.getBoundingClientRect(); return r.right > window.innerWidth + 1 || r.left < -1; })
    };
  });
  results['poster_' + tag] = poster;
  check(poster.grpPosterHead === '🖼️ 포스터에 바로 반영되는 항목' && poster.grpRecordHead === '📝 교제록에만 저장 (포스터 미반영)', tag + ' 포스터 폼 두 그룹 헤더 («' + poster.grpPosterHead + '» / «' + poster.grpRecordHead + '»)');
  check(poster.orderOk && poster.inPoster && poster.inRecord, tag + ' 포스터 반영 칸(부서 이름·날짜·강사·주제·참석자·사진·설명·내용·기도)은 그룹 1 · 제목·장소·일정 연결은 그룹 2');
  check(poster.badges.org === '포스터 상단 큰 제목' && poster.badges.date === '포스터 상단 날짜·요일' && poster.badges.speaker === '포스터 오늘의 말씀' && poster.badges.topic === '포스터 오늘의 말씀', tag + ' 위치 배지: 부서 이름 · 날짜 · 강사 · 말씀 주제 («' + [poster.badges.org, poster.badges.date, poster.badges.speaker, poster.badges.topic].join(' / ') + '»)');
  check(poster.badges.names === '포스터 참석자' && poster.badges.names2 === '포스터 참석자' && poster.badges.cap === '포스터 사진 아래 설명', tag + ' 위치 배지: 형제·자매 명단 · 사진 설명');
  check(poster.badges.title === '포스터 미반영' && poster.badges.place === '포스터 미반영' && poster.evBadge === '포스터 미반영' && poster.offTone, tag + ' 제목·장소·일정 연결 = 「포스터 미반영」 회색 배지');
  check(poster.secBadges.info === '포스터 상단' && poster.secBadges.att === '포스터 참석자' && poster.secBadges.photo === '포스터 단체사진' && poster.secBadges.content === '포스터 교제 내용' && poster.secBadges.pray === '포스터 기도 부탁' && poster.secBadges.design === '포스터 전체 디자인' && poster.secBadges.color === '포스터 전체 색상', tag + ' 섹션 헤더 배지 7개 정확');
  check(poster.sectionCount === 7 && poster.titleHint.indexOf('첫 줄 자동 문구') >= 0 && !poster.groupOverfull, tag + ' 섹션 7개 유지 · 힌트 문구 · 배지 가로 넘침 없음');
  await overflow('포스터 폼(그룹·배지)');
  await shot('poster_fields_1225_59_' + tag + '.png');
  /* 그룹 2(포스터 미반영)가 보이도록 스크롤 후 스크린샷 */
  await page.evaluate(() => { const el = document.getElementById('fpGrpRecord'); if (el && el.scrollIntoView) el.scrollIntoView({ block: 'start' }); });
  await sleep(250);
  await overflow('포스터 폼(포스터 미반영 그룹)');
  await shot('poster_fields_off_1225_59_' + tag + '.png');
  /* 실제 렌더링 대조: 배지대로 반영/미반영되는지 확인 */
  await page.evaluate(() => { const el = document.getElementById('fpGrpPoster'); if (el && el.scrollIntoView) el.scrollIntoView({ block: 'start' }); });
  await setVal('#fpSpeaker', '김목사'); await setVal('#fpTopic', '평화의 왕'); await setVal('#fpPlace', '청년부실'); await setVal('#fpTitle', '카드 제목 테스트');
  await sleep(250);
  const live = await page.evaluate(() => ({
    spk: document.getElementById('fpPSpk').textContent, topic: document.getElementById('fpPTopic').textContent,
    org: document.getElementById('fpPOrg').textContent, posterText: document.getElementById('fpPoster').textContent,
    titleValue: document.getElementById('fpTitle').value, content: document.getElementById('fpContent').value
  }));
  check(live.spk === '강사 김목사' && live.topic === '평화의 왕' && live.org === '동행부' && live.posterText.indexOf('청년부실') < 0 && live.posterText.indexOf('카드 제목 테스트') >= 0 && live.content.indexOf('카드 제목 테스트') >= 0, tag + ' 실제 렌더링 대조: 강사·주제는 포스터 오늘의 말씀에 반영 · 장소는 포스터에 그려지지 않음 · 제목은 포스터 제목이 아니라 교제 내용 첫 줄 자동 문구로만 쓰임');
  await click('#fpClose'); await sleep(350);
  check(await page.evaluate(() => !document.querySelector('.fp-ov')), tag + ' 포스터 닫기 정상');

  /* ---------- 6) 버전 · 콘솔 에러 ---------- */
  const ver = await page.evaluate(() => TG.VERSION);
  check(ver === '1225-59', tag + ' 앱 버전 1225-59 (' + ver + ')');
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
  console.log('\n=== 1225-59 달력 일정 선택 불러오기·포스터 반영 위치 배지 브라우저 검증: ' + passed + ' 통과, ' + failed + ' 실패 · 콘솔에러 ' + results.errors.length + ' · 스크린샷 ' + results.shots.length + '장 ===');
  process.exit(failed || results.errors.length ? 1 : 0);
})().catch((e) => { console.error('브라우저 테스트 예외:', e); fs.writeFileSync(REPORT, JSON.stringify(Object.assign({ error: String((e && e.stack) || e) }, results), null, 2)); process.exit(1); });
