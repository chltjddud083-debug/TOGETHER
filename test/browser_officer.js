// 1225-53 브라우저 검증 — 동행부(TOGETHER) 임원교제 3종·유형별 번호·분류 필터 · 포스터 부서교제 전용 · 참석자 이름 중복 수정 · 부서원 순서 일괄 저장
//  viewport: 390×844 · 360×640 · 1280×900
//  - 임원교제 탭: 분류 필터 칩(전체/동행부/청년전체/부서장 + 건수), 유형별 독립 번호(#1, #2 …), 🖼 포스터 버튼 없음
//  - 임원교제 새 기록 폼: 수동 제목 입력칸 없음 · 3종 선택(선택한 종류가 제목) · 참석자 칩 이름 중복 0 · 포스터 버튼 없음
//  - 임원교제 참석 체크 후 저장 → 카드·수정 폼에서 이름 1번만(중복 0)
//  - 심방교제 탭: 포스터 버튼·포스터 진입 없음
//  - 부서교제 탭: 완성된 포스터 미리보기·이미지 저장·통합 포스터 화면 그대로 유지
//  - 출석부 → 부서원 관리: 드래그 여러 번 이동 중 Firebase 쓰기 0회 · 저장 바 표시 · 취소 시 원복 · 순서 저장 클릭 시 1회 일괄 PATCH
//  - 390·360·1280 가로 넘침 0 · 콘솔 에러 0
//  스크린샷: test/shots/officer_1225_53_390.png · officer_form_1225_53_390.png · visit_no_poster_390.png · member_order_bar_390.png (+ 360 변형, officer_1225_53_1280.png)
// usage: node test/browser_officer.js
const fs = require('fs');
const path = require('path');
const http = require('http');
const puppeteer = require('/workspace/uilab/node_modules/puppeteer');

