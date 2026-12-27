// 1225-60 브라우저 검증 — 동행부(TOGETHER): 일정 머리말 칩(없음·부서교제·임원교제·부서심방) + 달력 일정 불러오기 모달 단순화
//  viewport: 390×844 · 1280×900
//  - 일정 추가 폼: 머리말 세그먼트 4개(기본 없음) · 칩 선택 + 추가글 → 저장 제목 '<머리말> <추가글>' ·
//    fellowshipKind 저장 · 교제록 3종 자동 등록·연동(청년회 등 다른 태그여도) · 수정 열기 파싱 왕복 · 없음 일반 일정 제외
//  - 「📅 달력 일정 불러오기」 모달: 헤더 '달력 일정 불러오기' + 우측 전체/해제 텍스트 버튼 · 한 줄 행(체크박스·날짜(요일)·제목, 기존 글만 작은 '연결') ·
//    하단 취소 / 불러오기 (N)(0건 비활성) · 선택한 ID만 생성/연결 · 기존 글 eventId 평탄 PATCH · 본문/참석자/사진 보존
//  - 가로 넘침 0 · 콘솔 에러 0 · 대표 스크린샷 저장 (test/shots/ev_prefix_1225_60_*.png, sync_pick_simple_1225_60_*.png)
// usage: node test/browser_1225_60.js
const fs = require('fs');
const path = require('path');
const http = require('http');
const puppeteer = require('/workspace/uilab/node_modules/puppeteer');

