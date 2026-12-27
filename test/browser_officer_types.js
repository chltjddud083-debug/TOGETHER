// 1225-54 브라우저 검증 — 동행부(TOGETHER): 임원교제 태그 설정·부서교제 내용 자동 연동·월간 달력 우선 병합·심방 밴드 복사·임원/심방 사진·출석부 구원생일·심방 배지
//  viewport: 390×844 · 360×640 · 1280×900
//  - 임원교제 ⚙ 종류 설정: 이름·색상(input type=color + 프리셋)·추가·삭제·저장 → 필터 칩·카드·작성 폼 즉시 반영, 기존 기록 이름·번호 유지
//  - 부서교제 포스터: 교제 내용 첫 줄 날짜·요일·제목 자동 연동(날짜/제목 변경 시 첫 줄만 갱신·본문 보존·직접 쓴 글 덮어쓰기 방지) · ↻ 날짜·제목 넣기
//  - 디자인·색상 섹션이 미리보기(#fpPoster) 바로 위에 위치(1280 2단 오른쪽 열)
//  - 월간교제 「1) 부서교제 내용」: 달력 제목 우선 + 교제 내용 옆에 붙임(자동 첫 줄 중복 0) · 달력만/교제록만
//  - 심방교제 📋 복사: {한글 서수} 심방 {누구} / 일시 / 장소 / 참석자 / 교제내용
//  - 임원교제·심방교제 사진 첨부: 최대 4장 · 긴 변 800px·JPEG 0.65 압축 · 개별 삭제 · 저장 후 카드 썸네일 · 크게 보기
//  - 출석부: 이름 옆 구원생일(🎂 M/D) · 심방 횟수(❤️ N회) 배지 · 부서원 관리 라벨 「구원생일」
//  - 가로 넘침 0 · 콘솔 에러 0
// usage: node test/browser_officer_types.js
const fs = require('fs');
const path = require('path');
const http = require('http');
const puppeteer = require('/workspace/uilab/node_modules/puppeteer');

