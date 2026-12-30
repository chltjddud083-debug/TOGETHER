// 1225-92 브라우저 검증 — 동행부(TOGETHER): 교제록 본문 삼성 노트 스타일 편집 툴바
//  viewport: 390×844 (모바일) · 360×640 (좁은 모바일) · 1280×800 (PC) — 로컬 mock DB만 사용(실제 Firebase 요청 0)
//  ① 임원·심방 폼 #fBody: contenteditable 편집기 + #fBodyToolbar(굵게·기울임·밑줄·글자색·형광펜·크기·목록·체크박스·구분선·실행 취소/다시 실행·이모티콘)
//  ② 툴바 클릭으로 굵게·형광펜·글자색·글자크기·이모티콘·체크박스(클릭 토글 ☐→☑)·구분선·목록 삽입 → 저장 → 저장값은 서식 HTML(XSS 0)
//  ③ 펼침 카드에 서식 정상 표시(굵게 fontWeight·형광펜 backgroundColor·구분선·체크박스) + 기존 평문 교제록 수정 저장 시 평문 그대로(태그 0)
//  ④ 공유 문구는 HTML 태그 없이 깔끔한 평문(• · ☑ · ──────── · 🙏)
//  ⑤ 부서교제록 포스터 #fpContent: contenteditable + #fpContentToolbar · 미리보기 실시간 · 저장 → body 서식 HTML · 일정 「교제 내용」은 평문
//  ⑥ 출석 잠금 배너(미래 날짜) 한 줄 정렬(span.att-lock-tx) · 콘솔 에러 0 · 실제 firebase 요청 0 · 가로 넘침 0
//  스크린샷: fellow_toolbar_1225_92_390.png · fellow_rich_card_1225_92_390.png · fellow_poster_toolbar_1225_92_390.png ·
//            fellow_toolbar_pc_1225_92_1280.png · fellow_poster_pc_1225_92_1280.png · att_lock_future_1225_92_390.png
// usage: node test/browser_1225_92.js
const fs = require('fs');
const path = require('path');
const http = require('http');
const puppeteer = require('/workspace/uilab/node_modules/puppeteer');

const ROOT = path.join(__dirname, '..');
const OUT = path.join(__dirname, 'shots');
const REPORT = path.join(__dirname, 'fellow_toolbar_1225_92_report.json');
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

/* mock DB — localStorage(__tg_mock_db)에 저장해 새로고침에도 유지 */
function stubPage() {
  window.__net = []; window.__writes = [];
  let db = {};
  try { const saved = localStorage.getItem('__tg_mock_db'); if (saved) db = JSON.parse(saved); } catch (e) {}
  window.__db = db;
  function saveDb() { try { localStorage.setItem('__tg_mock_db', JSON.stringify(db)); } catch (e) {} }
  window.__saveMock = saveDb;
  Object.defineProperty(navigator, 'serviceWorker', { value: undefined, configurable: true });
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
      else if (m === 'PUT') { const v = opt.body ? JSON.parse(opt.body) : null; setPath(p, v); body = v; saveDb(); }
      else if (m === 'PATCH') { const v = JSON.parse(opt.body); for (const k of Object.keys(v)) setPath(p + '/' + k, v[k]); body = getPath(p); saveDb(); }
      else if (m === 'DELETE') { setPath(p, null); body = null; saveDb(); }
      else if (m === 'POST') { const v = opt.body ? JSON.parse(opt.body) : {}; const key = 'p' + String(++seq).padStart(3, '0'); setPath(p + '/' + key, v); body = { name: key }; saveDb(); }
    } catch (e) { return Promise.resolve({ ok: false, status: 500, json: () => Promise.resolve({ error: String(e) }) }); }
    return Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve(JSON.parse(JSON.stringify(body))) });
  };
}

const membersSeed = {
  m92_1: { name: '최성영', gender: 'b', role: '부서장', active: true, longAbsent: false, order: 1, district: '32구역', phone: '010-1111-0001', birth: '1996-03-04', note: '', duesType: 'worker' },
  m92_2: { name: '손탁안', gender: 'b', role: '형제차장', active: true, longAbsent: false, order: 2, district: '32구역', phone: '010-1111-0002', birth: '', note: '', duesType: 'worker' },
  m92_3: { name: '박은혜', gender: 's', role: '자매총무', active: true, longAbsent: false, order: 3, district: '12구역', phone: '010-1111-0003', birth: '', note: '', duesType: 'worker' },
  m92_4: { name: '안재혁', gender: 'b', role: '', active: true, longAbsent: false, order: 4, district: '23구역', phone: '010-1111-0004', birth: '', note: '', duesType: 'worker' }
};
const fellowshipSeed = {
  rec92_v: { type: 'visit', date: '2026-12-15', title: '박은혜 자매 심방', place: '가정', body: '첫 줄 나눔\n둘째 줄 나눔', people: ['박은혜s'], author: '최성영', authorKey: 'other92', createdAt: 9201 },
  rec92_vr: { type: 'visit', date: '2026-12-14', title: '손탁안 형제 심방', place: '가정', body: '<div><b>굵은 제목</b></div><div>☐ 기도제목</div>', people: ['손탁안b'], author: '최성영', authorKey: 'other92', createdAt: 9202 },
  rec92_o: { type: 'officer', date: '2026-12-20', title: '동행부 임원교제', officerType: '동행부 임원교제', officerTypeId: 'dept_off', place: '카페', body: '임원 모임 나눔 본문\n둘째 줄', people: ['최성영b', '손탁안b'], author: '최성영', authorKey: 'other92', createdAt: 9203 },
  rec92_d: { type: 'dept', date: '2026-12-27', title: '부서교제 (12월 송년 나눔)', place: '청년부실', body: '2026년 12월 27일 (일) 부서교제 (12월 송년 나눔)\n올 한 해 감사한 일을 나눴어요.\n기도제목: 건강과 학업', people: ['최성영b', '손탁안b', '박은혜s'], author: '최성영', authorKey: 'other92', createdAt: 9204, eventId: 'ev92_d' },
  rec92_db: { type: 'dept', date: '2026-12-21', title: '부서교제 (12월 셋째주)', place: '청년부실', body: '<div><b>활활 나눔</b> <span style="background-color: #fef08a">형광</span></div><ul><li>첫째 나눔</li><li>둘째 나눔</li></ul><div>☐ 기도제목</div>', people: ['최성영b', '박은혜s'], author: '최성영', authorKey: 'other92', createdAt: 9205, eventId: 'ev92_db' }
};
const eventsSeed = {
  _types: [
    { id: 'church', name: '교회', color: '#2563eb', bg: '#dbeafe' },
    { id: 'youth', name: '청년회', color: '#16a34a', bg: '#dcfce7' },
    { id: 'together', name: '동행부', color: '#7c3aed', bg: '#ede9fe' }
  ],
  ev92_d: { title: '부서교제 (12월 송년 나눔)', typeId: 'together', start: '2026-12-27', end: '', time: '19:00', place: '청년부실', note: '', fellowshipNote: '', fellowshipKind: 'dept', fellowshipId: 'rec92_d', author: '최성영', authorKey: 'other92', createdAt: 9210 },
  ev92_db: { title: '부서교제 (12월 셋째주)', typeId: 'together', start: '2026-12-21', end: '', time: '19:00', place: '청년부실', note: '', fellowshipNote: '', fellowshipKind: 'dept', fellowshipId: 'rec92_db', author: '최성영', authorKey: 'other92', createdAt: 9211 }
};

