// 1225-63 브라우저 검증 — 동행부(TOGETHER): 일정 연동 필수화(새 기록 버튼 제거·달력 일정 불러오기만) + 빈 모달 「일정 등록하러 가기」 + 순번 배지 맨 앞·태그색 통일 + 일정 교제내용 괄호 표시
//  viewport: 390×844
//  - 부서·임원·심방 교제록 탭: 「➕ 새 기록」 없음 · 「📅 달력 일정 불러오기」만 · 빈 목록에도 달력 일정 불러오기 버튼만
//  - 미연결 일정 0건: 「📅 달력 일정 불러오기」→ 안내 모달(닫기 / 📅 일정 등록하러 가기) → 일정 탭 + 머리말 칩(부서교제·임원교제·부서심방) 미리 선택된 일정 추가 폼
//  - 순번 배지 [1번] 이 제목 맨 앞 + 카드 태그색과 같은 색(computed style) · 대표 스크린샷 seq_badge_front_1225_63_390.png
//  - 일정 교제내용(fellowshipNote) 괄호 표시: 일정 카드 제목 「3월 부서교제 (은혜 나눔)」 · 대표 스크린샷 sync_empty_1225_63_390.png
//  - 가로 넘침 0 · 콘솔 에러 0
// usage: node test/browser_1225_63.js
const fs = require('fs');
const path = require('path');
const http = require('http');
const puppeteer = require('/workspace/uilab/node_modules/puppeteer');