const ROOT = path.join(__dirname, '..');
const OUT = path.join(__dirname, 'shots');
const REPORT = path.join(__dirname, 'officer_types_report.json');
const CHROME = '/workspace/.cache/puppeteer/chrome/linux-160.0.8195.19/chrome-linux64/chrome';
const MIME = { '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'application/javascript; charset=utf-8', '.json': 'application/json', '.webmanifest': 'application/manifest+json', '.png': 'image/png', '.jpg': 'image/jpeg', '.svg': 'image/svg+xml' };

function serve(root) {
  return new Promise((res) => {
    const srv = http.createServer((q, r) => {
      const u = decodeURIComponent(q.url.split('?')[0]);
      const rel = u === '/' ? '/index.html' : u;
      const file = path.join(root, path.normalize(rel).replace(/^(\.\.[/\\])+/, ''));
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

/* 가짜 Firebase (browser_officer.js 와 같은 방식) */
function stubPage(seed) {
  const db = JSON.parse(JSON.stringify(seed || {}));
  window.__db = db; window.__net = []; window.__copied = '';
  Object.defineProperty(navigator, 'serviceWorker', { value: undefined, configurable: true });
  try {
    Object.defineProperty(navigator, 'clipboard', { value: { writeText: function (t) { window.__copied = String(t); return Promise.resolve(); } }, configurable: true });
  } catch (e) { window.__clipErr = String(e); }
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

/* 부서원 4명(구원생일 포함) + 임원교제 4건 + 심방 2건 + 부서교제 4건(달력 매칭·달력만·교제록만·자동 첫 줄) + 2026-12 일정 */
const SEED = {
  together_members: {
    m1: { name: '최성영', gender: 'b', order: 1, active: true, role: '부서장', birth: '1996-03-04', phone: '010-1111-2222', createdAt: 1 },
    m2: { name: '손탁안', gender: 'b', order: 2, active: true, role: '형제차장', birth: '1994-11-20', createdAt: 2 },
    m3: { name: '박인혜', gender: 's', order: 3, active: true, role: '자매총무', createdAt: 3 },
    m4: { name: '선가영', gender: 's', order: 4, active: true, role: '자매차장', createdAt: 4 }
  },
  together_events: {
    ev_match: { title: '동행부 교제의 밤', typeId: 'together', start: '2026-12-12', end: '', author: '최성영', createdAt: 1 },
    ev_title: { title: '12월 부서교제', typeId: 'together', start: '2026-12-19', end: '', author: '최성영', createdAt: 2 },
    ev_only: { title: '전반기 부서교제', typeId: 'together', start: '2026-12-13', end: '', author: '최성영', createdAt: 3 }
  },
  together_fellowship: {
    o_b1: { type: 'officer', date: '2026-12-01', title: '부서장 임원교제', officerType: '부서장 임원교제', people: ['최성영b'], body: '부서장 1차 나눔', place: '청년부실', author: '최성영', createdAt: 101 },
    o_b2: { type: 'officer', date: '2026-12-20', title: '부서장 임원교제', officerType: '부서장 임원교제', people: ['최성영b', '손탁안b'], body: '부서장 2차 나눔', place: '청년부실', author: '최성영', createdAt: 102 },
    o_c1: { type: 'officer', date: '2026-12-10', title: '청년전체 임원교제', officerType: '청년전체 임원교제', people: [], body: '청년 전체 임원 나눔', place: '본당', author: '최성영', createdAt: 103 },
    o_legacy: { type: 'officer', date: '2026-12-22', title: '동행부 임원교제', people: ['최성영b', '손탁안b'], body: '동행부 임원 나눔', place: '청년부실', author: '최성영', createdAt: 104 },
    v1: { type: 'visit', date: '2026-12-18', title: '김성도 가정 심방', place: '김성도 자가', people: ['박인혜s'], body: '심방 나눔', author: '최성영', createdAt: 201 },
    v2: { type: 'visit', date: '2026-12-26', title: '손탁안b 심방', place: '', people: ['손탁안b', '최성영b'], body: '', author: '최성영', createdAt: 202 },
    d1: { type: 'dept', date: '2026-12-26', title: '12월 부서교제', org: '동행부', deptName: '동행부', meetingName: '동행부', meetType: '부서별교제', names: '최성영b, 박인혜s', names2: '', people: ['최성영b', '박인혜s'], body: '부서 나눔 내용', place: '청년부실', author: '최성영', createdAt: 301 },
    r_match: { type: 'dept', date: '2026-12-12', title: '12월 부서별교제', eventId: 'ev_match', org: '동행부', deptName: '동행부', meetType: '부서별교제', people: [], body: '2026년 12월 12일 (토) 12월 부서별교제\n말씀 후 은혜 나눔', author: '최성영', createdAt: 302 },
    r_title: { type: 'dept', date: '2026-12-19', title: '12월 부서교제', org: '동행부', deptName: '동행부', meetType: '부서별교제', people: [], body: '', author: '최성영', createdAt: 303 },
    r_only: { type: 'dept', date: '2026-12-21', title: '성탄 교제', org: '동행부', deptName: '동행부', meetType: '부서별교제', people: [], body: '2026년 12월 21일 (월) 성탄 교제\n서로 축복 기도', author: '최성영', createdAt: 304 }
  }
};

const results = { checks: [], errors: [], shots: [], summary: null };
function check(ok, msg) { results.checks.push({ ok: !!ok, msg }); console.log('  ' + (ok ? '✓' : '✗') + ' ' + msg); }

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
  const fill = (sel, v) => page.$eval(sel, (el, vv) => { const proto = el.tagName === 'TEXTAREA' ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype; const set = Object.getOwnPropertyDescriptor(proto, 'value').set; set.call(el, vv); el.dispatchEvent(new Event('input', { bubbles: true })); el.dispatchEvent(new Event('change', { bubbles: true })); }, v);
  const overflow = async (label) => { const r = await page.evaluate(() => ({ sw: document.documentElement.scrollWidth, iw: window.innerWidth, bw: document.body.scrollWidth })); check(r.sw <= r.iw + 1 && r.bw <= r.iw + 1, tag + ' ' + label + ' 가로 넘침 없음 (' + r.sw + ' ≤ ' + r.iw + ')'); };

  console.log('\n=== ' + tag + 'px ===');
  await page.goto(base, { waitUntil: 'domcontentloaded', timeout: 15000 });
  await page.waitForSelector('.gate-card', { timeout: 8000 });
  await page.click('.gate-tab:nth-child(2)'); await sleep(150);
  await fill('#signupId', 'choe'); await fill('#signupName', '최성영'); await fill('#signupPw', '1234'); await fill('#signupPw2', '1234');
  await page.click('#btnSignup');
  await page.waitForSelector('#appShell', { visible: true, timeout: 10000 });
  await page.waitForFunction(() => !document.getElementById('toastRoot').children.length, { timeout: 6000 }).catch(() => {});
  await sleep(300);

  /* ---------- 1) 임원교제 태그 설정: 이름·색상 직접 설정 ---------- */
  await page.evaluate(() => { TG.app.go('fellowship'); TG.fellowship.setType('officer'); });
  await page.waitForSelector('#fOffKinds', { timeout: 6000 }); await sleep(250);
  const typesBtn = await page.evaluate(() => { const b = document.getElementById('fOffTypesBtn'); return b ? { text: b.textContent.trim(), onclick: b.getAttribute('onclick') || '' } : null; });
  check(!!typesBtn && typesBtn.text.indexOf('종류 설정') >= 0 && typesBtn.onclick.indexOf('openOfficerTypes') >= 0, tag + ' 임원교제 화면에 ⚙ 종류 설정 버튼');
  const before0 = await page.evaluate(() => ({
    chips: Array.from(document.querySelectorAll('#fOffKinds .f-offfilter')).map((b) => b.textContent.replace(/\s+/g, ' ').trim()),
    cards: Array.from(document.querySelectorAll('#fList_officer .fcard')).map((c) => ({ id: c.getAttribute('data-id'), title: c.querySelector('.fcard-title').textContent.replace(/\s+/g, ' ').trim() }))
  }));
  check(JSON.stringify(before0.chips) === JSON.stringify(['전체 4', '동행부 임원교제 1', '청년전체 임원교제 1', '부서장 임원교제 2']) && before0.cards.length === 4, tag + ' 설정 전: 기본 3태그 필터·카드 4건 (' + JSON.stringify(before0.chips) + ')');

  await page.click('#fOffTypesBtn');
  await page.waitForSelector('#offTypesModal', { timeout: 5000 }); await sleep(220);
  const modal0 = await page.evaluate(() => ({
    rows: document.querySelectorAll('#offTypesBody .off-type-row').length,
    names: [0, 1, 2].map((i) => document.getElementById('offTypeName_' + i).value),
    colorTypes: [0, 1, 2].map((i) => document.getElementById('offTypeColor_' + i).type),
    swatches: document.querySelectorAll('#offTypeSw_0 .off-swatch').length,
    addBtn: !!document.getElementById('offTypeAddBtn'),
    saveBtn: !!document.getElementById('offTypesSave'),
    over: document.documentElement.scrollWidth > window.innerWidth + 1
  }));
  results[tag + '_modal0'] = modal0;
  check(modal0.rows === 3 && JSON.stringify(modal0.names) === JSON.stringify(['동행부 임원교제', '청년전체 임원교제', '부서장 임원교제']), tag + ' 태그 설정 모달: 기본 3행·이름 입력칸');
  check(JSON.stringify(modal0.colorTypes) === JSON.stringify(['color', 'color', 'color']) && modal0.swatches === 8 && modal0.addBtn && modal0.saveBtn, tag + ' 태그 설정 모달: 색상 피커(type=color)·프리셋 8색·+ 태그 추가·저장');
  await shot('officer_types_modal_' + tag + '.png');
  /* 부서장 임원교제(2) → 팀장 임원교제 + 빨강(#dc2626) */
  await fill('#offTypeName_2', '팀장 임원교제');
  await page.click('#offTypeSw_2 .off-swatch[data-color="#dc2626"]'); await sleep(120);
  /* + 태그 추가 → 기도 임원모임(청록 #0891b2) */
  await page.click('#offTypeAddBtn'); await sleep(200);
  await fill('#offTypeName_3', '기도 임원모임');
  await page.click('#offTypeSw_3 .off-swatch[data-color="#0891b2"]'); await sleep(120);
  /* 한 번 더 추가했다가 삭제 */
  await page.click('#offTypeAddBtn'); await sleep(200);
  await fill('#offTypeName_4', '임시 태그');
  await page.click('#offTypeDel_4'); await sleep(200);
  const draftBefore = await page.evaluate(() => ({ rows: document.querySelectorAll('#offTypesBody .off-type-row').length, dot2: getComputedStyle(document.getElementById('offTypeDot_2')).backgroundColor, dot3: getComputedStyle(document.getElementById('offTypeDot_3')).backgroundColor }));
  check(draftBefore.rows === 4 && draftBefore.dot2 === 'rgb(220, 38, 38)' && draftBefore.dot3 === 'rgb(8, 145, 178)', tag + ' 태그 이름·색상 변경 + 추가 + 삭제 반영 (' + draftBefore.dot2 + ' / ' + draftBefore.dot3 + ')');
  await page.click('#offTypesSave');
  await page.waitForFunction(() => !document.querySelector('#offTypesModal'), { timeout: 6000 }); await sleep(450);
  const afterSave = await page.evaluate(() => {
    const meta = (window.__db.together_meta || {}).officer_types || [];
    const chips = Array.from(document.querySelectorAll('#fOffKinds .f-offfilter')).map((b) => b.textContent.replace(/\s+/g, ' ').trim());
    const chipEls = Array.from(document.querySelectorAll('#fOffKinds .f-offfilter'));
    const chipDot = chipEls[3] && chipEls[3].querySelector('.off-dot') ? getComputedStyle(chipEls[3].querySelector('.off-dot')).backgroundColor : '';
    const card = document.querySelector('#fList_officer .fcard[data-id="o_b1"]');
    const cardTitle = card ? card.querySelector('.fcard-title').textContent.replace(/\s+/g, ' ').trim() : '';
    const cardBorder = card ? getComputedStyle(card).borderLeftColor : '';
    const cardDot = card && card.querySelector('.fcard-title .off-dot') ? getComputedStyle(card.querySelector('.fcard-title .off-dot')).backgroundColor : '';
    const recs = window.__db.together_fellowship || {};
    return {
      meta: meta.map((t) => [t.id, t.name, t.color]),
      chips, chipDot, cardTitle, cardBorder, cardDot,
      o_b1: [recs.o_b1.officerType, recs.o_b1.officerTypeId],
      o_legacy: [recs.o_legacy.officerType, recs.o_legacy.officerTypeId],
      toast: document.getElementById('toastRoot').textContent,
      over: document.documentElement.scrollWidth > window.innerWidth + 1
    };
  });
  results[tag + '_afterSave'] = afterSave;
  check(afterSave.meta.length === 4 && JSON.stringify(afterSave.meta[2]) === JSON.stringify(['head_off', '팀장 임원교제', '#dc2626']) && afterSave.meta[3][1] === '기도 임원모임' && afterSave.meta[3][2] === '#0891b2', tag + ' together_meta/officer_types 저장: 이름·색상 (' + JSON.stringify(afterSave.meta.map((x) => x[1])) + ')');
  check(JSON.stringify(afterSave.chips) === JSON.stringify(['전체 4', '동행부 임원교제 1', '청년전체 임원교제 1', '팀장 임원교제 2', '기도 임원모임 0']), tag + ' 필터 칩 즉시 반영: ' + JSON.stringify(afterSave.chips));
  check(afterSave.chipDot === 'rgb(220, 38, 38)' && afterSave.cardTitle === '팀장 임원교제 #1' && afterSave.cardBorder === 'rgb(220, 38, 38)' && afterSave.cardDot === 'rgb(220, 38, 38)', tag + ' 필터 칩 점·카드 제목/왼쪽 띠 색상 반영 (' + afterSave.cardTitle + ' · ' + afterSave.cardBorder + ')');
  check(JSON.stringify(afterSave.o_b1) === JSON.stringify(['팀장 임원교제', 'head_off']) && JSON.stringify(afterSave.o_legacy) === JSON.stringify(['동행부 임원교제', 'dept_off']), tag + ' 이름 변경 후 기존 기록 호환: 팀장 임원교제 / 동행부 임원교제 (번호 유지)');
  check(afterSave.toast.indexOf('임원교제 태그를 저장했습니다') >= 0 && !afterSave.over, tag + ' 태그 저장 토스트 · 가로 넘침 없음');
  await shot('officer_types_list_' + tag + '.png');

  /* 작성 폼 선택 칩에 즉시 반영 + 새 태그로 저장 + 사진 첨부 */
  await page.click('#fNew_officer');
  await page.waitForSelector('#modalRoot .modal-box', { timeout: 5000 }); await sleep(220);
  const form0 = await page.evaluate(() => ({
    chips: Array.from(document.querySelectorAll('#fOffTypes .f-offtype')).map((b) => b.textContent.trim()),
    dot2: document.getElementById('fOffType_2') ? getComputedStyle(document.querySelector('#fOffType_2 .off-dot')).backgroundColor : '',
    photos: !!document.getElementById('fPhotos'),
    photoAccept: document.getElementById('fPhotos') ? document.getElementById('fPhotos').getAttribute('accept') : '',
    photoNote: document.getElementById('fPhotoNote') ? document.getElementById('fPhotoNote').textContent : ''
  }));
  results[tag + '_form0'] = form0;
  check(JSON.stringify(form0.chips) === JSON.stringify(['동행부 임원교제', '청년전체 임원교제', '팀장 임원교제', '기도 임원모임']) && form0.dot2 === 'rgb(220, 38, 38)', tag + ' 작성 폼 종류 칩에 새 태그·색상 즉시 반영');
  check(form0.photos && form0.photoAccept === 'image/*' && form0.photoNote === '사진은 작게 압축해 함께 저장돼요 (최대 4장)', tag + ' 임원교제 폼: 사진 첨부 칸 + 안내 문구');
  await page.click('#fOffType_3'); await sleep(120);
  const photoUrls = await page.evaluate(() => {
    function mk(color) { const c = document.createElement('canvas'); c.width = 120; c.height = 90; const x = c.getContext('2d'); x.fillStyle = color; x.fillRect(0, 0, 120, 90); return c.toDataURL('image/jpeg', 0.85); }
    return [mk('#3b82f6'), mk('#ef4444')];
  });
  await page.evaluate((urls) => TG.fellowship.addPhotosData(urls), photoUrls);
  await page.waitForFunction(() => document.querySelectorAll('#fPhotoRow .f-photo-edit').length === 2, { timeout: 6000 }).catch(() => {});
  await sleep(250);
  const offFormPhoto = await page.evaluate(() => ({
    thumbs: document.querySelectorAll('#fPhotoRow .f-photo-edit').length,
    compressed: Array.from(document.querySelectorAll('#fPhotoRow .f-photo-edit img')).map((im) => String(im.getAttribute('src') || '').slice(0, 23)),
    delBtn: !!document.getElementById('fPhotoDel_0')
  }));
  check(offFormPhoto.thumbs === 2 && offFormPhoto.compressed.every((s) => s.indexOf('data:image/jpeg;base64') === 0) && offFormPhoto.delBtn, tag + ' 임원교제 폼: 사진 2장 압축(JPEG data URL)·썸네일·삭제 버튼 (' + offFormPhoto.compressed.join(',') + ')');
  await fill('#fDate', '2027-01-10');
  await page.evaluate(() => { const el = document.getElementById('fBody'); el.value = '새 태그 임원교제 나눔'; el.dispatchEvent(new Event('input', { bubbles: true })); });
  await page.click('#fSaveBtn');
  await page.waitForFunction(() => !document.querySelector('#modalRoot .modal-box'), { timeout: 6000 }).catch(() => {});
  await sleep(400);
  const savedOff = await page.evaluate(() => {
    const recs = Object.entries(window.__db.together_fellowship || {}).filter(([, v]) => v && v.type === 'officer' && v.date === '2027-01-10');
    if (!recs.length) return null;
    const id = recs[0][0], v = recs[0][1];
    const card = document.querySelector('#fList_officer .fcard[data-id="' + id + '"]');
    if (card && card.classList.contains('collapsed')) card.querySelector('.fcard-sum').click();
    const d = card ? card.querySelector('.fcard-detail') : null;
    return { id, title: v.title, officerType: v.officerType, officerTypeId: v.officerTypeId, photos: (v.photos || []).length, photoJpeg: (v.photos || []).every((u) => u.indexOf('data:image/jpeg') === 0), cardTitle: card ? card.querySelector('.fcard-title').textContent.replace(/\s+/g, ' ').trim() : '', gridImgs: d ? d.querySelectorAll('.f-photo-grid img').length : 0 };
  });
  results[tag + '_savedOff'] = savedOff;
  check(!!savedOff && savedOff.title === '기도 임원모임' && savedOff.officerType === '기도 임원모임' && savedOff.photos === 2 && savedOff.photoJpeg, tag + ' 새 태그로 임원교제 저장: 제목·officerType=기도 임원모임 · photos 2장 저장');
  check(!!savedOff && savedOff.cardTitle === '기도 임원모임 #1' && savedOff.gridImgs === 2, tag + ' 임원교제 카드: 새 태그 #1 · 저장된 사진 썸네일 2장');
  /* 사진 크게 보기 */
  await page.evaluate((id) => { const b = document.querySelector('#fList_officer .fcard[data-id="' + id + '"] .f-photo-th'); if (b) b.click(); }, savedOff ? savedOff.id : 'x');
  await page.waitForSelector('#fPhotoModal', { timeout: 5000 }).catch(() => {}); await sleep(220);
  const lb = await page.evaluate(() => { const im = document.getElementById('fPhotoBig'); return { open: !!document.getElementById('fPhotoModal'), src: im ? String(im.getAttribute('src') || '').slice(0, 23) : '', n: document.getElementById('fPhotoLbN') ? document.getElementById('fPhotoLbN').textContent : '', over: document.documentElement.scrollWidth > window.innerWidth + 1 }; });
  check(lb.open && lb.src.indexOf('data:image/jpeg') === 0 && lb.n === '1 / 2' && !lb.over, tag + ' 사진 크게 보기(라이트박스): 1 / 2 · 원본 이미지');
  await page.evaluate(() => TG.closeModal()); await sleep(250); if (full) await shot('officer_photos_' + tag + '.png').catch(() => {});

  /* ---------- 2) 심방교제: 사진 첨부 + 밴드용 📋 복사 ---------- */
  await page.evaluate(() => TG.fellowship.setType('visit'));
  await page.waitForSelector('#fList_visit .fcard', { timeout: 5000 }); await sleep(220);
  await page.evaluate(() => TG.fellowship.openForm('visit', 'v1'));
  await page.waitForSelector('#modalRoot .modal-box', { timeout: 5000 }); await sleep(220);
  const visitPhoto0 = await page.evaluate(() => ({ photos: !!document.getElementById('fPhotos'), note: document.getElementById('fPhotoNote') ? document.getElementById('fPhotoNote').textContent : '' }));
  check(visitPhoto0.photos && visitPhoto0.note === '사진은 작게 압축해 함께 저장돼요 (최대 4장)', tag + ' 심방교제 폼: 사진 첨부 칸 + 안내 문구');
  await page.evaluate((urls) => TG.fellowship.addPhotosData([urls[0]]), photoUrls);
  await page.waitForFunction(() => document.querySelectorAll('#fPhotoRow .f-photo-edit').length === 1, { timeout: 6000 }).catch(() => {});
  await sleep(200);
  await page.click('#fSaveBtn');
  await page.waitForFunction(() => !document.querySelector('#modalRoot .modal-box'), { timeout: 6000 }).catch(() => {});
  await sleep(350);
  const visitAfter = await page.evaluate(() => {
    const d = window.__db.together_fellowship.v1 || {};
    const c = document.querySelector('#fList_visit .fcard[data-id="v1"]');
    if (c && c.classList.contains('collapsed')) c.querySelector('.fcard-sum').click();
    const det = c ? c.querySelector('.fcard-detail') : null;
    return { photos: (d.photos || []).length, jpeg: (d.photos || []).every((u) => u.indexOf('data:image/jpeg') === 0), grid: det ? det.querySelectorAll('.f-photo-grid img').length : 0, copyBtn: !!document.getElementById('fVisitCopy_v1'), copyText: document.getElementById('fVisitCopy_v1') ? document.getElementById('fVisitCopy_v1').textContent.trim() : '', copied: window.__copied, clipErr: window.__clipErr || '' };
  });
  results[tag + '_visitAfter'] = visitAfter;
  check(visitAfter.photos === 1 && visitAfter.jpeg && visitAfter.grid === 1, tag + ' 심방교제 저장: photos 1장 압축 저장 · 카드 썸네일 표시');
  check(visitAfter.copyBtn && visitAfter.copyText.indexOf('📋 복사') >= 0, tag + ' 심방교제 카드 하단: 📋 복사 버튼');
  await page.click('#fVisitCopy_v1'); await sleep(300);
  const copyAfter = await page.evaluate(() => ({ copied: window.__copied, toast: document.getElementById('toastRoot').textContent }));
  const expectCopy = '첫번째 심방 김성도 가정 심방\n일시 : 2026년 12월 18일 (금)\n장소 : 김성도 자가\n참석자 : 박인혜s\n교제내용 :\n심방 나눔';
  check(copyAfter.copied === expectCopy, tag + ' 📋 복사 클릭 → 밴드용 정리 텍스트가 클립보드로 (' + JSON.stringify(copyAfter.copied.slice(0, 40)) + '…)');
  check(copyAfter.toast.indexOf('밴드용으로 복사되었습니다') >= 0, tag + ' 심방 복사 성공 토스트');
  if (full) await shot('visit_copy_' + tag + '.png').catch(() => {});

  /* ---------- 3) 부서교제 포스터: 교제 내용 첫 줄 자동 연동 + 디자인·색상 위치 ---------- */
  await page.evaluate(() => TG.fellowship.setType('dept'));
  await page.waitForSelector('#fNew_dept', { timeout: 5000 }); await sleep(220);
  await page.click('#fNew_dept');
  await page.waitForSelector('#fpPoster', { timeout: 6000 }); await sleep(400);
  const todayLine = await page.evaluate(() => {
    const d = new Date(); const dow = ['일', '월', '화', '수', '목', '금', '토'];
    const line = d.getFullYear() + '년 ' + (d.getMonth() + 1) + '월 ' + d.getDate() + '일 (' + dow[d.getDay()] + ') 동행부 부서별교제';
    return { line, content: document.getElementById('fpContent').value, autoBtn: document.getElementById('fpContentAutoBtn') ? document.getElementById('fpContentAutoBtn').textContent : '', hint: document.getElementById('fpContentHint') ? document.getElementById('fpContentHint').textContent : '' };
  });
  check(todayLine.content === todayLine.line, tag + ' 부서교제 새 기록: 교제 내용 첫 줄 자동 = 날짜·요일·제목 (' + todayLine.content + ')');
  check(todayLine.autoBtn.indexOf('날짜·제목 넣기') >= 0 && todayLine.hint.indexOf('날짜·요일·제목') >= 0, tag + ' 교제 내용 안내 문구 + ↻ 날짜·제목 넣기 버튼');
  await fill('#fpDate', '2026-12-27'); await sleep(200);
  let c1 = await page.evaluate(() => document.getElementById('fpContent').value);
  check(c1 === '2026년 12월 27일 (일) 동행부 부서별교제', tag + ' 날짜 변경 → 첫 줄 날짜·요일 갱신 (' + c1 + ')');
  await fill('#fpTitle', '송년 부서교제'); await sleep(200);
  c1 = await page.evaluate(() => document.getElementById('fpContent').value);
  check(c1 === '2026년 12월 27일 (일) 송년 부서교제', tag + ' 제목 변경 → 첫 줄 제목 갱신 (' + c1 + ')');
  await fill('#fpContent', c1 + '\n오늘 나눔한 은혜'); await sleep(150);
  await fill('#fpDate', '2026-12-28'); await sleep(250);
  const c2 = await page.evaluate(() => document.getElementById('fpContent').value);
  check(c2 === '2026년 12월 28일 (월) 송년 부서교제\n오늘 나눔한 은혜', tag + ' 날짜 변경: 첫 줄만 갱신 · 아래 본문 보존');
  /* 직접 고친 첫 줄은 덮어쓰지 않고, ↻ 날짜·제목 넣기는 본문 유지 + 맨 위 추가 */
  await fill('#fpContent', '직접 쓴 교제 내용\n둘째 줄'); await sleep(150);
  await fill('#fpDate', '2026-12-29'); await sleep(200);
  const c3 = await page.evaluate(() => document.getElementById('fpContent').value);
  check(c3 === '직접 쓴 교제 내용\n둘째 줄', tag + ' 직접 고친 교제 내용은 날짜 변경에 덮어쓰지 않음');
  await page.click('#fpContentAutoBtn'); await sleep(200);
  const c4 = await page.evaluate(() => document.getElementById('fpContent').value);
  check(c4 === '2026년 12월 29일 (화) 송년 부서교제\n직접 쓴 교제 내용\n둘째 줄', tag + ' ↻ 날짜·제목 넣기: 기존 본문 보존 + 맨 위 자동 줄 추가');
  /* 저장 테스트용으로 12/28 · 송년 부서교제 · 정리된 본문으로 되돌린다 */
  await fill('#fpContent', '2026년 12월 28일 (월) 송년 부서교제\n오늘 나눔한 은혜'); await sleep(120);
  await fill('#fpDate', '2026-12-28'); await sleep(250);
  /* 디자인·색상 섹션이 미리보기 위에 있는지 (DOM + 화면 좌표) */
  const pos = await page.evaluate(() => {
    const poster = document.getElementById('fpPoster');
    const pvCol = document.querySelector('.fp-pvcol');
    const form = document.querySelector('.fp-form');
    const ds = document.querySelector('.fp-pvcol .fp-design');
    const sw = document.querySelector('.fp-pvcol .fp-sw');
    const dSec = ds ? ds.closest('.fp-fs') : null, cSec = sw ? sw.closest('.fp-fs') : null;
    const pvColKids = pvCol ? Array.from(pvCol.children) : [];
    const iD = pvColKids.findIndex((el) => el.querySelector && el.querySelector('.fp-design'));
    const iC = pvColKids.findIndex((el) => el.querySelector && el.querySelector('.fp-sw'));
    const iPoster = pvColKids.findIndex((el) => el.id === 'fpPoster');
    const r = (el) => el ? el.getBoundingClientRect() : null;
    return {
      inPvCol: !!(ds && sw), inForm: !!document.querySelector('.fp-form .fp-design') || !!document.querySelector('.fp-form .fp-sw'),
      iD, iC, iPoster,
      designBottom: r(dSec) ? r(dSec).bottom : -1, colorBottom: r(cSec) ? r(cSec).bottom : -1, posterTop: r(poster) ? r(poster).top : -1,
      posterLeft: r(poster) ? r(poster).left : -1, pvColLeft: r(pvCol) ? r(pvCol).left : -1, formRight: r(form) ? r(form).right : -1,
      designTitle: dSec ? dSec.querySelector('.fp-fst').textContent : '', colorTitle: cSec ? cSec.querySelector('.fp-fst').textContent : '',
      over: document.documentElement.scrollWidth > window.innerWidth + 1
    };
  });
  results[tag + '_pos'] = pos;
  check(pos.inPvCol && !pos.inForm && pos.iD >= 0 && pos.iC >= 0 && pos.iD < pos.iPoster && pos.iC < pos.iPoster, tag + ' 디자인·색상 섹션이 미리보기(#fpPoster) 바로 위 DOM 위치');
  check(pos.designTitle === '디자인 타입' && pos.colorTitle === '포스터 색상' && pos.designBottom <= pos.posterTop + 1 && pos.colorBottom <= pos.posterTop + 1, tag + ' 화면 좌표: 디자인·색상 섹션 아래에 미리보기 (bottom ' + Math.round(pos.designBottom) + ' ≤ poster top ' + Math.round(pos.posterTop) + ')');
  if (w >= 900) check(pos.pvColLeft >= pos.formRight - 1 && pos.posterLeft >= pos.pvColLeft - 2, tag + ' 2단 레이아웃: 오른쪽 열(디자인·색상·미리보기)이 왼쪽 폼 오른쪽에 위치');
  check(!pos.over, tag + ' 포스터 화면 가로 넘침 없음');
  await shot('dept_content_link_' + tag + '.png');
  /* 미리보기 바로 위 디자인·색상 섹션이 보이도록 그 위치로 스크롤해서 캡처 */
  await page.evaluate(() => { const el = document.querySelector('.fp-pvcol'); if (el && el.scrollIntoView) el.scrollIntoView({ block: 'start' }); });
  await sleep(320);
  await shot('dept_poster_design_top_' + tag + '.png');
  await page.click('#fpDbSave');
  await page.waitForFunction(() => !document.querySelector('.fp-ov'), { timeout: 6000 }).catch(() => {});
  await sleep(400);
  const savedDept = await page.evaluate(() => { const en = Object.entries(window.__db.together_fellowship || {}).find(([, v]) => v && v.type === 'dept' && v.date === '2026-12-28'); return en ? { id: en[0], title: en[1].title, body: en[1].body } : null; });
  check(!!savedDept && savedDept.body === '2026년 12월 28일 (월) 송년 부서교제\n오늘 나눔한 은혜' && savedDept.title === '송년 부서교제', tag + ' 저장: 제목 「송년 부서교제」 · body 첫 줄에 자동 날짜·요일·제목 + 본문');

  /* ---------- 4) 월간교제 「1) 부서교제 내용」: 달력 우선 + 교제록 내용 옆에 붙임 ---------- */
  await page.evaluate(() => TG.fellowship.setType('monthly'));
  await page.waitForSelector('#fmCurDept', { timeout: 6000 }); await sleep(450);
  const fm = await page.evaluate(() => ({ val: document.getElementById('fmCurDept') ? document.getElementById('fmCurDept').value : '', over: document.documentElement.scrollWidth > window.innerWidth + 1 }));
  const fmLines = fm.val.split('\n');
  check(fmLines.indexOf('- 12/12 (토) 동행부 교제의 밤 — 말씀 후 은혜 나눔') >= 0, tag + ' 월간 부서교제: 달력 제목 우선 + 교제 내용 옆에 붙임 (자동 첫 줄 중복 0)');
  check(fmLines.indexOf('- 12/19 (토) 12월 부서교제') >= 0 && fmLines.filter((l) => l.indexOf('12/19') >= 0).length === 1, tag + ' 월간 부서교제: 달력+같은 제목 교제록 매칭 → 달력 제목만 1줄');
  check(fmLines.indexOf('- 12/13 (일) 전반기 부서교제') >= 0, tag + ' 월간 부서교제: 교제록 없는 달력 일정 → 달력 제목만');
  check(fmLines.indexOf('- 12/21 (월) 성탄 교제 — 서로 축복 기도') >= 0 && fmLines.indexOf('- 12/26 (토) 12월 부서교제 — 부서 나눔 내용') >= 0, tag + ' 월간 부서교제: 달력에 없는 교제록 → 제목 + 내용(자동 첫 줄 제거)');
  check(fmLines.indexOf('- 12/28 (월) 송년 부서교제 — 오늘 나눔한 은혜') >= 0, tag + ' 월간 부서교제: 새로 저장한 교제록(자동 첫 줄 포함 body) → 중복 없이 제목 + 내용');
  check(fm.val.indexOf('2026년 12월 12일') < 0 && !fm.over, tag + ' 월간 부서교제: 자동 첫 줄이 내용에 중복 붙지 않음 · 가로 넘침 없음');
  results[tag + '_fm'] = fm.val;
  await shot('monthly_dept_1225_54_' + tag + '.png').catch(() => {});

  /* ---------- 5) 출석부: 이름 옆 구원생일 · 심방 횟수 배지 ---------- */
  await page.evaluate(() => { TG.app.go('meeting'); TG.attendance.setView('check'); });
  await page.waitForSelector('#attMainList .att-row', { timeout: 6000 }); await sleep(300);
  const att = await page.evaluate(() => {
    function row(id) { const r = document.querySelector('#attMainList .att-row[data-mid="' + id + '"]'); if (!r) return null; return { birth: r.querySelector('.att-birth') ? r.querySelector('.att-birth').textContent.trim() : '', birthTitle: r.querySelector('.att-birth') ? (r.querySelector('.att-birth').getAttribute('title') || '') : '', visit: r.querySelector('.att-visit') ? r.querySelector('.att-visit').textContent.trim() : '', visitTitle: r.querySelector('.att-visit') ? (r.querySelector('.att-visit').getAttribute('title') || '') : '', text: r.querySelector('.att-name') ? r.querySelector('.att-name').textContent.replace(/\s+/g, ' ').trim() : '' }; }
    return {
      m1: row('m1'), m2: row('m2'), m3: row('m3'), m4: row('m4'),
      over: document.documentElement.scrollWidth > window.innerWidth + 1,
      rowW: (() => { const r = document.querySelector('#attMainList .att-row[data-mid="m1"]'); return r ? [Math.round(r.getBoundingClientRect().width), Math.round(r.getBoundingClientRect().right)] : null; })(),
      vw: window.innerWidth
    };
  });
  results[tag + '_att'] = att;
  check(!!att.m1 && att.m1.birth === '🎂 3/4' && att.m1.birthTitle.indexOf('구원생일') >= 0, tag + ' 출석부 최성영b 이름 옆 구원생일 배지 🎂 3/4');
  check(!!att.m2 && att.m2.birth === '🎂 11/20', tag + ' 출석부 손탁안b 구원생일 배지 🎂 11/20');
  check(!!att.m1 && att.m1.visit === '❤️ 1회' && att.m2.visit === '❤️ 1회' && att.m3.visit === '❤️ 1회' && att.m4.visit === '' && att.m4.birth === '', tag + ' 출석부 심방 횟수 배지: 최성영b·손탁안b·박인혜s ❤️ 1회 · 선가영s(0회·구원생일 없음) 생략');
  check(!att.over && att.rowW && att.rowW[1] <= att.vw + 1, tag + ' 출석부 행 가로 넘침 없음 (' + att.vw + 'px)');
  await shot('att_badges_1225_54_' + tag + '.png').catch(() => {});
  /* 부서원 관리 폼 라벨: 구원생일 */
  await page.evaluate(() => TG.attendance.openMemberForm('m1'));
  await page.waitForSelector('#modalRoot #mfBirth', { timeout: 5000 }); await sleep(220);
  const lblBirth = await page.evaluate(() => { const el = document.querySelector('#modalRoot #mfBirth'); const lb = el ? el.closest('.cfg-lab') : null; return lb ? lb.textContent.replace(/\s+/g, ' ').trim() : ''; });
  check(lblBirth.indexOf('구원생일') >= 0 && lblBirth.replace(/구원생일/g, '').indexOf('생일') < 0, tag + ' 부서원 관리 폼 라벨 = 구원생일 (' + lblBirth + ')');
  await page.evaluate(() => TG.closeModal()); await sleep(250);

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
  console.log('\n=== 1225-54 임원교제 태그 설정·부서교제 내용 연동·월간 병합·심방 복사·사진·출석부 배지 브라우저 검증: ' + passed + ' 통과, ' + failed + ' 실패 · 콘솔에러 ' + results.errors.length + ' · 스크린샷 ' + results.shots.length + '장 ===');
  process.exit(failed || results.errors.length ? 1 : 0);
})().catch((e) => { console.error('브라우저 테스트 예외:', e); fs.writeFileSync(REPORT, JSON.stringify(Object.assign({ error: String((e && e.stack) || e) }, results), null, 2)); process.exit(1); });