const ROOT = path.join(__dirname, '..');
const OUT = path.join(__dirname, 'shots');
const REPORT = path.join(__dirname, 'officer_report.json');
const CHROME = '/workspace/.cache/puppeteer/chrome/linux-160.0.8195.19/chrome-linux64/chrome';
const MIME = { '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'application/javascript; charset=utf-8', '.json': 'application/json', '.webmanifest': 'application/manifest+json', '.png': 'image/png', '.jpg': 'image/jpeg', '.svg': 'image/svg+xml' };

function serve(root) {
  return new Promise((res) => {
    const srv = http.createServer((q, r) => {
      const u = decodeURIComponent(q.url.split('?')[0]);
      const rel = u === '/' ? '/index.html' : u;
      const file = path.join(root, path.normalize(rel).replace(/^((\.\.[/\\])+)/, ''));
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

/* 가짜 Firebase (test/browser_event_chk.js 와 같은 방식) */
function stubPage(seed) {
  const db = JSON.parse(JSON.stringify(seed || {}));
  window.__db = db; window.__net = [];
  Object.defineProperty(navigator, 'serviceWorker', { value: undefined, configurable: true });
  function getPath(p) { let cur = db; for (const s of p.split('/').filter(Boolean)) { if (cur == null || typeof cur !== 'object') return null; cur = cur[s]; } return cur === undefined ? null : JSON.parse(JSON.stringify(cur)); }
  function setPath(p, v) { const seg = p.split('/').filter(Boolean); let cur = db; for (let i = 0; i < seg.length - 1; i++) { if (cur[seg[i]] == null || typeof cur[seg[i]] !== 'object') cur[seg[i]] = {}; cur = cur[seg[i]]; } if (v == null) delete cur[seg[seg.length - 1]]; else cur[seg[seg.length - 1]] = JSON.parse(JSON.stringify(v)); }
  function mergeInto(obj, patch) { for (const k of Object.keys(patch)) { const v = patch[k]; if (v === null) delete obj[k]; else if (v && typeof v === 'object' && !Array.isArray(v)) { if (!obj[k] || typeof obj[k] !== 'object') obj[k] = {}; mergeInto(obj[k], v); } else obj[k] = JSON.parse(JSON.stringify(v)); } }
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
      else if (m === 'PATCH') { const v = JSON.parse(opt.body); const cur = getPath(p); const base = cur && typeof cur === 'object' ? cur : {}; mergeInto(base, v); setPath(p, base); body = getPath(p); }
      else if (m === 'DELETE') { setPath(p, null); body = null; }
      else if (m === 'POST') { const v = JSON.parse(opt.body); const key = 'p' + String(++seq).padStart(3, '0'); setPath(p + '/' + key, v); body = { name: key }; }
    } catch (e) { return Promise.resolve({ ok: false, status: 500, json: () => Promise.resolve({ error: String(e) }) }); }
    return Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve(JSON.parse(JSON.stringify(body))) });
  };
}

/* 부서원 4명(실제 동행부처럼 최성영·손탁안 포함) + 임원교제 5건(부서장 2 · 청년전체 1 · 동행부 2) + 심방 1 + 부서교제 1 */
const SEED = {
  together_members: {
    m1: { name: '최성영', gender: 'b', order: 1, active: true, role: '부서장', createdAt: 1 },
    m2: { name: '손탁안', gender: 'b', order: 2, active: true, role: '형제차장', createdAt: 2 },
    m3: { name: '박인혜', gender: 's', order: 3, active: true, role: '자매총무', createdAt: 3 },
    m4: { name: '선가영', gender: 's', order: 4, active: true, role: '자매차장', createdAt: 4 }
  },
  together_fellowship: {
    o_b1: { type: 'officer', date: '2026-12-01', title: '부서장 임원교제', officerType: '부서장 임원교제', people: ['최성영b'], body: '부서장 1차 나눔', place: '청년부실', author: '최성영', createdAt: 101 },
    o_b2: { type: 'officer', date: '2026-12-20', title: '부서장 임원교제', officerType: '부서장 임원교제', people: ['최성영b', '손탁안b'], body: '부서장 2차 나눔', place: '청년부실', author: '최성영', createdAt: 102 },
    o_c1: { type: 'officer', date: '2026-12-10', title: '청년전체 임원교제', officerType: '청년전체 임원교제', people: [], body: '청년 전체 임원 나눔', place: '본당', author: '최성영', createdAt: 103 },
    /* 예전 기록(호환): officerType 없음 · 제목 '동행부 임원교제' · 이름 중복 저장(손탁안b + 손탁안) */
    o_legacy: { type: 'officer', date: '2026-12-22', title: '동행부 임원교제', people: ['최성영b', '손탁안b', '손탁안'], body: '동행부 임원 나눔', place: '청년부실', author: '최성영', createdAt: 104 },
    /* 예전 기록(호환): 제목에 키워드 없음 → 기본 동행부 임원교제 */
    o_d2: { type: 'officer', date: '2026-12-24', title: '12월 임원 교제의 밤', people: ['최성영b', '손탁안b'], body: '12월 임원 나눔', place: '청년부실', author: '최성영', createdAt: 105 },
    v1: { type: 'visit', date: '2026-12-18', title: '김성도 가정 심방', people: ['박인혜s'], body: '심방 나눔', place: '가정', author: '최성영', createdAt: 201 },
    d1: { type: 'dept', date: '2026-12-26', title: '12월 부서교제', org: '동행부', deptName: '동행부', meetingName: '동행부', meetType: '부서별교제', names: '최성영b, 박인혜s', names2: '', people: ['최성영b', '박인혜s'], body: '부서 나눔 내용', place: '청년부실', author: '최성영', createdAt: 301 }
  }
};

const results = { checks: [], errors: [], shots: [], summary: null };
function check(ok, msg) { results.checks.push({ ok: !!ok, msg }); console.log('  ' + (ok ? '✓' : '✗') + ' ' + msg); }

async function dragRow(page, fromId, toId) {
  const info = await page.evaluate((fid, tid) => {
    const h = document.querySelector('.member-row[data-mid="' + fid + '"] .drag-handle');
    const t = document.querySelector('.member-row[data-mid="' + tid + '"]');
    if (!h || !t) return null;
    const hr = h.getBoundingClientRect(), tr = t.getBoundingClientRect();
    return { hx: hr.left + hr.width / 2, hy: hr.top + hr.height / 2, tx: hr.left + hr.width / 2, ty: tr.top + 3 };
  }, fromId, toId);
  if (!info) return false;
  await page.mouse.move(info.hx, info.hy);
  await page.mouse.down();
  await page.mouse.move(info.tx, info.ty, { steps: 12 });
  await sleep(140);
  await page.mouse.up();
  await sleep(180);
  return true;
}

async function runViewport(browser, base, w, h, tag, full) {
  const page = await browser.newPage();
  const errs = [];
  page.on('console', (m) => { if (m.type() === 'error') errs.push('console: ' + m.text().slice(0, 300)); });
  page.on('pageerror', (e) => errs.push('pageerror: ' + String((e && e.message) || e).slice(0, 300)));
  await page.setViewport({ width: w, height: h, deviceScaleFactor: 2 });
  await page.evaluateOnNewDocument(stubPage, SEED);
  await page.setRequestInterception(true);
  page.on('request', (req) => { const u = req.url(); if (/^http:\/\/127\.0\.0\.1/.test(u) || /^data:/.test(u) || /^blob:/.test(u)) req.continue().catch(() => {}); else req.abort().catch(() => {}); });

  const shot = async (name) => { await sleep(240); const file = path.join(OUT, name); await page.screenshot({ path: file }); results.shots.push(path.relative(ROOT, file)); console.log('  📸 ' + name); };
  const fill = (sel, v) => page.$eval(sel, (el, vv) => { const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set; set.call(el, vv); el.dispatchEvent(new Event('input', { bubbles: true })); }, v);

  console.log('\n=== ' + tag + 'px ===');
  await page.goto(base, { waitUntil: 'domcontentloaded', timeout: 15000 });
  await page.waitForSelector('.gate-card', { timeout: 8000 });
  await page.click('.gate-tab:nth-child(2)'); await sleep(150);
  await fill('#signupId', 'choe'); await fill('#signupName', '최성영'); await fill('#signupPw', '1234'); await fill('#signupPw2', '1234');
  await page.click('#btnSignup');
  await page.waitForSelector('#appShell', { visible: true, timeout: 10000 });
  await page.waitForFunction(() => !document.getElementById('toastRoot').children.length, { timeout: 6000 }).catch(() => {});
  await sleep(250);
  /* 승인된 임원 계정 1명 추가(접미사 없는 계정 이름 → 표시 이름 손탁안b) — 이름 중복 버그 재현 조건 */
  await page.evaluate(() => {
    TG.data.together_users = TG.data.together_users || {};
    TG.data.together_users.u_off2 = { id: 'takan', name: '손탁안', role: 'officer', status: 'approved', key: 'u_off2' };
    window.__db.together_users = window.__db.together_users || {};
    window.__db.together_users.u_off2 = { id: 'takan', name: '손탁안', role: 'officer', status: 'approved', key: 'u_off2' };
  });

  /* ---------- 1) 임원교제 탭: 분류 필터·유형별 번호·포스터 없음 ---------- */
  await page.evaluate(() => { TG.app.go('fellowship'); TG.fellowship.setType('officer'); });
  await page.waitForSelector('#fOffKinds', { timeout: 6000 });
  await sleep(250);
  const off = await page.evaluate(() => {
    const chips = Array.from(document.querySelectorAll('#fOffKinds .f-offfilter')).map((b) => b.textContent.replace(/\s+/g, ' ').trim());
    const cards = Array.from(document.querySelectorAll('#fList_officer .fcard')).map((c) => ({
      id: c.getAttribute('data-id'),
      title: c.querySelector('.fcard-title') ? c.querySelector('.fcard-title').textContent.replace(/\s+/g, ' ').trim() : '',
      no: c.querySelector('.off-no') ? c.querySelector('.off-no').textContent.trim() : ''
    }));
    return {
      chips, cards,
      activeChip: document.querySelector('#fOffKinds .f-offfilter.active') ? document.querySelector('#fOffKinds .f-offfilter.active').getAttribute('data-okind') : null,
      posterBtn: document.querySelectorAll('#fList_officer .fp-card-bt, #fList_officer [id^="fPosterBtn_"]').length,
      posterTxt: document.querySelector('#fList_officer').textContent.indexOf('🖼') >= 0 || document.querySelector('#fList_officer').textContent.indexOf('포스터') >= 0,
      headSub: document.querySelector('[data-ftype="officer"] .card-sub') ? document.querySelector('[data-ftype="officer"] .card-sub').textContent : '',
      overflow: document.documentElement.scrollWidth > window.innerWidth + 1
    };
  });
  results[tag + '_officerList'] = off;
  check(JSON.stringify(off.chips) === JSON.stringify(['전체 5', '동행부 임원교제 2', '청년전체 임원교제 1', '부서장 임원교제 2']), tag + ' 임원교제 분류 필터 칩 4개 + 건수: ' + JSON.stringify(off.chips));
  check(off.activeChip === '', tag + ' 기본 필터 = 전체');
  const byId = {}; off.cards.forEach((c) => { byId[c.id] = c; });
  check(off.cards.length === 5, tag + ' 임원교제 카드 5건');
  check(byId.o_b1 && byId.o_b1.title === '부서장 임원교제 #1' && byId.o_b1.no === '#1', tag + ' 부서장 임원교제 1차 = #1 (' + (byId.o_b1 && byId.o_b1.title) + ')');
  check(byId.o_b2 && byId.o_b2.title === '부서장 임원교제 #2' && byId.o_b2.no === '#2', tag + ' 부서장 임원교제 2차 = #2 (' + (byId.o_b2 && byId.o_b2.title) + ')');
  check(byId.o_c1 && byId.o_c1.title === '청년전체 임원교제 #1' && byId.o_c1.no === '#1', tag + ' 청년전체 임원교제 = 별도 #1 (' + (byId.o_c1 && byId.o_c1.title) + ')');
  check(byId.o_legacy && byId.o_legacy.title === '동행부 임원교제 #1' && byId.o_legacy.no === '#1', tag + ' 예전 기록(제목 동행부 임원교제) = 동행부 임원교제 #1 (' + (byId.o_legacy && byId.o_legacy.title) + ')');
  check(byId.o_d2 && byId.o_d2.title === '동행부 임원교제 #2' && byId.o_d2.no === '#2', tag + ' 예전 기록(키워드 없는 제목) = 동행부 임원교제 #2 (' + (byId.o_d2 && byId.o_d2.title) + ')');
  check(off.posterBtn === 0 && !off.posterTxt, tag + ' 임원교제 카드: 🖼 포스터 버튼·포스터 진입 없음');
  check(off.headSub.indexOf('· 5건') >= 0, tag + ' 헤더 건수 5건 (' + off.headSub.trim() + ')');
  check(!off.overflow, tag + ' 임원교제 목록 가로 넘침 없음');

  /* 접힌 카드 펼침: 예전 기록의 중복 이름이 1번씩만 */
  const legacyDetail = await page.evaluate(() => {
    const c = document.querySelector('#fList_officer .fcard[data-id="o_legacy"]');
    c.querySelector('.fcard-sum').click();
    const d = c.querySelector('.fcard-detail');
    return {
      open: c.classList.contains('open'),
      chips: Array.from(d.querySelectorAll('.person-chip')).map((x) => x.textContent.trim()),
      meta: d.querySelector('.fcard-meta') ? d.querySelector('.fcard-meta').textContent.replace(/\s+/g, ' ').trim() : '',
      posterBtn: d.querySelectorAll('.fp-card-bt, [id^="fPosterBtn_"]').length
    };
  });
  results[tag + '_legacyDetail'] = legacyDetail;
  check(legacyDetail.open && legacyDetail.chips.length === 2 && legacyDetail.chips.filter((x) => x === '손탁안b').length === 1 && legacyDetail.chips.filter((x) => x === '최성영b').length === 1, tag + ' 예전 임원교제 카드 펼침: 중복 저장 이름도 1번씩만 (' + legacyDetail.chips.join(', ') + ')');
  check(legacyDetail.meta.indexOf('총 2명') >= 0 && legacyDetail.posterBtn === 0, tag + ' 카드 상세: 총 2명 · 포스터 버튼 없음');
  if (full) await shot('officer_1225_53_' + tag + '.png');

  /* 필터 클릭: 부서장 임원교제 → 2건, 번호 유지(#1, #2) */
  await page.click('#fOffKinds .f-offfilter[data-okind="부서장 임원교제"]');
  await sleep(220);
  const filtB = await page.evaluate(() => ({
    ids: Array.from(document.querySelectorAll('#fList_officer .fcard')).map((c) => c.getAttribute('data-id')),
    titles: Array.from(document.querySelectorAll('#fList_officer .fcard-title')).map((t) => t.textContent.replace(/\s+/g, ' ').trim()),
    active: document.querySelector('#fOffKinds .f-offfilter.active').getAttribute('data-okind'),
    sub: document.querySelector('[data-ftype="officer"] .card-sub').textContent
  }));
  results[tag + '_filterB'] = filtB;
  check(JSON.stringify(filtB.ids.slice().sort()) === JSON.stringify(['o_b1', 'o_b2']) && filtB.active === '부서장 임원교제' && filtB.sub.indexOf('· 2건') >= 0, tag + ' 필터 「부서장 임원교제」 → 해당 2건만 · 헤더 2건');
  check(filtB.titles.slice().sort().join(' | ') === '부서장 임원교제 #1 | 부서장 임원교제 #2', tag + ' 필터에서도 유형별 번호 유지 (#1, #2)');
  await page.click('#fOffKinds .f-offfilter[data-okind="청년전체 임원교제"]');
  await sleep(220);
  const filtC = await page.evaluate(() => ({
    ids: Array.from(document.querySelectorAll('#fList_officer .fcard')).map((c) => c.getAttribute('data-id')),
    title: document.querySelector('#fList_officer .fcard-title') ? document.querySelector('#fList_officer .fcard-title').textContent.replace(/\s+/g, ' ').trim() : ''
  }));
  check(JSON.stringify(filtC.ids) === JSON.stringify(['o_c1']) && filtC.title === '청년전체 임원교제 #1', tag + ' 필터 「청년전체 임원교제」 → 1건 · #1');
  await page.click('#fOffKinds .f-offfilter[data-okind=""]');
  await sleep(220);
  const allBack = await page.evaluate(() => document.querySelectorAll('#fList_officer .fcard').length);
  check(allBack === 5, tag + ' 필터 「전체」 → 5건 복귀');

  if (!full) {
    check(errs.length === 0, tag + ' 콘솔 에러 0 (' + errs.join(' | ') + ')');
    results.errors.push(...errs.map((e) => tag + ': ' + e));
    await page.close();
    return;
  }

  /* ---------- 2) 임원교제 새 기록: 3종 선택(제목)·참석자 이름 중복 0·포스터 없음 ---------- */
  await page.click('#fNew_officer');
  await page.waitForSelector('#modalRoot .modal-box', { timeout: 5000 });
  await sleep(200);
  const form0 = await page.evaluate(() => ({
    fTitle: !!document.getElementById('fTitle'),
    types: Array.from(document.querySelectorAll('#fOffTypes .f-offtype')).map((b) => b.textContent.trim()),
    active: document.querySelector('#fOffTypes .f-offtype.active') ? document.querySelector('#fOffTypes .f-offtype.active').textContent.trim() : '',
    posterBtn: !!document.querySelector('#modalRoot #fPosterBtn'),
    chips: Array.from(document.querySelectorAll('#fPeopleBox .person-toggle')).map((b) => b.getAttribute('data-p')),
    onChips: Array.from(document.querySelectorAll('#fPeopleBox .person-toggle.on')).map((b) => (b.textContent || '').replace('✓ ', '').trim()),
    overflow: document.documentElement.scrollWidth > window.innerWidth + 1
  }));
  results[tag + '_form0'] = form0;
  check(!form0.fTitle, tag + ' 임원교제 폼: 수동 제목 입력칸 없음(fTitle 없음)');
  check(JSON.stringify(form0.types) === JSON.stringify(['동행부 임원교제', '청년전체 임원교제', '부서장 임원교제']), tag + ' 임원교제 3종 선택 칩 표시');
  check(form0.active === '동행부 임원교제', tag + ' 기본 선택 = 동행부 임원교제');
  check(!form0.posterBtn && !(await page.$('.fp-ov')), tag + ' 임원교제 폼: 🖼 포스터 버튼·포스터 화면 없음');
  check(form0.chips.length === 2 && new Set(form0.chips).size === 2 && form0.chips.slice().sort().join(',') === '손탁안b,최성영b', tag + ' 임원교제 참석자 칩: 계정 이름(접미사 없음)과 겹쳐도 중복 0 (' + form0.chips.join(', ') + ')');

  /* 3종 중 부서장 임원교제 선택 → 참석 체크(두 명) 후 저장 */
  await page.click('#fOffType_2');
  await sleep(120);
  const pickedType = await page.evaluate(() => ({
    active: document.querySelector('#fOffTypes .f-offtype.active') ? document.querySelector('#fOffTypes .f-offtype.active').getAttribute('data-ot') : '',
    checked: document.getElementById('fOffType_2').getAttribute('aria-checked')
  }));
  check(pickedType.active === '부서장 임원교제' && pickedType.checked === 'true', tag + ' 「부서장 임원교제」 선택 → 활성·aria-checked');
  await page.click('#fPeopleBox .person-toggle[data-p="손탁안b"]');
  await page.click('#fPeopleBox .person-toggle[data-p="최성영b"]');
  await sleep(150);
  const checked = await page.evaluate(() => ({
    on: Array.from(document.querySelectorAll('#fPeopleBox .person-toggle.on')).map((b) => b.getAttribute('data-p')),
    count: document.querySelector('#fPeopleBox .people-count') ? document.querySelector('#fPeopleBox .people-count').textContent : '',
    chips: Array.from(document.querySelectorAll('#fPeopleBox .person-toggle')).map((b) => b.getAttribute('data-p'))
  }));
  results[tag + '_checked'] = checked;
  check(checked.on.length === 2 && new Set(checked.on).size === 2 && checked.chips.length === 2, tag + ' 참석 체크 후: 이름 2개만 1번씩(중복 0) · ' + checked.count.trim());
  await page.evaluate(() => { document.querySelector('#modalRoot .modal-box').scrollTop = 0; });
  await shot('officer_form_1225_53_' + tag + '.png');
  await fill('#fDate', '2027-01-10');
  await page.evaluate(() => { const el = document.getElementById('fBody'); el.value = '새 부서장 임원 모임 나눔'; el.dispatchEvent(new Event('input', { bubbles: true })); });
  await page.click('#fSaveBtn');
  await page.waitForFunction(() => !document.querySelector('.fp-ov') && !document.querySelector('#modalRoot .modal-box'), { timeout: 6000 }).catch(() => {});
  await sleep(350);
  const saved = await page.evaluate(() => {
    const list = Object.entries(window.__db.together_fellowship || {}).filter(([, v]) => v && v.type === 'officer');
    const rec = list.find(([, v]) => v.date === '2027-01-10');
    const cards = Array.from(document.querySelectorAll('#fList_officer .fcard')).map((c) => ({ id: c.getAttribute('data-id'), title: c.querySelector('.fcard-title') ? c.querySelector('.fcard-title').textContent.replace(/\s+/g, ' ').trim() : '' }));
    const chips = Array.from(document.querySelectorAll('#fOffKinds .f-offfilter')).map((b) => b.textContent.replace(/\s+/g, ' ').trim());
    return { rec: rec ? { id: rec[0], title: rec[1].title, officerType: rec[1].officerType, people: rec[1].people } : null, cards, chips };
  });
  results[tag + '_saved'] = saved;
  check(!!saved.rec && saved.rec.title === '부서장 임원교제' && saved.rec.officerType === '부서장 임원교제', tag + ' 저장: 선택한 종류가 제목·officerType 으로 저장 (' + (saved.rec && saved.rec.title) + ')');
  check(!!saved.rec && saved.rec.people.length === 2 && new Set(saved.rec.people).size === 2 && saved.rec.people.slice().sort().join(',') === '손탁안b,최성영b', tag + ' 저장 참석자: 중복 0 · 2명 (' + (saved.rec && saved.rec.people.join(', ')) + ')');
  const newCard = saved.cards.find((c) => saved.rec && c.id === saved.rec.id);
  check(!!newCard && newCard.title === '부서장 임원교제 #3', tag + ' 새 카드 제목: 부서장 임원교제 #3 (최신 = 유형별 마지막 번호) (' + (newCard && newCard.title) + ')');
  check(JSON.stringify(saved.chips) === JSON.stringify(['전체 6', '동행부 임원교제 2', '청년전체 임원교제 1', '부서장 임원교제 3']), tag + ' 저장 후 필터 건수 갱신: ' + JSON.stringify(saved.chips));

  /* 저장한 기록을 다시 열어(수정) 참석자 이름 중복 0 확인 */
  await page.evaluate((id) => {
    const c = document.querySelector('#fList_officer .fcard[data-id="' + id + '"]');
    if (c && c.classList.contains('collapsed')) c.querySelector('.fcard-sum').click();
  }, saved.rec.id);
  await sleep(200);
  const cardDetailSaved = await page.evaluate((id) => {
    const c = document.querySelector('#fList_officer .fcard[data-id="' + id + '"]');
    const d = c.querySelector('.fcard-detail');
    return { chips: Array.from(d.querySelectorAll('.person-chip')).map((x) => x.textContent.trim()), meta: d.querySelector('.fcard-meta') ? d.querySelector('.fcard-meta').textContent.replace(/\s+/g, ' ').trim() : '' };
  }, saved.rec.id);
  check(cardDetailSaved.chips.length === 2 && new Set(cardDetailSaved.chips).size === 2 && cardDetailSaved.meta.indexOf('총 2명') >= 0, tag + ' 저장 카드 펼침: 이름 2명 1번씩 · 총 2명');
  await page.evaluate((id) => {
    const c = document.querySelector('#fList_officer .fcard[data-id="' + id + '"] .fcard-detail');
    const b = Array.from(c.querySelectorAll('button')).find((x) => x.textContent.indexOf('수정') >= 0);
    if (b) b.click();
  }, saved.rec.id);
  await page.waitForSelector('#modalRoot .modal-box', { timeout: 5000 });
  await sleep(200);
  const editAgain = await page.evaluate(() => ({
    chips: Array.from(document.querySelectorAll('#fPeopleBox .person-toggle')).map((b) => b.getAttribute('data-p')),
    on: Array.from(document.querySelectorAll('#fPeopleBox .person-toggle.on')).map((b) => b.getAttribute('data-p')),
    active: document.querySelector('#fOffTypes .f-offtype.active') ? document.querySelector('#fOffTypes .f-offtype.active').getAttribute('data-ot') : ''
  }));
  check(editAgain.chips.length === 2 && new Set(editAgain.chips).size === 2 && editAgain.on.length === 2 && new Set(editAgain.on).size === 2 && editAgain.active === '부서장 임원교제', tag + ' 수정 폼 다시 열기: 참석자 칩 중복 0 · 2명 선택 · 종류 부서장 임원교제 (' + editAgain.chips.join(', ') + ')');
  await page.click('#modalRoot .modal-actions .btn.ghost');
  await sleep(260);

  /* ---------- 3) 심방교제: 포스터 없음 ---------- */
  await page.evaluate(() => TG.fellowship.setType('visit'));
  await page.waitForSelector('#fList_visit .fcard', { timeout: 5000 });
  await sleep(200);
  const vis = await page.evaluate(() => {
    const list = document.getElementById('fList_visit');
    const c = list.querySelector('.fcard');
    c.querySelector('.fcard-sum').click();
    const d = c.querySelector('.fcard-detail');
    return {
      cards: list.querySelectorAll('.fcard').length,
      posterBtn: list.querySelectorAll('.fp-card-bt, [id^="fPosterBtn_"]').length,
      posterTxt: list.textContent.indexOf('🖼') >= 0 || list.textContent.indexOf('포스터') >= 0,
      detailPoster: d.querySelectorAll('.fp-card-bt, [id^="fPosterBtn_"], .fp-pv-static').length,
      overflow: document.documentElement.scrollWidth > window.innerWidth + 1
    };
  });
  results[tag + '_visit'] = vis;
  check(vis.cards === 1 && vis.posterBtn === 0 && !vis.posterTxt && vis.detailPoster === 0, tag + ' 심방교제 카드: 포스터 버튼·미리보기 없음');
  await page.click('#fNew_visit');
  await page.waitForSelector('#modalRoot .modal-box', { timeout: 5000 });
  await sleep(150);
  const visForm = await page.evaluate(() => ({ posterBtn: !!document.querySelector('#modalRoot #fPosterBtn'), fTitle: !!document.getElementById('fTitle') }));
  check(!visForm.posterBtn && visForm.fTitle, tag + ' 심방교제 폼: 🖼 포스터 버튼 없음 · 기존 제목 입력칸 유지');
  await page.click('#modalRoot .modal-actions .btn.ghost');
  await sleep(260);
  await page.evaluate(() => { const el = document.querySelector('#fList_visit'); if (el) el.scrollIntoView({ block: 'start' }); });
  await shot('visit_no_poster_' + tag + '.png').catch(() => {});
  check(!vis.overflow, tag + ' 심방교제 목록 가로 넘침 없음');

  /* ---------- 4) 부서교제: 포스터 기능 그대로 유지 ---------- */
  await page.evaluate(() => TG.fellowship.setType('dept'));
  await page.waitForSelector('#fList_dept .fcard', { timeout: 5000 });
  await sleep(200);
  const dept = await page.evaluate(() => {
    const c = document.querySelector('#fList_dept .fcard');
    c.querySelector('.fcard-sum').click();
    const d = c.querySelector('.fcard-detail');
    const pv = d.querySelector('.fp-pv-static');
    return {
      cardPosterBtn: document.querySelectorAll('#fList_dept .fp-card-bt').length,
      staticPv: !!pv,
      imgSave: !!d.querySelector('[id^="fPosterImg_"]'),
      pvText: pv ? pv.textContent.replace(/\s+/g, ' ').trim().slice(0, 120) : '',
      overflow: document.documentElement.scrollWidth > window.innerWidth + 1
    };
  });
  results[tag + '_dept'] = dept;
  check(dept.staticPv && dept.imgSave && dept.cardPosterBtn === 0, tag + ' 부서교제 카드: 완성된 포스터 미리보기·이미지 저장 유지');
  check(dept.pvText.indexOf('동행부 부서별교제') >= 0 && dept.overflow === false, tag + ' 부서교제 포스터 내용 정상 · 가로 넘침 없음');
  await page.click('#fNew_dept');
  await page.waitForSelector('.fp-ov #fpPoster', { timeout: 5000 });
  await sleep(250);
  const deptPoster = await page.evaluate(() => ({
    open: !!document.querySelector('.fp-ov'), poster: !!document.getElementById('fpPoster'),
    saveImg: !!document.getElementById('fpSaveImg'), saveDb: !!document.getElementById('fpDbSave'),
    overflow: document.documentElement.scrollWidth > window.innerWidth + 1
  }));
  check(deptPoster.open && deptPoster.poster && deptPoster.saveImg && deptPoster.saveDb && !deptPoster.overflow, tag + ' 부서교제 통합 포스터 화면 정상 열림(이미지 저장·저장) · 넘침 없음');
  await page.click('#fpClose');
  await sleep(400);

  /* ---------- 5) 출석부 → 부서원 관리: 순서 이동은 로컬만, 순서 저장 때 1회 일괄 PATCH ---------- */
  await page.evaluate(() => TG.app.go('meeting'));
  await page.waitForSelector('#openMembersBtn', { timeout: 6000 });
  await page.click('#openMembersBtn');
  await page.waitForSelector('#memberList .member-row .drag-handle', { timeout: 5000 });
  await sleep(250);
  const ord0 = await page.evaluate(() => ({
    rows: Array.from(document.querySelectorAll('#memberList .member-row')).map((r) => r.getAttribute('data-mid')),
    names: Array.from(document.querySelectorAll('#memberList .member-row .member-main b')).map((b) => b.textContent.trim()),
    barHidden: document.getElementById('memberOrderBar').hidden,
    barDisplay: getComputedStyle(document.getElementById('memberOrderBar')).display,
    net: window.__net.length,
    orders: Object.fromEntries(Object.entries(window.__db.together_members || {}).map(([k, v]) => [k, v.order]))
  }));
  check(JSON.stringify(ord0.rows) === JSON.stringify(['m1', 'm2', 'm3', 'm4']) && ord0.barHidden === true && ord0.barDisplay === 'none', tag + ' 부서원 관리: 저장 order 순 · 변경 없으면 순서 저장 바 숨김 (' + ord0.names.join(', ') + ')');
  await page.evaluate(() => { window.__dragNetBase = window.__net.length; });

  /* 1차 드래그: 맨 아래(m4 선가영s) → 맨 위 */
  await dragRow(page, 'm4', 'm1');
  const afterDrag1 = await page.evaluate(() => ({
    rows: Array.from(document.querySelectorAll('#memberList .member-row')).map((r) => r.getAttribute('data-mid')),
    barHidden: document.getElementById('memberOrderBar').hidden,
    barText: document.getElementById('memberOrderBar').textContent.replace(/\s+/g, ' ').trim(),
    barVisible: (() => { const b = document.getElementById('memberOrderBar'); return !b.hidden && getComputedStyle(b).display !== 'none' && b.getBoundingClientRect().height > 0; })(),
    writes: window.__net.slice(window.__dragNetBase).filter((x) => x.m !== 'GET').length,
    orders: Object.fromEntries(Object.entries(window.__db.together_members || {}).map(([k, v]) => [k, v.order])),
    overflow: document.documentElement.scrollWidth > window.innerWidth + 1
  }));
  results[tag + '_drag1'] = afterDrag1;
  check(JSON.stringify(afterDrag1.rows) === JSON.stringify(['m4', 'm1', 'm2', 'm3']), tag + ' 1차 드래그: 선가영s를 맨 위로 → DOM 재정렬 (' + afterDrag1.rows.join(',') + ')');
  check(afterDrag1.barVisible && afterDrag1.barText.indexOf('변경된 순서가 있어요') >= 0, tag + ' 미저장 변경 → 순서 저장 바 표시 (취소·순서 저장)');
  check(JSON.stringify(afterDrag1.orders) === JSON.stringify(ord0.orders), tag + ' 드래그 직후: Firebase order 그대로(저장 안 함)');
  check(afterDrag1.writes === 0, tag + ' 1차 드래그 → Firebase 쓰기 0회');

  /* 2차 드래그: 현재 두 번째(m1)를 맨 위(m4) 앞으로 */
  await dragRow(page, 'm1', 'm4');
  const afterDrag2 = await page.evaluate(() => ({
    rows: Array.from(document.querySelectorAll('#memberList .member-row')).map((r) => r.getAttribute('data-mid')),
    writes: window.__net.slice(window.__dragNetBase).filter((x) => x.m !== 'GET').length,
    orders: Object.fromEntries(Object.entries(window.__db.together_members || {}).map(([k, v]) => [k, v.order])),
    barVisible: (() => { const b = document.getElementById('memberOrderBar'); return !b.hidden && getComputedStyle(b).display !== 'none'; })()
  }));
  results[tag + '_drag2'] = afterDrag2;
  check(JSON.stringify(afterDrag2.rows) === JSON.stringify(['m1', 'm4', 'm2', 'm3']) && afterDrag2.barVisible, tag + ' 2차 드래그: 또 이동 → 임시 순서 갱신 (' + afterDrag2.rows.join(',') + ')');
  check(afterDrag2.writes === 0 && JSON.stringify(afterDrag2.orders) === JSON.stringify(ord0.orders), tag + ' 2차 드래그에도 Firebase 쓰기 0회 · order 그대로');
  await shot('member_order_bar_' + tag + '.png').catch(() => {});

  /* 취소 → 원래 저장된 순서로 원복 (쓰기 0회) */
  await page.click('#memberOrderCancel');
  await sleep(350);
  const afterCancel = await page.evaluate(() => ({
    rows: Array.from(document.querySelectorAll('#memberList .member-row')).map((r) => r.getAttribute('data-mid')),
    barHidden: document.getElementById('memberOrderBar').hidden,
    writes: window.__net.slice(window.__dragNetBase).filter((x) => x.m !== 'GET').length,
    orders: Object.fromEntries(Object.entries(window.__db.together_members || {}).map(([k, v]) => [k, v.order]))
  }));
  results[tag + '_cancel'] = afterCancel;
  check(JSON.stringify(afterCancel.rows) === JSON.stringify(['m1', 'm2', 'm3', 'm4']) && afterCancel.barHidden === true, tag + ' 취소 → 원래 순서로 원복 · 저장 바 숨김');
  check(afterCancel.writes === 0 && JSON.stringify(afterCancel.orders) === JSON.stringify(ord0.orders), tag + ' 취소 → Firebase 쓰기 0회');

  /* 다시 드래그 → 「순서 저장」 클릭 → 1회 일괄 PATCH */
  await dragRow(page, 'm3', 'm1');
  const beforeSave = await page.evaluate(() => ({ rows: Array.from(document.querySelectorAll('#memberList .member-row')).map((r) => r.getAttribute('data-mid')), net: window.__net.length }));
  await page.click('#memberOrderSave');
  await page.waitForFunction(() => window.__db.together_members.m3 && window.__db.together_members.m3.order === 1, { timeout: 6000 }).catch(() => {});
  await sleep(400);
  const afterSave = await page.evaluate((netBefore) => ({
    rows: Array.from(document.querySelectorAll('#memberList .member-row')).map((r) => r.getAttribute('data-mid')),
    barHidden: document.getElementById('memberOrderBar').hidden,
    writes: window.__net.slice(netBefore).filter((x) => x.m !== 'GET'),
    orders: Object.fromEntries(Object.entries(window.__db.together_members || {}).map(([k, v]) => [k, v.order])),
    dbOrders: Object.fromEntries(Object.entries(TG.data.together_members || {}).map(([k, v]) => [k, v.order])),
    toast: document.getElementById('toastRoot').textContent,
    overflow: document.documentElement.scrollWidth > window.innerWidth + 1
  }), beforeSave.net);
  results[tag + '_save'] = afterSave;
  check(JSON.stringify(beforeSave.rows) === JSON.stringify(['m3', 'm1', 'm2', 'm4']), tag + ' 다시 드래그한 순서 (' + beforeSave.rows.join(',') + ')');
  check(afterSave.writes.length === 1 && afterSave.writes[0].m === 'PATCH' && afterSave.writes[0].p === 'together_members', tag + ' 순서 저장 클릭 → Firebase 쓰기 1회(multi-path PATCH together_members) — ' + JSON.stringify(afterSave.writes));
  check([afterSave.orders.m3, afterSave.orders.m1, afterSave.orders.m2, afterSave.orders.m4].join(',') === '1,2,3,4', tag + ' 저장 → order 1..4 반영 (m3=1, m1=2, m2=3, m4=4 · ' + JSON.stringify(afterSave.orders) + ')');
  check(JSON.stringify(afterSave.rows) === JSON.stringify(['m3', 'm1', 'm2', 'm4']) && afterSave.barHidden === true, tag + ' 저장 후 목록 순서 유지 · 저장 바 숨김');
  check(afterSave.toast.indexOf('부서원 순서를 저장했습니다') >= 0, tag + ' 저장 성공 토스트');
  check(JSON.stringify(afterSave.dbOrders) === JSON.stringify(afterSave.orders) && !afterSave.overflow, tag + ' 앱 데이터 order 일치 · 가로 넘침 없음');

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
    await runViewport(browser, base, 390, 844, '390', true);
    await runViewport(browser, base, 360, 640, '360', true);
    await runViewport(browser, base, 1280, 900, '1280', false);
  } finally {
    await browser.close(); srv.close();
  }
  const passed = results.checks.filter((c) => c.ok).length, failed = results.checks.filter((c) => !c.ok).length;
  results.summary = { passed, failed, total: results.checks.length };
  fs.writeFileSync(REPORT, JSON.stringify(results, null, 2));
  console.log('\n=== 1225-53 임원교제·포스터 정리·이름 중복·부서원 순서 저장 브라우저 검증: ' + passed + ' 통과, ' + failed + ' 실패 · 콘솔에러 ' + results.errors.length + ' · 스크린샷 ' + results.shots.length + '장 ===');
  process.exit(failed || results.errors.length ? 1 : 0);
})().catch((e) => { console.error('브라우저 테스트 예외:', e); fs.writeFileSync(REPORT, JSON.stringify(Object.assign({ error: String((e && e.stack) || e) }, results), null, 2)); process.exit(1); });