const ROOT = path.join(__dirname, '..');
const OUT = path.join(__dirname, 'shots');
const REPORT = path.join(__dirname, 'ev_prefix_1225_60_report.json');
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
  window.__db = db; window.__net = []; window.__patches60 = [];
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
      else if (m === 'PATCH') { const v = JSON.parse(opt.body); window.__patches60.push({ p, keys: Object.keys(v), body: v }); for (const k of Object.keys(v)) setPath(p + '/' + k, v[k]); body = getPath(p); }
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
  const openAdd = async () => {
    await page.evaluate(() => { if (TG.app) TG.app.go('fellowship'); TG.fellowship.setType('events'); });
    await page.waitForSelector('#evAddBtn', { timeout: 8000 });
    await click('#evAddBtn');
    await page.waitForSelector('#evFormModal', { visible: true, timeout: 6000 });
    await sleep(220);
  };
  const formState = () => page.evaluate(() => {
    const seg = document.getElementById('evPrefixSeg');
    const act = document.querySelector('#evPrefixSeg .seg-btn.active');
    const prev = document.getElementById('evPrefixPreview');
    return {
      chips: Array.from(document.querySelectorAll('#evPrefixSeg .seg-btn')).map((b) => b.textContent.trim()),
      kinds: Array.from(document.querySelectorAll('#evPrefixSeg .seg-btn')).map((b) => b.getAttribute('data-pkind')),
      activeKind: act ? act.getAttribute('data-pkind') : null,
      activeLabel: act ? act.textContent.trim() : '',
      previewVisible: prev ? getComputedStyle(prev).display !== 'none' : false,
      preview: prev ? prev.textContent.replace(/\s+/g, ' ').trim() : '',
      titleVal: document.getElementById('evTitle') ? document.getElementById('evTitle').value : null,
      placeholder: document.getElementById('evTitle') ? document.getElementById('evTitle').getAttribute('placeholder') : '',
      segInView: (() => { const b = seg.getBoundingClientRect(); return b.left >= -1 && b.right <= window.innerWidth + 1; })(),
      segNoOverflow: seg.scrollWidth <= seg.clientWidth + 1
    };
  });
  const fetchEventByTitle = (title) => page.evaluate((t) => {
    const evs = window.__db.together_events || {}, fs = window.__db.together_fellowship || {};
    const ek = Object.keys(evs).find((k) => k.charAt(0) !== '_' && evs[k] && evs[k].title === t);
    if (!ek) return null;
    const fk = Object.keys(fs).find((k) => fs[k] && fs[k].eventId === ek) || null;
    return { ek: ek, ev: evs[ek], fk: fk, rec: fk ? fs[fk] : null };
  }, title);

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

  /* ---------- 1) 일정 추가 폼 — 머리말 칩 4개(없음 기본) ---------- */
  await openAdd();
  const form0 = await formState();
  results['form0_' + tag] = form0;
  check(form0.chips.join('|') === '없음|부서교제|임원교제|부서심방', tag + ' 일정 폼 머리말 칩 4개 = 없음·부서교제·임원교제·부서심방');
  check(form0.kinds.join('|') === '|dept|officer|visit', tag + ' 칩 data-pkind = \'\' | dept | officer | visit');
  check(form0.activeKind === '' && form0.activeLabel === '없음' && !form0.previewVisible, tag + ' 새 일정 기본 = 없음 · 미리보기 숨김');
  check(form0.segInView && form0.segNoOverflow, tag + ' 머리말 세그먼트가 화면 안에 4개 나란히 표시(넘침 없음)');

  /* ---------- 2) 임원교제 칩 + 추가글 '동계준비' → 저장 → 임원 교제록 연동 ---------- */
  await click('#evPrefixSeg .seg-btn[data-pkind="officer"]');
  await setVal('#evTitle', '동계준비');
  await sleep(150);
  const form1 = await formState();
  results['form1_' + tag] = form1;
  check(form1.activeKind === 'officer' && form1.activeLabel === '임원교제', tag + ' 임원교제 칩 선택 → 활성 전환');
  check(form1.previewVisible && form1.preview === '저장 제목: 임원교제 동계준비', tag + ' 추가글 입력 → 미리보기 «' + form1.preview + '»');
  check(form1.placeholder.indexOf('추가글') >= 0, tag + ' 머리말 선택 시 추가글 안내 플레이스홀더');
  await setVal('#evType', 'together'); await setVal('#evStart', '2027-01-10'); await setVal('#evFellowshipNote', '겨울 기도제목');
  await sleep(200);
  await overflow('일정 추가 폼(머리말 칩)');
  await shot('ev_prefix_1225_60_' + tag + '.png');
  await clearToast();
  await click('#evFormSaveBtn');
  await waitToast('임원 교제록에 자동 등록');
  await sleep(450);
  const savedOff = await fetchEventByTitle('임원교제 동계준비');
  results['savedOff_' + tag] = savedOff ? { title: savedOff.ev.title, kind: savedOff.ev.fellowshipKind, rec: savedOff.rec } : null;
  check(!!savedOff && savedOff.ev.title === '임원교제 동계준비' && savedOff.ev.fellowshipKind === 'officer', tag + ' 저장 제목 = «임원교제 동계준비» · fellowshipKind=officer');
  check(!!savedOff && savedOff.rec && savedOff.rec.type === 'officer' && savedOff.rec.date === '2027-01-10' && savedOff.rec.title === '임원교제 동계준비' && savedOff.rec.body === '임원교제 동계준비\n겨울 기도제목', tag + ' 임원교제 머리말 → 임원 교제록 자동 생성·연결(본문 = 제목+교제내용)');

  /* ---------- 3) 부서심방 칩 + 추가글 '김OO' → 심방 교제록 연동 ---------- */
  await openAdd();
  await click('#evPrefixSeg .seg-btn[data-pkind="visit"]');
  await setVal('#evTitle', '김OO');
  await setVal('#evType', 'together'); await setVal('#evStart', '2027-01-12'); await setVal('#evFellowshipNote', '격려의 시간');
  await sleep(150);
  const formV = await formState();
  check(formV.activeKind === 'visit' && formV.preview === '저장 제목: 부서심방 김OO', tag + ' 부서심방 칩 + 김OO → 미리보기 «' + formV.preview + '»');
  await clearToast();
  await click('#evFormSaveBtn');
  await waitToast('심방 교제록에 자동 등록');
  await sleep(450);
  const savedVisit = await fetchEventByTitle('부서심방 김OO');
  check(!!savedVisit && savedVisit.ev.fellowshipKind === 'visit' && savedVisit.rec && savedVisit.rec.type === 'visit' && savedVisit.rec.body === '부서심방 김OO\n격려의 시간', tag + ' 부서심방 머리말 → 심방 교제록 자동 등록·연동');

  /* ---------- 4) 부서교제 칩 + 추가글 없음 → 제목 '부서교제' 그대로 ---------- */
  await openAdd();
  await click('#evPrefixSeg .seg-btn[data-pkind="dept"]');
  await sleep(120);
  const formD = await formState();
  check(formD.activeKind === 'dept' && formD.preview === '저장 제목: 부서교제', tag + ' 부서교제 칩 + 추가글 비움 → 미리보기 «' + formD.preview + '»');
  await setVal('#evType', 'together'); await setVal('#evStart', '2027-01-16');
  await clearToast();
  await click('#evFormSaveBtn');
  await waitToast('부서 교제록에 자동 등록');
  await sleep(450);
  const savedDept = await fetchEventByTitle('부서교제');
  check(!!savedDept && savedDept.ev.fellowshipKind === 'dept' && savedDept.rec && savedDept.rec.type === 'dept' && savedDept.rec.body === '2027년 1월 16일 (토) 부서교제', tag + ' 추가글 비면 머리말만 «부서교제» 저장 · 부서 교제록 자동 등록');

  /* ---------- 5) 청년회 태그 + 부서교제 머리말 → 태그와 무관하게 부서 교제록 연동 ---------- */
  await openAdd();
  await click('#evPrefixSeg .seg-btn[data-pkind="dept"]');
  await setVal('#evTitle', '동계 준비');
  await setVal('#evType', 'youth'); await setVal('#evStart', '2027-02-06'); await setVal('#evFellowshipNote', '청년회와 함께');
  await sleep(150);
  await clearToast();
  await click('#evFormSaveBtn');
  await waitToast('부서 교제록에 자동 등록');
  await sleep(450);
  const savedYouth = await fetchEventByTitle('부서교제 동계 준비');
  results['savedYouth_' + tag] = savedYouth ? { typeId: savedYouth.ev.typeId, kind: savedYouth.ev.fellowshipKind, recType: savedYouth.rec && savedYouth.rec.type } : null;
  check(!!savedYouth && savedYouth.ev.typeId === 'youth' && savedYouth.ev.title === '부서교제 동계 준비' && savedYouth.ev.fellowshipKind === 'dept', tag + ' 청년회 태그 + 부서교제 머리말 → «부서교제 동계 준비» · fellowshipKind=dept');
  check(!!savedYouth && savedYouth.rec && savedYouth.rec.type === 'dept', tag + ' 청년회 태그여도 부서 교제록 자동 생성·연결');

  /* ---------- 6) 없음 — 일반 일정은 제목 그대로 · 교제록 미생성 ---------- */
  const recCountBeforeNone = await page.evaluate(() => Object.keys(window.__db.together_fellowship || {}).length);
  await openAdd();
  await click('#evPrefixSeg .seg-btn[data-pkind="dept"]');
  await click('#evPrefixSeg .seg-btn[data-pkind=""]');
  await setVal('#evTitle', '2월 기도회');
  await setVal('#evType', 'together'); await setVal('#evStart', '2027-02-13');
  await sleep(120);
  const formN = await formState();
  check(formN.activeKind === '' && formN.activeLabel === '없음' && !formN.previewVisible, tag + ' 없음 칩으로 되돌림 · 미리보기 숨김');
  await clearToast();
  await click('#evFormSaveBtn');
  await waitToast('일정이 저장되었습니다');
  await sleep(450);
  const savedPlain = await fetchEventByTitle('2월 기도회');
  const recCountAfterNone = await page.evaluate(() => Object.keys(window.__db.together_fellowship || {}).length);
  check(!!savedPlain && savedPlain.ev.fellowshipKind === '' && savedPlain.ev.title === '2월 기도회', tag + ' 없음 → 제목 그대로 «2월 기도회» · fellowshipKind 빈 값');
  check(!savedPlain || (!savedPlain.rec && recCountAfterNone === recCountBeforeNone), tag + ' 없음 일반 일정은 교제록 자동 생성 0건');

  /* ---------- 7) 수정으로 열기 → 머리말 칩 자동 선택 + 추가글 칸(왕복) → 수정 저장 ---------- */
  await page.evaluate((id) => TG.events.openForm(id), savedOff.ek);
  await page.waitForSelector('#evFormModal', { visible: true, timeout: 6000 });
  await sleep(250);
  const formEdit = await formState();
  results['formEdit_' + tag] = formEdit;
  check(formEdit.activeKind === 'officer' && formEdit.titleVal === '동계준비' && formEdit.preview === '저장 제목: 임원교제 동계준비', tag + ' 수정 열기 → 임원교제 칩 자동 선택 · 추가글 칸 «동계준비» (원래 제목 유지)');
  await setVal('#evTitle', '봄 준비');
  await sleep(150);
  const formEdit2 = await formState();
  check(formEdit2.preview === '저장 제목: 임원교제 봄 준비', tag + ' 추가글 수정 → 미리보기 «' + formEdit2.preview + '»');
  await clearToast();
  await click('#evFormSaveBtn');
  await waitToast('일정이 수정되어');
  await sleep(450);
  const savedEdit = await fetchEventByTitle('임원교제 봄 준비');
  check(!!savedEdit && savedEdit.ev.fellowshipKind === 'officer' && savedEdit.rec && savedEdit.rec.title === '임원교제 봄 준비' && savedEdit.rec.body === '임원교제 봄 준비\n겨울 기도제목', tag + ' 수정 저장 → 제목 «임원교제 봄 준비» · 연결 교제록 제목·자동 본문 동기화');

  /* ---------- 8) 「📅 달력 일정 불러오기」 단순화 선택 모달 ---------- */
  const ids = await page.evaluate(async () => {
    const me = TG.auth.me();
    const post = (p, v) => TG.db.post(p, v);
    const eA = await post('together_events', { title: '3월 부서교제', typeId: 'together', start: '2027-03-06', end: '', place: '청년부실', note: '', fellowshipNote: '은혜 나눔', checklist: [], author: '최성영', createdAt: 801 });
    const eB = await post('together_events', { title: '3월 봄나들이 교제', typeId: 'together', start: '2027-03-13', end: '', place: '공원', note: '준비물 챙기기', checklist: [], author: '최성영', createdAt: 802 });
    await post('together_fellowship', { type: 'dept', date: '2027-03-20', title: '3월 기존 교제', place: '', body: '직접 쓴 글', people: ['김형제b'], photos: ['data:image/jpeg;base64,ZZZ'], author: '최성영', authorKey: me.key, createdAt: 803 });
    const eC = await post('together_events', { title: '3월 기존 교제', typeId: 'together', start: '2027-03-20', end: '', place: '카페', note: '', fellowshipNote: '기존 글 있음', checklist: [], author: '최성영', createdAt: 804 });
    return { eA, eB, eC };
  });
  await sleep(600);
  const recOld = await page.evaluate(() => { const fs = window.__db.together_fellowship || {}; return Object.keys(fs).find((k) => fs[k] && fs[k].title === '3월 기존 교제'); });
  results['ids_' + tag] = Object.assign({ recOld: recOld }, ids);

  await page.evaluate(() => { TG.app.go('fellowship'); TG.fellowship.setType('dept'); });
  await page.waitForSelector('#fSync_dept', { timeout: 8000 });
  await clearToast();
  await click('#fSync_dept');
  await page.waitForSelector('#fSyncPickModal', { visible: true, timeout: 5000 });
  await sleep(250);
  const modal = await page.evaluate(() => {
    const m = document.getElementById('fSyncPickModal');
    const rows = Array.from(document.querySelectorAll('#fSyncPickList .f-sync-row'));
    const q = (el, s) => el.querySelector(s);
    return {
      title: m.querySelector('.modal-head h3').textContent.trim(),
      bar: Array.from(m.querySelectorAll('.f-sync-bar .f-sync-txt')).map((b) => b.textContent.trim()),
      hasInfo: !!m.querySelector('.f-sync-info'), hasBadge: !!m.querySelector('.f-sync-badge'), hasSub: !!m.querySelector('.f-sync-sub'),
      rows: rows.map((r) => {
        const t = q(r, '.f-sync-title');
        const cs = t ? getComputedStyle(t) : null;
        return {
          eid: r.getAttribute('data-sync-eid'),
          date: q(r, '.f-sync-date') ? q(r, '.f-sync-date').textContent.trim() : '',
          title: t ? t.textContent.trim() : '',
          link: q(r, '.f-sync-link') ? q(r, '.f-sync-link').textContent.trim() : '',
          chk: !!q(r, 'input.f-sync-chk'),
          childCount: r.children.length,
          h: Math.round(r.getBoundingClientRect().height),
          titleOverflow: cs ? cs.textOverflow : ''
        };
      }),
      goTx: document.getElementById('fSyncPickGo').textContent.trim(),
      goDis: document.getElementById('fSyncPickGo').disabled,
      foot: m.querySelector('.f-sync-foot').textContent.replace(/\s+/g, ' ').trim(),
      inView: (() => { const b = m.getBoundingClientRect(); return b.left >= -1 && b.right <= window.innerWidth + 1; })()
    };
  });
  results['modal_' + tag] = modal;
  check(modal.title === '달력 일정 불러오기', tag + ' 모달 헤더 = «' + modal.title + '» (간결)');
  check(modal.bar.join('|') === '전체|해제', tag + ' 상단 우측 텍스트 버튼 = 전체 | 해제');
  check(!modal.hasInfo && !modal.hasBadge && !modal.hasSub, tag + ' 긴 설명문·새로 등록/기존 글 연결 배지·부연 줄 없음(심플)');
  check(modal.rows.length === 3 && modal.rows.map((r) => r.eid).join('|') === [ids.eA, ids.eB, ids.eC].join('|'), tag + ' 목록 = 현재 탭 분류(dept) 미연결 일정 3건 날짜순');
  check(modal.rows.map((r) => r.date).join('|') === '3/6 (토)|3/13 (토)|3/20 (토)', tag + ' 각 행 날짜 (요일) = ' + modal.rows.map((r) => r.date).join(', '));
  check(modal.rows.map((r) => r.title).join('|') === '3월 부서교제|3월 봄나들이 교제|3월 기존 교제', tag + ' 각 행 제목 한 줄 표시');
  check(modal.rows.every((r) => r.chk && r.childCount === (r.link ? 4 : 3)), tag + ' 행 구성 = 체크박스·날짜·제목(+연결)만');
  check(modal.rows.map((r) => r.link).join('|') === '||연결', tag + ' 기존 글 연결인 1건(3/20)에만 작은 「연결」 표시');
  check(modal.rows.every((r) => r.titleOverflow === 'ellipsis' || r.title.length <= 10), tag + ' 제목 1줄 말줄임(ellipsis) 스타일');
  check(modal.goTx === '불러오기 (0)' && modal.goDis === true && modal.foot.indexOf('취소') >= 0, tag + ' 하단 = 취소 / 불러오기 (0) 비활성');
  check(modal.inView, tag + ' 모달이 화면 가로 안에 표시');
  await overflow('단순화된 일정 불러오기 모달');
  await shot('sync_pick_simple_1225_60_' + tag + '.png');

  /* 전체 / 해제 · 일부 2건만 선택 */
  await click('#fSyncPickAll'); await sleep(150);
  const allSel = await page.evaluate(() => ({ n: Array.from(document.querySelectorAll('#fSyncPickList .f-sync-chk')).filter((c) => c.checked).length, go: document.getElementById('fSyncPickGo').textContent.trim(), dis: document.getElementById('fSyncPickGo').disabled }));
  check(allSel.n === 3 && allSel.go === '불러오기 (3)' && allSel.dis === false, tag + ' 전체 → 3건 체크 · 불러오기 (3) 활성');
  await click('#fSyncPickNone'); await sleep(150);
  const noneSel = await page.evaluate(() => ({ n: Array.from(document.querySelectorAll('#fSyncPickList .f-sync-chk')).filter((c) => c.checked).length, go: document.getElementById('fSyncPickGo').textContent.trim(), dis: document.getElementById('fSyncPickGo').disabled }));
  check(noneSel.n === 0 && noneSel.go === '불러오기 (0)' && noneSel.dis === true, tag + ' 해제 → 0건 · 불러오기 (0) 비활성');
  await click('#fSyncChk_' + ids.eA); await sleep(120);
  await click('#fSyncChk_' + ids.eC); await sleep(180);
  const someSel = await page.evaluate((ids) => ({
    go: document.getElementById('fSyncPickGo').textContent.trim(), dis: document.getElementById('fSyncPickGo').disabled,
    chk: { a: document.getElementById('fSyncChk_' + ids.eA).checked, b: document.getElementById('fSyncChk_' + ids.eB).checked, c: document.getElementById('fSyncChk_' + ids.eC).checked }
  }), ids);
  check(someSel.go === '불러오기 (2)' && someSel.dis === false && someSel.chk.a && !someSel.chk.b && someSel.chk.c, tag + ' 일부 2건만 체크 → 불러오기 (2) 활성 · 미선택 1건 유지');

  /* ---------- 9) 선택한 2건만 생성/연결 · 기존 글 보존 ---------- */
  await page.evaluate(() => { window.__patches60.length = 0; });
  await click('#fSyncPickGo');
  await waitToast('달력 일정에서 교제록');
  await sleep(450);
  const after = await page.evaluate((ids) => {
    const fs = window.__db.together_fellowship || {};
    const recAKey = Object.keys(fs).find((k) => fs[k] && fs[k].eventId === ids.eA);
    const recB = Object.values(fs).filter((f) => f && (f.eventId === ids.eB || f.title === '3월 봄나들이 교제'));
    const recC = fs[ids.recOld] || {};
    const sameC = Object.keys(fs).filter((k) => fs[k] && fs[k].title === '3월 기존 교제');
    const patches = (window.__patches60 || []).filter((p) => p.p === 'together_fellowship');
    return {
      recA: recAKey ? fs[recAKey] : null,
      recBcount: recB.length,
      recC: { eventId: recC.eventId || null, body: recC.body, people: recC.people, photos: recC.photos },
      sameCCount: sameC.length,
      patches: patches.map((p) => ({ keys: p.keys, body: p.body })),
      modalGone: !document.getElementById('fSyncPickModal'),
      toast: document.getElementById('toastRoot').textContent,
      remaining: (TG.fellowship.syncCandidates('dept') || []).map((x) => x.ev.id)
    };
  }, Object.assign({ recOld: recOld }, ids));
  results['after_' + tag] = { recA: after.recA, recBcount: after.recBcount, recC: after.recC, remaining: after.remaining, patches: after.patches };
  check(!!after.recA && after.recA.type === 'dept' && after.recA.date === '2027-03-06' && after.recA.title === '3월 부서교제' && after.recA.body === '2027년 3월 6일 (토) 3월 부서교제\n은혜 나눔' && after.recA.eventId === ids.eA, tag + ' 선택한 evA → 새 부서 교제록 1건 생성(eventId 연결 · 기존 규칙 본문)');
  check(after.recBcount === 0, tag + ' 선택하지 않은 evB → 교제록 생성 0건(건드리지 않음)');
  check(after.recC.eventId === ids.eC && after.sameCCount === 1 && after.recC.body === '직접 쓴 글' && JSON.stringify(after.recC.people) === JSON.stringify(['김형제b']) && JSON.stringify(after.recC.photos) === JSON.stringify(['data:image/jpeg;base64,ZZZ']), tag + ' 기존 글 → 중복 생성 없이 eventId만 연결 · body·people·photos 100% 보존');
  const flat = after.patches.find((p) => p.keys.some((k) => k.indexOf(recOld + '/') === 0));
  check(!!flat && flat.keys.length === 1 && flat.keys[0] === recOld + '/eventId' && flat.body[recOld + '/eventId'] === ids.eC, tag + ' 기존 글 연결 PATCH = 평탄 multi-path 키(recId/eventId) 1개만');
  check(after.modalGone && after.toast.indexOf('새로 등록 1건') >= 0 && after.toast.indexOf('기존 기록 연결 1건') >= 0, tag + ' 불러오기 후 모달 닫힘 · 결과 토스트(새로 등록 1건 · 기존 기록 연결 1건)');
  check(after.remaining.length === 1 && after.remaining[0] === ids.eB, tag + ' 미선택 evB만 후보로 남음');
  await overflow('일정 불러오기 후 부서교제록');

  /* ---------- 10) 버전 · 콘솔 에러 ---------- */
  const ver = await page.evaluate(() => TG.VERSION);
  check(ver === '1225-60', tag + ' 앱 버전 1225-60 (' + ver + ')');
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
  console.log('\n=== 1225-60 일정 머리말 칩·달력 일정 불러오기 모달 단순화 브라우저 검증: ' + passed + ' 통과, ' + failed + ' 실패 · 콘솔에러 ' + results.errors.length + ' · 스크린샷 ' + results.shots.length + '장 ===');
  process.exit(failed || results.errors.length ? 1 : 0);
})().catch((e) => { console.error('브라우저 테스트 예외:', e); fs.writeFileSync(REPORT, JSON.stringify(Object.assign({ error: String((e && e.stack) || e) }, results), null, 2)); process.exit(1); });
