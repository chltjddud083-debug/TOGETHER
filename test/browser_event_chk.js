// 1225-52 브라우저 검증 — 동행부(TOGETHER) 일정 카드(접힌 상태) 요약에 체크리스트 바로 표시
//  viewport: 390×844 · 360×640
//  - 체크리스트 있는 일정 카드: 접힌 요약(.ev-card-sum) 안, 제목 바로 아래에 ✅ 준비 체크리스트 done/total + ☑/☐ 항목(완료 취소선) 표시
//  - 펼치면 요약 체크리스트 숨김(display:none) · 상세의 상호작용 체크리스트만(중복 0)
//  - 체크리스트 없는 카드: 요약 체크리스트 없음
//  - 펼친 상세에서 체크박스 클릭 → 접으면 요약에도 즉시 반영(2/3 · ☑)
//  - 390·360 가로 넘침 0 · 콘솔 에러 0 · 스크린샷 test/shots/ev_card_chk_390.png · ev_card_chk_390_open.png · ev_card_chk_360.png
// usage: node test/browser_event_chk.js
const fs = require('fs');
const path = require('path');
const http = require('http');
const puppeteer = require('/workspace/uilab/node_modules/puppeteer');

const ROOT = path.join(__dirname, '..');
const OUT = path.join(__dirname, 'shots');
const REPORT = path.join(__dirname, 'event_chk_report.json');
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

/* 가짜 Firebase (test/browser.js 와 같은 방식) */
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

/* 체크리스트 있는 일정 2건(진행 중 1/3 · 완료 2/2) + 체크리스트 없는 일정 1건 */
const SEED = {
  together_members: {
    m_d1_01: { id: 'm_d1_01', name: '최성영', gender: 'b', order: 1, role: '부서장', active: true }
  },
  together_events: {
    e_chkA: {
      title: '겨울 수련회 준비', typeId: 'youth', start: '2027-01-09', end: '', time: '18:00', place: '본당',
      note: '차량 8시 출발', author: '최성영', createdAt: 100,
      checklist: [{ text: '차량 준비', done: true }, { text: '식사 준비', done: false }, { text: '기도제목 나누기', done: false }]
    },
    e_noChk: {
      title: '동행부 정기 모임', typeId: 'together', start: '2027-01-10', end: '', time: '19:00', place: '청년부실',
      note: '', author: '최성영', createdAt: 110, checklist: []
    },
    e_chkC: {
      title: '신년 찬양 연습', typeId: 'church', start: '2027-01-12', end: '', time: '20:00', place: '찬양실',
      note: '', author: '최성영', createdAt: 120,
      checklist: [{ text: '악보 복사', done: true }, { text: '반주자 연락', done: true }]
    }
  }
};

const results = { checks: [], errors: [], shots: [], summary: null };
function check(ok, msg) { results.checks.push({ ok: !!ok, msg }); console.log('  ' + (ok ? '✓' : '✗') + ' ' + msg); }

