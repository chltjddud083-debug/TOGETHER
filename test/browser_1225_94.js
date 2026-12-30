// 1225-94 브라우저 검증 — 동행부(TOGETHER): 심방일정 부서원 체크 연동
//  viewport: 390×844 (모바일) · 360×640 (좁은 모바일) — 로컬 mock DB만 사용(실제 Firebase 요청 0)
//  ① 일정 추가 → 머리말 「부서심방」 → 부서원 체크 영역 표시 → 손탁안b·박은혜s 체크 → 추가 내용/제목에 (손탁안b, 박은혜s) 반영 → 저장
//  ② 자동 생성된 심방교제록 → 「심방 대상자」에 체크 부서원 자동 체크 · 제목·날짜 연결
//  ③ 출석부 부서원 현황 → 체크한 부서원 ❤️ 1회 배지(일정+연결 교제록 중복 카운트 0) · 기존 심방일정(제목만)도 1회
//  ④ 콘솔 에러 0 · 실제 firebase 요청 0 · 가로 넘침 0
//  스크린샷: visit_event_form_1225_94_390.png · visit_event_member_count_1225_94_390.png
// usage: node test/browser_1225_94.js
const fs = require('fs');
const path = require('path');
const http = require('http');
const puppeteer = require('/workspace/uilab/node_modules/puppeteer');

const ROOT = path.join(__dirname, '..');
const OUT = path.join(__dirname, 'shots');
const REPORT = path.join(__dirname, 'visit_event_link_1225_94_report.json');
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
  m94_a: { name: '최성영', gender: 'b', role: '부서장', active: true, longAbsent: false, order: 1, district: '32구역', phone: '010-1111-0001', birth: '1996-03-04', note: '', duesType: 'worker' },
  m94_b: { name: '손탁안', gender: 'b', role: '형제차장', active: true, longAbsent: false, order: 2, district: '32구역', phone: '010-1111-0002', birth: '', note: '', duesType: 'worker' },
  m94_c: { name: '박은혜', gender: 's', role: '자매총무', active: true, longAbsent: false, order: 3, district: '12구역', phone: '010-1111-0003', birth: '', note: '', duesType: 'worker' },
  m94_d: { name: '김자매', gender: 's', role: '', active: true, longAbsent: false, order: 4, district: '12구역', phone: '010-1111-0004', birth: '', note: '', duesType: 'worker' }
};

const results = { checks: [], errors: [], shots: [], realFb: [] };
function check(ok, msg) { results.checks.push({ ok: !!ok, msg }); console.log('  ' + (ok ? '✓' : '✗') + ' ' + msg); }