const ROOT = path.join(__dirname, '..');
const OUT = path.join(__dirname, 'shots');
const REPORT = path.join(__dirname, 'sync_empty_1225_63_report.json');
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
    /* 부서교제 일정 1건 — 교제록과 이미 연결(미연결 후보 0건 유지) + 교제내용(fellowshipNote) 괄호 표시 확인용 */
    await set('together_events/ev_b63_d', Object.assign({}, evBase, { title: '3월 부서교제', start: '2027-03-06', place: '청년부실', fellowshipKind: 'dept', fellowshipNote: '은혜 나눔', fellowshipId: 'rec_b63_d', createdAt: 711 }));
    const recBase = { people: [], photos: [], author: '최성영', authorKey: me.key, createdAt: 800 };
    await set('together_fellowship/rec_b63_d', Object.assign({}, recBase, { type: 'dept', date: '2027-03-06', title: '3월 부서교제', place: '청년부실', body: '2027년 3월 6일 (토) 3월 부서교제\n은혜 나눔', photos: [], eventId: 'ev_b63_d', createdAt: 801 }));
    await set('together_fellowship/o63_1', Object.assign({}, recBase, { type: 'officer', date: '2027-01-02', title: '동행부 임원교제', officerType: '동행부 임원교제', officerTypeId: 'dept_off', body: '임원 나눔', createdAt: 2 }));
    await set('together_fellowship/o63_2', Object.assign({}, recBase, { type: 'officer', date: '2027-01-03', title: '부서장 임원교제', officerType: '부서장 임원교제', officerTypeId: 'head_off', body: '부서장 나눔', createdAt: 3 }));
    await set('together_fellowship/v63_1', Object.assign({}, recBase, { type: 'visit', date: '2027-02-01', title: '김성도', body: '심방 나눔', createdAt: 5 }));
  });
  await sleep(700);

  /* ---------- 1) 세 탭 모두 「➕ 새 기록」 없음 · 「📅 달력 일정 불러오기」만 ---------- */
  await page.evaluate(() => { TG.app.go('fellowship'); });
  await sleep(300);
  for (const tp of ['dept', 'officer', 'visit']) {
    await page.evaluate((t) => { TG.fellowship.setType(t); }, tp);
    await sleep(350);
    const r = await page.evaluate((t) => {
      const sec = document.querySelector('.f-section[data-ftype="' + t + '"]');
      const txt = sec ? sec.textContent : '';
      const sync = document.getElementById('fSync_' + t);
      return { hasNew: !!document.getElementById('fNew_' + t), hasNewTxt: txt.indexOf('새 기록') >= 0, syncTxt: sync ? sync.textContent.trim() : '', hasSync: !!sync };
    }, tp);
    results['tab_' + tp] = r;
    check(!r.hasNew && !r.hasNewTxt, tag + ' ' + tp + ' 탭 — 「➕ 새 기록」 버튼 없음');
    check(r.hasSync && r.syncTxt === '📅 달력 일정 불러오기', tag + ' ' + tp + ' 탭 — 「📅 달력 일정 불러오기」 버튼만 (' + r.syncTxt + ')');
    await overflow(tp + ' 탭');
  }

  /* ---------- 2) 순번 배지 [1번] 제목 맨 앞 + 카드 태그색 통일(computed style) ---------- */
  await page.evaluate(() => { TG.fellowship.setType('officer'); });
  await sleep(350);
  const offBadges = await page.evaluate(() => {
    const out = {};
    for (const id of ['o63_1', 'o63_2']) {
      const card = document.querySelector('.fcard[data-id="' + id + '"]');
      const title = card ? card.querySelector('.fcard-title') : null;
      const no = card ? card.querySelector('.fcard-title .entry-no') : null;
      const dot = card ? card.querySelector('.fcard-title .off-dot') : null;
      out[id] = {
        cardCls: card ? card.className : '', title: title ? title.textContent.replace(/\s+/g, ' ').trim() : '',
        startsNo: !!(title && title.textContent.trim().indexOf('번') >= 0 && title.textContent.trim().indexOf('번') <= 2),
        noBeforeDot: !!(no && dot && (no.compareDocumentPosition(dot) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0),
        noColor: no ? getComputedStyle(no).color : '', noBg: no ? getComputedStyle(no).backgroundColor : '', noBd: no ? getComputedStyle(no).borderTopColor : ''
      };
    }
    return out;
  });
  results['officer_badges_' + tag] = offBadges;
  check(offBadges.o63_1.title === '1번 동행부 임원교제' && offBadges.o63_1.startsNo && offBadges.o63_1.noBeforeDot, tag + ' 임원교제 카드 — [1번] 이 제목 맨 앞 (' + offBadges.o63_1.title + ')');
  check(offBadges.o63_2.title === '1번 부서장 임원교제' && offBadges.o63_2.startsNo, tag + ' 임원교제 카드 — [1번] 부서장 임원교제(유형별 번호)');
  check(offBadges.o63_1.noColor === 'rgb(37, 99, 235)' && offBadges.o63_1.noBg === 'rgb(229, 236, 253)' && offBadges.o63_1.noBd === 'rgb(157, 185, 246)', tag + ' 임원교제 배지 색 = 동행부 임원교제 파랑 태그색 + 틴트 (' + [offBadges.o63_1.noColor, offBadges.o63_1.noBg, offBadges.o63_1.noBd].join(' / ') + ')');
  check(offBadges.o63_2.noColor === 'rgb(124, 58, 237)' && offBadges.o63_2.noBg === 'rgb(239, 231, 253)', tag + ' 임원교제 배지 색 = 부서장 임원교제 보라 태그색 + 틴트 (' + [offBadges.o63_2.noColor, offBadges.o63_2.noBg].join(' / ') + ')');
  await overflow('임원교제 순번 배지');
  await shot('seq_badge_front_1225_63_390.png');

  await page.evaluate(() => { TG.fellowship.setType('visit'); });
  await sleep(350);
  const visBadge = await page.evaluate(() => {
    const card = document.querySelector('.fcard[data-id="v63_1"]');
    const title = card ? card.querySelector('.fcard-title') : null;
    const no = card ? card.querySelector('.fcard-title .entry-no') : null;
    return { title: title ? title.textContent.replace(/\s+/g, ' ').trim() : '', noColor: no ? getComputedStyle(no).color : '', noBg: no ? getComputedStyle(no).backgroundColor : '' };
  });
  results['visit_badge_' + tag] = visBadge;
  check(visBadge.title === '1번 김성도', tag + ' 심방교제 카드 — [1번] 이 제목 맨 앞 (' + visBadge.title + ')');
  check(visBadge.noColor === 'rgb(157, 23, 77)' && visBadge.noBg === 'rgb(252, 231, 243)', tag + ' 심방교제 배지 색 = 로즈 태그색 (' + [visBadge.noColor, visBadge.noBg].join(' / ') + ')');
  await page.evaluate(() => { TG.fellowship.setType('dept'); });
  await sleep(350);
  const deptBadge = await page.evaluate(() => {
    const card = document.querySelector('.fcard[data-id="rec_b63_d"]');
    const title = card ? card.querySelector('.fcard-title') : null;
    const no = card ? card.querySelector('.fcard-title .entry-no') : null;
    return { title: title ? title.textContent.replace(/\s+/g, ' ').trim() : '', noColor: no ? getComputedStyle(no).color : '', noBg: no ? getComputedStyle(no).backgroundColor : '' };
  });
  results['dept_badge_' + tag] = deptBadge;
  check(deptBadge.title === '1번 3월 부서교제' && deptBadge.noColor === 'rgb(22, 101, 52)' && deptBadge.noBg === 'rgb(220, 252, 231)', tag + ' 부서교제 카드 — [1번] 제목 앞 · 초록 태그색 (' + deptBadge.title + ' / ' + deptBadge.noColor + ')');
  await overflow('부서교제 순번 배지');

  /* ---------- 3) 0건 모달 → 「📅 일정 등록하러 가기」 → 일정 탭 + 머리말 칩 자동 선택 ---------- */
  await page.evaluate(() => { TG.fellowship.setType('dept'); });
  await sleep(300);
  await click('#fSync_dept');
  await page.waitForSelector('#fSyncEmptyModal', { visible: true, timeout: 6000 });
  await sleep(250);
  const em = await page.evaluate(() => {
    const box = document.getElementById('fSyncEmptyModal');
    const msg = document.getElementById('fSyncEmptyMsg');
    const close = document.getElementById('fSyncEmptyClose');
    const go = document.getElementById('fSyncEmptyGo');
    return { modal: !!box, pick: !!document.getElementById('fSyncPickModal'), msg: msg ? msg.textContent.trim() : '', close: close ? close.textContent.trim() : '', go: go ? go.textContent.trim() : '', toast: (document.getElementById('toastRoot') || {}).textContent || '' };
  });
  results['empty_modal_' + tag] = em;
  check(em.modal && !em.pick, tag + ' 부서교제 0건 → 안내 모달 열림(토스트만 아님 · 불러오기 목록 모달 아님)');
  check(em.msg === '불러올 새 일정이 없어요. 달력에서 먼저 일정을 등록해 주세요.', tag + ' 안내 문구 — «' + em.msg + '»');
  check(em.close === '닫기' && em.go === '📅 일정 등록하러 가기', tag + ' 버튼 — 닫기 / 📅 일정 등록하러 가기');
  await overflow('0건 안내 모달');
  await shot('sync_empty_1225_63_390.png');
  await click('#fSyncEmptyGo');
  await page.waitForSelector('#evFormModal', { visible: true, timeout: 6000 });
  await sleep(300);
  const goDept = await page.evaluate(() => ({
    emptyGone: !document.getElementById('fSyncEmptyModal'),
    form: !!document.getElementById('evFormModal'),
    tab: TG.ui ? null : null,
    ftab: (window.TG.ui && TG.ui.fellowshipType) || '',
    bodyTab: !!(document.querySelector('#bnav .bnav-btn.active[data-tab="fellowship"]')),
    active: document.querySelector('#evPrefixSeg .seg-btn.active') ? document.querySelector('#evPrefixSeg .seg-btn.active').textContent : '',
    pkind: document.querySelector('#evPrefixSeg .seg-btn.active') ? document.querySelector('#evPrefixSeg .seg-btn.active').getAttribute('data-pkind') : '',
    noteShown: document.getElementById('evFellowshipNoteWrap') ? document.getElementById('evFellowshipNoteWrap').style.display !== 'none' : false
  }));
  results['go_dept_' + tag] = goDept;
  check(goDept.emptyGone && goDept.form && goDept.ftab === 'events' && goDept.bodyTab, tag + ' 일정 등록하러 가기 → 모달 닫고 교제록 › 일정 탭 + 일정 추가 폼');
  check(goDept.active === '부서교제' && goDept.pkind === 'dept' && goDept.noteShown, tag + ' 부서교제 머리말 칩 미리 선택 · 교제내용 칸 표시');
  await overflow('일정 추가 폼(부서교제 머리말)');
  await page.evaluate(() => { TG.closeModal(); }); await sleep(300);

  /* 임원교제 · 심방교제도 같은 흐름 — 각 탭으로 돌아가 0건 모달 → 등록하러 가기 */
  for (const [tp, kind, label, note] of [['officer', 'officer', '임원교제', false], ['visit', 'visit', '부서심방', false]]) {
    await page.evaluate((t) => { TG.fellowship.setType(t); }, tp);
    await sleep(350);
    await click('#fSync_' + tp);
    await page.waitForSelector('#fSyncEmptyModal', { visible: true, timeout: 6000 });
    await sleep(200);
    const m = await page.evaluate(() => ({ modal: !!document.getElementById('fSyncEmptyModal'), msg: (document.getElementById('fSyncEmptyMsg') || {}).textContent || '' }));
    check(m.modal && m.msg.indexOf('불러올 새 일정이 없어요') >= 0, tag + ' ' + tp + ' 0건 → 안내 모달');
    await click('#fSyncEmptyGo');
    await page.waitForSelector('#evFormModal', { visible: true, timeout: 6000 });
    await sleep(250);
    const g = await page.evaluate(() => ({
      ftab: (window.TG.ui && TG.ui.fellowshipType) || '',
      active: document.querySelector('#evPrefixSeg .seg-btn.active') ? document.querySelector('#evPrefixSeg .seg-btn.active').textContent : '',
      pkind: document.querySelector('#evPrefixSeg .seg-btn.active') ? document.querySelector('#evPrefixSeg .seg-btn.active').getAttribute('data-pkind') : '',
      noteShown: document.getElementById('evFellowshipNoteWrap') ? document.getElementById('evFellowshipNoteWrap').style.display !== 'none' : false
    }));
    check(g.ftab === 'events' && g.active === label && g.pkind === kind && g.noteShown === note, tag + ' ' + tp + ' 일정 등록하러 가기 → 일정 탭 + 머리말 칩 «' + label + '» 미리 선택');
    await page.evaluate(() => { TG.closeModal(); }); await sleep(250);
  }

  /* ---------- 4) 일정 교제내용 괄호 표시 — 일정 카드(교제록 › 일정) ---------- */
  await page.evaluate(() => { TG.fellowship.setType('events'); TG.events.setQuery('3월 부서교제'); });
  await sleep(400);
  const evTitle = await page.evaluate(() => {
    const card = document.querySelector('.ev-card[data-id="ev_b63_d"]');
    const t = card ? card.querySelector('.ev-card-title') : null;
    return { card: !!card, title: t ? t.textContent.trim() : '', dbTitle: (TG.data.together_events.ev_b63_d || {}).title || '' };
  });
  results['display_title_' + tag] = evTitle;
  check(evTitle.card && evTitle.title === '3월 부서교제 (은혜 나눔)', tag + ' 일정 카드 제목 — 「3월 부서교제 (은혜 나눔)」 (' + evTitle.title + ')');
  check(evTitle.dbTitle === '3월 부서교제', tag + ' DB 원본 ev.title 은 그대로 「3월 부서교제」');
  await overflow('일정 카드 제목(괄호)');
  /* 편집 폼은 제목·교제내용 분리 */
  await page.evaluate(() => { TG.fellowship.openForm('dept', 'rec_b63_d'); });
  await page.waitForSelector('.fp-ov', { timeout: 6000 });
  await sleep(300);
  const fpContent = await page.evaluate(() => (document.getElementById('fpContent') || {}).value || '');
  check(fpContent.indexOf('3월 부서교제') >= 0, tag + ' 기존 부서교제 편집(수정) 열림 — 내용 «' + fpContent.split('\n')[0] + '»');
  await page.evaluate(() => { const b = document.getElementById('fpClose'); if (b) b.click(); });
  await sleep(450);
  /* 새 기록 버튼 없이 기존 기록 수정은 그대로 저장 가능 */
  await page.evaluate(() => { TG.fellowship.setType('officer'); });
  await sleep(350);
  await page.evaluate(() => { TG.fellowship.openForm('officer', 'o63_1'); });
  await page.waitForSelector('#fSaveBtn', { visible: true, timeout: 6000 });
  await sleep(250);
  const editOk = await page.evaluate(() => ({ form: !!document.getElementById('fBody'), title: (document.getElementById('fBody') || {}).value || '', modal: !!document.querySelector('#modalRoot .modal-box') }));
  check(editOk.form && editOk.title.indexOf('임원 나눔') >= 0, tag + ' 기존 임원교제 편집(수정) — 일정 없이도 그대로 열림');
  await page.evaluate(() => { TG.closeModal(); }); await sleep(250);

  /* ---------- 5) 버전 · 콘솔 에러 ---------- */
  const ver = await page.evaluate(() => TG.VERSION);
  check(ver === '1225-63', tag + ' 앱 버전 1225-63 (' + ver + ')');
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
  console.log('\n=== 1225-63 일정 연동 필수화·순번 배지 앞+태그색·교제내용 괄호 브라우저 검증: ' + passed + ' 통과, ' + failed + ' 실패 · 콘솔에러 ' + results.errors.length + ' · 스크린샷 ' + results.shots.length + '장 ===');
  process.exit(failed || results.errors.length ? 1 : 0);
})().catch((e) => { console.error('브라우저 테스트 예외:', e); fs.writeFileSync(REPORT, JSON.stringify(Object.assign({ error: String((e && e.stack) || e) }, results), null, 2)); process.exit(1); });
