// 1225-107 브라우저 검증 — 동행부(TOGETHER): 월간교제록 🖼 이미지 저장 (PNG)
//  viewport: 390×844 · 360×640 · 1280×800 · 로컬 mock DB만 사용(실제 Firebase 요청 0)
//  - #fmPrint 바로 옆 #fmImgBtn(🖼 이미지 저장) · 임원(보기/편집 중)·일반 회원(열람 전용) 모두 표시·활성
//  - F.buildMonthlyImageNode(): 794px 오프스크린 스테이지 · .fm-noprint 제거 · textarea/input → .fm-img-text div ·
//    여러 줄 본문 보존 · 빈 칸 is-empty · HTML 태그는 글자로만(XSS 방지) · 달력 #fmCal 온전히 포함 · 원본 #fmSheet 무변화
//  - 실제 html2canvas 1.4.1(로컬 사본을 CDN 요청에 응답)로 진짜 PNG 생성: 1588px 이상 · 비백지 · 스테이지 제거 · 버튼 복원 · 토스트
//  - 중복 클릭 방지(저장 중 두 번째 클릭 무시) · 실패 시 안내 토스트 + 버튼/스테이지 복원 · CDN 로드 실패(오프라인) 안전 처리
//  - 390·360·1280 가로 넘침 0 · 콘솔 에러 0 · 실제 Firebase 요청 0
//  스크린샷: monthly_img_btn_1225_107_390.png · monthly_img_export_1225_107_794.png
// usage: node test/browser_1225_107.js
const fs = require('fs');
const path = require('path');
const http = require('http');
const puppeteer = require('/workspace/uilab/node_modules/puppeteer');

const ROOT = path.join(__dirname, '..');
const OUT = path.join(__dirname, 'shots');
const REPORT = path.join(__dirname, 'monthly_img_1225_107_report.json');
const CHROME = '/workspace/.cache/puppeteer/chrome/linux-160.0.8195.19/chrome-linux64/chrome';
const H2C_LOCAL = '/workspace/h2c_1.4.1.min.js';
const H2C_URL_RE = /cdnjs\.cloudflare\.com\/ajax\/libs\/html2canvas\/1\.4\.1\/html2canvas\.min\.js/;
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

/* 2027-01 월간교제록 시드 — 여러 줄 본문·HTML 같은 글자·빈 칸·달력 일정 */
const SEED = {
  together_members: {
    m_d1_01: { id: 'm_d1_01', name: '최성영', gender: 'b', order: 1, role: '부서장', active: true },
    m_d1_02: { id: 'm_d1_02', name: '손탁안', gender: 'b', order: 2, role: '형제차장', active: true },
    m_d1_03: { id: 'm_d1_03', name: '선가영', gender: 's', order: 3, role: '자매차장', active: true },
    m_d1_04: { id: 'm_d1_04', name: '박인혜', gender: 's', order: 4, role: '자매총무', active: true }
  },
  together_events: {
    e1: { title: '1월 임원 기도모임', typeId: 'together', start: '2027-01-04', end: '', place: '청년부실', note: '', checklist: [], author: '최성영b', createdAt: 10 },
    e2: { title: '신년 부서교제', typeId: 'together', start: '2027-01-02', end: '', place: '청년부실', note: '새해 첫 교제 나눔', checklist: [], author: '최성영b', createdAt: 11 },
    e3: { title: '겨울 수련회', typeId: 'together', start: '2027-01-16', end: '2027-01-17', place: '수양관', note: '', checklist: [], author: '최성영b', createdAt: 12 },
    e4: { title: '교회 행사', typeId: 'church', start: '2027-01-10', end: '', place: '', note: '', checklist: [], author: '최성영b', createdAt: 13 },
    e5: { title: '31구역 구역모임', typeId: 'church', start: '2027-01-08', end: '', place: '', note: '', checklist: [], district: '31구역', author: '최성영b', createdAt: 14 },
    e6: { title: '12월 임원교제', typeId: 'together', start: '2026-12-14', end: '', place: '', note: '', checklist: [], author: '최성영b', createdAt: 15 }
  },
  together_fellowship: {
    f1: { type: 'dept', date: '2026-12-19', title: '12월 부서교제', people: ['최성영b', '손탁안b'], place: '청년부실', body: '은혜로운 나눔', author: '최성영b', authorKey: 'u_seed', createdAt: 20 },
    f2: { type: 'visit', date: '2026-12-05', title: '박인혜s 심방', people: ['박인혜s'], place: '가정', body: '', author: '최성영b', authorKey: 'u_seed', createdAt: 21 }
  },
  together_meta: {
    monthly_fellowship: {
      '2027-01': {
        prevDept: '12월 부서교제 메모\n둘째 줄 — 은혜 나눔\n셋째 줄 <img src=x onerror=alert(1)>',
        prevVisit: '- 12/5 (토) 박인혜s 심방\n- 12/19 (토) 선가영s 심방',
        curDept: '- 1/2 (토) 신년 부서교제\n  새해 첫 교제 나눔\n  둘째 줄 내용이 아주 길게 이어져도 794px 폭 안에서 줄바꿈되어 잘리지 않아야 합니다. 가나다라마바사아자차카타파하 가나다라마바사아자차카타파하',
        curVisit: '',
        curOfficer: '- 1/4 (월) 1월 임원 기도모임',
        autoSnap: { prevDept: [], prevVisit: [], curDept: [], curVisit: [], curOfficer: [] },
        notes: '1월 첫 교제 준비\n둘째 건의사항',
        updatedAt: 1000, updatedBy: '최성영'
      }
    }
  }
};