async function runViewport(browser, base, w, h, tag) {
  const page = await browser.newPage();
  const errs = [];
  page.on('console', (m) => { if (m.type() === 'error') errs.push('console: ' + m.text().slice(0, 300)); });
  page.on('pageerror', (e) => errs.push('pageerror: ' + String((e && e.message) || e).slice(0, 300)));
  await page.setViewport({ width: w, height: h, deviceScaleFactor: 2 });
  await page.evaluateOnNewDocument(() => { try { localStorage.removeItem('__tg_mock_db'); } catch (e) {} });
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
  const overflow = async (label) => {
    const r = await page.evaluate(() => ({ sw: document.documentElement.scrollWidth, iw: window.innerWidth, bw: document.body.scrollWidth }));
    check(r.sw <= r.iw + 1 && r.bw <= r.iw + 1, tag + ' ' + label + ' 가로 넘침 없음 (' + r.sw + ' ≤ ' + r.iw + ')');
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

  console.log('\n=== ' + tag + 'px (' + w + '×' + h + ') ===');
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
  check(ver === '1225-94', tag + ' 앱 버전 1225-94 (' + ver + ')');
  await page.evaluate(async (mSeed) => {
    window.__db.together_members = mSeed;
    window.__db.together_attendance = {};
    window.__db.together_fellowship = {};
    window.__db.together_events = {
      _types: [{ id: 'church', name: '교회', color: '#2563eb', bg: '#dbeafe' }, { id: 'together', name: '동행부', color: '#7c3aed', bg: '#ede9fe' }],
      ev94_legacy: { title: '부서심방 (김자매s)', typeId: 'together', start: '2026-12-20', end: '', time: '', place: '', note: '', checklist: [], fellowshipKind: 'visit', author: '최성영', authorKey: TG.auth.me().key, createdAt: 1 }
    };
    window.__saveMock();
    await TG.db.load();
    TG.today = () => '2026-12-27';
    TG.ui.tab = 'fellowship'; TG.ui.fellowshipType = 'events'; TG.app.render();
  }, membersSeed);
  await sleep(300);

  /* ---------- 1) 일정 추가 — 머리말 「부서심방」 → 부서원 체크 → 제목 괄호(b/s) ---------- */
  await page.evaluate(() => { TG.events.openForm(); });
  await page.waitForSelector('#evFormModal', { visible: true, timeout: 6000 });
  await sleep(250);
  const before = await page.evaluate(() => ({
    wrap: document.getElementById('evVisitWrap').style.display,
    chips: document.querySelectorAll('#evVisitBox .ev-visit-chip').length
  }));
  check(before.wrap === 'none', tag + ' 머리말 「없음」 — 심방 부서원 체크 영역 숨김');
  await page.evaluate(() => { document.querySelector('#evPrefixSeg .seg-btn[data-pkind="visit"]').click(); });
  await sleep(300);
  const form1 = await page.evaluate(() => ({
    wrapShown: document.getElementById('evVisitWrap').style.display !== 'none',
    chips: Array.from(document.querySelectorAll('#evVisitBox .ev-visit-chip')).map((b) => b.textContent.trim()),
    hint: document.getElementById('evTitleHint').textContent,
    ph: document.getElementById('evTitle').getAttribute('placeholder')
  }));
  check(form1.wrapShown, tag + ' 머리말 「부서심방」 선택 → 부서원 체크 영역 표시');
  check(form1.chips.join(',') === '최성영b,손탁안b,박은혜s,김자매s', tag + ' 부서원 칩 — b/s 표시명 4명 (' + form1.chips.join(',') + ')');
  check(form1.hint.indexOf('추가 내용') >= 0 && form1.ph.indexOf('추가 내용') >= 0, tag + ' 제목 칸이 「추가 내용」 안내로 바뀜');
  await overflow('일정 추가 폼(부서심방)');
  /* 체크: 박은혜s → 손탁안b */
  await page.evaluate(() => { document.querySelector('#evVisitBox .ev-visit-chip[data-vmid="m94_c"]').click(); });
  await sleep(200);
  let titleVal = await page.evaluate(() => document.getElementById('evTitle').value);
  check(titleVal === '박은혜s', tag + ' 박은혜 체크 → 추가 내용 「박은혜s」 (' + titleVal + ')');
  await page.evaluate(() => { document.querySelector('#evVisitBox .ev-visit-chip[data-vmid="m94_b"]').click(); });
  await sleep(250);
  const form2 = await page.evaluate(() => ({
    val: document.getElementById('evTitle').value,
    prev: (document.getElementById('evPrefixPreview').textContent || '').replace(/\s+/g, ' ').trim(),
    on: Array.from(document.querySelectorAll('#evVisitBox .ev-visit-chip.on')).map((b) => b.textContent.replace('✓', '').trim())
  }));
  check(form2.val === '손탁안b, 박은혜s', tag + ' 손탁안 체크 → 「손탁안b, 박은혜s」 (' + form2.val + ')');
  check(form2.prev === '저장 제목: 부서심방 (손탁안b, 박은혜s)', tag + ' 저장 제목 미리보기 — 부서심방 (손탁안b, 박은혜s)');
  check(form2.on.join(',') === '손탁안b,박은혜s', tag + ' 체크된 칩 2명');
  await clearToasts();
  if (tag === '390') await shot('visit_event_form_1225_94_390.png');
  /* 저장 */
  await setVal('#evStart', '2027-01-05');
  await page.evaluate(() => { document.getElementById('evFormSaveBtn').click(); });
  await wait(() => !document.getElementById('evFormModal'), 8000);
  await sleep(400);
  const saved = await page.evaluate(() => {
    const evs = TG.data.together_events || {};
    const hit = Object.entries(evs).find(([k, v]) => k.charAt(0) !== '_' && v && v.start === '2027-01-05');
    if (!hit) return null;
    const rec = (TG.data.together_fellowship || {})[hit[1].fellowshipId] || null;
    return {
      id: hit[0], title: hit[1].title, kind: hit[1].fellowshipKind, ids: hit[1].visitMemberIds || [], fid: hit[1].fellowshipId || '',
      recType: rec ? rec.type : '', people: rec ? rec.people : null, recEventId: rec ? rec.eventId : '', recTitle: rec ? rec.title : ''
    };
  });
  results['saved_' + tag] = saved;
  check(!!saved, tag + ' 심방일정 저장됨');
  check(!!saved && saved.title === '부서심방 (손탁안b, 박은혜s)', tag + ' 저장 제목 = 부서심방 (손탁안b, 박은혜s) (' + (saved && saved.title) + ')');
  check(!!saved && saved.kind === 'visit' && JSON.stringify(saved.ids) === JSON.stringify(['m94_b', 'm94_c']), tag + ' fellowshipKind=visit · visitMemberIds=[손탁안, 박은혜]');
  check(!!saved && !!saved.fid && saved.recType === 'visit' && saved.recEventId === saved.id, tag + ' 자동 생성 심방교제록 연결(eventId·fellowshipId)');
  check(!!saved && JSON.stringify(saved.people) === JSON.stringify(['손탁안b', '박은혜s']), tag + ' 자동 심방교제록 「심방 대상자」 = 손탁안b, 박은혜s (' + JSON.stringify(saved && saved.people) + ')');

  /* ---------- 2) 심방교제록 폼 — 심방 대상자 자동 체크 ---------- */
  await page.evaluate((fid) => { TG.fellowship.openForm('visit', fid); }, saved.fid);
  await page.waitForSelector('#fFormModal', { visible: true, timeout: 6000 });
  await sleep(350);
  const recForm = await page.evaluate(() => ({
    on: Array.from(document.querySelectorAll('#fPeopleBox .person-toggle.on')).map((b) => b.textContent.replace('✓', '').trim()),
    title: document.getElementById('fTitle').value,
    date: document.getElementById('fDate').value
  }));
  results['recform_' + tag] = recForm;
  check(recForm.on.join(',') === '손탁안b,박은혜s', tag + ' 심방교제록 「심방 대상자」 자동 체크 — 손탁안b·박은혜s (' + recForm.on.join(',') + ')');
  check(recForm.title === '부서심방 (손탁안b, 박은혜s)' && recForm.date === '2027-01-05', tag + ' 심방교제록 제목·날짜 일정과 동일');
  await overflow('심방교제록 폼');
  await page.evaluate(() => { TG.closeModal(); }); await sleep(250);

  /* ---------- 3) 출석부 부서원 현황 — 심방 횟수 자동 반영 · 중복 카운트 0 ---------- */
  await page.evaluate(() => { TG.ui.tab = 'meeting'; TG.attendance.setView('check'); TG.attendance.setCheckDate('2026-12-27'); });
  await page.waitForSelector('#attMainList .att-row', { timeout: 6000 });
  await sleep(350);
  const visitRows = await page.evaluate(() => {
    const out = {};
    Array.from(document.querySelectorAll('#attMainList .att-row')).forEach((r) => {
      const mid = r.getAttribute('data-mid');
      const b = r.querySelector('.att-visit');
      out[mid] = b ? b.textContent.trim() : '';
    });
    return out;
  });
  results['visitrows_' + tag] = visitRows;
  check(visitRows.m94_b === '❤️ 1회' && visitRows.m94_c === '❤️ 1회', tag + ' 부서원 현황 — 손탁안b·박은혜s ❤️ 1회 (일정+교제록 중복 0) (' + JSON.stringify(visitRows) + ')');
  check(!visitRows.m94_a, tag + ' 체크 안 된 최성영b — 심방 배지 없음');
  check(visitRows.m94_d === '❤️ 1회', tag + ' 기존 심방일정(제목만, visitMemberIds 없음) 김자매s — ❤️ 1회');
  await overflow('출석부 부서원 현황');
  if (tag === '390') await shot('visit_event_member_count_1225_94_390.png');

  /* ---------- 4) 심방일정 수정 — 체크 해제하면 교제록 대상자·부서원 현황도 갱신(중복 0) ---------- */
  await page.evaluate(() => { TG.ui.tab = 'fellowship'; TG.ui.fellowshipType = 'events'; TG.app.render(); });
  await sleep(200);
  await page.evaluate((id) => { TG.events.openForm(id); }, saved.id);
  await page.waitForSelector('#evFormModal', { visible: true, timeout: 6000 });
  await sleep(350);
  const edit1 = await page.evaluate(() => ({
    wrapShown: document.getElementById('evVisitWrap').style.display !== 'none',
    val: document.getElementById('evTitle').value,
    on: Array.from(document.querySelectorAll('#evVisitBox .ev-visit-chip.on')).map((b) => b.textContent.replace('✓', '').trim())
  }));
  check(edit1.wrapShown && edit1.val === '손탁안b, 박은혜s' && edit1.on.join(',') === '손탁안b,박은혜s', tag + ' 수정 폼 — 체크 상태·추가 내용 복원');
  await page.evaluate(() => { document.querySelector('#evVisitBox .ev-visit-chip[data-vmid="m94_b"]').click(); });
  await sleep(200);
  const edit2 = await page.evaluate(() => ({ val: document.getElementById('evTitle').value, prev: (document.getElementById('evPrefixPreview').textContent || '').replace(/\s+/g, ' ').trim() }));
  check(edit2.val === '박은혜s' && edit2.prev === '저장 제목: 부서심방 (박은혜s)', tag + ' 손탁안 해제 → 저장 제목 부서심방 (박은혜s)');
  await page.evaluate(() => { document.getElementById('evFormSaveBtn').click(); });
  await wait(() => !document.getElementById('evFormModal'), 8000);
  await sleep(400);
  const afterEdit = await page.evaluate((sid) => {
    const ev = (TG.data.together_events || {})[sid] || {};
    const rec = (TG.data.together_fellowship || {})[ev.fellowshipId] || {};
    return { title: ev.title, ids: ev.visitMemberIds || [], people: rec.people || [] };
  }, saved.id);
  check(afterEdit.title === '부서심방 (박은혜s)' && JSON.stringify(afterEdit.ids) === JSON.stringify(['m94_c']), tag + ' 수정 저장 — 제목·visitMemberIds 갱신');
  check(JSON.stringify(afterEdit.people) === JSON.stringify(['박은혜s']), tag + ' 연결 심방교제록 대상자 동기화 — 손탁안b 빠짐 (' + JSON.stringify(afterEdit.people) + ')');
  await page.evaluate(() => { TG.ui.tab = 'meeting'; TG.attendance.setView('check'); TG.attendance.setCheckDate('2026-12-27'); });
  await page.waitForSelector('#attMainList .att-row', { timeout: 6000 });
  await sleep(300);
  const visitRows2 = await page.evaluate(() => {
    const out = {};
    Array.from(document.querySelectorAll('#attMainList .att-row')).forEach((r) => {
      const b = r.querySelector('.att-visit');
      out[r.getAttribute('data-mid')] = b ? b.textContent.trim() : '';
    });
    return out;
  });
  check(!visitRows2.m94_b && visitRows2.m94_c === '❤️ 1회', tag + ' 수정 후 — 손탁안b 0회 · 박은혜s 1회');
  await clearToasts();

  /* ---------- 5) 콘솔 에러 0 · 실제 Firebase 요청 0 ---------- */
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
    await runViewport(browser, base, 390, 844, '390');
    await runViewport(browser, base, 360, 640, '360');
  } finally {
    await browser.close(); srv.close();
  }
  const passed = results.checks.filter((c) => c.ok).length, failed = results.checks.filter((c) => !c.ok).length;
  results.summary = { passed, failed, total: results.checks.length };
  fs.writeFileSync(REPORT, JSON.stringify(results, null, 2));
  console.log('\n=== 1225-94 심방일정 부서원 체크 연동 브라우저 검증: ' + passed + ' 통과, ' + failed + ' 실패 · 콘솔에러 ' + results.errors.length + ' · 실제 Firebase 요청 ' + results.realFb.length + ' · 스크린샷 ' + results.shots.length + '장 ===');
  process.exit(failed || results.errors.length || results.realFb.length ? 1 : 0);
})().catch((e) => { console.error('브라우저 테스트 예외:', e); fs.writeFileSync(REPORT, JSON.stringify(Object.assign({ error: String((e && e.stack) || e) }, results), null, 2)); process.exit(1); });
