// 1225-49 브라우저 검증 — 동행부(TOGETHER) 부서 교제록 통합 포스터 화면 + 월간교제록
//  viewport: 390×844 · 360×640 · 1280×900
//  A) 통합 포스터(부서 교제록)
//     T1) 교제록 5개 서브탭(일정 | 월간교제록 | 부서 | 임원 | 심방) · 부서 교제록 카드 목록(중복 문구 없이)
//     T2) + 새 기록 → 단일 통합 포스터 화면 바로 열림(폼 모달 없음) · 전체교제/부서별교제 선택 버튼 없음(부서별교제 고정)
//     T3) 부서원 칩 탭 선택/해제 ↔ 형제/자매 명단 · 총 인원 · 포스터 미리보기 즉시 연동 · 외부인 직접 입력/중복 제거
//     T4) 통합 화면에서 새 기록 저장(제목 자동 · people/names/names2 일치) → 카드 즉시 갱신
//     T5) 기존 카드 ✏️ 수정 · 🖼 포스터 → 같은 통합 화면 · 저장값 복원(예전 데이터 포함) · 예전 전체교제 데이터 호환
//     T6) 입력 변경(모임 이름·강사·말씀 주제·참석자·교제 내용·기도 부탁 행 추가/삭제) → 실시간 미리보기
//     T7) 단체사진 최대 4장·사진 설명·사진 지우기 (DB 미저장)
//     T8) 디자인 4종 · 색상 6종+직접 선택 · 모던다크 날짜 뱃지 대비
//     T9) 포스터 이미지로 저장 → html2canvas 동적 로드 · 고해상도 PNG
//     T10) 통합 화면 저장 → together_fellowship 새 필드 저장 · 카드 즉시 갱신 · 검색
//     T11) 일정 연결(함께 등록) → together_events 에 fellowshipId 연결
//     T12) 뒤로가기(page.goBack) → 통합 화면만 닫힘 · 앱 화면 유지
//     T13) 임원·심방 교제록은 기존 흐름(폼 모달·포스터) 유지
//  B) 월간교제록
//     M1) 일정 옆 월간교제록 탭 클릭 → 월간 정리 화면 · 전월/당월 자동 집계 · 12월 일정 달력
//     M2) 달력: 동행부 일정 + 임원교제(파랑 굵게) + 심방(초록 굵게) + 부서교제 · 동행부 외 일정 제외 · 주차 표(주차|일~토)
//     M3) 월 이동 ◀▶ · 특이사항 줄 추가/삭제 · 저장/복원(together_meta/monthly_fellowship/2026-12)
//     M4) 🖨 인쇄 / PDF 저장 → window.print() · @media print 전용(A4 세로 1장 · 앱 UI 숨김)
//  C) 가로 넘침 0 · 콘솔 에러 0 · 외부 script.google.com 호출 0
// usage: node test/browser_poster.js
const fs = require('fs');
const path = require('path');
const http = require('http');
const zlib = require('zlib');
const puppeteer = require('/workspace/uilab/node_modules/puppeteer');

const ROOT = path.join(__dirname, '..');
const OUT = path.join(__dirname, 'shots');
const REPORT = path.join(__dirname, 'poster-report.json');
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

/* 단체사진 테스트용 PNG (그라데이션) */
function crc32(buf) {
  let c, crc = 0xffffffff;
  for (let n = 0; n < buf.length; n++) {
    c = (crc ^ buf[n]) & 0xff;
    for (let k = 0; k < 8; k++) c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
    crc = (crc >>> 8) ^ c;
  }
  return (crc ^ 0xffffffff) >>> 0;
}
function chunk(type, data) {
  const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
  const td = Buffer.concat([Buffer.from(type), data]);
  const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(td));
  return Buffer.concat([len, td, crc]);
}
function makePng(w, h, base) {
  const raw = Buffer.alloc((w * 3 + 1) * h);
  for (let y = 0; y < h; y++) {
    raw[y * (w * 3 + 1)] = 0;
    for (let x = 0; x < w; x++) {
      const o = y * (w * 3 + 1) + 1 + x * 3;
      raw[o] = Math.round(base[0] + 50 * x / w);
      raw[o + 1] = Math.round(base[1] + 60 * y / h);
      raw[o + 2] = Math.round(base[2] + 30 * (x + y) / (w + h));
    }
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4); ihdr[8] = 8; ihdr[9] = 2; ihdr[10] = 0; ihdr[11] = 0; ihdr[12] = 0;
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
}

