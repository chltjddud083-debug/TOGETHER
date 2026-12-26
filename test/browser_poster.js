// 1225-48 브라우저 검증 — 동행부(TOGETHER) 교제록 포스터 (참고 페이지 youth-fellowship-poster 기능 동일 반영)
//  viewport: 390×844 · 360×640 · 1280×900
//  T1) 교제록 카드 목록(부서·임원·심방) · 카드의 🖼 포스터 버튼 · 포스터에서 적은 말씀/강사/기도 부탁 표시
//  T2) 저장된 포스터 교제록(f3) 열기 → 모든 값 복원 + 모던다크 날짜 뱃지 대비(어두운 글씨 #14213a)
//  T3) 예전 교제록(f1) 열기 → 참석자 people 을 함께_members b/s 로 형제·자매 칸에 자동 분류
//  T4) 입력 변경(모임 이름·교제 유형/부서 이름·강사·말씀 주제·참석자 2칸·교제 내용·기도 부탁 행 추가/삭제) → 실시간 미리보기
//  T5) 단체사진 최대 4장·사진 설명·사진 지우기 (DB 미저장)
//  T6) 디자인 4종 전환 · 색상 프리셋 6종+직접 선택 · 모던다크 날짜 뱃지 대비
//  T7) 포스터 이미지로 저장 → html2canvas 동적 로드 · 고해상도 PNG
//  T8) 💾 수정 저장 → together_fellowship/f1 새 필드 저장(사진 제외) · 카드 표시
//  T9) 폼 모달의 🖼 포스터(초안) → 저장 시 새 기록 · 새 기록은 이미 msg 로 저장된 것과 구분
//  T10) 뒤로가기(page.goBack) → 포스터만 닫힘 · 앱 화면 유지
//  T11) 가로 넘침 0 · 콘솔 에러 0 · 외부 script.google.com 호출 0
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