function stubPage(seed) {
  try { localStorage.clear(); sessionStorage.clear(); } catch (e) {}
  const db = JSON.parse(JSON.stringify(seed || {}));
  window.__db = db; window.__net = []; window.__writes = [];
  Object.defineProperty(navigator, 'serviceWorker', { value: undefined, configurable: true });
  try { Object.defineProperty(navigator, 'vibrate', { value: function () { return true; }, configurable: true }); } catch (e) {}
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

const results = { checks: [], errors: [], shots: [], viewports: {} };
function check(ok, msg, detail) {
  results.checks.push({ ok: !!ok, msg, detail: ok ? undefined : detail });
  console.log('  ' + (ok ? '✓' : '✗') + ' ' + msg + (ok ? '' : '  ← ' + JSON.stringify(detail).slice(0, 400)));
}

function pngSize(buf) {
  if (!buf || buf.length < 24) return null;
  return { w: buf.readUInt32BE(16), h: buf.readUInt32BE(20), bytes: buf.length };
}

async function runViewport(browser, base, w, h, tag, mode) {
  const page = await browser.newPage();
  const errs = [];
  const externalReqs = [];
  page.on('console', (m) => {
    if (m.type() === 'error' && m.text().indexOf('Failed to load resource') < 0) errs.push('console: ' + m.text().slice(0, 300));
  });
  page.on('pageerror', (e) => errs.push('pageerror: ' + String((e && e.message) || e).slice(0, 300)));
  await page.setViewport({ width: w, height: h, deviceScaleFactor: 2 });
  await page.evaluateOnNewDocument(stubPage, SEED);
  await page.setRequestInterception(true);
  page.on('request', (req) => {
    const u = req.url();
    if (/firebaseio\.com/.test(u)) externalReqs.push(u);
    if (H2C_URL_RE.test(u)) {
      if (mode.allowH2C && fs.existsSync(H2C_LOCAL)) {
        req.respond({ status: 200, contentType: 'application/javascript; charset=utf-8', body: fs.readFileSync(H2C_LOCAL) }).catch(() => {});
      } else {
        req.abort().catch(() => {});
      }
      return;
    }
    if (/^http:\/\/127\.0\.0\.1/.test(u) || /^data:/.test(u) || /^blob:/.test(u)) req.continue().catch(() => {});
    else req.abort().catch(() => {});
  });

  const clearToast = async () => { try { await page.evaluate(() => { const t = document.getElementById('toastRoot'); if (t) t.innerHTML = ''; }); } catch (e) {} };
  const shot = async (name) => {
    try { await clearToast(); await sleep(260); } catch (e) {}
    const file = path.join(OUT, name);
    await page.screenshot({ path: file }); results.shots.push(path.relative(ROOT, file)); console.log('  📸 ' + name);
  };
  const wait = (fn, arg, timeout) => page.waitForFunction(fn, { timeout: timeout || 10000 }, arg);
  const setVal = async (sel, val) => {
    await page.waitForSelector(sel, { timeout: 6000 });
    await page.$eval(sel, (el, v) => {
      const proto = el.tagName === 'TEXTAREA' ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
      const setter = Object.getOwnPropertyDescriptor(proto, 'value').set;
      setter.call(el, v);
      el.dispatchEvent(new Event('input', { bubbles: true }));
      el.dispatchEvent(new Event('change', { bubbles: true }));
    }, val);
  };
  const goMonthly = async () => {
    await page.evaluate(() => { TG.app.go('fellowship'); TG.fellowship.setType('monthly'); });
    await page.waitForSelector('#fmCard', { timeout: 8000 });
    await sleep(400);
  };
  const state = () => page.evaluate(() => {
    const q = (s) => document.querySelector(s);
    const id = (s) => document.getElementById(s);
    const norm = (s) => String(s || '').replace(/\s+/g, ' ').trim();
    const btn = id('fmImgBtn'), pr = id('fmPrint');
    const tools = q('.fm-tools');
    const rect = (el) => { if (!el) return null; const r = el.getBoundingClientRect(); return { x: Math.round(r.left), y: Math.round(r.top), w: Math.round(r.width), h: Math.round(r.height), right: Math.round(r.right) }; };
    const sheet = id('fmSheet');
    const sr = sheet ? sheet.getBoundingClientRect() : null;
    return {
      ver: TG.VERSION,
      hasCard: !!id('fmCard'), hasSheet: !!sheet,
      ym: norm((id('fmYm') || {}).textContent),
      hasPrint: !!pr, hasImgBtn: !!btn,
      imgLabel: btn ? btn.textContent : '',
      imgOnclick: btn ? btn.getAttribute('onclick') : '',
      imgDisabled: btn ? btn.disabled : null,
      imgAfterPrint: !!(pr && btn && pr.nextElementSibling === btn),
      imgInTools: !!(btn && tools && tools.contains(btn)),
      imgRect: rect(btn), printRect: rect(pr), toolsRect: rect(tools),
      imgVisible: !!(btn && btn.offsetParent !== null && btn.getBoundingClientRect().width > 0 && btn.getBoundingClientRect().height > 0),
      imgLabelClipped: !!(btn && btn.scrollWidth > btn.clientWidth + 1),
      hasEditBtn: !!id('fmEditBtn'), hasSave: !!id('fmSave'), hasCancel: !!id('fmCancel'), hasReload: !!id('fmReload'), hasRo: !!id('fmRo'), hasNoteAdd: !!id('fmNoteAdd'),
      editBtnLabel: (id('fmEditBtn') || {}).textContent || '',
      sheetDisabledTas: Array.from(document.querySelectorAll('#fmSheet textarea')).map((t) => t.disabled),
      tas: ['fmPrevDept', 'fmPrevVisit', 'fmCurDept', 'fmCurVisit', 'fmCurOfficer'].map((x) => { const e = id(x); return e ? e.value : null; }),
      noteVals: Array.from(document.querySelectorAll('.fm-note-in')).map((e) => e.value),
      toast: norm((id('toastRoot') || {}).textContent),
      stages: document.querySelectorAll('.fm-img-stage').length,
      h2c: typeof window.html2canvas,
      overflow: document.documentElement.scrollWidth > window.innerWidth + 1 || document.body.scrollWidth > window.innerWidth + 1,
      sheetW: sr ? Math.round(sr.width) : 0,
      fmCalRows: document.querySelectorAll('#fmCal tbody tr').length,
      fmCalItems: Array.from(document.querySelectorAll('#fmCal .fm-it')).map((e) => e.textContent)
    };
  });

  console.log('\n=== ' + tag + 'px (' + w + '×' + h + ') ===');
  await page.goto(base, { waitUntil: 'domcontentloaded', timeout: 15000 });
  await page.waitForSelector('.gate-card', { timeout: 8000 });
  await sleep(200);

  /* ---------- 0) 오너 가입 · 버전 ---------- */
  await page.click('.gate-tab:nth-child(2)'); await sleep(150);
  await setVal('#signupId', 'choe'); await setVal('#signupName', '최성영'); await setVal('#signupPw', '1234'); await setVal('#signupPw2', '1234');
  await page.click('#btnSignup');
  await page.waitForSelector('#appShell', { visible: true, timeout: 10000 });
  await wait(() => window.TG && TG.auth && TG.auth.me && TG.auth.me() && TG.auth.me().id === 'choe', null, 8000);
  await sleep(350);
  let S = await state();
  check(S.ver === '1225-107', tag + ' 앱 버전 1225-107 (' + S.ver + ')');

  /* ---------- 1) 월간교제록 · #fmImgBtn 배치(임원 보기) ---------- */
  await goMonthly();
  S = await state();
  check(S.hasCard && S.hasSheet && S.ym === '2027년 1월', tag + ' 월간교제록 화면(2027년 1월) (' + S.ym + ')');
  check(S.hasPrint && S.hasImgBtn && S.imgLabel === '🖼 이미지 저장' && S.imgOnclick === 'TG.fellowship.saveMonthlyImage()', tag + ' #fmImgBtn 존재 · 문구 🖼 이미지 저장 · onclick saveMonthlyImage()', { has: S.hasImgBtn, label: S.imgLabel, oc: S.imgOnclick });
  check(S.imgAfterPrint && S.imgInTools, tag + ' #fmImgBtn 이 #fmPrint 바로 옆(.fm-tools)에 배치');
  check(S.imgVisible && !S.imgLabelClipped && S.imgDisabled === false, tag + ' 이미지 저장 버튼 보임 · 글자 잘림 0 · 활성', { vis: S.imgVisible, clip: S.imgLabelClipped, dis: S.imgDisabled });
  check(S.hasEditBtn && !S.hasRo && S.hasReload === false && !S.hasNoteAdd, tag + ' 임원 보기 상태 — 수정하기 버튼 · 열람 전용 아님 · 줄 추가 없음');
  check(S.tas[0].indexOf('12월 부서교제 메모') === 0 && S.tas[0].split('\n').length === 3 && S.tas[2].indexOf('신년 부서교제') >= 0 && S.tas[3] === '' && S.tas[4] === '- 1/4 (월) 1월 임원 기도모임', tag + ' 시드 월간교제록 값 로드(여러 줄·빈 칸·임원교제)', { t0: (S.tas[0] || '').slice(0, 30), t2: (S.tas[2] || '').slice(0, 30) });
  check(S.fmCalRows >= 5 && S.fmCalItems.some((t) => t === '임원교제') && S.fmCalItems.some((t) => t === '부서교제') && S.fmCalItems.some((t) => t === '겨울 수련회'), tag + ' 달력 일정(임원교제·부서교제·겨울 수련회) 표시', S.fmCalItems);
  check(!S.overflow, tag + ' 월간교제록 화면 가로 넘침 0');
  if (w === 390 || w === 360 || w === 1280) {
    check(S.imgRect && S.printRect && S.imgRect.y <= S.printRect.y + S.printRect.h && S.imgRect.y + S.imgRect.h >= S.printRect.y && S.imgRect.right <= w + 1, tag + ' 이미지 버튼이 화면(폭 ' + w + ') 안 · 인쇄 버튼과 같은 줄/줄바꿈 안', { img: S.imgRect, pr: S.printRect });
  }
  if (mode.shot) {
    await page.evaluate(() => window.scrollTo(0, 0)); await sleep(200);
    await shot('monthly_img_btn_1225_107_390.png');
  }

  /* ---------- 2) 편집 중 #fmImgBtn + 복제본 빌더 ---------- */
  await page.click('#fmEditBtn');
  await wait(() => !!document.getElementById('fmSave'), null, 6000);
  await sleep(300);
  S = await state();
  check(S.hasSave && S.hasCancel && S.hasReload && S.hasImgBtn && S.imgDisabled === false && S.hasNoteAdd, tag + ' 편집 중 — #fmImgBtn 활성 · 수정 완료/취소/다시 불러오기/+ 줄 추가 함께 표시');
  await page.click('#fmNoteAdd'); await sleep(200);
  await page.evaluate(() => { const els = document.querySelectorAll('.fm-note-in'); const last = els[els.length - 1]; last.value = '셋째 줄 <b>굵게</b> 메모'; last.dispatchEvent(new Event('input', { bubbles: true })); });
  S = await state();
  check(S.noteVals.length === 3 && S.noteVals[2] === '셋째 줄 <b>굵게</b> 메모', tag + ' 특이사항 줄 추가 → 3줄(.fm-noprint 삭제 버튼 3개 포함)', S.noteVals);

  const cloneInfo = await page.evaluate(() => {
    const src = document.getElementById('fmSheet');
    const stage = TG.fellowship.buildMonthlyImageNode(src, '2027-01');
    const clone = stage ? stage.firstChild : null;
    const rect = clone ? clone.getBoundingClientRect() : null;
    const imgTexts = clone ? Array.from(clone.querySelectorAll('.fm-img-text')) : [];
    const liveTas = ['fmPrevDept', 'fmPrevVisit', 'fmCurDept', 'fmCurVisit', 'fmCurOfficer'].map((id) => document.getElementById(id).value);
    const liveNotes = Array.from(document.querySelectorAll('.fm-note-in')).map((e) => e.value);
    return {
      stageClass: stage ? stage.className : '', stageW: stage ? stage.style.width : '', inBody: stage ? document.body.contains(stage) : null,
      cloneId: clone ? clone.id : 'x', cloneClass: clone ? clone.className : '',
      tasLeft: clone ? clone.querySelectorAll('textarea').length : -1, inputsLeft: clone ? clone.querySelectorAll('input').length : -1,
      noprint: clone ? clone.querySelectorAll('.fm-noprint').length : -1, buttons: clone ? clone.querySelectorAll('button').length : -1,
      ids: clone ? clone.querySelectorAll('[id]').length : -1,
      texts: imgTexts.map((d) => d.textContent), classes: imgTexts.map((d) => d.className),
      emptyCount: imgTexts.filter((d) => d.classList.contains('is-empty')).length,
      hasImgEl: clone ? !!clone.querySelector('img') : null, hasBEl: clone ? !!clone.querySelector('b') : null,
      cal: clone ? clone.querySelectorAll('.fm-cal').length : 0, calTh: clone ? clone.querySelectorAll('.fm-cal thead th').length : 0, calTr: clone ? clone.querySelectorAll('.fm-cal tbody tr').length : 0,
      placeholderLeak: clone ? clone.textContent.indexOf('부서교제 내용 (달력 일정에서 자동으로 채워집니다') >= 0 : null,
      liveTas, liveNotes,
      srcTaCount: src.querySelectorAll('textarea').length, srcNoteCount: src.querySelectorAll('.fm-note-in').length, srcNoprint: src.querySelectorAll('.fm-noprint').length,
      srcVal: document.getElementById('fmPrevDept').value,
      docStages: document.querySelectorAll('.fm-img-stage').length
    };
  });
  check(cloneInfo.stageW === '794px' && cloneInfo.stageClass.indexOf('fm-img-stage') >= 0 && cloneInfo.inBody === false && cloneInfo.docStages === 0, tag + ' 복제 스테이지 794px · DOM 미부착', cloneInfo);
  check(cloneInfo.cloneId === '' && cloneInfo.cloneClass.indexOf('fm-sheet') >= 0 && cloneInfo.cloneClass.indexOf('fm-img-sheet') >= 0, tag + ' 복제본 루트 id 제거 · fm-sheet fm-img-sheet');
  check(cloneInfo.tasLeft === 0 && cloneInfo.inputsLeft === 0 && cloneInfo.noprint === 0 && cloneInfo.buttons === 0 && cloneInfo.ids === 0, tag + ' 복제본 — 입력칸 0 · .fm-noprint/버튼 0 · id 0', cloneInfo);
  check(cloneInfo.texts.length === 8 && JSON.stringify(cloneInfo.texts) === JSON.stringify(cloneInfo.liveTas.concat(cloneInfo.liveNotes)), tag + ' 글상자 8개 = 본문 5 + 특이사항 3, 입력값과 100% 일치', { n: cloneInfo.texts.length });
  check(cloneInfo.texts[0].split('\n').length === 3 && cloneInfo.texts[2].split('\n').length === 3 && cloneInfo.texts[2].indexOf('\n  새해 첫 교제 나눔\n') >= 0, tag + ' 여러 줄 본문·들여쓰기 보존');
  check(cloneInfo.hasImgEl === false && cloneInfo.hasBEl === false && cloneInfo.texts[0].indexOf('<img src=x onerror=alert(1)>') >= 0 && cloneInfo.texts[7] === '셋째 줄 <b>굵게</b> 메모', tag + ' HTML 태그는 글자로만 표시(XSS 방지)');
  check(cloneInfo.emptyCount === 1 && cloneInfo.texts[3] === '' && cloneInfo.classes[3].indexOf('is-empty') >= 0 && cloneInfo.classes[3].indexOf('fm-ta') >= 0 && cloneInfo.classes[6].indexOf('fm-note-in') >= 0 && cloneInfo.placeholderLeak === false, tag + ' 빈 칸(is-empty·fm-ta) · placeholder 누출 없음', { cls: cloneInfo.classes });
  check(cloneInfo.cal === 1 && cloneInfo.calTh === 8 && cloneInfo.calTr >= 5, tag + ' 복제본 달력 표 완비 — 헤더 8칸 · ' + cloneInfo.calTr + '주', cloneInfo);
  check(cloneInfo.srcTaCount === 5 && cloneInfo.srcNoteCount === 3 && cloneInfo.srcNoprint === 4 && cloneInfo.srcVal.indexOf('12월 부서교제 메모') === 0, tag + ' 원본 #fmSheet 무변화 — textarea 5 · 특이사항 3 · fm-noprint 4(줄 추가+삭제 3) · 값 그대로', cloneInfo);

  /* ---------- 3) 실제 html2canvas 로 PNG 저장 (편집 중 상태) ---------- */
  if (mode.allowH2C) {
    await page.evaluate(() => {
      window.__png = null; window.__lastCanvas = null; window.__blobs = [];
      const origToBlob = HTMLCanvasElement.prototype.toBlob;
      HTMLCanvasElement.prototype.toBlob = function (cb, type, q) {
        window.__lastCanvas = this;
        return origToBlob.call(this, (b) => { window.__png = { w: this.width, h: this.height, type: b && b.type, size: b && b.size }; cb(b); }, type, q);
      };
      const oc = URL.createObjectURL.bind(URL);
      URL.createObjectURL = function (b) { window.__blobs.push({ size: b && b.size, type: b && b.type }); return oc(b); };
    });
    const beforeH2C = (await state()).h2c;
    await clearToast();
    await page.click('#fmImgBtn');
    await wait(() => { const b = document.getElementById('fmImgBtn'); return b && b.disabled === false && b.textContent === '🖼 이미지 저장'; }, null, 60000);
    await sleep(600);
    S = await state();
    const png = await page.evaluate(() => ({ png: window.__png, blobs: window.__blobs, h2c: typeof window.html2canvas, canvasW: window.__lastCanvas ? window.__lastCanvas.width : 0, canvasH: window.__lastCanvas ? window.__lastCanvas.height : 0 }));
    check(beforeH2C === 'undefined' && png.h2c === 'function', tag + ' 첫 저장 전 html2canvas 없음 → 클릭 시 CDN 스크립트 동적 로드', { beforeH2C, h2c: png.h2c });
    check(!!png.png && png.png.w >= 1588 && png.png.w === png.canvasW && png.png.h >= 1500 && png.png.type === 'image/png' && png.png.size > 30000 && png.blobs.length >= 1, tag + ' 고해상도 PNG 생성 — ' + (png.png ? png.png.w + '×' + png.png.h : '없음') + ' · ' + (png.png ? Math.round(png.png.size / 1024) + 'KB' : ''), png.png);
    check(S.toast.indexOf('저장했어요.') >= 0, tag + ' 저장 완료 토스트 「저장했어요.」 (' + S.toast.slice(0, 60) + ')');
    check(S.stages === 0 && S.imgDisabled === false && S.imgLabel === '🖼 이미지 저장', tag + ' 저장 후 오프스크린 스테이지 제거 · 버튼 문구/활성 복원');
    check(S.tas[0].indexOf('12월 부서교제 메모') === 0 && S.hasSave && S.noteVals.length === 3, tag + ' 저장 후에도 편집 화면·원본 시트 그대로');
    /* 생성된 캔버스 비백지 검사 + 794px 미리보기 PNG 저장(390 실행에서 1회) */
    const canvasCheck = await page.evaluate(() => {
      const c = window.__lastCanvas;
      if (!c) return { ok: false };
      const t = document.createElement('canvas'); t.width = 60; t.height = 80;
      const g = t.getContext('2d');
      g.fillStyle = '#fff'; g.fillRect(0, 0, 60, 80);
      g.drawImage(c, 0, 0, 60, 80);
      const d = g.getImageData(0, 0, 60, 80).data;
      let nonWhite = 0, min = 255;
      for (let i = 0; i < d.length; i += 4) { const lum = (d[i] + d[i + 1] + d[i + 2]) / 3; if (lum < 245) nonWhite++; if (lum < min) min = lum; }
      let preview = '';
      if (window.__makePreview) {
        const w2 = 794, h2 = Math.round(c.height * 794 / c.width);
        const p = document.createElement('canvas'); p.width = w2; p.height = h2;
        const px = p.getContext('2d'); px.fillStyle = '#fff'; px.fillRect(0, 0, w2, h2);
        px.drawImage(c, 0, 0, w2, h2);
        preview = p.toDataURL('image/png');
      }
      return { ok: true, nonWhite, min, preview };
    });
    check(canvasCheck.ok && canvasCheck.nonWhite > 150 && canvasCheck.min < 200, tag + ' 생성된 PNG 내용 비백지 — 어두운 픽셀 ' + canvasCheck.nonWhite + '/4800 · 최소 밝기 ' + canvasCheck.min, canvasCheck);
    if (mode.makePreview) {
      const tmp = await page.evaluate(() => {
        const c = window.__lastCanvas;
        const w2 = 794, h2 = Math.round(c.height * 794 / c.width);
        const p = document.createElement('canvas'); p.width = w2; p.height = h2;
        const px = p.getContext('2d'); px.fillStyle = '#fff'; px.fillRect(0, 0, w2, h2);
        px.drawImage(c, 0, 0, w2, h2);
        return p.toDataURL('image/png');
      });
      const b64 = tmp.split(',')[1];
      const buf = Buffer.from(b64, 'base64');
      const file = path.join(OUT, 'monthly_img_export_1225_107_794.png');
      fs.writeFileSync(file, buf);
      results.shots.push(path.relative(ROOT, file));
      const sz = pngSize(buf);
      check(sz && sz.w === 794 && sz.h >= 1000 && sz.bytes > 20000, tag + ' 저장될 이미지 794px 미리보기 PNG — ' + (sz ? sz.w + '×' + sz.h : '?') + ' · ' + Math.round(buf.length / 1024) + 'KB', sz);
      console.log('  🖼 ' + path.relative(ROOT, file));
    }
  } else {
    /* CDN 차단(오프라인) 환경 — 실제 html2canvas 로드 실패가 안전하게 처리되는지 */
    await clearToast();
    const pre = await state();
    await page.click('#fmImgBtn');
    await wait(() => { const b = document.getElementById('fmImgBtn'); return b && b.disabled === false && b.textContent === '🖼 이미지 저장'; }, null, 15000);
    await sleep(400);
    S = await state();
    check(pre.h2c === 'undefined' && S.h2c === 'undefined', tag + ' 오프라인/CDN 차단 — html2canvas 없음');
    check(S.toast.indexOf('이미지를 만들지 못했어요. 화면을 캡처해 저장해 주세요.') >= 0, tag + ' CDN 로드 실패 → 실패 안내 토스트 (' + S.toast.slice(0, 60) + ')');
    check(S.stages === 0 && S.imgDisabled === false && S.imgLabel === '🖼 이미지 저장' && S.tas[0].indexOf('12월 부서교제 메모') === 0, tag + ' 실패 후 스테이지 0 · 버튼 복원 · 원본 시트 유지');
  }

  /* ---------- 4) 중복 클릭 방지 · 실패 복원 (stub saveImage) ---------- */
  const stubRes = await page.evaluate(async () => {
    const orig = TGPoster.saveImage;
    const log = [];
    let release = null;
    TGPoster.saveImage = function (el, fname, opts) {
      log.push({ fname, opts: opts ? { bg: opts.backgroundColor, ww: opts.windowWidth, wh: opts.windowHeight } : null, inBody: document.body.contains(el), cls: el.className, texts: el.querySelectorAll('.fm-img-text').length });
      return new Promise((res) => { release = res; });
    };
    const btn = document.getElementById('fmImgBtn');
    const t = document.getElementById('toastRoot'); t.innerHTML = '';
    const p1 = TG.fellowship.saveMonthlyImage();
    const mid = { disabled: btn.disabled, label: btn.textContent, stages: document.querySelectorAll('.fm-img-stage').length, calls: log.length };
    const p2 = TG.fellowship.saveMonthlyImage();
    const r2 = await p2;
    const afterSecond = { r2, calls: log.length, disabled: btn.disabled, stages: document.querySelectorAll('.fm-img-stage').length };
    release('저장했어요.');
    const r1 = await p1;
    const done = { r1, disabled: btn.disabled, label: btn.textContent, stages: document.querySelectorAll('.fm-img-stage').length, toast: t.textContent.replace(/\s+/g, ' ').trim() };
    /* 실패 경로 */
    TGPoster.saveImage = function () { return Promise.reject(new Error('boom')); };
    t.innerHTML = '';
    const rf = await TG.fellowship.saveMonthlyImage();
    const fail = { rf, disabled: btn.disabled, label: btn.textContent, stages: document.querySelectorAll('.fm-img-stage').length, toast: t.textContent.replace(/\s+/g, ' ').trim(), busy: !!TG.fellowship._fmImgBusy, srcTas: document.querySelectorAll('#fmSheet textarea').length };
    TGPoster.saveImage = orig;
    return { log, mid, afterSecond, done, fail };
  });
  check(stubRes.mid.disabled === true && stubRes.mid.label === '이미지 만드는 중…' && stubRes.mid.calls === 1 && stubRes.mid.stages === 1, tag + ' 클릭 즉시 버튼 비활성·「이미지 만드는 중…」·스테이지 1개', stubRes.mid);
  check(stubRes.afterSecond.r2 === false && stubRes.afterSecond.calls === 1 && stubRes.afterSecond.disabled === true && stubRes.afterSecond.stages === 1, tag + ' 저장 중 두 번째 클릭 무시(saveImage 1회 · 스테이지 1개)', stubRes.afterSecond);
  check(stubRes.done.r1 === true && stubRes.done.disabled === false && stubRes.done.label === '🖼 이미지 저장' && stubRes.done.stages === 0 && stubRes.done.toast.indexOf('저장했어요.') >= 0, tag + ' 완료 후 버튼 복원 · 스테이지 제거 · 토스트', stubRes.done);
  check(stubRes.log[0].fname === '동행부_월간교제록_2027-01.png' && stubRes.log[0].inBody === true && stubRes.log[0].cls.indexOf('fm-img-stage') >= 0 && stubRes.log[0].texts === 8 && stubRes.log[0].opts.bg === '#ffffff' && stubRes.log[0].opts.ww === 794 && stubRes.log[0].opts.wh >= 1123, tag + ' saveImage 인자 — 파일명 동행부_월간교제록_2027-01.png · 흰 배경 · 794px · 글상자 8 · body 부착', stubRes.log[0]);
  check(stubRes.fail.rf === false && stubRes.fail.disabled === false && stubRes.fail.label === '🖼 이미지 저장' && stubRes.fail.stages === 0 && stubRes.fail.toast.indexOf('이미지를 만들지 못했어요. 화면을 캡처해 저장해 주세요.') >= 0 && stubRes.fail.busy === false && stubRes.fail.srcTas === 5, tag + ' 실패 → 안내 토스트 · 버튼 복원 · 스테이지 제거 · 원본 유지', stubRes.fail);

  /* ---------- 5) 일반 회원(열람 전용) — #fmImgBtn 표시·작동 ---------- */
  await page.click('#fmCancel'); await sleep(400);
  const memPrep = await page.evaluate(async () => {
    await TG.auth.signup('mem107', '김일반', '1234', '1234');
    const key = TG.ukey('mem107');
    await TG.db.patch('together_users/' + key, { status: 'approved', role: 'member' });
    TG.auth._doLogout();
    await new Promise((r) => setTimeout(r, 150));
    await TG.auth.login('mem107', '1234', true);
    await new Promise((r) => setTimeout(r, 300));
    return { me: TG.auth.me() && TG.auth.me().id, role: TG.auth.role(), officer: TG.auth.isOfficer() };
  });
  await goMonthly();
  S = await state();
  check(memPrep.role === 'member' && memPrep.officer === false, tag + ' 일반 회원(member) 로그인 (' + memPrep.me + ' · ' + memPrep.role + ')');
  check(S.hasImgBtn && S.imgVisible && S.imgDisabled === false && S.hasRo && !S.hasEditBtn && !S.hasSave && !S.hasReload && !S.hasNoteAdd, tag + ' 열람 전용 — #fmImgBtn 표시·활성 · 🔒 열람 전용 · 수정/저장 버튼 없음', S);
  check(S.sheetDisabledTas.length === 5 && S.sheetDisabledTas.every(Boolean), tag + ' 열람 전용 — 본문 textarea 5개 모두 비활성');
  const memSave = await page.evaluate(async () => {
    const orig = TGPoster.saveImage; const got = [];
    TGPoster.saveImage = function (el, fname, opts) { got.push({ fname, ro: Array.from(el.querySelectorAll('.fm-img-text')).every((d) => d.classList.contains('is-ro')), texts: el.querySelectorAll('.fm-img-text').length, noprint: el.querySelectorAll('.fm-noprint').length }); return Promise.resolve('저장했어요.'); };
    const t = document.getElementById('toastRoot'); t.innerHTML = '';
    const r = await TG.fellowship.saveMonthlyImage();
    const out = { r, got, toast: t.textContent.replace(/\s+/g, ' ').trim(), stages: document.querySelectorAll('.fm-img-stage').length, btn: document.getElementById('fmImgBtn').textContent, disabled: document.getElementById('fmImgBtn').disabled };
    TGPoster.saveImage = orig;
    return out;
  });
  check(memSave.r === true && memSave.got.length === 1 && memSave.got[0].fname === '동행부_월간교제록_2027-01.png' && memSave.got[0].ro === true && memSave.got[0].texts === 7 && memSave.got[0].noprint === 0 && memSave.toast.indexOf('저장했어요.') >= 0 && memSave.stages === 0 && memSave.disabled === false && memSave.btn === '🖼 이미지 저장', tag + ' 열람 전용에서도 이미지 저장 동작 — is-ro 글상자 7 · 파일명 · 토스트 · 스테이지 제거', memSave);

  /* ---------- 6) 안전 점검 ---------- */
  const final = await page.evaluate(() => ({ allWrites: window.__writes.map((x) => x.m + ' ' + x.p), net: window.__net.length }));
  check(final.allWrites.every((p) => /^[A-Z]+ together_/.test(p)), tag + ' mock DB만 사용(together_*) (' + final.allWrites.length + '건)');
  check(externalReqs.length === 0, tag + ' 실제 Firebase 요청 0 (' + externalReqs.length + ')');
  const filteredErrs = errs.filter((e) => !(mode.allowH2C === false && e.indexOf('Failed to load resource') >= 0));
  check(filteredErrs.length === 0, tag + ' 콘솔 에러 0 (' + filteredErrs.join(' | ') + ')');
  results.errors.push(...filteredErrs.map((e) => tag + ': ' + e));
  S = await state();
  check(!S.overflow, tag + ' 최종 가로 넘침 0');
  results.viewports[tag] = { writes: final.allWrites.length, net: final.net };
  await page.close();
}

(async () => {
  fs.mkdirSync(OUT, { recursive: true });
  const { srv, port } = await serve(ROOT);
  const base = 'http://127.0.0.1:' + port + '/';
  process.env.LD_LIBRARY_PATH = '/workspace/.apt/root/usr/lib/x86_64-linux-gnu:/workspace/libdl/root/usr/lib/x86_64-linux-gnu';
  process.env.FONTCONFIG_PATH = process.env.FONTCONFIG_PATH || '/workspace/.apt/root/etc/fonts';
  const browser = await puppeteer.launch({ headless: 'new', executablePath: CHROME, protocolTimeout: 240000, args: ['--no-sandbox', '--disable-dev-shm-usage', '--disable-gpu', '--hide-scrollbars', '--font-render-hinting=none', '--no-zygote'] });
  try {
    await runViewport(browser, base, 390, 844, '390', { allowH2C: true, shot: true, makePreview: true });
    await runViewport(browser, base, 360, 640, '360', { allowH2C: false, shot: false, makePreview: false });
    await runViewport(browser, base, 1280, 800, '1280', { allowH2C: true, shot: false, makePreview: false });
  } finally {
    await browser.close(); srv.close();
  }
  const passed = results.checks.filter((c) => c.ok).length, failed = results.checks.filter((c) => !c.ok).length;
  results.summary = { passed, failed, total: results.checks.length };
  fs.writeFileSync(REPORT, JSON.stringify(results, null, 2));
  console.log('\n=== 1225-107 월간교제록 이미지 저장 브라우저 검증: ' + passed + ' 통과, ' + failed + ' 실패 · 콘솔에러 ' + results.errors.length + ' · 스크린샷 ' + results.shots.length + '장 ===');
  process.exit(failed || results.errors.length ? 1 : 0);
})().catch((e) => { console.error('브라우저 테스트 예외:', e); fs.writeFileSync(REPORT, JSON.stringify(Object.assign({ error: String((e && e.stack) || e) }, results), null, 2)); process.exit(1); });