async function runViewport(browser, base, w, h, tag) {
  const page = await browser.newPage();
  const errs = [];
  page.on('console', (m) => { if (m.type() === 'error') errs.push('console: ' + m.text().slice(0, 300)); });
  page.on('pageerror', (e) => errs.push('pageerror: ' + String((e && e.message) || e).slice(0, 300)));
  await page.setViewport({ width: w, height: h, deviceScaleFactor: 2 });
  await page.evaluateOnNewDocument(stubPage, SEED);
  await page.setRequestInterception(true);
  page.on('request', (req) => { const u = req.url(); if (/^http:\/\/127\.0\.0\.1/.test(u) || /^data:/.test(u) || /^blob:/.test(u)) req.continue().catch(() => {}); else req.abort().catch(() => {}); });

  const shot = async (name) => { await sleep(240); const file = path.join(OUT, name); await page.screenshot({ path: file }); results.shots.push(path.relative(ROOT, file)); console.log('  📸 ' + name); };

  console.log('\n=== ' + tag + 'px ===');
  await page.goto(base, { waitUntil: 'domcontentloaded', timeout: 15000 });
  await page.waitForSelector('.gate-card', { timeout: 8000 });
  await page.click('.gate-tab:nth-child(2)'); await sleep(150);
  const fill = (sel, v) => page.$eval(sel, (el, vv) => { const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set; set.call(el, vv); el.dispatchEvent(new Event('input', { bubbles: true })); }, v);
  await fill('#signupId', 'choe'); await fill('#signupName', '최성영'); await fill('#signupPw', '1234'); await fill('#signupPw2', '1234');
  await page.click('#btnSignup');
  await page.waitForSelector('#appShell', { visible: true, timeout: 10000 });
  await page.waitForFunction(() => !document.getElementById('toastRoot').children.length, { timeout: 6000 }).catch(() => {});
  await sleep(250);

  await page.evaluate(() => { TG.app.go('fellowship'); TG.fellowship.setType('events'); });
  await page.waitForSelector('#evSection', { timeout: 6000 });
  await sleep(250);

  /* 1) 접힌 카드 — 요약 체크리스트 바로 표시 */
  const collapsed = await page.evaluate(() => {
    const info = (id) => {
      const c = document.getElementById('ev-card-' + id);
      if (!c) return null;
      const s = c.querySelector('.ev-card-sum-chk');
      const title = c.querySelector('.ev-card-sum .ev-card-title');
      const det = c.querySelector('.ev-card-detail');
      const rs = s ? s.getBoundingClientRect() : null, rc = c.getBoundingClientRect();
      const items = s ? Array.from(s.querySelectorAll('.ev-card-sum-chk-item')) : [];
      const done = items.find((x) => x.classList.contains('done'));
      return {
        collapsed: c.classList.contains('collapsed'), detailHidden: det.hidden,
        has: !!s, display: s ? getComputedStyle(s).display : '',
        visible: !!s && getComputedStyle(s).display !== 'none' && rs.width > 0 && rs.height > 0,
        head: s ? s.querySelector('.ev-card-sum-chk-head').textContent.trim() : '',
        items: items.map((x) => x.textContent.trim()), doneFlags: items.map((x) => x.classList.contains('done')),
        inCard: !!rs && rs.left >= rc.left - 1 && rs.right <= rc.right + 1,
        insideSumMain: !!s && !!s.closest('.ev-card-sum') && !!s.closest('.ev-card-sum-main'),
        afterTitle: !!s && !!title && title.nextElementSibling === s,
        inputs: s ? s.querySelectorAll('input,button,label').length : -1,
        strike: !!done && getComputedStyle(done).textDecorationLine.indexOf('line-through') >= 0,
        sumText: c.querySelector('.ev-card-sum').textContent.replace(/\s+/g, ' ').trim()
      };
    };
    const visHeads = Array.from(document.querySelectorAll('#evList .ev-card-sum-chk-head')).filter((x) => x.getBoundingClientRect().width > 0 && x.getBoundingClientRect().height > 0).length;
    const visDetailHeads = Array.from(document.querySelectorAll('#evList .ev-chk-head')).filter((x) => x.getBoundingClientRect().width > 0 && x.getBoundingClientRect().height > 0).length;
    return { A: info('e_chkA'), B: info('e_noChk'), C: info('e_chkC'), visHeads, visDetailHeads, overflow: document.documentElement.scrollWidth > window.innerWidth + 1, sw: document.documentElement.scrollWidth, iw: window.innerWidth };
  });
  results[tag + '_collapsed'] = collapsed;
  check(!!collapsed.A && collapsed.A.collapsed && collapsed.A.detailHidden && collapsed.A.has && collapsed.A.visible && collapsed.A.head === '✅ 준비 체크리스트 1/3' && JSON.stringify(collapsed.A.items) === JSON.stringify(['☑ 차량 준비', '☐ 식사 준비', '☐ 기도제목 나누기']) && JSON.stringify(collapsed.A.doneFlags) === JSON.stringify([true, false, false]) && collapsed.A.inCard && collapsed.A.insideSumMain && collapsed.A.afterTitle && collapsed.A.inputs === 0 && collapsed.A.strike, tag + ' 접힌 카드 요약에 체크리스트 바로 표시: ✅ 준비 체크리스트 1/3 · ☑ 차량 준비(취소선) · ☐ 식사 준비 · ☐ 기도제목 나누기 · 제목 아래·카드 안·읽기 전용');
  check(!!collapsed.B && collapsed.B.collapsed && collapsed.B.has === false && collapsed.B.sumText.indexOf('준비 체크리스트') < 0, tag + ' 체크리스트 없는 카드(동행부 정기 모임): 요약 체크리스트 미표시');
  check(!!collapsed.C && collapsed.C.collapsed && collapsed.C.visible && collapsed.C.head === '✅ 준비 체크리스트 2/2' && JSON.stringify(collapsed.C.items) === JSON.stringify(['☑ 악보 복사', '☑ 반주자 연락']) && JSON.stringify(collapsed.C.doneFlags) === JSON.stringify([true, true]), tag + ' 완료된 체크리스트 카드: ✅ 2/2 · ☑ 모두(취소선)');
  check(collapsed.A.sumText.indexOf('📅 01/09 (토)') >= 0 && collapsed.A.sumText.indexOf('⏰ 18:00') >= 0 && collapsed.A.sumText.indexOf('청년회') >= 0 && collapsed.A.sumText.indexOf('겨울 수련회 준비') >= 0, tag + ' 기존 카드 요소(종류 배지·날짜·시간·제목) 유지');
  check(collapsed.visHeads === 2 && collapsed.visDetailHeads === 0, tag + ' 접힌 상태: 요약 체크리스트만 보임(2건) · 상세 체크리스트 0건');
  check(!collapsed.overflow, tag + ' 일정 목록 가로 넘침 없음 (' + collapsed.sw + ' ≤ ' + collapsed.iw + ')');

  if (tag === '390') {
    await page.evaluate(() => { document.getElementById('ev-card-e_chkA').scrollIntoView({ block: 'center' }); });
    await sleep(140);
    await shot('ev_card_chk_390.png');
  } else {
    await page.evaluate(() => { document.getElementById('ev-card-e_chkA').scrollIntoView({ block: 'center' }); });
    await sleep(140);
    await shot('ev_card_chk_360.png');
  }

  /* 2) 펼침 — 요약 체크리스트 숨김 · 상세 상호작용 체크리스트만 */
  await page.evaluate(() => { document.querySelector('#ev-card-e_chkA .ev-card-sum').click(); });
  await sleep(220);
  const opened = await page.evaluate(() => {
    const c = document.getElementById('ev-card-e_chkA');
    const s = c.querySelector('.ev-card-sum-chk');
    const rs = s ? s.getBoundingClientRect() : null;
    const boxes = Array.from(c.querySelectorAll('.ev-card-detail .ev-chk-box'));
    const visHeads = Array.from(c.querySelectorAll('.ev-chk-head, .ev-card-sum-chk-head')).filter((x) => x.getBoundingClientRect().width > 0 && x.getBoundingClientRect().height > 0);
    return {
      open: c.classList.contains('open'), detailVisible: !c.querySelector('.ev-card-detail').hidden,
      sumDisplay: s ? getComputedStyle(s).display : '', sumRect: rs ? Math.round(rs.width) + 'x' + Math.round(rs.height) : '',
      boxes: boxes.length, boxesVisible: boxes.every((b) => b.getBoundingClientRect().width > 0 && b.getBoundingClientRect().height > 0),
      visHeads: visHeads.length, visHeadText: visHeads.map((x) => x.textContent.trim()),
      overflow: document.documentElement.scrollWidth > window.innerWidth + 1
    };
  });
  results[tag + '_opened'] = opened;
  check(opened.open && opened.detailVisible && opened.sumDisplay === 'none' && opened.sumRect === '0x0' && opened.boxes === 3 && opened.boxesVisible && opened.visHeads === 1 && opened.visHeadText[0].indexOf('준비 체크리스트') >= 0, tag + ' 펼친 카드: 요약 체크리스트 숨김(display:none) · 상세 체크박스 3개 보임 · 보이는 체크리스트 헤더 1개(중복 0)');
  check(!opened.overflow, tag + ' 펼친 카드 가로 넘침 없음');

  if (tag === '390') {
    await page.evaluate(() => { document.getElementById('ev-card-e_chkA').scrollIntoView({ block: 'center' }); });
    await sleep(140);
    await shot('ev_card_chk_390_open.png');
  }

  /* 3) 펼친 상세에서 체크박스 클릭 → 접으면 요약도 최신 2/3 */
  await page.evaluate(() => { document.getElementById('evChkBox_e_chkA_1').click(); });
  await page.waitForFunction(() => { const e = window.__db.together_events.e_chkA; return e && e.checklist && e.checklist[1] && e.checklist[1].done === true; }, { timeout: 6000 });
  await sleep(200);
  await page.evaluate(() => { const c = document.getElementById('ev-card-e_chkA'); if (!c.classList.contains('collapsed')) c.querySelector('.ev-card-sum').click(); });
  await sleep(220);
  const afterToggle = await page.evaluate(() => {
    const c = document.getElementById('ev-card-e_chkA');
    const s = c.querySelector('.ev-card-sum-chk');
    const items = s ? Array.from(s.querySelectorAll('.ev-card-sum-chk-item')) : [];
    const r = s ? s.getBoundingClientRect() : null, rc = c.getBoundingClientRect();
    return {
      collapsed: c.classList.contains('collapsed'), visible: !!s && getComputedStyle(s).display !== 'none' && r.width > 0 && r.height > 0,
      head: s ? s.querySelector('.ev-card-sum-chk-head').textContent.trim() : '',
      items: items.map((x) => x.textContent.trim()), doneFlags: items.map((x) => x.classList.contains('done')),
      inCard: !!r && r.left >= rc.left - 1 && r.right <= rc.right + 1, overflow: document.documentElement.scrollWidth > window.innerWidth + 1
    };
  });
  results[tag + '_afterToggle'] = afterToggle;
  check(afterToggle.collapsed && afterToggle.visible && afterToggle.head === '✅ 준비 체크리스트 2/3' && JSON.stringify(afterToggle.items) === JSON.stringify(['☑ 차량 준비', '☑ 식사 준비', '☐ 기도제목 나누기']) && JSON.stringify(afterToggle.doneFlags) === JSON.stringify([true, true, false]) && afterToggle.inCard && !afterToggle.overflow, tag + ' 상세에서 체크 후 접힌 요약 즉시 반영: ✅ 2/3 · ☑ 차량 준비 · ☑ 식사 준비 · ☐ 기도제목 나누기');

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
    await runViewport(browser, base, 360, 640, '360');
  } finally {
    await browser.close(); srv.close();
  }
  const passed = results.checks.filter((c) => c.ok).length, failed = results.checks.filter((c) => !c.ok).length;
  results.summary = { passed, failed, total: results.checks.length };
  fs.writeFileSync(REPORT, JSON.stringify(results, null, 2));
  console.log('\n=== 1225-52 일정 카드 요약 체크리스트 브라우저 검증: ' + passed + ' 통과, ' + failed + ' 실패 · 콘솔에러 ' + results.errors.length + ' · 스크린샷 ' + results.shots.length + '장 ===');
  process.exit(failed || results.errors.length ? 1 : 0);
})().catch((e) => { console.error('브라우저 테스트 예외:', e); fs.writeFileSync(REPORT, JSON.stringify(Object.assign({ error: String((e && e.stack) || e) }, results), null, 2)); process.exit(1); });