/* 동행부 부서원 4명(형제 2·자매 2) + 교제록·일정 */
const SEED = {
  together_members: {
    m_d1_01: { id: 'm_d1_01', name: '최성영', gender: 'b', order: 1, role: '부서장', active: true },
    m_d1_02: { id: 'm_d1_02', name: '손탁안', gender: 'b', order: 2, role: '형제차장', active: true },
    m_d1_03: { id: 'm_d1_03', name: '선가영', gender: 's', order: 3, role: '자매차장', active: true },
    m_d1_04: { id: 'm_d1_04', name: '박인혜', gender: 's', order: 4, role: '자매총무', active: true }
  },
  together_fellowship: {
    f1: {
      type: 'dept', date: '2026-12-16', title: '12월 부서 교제', people: ['최성영b', '손탁안b', '선가영s'],
      place: '청년부실', body: '말씀 후 나눔', author: '최성영b', authorKey: 'u_owner', createdAt: 1000
    },
    f2: {
      type: 'officer', date: '2026-12-21', title: '12월 임원 교제', people: ['최성영b', '박인혜s'],
      place: '청년부실', body: '임원 나눔', author: '최성영b', authorKey: 'u_owner', createdAt: 1100
    },
    f3: {
      type: 'dept', date: '2026-12-23', title: '성탄 교제', org: '동행부', meetType: '부서별교제', deptName: '찬양부',
      speaker: '김목사', topic: '평화의 왕', design: 'dark', theme: '#3C94D6',
      names: '손탁안b, 선가영s', names2: '박인혜s', cap: '교제 후 단체사진',
      people: ['손탁안b', '선가영s', '박인혜s'], place: '청년부실', body: '은혜로운 시간',
      pray: [['손탁안b', '건강'], ['', '평안']], author: '최성영b', authorKey: 'u_owner', createdAt: 1200
    },
    f4: {
      type: 'visit', date: '2026-12-18', title: '김OO 성도 가정 심방', people: ['선가영s'],
      place: '가정', body: '평안한 시간', author: '최성영b', authorKey: 'u_owner', createdAt: 900
    },
    f5: { /* 전월(11월) 부서교제 */
      type: 'dept', date: '2026-11-14', title: '생활교제', people: ['최성영b'], place: '식당', body: '11월 나눔',
      author: '최성영b', authorKey: 'u_owner', createdAt: 800
    },
    f6: { /* 전월(11월) 심방 */
      type: 'visit', date: '2026-11-21', title: '11월 심방', people: ['선가영s'], place: '가정', body: '',
      author: '최성영b', authorKey: 'u_owner', createdAt: 810
    },
    f7: { /* 예전 meetType 전체교제 데이터 호환 */
      type: 'dept', date: '2026-12-10', title: '예전 전체교제 글', org: '동행부', meetType: '전체교제', deptName: '찬양부',
      names: '최성영b', names2: '', people: ['최성영b'], body: '예전 본문', author: '최성영b', authorKey: 'u_owner', createdAt: 700
    },
    f9: {
      type: 'officer', date: '2026-12-08', title: '12월 임원 교제', people: ['최성영b', '손탁안b'], place: '청년부실', body: '',
      author: '최성영b', authorKey: 'u_owner', createdAt: 690
    }
  },
  together_events: {
    e1: { title: '동행부 기도회', typeId: 'together', start: '2026-12-15', end: '', place: '청년부실', author: '최성영b', createdAt: 10 },
    e2: { title: '12월 임원교제', typeId: 'together', start: '2026-12-09', end: '', place: '', author: '최성영b', createdAt: 11 },
    e3: { title: '교회 행사', typeId: 'church', start: '2026-12-20', end: '', place: '', author: '최성영b', createdAt: 12 }
  }
};

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/* 페이지 안에 주입되는 가짜 Firebase (TOGETHER test/browser.js 와 같은 방식) */
function stubPage(seed) {
  const db = JSON.parse(JSON.stringify(seed || {}));
  window.__db = db; window.__net = []; window.__ext = [];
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
    if (u.indexOf('firebaseio.com/') < 0) {
      window.__ext.push(u);
      return Promise.resolve({ ok: false, status: 0, json: () => Promise.resolve(null) });
    }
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

(async () => {
  fs.mkdirSync(OUT, { recursive: true });
  const P1 = path.join(OUT, '_poster_group1.png'), P2 = path.join(OUT, '_poster_group2.png');
  fs.writeFileSync(P1, makePng(480, 320, [150, 120, 200]));
  fs.writeFileSync(P2, makePng(480, 320, [90, 140, 190]));
  const { srv, port } = await serve(ROOT);
  const base = 'http://127.0.0.1:' + port + '/';
  process.env.LD_LIBRARY_PATH = '/workspace/.apt/root/usr/lib/x86_64-linux-gnu:/workspace/libdl/root/usr/lib/x86_64-linux-gnu';
  process.env.FONTCONFIG_PATH = process.env.FONTCONFIG_PATH || '/workspace/.apt/root/etc/fonts';
  /* 뷰포트 블록마다 브라우저를 새로 띄운다(사진 dataURL·html2canvas·PDF 메모리를 블록 사이에 쌓지 않도록) */
  const launchBrowser = () => puppeteer.launch({ headless: 'new', executablePath: CHROME, protocolTimeout: 180000, args: ['--no-sandbox', '--disable-dev-shm-usage', '--disable-gpu', '--hide-scrollbars', '--font-render-hinting=none', '--no-zygote'] });
  let browser = await launchBrowser();
  const results = { checks: [], errors: [], shots: [], summary: null };
  const ck = (name, pass, detail) => { results.checks.push({ name, ok: !!pass, detail: pass ? undefined : detail }); console.log('  ' + (pass ? '✓' : '✗') + ' ' + name + (pass ? '' : '  ← ' + JSON.stringify(detail).slice(0, 500))); };
  const errors = results.errors;

  const newPage = async (w, h) => {
    const page = await browser.newPage();
    page.on('console', (m) => { if (m.type() === 'error' && m.text().indexOf('Failed to load resource') < 0) errors.push({ size: w + 'x' + h, kind: 'console', text: m.text().slice(0, 300) }); });
    page.on('pageerror', (e) => errors.push({ size: w + 'x' + h, kind: 'pageerror', text: String((e && e.message) || e).slice(0, 300) }));
    page.leftApp = false;
    await page.setViewport({ width: w, height: h, deviceScaleFactor: 1 });
    await page.evaluateOnNewDocument(stubPage, SEED);
    page.on('framenavigated', (fr) => { if (fr !== page.mainFrame()) return; try { const u = new URL(fr.url()); if (u.origin !== new URL(base).origin) page.leftApp = true; } catch (e) { page.leftApp = true; } });
    return page;
  };
  const signupOwner = async (page) => {
    await page.goto(base, { waitUntil: 'domcontentloaded', timeout: 15000 });
    await page.waitForSelector('.gate-card', { timeout: 8000 });
    await page.click('.gate-tab:nth-child(2)'); await sleep(150);
    const fill = async (sel, v) => { await page.$eval(sel, (el, vv) => { const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set; set.call(el, vv); el.dispatchEvent(new Event('input', { bubbles: true })); }, v); };
    await fill('#signupId', 'choe'); await fill('#signupName', '최성영'); await fill('#signupPw', '1234'); await fill('#signupPw2', '1234');
    await page.click('#btnSignup');
    await page.waitForSelector('#appShell', { visible: true, timeout: 10000 });
    await page.waitForFunction(() => !document.getElementById('toastRoot').children.length, { timeout: 6000 }).catch(() => {});
    await sleep(300);
  };
  const goFellowship = async (page, type) => {
    await page.evaluate((t) => { TG.app.go('fellowship'); TG.fellowship.setType(t); }, type);
    if (type === 'monthly') await page.waitForSelector('#fmCard', { timeout: 6000 });
    else if (type === 'events') await page.waitForSelector('#evSection', { timeout: 6000 });
    else await page.waitForSelector('.f-section', { timeout: 6000 });
    await sleep(250);
  };
  const shot = async (page, name) => { const p = path.join(OUT, name); await page.screenshot({ path: p }); results.shots.push(path.relative(ROOT, p)); return p; };
  const setVal = async (page, sel, val) => {
    await page.waitForSelector(sel, { timeout: 6000 });
    await page.$eval(sel, (el, v) => { const proto = el.tagName === 'TEXTAREA' ? HTMLTextAreaElement.prototype : el.tagName === 'SELECT' ? HTMLSelectElement.prototype : HTMLInputElement.prototype; Object.getOwnPropertyDescriptor(proto, 'value').set.call(el, v); el.dispatchEvent(new Event('input', { bubbles: true })); el.dispatchEvent(new Event('change', { bubbles: true })); }, val);
    await sleep(120);
  };
  const overflow = async (page, label) => {
    const r = await page.evaluate(() => ({ sw: document.documentElement.scrollWidth, iw: window.innerWidth, bw: document.body.scrollWidth }));
    ck(label + ' 가로 넘침 없음 (' + r.sw + ' ≤ ' + r.iw + ')', r.sw <= r.iw + 1 && r.bw <= r.iw + 1, r);
  };
  const pageState = (page) => page.evaluate(() => {
    const q = (id) => document.getElementById(id);
    const pv = q('fpPoster');
    const cs = pv ? getComputedStyle(pv) : null;
    const body = document.querySelector('.fp-body');
    const panel = document.querySelector('.fp-panel');
    const t1 = document.querySelector('.fp-t1');
    const pill = q('fpPDate');
    const pcs = pill ? getComputedStyle(pill) : null;
    const foot = document.querySelector('.fp-foot');
    const fRect = foot ? foot.getBoundingClientRect() : null;
    return {
      open: !!document.querySelector('.fp-ov'),
      modalOpen: !!document.querySelector('#modalRoot .modal-box'),
      title: document.querySelector('.fp-hd-title') ? document.querySelector('.fp-hd-title').textContent : '',
      hasTypeSeg: !!document.querySelector('.fp-type'),
      hasTypeBtn: !!document.querySelector('.fp-seg-btn[data-val="전체교제"], .fp-seg-btn[data-val="부서별교제"]'),
      design: pv ? pv.getAttribute('data-design') : '',
      am: cs ? cs.getPropertyValue('--am').trim() : '',
      y: cs ? cs.getPropertyValue('--y').trim() : '',
      yb: cs ? cs.getPropertyValue('--yb').trim() : '',
      fs: cs ? cs.fontSize : '',
      bg: cs ? cs.backgroundColor : '',
      bgImg: cs ? cs.backgroundImage : '',
      t1Color: t1 ? getComputedStyle(t1).color : '',
      pillColor: pcs ? pcs.color : '',
      pillBg: pcs ? pcs.backgroundColor : '',
      org: q('fpPOrg') ? q('fpPOrg').textContent : '',
      date: pill ? pill.textContent : '',
      kind: q('fpPKind') ? q('fpPKind').textContent : '',
      att: q('fpPAtt') ? !q('fpPAtt').hidden : false,
      l1: q('fpPL1') ? q('fpPL1').textContent : '',
      l2: q('fpPL2') ? q('fpPL2').textContent : '',
      pn: q('fpPN') ? q('fpPN').textContent : '',
      cnt: q('fpCnt') ? q('fpCnt').textContent : '',
      wordHidden: q('fpPWord') ? q('fpPWord').hidden : true,
      topic: q('fpPTopic') ? q('fpPTopic').textContent : '',
      spk: q('fpPSpk') ? q('fpPSpk').textContent : '',
      photoHidden: q('fpPPhoto') ? q('fpPPhoto').hidden : true,
      pics: document.querySelectorAll('#fpPPics .fp-ph').length,
      cap: q('fpPCap') ? q('fpPCap').textContent : '',
      capHidden: q('fpPCap') ? q('fpPCap').hidden : true,
      contentHidden: q('fpPContent') ? q('fpPContent').hidden : true,
      content: q('fpPContentText') ? q('fpPContentText').textContent : '',
      prayHidden: q('fpPPray') ? q('fpPPray').hidden : true,
      pray: q('fpPPrayList') ? Array.from(q('fpPPrayList').children).map((li) => li.textContent) : [],
      prayRows: document.querySelectorAll('.fp-pr').length,
      dlOpts: q('fpRoster') ? q('fpRoster').querySelectorAll('option').length : 0,
      photoName: q('fpPhotoName') ? q('fpPhotoName').textContent : '',
      photoClearHidden: q('fpPhotoClear') ? q('fpPhotoClear').hidden : true,
      deptWHidden: q('fpDeptW') ? q('fpDeptW').hidden : true,
      dbSave: !!q('fpDbSave'),
      saveLabel: q('fpDbSave') ? q('fpDbSave').textContent : '',
      roHint: !!document.querySelector('.fp-rohint'),
      saveMsg: q('fpSaveMsg') ? q('fpSaveMsg').textContent : '',
      capInput: q('fpCap') ? q('fpCap').value : '',
      titleInput: q('fpTitle') ? q('fpTitle').value : '',
      titlePh: q('fpTitle') ? q('fpTitle').placeholder : '',
      orgInput: q('fpOrg') ? q('fpOrg').value : '',
      deptInput: q('fpDeptName') ? q('fpDeptName').value : '',
      placeInput: q('fpPlace') ? q('fpPlace').value : '',
      names: q('fpNames') ? q('fpNames').value : '',
      names2: q('fpNames2') ? q('fpNames2').value : '',
      chipNames: Array.from(document.querySelectorAll('#fpChips .fp-chip')).map((b) => b.getAttribute('data-p')),
      chipsOn: Array.from(document.querySelectorAll('#fpChips .fp-chip.on')).map((b) => b.getAttribute('data-p')),
      chipCount: q('fpChipCount') ? q('fpChipCount').textContent : '',
      footInView: !!(fRect && fRect.bottom <= innerHeight + 1 && fRect.top >= 0),
      footHasImg: !!document.querySelector('.fp-foot #fpSaveImg'),
      footHasDb: !!document.querySelector('.fp-foot #fpDbSave'),
      footH: fRect ? Math.round(fRect.height) : 0,
      layer: TG.topLayer() ? TG.topLayer().id : '',
      layers: TG._layers.map((l) => l.id),
      over: document.documentElement.scrollWidth <= innerWidth + 1,
      panelW: panel ? Math.round(panel.getBoundingClientRect().width) : 0,
      vw: innerWidth,
      bodyOver: body ? body.scrollWidth <= body.clientWidth + 1 : true,
      pvRight: pv ? Math.round(pv.getBoundingClientRect().right) : 0,
      pvLeft: pv ? Math.round(pv.getBoundingClientRect().left) : 0,
      swChecked: Array.from(document.querySelectorAll('.fp-swbtn')).map((b) => b.getAttribute('aria-checked')),
      designChecked: Array.from(document.querySelectorAll('.fp-design .fp-seg-btn')).map((b) => b.getAttribute('aria-checked')),
      formLeft: document.querySelector('.fp-form') ? Math.round(document.querySelector('.fp-form').getBoundingClientRect().left) : 0,
      formRight: document.querySelector('.fp-form') ? Math.round(document.querySelector('.fp-form').getBoundingClientRect().right) : 0,
      pvColLeft: document.querySelector('.fp-pvcol') ? Math.round(document.querySelector('.fp-pvcol').getBoundingClientRect().left) : 0
    };
  });
  const fmState = (page) => page.evaluate(() => {
    const q = (id) => document.getElementById(id);
    const sheet = q('fmSheet');
    const cs = sheet ? getComputedStyle(sheet) : null;
    const cards = Array.from(document.querySelectorAll('.fcard'));
    return {
      card: !!q('fmCard'), sheet: !!sheet,
      ym: q('fmYm') ? q('fmYm').textContent : '',
      activeTab: document.querySelector('.f-seg .seg-btn.active') ? document.querySelector('.f-seg .seg-btn.active').getAttribute('data-ft') : '',
      segIds: Array.from(document.querySelectorAll('.f-seg .seg-btn')).map((b) => b.getAttribute('data-ft')),
      segLabels: Array.from(document.querySelectorAll('.f-seg .seg-btn')).map((b) => b.textContent.replace(/\s+/g, ' ').trim()),
      segClipped: Array.from(document.querySelectorAll('.f-seg .seg-btn')).some((b) => b.scrollWidth > b.clientWidth + 1),
      hasNav: !!q('fmPrev') && !!q('fmNext'), hasPrint: !!q('fmPrint'), hasSave: !!q('fmSave'),
      title: sheet ? sheet.textContent.replace(/\s+/g, ' ').trim().slice(0, 120) : '',
      sheetText: sheet ? sheet.textContent.replace(/\s+/g, ' ').trim() : '',
      heads: Array.from(document.querySelectorAll('#fmCal thead th')).map((th) => th.textContent),
      rows: document.querySelectorAll('#fmCal tbody tr').length,
      weekLabels: Array.from(document.querySelectorAll('#fmCal .fm-wk')).map((th) => th.textContent),
      prevDeptAuto: q('fmPrevDeptAuto') ? q('fmPrevDeptAuto').textContent : '',
      prevVisitSub: q('fmPrevVisitSub') ? q('fmPrevVisitSub').textContent : '',
      curDeptAuto: q('fmCurDeptAuto') ? q('fmCurDeptAuto').textContent : '',
      curVisitSub: q('fmCurVisitSub') ? q('fmCurVisitSub').textContent : '',
      curVisitAuto: q('fmCurVisitAuto') ? q('fmCurVisitAuto').textContent : '',
      curOffAuto: q('fmCurOfficerAuto') ? q('fmCurOfficerAuto').textContent : '',
      prevDeptVal: q('fmPrevDept') ? q('fmPrevDept').value : '',
      noteVals: Array.from(document.querySelectorAll('.fm-note-in')).map((el) => el.value),
      noteRows: document.querySelectorAll('.fm-note-row').length,
      over: document.documentElement.scrollWidth <= innerWidth + 1,
      sheetW: sheet ? Math.round(sheet.getBoundingClientRect().width) : 0,
      sheetRight: sheet ? Math.round(sheet.getBoundingClientRect().right) : 0,
      vw: innerWidth
    };
  });
  const cellInfo = (page, date) => page.evaluate((d) => {
    const td = document.querySelector('#fmCal td[data-date="' + d + '"]');
    if (!td) return null;
    return {
      exists: true,
      day: (td.querySelector('.fm-dn') || {}).textContent || '',
      items: Array.from(td.querySelectorAll('.fm-it')).map((it) => {
        const cs = getComputedStyle(it);
        return { text: it.textContent, cls: it.className, color: cs.color, weight: cs.fontWeight };
      })
    };
  }, date);
  const contrast = (c1, c2) => {
    const lum = (s) => { const m = s.match(/[\d.]+/g).map(Number); const f = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); }; return 0.2126 * f(m[0]) + 0.7152 * f(m[1]) + 0.0722 * f(m[2]); };
    const a = lum(c1), b = lum(c2); return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
  };
  const pdfInfo = (buf) => {
    const s = Buffer.from(buf).toString('latin1');
    const pages = (s.match(/\/Type\s*\/Page[^s]/g) || []).length;
    const m = s.match(/\/MediaBox\s*\[\s*([\d.]+)\s+([\d.]+)\s+([\d.]+)\s+([\d.]+)\s*\]/);
    const box = m ? [parseFloat(m[1]), parseFloat(m[2]), parseFloat(m[3]), parseFloat(m[4])] : null;
    return { pages, box, portrait: !!box && (box[3] - box[1]) > (box[2] - box[0]) };
  };

  for (const [w, h] of [[390, 844], [360, 640]]) {
    const tag = w + 'px';
    console.log('\n=== ' + tag + ' ===');
    browser = await launchBrowser();
    const page = await newPage(w, h);
    await signupOwner(page);
    await goFellowship(page, 'dept');

    /* ===== T1) 5개 서브탭 · 부서 교제록 카드 목록 ===== */
    const list = await page.evaluate(() => ({
      cards: Array.from(document.querySelectorAll('.fcard')).map((c) => c.getAttribute('data-id')),
      segs: Array.from(document.querySelectorAll('.f-seg .seg-btn')).map((b) => b.getAttribute('data-ft')),
      labels: Array.from(document.querySelectorAll('.f-seg .seg-btn')).map((b) => b.textContent.replace(/\s+/g, ' ').trim()),
      clipped: Array.from(document.querySelectorAll('.f-seg .seg-btn')).some((b) => b.scrollWidth > b.clientWidth + 1),
      over: document.documentElement.scrollWidth <= innerWidth + 1
    }));
    ck(tag + ' T1-1 교제록 서브탭 5개(일정|월간교제록|부서|임원|심방) · 순서 · 글자 잘림 0 · 가로 넘침 0',
      list.segs.join(',') === 'events,monthly,dept,officer,visit' && list.labels.join('|').indexOf('월간교제록') >= 0 && list.labels.join('|').indexOf('일정') >= 0 && !list.clipped && list.over, list);
    ck(tag + ' T1-2 부서 교제록 카드: 최신순(f3·f1·f5…) · f3·f1·f7·f5 표시', list.cards.indexOf('f3') === 0 && list.cards.indexOf('f1') > 0 && list.cards.indexOf('f7') > 0 && list.cards.indexOf('f5') > 0, list.cards);
    await page.evaluate(() => { const c = document.querySelector('.fcard[data-id="f3"]'); c.scrollIntoView({ block: 'center' }); c.querySelector('.fcard-sum').click(); });
    await sleep(260);
    await page.evaluate(() => { const c = document.querySelector('.fcard[data-id="f1"]'); c.querySelector('.fcard-sum').click(); });
    await sleep(260);
    const b1 = await page.evaluate(() => {
      const c = document.querySelector('.fcard[data-id="f3"]');
      const b = c.querySelector('.fp-card-bt'); const r = b ? b.getBoundingClientRect() : null;
      const c1 = document.querySelector('.fcard[data-id="f1"]');
      const txt = c.textContent.replace(/\s+/g, ' ').trim();
      const txt1 = c1.textContent.replace(/\s+/g, ' ').trim();
      return {
        has: !!b, h: r ? Math.round(r.height) : 0, inView: r ? (r.right <= innerWidth + 1 && r.left >= -1) : false, over: document.documentElement.scrollWidth <= innerWidth + 1,
        cardTxt: txt.slice(0, 320), count3: (txt.match(/찬양부 부서별교제/g) || []).length,
        hasEdit: !!c.querySelector('.entry-acts .mini-btn') && txt.indexOf('✏️ 수정') >= 0 && txt.indexOf('🖼 포스터') >= 0 && txt.indexOf('🗑') >= 0,
        oldHas: !!c1.querySelector('.fp-card-bt'), oldEdit: txt1.indexOf('✏️ 수정') >= 0
      };
    });
    ck(tag + ' T1-3 f3 카드 펼침: 🖼 포스터·✏️ 수정·🗑 버튼(화면 안·가로 넘침 0) · 예전 f1 카드에도 있음', b1.has && b1.h >= 24 && b1.inView && b1.over && b1.hasEdit && b1.oldHas && b1.oldEdit, b1);
    ck(tag + ' T1-4 f3 카드: 유형·강사·말씀·사진 설명·총 3명·기도 부탁 표시(중복 문구 없음)',
      b1.cardTxt.indexOf('찬양부 부서별교제') >= 0 && b1.cardTxt.indexOf('강사 김목사') >= 0 && b1.cardTxt.indexOf('말씀 평화의 왕') >= 0 && b1.cardTxt.indexOf('📷 교제 후 단체사진') >= 0 &&
      b1.cardTxt.indexOf('총 3명') >= 0 && b1.cardTxt.indexOf('손탁안b — 건강') >= 0 && b1.count3 === 1, b1.cardTxt);
    await page.evaluate(() => window.scrollTo(0, 0)); await sleep(200);
    if (w === 390) await shot(page, 'poster_cards_390.png'); else await shot(page, 'poster_cards_' + tag + '.png');

    /* ===== T2) + 새 기록 → 단일 통합 포스터 화면 (전체교제/부서별교제 선택 없음) ===== */
    await page.click('#fNew_dept'); await page.waitForSelector('#fpPoster', { timeout: 6000 }); await sleep(500);
    let s = await pageState(page);
    ck(tag + ' T2-1 + 새 기록 → 통합 포스터 화면 바로 열림(폼 모달 없음 · 레이어 fposter)',
      s.open && !s.modalOpen && s.layer === 'fposter' && s.layers.join(',') === 'fposter' && s.orgInput === '동행부' && s.deptInput === '동행부' && s.kind === '동행부 부서별교제', { open: s.open, modal: s.modalOpen, layer: s.layer, org: s.orgInput, dept: s.deptInput, kind: s.kind });
    ck(tag + ' T2-2 전체교제/부서별교제 선택 버튼 없음(부서별교제 고정) · 제목·장소·일정 연결 칸 있음',
      !s.hasTypeSeg && !s.hasTypeBtn && s.titleInput === '' && s.titlePh.indexOf('동행부 부서별교제') >= 0 && await page.evaluate(() => !!document.getElementById('fpPlace') && !!document.getElementById('fpEventBox') && !!document.getElementById('fExistingEvent') && !!document.getElementById('fAlsoEvent')), { typeSeg: s.hasTypeSeg, typeBtn: s.hasTypeBtn, ph: s.titlePh });
    ck(tag + ' T2-3 부서원 칩 4명(형제 2·자매 2) + 전체 선택/해제 · 하단 고정 바(포스터 이미지로 저장 + 💾 저장)',
      s.chipNames.join(',') === '최성영b,손탁안b,선가영s,박인혜s' && s.chipCount === '0명 선택' && s.footInView && s.footHasImg && s.footHasDb && s.saveLabel === '💾 저장' && s.pvRight <= s.vw + 1 && s.over && s.bodyOver, { chips: s.chipNames, footInView: s.footInView, foot: s.footHasImg + '/' + s.footHasDb, label: s.saveLabel, over: s.over, bodyOver: s.bodyOver });
    await page.evaluate(() => { const c = document.getElementById('fpChips'); c.scrollIntoView({ block: 'center' }); }); await sleep(300);
    if (w === 390) await shot(page, 'unified_new_390.png'); else await shot(page, 'unified_new_' + tag + '.png');

    /* ===== T3) 부서원 칩 ↔ 형제/자매 명단 양방향 실시간 연동 ===== */
    await page.evaluate(() => document.querySelector('#fpChips [data-p="손탁안b"]').click()); await sleep(160);
    s = await pageState(page);
    ck(tag + ' T3-1 칩 탭(형제 손탁안b) → 형제 명단·미리보기·총 1명·칩 on 즉시 반영', s.names === '손탁안b' && s.l1 === '형제 : 손탁안b' && s.pn === '총 1명' && s.cnt === '1명' && s.chipsOn.join(',') === '손탁안b' && s.chipCount === '1명 선택', { names: s.names, l1: s.l1, pn: s.pn, on: s.chipsOn });
    await page.evaluate(() => document.querySelector('#fpChips [data-p="선가영s"]').click()); await sleep(160);
    s = await pageState(page);
    ck(tag + ' T3-2 칩 탭(자매 선가영s) → 자매 명단·미리보기·총 2명', s.names2 === '선가영s' && s.l2 === '자매 : 선가영s' && s.pn === '총 2명' && s.chipsOn.join(',') === '손탁안b,선가영s', { names2: s.names2, l2: s.l2, pn: s.pn });
    await page.evaluate(() => document.querySelector('#fpChips [data-p="손탁안b"]').click()); await sleep(160);
    s = await pageState(page);
    ck(tag + ' T3-3 칩 다시 탭(해제) → 형제 명단에서 제거 · 총 1명 · 칩 off', s.names === '' && s.pn === '총 1명' && s.chipsOn.join(',') === '선가영s', { names: s.names, pn: s.pn, on: s.chipsOn });
    await setVal(page, '#fpNames2', '선가영s, 이유진s');
    s = await pageState(page);
    ck(tag + ' T3-4 외부인 직접 입력(자매) → 미리보기·총 2명·부서원 칩 유지(on)', s.l2 === '자매 : 선가영s, 이유진s' && s.pn === '총 2명' && s.chipsOn.join(',') === '선가영s', { l2: s.l2, pn: s.pn, on: s.chipsOn });
    await setVal(page, '#fpNames', '선가영s, 외부인');
    s = await pageState(page);
    ck(tag + ' T3-5 형제·자매 같은 이름(선가영s) 중복 제거 → 형제에 한 번만 · 총 3명', s.l1 === '형제 : 선가영s, 외부인' && s.l2 === '자매 : 이유진s' && s.pn === '총 3명', { l1: s.l1, l2: s.l2, pn: s.pn });
    await setVal(page, '#fpNames', '외부인'); await setVal(page, '#fpNames2', '이유진s');
    s = await pageState(page);
    ck(tag + ' T3-6 명단에서 선가영s 삭제 → 칩 해제 · 총 2명(외부인·이유진s)', s.chipsOn.length === 0 && s.pn === '총 2명' && s.names === '외부인' && s.names2 === '이유진s', { on: s.chipsOn, pn: s.pn });
    await page.evaluate(() => document.getElementById('fpChipAll').click()); await sleep(160);
    s = await pageState(page);
    ck(tag + ' T3-7 전체 선택 → 부서원 4명 추가(손님 이름 유지) · 총 6명 · 모든 칩 on', s.names === '외부인, 최성영b, 손탁안b' && s.names2 === '이유진s, 선가영s, 박인혜s' && s.pn === '총 6명' && s.chipsOn.length === 4, { names: s.names, names2: s.names2, pn: s.pn, on: s.chipsOn });
    await page.evaluate(() => document.getElementById('fpChipNone').click()); await sleep(160);
    s = await pageState(page);
    ck(tag + ' T3-8 전체 해제 → 부서원만 빼고 손님 이름 유지 · 모든 칩 off', s.names === '외부인' && s.names2 === '이유진s' && s.pn === '총 2명' && s.chipsOn.length === 0, { names: s.names, names2: s.names2, pn: s.pn });

    /* ===== T4) 통합 화면에서 새 기록 저장 ===== */
    await setVal(page, '#fpDate', '2026-12-27'); await setVal(page, '#fpTitle', ''); await setVal(page, '#fpPlace', '청년부실');
    await setVal(page, '#fpSpeaker', '이목사'); await setVal(page, '#fpTopic', '감사함으로'); await setVal(page, '#fpContent', '브라우저 통합 저장 본문');
    await setVal(page, '#fpCap', '단체사진 설명');
    await page.evaluate(() => document.querySelector('#fpChips [data-p="박인혜s"]').click()); await sleep(160);
    s = await pageState(page);
    ck(tag + ' T4-1 저장 전 미리보기: 강사·말씀 주제·제목 자동 안내·참석자(외부인+박인혜s)', !s.wordHidden && s.spk === '강사 이목사' && s.topic === '감사함으로' && s.titlePh === '비우면 "동행부 부서별교제"' && s.names === '외부인' && s.names2 === '이유진s, 박인혜s' && s.pn === '총 3명', { spk: s.spk, topic: s.topic, ph: s.titlePh, names: s.names, names2: s.names2, pn: s.pn });
    await page.evaluate(() => document.getElementById('fpDbSave').click());
    await page.waitForFunction(() => !document.querySelector('.fp-ov'), { timeout: 6000 }); await sleep(400);
    const recNew = await page.evaluate(() => Object.entries(window.__db.together_fellowship).find(([, v]) => v.body === '브라우저 통합 저장 본문') || null);
    const meKey = await page.evaluate(() => TG.auth.me().key);
    const rn = recNew ? recNew[1] : {};
    ck(tag + ' T4-2 💾 저장 → 새 부서 교제록: 부서별교제 고정 · 제목 자동 · names/names2/people 일치',
      !!recNew && rn.type === 'dept' && rn.meetType === '부서별교제' && rn.deptName === '동행부' && rn.org === '동행부' && rn.title === '동행부 부서별교제' &&
      rn.names === '외부인' && rn.names2 === '이유진s, 박인혜s' && JSON.stringify(rn.people) === JSON.stringify(['외부인', '이유진s', '박인혜s']) &&
      rn.date === '2026-12-27' && rn.place === '청년부실' && rn.speaker === '이목사' && rn.topic === '감사함으로' && rn.cap === '단체사진 설명' && rn.body === '브라우저 통합 저장 본문' &&
      rn.authorKey === meKey && rn.photo === undefined && JSON.stringify(rn).indexOf('data:image') < 0, Object.assign({ meKey }, rn));
    const afterNew = await page.evaluate((id) => {
      const c = document.querySelector('.fcard[data-id="' + id + '"]');
      return { open: !!document.querySelector('.fp-ov'), card: c ? c.textContent.replace(/\s+/g, ' ').trim() : '', html: c ? c.outerHTML : '', layers: TG._layers.map((l) => l.id), over: document.documentElement.scrollWidth <= innerWidth + 1 };
    }, recNew ? recNew[0] : 'x');
    ck(tag + ' T4-3 저장 후 통합 화면 닫힘(레이어 0) · 카드 즉시 갱신: 제목·강사·말씀·사진 설명·총 3명 · 제목=유형 문구 중복 없음',
      !afterNew.open && afterNew.layers.length === 0 && afterNew.card.indexOf('동행부 부서별교제') >= 0 && afterNew.card.indexOf('강사 이목사') >= 0 && afterNew.card.indexOf('말씀 감사함으로') >= 0 &&
      afterNew.card.indexOf('📷 단체사진 설명') >= 0 && afterNew.card.indexOf('총 3명') >= 0 && (afterNew.card.match(/동행부 부서별교제/g) || []).length === 1 && afterNew.over, afterNew.card.slice(0, 260));
    const searchHit = await page.evaluate(() => { TG.fellowship.state.dept.q = '감사함으로'; const a = TG.fellowship.filtered('dept').map((e) => e.id); TG.fellowship.state.dept.q = ''; return a; });
    ck(tag + ' T4-4 저장한 말씀 주제로 교제록 검색에 걸림', recNew && searchHit.indexOf(recNew[0]) >= 0, searchHit);

    /* ===== T5) 기존 카드 ✏️ 수정 · 🖼 포스터 → 같은 통합 화면 · 저장값 복원 ===== */
    await page.evaluate(() => { const c = document.querySelector('.fcard[data-id="f3"]'); if (!c.classList.contains('open')) c.querySelector('.fcard-sum').click(); });
    await sleep(250);
    await page.evaluate(() => { const c = document.querySelector('.fcard[data-id="f3"]'); const btns = c.querySelectorAll('.entry-acts .mini-btn'); Array.from(btns).find((b) => b.textContent.indexOf('✏️ 수정') >= 0).click(); });
    await page.waitForSelector('#fpPoster', { timeout: 6000 }); await sleep(500);
    s = await pageState(page);
    ck(tag + ' T5-1 카드 ✏️ 수정 → 같은 통합 화면 · 저장값 복원(제목·모임 이름·부서 이름·날짜·참석자·강사·주제·기도 부탁·사진 설명)',
      s.open && !s.modalOpen && s.title === '✏️ 부서 교제록' && s.titleInput === '성탄 교제' && s.orgInput === '동행부' && s.deptInput === '찬양부' && s.kind === '찬양부 부서별교제' &&
      s.date === '26.12.23 (수)' && s.names === '손탁안b, 선가영s' && s.names2 === '박인혜s' && s.l1 === '형제 : 손탁안b, 선가영s' && s.l2 === '자매 : 박인혜s' && s.pn === '총 3명' &&
      s.spk === '강사 김목사' && s.topic === '평화의 왕' && s.pray.join('|') === '손탁안b — 건강|평안' && s.capInput === '교제 후 단체사진' && s.saveLabel === '💾 저장', { title: s.title, ti: s.titleInput, kind: s.kind, names: s.names, names2: s.names2, pray: s.pray });
    ck(tag + ' T5-2 저장값: 디자인 dark · 색 하늘 · 칩 선택(손탁안b·선가영s·박인혜s) 복원 · 칩에 없는 최성영b는 off',
      s.design === 'dark' && s.am === '#3C94D6' && s.swChecked[1] === 'true' && s.chipsOn.join(',') === '손탁안b,선가영s,박인혜s' && s.over && s.pvRight <= s.vw + 1, { design: s.design, am: s.am, on: s.chipsOn, over: s.over });
    const cr = contrast(s.pillColor, s.pillBg);
    ck(tag + ' T5-3 모던다크 날짜 뱃지 대비: 어두운 글씨 rgb(20, 33, 58) · ' + cr.toFixed(2) + ':1 (≥ 4.5)', s.pillColor === 'rgb(20, 33, 58)' && cr >= 4.5, { color: s.pillColor, bg: s.pillBg, cr });
    await page.evaluate(() => document.getElementById('fpClose').click()); await sleep(350);
    s = await pageState(page);
    ck(tag + ' T5-4 닫기 → 통합 화면 닫힘 · 레이어 해제 · 목록 유지', !s.open && s.layer === '' && !!(await page.$('.fcard')), s.layer);

    /* 예전 교제록(f1) 카드 🖼 포스터 → 통합 화면 · people 자동 분류 */
    await page.evaluate(() => { const c = document.querySelector('.fcard[data-id="f1"]'); const b = c.querySelector('.fp-card-bt'); if (b) { c.scrollIntoView({ block: 'center' }); b.click(); } });
    await page.waitForSelector('#fpPoster', { timeout: 6000 }); await sleep(500);
    s = await pageState(page);
    ck(tag + ' T5-5 예전 교제록 f1 🖼 포스터 → 통합 화면 · people b/s 자동 분류 · 부서별교제 고정',
      s.open && s.title === '✏️ 부서 교제록' && s.kind === '동행부 부서별교제' && s.titleInput === '12월 부서 교제' && s.date === '26.12.16 (수)' &&
      s.l1 === '형제 : 최성영b, 손탁안b' && s.l2 === '자매 : 선가영s' && s.pn === '총 3명' && s.chipsOn.join(',') === '최성영b,손탁안b,선가영s' && s.placeInput === '청년부실' && s.content === '말씀 후 나눔', { kind: s.kind, ti: s.titleInput, l1: s.l1, l2: s.l2, pn: s.pn, on: s.chipsOn, places: s.placeInput });
    ck(tag + ' T5-6 예전 f1: 값 없는 섹션(말씀·사진·기도 부탁) 숨김 · 링크된 일정 없음 → 기존 일정 선택 목록(연결 안 함+일정) 표시 · 수정에는 함께 등록 체크 없음',
      s.wordHidden && s.photoHidden && s.prayHidden && await page.evaluate(() => { const sel = document.getElementById('fExistingEvent'); return !!sel && sel.options.length >= 4 && !document.getElementById('fAlsoEvent') && !!document.getElementById('fpLinkedEvent') === false; }), { w: s.wordHidden, p: s.photoHidden, pr: s.prayHidden });
    await page.evaluate(() => document.getElementById('fpClose').click()); await sleep(350);

    /* 예전 meetType '전체교제' 글(f7) → 오류 없이 부서별교제로 호환 */
    await page.evaluate(() => { const c = document.querySelector('.fcard[data-id="f7"]'); if (c && !c.classList.contains('open')) c.querySelector('.fcard-sum').click(); });
    await sleep(250);
    await page.evaluate(() => { const c = document.querySelector('.fcard[data-id="f7"]'); c.querySelector('.fp-card-bt').click(); });
    await page.waitForSelector('#fpPoster', { timeout: 6000 }); await sleep(500);
    s = await pageState(page);
    ck(tag + ' T5-7 예전 meetType 전체교제 데이터(f7) → 오류 없이 부서별교제로 열림 · 전체교제 버튼 없음',
      s.open && s.kind === '찬양부 부서별교제' && !s.hasTypeBtn && s.titleInput === '예전 전체교제 글', { kind: s.kind, tb: s.hasTypeBtn, ti: s.titleInput });
    await page.evaluate(() => document.getElementById('fpClose').click()); await sleep(350);

    /* ===== T6) 입력 변경 → 실시간 미리보기 (f1 수정 화면) ===== */
    await page.evaluate(() => { const c = document.querySelector('.fcard[data-id="f1"]'); if (!c.classList.contains('open')) c.querySelector('.fcard-sum').click(); });
    await sleep(200);
    await page.evaluate(() => { const c = document.querySelector('.fcard[data-id="f1"]'); Array.from(c.querySelectorAll('.entry-acts .mini-btn')).find((b) => b.textContent.indexOf('✏️ 수정') >= 0).click(); });
    await page.waitForSelector('#fpPoster', { timeout: 6000 }); await sleep(500);
    await setVal(page, '#fpOrg', '동행부 청년부');
    s = await pageState(page);
    ck(tag + ' T6-1 모임 이름 변경 → 포스터 반영 · 제목 자동 안내 갱신', s.org === '동행부 청년부' && s.titlePh === '비우면 "동행부 청년부 부서별교제"', { org: s.org, ph: s.titlePh });
    await setVal(page, '#fpDeptName', '찬양부');
    s = await pageState(page);
    ck(tag + ' T6-2 부서 이름 입력 → 「찬양부 부서별교제」', s.kind === '찬양부 부서별교제', s.kind);
    await page.click('#fpSpeaker'); await page.type('#fpSpeaker', '김목사'); await sleep(250);
    s = await pageState(page);
    ck(tag + ' T6-3 강사 입력(실제 타이핑) → 오늘의 말씀 섹션 표시', !s.wordHidden && s.spk === '강사 김목사', s.spk);
    await setVal(page, '#fpTopic', '평화의 왕');
    s = await pageState(page);
    ck(tag + ' T6-4 말씀 주제 반영', s.topic === '평화의 왕' && !s.wordHidden, s.topic);
    await setVal(page, '#fpNames2', '선가영s, 이유진s');
    s = await pageState(page);
    ck(tag + ' T6-5 자매 명단 추가 → 미리보기 · 총 4명(형제 2+자매 2)', s.l2 === '자매 : 선가영s, 이유진s' && s.pn === '총 4명' && s.cnt === '4명', [s.l2, s.pn, s.cnt]);
    await setVal(page, '#fpContent', '은혜 나눔');
    s = await pageState(page);
    ck(tag + ' T6-6 교제 내용 변경 반영', s.content === '은혜 나눔', s.content);
    await page.click('#fpAddPray'); await sleep(250);
    await page.evaluate(() => {
      const rows = document.querySelectorAll('.fp-pr');
      const set = (el, v) => { el.value = v; el.dispatchEvent(new Event('input', { bubbles: true })); };
      set(rows[0].querySelector('.fp-pn'), '최성영b'); set(rows[0].querySelector('.fp-pq'), '아이들 건강');
      set(rows[1].querySelector('.fp-pn'), '선가영s'); set(rows[1].querySelector('.fp-pq'), '평안');
    }); await sleep(250);
    s = await pageState(page);
    ck(tag + ' T6-7 + 기도 부탁 추가 → 행 2개·포스터 목록 2줄·datalist 부서원 4명 이상',
      s.prayRows === 2 && !s.prayHidden && s.pray.length === 2 && s.pray[0] === '최성영b — 아이들 건강' && s.pray[1] === '선가영s — 평안' && s.dlOpts >= 4, { rows: s.prayRows, pray: s.pray, dl: s.dlOpts });
    await page.evaluate(() => document.querySelector('.fp-pr .fp-prdel').click()); await sleep(250);
    s = await pageState(page);
    ck(tag + ' T6-8 기도 부탁 행 삭제 → 1줄만 남김', s.prayRows === 1 && s.pray.length === 1 && s.pray[0] === '선가영s — 평안', { rows: s.prayRows, pray: s.pray });

    /* ===== T7) 단체사진 최대 4장 · 사진 설명 · 사진 지우기 ===== */
    await (await page.$('#fpPhoto')).uploadFile(P1, P2); await sleep(1500);
    await setVal(page, '#fpCap', '교제 후 단체사진');
    s = await pageState(page);
    ck(tag + ' T7-1 사진 2장 선택 → 미리보기 사진 2장·"2장 선택됨"·지우기 버튼·사진 설명',
      s.pics === 2 && !s.photoHidden && s.photoName === '2장 선택됨' && !s.photoClearHidden && s.cap === '교제 후 단체사진' && !s.capHidden, { pics: s.pics, name: s.photoName, cap: s.cap, capHidden: s.capHidden });
    await (await page.$('#fpPhoto')).uploadFile(P1, P2, P1, P2, P1); await sleep(1500);
    s = await pageState(page);
    ck(tag + ' T7-2 사진 5장 넣어도 최대 4장까지만', s.pics === 4 && s.photoName === '4장 선택됨', { pics: s.pics, name: s.photoName });
    await page.evaluate(() => document.getElementById('fpPhotoClear').click()); await sleep(300);
    s = await pageState(page);
    ck(tag + ' T7-3 사진 지우기 → 사진·미리보기 사진 카드·캡션 사라짐', s.pics === 0 && s.photoHidden && s.photoName === '' && s.photoClearHidden && s.capHidden, { pics: s.pics, photoHidden: s.photoHidden, capHidden: s.capHidden });
    await (await page.$('#fpPhoto')).uploadFile(P1, P2); await sleep(1500);

    /* ===== T8) 디자인 4종 · 색상 6종+직접 선택 ===== */
    const designs = await page.evaluate(() => Array.from(document.querySelectorAll('.fp-design .fp-seg-btn')).map((b) => b.textContent.trim()));
    ck(tag + ' T8-1 디자인 타입 4종 버튼', designs.join(',') === '클립보드,미니멀,파스텔,모던다크', designs);
    await page.evaluate(() => document.querySelector('.fp-design .fp-seg-btn[data-val="minimal"]').click()); await sleep(200);
    s = await pageState(page);
    ck(tag + ' T8-2 미니멀 → data-design="minimal" · 흰 배경', s.design === 'minimal' && s.bg === 'rgb(255, 255, 255)', { d: s.design, bg: s.bg });
    await page.evaluate(() => document.querySelector('.fp-design .fp-seg-btn[data-val="pastel"]').click()); await sleep(200);
    s = await pageState(page);
    ck(tag + ' T8-3 파스텔 → data-design="pastel" · 그라데이션 배경', s.design === 'pastel' && /linear-gradient/.test(s.bgImg), { d: s.design, bgImg: s.bgImg });
    await page.evaluate(() => document.querySelector('.fp-design .fp-seg-btn[data-val="dark"]').click()); await sleep(200);
    s = await pageState(page);
    const cr2 = contrast(s.pillColor, s.pillBg);
    ck(tag + ' T8-4 모던다크 → data-design="dark" · 어두운 배경 · 날짜 뱃지 대비 ' + cr2.toFixed(2) + ':1', s.design === 'dark' && s.bg === 'rgb(35, 32, 29)' && s.pillColor === 'rgb(20, 33, 58)' && cr2 >= 4.5, { d: s.design, bg: s.bg, color: s.pillColor, bgc: s.pillBg });
    const swLabels = await page.evaluate(() => Array.from(document.querySelectorAll('.fp-swbtn')).map((b) => b.getAttribute('aria-label')));
    ck(tag + ' T8-5 색상 프리셋 6종(노랑·하늘·연두·분홍·보라·주황) + 직접 고르기 input[type=color]', swLabels.join(',') === '노랑,하늘,연두,분홍,보라,주황' && await page.evaluate(() => { const c = document.getElementById('fpColor'); return !!c && c.type === 'color'; }), swLabels);
    await page.evaluate(() => document.querySelector('.fp-design .fp-seg-btn[data-val="pastel"]').click());
    await page.evaluate(() => document.querySelector('.fp-swbtn[aria-label="보라"]').click()); await sleep(250);
    s = await pageState(page);
    ck(tag + ' T8-6 보라 선택 → --am #8A62D6 · 제목 색 rgb(138,98,214) · 스와치 aria-checked', s.am === '#8A62D6' && s.t1Color === 'rgb(138, 98, 214)' && s.swChecked[4] === 'true' && s.swChecked[0] === 'false', { am: s.am, t1: s.t1Color, sw: s.swChecked });
    await page.evaluate(() => { const c = document.getElementById('fpColor'); c.value = '#2e86de'; c.dispatchEvent(new Event('input', { bubbles: true })); }); await sleep(250);
    s = await pageState(page);
    ck(tag + ' T8-7 직접 고르기 #2e86de → --am #2e86de · 제목 색 rgb(46,134,222) · 프리셋 해제', s.am === '#2e86de' && s.t1Color === 'rgb(46, 134, 222)' && s.swChecked.every((v) => v === 'false'), { am: s.am, y: s.y, yb: s.yb, t1: s.t1Color, sw: s.swChecked });
    await page.evaluate(() => document.querySelector('.fp-design .fp-seg-btn[data-val="dark"]').click());
    await page.evaluate(() => document.querySelector('.fp-swbtn[aria-label="하늘"]').click()); await sleep(250);
    await page.evaluate(() => { const pv = document.getElementById('fpPoster'); pv.scrollIntoView({ block: 'start' }); }); await sleep(350);
    if (w === 390) await shot(page, 'poster_design_color_390.png'); else await shot(page, 'poster_design_color_' + tag + '.png');

    /* ===== T9) 포스터 이미지로 저장 (하단 바 버튼 → html2canvas 동적 로드 → 고해상도 PNG) ===== */
    await page.evaluate(() => {
      window.__png = null;
      const orig = HTMLCanvasElement.prototype.toBlob;
      HTMLCanvasElement.prototype.toBlob = function (cb, type, q) {
        return orig.call(this, (b) => { window.__png = { w: this.width, h: this.height, type: b && b.type, size: b && b.size }; cb(b); }, type, q);
      };
      const oc = URL.createObjectURL.bind(URL);
      window.__blobs = [];
      URL.createObjectURL = function (b) { window.__blobs.push({ size: b && b.size, type: b && b.type }); return oc(b); };
    });
    const beforeH2C = await page.evaluate(() => typeof window.html2canvas);
    await page.evaluate(() => document.getElementById('fpSaveImg').click());
    await page.waitForFunction(() => { const m = document.getElementById('fpSaveMsg'); return m && m.textContent && m.textContent.indexOf('만드는 중') < 0; }, { timeout: 40000 }).catch(() => {});
    await sleep(700);
    s = await pageState(page);
    const png = await page.evaluate(() => ({ png: window.__png, blobs: window.__blobs, h2c: typeof window.html2canvas }));
    ck(tag + ' T9-1 첫 저장 전에는 html2canvas 없음 → 하단 바 버튼을 누르면 동적으로 불러와 저장', beforeH2C === 'undefined' && png.h2c === 'function' && s.saveMsg === '저장했어요.', { beforeH2C, h2c: png.h2c, msg: s.saveMsg });
    ck(tag + ' T9-2 고해상도 PNG 생성(너비 1080 이상 · PNG · 10KB 이상)', !!png.png && png.png.w >= 1080 && png.png.type === 'image/png' && png.png.size > 10000 && png.blobs.length >= 1, png);

    /* ===== T10) 💾 저장 (수정) → together_fellowship/f1 새 필드 · people/names/names2 일치 · 카드 즉시 갱신 ===== */
    await page.evaluate(() => document.getElementById('fpDbSave').click());
    await page.waitForFunction(() => !document.querySelector('.fp-ov'), { timeout: 6000 }); await sleep(500);
    const db1 = await page.evaluate(() => window.__db.together_fellowship.f1);
    ck(tag + ' T10-1 💾 저장 → f1: 부서별교제·deptName·speaker·topic·design·theme·names·names2·cap·pray·body·place·people 일치 · 사진(base64) 미저장',
      !!db1 && db1.org === '동행부 청년부' && db1.title === '12월 부서 교제' && db1.meetType === '부서별교제' && db1.deptName === '찬양부' && db1.speaker === '김목사' && db1.topic === '평화의 왕' &&
      db1.design === 'dark' && db1.theme === '#3C94D6' && db1.names === '최성영b, 손탁안b' && db1.names2 === '선가영s, 이유진s' &&
      JSON.stringify(db1.people) === JSON.stringify(['최성영b', '손탁안b', '선가영s', '이유진s']) &&
      db1.cap === '교제 후 단체사진' && db1.body === '은혜 나눔' && db1.place === '청년부실' && db1.pray.length === 1 && db1.pray[0][0] === '선가영s' && db1.pray[0][1] === '평안' &&
      db1.type === 'dept' && db1.authorKey === 'u_owner' && !!db1.updatedAt && !db1.photo && !db1.photos && JSON.stringify(db1).indexOf('data:image') < 0, db1);
    const after1 = await page.evaluate(() => ({ open: !!document.querySelector('.fp-ov'), card: (document.querySelector('.fcard[data-id="f1"]') || { textContent: '' }).textContent.replace(/\s+/g, ' ').trim().slice(0, 320), over: document.documentElement.scrollWidth <= innerWidth + 1 }));
    ck(tag + ' T10-2 저장 후 통합 화면 닫힘 · f1 카드에 새 내용(찬양부 부서별교제·강사·말씀·사진 설명·총 4명·기도 부탁) 표시 · 넘침 0',
      !after1.open && after1.card.indexOf('찬양부 부서별교제') >= 0 && after1.card.indexOf('강사 김목사') >= 0 && after1.card.indexOf('말씀 평화의 왕') >= 0 && after1.card.indexOf('총 4명') >= 0 && after1.card.indexOf('선가영s — 평안') >= 0 && after1.over, after1);

    /* ===== T11) 일정 연결(일정도 함께 등록) → together_fellowship.eventId + together_events.fellowshipId ===== */
    await page.click('#fNew_dept'); await page.waitForSelector('#fpPoster', { timeout: 6000 }); await sleep(500);
    await setVal(page, '#fpDate', '2026-12-28'); await setVal(page, '#fpTitle', '일정 연동 교제'); await setVal(page, '#fpPlace', '청년부실'); await setVal(page, '#fpContent', '일정과 함께 저장');
    await page.click('#fAlsoEvent'); await sleep(200);
    const evTypeEnabled = await page.evaluate(() => { const s = document.getElementById('fEventType'); return !!s && s.disabled === false && Array.from(s.options).some((o) => o.value === 'together'); });
    await page.select('#fEventType', 'together'); await sleep(150);
    const existingOptCount = await page.evaluate(() => document.querySelectorAll('#fExistingEvent option').length);
    ck(tag + ' T11-1 일정 연결 칸: 함께 등록 체크 → 일정 종류 활성(동행부) · 기존 일정 선택 목록 있음', evTypeEnabled && existingOptCount >= 4, { evTypeEnabled, existingOptCount });
    await page.evaluate(() => document.getElementById('fpDbSave').click());
    await page.waitForFunction(() => !document.querySelector('.fp-ov'), { timeout: 6000 }); await sleep(450);
    const linked = await page.evaluate(() => {
      const en = Object.entries(window.__db.together_fellowship).find(([, v]) => v.title === '일정 연동 교제');
      if (!en) return null;
      const ev = Object.entries(window.__db.together_events).find(([, v]) => v && v.fellowshipId === en[0]);
      return { fid: en[0], rec: en[1], evKey: ev ? ev[0] : '', ev: ev ? ev[1] : null };
    });
    ck(tag + ' T11-2 💾 저장 → 일정.fellowshipId 로 교제록과 양방향 연결(링크 인식) · 일정 제목·날짜·분류(동행부) 저장',
      !!linked && !!linked.ev && linked.ev.fellowshipId === linked.fid && (!linked.rec.eventId || linked.rec.eventId === linked.evKey) && linked.ev.title === '일정 연동 교제' && linked.ev.start === '2026-12-28' && linked.ev.typeId === 'together', linked);

    /* ===== T12) 뒤로가기(page.goBack) → 통합 화면만 닫힘 · 앱 화면 유지 ===== */
    await page.click('#fNew_dept'); await page.waitForSelector('#fpPoster', { timeout: 6000 }); await sleep(450);
    s = await pageState(page);
    ck(tag + ' T12-1 통합 화면 다시 열림(레이어 fposter)', s.open && s.layer === 'fposter', s.layer);
    await page.goBack({ timeout: 900 }).catch(() => {}); await sleep(700);
    const afterBack = await page.evaluate(() => ({ open: !!document.querySelector('.fp-ov'), list: !!document.querySelector('.f-section'), tab: TG.ui.tab, ft: TG.ui.fellowshipType, layers: TG._layers.map((l) => l.id), over: document.documentElement.scrollWidth <= innerWidth + 1 }));
    ck(tag + ' T12-2 page.goBack() → 통합 화면만 닫히고 부서 교제록 유지(앱 이탈 없음 · 레이어 0)', !afterBack.open && afterBack.list && !page.leftApp && afterBack.tab === 'fellowship' && afterBack.ft === 'dept' && afterBack.layers.length === 0 && afterBack.over, { afterBack, left: page.leftApp });

    /* ===== T13) 임원·심방 교제록은 기존 흐름 유지 ===== */
    await goFellowship(page, 'officer');
    await page.evaluate(() => { const c = document.querySelector('.fcard[data-id="f2"]'); if (c && !c.classList.contains('open')) c.querySelector('.fcard-sum').click(); });
    await sleep(250);
    await page.evaluate(() => { const c = document.querySelector('.fcard[data-id="f2"]'); c.querySelector('.fp-card-bt').click(); });
    await page.waitForSelector('#fpPoster', { timeout: 6000 }); await sleep(500);
    s = await pageState(page);
    ck(tag + ' T13-1 임원 교제록 카드 🖼 포스터 → 기존 포스터(교제 유형 선택 유지 · 모임 이름=제목 · people 자동 분류)',
      s.open && s.hasTypeSeg && s.kind === '전체교제' && s.org === '12월 임원 교제' && s.date === '26.12.21 (월)' && s.pn === '총 2명' && await page.evaluate(() => !!document.querySelector('.fp-pvcol .fp-savrow') && !!document.querySelector('.fp-form .fp-savebox')), { typeSeg: s.hasTypeSeg, kind: s.kind, org: s.org, pn: s.pn });
    await page.evaluate(() => document.getElementById('fpClose').click()); await sleep(350);
    await page.evaluate(() => { if (TG.ui.fellowshipType === 'officer') TG.fellowship.openForm('officer'); });
    await sleep(350);
    const offForm = await page.evaluate(() => ({ modal: !!document.querySelector('#modalRoot .modal-box'), fp: !!document.querySelector('.fp-ov'), pbox: !!document.getElementById('fPeopleBox') }));
    ck(tag + ' T13-2 임원 교제록 작성은 기존 폼 모달(부서원 칩 fPeopleBox) 유지', offForm.modal && !offForm.fp && offForm.pbox, offForm);
    await page.evaluate(() => TG.closeModal()); await sleep(350);
    await goFellowship(page, 'visit');
    await page.evaluate(() => { const c = document.querySelector('.fcard[data-id="f4"]'); c.querySelector('.fp-card-bt').click(); });
    await page.waitForSelector('#fpPoster', { timeout: 6000 }); await sleep(500);
    s = await pageState(page);
    ck(tag + ' T13-3 심방 교제록 카드 🖼 포스터 → 기존 포스터(자매 자동 분류)', s.open && s.hasTypeSeg && s.org === '김OO 성도 가정 심방' && s.l2 === '자매 : 선가영s' && s.pn === '총 1명', { org: s.org, l2: s.l2, pn: s.pn });
    await page.evaluate(() => document.getElementById('fpClose').click()); await sleep(350);
    await goFellowship(page, 'dept');

    /* ===== M) 월간교제록 (일정 옆 탭) ===== */
    await page.click('.f-seg .seg-btn[data-ft="monthly"]'); await page.waitForSelector('#fmCard', { timeout: 6000 }); await sleep(450);
    let fm = await fmState(page);
    ck(tag + ' M1-1 일정 옆 월간교제록 탭 클릭 → 월간 정리 화면(2026년 12월) · 서브탭 5개 잘림 0 · 가로 넘침 0',
      fm.card && fm.sheet && fm.activeTab === 'monthly' && fm.ym === '2026년 12월' && fm.hasNav && fm.hasPrint && fm.hasSave && fm.segIds.join(',') === 'events,monthly,dept,officer,visit' && !fm.segClipped && fm.over, { ym: fm.ym, segClipped: fm.segClipped, over: fm.over, active: fm.activeTab, sheet: fm.sheet });
    ck(tag + ' M1-2 월간 정리 제목 바·섹션 제목·헤더(주차|일~토) · 12월 주차 5행(1~5주차)',
      fm.sheetText.indexOf('동행부 교제/심방 월간 정리') >= 0 && fm.sheetText.indexOf('○ 지난 달 내용(교제 및 심방 내용)') >= 0 && fm.sheetText.indexOf('○ 이번 달 내용 및 계획(교제 내용 및 심방, 임원교제 계획 수립)') >= 0 &&
      fm.sheetText.indexOf('○ 12월 일정') >= 0 && fm.sheetText.indexOf('○ 특이사항 및 건의사항') >= 0 && fm.heads.join(',') === '주차,일,월,화,수,목,금,토' && fm.rows === 5 && fm.weekLabels.join(',') === '1주차,2주차,3주차,4주차,5주차', { heads: fm.heads, rows: fm.rows, wk: fm.weekLabels, st: fm.sheetText.slice(0, 120) });
    ck(tag + ' M1-3 지난 달(11월) 자동 집계: 부서교제(생활교제)·부서심방 1회 진행(선가영s 심방)',
      fm.prevDeptAuto.indexOf('생활교제') >= 0 && fm.prevVisitSub.indexOf('2) 부서심방: 1회 진행') >= 0 && fm.prevVisitSub.indexOf('1회 진행') >= 0 && fm.prevDeptAuto.length > 0, { pd: fm.prevDeptAuto, pv: fm.prevVisitSub });
    ck(tag + ' M1-4 이번 달(12월) 자동 집계: 부서교제(성탄 교제 "평화의 왕")·부서심방 계획 1회·임원교제 계획(임원교제록+일정)',
      fm.curDeptAuto.indexOf('성탄 교제 "평화의 왕"') >= 0 && fm.curVisitSub.indexOf('2) 부서심방 계획: 1회 계획(심방 일정 표시)') >= 0 && fm.curVisitAuto.indexOf('선가영s') >= 0 &&
      fm.curOffAuto.indexOf('12월 임원 교제') >= 0 && fm.curOffAuto.indexOf('12월 임원교제') >= 0, { cd: fm.curDeptAuto.slice(0, 120), cv: fm.curVisitSub, co: fm.curOffAuto.slice(0, 160) });

    /* 달력 칸: 동행부 일정 + 임원교제(파랑 굵게) + 심방(초록 굵게) + 부서교제 · 동행부 외 일정 제외 */
    const c15 = await cellInfo(page, '2026-12-15');
    const c20 = await cellInfo(page, '2026-12-20');
    const c21 = await cellInfo(page, '2026-12-21');
    const c18 = await cellInfo(page, '2026-12-18');
    const c23 = await cellInfo(page, '2026-12-23');
    const c09 = await cellInfo(page, '2026-12-09');
    ck(tag + ' M2-1 달력 12/15: 동행부 일정 「동행부 기도회」 표시 · 12/20 교회 일정은 표시 안 함', !!c15 && c15.items.some((i) => i.text === '동행부 기도회' && /fm-it-event/.test(i.cls)) && !!c20 && c20.items.length === 0, { c15, c20 });
    ck(tag + ' M2-2 달력 12/21·12/09: 임원교제 파랑(rgb(29,78,216)) 굵게(700+) — 임원교제록·임원교제 일정 모두',
      !!c21 && c21.items.some((i) => i.text === '임원교제' && /fm-it-officer/.test(i.cls) && i.color === 'rgb(29, 78, 216)' && parseInt(i.weight, 10) >= 700) &&
      !!c09 && c09.items.some((i) => i.text === '임원교제' && /fm-it-officer/.test(i.cls)), { c21: c21 && c21.items, c09: c09 && c09.items });
    ck(tag + ' M2-3 달력 12/18: 심방 대상자 이름 초록(rgb(21,128,61)) 굵게 · 12/23: 부서교제 표시',
      !!c18 && c18.items.some((i) => i.text === '선가영s' && /fm-it-visit/.test(i.cls) && i.color === 'rgb(21, 128, 61)' && parseInt(i.weight, 10) >= 700) &&
      !!c23 && c23.items.some((i) => i.text === '부서교제' && /fm-it-dept/.test(i.cls)), { c18: c18 && c18.items, c23: c23 && c23.items });
    await page.evaluate(() => window.scrollTo(0, 0)); await sleep(250);
    if (w === 390) await shot(page, 'monthly_390.png'); else await shot(page, 'monthly_' + tag + '.png');

    /* M3) 월 이동 · 특이사항 줄 추가 · 저장/복원 */
    await page.click('#fmNext'); await sleep(400);
    fm = await fmState(page);
    ck(tag + ' M3-1 ▶ 다음 달 → 2027년 1월 · 월간 정리 갱신', fm.ym === '2027년 1월' && fm.sheetText.indexOf('○ 1월 일정') >= 0, fm.ym);
    await page.click('#fmPrev'); await sleep(400);
    fm = await fmState(page);
    ck(tag + ' M3-2 ◀ 이전 달 → 2026년 12월 복귀', fm.ym === '2026년 12월', fm.ym);
    await setVal(page, '#fmPrevDept', '11월 부서교제 보충 메모');
    await setVal(page, '#fmCurVisit', '12월 심방 보충: 12/27 박인혜s');
    await setVal(page, '#fmNote0', '12월 교제 잘 진행됨');
    await page.click('#fmNoteAdd'); await sleep(200);
    await page.evaluate(() => { const els = document.querySelectorAll('.fm-note-in'); const last = els[els.length - 1]; last.value = '심방 일정 추가 조정'; last.dispatchEvent(new Event('input', { bubbles: true })); }); await sleep(150);
    fm = await fmState(page);
    ck(tag + ' M3-3 특이사항 줄 추가 → 3줄(1) 2) 3)) · 번호 순서', fm.noteRows === 3 && fm.noteVals[0] === '12월 교제 잘 진행됨' && fm.noteVals[1] === '' && fm.noteVals[2] === '심방 일정 추가 조정', fm.noteVals);
    await page.click('#fmSave'); await sleep(900);
    const fmDb = await page.evaluate(() => (window.__db.together_meta || {}).monthly_fellowship ? window.__db.together_meta.monthly_fellowship['2026-12'] : null);
    ck(tag + ' M3-4 💾 저장 → together_meta/monthly_fellowship/2026-12 (prevDept·curVisit·notes 줄바꿈·updatedBy)',
      !!fmDb && fmDb.prevDept === '11월 부서교제 보충 메모' && fmDb.curVisit === '12월 심방 보충: 12/27 박인혜s' && fmDb.notes === '12월 교제 잘 진행됨\n심방 일정 추가 조정' && fmDb.updatedBy === '최성영', fmDb);
    await page.click('#fmNext'); await sleep(350); await page.click('#fmPrev'); await sleep(400);
    fm = await fmState(page);
    ck(tag + ' M3-5 달을 넘겼다 돌아와도 저장값 복원(보충 텍스트·특이사항 2줄)',
      fm.prevDeptVal === '11월 부서교제 보충 메모' && fm.noteVals.length === 2 && fm.noteVals[0] === '12월 교제 잘 진행됨' && fm.noteVals[1] === '심방 일정 추가 조정', { pd: fm.prevDeptVal, notes: fm.noteVals });

    /* M4) 인쇄 / PDF 저장 */
    await page.evaluate(() => { window.__printed = 0; window.__printOrig = window.print; window.print = function () { window.__printed++; }; });
    await page.click('#fmPrint'); await sleep(300);
    const printed = await page.evaluate(() => { const n = window.__printed; window.print = window.__printOrig; return n; });
    ck(tag + ' M4-1 🖨 인쇄 / PDF 저장 → window.print() 호출', printed === 1, printed);
    const pageRule = await page.evaluate(() => { try { const out = []; const walk = (rules) => { for (const r of rules) { if (r.cssText && r.cssText.indexOf('@page') === 0) out.push(r.cssText); if (r.cssRules) walk(r.cssRules); } }; for (const sh of document.styleSheets) walk(sh.cssRules); return out.join(' | '); } catch (e) { return ''; } });
    ck(tag + ' M4-2 CSS @page 에 A4 portrait 10mm(fmportrait) 규칙 있음 · 회계 가로 규칙 유지', pageRule.indexOf('fmportrait') >= 0 && pageRule.toLowerCase().indexOf('a4') >= 0 && pageRule.indexOf('10mm') >= 0 && pageRule.toLowerCase().indexOf('landscape') >= 0, pageRule.slice(0, 200));
    await page.emulateMediaType('print'); await sleep(350);
    const printM = await page.evaluate(() => {
      const vis = (sel) => { const el = document.querySelector(sel); if (!el) return false; const cs = getComputedStyle(el); const r = el.getBoundingClientRect(); return cs.display !== 'none' && cs.visibility !== 'hidden' && r.width > 0 && r.height > 0; };
      const sh = document.getElementById('fmSheet');
      const r = sh ? sh.getBoundingClientRect() : null;
      return {
        sheet: vis('#fmSheet'), topbar: vis('.topbar'), bnav: vis('.bnav'), seg: vis('.f-seg'), toolbar: vis('.fm-toolbar'), noteAdd: vis('#fmNoteAdd'),
        noteDel: vis('.fm-note-del'), nav: vis('#fmPrev'),
        w: r ? Math.round(r.width) : 0, h: r ? Math.round(r.height) : 0, iw: innerWidth,
        bodyBg: getComputedStyle(document.body).backgroundColor,
        text: sh ? sh.innerText.replace(/\s+/g, ' ').trim().slice(0, 120) : ''
      };
    });
    ck(tag + ' M4-3 인쇄 미디어: 월간 정리 시트만 표시(상단바·하단탭·서브탭·버튼·줄추가 숨김) · 시트 폭이 화면 폭에 맞춤',
      printM.sheet && !printM.topbar && !printM.bnav && !printM.seg && !printM.toolbar && !printM.noteAdd && !printM.noteDel && !printM.nav && printM.w >= printM.iw - 2, printM);
    if (w === 390) await shot(page, 'monthly_print_390.png');
    await page.emulateMediaType(null); await sleep(200);
    if (w === 390) {
      const pdfBuf = await page.pdf({ preferCSSPageSize: true, printBackground: true, timeout: 120000 });
      const pi = pdfInfo(pdfBuf);
      fs.writeFileSync(path.join(OUT, '_monthly_print.pdf'), pdfBuf);
      ck(tag + ' M4-4 폰 인쇄 PDF: A4 세로 1장(portrait · 세로>가로 · 1페이지)', pi.pages === 1 && pi.portrait, pi);
    }

    /* ===== C) 넘침·에러 ===== */
    await overflow(page, tag + ' C1 월간교제록 화면');
    const ext = await page.evaluate(() => window.__ext);
    ck(tag + ' C2 외부 API 호출 없음 (script.google.com 없음)', ext.filter((u) => u.indexOf('google.com') >= 0 || u.indexOf('script.google') >= 0).length === 0, ext);
    const errs = errors.filter((e) => e.size === w + 'x' + h);
    ck(tag + ' C3 콘솔 에러 0', errs.length === 0, errs);
    await page.close();
    await browser.close(); browser = null;
  }

  /* ===== 1280×900: 통합 화면 폼+미리보기 두 열 · 월간교제록 A4 미리보기 ===== */
  console.log('\n=== 1280px ===');
  {
    browser = await launchBrowser();
    const page = await newPage(1280, 900);
    await signupOwner(page);
    await goFellowship(page, 'dept');
    await page.click('#fNew_dept'); await page.waitForSelector('#fpPoster', { timeout: 6000 }); await sleep(500);
    await setVal(page, '#fpTitle', '송년 부서 교제'); await setVal(page, '#fpPlace', '청년부실'); await setVal(page, '#fpSpeaker', '이목사'); await setVal(page, '#fpTopic', '감사함으로'); await setVal(page, '#fpContent', '한 해를 돌아보며 감사 나눔');
    await page.evaluate(() => { document.querySelector('#fpChips [data-p="손탁안b"]').click(); document.querySelector('#fpChips [data-p="선가영s"]').click(); }); await sleep(200);
    let s = await pageState(page);
    ck('1280 T14-1 넓은 화면 통합 화면: 폼·미리보기 두 열(미리보기 왼쪽 ≥ 폼 오른쪽) · 하단 바 · 가로 넘침 0', s.open && s.pvColLeft >= s.formRight - 1 && s.over && s.panelW <= 1080 && s.pvRight <= s.vw + 1 && s.footInView && s.footHasImg && s.footHasDb, s);
    ck('1280 T14-2 5개 서브탭 아이콘 포함 라벨 · 칩·미리보기 연동', await page.evaluate(() => { const bs = Array.from(document.querySelectorAll('.f-seg .seg-btn')); return bs.length === 5 && bs.some((b) => b.textContent.indexOf('🗓') >= 0) && bs.every((b) => b.scrollWidth <= b.clientWidth + 1); }) && s.l1 === '형제 : 손탁안b' && s.l2 === '자매 : 선가영s' && s.pn === '총 2명', { l1: s.l1, l2: s.l2, pn: s.pn });
    await shot(page, 'unified_1280.png');
    await page.evaluate(() => document.getElementById('fpClose').click()); await sleep(350);

    await goFellowship(page, 'monthly'); await sleep(500);
    let fm = await fmState(page);
    ck('1280 M5-1 월간교제록: A4 미리보기 시트(최대 794px 이내·화면 안) · 달력 5행 · 가로 넘침 0', fm.sheet && fm.sheetW <= 794 && fm.sheetRight <= fm.vw && fm.over && fm.rows === 5, { w: fm.sheetW, right: fm.sheetRight, vw: fm.vw, rows: fm.rows });
    const c21 = await cellInfo(page, '2026-12-21');
    ck('1280 M5-2 달력 임원교제 파랑 굵게 · 12월 일정 표시', !!c21 && c21.items.some((i) => i.text === '임원교제' && i.color === 'rgb(29, 78, 216)' && parseInt(i.weight, 10) >= 700), c21 && c21.items);
    await shot(page, 'monthly_1280.png');
    await page.emulateMediaType('print'); await sleep(350);
    await shot(page, 'monthly_print_1280.png');
    const pdfBuf = await page.pdf({ preferCSSPageSize: true, printBackground: true, timeout: 120000 });
    const pi = pdfInfo(pdfBuf);
    ck('1280 M5-3 인쇄 PDF: A4 세로 1장(portrait · 1페이지) — 사진 양식과 같은 A4 1장', pi.pages === 1 && pi.portrait, pi);
    await page.emulateMediaType('screen');
    await overflow(page, '1280 M5-4 월간교제록 화면');
    const errs = errors.filter((e) => e.size === '1280x900');
    ck('1280 M5-5 콘솔 에러 0', errs.length === 0, errs);
    await page.close();
    await browser.close(); browser = null;
  }

  srv.close();
  try { fs.unlinkSync(P1); fs.unlinkSync(P2); } catch (e) {}
  const passed = results.checks.filter((c) => c.ok).length, failed = results.checks.filter((c) => !c.ok).length;
  results.summary = { passed, failed, total: results.checks.length, errors: errors.length, shots: results.shots.length };
  fs.writeFileSync(REPORT, JSON.stringify(results, null, 2));
  console.log('\n=== 포스터 통합·월간교제록 브라우저 검증: ' + passed + ' 통과, ' + failed + ' 실패 · 콘솔에러 ' + errors.length + ' · 스크린샷 ' + results.shots.length + '장 ===');
  if (errors.length) console.log(JSON.stringify(errors.slice(0, 10), null, 1));
  process.exit(failed || errors.length ? 1 : 0);
})().catch((e) => { console.error('E2E ERROR', e); fs.writeFileSync(REPORT, JSON.stringify({ error: String(e && e.stack || e) }, null, 2)); process.exit(2); });