/* 동행부 부서원 4명(형제 2·자매 2) + 교제록 3건 */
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
    }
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
  const browser = await puppeteer.launch({ headless: 'new', executablePath: CHROME, protocolTimeout: 180000, args: ['--no-sandbox', '--disable-dev-shm-usage', '--disable-gpu', '--hide-scrollbars', '--font-render-hinting=none', '--single-process', '--no-zygote'] });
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
    /* 첫 가입 환영 토스트가 스크린샷에 남지 않게 사라질 때까지 기다린다 */
    await page.waitForFunction(() => !document.getElementById('toastRoot').children.length, { timeout: 6000 }).catch(() => {});
    await sleep(300);
  };
  const goFellowship = async (page, type) => {
    await page.evaluate((t) => { TG.app.go('fellowship'); TG.fellowship.setType(t); }, type);
    await page.waitForSelector('.f-section', { timeout: 6000 });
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
  const pvState = (page) => page.evaluate(() => {
    const q = (id) => document.getElementById(id);
    const pv = q('fpPoster');
    const cs = pv ? getComputedStyle(pv) : null;
    const body = document.querySelector('.fp-body');
    const panel = document.querySelector('.fp-panel');
    const t1 = document.querySelector('.fp-t1');
    const pill = q('fpPDate');
    const pcs = pill ? getComputedStyle(pill) : null;
    return {
      open: !!document.querySelector('.fp-ov'),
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
      roHint: !!document.querySelector('.fp-rohint'),
      saveMsg: q('fpSaveMsg') ? q('fpSaveMsg').textContent : '',
      capInput: q('fpCap') ? q('fpCap').value : '',
      layer: TG.topLayer() ? TG.topLayer().id : '',
      layers: TG._layers.map((l) => l.id),
      modalOpen: !!document.querySelector('#modalRoot .modal-box'),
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
  const contrast = (c1, c2) => {
    const lum = (s) => { const m = s.match(/[\d.]+/g).map(Number); const f = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); }; return 0.2126 * f(m[0]) + 0.7152 * f(m[1]) + 0.0722 * f(m[2]); };
    const a = lum(c1), b = lum(c2); return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
  };

  for (const [w, h] of [[390, 844], [360, 640]]) {
    const tag = w + 'px';
    console.log('\n=== ' + tag + ' ===');
    const page = await newPage(w, h);
    await signupOwner(page);
    await goFellowship(page, 'dept');

    /* ===== T1) 교제록 카드 목록 · 🖼 포스터 버튼 ===== */
    const list = await page.evaluate(() => ({
      cards: Array.from(document.querySelectorAll('.fcard')).map((c) => ({ id: c.getAttribute('data-id'), txt: c.textContent.replace(/\s+/g, ' ').trim().slice(0, 120) })),
      segs: Array.from(document.querySelectorAll('.f-seg .seg-btn')).map((b) => b.getAttribute('data-ft')),
      over: document.documentElement.scrollWidth <= innerWidth + 1
    }));
    ck(tag + ' T1-1 교제록 부서 탭: 카드 2개(f3 최신·f1) · 서브탭 4개(일정/부서/임원/심방) · 가로 넘침 0',
      list.cards.length === 2 && list.cards[0].id === 'f3' && list.cards[1].id === 'f1' && list.segs.join(',') === 'events,dept,officer,visit' && list.over, list);
    /* f3 카드 펼침(이미 open 상태일 수 있음) */
    if (!(await page.evaluate(() => !!document.querySelector('.fcard[data-id="f3"].open')))) { await page.evaluate(() => document.querySelector('.fcard[data-id="f3"] .fcard-sum').click()); await sleep(250); }
    if (!(await page.evaluate(() => !!document.querySelector('.fcard[data-id="f1"].open')))) { await page.evaluate(() => document.querySelector('.fcard[data-id="f1"] .fcard-sum').click()); await sleep(250); }
    const b1 = await page.evaluate(() => {
      const c = document.querySelector('.fcard[data-id="f3"]');
      const b = c.querySelector('.fp-card-bt'); const r = b ? b.getBoundingClientRect() : null;
      const c1 = document.querySelector('.fcard[data-id="f1"]');
      const b1b = c1.querySelector('.fp-card-bt');
      return { has: !!b, txt: b ? b.textContent : '', h: r ? Math.round(r.height) : 0, inView: r ? (r.right <= innerWidth + 1 && r.left >= -1) : false, over: document.documentElement.scrollWidth <= innerWidth + 1,
        cardTxt: c.textContent.replace(/\s+/g, ' ').trim().slice(0, 220), oldHas: !!b1b };
    });
    ck(tag + ' T1-2 카드 펼침: 🖼 포스터 버튼(화면 안·가로 넘침 0) · 예전 교제록 카드에도 포스터 버튼', b1.has && b1.txt.indexOf('포스터') >= 0 && b1.h >= 24 && b1.inView && b1.over && b1.oldHas, b1);
    ck(tag + ' T1-3 f3 카드에 교제 유형·강사·말씀·기도 부탁 표시', b1.cardTxt.indexOf('찬양부 부서별교제') >= 0 && b1.cardTxt.indexOf('강사 김목사') >= 0 && b1.cardTxt.indexOf('말씀 평화의 왕') >= 0 && b1.cardTxt.indexOf('손탁안b — 건강') >= 0 && b1.cardTxt.indexOf('평안') >= 0, b1.cardTxt);
    await page.evaluate(() => window.scrollTo(0, 0)); await sleep(200);
    await shot(page, w === 390 ? 'poster_cards_390.png' : 'poster_cards_' + tag + '.png');

    /* ===== T1b) 임원·심방 교제록 카드도 🖼 포스터 버튼 ===== */
    let s1b = null;
    await goFellowship(page, 'officer');
    const offHas = await page.evaluate(() => { const c = document.querySelector('.fcard[data-id="f2"]'); return !!c && !!c.querySelector('.fp-card-bt'); });
    await page.evaluate(() => { document.querySelector('.fcard[data-id="f2"] .fp-card-bt').click(); }); await sleep(650);
    s1b = await pvState(page);
    ck(tag + ' T1-4 임원 교제록 카드 🖼 포스터 → 열림 · 모임 이름=제목 · people 자동 분류(형제/자매)', offHas && s1b.open && s1b.org === '12월 임원 교제' && s1b.date === '26.12.21 (월)' && s1b.l1 === '형제 : 최성영b' && s1b.l2 === '자매 : 박인혜s' && s1b.pn === '총 2명', { offHas, org: s1b.org, date: s1b.date, l1: s1b.l1, l2: s1b.l2, pn: s1b.pn });
    await page.evaluate(() => document.getElementById('fpClose').click()); await sleep(350);
    await goFellowship(page, 'visit');
    const visHas = await page.evaluate(() => { const c = document.querySelector('.fcard[data-id="f4"]'); return !!c && !!c.querySelector('.fp-card-bt'); });
    await page.evaluate(() => { document.querySelector('.fcard[data-id="f4"] .fp-card-bt').click(); }); await sleep(650);
    s1b = await pvState(page);
    ck(tag + ' T1-5 심방 교제록 카드 🖼 포스터 → 열림 · 자매 자동 분류', visHas && s1b.open && s1b.org === '김OO 성도 가정 심방' && s1b.l2 === '자매 : 선가영s' && s1b.pn === '총 1명', { visHas, org: s1b.org, l2: s1b.l2, pn: s1b.pn });
    await page.evaluate(() => document.getElementById('fpClose').click()); await sleep(350);
    await goFellowship(page, 'dept');
    if (!(await page.evaluate(() => !!document.querySelector('.fcard[data-id="f3"].open')))) { await page.evaluate(() => document.querySelector('.fcard[data-id="f3"] .fcard-sum').click()); await sleep(200); }
    if (!(await page.evaluate(() => !!document.querySelector('.fcard[data-id="f1"].open')))) { await page.evaluate(() => document.querySelector('.fcard[data-id="f1"] .fcard-sum').click()); await sleep(200); }

    /* ===== T2) 저장된 포스터 교제록(f3) → 값 복원 + 모던다크 날짜 뱃지 대비 ===== */
    await page.evaluate(() => { const c = document.querySelector('.fcard[data-id="f3"]'); c.scrollIntoView({ block: 'center' }); c.querySelector('.fp-card-bt').click(); });
    await sleep(650);
    let s = await pvState(page);
    ck(tag + ' T2-1 f3 포스터: 저장된 값 복원(design dark·색 하늘·names/names2·pray 2줄·강사·주제·사진 설명·date 26.12.23 (수))',
      s.open && s.design === 'dark' && s.am === '#3C94D6' && s.swChecked[1] === 'true' && s.date === '26.12.23 (수)' && s.org === '동행부' && s.kind === '찬양부 부서별교제' &&
      s.l1 === '형제 : 손탁안b, 선가영s' && s.l2 === '자매 : 박인혜s' && s.pn === '총 3명' && s.cnt === '3명' &&
      s.pray.length === 2 && s.pray[0] === '손탁안b — 건강' && s.pray[1] === '평안' && s.spk === '강사 김목사' && s.topic === '평화의 왕' &&
      s.capInput === '교제 후 단체사진' && s.capHidden === true && !s.contentHidden && s.content === '은혜로운 시간' && s.dbSave && s.layer === 'fposter' && parseFloat(s.fs) >= 10, s);
    const cr = contrast(s.pillColor, s.pillBg);
    ck(tag + ' T2-2 모던다크 날짜 뱃지 대비: 어두운 글씨 rgb(20, 33, 58) · 대비 ' + cr.toFixed(2) + ':1 (≥ 4.5)', s.pillColor === 'rgb(20, 33, 58)' && cr >= 4.5, { color: s.pillColor, bg: s.pillBg, cr });
    ck(tag + ' T2-3 모달 가로 넘침 0 (문서·패널·본문·포스터)', s.over && s.panelW <= s.vw && s.bodyOver && s.pvRight <= s.vw + 1 && s.pvLeft >= -1, { over: s.over, panelW: s.panelW, vw: s.vw, bodyOver: s.bodyOver, pvRight: s.pvRight, pvLeft: s.pvLeft });
    await shot(page, 'poster_dark_' + tag + '.png');
    await page.evaluate(() => document.getElementById('fpClose').click()); await sleep(300);
    s = await pvState(page);
    ck(tag + ' T2-4 닫기 → 포스터 오버레이 닫힘 · 레이어 해제 · 목록 유지', !s.open && s.layer === '' && await page.$('.fcard'), s.layer);

    /* ===== T3) 예전 교제록(f1) → 참석자 자동 분류(형제/자매) ===== */
    await page.evaluate(() => { const c = document.querySelector('.fcard[data-id="f1"]'); c.scrollIntoView({ block: 'center' }); c.querySelector('.fp-card-bt').click(); });
    await sleep(650);
    s = await pvState(page);
    ck(tag + ' T3-1 예전 교제록 f1: people b→형제·s→자매 자동 분류 · 제목=모임 이름 · 전체교제 · 본문 · 값 없는 섹션 숨김',
      s.open && s.org === '12월 부서 교제' && s.date === '26.12.16 (수)' && s.kind === '전체교제' && s.att && s.l1 === '형제 : 최성영b, 손탁안b' && s.l2 === '자매 : 선가영s' && s.pn === '총 3명' && s.cnt === '3명' &&
      s.content === '말씀 후 나눔' && !s.contentHidden && s.wordHidden && s.photoHidden && s.prayHidden && s.dbSave && s.swChecked[0] === 'true', s);
    await shot(page, 'poster_form_' + tag + '.png');

    /* ===== T4) 입력 변경 → 실시간 미리보기 ===== */
    await setVal(page, '#fpOrg', '동행부 청년부');
    s = await pvState(page);
    ck(tag + ' T4-1 모임 이름 변경 → 포스터 반영', s.org === '동행부 청년부', s.org);
    await page.evaluate(() => document.querySelector('.fp-type .fp-seg-btn[data-val="부서별교제"]').click()); await sleep(200);
    s = await pvState(page);
    ck(tag + ' T4-2 「부서별교제」 → 부서 이름 칸 표시 · 유형만 먼저 표시', !s.deptWHidden && s.kind === '부서별교제', { deptWHidden: s.deptWHidden, kind: s.kind });
    await setVal(page, '#fpDeptName', '찬양부');
    s = await pvState(page);
    ck(tag + ' T4-3 부서 이름 입력 → 「찬양부 부서별교제」', s.kind === '찬양부 부서별교제', s.kind);
    await page.click('#fpSpeaker'); await page.type('#fpSpeaker', '김목사'); await sleep(250);
    s = await pvState(page);
    ck(tag + ' T4-4 강사 입력(실제 타이핑) → 오늘의 말씀 섹션 표시(주제 아직 빈칸)', !s.wordHidden && s.spk === '강사 김목사' && s.topic === '', s.spk);
    await setVal(page, '#fpTopic', '평화의 왕');
    s = await pvState(page);
    ck(tag + ' T4-5 말씀 주제 반영', s.topic === '평화의 왕' && !s.wordHidden, s.topic);
    await setVal(page, '#fpNames2', '박인혜s 이유진s');
    s = await pvState(page);
    ck(tag + ' T4-6 자매 명단 추가 → 줄·총 인원 4명', s.l2 === '자매 : 박인혜s, 이유진s' && s.pn === '총 4명' && s.cnt === '4명', [s.l2, s.pn, s.cnt]);
    await setVal(page, '#fpContent', '은혜 나눔');
    s = await pvState(page);
    ck(tag + ' T4-7 교제 내용 변경 반영', s.content === '은혜 나눔', s.content);
    await page.click('#fpAddPray'); await sleep(250);
    await page.evaluate(() => {
      const rows = document.querySelectorAll('.fp-pr');
      const set = (el, v) => { el.value = v; el.dispatchEvent(new Event('input', { bubbles: true })); };
      set(rows[0].querySelector('.fp-pn'), '최성영b'); set(rows[0].querySelector('.fp-pq'), '아이들 건강');
      set(rows[1].querySelector('.fp-pn'), '선가영s'); set(rows[1].querySelector('.fp-pq'), '평안');
    }); await sleep(250);
    s = await pvState(page);
    ck(tag + ' T4-8 + 기도 부탁 추가 → 행 2개·포스터 목록 2줄(이름 굵게 — 제목)·datalist 부서원 4명',
      s.prayRows === 2 && !s.prayHidden && s.pray.length === 2 && s.pray[0] === '최성영b — 아이들 건강' && s.pray[1] === '선가영s — 평안' && s.dlOpts === 4, { rows: s.prayRows, pray: s.pray, dl: s.dlOpts });
    await page.evaluate(() => document.querySelector('.fp-pr .fp-prdel').click()); await sleep(250);
    s = await pvState(page);
    ck(tag + ' T4-9 기도 부탁 행 삭제 → 1줄만 남김', s.prayRows === 1 && s.pray.length === 1 && s.pray[0] === '선가영s — 평안', { rows: s.prayRows, pray: s.pray });

    /* ===== T5) 단체사진(최대 4장)·사진 설명·사진 지우기 ===== */
    await (await page.$('#fpPhoto')).uploadFile(P1, P2); await sleep(1500);
    await setVal(page, '#fpCap', '교제 후 단체사진');
    s = await pvState(page);
    ck(tag + ' T5-1 사진 2장 선택 → 미리보기 사진 2장·"2장 선택됨"·지우기 버튼·사진 설명',
      s.pics === 2 && !s.photoHidden && s.photoName === '2장 선택됨' && !s.photoClearHidden && s.cap === '교제 후 단체사진' && !s.capHidden, { pics: s.pics, name: s.photoName, cap: s.cap, capHidden: s.capHidden });
    await (await page.$('#fpPhoto')).uploadFile(P1, P2, P1, P2, P1); await sleep(1500);
    s = await pvState(page);
    ck(tag + ' T5-2 사진 5장 넣어도 최대 4장까지만', s.pics === 4 && s.photoName === '4장 선택됨', { pics: s.pics, name: s.photoName });
    await page.evaluate(() => document.getElementById('fpPhotoClear').click()); await sleep(300);
    s = await pvState(page);
    ck(tag + ' T5-3 사진 지우기 → 사진·미리보기 사진 카드·캡션 사라짐', s.pics === 0 && s.photoHidden && s.photoName === '' && s.photoClearHidden && s.capHidden, { pics: s.pics, photoHidden: s.photoHidden, capHidden: s.capHidden });
    await (await page.$('#fpPhoto')).uploadFile(P1, P2); await sleep(1500);

    /* ===== T6) 디자인 4종 · 색상 6종+직접 선택 ===== */
    const designs = await page.evaluate(() => Array.from(document.querySelectorAll('.fp-design .fp-seg-btn')).map((b) => b.textContent.trim()));
    ck(tag + ' T6-1 디자인 타입 4종 버튼', designs.join(',') === '클립보드,미니멀,파스텔,모던다크', designs);
    await page.evaluate(() => document.querySelector('.fp-design .fp-seg-btn[data-val="minimal"]').click()); await sleep(200);
    s = await pvState(page);
    ck(tag + ' T6-2 미니멀 → data-design="minimal" · 흰 배경', s.design === 'minimal' && s.bg === 'rgb(255, 255, 255)', { d: s.design, bg: s.bg });
    await page.evaluate(() => document.querySelector('.fp-design .fp-seg-btn[data-val="pastel"]').click()); await sleep(200);
    s = await pvState(page);
    ck(tag + ' T6-3 파스텔 → data-design="pastel" · 그라데이션 배경', s.design === 'pastel' && /linear-gradient/.test(s.bgImg), { d: s.design, bgImg: s.bgImg });
    await page.evaluate(() => document.querySelector('.fp-design .fp-seg-btn[data-val="dark"]').click()); await sleep(200);
    s = await pvState(page);
    const cr2 = contrast(s.pillColor, s.pillBg);
    ck(tag + ' T6-4 모던다크 → data-design="dark" · 어두운 배경 · 날짜 뱃지 대비 ' + cr2.toFixed(2) + ':1', s.design === 'dark' && s.bg === 'rgb(35, 32, 29)' && s.pillColor === 'rgb(20, 33, 58)' && cr2 >= 4.5, { d: s.design, bg: s.bg, color: s.pillColor, bgc: s.pillBg });
    const swLabels = await page.evaluate(() => Array.from(document.querySelectorAll('.fp-swbtn')).map((b) => b.getAttribute('aria-label')));
    ck(tag + ' T6-5 색상 프리셋 6종(노랑·하늘·연두·분홍·보라·주황) + 직접 고르기 input[type=color]', swLabels.join(',') === '노랑,하늘,연두,분홍,보라,주황' && await page.evaluate(() => { const c = document.getElementById('fpColor'); return !!c && c.type === 'color'; }), swLabels);
    await page.evaluate(() => document.querySelector('.fp-design .fp-seg-btn[data-val="pastel"]').click());
    await page.evaluate(() => document.querySelector('.fp-swbtn[aria-label="보라"]').click()); await sleep(250);
    s = await pvState(page);
    ck(tag + ' T6-6 보라 선택 → --am #8A62D6 · 제목 색 rgb(138,98,214) · 스와치 aria-checked', s.am === '#8A62D6' && s.t1Color === 'rgb(138, 98, 214)' && s.swChecked[4] === 'true' && s.swChecked[0] === 'false', { am: s.am, t1: s.t1Color, sw: s.swChecked });
    await page.evaluate(() => { const c = document.getElementById('fpColor'); c.value = '#2e86de'; c.dispatchEvent(new Event('input', { bubbles: true })); }); await sleep(250);
    s = await pvState(page);
    ck(tag + ' T6-7 직접 고르기 #2e86de → --am #2e86de · 제목 색 rgb(46,134,222) · 프리셋 해제', s.am === '#2e86de' && s.t1Color === 'rgb(46, 134, 222)' && s.swChecked.every((v) => v === 'false'), { am: s.am, y: s.y, yb: s.yb, t1: s.t1Color, sw: s.swChecked });
    /* 최종: 파스텔 + 하늘 */
    await page.evaluate(() => document.querySelector('.fp-design .fp-seg-btn[data-val="pastel"]').click());
    await page.evaluate(() => document.querySelector('.fp-swbtn[aria-label="하늘"]').click()); await sleep(250);
    await page.evaluate(() => { const pv = document.getElementById('fpPoster'); pv.scrollIntoView({ block: 'start' }); }); await sleep(350);
    if (w === 390) await shot(page, 'poster_design_color_390.png'); else await shot(page, 'poster_design_color_' + tag + '.png');

    /* ===== T7) 포스터 이미지로 저장 (html2canvas 동적 로드 → 고해상도 PNG) ===== */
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
    s = await pvState(page);
    const png = await page.evaluate(() => ({ png: window.__png, blobs: window.__blobs, h2c: typeof window.html2canvas }));
    ck(tag + ' T7-1 첫 저장 전에는 html2canvas 없음 → 버튼을 누르면 동적으로 불러와 저장', beforeH2C === 'undefined' && png.h2c === 'function' && s.saveMsg === '저장했어요.', { beforeH2C, h2c: png.h2c, msg: s.saveMsg });
    ck(tag + ' T7-2 고해상도 PNG 생성(너비 1080 이상 · PNG · 10KB 이상)', !!png.png && png.png.w >= 1080 && png.png.type === 'image/png' && png.png.size > 10000 && png.blobs.length >= 1, png);

    /* ===== T8) 💾 수정 저장 → together_fellowship/f1 새 필드 저장(사진 제외) ===== */
    await page.evaluate(() => document.getElementById('fpDbSave').click()); await sleep(1300);
    const db1 = await page.evaluate(() => window.__db.together_fellowship.f1);
    ck(tag + ' T8-1 💾 수정 저장 → together_fellowship/f1 새 필드(org·meetType·deptName·speaker·topic·design·theme·names·names2·cap·pray·body·people) 저장 · 기존 type·place·author 유지 · 사진(base64) 미저장',
      !!db1 && db1.org === '동행부 청년부' && db1.title === '동행부 청년부' && db1.meetType === '부서별교제' && db1.deptName === '찬양부' && db1.speaker === '김목사' && db1.topic === '평화의 왕' &&
      db1.design === 'pastel' && db1.theme === '#3C94D6' && db1.names === '최성영b, 손탁안b' && db1.names2 === '박인혜s 이유진s' && db1.cap === '교제 후 단체사진' &&
      db1.body === '은혜 나눔' && Array.isArray(db1.pray) && db1.pray.length === 1 && db1.pray[0][0] === '선가영s' && db1.pray[0][1] === '평안' &&
      db1.people.join(',') === '최성영b,손탁안b,박인혜s,이유진s' && db1.type === 'dept' && db1.place === '청년부실' && db1.author === '최성영b' && !!db1.updatedAt &&
      !db1.photo && !db1.photos && JSON.stringify(db1).indexOf('data:image') < 0, db1);
    await sleep(400);
    const after = await page.evaluate(() => ({ open: !!document.querySelector('.fp-ov'), card: (document.querySelector('.fcard[data-id="f1"]') || {}).textContent.replace(/\s+/g, ' ').trim().slice(0, 300), over: document.documentElement.scrollWidth <= innerWidth + 1 }));
    ck(tag + ' T8-2 저장 후 포스터 닫힘 · 카드에 새 내용(찬양부 부서별교제·강사·말씀·기도 부탁) 표시 · 넘침 0', !after.open && after.card.indexOf('찬양부 부서별교제') >= 0 && after.card.indexOf('강사 김목사') >= 0 && after.card.indexOf('말씀 평화의 왕') >= 0 && after.card.indexOf('선가영s — 평안') >= 0 && after.over, after);
    const searchHit = await page.evaluate(() => { TG.fellowship.state.dept.q = '평화의 왕'; const a = TG.fellowship.filtered('dept').map((e) => e.id); TG.fellowship.state.dept.q = '선가영s 평안'; const b = TG.fellowship.filtered('dept').map((e) => e.id); TG.fellowship.state.dept.q = ''; return [a, b]; });
    ck(tag + ' T8-3 포스터에서 적은 말씀 주제·기도 부탁도 교제록 검색에 걸림 (평화의 왕: f1·f3 / 기도 부탁: f1)', searchHit[0].indexOf('f1') >= 0 && searchHit[0].indexOf('f3') >= 0 && searchHit[0].length === 2 && searchHit[1].join(',') === 'f1', searchHit);

    /* ===== T9) 폼 모달의 🖼 포스터(초안) → 새 기록 저장 ===== */
    await page.evaluate(() => { TG.fellowship.openForm('dept'); }); await sleep(450);
    await setVal(page, '#fDate', '2026-12-27'); await setVal(page, '#fTitle', '송년 청년 교제'); await setVal(page, '#fPlace', '청년부실'); await setVal(page, '#fBody', '폼에 적은 본문');
    await page.evaluate(() => { const p = document.getElementById('fPeopleAdd'); p.value = '최성영b'; TG.fellowship.addPerson(); }); await sleep(150);
    await page.evaluate(() => document.getElementById('fPosterBtn').click()); await sleep(650);
    s = await pvState(page);
    ck(tag + ' T9-1 폼 모달의 🖼 포스터 → 폼 위에 포스터 열림(레이어 2칸: modal→fposter) · 폼에 적은 값 초안으로 채움 · 새 기록이라 "💾 교제록 저장"',
      s.open && s.modalOpen && s.layers.join(',') === 'modal,fposter' && s.org === '송년 청년 교제' && s.date === '26.12.27 (일)' && s.content === '폼에 적은 본문' && s.l1 === '형제 : 최성영b' && s.pn === '총 1명' && s.dbSave && await page.evaluate(() => document.getElementById('fpDbSave').textContent.indexOf('교제록 저장') >= 0), s);
    await setVal(page, '#fpTopic', '감사함으로'); await setVal(page, '#fpSpeaker', '이목사');
    await page.evaluate(() => document.getElementById('fpDbSave').click()); await sleep(1400);
    const newRec = await page.evaluate(() => Object.entries(window.__db.together_fellowship).find(([, v]) => v.title === '송년 청년 교제') || null);
    const afterNew = await page.evaluate(() => ({ ov: !!document.querySelector('.fp-ov'), modal: !!document.querySelector('#modalRoot .modal-box'), layers: TG._layers.map((l) => l.id), draft: TG.auth.me() ? !!localStorage.getItem('together_fellowship_draft_' + TG.auth.me().key + '_new_dept') : null }));
    ck(tag + ' T9-2 💾 교제록 저장 → 새 기록(together_fellowship) 저장(org·title·body·people·topic·speaker·type dept) · 포스터·폼 닫힘 · 임시저장 삭제',
      !!newRec && newRec[1].type === 'dept' && newRec[1].org === '송년 청년 교제' && newRec[1].title === '송년 청년 교제' && newRec[1].body === '폼에 적은 본문' && newRec[1].topic === '감사함으로' && newRec[1].speaker === '이목사' && newRec[1].people.join(',') === '최성영b' && newRec[1].place === '청년부실' &&
      !afterNew.ov && !afterNew.modal && afterNew.layers.length === 0 && !afterNew.draft, { newRec, afterNew });

    /* ===== T10) 뒤로가기(page.goBack) → 포스터만 닫힘 ===== */
    await page.evaluate(() => { const c = document.querySelector('.fcard[data-id="f3"]'); c.querySelector('.fp-card-bt').click(); }); await sleep(650);
    let sBack = await pvState(page);
    ck(tag + ' T10-1 f3 포스터 다시 열림(레이어 fposter)', sBack.open && sBack.layer === 'fposter', sBack.layer);
    await page.goBack({ timeout: 900 }).catch(() => {}); await sleep(700);
    sBack = await pvState(page);
    const afterBack = await page.evaluate(() => ({ open: !!document.querySelector('.fp-ov'), list: !!document.querySelector('.f-section'), tab: TG.ui.tab, ft: TG.ui.fellowshipType, layers: TG._layers.map((l) => l.id), over: document.documentElement.scrollWidth <= innerWidth + 1 }));
    ck(tag + ' T10-2 page.goBack() → 포스터만 닫히고 교제록 화면 유지(앱 이탈 없음·레이어 0)', !afterBack.open && afterBack.list && !page.leftApp && afterBack.tab === 'fellowship' && afterBack.ft === 'dept' && afterBack.layers.length === 0 && afterBack.over, { afterBack, left: page.leftApp });

    /* 폼 위 포스터에서 뒤로가기 → 포스터만 닫히고 폼 유지 */
    await page.evaluate(() => TG.fellowship.openForm('dept', 'f3')); await sleep(450);
    await page.evaluate(() => document.getElementById('fPosterBtn').click()); await sleep(600);
    await page.goBack({ timeout: 900 }).catch(() => {}); await sleep(650);
    const backForm = await page.evaluate(() => ({ ov: !!document.querySelector('.fp-ov'), modal: !!document.querySelector('#modalRoot .modal-box'), layers: TG._layers.map((l) => l.id), over: document.documentElement.scrollWidth <= innerWidth + 1 }));
    ck(tag + ' T10-3 폼 위 포스터에서 뒤로가기 → 포스터만 닫히고 작성 폼 유지(레이어 modal)', !backForm.ov && backForm.modal && backForm.layers.join(',') === 'modal' && backForm.over, backForm);
    await page.evaluate(() => TG.closeModal()); await sleep(300);

    /* ===== T11) 넘침·에러 ===== */
    await overflow(page, tag + ' T11-1 교제록 목록');
    const ext = await page.evaluate(() => window.__ext);
    ck(tag + ' T11-2 외부 API 호출 없음 (script.google.com 없음 · alongside 외부 fetch 0)', ext.filter((u) => u.indexOf('google.com') >= 0 || u.indexOf('script.google') >= 0).length === 0, ext);
    const errs = errors.filter((e) => e.size === w + 'x' + h);
    ck(tag + ' T11-3 콘솔 에러 0', errs.length === 0, errs);
    await page.close();
  }

  /* ===== 1280×900: 폼 + 미리보기 두 열 · 대표 스크린샷 ===== */
  console.log('\n=== 1280px ===');
  {
    const page = await newPage(1280, 900);
    await signupOwner(page);
    await goFellowship(page, 'dept');
    await page.evaluate(() => { const c = document.querySelector('.fcard[data-id="f3"]'); c.querySelector('.fcard-sum').click(); }); await sleep(250);
    await page.evaluate(() => document.querySelector('.fcard[data-id="f3"] .fp-card-bt').click()); await sleep(700);
    const s = await pvState(page);
    ck('1280 T12-1 넓은 화면: 폼·미리보기 두 열(미리보기 왼쪽 ≥ 폼 오른쪽) · 가로 넘침 0', s.open && s.pvColLeft >= s.formRight - 1 && s.over && s.panelW <= 1080 && s.pvRight <= s.vw + 1, s);
    ck('1280 T12-2 f3 값 복원 + 모던다크 날짜 뱃지 대비', s.design === 'dark' && s.pillColor === 'rgb(20, 33, 58)' && contrast(s.pillColor, s.pillBg) >= 4.5 && s.org === '동행부', { c: s.pillColor, bg: s.pillBg });
    await shot(page, 'poster_form_preview_1280.png');
    /* 넓은 화면에서도 디자인·색상 전환 확인 */
    await page.evaluate(() => document.querySelector('.fp-design .fp-seg-btn[data-val="clipboard"]').click());
    await page.evaluate(() => document.querySelector('.fp-swbtn[aria-label="노랑"]').click()); await sleep(250);
    const s2 = await pvState(page);
    ck('1280 T12-3 클립보드 + 노랑 전환 반영', s2.design === 'clipboard' && s2.am === '#E8B63A' && s2.t1Color === 'rgb(232, 182, 58)', { d: s2.design, am: s2.am, t1: s2.t1Color });
    await overflow(page, '1280 T12-4 포스터 열림');
    const errs = errors.filter((e) => e.size === '1280x900');
    ck('1280 T12-5 콘솔 에러 0', errs.length === 0, errs);
    await page.close();
  }

  await browser.close();
  srv.close();
  try { fs.unlinkSync(P1); fs.unlinkSync(P2); } catch (e) {}
  const passed = results.checks.filter((c) => c.ok).length, failed = results.checks.filter((c) => !c.ok).length;
  results.summary = { passed, failed, total: results.checks.length, errors: errors.length, shots: results.shots.length };
  fs.writeFileSync(REPORT, JSON.stringify(results, null, 2));
  console.log('\n=== 포스터 브라우저 검증: ' + passed + ' 통과, ' + failed + ' 실패 · 콘솔에러 ' + errors.length + ' · 스크린샷 ' + results.shots.length + '장 ===');
  if (errors.length) console.log(JSON.stringify(errors.slice(0, 10), null, 1));
  process.exit(failed || errors.length ? 1 : 0);
})().catch((e) => { console.error('E2E ERROR', e); fs.writeFileSync(REPORT, JSON.stringify(Object.assign({ error: String(e && e.stack || e) }, results), null, 2)); process.exit(2); });