const results = { checks: [], errors: [], shots: [], realFb: [] };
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
  page.on('request', (req) => {
    const u = req.url();
    if (/firebaseio\.com/.test(u)) results.realFb.push(u);
    if (/^http:\/\/127\.0\.0\.1/.test(u) || /^data:/.test(u) || /^blob:/.test(u)) req.continue().catch(() => {}); else req.abort().catch(() => {});
  });

  const shot = async (name) => {
    await sleep(300);
    const file = path.join(OUT, name);
    await page.screenshot({ path: file });
    results.shots.push(path.relative(ROOT, file));
    console.log('  📸 ' + name);
  };
  const clearToasts = () => page.evaluate(() => { const t = document.getElementById('toastRoot'); if (t) t.innerHTML = ''; });
  const overflow = async (label, t) => {
    const r = await page.evaluate(() => ({ sw: document.documentElement.scrollWidth, iw: window.innerWidth, bw: document.body.scrollWidth }));
    check(r.sw <= r.iw + 1 && r.bw <= r.iw + 1, (t || tag) + ' ' + label + ' 가로 넘침 없음 (' + r.sw + ' ≤ ' + r.iw + ')');
  };
  const wait = (fn, timeout, arg) => page.waitForFunction(fn, { timeout: timeout || 8000 }, arg);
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
  const writesNow = () => page.evaluate(() => window.__writes.length);

  /* 편집기 안에서 글자 선택 / 캐럿 끝으로 */
  const selectWord = (rootId, word, occ) => page.evaluate((rid, wd, oc) => {
    const ed = document.getElementById(rid);
    const walker = document.createTreeWalker(ed, NodeFilter.SHOW_TEXT);
    let n, hit = 0, found = null, idx = -1;
    while ((n = walker.nextNode())) {
      const i = n.nodeValue.indexOf(wd);
      if (i >= 0) { if (hit === (oc || 0)) { found = n; idx = i; break; } hit++; }
    }
    if (!found) return false;
    const r = document.createRange(); r.setStart(found, idx); r.setEnd(found, idx + wd.length);
    const s = getSelection(); s.removeAllRanges(); s.addRange(r);
    return true;
  }, rootId, word, occ || 0);
  const collapseEnd = (rootId) => page.evaluate((rid) => {
    const ed = document.getElementById(rid);
    const r = document.createRange(); r.selectNodeContents(ed); r.collapse(false);
    const s = getSelection(); s.removeAllRanges(); s.addRange(r);
    return true;
  }, rootId);
  const editorState = (rootId) => page.evaluate((rid) => {
    const ed = document.getElementById(rid);
    if (!ed) return null;
    const cs = getComputedStyle(ed);
    const rect = ed.getBoundingClientRect();
    return { tag: ed.tagName, ce: ed.getAttribute('contenteditable'), cls: ed.className, html: ed.innerHTML, text: ed.textContent, h: rect.height, w: rect.width, minH: cs.minHeight, lh: cs.lineHeight, fs: cs.fontSize, sw: document.documentElement.scrollWidth, iw: window.innerWidth };
  }, rootId);

  console.log('\n=== ' + tag + 'px ===');
  await page.goto(base, { waitUntil: 'domcontentloaded', timeout: 15000 });
  await page.waitForSelector('.gate-card', { timeout: 8000 });
  await sleep(200);

  /* ---------- 0) 오너 가입 · mock DB 시드 ---------- */
  await page.click('.gate-tab:nth-child(2)'); await sleep(150);
  await setVal('#signupId', 'choe'); await setVal('#signupName', '최성영'); await setVal('#signupPw', '1234'); await setVal('#signupPw2', '1234');
  await page.click('#btnSignup');
  await page.waitForSelector('#appShell', { visible: true, timeout: 10000 });
  await wait(() => window.TG && TG.app && TG.auth && TG.auth.me && TG.auth.me() && TG.auth.me().id === 'choe', 8000);
  await sleep(300);
  const ver = await page.evaluate(() => TG.VERSION);
  check(ver === '1225-92', tag + ' 앱 버전 1225-92 (' + ver + ')');
  await page.evaluate(async (mSeed, fSeed, eSeed) => {
    window.__db.together_members = mSeed;
    window.__db.together_fellowship = fSeed;
    window.__db.together_events = eSeed;
    window.__db.together_attendance = {};
    window.__saveMock();
    await TG.db.load();
    TG.today = () => '2026-12-30';
    TG.ui.tab = 'home'; TG.app.render();
  }, membersSeed, fellowshipSeed, eventsSeed);
  await sleep(400);

  /* ---------- 1) 임원·심방 폼 #fBody — 툴바 + contenteditable 편집기 (390) ---------- */
  await page.evaluate(() => { TG.ui.tab = 'fellowship'; TG.ui.fellowshipType = 'visit'; TG.app.render(); });
  await sleep(250);
  await page.evaluate(() => { TG.fellowship.openForm('visit', 'rec92_v'); });
  await wait(() => !!document.getElementById('fBody') && !!document.getElementById('fBodyToolbar'), 6000);
  await sleep(350);
  const fb390 = await page.evaluate(() => {
    const ed = document.getElementById('fBody'), tb = document.getElementById('fBodyToolbar');
    const re = ed.getBoundingClientRect(), rt = tb.getBoundingClientRect();
    const btn = (s) => tb.querySelector(s);
    const colors = tb.querySelectorAll('[data-rt="color"]').length, hls = tb.querySelectorAll('[data-rt="hilite"]').length, ems = tb.querySelectorAll('[data-rt="emoji"]').length, sizes = tb.querySelectorAll('[data-rt="size"]').length;
    return {
      tag: ed.tagName, ce: ed.getAttribute('contenteditable'), cls: ed.className, html: ed.innerHTML, text: ed.textContent,
      eh: re.height, ew: re.width, tbTop: rt.top, tbBottom: rt.bottom, edTop: re.top, tbH: rt.height,
      total: tb.querySelectorAll('button[data-rt]').length, colors, hls, ems, sizes,
      hasBold: !!btn('[data-rt="bold"]'), hasItalic: !!btn('[data-rt="italic"]'), hasUnder: !!btn('[data-rt="underline"]'),
      hasUl: !!btn('[data-rt="ul"]'), hasOl: !!btn('[data-rt="ol"]'), hasCheck: !!btn('[data-rt="check"]'), hasHr: !!btn('[data-rt="hr"]'),
      hasUndo: !!btn('[data-rt="undo"]'), hasRedo: !!btn('[data-rt="redo"]'),
      sw: document.documentElement.scrollWidth, iw: window.innerWidth
    };
  });
  check(fb390.tag === 'DIV' && fb390.ce === 'true' && fb390.cls.indexOf('rt-editor') >= 0, tag + ' #fBody — contenteditable 리치 편집기(DIV.rt-editor)');
  check(fb390.html.indexOf('첫 줄 나눔<br>둘째 줄 나눔') >= 0 && fb390.html.indexOf('<b>') < 0, tag + ' 기존 평문 교제록 → 줄바꿈 그대로 편집기 표시(서식 태그 0)');
  check(fb390.total === 38 && fb390.colors === 6 && fb390.hls === 5 && fb390.sizes === 3 && fb390.ems === 15, tag + ' 툴바 버튼 38개 — 글자색 6·형광펜 5·크기 3·이모티콘 15');
  check(fb390.hasBold && fb390.hasItalic && fb390.hasUnder && fb390.hasUl && fb390.hasOl && fb390.hasCheck && fb390.hasHr && fb390.hasUndo && fb390.hasRedo, tag + ' 툴바 — B·I·U·목록·번호·체크박스·구분선·↩·↪');
  check(fb390.tbBottom <= fb390.edTop + 2 && fb390.edTop - fb390.tbBottom < 14, tag + ' 툴바가 본문 입력칸 바로 위 (' + Math.round(fb390.tbBottom) + ' ≤ ' + Math.round(fb390.edTop) + ')');
  const lines390 = fb390.eh / parseFloat('24');
  check(fb390.eh >= 270 && fb390.ew >= 330, tag + ' 모바일 #fBody 높이 ' + Math.round(fb390.eh) + 'px · 폭 ' + Math.round(fb390.ew) + 'px (1225-91 최소 280px 유지)');
  await overflow('교제록 폼(툴바 포함)');
  await page.evaluate(() => { try { document.getElementById('fBodyToolbar').scrollIntoView({ block: 'start' }); window.scrollBy(0, -70); } catch (e) {} });
  await sleep(200);
  await shot('fellow_toolbar_1225_92_390.png');

  /* 굵게 — '첫 줄' 선택 → 툴바 B 클릭 */
  check(await selectWord('fBody', '첫 줄', 0), tag + ' 선택: «첫 줄»');
  await page.click('#fBodyToolbar [data-rt="bold"]');
  await sleep(200);
  let st = await editorState('fBody');
  check(st.html.indexOf('<b>첫 줄</b>') >= 0, tag + ' 툴바 B 클릭 → 굵게 <b>첫 줄</b>');
  const fwB = await page.evaluate(() => { const b = document.querySelector('#fBody b'); return b ? getComputedStyle(b).fontWeight : ''; });
  check(Number(fwB) >= 700 || fwB === 'bold', tag + ' 굵게 표시 fontWeight ' + fwB);

  /* 형광펜 — '나눔'(굵게 밖 첫 번째) 선택 → 형광펜 노랑 */
  check(await selectWord('fBody', '나눔', 0), tag + ' 선택: «나눔»');
  await page.click('#fBodyToolbar [data-rt="hilite"][data-val="#fef08a"]');
  await sleep(200);
  st = await editorState('fBody');
  check(st.html.indexOf('background-color') >= 0, tag + ' 툴바 형광펜 → background-color 적용');
  const bgHl = await page.evaluate(() => {
    const ed = document.getElementById('fBody');
    const els = Array.from(ed.querySelectorAll('font, span'));
    for (const e of els) { const bg = getComputedStyle(e).backgroundColor; if (bg && bg !== 'rgba(0, 0, 0, 0)' && bg !== 'transparent') return bg; }
    return '';
  });
  check(bgHl === 'rgb(254, 240, 138)', tag + ' 형광펜 배경색 ' + bgHl);

  /* 글자 색 — '둘째' 선택 → 빨강 */
  check(await selectWord('fBody', '둘째', 0), tag + ' 선택: «둘째»');
  await page.click('#fBodyToolbar [data-rt="color"][data-val="#dc2626"]');
  await sleep(200);
  st = await editorState('fBody');
  check(st.html.indexOf('dc2626') >= 0, tag + ' 툴바 글자색 빨강 → dc2626 적용');
  const colRed = await page.evaluate(() => {
    const ed = document.getElementById('fBody');
    const els = Array.from(ed.querySelectorAll('font, span'));
    for (const e of els) { if (getComputedStyle(e).color === 'rgb(220, 38, 38)') return true; }
    return false;
  });
  check(colRed, tag + ' 글자색 표시 rgb(220, 38, 38)');

  /* 글자 크기 — '둘째' 다시 선택 → 크게 */
  check(await selectWord('fBody', '둘째', 0), tag + ' 선택(재): «둘째»');
  await page.click('#fBodyToolbar [data-rt="size"][data-val="large"]');
  await sleep(200);
  st = await editorState('fBody');
  check(st.html.indexOf('font-size: 1.25em') >= 0, tag + ' 툴바 글자 크기 «크게» → font-size 1.25em');

  /* 이모티콘 — 캐럿 끝 → 🙏 */
  await collapseEnd('fBody');
  await page.click('#fBodyToolbar [data-rt="emoji"][data-val="🙏"]');
  await sleep(200);
  st = await editorState('fBody');
  check(st.text.indexOf('🙏') >= 0, tag + ' 툴바 이모티콘 🙏 삽입');

  /* 체크박스 — 캐럿 끝 → ☐ , 클릭으로 토글 ☐→☑ */
  await collapseEnd('fBody');
  await page.click('#fBodyToolbar [data-rt="check"]');
  await sleep(200);
  st = await editorState('fBody');
  check(st.text.indexOf('☐') >= 0, tag + ' 툴바 ☐ 체크박스 삽입');
  const chkPos = await page.evaluate(() => {
    const ed = document.getElementById('fBody');
    const w = document.createTreeWalker(ed, NodeFilter.SHOW_TEXT); let n;
    while ((n = w.nextNode())) {
      const i = n.nodeValue.indexOf('☐');
      if (i >= 0) {
        const r = document.createRange(); r.setStart(n, i); r.setEnd(n, i + 1);
        const rc = r.getBoundingClientRect();
        if (!rc.width && !rc.height) { const cr = r.cloneRange(); cr.selectNodeContents(ed); cr.setEnd(n, i + 1); const rc2 = cr.getBoundingClientRect(); return { x: rc2.right - 4, y: rc2.bottom - 4 }; }
        return { x: rc.left + rc.width / 2, y: rc.top + rc.height / 2 };
      }
    }
    return null;
  });
  if (chkPos) { await page.mouse.click(chkPos.x, chkPos.y); await sleep(300); }
  st = await editorState('fBody');
  check(st.text.indexOf('☑') >= 0, tag + ' ☐ 글자 클릭 → ☑ 토글');

  /* 구분선 — 캐럿 끝 → — 구분선 */
  await collapseEnd('fBody');
  await page.click('#fBodyToolbar [data-rt="hr"]');
  await sleep(250);
  st = await editorState('fBody');
  check(st.html.indexOf('<hr') >= 0, tag + ' 툴바 구분선 → <hr> 삽입');
  const hrCount = await page.evaluate(() => document.querySelectorAll('#fBody hr').length);
  check(hrCount === 1, tag + ' 편집기 안 구분선 요소 1개');

  /* 실행 취소 / 다시 실행 */
  const htmlBeforeUndo = (await editorState('fBody')).html;
  await page.click('#fBodyToolbar [data-rt="undo"]');
  await sleep(300);
  const htmlAfterUndo = (await editorState('fBody')).html;
  await page.click('#fBodyToolbar [data-rt="redo"]');
  await sleep(300);
  const htmlAfterRedo = (await editorState('fBody')).html;
  check(htmlAfterUndo !== htmlBeforeUndo, tag + ' ↩ 실행 취소 → 편집 내용 되돌림');
  check(htmlAfterRedo === htmlBeforeUndo, tag + ' ↪ 다시 실행 → 되돌린 내용 복구');

  /* 저장 → DB 본문은 서식 HTML */
  const wSave0 = await writesNow();
  await page.click('#fSaveBtn');
  await page.waitForFunction(() => !document.getElementById('fBody'), { timeout: 8000 });
  await sleep(400);
  const savedBody = await page.evaluate(() => window.__getPath('together_fellowship/rec92_v/body'));
  check(typeof savedBody === 'string' && savedBody.indexOf('<b>') >= 0, tag + ' 저장 → rec92_v.body 에 굵게 <b> 포함');
  check(savedBody.indexOf('background-color') >= 0 && savedBody.indexOf('font-size: 1.25em') >= 0 && savedBody.indexOf('dc2626') >= 0, tag + ' 저장 body — 형광펜·글자색·글자크기 서식 HTML');
  check(savedBody.indexOf('<hr') >= 0 && savedBody.indexOf('☑') >= 0 && savedBody.indexOf('🙏') >= 0, tag + ' 저장 body — 구분선 <hr>·☑·🙏 포함');
  check(savedBody.indexOf('script') < 0 && savedBody.indexOf('onerror') < 0 && savedBody.indexOf('onclick') < 0, tag + ' 저장 body — 위험 태그·속성 0');
  check(await writesNow() > wSave0, tag + ' 저장 시 DB 쓰기 발생(교제록 패치)');

  /* ---------- 2) 펼침 카드에 서식 그대로 + 공유는 평문 ---------- */
  await page.evaluate(() => { TG.fellowship.setType('visit'); });
  await wait(() => !!document.querySelector('.fcard[data-id="rec92_v"] .fcard-sum'), 6000);
  await page.click('.fcard[data-id="rec92_v"] .fcard-sum');
  await wait(() => { const c = document.querySelector('.fcard[data-id="rec92_v"]'); return c && c.classList.contains('open') && !!c.querySelector('.fcard-body'); }, 5000);
  await sleep(350);
  const cardInfo = await page.evaluate(() => {
    const c = document.querySelector('.fcard[data-id="rec92_v"]');
    const bd = c.querySelector('.fcard-body');
    const bEl = bd.querySelector('b');
    let hlBg = '';
    for (const e of Array.from(bd.querySelectorAll('span,font'))) { const bg = getComputedStyle(e).backgroundColor; if (bg && bg !== 'rgba(0, 0, 0, 0)' && bg !== 'transparent') { hlBg = bg; break; } }
    return {
      cls: bd.className, html: bd.innerHTML, ws: getComputedStyle(bd).whiteSpace,
      fw: bEl ? getComputedStyle(bEl).fontWeight : '', hlBg, hr: bd.querySelectorAll('hr').length,
      text: bd.textContent, sw: document.documentElement.scrollWidth, iw: window.innerWidth
    };
  });
  check(cardInfo.cls.indexOf('rt-rich') >= 0 && cardInfo.ws === 'normal', tag + ' 펼침 카드 본문 .fcard-body.rt-rich (white-space normal)');
  check(cardInfo.html.indexOf('<b>') >= 0 && (Number(cardInfo.fw) >= 700 || cardInfo.fw === 'bold'), tag + ' 카드에 굵게 표시 (fontWeight ' + cardInfo.fw + ')');
  check(cardInfo.hlBg === 'rgb(254, 240, 138)', tag + ' 카드에 형광펜 표시 (' + cardInfo.hlBg + ')');
  check(cardInfo.hr >= 1 && cardInfo.text.indexOf('☑') >= 0 && cardInfo.text.indexOf('🙏') >= 0, tag + ' 카드에 구분선·☑·🙏 표시');
  check(cardInfo.sw <= cardInfo.iw + 1, tag + ' 리치 카드 펼침 가로 넘침 없음 (' + cardInfo.sw + ' ≤ ' + cardInfo.iw + ')');
  await page.evaluate(() => { try { document.querySelector('.fcard[data-id="rec92_v"]').scrollIntoView({ block: 'center' }); } catch (e) {} });
  await sleep(250);
  await shot('fellow_rich_card_1225_92_390.png');

  /* 사전 저장된 리치 교제록(rec92_vr) 카드도 서식 표시 */
  await page.evaluate(() => { TG.fellowship.open = {}; TG.fellowship.setType('visit'); });
  await wait(() => !!document.querySelector('.fcard[data-id="rec92_vr"] .fcard-sum'), 5000);
  await page.click('.fcard[data-id="rec92_vr"] .fcard-sum');
  await wait(() => { const c = document.querySelector('.fcard[data-id="rec92_vr"]'); return c && c.classList.contains('open') && !!c.querySelector('.fcard-body'); }, 4000);
  await sleep(200);
  const vrInfo = await page.evaluate(() => { const c = document.querySelector('.fcard[data-id="rec92_vr"]'); const bd = c.querySelector('.fcard-body'); return { cls: bd.className, html: bd.innerHTML, text: bd.textContent }; });
  check(vrInfo.cls.indexOf('rt-rich') >= 0 && vrInfo.html.indexOf('<b>굵은 제목</b>') >= 0 && vrInfo.text.indexOf('☐ 기도제목') >= 0, tag + ' 저장된 리치 교제록(rec92_vr) 카드 — 굵게·☐ 표시');

  /* 공유 문구 — HTML 태그 없이 깔끔한 평문 */
  await page.evaluate(() => {
    window.__copied = null;
    Object.defineProperty(navigator, 'share', { configurable: true, value: undefined });
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: async (t) => { window.__copied = t; } } });
  });
  await clearToasts();
  const wShare0 = await writesNow();
  await page.evaluate(() => { const b = document.getElementById('fShare_rec92_v'); b.scrollIntoView({ block: 'center' }); b.click(); });
  await wait(() => !!window.__copied, 5000);
  const shared = await page.evaluate(() => window.__copied);
  check(shared.indexOf('<') < 0 && shared.indexOf('&lt;') < 0 && shared.indexOf('&gt;') < 0, tag + ' 공유 문구 — HTML 태그 0 (평문)');
  check(shared.indexOf('첫 줄 나눔') >= 0 && shared.indexOf('둘째 줄') >= 0 && shared.indexOf('🙏') >= 0, tag + ' 공유 문구 — 본문 글자·이모티콘 유지');
  check(shared.indexOf('────────') >= 0 && shared.indexOf('☑') >= 0, tag + ' 공유 문구 — 구분선 ──────── · 체크박스 ☑');
  check(shared.indexOf('?tab=fellowship&subtab=visit&fellow=rec92_v') >= 0, tag + ' 공유 문구 — 딥링크 유지');
  check(await writesNow() === wShare0, tag + ' 공유 클릭 DB 쓰기 0건');

  /* ---------- 3) 임원교제 평문 기록 — 열고 그대로 저장해도 평문 그대로 ---------- */
  await page.evaluate(() => { TG.fellowship.openForm('officer', 'rec92_o'); });
  await wait(() => !!document.getElementById('fBody'), 6000);
  await sleep(300);
  const offState = await editorState('fBody');
  check(offState.html === '임원 모임 나눔 본문<br>둘째 줄', tag + ' 평문 임원교제록 → 편집기 줄바꿈 그대로(태그 0)');
  await page.click('#fSaveBtn');
  await page.waitForFunction(() => !document.getElementById('fBody'), { timeout: 8000 });
  await sleep(400);
  const savedOff = await page.evaluate(() => window.__getPath('together_fellowship/rec92_o/body'));
  check(savedOff === '임원 모임 나눔 본문\n둘째 줄', tag + ' 평문 교제록 수정 저장 — body 평문 그대로(태그·손실 0)');

  /* 목록 버튼(• / 1.) — 깨끗한 한 줄에서 실제 execCommand 동작 확인 (저장 안 함) */
  await page.evaluate(() => { TG.fellowship.openForm('officer', 'rec92_o'); });
  await wait(() => !!document.getElementById('fBody'), 6000); await sleep(250);
  await page.evaluate(() => { const ed = document.getElementById('fBody'); TG.rich.setValue(ed, '항목 하나'); const r = document.createRange(); r.selectNodeContents(ed); const s = getSelection(); s.removeAllRanges(); s.addRange(r); });
  await page.click('#fBodyToolbar [data-rt="ul"]');
  await sleep(250);
  let ulHtml = (await editorState('fBody')).html;
  check(ulHtml.indexOf('<ul>') >= 0 && ulHtml.indexOf('<li>') >= 0, tag + ' 툴바 • 글머리 기호 → <ul><li>');
  await page.evaluate(() => { const ed = document.getElementById('fBody'); TG.rich.setValue(ed, '첫째'); const r = document.createRange(); r.selectNodeContents(ed); const s = getSelection(); s.removeAllRanges(); s.addRange(r); });
  await page.click('#fBodyToolbar [data-rt="ol"]');
  await sleep(250);
  let olHtml = (await editorState('fBody')).html;
  check(olHtml.indexOf('<ol>') >= 0 && olHtml.indexOf('<li>') >= 0, tag + ' 툴바 1. 번호 목록 → <ol><li>');
  await page.evaluate(() => TG.closeModal());
  await wait(() => !document.getElementById('fBody'), 4000);
  await sleep(200);

  /* ---------- 4) 부서교제록 포스터 #fpContent — 툴바 + 리치 미리보기 + 저장 ---------- */
  await page.evaluate(() => { TG.fellowship.setType('dept'); });
  await sleep(200);
  await page.evaluate(() => { TG.fellowship.startEdit('dept', 'rec92_db'); });
  await wait(() => !!document.getElementById('fpContent') && !!document.getElementById('fpContentToolbar'), 8000);
  await sleep(500);
  const fp390 = await page.evaluate(() => {
    const ed = document.getElementById('fpContent'), tb = document.getElementById('fpContentToolbar');
    const re = ed.getBoundingClientRect(), rt = tb.getBoundingClientRect();
    const pv = document.getElementById('fpPContentText');
    return {
      tag: ed.tagName, ce: ed.getAttribute('contenteditable'), cls: ed.className, html: ed.innerHTML, text: ed.textContent,
      eh: re.height, ew: re.width, tbBottom: rt.bottom, edTop: re.top,
      total: tb.querySelectorAll('button[data-rt]').length,
      pvHtml: pv ? pv.innerHTML : '', pvCls: pv ? pv.className : '', pvHidden: pv ? pv.parentNode.hidden : null,
      sw: document.documentElement.scrollWidth, iw: window.innerWidth
    };
  });
  check(fp390.tag === 'DIV' && fp390.ce === 'true' && fp390.cls.indexOf('rt-editor') >= 0, tag + ' #fpContent — contenteditable 리치 편집기');
  check(fp390.total === 38 && fp390.tbBottom <= fp390.edTop + 2, tag + ' #fpContentToolbar 38버튼 · 편집기 바로 위');
  check(fp390.html.indexOf('<b>활활 나눔</b>') >= 0 && fp390.html.indexOf('<ul>') >= 0 && fp390.text.indexOf('☐ 기도제목') >= 0, tag + ' 저장된 리치 부서교제록 → 편집기에 서식 유지');
  check(fp390.eh >= 270 && fp390.ew >= 300, tag + ' 모바일 #fpContent 높이 ' + Math.round(fp390.eh) + 'px (최소 280px 유지)');
  check(fp390.pvCls.indexOf('rt-rich') >= 0 && fp390.pvHtml.indexOf('<b>활활 나눔</b>') >= 0 && fp390.pvHtml.indexOf('<ul>') >= 0 && fp390.pvHidden === false, tag + ' 포스터 미리보기 — 리치 서식(굵게·목록) 그대로 표시');
  await overflow('부서교제록 포스터(툴바 포함)');
  await page.evaluate(() => { try { document.getElementById('fpContentToolbar').scrollIntoView({ block: 'start' }); window.scrollBy(0, -70); } catch (e) {} });
  await sleep(200);
  await shot('fellow_poster_toolbar_1225_92_390.png');

  /* 미리보기 실시간 — 편집기에서 '형광' 선택 → 하늘색 형광펜 → 미리보기 즉시 반영 */
  check(await selectWord('fpContent', '형광', 0), tag + ' 선택: «형광»');
  await page.click('#fpContentToolbar [data-rt="hilite"][data-val="#bae6fd"]');
  await sleep(300);
  const pvAfter = await page.evaluate(() => ({ ed: document.getElementById('fpContent').innerHTML, pv: document.getElementById('fpPContentText').innerHTML }));
  const hlSky = (h) => h.indexOf('#bae6fd') >= 0 || h.indexOf('rgb(186, 230, 253)') >= 0;
  check(hlSky(pvAfter.ed) && hlSky(pvAfter.pv), tag + ' 포스터 미리보기 실시간 갱신 — 하늘색 형광펜');

  /* 저장 → body 서식 HTML · 연결 일정 교제 내용은 태그 없는 평문 */
  await page.click('#fpDbSave');
  await page.waitForFunction(() => !document.querySelector('.fp-ov'), { timeout: 10000 });
  await sleep(500);
  const savedD = await page.evaluate(() => ({ body: window.__getPath('together_fellowship/rec92_db/body'), note: window.__getPath('together_events/ev92_db/fellowshipNote') }));
  check(typeof savedD.body === 'string' && savedD.body.indexOf('<b>') >= 0 && hlSky(savedD.body) && savedD.body.indexOf('<ul>') >= 0, tag + ' 포스터 저장 → body 에 서식 HTML(굵게·형광펜·목록)');
  check(savedD.body.indexOf('script') < 0 && savedD.body.indexOf('onerror') < 0, tag + ' 포스터 저장 body — 위험 태그 0');
  check(typeof savedD.note === 'string' && savedD.note.indexOf('<') < 0 && savedD.note.indexOf('• 첫째 나눔') >= 0 && savedD.note.indexOf('☐ 기도제목') >= 0, tag + ' 일정 「교제 내용」 동기화 — 태그 없는 평문(«• 첫째 나눔» · ☐)');
  await page.evaluate(() => { TG.fellowship.open = {}; TG.fellowship.setType('dept'); });
  await wait(() => !!document.querySelector('.fcard[data-id="rec92_db"] .fcard-sum'), 6000);
  await page.click('.fcard[data-id="rec92_db"] .fcard-sum');
  await wait(() => { const c = document.querySelector('.fcard[data-id="rec92_db"]'); return c && c.classList.contains('open'); }, 5000);
  await sleep(350);
  const dCard = await page.evaluate(() => {
    const c = document.querySelector('.fcard[data-id="rec92_db"]');
    const bd = c.querySelector('.fp-bd');
    return { hasBd: !!bd, cls: bd ? bd.className : '', html: bd ? bd.innerHTML : '', sw: document.documentElement.scrollWidth, iw: window.innerWidth };
  });
  check(dCard.hasBd && dCard.cls.indexOf('rt-rich') >= 0 && dCard.html.indexOf('<b>') >= 0 && dCard.html.indexOf('<ul>') >= 0 && hlSky(dCard.html), tag + ' 부서교제록 카드 포스터 — 리치 서식 그대로 표시');
  check(dCard.sw <= dCard.iw + 1, tag + ' 부서교제록 카드(리치 포스터) 가로 넘침 없음');

  /* 평문 부서교제록(rec92_d) — 편집기에 옛 자동 헤더 줄 없이 본문만 */
  await page.evaluate(() => { TG.fellowship.startEdit('dept', 'rec92_d'); });
  await wait(() => !!document.getElementById('fpContent'), 8000);
  await sleep(450);
  const fpPlain = await page.evaluate(() => ({ text: document.getElementById('fpContent').textContent, html: document.getElementById('fpContent').innerHTML, pv: document.getElementById('fpPContentText').innerHTML, pvCls: document.getElementById('fpPContentText').className }));
  check(fpPlain.text.indexOf('올 한 해 감사한 일을 나눴어요.') >= 0 && fpPlain.text.indexOf('기도제목: 건강과 학업') >= 0 && fpPlain.text.indexOf('2026년 12월 27일') < 0, tag + ' 평문 부서교제록 — 편집기에 본문만(옛 자동 헤더 줄 제거)');
  check(fpPlain.html.indexOf('<b>') < 0 && fpPlain.html.indexOf('span') < 0 && fpPlain.pvCls.indexOf('rt-rich') < 0, tag + ' 평문 부서교제록 — 서식 태그 0 · 미리보기 평문 그대로');
  await page.evaluate(() => { const b = document.getElementById('fpClose'); if (b) b.click(); });
  await wait(() => !document.getElementById('fpContent'), 5000);
  await sleep(250);

  /* ---------- 5) 360×640 — 좁은 화면 가로 넘침 0 · 툴바 가로 스크롤 ---------- */
  await page.setViewport({ width: 360, height: 640, deviceScaleFactor: 2 });
  await sleep(250);
  await page.evaluate(() => { TG.fellowship.openForm('visit', 'rec92_v'); });
  await wait(() => !!document.getElementById('fBody') && !!document.getElementById('fBodyToolbar'), 6000);
  await sleep(350);
  const fb360 = await page.evaluate(() => {
    const ed = document.getElementById('fBody'), tb = document.getElementById('fBodyToolbar');
    const rows = Array.from(tb.querySelectorAll('.rt-row')).map((r) => ({ sw: r.scrollWidth, cw: r.clientWidth }));
    return { h: ed.getBoundingClientRect().height, w: ed.getBoundingClientRect().width, tbW: tb.getBoundingClientRect().width, rows, sw: document.documentElement.scrollWidth, iw: window.innerWidth, bw: document.body.scrollWidth };
  });
  check(fb360.h >= 270 && fb360.w >= 300, '360 #fBody 높이 ' + Math.round(fb360.h) + 'px · 폭 ' + Math.round(fb360.w) + 'px');
  check(fb360.sw <= fb360.iw + 1 && fb360.bw <= fb360.iw + 1, '360 교제록 폼(툴바) 가로 넘침 없음 (' + fb360.sw + ' ≤ ' + fb360.iw + ')');
  check(fb360.tbW <= fb360.iw - 10 && fb360.rows.some((r) => r.sw > r.cw), '360 툴바는 칸 안에서 가로 스크롤(페이지 넘침 0 · rows ' + JSON.stringify(fb360.rows) + ')');
  await page.evaluate(() => TG.closeModal());
  await wait(() => !document.getElementById('fBody'), 4000);
  await sleep(200);
  await page.evaluate(() => { TG.fellowship.startEdit('dept', 'rec92_db'); });
  await wait(() => !!document.getElementById('fpContent'), 8000);
  await sleep(450);
  const fp360 = await page.evaluate(() => ({ h: document.getElementById('fpContent').getBoundingClientRect().height, sw: document.documentElement.scrollWidth, iw: window.innerWidth, bw: document.body.scrollWidth }));
  check(fp360.h >= 270 && fp360.sw <= fp360.iw + 1 && fp360.bw <= fp360.iw + 1, '360 부서교제록 포스터 — 편집기 ' + Math.round(fp360.h) + 'px · 가로 넘침 없음 (' + fp360.sw + ' ≤ ' + fp360.iw + ')');
  await page.evaluate(() => { const b = document.getElementById('fpClose'); if (b) b.click(); });
  await wait(() => !document.getElementById('fpContent'), 5000);
  await sleep(250);

  /* ---------- 6) 1280×800 PC — 폼·포스터 넓게 · 본문 380px · 툴바 한 줄 ---------- */
  await page.setViewport({ width: 1280, height: 800, deviceScaleFactor: 1 });
  await sleep(300);
  await page.evaluate(() => { TG.fellowship.openForm('visit', 'rec92_v'); });
  await wait(() => !!document.getElementById('fBody') && !!document.getElementById('fBodyToolbar'), 6000);
  await sleep(400);
  const fbPC = await page.evaluate(() => {
    const ed = document.getElementById('fBody'), tb = document.getElementById('fBodyToolbar');
    const mb = document.getElementById('fFormModal').getBoundingClientRect();
    const rows = Array.from(tb.querySelectorAll('.rt-row')).map((r) => ({ sw: r.scrollWidth, cw: r.clientWidth }));
    return { h: ed.getBoundingClientRect().height, w: ed.getBoundingClientRect().width, mw: mb.width, minH: getComputedStyle(ed).minHeight, fs: getComputedStyle(ed).fontSize, rows, sw: document.documentElement.scrollWidth, iw: window.innerWidth };
  });
  check(fbPC.mw >= 860, '1280 PC 교제록 폼 모달 폭 ' + Math.round(fbPC.mw) + 'px (≥860)');
  check(fbPC.h >= 360 && fbPC.w >= 700, '1280 PC #fBody 높이 ' + Math.round(fbPC.h) + 'px · 폭 ' + Math.round(fbPC.w) + 'px (최소 380px · min-height ' + fbPC.minH + ')');
  check(fbPC.sw <= fbPC.iw + 1, '1280 PC 교제록 폼(툴바) 가로 넘침 없음 (' + fbPC.sw + ' ≤ ' + fbPC.iw + ')');
  check(fbPC.rows.every((r) => r.sw <= r.cw + 1), '1280 PC 툴바 2줄 모두 가로 스크롤 없이 한 줄에 표시');
  await page.evaluate(() => { try { document.getElementById('fBodyToolbar').scrollIntoView({ block: 'start' }); window.scrollBy(0, -40); } catch (e) {} });
  await sleep(250);
  await shot('fellow_toolbar_pc_1225_92_1280.png');
  await page.evaluate(() => TG.closeModal());
  await wait(() => !document.getElementById('fBody'), 4000);
  await sleep(250);

  await page.evaluate(() => { TG.fellowship.startEdit('dept', 'rec92_db'); });
  await wait(() => !!document.getElementById('fpContent') && !!document.getElementById('fpContentToolbar'), 8000);
  await sleep(500);
  const fpPC = await page.evaluate(() => {
    const ed = document.getElementById('fpContent'), tb = document.getElementById('fpContentToolbar');
    const rp = document.querySelector('.fp-panel').getBoundingClientRect();
    const pv = document.getElementById('fpPContentText');
    return { h: ed.getBoundingClientRect().height, w: ed.getBoundingClientRect().width, pw: rp.width, pv: pv ? pv.innerHTML : '', tbH: tb.getBoundingClientRect().height, sw: document.documentElement.scrollWidth, iw: window.innerWidth };
  });
  check(fpPC.pw >= 1200, '1280 PC 포스터 패널 ' + Math.round(fpPC.pw) + 'px (≥1200)');
  check(fpPC.h >= 360 && fpPC.w >= 540, '1280 PC #fpContent 높이 ' + Math.round(fpPC.h) + 'px · 폭 ' + Math.round(fpPC.w) + 'px');
  check(fpPC.sw <= fpPC.iw + 1 && fpPC.pv.indexOf('<b>') >= 0, '1280 PC 포스터 가로 넘침 없음 · 미리보기 리치 표시');
  await page.evaluate(() => { try { document.getElementById('fpContentToolbar').scrollIntoView({ block: 'start' }); window.scrollBy(0, -40); } catch (e) {} });
  await sleep(250);
  await shot('fellow_poster_pc_1225_92_1280.png');
  await page.evaluate(() => { const b = document.getElementById('fpClose'); if (b) b.click(); });
  await wait(() => !document.getElementById('fpContent'), 5000);
  await page.setViewport({ width: w, height: h, deviceScaleFactor: 2 });
  await sleep(300);

  /* ---------- 7) 출석 잠금 배너(미래 날짜) 한 줄 정렬 ---------- */
  await page.evaluate(() => { TG.today = () => '2026-12-30'; TG.app.go('meeting'); TG.attendance.setView('check'); });
  await page.waitForSelector('#attMainList .att-row', { timeout: 6000 });
  await sleep(250);
  await page.evaluate(() => { TG.attendance.setCheckDate('2026-12-31'); });
  await sleep(350);
  const banner = await page.evaluate(() => {
    const b = document.getElementById('attLockBanner');
    if (!b) return null;
    const tx = b.querySelector('.att-lock-tx');
    const cs = getComputedStyle(b);
    const r = b.getBoundingClientRect();
    const lines = tx ? Math.round(tx.getBoundingClientRect().height / parseFloat(cs.lineHeight || '18')) : 0;
    return { children: b.children.length, tx: !!tx, text: b.textContent, jc: cs.justifyContent, h: r.height, lines, sw: document.documentElement.scrollWidth, iw: window.innerWidth };
  });
  check(!!banner && banner.tx && banner.children === 1, '390 미래 날짜 잠금 배너 — 문장이 span.att-lock-tx 하나로 묶임');
  check(!!banner && (banner.jc === 'flex-start' || banner.jc === 'flow-start' || banner.jc === 'start') && banner.text.indexOf('아직 오지 않은 날짜입니다') >= 0 && banner.text.indexOf('2026-12-31') >= 0, '390 잠금 배너 justify-content flex-start · 문장 한 흐름 (jc ' + (banner && banner.jc) + ')');
  check(!!banner && banner.lines <= 2 && banner.h <= 70, '390 잠금 배너 높이 ' + Math.round(banner ? banner.h : 0) + 'px · ' + (banner ? banner.lines : 0) + '줄 (좌우로 벌어지지 않음)');
  await overflow('출석체크(미래 날짜 잠금 배너)');
  await page.evaluate(() => { try { window.scrollTo(0, 0); } catch (e) {} });
  await shot('att_lock_future_1225_92_390.png');

  /* ---------- 8) 콘솔 에러 0 · 실제 Firebase 요청 0 ---------- */
  check(errs.length === 0, tag + ' 콘솔 에러 0 (' + errs.join(' | ') + ')');
  results.errors.push(...errs.map((e) => tag + ': ' + e));
  check(results.realFb.length === 0, tag + ' 실제 Firebase 요청 0건 (' + results.realFb.length + ')');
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
  console.log('\n=== 1225-92 교제록 본문 리치 텍스트 툴바 브라우저 검증: ' + passed + ' 통과, ' + failed + ' 실패 · 콘솔에러 ' + results.errors.length + ' · 실제 Firebase 요청 ' + results.realFb.length + ' · 스크린샷 ' + results.shots.length + '장 ===');
  process.exit(failed || results.errors.length || results.realFb.length ? 1 : 0);
})().catch((e) => { console.error('브라우저 테스트 예외:', e); fs.writeFileSync(REPORT, JSON.stringify(Object.assign({ error: String((e && e.stack) || e) }, results), null, 2)); process.exit(1); });
